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
- trigger execution with no direct EXECUTE privilege for authenticated.

Not covered yet:
- actual signed Supabase JWT verification;
- two-session concurrency/deadlock stress;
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
