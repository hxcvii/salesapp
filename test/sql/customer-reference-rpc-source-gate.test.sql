-- Read-only source/privilege gate for the current Staging customer-write call graph.
-- Snapshot: Staging project rrnopxckvueqiidwzjzq, 2026-12-17.
-- This verifies fingerprints and security metadata only; it is not a behavior test.
-- Run only against the Staging project. Production has intentionally different
-- save_sale and exchange_sale source fingerprints.

do $gate$
declare
  r record;
begin
  select
    md5(pg_get_functiondef(p.oid)) as definition_md5,
    pg_catalog.pg_get_userbyid(p.proowner) as owner,
    p.prosecdef as security_definer,
    p.proconfig as settings,
    has_function_privilege('anon',p.oid,'EXECUTE') as anon_exec,
    has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_exec
  into r
  from pg_catalog.pg_proc p
  where p.oid='public.save_sale(jsonb,jsonb,jsonb)'::regprocedure;
  if r.definition_md5 <> 'a1bef2d875820960b92d71e897f5b879'
     or r.owner <> 'postgres' or r.security_definer
     or r.settings is distinct from array['search_path=pg_catalog, public']::text[]
     or r.anon_exec or not r.auth_exec then
    raise exception 'Staging save_sale fingerprint/metadata drift: %',row_to_json(r);
  end if;

  select md5(pg_get_functiondef(p.oid)),pg_catalog.pg_get_userbyid(p.proowner),
         p.prosecdef,p.proconfig,
         has_function_privilege('anon',p.oid,'EXECUTE'),
         has_function_privilege('authenticated',p.oid,'EXECUTE')
  into r
  from pg_catalog.pg_proc p
  where p.oid='public.edit_org_sale_v2(uuid,uuid,text,bigint,jsonb,jsonb)'::regprocedure;
  if r.md5 <> 'f041161627d9f5dad3fd2852702fe532'
     or r.pg_get_userbyid <> 'postgres' or not r.prosecdef
     or r.proconfig is distinct from array['search_path=pg_catalog, public']::text[]
     or r.has_function_privilege or not r.has_function_privilege_1 then
    raise exception 'Staging edit_org_sale_v2 fingerprint/metadata drift';
  end if;

  select md5(pg_get_functiondef(p.oid)),pg_catalog.pg_get_userbyid(p.proowner),
         p.prosecdef,p.proconfig,
         has_function_privilege('anon',p.oid,'EXECUTE'),
         has_function_privilege('authenticated',p.oid,'EXECUTE')
  into r
  from pg_catalog.pg_proc p
  where p.oid='public.edit_org_sale_manager_v2(uuid,uuid,text,bigint,jsonb,text,jsonb)'::regprocedure;
  if r.md5 <> '0febcf943615dfd4ec3d2710fe4ac473'
     or r.pg_get_userbyid <> 'postgres' or not r.prosecdef
     or r.proconfig is distinct from array['search_path=pg_catalog, public']::text[]
     or r.has_function_privilege or not r.has_function_privilege_1 then
    raise exception 'Staging edit_org_sale_manager_v2 fingerprint/metadata drift';
  end if;

  select md5(pg_get_functiondef(p.oid)),pg_catalog.pg_get_userbyid(p.proowner),
         p.prosecdef,p.proconfig,
         has_function_privilege('anon',p.oid,'EXECUTE'),
         has_function_privilege('authenticated',p.oid,'EXECUTE')
  into r
  from pg_catalog.pg_proc p
  where p.oid='public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure;
  if r.md5 <> 'c267d760a2bc2e1401ae5400034835a0'
     or r.pg_get_userbyid <> 'postgres' or not r.prosecdef
     or r.proconfig is distinct from array['search_path=pg_catalog, public']::text[]
     or r.has_function_privilege or not r.has_function_privilege_1 then
    raise exception 'Staging exchange_sale fingerprint/metadata drift';
  end if;

  select md5(pg_get_functiondef(p.oid)),pg_catalog.pg_get_userbyid(p.proowner),
         p.prosecdef,p.proconfig,
         has_function_privilege('anon',p.oid,'EXECUTE'),
         has_function_privilege('authenticated',p.oid,'EXECUTE')
  into r
  from pg_catalog.pg_proc p
  where p.oid='app_private._sale_customer(uuid,uuid,jsonb,uuid,uuid)'::regprocedure;
  if r.md5 <> 'ed50e31d18f4ed4a1c6c8459f50ae791'
     or r.pg_get_userbyid <> 'postgres' or not r.prosecdef
     or r.proconfig is distinct from array['search_path=pg_catalog, public']::text[]
     or r.has_function_privilege or r.has_function_privilege_1 then
    raise exception 'Staging _sale_customer fingerprint/metadata drift';
  end if;

  select md5(pg_get_functiondef(p.oid)),pg_catalog.pg_get_userbyid(p.proowner),
         p.prosecdef,p.proconfig,
         has_function_privilege('anon',p.oid,'EXECUTE'),
         has_function_privilege('authenticated',p.oid,'EXECUTE')
  into r
  from pg_catalog.pg_proc p
  where p.oid='app_private._exchange_apply(uuid)'::regprocedure;
  if r.md5 <> 'eb52a86cf1316e986b8f9464bef70654'
     or r.pg_get_userbyid <> 'postgres' or not r.prosecdef
     or r.proconfig is distinct from array['search_path=pg_catalog, public']::text[]
     or r.has_function_privilege or r.has_function_privilege_1 then
    raise exception 'Staging _exchange_apply fingerprint/metadata drift';
  end if;

  raise notice 'PASS: Staging customer-write call graph fingerprints, owners, SECURITY modes, search_path and anon/authenticated EXECUTE boundaries match the 2026-12-17 snapshot';
end;
$gate$;
