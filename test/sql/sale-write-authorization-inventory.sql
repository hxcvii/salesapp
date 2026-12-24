-- Sale write authorization inventory (read-only)
-- Run against Production or Staging. This is an evidence query, not a behavioral test.
-- It performs SELECTs only and intentionally makes no schema/data changes.

-- 1) Function definitions, security mode, search_path, and effective ACL entries.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  p.prosecdef as security_definer,
  p.proconfig as function_settings,
  pg_get_userbyid(p.proowner) as owner,
  md5(pg_get_functiondef(p.oid)) as definition_md5,
  coalesce(
    (select string_agg(
       coalesce(grantee, 'PUBLIC') || ':' || privilege_type,
       ', ' order by coalesce(grantee, 'PUBLIC'), privilege_type
     )
     from information_schema.routine_privileges rp
     where rp.routine_schema = n.nspname
       and rp.routine_name = p.proname),
    ''
  ) as routine_privileges
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('save_sale', 'delete_sale', 'sale_delete_own')
order by p.proname, identity_arguments;

-- 2) RLS flags and policies for the write graph.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('sales', 'sale_items', 'customers')
order by c.relname;

select
  tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('sales', 'sale_items', 'customers')
order by tablename, policyname;

-- 3) Table privileges for roles involved in the browser write path.
select
  table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('sales', 'sale_items', 'customers')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;

-- 4) Caller-side references are verified in the repository source, not by SQL.
-- Expected active RPC entry points: save_sale, delete_sale, sale_delete_own.
