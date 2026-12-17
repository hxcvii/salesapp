-- Read-only inventory for sales/customer DML boundary.
-- Run independently in Production and Staging; compare results.
select c.relname table_name,c.relrowsecurity rls_enabled,c.relforcerowsecurity force_rls
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('sales','sale_items','customers')
order by c.relname;

select schemaname,tablename,policyname,cmd,roles,qual,with_check
from pg_policies
where schemaname='public' and tablename in ('sales','sale_items','customers')
order by tablename,policyname;

select table_name,grantee,privilege_type,is_grantable
from information_schema.role_table_grants
where table_schema='public' and table_name in ('sales','sale_items','customers')
  and grantee in ('anon','authenticated','service_role','postgres')
order by table_name,grantee,privilege_type;

select
 has_table_privilege('authenticated','public.sales','SELECT') sales_select,
 has_table_privilege('authenticated','public.sales','INSERT') sales_insert,
 has_table_privilege('authenticated','public.sales','UPDATE') sales_update,
 has_table_privilege('authenticated','public.sales','DELETE') sales_delete,
 has_table_privilege('authenticated','public.sale_items','SELECT') sale_items_select,
 has_table_privilege('authenticated','public.sale_items','INSERT') sale_items_insert,
 has_table_privilege('authenticated','public.sale_items','UPDATE') sale_items_update,
 has_table_privilege('authenticated','public.sale_items','DELETE') sale_items_delete,
 has_table_privilege('authenticated','public.customers','SELECT') customers_select,
 has_table_privilege('authenticated','public.customers','INSERT') customers_insert,
 has_table_privilege('authenticated','public.customers','UPDATE') customers_update,
 has_table_privilege('authenticated','public.customers','DELETE') customers_delete;
