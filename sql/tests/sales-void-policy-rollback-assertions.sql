-- Run after emergency rollback script in disposable local DB only.
DO $test$
DECLARE p record;
BEGIN
  SELECT * INTO STRICT p
  FROM pg_policies
  WHERE schemaname='public' AND tablename='sales'
    AND policyname='sales_void_org_own_recent';

  IF p.cmd <> 'UPDATE'
     OR p.roles <> ARRAY['authenticated']::name[]
     OR p.qual NOT LIKE '%created_at >%'
     OR p.qual NOT LIKE '%approved%'
     OR p.with_check NOT LIKE '%status = ''voided''%'
     OR p.with_check NOT LIKE '%deleted_by%' THEN
    RAISE EXCEPTION 'restored organization void policy differs from expected rollback contract: %', row_to_json(p);
  END IF;

  RAISE NOTICE 'PASS: emergency rollback restored the expected legacy policy definition.';
END
$test$;
