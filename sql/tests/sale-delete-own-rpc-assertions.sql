\set ON_ERROR_STOP on
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',false);

DO $test$
DECLARE v jsonb;
BEGIN
  v := public.sale_delete_own('40000000-0000-0000-0000-000000000001',NULL);
  IF v->>'ok' <> 'true' THEN RAISE EXCEPTION 'eligible recent sale was not voided'; END IF;

  v := public.sale_delete_own('40000000-0000-0000-0000-000000000006','customer cancellation');
  IF v->>'ok' <> 'true' THEN RAISE EXCEPTION 'eligible older sale with reason was not voided'; END IF;

  BEGIN
    PERFORM public.sale_delete_own('40000000-0000-0000-0000-000000000002',NULL);
    RAISE EXCEPTION 'expected expired-window rejection';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='expected expired-window rejection' THEN RAISE; END IF;
    IF SQLERRM <> 'Window closed' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.sale_delete_own('40000000-0000-0000-0000-000000000003',NULL);
    RAISE EXCEPTION 'expected unauthorized-membership rejection';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='expected unauthorized-membership rejection' THEN RAISE; END IF;
    IF SQLERRM <> 'Not authorized' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.sale_delete_own('40000000-0000-0000-0000-000000000004',NULL);
    RAISE EXCEPTION 'expected pending-return rejection';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='expected pending-return rejection' THEN RAISE; END IF;
    IF SQLERRM <> 'Has returns' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.sale_delete_own('40000000-0000-0000-0000-000000000005',NULL);
    RAISE EXCEPTION 'expected missing-reason rejection';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='expected missing-reason rejection' THEN RAISE; END IF;
    IF SQLERRM <> 'Reason required' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.sale_delete_own('40000000-0000-0000-0000-000000000007',NULL);
    RAISE EXCEPTION 'expected refunded-sale rejection';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='expected refunded-sale rejection' THEN RAISE; END IF;
    IF SQLERRM <> 'Has returns' THEN RAISE; END IF;
  END;
END
$test$;

RESET ROLE;
DO $verify$
BEGIN
  IF (SELECT status FROM public.sales WHERE id='40000000-0000-0000-0000-000000000001') <> 'voided'
     OR (SELECT deleted_by FROM public.sales WHERE id='40000000-0000-0000-0000-000000000001') <> '30000000-0000-0000-0000-000000000001'
     OR (SELECT delete_reason FROM public.sales WHERE id='40000000-0000-0000-0000-000000000001') IS NOT NULL
  THEN RAISE EXCEPTION 'recent eligible sale metadata mismatch'; END IF;
  IF (SELECT status FROM public.sales WHERE id='40000000-0000-0000-0000-000000000006') <> 'voided'
     OR (SELECT delete_reason FROM public.sales WHERE id='40000000-0000-0000-0000-000000000006') <> 'customer cancellation'
  THEN RAISE EXCEPTION 'older eligible sale metadata mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM public.sales WHERE id IN (
    '40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000003',
    '40000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000005',
    '40000000-0000-0000-0000-000000000007') AND status <> 'completed')
  THEN RAISE EXCEPTION 'a rejected sale was modified'; END IF;
END
$verify$;
