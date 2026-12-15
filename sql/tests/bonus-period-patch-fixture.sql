-- Disposable Supabase-local fixture for the prepared Tehran bonus-period patch.
-- Requires the return-exchange PostgreSQL fixture to have been applied first.
-- Never run against Production.

CREATE TABLE public.commission_bonuses (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  recipient_membership_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  branch_id uuid
);

INSERT INTO public.commission_bonuses (
  id, organization_id, recipient_membership_id, period_start, period_end, branch_id
) VALUES (
  'a1000000-0000-0000-0000-000000000001',
  'a2000000-0000-0000-0000-000000000001',
  'a3000000-0000-0000-0000-000000000001',
  DATE '2026-12-14',
  DATE '2026-12-14',
  NULL
);

INSERT INTO public.sales (
  id, workspace_type, organization_id, membership_id, branch_id,
  description, amount_minor, currency_code, sold_at, status
) VALUES
  ('a4000000-0000-0000-0000-000000000001','organization','a2000000-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000001',NULL,'Tehran start edge',1000,'IRT','2026-12-13 20:30:00+00','completed'),
  ('a4000000-0000-0000-0000-000000000002','organization','a2000000-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000001',NULL,'Tehran end inside',500,'IRT','2026-12-14 20:29:59.999999+00','completed'),
  ('a4000000-0000-0000-0000-000000000003','organization','a2000000-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000001',NULL,'Tehran exclusive end',900,'IRT','2026-12-14 20:30:00+00','completed'),
  ('a4000000-0000-0000-0000-000000000004','organization','a2000000-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000001',NULL,'Tehran before start',800,'IRT','2026-12-13 20:29:59.999999+00','completed');

INSERT INTO public.sale_returns (id, sale_id, created_by, status)
VALUES (
  'a5000000-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000001',
  'a6000000-0000-0000-0000-000000000001',
  'completed'
);

INSERT INTO public.sale_return_items (
  id, return_id, sale_id, sale_item_id, item_name,
  quantity, unit_refund_minor, refund_total_minor, currency_code
) VALUES (
  'a7000000-0000-0000-0000-000000000001',
  'a5000000-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000001',
  NULL,
  'Tehran start-edge refund',
  1, 100, 100, 'IRT'
);


-- Model the existing Production function ACL before CREATE OR REPLACE.
-- PostgreSQL otherwise grants EXECUTE to PUBLIC on a brand-new function,
-- which would make the local fixture unlike the existing protected function.
CREATE OR REPLACE FUNCTION app_private.bonus_base(p_bonus_id uuid)
RETURNS TABLE(currency_code text, net_minor bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $stub$
  SELECT NULL::text, NULL::bigint WHERE false;
$stub$;

REVOKE ALL ON FUNCTION app_private.bonus_base(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.bonus_base(uuid) FROM anon;
REVOKE ALL ON FUNCTION app_private.bonus_base(uuid) FROM authenticated;
