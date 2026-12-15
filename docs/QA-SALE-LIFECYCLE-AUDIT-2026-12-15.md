# QA Wave 1 — Sale Lifecycle Audit
Date: 2026-12-15
Environment: TONY8-STAGING (project ref: rrnopxckvueqiidwzjzq)
Scope: sale creation/edit, sale items, return requests, return review, exchanges, sales summaries and commission-payment touchpoints.
Safety: read-only audit; no schema/function/data changes applied. Production was not accessed.

## Executive summary

The lifecycle has several good safeguards already present:
- `save_sale` is SECURITY INVOKER and depends on authenticated RLS.
- `request_return` and `exchange_sale` require authenticated callers and route authorization through `app_private._return_auth`.
- Return-item trigger `app_private.check_return_quantity` locks the original sale-item row (or sale row for aggregate/quick-sale returns) and checks cumulative requested/approved/completed returns against sold quantity/value. This serializes competing requests on the same item/sale and prevents straightforward over-return.
- Return amount consistency is enforced by `check_return_amount`.
- Return review locks the return row; approval/rejection and exchange creation execute in one transaction. `_exchange_apply` locks the return and is idempotent when `exchange_sale_id` is already set.
- Seller sale edits are blocked when any return exists; manager edits enforce amount >= approved/completed refunds and require line totals to equal the edited amount.
- Organization sales summaries subtract approved/completed refunds via `app_private._refunded`.

However, one confirmed financial-integrity gap remains in the generic `save_sale` function.

## Findings

### P1 — Generic sale edit can reduce a personal sale below its existing quick-sale refunds
Function: `public.save_sale(jsonb,jsonb,jsonb)`

The update branch changes `sales.amount_minor` and then deletes/reinserts sale items without checking `app_private._refunded(sale_id)` or whether return records already exist. For returns represented with `sale_item_id IS NULL` (the aggregate/quick-sale path), there is no FK from the return line to a sale-item row to block deletion/replacement. The return trigger caps the refund when the return is created, but a later personal sale edit can lower the original amount beneath that refund.

Impact: personal sale net amount can become negative or inconsistent in downstream reporting (sale amount minus completed refunds). The organization-specific edit RPCs contain stronger safeguards, but this generic personal edit path does not.

Recommended fix (not applied): in `save_sale` update branch, lock the target sale row; reject edits when any return exists, or at minimum reject if new amount is below the sum of approved/completed refunds. Prefer rejecting all edits after any return request to avoid changing the basis of pending return requests. Preserve quick-entry support; do not require item rows for normal quick sales.

### P2 — Return request silently skips malformed item entries
Functions: `public.request_return`, `public.exchange_sale`

Both functions iterate supplied JSON rows and use `continue` for invalid quantities/refund values. If a payload contains a mixture of valid and invalid rows, the function can create a return using only the valid subset instead of rejecting the whole payload. This is surprising for financial operations and can produce a partial return that differs from the user's selection.

Recommended fix (not applied): validate JSON type, array length, every row, positive quantity, nonnegative refund, and sale-item ownership before inserting anything; reject the entire request if any row is invalid. Add a reasonable maximum number of return lines and bounds for text/number fields.

### P2 — Generic save_sale has weaker input validation than organization edit RPCs
Function: `public.save_sale`

The function relies largely on table constraints/RLS for validation and does not explicitly require a nonempty description, positive sale amount, valid item array shape, or equality between detailed item totals and sale amount. This may be intentional for quick-entry sales (empty items are allowed), so a blanket nonempty-items rule would be incorrect. The organization edit RPCs perform stricter validation and enforce item sum = amount.

Recommended fix (not applied): retain empty item arrays for quick sales, but validate any supplied detailed item array atomically and require its sum to match `amount_minor`. Validate amount and currency at the RPC boundary. Confirm the app's intended discount/tax rounding rule before enforcing formula-level line totals.

## Verified controls / no issue observed in static review

- Return authorization: only the personal sale owner, approved organization seller on the sale membership, or manager with branch access can request a return/exchange.
- Return review: only an organization branch-access manager can approve/reject; pending-state check prevents re-review.
- Return quantity/value: trigger counts `requested`, `approved`, and `completed` rows, locks the sold item or sale row, and prevents cumulative quantity/value exceeding the original.
- Rejected returns are excluded from cumulative return totals.
- Exchange: new sale and sale items are inserted in the same transaction as approval; failure rolls back the approval; repeat application returns existing exchange sale ID.
- Seller organization edit: limited to the approved seller, 24-hour window, no invoice, no existing return, no closed period.
- Manager organization edit: admin/accountant only, reason required, closed periods blocked, amount cannot fall below completed/approved refunds, detailed item totals must equal amount.
- Sales summary: completed/approved refunds are deducted from organization sales totals; pending requests are not deducted until approved/completed.
- Reviewed lifecycle SECURITY DEFINER functions have fixed search_path and no anon EXECUTE grants in the queried privilege view.

## Testing limitations

Staging currently has no synthetic Auth users or business rows. Therefore this is a static database/function/policy audit, not an end-to-end authenticated test. No test accounts or fabricated business data were inserted. Required next validation:
1. Create isolated synthetic Auth users through Supabase Auth (never insert directly into auth.users).
2. Exercise personal quick sale → return → attempted lower-value edit (must reject).
3. Exercise detailed sale → multiple partial returns → concurrent over-return attempt (one must fail).
4. Exercise org seller return request → manager approve/reject → exchange approval → duplicate processing.
5. Verify manager/accountant/seller and cross-organization access boundaries.
6. Verify net sales and commission reporting before/after approved refunds.

## Change log

- No migration applied.
- No function changed.
- No production resource changed.
- This report is documentation only.
