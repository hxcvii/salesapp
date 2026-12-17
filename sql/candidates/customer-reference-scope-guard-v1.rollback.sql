-- GUARDED ROLLBACK for customer-reference scope guard candidate.
-- Drops only the two exact candidate triggers/functions. No data is modified.
begin;

do $preflight$
declare
  v record;
begin
  if current_user <> 'postgres' then
    raise exception 'Rollback requires postgres owner context; current_user=%', current_user;
  end if;

  if not exists (
    select 1 from pg_catalog.pg_trigger
    where tgname='trg_sales_customer_scope_guard'
      and tgrelid='public.sales'::regclass and not tgisinternal
      and tgfoid='app_private.enforce_sale_customer_scope()'::regprocedure
  ) or not exists (
    select 1 from pg_catalog.pg_trigger
    where tgname='trg_customers_preserve_sale_scope'
      and tgrelid='public.customers'::regclass and not tgisinternal
      and tgfoid='app_private.prevent_customer_scope_drift()'::regprocedure
  ) then
    raise exception 'Expected candidate triggers are not both installed; refusing rollback';
  end if;

  select p.prosecdef,p.proconfig,pg_catalog.pg_get_userbyid(p.proowner) as owner_name,
         p.prosrc
  into v from pg_catalog.pg_proc p
  where p.oid='app_private.enforce_sale_customer_scope()'::regprocedure;
  if not v.prosecdef or v.owner_name <> 'postgres'
     or v.proconfig is distinct from array['search_path=""']::text[]
     or position('Customer does not belong to this personal sale workspace' in v.prosrc)=0 then
    raise exception 'Sale trigger function drifted; refusing rollback';
  end if;

  select p.prosecdef,p.proconfig,pg_catalog.pg_get_userbyid(p.proowner) as owner_name,
         p.prosrc
  into v from pg_catalog.pg_proc p
  where p.oid='app_private.prevent_customer_scope_drift()'::regprocedure;
  if not v.prosecdef or v.owner_name <> 'postgres'
     or v.proconfig is distinct from array['search_path=""']::text[]
     or position('Customer scope cannot change while linked sales depend on its current scope' in v.prosrc)=0 then
    raise exception 'Customer trigger function drifted; refusing rollback';
  end if;
end;
$preflight$;

drop trigger trg_sales_customer_scope_guard on public.sales;
drop trigger trg_customers_preserve_sale_scope on public.customers;
drop function app_private.enforce_sale_customer_scope();
drop function app_private.prevent_customer_scope_drift();

commit;
