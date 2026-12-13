# Return refund allocation contract (2026-12-13)

Status: design specification only. This document records a read-only review of the live Production definitions and proposes a deterministic allocation contract. It does not authorize or implement a Production change.

## Live schema facts verified

The live tables use:
- `sale_items.quantity`: numeric
- `sale_items.line_total_minor`: bigint
- `sale_return_items.quantity`: numeric
- `sale_return_items.unit_refund_minor`: bigint NOT NULL
- `sale_return_items.refund_total_minor`: bigint NOT NULL
- `sale_returns.status`: text

The live `return_context` currently computes `unit_refund = round(line_total_minor / quantity)`. Both `request_return` and `exchange_sale` persist each row's refund as `round(requested_quantity * client_unit_refund_minor)`. `return_context` treats `requested`, `approved`, and `completed` rows as quantity/amount reservations. The two write functions currently read the sale without first locking its parent row. `request_return` silently skips malformed/nonpositive rows and inserts the remaining rows; this behavior should not be carried into a stricter replacement without an explicit compatibility decision.

## Deterministic cumulative allocation

For each real `sale_item_id`, derive all monetary values server-side from the original sale item and active prior return rows. Never use client `unit_refund_minor` as the amount authority.

Let:
- `Q`: original sale-item quantity
- `L`: original `line_total_minor`
- `q_p`: sum of quantities in prior reserving returns
- `a_p`: sum of persisted `refund_total_minor` in those same returns
- `q_n`: requested quantity in this operation
- `q_c = q_p + q_n`: cumulative reserved quantity after this operation

Rules:
1. Lock the parent `sales` row first; then re-run authorization and read/aggregate the relevant sale items and active return rows inside the same transaction.
2. Aggregate duplicate request rows for the same sale item before validation. Reject malformed rows rather than silently skipping them.
3. Require `q_n > 0`; reject `q_c > Q), missing/foreign sale-item IDs, invalid precision, or negative computed allocations.
4. Define the cumulative target refund:
   - if `q_c = Q`, target = exactly `L`;
   - otherwise target = PostgreSQL `round(L * q_c / Q)` using numeric arithmetic.
5. The refund for this operation is `target - a_p`. Persist that exact value in `refund_total_minor`. This cumulative-delta method makes split order deterministic and ensures the final full return consumes every remaining minor unit.
6. Keep `unit_refund_minor` only as a legacy/display compatibility field (for example, rounded `refund_total_minor / q_n`); it must not be used to recompute the persisted refund or exchange difference.
7. Validation, insertion, returned JSON, and exchange accounting must all consume the same normalized per-item allocation records. Do not validate one amount and later recalculate another in the insert loop.

### Example: 100 minor units over quantity 3

- Return 1 then 2: cumulative target 33, then 100; allocations 33 + 67 = 100.
- Return 2 then 1: cumulative target 67, then 100; allocations 67 + 33 = 100.
- A full return in one operation allocates exactly 100.

This is preferable to rounding a unit price once and multiplying it for every partial return.

## Status and historical-data rules

- Preserve the currently observed reservation set `requested`, `approved`, and `completed` unless the product owner explicitly changes the policy. A rejected return must not reserve quantity or amount.
- All status transitions that affect reservation must serialize with the same parent-sale lock; otherwise two concurrent requests or an approval/rejection race can over-allocate.
- Existing historical rows may have been written using the old rounded-unit calculation. Before applying the cumulative formula to an item with prior returns, compare prior reserved quantity and persisted refund amount with the cumulative target implied by the new rule. If they disagree, do not silently create a negative or corrective allocation. Return a clear manual-reconciliation error or use an explicitly approved legacy compatibility path.
- Amount-only legacy returns (`sale_item_id IS NULL`) remain a separate path. Preserve the existing UI contract, cap them against the remaining sale-level amount, and do not mix them into per-sale-item quantity allocation.
- For exchanges, use the same normalized return allocations as ordinary returns. Compute `exchange_diff_minor = new_items_total - sum(normalized_refund_total_minor)`; never derive the refund again from client unit values.

## Required tests before implementation approval

1. 100 / 3 split 1+2 and 2+1; each order totals exactly 100.
2. Full return in one operation; exact original line total.
3. Fractional original and returned quantities (including 10.5), with a documented precision/scale contract.
4. Duplicate request rows for one sale item are aggregated before validation.
5. Two concurrent requests for the same remaining quantity; at most one valid cumulative result.
6. Concurrent return request vs manager edit, seller edit, approval, rejection, and exchange.
7. Rejected returns release reservations; requested/approved/completed follow the agreed reservation policy.
8. Legacy rows produced by old rounding; safe detection and explicit compatibility/reconciliation behavior.
9. Amount-only legacy sale path, including maximum remaining amount.
10. Exchange persists exactly the same per-item allocation as an ordinary return.
11. Invalid rows are rejected atomically; no partial return header or partial item rows remain.
12. Returned response amounts exactly match persisted `refund_total_minor` values.

## Disposition

The manager/return patch remains **HOLD** until this contract is implemented in a staging environment and tested against real schema, real request roles, concurrency, and v103 client payloads. Do not apply a migration, invoke a write RPC, or deploy this design to Production as part of this documentation step.
