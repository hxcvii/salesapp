-- EMERGENCY ROLLBACK ONLY — review-only candidate; never run automatically.
-- Restores the legacy organization direct-UPDATE policy exactly as inspected
-- from Production on 2026-12-14. This reopens the authorization gap described
-- in sales-void-policy-review-2026-12-14.md. Prefer fixing the caller/RPC path
-- over restoring this policy. Obtain explicit owner/security approval first.
BEGIN;

DROP POLICY IF EXISTS sales_void_org_own_recent ON public.sales;

CREATE POLICY sales_void_org_own_recent ON public.sales
FOR UPDATE TO authenticated
USING (
  workspace_type = 'organization'
  AND status = 'completed'
  AND created_at > (now() - interval '00:10:00')
  AND EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.id = sales.membership_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'approved'
  )
)
WITH CHECK (
  workspace_type = 'organization'
  AND status = 'voided'
  AND deleted_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.id = sales.membership_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'approved'
  )
);

COMMIT;
