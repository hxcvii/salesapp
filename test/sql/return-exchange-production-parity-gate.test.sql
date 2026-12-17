-- Read-only promotion gate.
with expected(signature,expected_md5) as (values
 ('app_private._validate_return_payload(uuid,jsonb)','0ce3b5223eb97fcb34e124e5f4c7a2ef'),
 ('public.request_return(uuid,text,jsonb)','9273c0c07c0b1c05a639b25b07ec76eb'),
 ('public.exchange_sale(uuid,jsonb,jsonb,text)','c267d760a2bc2e1401ae5400034835a0')),
actual as (select e.signature,e.expected_md5,case when p.oid is null then null else md5(pg_get_functiondef(p.oid)) end actual_md5,
 p.prosecdef,r.rolname owner,p.proconfig,p.proacl::text acl
 from expected e left join pg_proc p on p.oid=to_regprocedure(e.signature) left join pg_roles r on r.oid=p.proowner)
select *,actual_md5=expected_md5 fingerprint_ok from actual order by signature;
select has_function_privilege('authenticated','public.request_return(uuid,text,jsonb)','EXECUTE') authenticated_request_return,
 has_function_privilege('authenticated','public.exchange_sale(uuid,jsonb,jsonb,text)','EXECUTE') authenticated_exchange_sale,
 has_function_privilege('anon','public.request_return(uuid,text,jsonb)','EXECUTE') anon_request_return,
 has_function_privilege('anon','public.exchange_sale(uuid,jsonb,jsonb,text)','EXECUTE') anon_exchange_sale,
 has_function_privilege('anon','app_private._validate_return_payload(uuid,jsonb)','EXECUTE') anon_helper,
 has_function_privilege('authenticated','app_private._validate_return_payload(uuid,jsonb)','EXECUTE') authenticated_helper,
 has_function_privilege('service_role','app_private._validate_return_payload(uuid,jsonb)','EXECUTE') service_role_helper;
