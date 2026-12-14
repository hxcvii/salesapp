-- SalesApp seller/manager edit compatibility patch.
-- REVIEW DRAFT ONLY — never run against Production.
-- IMPORTANT: this file intentionally contains ONLY the two edit RPCs.
-- Return/exchange RPCs and allocation triggers are owned by
-- sql/candidates/return-exchange-integrity-v2.sql; do not redefine them here.
BEGIN;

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
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_sale_id::text, 0));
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

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_sale_id::text, 0));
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

REVOKE ALL ON FUNCTION public.edit_org_sale_manager_v2(uuid, uuid, text, bigint, jsonb, text, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_org_sale_manager_v2(uuid, uuid, text, bigint, jsonb, text, jsonb)
  TO authenticated;

COMMIT;
