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
| Return lifecycle | PR32/PR33 current-main-based candidate line contains cumulative sale/line refund guards, item UPDATE and status-reactivation checks, parent-first `review_return`, private trigger-helper ACLs, and a two-session PostgreSQL concurrency test. The stacked PR33 candidate's PostgreSQL, build-safety, and source-parity checks passed; Cloudflare Pages preview for PR32 succeeded on an earlier docs/candidate commit. Hosted authenticated-role and schema-faithful Staging tests remain outstanding | Release blocker |
| Canva | Brief exists; prior generation failed with `quota_exceeded` | No final deck |
| Media | Narration and storyboard exist | No real screenshots or finished video |

## Critical security blockers

### 1. Organization sale UPDATE policy in Production

Production still has `sales_void_org_own_recent`. Its row-level condition allows an approved seller to update a recent organization sale, while its check condition only requires the new row to be voided. Because UPDATE privilege is table-wide, the policy does not constrain the update to void metadata; fields such as amount, branch, or description may also be altered.

The v103 client uses `public.sale_delete_own(p_id, p_reason)` for organization-sale voiding. A narrow SQL candidate to remove the broad policy exists in PR22. Staging catalog verification shows the organization policy removed. Production has not been changed.

### 2. Return and exchange integrity

Production `request_return` and `exchange_sale` still contain permissive per-item handling that can skip invalid rows. The PR32/PR33 candidate adds cumulative sale and line refund limits, quantity limits, invalid-value rejection, return-item UPDATE coverage, rejected-return reactivation checks, and parent-first `review_return` lock ordering. Isolated PostgreSQL CI passed, including a real two-session `dblink` test that rejects a concurrent over-refund. These candidates have not been applied to Staging or Production. Hosted authenticated-role testing, same-item stress testing, and full schema-faithful Staging validation remain outstanding.

Do not copy the Staging function definitions wholesale. Port only after comparing dependencies, preserving every existing validation, and adding idempotency, cumulative refundable-quantity/amount checks, and concurrency tests. Confirm the frontend's actual `p_items` null/empty-array convention before changing compatibility behavior.

## Repository and release-process risks

- GitHub API reports `main` branch protection disabled. Required reviews and required status checks are not enforced at the branch level.
- PR22 was rebased onto current main at `c72813e1c7b15bfe58fba72ee0a4f3b15ec58e6a`; all three fresh GitHub Actions checks pass. The previous Pages preview failure on its old head remains unexplained; a successful current-head Pages preview has not been verified. The private dashboard log is not accessible through the connected integration, so the cause is unverified. PR32/PR33 candidate previews have succeeded; do not infer the PR22 failure cause.
- The stable Cloudflare Pages project domain `https://tony8-demo.pages.dev` returned HTTP 200 and served title `TONY8 | نسخه نمایشی`; this is the verified demo URL.
- The previously surfaced commit preview `https://9fdec383.tony8-demo.pages.dev` returned HTTP 404; do not publish that stale preview URL.
- The Worker custom URL `https://salesapp.ihosseinamiri75.workers.dev` returned HTTP 200 and served HTML containing title Tony8 and `APP_VER = 103`. Response headers included CSP, HSTS, nosniff, Referrer-Policy and Permissions-Policy. Byte-for-byte parity with the GitHub file and end-to-end UI flows were not established.
- The Pages demo domain `https://tony8-demo.pages.dev` returned HTTP 200 with title `TONY8 | نسخه نمایشی`; its response CSP sets `connect-src 'none'`, so it is isolated from live backend APIs.
- No Cloudflare production deploy or Supabase Production migration was performed in this review.

## PR queue

- PR22: Production sales UPDATE policy candidate; all three checks pass on the rebased head. The previous old-head Pages preview failed; a successful preview on the current head is not verified. Draft, not merged.
- PR32: clean current-main-based cumulative return/refund candidate; PostgreSQL, build-safety and source-parity checks passed; draft.
- PR33: parent-first review lock, helper ACL restrictions, and two-session concurrency test; all three GitHub Actions checks passed; draft, stacked on PR32.
- PR20: unmet-demand MVP specification; draft, not merged, and currently reports mergeability false. It is documentation only, not a shipped feature.
- PR24: demo reconstruction aligned to v103; merged.
- PR25: product/media documentation and Canva brief; merged.

## Go / no-go

**No-go for claiming production-ready organizational deployment.** The Production policy risk and return/exchange integrity gaps remain open.

**Go for a guided product walkthrough using the demo prototype**, provided it is explicitly labelled as a prototype, mock data is identified as synthetic, and conceptual warehouse/unmet-demand screens are not represented as shipped v103 features.

## Next safe actions

1. Enable main branch protection with required CI checks and at least one review where collaborators are available.
2. Finish the schema-aware Production return/exchange remediation candidate and CI tests.
3. Review PR22 and run authenticated role tests before any Production migration.
4. Verify the Cloudflare Pages public URL/custom domain and runtime against v103.
5. Capture real screenshots from verified live screens; then assemble the deck/video.
6. Implement unmet-demand only on a feature branch and Staging, keeping it separate from stock movements.

**Safety boundary:** Production database writes and production deployment require explicit approval after the candidate, tests, and rollback plan are reviewed.


## Updated handoff — 2026-12-16

- PR28 was expanded beyond the initial item trigger to include BEFORE INSERT/UPDATE return-item checks and a BEFORE UPDATE OF status reservation guard. It now rejects reactivation of rejected returns when cumulative money/quantity would exceed limits, and rejects empty return headers. A separate lock-order candidate for `review_return(uuid,text)` locks parent sale before return header.
- Latest isolated PostgreSQL CI for the PR28 test suite passed before the final documentation-only commit; the latest commit's checks must be re-read before marking the PR complete. No hosted concurrency/authenticated test has been performed.
- PR22 now has isolated PostgreSQL catalog and synthetic authenticated-RLS tests for its narrow policy-removal candidate. All three checks pass on the rebased head. The previous old-head Pages preview failed; current-head preview status is unverified. Production policy is unchanged; the PR remains Draft.
- The Worker URL responded 200 and showed v103. The former Pages preview URL returned 404.
- An editable 8-slide PowerPoint draft is provided separately in the conversation. Real screenshots and final video remain outstanding; Canva AI generation remains blocked by prior quota_exceeded.
- Main branch protection remains disabled; issue #27 is open. Commit `8750692` placed only the `review_return` lock-order SQL candidate directly on main outside a PR; it is not runtime code and no database was changed. This process deviation is documented; future changes must use PRs. The integration does not expose a branch-protection write action.


## Latest execution handoff — 2026-12-16

- Main documentation baseline: `d69c5db514d80a11c53d5f5f5194eab47349fcf6`.
- PR22 rebased head `c72813e1c7b15bfe58fba72ee0a4f3b15ec58e6a`: all three GitHub Actions checks pass. The previous old-head Pages preview failure remains unexplained. No Production migration.
- The return/refund candidate has been ported onto a clean branch based on current main. Its stacked test extension passed isolated PostgreSQL, build-safety, source-parity, and Cloudflare Pages checks at prior head `92bee9d`; the clean replacement PRs will rerun all checks.
- Production and Staging catalog checks show `authenticated` has SELECT only on `sale_returns` and `sale_return_items`; `service_role` holds table DML. Production `review_return(uuid,text)` is SECURITY DEFINER and executable by authenticated/service_role; candidate preserves its signature and ACL.
- No Staging or Production SQL was applied. No test Auth users or sales were created. Hosted role tests, same-item stress, and full schema-faithful Staging validation remain open.
- `main` branch protection remains disabled; issue #27 is open. The integration does not expose a branch-protection write permission.


## Clean-base candidate status — 2026-12-16

- PR32 is based directly on current main (`d69c5db`); all three GitHub Actions checks pass on latest head `3b3d645ca4287446f49ebe1fbb1df13074296838`.
- PR33 was rebased onto PR32's latest head `3b3d645ca4287446f49ebe1fbb1df13074296838`; new head `d85e054add3962004ea66d0075a40c0dd7da474a` is 1 commit ahead and 0 behind. All three fresh GitHub Actions checks pass, including PostgreSQL two-session concurrency, malformed historical-row revalidation, duplicate-review rejection, and trigger-helper ACL checks.
- PR22 rebased head `c72813e1c7b15bfe58fba72ee0a4f3b15ec58e6a` passes PostgreSQL/RLS, build-safety and source-parity. The old-head Pages preview failure remains unexplained.
- Read-only Production and Staging preflight returned zero counts for six anomaly classes: over-sale refunds, over-line quantities, over-line refunds, invalid return-item values, active empty headers, and detailed returns with null item IDs. No Staging or Production SQL was applied. Hosted authenticated-role, same-item stress, and schema-faithful Staging tests remain open.
