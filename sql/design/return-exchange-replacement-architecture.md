# Return / Exchange Integrity — Replacement Architecture Contract

**Status:** DESIGN CONTRACT — NOT IMPLEMENTED  
**Branch:** `fix/manager-edit-return-integrity`  
**Production safety:** No SQL in this document has been executed. This contract does not authorize a Production migration.

## 1. Objective

Replace the current return/exchange implementation as one coordinated transaction protocol. The implementation must provide:

- Exact cumulative refund allocation for item-linked returns, including quantities whose line total is not evenly divisible.
- One server-authoritative normalized allocation result consumed by request, exchange, review, and persistence.
- One transaction-scoped advisory mutex per sale, acquired before the parent-sale row lock, shared by sale edits and all return lifecycle operations.
- A protected write path that does not let authenticated clients forge return headers or item refund amounts through direct table INSERT.
- Compatibility with the active v103 UI, including amount-only legacy returns and quick-sale edits with an empty item array.
- Explicit quarantine/reconciliation for historical rows written under the old per-unit rounding rule.

## 2. Non-negotiable invariants

1. **Actor:** derive actor exclusively from `auth.uid()`; never trust actor IDs supplied in JSON.
2. **Scope:** derive sale, organization, membership, branch, currency, and customer scope from locked database rows. Reject foreign/mismatched references.
3. **Serialization:** every supported mutation touching a sale's amount, items, return reservations, return status, or exchange state acquires the per-sale transaction advisory mutex first, then locks the parent `sales` row.
4. **Reauthorization:** after acquiring the parent lock, re-read and re-check actor permissions, sale status, period lock, membership status, and operation eligibility.
5. **Canonical allocation:** calculate each accepted return row once on the server. All validation, inserts, return totals, exchange differences, and response fields consume that exact normalized allocation set.
6. **No client arithmetic authority:** `unit_refund_minor` from the client is compatibility/display input only. It never determines the persisted refund amount.
7. **Atomicity:** validate every row and all aggregate constraints before writing. Any invalid row aborts the complete transaction; no silent `CONTINUE` or partial acceptance.
8. **Reservations:** `requested`, `approved`, and `completed` reserve quantity and amount. `rejected` does not. State transitions serialize on the same advisory mutex and parent sale row.
9. **Historical safety:** never silently rewrite old return amounts or manufacture negative residuals. Detect and quarantine inconsistent historical reservations for explicit reconciliation.
10. **No direct client writes:** authenticated clients must not directly INSERT return headers or details once compatibility is proven and RPC-only writes are deployed.

## 3. Shared transaction protocol

All supported functions that mutate a sale or its return lifecycle follow this lock order:

1. Read the minimal routing key without a row lock (for a review request, resolve `sale_id` from the return ID).
2. Acquire a transaction-scoped advisory mutex derived from the sale UUID.
3. Lock the parent sale row: `SELECT ... FROM public.sales WHERE id = ... FOR UPDATE`.
4. Re-read all relevant rows and re-authorize after the locks are held.
5. Lock existing return header rows for that sale in deterministic UUID order where needed.
6. Lock relevant `sale_items` rows in deterministic UUID order.
7. Read active return details and aggregate reservations only after the serialization mutex and row locks.
8. Validate the entire operation and produce the normalized allocation set.
9. Perform writes using only normalized values.
10. Return the committed transaction result. The RPC response is not a success receipt until the database transaction commits.

The advisory mutex is the first serialization point; the parent row remains the database row-level consistency lock. For `sale_items` INSERT, the trigger may wait on the mutex because no existing target tuple is locked. For UPDATE/DELETE, PostgreSQL may lock the target tuple before a row-level BEFORE trigger runs, so the trigger must use a nonblocking advisory-lock attempt and fail fast if another sale operation owns the mutex. This avoids a tuple-lock/advisory-lock/FK-check deadlock. If the direct mutation wins the mutex first, it locks the parent sale and completes before a waiting return re-reads the committed item state.

### Functions included in the protocol

- `request_return`
- `exchange_sale`
- `review_return`
- `edit_org_sale_v2`
- `edit_org_sale_manager_v2`
- Any future function that changes sale amount/items or creates/releases return reservations.

A function that only reads return context does not mutate reservations, but must present the same active-status and historical-quarantine rules.

## 4. Canonical allocator contract

### Conceptual private function

Implement one private allocator (exact SQL signature to be chosen only after validating PostgreSQL types and live function contracts), conceptually:

`app_private._allocate_return_items(p_sale_id, p_requested_items, p_mode)`

It returns a normalized, ordered set with at least:

- `sale_item_id`
- `requested_quantity`
- `prior_reserved_quantity`
- `prior_reserved_refund_minor`
- `cumulative_quantity`
- `cumulative_target_refund_minor`
- `allocated_refund_minor`
- `compat_unit_refund_minor`
- `currency_code`
- `allocation_version`

This is a design contract, not executable SQL. The exact return type may be a private composite type or a JSONB array with strict schema validation. Prefer a typed composite result if it can be consumed safely by all callers without duplicate parsing.

### Allocation algorithm

For each original sale item:

- (Q): original quantity
- (L): original `line_total_minor`
- (q_p): prior active reserved quantity
- (a_p): prior active persisted refund amount
- (q_n): newly requested quantity
- (q_c = q_p + q_n)

Then:

- Reject null/non-positive quantity, invalid precision, missing/foreign item IDs, duplicate item IDs not normalized, or (q_c > Q).
- Aggregate duplicate request lines by `sale_item_id` before allocation.
- For a full cumulative return ((q_c = Q)), cumulative target is exactly (L).
- Otherwise cumulative target is `round(L * q_c / Q)`, computed with PostgreSQL numeric arithmetic and a documented scale/rounding mode.
- New allocation is `cumulative_target_refund_minor - a_p`.
- Reject negative allocation or any prior reservation whose historical amount is inconsistent with the current cumulative target, unless a separately approved legacy compatibility rule explicitly handles it.
- Persist the new allocation as `refund_total_minor`.
- Keep `unit_refund_minor` only for old UI/display compatibility; never multiply it by quantity to derive money.

The allocation set must be materialized once in the transaction and passed directly to insert/update logic. Callers must not parse original JSON again to recalculate amounts.

### Example: 100 minor / quantity 3

| Return order | First allocation | Second allocation | Total |
|---|---:|---:|---:|
| 1 then 2 | 33 | 67 | 100 |
| 2 then 1 | 67 | 33 | 100 |

The last allocation reaches the exact original line total, independent of request order.

### Quantity precision

The current design contract uses quantity numeric scale 3 (for example 10.125). Before implementation, confirm the live column typmod and every UI serialization path. Reject excess precision rather than silently rounding. The allocator must use a consistent numeric scale and must not convert quantity to floating point.

## 5. Trigger redesign — required, not optional

The live `trg_check_return_amount` currently enforces `refund_total_minor = round(quantity * unit_refund_minor)`. That invariant is incompatible with cumulative allocations.

Replace the trigger function in the same migration as the RPCs. Do not simply drop the trigger.

The replacement trigger must independently verify the persisted row against the canonical cumulative rule using the parent sale/item and prior active reservations, or enforce a private server-authoritative allocation mechanism whose provenance cannot be forged by authenticated clients. It must:

- Follow advisory-mutex-first, then parent-sale-row locking and never introduce an inverse lock order.
- Validate `sale_id`, `sale_item_id`, currency, quantity scale, positive/valid amounts, and cumulative capacity.
- Accept valid residual allocations (e.g. 67 for quantity 2 in the 100/3 example).
- Reject forged amounts and over-returns.
- Preserve a separate amount-only legacy path (`sale_item_id IS NULL`) with a strict cap against remaining sale amount.
- Be tested against RPC inserts and direct INSERT attempts under real PostgREST roles.

Do not weaken the trigger to `refund_total_minor >= 0` or trust caller-provided values.

The live `trg_check_return_quantity` must also be reviewed/replaced or adjusted so its secondary locks follow the shared advisory-mutex-first, then parent-sale-row order. Do not leave two independent trigger rules that disagree about reservation semantics.

## 6. RPC responsibilities

### `request_return`

- Resolve and lock sale first.
- Reauthorize the requesting seller/member after lock.
- Validate sale eligibility and return window/status.
- Normalize and allocate all item rows once.
- For amount-only legacy requests, validate a single synthetic amount-only allocation and remaining refundable sale amount.
- Insert header and all detail rows atomically from the normalized allocation set.
- Return the persisted amounts and allocation version from the inserted rows.
- Any invalid input aborts the entire request.

### `exchange_sale`

- Lock and reauthorize the original sale first.
- Use the exact same allocator as `request_return`.
- Validate new sale items using existing product/service arithmetic and currency rules.
- Calculate exchange difference from normalized refund total, never from client unit prices/refund amounts.
- Insert exchange/new-sale records and return rows in one transaction with an explicit relationship.
- If any validation fails, roll back both sides; no orphan return or replacement sale.

### `review_return`

- Resolve `sale_id` from return ID without locking the return row.
- Acquire the per-sale advisory mutex, then lock the parent sale row.
- Re-read and reauthorize reviewer membership/role after acquiring the parent lock.
- Lock the return header, then its details and referenced sale items in deterministic order.
- Re-read current status and active reservations.
- On approval, revalidate the persisted allocation against the canonical rule before status change.
- On rejection, release the reservation only through the serialized status transition.
- Prevent duplicate or invalid state transitions.
- If review triggers an exchange or secondary operation, reuse the same normalized contract and keep it in the same transaction.

### Seller and manager sale edits

- Both edit RPCs lock sale first and reject edits when return history/reservations exist according to the agreed policy.
- Preserve active v103 quick-sale behavior:
  - Seller edit with `p_items = []` is allowed only if the existing sale has no `sale_items`; amount/description edits remain valid.
  - Manager edit with `p_items = []` is allowed only if the existing sale has no `sale_items`; amount/description edits remain valid, including a changed amount.
  - Itemized sales must reject an empty item array; never retain stale items while changing the total.
- Itemized edits must validate all items, currencies, arithmetic, and aggregate amount before deleting/replacing any existing rows.

## 7. Direct table permissions and RLS

After inventorying every deployed client version and proving all supported clients use the RPCs:

- Revoke direct `INSERT` on `public.sale_returns` and `public.sale_return_items` from `authenticated`.
- Remove/replace corresponding authenticated INSERT policies; policy removal alone is not a substitute for ACL review.
- Keep only the SELECT/other privileges required by the existing UI and RPC behavior.
- Confirm SECURITY DEFINER ownership, fixed `search_path`, explicit actor checks, and narrow EXECUTE grants for every replacement function.
- Test actual authenticated PostgREST requests, not only SQL sessions with simulated JWT settings.
- Verify that the RPC owner can still insert under the intended grants/RLS without broadening access to other callers.

Do not change ACLs in Production before client compatibility and staging proof.

## 8. Notification side effects

The live `push_return` trigger calls `app_private.push_send`, which uses `net.http_post` and swallows exceptions. Validate the actual pg_net transaction/queue behavior in staging:

- A failed transaction must not result in a notification being delivered.
- A successful request should create no more than one notification per intended recipient/tag.
- Retries and duplicate requests must not send duplicate notifications.
- Notification failure must not make a committed return appear rolled back or cause an unsafe retry.
- If needed, use a transactional outbox with a unique event key and post-commit dispatcher rather than sending from a row trigger.

## 9. Legacy data and compatibility

Before enabling the new allocator, run read-only diagnostics in staging against a production-shaped snapshot:

- Compare every active return item's stored amount with the cumulative allocation expected under the new rule.
- Identify old per-unit rounding residuals, duplicate item rows, invalid quantities, missing sale-item references, and amount-only rows.
- Quarantine inconsistent histories from new allocation; do not silently adjust historical refund totals.
- Preserve amount-only legacy rows separately from item-linked rows.
- Keep `requested`, `approved`, and `completed` as reserving statuses; `rejected` releases reservations.
- Document how old v103 UI reads `unit_refund_minor` and `refund_total_minor` before rollout.

## 10. Test gates

No stage approval until all are green:

### Arithmetic and input validation
- 100/3 split 1+2 and 2+1; exact full return.
- Multiple partial returns with varying order; exact final amount.
- Fractional quantities at scale 3; reject scale 4+.
- Duplicate request item IDs aggregate deterministically.
- Invalid/missing/foreign item IDs reject the entire transaction.
- Null, zero, negative, excess quantity and overflow boundaries.
- Amount-only legacy path and cap against remaining sale amount.
- Historical inconsistent reservations quarantine safely.

### Concurrency
- Two requests racing for the same remaining quantity.
- Request vs approval, rejection, exchange, seller edit, manager edit.
- Multiple reviews of the same return.
- Amount-only vs item-linked mixed operations.
- Verify advisory-mutex-first, then parent-sale-row lock order, no deadlock, no duplicate reservation, no capacity overrun.

### Trigger, ACL, and notification
- Trigger accepts valid 33+67 and 67+33 cumulative allocations.
- Trigger rejects forged amounts and over-returns.
- Direct authenticated INSERT is denied after RPC-only rollout.
- RPC inserts succeed under narrowed ACL/RLS.
- Notification not delivered for rolled-back request; no duplicate notification on retry.

### v103 compatibility
- Seller quick-sale edit with empty items and unchanged/changed amount.
- Manager quick-sale edit with empty items and unchanged/changed amount.
- Empty items on itemized sale rejected without modifying stored rows.
- Existing amount-only returns remain readable and reviewable.
- Existing itemized return context and UI response shape remain compatible.

## 11. Rollout sequence

1. Freeze current patch; do not execute it.
2. Capture complete live function definitions, triggers, policies, grants, table types, constraints, and indexes into a reviewable baseline.
3. Obtain a production-shaped staging database and authenticated test users for at least seller, manager, and unrelated user.
4. Build a single replacement migration with allocator, RPCs, trigger invariants, ACL/RLS, and notification strategy.
5. Run static SQL validation and migration replay on an empty baseline clone.
6. Run arithmetic, compatibility, security, and concurrent multi-session tests on staging.
7. Compare exact API response shapes against active v103.
8. Deploy only after explicit owner approval, rollback plan, and compatibility window.
9. Monitor errors, duplicate requests, return totals, notification outbox, and old-client usage.
10. Only after proven rollout, retire legacy direct-write paths and deferred old edit functions as a separate approved step.

## 12. Current disposition

**HOLD — design contract only.**

The current prepared SQL patch does not implement this architecture. It must be rewritten as a coordinated replacement; do not incrementally execute fragments from it. Production remains unchanged. Staging is not currently available/verified, so no database test result is claimed.


## 13. Exact live-function integration notes (read-only catalog snapshot)

The following details were confirmed from the current Production function definitions. They narrow the implementation requirements and must be preserved or explicitly changed in the replacement.

### Existing authorization helper is pre-lock only

- `app_private._return_auth(uuid)` is `STABLE SECURITY DEFINER`; it reads the sale and membership/access state but does not lock the sale.
- Current `request_return` and `exchange_sale` call this helper **before** selecting the sale, and the sale SELECT is not `FOR UPDATE`.
- Therefore the replacement must not treat a pre-lock `_return_auth` result as final authorization. It must acquire the parent sale lock, then re-read the sale and derive seller/manager/personal role again inside the transaction. If a helper is retained, create a clearly named locked/recheck variant or inline the checks; do not make a STABLE helper pretend to serialize writes.

### Existing exchange apply helper has inverse lock order

- `app_private._exchange_apply(uuid)` currently locks `sale_returns` first, then reads `sales` without `FOR UPDATE`.
- It inserts a replacement sale and sale items, then updates the return row with the replacement sale ID and difference.
- The replacement must change this contract: caller holds the parent sale lock first; helper reuses that lock, then locks/re-reads the return row and referenced data in the shared order. Do not call the current helper from a new advisory-mutex-first, then parent-sale-row protocol without replacing its return-first lock behavior.
- Ensure it is idempotent on `exchange_sale_id`, validates status, and derives refund total from persisted canonical allocations only.

### Reservation status mismatch across helpers

- `_refunded(sale_id)` currently sums only `approved` and `completed` rows; it does not include `requested`.
- Quantity/amount trigger and `return_context` reserve `requested`, `approved`, and `completed`.
- Keep these concepts separate in the replacement: **reserved quantity/amount** includes requested+approved+completed; **finalized/approved refund accounting** may intentionally use a narrower status set. Name aggregate helpers explicitly so a caller cannot accidentally use finalized refunds where reservation capacity is required.
- The manager edit function currently compares amount only against `_refunded`; the replacement must apply the agreed edit policy consistently and must not permit an edit to invalidate any requested reservation. Seller edit currently rejects any return history.

### Active exchange behavior to preserve

- `request_return` creates personal self-returns as `completed`, manager-created returns as `approved`, and seller requests as `requested`.
- `exchange_sale` creates manager exchanges as `approved` and seller exchanges as `requested`; approved exchanges call `_exchange_apply` immediately.
- `review_return` currently only accepts `requested`, then changes status to approved/rejected; for exchange rows it calls `_exchange_apply` after approval.
- The new protocol must preserve these role/status semantics unless a separately approved product decision changes them. Test immediate manager and personal flows, not only pending seller requests.

### Return context compatibility

- `return_context` currently returns `sale_id`, `description`, `amount_minor`, `currency`, `items[]` with `id/name/qty/remaining/unit_refund`, and `remaining_amount`.
- `unit_refund` is rounded from `line_total_minor / quantity`; keep it only as a display/legacy compatibility field. It must never be treated as the authoritative persisted allocation.
- Preserve the response keys and semantics of `remaining` and `remaining_amount`, but calculate them from the same reservation status policy and quarantined-history rules as the allocator.

## 14. Arithmetic test artifact

Added `sql/tests/return-allocation-math.test.js`, a dependency-free Node test file. Its arithmetic contract represents quantity in thousandths (matching the live `numeric(14,3)` column), uses BigInt rational arithmetic to avoid floating-point drift, applies PostgreSQL positive NUMERIC rounding semantics, and tests both 100/3 return orders, fractional quantities, duplicate aggregation, invalid over-return, and deterministic partitions.

The core arithmetic was independently exercised in the current tool runtime: 4 basic assertions and 5,000 deterministic partition-conservation cases passed. This is **pure arithmetic verification only**. It is not a PostgreSQL trigger test, SQL parser test, concurrency test, RLS/ACL test, or evidence that the production functions have changed.

## 15. Updated implementation sequence

1. Preserve exact current function and trigger definitions as a review baseline.
2. Implement and test a pure allocator contract first; do not yet change the live trigger.
3. Build the locked transaction protocol and status-specific aggregate helpers.
4. Replace request, exchange, review, and exchange-apply together so no mixed old/new lock order remains.
5. Replace both return-item triggers to share the same reservation and canonical amount rules.
6. Fix seller/manager quick-sale empty-items compatibility in the same migration.
7. Narrow direct INSERT permissions only after client usage is proven and PostgREST staging tests pass.
8. Add notification outbox or prove pg_net transactional behavior before relying on trigger delivery.
9. Run migration and multi-session tests on a production-shaped staging database.
10. Only then request explicit approval for Production deployment.


### Local Node execution result

The committed test artifact was checked for the sold-quantity precondition and its eight test scenarios were executed with Node's built-in test runner in an isolated local runtime. Result: **8 tests passed, 0 failed**. The first run exposed an ordering defect in the test helper (zero sold quantity reached the over-return branch); the guard was moved to the allocator entry point and the complete suite then passed. This verifies the test helper and pure arithmetic only, not the PostgreSQL implementation.
