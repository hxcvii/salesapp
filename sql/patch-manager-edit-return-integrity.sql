-- SalesApp safety patch — manager edit must not delete items referenced by returns.
-- PREPARED ONLY: this file has NOT been executed against Supabase Production.
-- Apply only after reviewing this exact function against the live definition and taking a backup.
BEGIN;

-- Seller edit: apply the same item-integrity rules as manager edit.
-- This RPC is SECURITY DEFINER, so database constraints alone are not enough:
-- they do not enforce currency consistency or the line-total calculation.
CREATE OR REPLACE FUNCTION public.edit_org_sale_v2(
  p_sale_id uuid,
  p_branch_id uuid,
  p_description text,
  p_amount_minor bigint,
  p_items jsonb,
  p_customer jsonb DEFAULT NULL::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.sales%rowtype;
  m public.organization_memberships%rowtype;
  v_branch uuid;
  v_temp boolean;
  v_home uuid;
  v_own boolean;
  v_sum bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO s FROM public.sales WHERE id = p_sale_id FOR UPDATE;
  IF NOT FOUND OR s.workspace_type <> 'organization' THEN RAISE EXCEPTION 'Sale not found'; END IF;
  SELECT * INTO m FROM public.organization_memberships WHERE id = s.membership_id;
  IF m.user_id IS DISTINCT FROM auth.uid() OR m.status <> 'approved' THEN
    RAISE EXCEPTION 'Only the seller can edit this sale';
  END IF;
  IF s.status <> 'completed' THEN RAISE EXCEPTION 'Sale is void'; END IF;
  IF s.invoice_no IS NOT NULL THEN RAISE EXCEPTION 'Invoice already issued'; END IF;
  IF s.created_at < now() - interval '24 hours' THEN RAISE EXCEPTION 'Edit window has passed'; END IF;
  IF EXISTS (SELECT 1 FROM public.sale_returns r WHERE r.sale_id = s.id) THEN RAISE EXCEPTION 'Sale has a return'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.period_locks l
    WHERE l.organization_id = s.organization_id
      AND (s.sold_at AT TIME ZONE 'Asia/Tehran')::date BETWEEN l.period_start AND l.period_end
  ) THEN RAISE EXCEPTION 'Period is closed'; END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Invalid items';
  END IF;

  -- v103 quick-sale edits intentionally send []. Permit this only when the
  -- original sale has no item rows; never turn an itemized sale into an
  -- amount-only sale by sending an empty array.
  IF jsonb_array_length(p_items) = 0 THEN
    IF EXISTS (SELECT 1 FROM public.sale_items i WHERE i.sale_id = s.id) THEN
      RAISE EXCEPTION 'Items required for itemized sale';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_items) AS x(
        item_name text, item_type text, quantity numeric, unit_price_minor bigint,
        discount_minor bigint, tax_minor bigint, line_total_minor bigint, currency_code text
      )
      WHERE nullif(btrim(x.item_name), '') IS NULL
         OR x.item_type IS NULL OR x.item_type NOT IN ('product', 'service')
         OR x.quantity IS NULL OR x.quantity <= 0
         OR x.unit_price_minor IS NULL OR x.unit_price_minor < 0
         OR coalesce(x.discount_minor, 0) < 0
         OR coalesce(x.tax_minor, 0) < 0
         OR x.line_total_minor IS NULL OR x.line_total_minor < 0
         OR x.currency_code IS DISTINCT FROM s.currency_code
         OR coalesce(x.discount_minor, 0) > floor(x.quantity * x.unit_price_minor)
         OR x.line_total_minor::numeric <>
              round(x.quantity * x.unit_price_minor)
              - coalesce(x.discount_minor, 0)
              + coalesce(x.tax_minor, 0)
    ) THEN RAISE EXCEPTION 'Invalid sale item'; END IF;

    SELECT coalesce(sum(x.line_total_minor), 0) INTO v_sum
    FROM jsonb_to_recordset(p_items) AS x(line_total_minor bigint);
    IF v_sum <> p_amount_minor THEN RAISE EXCEPTION 'Items do not match amount'; END IF;
  END IF;

  v_branch := s.branch_id;
  v_temp := s.is_temp_branch;
  v_home := s.home_branch_id;
  IF p_branch_id IS NOT NULL AND p_branch_id IS DISTINCT FROM s.branch_id THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id AND b.organization_id = s.organization_id
    ) THEN RAISE EXCEPTION 'Invalid section'; END IF;
    v_branch := p_branch_id;
    v_own := EXISTS (
      SELECT 1 FROM public.membership_branches mb
      WHERE mb.membership_id = m.id AND mb.branch_id = p_branch_id
    );
    IF v_own THEN
      v_temp := false;
      v_home := NULL;
    ELSE
      v_temp := true;
      v_home := coalesce(
        s.home_branch_id,
        (SELECT mb.branch_id FROM public.membership_branches mb
         WHERE mb.membership_id = m.id ORDER BY mb.branch_id LIMIT 1)
      );
    END IF;
  END IF;

  UPDATE public.sales SET
    description = coalesce(nullif(btrim(p_description), ''), description),
    amount_minor = p_amount_minor,
    branch_id = v_branch,
    is_temp_branch = v_temp,
    home_branch_id = v_home,
    customer_id = app_private._sale_customer(s.organization_id, m.id, p_customer, s.id, s.customer_id),
    edited_at = now(),
    edited_by = auth.uid()
  WHERE id = s.id;

  IF jsonb_array_length(p_items) > 0 THEN
    DELETE FROM public.sale_items WHERE sale_id = s.id;
    INSERT INTO public.sale_items (
      sale_id, item_name, item_type, quantity, unit_price_minor,
      discount_minor, tax_minor, line_total_minor, currency_code
    )
    SELECT s.id, x.item_name, x.item_type, x.quantity, x.unit_price_minor,
           coalesce(x.discount_minor, 0), coalesce(x.tax_minor, 0),
           x.line_total_minor, x.currency_code
    FROM jsonb_to_recordset(p_items) AS x(
      item_name text, item_type text, quantity numeric, unit_price_minor bigint,
      discount_minor bigint, tax_minor bigint, line_total_minor bigint, currency_code text
    );
  END IF;
  RETURN s.id;
END
$function$;

-- Server-side return cap shared by normal returns and exchanges.
-- Caller must hold SELECT ... FOR UPDATE on the parent sales row.
CREATE OR REPLACE FUNCTION app_private._validate_sale_return_items(
  p_sale_id uuid,
  p_items jsonb
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.sales%rowtype;
  v_existing_amount bigint;
  v_incoming_amount bigint;
  v_item_count integer;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No items selected';
  END IF;

  SELECT * INTO s FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  SELECT count(*) INTO v_item_count FROM public.sale_items i WHERE i.sale_id = p_sale_id;

  SELECT coalesce(sum(ri.refund_total_minor), 0)::bigint
    INTO v_existing_amount
  FROM public.sale_return_items ri
  JOIN public.sale_returns r ON r.id = ri.return_id
  WHERE ri.sale_id = p_sale_id
    AND r.status IN ('requested', 'approved', 'completed');

  IF v_item_count = 0 THEN
    -- Legacy amount-only sale: the UI sends one synthetic line with no sale_item_id.
    IF jsonb_array_length(p_items) <> 1 OR EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_items) AS x(
        sale_item_id uuid, quantity numeric, unit_refund_minor bigint
      )
      WHERE x.sale_item_id IS NOT NULL
         OR x.quantity IS DISTINCT FROM 1::numeric
         OR x.unit_refund_minor IS NULL
         OR x.unit_refund_minor <= 0
    ) THEN
      RAISE EXCEPTION 'Invalid legacy return item';
    END IF;

    SELECT coalesce(sum(round(x.quantity * x.unit_refund_minor)::bigint), 0)::bigint
      INTO v_incoming_amount
    FROM jsonb_to_recordset(p_items) AS x(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    );
  ELSE
    IF EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_items) AS x(
        sale_item_id uuid, quantity numeric, unit_refund_minor bigint
      )
      LEFT JOIN public.sale_items si
        ON si.id = x.sale_item_id AND si.sale_id = p_sale_id
      WHERE x.sale_item_id IS NULL
         OR si.id IS NULL
         OR x.quantity IS NULL OR x.quantity <= 0
         OR x.unit_refund_minor IS NULL OR x.unit_refund_minor < 0
         OR x.unit_refund_minor IS DISTINCT FROM
              round(si.line_total_minor::numeric / nullif(si.quantity, 0))::bigint
    ) THEN
      RAISE EXCEPTION 'Invalid return item';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM (
        SELECT x.sale_item_id,
               sum(x.quantity) AS requested_quantity,
               sum(round(x.quantity * x.unit_refund_minor)::bigint) AS requested_amount
        FROM jsonb_to_recordset(p_items) AS x(
          sale_item_id uuid, quantity numeric, unit_refund_minor bigint
        )
        GROUP BY x.sale_item_id
      ) requested
      JOIN public.sale_items si
        ON si.id = requested.sale_item_id AND si.sale_id = p_sale_id
      WHERE requested.requested_quantity >
        si.quantity - coalesce((
          SELECT sum(ri.quantity)
          FROM public.sale_return_items ri
          JOIN public.sale_returns r ON r.id = ri.return_id
          WHERE ri.sale_item_id = si.id
            AND r.status IN ('requested', 'approved', 'completed')
        ), 0)
         OR requested.requested_amount >
        si.line_total_minor - coalesce((
          SELECT sum(ri.refund_total_minor)
          FROM public.sale_return_items ri
          JOIN public.sale_returns r ON r.id = ri.return_id
          WHERE ri.sale_item_id = si.id
            AND r.status IN ('requested', 'approved', 'completed')
        ), 0)
    ) THEN
      RAISE EXCEPTION 'Return quantity exceeds remaining';
    END IF;

    SELECT coalesce(sum(round(x.quantity * x.unit_refund_minor)::bigint), 0)::bigint
      INTO v_incoming_amount
    FROM jsonb_to_recordset(p_items) AS x(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    );
  END IF;

  IF v_incoming_amount <= 0
     OR v_incoming_amount > s.amount_minor - v_existing_amount THEN
    RAISE EXCEPTION 'Return amount exceeds remaining';
  END IF;

  RETURN v_incoming_amount;
END
$function$;

REVOKE ALL ON FUNCTION app_private._validate_sale_return_items(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

-- Serialize exchange creation with both seller and manager sale edits.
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
  x record;
  v_name text;
  n integer := 0;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_new jsonb;
  v_total bigint;
  v_refund bigint := 0;
  v_sale uuid;
BEGIN
  -- Authorize before exposing sale state, then lock and re-check after waiting.
  v_role := app_private._return_auth(p_sale_id);
  SELECT * INTO s FROM public.sales WHERE id = p_sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
  v_role := app_private._return_auth(p_sale_id);
  IF s.status <> 'completed' THEN RAISE EXCEPTION 'Sale not found'; END IF;

  PERFORM app_private._validate_sale_return_items(p_sale_id, p_return_items);
  IF s.workspace_type <> 'organization' THEN RAISE EXCEPTION 'Exchange is for organization sales'; END IF;
  IF v_role NOT IN ('seller', 'manager') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 300 THEN RAISE EXCEPTION 'Reason required'; END IF;
  IF p_new_items IS NULL OR jsonb_typeof(p_new_items) <> 'array'
     OR jsonb_array_length(p_new_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'No new items';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_new_items) AS t(item_name text, quantity numeric, unit_price_minor bigint)
    WHERE btrim(coalesce(t.item_name, '')) = ''
       OR char_length(t.item_name) > 120
       OR t.quantity IS NULL OR t.quantity <= 0 OR t.quantity > 9999
       OR t.unit_price_minor IS NULL OR t.unit_price_minor < 0
       OR t.unit_price_minor > 100000000000
  ) THEN RAISE EXCEPTION 'Invalid new items'; END IF;

  SELECT jsonb_agg(jsonb_build_object(
           'item_name', btrim(t.item_name),
           'item_type', coalesce(nullif(t.item_type, ''), 'product'),
           'quantity', t.quantity,
           'unit_price_minor', t.unit_price_minor,
           'line_total_minor', round(t.quantity * t.unit_price_minor)::bigint
         )),
         coalesce(sum(round(t.quantity * t.unit_price_minor)::bigint), 0)
    INTO v_new, v_total
  FROM jsonb_to_recordset(p_new_items) AS t(
    item_name text, item_type text, quantity numeric, unit_price_minor bigint
  );
  IF v_total <= 0 THEN RAISE EXCEPTION 'New items total must be positive'; END IF;

  v_status := CASE WHEN v_role = 'manager' THEN 'approved' ELSE 'requested' END;
  INSERT INTO public.sale_returns (
    id, sale_id, created_by, reason, status, reviewed_by, reviewed_at, exchange_items
  )
  VALUES (
    v_id, p_sale_id, auth.uid(), 'تعویض: ' || v_reason, v_status,
    CASE WHEN v_status <> 'requested' THEN auth.uid() END,
    CASE WHEN v_status <> 'requested' THEN now() END, v_new
  );

  FOR x IN
    SELECT * FROM jsonb_to_recordset(coalesce(p_return_items, '[]'::jsonb))
      AS t(sale_item_id uuid, quantity numeric, unit_refund_minor bigint)
  LOOP
    IF x.quantity IS NULL OR x.quantity <= 0
       OR x.unit_refund_minor IS NULL OR x.unit_refund_minor < 0 THEN
      CONTINUE;
    END IF;
    IF x.sale_item_id IS NULL THEN
      v_name := s.description;
    ELSE
      SELECT item_name INTO v_name
      FROM public.sale_items
      WHERE id = x.sale_item_id AND sale_id = p_sale_id;
    END IF;
    INSERT INTO public.sale_return_items (
      return_id, sale_id, sale_item_id, item_name, quantity,
      unit_refund_minor, refund_total_minor, currency_code
    )
    VALUES (
      v_id, p_sale_id, x.sale_item_id, coalesce(v_name, s.description),
      x.quantity, x.unit_refund_minor,
      round(x.quantity * x.unit_refund_minor)::bigint, s.currency_code
    );
    v_refund := v_refund + round(x.quantity * x.unit_refund_minor)::bigint;
    n := n + 1;
  END LOOP;

  IF n = 0 THEN RAISE EXCEPTION 'No items selected'; END IF;
  IF v_status = 'approved' THEN v_sale := app_private._exchange_apply(v_id); END IF;
  UPDATE public.sale_returns SET exchange_diff_minor = v_total - v_refund WHERE id = v_id;
  RETURN jsonb_build_object(
    'return_id', v_id, 'status', v_status, 'refund_minor', v_refund,
    'new_total_minor', v_total, 'diff_minor', v_total - v_refund, 'new_sale_id', v_sale
  );
END
$function$;

-- Serialize return creation with both seller and manager sale edits.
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
  x record;
  v_name text;
  n integer := 0;
BEGIN
  -- Authorize before exposing sale state, then lock and re-check after waiting.
  -- All return/edit paths serialize on this parent row.
  v_role := app_private._return_auth(p_sale_id);
  SELECT * INTO s FROM public.sales WHERE id = p_sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
  v_role := app_private._return_auth(p_sale_id);
  IF s.status <> 'completed' THEN RAISE EXCEPTION 'Sale not found'; END IF;

  PERFORM app_private._validate_sale_return_items(p_sale_id, p_items);
  v_status := CASE
    WHEN v_role IN ('self', 'manager') THEN
      CASE WHEN v_role = 'self' THEN 'completed' ELSE 'approved' END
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

  FOR x IN
    SELECT * FROM jsonb_to_recordset(coalesce(p_items, '[]'::jsonb))
      AS t(sale_item_id uuid, quantity numeric, unit_refund_minor bigint)
  LOOP
    IF x.quantity IS NULL OR x.quantity <= 0
       OR x.unit_refund_minor IS NULL OR x.unit_refund_minor < 0 THEN
      CONTINUE;
    END IF;
    IF x.sale_item_id IS NULL THEN
      v_name := s.description;
    ELSE
      SELECT item_name INTO v_name
      FROM public.sale_items
      WHERE id = x.sale_item_id AND sale_id = p_sale_id;
    END IF;
    INSERT INTO public.sale_return_items (
      return_id, sale_id, sale_item_id, item_name, quantity,
      unit_refund_minor, refund_total_minor, currency_code
    )
    VALUES (
      v_id, p_sale_id, x.sale_item_id, coalesce(v_name, s.description),
      x.quantity, x.unit_refund_minor,
      round(x.quantity * x.unit_refund_minor)::bigint, s.currency_code
    );
    n := n + 1;
  END LOOP;

  IF n = 0 THEN RAISE EXCEPTION 'No items selected'; END IF;
  RETURN v_id;
END
$function$;

CREATE OR REPLACE FUNCTION public.edit_org_sale_manager_v2(
  p_sale_id uuid,
  p_branch_id uuid,
  p_description text,
  p_amount_minor bigint,
  p_items jsonb,
  p_reason text,
  p_customer jsonb DEFAULT NULL::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.sales%rowtype;
  v_branch uuid;
  v_temp boolean;
  v_home uuid;
  v_own boolean;
  v_refunded bigint;
  v_sum bigint;
  v_uid uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO s FROM public.sales WHERE id = p_sale_id FOR UPDATE;
  IF NOT FOUND OR s.workspace_type <> 'organization' THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT (app_private.is_org_admin(s.organization_id) OR app_private.is_org_accountant(s.organization_id)) THEN
    RAISE EXCEPTION 'Accounting only';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 300 THEN RAISE EXCEPTION 'Reason required'; END IF;
  IF s.status <> 'completed' THEN RAISE EXCEPTION 'Sale is void'; END IF;

  -- Seller-edit already rejects every sale with a return. Apply the same invariant here.
  -- This prevents DELETE FROM sale_items from violating sale_return_items FKs or orphaning return history.
  IF EXISTS (SELECT 1 FROM public.sale_returns r WHERE r.sale_id = s.id) THEN
    RAISE EXCEPTION 'Sale has a return';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.period_locks l
    WHERE l.organization_id = s.organization_id
      AND (s.sold_at AT TIME ZONE 'Asia/Tehran')::date BETWEEN l.period_start AND l.period_end
  ) THEN RAISE EXCEPTION 'Period is closed'; END IF;

  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  v_refunded := app_private._refunded(s.id);
  IF p_amount_minor < v_refunded THEN RAISE EXCEPTION 'Amount below refunds'; END IF;

  -- Never permit a changed total while silently retaining old item rows.
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Invalid items';
  END IF;

  IF jsonb_array_length(p_items) > 0 THEN
    -- Match the frontend calculation and the live sale_items constraints before changing any rows.
    -- A valid grand total alone is insufficient: each row must be internally consistent and use
    -- the sale's currency, otherwise a mixed-currency or forged line can pass the sum check.
    IF EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_items) AS x(
        item_name text, item_type text, quantity numeric, unit_price_minor bigint,
        discount_minor bigint, tax_minor bigint, line_total_minor bigint, currency_code text
      )
      WHERE nullif(btrim(x.item_name), '') IS NULL
         OR x.item_type IS NULL OR x.item_type NOT IN ('product', 'service')
         OR x.quantity IS NULL OR x.quantity <= 0
         OR x.unit_price_minor IS NULL OR x.unit_price_minor < 0
         OR coalesce(x.discount_minor, 0) < 0
         OR coalesce(x.tax_minor, 0) < 0
         OR x.line_total_minor IS NULL OR x.line_total_minor < 0
         OR x.currency_code IS DISTINCT FROM s.currency_code
         OR coalesce(x.discount_minor, 0) > floor(x.quantity * x.unit_price_minor)
         OR x.line_total_minor::numeric <>
              round(x.quantity * x.unit_price_minor)
              - coalesce(x.discount_minor, 0)
              + coalesce(x.tax_minor, 0)
    ) THEN
      RAISE EXCEPTION 'Invalid sale item';
    END IF;

    SELECT coalesce(sum(x.line_total_minor), 0) INTO v_sum
    FROM jsonb_to_recordset(p_items) AS x(line_total_minor bigint);
    IF v_sum <> p_amount_minor THEN RAISE EXCEPTION 'Items do not match amount'; END IF;
  ELSE
    -- Preserve amount-only quick-sale editing: an empty array is valid only
    -- when the original sale has no item rows. The amount may be changed.
    IF EXISTS (SELECT 1 FROM public.sale_items i WHERE i.sale_id = s.id) THEN
      RAISE EXCEPTION 'Items required for itemized sale';
    END IF;
  END IF;

  v_branch := s.branch_id;
  v_temp := s.is_temp_branch;
  v_home := s.home_branch_id;

  IF p_branch_id IS NOT NULL AND p_branch_id IS DISTINCT FROM s.branch_id THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id AND b.organization_id = s.organization_id
    ) THEN RAISE EXCEPTION 'Invalid section'; END IF;

    v_branch := p_branch_id;
    v_own := EXISTS (
      SELECT 1 FROM public.membership_branches mb
      WHERE mb.membership_id = s.membership_id AND mb.branch_id = p_branch_id
    );

    IF v_own THEN
      v_temp := false;
      v_home := NULL;
    ELSE
      v_temp := true;
      v_home := coalesce(
        s.home_branch_id,
        (SELECT mb.branch_id FROM public.membership_branches mb
         WHERE mb.membership_id = s.membership_id ORDER BY mb.branch_id LIMIT 1)
      );
    END IF;
  END IF;

  UPDATE public.sales SET
    description = coalesce(nullif(btrim(p_description), ''), description),
    amount_minor = p_amount_minor,
    branch_id = v_branch,
    is_temp_branch = v_temp,
    home_branch_id = v_home,
    customer_id = app_private._sale_customer(s.organization_id, s.membership_id, p_customer, s.id, s.customer_id),
    edit_reason = v_reason,
    invoice_rev = CASE WHEN s.invoice_no IS NOT NULL THEN s.invoice_rev + 1 ELSE s.invoice_rev END,
    edited_at = now(),
    edited_by = auth.uid()
  WHERE id = s.id;

  IF jsonb_array_length(p_items) > 0 THEN
    DELETE FROM public.sale_items WHERE sale_id = s.id;
    INSERT INTO public.sale_items (
      sale_id, item_name, item_type, quantity, unit_price_minor,
      discount_minor, tax_minor, line_total_minor, currency_code
    )
    SELECT s.id, x.item_name, x.item_type, x.quantity, x.unit_price_minor,
           coalesce(x.discount_minor, 0), coalesce(x.tax_minor, 0),
           x.line_total_minor, coalesce(x.currency_code, s.currency_code)
    FROM jsonb_to_recordset(p_items) AS x(
      item_name text, item_type text, quantity numeric, unit_price_minor bigint,
      discount_minor bigint, tax_minor bigint, line_total_minor bigint, currency_code text
    );
  END IF;

  UPDATE public.sale_fix_requests
  SET status = 'done', resolved_by = auth.uid(), resolved_at = now(),
      resolve_note = 'ویرایش شد: ' || v_reason
  WHERE sale_id = s.id AND status = 'open';

  SELECT m.user_id INTO v_uid
  FROM public.organization_memberships m WHERE m.id = s.membership_id;

  IF v_uid IS NOT NULL AND v_uid <> auth.uid() THEN
    PERFORM app_private._notify(
      ARRAY[v_uid],
      'فروش «' || left(s.description, 40) || '» اصلاح شد. دلیل: ' || v_reason,
      'sale_edit',
      s.id::text
    );
  END IF;

  RETURN s.id;
END
$function$;

REVOKE ALL ON FUNCTION public.edit_org_sale_manager_v2(uuid, uuid, text, bigint, jsonb, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_org_sale_manager_v2(uuid, uuid, text, bigint, jsonb, text, jsonb) TO authenticated;

COMMIT;
