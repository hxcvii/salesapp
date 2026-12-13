-- Disposable PostgreSQL fixture for return-exchange-integrity-v2.sql.
-- Run only in an ephemeral CI database. Never run against Supabase Production.

DO $do$ BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;
DO $do$ BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS app_private;

-- Supabase local already provides auth.uid() with JWT-aware semantics.
-- Only create the lightweight stub in the plain disposable PostgreSQL fixture.
SELECT to_regprocedure('auth.uid()') IS NOT NULL AS auth_uid_exists \\gset
\\if :auth_uid_exists
  \\echo 'Using existing Supabase auth.uid()'
\\else
  CREATE OR REPLACE FUNCTION auth.uid()
  RETURNS uuid
  LANGUAGE sql STABLE
  AS $fixture_uid$
    SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $fixture_uid$;
\\endif

CREATE TABLE public.sales (
  id uuid PRIMARY KEY,
  workspace_type text NOT NULL,
  seller_user_id uuid,
  seller_workspace_id uuid,
  organization_id uuid,
  membership_id uuid,
  branch_id uuid,
  description text NOT NULL,
  amount_minor bigint NOT NULL,
  currency_code text NOT NULL,
  base_currency_code text,
  exchange_rate_to_base numeric,
  sold_at timestamptz NOT NULL DEFAULT now(),
  payment_method text,
  customer_id uuid,
  is_temp_branch boolean NOT NULL DEFAULT false,
  home_branch_id uuid,
  status text NOT NULL DEFAULT 'completed'
);

CREATE TABLE public.sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.sales(id),
  item_name text NOT NULL,
  item_type text NOT NULL DEFAULT 'product',
  quantity numeric(14,3) NOT NULL,
  unit_price_minor bigint NOT NULL,
  discount_minor bigint NOT NULL DEFAULT 0,
  tax_minor bigint NOT NULL DEFAULT 0,
  line_total_minor bigint NOT NULL,
  currency_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, sale_id)
);

CREATE TABLE public.sale_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.sales(id),
  created_by uuid NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'requested',
  reviewed_by uuid,
  reviewed_at timestamptz,
  exchange_items jsonb,
  exchange_sale_id uuid,
  exchange_diff_minor bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, sale_id)
);

CREATE TABLE public.sale_return_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  sale_item_id uuid,
  item_name text NOT NULL,
  quantity numeric(14,3) NOT NULL,
  unit_refund_minor bigint NOT NULL,
  refund_total_minor bigint NOT NULL,
  currency_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (return_id, sale_id)
    REFERENCES public.sale_returns(id, sale_id),
  FOREIGN KEY (sale_item_id, sale_id)
    REFERENCES public.sale_items(id, sale_id)
);

CREATE TABLE public.organization_memberships (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'seller',
  status text NOT NULL DEFAULT 'pending'
);

ALTER TABLE public.sale_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_return_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY sale_returns_insert_authorized ON public.sale_returns
FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid() AND status = 'requested'
            AND reviewed_by IS NULL AND reviewed_at IS NULL
            AND EXISTS (SELECT 1 FROM public.sales s WHERE s.id = sale_id));
CREATE POLICY sale_returns_select_authorized ON public.sale_returns
FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.sales s WHERE s.id = sale_id));

CREATE POLICY sale_return_items_insert_authorized ON public.sale_return_items
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.sale_returns r JOIN public.sales s ON s.id=r.sale_id
          WHERE r.id=return_id AND r.sale_id=sale_id
            AND r.created_by=auth.uid() AND r.status='requested')
  AND EXISTS (SELECT 1 FROM public.sale_items si
              WHERE si.id=sale_item_id AND si.sale_id=sale_return_items.sale_id)
);
CREATE POLICY sale_return_items_select_authorized ON public.sale_return_items
FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.sale_returns r JOIN public.sales s ON s.id=r.sale_id
               WHERE r.id=return_id AND r.sale_id=sale_id));

CREATE OR REPLACE FUNCTION app_private._return_auth(p_sale_id uuid)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $$
DECLARE s public.sales%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO s FROM public.sales WHERE id=p_sale_id AND status='completed';
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF s.workspace_type='personal' THEN
    IF s.seller_user_id=auth.uid() THEN RETURN 'self'; END IF;
  ELSE
    IF app_private.can_access_org_branch(s.organization_id,s.branch_id) THEN
      RETURN 'manager';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.organization_memberships m
      WHERE m.id=s.membership_id AND m.organization_id=s.organization_id
        AND m.user_id=auth.uid() AND m.status='approved'
    ) THEN RETURN 'seller'; END IF;
  END IF;
  RAISE EXCEPTION 'Not authorized';
END
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_org_branch(p_org uuid,p_branch uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT auth.uid() = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid
         AND p_org IS NOT NULL AND p_branch IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION app_private._notify(p_users uuid[],p_message text,p_kind text,p_ref text)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;

CREATE OR REPLACE FUNCTION app_private.check_return_amount()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;

CREATE OR REPLACE FUNCTION app_private.check_return_quantity()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;

CREATE TRIGGER trg_check_return_amount
BEFORE INSERT OR UPDATE ON public.sale_return_items
FOR EACH ROW EXECUTE FUNCTION app_private.check_return_amount();

CREATE TRIGGER trg_check_return_quantity
BEFORE INSERT OR UPDATE ON public.sale_return_items
FOR EACH ROW EXECUTE FUNCTION app_private.check_return_quantity();

GRANT USAGE ON SCHEMA public, auth, app_private TO authenticated;
GRANT SELECT, INSERT ON public.sale_returns, public.sale_return_items TO authenticated;


-- Seed intentionally inconsistent legacy 100-minor / quantity-3 history
-- while the pre-migration trigger is still a permissive fixture stub.
INSERT INTO public.sales (
  id, workspace_type, seller_user_id, description, amount_minor, currency_code
) VALUES (
  '90000000-0000-0000-0000-000000000001',
  'personal', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'legacy drift fixture', 100, 'IRT'
);
INSERT INTO public.sale_items (
  id, sale_id, item_name, quantity, unit_price_minor, line_total_minor, currency_code
) VALUES (
  '90000000-0000-0000-0000-000000000002',
  '90000000-0000-0000-0000-000000000001',
  'legacy 100/3', 3, 34, 100, 'IRT'
);
INSERT INTO public.sale_returns (id,sale_id,created_by,status,created_at)
VALUES
 ('90000000-0000-0000-0000-000000000003','90000000-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','completed','2026-01-01T00:00:00Z'),
 ('90000000-0000-0000-0000-000000000004','90000000-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','completed','2026-01-02T00:00:00Z');
INSERT INTO public.sale_return_items (
  id,return_id,sale_id,sale_item_id,item_name,quantity,unit_refund_minor,refund_total_minor,currency_code,created_at
) VALUES
 ('90000000-0000-0000-0000-000000000005','90000000-0000-0000-0000-000000000003','90000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000002','legacy 100/3',1,33,33,'IRT','2026-01-01T00:00:01Z'),
 ('90000000-0000-0000-0000-000000000006','90000000-0000-0000-0000-000000000004','90000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000002','legacy 100/3',1,33,33,'IRT','2026-01-02T00:00:01Z');
