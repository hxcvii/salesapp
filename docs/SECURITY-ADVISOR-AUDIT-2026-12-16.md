# Tony8 — Supabase read-only security and advisor audit
**Observed:** 2026-12-16 11:22–11:25 (+03:30)  
**Production project:** `hdblioqfcudgkgdfwnlh`  
**Staging project:** `rrnopxckvueqiidwzjzq`  
**Scope:** Read-only catalog, function, migration, project-status and Supabase Advisor inspection. No Auth users, test sales, DDL, DML, migrations or Production writes were performed.

## 1. Project state

| Environment | Status | PostgreSQL | Latest relevant migration |
|---|---|---|---|
| Production | `ACTIVE_HEALTHY` | 17.11.0.018 | `20261215155710 preserve_guard_request_rpc_error_contract` |
| Staging | `ACTIVE_HEALTHY` | 17.12.0.002 | `20261215182620 qa_remove_org_direct_sale_void_policy` |

The environments are not identical schema snapshots. Staging has a purpose-built reconstructed schema and extra QA migrations. It must not be treated as a full Production clone.

## 2. Sales UPDATE policy — direct confirmation

Production `public.sales` UPDATE policies:
- `sales_update_personal_owner`
- `sales_void_org_own_recent`

The second policy still authorizes a qualifying organization sale row in its `USING` clause and only constrains the resulting row to voided status in `WITH CHECK`. Because PostgreSQL table UPDATE privilege is not column-scoped by that policy, this leaves a path to change non-void fields on a qualifying row while voiding it. This is a confirmed Production release blocker.

Staging `public.sales` UPDATE policies:
- `sales_update_personal_owner` only.

Important nuance: Staging still reports table-level UPDATE privilege for `authenticated` on `public.sales`; the absence of the organization UPDATE RLS policy is what denies direct organization-row updates. The personal-owner policy remains. The supported organization void path remains `sale_delete_own(uuid,text)`.

## 3. Return lifecycle — Production versus Staging

Read-only function-definition inspection confirmed:

| Function | Production | Staging |
|---|---|---|
| `request_return` | Invalid return rows can be skipped with `continue`; partial payload acceptance possible | Calls `app_private._validate_return_payload` before insertion |
| `exchange_sale` | Invalid return rows can be skipped with `continue` | Calls `app_private._validate_return_payload`; quantity precision and bounds checked |
| `review_return` | Locks return row first, then reads parent sale without the required parent-first serialization | Still has the earlier row-first lock order |
| Return-item trigger | Production trigger was INSERT-only | Staging hardening includes stronger return lifecycle validation |

PR32/PR33 remain candidate SQL. They must be validated against Production's live schema and dependencies before application. Staging's stronger request/exchange RPCs are not a drop-in replacement for Production.

## 4. Supabase Advisor results

Supabase `get_issues(type=all, severity=warning)` completed for both projects. The warning inventory was materially the same in both environments:

| Check | Production | Staging | Interpretation |
|---|---:|---:|---|
| Public executable SECURITY DEFINER functions | 4 | 4 | Review public endpoints individually; not all are unintended |
| Authenticated executable SECURITY DEFINER functions | 164 | 164 | Broad callable RPC surface; audit authorization inside each function |
| SECURITY DEFINER functions in public missing function-level search_path config | 0 of 181 | Not separately recounted | Production catalog query found all 181 configured |
| Leaked-password protection disabled | 1 | 1 | Auth configuration hardening opportunity |
| RLS auth initplan performance warnings | 9 | 9 | Performance optimization, not an access-control failure |
| Duplicate indexes | 2 | 2 | Cleanup candidates after usage/dependency review |
| Multiple permissive policies | 6 | 5 | May be intentional OR-composed policies; review semantics, do not blindly remove |
| Extension in public | 1 (`pg_net`) | 1 (`pg_net`) | Move only after extension/function dependency review |
| RLS enabled with no policy (INFO) | 46 | 46 | Default-deny can be intentional; verify grants and intended access, do not add blanket policies |

### 4.1 Public SECURITY DEFINER endpoints inspected

The four anonymous-callable functions are:

1. `acc_ingest(p_org,p_key,p_rows)`: checks active bridge, compares supplied secret to stored crypt hash, applies lockout/rate-limit and payload limits, then upserts imported invoices. This is an intentional machine-ingest endpoint only if the bridge secret is high-entropy, stored safely, rotated and not exposed to clients. Because it is SECURITY DEFINER and accepts organization ID, retain as a critical secret-handling review item.
2. `guard_request_submit(p_token,p_name)`: requires a valid, unexpired, unrevoked guard invite token; validates name and rate-limits by invite; inserts a pending guard request. Intentional public invite workflow, but verify token entropy and that response fields do not reveal more organization metadata than needed.
3. `invite_peek(p_token)`: read-only invite lookup; returns invite kind/role/org name and guard org code when applicable. Intentional preview endpoint, but response minimization and token entropy should be reviewed.
4. `log_client_error(p_ver,p_src,p_msg)`: bounds message/source lengths, derives actor from authenticated UID or Cloudflare client-IP header, rate-limits and stores truncated diagnostics. Intentional public diagnostics endpoint; verify edge proxy trust and retention policy.

All four have an explicit function-level `search_path` configuration. This static inspection is not a penetration test.

### 4.2 Authenticated SECURITY DEFINER surface

Production has 164 functions callable by `authenticated` according to the Advisor. A catalog scan found 181 SECURITY DEFINER functions in `public`, all with function-level `search_path` configuration; 164 are callable by authenticated and 4 by anon (some overlap). Several wrappers without a literal `auth.uid()` call use `app_private` authorization helpers, so a text-only search is not sufficient to classify them as vulnerable.

Priority review groups:
- Financial mutation: commission payment creation/confirmation, bonus creation/cancellation, period close, subscription grants/cancellation.
- Sales lifecycle: save/edit/void, return/exchange/review.
- Organization administration: branch, membership, invitations, access and role mutations.
- Accounting bridge: setup, key rotation, ingestion, invoice mapping and reports.
- Guard/driver operations: event, invoice, payout, settings and incident functions.

For each group, verify caller identity, org/branch membership, role, target-row ownership, state transitions, parameter bounds, search_path and function grants. Do not revoke EXECUTE wholesale: the frontend and RPC workflows may rely on these functions.

## 5. Priority actions

### P0 — before organizational Production use
- Remove `sales_void_org_own_recent` in Production only after explicit approval and preflight; preserve `sales_update_personal_owner` and `sale_delete_own`.
- Port PR32/33 return integrity guards only after schema-faithful Staging validation, hosted role tests and same-item concurrency stress.
- Review `acc_ingest` key lifecycle and the four anonymous SECURITY DEFINER endpoints; confirm no client bundle or logs expose the bridge secret.
- Review high-impact authenticated SECURITY DEFINER financial and admin RPCs, especially wrappers that rely on private helper authorization.

### P1 — hardening and performance
- Enable leaked-password protection after assessing signup/password reset impact and communicating the change.
- Review the 9 RLS initplan warnings and use scalar subselects for auth functions where semantically safe.
- Review duplicate indexes for usage before removing.
- Review multiple permissive policies for intended OR behavior.
- Keep `pg_net` where it is until extension and function dependencies are mapped; do not move it as a blind linter fix.
- Confirm the 46 RLS-no-policy tables are inaccessible to API roles where intended; no blanket policies.

## 6. Release decision

**GO:** Guided demo with synthetic data, with mock-only demo and live v103 boundaries stated clearly.  
**NO-GO:** Organizational Production onboarding, live customer data, or claims of complete security review.

This audit is a point-in-time read-only inspection. Advisor checks and anomaly preflight must be repeated immediately before a rollout. No findings in this document authorize a Production write.


## Correction after trigger-level catalog inspection — 16 Dec 2026, 11:28 (+03:30)

The trigger definitions were queried directly after the initial function/RPC review. This narrows the Staging claim above:

- Production and Staging both have `trg_check_return_quantity BEFORE INSERT` only on `public.sale_return_items`.
- Both environments have `trg_check_return_amount BEFORE INSERT OR UPDATE`, which checks only that `refund_total_minor = round(quantity * unit_refund_minor)`.
- Neither environment has `trg_check_return_status_reservation` on `public.sale_returns`.
- Both environments' `app_private.check_return_quantity()` are the older function. For quick-sale aggregate rows it locks the parent sale and checks sale-wide refund total. For detailed rows it locks the sale item and checks cumulative returned quantity, but does not enforce the detailed line refund ceiling or serialize all sale-level return writes.
- Staging's `app_private._validate_return_payload` is an additional RPC-level validator that rejects malformed payload arrays and invalid item references before `request_return` / `exchange_sale` inserts. It does not replace the missing UPDATE trigger, status-reactivation trigger, full cumulative line refund guard or parent-first review lock.
- Production and Staging `review_return` both remain row-first. PR33 candidate is still required.

Therefore, Staging has stronger payload validation than Production, but it does **not** yet contain the complete PR32/PR33 trigger and locking hardening. The earlier wording implying stronger Staging return lifecycle triggers is superseded by this correction. No migration or data write was performed.


### 4.1.1 Accounting bridge client-bundle check

A read-only source scan of active `public/index.html` found no literal `acc_ingest`, `acc_client_key`, or `bridge_key` references. The app does call `acc_bridge_setup` for authorized organization setup/rotation and displays the returned integration key to the administrator so it can be configured in the external POS bridge. This is an expected handoff, but it means the key is a credential: deliver it only to the intended operator, keep it out of screenshots/support logs, rotate after suspected exposure, and ensure the external bridge stores it securely. The external POS bridge source/runtime was not part of this repository review, so key storage there remains unverified.

## Candidate-line update — 16 Dec 2026

- PR32 and PR33 now include an INSERT-time exactly-one-aggregate-row guard for quick-sale returns, including manager-created already-approved headers that bypass status-transition triggers. Regression test added. Latest heads have all four checks green: PostgreSQL, build-safety, source-parity and Cloudflare Pages.
- PR36 adds a separate Production-only candidate to port the Staging atomic payload validator into Production `request_return` and `exchange_sale`, preserving existing RPC signatures, SECURITY DEFINER mode, search_path and authenticated-only grants. It is based on read-only Production function definitions and their recorded MD5 fingerprints. Latest head has Cloudflare Pages, build-safety and source-parity green; PostgreSQL integration test is still running at this snapshot.
- PR22 remains Draft with PostgreSQL, build-safety and source-parity green; Cloudflare Pages remains failed.
- None of PR22/32/33/36 has been merged or applied to either database.


### PR22 base-branch freshness note

GitHub PR metadata currently shows PR22's base snapshot at `39c595f498e52be183c3784438158c8c195c144b`, while current `main` is `d69c5db514d80a11c53d5f5f5194eab47349fcf6`. GitHub currently reports the PR as mergeable, but it is behind the latest main documentation baseline. Before any merge decision, update/rebase PR22 against current main and rerun its checks; its Cloudflare Pages failure remains independently unresolved.


## Final read-only anomaly preflight — 16 Dec 2026, 11:35 (+03:30)

The six return/refund anomaly queries were rerun against both Production and Staging. All six counts were zero in each environment:
1. Active refund total above sale amount.
2. Active returned quantity above sold quantity.
3. Active line refund above line total.
4. Invalid active return-item values/formula.
5. Active return headers with no item rows.
6. Active detailed returns containing an aggregate null-item row.

This is a point-in-time data-integrity snapshot only. It does not resolve the direct UPDATE policy, missing INSERT/UPDATE/status triggers, or RPC partial-payload acceptance. Re-run immediately before any rollout.
