# Production dependency-closure catalog snapshot — 2026-12-14

> **Read-only, metadata-only snapshot.** Captured from Supabase Production project `hdblioqfcudgkgdfwnlh` at 2026-12-14 19:15 UTC. No row data, secrets, or credentials were selected. No DDL, DML, ACL, RLS, Auth, migration, or deployment action was performed. This is a partial inventory of 12 selected tables, not a restorable schema dump or a complete staging baseline.

## Scope and aggregate counts

The selected dependency closure covers sales, sale items, returns, return items, organizations, memberships, branches, period locks, seller workspaces, catalog items, customers, and audit log.

| Metadata | Count |
|---|---:|
| Tables | 12 |
| Columns | 125 |
| Constraints | 73 |
| Indexes | 48 |
| RLS policies | 28 |
| Non-internal triggers | 9 |
| Tables with RLS enabled | 12 |
| Tables with FORCE RLS | 0 |

All 12 selected tables have RLS enabled. FORCE ROW LEVEL SECURITY is false for all 12.

## Per-table inventory

| Table | Columns | Constraints | Indexes | Policies | Triggers |
|---|---:|---:|---:|---:|---:|
| public.audit_log | 8 | 1 | 1 | 0 | 0 |
| public.branches | 4 | 2 | 4 | 1 | 0 |
| public.catalog_items | 14 | 10 | 6 | 4 | 0 |
| public.customers | 9 | 9 | 3 | 3 | 1 |
| public.organization_memberships | 7 | 6 | 6 | 1 | 1 |
| public.organizations | 11 | 1 | 2 | 1 | 1 |
| public.period_locks | 7 | 4 | 2 | 0 | 0 |
| public.sale_items | 13 | 11 | 4 | 3 | 1 |
| public.sale_return_items | 10 | 8 | 4 | 2 | 2 |
| public.sale_returns | 11 | 7 | 5 | 2 | 1 |
| public.sales | 28 | 11 | 8 | 8 | 2 |
| public.seller_workspaces | 3 | 3 | 3 | 3 | 0 |

## Immediate observations for staging fidelity

- `audit_log` and `period_locks` both have RLS enabled and zero table policies in this snapshot. A disposable clone must preserve that exact default-deny behavior for API roles unless a separately reviewed change explicitly specifies otherwise.
- `sales` is the most policy/trigger-dense table in this selected set: 8 policies and 2 non-internal triggers.
- `sale_return_items` has 2 non-internal triggers; both return validators and their lock ordering must be represented in the isolated test environment.
- `sale_items` has 3 policies and 1 non-internal trigger; audit behavior and mutation guards must be tested separately.
- The counts do not encode policy expressions, trigger function bodies, object ownership, grants, extension configuration, Auth roles, or indirect dependencies. Those definitions still need to be captured and reviewed before this can support schema-faithful staging.
- This snapshot intentionally contains no production row counts or business data.

## Release status

Schema-faithful staging remains **BLOCKED**. The repository still lacks the complete 66-migration baseline and the full 62-table Production schema. Existing local CI fixtures are contract tests, not a complete clone. No paid Supabase branch was created. PR #2 remains Draft/HOLD/unmerged; Production remains unchanged.
