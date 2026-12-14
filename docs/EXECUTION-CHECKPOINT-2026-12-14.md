# Execution checkpoint — 2026-12-14

## Current PR state
- PR #2 remains open, Draft, and unmerged.
- Head at inspection: `71e85bdadb67f68a6c00621089aa688404b0d337`.
- GitHub reports the PR mergeable; this is not a release approval.

## Fresh CI on this head
- Cloudflare static asset build validation: run [49271834716](https://github.com/hxcvii/salesapp/actions/runs/49271834716) — **success**.
- Supabase local Auth/v103 integration: run [49271834644](https://github.com/hxcvii/salesapp/actions/runs/49271834644) — **in progress** at inspection.
- The Supabase job completed checkout, Node setup, PostgreSQL client installation, Supabase CLI setup, and local project initialization. It remained at **Start local Supabase Auth and PostgREST stack**. No later assertions ran, so no end-to-end pass is claimed.
- The GitHub job-log retrieval endpoint returned a storage 404; root cause cannot be established from available evidence.

## Additional review
- The workflow uses a fresh isolated local Supabase stack and synthetic CI credentials; no Production endpoint is configured in the workflow.
- The staging runbook explicitly requires schema-faithful staging, synthetic data, side-effect isolation, separate DB sessions, catalog parity, historical return reconciliation, independent SQL review, and rollback rehearsal.
- The candidate runbook identifies `save_sale` and direct `sale_items` INSERT/DELETE paths as needing the same parent-sale-first serialization contract. This remains a staging proof requirement.
- The active Cloudflare Version ID to source commit mapping remains partial correlation only. `main@e520bd2` is the strongest candidate based on v103 fingerprints and timing, not a proven mapping.

## Decision
**HOLD.** No Production SQL, data, Auth settings, grants, Cloudflare configuration, or deployment changed. No PR merge performed. No paid staging resource created.

## Next safe actions
1. Inspect the Supabase startup run result again; if it fails or repeatedly stalls, isolate the service startup issue in CI before relying on the integration workflow.
2. Keep using the separate disposable PostgreSQL candidate workflow and pure arithmetic/client-contract tests where available; do not treat them as substitutes for Auth/PostgREST and schema-faithful staging.
3. Continue code review and prepare a reproducible staging path without copying real employee/customer data.
