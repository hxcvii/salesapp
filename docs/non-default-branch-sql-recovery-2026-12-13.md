# Non-default branch SQL recovery review — 2026-12-13

**Status: read-only repository review. No SQL in this document was executed against Supabase.**
**Repository:** `hxcvii/salesapp`
**Target PR:** #11, `spec/create-sale-operation-receipts`
**Scope:** inspect all 13 currently listed branch trees for SQL, migration, schema, baseline, and archive files; inspect the four additional SQL files found outside the default branch.

## Findings

The 13 current branch trees were checked recursively. Most expose the same nine historical SQL files already classified in the receipt specification. Two branches contain additional SQL files not present on `main`:

### `fix/manager-edit-return-integrity`

1. `sql/patch-manager-edit-return-integrity.sql`
   - Header explicitly says **PREPARED ONLY** and not executed against Supabase Production.
   - Proposes replacements for seller and manager organization-sale edit functions, a shared return-item validator, and changes to return/exchange paths.
   - It is a substantial multi-function patch, not a harmless isolated constraint. It changes sale-edit validation, return accounting, exchange creation, row-lock sequencing, and grants.
   - It must be reviewed against the exact live function definitions, constraints, triggers, grants, and frontend payload contract before any staging test. Its own header requires backup and exact live-definition review.
   - Do not cherry-pick or execute it as a migration solely because it exists on this branch.

2. `sql/patch-bonus-period-tehran-boundaries.sql`
   - Header explicitly says **PREPARED ONLY** and not executed against Supabase Production.
   - Replaces `app_private.bonus_base(uuid)` so DATE period boundaries are converted using `AT TIME ZONE 'Asia/Tehran'`, rather than relying on the database session timezone.
   - This is a plausible accounting correctness fix, but it still requires comparison with the live function, business confirmation of Tehran-local period semantics, and tests at both inclusive/exclusive boundaries before staging.

### `chore/sync-v103-source`

3. `docs/patches/2026-12-10-protect-push-subscription-owner.sql`
   - Header explicitly says **REVIEW ONLY** and not executed against Supabase.
   - Proposes changing `public.save_push_subscription` so an endpoint conflict updates subscription keys only when the existing row belongs to `auth.uid()`; cross-user endpoint takeover raises an error.
   - Its header requires a staging backup and two-user regression tests before production approval.
   - This is consistent with the previously identified push-subscription ownership risk, but it is a proposal, not proof that the live function has been fixed.

4. `docs/patches/2026-12-11-test-push-subscription-owner.sql`
   - Header says **STAGING ONLY**, to run after the proposed 2026-12-10 patch.
   - Requires two existing test-user UUIDs in a disposable staging project's `auth.users`; it rolls back test data.
   - It checks owner refresh, cross-user takeover rejection, anonymous rejection, cross-user delete protection, owner delete, and function EXECUTE grants.
   - It explicitly does not replace a real two-device PWA test. It has not been run as part of this review.

## Repository-history interpretation

- These four files are additional branch-local artifacts, not migration sources proven to be applied.
- The two manager/bonus SQL files were found in the manager-edit branch; the two push files were found in the v103 source-sync branch.
- The other checked branch trees did not reveal a complete migration archive or a `supabase/migrations/` directory.
- The nine SQL files on `main` remain the only default-branch SQL set previously classified in sections 33–35.
- This search narrows the source-recovery gap but does not recover the missing 69-entry migration history. It does not establish whether any of the four proposals were applied manually through the SQL editor or superseded by later live changes; compare exact live definitions and ledger records before making that determination.

## Safe next steps

1. Preserve all four files as historical proposals until each is compared against the current live catalog and migration ledger.
2. Prioritize a fresh read-only comparison of the two push subscription functions and their grants against the proposed ownership patch; then use a disposable two-user environment for the included SQL regression test and a real two-device PWA test.
3. Review the manager/return patch independently from the bonus timezone patch. Do not combine them into one migration or assume they are prerequisites for the sale-create receipt RPC.
4. Do not cherry-pick, execute, deploy, merge, or alter Production based on branch presence alone.

## Safety record

This review read GitHub branch metadata, recursive repository trees, and the four SQL file contents. No Supabase RPC or business-data query was invoked. No SQL/DDL/DML, grant, policy, migration, Edge Function, frontend, branch, merge, or deployment was changed.
