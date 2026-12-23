# Tony8 — Accounting bridge ingest validation

**Status:** Candidate only; not applied to Staging or Production.  
**Function:** `public.acc_ingest(uuid,text,jsonb)`  
**Candidate:** `sql/candidates/acc-ingest-atomic-validation-v1.sql`

## Live schema verification (2026-12-16)

Read-only catalog inspection of Production and Staging confirmed matching definitions for the six tables used directly or indirectly by this RPC:

- `acc_bridge`: 9 columns; UUID organization primary key; bcrypt key hash; key hint; source name; unit factor constrained to 1 or 10; active flag; created/last-seen timestamps; last count.
- `acc_invoices`: 11 columns; **UUID** primary key with `gen_random_uuid()`; BIGINT nonnegative amount; kind constrained to `sale` / `return`; organization foreign key; unique `(organization_id, kind, invoice_no)`; JSONB items; timestamps.
- `acc_seller_map`: composite primary key `(organization_id, ext_key)`; foreign keys to organizations and organization memberships.
- `organization_memberships`: 7 columns; UUID primary key; organization and Auth user foreign keys; role/status checks; unique organization/user pair; seller mapping target.
- `profiles`: 5 columns; Auth user foreign key; avatar check; seller name source.
- `staff_login_fails`: 4 columns; text primary key; attempt count; lock expiry; updated timestamp.

All six tables have RLS enabled and FORCE RLS disabled in both environments. No direct table privileges are granted to `anon`. `authenticated` has SELECT on `organization_memberships` and INSERT/SELECT/UPDATE on `profiles`; it has no direct privileges on the four accounting/lockout tables. `service_role` has the table privileges used by the RPC. Production additionally exposes the PostgreSQL `MAINTAIN` privilege to `service_role` on these tables; that privilege was not present in the Staging catalog, and the difference is environment/catalog-version metadata rather than a candidate requirement.

The live `acc_ingest` owner is `postgres`, it is SECURITY DEFINER, its pinned search_path is `pg_catalog, public, extensions`, and its explicit EXECUTE ACL is exactly `postgres`, `anon`, `authenticated`, and `service_role` (no PUBLIC grant). The `acc_ingest` body fingerprint matches between Production and Staging.

The live helper implementations of `app_private.acc_client_key`, `app_private.acc_norm`, `public.staff_lock_minutes`, and `public.staff_bump` were captured read-only and are included in the disposable test fixture. The real `pgcrypto` extension is used for bcrypt hashing/verification rather than a plaintext `crypt` stub.

## Test fixture fidelity and explicit boundaries

The PostgreSQL 16 disposable fixture now models the live columns, defaults, relevant indexes, primary/foreign/check/unique constraints, RLS flags and relevant support-table policies/triggers. It includes a minimal `organizations(id)` and `auth.users(id)` parent contract solely to satisfy the real foreign keys.

The two profile triggers and membership push trigger are represented by inert test-only trigger functions with the same trigger names and timing/events. Their unrelated workspace, notification and profile-guard side effects are deliberately not imported. The test uses fixed disposable UUIDs and never connects to Supabase.

## Confirmed original defects

1. Unknown `kind` values were silently coerced to `sale`; only case-insensitive `return` became a return.
2. Amount parsing removed every character except digits and decimal points. A negative sign was discarded, so a negative amount could become positive.
3. Rows with missing/oversized invoice numbers or unparsable amounts were silently skipped while the RPC could still return `ok: true`.
4. Invalid or oversized `items` arrays silently became an empty array.
5. Item quantity was copied from JSON without validating type, positivity, range, or precision.
6. Item totals were permissively cleaned and could become zero or a positive value after invalid characters were removed.

## Candidate behavior

- Performs a complete validation/normalization pass before any invoice or seller-map writes.
- Rejects malformed invoice objects, invoice numbers, unknown kinds, invalid void flags, malformed/negative amounts, and bigint overflow.
- Accepts Persian and Arabic-Indic digits and retains the existing timestamp, seller mapping, invoice upsert, void, lockout and batch-cap behavior.
- Allows nullable item quantity for backward compatibility, but any supplied quantity must be numeric, positive, at most 9999, and have no more than three decimal places.
- Keeps missing/blank item totals as zero for backward compatibility; supplied totals must be valid, nonnegative numeric values and fit bigint after unit conversion.
- Rejects non-array items and arrays over 80 entries instead of silently discarding them.
- Applies the fully validated batch only after all rows pass. Unexpected database errors abort the RPC transaction.
- Preserves invoice upsert identity `(organization_id, kind, invoice_no)`, void semantics, seller mapping, unit factor, and timestamp fallback.
- Uses `CREATE OR REPLACE FUNCTION` with the same signature, SECURITY DEFINER setting, pinned search_path, owner and existing explicit ACL.

## Verification coverage

The disposable PostgreSQL suite covers:

- Live table column types/defaults and UUID invoice primary key.
- Live primary/foreign/check/unique constraints and relevant indexes.
- RLS flags, relevant support-table policies/triggers, and service-role table access fixture.
- Real pgcrypto bcrypt key verification and the live lockout helper behavior.
- Exact RPC owner, SECURITY DEFINER, pinned search_path and explicit ACL (including service_role and no PUBLIC grant).
- Persian-digit conversion, unit scaling, sale/return kinds, UUID invoice ID generation, seller-to-membership mapping.
- Negative/malformed/overflow amounts, unknown kinds, invalid void flags, quantity bounds/precision, malformed/negative/overflow item totals.
- Invalid item shapes, 80-item cap, missing invoice number, non-object invoice rows.
- 501-row and over-1-MiB payload caps.
- Atomic rejection when a later row is invalid, including no seller-map prefix writes.
- Upsert idempotency and void deletion.

CI uses a disposable PostgreSQL 16 service only. It does not connect to Supabase, create Auth users in a hosted project, or touch Production/Staging data.

## Rollback

Before any future approved application, capture the live definition and metadata:

```sql
select pg_get_functiondef('public.acc_ingest(uuid,text,jsonb)'::regprocedure);
select p.proowner::regrole as owner, p.prosecdef, p.proconfig, p.proacl
from pg_proc p
where p.oid='public.acc_ingest(uuid,text,jsonb)'::regprocedure;
```

The exact pre-change Production function body is preserved in `sql/candidates/acc-ingest-atomic-validation-v1.rollback.sql`. To roll back an approved application, execute that file in a transaction, then re-check owner, SECURITY DEFINER, pinned search_path, and explicit grants against the captured baseline. This rollback candidate is not to be run unless a separate rollback approval is given.

## Release blockers

This is a schema-faithful disposable PostgreSQL fixture, not a hosted Supabase integration test. Before any Staging/Production application:
1. Confirm the accounting sender's real payload contract and supported numeric formatting.
2. Review the deliberate test-only no-op trigger bodies and ensure no hidden dependencies are required by the RPC path.
3. Run a separately approved hosted Staging validation if required.
4. Obtain explicit approval for each hosted migration or function replacement.
5. Keep merge and deploy as separate explicitly approved actions.
