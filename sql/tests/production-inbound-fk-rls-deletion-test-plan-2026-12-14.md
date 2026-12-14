# Inbound FK deletion map and dependent-table RLS review — 2026-12-14

## Scope and safety
Read-only catalog inspection of Production project `hdblioqfcudgkgdfwnlh`. No table rows, secrets, or customer data were queried. No DDL/DML, ACL, policy, Auth, deployment, or merge operation was performed.

This review covers 32 additional tables that reference the original 15-table operational/push closure. It is not a full inventory of all 62 Production tables.

## 1) Inbound foreign-key delete map

The 56 inbound FK edges group as follows:

| Referenced parent | CASCADE | SET NULL | NO ACTION |
|---|---:|---:|---:|
| `organizations` | 28 | 0 | 1 |
| `organization_memberships` | 5 | 2 | 7 |
| `branches` | 3 | 4 | 3 |
| `sales` | 1 | 0 | 0 |
| `seller_workspaces` | 0 | 0 | 2 |
| **Total** | **37** | **6** | **13** |

### Organization deletion
Deleting an organization would cascade through 28 referencing relations, including accounting bridge/invoices, commission bonuses/tiers, demand entries, driver subsystem, gate subsystem, org challenges/features/invites/policy/tasks/notes, sale-fix requests, staff/subscription code relations, and related organization data.

One relation blocks deletion by default:
- `org_invoice_counters.organization_id` — NO ACTION.

This is not a safe self-service delete operation. It needs an explicit product-level retention/export/confirmation policy and a staging rehearsal that enumerates all affected rows before any real deletion.

### Membership deletion
- CASCADE: `demand_entries`, `gate_devices`, `membership_branches` (two FK constraints), `staff_codes`.
- SET NULL: `acc_seller_map.membership_id`, `gate_guards.membership_id`.
- NO ACTION: commission bonuses (creator/processor/recipient), commission payments (creator/member/recipient), and `sales_targets`.

A membership delete can therefore be blocked by financial/commission history even while other operational relations cascade. Preserve historical commission records; do not casually convert NO ACTION to CASCADE.

### Branch deletion
- CASCADE: `membership_branches` (two FK constraints), `org_challenges`.
- SET NULL: `demand_entries`, `gate_devices`, `gate_events`, `gate_incidents`.
- NO ACTION: `commission_bonuses`, `commission_payments`, `sales_targets`.

Branch deletion may be blocked by financial and target history; some operational references are nulled.

### Sales and personal workspace deletion
- Deleting a sale cascades to `sale_fix_requests`.
- Deleting a seller workspace is blocked by `commission_payments` and `sales_targets` references (NO ACTION).

## 2) RLS/grant review of 32 inbound tables

All 32 tables have RLS enabled; none has FORCE ROW LEVEL SECURITY.
- 26 tables have zero policies.
- 9 tables have one or more table-level grants for authenticated.
- 3 tables have table-level grants for anon: `gate_doors`, `gate_settings`, and `sale_fix_requests`.

Important distinction: all three anon-granted tables currently have RLS enabled and zero policies. Therefore the grants alone do not provide anon row access through normal RLS-enforced API queries. This is a latent least-privilege concern, not proof of an exposed data path. Revisit these grants before adding policies or exposing these relations through PostgREST.

Authenticated grants on relations with zero policies are likewise not sufficient to bypass RLS. The tables with existing policies include:
- `commission_bonuses` (1 policy)
- `commission_payments` (5)
- `demand_entries` (2)
- `membership_branches` (1)
- `org_challenges` (4)
- `sales_targets` (5)

Policy definitions were inspected for these relations. Notably:
- `commission_payments` has separate personal-owner, recipient, manager/branch, and accountant read paths plus a personal insert path.
- `demand_entries` has own/manager/branch read scope and a guarded insert policy.
- `sales_targets` has separate personal and organization scopes, manager read, and personal-owner update/delete.
- `org_challenges` restricts writes/deletes to organization admins.
- `membership_branches` exposes only a member's own branch mapping.
- `commission_bonuses` has a scoped select policy.

## 3) Additional trigger dependencies discovered
Two of the 32 inbound tables have non-internal push triggers:
- `commission_bonuses.push_bonus` → `app_private.trg_push_bonus()`
- `commission_payments.push_payment` → `app_private.trg_push_payment()`

These add commission push behavior to the dependency map. Their function bodies, exact grants, downstream `push_send` dependencies, and referenced objects should be inspected before treating the push closure as complete. No trigger was modified.

## 4) Staging-only deletion test matrix
Run only in a schema-faithful disposable database with synthetic fixtures. Each test must record row counts before and after, verify expected FK result, and rollback/reset the fixture.

| Test | Setup | Expected result |
|---|---|---|
| Organization cascade | Synthetic org with one row in each cascade child | Delete cascades to 28 FK relations; verify exact affected rows |
| Organization blocker | Add `org_invoice_counters` row | Parent delete fails with FK violation (NO ACTION) |
| Membership cascade | Membership with demand, gate device, membership branch, staff code | Those child rows cascade |
| Membership set-null | Membership referenced by accounting seller map and gate guard | FK columns become NULL |
| Membership financial blocker | Membership referenced by commission bonus/payment and sales target | Parent delete fails; history remains intact |
| Branch cascade | Branch with membership mapping and org challenge | Those child rows cascade |
| Branch set-null | Branch referenced by demand/gate event/device/incident | FK columns become NULL |
| Branch financial blocker | Branch referenced by bonus/payment/target | Parent delete fails |
| Sale cleanup | Sale with sale-fix request | Request cascades; sale's core return/item invariants remain separately tested |
| Workspace blocker | Workspace referenced by personal commission payment or target | Delete fails; financial/target history preserved |
| RLS negative checks | anon/authenticated direct reads/writes against zero-policy tables | Denied by RLS despite table grants |
| RLS positive checks | Synthetic identities for six policy-bearing tables | Only documented policy scope succeeds |

The organization test is especially important: it must prove the full 28-child cascade in staging, not merely rely on FK metadata. If deletion is not an intended product capability, add an application-level prohibition/soft-delete strategy rather than treating the database cascade as an acceptable user workflow.

## 5) Follow-up on app_errors sequence
The `app_errors.id` column is not an identity column; its default is `nextval('app_errors_id_seq'::regclass)`. The sequence is owned by postgres and grants SELECT/UPDATE/USAGE to anon, authenticated, and service_role, while the parent table has only service_role table grants and no RLS policies.

This confirms the sequence is explicitly decoupled from direct table access. A least-privilege candidate is to restrict sequence privileges to the role(s) that actually insert through the intended error-logging path, but do not change Production until:
1. all direct and SECURITY DEFINER insert paths are inventoried;
2. the exact execution role for `log_client_error` and any other writer is confirmed;
3. default sequence ACL behavior for both `postgres` and `supabase_admin` object creation is accounted for;
4. staging verifies that permitted error logging still works and unauthorized sequence calls fail.

## 6) Default ACL remediation design — proposal only
The current `public` default ACLs are broad for both object owners `postgres` and `supabase_admin`. Avoid a blanket schema-wide revoke without identifying which migrations create objects under each owner.

Safe migration design sequence:
1. Inventory all current public objects, owners, direct grants, PostgREST exposure, and security-definer call paths.
2. Identify intended client-facing RPCs/tables and encode their grants explicitly in the same migration that creates them.
3. For each creator role, use owner-scoped ALTER DEFAULT PRIVILEGES in a migration to revoke broad future table/sequence/function grants from API roles.
4. Explicitly grant only required privileges on new objects; preserve service_role and internal owner access.
5. Apply to an isolated database first; create sentinel table, sequence, and function under each owner and assert effective privileges for anon/authenticated/service_role.
6. Run app integration and RPC regression tests, then compare live ACL inventory before/after.
7. Rollback by restoring the exact captured default ACL statements, not by broad GRANT ALL.

No SQL remediation is included or applied in this commit. Owner-scoped default ACLs do not retroactively change existing objects and are not inherited across object owners.

## 7) PR status and verification
PR #2 remains Open, Draft, and unmerged. Latest pre-documentation snapshot reported `mergeable: true`, but mergeability is transient and must be refreshed before any later decision. It does not imply release readiness.

Release remains HOLD pending schema-faithful staging, complete affected-function parity, historical return audit, Cloudflare source mapping/compatibility-date resolution, push delivery durability, independent SQL review, and rollback rehearsal.

## Verification boundary
This is catalog-level evidence and a test/remediation plan. It does not claim that all 32 tables are behaviorally safe, that every FK cascade has been exercised, or that Cloudflare production is mapped to this PR head.

## 8) Push trigger closure — function bodies verified
The two newly discovered commission triggers were inspected from live Production function definitions:
- `app_private.trg_push_bonus()`: SECURITY DEFINER, postgres-owned, EXECUTE only for postgres, pinned `search_path = pg_catalog, public`. When a bonus enters `awaiting_accountant`, it reads approved accountant memberships in the same organization and calls `app_private.push_send(...)`. Exceptions are swallowed so push failure does not abort the bonus insert.
- `app_private.trg_push_payment()`: SECURITY DEFINER, postgres-owned, EXECUTE only for postgres, pinned `search_path = pg_catalog, public`. When payment status is not `paid` and a recipient membership exists, it resolves that membership's user and calls `app_private.push_send(...)`. Exceptions are swallowed so push failure does not abort the payment insert.

Both functions read only `organization_memberships` directly and delegate delivery to the already inventoried `app_private.push_send`; no additional table dependency was identified from these two function bodies. Their triggers are AFTER INSERT on `commission_bonuses` and `commission_payments`, respectively.

This closes the direct table dependency of these two commission push triggers at the function-body level. It does not prove external push delivery, retry durability, or recipient correctness; those remain separate staging/integration gates.
