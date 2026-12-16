# RPC security audit — 2026-12-16

## Scope and method

Read-only catalog/function-definition inspection was performed against Production project `hdblioqfcudgkgdfwnlh` and Staging project `rrnopxckvueqiidwzjzq`. The same definitions and effective ACLs were returned for the three reviewed RPCs. No RPC was invoked. No data, grants, policies, migrations, Auth users, or project settings were changed.

## Findings

### 1. `public.invite_peek(text)` — low-cost hardening candidate

- SECURITY DEFINER, STABLE, owner postgres, search_path pinned to `pg_catalog, public`.
- EXECUTE is granted to anon, authenticated and service_role.
- Reads `org_invites` by normalized token; for valid, live tokens it returns organization name, invite kind/role, expiry, and `org_code` for guard invitations.
- The current implementation has no explicit input length/alphabet check. This is a confirmed validation gap, not evidence of token compromise or practical brute-force feasibility.
- Both invite creation RPCs generate exactly 12 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (32-symbol alphabet, approximately 60 bits). The candidate validates that exact generated format before the indexed lookup while preserving lowercase/whitespace normalization and all response semantics.
- The token is a bearer credential. Anyone possessing a live guard invite can obtain its org code; avoid logging or exposing invite URLs.

### 2. `public.guard_request_submit(text,text)`

- SECURITY DEFINER; search_path pinned to `pg_catalog, public`; anon/authenticated/service_role execute.
- Rejects null or >64-character token, locks the invite row, checks kind/revocation/expiry/uses, and constrains name to 2–40 characters.
- Enforces 30 requests per hour per invite and 15 pending requests per organization; invite row lock serializes submissions against that invite.
- Returns organization name and org code for a successful guard request. This is consistent with the guard onboarding flow; the invite token remains the bearer boundary.
- Residual limitation: rate limit is per invite, not per source IP/global endpoint. This does not bypass the per-invite cap, but a large set of leaked/issued invite tokens could multiply request volume.

### 3. `public.acc_ingest(uuid,text,jsonb)`

- SECURITY DEFINER; search_path pinned to `pg_catalog, public, extensions`; anon/authenticated/service_role execute.
- Requires an active bridge row for the supplied organization and verifies the supplied secret against its stored hash before processing.
- Limits key length to 256, batch count to 500, serialized payload to 1 MiB, invoice number to 60 chars and item count to 80.
- Uses a lockout helper keyed through `app_private.acc_client_key`; a separate open candidate PR #43 removes the untrusted `x-real-ip` fallback. Do not treat that candidate as deployed.
- Invalid invoice numbers/amounts are silently skipped; unknown `kind` values are coerced to `sale`. The table CHECK constraints reject negative amount values, so the inspected negative-value path is not a confirmed persisted-negative financial corruption. Silent skips/coercion are data-integrity/operational risks, not proven unauthorized access.
- The function can delete an invoice when a valid bridge key submits a truthy `void` value. Treat the bridge key as a high-impact integration credential; rotation/revocation and least exposure remain important.

## Candidate change

`sql/candidates/invite-peek-token-bound-v1.sql` adds an exact token-format guard to `invite_peek`. It preserves function signature, SECURITY DEFINER, STABLE volatility, pinned search_path and response contract. It contains no GRANT/REVOKE or table writes. The accompanying Node tests are source-contract regression tests; they are not a substitute for PostgreSQL integration tests.

## Rollback / rollout gates

1. Do not execute candidate SQL in Production or Staging without explicit owner approval.
2. Before any approved rollout, capture the live `pg_get_functiondef`, ACL, owner, volatility and function settings from the target environment.
3. Apply only the reviewed `CREATE OR REPLACE FUNCTION` statement in a controlled transaction/change window; verify function definition and ACL immediately after.
4. Smoke-test valid guard and non-guard invites using pre-existing authorized test fixtures only; do not create hosted test users or invitations as part of this candidate.
5. Rollback by restoring the exact pre-change function definition captured in step 2 with `CREATE OR REPLACE FUNCTION`; verify the captured ACL/settings remain unchanged. If ACL differs, stop and require separate explicit grant review.
6. No merge, migration execution, hosted RPC call, deploy or release is authorized by this PR.

## Remaining work

- Add a PostgreSQL-backed test of the actual function behavior and ACL preservation in an isolated disposable database.
- Review whether invite URL/token leakage is controlled in client logs, browser history and referrer handling.
- Decide whether guard request throttling also needs source-level/global abuse controls.
- Review accounting bridge key lifecycle and audit the `staff_lock_minutes`, `staff_bump` and `acc_client_key` helper implementations as a separate task.
