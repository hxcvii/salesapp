# Return / exchange integrity — staging validation runbook

> **HARD STOP — STAGING ONLY.** This runbook is a test plan, not an instruction to run against Production.
> Do not execute the candidate migration, test fixtures, cleanup SQL, or any write query against the live project.
> The current Production database has not been changed by this work.

## Purpose

Prove that the replacement return allocator and its transaction protocol preserve money, quantity, authorization, history, and v103 client compatibility before any rollout.

Candidate SQL (review draft only): [return-exchange-integrity-v2.sql](../candidates/return-exchange-integrity-v2.sql)  
Related design: [return-exchange-replacement-architecture.md](../design/return-exchange-replacement-architecture.md)  
Pure arithmetic tests: [return-allocation-math.test.js](./return-allocation-math.test.js)  
Current known blockers: [return-exchange-integrity-test-plan.md](./return-exchange-integrity-test-plan.md)

## Preconditions — all required

1. Provision an isolated Supabase staging project or a disposable local Supabase stack from a verified schema snapshot. It must not share the Production database, credentials, Auth users, Storage, Edge Functions, or notification endpoints.
2. Record the staging project ref, Postgres version, migration ledger head, schema dump checksum, and timestamp in the test report.
3. Restore only synthetic fixtures. Use synthetic users, organization, branches, memberships, sales, sale items, and returns. Never copy real customer or employee data.
4. Disable or redirect external side effects in staging. In particular, prove that return triggers cannot send real push notifications, emails, webhooks, or HTTP requests.
5. Apply the complete candidate migration to staging in one reviewed transaction. The current prepared SQL patch is known to be incomplete and must not be used as the candidate migration.
6. Verify function definitions, trigger definitions, RLS policies, table grants, function EXECUTE grants, and constraints after migration. Capture before/after catalog snapshots.
7. Run all tests using separate database sessions where concurrency is specified. A single session cannot prove lock ordering or race safety.

If any precondition is missing, mark the run **BLOCKED**, not passed.

## Required synthetic fixtures

Create the following isolated fixtures:

- One organization with one manager and two approved sellers.
- One completed organization sale with a single item: quantity 3, line total 100 minor units, sale amount 100.
- One completed sale with two items and distinct currencies only if the schema permits currency per sale item; otherwise use two same-currency lines and test foreign-currency rejection.
- One amount-only legacy sale with no sale_items.
- One sale with fractional quantity 10.500 and a line total chosen to exercise half-up rounding.
- One sale with historical return rows representing the legacy per-unit rounding model.
- One sale with an approved exchange and its replacement sale.
- One void sale, one invoiced sale, and one period-locked sale for edit guard tests.

All fixture identifiers and monetary amounts must be recorded in the test output.

## Functional and accounting tests

| ID | Scenario | Required result |
|---|---|---|
| A01 | Return quantity 1 of 3, then remaining 2 | Persisted refunds sum exactly to 100 |
| A02 | Return quantity 2 of 3, then remaining 1 | Persisted refunds sum exactly to 100 |
| A03 | Full return in one request | Persisted refund equals original line total exactly |
| A04 | Duplicate item IDs in one payload | Aggregate before allocation; one normalized allocation per item |
| A05 | Fractional quantity at scale 3 | Quantity and refund conserve exactly under cumulative allocation |
| A06 | Quantity above remaining | Entire transaction fails; no return header or item rows remain |
| A07 | Zero, negative, null, malformed, or foreign item | Entire transaction fails; no silently skipped rows |
| A08 | Amount-only legacy return | Existing v103 synthetic-line contract remains supported and capped |
| A09 | Legacy history with old rounding discrepancy | No negative allocation, silent rewrite, or over-refund; explicit compatibility/reconciliation behavior |
| A10 | Exchange | Refund and difference use the same normalized persisted allocation |
| A11 | Rejected return | Reservation is released according to the agreed status rules |
| A12 | Requested / approved / completed return | Quantity and amount reservation remains active |
| A13 | Returned item name and sale-item association | Persisted history remains linked to the original sale item |
| A14 | Multi-line partial returns | Per-line and sale-level totals both remain within original quantity and amount |

For A01/A02, inspect both the return header and every sale_return_items.refund_total_minor row. Do not infer correctness from the RPC response alone.

## Concurrency tests — separate sessions required

Use two independent authenticated database sessions (A and B), with explicit barriers so the second operation begins while the first holds its lock. Record each statement's start/end time and transaction outcome.

### C01 — competing returns for the same remaining quantity

1. Session A begins a return transaction and acquires the parent sales row lock.
2. Pause A before inserting the normalized return allocation.
3. Session B submits a return for the same remaining quantity and must wait on the per-sale advisory mutex, then acquire the parent sale row lock.
4. Commit A.
5. B resumes, re-reads current reservations after the lock, and must reject the now-excess request.
6. Assert exactly one valid return exists and aggregate reserved quantity/refund never exceeds the original.

Repeat with A rolled back. In that case B must proceed and succeed if the quantity remains available.

### C02 — return versus seller edit

1. A begins return creation and locks the parent sale.
2. B invokes seller edit for the same sale.
3. Commit A.
4. B must re-evaluate after waiting and reject because return history now exists.
5. Assert original sale items and return references remain intact.

Repeat with edit acquiring the parent lock first. Return creation must then re-read the sale after waiting and follow the final sale state.

### C03 — return versus manager edit

Repeat C02 with the manager RPC. Confirm that manager edits cannot delete or replace sale items referenced by any return history.

### C04 — approval/rejection versus new return

1. A begins review of a requested return.
2. B begins a second return against the same sale.
3. Verify both operations acquire the per-sale advisory mutex, then the parent sale row, then the return row.
4. Approval keeps the reservation; rejection releases it.
5. Assert there is no interval in which the same quantity is accepted twice.

### C05 — exchange versus return/edit

Race exchange creation against another return and against both edit RPCs. Assert one canonical advisory-mutex-then-parent-row order, no deadlock, no duplicate replacement sale, and no inconsistent exchange difference.

### C06 — lock-order/deadlock regression

Run repeated mixed operations (return, exchange, review, seller edit, manager edit) with randomized start order. Capture pg_locks / deadlock errors. The test passes only if all operations terminate within the timeout, every supported path acquires the advisory mutex before the parent sale row, and no code path locks a return row before the sale mutex.

### C07 — return versus save_sale and direct sale-item mutation

The active v103 frontend calls `save_sale` for both new sales and updates. Authenticated also has direct INSERT on `sale_items`, and personal owners have direct DELETE. These paths share a per-sale advisory mutex followed by the parent-row lock. Because DELETE/UPDATE may hold a target tuple before a row-level trigger runs, those trigger paths must fail fast rather than wait if another operation owns the mutex.

1. Session A begins `request_return` and holds the advisory mutex and parent sale lock.
2. Session B attempts an existing-sale `save_sale` update and direct `sale_items` INSERT/DELETE. `save_sale` and INSERT wait for the mutex; DELETE uses a try-lock and fails fast if A still owns it.
3. Commit A. Waiting `save_sale` rejects because return history now exists; waiting INSERT rejects after acquiring the mutex and observing return history; DELETE either fails fast while A holds the mutex or rejects on return history if it starts afterward.
4. Reverse the order: Session A acquires the mutex and commits `save_sale` or a direct item mutation. Session B's return waits, then allocates against the committed sale/item state. If DELETE removes an item first, a return referencing the removed item must fail atomically; an amount-only return may proceed only if the sale now has no item rows and the request uses the legacy synthetic-line contract.
5. Verify that new-sale `save_sale` still succeeds and that existing sales without return history remain editable under their existing RLS rules.
6. Verify cascading deletion of a sale with no return history still works, while any sale with return history remains protected by the foreign keys and mutation guard.

The review-draft companion candidate is `sql/candidates/sale-item-mutation-guard-v1.sql`. It adds a BEFORE trigger on sale_items and replaces save_sale while retaining SECURITY INVOKER. It must be tested in isolated staging with the actual RLS policies and authenticated role, not only as the database owner.

## Authorization and direct-write tests

Run as anon, authenticated seller A, seller B, manager, and a non-member.

- Unauthenticated callers cannot invoke protected return/review/edit operations.
- Seller A cannot read, create, review, or edit another seller's sale unless the existing business rules explicitly permit that operation.
- Seller B cannot act on Seller A's personal or organization sale without membership/role authorization.
- Manager access is limited to the manager's organization and the exact permitted operations.
- Direct INSERT into sale_returns and sale_return_items is denied to client roles if the final design is RPC-only.
- No permissive policy or inherited table/function grant restores a denied path.
- Internal helper functions are not callable by anon or authenticated unless explicitly required.
- SECURITY DEFINER functions have a pinned safe search_path, fully qualified object references, explicit authorization checks, and narrow EXECUTE grants.
- Recheck function owners and ACLs after migration; do not assume revoking one role removes inherited PUBLIC privileges.

Record the effective privileges, not only the SQL statements used to configure them.

## v103 client compatibility tests

Run the exact active frontend build/version 103 against staging. Do not substitute stale src/ assets.

- Seller quick-sale edit sends p_items = [] and can update amount/description when no item rows exist.
- Seller itemized edit with p_items = [] is rejected; it cannot silently erase item history.
- The active v103 return flow calls request_return through RPC, then performs a SELECT-only read of sale_returns.status; it does not directly insert return headers/items.
- Manager quick-sale edit sends p_items = [] and can update amount/description when no item rows exist, subject to all existing edit restrictions.
- Manager itemized edit with p_items = [] is rejected; an amount-only edit cannot silently retain or erase stale item rows.
- Itemized seller and manager edits continue to validate every item, currency, and total.
- Existing return-context response keys and types remain compatible: sale_id, description, amount_minor, currency, items[], and remaining_amount.
- unit_refund may remain as a display-compatibility field, but no server-side refund calculation may trust it as the source of truth.
- Legacy amount-only sales continue to use the documented synthetic item path.
- Rejected/approved/completed status labels and UI actions match the server's actual state machine.
- Reload and inspect persisted rows after each operation; do not treat optimistic UI state as evidence.

## Trigger and side-effect tests

- Confirm the return validation triggers do not reintroduce round(quantity * unit_refund_minor) as the authoritative amount rule.
- Confirm quantity and amount reservations use the same status set.
- Confirm INSERT acquires the advisory mutex before the parent row; UPDATE/DELETE use a nonblocking mutex attempt and fail fast when busy, so no tuple-lock inversion occurs.
- Force an exception after return insert but before transaction completion. Verify no partial return rows remain.
- Verify notification delivery is transactional or safely deferred. A rolled-back transaction must not produce a user-visible notification for a return that does not exist.
- If an outbox is introduced, place it in a non-exposed schema where appropriate, define RLS/privileges explicitly, and test worker-only access. Do not assume a new public table is automatically exposed or automatically protected.

## Pass / fail evidence

A release candidate is PASS only when all of the following are attached to the run:

1. Candidate migration checksum and exact commit SHA.
2. Staging project/version/schema baseline.
3. Test output for arithmetic, functional, authorization, v103 compatibility, and concurrency suites.
4. Before/after snapshots of function signatures/definitions, triggers, constraints, RLS policies, table grants, and function ACLs.
5. Evidence that no external notification escaped a rolled-back transaction.
6. Zero unexplained data discrepancies and zero deadlocks in the repeated concurrency suite.
7. Independent review of the final migration and rollback/recovery procedure.

Any skipped test, missing concurrency session, unresolved historical discrepancy, or unverified side effect is BLOCKED, not PASS.

## Current status

- Pure arithmetic Node suite: 8/8 passed locally; this does not validate PostgreSQL functions, triggers, locks, RLS, ACLs, or v103 integration.
- Prepared seller/manager quick-sale edit patch remains a review draft and has not been applied to any database; it still needs isolated staging execution and v103 browser verification.
- Return/exchange v2 SQL candidate: review draft; it has compiled and passed the disposable PostgreSQL 17 fixture suite and two-session race in workflow [49123374719](https://github.com/hxcvii/salesapp/actions/runs/49123374719). Actual Supabase staging compilation/integration remains unverified.
- Isolated staging environment: not yet verified.
- Candidate migration: not yet produced or applied.
- Production: unchanged by this work.


## Superseding v2 review gate: historical allocation drift (2026-12-14)

**This section supersedes the earlier timestamp-ordered description above.** The current candidate's `_assert_sale_return_integrity` does **not** reconstruct per-return chronology from `created_at`. It groups active history by `sale_item_id` and checks aggregate reserved quantity and aggregate refund against the cumulative target:

- Reserved statuses: `requested`, `approved`, and `completed`; rejected rows are excluded.
- Aggregate quantity must not exceed the original sold quantity.
- Aggregate refund must equal the cumulative target derived from `line_total_minor` and total reserved quantity; a full return must equal the exact original line total.
- The calculation is independent of transaction-start timestamps and row ordering.

The PostgreSQL regression fixture deliberately stores the first serialized allocation with a later timestamp and the second allocation with an earlier timestamp (line total 3, sold quantity 2, allocations 2 + 1). The current assertion accepts this valid aggregate history. Latest disposable PostgreSQL workflow: [49250099449](https://github.com/hxcvii/salesapp/actions/runs/49250099449), successful on PR head `68531b880a9060a26fbdeec62e004a8952180de3`.

**Important limitation:** aggregate validation proves total reserved quantity and total refund conservation. It cannot prove that each historical return row received its intended individual sequential share when the historical transaction order is unknowable. Do not describe this as per-return chronology validation. Before rollout, separately audit legacy rows for per-return discrepancies; quarantine/reconcile any findings explicitly and never auto-adjust historical money. If future requirements need provable per-return allocation provenance, introduce a persisted monotonic allocation sequence/version in a separately reviewed design.

Staging must verify:
- Clean new aggregate histories are accepted in both split orders.
- Timestamp inversion does not reject a valid aggregate history.
- Over-quantity, over-refund, and malformed rows are rejected.
- Rejected returns do not contribute to active reservations.
- Historical per-return discrepancies are reported for explicit reconciliation, not silently rewritten.

## External notification side-effect gate

The existing return notification trigger calls the push pathway using `pg_net`. Supabase's current pg_net documentation states that HTTP requests are not started until the transaction commits. Therefore a queued request should roll back with the transaction and should not escape as an external notification after rollback. This is stronger evidence than the earlier unresolved assumption.

Source: [Supabase pg_net — Async Networking](https://supabase.com/docs/guides/database/extensions/pg_net).

Staging must still verify the deployed `push_send()` implementation uses the documented `net.http_post` queue path, that the enqueue occurs in the same transaction, and that post-commit delivery is idempotent enough for the app's notification semantics. Do not redesign to an outbox solely on the basis of the earlier concern; retain a rollback/commit integration test as a release gate.


## Ephemeral PostgreSQL CI harness

A disposable PostgreSQL 17 fixture and assertion suite has been added:
- `sql/tests/return-exchange-postgres-fixture.sql`
- `sql/tests/return-exchange-postgres-assertions.sql`
- `.github/workflows/return-exchange-postgres.yml`

The workflow creates a temporary PostgreSQL service container in GitHub Actions, loads a minimal schema/role/policy/trigger fixture, applies the candidate SQL, and runs assertions for split rounding in both orders, over-return rejection, invalid-row rejection, amount-only legacy handling, seller review, exchange application, historical drift detection, and direct INSERT ACL containment.

This is a schema-contract smoke harness, not a full Supabase clone: it does not prove live RLS behavior, Supabase Auth semantics, pg_net delivery, the broader multi-operation concurrency matrix, or exact production trigger/ACL parity. It does execute one deterministic two-session parent-sale reservation race; that single race is not a substitute for the full staging concurrency matrix. Treat a green result as PostgreSQL compile + fixture integration evidence only. Keep the separate isolated Supabase staging gate for final release validation.


### CI execution evidence — 2026-12-13

- Workflow run: [49120915286](https://github.com/hxcvii/salesapp/actions/runs/49120915286)
- Result: **success** on PostgreSQL 17.12.
- Candidate SQL compiled and committed successfully against the disposable fixture.
- Functional assertions passed: both 100/3 split orders, exact aggregate refunds, over-return rejection, malformed negative-quantity rejection, amount-only legacy return, seller request/review, exchange approval and replacement sale creation, historical 33+33 drift detection, and authenticated direct-INSERT revocation.
- Two-session race passed: first request reserved quantity 2 (refund 67); competing request for quantity 2 was blocked by the parent-sale lock, then rejected after the first transaction committed. Exactly one active reservation remained.
- This is real PostgreSQL execution but against a deliberately minimal fixture. It does not replace staging against the actual Supabase schema, RLS/Auth, pg_net, full production trigger set, or v103 browser end-to-end.


## Authorization-fixture fidelity update

The disposable PostgreSQL fixture now mirrors the live `_return_auth(uuid)` decision order:
1. Personal owner -> `self`.
2. Organization branch manager -> `manager`.
3. Approved organization membership matching both membership ID and organization ID -> `seller`.

The fixture's manager helper is intentionally isolated to a dedicated manager test UUID. The organization membership table now also enforces the live `organization_id NOT NULL` contract and the seller/manager test identities are distinct. This avoids the earlier overly-permissive fixture behavior where one user could be treated as both seller and manager.

Superseded: the authorization-fidelity fixture and assertions completed successfully in workflow [49123374719](https://github.com/hxcvii/salesapp/actions/runs/49123374719). Actual Supabase Auth/RLS parity remains unverified.

## Latest PostgreSQL CI rerun — authorization fixture correction (2026-12-13)

- Workflow [49123374719](https://github.com/hxcvii/salesapp/actions/runs/49123374719) completed **success** on PostgreSQL 17.
- This is the latest run after correcting the exchange fixture so its organization_id matches the approved seller membership.
- All workflow steps passed: isolated schema fixture, candidate SQL application, functional PostgreSQL assertions, and the two-session reservation race.
- The previous run [49122556824](https://github.com/hxcvii/salesapp/actions/runs/49122556824) exposed the fixture mismatch as a `Not authorized` failure in the organization exchange case. The fixture data was corrected; no candidate authorization rule was weakened.
- Scope remains a minimal PostgreSQL fixture. This does not establish parity with the live Supabase catalog, RLS/Auth runtime, push pathway, or browser v103 E2E.
- Supabase development branch creation is currently blocked by the project's plan requirement (Pro or higher). No branch or charge was created. Production remains unchanged.
- Release status: **HOLD** pending actual isolated Supabase staging, v103 browser checks, ACL/RLS/trigger parity, and independent migration review.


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

## Superseding integration evidence — 2026-12-14 (PR head 2df93369e7fdcd328df2b67a7e12a008776d7c88)

The following CI runs completed successfully on the exact PR head above:

- Supabase local Auth + v103 integration: [49221260767](https://github.com/hxcvii/salesapp/actions/runs/49221260767) — **success**.
- Cloudflare static asset build validation: [49221260599](https://github.com/hxcvii/salesapp/actions/runs/49221260599) — **success**.

The Supabase local integration run completed every step:
- Started an isolated local Supabase Auth/PostgREST/PostgreSQL stack and created a CI-only synthetic Auth user.
- Applied the return/exchange candidate, return-context preview candidate, sale-item mutation guard, and seller/manager edit patch to the local stack only.
- Verified authenticated JWT, RPC, RLS SELECT, and denial of direct return writes through PostgREST.
- Passed all 10 independent-session concurrency scenarios, including the actual seller/manager edit RPC races.
- Installed Chromium and passed the active public/index.html v103 browser smoke test:
  - actual login through local GoTrue;
  - app home visible;
  - RPC and RLS SELECT routed only to local PostgREST;
  - return modal opened and cumulative preview asserted at 34 for the split-return fixture;
  - allocator split orders produced 33+67 and 67+33;
  - cumulative persisted refund checked as 33+34=67;
  - no uncaught browser JavaScript exceptions.
- Stopped the local Supabase stack successfully.

The Cloudflare validation confirms the static asset build only; it is not a deployment.

### Remaining release blockers — still HOLD

1. No isolated staging project matching the live Production schema has been provisioned. The local Supabase integration uses a synthetic fixture and does not prove complete production catalog parity.
2. The live pg_net path was inspected read-only: Production has pg_net 0.20.4; app_private.push_send() calls net.http_post, and the installed function inserts into net.http_request_queue before calling net.wake(). A rollback/commit side-effect test against an isolated staging endpoint is still required; no live notification test was performed.
3. Before/after catalog snapshots and a complete schema-faithful dry run remain required.
4. The candidate SQL remains review-only. No Production SQL, merge, or deployment has occurred. PR2 remains open and Draft.

A green local integration run is strong evidence for the tested candidate and active v103 path, but it does not waive the staging, notification side-effect, historical-data review, or independent migration review gates.

## Latest CI verification — PR head 68531b8 (2026-12-14)

The following three workflows completed successfully for the current PR head `68531b880a9060a26fbdeec62e004a8952180de3`:

- Disposable PostgreSQL candidate smoke test: [49250099449](https://github.com/hxcvii/salesapp/actions/runs/49250099449) — **success**.
- Supabase local Auth and v103 integration: [49250107110](https://github.com/hxcvii/salesapp/actions/runs/49250107110) — **success**.
- Cloudflare static asset build validation: [49250107032](https://github.com/hxcvii/salesapp/actions/runs/49250107032) — **success**.

These are CI results only. The Cloudflare run is a static asset dry-run, not a hosted Worker deployment. Local Supabase CI is not a schema-faithful staging project. Production remains unchanged; PR2 remains Draft/HOLD pending isolated staging, historical per-return audit, independent migration review, and rollback/recovery rehearsal.
