-- Guard every mutation path for sale_items and the active v103 save_sale RPC.
-- REVIEW DRAFT ONLY — never run against Production.
-- Companion to return-exchange-integrity-v2.sql and manager edit compatibility patch.
--
-- The active frontend calls save_sale for both new sales and updates. In addition,
-- authenticated currently has direct INSERT on sale_items and personal DELETE.
-- Parent-sale-first return locking is incomplete unless these paths serialize too.

BEGIN;

CREATE OR REPLACE FUNCTION app_private.guard_sale_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_sale_id uuid;
  v_sale public.sales%rowtype;
  v_lock_key bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.sale_id IS DISTINCT FROM NEW.sale_id THEN
    RAISE EXCEPTION 'Moving a sale item between sales is not allowed';
  END IF;

  v_sale_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.sale_id ELSE NEW.sale_id END;
  v_lock_key := pg_catalog.hashtextextended(v_sale_id::text, 0);

  -- DELETE/UPDATE already hold the target item tuple lock before a row-level
  -- BEFORE trigger runs. Never wait for the sale mutex while holding that tuple:
  -- fail fast if a return/edit owns it, avoiding the FK/row-lock deadlock.
  -- INSERT has no existing tuple lock, so it can safely wait for the mutex.
  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    IF NOT pg_catalog.pg_try_advisory_xact_lock(v_lock_key) THEN
      RAISE EXCEPTION 'Concurrent sale operation; retry';
    END IF;
  ELSE
    PERFORM pg_catalog.pg_advisory_xact_lock(v_lock_key);
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = v_sale_id
  FOR UPDATE;

  -- A cascading item delete can run after its parent sale row has already
  -- been deleted by the same transaction. Allow only that missing-parent case.
  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Parent sale not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.sale_returns r WHERE r.sale_id = v_sale_id
  ) THEN
    RAISE EXCEPTION 'Sale has return history; sale items are immutable';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION app_private.guard_sale_item_mutation()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_sale_item_mutation ON public.sale_items;
CREATE TRIGGER trg_guard_sale_item_mutation
BEFORE INSERT OR UPDATE OR DELETE ON public.sale_items
FOR EACH ROW EXECUTE FUNCTION app_private.guard_sale_item_mutation();

-- Keep save_sale SECURITY INVOKER. The existing RLS policies remain the
-- authorization boundary; this replacement adds a parent lock and blocks
-- updates to any sale with return history, including amount-only quick sales.
CREATE OR REPLACE FUNCTION public.save_sale(
  p_sale jsonb,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_customer jsonb DEFAULT NULL::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_id uuid := (p_sale->>'id')::uuid;
  n int;
  v_cust uuid := nullif(p_sale->>'customer_id','')::uuid;
  v_temp boolean := coalesce((p_sale->>'is_temp_branch')::boolean, false);
  v_home uuid;
  v_existing public.sales%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_id::text, 0)
  );

  IF v_temp THEN
    SELECT b.id INTO v_home
    FROM public.branches b
    WHERE b.id = nullif(p_sale->>'home_branch_id','')::uuid
      AND b.organization_id = nullif(p_sale->>'organization_id','')::uuid;
  END IF;

  IF p_customer IS NOT NULL THEN
    v_cust := (p_customer->>'id')::uuid;
    INSERT INTO public.customers (
      id, workspace_type, seller_user_id, seller_workspace_id,
      organization_id, membership_id, name, phone
    )
    VALUES (
      v_cust, p_customer->>'workspace_type',
      (p_customer->>'seller_user_id')::uuid,
      (p_customer->>'seller_workspace_id')::uuid,
      (p_customer->>'organization_id')::uuid,
      (p_customer->>'membership_id')::uuid,
      btrim(p_customer->>'name'), nullif(btrim(p_customer->>'phone'),'')
    )
    ON CONFLICT (id) DO UPDATE
      SET name = excluded.name, phone = excluded.phone;
  END IF;

  -- Lock before checking history and before changing either the sale or its items.
  SELECT * INTO v_existing
  FROM public.sales
  WHERE id = v_id
  FOR UPDATE;

  IF FOUND THEN
    IF EXISTS (SELECT 1 FROM public.sale_returns r WHERE r.sale_id = v_id) THEN
      RAISE EXCEPTION 'Sale has return history; it cannot be overwritten';
    END IF;

    UPDATE public.sales SET
      description = p_sale->>'description',
      amount_minor = (p_sale->>'amount_minor')::bigint,
      currency_code = p_sale->>'currency_code',
      base_currency_code = p_sale->>'base_currency_code',
      exchange_rate_to_base = (p_sale->>'exchange_rate_to_base')::numeric,
      sold_at = (p_sale->>'sold_at')::timestamptz,
      payment_method = nullif(p_sale->>'payment_method',''),
      customer_id = v_cust
    WHERE id = v_id AND status = 'completed';

    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RAISE EXCEPTION 'Not allowed or sale is void'; END IF;
  ELSE
    INSERT INTO public.sales (
      id, workspace_type, seller_user_id, seller_workspace_id,
      organization_id, membership_id, branch_id, description,
      amount_minor, currency_code, base_currency_code,
      exchange_rate_to_base, sold_at, payment_method, customer_id,
      is_temp_branch, home_branch_id
    )
    VALUES (
      v_id, p_sale->>'workspace_type',
      (p_sale->>'seller_user_id')::uuid,
      (p_sale->>'seller_workspace_id')::uuid,
      (p_sale->>'organization_id')::uuid,
      (p_sale->>'membership_id')::uuid,
      (p_sale->>'branch_id')::uuid,
      p_sale->>'description',
      (p_sale->>'amount_minor')::bigint,
      p_sale->>'currency_code',
      p_sale->>'base_currency_code',
      (p_sale->>'exchange_rate_to_base')::numeric,
      (p_sale->>'sold_at')::timestamptz,
      nullif(p_sale->>'payment_method',''),
      v_cust, v_temp, v_home
    );
  END IF;

  DELETE FROM public.sale_items WHERE sale_id = v_id;

  INSERT INTO public.sale_items (
    sale_id, item_name, item_type, quantity, unit_price_minor,
    discount_minor, tax_minor, line_total_minor, currency_code
  )
  SELECT v_id, x.item_name, x.item_type, x.quantity, x.unit_price_minor,
         coalesce(x.discount_minor,0), coalesce(x.tax_minor,0),
         x.line_total_minor, x.currency_code
  FROM jsonb_to_recordset(coalesce(p_items,'[]'::jsonb)) AS x(
    item_name text, item_type text, quantity numeric, unit_price_minor bigint,
    discount_minor bigint, tax_minor bigint, line_total_minor bigint, currency_code text
  );

  RETURN v_id;
END
$function$;

COMMIT;

-- STAGING ASSERTIONS:
-- 1. save_sale rejects overwriting a personal quick sale after any return history.
-- 2. Direct authenticated sale_items INSERT/DELETE serializes on the parent sale
--    and rejects once return history exists.
-- 3. New-sale save_sale and pre-return sale-item edits still work.
-- 4. Race save_sale/direct item mutation against request_return in both lock orders.
