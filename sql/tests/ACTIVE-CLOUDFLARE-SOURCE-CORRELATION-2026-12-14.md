# Active Cloudflare version source correlation — 2026-12-14

Status: **PARTIAL CORRELATION — exact Version ID to commit mapping remains unverified.**  
No screenshot, user upload, Cloudflare setting change, or production deployment was required or performed.

## Evidence checked through GitHub

1. The repository default branch is `main`.
2. The latest commit returned by GitHub's repository-scoped commit search is `e520bd2e90e36007e178bdd4f561af6d39d429e6` (`Add files via upload`), timestamped `2026-12-03T19:49:19Z`.
3. That commit's diff contains:
   - `const APP_VER = 103` in `public/index.html`;
   - `public/version.json` updated to version 103;
   - `public/sw.js` cache key `sales-v103`.
4. The current `main` branch files independently confirm:
   - `public/version.json`: version 103, date 2026-12-03;
   - `public/sw.js`: `const V = "sales-v103"`.
5. The owner previously supplied a successful hosted Cloudflare log with Worker `salesapp`, production URL `https://salesapp.ihosseinamiri75.workers.dev`, and active Version ID `701a8f24-6f71-4680-97b8-9da779e73cd6`. The logged command was `npx wrangler deploy --assets=public --name salesapp --compatibility-date=2026-11-01`.
6. The timing and v103 asset fingerprint make `e520bd2` on `main` the **strongest candidate** for the source revision of the active deployment. However, the supplied build log did not contain a source SHA, and the available Cloudflare connection does not expose deployment/version metadata. Therefore this is correlation, not proof.

## PR branch comparison

- PR #2 head at the audit: `f60a4cb0b15b8d87ec1e7a4a23ae568a193f25cb`.
- PR head is 173 commits ahead of `main`, with 28 changed files at that point.
- PR adds `wrangler.toml` with `compatibility_date = "2026-12-13"`; `main` has no `wrangler.toml`.
- The historical hosted command explicitly overrides the compatibility date with `2026-11-01`.
- Therefore the PR branch must not be assumed to be the currently deployed source, and its compatibility-date change must not be deployed without an explicit decision.

## Safe conclusion

- **Likely source:** `main@e520bd2` (high-confidence candidate from timestamp + v103 asset fingerprint).
- **Exact Cloudflare Version ID mapping:** not verified.
- **Production state:** no changes made by this correlation check.
- **Release decision:** PR #2 remains Draft / HOLD. Do not merge or deploy based on this correlation alone.

## What can proceed without owner input

- Continue static code review, local synthetic CI, documentation, and release-readiness work on the PR branch.
- Recheck CI results and inspect candidate changes.
- Do not create billable staging resources, alter Production, or deploy without explicit approval.


## Follow-up verification from the current PR tree

At the later read-only review on 2026-12-14:
- Current PR head had advanced through documentation commits; the latest inspected head before this update was `e8913f38887e5c5524896c891328d51210a7d53d`.
- PR #2 remained Open / Draft / Unmerged and GitHub reported `mergeable: true` in the latest snapshot. This supersedes an earlier transient `mergeable: false`; the value should be refreshed before any eventual merge.
- The current PR tree contains only three workflows: `cloudflare-build-validation.yml`, `return-exchange-postgres.yml`, and `supabase-local-return-integration.yml`. There is no repository workflow that deploys the Worker.
- `cloudflare-build-validation.yml` runs on PR changes to `wrangler.toml`, `public/**`, or itself. It checks the v103 asset and runs `wrangler@4.148.0 deploy --dry-run`; the workflow explicitly does not deploy.
- The dry-run reads the PR's `wrangler.toml` compatibility date `2026-12-13`. The historical hosted deployment command explicitly overrode the date to `2026-11-01`. These are two different validation/deployment configurations; no evidence currently proves the date change is safe or required.
- The current `main` tree has no `wrangler.toml`; the PR branch adds it. Therefore the config is candidate-only and must not be treated as the active production config.

## Release gate impact

The Cloudflare source mapping remains **unverified**. The most defensible source candidate remains `main@e520bd2` based on the v103 asset fingerprint and timing, but there is no Cloudflare Version ID → source SHA evidence. The PR's dry-run is useful static validation only; it is not a production deployment test and does not resolve compatibility-date parity.

Do not deploy the PR branch or alter the production compatibility date as part of this review.
