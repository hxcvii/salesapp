-- Candidate hardening patch. Review-only until approved and tested against a schema-faithful staging copy.
-- Organization sale voiding must go through sale_delete_own(), which validates the
-- configured deletion window, membership, reason, and refund/return state.
-- Keep sales_update_personal_owner intact for seller-owned personal workspaces.
DROP POLICY IF EXISTS sales_void_org_own_recent ON public.sales;
