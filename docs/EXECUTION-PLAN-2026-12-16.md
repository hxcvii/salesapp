# Tony8 — Execution & Release Plan
**Snapshot:** 2026-12-16  
**Repository:** `hxcvii/salesapp`  
**Main baseline:** `d69c5db514d80a11c53d5f5f5194eab47349fcf6`  
**Active product baseline:** v103  
**Decision:** Guided demo = GO; organizational Production rollout = NO-GO.

> This document is an evidence-based operational snapshot. It does not authorize Production writes, database migrations, PR merges, or deployments.

## 1. Executive decision

Tony8 can be demonstrated as a guided product prototype using the standalone demo and the v103 visual reference. It must not yet be sold as a fully production-ready organizational platform. A known Production authorization risk remains on `public.sales`, and return/refund hardening is still candidate-only.

## 2. Current technical status

| Work item | Current evidence | Decision |
|---|---|---|
| PR22 — narrow Production sales UPDATE policy | Draft; 3 GitHub Actions checks pass on head `5684845646b11f0de205bad89ada8cfb49d79c1e`; Cloudflare Pages preview failed | Keep Draft; obtain Pages logs and hosted Supabase role validation |
| PR32 — cumulative return/refund limits | Draft; mergeable; isolated PostgreSQL, build-safety and source-parity checks passed | Keep unmerged until hosted validation |
| PR33 — parent-sale lock ordering and review hardening | Draft; mergeable; 3 checks passed on head `39c160746abc1604f1d060379252a058d0242598`; Cloudflare Pages preview succeeded | Keep unmerged; hosted validation and same-item stress remain |
| Production anomaly preflight | Six read-only anomaly classes returned zero on Production and Staging in the recorded snapshot | Re-run immediately before rollout; zero anomalies do not close authorization gaps |
| Main branch protection | GitHub reports `protected=false`, checks not enforced | Manual repository settings action required; Issue #27 remains open |
| Staging | Hardening exists, but no real hosted authenticated-role tests; no synthetic Auth users or sale rows were created | No claim of end-to-end hosted validation |
| Production | No migration or data write performed in this review | Preserve current state until explicit approval |

### Known Production blockers

1. `sales_void_org_own_recent` grants broad table-level UPDATE capability for qualifying organization sales, while its WITH CHECK condition only constrains the resulting row to a voided state. This can permit changes to non-void metadata columns. The supported v103 void flow uses `sale_delete_own(p_id,p_reason)`; the broad direct UPDATE policy remains a release blocker.
2. Production `request_return` and `exchange_sale` can skip invalid payload rows using `continue`, rather than rejecting the entire request.
3. Production `review_return` locks the return row before the parent sale; the candidate reverses this order to serialize competing refund decisions.
4. PR32/33 are candidates, not applied migrations. Hosted role validation, same-item stress, and schema-faithful Staging validation are still required.
5. Cloudflare Pages preview for PR22 failed; the available GitHub integration does not expose the Cloudflare dashboard build log. Do not guess the cause.

## 3. Safe execution order

### Gate A — evidence and code review
- Review PR22 diff against active v103 RPC usage and personal-owner UPDATE behavior.
- Review PR32/33 SQL against actual Production table/function definitions; do not copy Staging RPCs wholesale.
- Verify function ownership, SECURITY DEFINER, search_path, grants, trigger ordering, RLS behavior, and rollback plan.
- Obtain Cloudflare Pages logs for PR22 and resolve the preview failure.
- Keep all three PRs Draft until their specific gates pass.

### Gate B — Staging validation
- Use a schema-faithful Staging snapshot or carefully reconstructed schema.
- Validate authenticated seller, manager, personal owner, and unauthorized user behavior.
- Test direct organization sale UPDATE denial and supported `sale_delete_own` RPC success.
- Test full atomic rejection of malformed return/exchange payloads.
- Stress same-item and different-item concurrent return approvals; verify sale-wide and per-line ceilings.
- Verify rejected-to-requested reactivation, duplicate review rejection, and notification/exchange side effects.
- Do not create test identities or write synthetic rows unless separately authorized.

### Gate C — Production change control
- Re-run the six read-only anomaly checks.
- Confirm current schema/function hashes and backups.
- Produce exact migration sequence, rollback SQL, post-migration assertions, and operator checklist.
- Obtain explicit approval before any Production SQL write.
- After approval, apply one migration at a time, verify catalog and RPC behavior, then run smoke tests.
- No live deployment until database gates and application parity both pass.

### Gate D — release governance
Configure `main` protection:
- Require pull requests.
- Require source/active-app parity and build-safety checks.
- Require demo verification when demo files change.
- Require branches up to date where practical.
- Block force pushes and branch deletion.
- If the repository is solo-maintained, document the reviewer exception rather than inventing a reviewer.

## 4. Product and demo status

### Existing assets
- Active product baseline: `public/index.html`, v103.
- Standalone demo: `demo/tony8-demo.html`; mock-only, in-memory, no backend writes.
- Product profile: `docs/PRODUCT-PROFILE.md`.
- Media pack: `docs/MEDIA-PACK-SCREENSHOTS-AND-VIDEO.md`.
- Visual fidelity reference: `docs/DEMO-VISUAL-FIDELITY.md`.
- Presentation brief: `docs/CANVA-DECK-BRIEF-V103.md`.
- Release readiness record: `docs/RELEASE-READINESS-2026-12-16.md`.

### Demo destinations
- Main Worker: https://salesapp.ihosseinamiri75.workers.dev
- Standalone demo: https://tony8-demo.pages.dev
- PR33 preview (successful Pages deployment reported by Cloudflare bot): https://e1b83de3.tony8-demo.pages.dev

A preview deployment is not the production app. The PR33 preview demonstrates the branch build, not a Production database migration.

### Media deliverables still missing
- Genuine screenshots captured from the verified live v103 app.
- Final deck with genuine screenshots.
- Final MP4 video.
- Final approved product name/brand lockup.

Do not use conceptual warehouse/unmet-demand mockups as shipped functionality. Label mock data and concepts clearly. Do not claim organizational Production readiness or security certification.

## 5. Sales-readiness workstream

1. Keep the guided demo focused on current v103 flows: role-based home, seller workflow, sales list, quick/detailed sale capture, and supported organization views only where verified.
2. Explain the boundary between the live product and mock-only demo in the opening minute.
3. Use a short discovery sequence: store structure, number of sellers/branches, current sales recording method, reporting pain, and required access boundaries.
4. Offer a limited pilot only after technical Gate C; do not onboard real customer data before that.
5. Pricing remains a hypothesis, not a published offer: sellers free; organization administration/reporting paid. Validate willingness-to-pay in interviews before fixing price.
6. Initial commercial target: Arastin as design-partner/pilot candidate, not a public customer reference until written permission is granted.

## 6. Demo talk track (5 minutes)

- 0:00–0:40 — Problem: sales activity is fragmented across people and manual reporting.
- 0:40–1:30 — Seller: quick entry, sales history, personal performance.
- 1:30–2:30 — Manager: role-aware visibility and team operations, only within the demo's implemented scope.
- 2:30–3:30 — Organization boundary: personal seller data is not automatically exposed; approved organization access is the intended model and must be validated on hosted roles.
- 3:30–4:20 — Roadmap: warehouse and unmet-demand concepts are planned, not live.
- 4:20–5:00 — Ask: select one store workflow for a controlled pilot after security clearance.

## 7. Release acceptance checklist

- [ ] PR22 Pages failure root cause understood and fixed.
- [ ] Hosted authenticated-role tests pass.
- [ ] PR32/33 reviewed against Production schema and dependencies.
- [ ] Same-item and different-item concurrency tests pass.
- [ ] Full Staging validation passes.
- [ ] Main branch protection enabled and verified by API.
- [ ] Production backup and rollback plan documented.
- [ ] Explicit Production approval recorded.
- [ ] Production migrations applied and post-checks pass.
- [ ] Worker and Pages versions verified against intended release.
- [ ] Genuine screenshots and final presentation/video completed.
- [ ] Pilot smoke tests and operational support process ready.

## 8. Current release decision

**GO:** Guided demo with synthetic data and explicit scope labels.  
**NO-GO:** Production organizational onboarding, live customer data, public security claims, or general availability.

**Next critical action:** resolve PR22 Cloudflare build failure and complete hosted authenticated-role validation before considering any merge or database rollout.


## 9. Live Supabase revalidation — 16 Dec 2026, 11:22 (+03:30)

A new read-only inspection was completed directly against both linked Supabase projects. Both are `ACTIVE_HEALTHY`; Production reports PostgreSQL 17.11.0.018 and Staging 17.12.0.002.

- Production still has both `sales_update_personal_owner` and `sales_void_org_own_recent` UPDATE policies on `public.sales`.
- Staging has only `sales_update_personal_owner`; authenticated still has table-level UPDATE privilege, with RLS policy scope providing the row restriction.
- Production `request_return` and `exchange_sale` still use permissive `continue` handling for malformed return rows; Staging calls `app_private._validate_return_payload`.
- Production `review_return` is row-first; Staging also remains row-first. PR33 is still required for parent-first review locking.
- Supabase Advisor warning inventory is similar across both environments: 4 anon-callable SECURITY DEFINER functions, 164 authenticated-callable SECURITY DEFINER functions, 9 RLS initplan warnings, 2 duplicate indexes, 6 Production / 5 Staging multiple-permissive-policy findings, 1 public-schema pg_net extension, and leaked-password protection disabled. 46 RLS-enabled/no-policy findings are informational.
- A Production catalog scan found 181 SECURITY DEFINER functions in public; all 181 have a function-level search_path setting. The four anon-callable functions were individually inspected and appear to serve intentional bridge-ingest, guard-invite, invite-preview and client-error logging workflows, but still require secret/token and authorization review. This is static review, not a penetration test.
- No Auth users, sales, return rows, schema changes, or migrations were created by this inspection.

See `docs/SECURITY-ADVISOR-AUDIT-2026-12-16.md` for evidence, caveats and prioritized remediation.

### Updated CI status from GitHub Check Runs API

- PR22 head `5684845646b11f0de205bad89ada8cfb49d79c1e`: PostgreSQL, build-safety and source-parity pass; Cloudflare Pages fails.
- PR32 head `704c81b22eda707c7cc66fed61c79aee600ac1de`: PostgreSQL, build-safety, source-parity and Cloudflare Pages all pass.
- PR33 head `39c160746abc1604f1d060379252a058d0242598`: PostgreSQL, build-safety, source-parity and Cloudflare Pages all pass.
- PR35 documentation head `1d9a5656886b97d62da307305f3426bec57c1497`: Cloudflare Pages passes; docs-only changes did not trigger the PostgreSQL/build-safety/source-parity workflows.

The branch-protection API still reports `main.protected=false`. PR35 remains Draft and mergeable. No PR was merged.


### Canva presentation handoff

The editable 8-slide PowerPoint draft was successfully imported into Canva as an 8-page 1920×1080 presentation:
- Edit: https://www.canva.com/d/ZB-OZjucEE0dVa-
- View: https://www.canva.com/d/jEg48fmXaMdHrBL
- Design ID: `DAHd3_3hon8`

This remains a draft. Genuine screenshots are not inserted; the existing screenshot placeholders remain. The imported slide text contains one legacy reference to Product Profile v1.0 that should be corrected to v1.1 during final editorial review. No video was generated.


## Correction after trigger-level catalog inspection — 16 Dec 2026, 11:28 (+03:30)

The trigger definitions were queried directly after the initial function/RPC review. This narrows the Staging claim above:

- Production and Staging both have `trg_check_return_quantity BEFORE INSERT` only on `public.sale_return_items`.
- Both environments have `trg_check_return_amount BEFORE INSERT OR UPDATE`, which checks only that `refund_total_minor = round(quantity * unit_refund_minor)`.
- Neither environment has `trg_check_return_status_reservation` on `public.sale_returns`.
- Both environments' `app_private.check_return_quantity()` are the older function. For quick-sale aggregate rows it locks the parent sale and checks sale-wide refund total. For detailed rows it locks the sale item and checks cumulative returned quantity, but does not enforce the detailed line refund ceiling or serialize all sale-level return writes.
- Staging's `app_private._validate_return_payload` is an additional RPC-level validator that rejects malformed payload arrays and invalid item references before `request_return` / `exchange_sale` inserts. It does not replace the missing UPDATE trigger, status-reactivation trigger, full cumulative line refund guard or parent-first review lock.
- Production and Staging `review_return` both remain row-first. PR33 candidate is still required.

Therefore, Staging has stronger payload validation than Production, but it does **not** yet contain the complete PR32/PR33 trigger and locking hardening. The earlier wording implying stronger Staging return lifecycle triggers is superseded by this correction. No migration or data write was performed.

## Candidate-line update — 16 Dec 2026

- PR32 and PR33 now include an INSERT-time exactly-one-aggregate-row guard for quick-sale returns, including manager-created already-approved headers that bypass status-transition triggers. Regression test added. Latest heads have all four checks green: PostgreSQL, build-safety, source-parity and Cloudflare Pages.
- PR36 adds a separate Production-only candidate to port the Staging atomic payload validator into Production `request_return` and `exchange_sale`, preserving existing RPC signatures, SECURITY DEFINER mode, search_path and authenticated-only grants. It is based on read-only Production function definitions and their recorded MD5 fingerprints. Latest head has Cloudflare Pages, build-safety and source-parity green; PostgreSQL integration test is still running at this snapshot.
- PR22 remains Draft with PostgreSQL, build-safety and source-parity green; Cloudflare Pages remains failed.
- None of PR22/32/33/36 has been merged or applied to either database.


### Video pre-production deliverable

A truthful 30-second Persian storyboard is now in `docs/VIDEO-STORYBOARD-V103.md`. It uses kinetic typography and abstract shapes only until genuine v103 screenshots are captured. No fake product UI is permitted. The MP4 has not been generated; AI video generation requires a separate explicit confirmation because it can consume a significant portion or all of the user's AI limit.


### PR22 base-branch freshness note

GitHub PR metadata currently shows PR22's base snapshot at `39c595f498e52be183c3784438158c8c195c144b`, while current `main` is `d69c5db514d80a11c53d5f5f5194eab47349fcf6`. GitHub currently reports the PR as mergeable, but it is behind the latest main documentation baseline. Before any merge decision, update/rebase PR22 against current main and rerun its checks; its Cloudflare Pages failure remains independently unresolved.


## Final read-only anomaly preflight — 16 Dec 2026, 11:35 (+03:30)

The six return/refund anomaly queries were rerun against both Production and Staging. All six counts were zero in each environment:
1. Active refund total above sale amount.
2. Active returned quantity above sold quantity.
3. Active line refund above line total.
4. Invalid active return-item values/formula.
5. Active return headers with no item rows.
6. Active detailed returns containing an aggregate null-item row.

This is a point-in-time data-integrity snapshot only. It does not resolve the direct UPDATE policy, missing INSERT/UPDATE/status triggers, or RPC partial-payload acceptance. Re-run immediately before any rollout.
