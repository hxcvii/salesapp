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

The prepared SQL is **not stage-ready**. P01–P13 are release blockers. In particular, do not treat the newly added cumulative-allocation design contract as implemented by the current helper. The correct next implementation should be redesigned around one normalized allocation result shared by request, exchange, and review, while preserving both v103 quick-sale edit paths. Do not execute this patch or apply any part of it to Production.


## Replacement architecture

The unified implementation contract is documented in [`sql/design/return-exchange-replacement-architecture.md`](../design/return-exchange-replacement-architecture.md). It supersedes any assumption that the current prepared patch can be repaired by isolated function edits. This test plan remains the release-gate checklist; the architecture document defines the canonical lock order, allocator contract, trigger redesign, ACL strategy, notification handling, and rollout sequence.

## Additional live-catalog findings — trigger and review lock order

A further read-only inspection of the live Production catalog found two additional implementation blockers. These are verified against the current database definitions; no database objects were changed.

### Existing trigger contracts that the replacement must account for

- `sale_return_items.trg_check_return_amount` calls `app_private.check_return_amount()`, which enforces `refund_total_minor = round(quantity * unit_refund_minor)`. This independently re-enforces the same per-unit rounding model after the RPC has run. Replacing only the RPC/helper is insufficient: the trigger function/invariant must be redesigned in the same staged migration so it accepts trusted cumulative allocations such as 67 minor units for quantity 2, while still preventing client-forged refund totals.
- `sale_return_items.trg_check_return_quantity` calls `app_private.check_return_quantity()`. For item-linked rows it locks the `sale_items` row, then checks active returned quantity; for amount-only rows it locks the parent `sales` row and checks aggregate refund against sale amount. This trigger is a second enforcement layer, but its lock path is not a substitute for a single parent-sale-first protocol. Review its interaction with the new allocator carefully to avoid lock-order inversion and stale pre-lock aggregates.
- The trigger `push_return` fires after `sale_returns` insertion. The replacement transaction must account for this side effect: a later validation failure rolls back the transaction and trigger effects, but tests must verify no external/queued notification escapes before commit.

### New source-review blockers

| ID | Live object / area | Verified finding | Required correction |
|---|---|---|---|
| P10 | `app_private.check_return_amount()` / `trg_check_return_amount` | Live trigger independently rejects any refund total that differs from `round(quantity * unit_refund_minor)`. A cumulative allocator alone cannot work while this trigger remains unchanged. | Replace the trigger invariant in the same staged migration. The authoritative amount must be computed server-side and protected from direct client writes; do not merely remove the trigger or trust client-supplied `refund_total_minor`. |
| P11 | `public.review_return(uuid,text)` | Live function locks the `sale_returns` row first, then reads the parent sale without locking it. This reverses the required parent-sale-first order and does not serialize approval/rejection against a concurrent request, exchange, or edit. It also does not revalidate persisted item allocations before changing status. | Resolve sale ID, lock parent sale first, re-authorize after the lock, then lock/re-read the return row and re-read active reservations; validate the full allocation before changing status or applying an exchange. |
| P12 | INSERT policies on `sale_returns` / `sale_return_items` | Live catalog grants authenticated INSERT on both tables. The return policy allows a caller to create a requested row for a sale visible through the sales policy; the item policy checks that the return was created by the caller, remains requested, and references a sale item belonging to that sale. These controls do not make the RPC the exclusive write path. | Preserve SELECT access only as required; after deployed-client compatibility review, revoke direct authenticated INSERT and remove/replace INSERT policies. Prove the intended RPCs still insert under narrowed grants/RLS in staging. |
| P13 | `app_private.check_return_quantity()` | Trigger locks an item row for item-linked returns, but locks the parent sale only for amount-only returns. The new design requires one consistent parent-sale-first lock order across item and amount-only flows; relying on this trigger's narrower lock can leave inconsistent ordering. | Make the parent-sale lock the first serialization point in every RPC path; document and test the trigger's secondary locks in the same order. |

### Required extra staging tests

- With the new allocator enabled, prove the amount trigger accepts 1/33 then 2/67 and 2/67 then 1/33 for a 100/3 line, while rejecting a forged direct INSERT or forged RPC payload.
- Run request/request, request/review, request/exchange, and amount-only/item-linked mixed races in independent sessions; record lock order and assert no deadlock, duplicate reservation, or capacity overrun.
- Test notification side effects from `push_return` when a later row validation fails; assert no notification is delivered for a rolled-back transaction.
- Test direct INSERT attempts using real authenticated PostgREST sessions, not only SQL role simulation, before and after the intended RPC-only permission model.
- Confirm all existing deployed app versions use the RPC paths before removing direct INSERT compatibility.

**Disposition remains HOLD.** These findings expand the review blockers; they do not authorize a Production change. The prepared SQL remains unexecuted and is not stage-ready.


## Pure arithmetic test artifact

Added `sql/tests/return-allocation-math.test.js` as a dependency-free Node test for cumulative allocation. It covers the 100/3 split in both orders, scale-3 fractional quantities, duplicate aggregation, invalid over-return, and deterministic partition conservation. The core arithmetic was independently exercised with 5,000 deterministic partition cases and passed. This does not replace PostgreSQL, trigger, concurrency, RLS/ACL, or PostgREST staging tests.


## v2 candidate implementation map — 2026-12-13

The following mapping records where the current review-draft attempts to address the P01–P13 findings. **Draft coverage is not resolution**: every item remains a release blocker until PostgreSQL compilation, staging integration, v103 browser checks, and concurrency evidence pass.

| Finding | Candidate location / intended change | Current state |
|---|---|---|
| P01 — per-unit rounding defect | `app_private._allocate_sale_return_items`: cumulative target from original line total and cumulative quantity | Drafted; uncompiled |
| P02 — request path recalculates client values | `public.request_return`: inserts normalized allocator output only | Drafted; uncompiled |
| P03 — exchange path recalculates client values | `public.exchange_sale`: same normalized output drives persisted refund and difference | Drafted; uncompiled |
| P04 — seller quick-sale empty array rejected | Prepared edit patch allows empty array only when original sale has no item rows | Drafted; uncompiled |
| P05 — manager quick-sale amount change rejected | Prepared edit patch allows amount change for a sale with no item rows; itemized empty-array replacement remains rejected | Drafted; uncompiled |
| P06 — authenticated direct INSERT bypass | Candidate drops insert policies and revokes client INSERT on both return tables; v103 audit found RPC writes only | Drafted; compatibility audit read-only |
| P07 — review transition not serialized | `public.review_return`: parent sale lock, then return lock, revalidation before approval | Drafted; uncompiled |
| P08 — callers normalize independently | One JSON allocation record is consumed by request and exchange RPCs | Drafted; uncompiled |
| P09 — amount-only legacy route | One synthetic line, quantity 1, sale-level cap retained | Drafted; uncompiled |
| P10 — multiplication trigger enforces wrong model | Existing amount trigger body replaced with cumulative allocator verification | Drafted; uncompiled |
| P11 — review lock order reversed | Review uses parent-sale-first order; exchange apply follows same order | Drafted; uncompiled |
| P12 — grants/policies permit direct writes | Exact observed insert policies dropped; authenticated INSERT revoked; SELECT policies preserved | Drafted; ACL recheck required |
| P13 — quantity trigger locks item row separately | Legacy quantity trigger removed; unified validator relies on parent-sale serialization | Drafted; lock tests required |

### Evidence recorded

- Active v103 source inspected at `public/index.html` on `main`; it calls `request_return`, `exchange_sale`, and `review_return` RPCs. The only `sale_returns` table access found in the return-submit flow is a SELECT of the new status after `request_return`; no direct INSERT calls for either return table were found.
- Read-only live catalog query confirmed current authenticated INSERT grants and INSERT policies on both return tables, plus `postgres` ownership of the affected public RPCs and private helpers.
- Read-only PostgreSQL expression test produced 33 + 67 and 67 + 33 for the two 100-minor / quantity-3 return orders; fractional quantity 10.500 / line total 101 returned cumulative target 51 for quantity 5.250.
- No DDL/DML, RPC write, migration, or deployment was performed against Production.
- No CI check-run or PostgreSQL compile result exists for the candidate commit. The candidate must remain HOLD.


## Additional candidate review findings

- Candidate v2 now blocks approval when the cumulative persisted refund history for any item differs from the original line-total cumulative target. This is specifically intended to stop legacy 100/3 histories such as 33+33 or 33+33+33 from being silently accepted. It is not a data repair.
- A read-only PostgreSQL expression check reproduced the 100/3 historical mismatch: step 1 (33) matched target 33; step 2 (66) mismatched target 67; step 3 (99) mismatched exact target 100.
- The active push-return trigger still uses the pg_net notification pathway. Candidate v2 does not yet introduce a transactional outbox; rollback/notification ordering remains an explicit release blocker.


## pg_net transaction semantics clarification

Supabase's current pg_net documentation states that HTTP requests created by `net.http_post` are not started until the surrounding database transaction commits. The previous concern that a request could escape from a rolled-back transaction is therefore not supported by the documented queue semantics. The staging runbook now requires confirmation that the live `push_send()` path enqueues through `net.http_post` in the same transaction, plus a rollback/commit integration test. Source: https://supabase.com/docs/guides/database/extensions/pg_net.


## PostgreSQL 17 CI evidence

Workflow [49120915286](https://github.com/hxcvii/salesapp/actions/runs/49120915286) completed successfully on PostgreSQL 17.12. It compiled the candidate against the isolated fixture and passed the functional assertions and deterministic two-session parent-sale locking race. This evidence closes the candidate's basic SQL syntax/fixture integration gate only; it does not close actual Supabase staging, production catalog parity, live RLS/Auth, push delivery, or v103 browser end-to-end gates.

## Latest executable fixture evidence — 2026-12-13

- Latest workflow [49123374719](https://github.com/hxcvii/salesapp/actions/runs/49123374719): **success**.
- Candidate SQL compiles and executes against the disposable PostgreSQL 17 fixture.
- All functional assertions and the deterministic two-session parent-sale locking race passed.
- A preceding failure [49122556824](https://github.com/hxcvii/salesapp/actions/runs/49122556824) was traced to inconsistent organization IDs in the exchange fixture; the fixture was corrected without weakening authorization logic, then the full workflow passed.
- Update the status interpretation for P01–P13: the candidate has now passed PostgreSQL fixture compile/integration smoke coverage for the scenarios represented by the suite. This does **not** close actual Supabase staging, production catalog parity, live Auth/RLS/ACL, push side-effect, manager/seller real-role, v103 browser, or release review gates.
- Supabase development branch could not be created on the current plan (Pro+ required); no charge or Production mutation occurred.


## Authorization negative-test CI evidence — 2026-12-13

- Workflow [49125682693](https://github.com/hxcvii/salesapp/actions/runs/49125682693) completed **success** on the disposable PostgreSQL 17 fixture.
- Added and passed two explicit negative authorization assertions: an unrelated authenticated user cannot call `request_return` against another user's sale, and an authorized seller cannot call `review_return` to approve their own pending return.
- The test restores the seller identity after the unrelated-user attempt, then switches to the dedicated manager identity for the legitimate approval path. The assertions require the expected `Not authorized` rejection; an unexpected exception or successful unauthorized call fails the suite.
- All job steps passed: fixture initialization, candidate application, PostgreSQL assertions (including the new negative cases), and deterministic two-session parent-sale reservation race.
- This adds role-separation evidence within the minimal fixture only. It does **not** prove actual Supabase Auth/PostgREST/RLS/ACL parity or replace isolated Supabase staging and v103 browser E2E.
- Release status remains **HOLD**. Production remains unchanged; no migration, merge, or deployment was performed.


## Cumulative allocation arithmetic CI — 2026-12-13

- Workflow [49137839607](https://github.com/hxcvii/salesapp/actions/runs/49137839607) completed **success** on the disposable PostgreSQL 17 fixture.
- The workflow now runs `node --test sql/tests/return-allocation-math.test.js` before fixture setup. The arithmetic suite covers both 100/3 split orders, fractional scale-3 quantities, duplicate aggregation, invalid over-return, and deterministic partition conservation (5,000 generated partitions).
- The same run also passed candidate application, PostgreSQL functional/authorization assertions, the deterministic two-session parent-sale reservation race, and container cleanup.
- This is stronger automated arithmetic evidence, not expanded transaction-concurrency coverage. The only independent-session race currently automated remains request-vs-request; request-vs-review/reject, request-vs-edit, exchange-vs-exchange, and mixed three-session races remain open.
- Actual Supabase staging, PostgREST Auth/RLS/ACL and trigger parity, push/pg_net integration, and active v103 browser E2E remain release gates. **HOLD**; no Production mutation, merge, or deploy.


## Request-vs-manager-approval concurrency CI — 2026-12-13

- Workflow [49138313054](https://github.com/hxcvii/salesapp/actions/runs/49138313054) completed **success** on disposable PostgreSQL 17.
- Added a second independent-session race on an organization sale: seller starts a final quantity-2 return while a manager concurrently approves a pre-existing requested quantity-1 return. The fixture pauses the seller request after it acquires the parent-sale lock; manager review starts while that lock is held and must serialize behind it.
- Both operations completed successfully in the intended order. Final assertion passed: the pre-existing return is `approved`, and the two active reservations total exactly quantity 3 and refund 100. Log evidence: `PASS: request-vs-manager-review serialized on parent sale; final reservations total qty 3 / refund 100.`
- The first attempt (workflow [49138103046](https://github.com/hxcvii/salesapp/actions/runs/49138103046)) failed because the newly appended shell race contained escaped variable expansions and an invalid wait PID. The harness was corrected in commit `cba9a5650ef0e0e400738352a3bb8323ed5144db`; the passing rerun above validates the corrected script.
- Current automated independent-session races: request-vs-request and request-vs-manager-approval. Rejection-vs-request, request-vs-seller-edit, request-vs-manager-edit, exchange-vs-return/edit, and mixed repeated multi-operation deadlock coverage remain open.
- This remains a minimal PostgreSQL fixture, not actual Supabase Auth/PostgREST/RLS/ACL or production trigger parity. Staging and active v103 browser E2E remain blocked/open release gates. **HOLD**; no Production mutation, merge, or deploy.


## Rejection-vs-new-request concurrency CI — 2026-12-13

- Workflow [49138617336](https://github.com/hxcvii/salesapp/actions/runs/49138617336) completed **success** on disposable PostgreSQL 17.
- Added a third deterministic independent-session race: manager starts rejecting an existing requested return and holds the parent-sale lock while seller submits a new request for the full original quantity. A test-only UPDATE trigger pauses the rejection after lock acquisition so the seller request must wait.
- The rejection completed first; the seller request then re-read the reservation state and succeeded against the released quantity. Final persisted assertion passed: old return `rejected`, exactly one active new return, quantity 3, refund 100. Log: `PASS: manager rejection released reservation before seller retry; final active reservation qty 3 / refund 100.`
- The same workflow also passed the arithmetic suite, candidate SQL application, functional/negative-authorization assertions, request-vs-request race, and request-vs-manager-approval race.
- Current automated independent-session race coverage: (1) competing request-vs-request; (2) request-vs-manager-approval; (3) manager-rejection-vs-new-request. Request-vs-seller/manager-edit, exchange-vs-return/edit, and repeated mixed-operation deadlock coverage remain open.
- Minimal disposable PostgreSQL fixture only; actual Supabase Auth/PostgREST/RLS/ACL and deployed trigger parity, pg_net integration, staging, and active v103 browser E2E remain release gates. **HOLD**; no Production mutation, merge, or deploy.


## Edit-vs-request parent-lock protocol CI — 2026-12-13

- Workflow [49139619935](https://github.com/hxcvii/salesapp/actions/runs/49139619935) completed **success** on disposable PostgreSQL 17.
- Added two deterministic orderings using a fixture-only edit helper that models the proposed edit RPC's parent-sale-first lock and reject-if-any-return-history guard:
  1. Request acquires the sale lock first and pauses before insert; the waiting edit resumes after commit, observes return history, and is rejected. Log: `PASS: request acquired parent lock first; waiting edit rejected after observing return history.`
  2. Edit acquires the sale lock first and pauses during update; the waiting return request resumes after edit commit and succeeds. Final assertion confirms the edited description and one persisted active reservation. Log: `PASS: edit acquired parent lock first; subsequent request serialized and persisted.`
- Same run passed the arithmetic suite, candidate SQL compile/application, functional and negative-authorization assertions, request-vs-request, request-vs-manager-approval, and rejection-vs-new-request races.
- **Important boundary:** these two new edit-vs-request cases test the lock/guard protocol through a test-only helper, not the complete `edit_org_sale_v2` / `edit_org_sale_manager_v2` RPC bodies. Full edit RPC integration remains open until the exact edit patch is compiled and exercised against a schema-faithful staging fixture.
- Automated concurrency evidence now includes five race scenarios: competing requests; request-vs-manager-approval; rejection-vs-new-request; request-first-vs-edit; edit-first-vs-request. Exchange-vs-return/edit, actual edit-RPC E2E, and repeated mixed-operation deadlock coverage remain open.
- Actual Supabase Auth/PostgREST/RLS/ACL and deployed trigger parity, pg_net integration, staging, and active v103 browser E2E remain release gates. **HOLD**; no Production mutation, merge, or deploy.


## Exchange-vs-ordinary-return concurrency CI — 2026-12-13

- Workflow [49139817140](https://github.com/hxcvii/salesapp/actions/runs/49139817140) completed **success** on disposable PostgreSQL 17.
- Added a deterministic exchange-first race: seller begins `exchange_sale`, obtains the parent-sale lock, and pauses at the return insert; a second seller session attempts an overlapping ordinary return and waits. After exchange commits its reservation, the ordinary return is rejected for exceeding the remaining item quantity.
- Final-state assertion passed: exactly one active exchange reservation remains, quantity `2.000`, refund `67`, and `exchange_items` is present. Log: `PASS: exchange reservation serialized first; overlapping ordinary return rejected; exchange reservation qty 2 / refund 67 retained.`
- The same workflow passed all previous races: request-vs-request, request-vs-manager-approval, rejection-vs-new-request, request-first-vs-edit-protocol, and edit-first-vs-request-protocol; plus arithmetic, candidate application, functional assertions and negative authorization tests.
- Edit-vs-request cases still use a fixture-only protocol helper, not the full seller/manager edit RPCs. Exchange-vs-return is the actual candidate `exchange_sale` RPC against the minimal fixture.
- Automated concurrency coverage now has six scenarios. Still open: exchange-vs-manager-edit / seller-edit using the full edit RPCs, exchange approval/apply vs concurrent return, repeated mixed-operation deadlock/load coverage, and schema-faithful Supabase staging + active v103 browser E2E.


## Exchange approval/apply-vs-ordinary-return concurrency CI — 2026-12-13

- Workflow [49141850323](https://github.com/hxcvii/salesapp/actions/runs/49141850323) completed **success** on disposable PostgreSQL 17.
- Added a deterministic approval-first race using the candidate `review_return(...,'approve')` and `_exchange_apply`: manager approval acquires the parent-sale lock and pauses; an overlapping seller ordinary-return request waits, then is rejected after the exchange reservation is applied.
- Final-state assertion passed: return is approved, exactly one return item remains, quantity `2.000`, refund `67`, and `exchange_sale_id` is non-null. Log: `PASS: exchange approval/apply serialized before overlapping return; approved exchange qty 2 / refund 67 applied.`
- All seven concurrency scenarios now pass in the same CI workflow, alongside the 5,000-case cumulative-allocation arithmetic test, PostgreSQL functional assertions, and negative authorization assertions.
- **Scope caveat:** the edit-vs-request scenarios still use a fixture-only lock-protocol helper rather than the full seller/manager edit RPCs. The database is a minimal disposable PostgreSQL fixture, not schema-faithful Supabase Auth/PostgREST/RLS/ACL or deployed-trigger parity.
- **HOLD** remains pending Supabase-compatible staging, full RPC/edit integration coverage, and active v103 browser E2E. No Production mutation, merge, or deploy.


## Superseding concurrency CI evidence — exchange vs exchange (2026-12-13)

- Workflow [49144444041](https://github.com/hxcvii/salesapp/actions/runs/49144444041) completed **success** on disposable PostgreSQL 17.12.
- Added a deterministic independent-session race using the candidate `exchange_sale` RPC twice against the same parent sale and sale item. The first exchange acquired the parent-sale lock and reserved quantity 2/refund 67; the second overlapping exchange waited, then was rejected after the first committed.
- Final-state assertion passed: exactly one active exchange reservation, quantity `2.000`, refund `67`, and exchange payload persisted. CI log: `PASS: exchange-vs-exchange serialized on parent sale; second overlapping exchange rejected; one exchange reservation qty 2 / refund 67 retained.`
- This run passed all **eight** independent-session concurrency scenarios in the workflow, as well as cumulative-allocation arithmetic (including 5,000 deterministic partition-conservation cases), PostgreSQL candidate application, functional assertions, negative authorization assertions, and cleanup.
- Scope remains explicitly limited: request/edit orderings use a fixture-only lock-protocol helper rather than full seller/manager edit RPC bodies; the database is a minimal disposable PostgreSQL fixture, not schema-faithful Supabase Auth/PostgREST/RLS/ACL or deployed-trigger parity.
- Remaining release gates: isolated Supabase-compatible staging, full edit-RPC integration, deployed trigger/pg_net verification, and active v103 browser E2E. **HOLD**; no Production migration, merge, or deployment.


## Production schema parity audit — read-only snapshot (2026-12-13)

The following was captured through read-only catalog queries against project `hdblioqfcudgkgdfwnlh` (PostgreSQL 17.11, project status ACTIVE_HEALTHY). No DDL, DML, migration, or deployment was executed.

- `sale_returns` and `sale_return_items` both have RLS enabled. Each currently has authenticated SELECT and INSERT policies. Effective table privileges: authenticated has SELECT+INSERT but no UPDATE/DELETE; anon has no table privileges. This confirms the direct INSERT path the candidate intends to close.
- Current non-internal triggers: `sale_returns.push_return`; `sale_return_items.trg_check_return_amount` and `trg_check_return_quantity`; sales also has `trg_sales_period_lock` and audit trigger. Candidate removes the separate quantity trigger and replaces the amount trigger with cumulative-allocation validation; staging must verify no hidden/inherited trigger remains.
- Current protected RPCs (`request_return`, `exchange_sale`, `review_return`, seller edit, manager edit) are owned by `postgres`, SECURITY DEFINER, pinned to `search_path = pg_catalog, public`; authenticated EXECUTE is true and anon/PUBLIC EXECUTE is false.
- Read-only function-definition comparison confirms the live `request_return` and `exchange_sale` do not acquire a parent-sale row lock; live `review_return` locks the return row before reading the sale, and live `_exchange_apply` also locks the return row first. Candidate v2 changes these paths to parent-sale-first, then return-row locking and reauthorization/revalidation.
- Live schema details exceed the disposable fixture: `sale_items` includes `catalog_item_id` and `unit_name`; `sales` includes invoice, edit, deletion and period-related fields; `sale_return_items` has a unique `(return_id, sale_item_id)` constraint and composite FKs. The CI fixture is therefore a contract fixture, not a schema clone.
- The current disposable CI workflow has now been extended to apply the prepared seller/manager edit patch and exercise quick-sale/itemized edit behavior. Its new assertions are still synthetic-fixture evidence, not proof of Supabase RLS/Auth or exact catalog parity.

**Release disposition remains HOLD.** Staging and active v103 browser E2E are still required; Production remains unchanged.


## Superseding CI evidence — edit RPC compatibility and real edit races (2026-12-13)

- Workflow [49149805306](https://github.com/hxcvii/salesapp/actions/runs/49149805306) completed **success** on disposable PostgreSQL 17.12.
- The workflow now extends the fixture, applies the prepared seller/manager edit patch after the return/exchange v2 candidate, and runs real SQL assertions for both quick-sale paths and itemized-sale protection:
  - Seller quick-sale edit with `p_items=[]` succeeds for an amount-only sale.
  - Manager quick-sale edit with `p_items=[]` succeeds, including an amount change.
  - Seller and manager itemized edits with `p_items=[]` reject and preserve the original item row.
  - Seller and manager edits reject a sale with any return history.
- This sequencing exposed a genuine patch-composition regression: the older companion patch also redefined `request_return` and `exchange_sale` with legacy per-unit arithmetic, overriding candidate v2. The companion patch has now been narrowed to only `edit_org_sale_v2` and `edit_org_sale_manager_v2`; return/exchange RPCs and allocation triggers remain exclusively in the v2 candidate.
- Added two new independent-session races using the actual edit RPCs (not the protocol helper):
  - Race 9: `request_return` reserves first; actual `edit_org_sale_v2` waits, then rejects on return history. Original item and reservation (quantity 2/refund 67) remain intact.
  - Race 10: actual `edit_org_sale_manager_v2` acquires the parent lock first; a waiting legacy amount-only return then persists against the updated amount (120).
- Workflow log confirms **10 concurrency scenarios** passed, including both actual edit RPC races, plus candidate application, PostgreSQL functional/negative-authorization assertions, the seller/manager edit assertions, and the 5,000-case arithmetic suite.
- The disposable fixture is still not a schema-faithful Supabase clone. This materially improves full edit-RPC coverage but does not close live Auth/PostgREST/RLS/ACL/trigger parity, pg_net, staging, or active v103 browser E2E.
- **HOLD** remains. No Production migration, merge, or deployment.


## Active v103 client-contract CI evidence — 2026-12-13

- Workflow [49150024069](https://github.com/hxcvii/salesapp/actions/runs/49150024069) completed **success** on disposable PostgreSQL 17.12.
- Added `sql/tests/return-v103-client-contract.test.js` to CI. It verifies the active `public/index.html` is APP_VER 103; return creation calls `request_return`; status is read with SELECT; no direct client INSERT exists for `sale_returns` or `sale_return_items`; exchange/review use their RPCs; and seller/manager edit RPC names plus `p_items` mapping remain present.
- The same workflow passed candidate application, PostgreSQL functional assertions, the edit-patch regression guard, seller/manager quick-sale and itemized-edit assertions, all **10** two-session concurrency races (including actual seller and manager edit RPCs), and the cumulative allocation arithmetic suite.
- **Qualification:** this is a source-contract test, not a browser E2E test. It validates the deployed-client contract statically; actual v103 browser interaction against isolated Supabase staging remains open.
- **HOLD** remains. No Production migration, merge, or deployment.


## Latest PR-head verification — 2026-12-14

Current PR head: `68531b880a9060a26fbdeec62e004a8952180de3`.

- Disposable PostgreSQL candidate smoke test: [49250099449](https://github.com/hxcvii/salesapp/actions/runs/49250099449) — success.
- Supabase local Auth and v103 integration: [49250107110](https://github.com/hxcvii/salesapp/actions/runs/49250107110) — success.
- Cloudflare static asset build validation: [49250107032](https://github.com/hxcvii/salesapp/actions/runs/49250107032) — success; static dry-run only, not a hosted deployment.

The PostgreSQL assertions include the transaction-timestamp inversion regression (line total 3 / quantity 2 / persisted allocations 2 + 1). The current historical integrity check is aggregate and order-independent: it validates total active reserved quantity and refund per sale item. It does **not** prove the intended individual sequential share for each historical return row. Legacy per-return allocation accuracy therefore remains a separate read-only audit/reconciliation gate.

The Supabase workflow is local CI with synthetic fixtures, not a schema-faithful staging project. Production remains unchanged. PR2 remains open, Draft, and HOLD; no merge or deployment is authorized by these test results.
