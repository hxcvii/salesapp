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
