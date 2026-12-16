-- Isolated PostgreSQL integration test for return-refund-cumulative-guard-v2.sql
-- Run with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f test/sql/return-refund-cumulative-guard.test.sql

create extension if not exists pgcrypto;
create schema app_private;

create table public.sales (id uuid primary key, amount_minor bigint not null);
create table public.sale_items (
  id uuid primary key,
  sale_id uuid not null references public.sales(id),
  quantity numeric(14,3) not null,
  line_total_minor bigint not null
);
create table public.sale_returns (
  id uuid primary key,
  sale_id uuid not null references public.sales(id),
  status text not null
);
create table public.sale_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.sale_returns(id),
  sale_id uuid not null references public.sales(id),
  sale_item_id uuid references public.sale_items(id),
  quantity numeric(14,3) not null,
  refund_total_minor bigint not null
);

-- Bootstrap both triggers so the candidate's fail-closed checks can verify
-- the live event configuration before replacing the stub functions.
create function app_private.check_return_quantity()
returns trigger language plpgsql as $$ begin return new; end $$;
create function app_private.check_return_status_reservation()
returns trigger language plpgsql as $$ begin return new; end $$;
create trigger trg_check_return_quantity before insert on public.sale_return_items
for each row execute function app_private.check_return_quantity();
create trigger trg_check_return_status_reservation before update of status on public.sale_returns
for each row execute function app_private.check_return_status_reservation();

\ir ../../sql/candidates/return-refund-cumulative-guard-v1.sql

create function pg_temp.expect_rejected(
  p_return_id uuid, p_sale_id uuid, p_sale_item_id uuid,
  p_quantity numeric, p_refund bigint
) returns void language plpgsql as $$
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
$$;

-- Quick sale: aggregate refund exactly at the ceiling is accepted.
insert into public.sales values ('00000000-0000-0000-0000-000000000001', 1000);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','requested');
insert into public.sale_return_items(id,return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',null,1,1000);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',null,1,1);


-- Basic row-value bounds: invalid values must fail even on a quick sale.
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000001',null,0,0);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001',null,-1,1000);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000001',null,10000,1000);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000001',null,1,-1);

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
do $$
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
end $$;

-- Reactivation must reject malformed historical rows, even if they were
-- inserted before the value guard existed (simulate by disabling the trigger).
insert into public.sales values ('00000000-0000-0000-0000-000000000030', 1000);
insert into public.sale_returns values
 ('10000000-0000-0000-0000-000000000030','00000000-0000-0000-0000-000000000030','rejected');
alter table public.sale_return_items disable trigger trg_check_return_quantity;
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000030',
        '00000000-0000-0000-0000-000000000030',null,-1,-100);
alter table public.sale_return_items enable trigger trg_check_return_quantity;
do $invalid_reactivation$
begin
  begin
    update public.sale_returns set status='requested'
     where id='10000000-0000-0000-0000-000000000030';
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm='TEST_EXPECTED_REJECTION' then
      raise exception 'Status guard accepted malformed historical return items';
    elsif sqlerrm <> 'Return contains invalid item values' then
      raise exception 'Unexpected invalid historical row rejection: %', sqlerrm;
    end if;
  end;
end
$invalid_reactivation$;

-- Empty return headers cannot be reactivated as an active reservation.
insert into public.sales values ('00000000-0000-0000-0000-000000000006', 500);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000006','rejected');
do $$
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
end $$;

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
do $$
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
end $$;

do $$ begin raise notice 'PASS: cumulative refund, item update, and status transition guards'; end $$;
