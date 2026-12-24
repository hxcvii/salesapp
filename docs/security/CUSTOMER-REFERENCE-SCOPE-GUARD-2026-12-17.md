# Customer Reference Scope Guard Candidate — 2026-12-17

Status: **DRAFT CANDIDATE / HOLD**
Parent: PR54 (`test/customer-reference-gap-reproduction`)
Scope: enforce customer-to-sale scope integrity centrally at the database boundary.

## Design decision

Use two private SECURITY DEFINER trigger functions in `app_private` rather than editing every sale RPC independently.

1. `app_private.enforce_sale_customer_scope()` runs before sales INSERT or updates to customer/scope columns. For non-null `customer_id`, it loads the customer row with `FOR SHARE` and verifies exact scope equality:
   - Personal: same `workspace_type`, `seller_user_id`, and `seller_workspace_id`; organization/membership fields must be null.
   - Organization: same `organization_id` and exact `membership_id`; personal owner/workspace fields must be null.
   - Null customer remains valid.
2. `app_private.prevent_customer_scope_drift()` runs before customer scope updates. It rejects moving a customer to a different scope while any existing sale still references it.

This centralizes the relationship invariant across `save_sale`, organization seller/manager edits, exchange replacement sales, and any remaining direct table writer. It does **not** replace the independent sale authorization checks in RLS/RPCs.

## Why this design

- A normal FK to `customers.id` proves existence, not scope equality.
- A sales RLS policy can authorize the seller/workspace without validating the customer foreign key's business scope.
- A BEFORE trigger runs for all table writers, including RPCs and direct DML.
- `FOR SHARE` on the customer row serializes a new/replaced sale link against concurrent changes to the customer scope.
- The customer-side trigger prevents a later scope update from invalidating existing sale links.
- Trigger functions are SECURITY DEFINER only because they must validate the relationship even when customer SELECT RLS hides the referenced row. Both use an empty search_path, fully qualified table references, postgres ownership, and no direct EXECUTE for PUBLIC/anon/authenticated/service_role.

Supabase recommends preferring SECURITY INVOKER, and when SECURITY DEFINER is necessary, using an empty search_path, schema-qualified relations, and narrow EXECUTE privileges. This candidate follows those controls. See Supabase Database Functions guidance: https://supabase.com/docs/guides/database/functions

## Live schema compatibility checked read-only

- Both Production and Staging have `sales.customer_id` as a nullable UUID referencing `customers.id`.
- Both environments have matching relevant columns for the two trigger functions.
- Current non-internal triggers on `sales` and `customers` are:
  - `audit_sales` / `audit_customers` (AFTER, `public.audit_trg()`)
  - `trg_sales_period_lock` (BEFORE, `app_private.trg_sales_period_lock()`)
- No trigger with either candidate name exists in the inspected snapshot.
- The candidate adds no table, column, index, or RLS policy changes. It adds two functions, two triggers, and narrowly revokes direct EXECUTE on those two new trigger functions; it does not change table-level grants.

## Candidate files

- `sql/candidates/customer-reference-scope-guard-v1.sql`: guarded forward candidate.
- `sql/candidates/customer-reference-scope-guard-v1.rollback.sql`: guarded rollback; drops only the two named triggers/functions.
- `test/sql/customer-reference-scope-guard.test.sql`: disposable behavioral fixture.
- `docs/security/CUSTOMER-REFERENCE-SCOPE-GUARD-2026-12-17.md`: design, assumptions, and gates.

## Test coverage

The disposable fixture covers:
- valid personal customer in the same workspace;
- valid organization customer under the exact membership;
- null customer;
- same user but different personal workspace (reject);
- different personal owner (reject);
- organization customer linked to a personal sale (reject);
- same organization but different membership (reject);
- attempted customer scope drift while linked to a sale (reject);
- trigger execution with no direct EXECUTE privilege for anon, authenticated, and service_role (effective privilege checks also detect a lingering PUBLIC grant).
- expected rejection checks catch only SQLSTATE `23514` (`check_violation`), preventing unrelated SQL errors from being misreported as a successful security rejection.
- the two trigger function definitions in the fixture are copied verbatim from the forward candidate in the same commit, reducing test/source drift.

Not covered yet:
- actual signed Supabase JWT verification;
- two-session concurrency/deadlock stress (a separate manual two-session runbook is included; it has not been executed);
- full Production/Staging schema clone with existing audit/period-lock triggers;
- online/offline client regression;
- customer upsert payload scope and manager/seller edit end-to-end flows.

## Important implementation caveats

1. The two-session concurrency tests remain mandatory. The design uses a customer row `FOR SHARE` lock and a customer BEFORE UPDATE trigger to close both sides of the race, but this has not been runtime stress-tested.
2. Existing customer data was empty in the 2026-12-17 snapshot, but rerun the aggregate inventory immediately before any migration.
3. Trigger ordering relative to `trg_sales_period_lock` is alphabetical by trigger name in PostgreSQL for triggers of the same kind. The scope guard runs before the period-lock trigger; both are BEFORE triggers and neither is intended to modify the other's fields. Verify this in the disposable full-schema clone.
4. This candidate intentionally does not alter `save_sale`, `edit_org_sale_v2`, `edit_org_sale_manager_v2`, `exchange_sale`, or `_exchange_apply`. Those source fingerprints remain unchanged.
5. The current public SECURITY DEFINER RPCs still use `search_path=pg_catalog, public`. Their hardening is a separate follow-up; this PR only ensures the new trigger functions have empty search_path.

## Promotion gates

- Run the disposable test on PostgreSQL 16.
- Inspect actual `pg_get_triggerdef`, function owner, `prosecdef`, `proconfig`, and ACL after candidate application in disposable DB.
- Add two-session concurrency tests for sale-link insert/update racing customer scope update.
- Run the full PR47/PR53 regression matrix against a complete disposable schema.
- Recheck Production and Staging schema/trigger/FK/source fingerprints read-only.
- Separate explicit approval is required before any Staging write and again before Production.
- No merge or deploy until all runtime tests pass and approval is obtained.

## Safety and rollback

This PR contains candidate SQL only. No hosted database changes, data modifications, grants, RLS policies, client changes, merge, or deploy have been made. Rollback removes only the candidate triggers and functions; no data is modified.

## Two-session concurrency runbook

Run this only in a disposable PostgreSQL database after installing the candidate and loading the fixture's customer rows. Use two independent `psql` sessions. Do not use Production or Staging.

### Case A — sale link wins the customer lock

1. Session A: `BEGIN;` then insert a sale referencing an existing personal customer in its exact current scope. Do not commit yet.
2. Session B: `BEGIN;` then update that customer's `seller_workspace_id` to a different UUID. The statement should block while Session A holds the customer row's `FOR SHARE` lock.
3. Session A: `COMMIT;`
4. Session B: the update should resume and fail with SQLSTATE `23514` because the now-committed sale depends on the old customer scope. Run `ROLLBACK;`.

Expected invariant: a concurrent customer scope change cannot invalidate a sale link that committed first.

### Case B — customer scope update wins the customer lock

1. Start with a different unreferenced personal customer.
2. Session A: `BEGIN;` then update its `seller_workspace_id` to a new UUID. Do not commit yet.
3. Session B: `BEGIN;` then insert a sale referencing that customer but using its old workspace UUID. The insert should block on the trigger's `FOR SHARE` lock.
4. Session A: `COMMIT;`
5. Session B: the insert should resume and fail with SQLSTATE `23514` because the customer now belongs to the new workspace. Run `ROLLBACK;`.

Expected invariant: a sale link cannot commit against a stale customer scope after a concurrent scope update wins.

Record both session transcripts, SQLSTATEs, and PostgreSQL version. Also repeat with customer updates and sale `customer_id` changes, then inspect `pg_locks` if either case blocks unexpectedly. These are manual integration tests, not automated or passed tests.
## Additional read-only compatibility recheck — 2026-12-17

- Production and Staging both currently report zero rows in `public.customers`; this is only a point-in-time count and must be repeated immediately before any candidate application.
- The Staging `app_private._sale_customer(uuid,uuid,jsonb,uuid,uuid)` helper source fingerprint remains `ed50e31d18f4ed4a1c6c8459f50ae791`. Its organization lookup and current-customer reuse predicates require both `organization_id = p_org` and `membership_id = p_mem`, and new organization customers are created with those same two identifiers.
- Production reports the same helper fingerprint. This supports the candidate's exact organization-plus-membership matching rule; it does not prove all historical client paths or external writers follow the same contract.
- No customer records were read or modified; the checks were aggregate counts and function metadata/source only.
## Fixture correction — trigger attachment

During the final source review, the disposable behavior fixture was found to define the candidate trigger functions but omit the `CREATE TRIGGER` statements. That meant its negative cases would fail for the wrong reason and the guard itself would not execute. The fixture has now been corrected to attach both exact candidate functions to the disposable `sales` and `customers` tables and assert both trigger objects exist before running behavior cases. This is a static source correction only; the fixture remains unexecuted because no PostgreSQL runtime is available.