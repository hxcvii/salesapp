# Return/refund cumulative guard — review and test plan

**Status:** SQL candidate only; not applied to Staging or Production.  
**Target function:** `app_private.check_return_quantity()`  
**Evidence baseline:** Production and Staging currently have a BEFORE INSERT/UPDATE trigger named `trg_check_return_quantity`. The current function caps quick-sale aggregate refunds and detailed returned quantity, but does not cap detailed refund money against the sold line's `line_total_minor`.

## Financial invariant

For every sale:
- Sum of active return reservations (`requested`, `approved`, `completed`) must not exceed `sales.amount_minor`.
- For detailed sales, returned quantity for each sale item must not exceed `sale_items.quantity`.
- For detailed sales, sum of active refund amounts for each item must not exceed `sale_items.line_total_minor`.
- Rejected returns do not reserve quantity or refund amount.
- The current row is excluded on UPDATE by `ri.id IS DISTINCT FROM NEW.id`.

## Lock order

The candidate locks the parent `sales` row first for every return item, then the referenced `sale_items` row for detailed returns. This is consistent with the active `save_sale` path, which locks the parent sale before locking its item rows. The parent lock serializes returns across different line items in the same sale and protects the sale-wide monetary ceiling.

## Test matrix required before any migration

| Case | Expected |
|---|---|
| Quick sale aggregate refund exactly equals sale amount | Accept |
| Quick sale aggregate refund exceeds sale amount by one minor unit | Reject |
| Detailed return quantity exactly equals sold quantity | Accept |
| Detailed return quantity exceeds sold quantity | Reject |
| Detailed refund exactly equals item line total | Accept |
| Detailed refund exceeds item line total by one minor unit | Reject |
| Multiple returns on different items exceed overall sale amount | Reject |
| Rejected prior return followed by a new request | Prior rejected amount/quantity is not reserved |
| Requested or approved prior return followed by another request | Prior reservation is counted |
| UPDATE of a return-item row | Existing row excluded from aggregate before replacement values are checked |
| Two concurrent requests for different items on one sale | Parent sale lock serializes; total refund cannot exceed sale amount |
| Two concurrent requests for the same item | Parent and item locks serialize; quantity and line amount cannot be exceeded |
| Quick-sale aggregate row on a detailed sale | Reject |
| Detailed item reference from another sale | Reject (composite FK and server-side payload validator) |

## Compatibility and preservation checks

- Keep `check_return_amount()` unchanged; it verifies `refund_total_minor = round(quantity * unit_refund_minor)`.
- Keep `trg_check_return_quantity` attached to BEFORE INSERT and BEFORE UPDATE.
- Keep existing composite foreign keys, unique constraints, RLS, RPC signatures, and execute privileges unchanged.
- Keep quick sales supported: `p_items = []` in `save_sale` is still valid; return requests for quick sales use one aggregate `sale_item_id = null` line.
- Do not change the frontend's `p_items = null` compatibility until the active v103 payload is inspected.
- Do not copy Staging `save_sale`, `request_return`, or `exchange_sale` definitions wholesale; this candidate changes only the trigger function.

## Test execution boundary

No hosted authenticated role or concurrency test has been run for this candidate. No Auth users or test sales were created. Before applying to Staging, use an isolated disposable database with schema-faithful fixtures, then run the full test matrix. Production requires a separate explicit approval.
