# Latest-head CI and release metadata audit — 2026-12-14

Repository: hxcvii/salesapp
PR: #2
Inspected branch head: 6598c22e09fd36d82070aaf49e1163a9ccfa0db9

## Verified findings

- PR #2 is open, Draft, unmerged, and GitHub reports mergeable=true.
- Current PR head is 6598c22e09fd36d82070aaf49e1163a9ccfa0db9.
- GitHub Actions lookup for this exact SHA returned no workflow runs for either pull_request or push.
- Combined commit status lookup returned no status checks for this exact SHA.
- Therefore no fresh CI pass is established for the current PR head. Older successful runs must not be attributed to this commit.
- PR description is stale: it names older head 25958c2... and contains earlier checkpoints. Update the release summary only after current evidence is collected.

## Workflow trigger analysis

- cloudflare-build-validation.yml runs only on pull_request when wrangler.toml, public/**, or that workflow file changes. Documentation-only commits do not trigger it.
- return-exchange-postgres.yml runs on push only for a specific allowlist of SQL/test paths, or manually via workflow_dispatch. The latest documentation-only commit does not match that allowlist.
- supabase-local-return-integration.yml runs on pull_request for sql/tests/**, public/**, selected candidate SQL, or its workflow file. Despite the expected path match for the latest checkpoint documentation, no run is currently returned for the exact head SHA. Investigate event delivery/branch update before claiming it ran.

## Safe next steps

1. Reconcile GitHub event/run evidence for exact head 6598c22.
2. Run the PostgreSQL candidate workflow manually using workflow_dispatch if available, then record its actual result.
3. Ensure the Cloudflare static validation is triggered against the current PR head through a safe, explicit workflow trigger or a no-op workflow change only after review. Do not deploy.
4. Fix workflow path coverage so release-relevant SQL changes and documentation checkpoints cannot leave the expected tests silently unrun. Prefer explicit workflow_dispatch for repeatable manual verification and clear status reporting.
5. Refresh the PR body to identify the actual head and distinguish current-head evidence from older historical runs.

## Safety boundary

No Production SQL/data, Auth settings, Cloudflare configuration, deployment, merge, or paid staging resource was changed or authorized by this audit.
