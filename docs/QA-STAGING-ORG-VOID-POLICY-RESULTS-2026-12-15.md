# Staging-only organization sale void policy hardening — 2026-12-15

## Change applied
- Environment: TONY8-STAGING (`rrnopxckvueqiidwzjzq`) only.
- Migration recorded: `qa_remove_org_direct_sale_void_policy`.
- Removed `public.sales_void_org_own_recent`, which allowed an approved seller to UPDATE a recent organization sale and only required the new row to be voided. Because UPDATE privilege is table-wide, the policy did not constrain other columns such as amount, branch, or description.
- Preserved `sales_update_personal_owner`; no personal-sales update policy was changed.

## Compatibility review
- Current v103 frontend organization-sale deletion calls `public.sale_delete_own(p_id, p_reason)`, not direct `UPDATE public.sales`.
- Read-only Production inspection of `sale_delete_own` confirms it checks authentication, approved seller membership, configured deletion window, reason for older sales, and rejects sales with return history before changing only void metadata.
- Local CI for PR #2 includes direct authenticated UPDATE denial and rollback assertions, plus local Supabase Auth/PostgREST tests.

## Verification
- Staging `pg_policies` now lists only `sales_update_personal_owner` for UPDATE on `public.sales`.
- Production still lists both `sales_update_personal_owner` and `sales_void_org_own_recent`; Production was read-only and unchanged.
- No Auth users, organizations, sales, or test data were created in Staging.
- No Production SQL, data, policy, deployment, or Cloudflare Worker was changed.

## Limitation
The hosted Staging policy catalog was verified after the change, but a real authenticated Staging direct-UPDATE attempt was not run because no synthetic Auth users were created. The disposable local Supabase CI suite covers that behavior. This is not a Production release approval.