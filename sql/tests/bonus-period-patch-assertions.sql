-- Assertions for the actual prepared bonus_base() patch, on disposable local data.
DO $test$
DECLARE
  v_currency text;
  v_net bigint;
  v_owner text;
  v_security_definer boolean;
  v_settings text[];
BEGIN
  IF current_setting('TimeZone') <> 'UTC' THEN
    RAISE EXCEPTION 'Test expects UTC session; got %', current_setting('TimeZone');
  END IF;

  SELECT currency_code, net_minor
  INTO STRICT v_currency, v_net
  FROM app_private.bonus_base('a1000000-0000-0000-0000-000000000001');

  IF v_currency <> 'IRT' OR v_net <> 1400 THEN
    RAISE EXCEPTION 'Expected IRT net 1400 (1500 in-period gross less 100 refund), got % / %',
      v_currency, v_net;
  END IF;

  SELECT pg_get_userbyid(p.proowner), p.prosecdef, p.proconfig
    INTO STRICT v_owner, v_security_definer, v_settings
  FROM pg_proc p
  WHERE p.oid = 'app_private.bonus_base(uuid)'::regprocedure;

  IF v_owner <> 'postgres' OR NOT v_security_definer
     OR NOT ('search_path=pg_catalog, public' = ANY(v_settings)) THEN
    RAISE EXCEPTION 'bonus_base owner/security/search_path changed: owner %, SECURITY DEFINER %, settings %',
      v_owner, v_security_definer, v_settings;
  END IF;

  IF has_function_privilege('anon', 'app_private.bonus_base(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'app_private.bonus_base(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Internal bonus_base must not be directly executable by client roles';
  END IF;

  RAISE NOTICE 'PASS: patched bonus_base includes Tehran start/end edges, excludes adjacent-day sales, and subtracts completed refunds.';
  RAISE NOTICE 'PASS: bonus_base owner, SECURITY DEFINER, pinned search_path and client-role execution boundary are preserved.';
END
$test$;
