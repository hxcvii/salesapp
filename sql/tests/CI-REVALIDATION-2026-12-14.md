# CI revalidation and review checkpoint — 2026-12-14

## Purpose
This file records a documentation-only checkpoint so the PR's test workflows are re-evaluated against the current branch after the prior checkpoint update. It does not change application code or production state.

## Last verified code checks
At code head `87482cd4a8a3ce7fc46f2d62db66f719e68eaeb9`:
- Cloudflare static asset build validation: run 49272276450 — success.
- Supabase local Auth and v103 integration: run 49272276501 — success.

The following documentation-only commit is expected to trigger the PostgreSQL candidate workflow on push and the Supabase local integration workflow on the PR because both include `sql/tests/**` in their path filters. A result must be checked before being called successful.

## Additional static review notes
- `sale-item-mutation-guard-v1.sql` serializes direct sale-item mutations and `save_sale` on the parent sale row before checking return history. It is explicitly a review candidate and must remain off Production until schema-faithful staging and lock-order tests are complete.
- The active v103 client-contract test checks RPC use for return/exchange/review and both edit RPC names. The browser smoke test uses a local synthetic Auth user and local Supabase endpoints.
- The PostgreSQL candidate workflow exercises the return allocation fixture, mutation guard, seller/manager edit assertions, and two-session race script on a disposable PostgreSQL service.
- The Supabase integration workflow additionally starts a local Auth/PostgREST stack and runs a Chromium smoke test. These local tests do not establish parity with the live Production schema.
- The Tehran period boundary SQL test is present in the local Supabase workflow. However, the candidate patch `sql/patch-bonus-period-tehran-boundaries.sql` is not currently applied by that workflow. Therefore CI currently tests the boundary fixture, not the actual candidate function replacement. Treat the candidate patch as unverified until a staging-equivalent test applies the patch to a faithful fixture and asserts its function body/behavior.

## Remaining non-CI release gates
1. Exact active Cloudflare Version ID to source SHA mapping remains unverified; `main@e520bd2` is only the strongest candidate.
2. Compatibility date mismatch remains unresolved: hosted command used `2026-11-01`, PR config says `2026-12-13`.
3. No isolated schema-faithful Supabase staging branch/project is available or approved.
4. Production has only two return headers and two return-item rows in the inspected sample; this is not a full historical per-return reconciliation.
5. External push delivery/crash-restart durability, independent SQL review, catalog parity, and rollback/recovery rehearsal remain open.

## Safety
Documentation only. Do not merge PR #2, apply candidate SQL to Production, alter Auth/grants, change Cloudflare configuration, deploy, or provision paid staging from this checkpoint.
