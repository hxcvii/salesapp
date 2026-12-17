# Sale Write Authorization Contract — 2026-12-17

Status: **DESIGN COMPLETE / IMPLEMENTATION HOLD**  
Parent: PR51  
Scope: the complete active sale-write call graph, not just `save_sale`.

## Executive decision

The correct migration is **not** a blanket conversion of every public RPC to SECURITY DEFINER and not a blanket grant revocation.

The source and live schema establish three distinct execution patterns:

1. Personal and organization sale creation, offline replay, personal edit, and personal void use `save_sale` / `delete_sale` as SECURITY INVOKER. Their write authority currently comes from authenticated table grants plus RLS.
2. Organization seller and manager edits use `edit_org_sale_v2` and `edit_org_sale_manager_v2`, which are already SECURITY DEFINER and contain separate business authorization rules.
3. Organization seller void uses `sale_delete_own`, also SECURITY DEFINER, with an organization-specific delete window, reason rule, return/refund guard, and best-effort notification.

Any design that overlooks paths 2 and 3, or treats `save_sale` as the organization-edit RPC, is incomplete.

## Live evidence

Read-only inspection of Production `hdblioqfcudgkgdfwnlh`, Staging `rrnopxckvueqiidwzjzq`, and active client source `public/index.html` at commit `974b5d9ceb736dfcd6121ff786cfe43c321d8937` on 2026-12-17.

### Active client RPC map

| Client operation | RPC | Scope |
|---|---|---|
| online sale save | `save_sale(p_sale,p_items,p_customer)` | personal and organization create; personal edit |
| offline queue replay | `save_sale(p_sale,p_items,p_customer)` | same validation/auth boundary as online |
| 10-second undo after remote save | `delete_sale(p_id,p_reason)` | personal sale |
| personal sale void | `delete_sale(p_id,p_reason)` | personal sale |
| organization seller edit | `edit_org_sale_v2(...)` | own organization sale |
| organization admin/accountant edit | `edit_org_sale_manager_v2(...)` | authorized organization sale |
| organization seller void | `sale_delete_own(p_id,p_reason)` | own organization sale |

The active client chooses the organization-specific edit/void RPCs explicitly. Organization edit is **not** performed by `save_sale`.

### Function security and source parity

| Function | Production | Staging | Observed source hash |
|---|---|---|---|
| `save_sale` | INVOKER | INVOKER | Prod `92cfe0161e0aa8215dce8dd8d8a02d26`; Staging `a1bef2d875820960b92d71e897f5b879` |
| `delete_sale` | INVOKER | INVOKER | same body in both environments |
| `edit_org_sale_v2` | DEFINER | DEFINER | `f041161627d9f5dad3fd2852702fe532` |
| `edit_org_sale_manager_v2` | DEFINER | DEFINER | `0febcf943615dfd4ec3d2710fe4ac473` |
| `sale_delete_own` | DEFINER | DEFINER | same body observed in both environments |

The two organization-edit RPCs have the same source hashes in Production and Staging. Their current `search_path` is `pg_catalog, public`; they are owned by postgres. Their bodies are source-pinned in the audit evidence, not modified here.

### RLS and grants

- RLS is enabled on `sales`, `sale_items`, and `customers` in both environments; FORCE RLS is false.
- Authenticated has SELECT/INSERT/UPDATE/DELETE on `sales`; SELECT/INSERT/DELETE on `sale_items`; SELECT/INSERT/UPDATE/DELETE on `customers`.
- `save_sale` and `delete_sale` are SECURITY INVOKER and perform the corresponding DML, so those grants are dependencies of the current RPC implementation.
- Production has an extra permissive `sales_void_org_own_recent` UPDATE policy not present in Staging. Because UPDATE RLS is row-level, it is not a column-level restriction.
- Production `customers_select` is weaker than Staging: the Production membership branch does not explicitly bind organization ID and approved status. Staging does.
- `app_private` schema USAGE is granted to authenticated in both environments and denied to anon. The effective PostgREST exposed-schema setting was not readable through the inspected SQL session; API configuration must be checked in project settings before any helper is placed there.

## Authorization contract

### A. Personal workspace

**Create**
- `auth.uid()` must be non-null.
- `workspace_type='personal'`.
- `seller_user_id=auth.uid()`.
- `seller_workspace_id` must reference a workspace whose `user_id=auth.uid()`.
- Organization, membership, and branch scope fields must be null, as required by the existing scope constraint.
- Customer must either be null or belong to the same personal seller/workspace. A caller-supplied `customer_id` must not link a sale to another user's customer.

**Edit**
- Existing row must be visible/owned by the authenticated personal owner.
- Lock parent sale and its item rows.
- Status must be completed.
- Reject any return history, including non-final statuses, consistent with the Staging implementation.
- Update header, customer linkage, and items atomically.
- Preserve quick-sale empty-items behavior and detailed-sale item reconciliation.

**Void / 10-second undo**
- Only personal owner may void.
- Existing return guard remains.
- Keep the existing status/period-lock trigger behavior.
- Do not let a caller void an organization sale through `delete_sale`.
- For queued unsent rows, undo remains a local queue removal; no RPC call is made.

### B. Organization create

- The sale's `membership_id`, `organization_id`, and `auth.uid()` must resolve to one exact membership row with `status='approved'`.
- Branch must belong to the same organization.
- Ordinary branch access must be checked against `membership_branches` for that exact membership.
- Temporary branch behavior is currently broader: the RLS insert policy permits a temporary branch if it belongs to the organization; `save_sale` verifies the home branch belongs to the organization but does not prove that the home branch is assigned to the membership. Do not silently narrow or broaden this business rule. The owner must explicitly decide whether temporary work may start only from an assigned home branch; until then preserve current behavior in a compatibility candidate and test it separately.
- Seller identity is represented by membership; organization sales keep personal seller columns null.
- Invoice and deletion metadata must be empty on initial insert.

### C. Organization seller edit

Current `edit_org_sale_v2` rules:
- exact sale must be organization-scoped;
- membership row for the sale must belong to `auth.uid()` and be approved;
- sale must be completed, uninvoiced, younger than 24 hours, without any return history, and in an open accounting period;
- item payload must contain 1–30 valid items and sum to the requested amount;
- branch move must target a branch in the same organization; non-assigned branch is marked temporary and retains/derives a home branch;
- customer linkage goes through `app_private._sale_customer`;
- all header/item mutations are one transaction.

Target must preserve the seller-only restriction. A manager's ability to view/report sales must not grant seller-edit authority.

### D. Organization manager/accountant edit

Current `edit_org_sale_manager_v2` rules:
- actor must pass `app_private.is_org_admin` or `app_private.is_org_accountant` for the sale organization;
- sale must be completed and period open;
- reason length 3–300;
- amount must not fall below already-refunded amount;
- 1–30 valid items and item sum must equal sale amount;
- branch must belong to the same organization; assigned vs temporary branch behavior is retained;
- customer association goes through `app_private._sale_customer`;
- open sale-fix requests are resolved and seller is notified best-effort.

Do not merge this privilege with the seller-edit function. Keep distinct policy and regression cases.

### E. Organization seller void

Current `sale_delete_own` rules:
- authenticated actor required;
- row locked; organization and completed status required;
- sale's exact membership ID, organization ID, user ID, and approved status must match;
- `org_policy.seller_delete_minutes` applies, default 1440 minutes;
- after 10 minutes, reason length must be at least 3;
- any refund or return in requested/pending/approved/completed status blocks void;
- notification to approved organization admins is best-effort and must not undo the void.

This path currently checks membership identity but does not call `can_access_org_branch`. The intended rule is "the original seller may void their own sale within the configured window", not "any manager may void a seller's sale". Whether current branch assignment must still exist at void time is a business-rule question; preserve the current identity semantics until explicitly changed.

### F. Customer linkage invariant — newly identified

The current Staging `save_sale` takes `customer_id` from `p_sale` even when `p_customer` is null, and the sales INSERT/UPDATE RLS predicates do not verify that the referenced customer belongs to the same workspace/membership. The FK only proves that the customer ID exists.

Therefore a user who obtains another workspace's customer UUID may be able to associate that customer with their sale, even though customer rows themselves have RLS. This is a cross-workspace relationship-integrity gap to close in the new write boundary:
- personal sale -> same seller user AND seller workspace;
- organization sale -> same organization AND exact approved membership (unless product policy explicitly defines shared org customer scope);
- updates must validate both existing and replacement customer rows before changing the sale;
- null customer remains valid.

## Recommended target architecture

Use **a public compatibility façade plus a private, explicitly authorized write implementation**, not raw direct table writes.

1. Keep public RPC signatures stable for the current client.
2. Public façade validates the caller session and delegates to a narrowly scoped internal routine.
3. Internal routine is placed in a schema confirmed NOT exposed by the Data API. `app_private` is the candidate because authenticated already has schema USAGE, but exposed-schema status is not yet verified.
4. Any SECURITY DEFINER routine must have `SET search_path = ''`, fully schema-qualified references, an explicit `auth.uid()` check, and only the minimum EXECUTE grants. Supabase guidance says prefer INVOKER and treat DEFINER as privileged code; empty search_path does not replace row-ownership checks.
5. The private routine validates ownership, membership, branch, customer relationship, return history, edit window, period lock, and payload before DML.
6. Keep online save and offline replay on the same RPC contract and authorization path.
7. Keep personal undo and personal void separate from organization seller void.
8. Keep seller edit and manager/accountant edit separate.
9. Only after every legitimate write path has moved behind these authorized routines may authenticated direct INSERT/UPDATE/DELETE grants be revoked from `sales`, `sale_items`, and the appropriate `customers` privileges.
10. Remove or narrow Production-only `sales_void_org_own_recent` only after confirming no legacy client depends on it and the new void route is verified.
11. Preserve `service_role`/trusted backend behavior only after a full caller inventory; do not assume service_role should inherit authenticated actor behavior.

## Required regression cases

The companion CSV `test/security/sale-write-authorization-cases.csv` is the machine-readable test contract. It includes:
- personal owner / cross-user / cross-workspace cases;
- approved, pending, suspended, mismatched and wrong-org membership;
- assigned, unassigned, temporary and foreign-org branches;
- seller vs admin/accountant role separation;
- invoice, return, refund, period-lock and delete-window guards;
- customer relationship integrity;
- malformed items, amount mismatch, atomic rollback, offline replay and undo;
- direct table DML denial after the final cutover;
- signed JWT and concurrency cases.

Tests must run on a disposable PostgreSQL instance with source-pinned function bodies, exact relevant schema/constraints/triggers, and real signed JWT validation. A manually set `request.jwt.claim.sub` is not a substitute for JWT signature verification. Concurrency tests must exercise edit-vs-return and duplicate/replay behavior.

## Cutover order

1. Confirm API-exposed schemas and enumerate every callable writer, including older versions and integrations.
2. Finalize temporary-branch/home-branch rule and organization customer-sharing rule.
3. Implement private authorized write routines and public compatibility façades on a branch.
4. Build exact rollback and source-fingerprint guards.
5. Run disposable PostgreSQL behavioral tests and signed-JWT negative tests.
6. Run client regression for online save, offline queue replay, personal edit, undo, personal void, organization seller edit, manager/accountant edit, organization void, and notifications.
7. Apply to Staging only with separate approval; verify all grants/policies/function ACLs and Data API exposure.
8. Observe production-like behavior and then seek separate approval for Production.
9. Revoke direct DML only after all above gates pass.
10. Keep Production-only policy cleanup as a separate, reversible change.

## Current blockers and verification limits

- No disposable PostgreSQL runtime is available in this working environment.
- GitHub Actions runner execution remains blocked by the account's payment/spending restriction. Do not retry Actions or change billing.
- No hosted behavior test has been executed.
- API exposed-schema configuration is not available from the inspected SQL session.
- The temporary-branch/home-branch and org customer-sharing semantics need product-level confirmation; this PR documents both rather than inventing policy.

This PR is a design/test-contract deliverable. No hosted database writes, DDL, grants, RLS policies, client changes, merge, or deploy were performed. No runtime test is reported as passed or failed.

## Rollback

No database or client behavior is changed. Close this Draft PR and delete its branch to discard the design artifacts.
