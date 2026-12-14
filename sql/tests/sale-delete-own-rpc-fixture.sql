-- Isolated, schema-faithful regression fixture for the Production sale_delete_own(uuid,text) contract.
-- Disposable database only. This does not connect to or modify Production.
CREATE SCHEMA auth;
CREATE SCHEMA app_private;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.sales (
  id uuid PRIMARY KEY,
  workspace_type text NOT NULL,
  status text NOT NULL DEFAULT 'completed',
  membership_id uuid,
  organization_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  description text NOT NULL,
  amount_minor bigint NOT NULL,
  deleted_at timestamptz,
  deleted_by uuid,
  delete_reason text
);
CREATE TABLE public.organization_memberships (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'seller',
  status text NOT NULL DEFAULT 'pending'
);
CREATE TABLE public.org_policy (
  organization_id uuid PRIMARY KEY,
  seller_delete_minutes integer NOT NULL DEFAULT 1440
);
CREATE TABLE public.sale_returns (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL,
  status text NOT NULL
);
CREATE TABLE public.sale_return_items (
  id uuid PRIMARY KEY,
  return_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  refund_total_minor bigint NOT NULL
);
CREATE TABLE public.profiles (id uuid PRIMARY KEY, full_name text);
CREATE FUNCTION app_private._refunded(p_sale uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $$ SELECT coalesce(sum(ri.refund_total_minor),0)::bigint
      FROM public.sale_return_items ri
      JOIN public.sale_returns r ON r.id=ri.return_id
      WHERE ri.sale_id=p_sale AND r.status IN ('approved','completed') $$;
CREATE FUNCTION app_private.push_send(uuid[],text,text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public
AS $$ SELECT $$;

-- Production function body copied from read-only catalog inspection.
CREATE OR REPLACE FUNCTION public.sale_delete_own(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public
AS $function$
DECLARE
  s public.sales%rowtype;
  v_min int;
  v_old boolean;
  v_reason text := btrim(coalesce(p_reason,''));
  v_who text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO s FROM public.sales WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR s.workspace_type <> 'organization' OR s.status <> 'completed'
    THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_memberships m
    WHERE m.id=s.membership_id AND m.user_id=auth.uid() AND m.status='approved'
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  v_min := coalesce((SELECT seller_delete_minutes FROM public.org_policy
                     WHERE organization_id=s.organization_id),1440);
  IF s.created_at < now()-make_interval(mins=>v_min) THEN RAISE EXCEPTION 'Window closed'; END IF;
  v_old := s.created_at < now()-interval '10 minutes';
  IF v_old AND char_length(v_reason)<3 THEN RAISE EXCEPTION 'Reason required'; END IF;
  IF app_private._refunded(s.id)>0 OR EXISTS (
    SELECT 1 FROM public.sale_returns r
    WHERE r.sale_id=s.id AND r.status IN ('pending','approved')
  ) THEN RAISE EXCEPTION 'Has returns'; END IF;
  UPDATE public.sales
  SET status='voided',deleted_at=now(),deleted_by=auth.uid(),
      delete_reason=nullif(v_reason,'')
  WHERE id=p_id;
  IF v_old THEN
    BEGIN
      SELECT coalesce(p.full_name,'فروشنده') INTO v_who
      FROM public.profiles p WHERE p.id=auth.uid();
      PERFORM app_private.push_send(
        ARRAY(SELECT user_id FROM public.organization_memberships
              WHERE organization_id=s.organization_id
                AND role='organization_admin' AND status='approved'),
        coalesce(v_who,'فروشنده') || ' یک فروش را حذف کرد: «' ||
        left(s.description,40) || '» · ' || s.amount_minor ||
        ' · دلیل: ' || left(v_reason,60),
        'sdel:' || s.id
      );
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  RETURN jsonb_build_object('ok',true);
END
$function$;

GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION public.sale_delete_own(uuid,text) TO authenticated;

INSERT INTO public.organization_memberships(id,organization_id,user_id,status)
VALUES
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','approved'),
('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','approved');
INSERT INTO public.org_policy VALUES ('20000000-0000-0000-0000-000000000001',1440);
INSERT INTO public.profiles VALUES ('30000000-0000-0000-0000-000000000001','CI seller');
INSERT INTO public.sales(id,workspace_type,status,membership_id,organization_id,created_at,description,amount_minor)
VALUES
('40000000-0000-0000-0000-000000000001','organization','completed','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now(),'recent valid',100),
('40000000-0000-0000-0000-000000000002','organization','completed','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now()-interval '2 hours','expired',100),
('40000000-0000-0000-0000-000000000003','organization','completed','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',now(),'not owned',100),
('40000000-0000-0000-0000-000000000004','organization','completed','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now(),'pending return',100),
('40000000-0000-0000-0000-000000000005','organization','completed','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now()-interval '20 minutes','missing reason',100),
('40000000-0000-0000-0000-000000000006','organization','completed','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now()-interval '20 minutes','old valid reason',100),
('40000000-0000-0000-0000-000000000007','organization','completed','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now(),'refunded',100);
INSERT INTO public.sale_returns VALUES
('50000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000004','pending'),
('50000000-0000-0000-0000-000000000007','40000000-0000-0000-0000-000000000007','completed');
INSERT INTO public.sale_return_items VALUES
('60000000-0000-0000-0000-000000000007','50000000-0000-0000-0000-000000000007','40000000-0000-0000-0000-000000000007',1);
