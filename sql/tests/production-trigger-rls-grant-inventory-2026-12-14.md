# Production trigger, RLS policy and API grant detail — 2026-12-14

> Read-only catalog inspection of Supabase Production project `hdblioqfcudgkgdfwnlh`. Metadata only; no table rows, secrets, or credentials selected. No DDL/DML, grants, policies, Auth settings, or deployment changes were made. This supplements (does not replace) the dependency-closure snapshot.

## Verified trigger map for the 12-table closure

| Table | Trigger | Timing | Function |
|---|---|---|---|
| public.customers | audit_customers | AFTER INSERT/UPDATE/DELETE | public.audit_trg() |
| public.organization_memberships | push_membership | AFTER INSERT / UPDATE OF status | app_private.trg_push_membership() |
| public.organizations | owner_push_org | AFTER INSERT | app_private.trg_push_owner() |
| public.sale_items | audit_sale_items | AFTER INSERT/UPDATE/DELETE | public.audit_trg() |
| public.sale_return_items | trg_check_return_amount | BEFORE INSERT/UPDATE | app_private.check_return_amount() |
| public.sale_return_items | trg_check_return_quantity | BEFORE INSERT | app_private.check_return_quantity() |
| public.sale_returns | push_return | AFTER INSERT | app_private.trg_push_return() |
| public.sales | audit_sales | AFTER INSERT/UPDATE/DELETE | public.audit_trg() |
| public.sales | trg_sales_period_lock | BEFORE INSERT/UPDATE/DELETE | app_private.trg_sales_period_lock() |

All nine trigger bindings were confirmed from the live catalog. All trigger functions are postgres-owned SECURITY DEFINER. Audit, period-lock and push functions pin search_path to `pg_catalog, public`; the two legacy return validators set an empty search_path.

## Dependency closure expansion — push and audit

The trigger inventory reveals dependencies that were not explicit in the first-pass table list:

- `trg_push_membership()` sends notifications for pending membership inserts and pending-to-approved/rejected status transitions. It reads `organization_memberships` and calls `app_private.push_send()`.
- `trg_push_owner()` reads `sub_owners`; for relevant trigger contexts it also reads `sub_payments`, `organizations`, and `app_errors`, then calls `app_private.push_send()`. Its function body branches by trigger table name for subscription payments, organization creation, and app errors.
- `trg_push_return()` reads `organization_memberships` and `sales`, then calls `app_private.push_send()`.
- `audit_trg()` writes to `audit_log`; the trigger is attached to `sales`, `sale_items`, and `customers`.
- `push_send()` depends on Vault secret lookup and pg_net request enqueueing. Secret values were not selected.

**New minimum closure additions:** `public.sub_owners`, `public.sub_payments`, and `public.app_errors` must be inventoried for a faithful trigger fixture. Push delivery still needs an isolated non-production endpoint or test seam; never target the Production push URL.

## RLS policy findings

The 28 policies in scope are all assigned to `authenticated`; no policy in this 12-table set grants a direct anon role. Important shapes:

- `sales`: 8 policies covering personal owner insert/select/update/delete, organization insert/select, manager branch-scope select, and the legacy `sales_void_org_own_recent` update policy.
- `sale_items`: 3 policies for authorized select/insert and personal-owner delete.
- `sale_returns` and `sale_return_items`: 2 policies each for authorized select and requested-return insertion.
- `seller_workspaces`: 3 owner-only policies.
- `catalog_items`: 4 policies separating personal seller scope from approved organization-member read.
- `customers`: 3 policies for personal/organization insert, select, update.
- `branches`, `organizations`, and `organization_memberships`: one select policy each.
- `audit_log` and `period_locks`: RLS enabled, zero policies in this snapshot (default deny for API roles).

The live Production `sales_void_org_own_recent` policy is still present in this baseline. The candidate removal script in PR #2 is not live and must not be described as already applied.

## Table grants — API roles

Read-only `information_schema.role_table_grants` inspection found:

- `authenticated` has SELECT on all selected tables except `audit_log` and `period_locks`, where no authenticated table grant was listed.
- `authenticated` has INSERT on `sales`, `sale_items`, `sale_returns`, `sale_return_items`, `catalog_items`, `customers`, and `seller_workspaces`.
- `authenticated` has UPDATE on `sales`, `customers`, and `seller_workspaces`; DELETE on `sales`, `sale_items`, and `customers`.
- `authenticated` has SELECT-only on `branches`, `organization_memberships`, and `organizations`; no authenticated grant was listed for `period_locks` or `audit_log`.
- `service_role` has the full listed table privilege set on all 12 selected tables.
- No `anon` table grant was listed for these 12 tables.

These are table-level grants only. Column-level grants, schema usage, function EXECUTE ACLs, default privileges, and grants on the newly discovered dependency tables remain separate inventory work. Do not infer that RLS alone removes the need to inspect grants.

## Staging implications and release gate

1. Expand the dependency inventory to `sub_owners`, `sub_payments`, and `app_errors`, plus any tables/functions referenced by their constraints or trigger bodies.
2. Reproduce the nine trigger definitions and their exact firing events; verify audit rows are written once and notification failures do not break business writes.
3. Preserve the 28 RLS expressions and the exact authenticated table grants; test via actual PostgREST roles.
4. Keep Production `sales_void_org_own_recent` behavior in the baseline until the candidate policy-removal path is independently validated with the active v103 client and legacy integration review.
5. Capture column-level grants, schema USAGE, function EXECUTE ACLs, function owners/configuration, extensions, and Auth dependencies before calling the staging schema faithful.

**Status:** partial catalog expansion only. This is not a restorable schema, complete dependency closure, staging sign-off, or approval to merge/deploy. PR #2 remains Draft/HOLD/unmerged; Production remains unchanged.
