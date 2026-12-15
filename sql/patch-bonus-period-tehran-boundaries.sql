-- SalesApp accounting safety patch — interpret commission date periods in Tehran time.
-- PREPARED ONLY: this file has NOT been executed against Supabase Production.
-- The period columns are DATE values; casting DATE directly to timestamptz uses the DB session timezone (UTC).
-- Convert local Tehran midnight explicitly so bonus boundaries match the period-locking logic.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.bonus_base(p_bonus_id uuid)
RETURNS TABLE(currency_code text, net_minor bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH b AS (
    SELECT * FROM public.commission_bonuses WHERE id = p_bonus_id
  ),
  s AS (
    SELECT sa.id, sa.currency_code, sa.amount_minor
    FROM public.sales sa, b
    WHERE sa.workspace_type = 'organization'
      AND sa.organization_id = b.organization_id
      AND sa.membership_id = b.recipient_membership_id
      AND sa.status = 'completed'
      AND sa.sold_at >= (b.period_start::timestamp AT TIME ZONE 'Asia/Tehran')
      AND sa.sold_at < ((b.period_end + 1)::timestamp AT TIME ZONE 'Asia/Tehran')
      AND (b.branch_id IS NULL OR sa.branch_id = b.branch_id)
  ),
  gross AS (
    SELECT s.currency_code, sum(s.amount_minor)::bigint AS g
    FROM s GROUP BY 1
  ),
  refunds AS (
    SELECT ri.currency_code, sum(ri.refund_total_minor)::bigint AS r
    FROM public.sale_return_items ri
    JOIN public.sale_returns r
      ON r.id = ri.return_id AND r.status IN ('approved', 'completed')
    WHERE ri.sale_id IN (SELECT id FROM s)
    GROUP BY 1
  )
  SELECT g.currency_code, greatest(g.g - coalesce(rf.r, 0), 0)::bigint
  FROM gross g
  LEFT JOIN refunds rf ON rf.currency_code = g.currency_code;
$function$;

COMMIT;
