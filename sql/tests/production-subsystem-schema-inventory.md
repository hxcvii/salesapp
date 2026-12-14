# Production sales/return subsystem — read-only schema inventory

> **Scope and safety:** captured from Supabase project `hdblioqfcudgkgdfwnlh` using read-only catalog queries on 2026-12-14. This is structural metadata only: no production rows, secrets, or credentials are included. No DDL, DML, migration, policy/grant change, branch creation, or deployment was performed. This is a dependency inventory, **not** a restorable schema dump or staging sign-off.

## Verified production baseline

- PostgreSQL project status was previously observed as ACTIVE_HEALTHY; the live migration ledger contains 66 applied migrations, latest `20261207180840 secure_nh_push_api_v2_atomic_subscription_owner`.
- Catalog inventory reports 62 tables across `public` and `app_private`.
- RLS is enabled on the directly relevant tables inspected: `public.sales`, `public.sale_items`, `public.sale_returns`, `public.sale_return_items`, `public.audit_log`, `public.organizations`, `public.organization_memberships`, `public.branches`, `public.period_locks`, `public.seller_workspaces`, `public.catalog_items`, and `public.customers`. FORCE ROW LEVEL SECURITY is false on the inspected tables.
- The repository does not contain the full 66-migration SQL baseline, so a reproducible full production clone cannot currently be rebuilt from tracked migrations.

## Minimum dependency closure for the affected behavior

The following is the **minimum identified** dependency set, not a claim that every indirect dependency has been enumerated:

| Object | Why it is required |
|---|---|
| `public.sales` | Parent sale, ownership/workspace/org/branch scope, amounts, status, sold_at |
| `public.sale_items` | Original line quantities, totals, item identity, catalog link |
| `public.sale_returns` | Return state machine, creator/reviewer, exchange link |
| `public.sale_return_items` | Persisted item allocations and refund totals |
| `public.organizations` | Organization scope and base metadata |
| `public.organization_memberships` | Seller/manager authorization and push recipient lookup |
| `public.branches` | Sale branch and membership scope |
| `public.period_locks` | Existing BEFORE trigger's closed-period enforcement |
| `public.seller_workspaces` | Personal seller ownership validation in RLS |
| `public.catalog_items` | `sale_items.catalog_item_id` FK with ON DELETE SET NULL |
| `public.customers` | `sales.customer_id` FK with ON DELETE SET NULL |
| `public.audit_log` | AFTER triggers persist old/new row images |
| Supabase Auth roles/functions | `auth.uid()`, authenticated JWT/PostgREST role checks and user FKs |
| `app_private` helpers | Return validation and push trigger helper functions |
| `net.http_request_queue` / pg_net | Push enqueue side effect invoked through `app_private.push_send()` |

Additional FK edges discovered from the catalog include composite keys that must be preserved exactly:
- `sale_return_items(return_id, sale_id) → sale_returns(id, sale_id)`
- `sale_return_items(sale_item_id, sale_id) → sale_items(id, sale_id)`
- `sale_return_items UNIQUE(return_id, sale_item_id)`
- `sale_items(id, sale_id)` has a unique supporting index used by the composite FK.
- `sale_returns(id, sale_id)` has a unique supporting index used by the composite FK.
- `sale_items.catalog_item_id` references `catalog_items(id)` with ON DELETE SET NULL.
- `sales.customer_id` references `customers(id)` with ON DELETE SET NULL.
- `sales.branch_id, organization_id` and membership/workspace scope use composite foreign keys; do not reduce these to single-column approximations.

## Existing production trigger stack — verified definitions

| Table | Trigger | Timing/events | Function behavior |
|---|---|---|---|
| `sales` | `audit_sales` | AFTER INSERT/UPDATE/DELETE | `public.audit_trg()` writes old/new row images to `public.audit_log` |
| `sales` | `trg_sales_period_lock` | BEFORE INSERT/UPDATE/DELETE | Blocks relevant organization-sale changes whose Tehran-local sold date falls in a locked period |
| `sale_items` | `audit_sale_items` | AFTER INSERT/UPDATE/DELETE | Same audit-log writer |
| `sale_return_items` | `trg_check_return_amount` | BEFORE INSERT/UPDATE | SECURITY DEFINER, empty search_path; current legacy per-unit amount equality check |
| `sale_return_items` | `trg_check_return_quantity` | BEFORE INSERT | SECURITY DEFINER, empty search_path; locks sale/sale_item and checks cumulative quantity or amount cap |
| `sale_returns` | `push_return` | AFTER INSERT | For requested returns, calls `app_private.push_send()`; notification errors are swallowed |

All six trigger functions were observed as postgres-owned SECURITY DEFINER functions. The audit and period-lock functions pin `search_path=pg_catalog, public`; the two return validators pin an empty search_path. The push trigger pins `search_path=pg_catalog, public`.

## Candidate parity requirements

1. Preserve `audit_sales` and `audit_sale_items`; candidate sale-item mutations must still produce audit rows exactly once.
2. Preserve `trg_sales_period_lock` semantics on every path that mutates a sale. CI must include locked-period INSERT/UPDATE/DELETE assertions using Tehran-local date boundaries.
3. Replace the legacy return amount validator only after proving the cumulative allocator and trigger agree on persisted values; remove the separate quantity trigger only if the replacement validator fully covers both quantity and amount invariants.
4. Preserve or deliberately redesign `push_return` behavior. Staging must prove `push_send()` enqueues through pg_net in the same transaction, rollback removes the queued request, and post-commit delivery is tested against a non-production endpoint.
5. Preserve composite FKs, supporting unique indexes, delete actions, and RLS expressions; test as actual anon/authenticated roles through PostgREST, not only as postgres.
6. Capture before/after owners, SECURITY DEFINER flags, search_path, EXECUTE ACLs, table grants, policies, triggers, constraints, and indexes from a disposable schema-faithful environment.

## Current release decision

- The local CI stack and disposable PostgreSQL fixture are useful contract tests, but they do not reproduce the full 62-table production schema or the full trigger/extension stack.
- The schema-faithful staging gate remains **BLOCKED** until a complete, reviewed baseline (including required Auth/roles/extensions and all dependent objects) can be reconstructed without copying production data.
- The hosted Supabase development branch quote was previously observed as approximately $0.01344/hour; no paid branch has been created. Do not create one without explicit user approval.
- PR remains Draft/HOLD/unmerged. Production remains unchanged.

## Next technical work

- Build a deterministic, schema-only snapshot for the minimum dependency closure above, then iteratively expand it whenever catalog dependencies or function bodies reveal another required object.
- Add a dedicated test proving the period-lock trigger still blocks prohibited sale mutations after the candidate edit RPCs run.
- Add audit-log assertions for sale and sale-item insert/update/delete paths.
- Add pg_net rollback/commit integration using a local or isolated staging endpoint only.
- Record any unresolved dependency as BLOCKED; do not label this inventory a complete production clone.


## Follow-up dependency detail — push secrets and period-lock schema

A second read-only catalog query confirmed the push dependency chain:

- `app_private.push_send(uuid[], text, text)` is postgres-owned SECURITY DEFINER with `search_path=pg_catalog, public`.
- It reads the named secrets `push_url` and `push_secret` from `vault.decrypted_secrets`, then calls `net.http_post(...)`. Secret values were not selected or exposed.
- The installed `pg_net` extension is version `0.20.4`, installed in schema `public`; its network function is referenced through schema `net`.
- Therefore a complete isolated side-effect fixture needs Vault-compatible secret lookup stubs and a safe local/mock HTTP destination, or a controlled test seam around `push_send`. Never point staging tests at the Production push endpoint.

The live `period_locks` table has: `id uuid`, `organization_id uuid`, `period_start date`, `period_end date`, optional `note text`, `closed_by uuid`, and `closed_at timestamptz`; constraints include `period_end >= period_start`, organization FK with ON DELETE CASCADE, and UNIQUE(`organization_id`, `period_start`, `period_end`). The period-lock trigger uses the Tehran-local date of `sales.sold_at` and guards INSERT/DELETE plus relevant UPDATE changes to amount, status, currency, description, or sold_at. This exact behavior should be represented in the disposable fixture, including a boundary test around Asia/Tehran midnight.


## Follow-up — live security advisor snapshot (read-only, 2026-12-14)

Supabase security checks completed with these warning-level findings:

| Check | Affected count | Required treatment |
|---|---:|---|
| Anon-executable SECURITY DEFINER RPCs | 4 | acc_ingest, guard_request_submit, invite_peek, log_client_error; review public contracts before any ACL change |
| Authenticated-executable SECURITY DEFINER RPCs | 166 | Inventory each function's intended caller, authorization checks, owner, and API exposure; count alone does not prove exploitability |
| Leaked-password protection disabled | 1 | Auth configuration finding; owner decision required before changing behavior |
| Extension in public schema | 1 | pg_net 0.20.4 is in public; relocation requires dependency planning |
| Mutable search_path | 1 | app_private.drv_day_start; inspect body and callers before pinning |

No finding was auto-remediated. Do not revoke EXECUTE or alter Auth settings from linter output alone: invite, bridge, and error-reporting flows may depend on these contracts. Prior review found acc_ingest uses an organization bridge/key-hash flow and failed-attempt lockout, but its proxy-derived client-IP trust boundary still needs verification. guard_request_submit and invite_peek may return organization invite-code metadata; owner/product intent must be confirmed. log_client_error has length caps and a global rate limit; cross-client exhaustion remains a design consideration.

## Live function fingerprints — baseline for later parity comparison

These read-only catalog fingerprints were captured from Production. They are identifiers for comparison, not a restorable schema dump:

| Function | SECURITY DEFINER | Owner | search_path | Definition MD5 |
|---|---|---|---|---|
| app_private._exchange_apply(uuid) | yes | postgres | pg_catalog, public | eb52a86cf1316e986b8f9464bef70654 |
| app_private.check_return_amount() | yes | postgres | empty | 41b7e4073628fe9c334a2fe98097a138 |
| app_private.check_return_quantity() | yes | postgres | empty | e99c90ffbbce75cfdf639d9522dd4743 |
| app_private.push_send(uuid[], text, text) | yes | postgres | pg_catalog, public | 30afcc574f1db0dc880263c27ae6f34b |
| app_private.trg_push_return() | yes | postgres | pg_catalog, public | 780eb73de0e13163ada19e530f17544e |
| app_private.trg_sales_period_lock() | yes | postgres | pg_catalog, public | 23d3186bb7f4af7f2f03dbb45c558e7c |
| public.audit_trg() | yes | postgres | pg_catalog, public | b22b2e3fec54274dc4519f173365bbad |
| public.edit_org_sale_manager_v2(...) | yes | postgres | pg_catalog, public | 006e8149a2d2a36f20c67ad2d095cec6 |
| public.edit_org_sale_v2(...) | yes | postgres | pg_catalog, public | e5ae52a30cf58671846aaab454165b5c |

These are live Production definitions, not the candidate definitions in PR #2. The PR's advisory-lock and return-validation changes must be compared against these exact live baselines in a schema-faithful disposable database before release. Candidate CI fixtures do not establish complete before/after parity for owners, ACLs, RLS, triggers, constraints, and all indirect dependencies.


## Security finding triage — exact function behavior (read-only)

- app_private.drv_day_start(date) is a postgres-owned SQL IMMUTABLE function, SECURITY INVOKER (not SECURITY DEFINER), with ACL postgres-only. Its body converts a date to Asia/Tehran midnight. The mutable-search_path advisor finding is therefore a hardening/configuration issue, not evidence that anon/authenticated can call this helper through PostgREST. A future narrow fix may pin search_path to pg_catalog after confirming dependency behavior; it is outside this PR and was not applied.
- public.invite_peek(text) and public.guard_request_submit(text,text) are postgres-owned SECURITY DEFINER functions with pinned search_path and anon/authenticated EXECUTE. Both validate invite token state (expiry, revocation, use limit); guard submission also locks the invite row, caps names and pending requests, and increments use count only for a newly inserted request. Both return organization invite-code metadata for guard invites. Treat the token as a bearer capability and confirm that this disclosure is intentional in the product contract before changing it.
- public.acc_ingest(uuid,text,jsonb) is postgres-owned SECURITY DEFINER with pinned search_path and anon/authenticated EXECUTE. It validates an active organization bridge using a password hash, tracks failed attempts, caps batches at 500 and nested item arrays at 80, and upserts normalized invoice rows. Its effective rate-limit key depends on app_private.acc_client_key; proxy header trust still requires infrastructure verification.
- public.log_client_error(integer,text,text) is postgres-owned SECURITY DEFINER with pinned search_path and anon/authenticated EXECUTE. It truncates source/message fields and enforces a single global 200-row/hour cap before insert; because anon calls have auth.uid() = NULL and the cap is global, unauthenticated traffic may consume the shared allowance. Consider a separate per-IP/per-install throttle in a future, independently reviewed change.

These observations classify behavior and risk; they do not establish that any endpoint is currently abused. No privileges, functions, Auth settings, or Production data were changed.
