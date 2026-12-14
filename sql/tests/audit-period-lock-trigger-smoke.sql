-- Production-derived audit + Tehran period-lock trigger contract test.
-- Run only in a dedicated disposable database; never on Supabase Production.

CREATE TABLE public.audit_log (
  id bigserial PRIMARY KEY,
  table_name text NOT NULL,
  action text NOT NULL,
  row_id text,
  old_row jsonb,
  new_row jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.period_locks (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  CHECK (period_end >= period_start)
);

CREATE TABLE public.sales (
  id uuid PRIMARY KEY,
  workspace_type text NOT NULL,
  organization_id uuid,
  description text NOT NULL,
  amount_minor bigint NOT NULL,
  currency_code text NOT NULL,
  status text NOT NULL DEFAULT 'completed',
  sold_at timestamptz NOT NULL,
  payment_method text
);

CREATE TABLE public.sale_items (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES public.sales(id),
  item_name text NOT NULL,
  quantity numeric(14,3) NOT NULL
);

CREATE OR REPLACE FUNCTION public.audit_trg()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
BEGIN
  INSERT INTO public.audit_log(table_name,action,row_id,old_row,new_row)
  VALUES (TG_TABLE_NAME,TG_OP,
    coalesce(to_jsonb(NEW)->>'id',to_jsonb(OLD)->>'id'),
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN coalesce(NEW,OLD);
END
$function$;

CREATE OR REPLACE FUNCTION app_private.trg_sales_period_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
BEGIN
  IF TG_OP IN ('INSERT','UPDATE') AND NEW.workspace_type='organization'
     AND NEW.organization_id IS NOT NULL THEN
    IF TG_OP='INSERT' OR NEW.sold_at IS DISTINCT FROM OLD.sold_at
       OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
       OR NEW.description IS DISTINCT FROM OLD.description THEN
      IF EXISTS (
        SELECT 1 FROM public.period_locks l
        WHERE l.organization_id=NEW.organization_id
          AND (NEW.sold_at AT TIME ZONE 'Asia/Tehran')::date
              BETWEEN l.period_start AND l.period_end
      ) THEN RAISE EXCEPTION 'Period is closed'; END IF;
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') AND OLD.workspace_type='organization'
     AND OLD.organization_id IS NOT NULL THEN
    IF TG_OP='DELETE' OR NEW.sold_at IS DISTINCT FROM OLD.sold_at
       OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
       OR NEW.description IS DISTINCT FROM OLD.description THEN
      IF EXISTS (
        SELECT 1 FROM public.period_locks l
        WHERE l.organization_id=OLD.organization_id
          AND (OLD.sold_at AT TIME ZONE 'Asia/Tehran')::date
              BETWEEN l.period_start AND l.period_end
      ) THEN RAISE EXCEPTION 'Period is closed'; END IF;
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$;

CREATE TRIGGER audit_sales AFTER INSERT OR UPDATE OR DELETE ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.audit_trg();
CREATE TRIGGER audit_sale_items AFTER INSERT OR UPDATE OR DELETE ON public.sale_items
FOR EACH ROW EXECUTE FUNCTION public.audit_trg();
CREATE TRIGGER trg_sales_period_lock BEFORE INSERT OR UPDATE OR DELETE ON public.sales
FOR EACH ROW EXECUTE FUNCTION app_private.trg_sales_period_lock();

INSERT INTO public.period_locks(id,organization_id,period_start,period_end)
VALUES ('99000000-0000-0000-0000-000000000001',
        '99000000-0000-0000-0000-000000000002','2026-03-21','2026-03-21');

-- Tehran boundary: 20:29:59 UTC is still previous local day; 20:30:00 UTC
-- is exactly midnight at UTC+03:30 and must be treated as the locked day.
INSERT INTO public.sales(id,workspace_type,organization_id,description,amount_minor,currency_code,sold_at)
VALUES ('99000000-0000-0000-0000-000000000010','organization',
 '99000000-0000-0000-0000-000000000002','before Tehran midnight',100,'IRT','2026-03-20 20:29:59+00');

DO $test$
BEGIN
  BEGIN
    INSERT INTO public.sales(id,workspace_type,organization_id,description,amount_minor,currency_code,sold_at)
    VALUES ('99000000-0000-0000-0000-000000000011','organization',
     '99000000-0000-0000-0000-000000000002','at Tehran midnight',100,'IRT','2026-03-20 20:30:00+00');
    RAISE EXCEPTION 'FAIL: insert at Tehran midnight was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Period is closed' THEN RAISE; END IF;
  END;

  BEGIN
    UPDATE public.sales SET description='mutated' WHERE id='99000000-0000-0000-0000-000000000010';
    -- The prior row is outside the lock, so this is allowed.
  EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL: update outside locked Tehran date rejected: %',SQLERRM;
  END;

  -- Move the row into the closed local day: NEW date check must reject it.
  BEGIN
    UPDATE public.sales SET sold_at='2026-03-20 20:30:00+00'
    WHERE id='99000000-0000-0000-0000-000000000010';
    RAISE EXCEPTION 'FAIL: update into closed Tehran day was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Period is closed' THEN RAISE; END IF;
  END;

  -- Existing row on a closed day cannot be changed or deleted.
  INSERT INTO public.period_locks(id,organization_id,period_start,period_end)
  VALUES ('99000000-0000-0000-0000-000000000003',
          '99000000-0000-0000-0000-000000000004','2026-03-21','2026-03-21');
  INSERT INTO public.sales(id,workspace_type,organization_id,description,amount_minor,currency_code,sold_at)
  VALUES ('99000000-0000-0000-0000-000000000012','personal',NULL,'seed',100,'IRT','2026-03-20 20:30:00+00');
  UPDATE public.sales SET workspace_type='organization',organization_id='99000000-0000-0000-0000-000000000004'
  WHERE id='99000000-0000-0000-0000-000000000012';
  -- The UPDATE is blocked because NEW is in a locked period; the seed row is
  -- removed and reinserted below to exercise OLD-row update/delete checks.
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Period is closed' THEN RAISE; END IF;
END
$test$;

-- Exercise OLD-row update and delete guards using a row inserted before its
-- organization's period was closed.
INSERT INTO public.sales(id,workspace_type,organization_id,description,amount_minor,currency_code,sold_at)
VALUES ('99000000-0000-0000-0000-000000000020','organization',
 '99000000-0000-0000-0000-000000000005','old-row locked',100,'IRT','2026-03-20 20:30:00+00');
INSERT INTO public.period_locks(id,organization_id,period_start,period_end)
VALUES ('99000000-0000-0000-0000-000000000006',
 '99000000-0000-0000-0000-000000000005','2026-03-21','2026-03-21');

DO $test$
BEGIN
  BEGIN
    UPDATE public.sales SET description='must reject' WHERE id='99000000-0000-0000-0000-000000000020';
    RAISE EXCEPTION 'FAIL: update of old locked row was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Period is closed' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM public.sales WHERE id='99000000-0000-0000-0000-000000000020';
    RAISE EXCEPTION 'FAIL: delete of old locked row was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Period is closed' THEN RAISE; END IF;
  END;
END
$test$;

-- Audit insert/update/delete parity on both tables, including old/new row images.
INSERT INTO public.sales(id,workspace_type,description,amount_minor,currency_code,sold_at)
VALUES ('99000000-0000-0000-0000-000000000030','personal','audit sale',10,'IRT','2026-01-01+00');
UPDATE public.sales SET description='audit sale updated' WHERE id='99000000-0000-0000-0000-000000000030';
INSERT INTO public.sale_items(id,sale_id,item_name,quantity)
VALUES ('99000000-0000-0000-0000-000000000031','99000000-0000-0000-0000-000000000030','audit item',1);
UPDATE public.sale_items SET quantity=2 WHERE id='99000000-0000-0000-0000-000000000031';
DELETE FROM public.sale_items WHERE id='99000000-0000-0000-0000-000000000031';
DELETE FROM public.sales WHERE id='99000000-0000-0000-0000-000000000030';

DO $assert$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.audit_log
  WHERE (table_name='sales' AND row_id='99000000-0000-0000-0000-000000000030'
         AND action IN ('INSERT','UPDATE','DELETE'))
     OR (table_name='sale_items' AND row_id='99000000-0000-0000-0000-000000000031'
         AND action IN ('INSERT','UPDATE','DELETE'));
  IF v_count <> 6 THEN RAISE EXCEPTION 'FAIL: expected 6 audit rows, got %',v_count; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE table_name='sales' AND action='UPDATE'
      AND row_id='99000000-0000-0000-0000-000000000030'
      AND old_row->>'description'='audit sale' AND new_row->>'description'='audit sale updated') THEN
    RAISE EXCEPTION 'FAIL: audit old/new image mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.sales WHERE id='99000000-0000-0000-0000-000000000011') THEN
    RAISE EXCEPTION 'FAIL: blocked boundary insert persisted';
  END IF;
  RAISE NOTICE 'PASS: audit triggers captured six mutations with row images; Tehran period lock blocked boundary/old/new row mutations.';
END
$assert$;
