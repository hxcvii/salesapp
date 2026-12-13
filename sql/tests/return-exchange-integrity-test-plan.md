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
