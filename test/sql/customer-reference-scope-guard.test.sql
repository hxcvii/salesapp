-- Disposable behavioral tests for customer-reference scope guard candidate.
-- Run on a fresh PostgreSQL 16 database as postgres. No hosted project required.

create schema app_private;

create table public.customers (
  id uuid primary key,
  workspace_type text not null,
  seller_user_id uuid,
  seller_workspace_id uuid,
  organization_id uuid,
  membership_id uuid,
  name text not null
);

create table public.sales (
  id uuid primary key,
  workspace_type text not null,
  seller_user_id uuid,
  seller_workspace_id uuid,
  organization_id uuid,
  membership_id uuid,
  customer_id uuid references public.customers(id)
);

do $roles$
begin
  if not exists(select 1 from pg_catalog.pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname='service_role') then create role service_role nologin; end if;
end;
$roles$;

create function app_private.enforce_sale_customer_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_customer public.customers%rowtype;
begin
  if new.customer_id is null then
    return new;
  end if;

  -- SHARE lock serializes a sale link against concurrent customer scope changes.
  select c.* into v_customer
  from public.customers c
  where c.id = new.customer_id
  for share;

  if not found then
    raise exception using
      errcode = '23503',
      message = 'Sale customer reference does not exist';
  end if;

  if new.workspace_type = 'personal' then
    if v_customer.workspace_type is distinct from 'personal'
       or v_customer.seller_user_id is distinct from new.seller_user_id
       or v_customer.seller_workspace_id is distinct from new.seller_workspace_id
       or v_customer.organization_id is not null
       or v_customer.membership_id is not null then
      raise exception using
        errcode = '23514',
        message = 'Customer does not belong to this personal sale workspace';
    end if;
  elsif new.workspace_type = 'organization' then
    if v_customer.workspace_type is distinct from 'organization'
       or v_customer.organization_id is distinct from new.organization_id
       or v_customer.membership_id is distinct from new.membership_id
       or v_customer.seller_user_id is not null
       or v_customer.seller_workspace_id is not null then
      raise exception using
        errcode = '23514',
        message = 'Customer does not belong to this organization sale membership';
    end if;
  else
    raise exception using
      errcode = '23514',
      message = 'Unsupported sale workspace type for customer reference';
  end if;

  return new;
end;
$function$;

alter function app_private.enforce_sale_customer_scope() owner to postgres;
revoke all on function app_private.enforce_sale_customer_scope() from public, anon, authenticated, service_role;

create function app_private.prevent_customer_scope_drift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if row(
       new.workspace_type,new.seller_user_id,new.seller_workspace_id,
       new.organization_id,new.membership_id
     ) is not distinct from row(
       old.workspace_type,old.seller_user_id,old.seller_workspace_id,
       old.organization_id,old.membership_id
     ) then
    return new;
  end if;

  -- A customer cannot be moved to another scope while any sale still references it.
  if exists (
    select 1
    from public.sales s
    where s.customer_id = old.id
      and not (
        (
          s.workspace_type = 'personal'
          and new.workspace_type = 'personal'
          and new.seller_user_id is not distinct from s.seller_user_id
          and new.seller_workspace_id is not distinct from s.seller_workspace_id
          and new.organization_id is null
          and new.membership_id is null
        )
        or
        (
          s.workspace_type = 'organization'
          and new.workspace_type = 'organization'
          and new.organization_id is not distinct from s.organization_id
          and new.membership_id is not distinct from s.membership_id
          and new.seller_user_id is null
          and new.seller_workspace_id is null
        )
      )
  ) then
    raise exception using
      errcode = '23514',
      message = 'Customer scope cannot change while linked sales depend on its current scope';
  end if;

  return new;
end;
$function$;

alter function app_private.prevent_customer_scope_drift() owner to postgres;
revoke all on function app_private.prevent_customer_scope_drift() from public, anon, authenticated, service_role;

-- Attach the exact candidate functions; without these triggers the fixture would
-- only test helper execution and would not exercise the guard at all.
create trigger trg_sales_customer_scope_guard
before insert or update of customer_id,workspace_type,seller_user_id,seller_workspace_id,organization_id,membership_id
on public.sales
for each row
execute function app_private.enforce_sale_customer_scope();

create trigger trg_customers_preserve_sale_scope
before update of workspace_type,seller_user_id,seller_workspace_id,organization_id,membership_id
on public.customers
for each row
execute function app_private.prevent_customer_scope_drift();

do $trigger_presence$
begin
  if not exists(select 1 from pg_catalog.pg_trigger where tgname='trg_sales_customer_scope_guard' and not tgisinternal)
     or not exists(select 1 from pg_catalog.pg_trigger where tgname='trg_customers_preserve_sale_scope' and not tgisinternal) then
    raise exception 'Candidate triggers were not installed in the disposable fixture';
  end if;
end;
$trigger_presence$;

insert into public.customers(id,workspace_type,seller_user_id,seller_workspace_id,name) values
('10000000-0000-4000-8000-000000000001','personal','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','same workspace'),
('10000000-0000-4000-8000-000000000002','personal','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc','other workspace'),
('10000000-0000-4000-8000-000000000003','personal','dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','other owner'),
('10000000-0000-4000-8000-000000000004','organization',null,null,'org member one'),
('10000000-0000-4000-8000-000000000005','organization',null,null,'org member two');

update public.customers set organization_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
 membership_id='ffffffff-ffff-4fff-8fff-ffffffffffff'
where id='10000000-0000-4000-8000-000000000004';
update public.customers set organization_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
 membership_id='11111111-1111-4111-8111-111111111111'
where id='10000000-0000-4000-8000-000000000005';

create schema test_helpers;

create function test_helpers.expect_sale_rejected(
 p_scope text,p_user uuid,p_workspace uuid,p_org uuid,p_membership uuid,p_customer uuid,p_case text
) returns void language plpgsql as $test$
begin
  begin
    insert into public.sales(id,workspace_type,seller_user_id,seller_workspace_id,organization_id,membership_id,customer_id)
    values(gen_random_uuid(),p_scope,p_user,p_workspace,p_org,p_membership,p_customer);
  exception
    when check_violation then
      return;
  end;
  raise exception 'Guard accepted invalid case: %',p_case;
end;
$test$;

create function test_helpers.expect_customer_scope_update_rejected(p_customer uuid)
returns void language plpgsql as $test$
begin
  begin
    update public.customers
    set seller_workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    where id=p_customer;
  exception
    when check_violation then
      return;
  end;
  raise exception 'Customer scope drift was accepted';
end;
$test$;

-- No direct EXECUTE is granted; the trigger still executes for the caller.
grant usage on schema public,app_private,test_helpers to authenticated;
grant select,insert,update on public.sales,public.customers to authenticated;
grant execute on function test_helpers.expect_sale_rejected(text,uuid,uuid,uuid,uuid,uuid,text) to authenticated;
grant execute on function test_helpers.expect_customer_scope_update_rejected(uuid) to authenticated;

do $privileges$
begin
  if has_function_privilege('authenticated','app_private.enforce_sale_customer_scope()','EXECUTE')
     or has_function_privilege('authenticated','app_private.prevent_customer_scope_drift()','EXECUTE')
     or has_function_privilege('anon','app_private.enforce_sale_customer_scope()','EXECUTE')
     or has_function_privilege('anon','app_private.prevent_customer_scope_drift()','EXECUTE')
     or has_function_privilege('service_role','app_private.enforce_sale_customer_scope()','EXECUTE')
     or has_function_privilege('service_role','app_private.prevent_customer_scope_drift()','EXECUTE') then
    raise exception 'Authenticated unexpectedly has direct trigger-function EXECUTE';
  end if;
end;
$privileges$;

set role authenticated;

-- Positive controls: same-scope personal, exact-membership organization, and null.
insert into public.sales(id,workspace_type,seller_user_id,seller_workspace_id,customer_id)
values('20000000-0000-4000-8000-000000000001','personal',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 '10000000-0000-4000-8000-000000000001');
insert into public.sales(id,workspace_type,organization_id,membership_id,customer_id)
values('20000000-0000-4000-8000-000000000002','organization',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','ffffffff-ffff-4fff-8fff-ffffffffffff',
 '10000000-0000-4000-8000-000000000004');
insert into public.sales(id,workspace_type,seller_user_id,seller_workspace_id,customer_id)
values('20000000-0000-4000-8000-000000000003','personal',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null);

select test_helpers.expect_sale_rejected('personal',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,null,
 '10000000-0000-4000-8000-000000000002','same user, different personal workspace');
select test_helpers.expect_sale_rejected('personal',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,null,
 '10000000-0000-4000-8000-000000000003','different personal owner');
select test_helpers.expect_sale_rejected('personal',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,null,
 '10000000-0000-4000-8000-000000000004','organization customer on personal sale');
select test_helpers.expect_sale_rejected('organization',null,null,
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','ffffffff-ffff-4fff-8fff-ffffffffffff',
 '10000000-0000-4000-8000-000000000005','same organization, different membership');

-- Updating the scope of a referenced customer must not orphan its existing sale.


select test_helpers.expect_customer_scope_update_rejected('10000000-0000-4000-8000-000000000001');

reset role;

do $done$
begin
  raise notice 'PASS: customer scope guard accepts null and exact-scope links, rejects cross-workspace/owner/org/membership links, blocks scope drift, and exposes no direct trigger-function EXECUTE';
end;
$done$;
