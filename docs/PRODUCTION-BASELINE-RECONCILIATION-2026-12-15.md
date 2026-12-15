# Production baseline reconciliation — 2026-12-15

Status: **READ-ONLY INVENTORY CAPTURED; CANONICAL SCHEMA BASELINE NOT YET RECONSTRUCTED.**
Target project: `hdblioqfcudgkgdfwnlh`.
Branch created from: `chore/sync-v103-source@50c990e140b51f7ab7dabfc9f301f5264b667290`.
No Production writes, deployment, merge, or staging resource creation was performed for this report.

## 1. Source-of-truth decision

- Frontend artifact: `public/index.html`, v103.
- `main` remains `e520bd2e90e36007e178bdd4f561af6d39d429e6`; it is the strongest candidate for the historical Worker source because the supplied deployment log and v103 asset fingerprint correlate with it. Exact Cloudflare Version ID → Git SHA mapping is still unproven.
- `chore/sync-v103-source` is the canonical source-reconstruction branch for the v103 client (127 manifest sections). Its latest inspected SHA at report creation: `50c990e140b51f7ab7dabfc9f301f5264b667290`.
- A follow-up CI comparison disproved the earlier parity claim: source-sync's `src/js/69-cf58.js` was stale. Rebuilding its 127 manifest sections differed from active `public/index.html` by 652 bytes, first at byte 587085. The source-sync branch remains uncorrected until the focused PR #13 is merged. The clean integration branch replaces that one source module with the exact `main` version; on its latest CI head, all 14 Build safety tests pass and `node build.js --check public/index.html` reports exact parity at 1,039,540 bytes.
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
| Trigger-event rows in information_schema | 43 |
| Unique non-internal triggers in pg_trigger | 23 |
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

## 8. Additional live platform inventory — 2026-12-15

### Supabase Edge Functions

The project reports 9 ACTIVE Edge Functions. Relevant observed deployment metadata:

| Function | Active version | verify_jwt | Source SHA-256 |
|---|---:|---|---|
| `guard-login` | 2 | false | `95677aacbd02060a0de52dd506a91f515838b6a7dc93cfb0b077d4f07b4e1a6a` |
| `staff-login` | 1 | false | `2dea35e6dbf07ca6ea55359d885b229c30631e8692490fc8ebe918eeb8ce00ca` |
| `nh-push-api-v2` | 1 | true | `6d9f70e692b95ad0dd9e9645202e67189fb88f7d57069c1b6f01b005fee01a3a` |
| `nh-push-send` | 2 | false | `30e0d34ecee194e81381e6db2b0164f9ae37fcf9043b906a57e2780369204f0c` |
| `owner-assistant` | 1 | false | `6b54919647cfaf9ef90b38834d876236d77997c5426c22ccc8c80df5a2866e8f` |
| `staff-admin` | 1 | false | `687f1dba1cb1d822ec5425a9b39199ff4cb90a0960ba84ed55c19c23e04f836a` |
| `guard-admin` | 1 | false | `3293c77fd45bb4f9614d09794b4a7cd37e5301f5b70df13a8e72690d2f308d57` |
| `nh-push-api` | 2 | false | `d4c38af63eeea9bc8cee8e947b3c0629056d42befd35ede58ab4aec814c74069` |
| `send-push` | 1 | false | `f21cb5df2139edd55b57245e1ed574156c7a0c3b9c7e1351ce45b3f8c4835128` |

All nine ACTIVE functions returned by the project inventory are represented in the table above. Function source bodies can be read from the Supabase connector, but no matching `supabase/functions` source tree was found in the inspected Git branch. Therefore Edge Function source-to-Git provenance is also untracked/unproven. The SHA-256 values above are live deployed source fingerprints, not Git commit hashes.

Several functions have `verify_jwt=false`; this is not automatically a vulnerability if the handler validates its own token or a strong service secret. Each endpoint must be reviewed individually. In particular, do not treat `verify_jwt=false` as evidence that authentication is absent, nor assume it is safe without checking the handler.

### Security advisor snapshot

The live security advisor returned:
- 4 `SECURITY DEFINER` functions executable by `anon`: `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`. These require endpoint-by-endpoint contract review; do not blanket-revoke.
- 166 `SECURITY DEFINER` functions executable by `authenticated`. This is a review inventory, not proof of 166 vulnerabilities.
- Leaked-password protection is disabled in Supabase Auth.
- `pg_net` is installed in `public`; do not move it until dependencies and scheduled jobs are inspected.
- 45 RLS-enabled tables have no policies; the inventory includes internal/private and service-only tables. No-policy RLS tables deny ordinary role access by default, but effective grants, owners, service-role access, and SECURITY DEFINER call paths still need review.

### Extension-list interpretation

The Supabase `list_extensions` endpoint lists both available and installed extensions. Only rows with a non-null `installed_version` are installed. The live SQL catalog confirms the seven installed extensions listed in section 2. Do not treat every extension in the available catalog as installed.

### Branch and environment state

Supabase branch inventory still returns only the default Production `main` branch. No isolated schema-faithful Staging branch exists. Project status is `ACTIVE_HEALTHY`, Postgres engine 17.11.0.018, region `eu-west-1`.

## 9. Updated release gate

The database inventory is now broader, but it is still **not a schema dump**. It does not contain every column, index, function body, trigger body, effective grant, Auth setting, scheduled job, or data-integrity invariant. The repository has no tracked Edge Function source tree in the inspected branch. A complete baseline must include both Postgres and deployed Edge Function artifacts before claiming that all deployed layers are reproducible from Git.

## 10. Critical live function and trigger fingerprints — follow-up read-only check

Exact live function signatures, MD5 fingerprints of `pg_get_functiondef`, owner, SECURITY DEFINER flag, and ACL snapshot:

| Function | Signature (identity arguments) | Definition MD5 | SECURITY DEFINER |
|---|---|---|---|
| `edit_org_sale_v2` | `uuid, uuid, text, bigint, jsonb, jsonb` | `f041161627d9f5dad3fd2852702fe532` | yes |
| `edit_org_sale_manager_v2` | `uuid, uuid, text, bigint, jsonb, text, jsonb` | `0febcf943615dfd4ec3d2710fe4ac473` | yes |
| `review_return` | `uuid, text` | `7ea55cb019112f435f3bc24efe9454a2` | yes |
| `request_return` | `uuid, text, jsonb` | `a57bfad9fc10437b088a8796b052367e` | yes |
| `exchange_sale` | `uuid, jsonb, jsonb, text` | `5422a5dc823bfefb139e41d4649b6a8a` | yes |
| `issue_invoice` | `uuid` | `cc79237ae01e3d845e46f55526f27c4d` | yes |
| `delete_sale` | `uuid, text` | `f45962de9f7cc44e225c33942867a37d` | no |
| `sale_delete_own` | `uuid, text` | `2c38d1f4305517eeb63fae376d4c422d` | yes |

All listed functions are owned by `postgres`. Authenticated has EXECUTE on the expected seller-edit and return-review RPCs; anon does not have EXECUTE on the seller-edit RPC.

### Live return trigger state

The following relevant triggers are present and enabled:
- `trg_check_return_amount` BEFORE INSERT/UPDATE on `sale_return_items`, calling `app_private.check_return_amount()`.
- `trg_check_return_quantity` BEFORE INSERT on `sale_return_items`, calling `app_private.check_return_quantity()`.
- Audit triggers `audit_sale_returns`, `audit_sale_return_items`, `audit_commission_payments`, `audit_commission_bonuses`, and `audit_sale_fix_requests` are enabled for INSERT/UPDATE/DELETE.
- Push triggers on returns, commission payments, and bonuses are also enabled.

The live `check_return_amount()` still validates `refund_total_minor = round(quantity * unit_refund_minor)`. The live `check_return_quantity()` locks the sale row for legacy amount-only returns, but for itemized returns it locks the `sale_items` row, then checks prior returned quantity. The candidate v2 design intentionally replaces this legacy trigger arrangement with one canonical cumulative allocator and parent-sale serialization. **Candidate v2 is not deployed**; the live trigger state proves that the old quantity trigger remains present.

The live `review_return` definition still locks the return row first and reads the parent sale without `FOR UPDATE`. This does not meet the candidate's parent-sale-first serialization rule.

### Important reconciliation correction

The live `edit_org_sale_v2` definition fingerprint above is the exact current baseline. Its body currently does not contain the stricter item-total validation previously expected from the direct SQL work. The previous note about direct DDL success must therefore not be treated as proof that the intended function definition persisted. Re-read and compare the full body at the start of any future remediation; do not rely on prior success messages or run a replacement blindly.

## 11. Evidence handling

The MD5 values above are change-detection fingerprints for the exact current function definitions, not security proofs and not cryptographic release attestations. A proper export must retain full function bodies and SHA-256 checksums in version control. Re-run the fingerprints after any approved staging change and compare before/after snapshots.

## 12. Branch topology reconciliation — follow-up

A fresh GitHub compare confirms the open implementation branches are not simple descendants of the v103 source-sync branch:

| Compare | Relationship | Implication |
|---|---|---|
| `main` → `chore/sync-v103-source` | 28 ahead, 0 behind | Source-sync is a clean forward line from main |
| `chore/sync-v103-source` → `fix/manager-edit-return-integrity` | diverged; fix branch 234 ahead and 28 behind | Do not merge PR #2 directly into the source-sync branch or main |
| `chore/sync-v103-source` → `fix/build-fail-closed-v1` | diverged; build-safety branch 8 ahead and 28 behind | Reconcile/rebase the small build-safety patch onto source-sync before integration |
| `chore/sync-v103-source` → `reconcile/production-baseline-2026-12-15` | 4 commits ahead, 0 behind | This branch contains documentation-only baseline evidence |

PR #2's diff against main contains a focused set of candidate workflows, SQL drafts/tests, `wrangler.toml`, and a small `public/index.html` edit, but its branch history contains 234 commits not in source-sync. This is a history/topology risk even if the visible file diff looks reasonable. The safe path is **not** to merge the full PR branch as-is. Instead, create a clean integration branch from the v103 source-sync commit and selectively transplant reviewed files/commits, then rerun the complete CI suite against that clean head.

PR #3's build safeguard is only three files in its compare diff (workflow, `build.js`, and build tests), but its branch also predates the 28 source-sync commits. Port only the reviewed fail-closed implementation and its tests onto a clean v103-based integration branch.

PR #12 is a draft documentation-only PR targeting `chore/sync-v103-source`. It does not merge or deploy anything. Keep it draft until the baseline document is reviewed.

## 13. Revised integration plan

1. Preserve `chore/sync-v103-source@50c990e140b51f7ab7dabfc9f301f5264b667290` as the current v103 source reconstruction checkpoint.
2. Create a clean integration branch from that SHA (not from main and not from the divergent PR #2/#3 branches).
3. Port the fail-closed Build change from PR #3 as a focused three-file change; verify the Build output hash remains identical to v103.
4. Port only the selected CI workflows and tests from PR #2. Keep SQL candidate files in a non-deployable review folder; do not copy them into a migrations directory.
5. Resolve the live DB discrepancies against the exact Production function/trigger fingerprints captured above. No candidate SQL is applied to Production.
6. Re-run all CI workflows on the clean integration head. Only after the DB baseline and staging plan are complete should a deployable migration be generated.
7. Keep PR #2 and PR #3 open/draft until their reviewed changes are represented by clean, source-aligned commits. Do not merge their divergent histories wholesale.

## 14. v103 source parity discrepancy found and corrected on clean integration branch

The first clean-branch CI run exposed a real mismatch that had been missed by the earlier source-sync audit:

- `src/js/69-cf58.js` on `chore/sync-v103-source` was 4,078 characters and contained an older v58 explanation.
- The corresponding `main/src/js/69-cf58.js` was 4,588 characters and its content appeared exactly in `main/public/index.html`.
- The stale source module generated an output 652 bytes shorter than the active artifact; the first mismatch was at byte 587,085.
- The string-based builder and Buffer-based builder produced identical output, proving this was source-content drift, not a bug in the new builder algorithm.
- The clean integration branch replaced only this source module with the exact file from main.
- Latest CI on the clean integration head: **14/14 Build safety tests passed**; generated output is **1,039,540 bytes** and byte-identical to `public/index.html`.

This correction is committed on `integration/v103-clean` and is part of PR #13. Do not claim that `chore/sync-v103-source` is parity-clean until that PR is merged and parity is re-run on the updated source-sync head.

The Cloudflare Pages check on the PR is a separate preview-deployment status and is failing; it is not the Build safety workflow and does not indicate that the Production Worker was deployed or changed. The Build safety checks themselves are green. Investigate Pages preview configuration separately; do not change Production Worker settings to address it.


## 15. Final metadata snapshot correction

The 43 count from `information_schema.triggers` is a count of trigger-event rows (a trigger that handles multiple events can appear more than once). The authoritative unique user-trigger count from `pg_trigger` is 23, excluding internal triggers. The baseline JSON records the 23 unique definitions. Do not compare these two counts as if they were the same unit.

## 16. Direct Production hardening read-back — 2026-12-15

A follow-up read-only function-definition inspection confirmed these live changes are present:

- `public.issue_invoice(uuid)` selects the organization sale `FOR UPDATE` before allocating or returning the invoice number.
- `app_private.bonus_base(uuid)` uses explicit `Asia/Tehran` start-inclusive / next-day-exclusive period boundaries.
- `public.delete_sale(uuid,text)` blocks voiding when return rows exist in requested, pending, approved, or completed states.
- `public.sale_delete_own(uuid,text)` locks the sale row and blocks deletion when refunds or active/pending return states exist.

These are now confirmed by live function-body read-back, not merely by prior SQL success responses. This does **not** resolve the separate live discrepancies in seller/manager edit RPCs, return-context fields, or return-review lock ordering.

## 17. Live return/exchange RPC read-back — confirmed release blocker

A fresh read-only capture of the live Production definitions confirms the core return-integrity candidate is **not deployed**:

- `public.request_return(uuid,text,jsonb)` reads the parent sale without `FOR UPDATE`, has no advisory parent-sale lock, and persists each line as `round(quantity * unit_refund_minor)`.
- `public.exchange_sale(uuid,jsonb,jsonb,text)` has the same missing parent-sale serialization and per-unit multiplication behavior for returned lines.
- `public.review_return(uuid,text)` locks the return row first, then reads the parent sale without `FOR UPDATE`; this is the wrong lock order for serializing all reservations against the same sale.
- `public.return_context(uuid)` returns `qty`, `remaining`, and rounded `unit_refund`, but does not return `sold_quantity`, `line_total_minor`, `prior_quantity`, or `prior_refund_minor` needed by the v104 cumulative preview.
- Legacy `check_return_amount` and `check_return_quantity` triggers remain enabled; no canonical `_allocate_sale_return_items` function is present in the live catalog.

The v2 candidate replaces these paths with a cumulative per-item allocator and parent-sale-first serialization, and the isolated PostgreSQL + local Supabase concurrency suites passed on synthetic fixtures. This is strong test evidence, but it is **not** a schema-faithful Production staging rehearsal. Do not release v104 or apply the candidate to Production until the exact live schema dependencies, trigger interactions, grants, and historical-return compatibility have been reviewed in an isolated staging copy.
