# Create-sale operation receipt RPC — implementation specification

**Status:** design only; not executable SQL. This specification is a gate before any migration or frontend integration.
**Parent audit:** `docs/sale-operation-idempotency-audit.md` in PR #10.
**Target:** first migrate only the current queued *sale-create* path. Do not include edits, returns, exchanges, invoice issue, review, or void.

## 1. Why this is the first slice

The active v103 main form routes sale creation through `qAdd` and `flushQueue`, which currently calls `save_sale`. `save_sale` is a combined insert/update function, mutates customer data before all scope validation, and returns only a sale UUID. The queue currently cannot distinguish a committed exact payload from an old row that merely shares the same sale ID.

The first server contract must therefore be create-only and receipt-backed. Existing edit flows and other mutations remain online-only and on their current RPCs.

## 2. Proposed RPC contract (signature is provisional)

`public.create_sale_with_receipt(p_operation_id uuid, p_sale jsonb, p_items jsonb, p_customer jsonb default null) returns jsonb`

Server-derived values:
- `actor_user_id` must always come from `auth.uid()`; never trust a client-supplied actor.
- `payload_hash` must be computed server-side from a canonical envelope.
- Scope is derived and validated from the sale payload and live workspace/membership/branch records.

Proposed success result (shape illustrative, not final API):

```json
{
  "status": "committed",
  "operation_id": "<uuid>",
  "operation_kind": "sale_create",
  "actor_user_id": "<auth uid>",
  "sale_id": "<sale uuid>",
  "payload_hash": "<sha256 hex>",
  "committed_at": "<timestamptz>",
  "result_version": 1
}
```

The frontend must validate operation ID, sale ID, operation kind, actor, payload hash, and committed status before acknowledging the queue item. Sale-ID existence alone is never a receipt.

## 3. Receipt storage — logical schema

Proposed private table: `app_private.sale_operation_receipts`.

| Column | Type | Rule |
|---|---|---|
| actor_user_id | uuid | NOT NULL; server-derived from auth.uid() |
| operation_id | uuid | NOT NULL; stable across retries |
| operation_kind | text | NOT NULL; initially only `sale_create` |
| scope_type | text | NOT NULL; allow-listed personal/organization |
| scope_id | uuid | NOT NULL; validated workspace or organization |
| sale_id | uuid | NOT NULL; client-created sale UUID, create-only |
| payload_hash | bytea | NOT NULL; server SHA-256 |
| result | jsonb | NOT NULL; exact stable response |
| created_at | timestamptz | NOT NULL default now() |

Constraints and access:
- Primary/unique key on `(actor_user_id, operation_id)`.
- Optional unique guard on `(actor_user_id, operation_id, operation_kind)` is redundant if the primary key exists; do not use it as a substitute for payload mismatch detection.
- No direct SELECT/INSERT/UPDATE/DELETE grants to `anon` or `authenticated`; no client-facing RLS policy.
- Receipt lookup is only through the narrowly scoped RPC/reconciliation path.
- Retention/archival is a separate policy decision; never purge receipts while a client may still retry an operation.

## 4. Canonical hash contract

Hash the canonical JSONB envelope containing, at minimum:
- protocol/result version;
- operation kind;
- authenticated actor ID;
- validated scope type and scope ID;
- sale ID;
- normalized sale business fields used by the insert;
- normalized customer intent (including explicit null/no-customer semantics);
- ordered item array with all persisted monetary, quantity, type, and currency fields.

JSON object key order must not affect the hash. Array order must remain significant. Normalize omitted optional fields and explicit defaults consistently before hashing. Never hash volatile client metadata such as UI labels or retry counters.

Use PostgreSQL `pgcrypto` SHA-256 only after confirming the installed extension schema and qualified function name in the target database. Store raw 32-byte digest (`bytea`); return lowercase hex to the client.

## 5. Transaction algorithm

All steps execute inside one database transaction in one RPC invocation:

1. Reject unauthenticated calls.
2. Validate required UUIDs, JSON object/array shapes, item count/field types, numeric bounds, currency codes, and all existing sale constraints before writes.
3. Derive and validate exactly one supported scope:
   - personal: actor owns the referenced personal workspace; personal owner/workspace columns match; organization/membership/branch scope fields are null as required;
   - organization: actor has the required approved membership and permitted branch; organization/membership/branch references agree.
4. Validate the customer relationship before any customer write. A supplied customer must belong to the same personal or organization scope. A null customer must have explicit documented meaning. Never let a foreign-scope customer ID be attached.
5. Normalize payload and compute server hash.
6. Attempt to reserve `(actor_user_id, operation_id)` in the receipt table. A concurrent duplicate waits on the unique key.
7. If a receipt already exists: compare operation kind, sale ID, scope and hash. Exact match returns the stored result without any business writes. Any mismatch returns a stable conflict and requires user review.
8. For a newly reserved operation, ensure the sale ID does not already exist. This endpoint is INSERT-only; it must never fall through to UPDATE.
9. Create or resolve the customer only after all authorization/scope checks. Insert the sale and its ordered items.
10. Build the exact committed result, write it into the reserved receipt, then return it.
11. Any exception rolls back receipt reservation, customer changes, sale, and sale items together.

Do not catch and swallow exceptions in a way that commits a receipt without its business mutation. Do not return `committed` until the transaction has successfully completed.

## 6. Concurrency and replay behavior

| Situation | Required behavior |
|---|---|
| Same actor, same operation ID, same exact payload, sequential retry | Return stored result; no duplicate writes |
| Same actor, same operation ID, same exact payload, concurrent retry | Unique-key serialization; one mutation; both calls resolve to same result |
| Same actor, same operation ID, changed payload | Conflict; preserve original receipt and sale |
| Same actor, same operation ID, changed sale ID or scope | Conflict |
| Different actor reuses same operation ID | Separate actor namespace; still must pass own authorization and sale-ID uniqueness |
| Existing sale ID but no matching receipt | Reject as conflict/review; never infer exact success |
| Commit succeeds but network response is lost | Retry returns exact stored receipt |
| Failure at any point before commit | Entire transaction rolls back; retry may execute |

## 7. Security mode decision — must be resolved before SQL

Current `save_sale` is SECURITY INVOKER and existing RLS is intentionally narrow. The receipt table is private and has no direct client grants. This creates a deliberate design decision:

- Prefer keeping business-table authorization aligned with existing policies; do not broaden RLS.
- If a SECURITY DEFINER wrapper is required to write the private receipt, it must have a fixed minimal `search_path`, fully qualify every object, derive actor from `auth.uid()`, perform explicit personal/org/branch/customer checks, revoke PUBLIC/anon execute, and grant only authenticated.
- A definer wrapper must not become a generic edit or cross-tenant write path. Have an independent reviewer audit every branch and negative authorization test.
- Alternatively, split a narrow receipt helper from the business writer only if transaction atomicity and grants remain provable. Do not split receipt reservation and sale write across separate RPC calls.

No choice is made by this specification. Confirm the exact live grants, RLS policies, helper behavior, and function ownership in a disposable staging project before choosing INVOKER/DEFINER.

## 8. Frontend queue integration contract

Do not modify v103 until the server RPC is deployed and tested in disposable staging.

For each logical new sale:
- Generate one immutable operation UUID at the moment the user confirms the sale; persist it with the immutable sale/items/customer snapshot.
- Reuse the same operation UUID and exact snapshot on every retry. A changed sale is a new operation, not a mutation of a dispatched operation.
- Keep the current undo window only for operations proven not yet dispatched. Once dispatched/unknown, undo must be a separate compensating action after reconciliation; it cannot erase the operation.
- Capture authenticated user before dispatch; stop if account changes.
- Validate exact receipt fields before removing the operation from IndexedDB.
- If the server reports conflict, missing receipt, mismatched hash, or uncertain status, quarantine as `needs_review`; do not auto-delete or mark success.
- Legacy localStorage rows without owner or operation ID remain isolated for manual review; never infer owner or silently migrate them.

## 9. Required staging validation

Run against a disposable Supabase project with schema/data fixtures, not the live project:

1. Personal sale create with no customer and with same-scope customer.
2. Organization sale create for approved member and allowed branch.
3. Reject unapproved membership, foreign branch, foreign workspace, and foreign-scope customer.
4. Verify no customer row is created/changed on every rejected authorization case.
5. Exact sequential replay.
6. Two concurrent requests with same actor/op ID/payload.
7. Same op ID with altered item, amount, customer, scope, or sale ID.
8. Existing sale ID without matching receipt.
9. Inject failures after receipt reservation, after customer write, after sale insert, and during item insert; verify full rollback.
10. Commit then simulate dropped response; replay and verify exact result.
11. Account switch and stale-owner dispatch test at frontend boundary.
12. Verify no cross-user receipt reads and no direct table access.

Capture SQL test output, function definition, grants, RLS policy snapshots, and row-count assertions as evidence. Browser tests alone do not prove database authorization or atomicity.

## 10. Rollout and rollback gates

Phase A — spec review: approve signature, scope rules, canonical fields, receipt retention, security mode, and result schema.

Phase B — disposable staging: implement a migration only in an isolated project; execute the full test matrix; independently inspect the resulting function, grants, RLS, and constraints.

Phase C — production proposal: prepare a separate migration and rollback plan for explicit user approval. Do not execute automatically.

Phase D — frontend branch: integrate behind a feature flag or disabled-by-default switch. Do not alter the active v103 file directly.

Phase E — limited rollout: only after explicit approval, deploy the RPC first, verify it, then release frontend integration. Keep legacy `save_sale` for existing edit call sites until those paths are migrated separately.

Rollback must disable the new client path first. Do not drop receipt history while clients may have pending operations. Keep the existing RPC and v103 behavior available until reconciliation is complete.

## 11. Explicit non-goals

- No offline organization edit, return, exchange, invoice issue, review, or void in this first slice.
- No general sale revision implementation in this slice.
- Do not repurpose `invoice_rev` as a sale revision.
- No changes to RLS policies to make existing organization edit paths work.
- No production SQL, DDL, DML, RPC call, frontend edit, merge, or deployment in this work item.

## 12. Current repository workflow caveat

The main branch currently stores historical/manual SQL references under `sql/`; it has no `supabase/migrations` directory. Some SQL files are explicitly marked reference-only or already deployed. Before a future migration is authored, define one canonical migration ledger and a human-reviewed apply/rollback procedure. Do not assume a checked-in SQL file has been applied or is safe to rerun.

**Safety boundary:** this document is a proposal only. The active `public/index.html` v103 and live Supabase project remain unchanged.
## 13. v103 call-site correction — create and personal edit share the queue

A second direct trace of the active public/index.html (APP_VER 103, main branch) found a critical detail that narrows the integration plan:

- The save handler sets id = EDITING || crypto.randomUUID().
- New personal and organization sales build their full scope fields; a personal edit builds only { id, ...salePayload } and relies on qAdd to merge the old queued row.
- Both new sales and personal edits call the same qAdd(row, items, custObj).
- qAdd merges any existing row with the same sale ID and persists only timestamp, owner, row, items, customer, and tries; it does not persist an operation kind or immutable operation ID.
- flushQueue sends every row through the same upsert-style save_sale RPC.
- The current undo path removes a matching local queue row if present; otherwise it calls delete_sale. It does not prove that an in-flight request was cancelled.
- Organization edits have a separate direct RPC path (the v65/v69 edit handlers), and are not part of this shared personal queue path.

### Consequence — a create-only RPC cannot replace the shared queue blindly

The first integration must classify operations before they enter the queue:

1. New sale create: generate and persist a stable operation ID and immutable payload snapshot; dispatch only to create_sale_with_receipt.
2. Personal edit of an existing sale: do not send it to the create-only RPC. Until a separately designed idempotent edit contract exists, preserve the current online edit route only if its semantics are explicitly retained and tested; do not silently make offline personal edits look like creates.
3. Edit of a not-yet-dispatched local create: this is a mutation of the pending create snapshot only while the operation is provably undispatched. Once dispatched or outcome-unknown, it must become a new dependent operation or require reconciliation; never mutate the original operation payload under the same operation ID.
4. Legacy queue rows: existing rows have no operation kind or operation ID. Do not infer whether they are creates or edits from sale-ID existence, and do not auto-convert or auto-delete them. They need a separately tested compatibility/review policy.
5. Undo: safe local cancellation is permitted only when the operation is provably not dispatched. After dispatch/unknown outcome, undo is a compensating operation after receipt reconciliation, not local queue deletion.

### Required new tests before integration

- New personal create and new organization create each receive a stable operation ID and the correct scope.
- Personal edit of an existing sale never calls the create-only RPC.
- Editing a pending create before dispatch updates its immutable snapshot under a defined rule; after dispatch it cannot overwrite the original envelope.
- A queue entry with missing/unknown operation kind is quarantined or handled by an explicitly approved legacy policy.
- Undo-before-dispatch cancels locally; undo-after-dispatch cannot claim cancellation.
- A same-sale create and edit cannot overtake or be merged into one operation.

This correction supersedes any implication in sections 1 and 8 that the existing queue contains only create operations. The active v103 code and live database remain unchanged.
## 14. Live migration ledger and zero-budget staging constraint

A read-only Supabase inspection on 2026-12-13 confirms:

- The live project hdblioqfcudgkgdfwnlh is ACTIVE_HEALTHY.
- Its Supabase migration ledger contains 69 applied migrations; the latest two are 20261207180835 secure_nh_push_api_v2_ownership_rate_limit and 20261207180840 secure_nh_push_api_v2_atomic_subscription_owner.
- The GitHub main tree has historical SQL files under sql/ but no supabase/migrations directory. Some SQL files explicitly describe themselves as reference-only/already deployed.
- The existing project us-app (norlyretcxrpygjixzsn) is INACTIVE. It is not a ready staging database.- Supabase development branch creation can incur hourly compute and other usage charges and requires cost confirmation. Because the project constraint is zero additional budget, no branch was created and no paused project was restored.

Implication: the live Supabase migration ledger is real and must be respected; however, repository migration source-of-truth is currently fragmented. Before authoring an executable migration, reconcile the 69 applied versions with the checked-in source files and define a canonical, ordered migration workflow. Do not replay historical SQL files or infer that their current GitHub presence means they are unapplied.

No SQL was executed in this inspection. No migration, DDL, DML, RPC, RLS change, branch creation, project restore, merge, or deployment was performed.
## 15. Migration ledger reconciliation — read-only evidence (2026-12-13)

Live Supabase `list_migrations` returned 69 applied versions. The current GitHub `main` tree contains only nine tracked `.sql` files, all under `sql/`; it has no canonical `supabase/migrations` directory. This is a material source-of-truth gap: the live ledger is not reproducible from the current tracked SQL set alone.

### Tracked SQL file classification

| Tracked file | Ledger evidence | Live catalog evidence | Classification |
|---|---|---|---|
| `sql/v57-temp-branch-sale.sql` | `v57_temp_branch_sale` is applied | `temp_branch_sales_supported()` exists | likely deployed; exact SQL equivalence not proven |
| `sql/v59-hardening.sql` | no v59 hardening migration in the 69-entry ledger | `sales_clamp_sold_at()` and its sales trigger were not found | not evidenced as deployed; do not assume date-clamp protection exists |
| `sql/v63-guard-code-login.sql` | `v63_guard_code_login` is applied | not exhaustively diffed in this pass | ledger says applied; source equivalence not proven |
| `sql/v65-edit-org-sale.sql` | `v65_edit_org_sale` is applied | old `edit_org_sale(uuid,uuid,text,bigint,jsonb)` exists and authenticated can execute | deployed lineage present; later compatibility lock remains separate |
| `sql/v66-manager-edit-sale.sql` | `v66_manager_edit_sale` is applied | old `edit_org_sale_manager(uuid,uuid,text,bigint,jsonb)` exists and authenticated can execute | deployed lineage present; later compatibility lock remains separate |
| `sql/v67-accounting-edit-and-doors.sql` | `v67_accounting_edit_and_doors` is applied | not exhaustively diffed in this pass | ledger says applied; source equivalence not proven |
| `sql/v68-gate-settings-REFERENCE.sql` | file labels itself reference-only; v68-related ledger entries exist | no SQL was executed from this file | documentation only; never replay |
| `sql/v69-AFTER-DEPLOY-lock-old-edit-functions.sql` | no distinct after-deploy lock migration is present in ledger | old edit functions remain executable by authenticated | pending/deferred action is still outstanding according to live ACL |
| `sql/v69-REFERENCE-fixes-exchange.sql` | file labels itself reference-only and names applied v68/v69 migrations | no SQL was executed from this file | documentation only; never replay |

### Exact live catalog checks

Read-only catalog queries on the active project found:
- `public.sales` currently has non-internal triggers `audit_sales` and `trg_sales_period_lock`; no `sales_clamp_sold_at` trigger was present.
- `public.sales_clamp_sold_at()` was not found.
- The old signatures `edit_org_sale(uuid,uuid,text,bigint,jsonb)` and `edit_org_sale_manager(uuid,uuid,text,bigint,jsonb)` still exist and `has_function_privilege('authenticated', ..., 'EXECUTE')` is true for both.
- The v2 signatures `edit_org_sale_v2(uuid,uuid,text,bigint,jsonb,jsonb)` and `edit_org_sale_manager_v2(uuid,uuid,text,bigint,jsonb,text,jsonb)` also exist and are executable by authenticated.
- `save_sale(jsonb,jsonb,jsonb)` remains executable by authenticated.

### Risk interpretation and next controls

1. Do not execute `sql/v59-hardening.sql` just because its trigger was absent. First establish whether its behavior was superseded, intentionally deferred, or omitted; inspect current date-validation behavior and all client versions. If still required, prepare a new forward-only migration with tests and rollback plan.
2. The after-deploy lock file explicitly says to revoke old edit RPCs only after all app devices are updated. Live catalog confirms those old RPCs are still executable. Do not revoke them until client-version coverage and backward compatibility are established; create a separately reviewed migration and rollout gate.
3. Do not replay v68/v69 reference files; they are descriptive notes, not executable migration sources.
4. Reconstruct the migration history from the authoritative live schema/function definitions and available Git history. For each of the 69 ledger entries, record source commit/file, applied timestamp/version, whether source is recoverable, and whether a later migration superseded it. Missing SQL source is a documentation/reproducibility gap, not permission to reapply guessed SQL.
5. Before any new migration, create a canonical versioned migration directory and add a manifest linking each file to the already-applied ledger entry. Do not backfill old files into a migration directory and run them.

No SQL changes, grants, revokes, data changes, migrations, frontend changes, merges, or deployments were performed during this reconciliation. All catalog queries were read-only.

## 16. v59 hardening re-check — distinguish missing trigger from superseding migration (2026-12-13)

A follow-up read-only check narrows the earlier conclusion:

- The tracked `sql/v59-hardening.sql` contains two separate proposals: (a) a `sales_clamp_sold_at()` trigger that clamps future/older-than-seven-days INSERT timestamps and prevents UPDATE from changing `sold_at`; and (b) comments/checklist guidance for the staff-login Edge Function. It is not a single indivisible migration.
- The live ledger has no migration named `v59_hardening`, but it does include `security_hardening_2026_11_10`. Name mismatch alone cannot establish whether any part of v59 was superseded or incorporated.
- A fresh live catalog query found no public function matching `sales_clamp_sold_at` (or related sold-at/hardening/clamp names), and the live `public.sales` triggers are only `audit_sales` and `trg_sales_period_lock`. The current sales constraints inspected also contain no sold_at time-window CHECK.
- This is evidence that the exact v59 trigger mechanism is absent now. It does NOT prove that equivalent timestamp validation is absent from every write path: other RPC bodies, Edge Functions, and frontend validation have not all been exhaustively audited.
- The staff-login bullets in v59 are comments/instructions, not SQL implementation. They must be audited separately against the deployed Edge Function and current login tables; no conclusion about their live enforcement is made here.

### Revised conclusion and safe next audit

Treat the v59 timestamp clamp as **not present in the current database catalog**, rather than simply “not evidenced because no v59 ledger name exists.” Before deciding whether to replace it, inspect every path that writes `sales.sold_at` (save_sale, create/edit RPCs, imports, and any privileged service path), compare intended business rules for legitimate offline sales, and test the seven-day/five-minute policy against current product behavior. Do not blindly replay the old file: it is an old combined proposal and may conflict with later business rules.

Also note that the tracked v69 after-deploy lock file explicitly says it has not yet been run. The live ACL confirms both legacy edit functions remain executable by `authenticated`; this remains a deliberate rollout gate, not a missing migration to execute immediately.

No database object, permission, data, frontend file, migration ledger, merge, or deployment was changed. This section records read-only evidence and supersedes any implication that the absence of a v59 ledger label alone establishes its deployment status.


## 17. Read-only audit of all catalogued sales writers and direct table access (2026-12-13)

### Function-level write inventory

A catalog query limited to ordinary functions in `public` and `app_private` whose definitions contain `INSERT INTO public.sales` or `UPDATE public.sales` returned:

- `public.save_sale(jsonb,jsonb,jsonb)` — SECURITY INVOKER; accepts client-provided `sold_at` on INSERT and UPDATE. UPDATE writes the supplied timestamp; the proposed clamp trigger would preserve OLD.sold_at on UPDATE.
- `app_private._exchange_apply(uuid)` — SECURITY DEFINER; inserts exchange sales with `sold_at = now()` copied from the server clock, not a client timestamp.
- `public.edit_org_sale`, `edit_org_sale_manager`, `edit_org_sale_v2`, `edit_org_sale_manager_v2` — SECURITY DEFINER; update descriptive/amount/branch/customer/edit metadata but do not assign `sold_at`.
- `public.issue_invoice(uuid)` — SECURITY DEFINER; updates invoice number/issue timestamp only. It references sold_at in invoice output, not as a write target.
- `public.delete_sale(uuid,text)` and `public.sale_delete_own(uuid,text)` — update void/delete metadata only; do not assign sold_at.

This inventory is based on current catalogued function source text and is not proof against dynamically generated SQL, external service-role clients, Edge Functions, or future functions. It does establish that among the identified database function writers, `save_sale` is the only one accepting an arbitrary client-provided sold_at; exchange creation uses server now().

### Direct table privileges and RLS

- `authenticated` currently has table-level SELECT, INSERT, UPDATE, and DELETE privileges on `public.sales`; `service_role` also has broad table privileges.
- RLS is enabled. Current authenticated INSERT policies constrain personal inserts to the caller's own seller workspace, and organization inserts to the caller's approved membership/branch. They also require completed status and prevent invoice/deletion metadata on insert.
- The authenticated UPDATE policy for personal sales is scoped to the caller's own personal workspace. The organization update policy is a narrow recent-sale void path, not general organization editing.
- The active `public/index.html` inspected on `main` (blob SHA `77a82f5ad5c296603d4452eafa43dd9465909a4b`) queues the shared personal create/edit form through `qAdd`; the payload uses current client time for a new sale and preserves original `sold_at` for personal edit. Queue flush calls `save_sale`. The file also performs direct SELECTs from `sales`; no direct INSERT/UPDATE call was found in the inspected source snippets.
- Because authenticated has direct INSERT privilege, a user can potentially use PostgREST INSERT subject to RLS, not only the RPC. Therefore a BEFORE INSERT trigger is the correct database-level enforcement point if the seven-day/five-minute rule remains the intended universal rule. A frontend-only or save_sale-only check would be bypassable by direct permitted INSERT paths.

### Design implications and remaining checks

1. If adopted, the clamp trigger should be a narrowly scoped BEFORE INSERT OR UPDATE OF sold_at trigger on `public.sales`; it should not rewrite timestamps on unrelated updates.
2. INSERT policy permits authenticated personal and organization rows; the trigger applies uniformly to both. Confirm that organization workflows do not intentionally backdate sales beyond seven days before adopting the rule.
3. UPDATE behavior should preserve the original timestamp, but verify whether any legitimate correction workflow currently expects sold_at edits. The v103 personal form preserves the old value during edit; organization edit RPCs do not modify it.
4. Review all deployed Edge Functions/service-role code and external integrations before calling this a complete write-path inventory; current catalog SQL cannot enumerate remote clients.
5. Do not execute the old v59 file as-is: its comments also contain staff-login guidance, and the timestamp policy needs an explicit product decision, test matrix, migration/rollback, and versioned source.

No SQL, grants, RLS policies, data, frontend, migration ledger, merge, or deployment were changed. All database queries were catalog/read-only SELECTs.


## 18. Timestamp clamp acceptance-test matrix (design only; 2026-12-13)

The tracked v59 SQL specifies **clamping to server now()**, not rejecting the write, for INSERT when sold_at is NULL, more than five minutes in the future, or older than seven days. It preserves OLD.sold_at on UPDATE when a caller attempts to change it. Tests must assert the exact legacy semantics before any replacement is proposed; do not silently change clamp into rejection.

### Proposed acceptance matrix

| Case | Operation / input | Expected result if v59 policy is approved |
|---|---|---|
| T01 | INSERT, sold_at = server now | Preserve supplied timestamp (within transaction clock precision) |
| T02 | INSERT, sold_at = now - 6 days 23:59 | Preserve supplied timestamp |
| T03 | INSERT, sold_at = exactly now - 7 days | Preserve supplied timestamp; confirm inclusive boundary |
| T04 | INSERT, sold_at older than 7 days | Set sold_at to server now |
| T05 | INSERT, sold_at = now + 4 minutes | Preserve supplied timestamp |
| T06 | INSERT, sold_at = exactly now + 5 minutes | Preserve supplied timestamp; confirm inclusive boundary |
| T07 | INSERT, sold_at more than 5 minutes ahead | Set sold_at to server now |
| T08 | INSERT, sold_at NULL | Set sold_at to server now |
| T09 | UPDATE, attempt to change sold_at | Preserve OLD.sold_at |
| T10 | UPDATE amount/description only | sold_at remains unchanged; timestamp trigger should not run for unrelated-column updates |
| T11 | Personal INSERT through save_sale | Same clamp semantics as direct INSERT |
| T12 | Organization INSERT through permitted route | Same clamp semantics; verify approved membership/branch RLS still applies |
| T13 | Authenticated direct PostgREST INSERT | Same clamp semantics; RLS must still deny out-of-scope rows |
| T14 | Exchange sale creation | Server-generated now() remains valid |
| T15 | service_role INSERT with out-of-range sold_at | Trigger still applies unless privileged execution explicitly disables triggers; test actual service path |
| T16 | UPDATE by SECURITY DEFINER organization edit RPC | Existing sold_at is preserved |
| T17 | INSERT with timezone offsets around boundary | Compare absolute timestamptz instants, not local wall-clock strings |
| T18 | Bulk import/backfill path, if deployed | Explicitly decide whether historical imports are exempt or clamped |

### Test assertions and harness requirements

- Use a disposable staging database matching production schema and RLS. No staging target currently exists, so these are specifications, not executed tests.
- Capture server time once per test (or use a controlled clock) and assert within a small tolerance; avoid flaky wall-clock boundary tests.
- For T03/T06, test just-inside, exact, and just-outside boundaries to establish PostgreSQL comparison semantics.
- Assert both the stored timestamp and caller-visible RPC result. A clamped write must not be reported as if the original client timestamp was persisted.
- Run direct table INSERT tests as authenticated users with personal and approved-organization scopes, plus deliberately invalid scope attempts to prove RLS remains effective.
- Run service_role tests separately; it bypasses RLS but ordinary triggers still fire unless disabled or bypassed by execution context/configuration.
- Verify trigger is enabled and not replica-only; verify function owner, SECURITY INVOKER/DEFINER posture, search_path, and grants. Trigger function should not be directly executable by untrusted roles unless required.
- Test personal edit, organization seller edit, manager edit, void/delete metadata, invoice issue, and exchange; verify no timestamp drift.
- Test offline sync: a sale queued for more than seven days is stored with server now() under v59 semantics. Decide whether this is acceptable for business records before rollout.

### Product/security decision required before implementation

The seven-day rule has a material accounting consequence: a genuine sale made more than seven days ago but synced late is silently assigned the sync time. Alternatives include reject-with-recovery, explicit client_sold_at plus immutable server_received_at, or a privileged audited import path. These alternatives are not equivalent to v59 and require product approval. The existing v59 behavior must not be reintroduced automatically just because its file exists.

### Execution status

No acceptance test above has been run against a staging database. The inactive us-app project is not a usable staging environment, and no paid branch/project was created. No SQL, trigger, grant, data, frontend, merge, or deployment was changed. This section is a test contract only.


## 19. Live save_sale and related RLS audit (read-only; 2026-12-13)

### Confirmed live function behavior

The active database definition of public.save_sale(p_sale jsonb, p_items jsonb, p_customer jsonb) was read via pg_get_functiondef. It is SECURITY INVOKER, requires auth.uid(), and returns the sale UUID. Its current flow is:

1. Derive sale/customer identifiers and optional temporary-branch context from caller JSON.
2. If p_customer is supplied, INSERT customer or ON CONFLICT(id) UPDATE name/phone.
3. If a sale with the requested ID exists, UPDATE selected sale fields (including sold_at) where id matches and status='completed'; otherwise INSERT a new sale using caller-supplied scope fields.
4. DELETE all sale_items for that sale ID and INSERT the supplied item rows.
5. Return the sale ID; there is no durable operation receipt or payload hash in this function.

The authenticated role can EXECUTE save_sale; anon cannot. The function's SECURITY INVOKER posture means underlying table grants and RLS remain relevant.

### Relevant live RLS findings

- customers INSERT policy allows either a personal customer whose seller_user_id equals auth.uid(), or an organization customer whose membership is approved and matches organization_id.
- customers UPDATE policy applies equivalent personal ownership / approved organization membership checks to both USING and WITH CHECK.
- sale_items INSERT policy checks that the referenced sale belongs to the authenticated personal seller or an approved organization member.
- sale_items DELETE policy is narrower: personal sale owner only.
- sale_items SELECT policy checks that a referenced sales row exists; effective visibility also depends on sales RLS.

### Design implications for create_sale_with_receipt

- Preserve the existing SECURITY INVOKER vs narrow SECURITY DEFINER decision gate; do not solve RLS friction by broadening table grants or disabling RLS.
- Validate actor, workspace, seller workspace, membership, organization, branch, temporary-branch/home-branch relationship, customer ownership/scope, sale fields, and item payload **before** any customer or sale side effects.
- Keep receipt reservation, customer upsert/association, sale INSERT, sale_items INSERT, and receipt finalization in one transaction. Any failure must roll back all of them, including the receipt reservation.
- A create-only function must reject an already-existing sale ID unless it is an exact replay of the same operation receipt; it must never fall through into the existing update branch.
- Explicitly decide how a newly created customer is handled on duplicate operation replay and how a customer ID already owned by another workspace is rejected without leaking its existence.
- Existing save_sale deletes and recreates all sale_items on each call. The new create-only path should only INSERT items once, and must not call the legacy upsert function internally.
- Because sale_items DELETE policy is personal-only, do not assume organization sales can safely use the same item-replacement path.
- Add negative tests for mismatched customer scope, cross-user customer-ID collision, wrong membership/branch, duplicate sale ID with a different operation ID, malformed item payload, and failure after customer insertion but before sale completion. Assert that no partial customer, sale, item, or receipt remains.

### Test and execution status

This was a catalog/function-definition and policy read only. No RPC was invoked, no table data was read or changed, and no SQL mutation, migration, grant, RLS change, merge, or deployment occurred. These observations describe the current database definition at audit time; re-check before implementation.


## 20. Create-sale receipt acceptance matrix (design only; 2026-12-13)

The following is the minimum release gate for the proposed create-only RPC. It is not evidence that the RPC exists or has been implemented.

| Test | Setup / action | Required invariant |
|---|---|---|
| R01 | First valid create with fresh operation UUID | Exactly one sale, its items/customer association, and one committed receipt |
| R02 | Retry same actor + operation UUID + byte/canonical-equivalent payload | Return the stored original result; no second sale, item set, or customer side effect |
| R03 | Retry same actor + operation UUID with changed amount | Deterministic idempotency conflict; original sale and receipt unchanged |
| R04 | Retry same actor + operation UUID with changed item order/content | Conflict if canonical payload differs; item ordering rule explicitly documented |
| R05 | Same operation UUID used by a different authenticated actor | No cross-actor receipt disclosure or replay; independent namespace or generic denial |
| R06 | Different operation UUID but same sale UUID | Reject as sale-ID collision; never update the existing sale |
| R07 | Two concurrent requests, same actor/op UUID/payload | One logical commit; both callers receive the same committed result |
| R08 | Two concurrent requests, same actor/op UUID but different payloads | At most one payload commits; the other receives conflict; no mixed data |
| R09 | Inject failure after receipt reservation | Entire transaction rolls back; no committed receipt or partial business rows |
| R10 | Inject failure after customer upsert | Customer, sale, items, and receipt all roll back together |
| R11 | Inject failure during item insertion | No partial item list and no committed sale/receipt |
| R12 | Invalid personal seller/workspace ownership | Denied before side effects; no receipt or customer row created |
| R13 | Invalid organization membership or branch scope | Denied before side effects; no receipt or customer row created |
| R14 | Customer ID belongs to another workspace/actor | Generic scope denial; no overwrite and no existence disclosure |
| R15 | Existing completed sale ID submitted as new create | Reject; do not enter legacy save_sale update behavior |
| R16 | Existing voided sale ID submitted as new create | Reject; do not resurrect or mutate the voided sale |
| R17 | Receipt table queried directly by authenticated/anon roles | No direct read/write access unless a narrowly justified policy is approved |
| R18 | Transaction commits, response is lost, then client retries | Retry returns the committed receipt result; never create a second sale |
| R19 | Client changes account while a request is in flight | Old actor's operation cannot be replayed or acknowledged under the new actor |
| R20 | Legacy queue row without operation UUID/kind | Quarantined/reconciled; never auto-converted into a create operation |
| R21 | Same sale has pending create followed by edit | Edit cannot overtake create; create-only RPC never accepts the edit payload |
| R22 | Undo before dispatch vs after dispatch/unknown outcome | Before dispatch may cancel locally; after dispatch requires receipt reconciliation and a compensating workflow |

### Concurrency and isolation design gate

The implementation must define the unique key for receipt identity (at minimum actor_id + operation_id), the unique sale-ID collision behavior, and the exact locking/constraint strategy for concurrent inserts. A pre-check SELECT alone is insufficient to prevent races. The database unique constraint must be the final arbiter, and conflict handling must re-read only the caller's own receipt after the winning transaction commits. Do not rely on client-side locks or local IndexedDB leases for server idempotency.

### Security and observability gate

- Derive actor identity only from auth.uid(); ignore any actor/user ID supplied in JSON.
- Derive payload hash on the server from a versioned canonical representation; never trust a client-supplied hash.
- Receipt access is through the RPC result only; do not expose raw receipt table rows.
- Log operation UUID, actor, sale ID, outcome category, and correlation data without logging customer PII or full sale payloads.
- Confirm duplicate retry returns the original committed_at and result_version, not newly generated values.
### Status

These cases are acceptance criteria only. No create-sale RPC was invoked or created, no test database exists, and no SQL/DDL/DML, frontend code, grant, RLS policy, merge, or deployment was changed.


## 21. Receipt storage and transaction blueprint (design only; 2026-12-13)

### Confirmed schema facts used by this design

- sales.id is UUID primary key. sales has a scope CHECK: personal rows require seller_user_id + seller_workspace_id and null organization/membership/branch; organization rows require organization_id + membership_id and null personal owner fields.
- customers.id is UUID primary key with an analogous personal-vs-organization scope CHECK and composite foreign keys to seller_workspaces / organization_memberships.
- sale_items.id is UUID primary key; sale_items.sale_id references sales(id) ON DELETE CASCADE. Item checks enforce positive quantity, nonnegative prices/discount/tax/line total, valid item_type and three-letter currency.
- RLS is enabled on sales, customers, and sale_items (FORCE ROW LEVEL SECURITY is currently false).
- Existing save_sale is SECURITY INVOKER. Authenticated can execute it; anon cannot.

### Proposed logical receipt record

Keep the receipt table in a non-exposed schema (candidate: app_private), not public. Minimum logical columns:

| Column | Type / invariant | Purpose |
|---|---|---|
| actor_id | uuid NOT NULL, derived from auth.uid() | Operation owner; never accepted from request JSON |
| operation_id | uuid NOT NULL | Stable client-generated idempotency key |
| operation_kind | text NOT NULL, CHECK = 'sale_create' | Prevent cross-operation reuse |
| protocol_version | smallint/integer NOT NULL | Version canonicalization and request contract |
| payload_hash | bytea or fixed-format hex text NOT NULL | Server-computed canonical payload digest |
| sale_id | uuid NOT NULL, UNIQUE | One create receipt per sale identity |
| result | jsonb NOT NULL | Minimal stable committed result returned on retries |
| committed_at | timestamptz NOT NULL DEFAULT transaction_timestamp() | Original commit-time result marker |

Candidate primary key: (actor_id, operation_id). A global UNIQUE(sale_id) is the conservative default because sales.id is globally unique; validate whether historical/legacy receipt reconciliation requires a different mapping before adoption. No durable 'pending' status should be visible: receipt creation, sale, items, and final receipt result must commit or roll back in one transaction.

### Transaction sequence (conceptual, not executable SQL)

1. Require auth.uid(); reject null actor. Parse and validate UUIDs and JSON shapes before writes.
2. Normalize the request using a versioned server-side canonicalization routine; hash actor, operation kind, scope, sale fields, customer reference/creation payload, and ordered item array. Define explicit null/default handling and numeric normalization.
3. Attempt to reserve (actor_id, operation_id) using the unique constraint. A concurrent duplicate must wait on the unique conflict outcome; a pre-check SELECT alone is not safe.
4. If the receipt already exists, compare protocol version and hash. Exact match returns the stored result. Different hash or kind returns a stable conflict without modifying business rows.
5. For a new operation, validate scope and membership, customer ownership, branch relationships, sale constraints, and item constraints before business writes.
6. If creating a customer, insert it only after ownership/scope validation; never update an existing customer's name/phone merely because an ID collides. For a referenced customer, prove it belongs to the same personal workspace or organization membership.
7. INSERT one sales row only. Do not UPDATE sales and do not call save_sale.
8. INSERT the complete sale_items set once. Do not DELETE existing items.
9. Store the stable result in the receipt and return it. Any exception rolls back receipt, customer, sale, and items together.

### Important unresolved design choices

- SECURITY INVOKER versus narrowly scoped SECURITY DEFINER: the receipt schema is not exposed and authenticated has no receipt-table grant. A SECURITY DEFINER boundary may be necessary, but it requires a fixed search_path, explicit actor checks, strict input validation, restricted EXECUTE grants, and a complete RLS/security review. Do not grant broad access or set row_security=off as a shortcut.
- Customer behavior: choose whether the RPC accepts only an existing customer ID or may create a new customer atomically. The latter expands the idempotent payload and must validate the exact workspace scope.
- Sale scope: current frontend audit indicates a shared personal create/edit queue, but organization creation call sites must be re-traced before deciding whether v1 supports personal only or both personal and organization. Do not infer this from database capability alone.
- Retention: receipts must be retained at least as long as any client can retry an operation. Deletion/retention must not permit an old retry to create a duplicate sale.
- Hash format: use a versioned canonical JSON representation and a cryptographic digest supported by the deployed PostgreSQL extensions. Confirm available extension/function and deterministic numeric/time serialization before selecting a concrete algorithm.

### Required schema-specific tests

- Verify receipt primary/unique constraints under concurrent duplicate operation IDs and duplicate sale IDs.
- Verify sales scope CHECK and composite foreign keys reject invalid scope combinations even if RPC validation has a bug.
- Verify customer collision cannot update another workspace's name/phone.
- Verify sale_items insertion preserves unit_name default and all required columns; include catalog_item_id null/non-null behavior.
- Verify rollback removes the receipt reservation and all side effects after failures at every transaction boundary.

### Status

This blueprint is derived from live catalog metadata and function definitions but is design-only. It does not create the receipt schema or RPC. No production mutation, SQL execution beyond read-only catalog SELECTs, frontend change, merge, or deployment occurred.


## 22. Database test infrastructure feasibility and implementation gate (2026-12-13)

### Existing CI capability checked

The existing `.github/workflows/offline-queue-tests.yml` on `test/real-browser-indexeddb` runs Node 22 tests with fake-indexeddb and Playwright/Chromium. It validates the experimental browser queue only. It does not start PostgreSQL or Supabase, apply the production schema, execute migrations, or test RLS/RPC behavior. The successful browser queue CI runs therefore must not be described as database validation.

### Why a quick mocked SQL test is not sufficient

The live schema depends on Supabase-specific `auth.uid()`, `auth.users`, organization membership/workspace tables, composite foreign keys, RLS policies, SECURITY DEFINER helpers, and a migration history of 69 applied entries. A hand-written miniature schema or mocked auth function could pass while production authorization fails. The repo's current main branch does not contain a reconciled `supabase/migrations` chain, and the inactive `us-app` project is not a test target.

### Zero-cost path recommended

1. Reconcile all 69 applied migration versions with checked-in SQL and identify missing/renamed historical migrations. No replay of historical SQL until this mapping is proven.
2. Establish a reproducible schema baseline from authoritative migrations or a sanitized schema-only export. Do not copy production data or secrets.
3. Run a disposable local Supabase/PostgreSQL stack in GitHub Actions only after the baseline is reproducible and the runner's Docker support is confirmed. Apply the candidate migration to that isolated stack.
4. Execute receipt concurrency, RLS, rollback, and legacy save_sale regression tests against that stack. Keep browser IndexedDB tests as a separate job.
5. Require both database tests and existing queue/browser tests green before considering any frontend adapter work.

### CI workflow separation

- `offline-queue-tests`: browser storage/lease contract only.
- `receipt-db-tests` (proposed, not created): PostgreSQL/Supabase schema, migration, transaction, authorization, idempotency, and rollback tests.
- `frontend-integration-tests` (proposed, not created): verifies only new personal sale creation uses create-sale operation IDs and receipt RPC; personal edit, organization routes, undo, legacy rows, and returns remain on explicitly approved paths.

### Implementation gate

Do not create a runnable migration or claim database test coverage until the canonical schema baseline and auth/RLS test strategy exist. Do not use the inactive project as staging, do not create a paid branch, and do not test against production. The next safe deliverable is migration-history reconciliation plus a sanitized reproducible test baseline—not an RPC deployed into the live project.

### Status

Workflow configuration was read from the experimental queue branch; live Supabase catalog checks were read-only. No workflow, schema, migration, function, data, grant, RLS policy, frontend, merge, or deployment was changed by this audit.


## 23. Applied migration ledger vs repository SQL inventory (2026-12-13)

### Authoritative live ledger

A fresh read of the active Supabase project's migration ledger returned 69 applied entries. The exact version/name pairs were retained from the live response during this audit. The ledger spans 2026-11-06 through 2026-12-07 and ends with:
- 20261207180835 secure_nh_push_api_v2_ownership_rate_limit
- 20261207180840 secure_nh_push_api_v2_atomic_subscription_owner

This is evidence that 69 migrations are recorded as applied; it is not evidence that the repository contains their complete source or that every checked-in SQL file was applied.

### Complete default-branch inventory checked

A recursive Git tree request for `main` returned `truncated=false` and 141 paths. It contains:
- exactly 9 files under `sql/`;
- no `supabase/` directory and no migration-named paths;
- no timestamp-versioned migration chain;
- source fragments under `src/js/`, but these are frontend JavaScript modules, not database migration history.

The nine SQL files and their interpretation are:

| Checked-in file | Evidence from file header | Ledger relationship / handling |
|---|---|---|
| `sql/v57-temp-branch-sale.sql` | Executable SQL, labelled v57 | Likely corresponds to 20261120093518 v57_temp_branch_sale; version/name alignment is strong, but do not replay. |
| `sql/v59-hardening.sql` | Executable trigger/function SQL, labelled v59 | No ledger row literally named v59; 20261110005817 security_hardening_2026_11_10 is a possible historical association only. Not proven equivalent by name. |
| `sql/v63-guard-code-login.sql` | Executable SQL, labelled v63 | Strong label match to 20261122135541 v63_guard_code_login; do not replay. |
| `sql/v65-edit-org-sale.sql` | Executable SQL, labelled v65 | Strong label match to 20261122161737 v65_edit_org_sale; do not replay. |
| `sql/v66-manager-edit-sale.sql` | Executable SQL, labelled v66 | Strong label match to 20261122165401 v66_manager_edit_sale; do not replay. |
| `sql/v67-accounting-edit-and-doors.sql` | Executable SQL, labelled v67 | Strong label match to 20261122172423 v67_accounting_edit_and_doors; do not replay. |
| `sql/v68-gate-settings-REFERENCE.sql` | Explicitly says reference-only; objects already existed live | Related ledger entry 20261122173851 v68_exchange_fixes_gate_settings exists, but this file is documentation, not a migration to apply. |
| `sql/v69-AFTER-DEPLOY-lock-old-edit-functions.sql` | Explicitly says AFTER DEPLOY and still not run | Not an applied migration. It is a deferred operational change; do not run without version/device rollout gate and explicit approval. |
| `sql/v69-REFERENCE-fixes-exchange.sql` | Explicitly says reference-only and already applied live | Names live ledger entries 20261122173851 v68_exchange_fixes_gate_settings and 20261122190646 v69_exchange; this file records client contract, not executable migration source. |

### What this reconciliation proves—and does not prove

1. The repository's `sql/` directory is a partial operational/reference archive, not a complete migration source of truth for the 69-entry live ledger.
2. Seven files carry v57/v59/v63/v65/v66/v67/v68/v69 labels, but only some are executable SQL; two v69/v68 files explicitly identify themselves as reference/deferred.
3. No exact source file was found in the default-branch recursive tree for most of the 69 ledger entries, especially early foundational changes and later v50/v60/v61/v71-v102/push-hardening entries.
4. Absence of a file in this repository does not prove that the migration never ran; the live ledger proves the opposite for all 69 recorded entries. Conversely, a file's presence does not prove it ran.
5. The v59 name mismatch remains unresolved. The live ledger has `security_hardening_2026_11_10`, while the repository file is labelled v59; content/object comparison is required before associating them.
6. The v69 AFTER-DEPLOY SQL must remain excluded from any baseline or replay list until its operational preconditions are met.

### Required next reconciliation step

Build a migration evidence matrix with one row per live ledger entry and columns for: exact version/name, matching source file or commit, source SHA, executable/reference/deferred classification, live object fingerprint, and confidence. Recover missing historical SQL from Git history or reconstruct a schema-only baseline from the live catalog; do not fabricate historical source by renaming current SQL files. For entries whose original source cannot be recovered, mark them as unavailable and treat a sanitized schema-only export plus explicit baseline marker as a separate strategy requiring review.

### Status and safety

This section was added from read-only Supabase ledger output and a complete, non-truncated recursive Git tree of `main`, plus header inspection of all nine SQL files. No SQL was executed. No database object, migration ledger, data, grant, RLS policy, workflow, frontend, merge, or deployment was changed.


## 24. Git history recovery check for missing migration source (2026-12-13)

The repository branch list was checked (13 branches, including main and the active documentation/test branches). No branch named for a migration archive or Supabase migration chain was present. A recursive main tree also contains no `supabase/` directory.

GitHub commit history filtered to `sql/` returned only two commits:
- `1684f71a877b3c322c55414528fbb2397193c5db` (2026-11-21): introduced `v57-temp-branch-sale.sql` and `v59-hardening.sql`.
- `85c68fb4a0887896727320ca5940e630bc1c5e7e` (2026-11-22): introduced the seven remaining SQL files (v63, v65, v66, v67, v68 reference, v69 deferred, v69 reference).

These commits add the files; they do not recover the missing historical SQL for the 69 live ledger entries. No earlier SQL source was found in the default branch's path-specific commit history. The available branch inventory also provides no obvious migration-history branch. This does not rule out unqueried external backups or a separate repository, but there is no evidence for a complete migration chain in the current GitHub repository.

### Baseline decision

Do not try to reconstruct 69 migration files from names or current schema objects. Preferred safe route is a sanitized schema-only export from the active Supabase catalog (no rows, secrets, auth credentials, or storage objects), then independently review it and record a clearly named baseline marker that is not represented as the historical 69 migrations. The baseline must include schema objects, functions, triggers, grants, RLS policies, extensions, and relevant auth dependencies; it must be tested in an isolated disposable environment before any candidate migration is considered. Because the project has no active staging instance and zero budget is a hard constraint, no restore/branch or live export/import action was taken in this step.

### Status

Read-only GitHub branch, commit, and file-history inspection only. No SQL, schema export, database mutation, branch creation, workflow change, merge, or deployment occurred.


## 25. Live schema inventory for reproducible baseline planning (2026-12-13)

Read-only catalog inventory was collected from active project `hdblioqfcudgkgdfwnlh` (PostgreSQL 17.11.0.018, status ACTIVE_HEALTHY). No row contents were selected.

### Public schema footprint

- 60 public base tables; all 60 have RLS enabled.
- 0 public base tables with RLS disabled.
- 0 public views and 0 materialized views.
- All 60 public tables currently have `relforcerowsecurity=false`; this is recorded as a catalog fact, not automatically a defect (table owners/service roles may bypass RLS; API role behavior is governed by grants and policies).
- 52 public RLS policies: 25 SELECT, 14 INSERT, 9 UPDATE, 4 DELETE.
- 18 non-internal public triggers.
- 231 functions across `public` and `app_private`: 186 public and 45 app_private; 223 SECURITY DEFINER and 8 invoker.
- All 223 SECURITY DEFINER functions have an explicit per-function `search_path` setting in the catalog. Three security-definer functions use an intentionally empty search_path and fully qualified object references were verified for `app_private.is_approved_org_member`, `app_private.check_return_amount`, and `app_private.check_return_quantity`. This is a positive configuration signal, not a substitute for reviewing each function body and grants.
- 7 installed extensions: uuid-ossp 1.1, pg_cron 1.6.4, pgcrypto 1.3, plpgsql 1.0, supabase_vault 0.3.1, pg_net 0.20.4, pg_stat_statements 1.11.

### Core application tables confirmed

The public inventory includes seller/workspace and organization tables, sales/sale_items/customers, returns and return items, targets and commission payments, catalog items, audit logs, notifications/push, staff/gate operations, subscriptions, accounting bridge, demand entries, and tasks. Detailed columns, PKs, and FK metadata were returned for all 60 public tables by the Supabase table inventory tool; no business rows were read.

### Edge Function inventory

Nine active Edge Functions were listed:
- `nh-push-api` v2
- `send-push` v1
- `staff-login` v1
- `guard-login` v1
- `nh-push-api-v2` v1
- `nh-push-send` v2
- `guard-admin` v1
- `staff-admin` v1
- `owner-assistant` v1

The two v2 push API variants have different gateway JWT settings: `nh-push-api` has `verify_jwt=false`, while `nh-push-api-v2` has `verify_jwt=true`. The latter also validates the bearer token with Supabase Auth and derives the actor from the verified user. The staff/guard login endpoints are intentionally unauthenticated at the gateway and perform code-based authentication inside their handlers; the staff-login source calls the `staff_login` RPC and generates a one-time magic-link token hash after successful validation. Admin endpoints with gateway JWT disabled perform explicit bearer-token validation and organization-admin membership checks in their handler. These patterns must be preserved and tested in a future baseline; gateway flags alone do not prove endpoint security.

### Anonymous-executable RPC review flag

Catalog privilege inspection found six functions with an `anon` EXECUTE grant, but only four are effectively callable through the exposed `public` schema (the `app_private` schema has no USAGE for anon):
- `public.acc_ingest(uuid,text,jsonb)`: SECURITY DEFINER; uses a per-organization bridge key and lockout helper before ingesting invoice rows. Needs negative tests for missing, invalid, locked, and cross-organization keys.
- `public.guard_request_submit(text,text)`: SECURITY DEFINER; requires a valid, unexpired guard invite token and creates a pending guard request. It returns the organization's invite code in its success payload; confirm this is intentional and necessary, and test that invalid/expired/revoked/used tokens disclose nothing.
- `public.invite_peek(text)`: SECURITY DEFINER; exposes limited invite metadata for a valid token; guard invites include organization code. Confirm token entropy, expiry, revocation, use limits, and response minimization.
- `public.log_client_error(integer,text,text)`: SECURITY DEFINER; inserts bounded client error reports and has a global hourly cap. Test abuse limits and ensure messages cannot expose secrets or personal data.
- `app_private.acc_norm(text)` and `app_private.notif_scan_extra(boolean)` also show an anon function grant, but anon has no USAGE on `app_private`, so they are not callable through that schema under current ACLs. Keep schema USAGE restricted.

These are audit flags, not confirmed vulnerabilities. Do not revoke grants or change endpoint contracts without tracing live callers and testing the intended anonymous flows.

### Baseline readiness assessment

The live catalog inventory is a schema manifest input, not a restorable baseline. It does not yet include a complete canonical DDL export for every table/constraint/index/function/trigger/policy/grant, Supabase Auth configuration, Edge Function source bundle and environment-secret names, Storage policies, cron jobs, or external integrations. The next step is to obtain a sanitized schema-only artifact through a supported export path and verify it by restoring into a disposable isolated Postgres/Supabase environment. Never export row data, auth tokens/password hashes, Vault secret values, service-role keys, or environment secret values into Git.

### Status
All operations in this inventory were catalog/list/read-only SELECT calls. No row data was queried, no SQL/DDL/DML/RPC write was executed, no grants or RLS changed, no Edge Function was deployed, and no migration, merge, or production release occurred.


## 26. Storage, scheduled jobs, and backup-schema exposure check (2026-12-13)

### Storage

- `storage.buckets` currently contains 0 buckets.
- `storage.objects` currently contains 0 rows.
- `pg_policies` reports 0 policies in schema `storage`.
- No application Storage bucket/policy migration needs to be included in the first receipt-RPC test baseline based on the current catalog. Recheck if Storage is introduced later.

### Scheduled jobs

Nine active pg_cron jobs were listed by name and schedule. The server reports `cron.timezone = GMT` (UTC-equivalent):
- `acc-notif-scan` — every 15 minutes
- `daily-digest-v79` — daily at 17:30 UTC
- `nh-push-end` — daily at 17:00 UTC
- `nh-push-sales` — every 5 minutes
- `nh-push-task` — daily at 13:30 UTC
- `nh-push-wait` — daily at 10:30 UTC
- `nh-push-wold` — daily at 06:30 UTC
- `notif-scan-extra` — at minutes 10 and 40 each hour
- `sales-notif-scan` — every 30 minutes

Only job names, schedules, and active flags were selected; SQL command bodies were not retrieved. The jobs and their called functions must be captured in the final baseline, with secret-bearing command text redacted.

### Backup schema: RLS-disabled tables vs actual API-role access

The `bak_20261120` schema contains 34 backup tables with RLS disabled. A security advisory flags disabled RLS as critical by itself, but follow-up privilege checks resolved the actual API exposure question:
- `anon` has no USAGE on `bak_20261120`.
- `authenticated` has no USAGE on `bak_20261120`.
- Neither role has SELECT, INSERT, UPDATE, or DELETE privileges on any of the 34 backup tables.
- Therefore, the current catalog does not show these backup tables as accessible to ordinary Supabase anon/authenticated client roles. The initial RLS-only advisory is not evidence of public exposure in this case.
- The backup schema still contains historical copies of business/auth-related tables and should remain restricted. Do not enable RLS blindly: there are no backup-schema policies, and doing so could break intended privileged maintenance/recovery access. Keep service-role and owner access tightly controlled.

### Migration metadata cross-check

The `supabase_migrations.schema_migrations` table reports 69 rows, consistent with the Supabase migration listing. This confirms the count from a second catalog path, but it does not recover the original SQL text for those versions.

### Status

Read-only catalog and privilege checks only. No schema/table content rows were read, no cron job command bodies were fetched, no grants or RLS changed, and no data, SQL, migration, Edge Function, merge, or deployment action was performed.


## 27. Legacy warehouse push endpoint ownership gap (high-priority security review, 2026-12-13)

### Live endpoint comparison

Two warehouse push API Edge Functions are active:
- Legacy `nh-push-api`: gateway `verify_jwt=false`, version 2.
- Newer `nh-push-api-v2`: gateway `verify_jwt=true`, version 1.

Read-only source inspection found a material authorization difference:

**Legacy `nh-push-api`:**
- Does not read or validate a bearer token, user identity, or per-user ownership.
- Uses the service-role key.
- `subscribe` upserts `nh_subs` by endpoint and overwrites subscription key/config/snapshot fields without setting or validating `owner_user_id`.
- `unsubscribe` deletes from `nh_subs` by endpoint alone.
- `test` looks up a subscription by endpoint alone and sends a test notification.
- Its throttle is an in-memory per-endpoint 20-second map, not a durable per-user rate limit.
- Because gateway JWT verification is disabled, these actions are reachable without a Supabase user JWT unless another external gateway control exists (none was evidenced in this inspection).

**Newer `nh-push-api-v2`:**
- Gateway JWT verification is enabled.
- It extracts and validates the bearer token through Supabase Auth and derives the actor from the verified user.
- It applies a database-backed per-user/action rate limit.
- It scopes unsubscribe and test lookup by both endpoint and authenticated owner.
- It calls `nh_push_subscribe`, which refuses to overwrite a subscription owned by another user and claims only ownerless rows.

### Live data and caller trace

- `public.nh_subs` has 3 rows; a count-only query found all 3 currently have `owner_user_id IS NULL`. No endpoint, key, or row content was read.
- The active `main` frontend `public/index.html` blob SHA `77a82f5ad5c296603d4452eafa43dd9465909a4b` contains no reference to either `nh-push-api` slug or `nh_subs`. Its separate browser push flow calls authenticated `save_push_subscription` / `delete_push_subscription` RPCs on `push_subscriptions`.
- GitHub default-branch code search found no `nh-push-api`, `nh-push-api-v2`, `nh_push_subscribe`, or `nh_subs` references. This only rules out references in the searched repository's default-branch code; it does not rule out an external/older client or scheduled/third-party caller. A read-only `function_edge_logs` aggregation over the tool's default last-24-hour window showed 180 calls to `nh-push-send`, one 503 entry for that path without a function ID, and one call to `send-push`; it showed no invocation for either `nh-push-api` or `nh-push-api-v2` in that window. This is only a 24-hour observation, not proof of no historical or external callers.

### Risk assessment and safe next action

This is a confirmed authorization gap in the legacy Edge Function source, not a confirmed exploit or evidence that a specific user's subscription was abused. A caller who knows an endpoint can potentially overwrite its push keys/config, trigger a test notification, or unsubscribe it without proving ownership. The three ownerless rows are consistent with legacy registration but are not attributed to any actor.

Recommended sequence:
1. Check Edge Function invocation logs/metrics and known warehouse clients for legacy endpoint usage; do not infer zero usage from the current frontend alone.
2. Identify whether the three ownerless rows are still needed and map a safe owner-claim process through the authenticated v2 path. Do not read or copy subscription secrets into Git.
3. After explicit operational approval and a verified no-caller/compatibility plan, disable or retire `nh-push-api`; retain the v2 endpoint and regression-test owner isolation, cross-user unsubscribe/test, duplicate endpoint claims, and rate limiting.
4. Do not deploy, disable, delete, or mutate any push subscription in this audit.

### Status

Edge Function source, live function metadata, catalog function definitions/grants, and a count-only subscription ownership query were read. No subscription row contents, endpoint, p256dh/auth key, secret, or service-role key was read. No Edge Function, subscription, database object, grant, workflow, frontend, merge, or deployment was changed.


## 28. Core sales-schema and customer-scope reconciliation (read-only, 2026-12-13)

A targeted catalog inspection was performed for the receipt-RPC dependency tables and their authorization boundary: `sales`, `sale_items`, `customers`, `seller_workspaces`, `profiles`, `organizations`, `organization_memberships`, `branches`, and `membership_branches`. No business rows were read.

### Confirmed schema dependencies

- `sales` has 28 columns, UUID primary key, four CHECK constraints, and six foreign keys. Its scope CHECK distinguishes personal rows (seller user + seller workspace; no organization/membership/branch) from organization rows (organization + membership; seller fields null).
- `sale_items` has 13 columns, UUID primary key, eight CHECK constraints, and two foreign keys: sale ID with ON DELETE CASCADE and optional catalog item with ON DELETE SET NULL.
- `customers` has 9 columns, UUID primary key, four CHECK constraints, and four foreign keys. Its scope CHECK distinguishes personal customer ownership from organization membership ownership.
- `seller_workspaces.user_id` is unique. Organization membership is unique by (organization_id,user_id), and branch membership is keyed by (membership_id,branch_id).
- The relevant tables have RLS enabled. The active policies restrict personal sales to the authenticated seller/workspace and organization sales to approved memberships and permitted branch scope. Sale-item INSERT authorization is derived from the parent sale; personal sale-item DELETE is owner-scoped. Customer INSERT/UPDATE policies separately enforce personal ownership or approved organization membership.

### Customer-reference integrity finding — must be addressed in receipt RPC

The live `sales.customer_id` relationship is currently a single-column foreign key to `customers(id)`; it does not encode the sale's workspace or organization scope in the FK. The current `save_sale` function also accepts `customer_id` from `p_sale` when `p_customer` is null and does not itself compare the referenced customer's scope with the sale scope.

The existing RLS policies protect direct customer-row visibility and writes, but they do not make a cross-scope foreign-key reference impossible: PostgreSQL FK existence checks are not a substitute for application-level tenant/scope validation. A caller who can supply a known customer UUID could therefore create a cross-scope association if the sale INSERT otherwise passes its RLS checks. This is a data-integrity risk, not evidence that customer contents are exposed to that caller.

Required receipt-RPC behavior:
1. Resolve the customer by ID only after deriving the sale's authenticated scope.
2. Require an exact same-scope match: personal customer owner and workspace must match the sale; organization customer organization and membership must match the sale under the chosen organization-sharing rules.
3. Reject unknown, foreign-scope, mismatched, or ambiguous customer references before any customer or sale write.
4. Add negative staging cases for a valid sale paired with another seller's customer UUID and for a same-organization but wrong-membership customer, where membership-level isolation is intended.
5. Consider a future composite FK only after reviewing all existing writers, imports, and intentional customer-sharing semantics; do not add one directly to production from this finding alone.

### Existing save_sale behavior reconfirmed

The live `public.save_sale(jsonb,jsonb,jsonb)` is SECURITY INVOKER with `search_path=pg_catalog, public`. It:
- requires `auth.uid()`;
- upserts a supplied customer before the sale write;
- updates an existing completed sale if its ID exists, otherwise inserts a sale;
- deletes and reinserts sale items;
- returns only the sale UUID and stores no operation receipt or payload hash.

This reinforces the create-only boundary: the receipt RPC must not call or emulate the update branch, and customer scope must be validated before the first write. The existing function's customer upsert order must not be copied into the new RPC.

### Additional schema notes

- The sales table has a BEFORE INSERT/UPDATE/DELETE period-lock trigger and an AFTER audit trigger. No sold_at clamp trigger was found on sales in this targeted trigger inventory.
- Two pairs of duplicate unique indexes appear to cover the same column sets: `branches_id_org_uq` and `idx_branches_id_org` on (id, organization_id); `idx_memberships_id_org` and `memberships_id_org_uq` on (id, organization_id). Record these as future index-maintenance candidates only; do not drop indexes without dependency and query-plan review.
- The active receipt-RPC baseline must include all referenced FK targets, composite unique indexes, RLS policy definitions, and the period-lock/audit trigger functions—not just the three business tables.

### Status and safety

All evidence in this section came from PostgreSQL catalogs and function definitions through read-only SELECTs. No business rows were read. No SQL/DDL/DML/RPC write, grant or policy change, index change, frontend edit, merge, or deployment was performed. The customer-scope issue is recorded as a validation requirement for staging, not authorization to alter production.


## 29. Public-table ACL versus RLS effective-access reconciliation (read-only, 2026-12-13)

A follow-up catalog check compared effective table privileges for `anon`, `authenticated`, and `service_role` across the 60 public base tables. This is a privilege inventory, not a row-access test.

### Aggregate privilege counts

- `anon`: table-level SELECT/INSERT/UPDATE/DELETE privileges are present on 6 public tables for each operation.
- `authenticated`: privileges are present on 23 tables for SELECT, 19 for INSERT, 14 for UPDATE, and 13 for DELETE.
- `service_role`: all four operations are available on all 60 public tables, consistent with its privileged application role.

### Six anon-granted tables have no RLS policies

The six tables are:
- `gate_doors`
- `gate_settings`
- `nh_api_rate_limits`
- `notif_log`
- `notif_prefs`
- `sale_fix_requests`

All six have RLS enabled, but the catalog reports no policies on these tables. The same six also have all four table-level privileges for `authenticated`, with no policies. Under ordinary PostgREST client roles, enabled RLS with no applicable policy is default-deny; the grants alone do not establish that anon/authenticated can read or mutate rows. This is not a confirmed public data exposure.

### Required baseline and verification treatment

1. Preserve both the grants and policy state in the schema manifest; omitting either would misrepresent effective access.
2. Add negative staging checks proving anon and authenticated cannot SELECT/INSERT/UPDATE/DELETE these six tables directly.
3. Trace any SECURITY DEFINER functions or Edge Functions that intentionally access these tables; their behavior is separate from direct client access and must be tested through their public interfaces.
4. Do not revoke privileges or add policies automatically. Revoking could break intended privileged RPC paths; adding policies could expose internal rate-limit, notification, gate, or correction-request data.
5. For the receipt-RPC test baseline, keep `nh_api_rate_limits` and unrelated notification/gate tables outside the receipt feature's write scope unless an explicitly reviewed dependency is discovered.

### Status

Catalog privilege, RLS-enabled, and policy-presence checks only. No table rows were read. No grants, policies, functions, data, frontend, merge, or deployment were changed.


## 30. Audit-log snapshot and access boundary (read-only, 2026-12-13)

A targeted catalog review traced the AFTER audit triggers on the three receipt-RPC business tables: `sales`, `sale_items`, and `customers`.

### Confirmed behavior

- Each table has an AFTER INSERT/UPDATE/DELETE trigger named `audit_sales`, `audit_sale_items`, or `audit_customers`, all calling `public.audit_trg()`.
- `audit_trg()` is SECURITY DEFINER with `search_path = pg_catalog, public`.
- For each event, it inserts the table name, operation, row ID, and full `to_jsonb(OLD)` / `to_jsonb(NEW)` snapshots into `public.audit_log`. INSERT stores the new row; DELETE stores the old row; UPDATE stores both.
- `audit_log.actor` defaults to `auth.uid()`; event time defaults to `now()`. The trigger itself does not explicitly set actor.
- `audit_log` has RLS enabled, zero client-facing RLS policies, and no SELECT privilege for `anon` or `authenticated`; `service_role` has SELECT. With current ordinary API-role grants and RLS, direct client reads are default-denied. This catalog result is not a test of every privileged RPC or service-role path.

### Implications for receipt-RPC design and baseline

1. Preserve the audit trigger and function in the staging baseline. The receipt RPC's inserts will generate audit rows automatically; do not duplicate audit writes in the new RPC unless a separately reviewed requirement emerges.
2. Include `audit_log` schema, grants, RLS state, and the trigger function in the sanitized schema manifest.
3. Treat `old_row` and `new_row` as potentially sensitive full-record snapshots. Do not expose them through a new client-facing function, logs, or diagnostics. Any future audit viewer must apply explicit actor/organization authorization and field minimization.
4. Verify in staging that rejected receipt operations produce no audit rows, successful create produces the expected sales/customer/item audit events, and a transaction rollback removes both business writes and their trigger-generated audit rows.
5. Review retention and privileged operational access separately; no retention policy or row-level content was inspected in this pass.

### Status

Only trigger/function definitions, table metadata, defaults, RLS state, and effective table privileges were inspected. No audit-log rows or business rows were read. No SQL/DDL/DML/RPC write, grant or policy change, frontend edit, merge, or deployment was performed.

## 31. Staff/guard login and organization reporting authorization review (read-only, 2026-12-13)

### Staff and guard code-login flow

The active `staff-login` and `guard-login` Edge Functions were read from the live project. Both are intentionally configured with gateway `verify_jwt=false`, accept POST only, normalize Persian/Arabic numerals, call a server-side RPC using the service-role client, and return a one-time magic-link token hash only after the database RPC reports a valid identity. The handlers do not expose the service-role key. Their database RPCs are not executable by `anon` or `authenticated` according to effective function-privilege checks; the Edge Function's service-role client is the intended caller.

The database functions `public.staff_login` and `public.guard_login` both:
- require a 4–8 digit code and a valid organization invite code;
- compare stored bcrypt/crypt hashes without returning the hash;
- require an active staff code linked to an approved membership, or an active guard record with a user ID;
- apply a per-IP failure threshold of 5 and an organization-level threshold (40 for staff, 20 for guards), setting a 10-minute lock;
- return only the user ID and display name on successful validation, after which the Edge Function creates a magic link.

The backing `staff_codes` and `staff_login_fails` tables have no SELECT privilege for `anon` or `authenticated`; their policies were not found in the selected policy inventory. No staff code, hash, PIN, email, user row, or login-failure row was read.

### Login hardening and operational caveats

1. Both Edge Functions derive the IP key from the first value of the request's `x-forwarded-for` header. The source inspection does not establish whether the deployed ingress reliably overwrites/sanitizes this header. If a client can choose it, per-IP throttling can be evaded by rotating spoofed values; the organization-level threshold remains a separate control. Verify ingress header behavior and prefer a platform-trusted client-IP signal before changing implementation.
2. Successful staff/guard authentication clears the IP failure key but does not clear the corresponding organization-level failure key. This means separate failed attempts can accumulate across users until the organization-level lock threshold is reached. This may be intentional brute-force protection, but it can also create a temporary organization-wide login denial after repeated mistakes. Product owner should choose whether a successful organization login should reset or decay the org counter; do not change it without a tested policy.
3. Four-digit codes remain within the accepted 4–8 digit range. Bcrypt protects stored values, but low-entropy codes require effective online throttling, lockout observability, and a trusted IP signal. Staging tests should cover concurrent failures, lock expiry, valid login during/after lock, org-code guessing, and whether lockout can be triggered by an unrelated client.
4. The Edge Functions return the one-time `hashed_token` to the client as part of the magic-link flow. Confirm the client immediately exchanges it through the intended Supabase Auth verification route, does not log it, and does not persist it longer than needed. No token was generated or inspected during this audit.

These are hardening and abuse-resistance concerns, not evidence that an attacker has bypassed authentication. No login RPC was invoked and no login attempt was made.

### Organization reporting and sensitive organization fields

Read-only function-definition and ACL review covered `org_live_dashboard`, `org_sales_report`, `org_sales_summary`, `acc_org_report`, `branch_sales_summary`, `org_leaderboard`, and `drv_report`, plus their authorization helpers.

- `org_sales_report` and `acc_org_report` require an authenticated organization administrator or accountant; the former also checks the reports subscription gate.
- `org_sales_summary` requires an authenticated organization administrator.
- `branch_sales_summary` requires an approved branch/area manager and restricts output to branches assigned to that manager.
- `org_live_dashboard` permits organization administrators and branch/area managers; its seller/branch aggregates are filtered through `app_private.can_access_org_branch`, which grants managers only assigned branches.
- `org_leaderboard` requires approved organization membership and a separate visibility decision: organization-wide visibility, administrator status, or individual manager approval. The manager-list function is administrator-only.
- `drv_report` delegates authorization to `app_private.drv_money_ok`, which permits only an authenticated organization administrator or accountant, and limits the date range to 92 days.

No reporting RPC was invoked and no report/business rows were read. These checks support the intended role/branch boundaries at function-definition level; full cross-role and cross-branch negative tests remain required in staging.

A material correction to the earlier organization-profile concern: although the `organizations_select_approved` RLS policy allows approved members to select their organization row, column-level privilege checks show that `authenticated` does **not** have SELECT privilege on `invite_code`, `leaderboard_visible`, `legal_name`, `economic_code`, `national_id`, `phone`, or `address`. Ordinary authenticated clients do have column SELECT privilege on `id`, `name`, `base_currency`, and `created_at`. Therefore the broad row policy alone does not establish exposure of those sensitive columns under current column ACLs. Preserve these column grants in the baseline and add a staging negative test to ensure sensitive columns remain unreadable to ordinary members. No organization row values were read.

### Status and safety

This section is based on live Edge Function source, PostgreSQL function definitions, effective function/table/column privileges, and RLS policy metadata. No login was attempted, no RPC was invoked, no staff/guard code or hash was read, and no business or organization row content was selected. No SQL/DDL/DML, grant, policy, Edge Function, frontend, migration, merge, or deployment was changed.

## 32. Reconciled schema inventory and archived-schema advisory verification (read-only, 2026-12-13)

### Live schema inventory snapshot

A catalog-only inventory was taken across all non-system schemas. It records object shape and security metadata, not business-row contents.

- 142 base tables, 3 views, 0 materialized views.
- 457 constraints, 297 indexes, 32 non-internal triggers.
- 54 RLS policies, 13 enum types, 9 sequences, and 359 functions across non-system schemas.
- Schema distribution:
  - `public`: 60 tables; all 60 have RLS enabled.
  - `app_private`: 2 tables; both have RLS enabled.
  - `auth`: 27 tables; 16 RLS-enabled (managed Supabase Auth schema; do not treat as application-owned migration scope).
  - `storage`: 10 tables; all 10 RLS-enabled.
  - `bak_20261120`: 34 archived tables; none has RLS enabled.
  - Remaining managed schemas include `cron`, `net`, `realtime`, `extensions`, `vault`, and `supabase_migrations`.
- Seven installed extensions and versions: pg_cron 1.6.4, pg_net 0.20.4, pg_stat_statements 1.11, pgcrypto 1.3, plpgsql 1.0, supabase_vault 0.3.1, uuid-ossp 1.1.

The live Supabase migration ledger contains exactly 69 entries, from `20261106170031` through `20261207180840`. This is a confirmed database ledger count; it is not proof that all corresponding migration source files exist in the Git repository or that replaying them against an empty database is safe.

### Reconciliation of the 34-table archived-schema RLS advisory

The Supabase table-list advisory described the 34 tables in `bak_20261120` as fully exposed to `anon` and `authenticated`. That wording is not supported by the effective privilege catalog.

A fresh per-table check was run for all 34 archived tables and the roles `anon`, `authenticated`, and `service_role`. For every table and all three roles:
- schema `USAGE` on `bak_20261120` is false;
- table `SELECT`, `INSERT`, `UPDATE`, and `DELETE` privileges are all false;
- RLS is disabled, but the roles cannot reach the tables through ordinary schema/table privileges.

Therefore the advisory correctly identifies disabled RLS as a schema-hardening condition, but its claim that these tables are fully exposed to ordinary Supabase client roles is a false positive under the currently inspected ACLs. This is not evidence of public data exposure. The archived tables should remain inaccessible; do not add grants or policies and do not blindly enable RLS. Re-check effective ACLs if schema ownership, grants, or API exposure changes.

### Baseline completeness and remaining blockers

This inventory is a structural snapshot, not a restorable schema dump. It does not yet contain complete executable DDL for every object, ownership and ACL statements in replay order, all policy expressions and trigger/function dependencies in a self-contained bundle, managed Auth configuration, Edge Function source/deployment configuration, cron command bodies with secrets safely redacted, or secret-name/integration dependency inventory.

The 69-entry ledger also needs a source reconciliation against repository SQL history before replay can be considered. Historical SQL files may already be represented by the live ledger or may be reference/deferred scripts; filenames and version labels alone are not sufficient to classify them.

### Safe next implementation boundary

1. Preserve this inventory as the baseline index, not as a claim of restorable backup.
2. Reconcile each of the 69 ledger entries to an exact repository source file or explicitly mark it unavailable/reference-only/deferred.
3. Obtain a genuine schema-only export using a supported Supabase/PostgreSQL dump path, with no business rows, Auth credentials, secrets, or Storage objects. If the current connector cannot provide such an export, use an approved local Supabase CLI workflow; do not attempt filesystem or shell access through SQL.
4. Restore the sanitized schema into a disposable isolated Postgres/Supabase environment and compare object counts, constraints, indexes, policies, grants, triggers, and function definitions against this live catalog snapshot.
5. Only after parity is demonstrated, implement and test the receipt RPC in that isolated environment.

### Status and safety

All checks in this section were read-only PostgreSQL catalog queries, the migration ledger, and table/schema privilege checks. No table contents were selected, no archived data was read, and no SQL/DDL/DML, grant, policy, migration, project branch, Edge Function, frontend, merge, or deployment was changed.

## 33. Repository SQL source-to-ledger reconciliation (read-only, 2026-12-13)

The default-branch recursive Git tree contains nine SQL files under `sql/` and no `supabase/migrations/` directory. Each SQL file was read from the repository; the live ledger contains 69 entries. The nine files are not a complete migration history and must not be replayed as a batch.

### File classification

| Repository SQL file | Classification from its own header and live-ledger comparison |
|---|---|
| `v57-temp-branch-sale.sql` | Candidate source for live ledger entry `20261120093518 v57_temp_branch_sale`; verify full object parity before treating as replayable. |
| `v59-hardening.sql` | Ambiguous historical hardening source. The live ledger has `20261110005817 security_hardening_2026_11_10`, but the live catalog does not contain the `sales_clamp_sold_at` function/trigger described by this file. Do not equate the ledger row with successful application of every statement in this file. |
| `v63-guard-code-login.sql` | Candidate source for `20261122135541 v63_guard_code_login`; verify function/table parity before replay. |
| `v65-edit-org-sale.sql` | Candidate source for `20261122161737 v65_edit_org_sale`; verify function/column parity before replay. |
| `v66-manager-edit-sale.sql` | Candidate source for `20261122165401 v66_manager_edit_sale`; verify function/column parity before replay. |
| `v67-accounting-edit-and-doors.sql` | Candidate source for `20261122172423 v67_accounting_edit_and_doors`; verify function/table parity before replay. |
| `v68-gate-settings-REFERENCE.sql` | Explicit reference-only file; its header says the described objects already existed on the live database and the file does not need execution. Ledger includes `20261122173851` for v68 exchange/gate-settings fixes. |
| `v69-AFTER-DEPLOY-lock-old-edit-functions.sql` | Explicit deferred post-deploy action; its header says it has not yet been run and must wait until all devices are updated. No matching revoke/lock migration is in the 69-entry ledger; old edit functions remain executable by authenticated. Do not run until client compatibility and rollout are verified. |
| `v69-REFERENCE-fixes-exchange.sql` | Explicit reference-only contract, not executable migration source. It documents live v68/v69 exchange changes; corresponding ledger entries `20261122173851` and `20261122190646` exist. |

### Reconciliation outcome

- Five files have plausible direct source-to-ledger matches by version/name: v57, v63, v65, v66, v67. These are historical sources, not permission to reapply.
- The v59 hardening file is not reconciled: a similarly timed security-hardening ledger row exists, but the expected timestamp-clamp object is absent from the current catalog. Possible explanations include a partial/different migration source, later removal, or drift; the available evidence does not distinguish them.
- Two files are reference-only (v68 and v69 exchange reference).
- One file is explicitly deferred (v69 post-deploy revokes) and remains outstanding until a safe client rollout.
- The repository does not contain source files for the other live ledger entries. Some may have been created in the Supabase SQL editor or are otherwise absent from Git; do not infer missing objects or fabricate migration source from names alone.

### Next reconciliation gate

Before a disposable restore can be considered reproducible, obtain the exact source for every ledger entry or explicitly document its absence and reconstruct only from a reviewed schema-only export. The v59 mismatch and the v69 deferred revokes are separate issues: neither should be silently folded into the receipt-RPC migration.

### Status

Repository tree, nine SQL file contents, migration ledger, and previously inspected live catalog definitions were compared read-only. No SQL file was executed, no migration was applied, and no database or repository application code was changed.

## 34. Complete ledger coverage, safe schema-export method, and restore gate (read-only research, 2026-12-13)

### Ledger coverage status

The live ledger has 69 versions. The default-branch Git tree contains only nine SQL files and no `supabase/migrations/` directory. Of those nine:
- Five are plausible source matches by version/name (v57, v63, v65, v66, v67).
- One is an unresolved v59 hardening mismatch.
- Two are explicitly reference-only (v68 and v69 exchange reference).
- One is an explicitly deferred post-deploy action (v69 old-edit-function revokes).

The other 60 ledger entries have no matching migration source file in the default-branch tree. A targeted GitHub code search for two early ledger identifiers/names and one later v50 feature label returned no indexed matches. This is not exhaustive proof that the files never existed on any historical branch or in an external archive; historical branch/source recovery remains open. Do not generate fake migrations from ledger names.

### Supported export route

Current Supabase CLI documentation confirms:
- `supabase db dump --remote` runs `pg_dump` against the explicitly selected remote target.
- The default dump is schema-only: it does not include table data or custom roles unless `--data-only` or `--role-only` is explicitly requested.
- The dump excludes Supabase-managed schemas (including `auth`, `storage`, and extension-created schemas) by default.
- `--schema` can narrow the schemas included; it does not automatically add excluded managed schemas back.
- `db pull` is a different workflow: it creates a migration and may add a migration-history row to record the remote baseline. Avoid using it as a casual export step against production because it changes local files and may update remote migration history.
- The documented existing-project workflow requires Supabase CLI, a Docker-compatible runtime for local diff/restore workflows, remote project linking, and the database password.

For this project, the safe first export should be a reviewed schema-only dump of application-owned schemas such as `public`, `app_private`, and (if needed for archival documentation) `bak_20261120`. Managed-schema customizations and extension-owned objects need a separate explicit inventory; do not assume the default dump includes them. Do not request data-only or role-only output. Do not commit credentials, connection strings, `.env`, JWT secrets, Auth users, Storage objects, or business rows.

A future local restore must also account for target default privileges: Supabase documents that restored objects inherit the target project's default grants. A schema dump alone therefore does not guarantee ACL parity. Reconcile grants and default privileges before running any restore, and verify effective privileges after restore. Never paste the production database password into chat or a GitHub file.

### Cost and device constraints

A Supabase development branch can incur hourly compute charges; it is not the default path under the project's zero-budget constraint. The existing `us-app` Supabase project is inactive and is not an available staging target. A disposable local stack on the Windows laptop is the preferred zero-incremental-platform-cost option only if Docker-compatible runtime and sufficient disk/RAM are available. Android alone is not a suitable host for the full Supabase local stack. GitHub Actions can run automated tests, but it does not create a faithful Supabase restore unless a complete schema baseline and managed-service configuration are supplied.

### Next gate and stop conditions

1. Recover missing historical SQL from accessible Git branches/commit history or mark each unavailable; preserve the distinction between source, reference, and deferred scripts.
2. Use the supported schema-only dump route only after the project owner performs the authenticated CLI step locally. Review the generated file before adding it to Git.
3. Build a disposable local restore and compare the schema, constraints, indexes, policies, grants/default privileges, functions, triggers, extensions, and required managed-schema customizations against the live inventory.
4. If local Docker is unavailable, stop before creating any paid Supabase branch; report the exact blocker rather than spending budget or changing production.
5. Only after a clean restore and actor/scope tests should receipt RPC implementation begin.

### Status

This section is a research/runbook record based on the live 69-entry ledger, repository tree/code-search results, and current official Supabase CLI documentation. No CLI command was run against the user's project, no export file or credentials were obtained, no migration history was changed, and no database branch/project was created. No production SQL/DDL/DML, grant, policy, frontend, Edge Function, merge, or deployment was changed.

## 35. Repository chronology and historical-source recovery boundary (2026-12-13)

A direct GitHub API check establishes that the repository was created at `2026-11-21T22:49:26Z`; the oldest commit currently reachable through the repository's commit listing is `ac773f1ccec97c725f6e7227357cff81f12e5ca5`, dated `2026-11-21T22:54:28Z`. The live Supabase migration ledger begins on `2026-11-06`.

This explains an important part of the source gap:
- 36 of the 69 live ledger entries predate repository creation. Their absence from this repository is expected and cannot be treated as evidence of accidental deletion from Git.
- The remaining 33 ledger entries are dated on/after repository creation. The current default branch still contains no `supabase/migrations/` directory and only the nine SQL files classified in sections 33–34.
- The repository currently exposes 13 branches. A direct recursive tree check of the receipt-spec, sale-idempotency-audit, and lease-renewal branches found the same nine SQL files and no additional migration archive. The other currently listed branches do not provide a named migration/archive branch.
- The reachable default-branch commit listing returned 37 commits, with the oldest dated just after repository creation. No older repository commit page was available through that endpoint.

Conclusion: the 36 pre-repository migration sources must be recovered from the original operator's SQL editor exports, backups, local files, or another independent archive—not reconstructed from Git. For the 33 later ledger entries, the current Git evidence is still incomplete; investigate commit-level file history and deployment/operator archives before declaring the scripts permanently unavailable. Never replay any recovered file until its exact contents and relationship to the live ledger/catalog are verified.

This is a chronology/evidence clarification only. No database or production resources were changed.
