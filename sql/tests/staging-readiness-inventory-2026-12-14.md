# Staging readiness inventory — 2026-12-14

Status: **BLOCKED — no isolated schema-faithful Supabase staging environment is currently available.**
Scope: read-only inventory only. No database writes, migrations, branch creation, deployment, or configuration changes were performed.

## Supabase environment inventory

- Production project ref: `hdblioqfcudgkgdfwnlh`.
- Project status at inspection: `ACTIVE_HEALTHY`.
- Postgres: 17.11.0.018 (engine 17), region `eu-west-1`.
- Project branch inventory returned only the default `main` branch; no separate development/staging branch was present.
- The connected account's project inventory contained this one active Tony8 project; other listed projects were inactive and are not staging targets.
- Production migration ledger currently lists 60 migrations; latest recorded migration is `20261207180840 secure_nh_push_api_v2_atomic_subscription_owner`.
- The production catalog inventory reports 2 rows in `sale_returns` and 2 rows in `sale_return_items`. This small count is not a complete historical compatibility audit.
- Public tables shown by the inventory had RLS enabled. This is not a substitute for checking each policy, grant, function owner, and effective privilege.

## CI environment (not staging)

The current GitHub Actions workflow provisions an ephemeral local Supabase stack, synthetic Auth user/data, PostgREST, and independent database sessions. On 2026-12-14 the latest run completed successfully, including:
- local pg_net transaction commit/rollback behavior;
- Tehran commission boundary checks;
- PostgREST JWT/RLS/RPC and direct-write denial;
- independent-session concurrency scenarios;
- active v103 Chromium smoke test.

This is useful CI evidence, but it does not prove parity with the current Production schema, extensions, policies, grants, triggers, owners, or historical data.

## Read-only Supabase advisor observations

The project advisor completed security, performance, and health checks. Findings relevant to triage:
- Four SECURITY DEFINER RPCs in the exposed `public` schema are executable by `anon`: `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`. These may be intentional public endpoints, but their authentication/rate-limit/input contracts require explicit owner review. Do not blanket-revoke or change them as part of this return patch.
- A broader warning reports 166 SECURITY DEFINER functions executable by `authenticated`. This is not proof of vulnerability by itself; each public RPC needs authorization/ownership review.
- Leaked-password protection is disabled in Auth.
- The `sale_return_items` INSERT policy has an auth-function initplan performance advisory. This is a performance warning, not evidence of an authorization bypass.
- Numerous unrelated legacy schema/performance findings exist; do not make broad unrelated changes in this release patch.

## Required next actions before staging can pass

1. Owner chooses an approved isolated staging target: a separate Supabase project or a disposable local stack rebuilt from a verified schema snapshot. A development branch is not currently listed.
2. If a hosted Supabase branch/project is desired, first obtain its quoted cost and explicit owner approval; do not create billable resources without that approval.
3. Produce and checksum a complete schema baseline from the exact Production revision: migrations, functions, triggers, constraints, policies, grants, owners, extensions, and relevant configuration.
4. Rebuild staging from schema only; use synthetic users and fixtures. Do not copy real user/customer/employee data or production credentials.
5. Disable/redirect all external push, email, webhook, and HTTP side effects.
6. Apply only a complete reviewed replacement migration in staging, then run the full runbook and independent-session tests.
7. Attach before/after catalog snapshots, test evidence, historical-return reconciliation, independent SQL review, and rollback/recovery rehearsal.


## Follow-up verification — exact PR head 74880d8 (2026-12-14)

A fresh read-only Supabase connector inventory supersedes stale counts above:

- Migration ledger returns **69 entries** (not 60 or 66); latest remains `20261207180840 secure_nh_push_api_v2_atomic_subscription_owner`. The higher count appears to reflect a different inventory snapshot/API result; version ordering and the latest version are consistent. Do not infer three new schema migrations from the count delta alone.
- `public` and `app_private` contain **62 base tables total** (60 public, 2 app_private); RLS is enabled on all 62 in this inventory.
- The branch endpoint returns only the default `main` branch for this project; there is no separate development branch available. The listed `main` entry is not an isolated staging target.
- Seven extensions are reported installed: `uuid-ossp`, `pg_cron`, `pgcrypto`, `plpgsql`, `supabase_vault`, `pg_net`, and `pg_stat_statements`. A schema-faithful snapshot must also account for extension versions, schemas, configuration, and dependencies—not just tables.
- On exact PR head `74880d847086c64c8514f7d878ca881c4a2e9545`, all three CI workflows completed successfully: Cloudflare dry-run, disposable PostgreSQL candidate/concurrency, and ephemeral local Supabase Auth/PostgREST/v103 integration. These remain CI fixtures, not a 62-table Production clone.

The migration-count discrepancy is retained explicitly for reconciliation; no ledger rows were modified. No Production writes, migration, branch creation, deployment, or merge occurred.

## Release decision

**HOLD.** No Production SQL, data, Auth setting, Supabase branch/project, Cloudflare setting, deployment, or PR merge was changed by this inventory.
