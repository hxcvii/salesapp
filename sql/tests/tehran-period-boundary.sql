-- Tehran commission-period boundary assertions; no Production writes.
DO $test$
DECLARE
  v_start timestamptz := (date '2026-12-14'::timestamp AT TIME ZONE 'Asia/Tehran');
  v_end timestamptz := ((date '2026-12-14' + 1)::timestamp AT TIME ZONE 'Asia/Tehran');
BEGIN
  IF current_setting('TimeZone') <> 'UTC' THEN
    RAISE EXCEPTION 'Test expects UTC session; got %', current_setting('TimeZone');
  END IF;
  IF v_start <> timestamptz '2026-12-13 20:30:00+00' THEN
    RAISE EXCEPTION 'Unexpected Tehran start boundary: %', v_start;
  END IF;
  IF v_end <> timestamptz '2026-12-14 20:30:00+00' THEN
    RAISE EXCEPTION 'Unexpected Tehran exclusive end boundary: %', v_end;
  END IF;
  IF NOT (timestamptz '2026-12-13 20:30:00+00' >= v_start
          AND timestamptz '2026-12-14 20:29:59.999999+00' < v_end) THEN
    RAISE EXCEPTION 'Tehran period must include both exact local-day edges';
  END IF;
  IF timestamptz '2026-12-13 20:29:59.999999+00' >= v_start
     OR timestamptz '2026-12-14 20:30:00+00' < v_end THEN
    RAISE EXCEPTION 'Tehran period leaked across an adjacent local day';
  END IF;
  RAISE NOTICE 'PASS: Tehran day boundaries map to UTC correctly under UTC session';
END
$test$;
