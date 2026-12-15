# Tony8 QA Wave 1 — Staging Preflight Results
Date: 2026-12-15

## Environment verified
- Project: `TONY8-STAGING`
- Project ref: `rrnopxckvueqiidwzjzq`
- Region: `eu-west-1`
- Status: `ACTIVE_HEALTHY`
- Production ref: `hdblioqfcudgkgdfwnlh`
- All tests in this report were run against Staging only.

## Test status

### Passed — unauthenticated access / RPC guard probes
The following checks passed:
1. Anonymous role has no SELECT or INSERT privilege on `public.sales`.
2. Anonymous role has no EXECUTE privilege on the tested RPCs `save_sale`, `request_return`, and `exchange_sale`.
3. `save_sale` rejected an unauthenticated invocation with `Authentication required`.
4. `request_return` and `exchange_sale` rejected unauthenticated calls.
5. `create_organization`, `create_branch`, and `create_commission_payment` rejected unauthenticated write attempts.
6. Inspected SECURITY DEFINER functions have explicit restricted search_path settings (the sampled inventory showed `pg_catalog, public`, optionally `extensions`).

These are negative/unauthenticated probes only. They are not a substitute for authenticated role and tenant-isolation tests.

### Blocked — authenticated end-to-end testing
Staging currently contains zero:
- Auth users
- Profiles
- Organizations
- Seller workspaces
- Sales and sale items
- Sale returns and return items
- Branches and organization memberships

No Supabase Auth admin/invite/create-user action is exposed in the currently connected toolset. Do not insert directly into internal `auth.users` tables as a shortcut. Provision synthetic test users through the Supabase Auth Dashboard or a supported Admin API using a secure server-side credential, then continue.

Required fixture set:
- Seller A and Seller B (independent personal workspaces)
- Organization Alpha and Organization Beta
- Owner/Admin, Manager, Accountant, and Seller memberships
- At least two branches under Organization Alpha
- A dedicated test email domain / aliases and clearly marked test-only names

### Findings requiring security review
Supabase advisors report inherited Production-like findings in Staging:
- 164 SECURITY DEFINER functions callable by authenticated users (review authorization checks per function; do not blanket revoke).
- Advisor reports additional SECURITY DEFINER functions callable by anon; inspect each exact function and intended public use.
- RLS init-plan warnings: policies may re-evaluate auth/current_setting per row; performance improvement only after behavioral regression tests.
- Multiple permissive policies on several tables, including sales and commission payments.
- Two duplicate-index pairs.
- `pg_net` installed in `public` schema.
These findings are not automatically exploitable, but they prevent declaring the database security-audited.

## Next execution plan
1. Provision synthetic Auth users via supported Auth admin workflow.
2. Seed synthetic organizations, memberships, branches, and seller workspaces through the app's supported onboarding flows or approved RPCs.
3. Execute positive and negative cross-tenant RLS tests (Seller A must not read/write Seller B or Organization Beta).
4. Exercise quick and detailed sales, commission tiers, edit/delete/void, returns and exchange; verify totals and audit trails.
5. Exercise branch scope, staff invites, warehouse operations, and manager reports.
6. Test Android PWA install, offline queue, reconnect and duplicate-submit/idempotency behavior.
7. Review SECURITY DEFINER functions individually, prioritizing those callable by anon and those accepting organization/user IDs.
8. Resolve advisor findings only after regression tests and a reviewed migration.

## Safety boundary
Never use Production for synthetic fixtures. Do not copy Production users, customer data, sales, push subscriptions, or secrets into Staging. Do not make broad privilege/RLS changes merely to silence advisor warnings.
