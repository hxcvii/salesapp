-- Customer-reference integrity inventory
-- READ ONLY. Run separately against Production and Staging.
-- No data values, names, phone numbers, or identifiers are returned.

-- 1) Aggregate link inventory and scope mismatches.
with linked as (
  select s.workspace_type as sale_scope,
         s.seller_user_id, s.seller_workspace_id, s.organization_id, s.membership_id,
         c.workspace_type as customer_scope,
         c.seller_user_id as customer_user_id,
         c.seller_workspace_id as customer_workspace_id,
         c.organization_id as customer_organization_id,
         c.membership_id as customer_membership_id
  from public.sales s
  join public.customers c on c.id = s.customer_id
  where s.customer_id is not null
)
select
  (select count(*) from public.sales) as sales_total,
  (select count(*) from public.customers) as customers_total,
  (select count(*) from public.sales where customer_id is not null) as sales_with_customer,
  count(*) as linked_rows,
  count(*) filter (
    where sale_scope = 'personal'
      and (customer_scope is distinct from 'personal'
        or customer_user_id is distinct from seller_user_id
        or customer_workspace_id is distinct from seller_workspace_id
        or customer_organization_id is not null
        or customer_membership_id is not null)
  ) as personal_scope_mismatches,
  count(*) filter (
    where sale_scope = 'organization'
      and (customer_scope is distinct from 'organization'
        or customer_organization_id is distinct from organization_id
        or customer_membership_id is distinct from membership_id)
  ) as organization_scope_mismatches,
  count(*) filter (where sale_scope not in ('personal', 'organization')) as unknown_sale_scope
from linked;

-- 2) Customer RLS policy definitions.
select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_catalog.pg_policies
where schemaname = 'public' and tablename = 'customers'
order by policyname;

-- 3) Customer-related public entry points and internal helpers.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_catalog.pg_get_userbyid(p.proowner) as owner,
  p.prosecdef as security_definer,
  p.proconfig as function_settings,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_execute,
  md5(p.prosrc) as source_body_md5
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'app_private')
  and (
    p.prosrc ilike '%customer_id%'
    or p.proname in ('save_sale', 'exchange_sale')
  )
order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid);

-- 4) Foreign-key definitions touching sales/customers.
select
  conrelid::regclass as source_relation,
  conname as constraint_name,
  confrelid::regclass as target_relation,
  pg_get_constraintdef(oid, true) as definition
from pg_catalog.pg_constraint
where contype = 'f'
  and (
    conrelid in ('public.sales'::regclass, 'public.customers'::regclass)
    or confrelid in ('public.sales'::regclass, 'public.customers'::regclass)
  )
order by source_relation::text, constraint_name;
