# Tony8 v103 — Branch Review Report

Date: 2026-12-10
Repository: hxcvii/salesapp
Reviewed branch: chore/sync-v103-source
Base: main

## Outcome

The source archive was uploaded and extracted successfully on the working branch. This review is a static repository review only; it is not a full application security audit or production approval.

## Verified facts

- Branch comparison: 6 commits ahead of main, 0 behind.
- The branch diff adds the v103 source parts and updates src/manifest.json.
- The source manifest contains 127 build parts, including src/js/105-v103-owner-glass.js.
- GitHub Actions run 48609742014 completed with conclusion success.
- The workflow ran node build.js --check public/index.html successfully.
- public/index.html and public/version.json were not changed in the branch diff.
- No deployment, database migration, SQL execution, or Edge Function change was performed in this review.

## Findings

### F-01 — Arastin-specific product-code seed remains in shared source
File: src/js/69-cf58.js
The SEED array still contains an organization-name match for «آراستین» with a fixed product-code prefix and length. This is a tenant-specific default embedded in a product intended for multiple organizations. It is not by itself proof of cross-tenant data exposure, but it is a portability/configuration defect and conflicts with the earlier generic-product requirement.
Recommendation: move organization-specific defaults to organization-owned configuration, or remove the hard-coded seed and rely on per-organization learned formats.

### F-02 — Archive-sync workflow has broad repository write permission
File: .github/workflows/sync-v103-source.yml
The workflow declares contents: write and extracts a committed ZIP before copying its src directory. It is scoped to the working branch and currently validates the result with a read-only build check, but it still has a broad repository write token.
Recommendation before reusing this workflow: validate archive paths and file types, reject symlinks/path traversal, constrain the token/branch where possible, and pin third-party actions to immutable commit SHAs.

### F-03 — Production security blockers remain outside this source-sync diff
This branch review does not resolve the previously documented backend findings: missing/recovery status of active Edge Function sources, authorization and tenant ownership controls for nh-push-api / nh-push-send, SECURITY DEFINER review, leaked-password protection, secret configuration, and real-device/multi-role pilot tests.
Recommendation: complete the backend/function inventory and authorization review before onboarding real customer data.

## Decision

- Source synchronization: PASS.
- Read-only build equivalence check: PASS.
- Static branch review: CONDITIONAL; F-01 and workflow hardening remain.
- Merge to main: NOT APPROVED by this review.
- Production deployment / real customer data: NOT APPROVED.

## Safe next action

Keep this branch isolated. Fix F-01 and harden the archive workflow in a follow-up commit, then run focused role/tenant isolation and backend-function reviews. Do not merge or deploy as part of this step.


## Follow-up fixes — 2026-12-10

- F-01 addressed on the working branch: removed the hard-coded Arastin product-code seed and the fallback that applied it. Product-code format inference now relies on codes learned within the selected organization on the current device; no organization-specific prefix is embedded in this shared source file.
- F-02 addressed in the archive workflow: checkout action pinned to an immutable commit SHA; archive entries are checked for absolute/traversal paths and symlinks; expected archive root and required v103 files are validated; manifest entries are checked before copying only src/.
- Workflow trigger is restricted to archive upload changes. Editing the workflow itself no longer re-extracts the ZIP and overwrites subsequent source fixes.
- The hardened archive workflow run 48610510512 completed successfully. Its safe extraction and preserved-output build-check steps both passed.
- The follow-up source-only edit was verified by re-reading the committed file: no Arastin-specific seed, prefix, or seed fallback remains.
- Current branch comparison: 12 commits ahead of main, 0 behind. public/index.html and public/version.json remain unchanged in the branch diff.

## Remaining verification

- The build-check passed during the hardened archive workflow run, before the final source-only F-01 cleanup commit. A fresh build-check after that cleanup has not yet been executed.
- No browser/device regression tests, backend authorization tests, database changes, merge, or deployment were performed.
- Merge and production approval remain withheld.
