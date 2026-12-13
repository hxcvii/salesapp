# v103 source recovery and parity result (2026-12-13)

Status: source recovered; candidate rebuild completed in an isolated GitHub Actions runner; byte-for-byte parity is intentionally NOT claimed. No Production artifact was changed.

## 1. Source recovery

The v103 source was found on branch `chore/sync-v103-source`, head:
`50c990e140b51f7ab7dabfc9f301f5264b667290`.

Verified on that branch:
- `Tony8-v103-FINAL.zip` exists (1,284,461 bytes).
- `src/manifest.json` contains 127 ordered build parts.
- `src/js/105-v103-owner-glass.js` and `src/css/104-v103-owner-glass.css` are present.
- `public/index.html` is the preserved v103 artifact (Git blob SHA `77a82f5ad5c296603d4452eafa43dd9465909a4b`).
- `public/version.json` identifies version 103.
- The branch's `build.js` is the source builder.

Correction to earlier assessment: the default `main` branch still has the stale v70-era source manifest, but the exact v103 source snapshot is recoverable from the separate `chore/sync-v103-source` branch. It was inaccurate to imply that v103 source was unavailable or had to be reconstructed from scratch.

## 2. Current source/artifact mismatch

The final source-only cleanup in `src/js/69-cf58.js` removed the Arastin-specific `SEED` prefix/fallback. The preserved `public/index.html` still contains the previous seed implementation.

This was independently confirmed by:
- source file SHA: `64c3e74e79787444cce3b4b465fc62d4ad5f736f`;
- public artifact Git blob SHA: `77a82f5ad5c296603d4452eafa43dd9465909a4b`;
- direct content checks: the organization-specific Arastin seed is absent from the source file but still present in the preserved public artifact.

The mismatch is limited to this known source-only cleanup in the generated candidate diff. It is not a reason to overwrite Production automatically.

## 3. Isolated candidate build

A new workflow was added to PR11:
`.github/workflows/v103-source-parity-candidate.yml`.

It checks out the v103 source branch, runs `node build.js` only in the ephemeral GitHub Actions workspace, compares the generated candidate against the preserved artifact, and uploads both files plus a diff/report. It has read-only repository permissions and does not commit, deploy, or modify Production.

Run:
- Push run: `49108256550` — success.
- Job: `build-candidate` — success.
- Artifact: `v103-source-parity-candidate` (ID `16673477604`, 583,713 bytes; expires 2026-12-20).
- Candidate SHA-256: `efd1756c758b33ba28cf930205879fbdf6cb28af8131aaf99f2158e124f163e9`.
- Preserved artifact SHA-256: `15e6962205f9eeeacffff8e57517ba837a7ea939dd9ec13f5bf1db9910a09dcd`.
- Preserved artifact size: 1,039,540 bytes.
- Candidate size: 1,038,888 bytes.
- Unified diff: 35 lines; inspection shows the only content change is removal of the Arastin-specific seed comments, constant, override, and fallback from the generated product-code-format module.

The workflow job succeeded because it correctly produced and reported a candidate; the parity result itself is **DRIFT**, not PASS. Do not misrepresent the green workflow status as byte-for-byte equivalence.

## 4. Branch integration warning

At review time, `chore/sync-v103-source` is 28 commits ahead of `main`, 0 behind. Its diff includes not only the v103 source synchronization but also:
- source-sync workflow and archive;
- multiple customer-outreach/lead-generation documents;
- backend review documents;
- proposed SQL patch/test files;
- v103 source parts.

Therefore, do not merge the entire branch wholesale merely to recover source. If source promotion is later approved, isolate the reviewed source snapshot and its required builder metadata into a dedicated branch/PR, after confirming all relevant files and dependencies.

## 5. Safe next step

1. Review the exact 35-line candidate diff and confirm the Arastin seed removal is the intended product behavior.
2. Run focused browser/functional checks for product-code inference with (a) no learned codes, (b) learned codes for two different organizations, and (c) personal workspace.
3. Only after approval, decide whether to promote the source change and generated artifact together in a dedicated source-sync PR.
4. Keep current Production `public/index.html`, Cloudflare deployment, and Supabase unchanged until explicit release approval.

No migration, SQL write, RPC call, frontend deployment, merge, or Production file replacement was performed.


## 6. Focused product-code regression tests

Added `tests/v103-product-code-inference.test.js` and wired it into the isolated candidate workflow. The first test run exposed an incorrect fixture expectation: the chosen sample codes shared a six-digit prefix, so the implementation correctly inferred six digits rather than the four digits the test expected. The fixture was corrected to use representative codes with a four-digit common prefix; application source was not changed.

Latest run:
- Workflow run `49108540613` — success.
- Build candidate step — success.
- Product-code inference/workspace isolation step — success.
- Node test suite: **5 passed, 0 failed**.
- Covered: no learned codes/no tenant seed, common-prefix inference, organization-to-organization isolation, personal-workspace isolation, and minimum sample count.
- Candidate byte parity remains **DRIFT** for the already documented Arastin seed removal; the green run means the candidate build and focused tests executed successfully, not that Production parity was restored.

The tests are isolated logic tests with mocked browser storage and globals. They do not replace real Android/browser regression or multi-account server authorization tests.


## 7. Real Chromium browser regression

Added `tests/v103-product-code-browser.test.js`. It loads the actual `src/js/69-cf58.js` in Chromium against a localhost origin (so browser `localStorage` is genuinely available), not a VM mock.

Latest workflow:
- Run `49109269363` — success.
- Candidate build — success; parity remains **DRIFT**.
- Regression tests — **7 passed, 0 failed** (2 real Chromium browser tests + 5 isolated logic tests).
- Browser scenarios: empty organization has no inferred format; learning one organization's codes does not leak into another organization or personal workspace; Persian and Arabic numerals normalize to Latin; suggestion click fills the full product code and hides the suggestion.
- Artifact `v103-source-parity-candidate`, ID `16673404296`; it contains the candidate build and diff/report, not a deployable approved release.

The initial browser harness used an opaque about:blank origin, which blocks localStorage; the production source catches storage errors, so learning silently did not persist. The test fixture was corrected to serve localhost over an ephemeral HTTP port. No production application code was changed.


## 8. Production-like global binding check

The Chromium fixture was tightened once more to match the actual script architecture:
- It declares global lexical `let USER` and `let MY_ORGS`, rather than setting `window.USER` / `window.MY_ORGS`.
- It loads the real `src/js/29-organization.js` implementation, including `pickTarget()`, before loading `src/js/69-cf58.js`.
- Workspace switching uses the same `sell_to_<user-id>` localStorage preference consumed by the real `pickTarget()`.

This matters because the production core declares `USER` and `MY_ORGS` with top-level `let`; assigning window properties alone would not faithfully reproduce those lexical bindings.

Validated on commit `9a402cb9efaf734473a7ecc2ae249322154ad32c`:
- Pull-request run `49109469525` — success.
- Push run `49109466367` — success (same commit; duplicate event before workflow trigger cleanup).
- **7/7 tests passed**, including both real Chromium tests using the actual organization target-selection function.
- Candidate artifact ID `16674665855`.

The workflow trigger was then simplified to PR + manual dispatch only, avoiding duplicate push/PR executions for the same commit. The follow-up configuration commit is `2fddf0a1cc2a8cf447cd6d7538947d984a7436a1`; no Production code or data was changed.


## 9. Final PR validation after workflow cleanup

After removing the duplicate push trigger, the PR-only workflow was rerun on the latest documented head:
- Run `49109580648` — success.
- Build candidate — success.
- Chromium + logic regressions — **7 passed, 0 failed**.
- Artifact ID `16674047302`, expires 2026-12-20.
- This is the latest full PR-triggered validation for the documented state. Byte-for-byte artifact parity is still **DRIFT** and no release promotion is authorized by this test result.


## 10. Intent behind the remaining artifact drift

Read-only review of the source commit history confirmed this is an intentional product correction, not an unexplained accidental edit:
- `004c1ce5d9a7bd449fb3c5fd83b050e3b1ddc523` is titled `fix: remove tenant-specific product code defaults`.
- `d8007cd80053f7e9c701b7195c2c04080a4a14d4` is titled `fix: make product code formatting organization-neutral`.
- The patch removes the hard-coded Arastin name match, the fixed `1000` prefix / 5-digit tail seed, and the fallback that suggested this format before any learned codes existed.
- The active preserved `public/index.html` still contains the older behavior. The candidate generated from the source branch omits it.
- The Chromium regression deliberately uses an organization named `آراستین` with no learned codes and verifies that no fixed format is suggested; it also confirms the learned formats stay separate by organization and personal workspace.

Product interpretation: this removes a tenant-specific assumption from shared product code and makes the experience data-driven. The trade-off is that an Arastin seller on the older deployed artifact sees the legacy preset immediately, while the corrected source waits until that workspace has learned at least three valid codes. The new behavior is validated in isolated Chromium, but promoting it still requires a product decision and an explicitly approved release.



## 11. Source manifest and release packaging audit

A read-only recursive tree inspection of `chore/sync-v103-source` was compared with `src/manifest.json`:
- 127 manifest parts.
- 0 missing manifest targets.
- 0 duplicate manifest entries.
- All 127 actual source files are referenced; the only non-manifest entries under `src/` are the three containing directories.
- `APP_VER` in the candidate HTML, `public/version.json`, and the v103 release entry agree on version 103.

Packaging caveat:
- The recovered branch also contains a repository-root `index.html` at APP_VER 85.
- `public/index.html` is the active v103 artifact, and `netlify.toml` explicitly publishes only `public`.
- Therefore Netlify's checked-in configuration excludes the stale root file. The Cloudflare dashboard/Worker asset configuration is not represented by a Wrangler configuration in this branch and must be checked to confirm its asset directory is also `public`; do not assume the root file is harmless for every deployment target.
- No build command was run against the active checkout and no deployment configuration was changed.

## 12. PWA worker behavior note

Read-only review of `public/sw.js`, `public/push-sw.js`, and the notification client code found:
- The main worker cache namespace is `sales-v103`; its core offline list includes the app shell, manifest, Supabase library, icons, and local fonts.
- The separate push worker is registered at `./push-scope/`, independently from the main offline worker.
- `push-sw.js` stores an optional notification URL in notification data. On click, if any window client exists, it currently focuses the first matching client and returns without navigating that client to the stored URL. If no client exists, it opens the stored URL.
- This is a conditional navigation/UX defect only when senders supply a meaningful deep-link URL; current client-side local notifications do not establish that the server sends one. Keep this as a separate, low-priority PWA follow-up, not part of the receipt RPC or source-parity release gate.

Latest validation after the documentation update:
- PR workflow run `49109737528` — success.
- The run confirms the workflow completed successfully on the latest PR head; it does not change the known artifact parity status (**DRIFT**) or authorize deployment.



## 13. Downloaded candidate artifact: exact parity-diff verification

The latest successful run artifact `16675191879` was downloaded and inspected locally (read-only).
- ZIP SHA-256 verified against GitHub artifact metadata: `c56e8dd4757c9b8d2d15657f985351641ced9ef730dafa4caaf4d419fefb602c`.
- Preserved v103 HTML: 1,039,540 bytes; SHA-256 `15e6962205f9eeeacffff8e57517ba837a7ea939dd9ec13f5bf1db9910a09dcd`.
- Rebuilt candidate HTML: 1,038,888 bytes; SHA-256 `efd1756c758b33ba28cf930205879fbdf6cb28af8131aaf99f2158e124f163e9`.
- Unified diff contains 35 lines and is confined to the v58 product-code inference block.
- The only behavioral delta is removal of the Arastin-specific seed `prefix=1000, tail=5` and the branch that forces the learned prefix to that seed. No unrelated HTML/module changes appear in the generated diff.
- This independently confirms the earlier code-history finding: the byte drift is a single intentional tenant-neutralization change, not a missing module or packaging/build omission.
- Release decision remains explicit: either accept the tenant-neutral behavior (and communicate that existing Arastin users no longer get the preset until enough samples are learned), or define a tenant-configurable format before release. Do not restore a hard-coded tenant name in shared source.
- Artifact ZIP digest and both HTML digests were verified after download. No artifact file was committed, no production artifact replaced, and no deployment occurred.



## 14. Additional tenant-specific copy scan (active v103)

A targeted scan of the active v103 HTML found three textual matches for the Arastin name:
- Two are inside the v58 product-code block (comment/example plus the executable seed), already covered by the exact parity diff.
- One additional match is owner-panel helper copy: `اول برای آراستین کد بساز و فعال کن، بعد قفل را روشن کن.`
- The third match is display guidance in the subscription owner UI, not an authorization check, organization filter, or tenant-routing condition. It nevertheless exposes a first-customer assumption in a product positioned as multi-organization.
- Track as a separate copy/configurability cleanup. Do not silently edit the preserved v103 artifact or fold it into the parity correction; doing so would create a second independent source/artifact delta and require its own product review/test.
- This targeted scan does not claim a complete audit of every possible tenant-specific assumption in every source module.



## 15. Product-code learning scope and data-quality caveat

Read-only trace of the active v103 implementation:
- Learning key is `code_fmt_<USER.id>_<organization_id>`; personal scope uses `personal`.
- Samples are stored in browser `localStorage`, capped at the latest 40 entries. They are not server-synced and do not automatically transfer to another device/browser.
- The save flow calls `CF58.learn()` for a new sale after the local queue/save path, not after confirmed server receipt. Thus a locally accepted but later server-rejected sale can still contribute samples on that device.
- Inference only considers digit-only codes of at least six digits and requires at least three same-length samples to produce a prefix. A suggestion is shown to the user and is not automatically applied.
- Risk is limited but real: a typo or rejected sale can influence local suggestions until aged out of the 40-sample window; the behavior is per-user/per-organization/per-device, not a canonical organization setting.
- Recommended future improvement (not implemented): treat explicit organization configuration as authoritative; otherwise infer from confirmed/accepted records only, add a clear/reset control and explain local-device scope. Do not silently add remote sync or DB writes as part of this parity task.



## 16. Live return-function review against PR2 patch (read-only; Production unchanged)

Fetched the current live function definitions from Supabase's catalog and compared them with PR2's prepared SQL patch. No SQL was applied.

### Confirmed blockers in the prepared PR2 patch

1. **Rounding defect remains.** The proposed helper still validates the client-supplied rounded per-unit amount and calculates each row as `round(quantity * unit_refund_minor)`. For a line total of 100 minor units and quantity 3, the UI unit amount is 33; a full return is therefore recorded as 99. A database arithmetic check confirms:
   - cumulative allocation target for quantities 1, 2, 3: 33, 67, 100;
   - old rounded-unit calculation for those cumulative quantities: 33, 66, 99.
   The patch's own validator caps against remaining value but cannot make the final 1 minor unit refundable. It must be redesigned around deterministic cumulative allocation and persisted prior allocations, not merely add more validation.

2. **Approval/rejection is outside the proposed lock protocol.** The patch replaces five functions: seller edit, manager edit, return validator, request_return, and exchange_sale. It does not replace live `public.review_return(uuid,text)`. The live function locks the `sale_returns` row, then reads the parent sale without `FOR UPDATE`, and changes status. Because active reservation accounting includes requested/approved/completed but excludes rejected, status transitions can release/consume reservation capacity without serializing on the same parent `sales` row. Any complete protocol must make every transition affecting reservation state acquire the parent sale lock in a consistent lock order, reauthorize after waiting, then lock/update the return row.

3. **The trigger is not a substitute for the missing protocol.** Live triggers include `trg_check_return_quantity` on INSERT into `sale_return_items`, which locks the individual `sale_items` row and checks total returned quantity. `trg_check_return_amount` checks only `refund_total_minor = round(quantity * unit_refund_minor)`. There is no trigger on `sale_returns.status` to serialize requested/approved/rejected transitions, and no trigger enforces cumulative refund-value allocation across partial returns.

4. **Exchange apply path must be covered under the same lock contract.** Live `app_private._exchange_apply(uuid)` locks the return row, reads the parent sale without locking it, and creates a replacement sale. All call paths (direct approved exchange and later review approval) must be audited for parent-sale lock ownership and revalidation.

### Required patch revision before staging

- Replace the helper's scalar return value with normalized allocation rows (sale_item_id, requested quantity, prior reserved quantity, prior persisted refund, cumulative target, exact new refund).
- For each item: cumulative target is `L` when cumulative quantity equals original quantity; otherwise `round(L * cumulative_quantity / Q)`. New refund is target minus already reserved persisted refund. Store that exact amount in `refund_total_minor`; keep `unit_refund_minor` only for compatibility/display and do not use it as calculation authority.
- Aggregate duplicate request lines before allocation. Reject invalid/missing/foreign item IDs, nonpositive quantities, unsupported precision, over-return, negative allocation, and legacy-history inconsistencies atomically.
- Apply the exact same normalized allocation rows to validation, inserts, exchange diff, and response. No second recalculation from raw client JSON.
- Add parent-sale-first locking and post-wait authorization to `review_return`; audit all other return status mutation paths and direct `_exchange_apply` callers.
- Test partial split order 1+2 and 2+1 for a 100/3 line, exact full return, fractional quantities, duplicate lines, concurrent request/request, request/review, edit/review, exchange/review, rejected release, and legacy amount-only behavior.

**Disposition:** PR2's current SQL remains a useful first-pass edit-integrity proposal, but is not safe to stage or merge. PR2/PR11 stay unmerged; no Production SQL, data, or functions were changed.



## 17. Quick-sale edit compatibility regression found in PR2

Compared the exact active v103 edit-form call path with both live Supabase edit RPCs and the proposed PR2 replacements.

- Active v103 explicitly sets `items = []` when `smode === "quick"`, then calls `eo65Save(EO, amount, items, ...)`. The RPC payload therefore contains an empty `p_items` array for quick-sale edits.
- Live `edit_org_sale_v2` accepts an empty item array and updates the sale amount/description while replacing its item set with zero rows.
- PR2's replacement `edit_org_sale_v2` rejects null, non-array, or empty `p_items` as `Invalid items`. This is a confirmed backwards-compatibility regression for every quick-sale edit.
- Live `edit_org_sale_manager_v2` accepts an empty array and updates the amount while leaving item rows unchanged (for a quick sale, there are none).
- PR2's replacement manager RPC permits an empty array only when the existing sale has no item rows AND the amount remains unchanged. It rejects a legitimate quick-sale amount edit that the live RPC currently accepts.

### Required correction

Preserve two explicit modes:
1. **Quick sale:** empty array is valid only when the sale currently has no item rows; allow amount/description edits under the existing role, period, invoice, edit-window and return constraints.
2. **Itemized sale:** nonempty array required; validate every item, currency and arithmetic, and require item sum to equal sale amount.

Never allow an empty item array to erase an existing itemized sale. Never silently retain stale item rows while accepting a changed amount for an itemized sale.

Add regression tests for seller and manager quick-sale edits (amount changed and unchanged), itemized edits, attempts to empty an itemized sale, and attempts to submit nonempty items for a previously quick sale. Include return-history and invoice/period-lock gates in both modes.

**Disposition remains HOLD:** PR2's current prepared SQL has at least three independent release blockers: per-unit refund rounding, missing parent lock on review status transitions, and quick-sale edit regressions. No Production changes were made.



## 18. Critical direct-table INSERT path bypasses return RPC validation

A read-only review of live table ACLs, RLS policies, triggers, and v103 client calls found a separate return-integrity/security gap. No exploit was attempted and no rows were written.

### Evidence from live catalog

- Authenticated has table-level INSERT privilege on both `public.sale_returns` and `public.sale_return_items`; UPDATE/DELETE are not granted.
- `sale_returns_insert_authorized` permits an authenticated caller to insert a row when `created_by = auth.uid()`, status is `requested`, review fields are null, and a visible sale with that ID exists. It does not itself enforce the seller/manager authorization contract used by `app_private._return_auth`.
- `sale_return_items_insert_authorized` permits an item row when it belongs to that caller-created requested return, matches the same sale, and the `sale_item_id` belongs to that sale. It does not constrain `unit_refund_minor` or `refund_total_minor` against the original item value.
- Live trigger `check_return_amount` only checks `refund_total_minor = round(quantity * unit_refund_minor)`.
- Live trigger `check_return_quantity` locks the sale-item row and enforces cumulative returned quantity not greater than sold quantity, but it does not cap cumulative refund value against `line_total_minor`.
- Live `review_return` checks pending status and manager branch authorization, then changes status to approved/rejected; it does not recompute the return allocation or compare refund value with the original line total.
- Active v103 uses `request_return` and `exchange_sale` RPCs for creation; it only directly reads `sale_returns.status` after the request. No direct insert into either return table was found in the active HTML.

### Impact assessment

An authenticated user with visibility to a sale can, subject to the live RLS checks, create a pending return row and a matching item row directly rather than using the validated RPC. The current item triggers constrain quantity and multiplication consistency, but do not constrain the per-unit refund to the sale item. The pending row can then reach the existing manager review flow, which does not revalidate the amount. This creates a plausible path to an inflated pending refund amount; this is a confirmed policy/validation gap, **not evidence that anyone has used or exploited it**.

### Required containment / correction

- Prefer RPC-only writes for return creation: after compatibility review, revoke direct authenticated INSERT on `sale_returns` and `sale_return_items`; retain read access as required by the UI. Keep the SECURITY DEFINER RPCs as the only supported write path.
- Ensure both RPCs use one server-side normalized allocation implementation and persist the exact amount, not client-supplied unit arithmetic.
- Make `review_return` lock the parent sale first, reauthorize after waiting, then lock the return row and validate persisted rows before changing status.
- Replace or redesign `check_return_amount`: the current equality trigger is incompatible with exact cumulative allocation where a row refund is not divisible by quantity (for example 67 minor units over quantity 2). The exact server-calculated `refund_total_minor` must be authoritative; `unit_refund_minor` is legacy/display only.
- In staging, test direct PostgREST INSERT attempts as seller, manager, unrelated authenticated user, and anon; confirm only intended RPC writes succeed and the RPC's internal inserts still work. Also verify all deployed clients use RPCs before revoking direct INSERT.

### Schema precision confirmed

- `sale_items.quantity` and `sale_return_items.quantity` are both `numeric(14,3)`; quantity precision is three decimal places.
- `sale_return_items.unit_refund_minor` and `refund_total_minor` are `bigint NOT NULL`.
- Authenticated can SELECT and INSERT `sale_return_items`, and INSERT `sale_returns`; authenticated cannot UPDATE or DELETE either table.

**Priority:** This finding supersedes the earlier "rounding only" characterization. The direct-write path and approval revalidation gap should be treated as a security/integrity blocker before release, alongside cumulative allocation and parent-row serialization.


## 19. Latest candidate validation — run 49113409819

The latest run for PR11 head `555422d42aec04083a43bdd58cc001aeffde612b` completed successfully on 2026-12-13.

- Workflow: `v103 source parity candidate (no deploy)`.
- Job: `build-candidate` — success.
- Candidate build and comparison step — success.
- Real Chromium tests — 2 passed: no hard-coded organization seed/cross-workspace leakage; Persian and Arabic digit normalization plus suggestion-fill behavior.
- Logic tests — 5 passed: no inferred format without learned codes; common-prefix inference after three learned codes; organization isolation; personal workspace isolation; no speculative prefix with fewer than three learned codes.
- Total: 7 passed, 0 failed, 0 skipped.
- Artifact: `v103-source-parity-candidate`, ID `16675494295`, 583,713 bytes, SHA-256 `da6979877129c7e72c3ee7c3966f786ad1462baa5b0255e71cc069d78f0e1955`, expires 2026-12-20 13:08:34 UTC.

This validates the candidate build and focused product-code regressions only. It does not establish byte parity, database correctness, return integrity, or production readiness. No deployment or production mutation occurred.
