# Tony8 — Release Readiness Snapshot

**Review date:** 2026-12-16  
**Repository:** `hxcvii/salesapp`  
**Main commit:** `17d00a7f51e168262f004d153c03a905ad987b83`  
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
| Return lifecycle | Production/Staging trigger caps quick-sale refund and detailed quantity, but detailed refund money is not capped to the sold line total; PR28 adds a candidate guard with isolated PostgreSQL integration tests | Release blocker until concurrency/auth tests and deployment |
| Canva | Brief exists; prior generation failed with `quota_exceeded` | No final deck |
| Media | Narration and storyboard exist | No real screenshots or finished video |

## Critical security blockers

### 1. Organization sale UPDATE policy in Production

Production still has `sales_void_org_own_recent`. Its row-level condition allows an approved seller to update a recent organization sale, while its check condition only requires the new row to be voided. Because UPDATE privilege is table-wide, the policy does not constrain the update to void metadata; fields such as amount, branch, or description may also be altered.

The v103 client uses `public.sale_delete_own(p_id, p_reason)` for organization-sale voiding. A narrow SQL candidate to remove the broad policy exists in PR22. Staging catalog verification shows the organization policy removed. Production has not been changed.

### 2. Return and exchange integrity

Production `request_return` and `exchange_sale` still contain permissive per-item handling that can skip invalid rows. Production and Staging `check_return_quantity()` enforce quick-sale aggregate refund ceilings and detailed returned quantity, but do not cap detailed refund money against `sale_items.line_total_minor`. PR28 adds a candidate trigger replacement that serializes return writes on the parent sale, caps cumulative sale-wide refunds, and caps per-line refunds and quantity. Its isolated PostgreSQL test suite passes, but hosted authenticated role tests and real concurrency tests have not been completed. The review-return lock order also remains a separate item for review.

Do not copy the Staging function definitions wholesale. Port only after comparing dependencies, preserving every existing validation, and adding idempotency, cumulative refundable-quantity/amount checks, and concurrency tests. Confirm the frontend's actual `p_items` null/empty-array convention before changing compatibility behavior.

## Repository and release-process risks

- GitHub API reports `main` branch protection disabled. Required reviews and required status checks are not enforced at the branch level.
- A Cloudflare Pages preview/build failure was reported on an older PR22 head commit; current main's Pages and Worker build checks are successful. Do not treat the old PR failure as current main status.
- Cloudflare reported a successful PR26 preview deployment at [https://9fdec383.tony8-demo.pages.dev](https://9fdec383.tony8-demo.pages.dev). This is a branch/commit preview, not a confirmed stable production domain; the URL was not independently browser-tested.
- No Cloudflare production deploy or Supabase Production migration was performed in this review.

## PR queue

- PR22: Production sales UPDATE policy and return-integrity blockers; draft, not merged.
- PR20: unmet-demand MVP specification; draft, not merged, and currently reports mergeability false. It is documentation only, not a shipped feature.
- PR24: demo reconstruction aligned to v103; merged.
- PR25: product/media documentation and Canva brief; merged.

## Go / no-go

**No-go for claiming production-ready organizational deployment.** The Production policy risk and return/exchange integrity gaps remain open.

**Go for a guided product walkthrough using the demo prototype**, provided it is explicitly labelled as a prototype, mock data is identified as synthetic, and conceptual warehouse/unmet-demand screens are not represented as shipped v103 features.

## Next safe actions

1. Enable main branch protection with required CI checks and at least one review where collaborators are available.
2. Complete authenticated and concurrency tests for PR28; then review the schema-aware Production return/exchange remediation candidate.
3. Review PR22 and run authenticated role tests before any Production migration.
4. Verify the Cloudflare Pages public URL/custom domain and runtime against v103.
5. Capture real screenshots from verified live screens; then assemble the deck/video.
6. Implement unmet-demand only on a feature branch and Staging, keeping it separate from stock movements.

**Safety boundary:** Production database writes and production deployment require explicit approval after the candidate, tests, and rollback plan are reviewed.
