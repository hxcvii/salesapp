-- Read-only promotion gate. Run only on a disposable clone / local test database.
-- This verifies the candidate body and function metadata; it is not a behavioral test.
DO $gate$
DECLARE
  v_oid oid := to_regprocedure('public.save_sale(jsonb,jsonb,jsonb)');
  v_hash text;
  v_owner text;
  v_definer boolean;
  v_config text[];
BEGIN
  IF v_oid IS NULL THEN RAISE EXCEPTION 'save_sale function missing'; END IF;
  SELECT md5(pg_get_functiondef(v_oid)),
         pg_get_userbyid(proowner),
         prosecdef,
         proconfig
    INTO v_hash, v_owner, v_definer, v_config
  FROM pg_proc WHERE oid = v_oid;

  IF v_hash <> 'a1bef2d875820960b92d71e897f5b879' THEN
    RAISE EXCEPTION 'Expected candidate fingerprint %, got %',
      'a1bef2d875820960b92d71e897f5b879', v_hash;
  END IF;
  IF v_owner <> 'postgres' OR v_definer THEN
    RAISE EXCEPTION 'Unexpected owner or SECURITY DEFINER mode';
  END IF;
  IF NOT ('search_path=pg_catalog, public' = ANY(coalesce(v_config, ARRAY[]::text[]))) THEN
    RAISE EXCEPTION 'Unexpected search_path: %', v_config;
  END IF;
  IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_oid, 'EXECUTE')
     OR has_function_privilege('anon', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected EXECUTE privileges';
  END IF;
END;
$gate$;
