-- Isolated local database fixture for the organization direct-UPDATE policy regression.
-- Never run against Production.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.organization_memberships (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  status text NOT NULL
);
CREATE TABLE public.sales (
  id uuid PRIMARY KEY,
  workspace_type text NOT NULL,
  membership_id uuid,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_by uuid,
  amount_minor bigint NOT NULL
);
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, UPDATE ON public.sales TO authenticated;
INSERT INTO public.organization_memberships(id,organization_id,user_id,status)
VALUES ('a2000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002',
        'a2000000-0000-0000-0000-000000000003','approved');
INSERT INTO public.sales(id,workspace_type,membership_id,status,amount_minor)
VALUES ('a2000000-0000-0000-0000-000000000004','organization',
        'a2000000-0000-0000-0000-000000000001','completed',100);
CREATE POLICY sales_void_org_own_recent ON public.sales
FOR UPDATE TO authenticated
USING (
  workspace_type='organization' AND status='completed'
  AND created_at > now() - interval '10 minutes'
  AND EXISTS (
    SELECT 1 FROM public.organization_memberships m
    WHERE m.id=sales.membership_id AND m.user_id=auth.uid() AND m.status='approved'
  )
)
WITH CHECK (
  workspace_type='organization' AND status='voided'
  AND deleted_by=auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.organization_memberships m
    WHERE m.id=sales.membership_id AND m.user_id=auth.uid() AND m.status='approved'
  )
);
