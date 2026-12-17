-- Read-only promotion gate. Review observed fingerprints; do not infer a pass from presence alone.
select p.oid::regprocedure::text signature, md5(pg_get_functiondef(p.oid)) observed_md5,
 p.prosecdef security_definer,r.rolname owner,p.proconfig,p.proacl::text acl,
 case when p.oid::regprocedure::text='app_private._validate_return_payload(uuid,jsonb)'
      then position('Detailed sale return must reference sale items' in pg_get_functiondef(p.oid))>0
      else position('app_private._validate_return_payload' in pg_get_functiondef(p.oid))>0 end expected_logic_present
from pg_proc p join pg_roles r on r.oid=p.proowner
where p.oid in (
 to_regprocedure('app_private._validate_return_payload(uuid,jsonb)'),
 to_regprocedure('public.request_return(uuid,text,jsonb)'),
 to_regprocedure('public.exchange_sale(uuid,jsonb,jsonb,text)')
) order by 1;
select has_function_privilege('authenticated','public.request_return(uuid,text,jsonb)','EXECUTE') authenticated_request_return,
 has_function_privilege('authenticated','public.exchange_sale(uuid,jsonb,jsonb,text)','EXECUTE') authenticated_exchange_sale,
 has_function_privilege('anon','public.request_return(uuid,text,jsonb)','EXECUTE') anon_request_return,
 has_function_privilege('anon','public.exchange_sale(uuid,jsonb,jsonb,text)','EXECUTE') anon_exchange_sale,
 has_function_privilege('anon','app_private._validate_return_payload(uuid,jsonb)','EXECUTE') anon_helper,
 has_function_privilege('authenticated','app_private._validate_return_payload(uuid,jsonb)','EXECUTE') authenticated_helper,
 has_function_privilege('service_role','app_private._validate_return_payload(uuid,jsonb)','EXECUTE') service_role_helper;
