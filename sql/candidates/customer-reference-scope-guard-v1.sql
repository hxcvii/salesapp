-- GUARDED CANDIDATE ONLY — DO NOT RUN ON HOSTED PROJECTS WITHOUT APPROVAL.
-- Customer/sale scope integrity, independent of client/RPC write path.
-- No table data is modified. Two private trigger functions and two triggers are added.
begin;

do $preflight$
declare
  v_customer_att smallint;
begin
  if current_user <> 'postgres' then
    raise exception 'Candidate requires postgres owner context; current_user=%', current_user;
  end if;
  if to_regclass('public.sales') is null or to_regclass('public.customers') is null
     or to_regnamespace('app_private') is null then
    raise exception 'Required relations/schemas are missing';
  end if;

  if to_regprocedure('app_private.enforce_sale_customer_scope()') is not null
     or to_regprocedure('app_private.prevent_customer_scope_drift()') is not null then
    raise exception 'Candidate trigger function already exists; inspect current state';
  end if;
  if exists (
    select 1 from pg_catalog.pg_trigger
    where not tgisinternal
      and tgname in ('trg_sales_customer_scope_guard','trg_customers_preserve_sale_scope')
  ) then
    raise exception 'Candidate trigger name already exists; inspect current state';
  end if;

  select a.attnum into v_customer_att
  from pg_catalog.pg_attribute a
  where a.attrelid='public.sales'::regclass
    and a.attname='customer_id' and not a.attisdropped;
  if v_customer_att is null then
    raise exception 'public.sales.customer_id is missing';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint c
    where c.conrelid='public.sales'::regclass
      and c.confrelid='public.customers'::regclass
      and c.contype='f'
      and c.conkey=array[v_customer_att]::smallint[]
  ) then
    raise exception 'Expected sales.customer_id -> customers.id foreign key is missing';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='sales'
      and column_name in ('workspace_type','seller_user_id','seller_workspace_id','organization_id','membership_id','customer_id')
    group by table_schema,table_name
    having count(*)=6
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='customers'
      and column_name in ('workspace_type','seller_user_id','seller_workspace_id','organization_id','membership_id','id')
    group by table_schema,table_name
    having count(*)=6
  ) then
    raise exception 'Required scope columns do not match the candidate contract';
  end if;
end;
$preflight$;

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

do $postflight$
declare
  v record;
begin
  select p.prosecdef,p.proconfig,pg_catalog.pg_get_userbyid(p.proowner) as owner_name,
         has_function_privilege('anon',p.oid,'EXECUTE') as anon_exec,
         has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_exec,
         has_function_privilege('service_role',p.oid,'EXECUTE') as service_exec
  into v from pg_catalog.pg_proc p
  where p.oid='app_private.enforce_sale_customer_scope()'::regprocedure;
  if not v.prosecdef or v.owner_name <> 'postgres'
     or v.proconfig is distinct from array['search_path=""']::text[]
     or v.anon_exec or v.auth_exec or v.service_exec then
    raise exception 'Sale scope trigger function metadata/ACL postcondition failed';
  end if;

  select p.prosecdef,p.proconfig,pg_catalog.pg_get_userbyid(p.proowner) as owner_name,
         has_function_privilege('anon',p.oid,'EXECUTE') as anon_exec,
         has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_exec,
         has_function_privilege('service_role',p.oid,'EXECUTE') as service_exec
  into v from pg_catalog.pg_proc p
  where p.oid='app_private.prevent_customer_scope_drift()'::regprocedure;
  if not v.prosecdef or v.owner_name <> 'postgres'
     or v.proconfig is distinct from array['search_path=""']::text[]
     or v.anon_exec or v.auth_exec or v.service_exec then
    raise exception 'Customer scope trigger function metadata/ACL postcondition failed';
  end if;

  if not exists(select 1 from pg_catalog.pg_trigger where tgname='trg_sales_customer_scope_guard' and not tgisinternal)
     or not exists(select 1 from pg_catalog.pg_trigger where tgname='trg_customers_preserve_sale_scope' and not tgisinternal) then
    raise exception 'Candidate trigger postcondition failed';
  end if;
end;
$postflight$;

commit;
