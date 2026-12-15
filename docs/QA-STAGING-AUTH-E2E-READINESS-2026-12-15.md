# TONY8 Staging — Authenticated E2E Test Readiness
Date: 2026-12-15
Project: `rrnopxckvueqiidwzjzq`
Branch: `qa/tony8-wave1-security-financial-tests`

## Environment check (read-only)
A direct database count returned:
- `auth.users`: 0
- `public.organizations`: 0
- `public.organization_memberships`: 0
- `public.sales`: 0
- `public.sale_returns`: 0

This confirms there are currently no Auth users or tenant/business fixtures in this Staging project.

## Tooling limitation
The connected Supabase integration exposes SQL, migrations, project metadata, logs, and advisors, but does not expose Supabase Auth Admin create-user/invite-user operations. Direct inserts into `auth.users` are prohibited and were not attempted. The SQL execution connection also cannot impersonate real JWT-authenticated browser sessions. Therefore creating fake rows or setting arbitrary claims would not constitute valid end-to-end/RLS testing.

## Completed
- Confirmed empty staging fixture state.
- Previously applied sale lifecycle hardening migration to Staging.
- Previously ran payload-helper smoke tests: valid quick-sale aggregate row accepted; zero quantity, nonexistent/foreign item ID, and empty array rejected.
- No Production changes and no real customer/sales data created.

## Required manual bootstrap (one-time)
Use Supabase Dashboard > Authentication > Users > Add user to create isolated test users with email/password:
- `qa-owner-a@<your-test-domain>`
- `qa-seller-a@<your-test-domain>`
- `qa-manager-a@<your-test-domain>`
- `qa-accountant-a@<your-test-domain>`
- `qa-seller-b@<your-test-domain>` (second tenant)

Use a controlled test domain or the Supabase-generated test email pattern allowed by the project's Auth configuration. Mark users confirmed only within the isolated Staging project. Do not reuse real employee/customer emails or production credentials.

After creation, tenant and role fixtures must be created through the app's approved onboarding/invite flows or through a reviewed staging-only seed migration that respects all required foreign keys and membership invariants. Do not insert Auth users directly into `auth.users`.

## E2E scenarios to run after bootstrap
1. Seller A creates quick sale; verifies amount/currency/commission summary.
2. Seller A creates detailed sale; line totals must equal sale amount.
3. Seller A requests return; attempt to edit original sale must fail.
4. Seller A submits malformed multi-line return; entire request must fail atomically.
5. Two sessions submit partial returns concurrently; aggregate quantity/value must not exceed original sale.
6. Manager A approves/rejects a seller return; non-manager cannot review.
7. Approved exchange creates exactly one linked replacement sale; retry does not duplicate it.
8. Accountant A creates commission payment; only recipient seller can confirm receipt.
9. Seller B from tenant B cannot read or mutate tenant A's sales, customers, returns, or commission rows.
10. Suspended/unapproved memberships cannot read tenant customer or sales data.
11. Verify net sales and commission totals before/after approved refunds.

## Current status
- Database payload smoke tests: PASS.
- Authenticated UI/API E2E: BLOCKED — no test users/fixtures and no Auth Admin action in connected tools.
- Cross-tenant RLS verification: BLOCKED — same reason.
- Production release approval: NOT GRANTED.
