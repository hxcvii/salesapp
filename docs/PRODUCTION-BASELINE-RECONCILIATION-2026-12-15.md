# Production baseline reconciliation — 2026-12-15

Status: **READ-ONLY INVENTORY CAPTURED; CANONICAL SCHEMA BASELINE NOT YET RECONSTRUCTED.**
Target project: `hdblioqfcudgkgdfwnlh`.
Branch created from: `chore/sync-v103-source@50c990e140b51f7ab7dabfc9f301f5264b667290`.
No Production writes, deployment, merge, or staging resource creation was performed for this report.

## 1. Source-of-truth decision

- Frontend artifact: `public/index.html`, v103.
- `main` remains `e520bd2e90e36007e178bdd4f561af6d39d429e6`; it is the strongest candidate for the historical Worker source because the supplied deployment log and v103 asset fingerprint correlate with it. Exact Cloudflare Version ID → Git SHA mapping is still unproven.
- `chore/sync-v103-source` is the canonical source-reconstruction branch for the v103 client (127 manifest sections). Its latest inspected SHA at report creation: `50c990e140b51f7ab7dabfc9f301f5264b667290`.
- The v103 source branch and main's `public/index.html` were previously reported byte-identical; this does not prove that all runtime configuration or deployed Worker metadata is identical.
- Do not use root `index.html` (v85) or run a legacy `build.js` from main against the active artifact.
- `fix/build-fail-closed-v1` is a candidate safeguard branch; it must be rebased/reconciled against the v103 source before merge.
- Keep the demo branch and Pages deployment isolated from Production.

## 2. Live Supabase inventory — read-only snapshot

Observed on 2026-12-15 through read-only SQL connector calls:

| Inventory item | Observed value |
|---|---:|
| Migration ledger rows | 69 |
| Latest migration version | `20261207180840` |
| Base tables in public + app_private | 63 |
| Tables with RLS enabled | 63 |
| Tables with FORCE RLS | 0 |
| RLS policies | 52 |
| Tables represented in pg_policies | 18 |
| Functions in public | 186 |
| Functions in app_private | 45 |
| Total functions in those schemas | 231 |
| Triggers in public + app_private | 43 |
| Installed extensions | 7 |

Extensions and observed versions/schemas:
- pg_cron 1.6.4 — pg_catalog
- pg_net 0.20.4 — public
- pg_stat_statements 1.11 — extensions
- pgcrypto 1.3 — extensions
- plpgsql 1.0 — pg_catalog
- supabase_vault 0.3.1 — vault
- uuid-ossp 1.1 — extensions

The migration ledger returned these final two entries:
- `20261207180835 secure_nh_push_api_v2_ownership_rate_limit`
- `20261207180840 secure_nh_push_api_v2_atomic_subscription_owner`

The complete 69-row ledger was read successfully in the audit session. Do not treat the count as proof that all corresponding SQL files exist in Git.

## 3. Repository migration-history gap

The inspected v103 source tree contains only a limited set of historical SQL artifacts:
- `sql/v57-temp-branch-sale.sql`
- `sql/v59-hardening.sql`
- `sql/v63-guard-code-login.sql`
- `sql/v65-edit-org-sale.sql`
- `sql/v66-manager-edit-sale.sql`
- `sql/v67-accounting-edit-and-doors.sql`
- `sql/v68-gate-settings-REFERENCE.sql`
- `sql/v69-AFTER-DEPLOY-lock-old-edit-functions.sql`
- `sql/v69-REFERENCE-fixes-exchange.sql`

No complete `supabase/migrations` history was found in the inspected branch tree. Consequently, the repository does not currently provide a complete, replayable migration chain for the live database. The nine SQL artifacts above are not a substitute for the 69-entry ledger, and reference/after-deploy files must not be blindly replayed.

## 4. Production changes made directly on 2026-12-15 in the current workstream

The following operations were previously executed directly against Production during this conversation. They are not yet represented by canonical timestamped migration files in the repository:

1. Replaced `public.edit_org_sale_v2` and `public.edit_org_sale_manager_v2` with stricter item/amount validation.
2. Added a row lock to `public.issue_invoice`.
3. Added RLS policy work for `sale_returns`, then revoked authenticated INSERT on `public.sale_returns` and `public.sale_return_items`.
4. Added audit triggers to `commission_payments`, `commission_bonuses`, `sale_returns`, `sale_return_items`, and `sale_fix_requests` using `public.audit_trg()`.
5. Replaced `app_private.bonus_base(uuid)` with explicit `Asia/Tehran` date boundaries.
6. Replaced `public.delete_sale` and `public.sale_delete_own` to block void/delete when returns exist in requested/pending/approved/completed states.

Important limitations:
- Some operations had success/readback confirmation at the time; the latest read-only audit did not revalidate every function body, trigger body, and effective grant.
- Current live inspection confirmed `delete_sale` blocks returns in the listed states.
- Current live inspection found `review_return` still does not lock the parent sale row before the return row; concurrency hardening remains outstanding.
- Current live inspection found seller `edit_org_sale_v2` still rejects empty `p_items` arrays. The active v103 quick-sale edit contract may send `[]`; the candidate patch must preserve empty arrays only for legacy amount-only sales, never for itemized sales.
- Current live inspection found the manager edit function still requires 1–30 items and has not been reconciled with the v103 quick-sale payload contract.
- The current live definition of `edit_org_sale_v2` was observed without the new item/amount checks previously expected from the direct SQL patch; this is a material mismatch requiring a fresh exact signature/definition capture before any remediation.
- The `sale_returns` / `sale_return_items` INSERT revocation is visible in the live ACL check. Existing RLS policies may remain but cannot grant INSERT without table privilege.

**Do not replay these changes.** First export the exact current definitions, grants, triggers, and policies; then prepare a reviewed, idempotent reconciliation migration whose preconditions assert the expected live definitions/ACL state.

## 5. Material integrity risks

1. **Migration drift:** 69 live ledger rows vs only a small subset of SQL artifacts in Git.
2. **Function drift:** live `edit_org_sale_v2` appears inconsistent with the previously applied patch.
3. **Return concurrency:** `review_return` lacks the required parent-sale serialization in the currently observed body.
4. **RLS/grant distinction:** RLS policies do not grant privileges; effective grants must be included in the baseline.
5. **No isolated staging target:** the project inventory previously returned only the default Production branch. CI ephemeral Supabase/Postgres fixtures are not a schema-faithful clone.
6. **Worker provenance:** Cloudflare Version ID cannot yet be tied conclusively to a Git commit; `2026-11-01` deployment compatibility date differs from candidate `wrangler.toml` `2026-12-13`.

## 6. Required baseline artifact set

Before preparing any deployable migration, capture and checksum all of the following from the same observation window:

- Schema and table definitions, columns, defaults, generated expressions, identity sequences.
- Primary/unique/check/foreign-key constraints and indexes.
- All RLS enable/force states and every policy definition.
- Table, schema, sequence, and function grants; default privileges.
- Every function definition, identity signature, owner, language, SECURITY DEFINER flag, search_path, and ACL.
- Every trigger definition and enabled state.
- Extension names, versions, schemas, extension configuration, and dependencies.
- Views, materialized views, types, enums, domains, sequences, publications, cron jobs, and relevant storage/auth configuration.
- Migration ledger rows and the exact SQL artifacts corresponding to each ledger version.
- Counts and integrity summaries for sales, sale items, returns, return items, invoices, and financial ledgers; no personal/customer data should be copied to staging.

## 7. Next actions

1. Obtain a full schema-only dump/snapshot from the exact Production database revision, with no row data or secrets.
2. Reconcile all 69 migration ledger entries to source SQL; identify missing migrations and out-of-band changes.
3. Capture current function/trigger/policy/grant definitions to versioned baseline artifacts.
4. Resolve the `edit_org_sale_v2` definition discrepancy and `review_return` serialization gap in a disposable local Supabase/Postgres environment.
5. Rebuild a schema-faithful isolated staging database using synthetic fixtures only. Do not create paid hosted resources without explicit approval.
6. Generate a timestamped migration only after the staging baseline is verified; do not apply it to Production as part of this reconciliation.
7. Separately obtain Cloudflare deployment metadata to prove the active Worker Version ID → source SHA mapping.

## Release decision

**HOLD — no Production migration, merge, or deployment is authorized by this report.**
This document is an inventory/reconciliation checkpoint, not a schema dump and not a deployable migration.
