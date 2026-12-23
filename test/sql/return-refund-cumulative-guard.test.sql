-- Isolated PostgreSQL integration test for return-refund-cumulative-guard-v2.sql
-- Run with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f test/sql/return-refund-cumulative-guard.test.sql

create extension if not exists pgcrypto;
create extension if not exists dblink;
create schema app_private;
create schema auth;
create role anon nologin;
create role authenticated nologin;
create function auth.uid() returns uuid language sql stable as $auth_uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$auth_uid$;
create function app_private.can_access_org_branch(uuid, uuid) returns boolean
language sql stable as $can_access$ select true $can_access$;
create function app_private._exchange_apply(uuid) returns uuid
language sql as $exchange_apply$ select null::uuid $exchange_apply$;
create function app_private._notify(uuid[], text, text, text) returns void
language plpgsql as $notify$ begin return; end $notify$;

create table public.sales (
  id uuid primary key,
  amount_minor bigint not null,
  workspace_type text not null default 'organization',
  organization_id uuid,
  branch_id uuid,
  membership_id uuid,
  description text default 'test sale'
);
create table public.sale_items (
  id uuid primary key,
  sale_id uuid not null references public.sales(id),
  quantity numeric(14,3) not null,
  line_total_minor bigint not null
);
create table public.sale_returns (
  id uuid primary key,
  sale_id uuid not null references public.sales(id),
  status text not null,
  exchange_items jsonb,
  reviewed_by uuid,
  reviewed_at timestamptz
);
create table public.sale_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.sale_returns(id),
  sale_id uuid not null references public.sales(id),
  sale_item_id uuid references public.sale_items(id),
  quantity numeric(14,3) not null,
  unit_refund_minor bigint not null default 0,
  refund_total_minor bigint not null
);

-- Bootstrap both triggers so the candidate's fail-closed checks can verify
-- the live event configuration before replacing the stub functions.
create function app_private.check_return_quantity()
returns trigger language plpgsql as $stub_trigger$ begin return new; end $stub_trigger$;
create function app_private.check_return_status_reservation()
returns trigger language plpgsql as $stub_status$ begin return new; end $stub_status$;
create trigger trg_check_return_quantity before insert on public.sale_return_items
for each row execute function app_private.check_return_quantity();
create trigger trg_check_return_status_reservation before update of status on public.sale_returns
for each row execute function app_private.check_return_status_reservation();

-- Historical malformed rows are seeded while the bootstrap trigger is inert.
-- The real candidate must refuse both reactivation and review approval.
insert into public.sales(id, amount_minor, workspace_type, description) values
 ('00000000-0000-0000-0000-000000000020',1000,'organization','bad rejected fixture'),
 ('00000000-0000-0000-0000-000000000021',1000,'organization','bad requested fixture');
insert into public.sale_items(id,sale_id,quantity,line_total_minor) values
 ('30000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000020',2,1000),
 ('30000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000021',2,1000);
insert into public.sale_returns(id,sale_id,status) values
 ('10000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000020','rejected'),
 ('10000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000021','requested');
insert into public.sale_return_items(id,return_id,sale_id,sale_item_id,quantity,unit_refund_minor,refund_total_minor) values
 ('20000000-0000-0000-0000-000000000020','10000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000020','30000000-0000-0000-0000-000000000020',-1,-100,100),
 ('20000000-0000-0000-0000-000000000021','10000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000021','30000000-0000-0000-0000-000000000021',-1,-100,100);

\ir ../../sql/candidates/return-refund-cumulative-guard-v1.sql
\ir ../../sql/candidates/return-review-parent-lock-v1.sql

do $historical_guard_assert$
begin
  begin
    update public.sale_returns
       set status='requested'
     where id='10000000-0000-0000-0000-000000000020';
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'Guard allowed malformed rejected return to reactivate';
    elsif sqlerrm <> 'Invalid existing return item values' then
      raise exception 'Unexpected reactivation rejection: %', sqlerrm;
    end if;
  end;

  perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
  begin
    perform public.review_return('10000000-0000-0000-0000-000000000021','approve');
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'review_return approved malformed historical reservation';
    elsif sqlerrm <> 'Invalid existing return item values' then
      raise exception 'Unexpected review rejection: %', sqlerrm;
    end if;
  end;
end;
$historical_guard_assert$;


do $privilege_assert$
begin
  if has_function_privilege('anon', 'app_private.check_return_quantity()', 'EXECUTE')
     or has_function_privilege('authenticated', 'app_private.check_return_quantity()', 'EXECUTE')
     or has_function_privilege('anon', 'app_private.check_return_status_reservation()', 'EXECUTE')
     or has_function_privilege('authenticated', 'app_private.check_return_status_reservation()', 'EXECUTE') then
    raise exception 'Trigger helper execution leaked to API roles';
  end if;
end;
$privilege_assert$;


create function pg_temp.expect_rejected(
  p_return_id uuid, p_sale_id uuid, p_sale_item_id uuid,
  p_quantity numeric, p_refund bigint
) returns void language plpgsql as $expect_rejected$
begin
  insert into public.sale_returns(id, sale_id, status)
  values (p_return_id, p_sale_id, 'requested');
  begin
    insert into public.sale_return_items(return_id, sale_id, sale_item_id, quantity, refund_total_minor)
    values (p_return_id, p_sale_id, p_sale_item_id, p_quantity, p_refund);
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'Guard accepted a return that should have been rejected (return %)', p_return_id;
    end if;
  end;
end;
$expect_rejected$;

-- Quick sale: aggregate refund exactly at the ceiling is accepted.
insert into public.sales(id, amount_minor) values ('00000000-0000-0000-0000-000000000001', 1000);
insert into public.sale_returns(id, sale_id, status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','requested');
insert into public.sale_return_items(id,return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',null,1,1000);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',null,1,1);


-- A manager may create an already-approved quick-sale return header. The
-- second aggregate row must still be rejected at INSERT time.
insert into public.sales(id, amount_minor)
values ('00000000-0000-0000-0000-000000000010', 1000);
insert into public.sale_returns(id, sale_id, status)
values ('10000000-0000-0000-0000-000000000019',
        '00000000-0000-0000-0000-000000000010', 'approved');
insert into public.sale_return_items(id, return_id, sale_id, sale_item_id, quantity, refund_total_minor)
values ('20000000-0000-0000-0000-000000000010',
        '10000000-0000-0000-0000-000000000019',
        '00000000-0000-0000-0000-000000000010', null, 1, 600);
do $quick_aggregate$
begin
  begin
    insert into public.sale_return_items(return_id, sale_id, sale_item_id, quantity, refund_total_minor)
    values ('10000000-0000-0000-0000-000000000019',
            '00000000-0000-0000-0000-000000000010', null, 0.5, 100);
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'Guard accepted a second aggregate row for an approved quick-sale return';
    elsif sqlerrm <> 'Quick sale requires exactly one aggregate return row' then
      raise exception 'Unexpected quick-sale aggregate rejection: %', sqlerrm;
    end if;
  end;
end;
$quick_aggregate$;

-- Detailed sale: cumulative ceiling across different items.
insert into public.sales values ('00000000-0000-0000-0000-000000000002', 700);
insert into public.sale_items values
 ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,500),
 ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',1,500);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001',1,500);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002',0.400,200);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002',0.001,1);

-- Per-line refund cap independent of quantity cap.
insert into public.sales values ('00000000-0000-0000-0000-000000000003', 1000);
insert into public.sale_items values ('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003',2,300);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000003','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000003',1,300);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000003',0.100,1);

-- Quantity cap.
insert into public.sales values ('00000000-0000-0000-0000-000000000004', 1000);
insert into public.sale_items values ('30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004',1,1000);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000004','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000004',1,500);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000004',0.001,0);

-- Rejected return rows do not reserve. Reactivating one must revalidate all
-- reservations and reject when the total exceeds the parent sale amount.
insert into public.sales values ('00000000-0000-0000-0000-000000000005', 1000);
insert into public.sale_items values ('30000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000005',2,1000);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000005','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000005','30000000-0000-0000-0000-000000000005',1,800);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000005','rejected');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000005','30000000-0000-0000-0000-000000000005',1,300);
do $guard_assert$
begin
  begin
    update public.sale_returns set status='requested'
     where id='10000000-0000-0000-0000-000000000011';
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm='TEST_EXPECTED_REJECTION' then
      raise exception 'Status transition guard accepted an over-limit reservation';
    end if;
  end;
end $guard_assert$;

-- Empty return headers cannot be reactivated as an active reservation.
insert into public.sales values ('00000000-0000-0000-0000-000000000006', 500);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000006','rejected');
do $guard_assert$
begin
  begin
    update public.sale_returns set status='requested'
     where id='10000000-0000-0000-0000-000000000012';
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm='TEST_EXPECTED_REJECTION' then
      raise exception 'Status guard accepted an empty return';
    end if;
  end;
end $guard_assert$;

-- Empty detailed return headers are rejected on activation too.
insert into public.sales values ('00000000-0000-0000-0000-000000000007', 500);
insert into public.sale_items values
 ('30000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000007',1,500);
insert into public.sale_returns values
 ('10000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000007','rejected');
do $empty_detail$
begin
  begin
    update public.sale_returns set status='requested'
     where id='10000000-0000-0000-0000-000000000013';
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm='TEST_EXPECTED_REJECTION' then
      raise exception 'Status guard accepted an empty detailed return';
    end if;
  end;
end $empty_detail$;

-- UPDATE of an active item row is now explicitly protected (Production
-- previously had an INSERT-only trigger).
update public.sale_return_items set refund_total_minor=900
 where id='20000000-0000-0000-0000-000000000001';
do $guard_assert$
begin
  begin
    update public.sale_return_items set refund_total_minor=1001
     where id='20000000-0000-0000-0000-000000000001';
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm='TEST_EXPECTED_REJECTION' then
      raise exception 'Guard accepted an over-limit UPDATE';
    end if;
  end;
end $guard_assert$;



-- Fail-closed input checks: quantity, unit refund, and total refund cannot be negative/zero.
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000001',null,0,0);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000015','00000000-0000-0000-0000-000000000001',null,-1,1);

-- Review RPC retains its public signature and only reviews a pending org return.
insert into public.sales(id, amount_minor, workspace_type, description)
values ('00000000-0000-0000-0000-000000000008', 1000, 'organization', 'review test');
insert into public.sale_returns(id, sale_id, status)
values ('10000000-0000-0000-0000-000000000016','00000000-0000-0000-0000-000000000008','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor,unit_refund_minor)
values ('10000000-0000-0000-0000-000000000016','00000000-0000-0000-0000-000000000008',null,1,100,100);
set request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select public.review_return('10000000-0000-0000-0000-000000000016','approve');
do $review_assert$
begin
  if (select status from public.sale_returns where id='10000000-0000-0000-0000-000000000016') <> 'approved' then
    raise exception 'review_return did not approve the pending return';
  end if;
  begin
    perform public.review_return('10000000-0000-0000-0000-000000000016','reject');
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'review_return allowed a second decision';
    end if;
  end;
end;
$review_assert$;
reset request.jwt.claim.sub;

-- Real two-session concurrency test: both returns individually fit the sale,
-- but together exceed the sale-wide ceiling. Parent-sale row lock must serialize.
insert into public.sales(id, amount_minor, workspace_type, description)
values ('00000000-0000-0000-0000-000000000009', 1000, 'organization', 'concurrency test');
insert into public.sale_items(id,sale_id,quantity,line_total_minor) values
 ('30000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000009',2,1000),
 ('30000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000009',2,1000);
insert into public.sale_returns(id,sale_id,status) values
 ('10000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000009','requested'),
 ('10000000-0000-0000-0000-000000000018','00000000-0000-0000-0000-000000000009','requested');

create function public.test_try_concurrent_return(p_return uuid, p_sale uuid, p_item uuid)
returns text language plpgsql as $try$
begin
  insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,unit_refund_minor,refund_total_minor)
  values (p_return,p_sale,p_item,1,600,600);
  return 'accepted';
exception when others then
  return 'rejected:' || sqlerrm;
end;
$try$;

select dblink_connect('return_a',
  'host=127.0.0.1 port=5432 dbname=tony8_test user=postgres password=postgres application_name=tony8_guard_a');
select dblink_connect('return_b',
  'host=127.0.0.1 port=5432 dbname=tony8_test user=postgres password=postgres application_name=tony8_guard_b');
select dblink_exec('return_a','begin');
select dblink_exec('return_a',
  $sql_insert$insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,unit_refund_minor,refund_total_minor)
    values ('10000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000009','30000000-0000-0000-0000-000000000008',1,600,600)$sql_insert$);
select dblink_exec('return_b','begin');
select dblink_send_query('return_b',
  $sql_select$select public.test_try_concurrent_return(
    '10000000-0000-0000-0000-000000000018',
    '00000000-0000-0000-0000-000000000009',
    '30000000-0000-0000-0000-000000000009')$sql_select$);

do $concurrency_wait$
declare
  v_waiting boolean := false;
  v_outcome text;
begin
  for i in 1..100 loop
    select exists (
      select 1 from pg_stat_activity
       where application_name = 'tony8_guard_b'
         and wait_event_type = 'Lock'
    ) into v_waiting;
    exit when v_waiting;
    perform pg_sleep(0.05);
  end loop;

  if not v_waiting then
    raise exception 'Concurrent return session did not block on parent-sale lock';
  end if;

  perform dblink_exec('return_a','commit');

  select t.outcome into v_outcome
    from dblink_get_result('return_b', false) as t(outcome text);

  if v_outcome is null or v_outcome not like 'rejected:%' then
    raise exception 'Concurrent over-refund was not rejected; result=%', v_outcome;
  end if;

  -- Drain the terminal empty result set so the dblink connection is reusable.
  perform t.outcome from dblink_get_result('return_b', false) as t(outcome text);
  perform dblink_exec('return_b','commit');
end;
$concurrency_wait$;

select dblink_disconnect('return_a');
select dblink_disconnect('return_b');
drop function public.test_try_concurrent_return(uuid, uuid, uuid);

do $final_notice$ begin raise notice 'PASS: cumulative refund guards, review RPC, and concurrent serialization'; end $final_notice$;

