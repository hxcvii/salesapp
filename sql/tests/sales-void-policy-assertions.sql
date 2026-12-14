-- Run after the candidate patch in the isolated local database only.
DO $test$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='sales'
      AND policyname='sales_void_org_own_recent'
  ) THEN
    RAISE EXCEPTION 'organization direct-UPDATE policy still exists';
  END IF;
END
$test$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a2000000-0000-0000-0000-000000000003',false);
DO $test$
DECLARE n integer;
BEGIN
  UPDATE public.sales
  SET amount_minor=999
  WHERE id='a2000000-0000-0000-0000-000000000004';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'direct organization UPDATE unexpectedly affected % rows', n;
  END IF;
END
$test$;
RESET ROLE;

DO $test$
DECLARE v_amount bigint;
BEGIN
  SELECT amount_minor INTO STRICT v_amount FROM public.sales
  WHERE id='a2000000-0000-0000-0000-000000000004';
  IF v_amount <> 100 THEN
    RAISE EXCEPTION 'direct UPDATE changed amount unexpectedly: %', v_amount;
  END IF;
  RAISE NOTICE 'PASS: authenticated direct UPDATE cannot mutate organization sales after policy removal.';
END
$test$;
