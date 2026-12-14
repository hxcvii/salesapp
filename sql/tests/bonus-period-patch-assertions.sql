-- Assertions for the actual prepared bonus_base() patch, on disposable local data.
DO $test$
DECLARE
  v_currency text;
  v_net bigint;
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

  RAISE NOTICE 'PASS: patched bonus_base includes Tehran start/end edges, excludes adjacent-day sales, and subtracts completed refunds.';
END
$test$;
