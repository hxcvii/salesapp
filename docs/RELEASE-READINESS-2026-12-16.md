# Tony8 — Release Readiness Snapshot

**Review date:** 2026-12-16  
**Repository:** `hxcvii/salesapp`  
**Main commit at last repository check:** `d69c5db514d80a11c53d5f5f5194eab47349fcf6`  
**Active app baseline:** v103 (`public/index.html` must remain protected from unreviewed replacement)

## Executive status

The repository has current v103-aligned demo and product/media documentation. Cloudflare build checks for both the Pages project `tony8-demo` and the `salesapp` Worker completed successfully on the current main commit. This is build evidence only; it is not proof of correct live runtime, public URL, end-to-end business behavior, or production security.

## Verified evidence

| Area | Evidence | Status |
|---|---|---|
| Main branch | Main points to `17d00a7f51e168262f004d153c03a905ad987b83` | Verified |
| Demo build | GitHub check `Cloudflare Pages` completed successfully for `tony8-demo` | Build passed |
| Worker build | GitHub check `Workers Builds: salesapp` completed successfully | Build passed |
| Demo source | `demo/tony8-demo.html`, independent role/theme prototype with in-memory mock data | Available in repo |
| Demo test | `Verify Tony8 demo prototype` run `49658082773` completed successfully on commit `455b2871fb3f6f9f26b4081a5a69def207ce0b8e` | Passed on prior merged demo commit |
| Active app source | Product profile and prior verification identify `public/index.html` as active v103 artifact | Do not overwrite casually |
| Production security | Production retains `sales_void_org_own_recent` UPDATE policy on `public.sales` | Release blocker |
| Staging policy | The organization direct-UPDATE policy has been removed; only personal-owner UPDATE policy remains | Catalog verified |
| Return lifecycle | PR28 + stacked PR30 contain cumulative sale/line refund guards, item UPDATE and status-reactivation checks, parent-first `review_return`, private trigger-helper ACLs, and a two-session PostgreSQL concurrency test. PR30 head `92bee9d` passed PostgreSQL, build-safety, source-parity, and Cloudflare Pages checks. Hosted authenticated-role and schema-faithful Staging tests remain outstanding | Release blocker |
| Canva | Brief exists; prior generation failed with `quota_exceeded` | No final deck |
| Media | Narration and storyboard exist | No real screenshots or finished video |

## Critical security blockers

### 1. Organization sale UPDATE policy in Production

Production still has `sales_void_org_own_recent`. Its row-level condition allows an approved seller to update a recent organization sale, while its check condition only requires the new row to be voided. Because UPDATE privilege is table-wide, the policy does not constrain the update to void metadata; fields such as amount, branch, or description may also be altered.

The v103 client uses `public.sale_delete_own(p_id, p_reason)` for organization-sale voiding. A narrow SQL candidate to remove the broad policy exists in PR22. Staging catalog verification shows the organization policy removed. Production has not been changed.

### 2. Return and exchange integrity

Production `request_return` and `exchange_sale` still contain permissive per-item handling that can skip invalid rows. PR28/PR30 now provide candidate-only triggers for cumulative sale and line refund limits, quantity limits, invalid value rejection, return-item UPDATE coverage, rejected-return reactivation checks, and parent-first `review_return` lock ordering. Isolated PostgreSQL CI passed, including a real two-session `dblink` test that rejects a concurrent over-refund. These candidates have not been applied to Staging or Production. Hosted authenticated-role testing, same-item stress testing, and full schema-faithful Staging validation remain outstanding.

Do not copy the Staging function definitions wholesale. Port only after comparing dependencies, preserving every existing validation, and adding idempotency, cumulative refundable-quantity/amount checks, and concurrency tests. Confirm the frontend's actual `p_items` null/empty-array convention before changing compatibility behavior.

## Repository and release-process risks

- GitHub API reports `main` branch protection disabled. Required reviews and required status checks are not enforced at the branch level.
- PR22's latest head `5684845` passes all three GitHub Actions checks, but Cloudflare Pages still reports a failed preview for that head. The private dashboard log is not accessible through the connected integration, so the cause is unverified. PR28/PR30 previews have succeeded; do not infer the PR22 failure cause.
- The stable Cloudflare Pages project domain `https://tony8-demo.pages.dev` returned HTTP 200 and served title `TONY8 | نسخه نمایشی`; this is the verified demo URL.
- The previously surfaced commit preview `https://9fdec383.tony8-demo.pages.dev` returned HTTP 404; do not publish that stale preview URL.
- The Worker custom URL `https://salesapp.ihosseinamiri75.workers.dev` returned HTTP 200 and served HTML containing title Tony8 and `APP_VER = 103`. Response headers included CSP, HSTS, nosniff, Referrer-Policy and Permissions-Policy. Byte-for-byte parity with the GitHub file and end-to-end UI flows were not established.
- The Pages demo domain `https://tony8-demo.pages.dev` returned HTTP 200 with title `TONY8 | نسخه نمایشی`; its response CSP sets `connect-src 'none'`, so it is isolated from live backend APIs.
- No Cloudflare production deploy or Supabase Production migration was performed in this review.

## PR queue

- PR22: Production sales UPDATE policy candidate; latest PostgreSQL/RLS, build-safety and source-parity checks pass; Cloudflare Pages preview still fails; draft, not merged.
- PR28: cumulative return/refund guard candidate; draft, not merged; now stacked with PR30.
- PR30: parent-first review lock, helper ACL restrictions, and two-session concurrency test; isolated CI and Pages preview pass; draft, stacked on PR28.
- PR20: unmet-demand MVP specification; draft, not merged, and currently reports mergeability false. It is documentation only, not a shipped feature.
- PR24: demo reconstruction aligned to v103; merged.
- PR25: product/media documentation and Canva brief; merged.

## Go / no-go

**No-go for claiming production-ready organizational deployment.** The Production policy risk and return/exchange integrity gaps remain open.

**Go for a guided product walkthrough using the demo prototype**, provided it is explicitly labelled as a prototype, mock data is identified as synthetic, and conceptual warehouse/unmet-demand screens are not represented as shipped v103 features.

## Next safe actions

1. Enable main branch protection with required CI checks and at least one review where collaborators are available.
2. Complete hosted authenticated-role tests and schema-faithful Staging validation for PR22/PR28/PR30.
3. Diagnose the PR22 Cloudflare Pages preview failure from its private dashboard logs.
4. Review the final SQL/ACL diff and rollback plan before any Staging or Production migration.
5. Verify the Cloudflare Pages public URL/custom domain and runtime against v103.
6. Capture real screenshots from verified live screens; then assemble the deck/video.
7. Implement unmet-demand only on a feature branch and Staging, keeping it separate from stock movements.

**Safety boundary:** Production database writes and production deployment require explicit approval after the candidate, tests, and rollback plan are reviewed.


## Updated handoff — 2026-12-16

- PR28 was expanded beyond the initial item trigger to include BEFORE INSERT/UPDATE return-item checks and a BEFORE UPDATE OF status reservation guard. It now rejects reactivation of rejected returns when cumulative money/quantity would exceed limits, and rejects empty return headers. A separate lock-order candidate for `review_return(uuid,text)` locks parent sale before return header.
- Latest isolated PostgreSQL CI for the PR28 test suite passed before the final documentation-only commit; the latest commit's checks must be re-read before marking the PR complete. No hosted concurrency/authenticated test has been performed.
- PR22 now has isolated PostgreSQL catalog and synthetic authenticated-RLS tests for its narrow policy-removal candidate. PostgreSQL, verify and build-safety checks passed; Cloudflare Pages preview still fails. Production policy is unchanged. The PR remains Draft and Production policy is unchanged.
- The Worker URL responded 200 and showed v103. The former Pages preview URL returned 404.
- An editable 8-slide PowerPoint draft is provided separately in the conversation. Real screenshots and final video remain outstanding; Canva AI generation remains blocked by prior quota_exceeded.
- Main branch protection remains disabled; issue #27 is open. Commit `8750692` placed only the `review_return` lock-order SQL candidate directly on main outside a PR; it is not runtime code and no database was changed. This process deviation is documented; future changes must use PRs. The integration does not expose a branch-protection write action.


## Latest execution handoff — 2026-12-16

- Main documentation baseline: `d69c5db514d80a11c53d5f5f5194eab47349fcf6`.
- PR22 latest head `5684845646b11f0de205bad89ada8cfb49d79c1e`: all three GitHub Actions checks pass. Its Cloudflare Pages preview still fails; private dashboard logs could not be retrieved. No Production migration.
- PR28 latest cumulative-return candidate is extended by stacked PR30. PR30 head `92bee9dee57d96a4e239dee115d32257310cbd8f` passed isolated PostgreSQL, build-safety, source-parity, and Cloudflare Pages preview. The PostgreSQL test includes two concurrent sessions, `review_return` behavior, and trigger-helper ACL checks.
- Production and Staging catalog checks show `authenticated` has SELECT only on `sale_returns` and `sale_return_items`; `service_role` holds table DML. Production `review_return(uuid,text)` is SECURITY DEFINER and executable by authenticated/service_role; candidate preserves its signature and ACL.
- No Staging or Production SQL was applied. No test Auth users or sales were created. Hosted role tests, same-item stress, and full schema-faithful Staging validation remain open.
- `main` branch protection remains disabled; issue #27 is open. The integration does not expose a branch-protection write permission.
