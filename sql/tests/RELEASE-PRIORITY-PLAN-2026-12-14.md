# Tony8 release priorities and execution plan — 2026-12-14

Status: **HOLD / controlled pilot not yet release-ready**  
Repository: `hxcvii/salesapp`  
PR: [#2 — Harden sale edits and commission period boundaries](https://github.com/hxcvii/salesapp/pull/2)  
Inspected PR head: `a463e671ef6de674ec850fa1bab5df2062f4ce98` (current at 2026-12-14 14:34 +03:30)

## Current verified state

- PR #2 is open, Draft, unmerged, and GitHub reports it mergeable.
- Current PR head `a463e671ef6de674ec850fa1bab5df2062f4ce98` has two fresh workflow runs:
  - Cloudflare static asset build validation: run [49271510689](https://github.com/hxcvii/salesapp/actions/runs/49271510689) — **success**; v103 asset checks and Wrangler `deploy --dry-run` passed. This is not a hosted deployment.
  - Supabase local Auth/v103 integration: run [49271510502](https://github.com/hxcvii/salesapp/actions/runs/49271510502) — **in progress** at last check; the local Supabase Auth/PostgREST stack startup was still running. No final test result is claimed.
- Earlier successful runs belong to older commits and must not be substituted for current-head evidence.
- Local CI and static build validation are **not** a hosted production deployment or schema-faithful staging test.
- Active hosted Cloudflare Version ID supplied by the owner: `701a8f24-6f71-4680-97b8-9da779e73cd6`. Its exact source commit/branch is not established.
- Production Supabase project has no isolated staging/development branch. No billable staging resource has been approved.
- No Production SQL/data change or PR merge was performed as part of this review.

## Priority order

### P0 — Preserve production safety and establish release evidence

1. Keep PR #2 Draft and unmerged. Do not deploy its candidate SQL.
2. Map Cloudflare active Version ID `701a8f24-6f71-4680-97b8-9da779e73cd6` to an exact source commit and branch using deployment metadata or a reproducible asset/source fingerprint.
3. Resolve the compatibility-date discrepancy: hosted command used `2026-11-01`; PR `wrangler.toml` declares `2026-12-13`. Confirm intended runtime date before changing configuration.
4. Choose an isolated, schema-faithful staging target. Do not create a billable Supabase branch/project until cost is quoted and the owner explicitly approves it.

**Exit criteria:** exact deployed source identified; compatibility date explained; isolated staging target approved and reproducible.

### P1 — Validate database change safety in staging

1. Build staging from a verified schema baseline matching Production: migrations, functions, triggers, constraints, RLS policies, grants, owners, extensions, and relevant configuration.
2. Use synthetic identities and data only; disable or redirect push, email, webhook, and HTTP side effects.
3. Apply candidate changes only in staging.
4. Run the full return/edit test plan, independent-session concurrency tests, v103 browser smoke tests, and before/after catalog parity checks.
5. Complete historical return reconciliation. Existing Production sample is only 2 return headers and 2 return-item rows; this is insufficient for a full compatibility conclusion.
6. Obtain independent SQL review and rehearse rollback/recovery.

**Important limitation:** aggregate per-sale-item quantity/refund conservation does not prove each legacy return row received its intended individual sequential allocation. That historical per-return audit remains a release gate.

**Exit criteria:** all staging tests pass; catalog parity is evidenced; historical exceptions are reconciled; independent review and rollback rehearsal are signed off.

### P2 — Security and operational hardening

1. Review the four anon-executable SECURITY DEFINER RPCs individually: `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`. Confirm intended public contracts, rate limits, and disclosure behavior. Do not blanket-revoke.
2. Confirm trusted proxy/IP assumptions used by the accounting bridge lockout.
3. Review the guard invite-code disclosure with the product owner.
4. Plan a scoped Auth leaked-password-protection change and test its user impact before enabling.
5. Treat the broader 166 authenticated-executable SECURITY DEFINER advisor count as a function-by-function review queue, not proof of vulnerability.

**Exit criteria:** scoped decisions documented; no unrelated broad permission changes.

### P3 — Controlled Arastin pilot readiness

1. Prepare synthetic/demo accounts and data; never expose real staff/customer data in a management demo.
2. Verify role-based journeys for organization manager, section manager/supervisor, accountant, and sales consultant.
3. Test sale creation/edit, return review, commission/target/payment reporting, and exports using representative scenarios.
4. Record known limitations and ensure warehouse/unmet-demand capabilities are not presented as production-ready unless separately verified.
5. Define pilot success measures: data correctness, task completion, error rate, adoption, and time saved.
6. Obtain explicit management approval and agree on pilot scope, duration, support, and data-handling rules.

**Exit criteria:** repeatable demo, verified role permissions, documented limitations, and approved pilot plan.

### P4 — Product identity and commercial expansion

1. Keep the product name temporary for now; **TONY8 TEAM** is the creator/team identity, not the app name.
2. Resume naming only after pilot scope and product positioning are stable.
3. Finalize visual identity and product copy without implying unverified capabilities.
4. Expand beyond the first Arastin pilot only after measurable pilot evidence.

## Immediate next action

**Resolve P0 item 2:** identify the exact source revision behind the active Cloudflare Version ID. This is the safest next technical action because it establishes what code is actually running before any release decision.

## Approval boundaries

Owner approval is required before:
- creating any billable Supabase staging branch/project;
- changing Production SQL, data, Auth settings, or access grants;
- changing Cloudflare production configuration or deploying;
- merging PR #2;
- using real employee/customer data in a demo or pilot.

## Naming decision

Naming is deliberately not on the critical path. Candidate names such as NIVAR and KORIVA remain exploratory only; no name or domain is approved.
