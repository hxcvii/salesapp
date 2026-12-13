# Return / Exchange Integrity Test Plan

Status: test specification only. Do not run against Production.

## Fixtures
Create in a disposable non-production database:
- One personal sale with no sale_items (legacy amount-only).
- One organization sale with two sale_items, including a fractional quantity.
- Existing return rows in requested, approved, completed, and rejected states.
- Two authorized sellers, one organization manager/accountant, and one unrelated user.

## Expected acceptance cases

| Case | Input / action | Expected |
|---|---|---|
| R01 | Return a valid partial quantity | Accepted |
| R02 | Two sequential returns whose combined quantity equals the sold quantity | Both accepted |
| R03 | Next return exceeds remaining quantity by any positive amount | Rejected; no rows inserted |
| R04 | Two concurrent requests each individually fit but together exceed remaining quantity | At most one accepted; total never exceeds sold quantity |
| R05 | Return uses an item ID from another sale | Rejected |
| R06 | Return changes the per-unit refund value from return_context | Rejected |
| R07 | Per-item refund would exceed the original line total due to rounding | Rejected |
| R08 | Aggregate return amount exceeds remaining sale amount | Rejected |
| R09 | Requested + approved + completed returns consume capacity; rejected returns do not | Capacity calculated correctly |
| R10 | Legacy amount-only sale, valid amount below remaining amount | Accepted |
| R11 | Legacy amount-only sale, amount exceeds remaining amount | Rejected |
| R12 | Legacy sale sends multiple synthetic rows or quantity other than one | Rejected |
| X01 | Exchange with valid returned items and valid replacement items | Accepted under existing role rules |
| X02 | Exchange tries to exceed remaining returned quantity/value | Rejected |
| X03 | Two concurrent exchanges compete for the same remaining item quantity | Capacity never exceeded |
| E01 | Edit and return start concurrently on the same sale | Serialized; no item deletion/return race |
| E02 | Edit is attempted after any return row exists, including rejected history | Rejected under current edit policy |
| A01 | Unrelated user calls return/exchange RPC | Not authorized; no sale details disclosed |
| A02 | Authorized user loses access while waiting for the sale lock | Re-check rejects if access was revoked |

## Transaction assertions
For every rejected request, assert that no `sale_returns`, `sale_return_items`, replacement sale, or edited sale/item rows were committed.

For concurrency cases, use two independent database sessions and verify the final sums:
- Per sale item: active returned quantity <= original quantity.
- Per sale item: active refund total <= original line_total_minor.
- Per sale: active refund total <= sales.amount_minor.

Active statuses are `requested`, `approved`, and `completed`; `rejected` does not consume capacity.

## Release gate
Run all cases against a disposable staging database using the actual function definitions and real role claims. Do not merge this SQL patch or apply it to Production until every assertion passes.



## Compatibility cases discovered from the active v103 client

The v103 editor sends `p_items: []` for quick-sale mode (`smode === "quick"`). The live seller RPC permits this and updates the amount/description. The live manager RPC permits this and leaves the empty item set unchanged.

Add these regression cases before considering the SQL patch stageable:

| Case | Input / action | Expected |
|---|---|---|
| Q01 | Seller edits a quick sale with no sale_items; changes amount and description; p_items=[] | Accepted under existing seller gates |
| Q02 | Manager edits a quick sale with no sale_items; changes amount and description; p_items=[] | Accepted under existing manager gates |
| Q03 | Seller or manager submits p_items=[] for an itemized sale | Rejected; existing item rows remain unchanged |
| Q04 | Seller or manager submits nonempty valid item rows for a quick sale | Accepted only if full item arithmetic and total match |
| Q05 | Quick-sale edit with any return history | Rejected under the agreed return-history policy |
| Q06 | Quick-sale edit with invoice/period lock/edit-window restriction | Rejected under existing policy |

The patch must preserve the two client modes explicitly: empty items are valid for a quick sale only when the sale currently has no item rows; itemized sales require validated nonempty rows. Do not retain stale item rows while accepting a changed total, and do not delete item rows when the client sends an empty array for an itemized sale.



## Exact cumulative refund allocation cases (mandatory)

For a sale item with `line_total_minor = 100` and `quantity = 3`, the full refund must total exactly 100 regardless of split order:

| Sequence | First returned quantity / refund | Second returned quantity / refund | Total |
|---|---:|---:|---:|
| 1 then 2 | 1 / 33 | 2 / 67 | 100 |
| 2 then 1 | 2 / 67 | 1 / 33 | 100 |

These values are cumulative targets: `round(100 * cumulative_quantity / 3)`; the amount for the current request is the new cumulative target minus previously persisted active refund. A per-unit value of 33 multiplied by quantity is not an acceptable calculation authority because it returns only 99 for a full return.

Also run a three-session race: (A) request a partial return, (B) approve or reject an existing pending return, (C) manager attempts edit or exchange. All reservation-affecting actions must serialize on the same parent sale row using a consistent lock order. Verify no over-return, no deleted item referenced by return history, and no lost/reacquired reservation during status transitions.



## Direct table-write authorization and refund-integrity cases (mandatory)

Live catalog review found authenticated INSERT grants and permissive INSERT policies on both `sale_returns` and `sale_return_items`. The current triggers enforce quantity and multiplication consistency, but do not cap refund value against the original item. The active v103 UI uses RPCs for return creation; do not assume direct writes are needed by clients.

| Case | Actor / operation | Expected |
|---|---|---|
| D01 | Seller directly inserts a requested return for own visible sale | Rejected after RPC-only write hardening |
| D02 | Seller directly inserts a return item with inflated unit_refund_minor | Rejected |
| D03 | Manager directly inserts a requested return/item outside the approved RPC | Rejected |
| D04 | Unrelated authenticated user directly inserts return rows | Rejected |
| D05 | Anon directly inserts return rows | Rejected |
| D06 | Authorized seller calls request_return RPC | Accepted under server-side authorization and normalized allocation |
| D07 | Authorized seller/manager calls exchange_sale RPC | Accepted under server-side authorization and normalized allocation |
| D08 | Manager approves a legacy/manually-created pending row with forged amount | Rejected; review must revalidate before status change |

Before revoking authenticated INSERT grants, inventory every deployed client/version and confirm no supported client writes these tables directly. In staging, verify SECURITY DEFINER RPC inserts still succeed with the narrowed grants and RLS policies. The target state is RPC-only writes, with SELECT permissions retained only as required.

The existing trigger `check_return_amount` currently requires refund_total_minor = round(quantity * unit_refund_minor). That invariant must be revised for cumulative exact allocation: e.g. quantity 2 can legitimately receive 67 minor units, which cannot be represented by an integer per-unit refund. The server-computed refund_total_minor must be authoritative; do not let the client choose it.


## Required transaction protocol (design contract; not executable SQL)

The implementation must use one parent-sale serialization point for every operation that can change return reservations or sale-item identity. The following is the required lock and validation order, not a claim that the current live functions already implement it.

1. Resolve the candidate `sale_id` from the requested sale or return identifier without treating that preliminary read as authorization.
2. Lock the parent `sales` row with `FOR UPDATE`. If it does not exist, fail without disclosing unrelated data.
3. Re-check actor identity, organization/workspace membership, branch access, role, period lock, edit window, and operation-specific authorization after acquiring the lock. A caller whose access was revoked while waiting must fail.
4. For approval/rejection, re-read the return row by both return ID and locked sale ID, then lock that row `FOR UPDATE`. Never lock the return row first and then wait for the sale row; that reverses the lock order and can deadlock against request/edit flows.
5. Re-read all reservation-affecting return rows after the parent lock. Active reservation statuses are exactly `requested`, `approved`, and `completed`; `rejected` is excluded. Do not rely on a pre-lock snapshot.
6. Lock the referenced sale-item rows in deterministic ID order before calculating or persisting item allocations. All request, review, exchange, and edit paths must use the same parent-sale-first order.
7. Validate the entire request in memory before inserting/updating anything. Any invalid line rejects the whole operation; do not silently skip malformed rows.
8. Persist the normalized allocation records once. The response and exchange difference must use those same persisted amounts; never recalculate from client-provided `unit_refund_minor`.
9. Commit atomically. No client-visible success before the transaction commits.

### Normalized per-item allocation

For each original sale item, let:

- `Q` = original sold quantity (numeric scale 3);
- `L` = original `line_total_minor` (integer minor units);
- `q_prev` = sum of previously reserved active return quantities;
- `a_prev` = sum of previously persisted `refund_total_minor` for those active rows;
- `q_new` = aggregated quantity requested in this operation;
- `q_next = q_prev + q_new`.

Require `Q > 0`, `L >= 0`, `q_new > 0`, quantity scale no greater than 3, `q_next <= Q`, and a sale-item ID belonging to the locked sale. Aggregate duplicate client lines by sale-item ID before applying these checks. Reject missing, foreign, malformed, non-finite, negative, zero, over-precision, or over-return values atomically.

Compute the cumulative target using PostgreSQL `numeric` arithmetic:

- if `q_next = Q`, target is exactly `L`;
- otherwise target is `round(L * q_next / Q)`.
- new persisted refund is `target - a_prev`.

Require new refund >= 0 and require the resulting active persisted refund total <= L. Persist this exact integer as `refund_total_minor`. `unit_refund_minor` is retained only for legacy display/API compatibility and must not determine the amount. The old trigger invariant `refund_total_minor = round(quantity * unit_refund_minor)` must be replaced with a trusted server-allocation invariant; it cannot represent every valid cumulative allocation (67 minor units over quantity 2).

For fractional quantities, the database precision is `numeric(14,3)`; normalize/validate to that scale and compare quantities as exact numerics, not floating-point JS numbers. A full return must set the target to exactly `L`, avoiding residual minor units.

### Legacy history and amount-only compatibility

- If existing active return rows have cumulative quantity/refund combinations inconsistent with the new cumulative target, do not silently rewrite history or create a negative allocation. Block the affected item and require an explicit reconciliation path.
- If an item is already fully returned but historical persisted refund is below `L` (e.g. legacy 99/100), do not invent a zero-quantity adjustment. Flag it for explicit reconciliation.
- Keep amount-only legacy returns (`sale_item_id IS NULL`) on a separate compatibility path, capped against remaining sale amount and validated as one synthetic amount row. Do not mix them with item-level cumulative allocation.
- Exchange must consume the exact same normalized return allocations; exchange difference is replacement total minus the persisted normalized refund total.

### Transaction-level regression matrix additions

- Verify lock ordering for request/request, request/review, request/reject, request/edit, exchange/review, and manager-edit/review races using separate sessions.
- Verify authorization is re-evaluated after lock wait, including membership/branch revocation.
- Verify duplicate lines aggregate before validation and no partial rows survive any invalid line.
- Verify PostgreSQL rounding behavior at half-minor boundaries and exact full-return target for quantities 0.001 through representative fractional values.
- Verify old 99/100 fully-returned history is quarantined for reconciliation, not silently altered.
- Verify exact response values equal the persisted `refund_total_minor` values for both return and exchange.

**Implementation gate:** This section is a contract for a future staged migration. It is not executable SQL and must not be applied to Production. Before writing the migration, obtain a disposable PostgreSQL/Supabase environment, load the exact schema/function definitions, run the role-claim/PostgREST and concurrency tests, and review the full replacement diff for every affected function and trigger.


## Patch source review — concrete blockers in current prepared SQL

A read-only line-by-line review of `sql/patch-manager-edit-return-integrity.sql` against the stated contract found that the current patch is not yet a correct implementation. These are source-level findings; the SQL has not been executed.

| ID | Function / area | Finding | Required correction |
|---|---|---|---|
| P01 | `app_private._validate_sale_return_items` | Still requires client `unit_refund_minor = round(line_total_minor / quantity)`; it calculates incoming amount as `round(quantity * unit_refund_minor)`. This preserves the 100/3 => 99 residual bug and contradicts the cumulative-allocation contract. | Replace with one server-side allocator using cumulative quantity and previously persisted active refund totals; persist exact normalized `refund_total_minor`. |
| P02 | `request_return` | After validation, inserts `round(quantity * unit_refund_minor)` again and silently CONTINUEs malformed/nonpositive rows. | Use the exact normalized records returned by a shared allocator; reject the whole request on any invalid line. |
| P03 | `exchange_sale` | Repeats client-unit multiplication and silently skips invalid rows; `v_refund` and exchange difference use this recomputed value. | Use identical normalized allocation records for persisted return rows, `v_refund`, and exchange difference. |
| P04 | `edit_org_sale_v2` (seller) | Rejects every empty `p_items` array. The active v103 quick-sale editor sends `[]`; this breaks seller quick-sale edits. | Permit `[]` only when the existing sale has no item rows; preserve quick-sale amount/description edit semantics. Reject empty items for an itemized sale. |
| P05 | `edit_org_sale_manager_v2` (manager) | Its empty-array branch rejects if `p_amount_minor` differs from the old amount. That contradicts the active quick-sale edit contract where an amount change with `p_items=[]` is valid for a sale with no item rows. | For a quick sale with no existing items, permit a valid changed amount with `[]`; for an itemized sale, reject `[]` without deleting or retaining stale items under a changed total. |
| P06 | Direct table writes | The patch does not revoke authenticated INSERT on `sale_returns` or `sale_return_items`, and does not replace the permissive INSERT policies. The direct-write bypass remains. | After client compatibility inventory and staging proof, implement RPC-only write permissions and test internal SECURITY DEFINER inserts under narrowed ACLs/RLS. |
| P07 | `review_return` | The patch does not replace the live review function. Therefore it does not add parent-sale-first serialization, reauthorization after lock wait, or persisted-allocation revalidation during approval/rejection. | Replace review flow with the same parent-sale-first lock order; re-read and lock the return row; revalidate legacy/current persisted rows before state transition. |
| P08 | Shared allocator contract | The helper returns only a bigint aggregate, not normalized per-item allocation records. Callers then reparse raw client JSON and recalculate values independently. | Return a typed/structured normalized allocation set (or use a private staging representation) so validation and writes consume the exact same values. |
| P09 | Amount-only legacy path | The helper checks one synthetic row and remaining sale amount, but caller still silently skips invalid data and inserts from client values. | Preserve one-row compatibility while validating atomically and persisting exactly the helper-approved amount. |

### Updated disposition

The prepared SQL is **not stage-ready**. P01–P08 are release blockers. In particular, do not treat the newly added cumulative-allocation design contract as implemented by the current helper. The correct next implementation should be redesigned around one normalized allocation result shared by request, exchange, and review, while preserving both v103 quick-sale edit paths. Do not execute this patch or apply any part of it to Production.
