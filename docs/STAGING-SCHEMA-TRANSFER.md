# Tony8 staging schema transfer — audit snapshot

Date: 2026-12-15
Production project: `hdblioqfcudgkgdfwnlh`
Staging project: `rrnopxckvueqiidwzjzq`
Application baseline: v103 (`public/index.html`)

## Safety boundary

- All production inspection in this phase was read-only.
- No production data was copied.
- No staging schema, users, functions, policies, or Edge Functions were created or changed.
- No production migration, deploy, merge, or destructive operation was performed.
- Do not use a production `service_role` key in staging or in a browser client.

## Verified production inventory

Read-only catalog inspection returned:

| Object | Count |
|---|---:|
| Public base tables | 60 |
| Public functions | 186 |
| Public RLS policies | 52 |
| Public triggers | 43 |
| Public constraints | 307 |
| Public indexes | 143 |
| Public tables with RLS enabled | 60 |
| Recorded Supabase migrations | 70 |

The 60 public tables cover seller/personal workspaces, organizations, memberships, branches, sales/items/returns, commissions, customers, demand entries, notifications/push, guard/driver operations, subscriptions, accounting bridge, tasks, audit and owner tooling.

Staging is healthy and currently empty: 0 public tables and 0 recorded migrations. Its installed extensions currently include `pgcrypto` and `uuid-ossp`; this is not yet a compatibility certification.

## Important repository finding

The repository documents v103 as the active application baseline and includes a small set of selected SQL reference files. It does **not** contain the complete set of 70 production migration files in a replayable migration directory. The checked-in SQL references are not a complete schema source of truth.

Therefore, replaying the recorded migration version numbers, copying only the SQL files present in the repository, or synthesizing a partial schema would produce an incomplete or misleading staging database. This would invalidate security and functional test results.

## Required safe transfer sequence

1. Recover or create a canonical, reviewed, schema-only migration source for the current production schema. It must include required schemas/types, tables, sequences, constraints, indexes, triggers, RLS policies, grants, functions (including `app_private` helpers), and extension requirements.
2. Review the export for secrets, production identifiers, user data, and environment-specific URLs/keys. Exclude all production rows and Auth users.
3. Apply the schema to staging in ordered, small migrations; keep Auth users and Edge Function secrets separate.
4. Create synthetic Auth users and synthetic organization/seller/branch data in staging only.
5. Run negative isolation tests before positive feature tests.
6. Only after staging is reproducible, run sale/commission/return/exchange, branch/role/invitation, warehouse/report, PWA/offline, and performance tests.

## Known functional/security inspection targets

- `save_sale` is currently SECURITY INVOKER. The inspected definition validates authentication but does not itself comprehensively enforce item-array shape, positive sale amount, item sum equality, and full workspace consistency; verify table constraints/RLS and harden only after a testable staging baseline exists.
- `request_return` and `exchange_sale` must be tested for per-item refund caps, quantity limits, and item references; do not infer safety from aggregate return constraints alone.
- `review_return` authorizes organization branch access and can apply exchanges. Exercise seller-request and manager-approval paths with synthetic users.
- Personal-vs-organization commission aggregation must be tested for strict workspace scoping.
- Do not disable legacy public Edge Functions until consumers, logs, triggers, and external clients have been checked.

## Current decision

**Staging schema transfer: blocked pending a complete canonical schema source.** The blocker is source completeness, not account connectivity. The separate staging account is connected and the project is healthy.

This is an audit artifact only; it is not an executable migration.
