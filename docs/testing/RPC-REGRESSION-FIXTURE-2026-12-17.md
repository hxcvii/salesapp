# RPC Regression Fixture — 2026-12-17

## Status

Candidate-only test work on branch `test/rpc-return-validation-contract`, PR #47.
No hosted database writes, migrations, grants, policies, Auth changes, merges, or deployments were performed.

## Source snapshot

Read-only catalog source: Staging project `rrnopxckvueqiidwzjzq`.
The test files pin function definitions by MD5 so source drift fails loudly rather than silently testing a stale copy.

| Function | Staging `pg_get_functiondef` MD5 |
|---|---|
| `public.save_sale(jsonb,jsonb,jsonb)` | `a1bef2d875820960b92d71e897f5b879` |
| `app_private._validate_return_payload(uuid,jsonb)` | `0ce3b5223eb97fcb34e124e5f4c7a2ef` |
| `public.request_return(uuid,text,jsonb)` | `9273c0c07c0b1c05a639b25b07ec76eb` |
| `public.exchange_sale(uuid,jsonb,jsonb,text)` | `c267d760a2bc2e1401ae5400034835a0` |
| `app_private._return_auth(uuid)` | `5d12dfab3b29d1020f3687577a96b66b` |
| `app_private._exchange_apply(uuid)` | `eb52a86cf1316e986b8f9464bef70654` |
| `app_private.can_access_org_branch(uuid,uuid)` | `96bb8f3f2bc333d1cba3130bea7c1bf5` |
| `app_private.check_return_amount()` | `41b7e4073628fe9c334a2fe98097a138` |
| `app_private.check_return_quantity()` | `e99c90ffbbce75cfdf639d9522dd4743` |

## Test suites

### 1. `test/sql/return-payload-validation.test.sql`

Tests payload shape and bounds, quantity precision/ranges, refund unit bounds, quick-entry aggregate behavior, detailed-sale item identity and foreign item rejection.

### 2. `test/sql/save-sale-validation.test.sql`

Tests the exact Staging `save_sale` body against a disposable table fixture: auth gate, sale header fields, item array/cap, item validation, amount reconciliation, quick entry, create/edit, rejected edit rollback, and edit blocking after return history.

Fixture boundary: this suite does not reproduce the FK target graph, RLS policies, production triggers, JWT signature verification, or concurrency. It is not proof of tenant isolation.

### 3. `test/sql/return-exchange-rpc-integration.test.sql`

Tests source-pinned `request_return` and `exchange_sale` with their relevant authorization helpers, FK/check constraints, and amount/quantity triggers.

Covered cases include:
- malformed mixed batches rejected before partial writes;
- foreign sale-item IDs;
- suspended membership denial;
- cumulative returned quantity limits;
- quick-sale single aggregate line and sale-amount ceiling;
- successful manager exchange creating linked return and replacement sale/item rows.

Fixture boundary: external push delivery and general audit logging are intentionally omitted. JWT subject is injected using the local `request.jwt.claim.sub` setting; this does not verify JWT signatures. Multi-session race/concurrency tests remain outstanding.

## CI observability and result

Workflow: `.github/workflows/test-return-payload-validation.yml`.

It contains:
- a runner-only smoke job with no PostgreSQL service;
- separate PostgreSQL 16 jobs for the validator, save_sale, and return/exchange suites;
- log-artifact upload steps with `if: always()`.

Latest inspected push run: `49979104538` (run number 22); matching pull-request run: `49979111569` (run number 23). All four workflow jobs (three PostgreSQL test jobs plus the runner-only smoke job) completed with `failure`. The existing repository `Build safety tests` workflow also failed on the same PR event (`49979111483`), with its single job reporting failure and no step summaries. GitHub returned empty step lists, no artifacts, and `BlobNotFound` when downloading job logs. An earlier runner-only retry also failed before any step metadata or artifact became available.

Interpretation: these runs do **not** establish that the SQL scripts failed. The runner-only smoke job and an unrelated pre-existing Build Safety workflow failing in the same no-steps/no-logs pattern indicate a repository-wide GitHub Actions execution/observability blocker before test commands run. The exact platform cause is unknown; do not assume billing, permissions, runner image, or SQL syntax without logs.

## Next verification gates

1. Restore a functioning Actions runner/log channel or run the same PostgreSQL 16 scripts in another disposable local/CI Postgres environment.
2. Obtain actual SQL output; fix any syntax, fingerprint, fixture, or constraint failures and rerun.
3. Add two-session concurrency tests for duplicate return races and sale edit vs return locking.
4. Add RLS/JWT integration tests using disposable Supabase local stack or equivalent schema/role fixture.
5. Keep PR #47 Draft/HOLD until those checks pass.

## Safety

This PR is test and documentation only. No Production or Staging writes, grants, policies, Auth changes, migrations, merges, or deployments were performed.
