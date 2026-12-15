# Tony8 / SalesApp — Wave 1 QA and Security Test Plan

Baseline checked: 2026-12-15
Production project: `hdblioqfcudgkgdfwnlh`
Repository: `hxcvii/salesapp`
Active frontend baseline: `public/index.html`, APP_VER 103
Current main commit at branch creation: `c7aea70d3db6080632b0d9fb02d9c87c6772ac8f`

## Safety boundary
- Do not run write-path tests against production.
- Do not apply migrations to production from this branch.
- Use an isolated Supabase development branch or a separate disposable project.
- Seed only synthetic users, organizations, branches, sales, returns and inventory.
- Keep production data and secrets out of fixtures, screenshots, logs and test reports.
- Recheck main and Supabase migration history before any merge/deploy; another conversation may be changing them.

## Confirmed baseline observations
1. Production is ACTIVE_HEALTHY, PostgreSQL 17.
2. Migrations through 2026-12-15 include hardening for anon table grants, legacy sale-edit RPCs, internal table privileges, public ingest/invite/error RPCs, and preservation of the guard request RPC error contract.
3. Main currently points to commit `c7aea70d3db6080632b0d9fb02d9c87c6772ac8f`; active index and PWA files are owned by the parallel version-103 workstream.
4. Existing return triggers enforce `refund_total_minor = round(quantity * unit_refund_minor)`, prevent total returned quantity exceeding sold quantity, and cap total refunds against sale amount. They do NOT establish that per-unit refund is <= the original sale item's unit price.
5. `request_return` and `exchange_sale` accept JSON return-item input, look up an item name, then insert the supplied quantity and unit refund. Their current implementation skips some invalid rows but does not enforce per-item unit-refund ceiling or require a sale-item reference for itemized sales.
6. `save_sale` is SECURITY INVOKER and checks authentication, but currently does not validate item array length/shape, total item sum against sale amount, positive amount, or full ownership/workspace consistency in the function body. RLS and table constraints must be evaluated together before changing it.
7. Personal commission calculation must be tested separately from organization commission. UI aggregation may mix workspace records unless explicitly scoped.
8. The legacy `nh-push-api` function is not referenced in the current active `public/index.html` scan; the v2 function enforces JWT/user ownership and per-user rate limits. Do not disable the old endpoint until database triggers, scheduled jobs, admin tools, external clients and logs confirm no live consumer.
9. Supabase security lint still reports anon-executable SECURITY DEFINER functions `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`. These appear to be intentionally public entry points with distinct controls; review their exact contracts rather than blanket-revoking EXECUTE. Leaked-password protection is disabled and needs dashboard/Auth configuration review.

## Wave 1 acceptance tests

### A. Sales create
- Quick sale: positive amount; zero/negative rejected; description rules; correct currency/minor-unit conversion.
- Detailed sale: 1 and max supported items; exact sum; rounding; discount/tax; fractional quantities where supported.
- Reject missing/malformed item arrays, negative quantities/prices/discount/tax, overflow, unknown currency, invalid FX rate, mismatched amount.
- Reject cross-user, cross-workspace, cross-organization and cross-branch customer/membership IDs.
- Atomicity: a failed item insert leaves no parent sale or customer side-effect.
- Idempotency: repeat the same client operation after timeout does not duplicate a sale.

### B. Edit / void / delete / return / exchange
- Seller edit within/outside time window; manager/accountant edit with mandatory reason; closed period; invoiced sale; returned sale.
- Void permissions and time window; verify immutable audit trail and reversal of derived totals.
- Delete only where policy explicitly allows; verify no cascade destroys audit/financial records.
- Return: same item, partial quantity, full quantity, repeated return, concurrent return, wrong item ID, null item ID on itemized sale, negative/zero quantity, unit refund below/equal/above original price, over-total refund.
- Exchange: valid new items; invalid/empty old items; delta positive/negative/zero; atomic creation of return and replacement sale; retry behavior.
- Ensure all invalid cases fail without partial writes.

### C. Commission isolation
- Personal seller commission uses only personal-workspace completed, non-void, net-of-return sales.
- Organization commission uses organization-specific rules and does not leak into personal earnings.
- Test fixed/percentage rates, currency conversion, return reversals, edits, voids, closed periods and date boundaries.
- Reconcile UI totals with database-derived totals.

### D. Organization and branch access
- Two organizations, two branches each, two sellers, branch manager, area manager, accountant, organization admin.
- Verify each role's read/write permissions and branch scope.
- Pending/rejected/approved membership transitions; invite expiry, revocation, max-use, duplicate join and replay.
- Cross-organization UUID substitution must always fail.

### E. Operational / PWA / concurrency
- Inventory request vs manual stock adjustment; only warehouse-originated requests auto-complete.
- Manager reports respect org, branch, period lock and role scope.
- Android install, offline create, close/reopen, reconnect, retry, duplicate suppression, IndexedDB/localStorage quota, stale SW update and multi-tab locking.
- Concurrent return, edit and duplicate sale requests preserve invariants.

## Required test evidence
For every test: test ID, environment ref, synthetic actor role, setup, request path, expected result, actual result, database assertions, logs/correlation ID, pass/fail. Never store bearer tokens, service-role keys, real customer data or real sale data.

## Open blockers
- The user created a separate free-plan staging project (`rrnopxckvueqiidwzjzq`); no paid development branch is needed for this workstream.
- Auth leaked-password protection requires configuration access and a deliberate production policy decision.
- Legacy push endpoint retirement requires usage/trigger/scheduler dependency verification.
- No production code change is authorized by this QA plan.


## Status update — 2026-12-15

- Separate staging account connection verified; staging project `rrnopxckvueqiidwzjzq` is ACTIVE_HEALTHY (PostgreSQL 17.12), with 0 public tables, 0 migrations and 0 Edge Functions.
- Production is ACTIVE_HEALTHY (PostgreSQL 17.11). Read-only inventory: 60 public tables, 186 public functions, 52 public RLS policies, 43 triggers, 307 constraints, 143 indexes, and 70 recorded migrations. All 60 public tables have RLS enabled.
- The complete 70 migration files are not present in the repository as a replayable migration set. Only selected SQL reference files are checked in. Do not replay a partial set or synthesize an incomplete schema.
- Created `docs/STAGING-SCHEMA-TRANSFER.md` and `docs/PRODUCTION-SECURITY-SNAPSHOT-2026-12-15.md` on this QA branch.
- Latest Supabase warning groups: 4 anon-executable SECURITY DEFINER functions, 164 authenticated-executable SECURITY DEFINER functions, leaked-password protection disabled, 9 RLS initplan findings, 2 duplicate indexes, 1 extension-in-public finding, and 6 multiple-permissive-policy findings. Review function authorization; do not blanket-revoke.
- Production has 10 active Edge Functions. `nh-push-api` v2 remains unauthenticated at the platform layer and does not prove subscription endpoint ownership; `nh-push-api-v2` requires JWT and performs ownership/rate-limit checks. Do not disable the legacy endpoint until all consumers are verified.

### Updated execution state

- [x] Connect and verify isolated staging project.
- [x] Confirm staging is empty and contains no production rows.
- [x] Read-only production schema/security inventory.
- [x] Record transfer blocker and security findings in QA documentation.
- [ ] Obtain/reconstruct a complete canonical schema-only migration source.
- [ ] Apply reviewed schema to staging; create synthetic Auth users and fixtures.
- [ ] Execute Wave 1 functional, isolation, Edge Function, and PWA tests.
- [ ] Fix and re-test defects on isolated staging; no production writes until release approval.
