# Sale Write Authorization Redesign — 2026-12-17

Status: **DESIGN GATE / HOLD**  
Scope: `save_sale`, `delete_sale`, `sale_delete_own`, and the authenticated direct-DML grants/policies that currently support them.

## Executive decision

Do **not** convert `save_sale` to `SECURITY DEFINER` or revoke authenticated table DML as an isolated change.

The live application calls `save_sale(p_sale, p_items, p_customer)` for both online saves and offline-queue replay. The function is currently `SECURITY INVOKER`; it depends on authenticated table grants and RLS for writes to `sales`, `customers`, and `sale_items`. Removing those grants before replacing the write path breaks the application. Converting the function to `SECURITY DEFINER` without reproducing all authorization predicates inside the function bypasses the RLS boundary and creates a privilege-escalation risk.

The safe target is a **single atomic, narrowly authorized write boundary** for sale header, customer linkage, and sale items. Only after every client write path has migrated and the new boundary is verified should direct authenticated DML be revoked. This PR records the source-grounded contract and gates; it intentionally contains no forward DDL or speculative function body.

## Evidence captured

Read-only inspection on 2026-12-17 of Production project `hdblioqfcudgkgdfwnlh`, Staging project `rrnopxckvueqiidwzjzq`, and active client source `public/index.html` at commit `974b5d9ceb736dfcd6121ff786cfe43c321d8937`.

### Function behavior and security mode

| Function | Production | Staging | Active client use |
|---|---|---|---|
| `save_sale(jsonb,jsonb,jsonb)` | SECURITY INVOKER; legacy validation body | SECURITY INVOKER; validated body | Online save and offline replay |
| `delete_sale(uuid,text)` | SECURITY INVOKER | SECURITY INVOKER | Personal-sale undo and personal-sale void |
| `sale_delete_own(uuid,text)` | SECURITY DEFINER | SECURITY DEFINER | Organization-sale void |

All three functions have authenticated EXECUTE. The inspected ACL output also showed postgres and service_role EXECUTE. The active client calls `sale_delete_own` for organization sales and `delete_sale` for personal sales. The 10-second undo path calls `delete_sale` after the sale has been saved remotely; queued unsent rows are removed locally instead.

### Why direct DML cannot yet be revoked

Authenticated currently has:
- `sales`: SELECT, INSERT, UPDATE, DELETE
- `sale_items`: SELECT, INSERT, DELETE
- `customers`: SELECT, INSERT, UPDATE, DELETE

The client does not show direct table write statements in the inspected active file, but the invoker RPCs themselves perform those table writes. Therefore these grants are function dependencies, not proof that the browser currently writes tables directly. Older clients, external callers, and manual API callers were not exhaustively disproven.

### Authorization predicates that must survive

**Personal workspace**
- Sale must be `workspace_type='personal'`.
- `seller_user_id` must equal `auth.uid()`.
- `seller_workspace_id` must resolve to a workspace owned by the same user.
- Customer ownership must be bound to the same personal seller/workspace.
- The same ownership must be checked on edit and delete.

**Organization workspace**
- Sale membership ID, organization ID, and authenticated user must match the same approved membership row.
- A seller's permitted branch must be checked against `membership_branches` and an organization-matching branch.
- Temporary-branch behavior must be explicitly preserved: validate the home branch and temporary branch against the same organization; do not treat a temporary branch as blanket access to all branches.
- Suspended, pending, removed, mismatched-organization, and wrong-branch memberships must fail closed.
- Do not infer manager privileges from a client-supplied role or organization ID.

**Atomic sale graph**
- Sale header, customer association, and item rows must commit or roll back together.
- Existing sale edits must lock the sale and its item rows, reject non-completed sales, and reject any return history.
- Detailed sales must have 1–30 valid items; quick-entry sales may keep an empty item array.
- Item quantities, prices, discounts, taxes, currencies, and line totals must be validated before mutation.
- For detailed sales, item total must equal the sale amount in the same currency/minor-unit contract.
- Customer upsert must prove ownership before updating an existing customer; conflict on ID must not permit cross-workspace overwrite.

### Important differences and risks

1. Production `save_sale` is behind Staging: it lacks Staging's payload validation, item cap and total reconciliation, row locks, and return-history edit guard.
2. Production `customers_select` is weaker than Staging: its membership branch omits explicit organization equality and approved status. This can affect visibility and customer upsert behavior; do not assume the Staging policy is already deployed.
3. Production has an additional permissive `sales_void_org_own_recent` UPDATE policy. It does not explicitly bind membership organization ID and RLS UPDATE is row-level, not column-level; the policy can authorize updates to columns beyond void metadata if the final row passes its predicate.
4. `sale_delete_own` already contains an explicit approved-membership check, delete window, reason requirement for older sales, and return-history/refund guard. It is a SECURITY DEFINER function in exposed `public`; its pinned search_path is `pg_catalog, public`, not the stricter empty path recommended by current Supabase guidance. Its body and ACL still need a separate hardening review; do not casually change behavior or notification semantics.
5. `delete_sale` is SECURITY INVOKER and its body only checks return states before updating a completed sale. Its actual reach is constrained by RLS; preserve and explicitly test the intended personal-only behavior before changing it.

## Target architecture

1. Keep the existing RPC names and argument/return contracts during the compatibility phase.
2. Design a private, non-exposed authorization/write implementation only after all referenced schema, helper semantics, branch rules, period-lock triggers, customer ownership, and notification side effects have been pinned.
3. The public RPC façade must authenticate with `auth.uid()`, derive actor identity from the session, and never trust caller-supplied seller, membership, organization, or branch identifiers without checking them against authoritative rows.
4. The privileged implementation must use `SECURITY DEFINER` only if required, with `SET search_path = ''`, fully schema-qualified objects, explicit actor/workspace/org/branch checks, and narrowly granted EXECUTE. It must not be a generic bypass around RLS.
5. Preserve personal and organization behavior separately; organization administrators/managers must not gain the ability to edit seller-owned sales merely because they can read reports.
6. Move all customer and item writes behind the same transaction boundary.
7. Update the active client only if the RPC contract changes; preserve offline queue replay and 10-second undo behavior.
8. Verify every other caller and old client path. Only then revoke direct authenticated DML on the relevant tables. Keep SELECT grants/policies that the UI requires.
9. Re-evaluate the Production-only void policy independently; do not combine its removal with this migration unless the replacement path is proven.

## Required regression matrix

| Case | Expected |
|---|---|
| unauthenticated caller | reject |
| personal owner creates sale in own workspace | allow |
| personal user creates/edits in another user's workspace | reject |
| personal customer ID belongs to another workspace | reject |
| approved seller creates in assigned branch | allow |
| approved seller creates in unassigned branch | reject |
| temporary branch belongs to same organization and valid home branch | allow only under documented temporary-branch rules |
| membership pending/suspended/revoked | reject |
| membership ID and organization ID mismatch | reject |
| branch belongs to another organization | reject |
| org admin reads reports but attempts seller sale edit | reject unless explicit business rule says otherwise |
| detailed sale has malformed item / >30 items / amount mismatch | reject atomically |
| quick sale with empty items | allow |
| edit sale with any return history | reject |
| delete sale with active/completed return or refund | reject |
| delete outside seller window / missing old-sale reason | reject |
| direct authenticated INSERT/UPDATE/DELETE after cutover | reject |
| offline queued save replay | same authorization and atomicity as online save |
| 10-second undo after remote save | same intended personal-sale behavior |
| concurrent edit vs return | one serialized valid outcome; no partial state |
| signed JWT for each role | test with real signature verification, not only a manually set `request.jwt.claim.sub` |

## Release gates

- [ ] Exact schema/helper/trigger and client-caller inventory complete.
- [ ] All personal, seller, manager, branch, temporary-branch, customer, and delete semantics approved by source evidence.
- [ ] Candidate function body is source-pinned and has a matching rollback.
- [ ] Disposable PostgreSQL tests execute successfully (not merely workflow creation).
- [ ] Negative authorization tests use signed JWTs and cover cross-org/cross-branch cases.
- [ ] Concurrency and atomicity tests pass.
- [ ] Active client compatibility and offline queue/undo tests pass.
- [ ] Production and Staging policy differences are reconciled deliberately.
- [ ] Security advisors and function ACL checks reviewed.
- [ ] Separate explicit approval before hosted Staging/Production writes, grants, policy changes, merge, or deploy.

## Verification limitations

This PR is a design and inventory deliverable, not a behaviorally verified fix. Read-only hosted inspection was performed. No hosted writes, migrations, grants, policies, or data were changed. GitHub Actions runner execution is currently blocked by the repository account's spending/payment restriction; no SQL regression job was started. No local PostgreSQL runtime was available in the working environment. Consequently, no runtime test is reported as passed or failed.

## Rollback

No database or client behavior is changed by this PR. Rollback is to close this Draft PR and delete its branch. Do not apply any SQL from this PR to a hosted database.
