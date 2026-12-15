# Production ACL and foreign-key closure follow-up — 2026-12-14

## Scope and safety
Read-only catalog inspection of Supabase Production project `hdblioqfcudgkgdfwnlh`. No row contents, secret values, or application payloads were selected. No DDL, DML, ACL, policy, Auth, deployment, or merge operation was performed.

The inventory extends the 15-table operational/push closure:
`sales`, `sale_items`, `sale_returns`, `sale_return_items`, `organizations`, `organization_memberships`, `branches`, `period_locks`, `seller_workspaces`, `catalog_items`, `customers`, `audit_log`, `app_errors`, `sub_owners`, `sub_payments`.

## Column-level ACLs
Only one table in this 15-table set has explicit column-level ACL entries:
- `public.organizations`: authenticated has column SELECT on `id`, `name`, `base_currency`, and `created_at`.

No other explicit column ACL entries were returned for the selected tables. This is separate from table-level grants and RLS.

## Default privileges — important future-object risk
Production has schema-scoped default ACL entries in `public` for owners `postgres` and `supabase_admin`:
- New tables: default grants include broad table privileges to `anon`, `authenticated`, and `service_role` (including SELECT/INSERT/UPDATE/DELETE and other table privileges).
- New sequences: default SELECT/USAGE/UPDATE to `anon`, `authenticated`, and `service_role`.
- New functions: default EXECUTE to `anon`, `authenticated`, and `service_role`.

No corresponding default ACL entries were returned for `app_private` in this query.

These are default privileges for future objects created by the respective owners in `public`; they do not prove that every existing table/function currently has those grants. Existing-object ACLs must still be reviewed individually. This is a high-priority hardening review item because a newly created object may inherit broad API-role privileges unless the creation/migration explicitly narrows them. Do not blanket-revoke: first inspect migration ownership, object creation paths, API contracts, and RLS/policy behavior.

## Sequence ACL — `public.app_errors_id_seq`
Owner: `postgres`.
Explicit privileges:
- `anon`: SELECT, UPDATE, USAGE
- `authenticated`: SELECT, UPDATE, USAGE
- `service_role`: SELECT, UPDATE, USAGE
- `postgres`: SELECT, UPDATE, USAGE

The parent `public.app_errors` table was previously confirmed to have RLS enabled, zero policies, and only service_role table grants. The sequence ACL is therefore broader than the parent table ACL. Sequence privileges do not grant row access to `app_errors`, but they do permit sequence operations (including advancing the sequence through sequence functions). Treat this as a narrow, actionable least-privilege candidate; verify identity/default/insert paths and role expectations in isolated staging before any ACL change. No grant was changed.

## Relevant function ACL and security posture
The following live Production trigger/helper functions are postgres-owned SECURITY DEFINER and have EXECUTE only for postgres:
- `app_private._exchange_apply(uuid)`
- `app_private.check_return_amount()`
- `app_private.check_return_quantity()`
- `app_private.push_send(uuid[],text,text)`
- `app_private.trg_push_membership()`
- `app_private.trg_push_owner()`
- `app_private.trg_push_return()`
- `app_private.trg_sales_period_lock()`

Their configured search_path is pinned to `pg_catalog, public`, except the two legacy return validator triggers whose configured search_path is empty. Trigger invocation does not require client roles to have direct EXECUTE permission.

Other live functions:
- `public.audit_trg()`: postgres-owned SECURITY DEFINER; EXECUTE for postgres and service_role.
- `public.edit_org_sale_v2(...)` and `public.edit_org_sale_manager_v2(...)`: postgres-owned SECURITY DEFINER; EXECUTE for postgres, authenticated, and service_role; search_path pinned to `pg_catalog, public`.

These are live Production ACL observations, not proof that the PR candidate definitions are deployed.

## Foreign-key dependency closure
For the selected 15 tables:
- 26 outbound FK edges were found.
- Every outbound FK target is inside the selected 15-table set or `auth.users`; there is no additional outbound public table target.
- 56 inbound FK edges originate from 32 additional tables referencing the selected set.

Inbound referencing tables:
`acc_bridge`, `acc_invoices`, `acc_seller_map`, `commission_bonuses`, `commission_payments`, `commission_tiers`, `demand_entries`, `drv_drivers`, `drv_invoices`, `drv_payouts`, `drv_settings`, `drv_visits`, `gate_devices`, `gate_doors`, `gate_events`, `gate_guards`, `gate_incidents`, `gate_settings`, `guard_requests`, `membership_branches`, `org_challenges`, `org_features`, `org_invites`, `org_invoice_counters`, `org_policy`, `org_tasks`, `owner_org_notes`, `sale_fix_requests`, `sales_targets`, `staff_codes`, `sub_codes`, `sub_orgs`.

Inbound delete actions:
- CASCADE: 37
- SET NULL: 6
- NO ACTION: 13

All 56 inbound update actions are NO ACTION.

This is a material deletion/cascade dependency surface. It does not automatically make all 32 referencing tables part of the sale-edit/return execution closure, but any release test or operational action that deletes organizations, memberships, branches, sales, workspaces, or other referenced parent rows must account for the relevant inbound relations and cascade behavior. A schema-faithful staging environment must include these dependencies for destructive-path testing.

## PR and mergeability re-check
GitHub read-only PR snapshot at 2026-12-14 19:18:52Z:
- PR #2: Open, Draft, unmerged.
- GitHub API `mergeable: true` (current response); no conflict is indicated by this snapshot.
- Head branch: `fix/manager-edit-return-integrity`.
- Base branch: `main`.
- PR reports 226 commits and 49 changed files.
- Branch ref inspection: head SHA `0270e3a3adc48a24622814c284d96a9389de9a00`; base SHA `e520bd2e90e36007e178bdd4f561af6d39d429e6`.
- Compare API: 226 ahead, 0 behind; merge base equals current `main` SHA.
- Branch protection is disabled on both refs (as reported by branch metadata).

The earlier `mergeable:false` observation is stale relative to this fresh PR snapshot. GitHub's mergeable boolean is a transient server-computed field; re-check immediately before any eventual merge. This finding does not authorize or recommend merging: release status remains HOLD because schema-faithful staging, complete parity, historical return audit, Cloudflare source mapping/date discrepancy, external push durability, independent SQL review, and rollback/recovery rehearsal remain open.

## Follow-up priorities
1. Add the 32 inbound referencing tables to the dependency map for organization/member/branch/sale/workspace deletion and cascade analysis.
2. Review public default ACLs by object owner and migration creation path; prepare a narrow, testable least-privilege proposal only after staging.
3. Validate `app_errors_id_seq` role needs and sequence behavior in staging before any grant change.
4. Keep PR Draft/HOLD/Unmerged until all release gates close. Do not interpret `mergeable:true` as production readiness.

## Verification boundary
This document records catalog metadata only. It does not establish behavioral correctness of every dependent subsystem, actual reachability of every granted privilege through PostgREST, or exact deployed Cloudflare source revision.

## Default-ACL owner blast-radius check (additional read-only finding)
Object ownership inventory shows why a blanket default-function ACL change is unsafe:
- `postgres` owns functions in `public` (186), `app_private` (45), and `extensions` (49), plus objects in other schemas.
- `supabase_admin` owns functions across `cron`, `extensions`, `graphql_public`, `information_schema`, `net`, `pg_catalog`, `pgbouncer`, and `vault` (including 3,319 functions in `pg_catalog`).

PostgreSQL schema-scoped default ACLs are additive to global defaults; a schema-scoped REVOKE cannot remove a privilege inherited from the global default ACL. In particular, default EXECUTE for PUBLIC on new functions is a global default unless explicitly changed at the owner level. A global `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` for `supabase_admin` would have a broad future-object blast radius across system/extension schemas. Do not apply it as a blanket fix.

Revised safe path:
1. Keep the current schema-scoped revokes for `anon` and `authenticated` as a candidate only, after validating creator-role behavior and intended RPC exposure.
2. Treat PUBLIC function EXECUTE as a separate owner-wide design decision. First inventory every schema where each owner creates functions and the extension/platform upgrade expectations.
3. Prefer changing the application object creator/owner model (dedicated role for application-owned objects) so app defaults can be hardened without changing Supabase-managed object defaults.
4. If owner-wide PUBLIC revoke is ever considered, explicitly restore narrowly required default grants per schema and validate Supabase-managed extension/platform upgrade workflows in staging before any deployment.
5. Keep service_role and internal execution paths explicit; do not assume that preserving service_role alone preserves all platform behavior.

No default ACL was modified. This finding supersedes any simplistic interpretation that a public-schema-only default function REVOKE would fully remove inherited PUBLIC EXECUTE.


## Expanded public sequence inventory and writer-path proof
A follow-up inspected all four existing sequences in `public`; all four grant SELECT/UPDATE/USAGE to `anon`, `authenticated`, `service_role`, and `postgres`.

| Sequence | Parent column | Generation | Parent table client grants |
|---|---|---|---|
| `app_errors_id_seq` | `app_errors.id` | nextval default | service_role only |
| `audit_log_id_seq` | `audit_log.id` | identity ALWAYS | service_role only |
| `nh_log_id_seq` | `nh_log.id` | identity ALWAYS | service_role only |
| `notif_log_id_seq` | `notif_log.id` | nextval default | anon + authenticated + service_role (RLS enabled, zero policies) |

Function-body review found the expected write paths:
- `log_client_error(...)` is postgres-owned SECURITY DEFINER and inserts into `app_errors`; it is callable by anon/authenticated, but sequence use occurs inside the definer context.
- `audit_trg()` is postgres-owned SECURITY DEFINER and inserts into `audit_log` from triggers.
- `app_private.push_soft(...)` is postgres-owned SECURITY DEFINER and inserts into `notif_log`; its function ACL is postgres-only.
- No function body referencing `nh_log` was found in the current public/app_private function inventory. Its table grants are service_role-only; its identity sequence is not needed by anon/authenticated based on the inspected paths.

All four parent tables have RLS enabled and zero policies. `notif_log` has broad direct table grants for anon/authenticated, but RLS currently denies direct row operations because no policies exist. This is another latent-grant concern; its legitimate insert path is the SECURITY DEFINER `push_soft` helper.

### Narrow sequence hardening candidate (NOT EXECUTED)
Based on the above current catalog and function paths, the narrow candidate is:
- Existing objects: revoke all sequence privileges from `anon` and `authenticated` on the four sequences listed above.
- Future public sequences: owner-scoped default-privilege revoke of sequence privileges from `anon` and `authenticated` for both `postgres` and `supabase_admin`, while retaining `service_role` and owner privileges.

This candidate is substantially narrower than changing function default EXECUTE. It must still be validated in staging against every client-facing insert/RPC, including notification delivery, audit trigger writes, client error logging, and any external integration not represented in database function bodies. The `nh_log` writer path should be confirmed from application/server code before release.

No sequence or table grant was changed in Production.
