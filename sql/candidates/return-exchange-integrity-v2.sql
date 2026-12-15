-- SalesApp return / exchange integrity candidate v2
-- STATUS: REVIEW DRAFT ONLY — NOT A DEPLOYABLE MIGRATION.
-- Generated from read-only inspection of Supabase project hdblioqfcudgkgdfwnlh
-- on 2026-12-13. Never execute against Production.
--
-- Intended scope:
--   * One canonical cumulative refund allocator for returns and exchanges.
--   * Parent sales row is the first lock for every reservation/status transition.
--   * Trigger validates persisted allocation without the legacy per-unit multiplication.
--   * Approval revalidates the persisted reservation before changing state.
--   * RPC-only inserts for client roles, after v103 compatibility verification.
--
-- Prerequisites:
--   1. Review and apply the companion seller/manager quick-sale compatibility fix.
--   2. Run this only in a disposable isolated staging database.
--   3. Verify function owners, effective ACLs, RLS, triggers, and side effects.
--   4. Do not treat this file as migration history. Generate a timestamped migration
--      with the Supabase CLI only after staging validation and review.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Canonical allocator
-- Input contract remains v103-compatible:
--   [{sale_item_id, quantity, unit_refund_minor}]
-- unit_refund_minor is accepted for payload compatibility, but never used
-- to calculate refund_total_minor. It is re-derived for display.
-- Output is one normalized row per sale_item_id.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private._allocate_sale_return_items(
  p_sale_id uuid,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.sales%rowtype;
  v_item_count integer;
  v_input_count integer;
  v_existing_amount bigint;
  v_new_amount bigint;
  v_alloc jsonb;
  v_bad boolean;
  v_legacy_amount bigint;
  v_legacy_quantity numeric;
  v_legacy_item uuid;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Invalid return items';
  END IF;

  SELECT * INTO s FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND OR s.status <> 'completed' THEN
    RAISE EXCEPTION 'Sale not found or not returnable';
  END IF;

  SELECT count(*) INTO v_item_count
  FROM public.sale_items si
  WHERE si.sale_id = p_sale_id;

  SELECT count(*) INTO v_input_count
  FROM jsonb_to_recordset(p_items) AS x(
    sale_item_id uuid, quantity numeric, unit_refund_minor bigint
  );

  IF v_input_count <> jsonb_array_length(p_items) THEN
    RAISE EXCEPTION 'Malformed return item payload';
  END IF;

  SELECT coalesce(sum(ri.refund_total_minor), 0)::bigint
    INTO v_existing_amount
  FROM public.sale_return_items ri
  JOIN public.sale_returns r ON r.id = ri.return_id
  WHERE ri.sale_id = p_sale_id
    AND r.status IN ('requested', 'approved', 'completed');

  -- Legacy amount-only sale: preserve the active v103 synthetic-line contract.
  IF v_item_count = 0 THEN
    IF jsonb_array_length(p_items) <> 1 THEN
      RAISE EXCEPTION 'Legacy amount-only return requires one line';
    END IF;

    SELECT x.sale_item_id, x.quantity, x.unit_refund_minor
      INTO v_legacy_item, v_legacy_quantity, v_legacy_amount
    FROM jsonb_to_recordset(p_items) AS x(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    );

    IF v_legacy_item IS NOT NULL
       OR v_legacy_quantity IS DISTINCT FROM 1::numeric
       OR v_legacy_amount IS NULL OR v_legacy_amount <= 0 THEN
      RAISE EXCEPTION 'Invalid legacy amount-only return';
    END IF;

    IF v_existing_amount + v_legacy_amount > s.amount_minor THEN
      RAISE EXCEPTION 'Return amount exceeds remaining sale amount';
    END IF;

    RETURN jsonb_build_array(jsonb_build_object(
      'sale_item_id', NULL,
      'item_name', s.description,
      'quantity', 1,
      'unit_refund_minor', v_legacy_amount,
      'refund_total_minor', v_legacy_amount
    ));
  END IF;

  -- Itemized sale: reject every malformed row; never silently skip.
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS x(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    )
    WHERE x.sale_item_id IS NULL
       OR x.quantity IS NULL OR x.quantity <= 0
       OR x.quantity <> round(x.quantity, 3)
       OR x.unit_refund_minor IS NULL OR x.unit_refund_minor < 0
  ) THEN
    RAISE EXCEPTION 'Invalid itemized return line';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS x(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    )
    LEFT JOIN public.sale_items si
      ON si.id = x.sale_item_id AND si.sale_id = p_sale_id
    WHERE si.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Return item does not belong to sale';
  END IF;

  -- Compute the target cumulative amount per item. Prior requested, approved,
  -- and completed returns reserve both quantity and money. Duplicate input
  -- item IDs are aggregated before allocation.
  WITH incoming AS (
    SELECT x.sale_item_id, sum(x.quantity)::numeric AS requested_quantity
    FROM jsonb_to_recordset(p_items) AS x(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    )
    GROUP BY x.sale_item_id
  ),
  prior AS (
    SELECT ri.sale_item_id,
           sum(ri.quantity)::numeric AS prior_quantity,
           sum(ri.refund_total_minor)::bigint AS prior_amount
    FROM public.sale_return_items ri
    JOIN public.sale_returns r ON r.id = ri.return_id
    WHERE ri.sale_id = p_sale_id
      AND r.status IN ('requested', 'approved', 'completed')
    GROUP BY ri.sale_item_id
  ),
  calculated AS (
    SELECT si.id AS sale_item_id,
           si.item_name,
           si.quantity AS sold_quantity,
           si.line_total_minor,
           i.requested_quantity,
           coalesce(p.prior_quantity, 0)::numeric AS prior_quantity,
           coalesce(p.prior_amount, 0)::bigint AS prior_amount,
           (coalesce(p.prior_quantity, 0)::numeric + i.requested_quantity) AS cumulative_quantity,
           CASE
             WHEN coalesce(p.prior_quantity, 0)::numeric + i.requested_quantity = si.quantity
               THEN si.line_total_minor
             ELSE round(
               si.line_total_minor::numeric
               * (coalesce(p.prior_quantity, 0)::numeric + i.requested_quantity)
               / si.quantity
             )::bigint
           END AS cumulative_target
    FROM incoming i
    JOIN public.sale_items si
      ON si.id = i.sale_item_id AND si.sale_id = p_sale_id
    LEFT JOIN prior p ON p.sale_item_id = si.id
  )
  SELECT
    jsonb_agg(jsonb_build_object(
      'sale_item_id', c.sale_item_id,
      'item_name', c.item_name,
      'quantity', c.requested_quantity,
      'unit_refund_minor', round(c.line_total_minor::numeric / c.sold_quantity)::bigint,
      'refund_total_minor', c.cumulative_target - c.prior_amount
    ) ORDER BY c.sale_item_id),
    coalesce(sum(c.cumulative_target - c.prior_amount), 0)::bigint,
    coalesce(bool_or(
      c.cumulative_quantity > c.sold_quantity
      OR c.cumulative_target < c.prior_amount
      OR c.cumulative_quantity <= c.prior_quantity
    ), false)
  INTO v_alloc, v_new_amount, v_bad
  FROM calculated c;

  IF v_alloc IS NULL OR jsonb_array_length(v_alloc) <>
     (SELECT count(DISTINCT x.sale_item_id)
      FROM jsonb_to_recordset(p_items) AS x(
        sale_item_id uuid, quantity numeric, unit_refund_minor bigint
      )) THEN
    RAISE EXCEPTION 'Could not normalize all return lines';
  END IF;

  IF v_bad THEN
    RAISE EXCEPTION 'Return exceeds remaining quantity or legacy allocation needs reconciliation';
  END IF;

  IF v_existing_amount + v_new_amount > s.amount_minor THEN
    RAISE EXCEPTION 'Return amount exceeds remaining sale amount';
  END IF;

  RETURN v_alloc;
END
$function$;

REVOKE ALL ON FUNCTION app_private._allocate_sale_return_items(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Single authoritative trigger validator
-- The old quantity trigger is removed because it separately locks sale_items.
-- Parent-sale serialization is performed by every supported RPC before insert.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.check_return_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_sale public.sales%rowtype;
  v_item public.sale_items%rowtype;
  v_prior_quantity numeric := 0;
  v_prior_amount bigint := 0;
  v_sale_prior_amount bigint := 0;
  v_target bigint;
  v_expected bigint;
BEGIN
  -- A transaction-scoped advisory mutex is acquired before any sale/item row
  -- lock. This avoids the row-lock/FK-check inversion possible with direct
  -- sale_items DELETE. Supported RPCs already hold it; reacquisition is safe.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.sale_id::text, 0)
  );

  SELECT * INTO v_sale
  FROM public.sales s
  WHERE s.id = NEW.sale_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found';
  END IF;

  IF NEW.quantity IS NULL OR NEW.quantity <= 0
     OR NEW.quantity <> round(NEW.quantity, 3)
     OR NEW.unit_refund_minor IS NULL OR NEW.unit_refund_minor < 0
     OR NEW.refund_total_minor IS NULL OR NEW.refund_total_minor < 0
     OR NEW.currency_code IS DISTINCT FROM v_sale.currency_code THEN
    RAISE EXCEPTION 'Invalid return allocation fields';
  END IF;

  SELECT coalesce(sum(ri.refund_total_minor), 0)::bigint
    INTO v_sale_prior_amount
  FROM public.sale_return_items ri
  JOIN public.sale_returns r ON r.id = ri.return_id
  WHERE ri.sale_id = NEW.sale_id
    AND r.status IN ('requested', 'approved', 'completed')
    AND ri.id IS DISTINCT FROM NEW.id;

  IF NEW.sale_item_id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.sale_items si WHERE si.sale_id = NEW.sale_id
    ) THEN
      RAISE EXCEPTION 'Itemized sale requires a sale item reference';
    END IF;

    IF NEW.quantity IS DISTINCT FROM 1::numeric
       OR NEW.refund_total_minor IS DISTINCT FROM NEW.unit_refund_minor THEN
      RAISE EXCEPTION 'Invalid legacy amount-only allocation';
    END IF;

    IF v_sale_prior_amount + NEW.refund_total_minor > v_sale.amount_minor THEN
      RAISE EXCEPTION 'Refund exceeds sale amount';
    END IF;

    RETURN NEW;
  END IF;

  SELECT * INTO v_item
  FROM public.sale_items si
  WHERE si.id = NEW.sale_item_id
    AND si.sale_id = NEW.sale_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale item not found';
  END IF;

  -- unit_refund_minor is retained only for old UI display compatibility.
  IF NEW.unit_refund_minor IS DISTINCT FROM
       round(v_item.line_total_minor::numeric / v_item.quantity)::bigint THEN
    RAISE EXCEPTION 'Invalid display unit refund';
  END IF;

  SELECT coalesce(sum(ri.quantity), 0)::numeric,
         coalesce(sum(ri.refund_total_minor), 0)::bigint
    INTO v_prior_quantity, v_prior_amount
  FROM public.sale_return_items ri
  JOIN public.sale_returns r ON r.id = ri.return_id
  WHERE ri.sale_item_id = NEW.sale_item_id
    AND ri.sale_id = NEW.sale_id
    AND r.status IN ('requested', 'approved', 'completed')
    AND ri.id IS DISTINCT FROM NEW.id;

  IF v_prior_quantity + NEW.quantity > v_item.quantity THEN
    RAISE EXCEPTION 'Return quantity exceeds sold quantity';
  END IF;

  IF v_prior_quantity + NEW.quantity = v_item.quantity THEN
    v_target := v_item.line_total_minor;
  ELSE
    v_target := round(
      v_item.line_total_minor::numeric
      * (v_prior_quantity + NEW.quantity)
      / v_item.quantity
    )::bigint;
  END IF;

  v_expected := v_target - v_prior_amount;

  IF v_expected < 0 THEN
    RAISE EXCEPTION 'Legacy return allocation exceeds cumulative target; reconcile history';
  END IF;

  IF NEW.refund_total_minor IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'Refund total does not match cumulative allocation';
  END IF;

  IF v_sale_prior_amount + NEW.refund_total_minor > v_sale.amount_minor THEN
    RAISE EXCEPTION 'Refund exceeds sale amount';
  END IF;

  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS trg_check_return_quantity ON public.sale_return_items;
-- Keep the existing trg_check_return_amount trigger; its function body is replaced above.

-- ---------------------------------------------------------------------------
-- 3. Approval-time revalidation
-- Requested rows reserve quantity and amount. Rejection releases the reservation.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private._assert_sale_return_integrity(p_sale_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.sales%rowtype;
  v_item_count integer;
  v_reserved_amount bigint;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  SELECT count(*) INTO v_item_count
  FROM public.sale_items si WHERE si.sale_id = p_sale_id;

  SELECT coalesce(sum(ri.refund_total_minor), 0)::bigint
    INTO v_reserved_amount
  FROM public.sale_return_items ri
  JOIN public.sale_returns r ON r.id = ri.return_id
  WHERE ri.sale_id = p_sale_id
    AND r.status IN ('requested', 'approved', 'completed');

  IF v_reserved_amount > s.amount_minor THEN
    RAISE EXCEPTION 'Existing returns exceed sale amount; reconcile history';
  END IF;

  IF v_item_count = 0 THEN
    IF EXISTS (
      SELECT 1
      FROM public.sale_return_items ri
      JOIN public.sale_returns r ON r.id = ri.return_id
      WHERE ri.sale_id = p_sale_id
        AND r.status IN ('requested', 'approved', 'completed')
        AND (ri.sale_item_id IS NOT NULL
             OR ri.quantity <> 1
             OR ri.refund_total_minor <> ri.unit_refund_minor)
    ) THEN
      RAISE EXCEPTION 'Invalid legacy amount-only return history';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.sale_return_items ri
      JOIN public.sale_returns r ON r.id = ri.return_id
      LEFT JOIN public.sale_items si
        ON si.id = ri.sale_item_id AND si.sale_id = ri.sale_id
      WHERE ri.sale_id = p_sale_id
        AND r.status IN ('requested', 'approved', 'completed')
        AND (ri.sale_item_id IS NULL OR si.id IS NULL
             OR ri.quantity <= 0 OR ri.quantity <> round(ri.quantity, 3)
             OR ri.refund_total_minor < 0)
    ) THEN
      RAISE EXCEPTION 'Invalid itemized return history';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.sale_items si
      LEFT JOIN (
        SELECT ri.sale_item_id,
               sum(ri.quantity)::numeric AS reserved_quantity,
               sum(ri.refund_total_minor)::bigint AS reserved_amount
        FROM public.sale_return_items ri
        JOIN public.sale_returns r ON r.id = ri.return_id
        WHERE ri.sale_id = p_sale_id
          AND r.status IN ('requested', 'approved', 'completed')
        GROUP BY ri.sale_item_id
      ) a ON a.sale_item_id = si.id
      WHERE si.sale_id = p_sale_id
        AND (coalesce(a.reserved_quantity, 0) > si.quantity
             OR coalesce(a.reserved_amount, 0) > si.line_total_minor)
    ) THEN
      RAISE EXCEPTION 'Existing returns exceed item quantity or line total; reconcile history';
    END IF;

    -- Validate historical reservations by aggregate, not reconstructed chronology.
    -- created_at defaults to now(), which is transaction-start time and can be
    -- earlier for a transaction that waited longer on the parent-sale lock.
    -- The parent-sale lock serializes new allocations; their persisted aggregate
    -- quantity/refund is therefore authoritative, while timestamp ordering is not.
    IF EXISTS (
      SELECT 1
      FROM (
        SELECT ri.sale_item_id,
               sum(ri.quantity)::numeric AS cumulative_quantity,
               sum(ri.refund_total_minor)::bigint AS cumulative_refund,
               max(si.quantity)::numeric AS sold_quantity,
               max(si.line_total_minor)::bigint AS line_total_minor
        FROM public.sale_return_items ri
        JOIN public.sale_returns r ON r.id = ri.return_id
        JOIN public.sale_items si
          ON si.id = ri.sale_item_id AND si.sale_id = ri.sale_id
        WHERE ri.sale_id = p_sale_id
          AND r.status IN ('requested', 'approved', 'completed')
        GROUP BY ri.sale_item_id
      ) h
      WHERE h.cumulative_quantity > h.sold_quantity
         OR h.cumulative_refund <>
              CASE WHEN h.cumulative_quantity = h.sold_quantity
                   THEN h.line_total_minor
                   ELSE round(
                     h.line_total_minor::numeric
                     * h.cumulative_quantity / h.sold_quantity
                   )::bigint
              END
    ) THEN
      RAISE EXCEPTION 'Historical return allocation mismatch; reconcile before approval';
    END IF;
  END IF;
END
$function$;

REVOKE ALL ON FUNCTION app_private._assert_sale_return_integrity(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_private.check_return_amount()
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Parent-sale-first exchange application
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private._exchange_apply(p_return uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sale_id uuid;
  r public.sale_returns%rowtype;
  s public.sales%rowtype;
  v_new uuid := gen_random_uuid();
  v_total bigint;
  v_refund bigint;
  v_desc text;
BEGIN
  SELECT sr.sale_id INTO v_sale_id
  FROM public.sale_returns sr
  WHERE sr.id = p_return;

  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Canonical order: advisory sale mutex, parent sale row, then return row.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_sale_id::text, 0)
  );

  SELECT * INTO s
  FROM public.sales
  WHERE id = v_sale_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  SELECT * INTO r
  FROM public.sale_returns
  WHERE id = p_return
  FOR UPDATE;

  IF NOT FOUND OR r.sale_id <> s.id OR r.exchange_items IS NULL THEN
    RETURN NULL;
  END IF;

  IF r.exchange_sale_id IS NOT NULL THEN
    RETURN r.exchange_sale_id;
  END IF;

  IF r.status NOT IN ('approved', 'completed') THEN
    RAISE EXCEPTION 'Return not approved';
  END IF;

  PERFORM app_private._assert_sale_return_integrity(s.id);

  IF jsonb_typeof(r.exchange_items) <> 'array'
     OR jsonb_array_length(r.exchange_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Invalid persisted exchange items';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(r.exchange_items) AS x(
      item_name text, item_type text, quantity numeric,
      unit_price_minor bigint, line_total_minor bigint
    )
    WHERE nullif(btrim(x.item_name), '') IS NULL
       OR (x.item_type IS NOT NULL AND x.item_type NOT IN ('product', 'service'))
       OR x.quantity IS NULL OR x.quantity <= 0
       OR x.quantity <> round(x.quantity, 3)
       OR x.unit_price_minor IS NULL OR x.unit_price_minor < 0
       OR x.line_total_minor IS NULL OR x.line_total_minor < 0
       OR x.line_total_minor::numeric <> round(x.quantity * x.unit_price_minor)
  ) THEN
    RAISE EXCEPTION 'Invalid persisted exchange items';
  END IF;

  SELECT coalesce(sum(x.line_total_minor), 0)::bigint,
         string_agg(x.item_name, '، ')
    INTO v_total, v_desc
  FROM jsonb_to_recordset(r.exchange_items) AS x(
    item_name text, item_type text, quantity numeric,
    unit_price_minor bigint, line_total_minor bigint
  );

  SELECT coalesce(sum(ri.refund_total_minor), 0)::bigint
    INTO v_refund
  FROM public.sale_return_items ri
  WHERE ri.return_id = r.id;

  IF v_total <= 0 THEN RAISE EXCEPTION 'Exchange total must be positive'; END IF;

  INSERT INTO public.sales (
    id, workspace_type, seller_user_id, seller_workspace_id,
    organization_id, membership_id, branch_id, description,
    amount_minor, currency_code, base_currency_code,
    exchange_rate_to_base, sold_at, payment_method, customer_id,
    is_temp_branch, home_branch_id
  )
  VALUES (
    v_new, s.workspace_type, s.seller_user_id, s.seller_workspace_id,
    s.organization_id, s.membership_id, s.branch_id,
    left('تعویض: ' || coalesce(v_desc, ''), 120),
    v_total, s.currency_code, s.base_currency_code,
    s.exchange_rate_to_base, now(), s.payment_method, s.customer_id,
    s.is_temp_branch, s.home_branch_id
  );

  INSERT INTO public.sale_items (
    sale_id, item_name, item_type, quantity, unit_price_minor,
    discount_minor, tax_minor, line_total_minor, currency_code
  )
  SELECT v_new, x.item_name, coalesce(nullif(x.item_type, ''), 'product'), x.quantity, x.unit_price_minor,
         0, 0, x.line_total_minor, s.currency_code
  FROM jsonb_to_recordset(r.exchange_items) AS x(
    item_name text, item_type text, quantity numeric,
    unit_price_minor bigint, line_total_minor bigint
  );

  UPDATE public.sale_returns
  SET exchange_sale_id = v_new,
      exchange_diff_minor = v_total - v_refund
  WHERE id = r.id;

  RETURN v_new;
END
$function$;

REVOKE ALL ON FUNCTION app_private._exchange_apply(uuid)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Return creation RPC
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.request_return(
  p_sale_id uuid,
  p_reason text,
  p_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  s public.sales%rowtype;
  v_status text;
  v_id uuid := gen_random_uuid();
  v_alloc jsonb;
BEGIN
  v_role := app_private._return_auth(p_sale_id);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_sale_id::text, 0)
  );

  SELECT * INTO s
  FROM public.sales
  WHERE id = p_sale_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  -- Re-authorize after any lock wait.
  v_role := app_private._return_auth(p_sale_id);

  IF s.status <> 'completed' THEN RAISE EXCEPTION 'Sale not found'; END IF;

  v_alloc := app_private._allocate_sale_return_items(p_sale_id, p_items);

  v_status := CASE
    WHEN v_role = 'self' THEN 'completed'
    WHEN v_role = 'manager' THEN 'approved'
    ELSE 'requested'
  END;

  INSERT INTO public.sale_returns (
    id, sale_id, created_by, reason, status, reviewed_by, reviewed_at
  )
  VALUES (
    v_id, p_sale_id, auth.uid(), nullif(btrim(p_reason), ''), v_status,
    CASE WHEN v_status <> 'requested' THEN auth.uid() END,
    CASE WHEN v_status <> 'requested' THEN now() END
  );

  INSERT INTO public.sale_return_items (
    return_id, sale_id, sale_item_id, item_name, quantity,
    unit_refund_minor, refund_total_minor, currency_code
  )
  SELECT v_id, p_sale_id, x.sale_item_id, x.item_name, x.quantity,
         x.unit_refund_minor, x.refund_total_minor, s.currency_code
  FROM jsonb_to_recordset(v_alloc) AS x(
    sale_item_id uuid, item_name text, quantity numeric,
    unit_refund_minor bigint, refund_total_minor bigint
  );

  PERFORM app_private._assert_sale_return_integrity(p_sale_id);
  RETURN v_id;
END
$function$;

-- ---------------------------------------------------------------------------
-- 6. Exchange creation RPC
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.exchange_sale(
  p_sale_id uuid,
  p_return_items jsonb,
  p_new_items jsonb,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  s public.sales%rowtype;
  v_status text;
  v_id uuid := gen_random_uuid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_alloc jsonb;
  v_new jsonb;
  v_total bigint;
  v_refund bigint;
  v_sale uuid;
BEGIN
  v_role := app_private._return_auth(p_sale_id);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_sale_id::text, 0)
  );

  SELECT * INTO s
  FROM public.sales
  WHERE id = p_sale_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  v_role := app_private._return_auth(p_sale_id);

  IF s.status <> 'completed' THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF s.workspace_type <> 'organization' THEN
    RAISE EXCEPTION 'Exchange is for organization sales';
  END IF;
  IF v_role NOT IN ('seller', 'manager') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 300 THEN
    RAISE EXCEPTION 'Reason required';
  END IF;

  v_alloc := app_private._allocate_sale_return_items(p_sale_id, p_return_items);

  IF p_new_items IS NULL OR jsonb_typeof(p_new_items) <> 'array'
     OR jsonb_array_length(p_new_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'No new items';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_new_items) AS x(
      item_name text, item_type text, quantity numeric, unit_price_minor bigint
    )
    WHERE nullif(btrim(x.item_name), '') IS NULL
       OR char_length(x.item_name) > 120
       OR (x.item_type IS NOT NULL AND x.item_type NOT IN ('product', 'service'))
       OR x.quantity IS NULL OR x.quantity <= 0
       OR x.quantity <> round(x.quantity, 3)
       OR x.unit_price_minor IS NULL OR x.unit_price_minor < 0
       OR x.unit_price_minor > 100000000000
  ) THEN
    RAISE EXCEPTION 'Invalid new exchange items';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
           'item_name', btrim(x.item_name),
           'item_type', coalesce(nullif(x.item_type, ''), 'product'),
           'quantity', x.quantity,
           'unit_price_minor', x.unit_price_minor,
           'line_total_minor', round(x.quantity * x.unit_price_minor)::bigint
         )),
         coalesce(sum(round(x.quantity * x.unit_price_minor)::bigint), 0)::bigint
    INTO v_new, v_total
  FROM jsonb_to_recordset(p_new_items) AS x(
    item_name text, item_type text, quantity numeric, unit_price_minor bigint
  );

  IF v_total <= 0 THEN RAISE EXCEPTION 'New items total must be positive'; END IF;

  SELECT coalesce(sum((x->>'refund_total_minor')::bigint), 0)::bigint
    INTO v_refund
  FROM jsonb_array_elements(v_alloc) AS x;

  v_status := CASE WHEN v_role = 'manager' THEN 'approved' ELSE 'requested' END;

  INSERT INTO public.sale_returns (
    id, sale_id, created_by, reason, status, reviewed_by, reviewed_at, exchange_items
  )
  VALUES (
    v_id, p_sale_id, auth.uid(), 'تعویض: ' || v_reason, v_status,
    CASE WHEN v_status <> 'requested' THEN auth.uid() END,
    CASE WHEN v_status <> 'requested' THEN now() END, v_new
  );

  INSERT INTO public.sale_return_items (
    return_id, sale_id, sale_item_id, item_name, quantity,
    unit_refund_minor, refund_total_minor, currency_code
  )
  SELECT v_id, p_sale_id, x.sale_item_id, x.item_name, x.quantity,
         x.unit_refund_minor, x.refund_total_minor, s.currency_code
  FROM jsonb_to_recordset(v_alloc) AS x(
    sale_item_id uuid, item_name text, quantity numeric,
    unit_refund_minor bigint, refund_total_minor bigint
  );

  PERFORM app_private._assert_sale_return_integrity(p_sale_id);

  IF v_status = 'approved' THEN
    v_sale := app_private._exchange_apply(v_id);
  END IF;

  UPDATE public.sale_returns
  SET exchange_diff_minor = v_total - v_refund
  WHERE id = v_id;

  RETURN jsonb_build_object(
    'return_id', v_id, 'status', v_status, 'refund_minor', v_refund,
    'new_total_minor', v_total, 'diff_minor', v_total - v_refund,
    'new_sale_id', v_sale
  );
END
$function$;

-- ---------------------------------------------------------------------------
-- 7. Review RPC: parent sale lock first, return lock second
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.review_return(
  p_return_id uuid,
  p_decision text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sale_id uuid;
  r public.sale_returns%rowtype;
  s public.sales%rowtype;
  v_uid uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT sr.sale_id INTO v_sale_id
  FROM public.sale_returns sr
  WHERE sr.id = p_return_id;

  IF NOT FOUND THEN RAISE EXCEPTION 'Return not pending'; END IF;

  -- Canonical lock order: advisory sale mutex, sale row, then return row.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_sale_id::text, 0)
  );

  SELECT * INTO s
  FROM public.sales
  WHERE id = v_sale_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  SELECT * INTO r
  FROM public.sale_returns
  WHERE id = p_return_id
  FOR UPDATE;

  IF NOT FOUND OR r.sale_id <> s.id OR r.status <> 'requested' THEN
    RAISE EXCEPTION 'Return not pending';
  END IF;

  IF s.workspace_type <> 'organization'
     OR NOT app_private.can_access_org_branch(s.organization_id, s.branch_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  -- A rejection releases its reservation. An approval must prove that the
  -- complete persisted active reservation is still within sale/item caps.
  IF p_decision = 'approve' THEN
    PERFORM app_private._assert_sale_return_integrity(s.id);
  END IF;

  UPDATE public.sale_returns
  SET status = CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  WHERE id = p_return_id;

  IF r.exchange_items IS NOT NULL THEN
    IF p_decision = 'approve' THEN
      PERFORM app_private._exchange_apply(p_return_id);
    END IF;

    SELECT m.user_id INTO v_uid
    FROM public.organization_memberships m
    WHERE m.id = s.membership_id;

    IF v_uid IS NOT NULL AND v_uid <> auth.uid() THEN
      PERFORM app_private._notify(
        ARRAY[v_uid],
        CASE WHEN p_decision = 'approve'
             THEN 'تعویض کالا تأیید و فروش جدید ثبت شد.'
             ELSE 'تعویض کالا رد شد.' END
        || ' (' || left(s.description, 40) || ')',
        'exchange',
        p_return_id::text
      );
    END IF;
  END IF;

  RETURN true;
END
$function$;

-- ---------------------------------------------------------------------------
-- 8. RPC-only client writes
-- Confirm the exact active v103 client uses RPCs for these inserts before
-- applying this block in staging. Existing SELECT policies are preserved.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS sale_returns_insert_authorized ON public.sale_returns;
DROP POLICY IF EXISTS sale_return_items_insert_authorized ON public.sale_return_items;

REVOKE INSERT ON TABLE public.sale_returns
  FROM PUBLIC, anon, authenticated;
REVOKE INSERT ON TABLE public.sale_return_items
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.request_return(uuid, text, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_return(uuid, text, jsonb)
  TO authenticated;

REVOKE ALL ON FUNCTION public.exchange_sale(uuid, jsonb, jsonb, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exchange_sale(uuid, jsonb, jsonb, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.review_return(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_return(uuid, text)
  TO authenticated;

COMMIT;

-- POST-APPLY STAGING ASSERTIONS (run separately as read-only checks):
-- 1. Verify function owners and effective ACLs, including PUBLIC inheritance.
-- 2. Verify SELECT policies remain and no client INSERT policy remains.
-- 3. Verify the only return-item validation trigger is trg_check_return_amount.
-- 4. Run all cases in sql/tests/return-exchange-staging-runbook.md.
-- 5. Do not mark PASS until two-session concurrency, v103 browser, and rollback-side
--    effect tests have evidence attached.
