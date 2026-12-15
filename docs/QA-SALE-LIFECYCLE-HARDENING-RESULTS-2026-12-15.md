# Sale Lifecycle Hardening — Staging Results
Date: 2026-12-15
Environment: TONY8-STAGING (`rrnopxckvueqiidwzjzq`)
Branch: `qa/tony8-wave1-security-financial-tests`

## Applied changes

Migration `qa_sale_lifecycle_integrity_hardening` was applied successfully to Staging only.

SQL source:
- `sql/qa-sale-lifecycle-integrity-hardening.sql`
- https://github.com/hxcvii/salesapp/blob/qa/tony8-wave1-security-financial-tests/sql/qa-sale-lifecycle-integrity-hardening.sql

### 1. Generic sale save/edit
- Existing sale row is locked before editing.
- Existing sale item rows are locked before replacement.
- Any return history (including requested/rejected returns) blocks generic edit, avoiding changes to the basis of an in-flight or historical return.
- Sale amount must be positive; currency syntax and positive exchange rate are checked.
- Supplied item arrays must be arrays with at most 30 lines.
- Quick-entry remains supported with an empty item array.
- When detailed items are supplied, every line is validated and the sum of line totals must equal the sale amount.

### 2. Return and exchange payload validation
- Added private helper `app_private._validate_return_payload(uuid,jsonb)`.
- Return arrays must contain 1–30 rows.
- Every row must have a positive quantity (maximum 9,999, precision up to 3 decimal places) and a nonnegative bounded unit refund.
- Detailed sales must reference item IDs belonging to the selected sale.
- Quick-entry sales must use exactly one aggregate return row with a null item ID.
- Invalid rows now reject the whole operation; no silent `continue`/partial processing remains.
- Exchange new-item payloads receive the same atomic validation for names, quantities and unit prices.
- Helper EXECUTE is revoked from PUBLIC, anon and authenticated; only the owning privileged functions can call it.

## Verification

- Migration tool returned success.
- Re-read function metadata and definitions after deployment.
- `save_sale` remains SECURITY INVOKER.
- `request_return` and `exchange_sale` remain SECURITY DEFINER with fixed `search_path=pg_catalog, public`, and remain executable by authenticated only (not anon).
- Private validation helper has empty search_path and no EXECUTE privilege for PUBLIC, anon or authenticated.
- Existing return amount/quantity triggers remain enabled.
- SQL validation smoke tests passed:
  - valid single aggregate quick-sale return line accepted;
  - zero quantity rejected;
  - nonexistent/foreign item ID rejected;
  - empty return array rejected.

## Not yet proven

Staging still has no synthetic Auth users or business records. Therefore authenticated end-to-end flows and concurrent two-session race tests have not yet been executed. The SQL smoke tests validate the payload helper, not the complete UI/API flow.

Required next QA:
1. Create isolated synthetic Auth users through Supabase Auth Dashboard/Admin API.
2. Run personal quick sale → return → attempt edit; edit must fail.
3. Run detailed sale → multiple partial returns → concurrent over-return attempt; excess request must fail.
4. Run org seller return request → manager approval/rejection → exchange → duplicate processing.
5. Verify net sales and commission outputs after approved refunds.
6. Re-run security advisors and compare only new findings; existing advisor baseline includes known RLS/no-policy and SECURITY DEFINER warnings requiring separate review.

## Scope / safety
- No Production SQL or data was changed.
- No live user/business rows were created.
- No frontend/PWA deployment was performed.
- Migration is staged and documented; it is not approved for Production until authenticated QA passes.
