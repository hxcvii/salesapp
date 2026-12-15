-- REVIEW DRAFT ONLY — NOT A DEPLOYABLE MIGRATION
-- Companion to return-exchange-integrity-v2.sql.
-- Adds the exact cumulative-allocation inputs required by the active v103
-- return/exchange previews. Preserve the existing SECURITY DEFINER boundary.

CREATE OR REPLACE FUNCTION public.return_context(p_sale_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.sales%rowtype;
  v_items jsonb;
BEGIN
  PERFORM app_private._return_auth(p_sale_id);
  SELECT * INTO s FROM public.sales WHERE id = p_sale_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', si.id,
      'name', si.item_name,
      'qty', si.quantity,
      'sold_quantity', si.quantity,
      'line_total_minor', si.line_total_minor,
      'prior_quantity', coalesce(prior.prior_quantity, 0),
      'prior_refund_minor', coalesce(prior.prior_amount, 0),
      'remaining', si.quantity - coalesce(prior.prior_quantity, 0),
      'unit_refund', round(si.line_total_minor::numeric / si.quantity)::bigint
    ) ORDER BY si.created_at
  ), '[]'::jsonb)
  INTO v_items
  FROM public.sale_items si
  LEFT JOIN LATERAL (
    SELECT sum(ri.quantity)::numeric AS prior_quantity,
           sum(ri.refund_total_minor)::bigint AS prior_amount
    FROM public.sale_return_items ri
    JOIN public.sale_returns r ON r.id = ri.return_id
    WHERE ri.sale_item_id = si.id
      AND ri.sale_id = p_sale_id
      AND r.status IN ('requested', 'approved', 'completed')
  ) prior ON true
  WHERE si.sale_id = p_sale_id;

  RETURN jsonb_build_object(
    'sale_id', s.id,
    'description', s.description,
    'amount_minor', s.amount_minor,
    'currency', s.currency_code,
    'items', v_items,
    'remaining_amount', s.amount_minor - coalesce((
      SELECT sum(ri.refund_total_minor)::bigint
      FROM public.sale_return_items ri
      JOIN public.sale_returns r ON r.id = ri.return_id
      WHERE ri.sale_id = s.id
        AND r.status IN ('requested', 'approved', 'completed')
    ), 0)
  );
END
$function$;

-- CREATE OR REPLACE retains the existing owner and grants. Verify these
-- privileges on the disposable target before any production rollout:
-- authenticated: EXECUTE; anon/PUBLIC: no EXECUTE.
