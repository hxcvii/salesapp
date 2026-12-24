# Offline Sale Queue: Idempotency and Recovery Plan

Status: design specification only. No production code, database migration, or deployment is changed by this document.

## 1. Why this is a release blocker

The active client is `public/index.html` (APP_VER 103). The modular source tree is behind (APP_VER 70), so this plan must not be implemented by rebuilding or replacing the active client from the current `src/` tree.

The active v103 queue uses localStorage key `sale_queue_v1`. Its current behavior was inspected directly:

- `qAdd(row, items, cust)` finds an existing queue row by sale ID and merges the new row into it, replacing its items and customer payload.
- `flushQueue()` sends each row through `save_sale` with a 20-second client timeout.
- A timeout from `Promise.race` does not cancel the Postgres request already sent.
- When an RPC returns an error, `onServer(id)` checks only whether a row with that ID exists in `sales`. It does not compare the stored sale, items, customer, operation, or request identity with the queued payload.
- `rjClean()` also removes rejected-queue entries when it finds only the sale ID on the server.

This creates a false-success path: a previous request may have committed while its response was lost; a later retry can fail for a reason unrelated to whether the current payload was persisted; checking only the ID can then acknowledge stale server data and remove a newer local payload. The current `save_sale` RPC is also an upsert-like operation: it updates an existing sale and replaces its sale_items. Its behavior under organization RLS differs from personal-owner permissions, so it must not be treated as a universal create/edit endpoint.

## 2. Non-negotiable safety rules

1. A sale ID existing on the server is not proof that a particular queued operation succeeded.
2. A request that has been sent must be immutable. Do not mutate its payload while it is in flight or eligible for retry.
3. Network errors, timeouts, 5xx responses, expired sessions, and unknown outcomes must preserve the local operation.
4. Never infer that a legacy queue item is a create or an edit if its operation cannot be established safely.
5. Do not silently delete a queue item or rejected item based only on sale ID.
6. Do not broaden RLS or weaken ownership checks to make the current RPC pass.
7. Do not execute migrations against production until disposable-staging tests pass and explicit production approval is obtained.
8. Keep the active v103 client and production database unchanged during this work.

## 3. Target client operation model

Each queued operation should have its own immutable envelope:

- `operation_id`: client-generated UUID, unique per logical operation.
- `sale_id`: sale UUID.
- `operation`: explicit `create`, `edit_personal`, or a separately authorized organization-edit operation.
- `owner_user_id`: authenticated user at enqueue time; never use a queue row under a different logged-in user.
- `payload_version`: version of the serialized request contract.
- `payload_hash`: deterministic hash of the canonical payload.
- `payload`: immutable snapshot of sale, items, and customer data.
- `created_at`, `attempt_count`, and last-known delivery state.

Suggested delivery states: `pending`, `sending`, `confirmed`, `needs_auth`, `retryable_error`, and `needs_review`.

A pending create may be locally edited only before its first network dispatch. Once dispatch begins, freeze that envelope. Any later user edit becomes a distinct dependent operation, never a mutation of the in-flight request. Do not coalesce two different operation IDs merely because their sale IDs match.

## 4. Server contract

### A. Create operation

Introduce a create-only RPC (name to be finalized after schema review) with a transactional idempotency receipt.

Required behavior:

- Authenticate the caller and validate personal/org scope before customer writes or other side effects.
- Validate ownership, organization membership, item values, currency, totals, and related customer scope.
- Insert the sale and its items exactly once.
- Store an idempotency receipt in the same transaction, uniquely scoped to the caller/scope and operation ID.
- Same operation ID + same canonical payload hash: return the original success receipt without repeating side effects.
- Same operation ID + different payload hash: reject with a stable conflict response and leave data unchanged.
- Concurrent duplicate requests: one transaction wins; the other returns the same receipt after the unique conflict is resolved.
- A collision with another user's or scope's sale must not reveal that record's existence or details.

### B. Personal edit operation

Use a distinct owner-authorized edit RPC, with row locking and optimistic concurrency (for example, an expected revision or expected `updated_at` value).

Required behavior:

- Verify personal workspace ownership and sale status.
- Lock the sale row and recheck all authorization and period rules inside the transaction.
- Validate returns/exchanges and item totals under the same lock.
- Reject stale revisions rather than overwriting a newer edit.
- Record an idempotency receipt for the edit operation.

### C. Organization edits

Keep organization seller/manager edit paths separate and explicitly authorized. Do not route organization edits through the personal edit RPC or rely on broad UPDATE/DELETE RLS policies as a shortcut.

### D. Receipt lookup

Provide a scoped receipt lookup for the authenticated caller. It must return a definitive result only for the exact operation ID and payload hash. A sale row lookup by sale ID is not a substitute.

## 5. Legacy queue migration and recovery

For existing `sale_queue_v1` entries:

- Preserve the original entry and user association.
- Do not automatically label every row as `create`.
- If a matching authoritative receipt exists for the exact payload, mark it confirmed.
- If the server sale and all relevant persisted fields/items can be proven equal to the queued payload, present a safe reconciliation result; do not rely on ID alone.
- If the sale exists but payload equality or operation intent cannot be proven, mark `needs_review` and retain the local payload for export/recovery.
- If no sale exists, preserve the payload and route it through a reviewed legacy compatibility path; do not silently discard it.
- Rejected entries must not be auto-cleared solely because a sale with the same ID exists.

## 6. Required staging tests

Run against a disposable Supabase project with at least two users, one personal workspace each, and one shared organization with distinct seller/manager roles.

1. Personal create succeeds and produces one sale, its items, and one receipt.
2. Organization create succeeds only for an approved member.
3. Same operation ID + same payload retry returns the same receipt and causes no duplicate side effects.
4. Two concurrent identical create requests produce one sale and one logical receipt.
5. Same operation ID + changed payload is rejected; persisted data is unchanged.
6. A foreign user's sale ID does not disclose ownership or details.
7. New, existing, and foreign-scope customer references are validated before writes.
8. Personal edit succeeds for the owner and rejects non-owners.
9. Edit with requested, approved, completed, and rejected return states follows the documented policy.
10. Concurrent edit and return request serialize safely.
11. Closed-period edit is rejected without partial writes.
12. Offline create synchronizes after reconnection.
13. Edit while create is in flight becomes a dependent operation and is not lost.
14. Server commits but response is dropped; retry returns the exact original receipt.
15. User logs out and another user logs in; the first user's queue is neither sent nor exposed.
16. Legacy queue rows with missing operation metadata are preserved and reconciled safely.
17. Invalid/empty items, negative values, invalid quantities, and currency mismatches are rejected.
18. Network, timeout, 5xx, auth, and unknown errors never silently remove queued data.
19. A sale existing with a different payload never produces a false-success acknowledgement.
20. A receipt lookup with a wrong payload hash never confirms the operation.
21. Organization seller and manager edit paths obey their separate permissions.
22. Replaying a confirmed operation after client restart remains idempotent.

All tests must assert both returned results and final database state, including receipt count, sale count, item rows, and customer side effects.

## 7. Rollout sequence

1. Finish schema and policy review in a disposable staging project.
2. Implement new RPCs and receipt table in staging only.
3. Run the full test suite above, including concurrency and lost-response simulations.
4. Implement a new client queue format behind a versioned compatibility layer. Do not rebuild from the stale `src/` tree.
5. Verify the new client against staging and test recovery of copied legacy queue fixtures.
6. Obtain explicit approval for production migration and a backup/rollback plan.
7. Apply the additive database migration, then release the compatible client in a controlled rollout.
8. Monitor pending queue age, retry counts, conflicts, and needs-review cases.
9. Only after old clients are retired and compatibility is proven, consider restricting the legacy `save_sale` behavior.

## 8. Explicitly out of scope

- No production migration or SQL execution.
- No changes to `public/index.html`, `src/`, Build configuration, or deployment.
- No change to existing RLS policies.
- No automatic cleanup of legacy queue data.
- No PR merge.

## 9. Acceptance criteria

This work is not complete until the staging suite passes, no queue item can be acknowledged by sale ID alone, retries are idempotent for the exact operation payload, and a user can recover every ambiguous legacy item without losing its local snapshot.


## 10. Additional v103 code-level findings (confirmed by direct inspection)

The following details were confirmed in the active `public/index.html`, not inferred from the stale `src/` tree:

- `isPermanent(e, id)` treats SQLSTATE classes `22`, `23`, `42`, and `P0` as permanent, but also increments the in-memory `TRY59[id]` counter and returns permanent after eight otherwise-unclassified errors. The queue then moves the item to `sale_rejected_v1` and removes the sent queue snapshot. This conflicts with the safety rule that unknown outcomes must remain recoverable. An unknown error is not proof that the server rejected the write.
- `flushQueue()` calls `rjClean()` without awaiting it, then starts processing `sale_queue_v1`. Reconciliation of rejected entries can therefore run concurrently with queue delivery.
- `rjClean()` sets the page-global `RJCLEAN = true` before it checks whether there are any rejected rows. The flag is never reset. The function therefore runs at most once per page lifetime; this may be intentional throttling, but it is not a retryable cleanup state machine.
- `rjClean()` removes a rejected entry when `onServer(sale_id)` returns true. Since `onServer` checks only `sales.id`, a matching ID can clear a rejected snapshot even when its payload or operation differs.
- In `flushQueue()`, a permanent RPC error is followed by `onServer(sale_id)`; if the ID exists, the code increments the sent count and later removes the queue item using its timestamp. This can acknowledge an unrelated or stale server version.
- `rjShow()` describes rejected rows as not having reached the server, but the eight-attempt unknown-error fallback means some entries may have an unknown server outcome rather than a confirmed rejection. The UI wording is therefore too certain.

### Immediate containment requirements (before full idempotency implementation)

1. Remove the eight-attempt promotion of unknown errors to permanent. Unknown outcomes must remain queued or move to a non-destructive `needs_review` state with the full immutable payload retained.
2. Do not call `onServer(sale_id)` as an acknowledgement or cleanup criterion. Keep the queue/rejected snapshot until an exact operation receipt or exact payload reconciliation proves success.
3. Serialize rejected-item reconciliation with queue flushing; do not run both concurrently.
4. Ensure rejected-item cleanup is repeatable and per-user, and never removes data based on ID existence alone.
5. Change rejected-item wording to distinguish confirmed rejection from unknown delivery outcome.
6. Add regression tests for: eight repeated unknown errors; a committed old payload plus a different queued payload with the same sale ID; rejected entry plus same-ID/different-payload server row; concurrent `rjClean` and `flushQueue`; and repeated page-lifetime cleanup calls.

These are containment requirements, not a patch authorization. Do not edit the active v103 file until the revised flow is implemented and tested in an isolated branch.


## 11. Read-only database contract review (live project; no writes performed)

A fresh read-only inspection of Supabase project `hdblioqfcudgkgdfwnlh` confirmed:

- `public.save_sale(jsonb,jsonb,jsonb)` is SECURITY INVOKER (not SECURITY DEFINER), owned by `postgres`, with EXECUTE granted to `authenticated` and `service_role`.
- The function performs a customer upsert before it attempts the sale insert/update. Any replacement RPC must validate caller identity, workspace scope, and customer scope before side effects.
- If the sale ID already exists, `save_sale` attempts to update the existing completed sale, then deletes and reinserts its `sale_items`. It is therefore not a create-only idempotent endpoint.
- The inspected public sale-edit functions are SECURITY DEFINER and have EXECUTE granted to `authenticated` and `service_role`; they use their own explicit authorization checks. New queue work must not bypass or merge those distinct organization authorization paths.
- The inspected primary/unique constraints on `sales`, `sale_items`, and `customers` are their respective ID primary keys. No operation-receipt or idempotency table was found in the inspected `public` / `app_private` schemas; similarly named existing tables (`guard_requests`, `sale_fix_requests`) serve different workflows.
- No DDL, DML, migration, policy change, or production RPC invocation was performed during this review.

### Consequence for implementation

The receipt design must be additive and transactional, with a unique key for the logical operation and a canonical payload hash. It cannot safely reuse `sales.id` as the idempotency key because one sale can have multiple legitimate operations (create followed by edit). It must also avoid customer upsert side effects until caller/scope validation has succeeded.


## 12. Isolated queue-core prototype (not integrated)

An isolated, platform-neutral prototype and Node built-in test suite were added:

- `experimental/offline-queue/queue-core.mjs`
- `tests/queue-core.test.mjs`

The prototype covers canonical payload serialization, immutable payload snapshots, SHA-256 payload hashing, operation-scoped receipts, exact receipt acknowledgement, recoverable classification for timeout/5xx/auth/unknown outcomes, conservative legacy reconciliation, and restricted coalescing of the same unsent create operation.

Local validation with Node's built-in test runner reported **9 passing tests, 0 failures**.

Important limitations:
- This prototype is not imported by or connected to `public/index.html` v103.
- These unit tests validate the isolated policy primitives only; they do not prove browser queue integration, Supabase transactionality, RLS behavior, multi-tab locking, or end-to-end offline recovery.
- No workflow was added to CI yet. A CI job should be introduced only after confirming the repository's existing workflow conventions and test environment.
- Do not treat this prototype as a release fix. Integration remains blocked on a separate review, browser-level tests, and disposable Supabase staging tests.


## 13. Queue state-machine prototype

The isolated core now also includes deterministic transitions for `pending`, `sending`, `retryable_error`, `needs_auth`, `needs_review`, and `confirmed` states. Dispatch from an already-sending state is rejected; retries increment the attempt counter; auth restoration returns an operation to pending but does not dispatch it; only an exact committed receipt releases it from retention.

The expanded local Node test suite reports **14 passing tests, 0 failures**.

This remains a pure state-machine prototype. It does not yet provide durable localStorage/IndexedDB persistence, cross-tab or cross-device locking, queue scheduling, browser integration, or a server transaction. Those are explicit next engineering tasks, not assumed capabilities.


## 14. CI wiring

Added `.github/workflows/offline-queue-tests.yml` to run the isolated Node test suite on pull requests and pushes to `main` when the queue prototype, tests, or workflow change. It uses Node.js 22 and `node --test tests/*.test.mjs`.

The workflow is intended to make the prototype's unit-test result reproducible in GitHub Actions. A green run still proves only the isolated unit suite; it is not evidence of v103 integration or Supabase staging correctness.


## 15. Authenticated-owner queue isolation

Added `selectDispatchableForOwner(operations, authenticatedUserId)` and a regression test. It selects only `pending` / `retryable_error` operations belonging to the currently authenticated user; missing identity selects nothing. The local suite now contains **15 tests**.

This is a selection primitive only. The eventual browser adapter must still verify identity at enqueue, immediately before dispatch, after auth changes, and during logout/account switching. A client-side filter alone is not an authorization boundary; server-side ownership checks remain mandatory.


## 16. First GitHub Actions validation

The branch-specific push workflow completed successfully on commit `f4d3055af00a6022b02003910efe5caa90c9c53c`:

- Run: https://github.com/hxcvii/salesapp/actions/runs/49070597730
- Job: `Offline queue unit tests`
- Result: **15 passed, 0 failed**.

The runner emitted a maintenance warning that `actions/checkout@v4` and `actions/setup-node@v4` are running on a deprecated Node 20 action runtime (forced to Node 24 by the runner). This did not fail the job, but the workflow action versions should be refreshed before relying on this CI long-term.

This green run validates only the isolated unit suite. It does not validate v103, browser persistence, cross-tab coordination, Supabase RPCs, or production data safety.


## 17. CI runtime maintenance verification

Updated the workflow actions to `actions/checkout@v5` and `actions/setup-node@v5`. The follow-up GitHub Actions run completed successfully:

- Run: https://github.com/hxcvii/salesapp/actions/runs/49070697492
- Result: **15 passed, 0 failed**.
- The previous deprecated Node 20 action-runtime warning was absent from the job log.

## 11. Follow-up containment work and additional recovery risks

A separate draft-only PR #5 (branch fix/offline-queue-v103-containment) applies a narrow containment patch to a branch copy of the active v103 HTML. It does not modify production or the database.

Verified branch changes:
- Unknown RPC outcomes are no longer promoted to permanent rejection based on retry count.
- Permanent classification is limited to SQLSTATE classes 22/23/42 and P0001.
- Sale-ID-only acknowledgement is removed.
- Rejected-queue automatic cleanup is disabled until exact operation receipts exist.
- Queue flush captures the starting authenticated user and stops after an account switch.
- Queue coalescing and flush deletion are scoped to the queue owner's user ID.

Latest verified CI run for PR #5: 13 tests passed, 0 failed (Node.js 22). This is unit/static validation of extracted client functions, not a browser or Supabase integration test.

### Legacy rows without an owner

The v103 localStorage queue may contain legacy rows without a u owner field. The containment code does not infer an owner for these rows, and the flush path skips them. They remain in localStorage, but the current normal queue badge is scoped to the signed-in user's ID and may not surface these ownerless rows. A future queue recovery UI must count and expose these rows as needs_review without assigning, transmitting, or deleting them automatically.

### Same-owner in-flight mutation remains unresolved

The containment patch prevents cross-account coalescing, but qAdd still merges same-owner rows by sale ID. It does not track a durable sending state or freeze an immutable request snapshot. A same-user edit while an earlier request is in flight can therefore still replace the queued payload. This remains a release blocker and must be solved by the versioned operation-envelope queue, not by adding more heuristics to sale_id.

### Multi-tab storage race

The current queue uses synchronous localStorage read/modify/write (qGet/qSet) with no cross-tab transaction or durable lease. Two tabs can race and overwrite each other's queue updates. A replacement queue should use IndexedDB transactions and a per-operation lease/claim protocol; localStorage should not be treated as a transactional queue.

### Next implementation gates

1. Build a disposable staging schema and two-user test fixture; do not connect it to production.
2. Implement an additive receipt table with a unique scoped operation key and canonical payload hash.
3. Implement separate create and edit RPC contracts; keep organization edit RPCs separately authorized.
4. Implement an IndexedDB operation store with immutable dispatched envelopes, per-user partitioning, explicit needs_review, and cross-tab claims.
5. Add browser tests for auth switching, multiple tabs, offline/reconnect, lost responses, and edits during in-flight creates.
6. Run the full staging matrix before any production migration request.

No production SQL, RLS policy, RPC, live data, merge, or deployment was changed as part of this follow-up.

## 12. Active v103 save-path clarification (direct source trace)

A full trace of the active save-form handler confirms the primary path:

1. The form builds a sale row and item snapshot.
2. It calls qAdd(row, items, cust) directly, even while online.
3. It updates the local in-memory list and reports a local success message.
4. It calls flushQueue() after the local save.
5. For a new sale only, HOLD[id] delays queue delivery for approximately 10.5 seconds to support the undo action; edits do not receive that hold and can flush immediately.
6. flushQueue() sends the queued snapshot through save_sale.

The helper saveSaleRemote() is present but the inspected main save-form path does not call it. The queue is therefore not merely an offline fallback: it is the write-ahead local path for normal online saves too.

This has two important implications:

- A successful UI message immediately after qAdd means locally queued, not yet durably confirmed by the server. UI wording and delivery status should distinguish local acceptance from server confirmation.
- The same-owner coalescing issue is relevant to ordinary online edits as well as offline retries. Because the form enqueues first and then triggers flush, a later edit can merge into the same sale-ID row while a prior request is being delivered or waiting behind HOLD.

Undo interaction also needs explicit operation semantics. If the create has already been dispatched, removing the local queue row is not equivalent to cancelling the server request; undo must become a separately authorized compensating action with its own operation ID and receipt. The current time-based HOLD reduces the chance of dispatch during the undo window but cannot provide a transactional cancellation guarantee across tabs or delayed scheduling.

### Required client contract update

The future operation store must distinguish at least:
- local draft accepted but never dispatched;
- immutable create operation dispatched / delivery unknown;
- create confirmed by exact receipt;
- dependent edit operation waiting on create;
- undo requested before dispatch (safe local cancellation);
- undo requested after dispatch (compensating server operation, not local queue deletion).

The UI must not display an unconditional server-success message merely because qAdd succeeded. No code or production behavior was changed by this source trace.

## 13. Receipt table and transactional create algorithm (design proposal only)

This is a candidate design to validate against a disposable staging schema. It is not executable migration SQL and must not be applied to production as-is.

### Receipt identity

Use a private table such as app_private.sale_operation_receipts with:
- operation_id uuid NOT NULL;
- actor_user_id uuid NOT NULL;
- operation_kind text NOT NULL;
- scope_type text NOT NULL;
- scope_id uuid NOT NULL;
- sale_id uuid NOT NULL;
- payload_hash bytea NOT NULL (SHA-256);
- result jsonb NOT NULL;
- created_at timestamptz NOT NULL DEFAULT now().

Candidate uniqueness: UNIQUE (actor_user_id, operation_id). Do not use sale_id as the idempotency key: one sale can have multiple legitimate operations. Do not expose this table directly to anon/authenticated clients; use narrowly scoped RPCs with fixed search_path and explicit auth/scope checks. Enable RLS and revoke direct table privileges as part of the staging migration review.

### Hash construction

Compute the hash on the server from a JSONB envelope containing operation kind, authenticated actor, workspace/organization scope, sale payload, ordered item array, and customer payload. Hash the canonical JSONB representation using pgcrypto SHA-256. Computing it on the server avoids trusting a client-supplied hash or relying on different client JSON serializers.

### Transaction algorithm for create

1. Require auth.uid() and validate the caller's personal workspace or approved organization membership, branch scope, and customer scope before any customer or sale side effect.
2. Compute the canonical payload hash from the validated request.
3. Attempt to reserve (actor_user_id, operation_id) in the receipt table inside the same transaction as the sale write.
4. If the unique key already exists, lock/read the existing receipt. If operation kind, scope, sale ID, and hash all match, return its stored result without repeating any writes. If any differ, return a stable conflict without exposing another scope's data.
5. For a newly reserved operation, insert the sale with create-only semantics. Never update an existing sale from this RPC. A sale-ID primary-key collision under a different operation is a generic conflict.
6. Insert validated sale_items and any permitted customer change.
7. Update the receipt with the definitive result and commit. Because receipt and sale data share one transaction, a failed write cannot leave a success receipt and a committed sale cannot exist without its receipt.

A concurrent retry with the same operation key waits on the unique constraint. After the first transaction commits, the retry reads the completed receipt and returns the same result. If the first transaction rolls back, the retry can reserve and execute the operation.

### Edit operations

Use a separate operation kind and RPC per permission boundary. Personal edit must lock the sale row, verify personal ownership, validate period/return constraints, compare an expected revision, and update the receipt in the same transaction. Organization seller and manager edits must continue through their own separately authorized contracts. A receipt replay must return the original result, not re-run the edit.

### Open design checks before SQL implementation

- Confirm exact actor/scope columns and how personal workspace IDs are represented in the live schema.
- Confirm whether sale revision is an explicit column or whether a new revision counter is needed.
- Define whether customer creation/update is part of the sale operation or a separate operation; if included, hash and validate it before writes.
- Define receipt retention and export/recovery policy without exposing customer PII unnecessarily.
- Confirm the chosen SECURITY INVOKER/DEFINER model and grants against RLS. If SECURITY DEFINER is necessary, use a locked-down owner, fixed search_path, explicit auth.uid() checks, and narrowly revoked execute privileges.
- Validate all unique-conflict and rollback behavior using two concurrent sessions in disposable staging.

No schema, RPC, RLS policy, or production data was changed by this proposal.

## 14. Experimental queue-core review

The PR already contains an isolated JavaScript queue-contract prototype under experimental/offline-queue/queue-core.mjs with Node tests. It is not imported by the active v103 app and does not provide durable storage, IndexedDB transactions, cross-tab leases, or server RPC integration.

Two contract defects were found and patched in that prototype:
- Exact receipt validation now also requires matching sale ID and operation kind, in addition to operation ID, owner, payload hash, and committed status.
- HTTP 403 is no longer classified as an authentication-refresh condition. A forbidden/permission response is ambiguous or authorization-related and must not trigger blind retry as though a 401 expired session had occurred.

The corresponding regression assertions were added to tests/queue-core.test.mjs. The latest commit is ec51d3b5bfbe3bc99edfc43fdef96acdf3fe84b5. No workflow run was returned for this latest commit at the time of review, so these new assertions are not yet reported as CI-passed. Do not count them as tested until a matching workflow run completes successfully.

Further integration requirements:
- The JavaScript payload hash is a local snapshot/integrity aid only. The server must independently compute and persist the authoritative hash from the validated request. Do not assume JavaScript canonical JSON and PostgreSQL JSONB text are byte-identical.
- The receipt response contract must include operation ID, owner, sale ID, operation kind, authoritative payload hash, and committed status.
- confirmed_rejection must retain the operation and require an explicit user-facing recovery decision; it must never be treated as a successful receipt.
- Persistence must enforce atomic state transitions and cross-tab claiming; these pure functions alone cannot prevent races.

No production client, SQL, database, or deployment was changed.

## 15. Per-sale scheduling contract prototype

The experimental queue core now supports dependency-aware dispatch selection:
- An edit carrying dependsOnOperationId is not dispatchable until that exact operation ID is present in the confirmed-receipt set.
- A later operation for the same sale cannot pass an earlier pending operation.
- Operations for different sales can continue independently.
- Operations owned by another authenticated user remain excluded.

Two new test cases were added for create-before-edit dependencies and per-sale ordering. The isolated test file now contains 17 test cases.

Important validation limitation: no workflow run was returned for the latest experimental branch commits. The workflow file exists only on the draft feature branch; GitHub pull_request workflows are evaluated from the base branch, and main does not yet contain this workflow. Therefore these 17 cases are authored but not CI-verified. Do not treat them as passing. Before relying on them, run the command in a disposable checkout with Node.js 22: node --test tests/queue-core.test.mjs, or merge the workflow file only after review and approval.

This is still a pure scheduling contract. It does not yet implement IndexedDB atomic claims, crash recovery, leases, or durable multi-tab coordination. No active app integration or production change was made.


## 16. Experimental IndexedDB persistence adapter (not integrated)

Added experimental/ offline-queue/queue-store.mjs with:
- Versioned IndexedDB database and operation store.
- Insert-only persistence keyed by operation ID; duplicate IDs cannot silently overwrite a different payload.
- Atomic read/claim/write in a single readwrite transaction, intended to serialize competing tabs for this object store.
- Lease expiry quarantine to needs_review, never blind retry after a crash because server delivery may already have committed.
- Exact receipt-only confirmation; mismatched receipts are retained for review.

Safety boundaries and open work:
- This adapter is experimental and has not been browser-tested or integrated into v103.
- IndexedDB transaction lifetime and browser-specific behavior still require real Chromium/Firefox tests; do not await unrelated asynchronous work while a transaction is open.
- No lease heartbeat/renewal, tab lifecycle handling, database migration strategy, quota handling, or multi-device coordination exists yet.
- Atomic claim prevents two tabs from claiming the same row through this database transaction, but does not itself provide server-side idempotency.
- Expired sending operations are quarantined, not retried. A server receipt lookup/reconciliation endpoint is needed before safe recovery.
- Add browser tests for two simultaneous tabs, process termination after dispatch, transaction abort, blocked upgrade, quota errors, and account switching before integration.

No production data or app files were changed.

## 17. Real-browser validation and lease renewal addendum

This addendum supersedes the earlier open-work note in Section 16 that lease renewal and real-browser checks were still outstanding. It records validation on the isolated experimental branch only.

### Browser validation

- PR #7 added real Chromium coverage for two-tab claim competition, owner isolation, persistence after tab close, and quarantine of an expired sending claim.
- PR #8 extended the same scenarios to Firefox.
- PR #8 GitHub Actions run 49078376173 completed successfully.
- PR #9 added lease-renewal checks to both Chromium and Firefox, as well as unit tests.
- PR #9 GitHub Actions runs 49084294394 and 49084300081 both completed successfully. In both runs, dependency installation, browser installation, Node/IndexedDB tests, and real Chromium/Firefox tests completed with success.

### Lease renewal contract

The experimental adapter now exports `renewLease(db, operationId, authenticatedUserId, leaseId, options)`. It performs a read and conditional write in one IndexedDB readwrite transaction. Renewal is accepted only when:
- the operation exists and remains in `sending`;
- the authenticated user matches `ownerUserId`;
- the supplied lease token exactly matches the current `leaseId`;
- the lease is still live at the supplied `now` value.

Renewal is rejected for missing rows, wrong owners, stale tokens, expired leases, and quarantined operations. The new expiry is `Math.max(existing leaseUntil, now + leaseMs)`, so renewal cannot shorten an existing lease. The function does not revive an expired claim; expired delivery remains ambiguous and must be reconciled with a server receipt before any retry.

### Remaining limitations

- These are browser-engine tests for the experimental IndexedDB adapter, not end-to-end sale delivery tests.
- Chromium and Firefox are covered; Safari/WebKit is not yet covered.
- Browser tab closure is tested; abrupt browser-process termination and device power loss are not proven by this suite.
- Lease renewal does not coordinate across devices and does not replace server-side idempotency.
- No receipt table, RPC, migration, RLS policy, active v103 client integration, merge, or deployment was performed.
- All Supabase receipt behavior remains blocked on a disposable staging project and explicit review.

The two successful PR #9 CI runs do not authorize production rollout. The active client remains `public/index.html` APP_VER 103 and must not be rebuilt from the stale `src/` tree.

## 18. Fresh read-only Supabase schema verification

A fresh inspection was performed against project `hdblioqfcudgkgdfwnlh` while it reported `ACTIVE_HEALTHY`. The following queries were read-only. No migration, DDL, DML, RPC invocation, or policy change was performed.

### Confirmed scope model

- Personal sales are represented by `workspace_type='personal'`, with non-null `seller_user_id` and `seller_workspace_id`, and null organization/membership/branch IDs.
- Organization sales are represented by `workspace_type='organization'`, with non-null `organization_id` and `membership_id`, and null personal owner/workspace IDs.
- The sales table has composite foreign keys tying personal workspace/user and organization membership/organization pairs together.
- Customers have a matching personal-vs-organization scope check and corresponding composite foreign keys. A sale's `customer_id` FK alone does not prove that the customer belongs to the same sale scope; the RPC must explicitly compare customer scope to the validated sale scope before any customer write or association.
- The sale table has an integer `invoice_rev` column with default 0, but its semantics are now confirmed to be invoice revision, not general sale revision: `edit_org_sale_manager_v2` increments it only when an invoice has already been issued, `issue_invoice` returns it as the invoice revision, and `org_sales_list` exposes it as invoice revision. It is therefore unsuitable as a universal optimistic concurrency token. Queue edit concurrency needs a separate sale revision contract.
- A targeted catalog query found no table with a name matching receipt, operation, or idempotency in `public` or `app_private`.

### Confirmed legacy RPC behavior

The current `public.save_sale(p_sale jsonb, p_items jsonb, p_customer jsonb)` definition was read directly. It:
1. Requires an authenticated user.
2. Upserts `p_customer` before the sale write and before validating that customer scope matches the intended sale scope.
3. Updates an existing completed sale by ID, or inserts when that ID is absent.
4. Deletes every existing `sale_items` row for the sale ID and reinserts the supplied items.
5. Returns only the sale UUID, not an operation-scoped receipt.

Consequently, this RPC is not safe as the target idempotent create contract and its UUID return cannot prove that the exact queued operation committed. The new create RPC must be create-only and receipt-backed; edits must use their separate permission-aware paths and revision checks.

### Implementation gates refined by this inspection

1. Validate actor, explicit workspace type, seller workspace or approved membership, branch, and customer scope before any side effect.
2. Keep personal and organization authorization paths distinct; do not infer scope from nullable fields or client claims alone.
3. Treat the current `invoice_rev` as semantically unresolved for optimistic locking until its writers and triggers are audited.
4. Define receipt uniqueness by authenticated actor plus operation ID, and compare operation kind, scope, sale ID, and server-computed payload hash on replay.
5. Keep receipt storage private and expose only narrowly scoped authenticated RPC behavior; no direct client table access.
6. Prove concurrent duplicate behavior, rollback behavior, customer-side-effect behavior, and lost-response replay in a disposable staging database before any production proposal.

This section is schema reconnaissance, not an executable migration or authorization to change production.

## 19. Fresh RLS policy review for sale queue RPC design

A read-only query of `pg_policies` on `sales`, `sale_items`, and `customers` confirms the current permission split:

- `sales` INSERT has separate personal-owner and approved-organization-membership policies.
- `sales` UPDATE has a personal-owner policy and a narrow organization policy for voiding a recent completed sale. There is no general organization UPDATE policy for editing sale fields.
- `sale_items` DELETE is limited to the personal owner.
- `sale_items` INSERT allows the personal owner or the approved organization member associated with the parent sale.
- Customer INSERT/UPDATE policies separately validate personal ownership or an approved organization membership.
- Organization visibility policies for sales distinguish approved membership branch access from manager/accountant scope.

### Consequence

The current `save_sale` is SECURITY INVOKER. It can follow the existing INSERT policies for authorized personal or organization creates, but it is not a universal edit RPC: organization sale UPDATE and sale_items DELETE are not granted by the inspected RLS policies. Its customer upsert also occurs before the complete sale/customer scope relationship is validated by the function.

Do not solve these mismatches by broadening RLS. Keep create-only queue RPC behavior separate from personal edit and organization seller/manager edit RPCs. Each path must validate the exact caller, scope, branch, customer, and business rules before side effects, and must write its operation receipt in the same transaction.

This policy review was read-only. No policy, function, table, or production data was modified.
