# Sale operation idempotency and authorization audit

**Status:** design/audit only. Read-only review of current production function definitions. Not an executable migration and not authorization to change production.

Project: hdblioqfcudgkgdfwnlh. Review date: 2026-12-13.

## Executive finding

The offline queue must not treat every sale-related action as one generic save operation. The live database exposes different authorization and business-rule paths, with different side effects and return values. None of the reviewed sale RPCs writes a durable operation receipt keyed by a client-generated operation ID and payload hash.

A queue integration must preserve each existing business path, add replay protection transactionally, and never broaden RLS to compensate for an RPC permission mismatch.

## Current RPC inventory (read-only)

| Operation | Current path | Security | Observed behavior and queue implication |
|---|---|---|---|
| Create or edit sale | save_sale(jsonb,jsonb,jsonb) | INVOKER | One RPC performs both insert and update based on sale ID existence. It upserts customer before full sale/customer scope validation, deletes and recreates sale items, and returns only sale UUID. Not a safe generic idempotent queue contract. |
| Seller edit of organization sale | edit_org_sale, edit_org_sale_v2 | DEFINER | Separate seller authorization, 24-hour window, invoice/return/period restrictions; replaces items. No operation receipt or expected sale revision. |
| Manager/accountant edit | edit_org_sale_manager_v2 | DEFINER | Requires admin/accountant access and reason; may update customer, invoice revision, sale-fix requests, and send notification. These side effects must be replay-safe as one transaction. |
| Request return | request_return | DEFINER | Creates a new return UUID and return-item rows; seller/manager status differs. No client operation ID or duplicate-request receipt. |
| Exchange | exchange_sale + app_private._exchange_apply | DEFINER | Creates return/exchange record; manager path may create a new sale immediately, seller path waits for review. _exchange_apply locks the return row and returns existing exchange sale if already applied, but outer request has no operation receipt. |
| Review return | review_return | DEFINER | Locks pending return and changes status; may apply exchange and notify seller. Repeated review is rejected after status changes, but response-loss reconciliation is not represented by an operation receipt. |
| Issue invoice | issue_invoice | DEFINER | Allocates invoice number when absent and returns invoice snapshot. Function reads sale without an explicit row lock before allocating/updating; concurrent first issuance deserves a dedicated serialization test. |
| Delete/void | delete_sale, sale_delete_own | INVOKER / DEFINER | Different authorization models and return shapes. Void is a state transition, not physical delete; queue must not retry blindly after an unknown result. |

## Important authorization and data-integrity observations

1. Keep create and edit separate. save_sale is SECURITY INVOKER and its current RLS contract supports authorized creates but does not provide general organization edit rights. Organization sale UPDATE and sale_items DELETE policies are narrower. Do not broaden RLS to make this a universal edit endpoint.
2. Validate scope before side effects. save_sale performs customer upsert before all sale/customer scope relationships have been validated by the function. A replacement create RPC must validate actor, personal workspace or organization membership, branch, and customer scope before writing any customer or sale row.
3. Do not use invoice_rev as a general sale revision. It is an invoice revision counter, incremented by the manager edit path only when an invoice exists. A future compare-and-swap edit contract needs its own sale revision.
4. Preserve business-specific paths. Seller edit, manager edit, return, exchange, invoice issuance, and voiding have distinct authorization and business rules. They should not be collapsed into a single SECURITY DEFINER queue RPC.
5. Treat notification as a transactional side effect. Manager edit and return/exchange flows may notify users. Replayed requests must not duplicate business state or notifications. If notifications are emitted transactionally through database functions, the operation receipt and outbox/deduplication key must be committed with the business change.

## Required operation envelope

Every queued mutation should carry immutable fields:
- operation_id: client-generated UUID, unique per logical user action.
- operation_kind: explicit allow-listed value such as sale_create, sale_edit_personal, sale_edit_org_seller, sale_edit_org_manager, return_request, exchange_request, return_review, invoice_issue, sale_void.
- actor_user_id: derived from auth.uid() on the server; never trusted from client payload.
- scope_type and scope_id: validated against authenticated actor and target record.
- target_id: sale/return ID as appropriate.
- payload_hash: server-computed SHA-256 over a canonical envelope including operation kind, actor, scope, target, and ordered business payload.
- expected_revision: required for edits once a dedicated sale revision exists.

The server must reject a replay where the same actor and operation ID arrive with a different operation kind, target, scope, or payload hash. A matching replay returns the exact previously committed result.

## Transaction contract

1. Authenticate and derive actor from auth.uid().
2. Validate operation kind, target, actor authorization, scope, branch, customer relationship, and business rules before side effects.
3. Reserve a unique receipt keyed by (actor, operation_id) in the same transaction as the business mutation.
4. If a matching receipt already exists, return its stored result without repeating writes or notifications.
5. If the receipt exists but its immutable envelope/hash differs, return a conflict requiring review.
6. Apply business mutation and any dependent rows/notification outbox records.
7. Store exact result (including created IDs/status/revision) and commit atomically.
8. Any exception must roll back both receipt reservation and all business side effects.

A unique constraint must serialize concurrent duplicate submissions. Do not acknowledge success based only on sale ID existence.

## Minimum disposable-staging test matrix

| Scenario | Expected result |
|---|---|
| Same operation ID + same payload, sequential replay | Same stored result; one business mutation |
| Same operation ID + same payload, concurrent requests | One mutation; both callers receive same committed result |
| Same operation ID + altered payload | Conflict; no second mutation |
| Same operation ID reused for another operation kind or target | Conflict; no second mutation |
| Lost response after database commit, then replay | Exact receipt returned; no duplicate rows/notifications |
| Failure after receipt reservation but before business write | Entire transaction rolls back; retry can safely proceed |
| Failure after business write but before receipt finalization | Entire transaction rolls back |
| Unauthorized actor or wrong personal/org scope | Rejected before customer, sale, return, or notification side effects |
| Customer from another workspace/membership | Rejected; no customer mutation |
| Edit with stale expected revision | Conflict; original sale/items unchanged |
| Two concurrent invoice issue calls | One stable invoice number for the sale; no overwritten/orphaned assignment |
| Duplicate return/exchange request | One logical request; no duplicate refund quantities or exchange sale |
| Replayed manager edit | No duplicate notification or duplicate customer mutation |
| Account switch while queued | Old owner's operation is never dispatched under new actor |

## Explicit implementation gates

- First inspect frontend call sites and payload contracts for every RPC listed above.
- Design separate receipt-aware wrappers per operation family; do not silently change existing RPC semantics.
- Add a dedicated monotonic sale revision before compare-and-swap edit support; leave invoice_rev as invoice-only.
- Add an outbox/deduplication design for notifications if the current notification mechanism cannot guarantee exactly-once logical delivery.
- Prove the contract in a disposable staging project with concurrency and failure injection.
- Review grants, SECURITY DEFINER search paths, and authorization helpers for every new RPC.
- Only after staging evidence, prepare a separate migration proposal for explicit user review.

## Safety boundary

This review used read-only catalog/function-definition queries. No SQL migration, DDL, DML, RLS policy, RPC invocation, merge, or deployment was performed. Active frontend public/index.html v103 and the live Supabase project remain unchanged.
## Frontend call-site trace in active main index

A read-only fetch of public/index.html on main confirmed APP_VER = 103. The following call-site split is important for implementation planning:

- Sale create/save path: the main form calls save_sale through the local queue flush. The queue's flush path sends the sale row, items, and customer snapshot. The success/queue state therefore needs exact server receipt reconciliation; current sale-ID existence checks are not payload proof.
- Organization seller/manager edit: the edit form calls edit_org_sale_v2 or edit_org_sale_manager_v2 directly and explicitly refuses to proceed offline. It is not currently queued.
- Return request: calls request_return directly; it is not currently queued.
- Return review: calls review_return directly; it is not currently queued.
- Exchange: calls exchange_sale directly; it is not currently queued.
- Invoice issue: calls issue_invoice directly; it is not currently queued.
- Void: personal sales call delete_sale; organization sales call sale_delete_own directly. These are not queued.

### Consequence for rollout

The first safe integration boundary is the existing sale-create queue path only, with an explicit create-only server contract and exact receipt. Do not silently add edits, returns, exchanges, invoice issuance, review, or voiding to the offline queue. Each requires its own operation semantics, UI recovery behavior, and staging tests before it can be queued.

The frontend trace was read-only; no active index file was modified.

## Section 30 — function execution ACL and private-schema exposure (read-only, 2026-12-13)

### Catalog facts

- `public` and `app_private` both grant schema USAGE to `authenticated`. `anon` has no USAGE on `app_private`.
- Eight `app_private` functions are executable by `authenticated`: `acc_norm(text)`, `can_access_org_branch(uuid,uuid)`, `can_view_gate(uuid,uuid)`, `gate_device(uuid)`, `is_approved_org_member(uuid)`, `is_org_accountant(uuid)`, `is_org_admin(uuid)`, and `notif_scan_extra(boolean)`.
- The first seven are normalization or actor-scoped authorization/data helpers. Their direct-call exposure should be considered when deciding whether `app_private` belongs in PostgREST's exposed schema list; schema USAGE alone does not prove that PostgREST exposes it.
- `app_private.notif_scan_extra(boolean)` is SECURITY DEFINER, has a fixed `search_path`, and its function ACL includes PUBLIC EXECUTE (therefore also authenticated). Its implementation scans seller sales aggregates and may call `app_private.push_soft` to send notifications when `p_dry=false`; the argument defaults to false.
- This function was not invoked during the audit because a non-dry invocation can send real notifications. No test was run that could create user-visible side effects.
- Four public functions have anon EXECUTE: `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`. Their input validation and response minimization remain separate negative-test items; their presence alone is not proof of exploitability.
- The catalog confirms `audit_log` has RLS enabled, zero policies, and no SELECT privilege for anon or authenticated. This is default-deny for ordinary client roles. The table stores audit snapshots via triggers; retention and privileged-reader access still need review.

### Risk interpretation and next controls

1. Treat `notif_scan_extra` as a priority ACL review. Verify Supabase/PostgREST exposed schemas and the exact pg_cron job execution identity. If it is API-reachable, ordinary authenticated clients should not be able to trigger a global notification scan. Keep the scheduled execution path working while restricting interactive execution to the minimum role.
2. Keep `app_private` out of exposed API schemas unless there is a documented requirement. If currently exposed, assess the seven helper functions for information leakage and remove unnecessary direct grants only after confirming policy dependencies.
3. In disposable staging, test each intended helper under two unrelated authenticated users and verify it returns only actor-scoped results. Test the notification scanner only with a mocked/no-op push function or isolated test data.
4. For the four anon-callable public functions, add invalid, expired, revoked, cross-organization and rate-limit tests as applicable. Do not blanket-revoke until legitimate unauthenticated invite/bridge flows are traced.
5. Preserve `audit_log` default-deny. Review any privileged audit-feed RPC separately for organization membership, field minimization, and retention.

### Scope boundary

This section is based on catalog ACLs, schema privileges, and function definitions only. PostgREST exposed-schema configuration and cron command bodies were not established in this query. No function was invoked, no grant or schema setting was changed, and no production DDL/DML, merge, or deployment occurred.


## Section 31 — notification scanner scheduling reconciliation

- The active pg_cron job `notif-scan-extra` runs `select app_private.notif_scan_extra()` on schedule `10,40 * * * *`. The function's default argument is `false`, so this is the intended scheduled non-dry execution path.
- This confirms there is a legitimate scheduler caller; it does not justify broad interactive EXECUTE permission. The function ACL/schema grants should be narrowed only after confirming the scheduler owner and Supabase API exposed-schema configuration.
- Attempts to read `pgrst.db_schemas` and `pgrst.db_extra_search_path` through current database settings returned NULL. Therefore whether `app_private` is exposed through PostgREST remains unknown; schema USAGE plus EXECUTE is a database privilege fact, not proof of API reachability.
- No cron job was changed, no scanner was invoked, and no notification was sent. Follow-up should verify the effective PostgREST exposed-schema setting from the Supabase project configuration, then test direct RPC reachability in isolated staging before any ACL change.


## Section 32 — Supabase security advisor reconciliation (2026-12-13)

A fresh Supabase security issue scan completed successfully. It reported:

- Four anon-callable SECURITY DEFINER public RPCs: `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`. These match the previously catalogued unauthenticated entry points. They are not automatically defects; each has a legitimate unauthenticated use case candidate, but must pass negative tests for invalid/expired/revoked/cross-org tokens, response minimization, and abuse limits. Supabase explicitly confirms they are reachable as `/rest/v1/rpc/*` endpoints.
- 166 authenticated-callable SECURITY DEFINER functions. This is a broad inventory warning, not 166 confirmed vulnerabilities. Each function needs actor/scope authorization review; blanket revocation would likely break application features.
- Leaked-password protection is disabled in Supabase Auth. This is an account-security hardening item, separate from the sale receipt feature; enablement requires compatibility and product-owner review.
- `pg_net` is installed in `public`, producing an extension-placement warning. Moving it can affect existing scheduled/network calls and must be planned separately.
- One mutable-search-path warning: `app_private.drv_day_start(date)`. Targeted inspection shows it is SECURITY INVOKER, owned by postgres, has no explicit EXECUTE grants beyond owner, and has no function-level search_path setting. This is lower priority than a SECURITY DEFINER function but should be fixed in a reviewed migration if it remains in use.

### Correction and interpretation

The earlier broad inventory found all 223 SECURITY DEFINER functions had a configured search_path. The fresh advisor result identifies one separate INVOKER function with mutable search_path; therefore the precise statement is: all 223 SECURITY DEFINER functions in that inventory had a configured search_path, but not every function in the database does.

### Safety boundary

This was a read-only Supabase advisor and catalog review. No password setting, extension, function, grant, schema, migration, production data, merge, or deployment was changed.


## Section 33 — unauthenticated RPC implementation review (read-only, 2026-12-13)

### 1) `public.acc_ingest(uuid,text,jsonb)`

- SECURITY DEFINER; fixed search_path; anon and authenticated EXECUTE.
- Authenticates possession of an organization-specific bridge key using `crypt(p_key, acc_bridge.key_hash)`; no user JWT identity is required by design.
- Limits one payload to 500 rows and nested items to 80; input text is bounded; invalid keys increment a lockout counter.
- The lockout bucket is derived from organization UUID plus request IP (`cf-connecting-ip`, falling back to last `x-forwarded-for` value). Ten failures produce a ten-minute lock.
- Risk: an unauthenticated caller who knows/guesses an organization UUID can intentionally consume that organization's IP bucket and temporarily deny legitimate accounting ingestion from the same apparent IP. Trustworthiness of forwarded-IP headers depends on the Supabase gateway/proxy; do not assume client-supplied headers are authoritative.
- The function returns an `unmapped` seller-label list after successful ingestion. Review whether returning the whole accumulated list is necessary; it can grow independently of the current batch.
- No bridge keys, hashes, customer rows, invoice rows, or IP values were queried. No RPC invocation was performed.

### 2) `public.guard_request_submit(text,text)`

- SECURITY DEFINER; fixed search_path; anon and authenticated EXECUTE.
- Requires a valid, unrevoked, unexpired guard invite with remaining uses; locks invite row; name length 2–40; caps pending requests at 15; increments use count only for a newly inserted request.
- Notification delivery is best-effort and errors are swallowed.
- On success, returns organization name and `organizations.invite_code`. This may be intentional for the guard onboarding flow, but it is a second credential-like value disclosed to any holder of a valid guard invite. Confirm the product requirement and whether returning it is necessary.
- Duplicate pending name returns success and the same organization metadata without consuming another use. Verify this is intended and does not permit unwanted name enumeration.

### 3) `public.invite_peek(text)`

- STABLE SECURITY DEFINER; fixed search_path; anon and authenticated EXECUTE.
- Returns only metadata for a valid bearer token: invite kind, role, organization name, expiry; for guard invites it also returns organization invite code.
- Invalid, expired, revoked, or exhausted tokens return only `{ok:false}`.
- Invite generation uses 12 characters from a 32-character alphabet, derived from UUID random bytes: nominal 60 bits of token space. Tokens are unique-indexed, expire within configured limits, and use counts are bounded. This is a bearer-token design; avoid logging or exposing tokens.
- Because `invite_peek` returns the organization invite code for guard tokens, treat it as deliberate credential disclosure pending product-owner confirmation, not as proven exploitability. Confirm that the organization code is not sufficient to join as a seller/manager or access another workflow.
- No invite token or organization code was read.

### 4) `public.log_client_error(integer,text,text)`

- SECURITY DEFINER; fixed search_path; anon and authenticated EXECUTE.
- Rejects blank messages, bounds source to 120 chars and message to 300 chars, inserts `auth.uid()` (null for anon), and has a global cap of 200 rows/hour plus probabilistic deletion older than 14 days.
- Risk: global cap is shared by all clients; unauthenticated callers can consume the quota and suppress diagnostic reporting. Message/source content can still contain secrets or personal data if the frontend sends them; add client-side redaction and server-side retention controls.
- No error-log rows were read or inserted.

### Findings and test priorities

- No direct unauthorized data extraction was demonstrated. The four functions use explicit token/key gates or bounded diagnostic ingestion.
- Highest priority: verify forwarded-IP trust and isolate rate limits for `acc_ingest`; confirm whether guard invite flows intentionally disclose organization invite code; make client-error quotas resistant to single-source exhaustion and redact PII/secrets.
- Staging negative tests: malformed key; wrong org/key pairing; repeated failures across IP/header variants; oversized arrays; expired/revoked/used invite; guard invite replay and duplicate name; token from org A against org B; guard code cannot be used to join as seller/manager unless explicitly intended; anonymous error-log quota abuse and payload redaction.
- Preserve the existing legitimate unauthenticated workflows until client usage and intended behavior are confirmed.

### Scope boundary

Definitions, ACLs, constraints, indexes and helper functions were inspected only. No test RPC was invoked, no production rows were read, no credentials were retrieved, and no function, grant, setting, data, migration, deployment or merge was changed.


## Section 34 — returns and commission payment authorization review (read-only, 2026-12-13)

### Return authorization chain

- `app_private._return_auth(uuid)` is SECURITY DEFINER with fixed search_path and EXECUTE restricted to postgres. It requires `auth.uid()`, finds only completed sales, and distinguishes personal owner, approved organization seller, or user with branch access.
- `public.request_return(uuid,text,jsonb)` is SECURITY DEFINER and authenticated-executable. It delegates actor/sale authorization to `_return_auth`; personal owner requests are immediately marked `completed`, authorized org branch managers are marked `approved`, and the seller's org request is `requested`.
- `public.return_context(uuid)` also delegates to `_return_auth` before returning sale and item return context.
- `public.review_return(uuid,text)` requires an authenticated actor, locks the return row, accepts only approve/reject, and requires organization branch access before changing a pending request. It cannot review personal returns through this path.
- `app_private._exchange_apply(uuid)` has EXECUTE only for postgres, not authenticated. It is called from the SECURITY DEFINER review path after approval; it locks the return row and avoids duplicate exchange-sale creation when `exchange_sale_id` already exists.

### Quantity and amount integrity — important trigger coverage

- The apparent absence of quantity/amount checks in the PL/pgSQL body of `request_return` is mitigated by database triggers on `sale_return_items`.
- BEFORE INSERT trigger `trg_check_return_quantity` locks the relevant sale item (or sale row for non-item returns), totals existing requested/approved/completed returns, and rejects quantity/amount exceeding the original sale. This serializes concurrent inserts on the same item/sale.
- BEFORE INSERT OR UPDATE trigger `trg_check_return_amount` enforces `refund_total_minor = round(quantity * unit_refund_minor)`.
- Composite foreign keys bind return items to the same sale and sale item; unique (return_id, sale_item_id) prevents duplicate non-null sale item within one return.
- Crucial scope check: authenticated has SELECT and INSERT on `sale_returns` and `sale_return_items`, but no UPDATE or DELETE. RLS policies permit only authorized request inserts and scoped reads; no client update route bypasses the INSERT-only quantity trigger.
- Therefore, do not report the missing inline quantity check as a confirmed defect. The trigger-backed design is a positive control; include tests for concurrent over-return, null sale_item_id amount cap, exact boundary, and trigger behavior in staging.

### Commission payment authorization

- `public.create_commission_payment` requires authenticated actor to be an approved accountant in the specified organization; recipient must be an approved seller in the same organization; optional branch assignment is verified. Amount must be positive, currency syntax valid, and date range ordered. Composite FKs bind organization/membership/branch.
- `public.confirm_commission_receipt(uuid)` requires authenticated actor and updates only a pending organization payment belonging to that actor's approved seller membership. It records actor and confirmation time; repeat confirmation or cross-user payment ID fails with the same generic error.
- Table RLS exposes organization payment reads only to accountant, authorized branch manager, or the specific recipient seller. Authenticated has no direct UPDATE/DELETE privilege; payment state changes are routed through controlled functions.
- Insert trigger `push_payment` sends a best-effort notification to the recipient and swallows notification errors; it does not alter payment authorization.

### Findings and scope

- No confirmed cross-user return or commission-payment authorization bypass was identified in the reviewed paths.
- The important integrity controls for returns are database triggers plus the absence of direct client UPDATE/DELETE rights, not validation visible in the request RPC alone.
- Staging acceptance tests: personal owner vs another seller; org seller vs unrelated membership; branch manager outside assigned branch; concurrent duplicate/over-return; exact quantity and amount boundaries; exchange approval idempotency; accountant creates payment only in own org; seller confirms only own pending payment; replay and cross-user confirmation rejected.
- Inspected function definitions, grants, RLS policies, constraints, and triggers only. No test RPC, data mutation, notification, migration, grant change, deployment, or merge was performed.


## Section 35 — organization, membership, branch and staff administration review (read-only, 2026-12-13)

### Positive authorization controls observed

- `create_organization` requires `auth.uid()`, validates organization name and three-letter base currency, then creates the organization and its creator's approved `organization_admin` membership in one function transaction.
- `request_organization_membership` requires an authenticated actor and only creates/reopens a pending `seller` membership. It does not let the requester select a privileged role.
- `review_organization_membership` accepts only approved/rejected decisions, locates a pending membership, and requires the caller to be an approved admin of that same organization before changing status.
- `assign_member_to_branch` verifies that the approved membership and branch belong to the same organization, then requires an admin of that organization before inserting the assignment.
- `create_branch`, `delete_branch`, `update_org_profile`, staff list/activation/code operations all require an authenticated organization admin. `delete_branch` refuses deletion when sales, commission payments, or sales targets reference the branch; it removes branch assignments and downgrades managers who have no remaining branch.
- `set_member_suspended` and `set_organization_member_role` require an organization admin, lock the target membership, and prevent changing/suspending the `organization_admin` role through those paths. Role promotion to branch/area manager requires at least one branch assignment.
- `set_member_leaderboard_access` checks that the caller is an admin and target is a branch/area manager; a null actor is denied because the admin helper resolves false.

### Scope and exposure notes

- The reviewed `organizations` SELECT policy allows any approved organization member to select the organization row. `organization_memberships` SELECT is limited to the actor's own membership; `membership_branches` SELECT is limited to assignments belonging to the actor's approved membership; `branches` SELECT requires approved organization membership.
- `update_org_profile` writes legal_name, economic_code, national_id, phone and address, but the reviewed broad organization SELECT policy does not column-restrict reads. This is not automatically a vulnerability: confirm whether all approved sellers are intended to see legal/economic identifiers. If not, move sensitive fields behind a narrow admin/accountant RPC or a separate protected table/view after reviewing existing clients.
- `staff_set_code` accepts 4–8 digit codes and stores bcrypt hashes; the format is intentionally human-enterable but has low entropy. Verify rate limits and lockout in the staff login path; do not rely on bcrypt alone to prevent online guessing.
- `assign_member_to_branch` checks organization consistency and admin role but does not explicitly lock the membership and branch rows. Review concurrent membership suspension/branch deletion behavior in staging; FK and transactional constraints may already serialize relevant cases.
- `request_organization_membership` depends on the organization FK to reject unknown organization IDs. It returns a generic membership UUID only after creating/reopening a pending seller request.
- No direct authenticated INSERT/UPDATE/DELETE policies were found for organizations, memberships, branches, membership_branches or staff_codes in the inspected policy listing; intended writes are through controlled SECURITY DEFINER RPCs. Confirm effective table ACLs and every client callsite before any privilege change.

### Staging acceptance tests

- User A cannot approve/reject or assign branches for organization B.
- Admin A cannot assign a membership from organization A to a branch in organization B.
- Seller cannot request or self-promote to manager/accountant/admin.
- Non-admin cannot change role, suspend a member, manage staff codes, or edit organization profile.
- Organization admin cannot demote/suspend the sole admin through ordinary member-management RPCs.
- Manager branch scope and leaderboard access cannot be expanded by a seller or another organization's admin.
- Staff code brute-force attempts are rate-limited per identity/org and do not disclose whether a membership exists.
- Validate whether legal/economic identifiers are visible to ordinary approved sellers; enforce least-privilege if not intended.

### Scope boundary

This review covered function definitions, execution ACLs, RLS policy expressions and selected table privileges. It did not enumerate any organization/member rows or staff hashes/codes, did not invoke RPCs, and did not change database objects, data, settings, migrations, frontend, deployments or PR merge state.
