-- Extra schema contract needed to compile and exercise the prepared seller/manager edit patch.
-- Disposable PostgreSQL CI only; never run against Supabase Production.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS invoice_no integer,
  ADD COLUMN IF NOT EXISTS sold_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS is_temp_branch boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS home_branch_id uuid,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS edited_by uuid,
  ADD COLUMN IF NOT EXISTS edit_reason text,
  ADD COLUMN IF NOT EXISTS invoice_rev integer NOT NULL DEFAULT 0;

CREATE TABLE public.branches (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL
);
CREATE TABLE public.membership_branches (
  membership_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  PRIMARY KEY (membership_id, branch_id)
);
CREATE TABLE public.period_locks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  CHECK (period_end >= period_start)
);
CREATE TABLE public.sale_fix_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  resolved_by uuid,
  resolved_at timestamptz,
  resolve_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION app_private._sale_customer(
  p_org uuid, p_membership uuid, p_customer jsonb, p_sale uuid, p_existing uuid
) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT p_existing
$$;

CREATE OR REPLACE FUNCTION app_private._refunded(p_sale uuid)
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(ri.refund_total_minor),0)::bigint
  FROM public.sale_return_items ri
  JOIN public.sale_returns r ON r.id=ri.return_id
  WHERE ri.sale_id=p_sale AND r.status IN ('requested','approved','completed')
$$;

CREATE OR REPLACE FUNCTION app_private.is_org_admin(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT auth.uid() = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid
$$;
CREATE OR REPLACE FUNCTION app_private.is_org_accountant(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT false
$$;
