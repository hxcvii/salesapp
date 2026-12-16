# Tony8 — Accounting bridge ingest validation

**Status:** Candidate only; not applied to Staging or Production.  
**Function:** `public.acc_ingest(uuid,text,jsonb)`  
**Candidate:** `sql/candidates/acc-ingest-atomic-validation-v1.sql`

## Confirmed findings

The Production definition inspected read-only on 2026-12-16 showed:

1. Unknown `kind` values were silently coerced to `sale`; only case-insensitive `return` became a return.
2. Amount parsing removed every character except digits and decimal points. A negative sign was discarded, so a negative amount could become positive.
3. Rows with missing/oversized invoice numbers or unparsable amounts were silently skipped while the RPC could still return `ok: true`.
4. Invalid or oversized `items` arrays silently became an empty array.
5. Item quantity was copied from JSON without validating type, positivity, range, or precision.
6. Item totals were permissively cleaned and could become zero or a positive value after invalid characters were removed.

The existing function also had important controls that must remain: bridge-key hash verification, failed-attempt lockout, 500-row and 1 MiB batch caps, invoice upsert key, void deletion, seller normalization/mapping, unit conversion, timestamp fallback, and the existing public RPC signature.

## Candidate behavior

- Performs a complete validation/normalization pass before writing any invoice or seller-map row.
- Rejects malformed invoice objects, invoice numbers, unknown kinds, invalid void flags, malformed/negative amounts, and bigint overflow.
- Accepts Persian and Arabic-Indic digits and retains the existing comma/grouping/currency-text cleanup behavior; negative signs are not stripped into positive amounts.
- Allows nullable item quantity for backward compatibility, but any supplied quantity must be numeric, positive, at most 9999, and have no more than three decimal places.
- Keeps missing/blank item totals as zero for backward compatibility; supplied totals must be valid, nonnegative numeric values and fit bigint after unit conversion.
- Rejects non-array items and arrays over 80 entries instead of silently discarding them.
- Applies the fully validated batch only after all rows pass. Unexpected database errors abort the RPC transaction; invalid rows no longer produce a partial-success response.
- Preserves invoice upsert identity `(organization_id, kind, invoice_no)`, void semantics, seller mapping, unit factor, and timestamp fallback.
- Uses `CREATE OR REPLACE FUNCTION` with the same signature, SECURITY DEFINER setting, and pinned search_path. PostgreSQL preserves the existing function owner and ACL on replacement; the isolated regression explicitly checks the anon/authenticated execute grants survive.

## Deliberate compatibility decisions

- Missing or JSON-null `kind` still defaults to `sale`; any explicit value other than `sale` or `return` is rejected.
- Missing/blank item totals still normalize to zero.
- Missing/null item quantity remains null, as before. A supplied quantity is validated.
- Invalid timestamps still fall back to `now()`, and timestamps more than one day in the future are clamped to `now()`, matching current behavior.
- Zero invoice and item totals remain allowed; negative values are rejected.
- No equality check is imposed between invoice amount and the sum of item totals because taxes, discounts, rounding and source-system conventions have not yet been established.

## Verification

The isolated PostgreSQL suite covers:
- Persian-digit conversion and unit scaling;
- sale and return kinds;
- negative and malformed invoice amounts;
- unknown invoice kinds and malformed void flags;
- invalid, negative, zero and over-precision quantities;
- malformed and negative item totals;
- non-array/invalid item rows and the 80-item cap;
- missing invoice numbers and non-object invoice rows;
- 501-row and over-1-MiB payload caps;
- atomic rejection when a later row is invalid;
- upsert idempotency and void deletion;
- preservation of the RPC's anon/authenticated execute ACL and SECURITY DEFINER/search_path metadata.

CI uses a disposable PostgreSQL 16 service only. It does not connect to Supabase, create Auth users, or touch Production/Staging data.

## Rollback

Before any future approved application, capture the live definition and metadata:

```sql
select pg_get_functiondef('public.acc_ingest(uuid,text,jsonb)'::regprocedure);
select p.proowner::regrole as owner, p.prosecdef, p.proconfig,
       coalesce(array_agg(g.grantee || ':' || g.privilege_type), '{}') as grants
from pg_proc p
left join information_schema.routine_privileges g
  on g.routine_schema='public'
 and g.routine_name='acc_ingest'
where p.oid='public.acc_ingest(uuid,text,jsonb)'::regprocedure
group by p.oid, p.proowner, p.prosecdef, p.proconfig;
```

The exact pre-change Production function body is preserved in `sql/candidates/acc-ingest-atomic-validation-v1.rollback.sql`. To roll back an approved application, execute that file in a transaction, then re-check owner, SECURITY DEFINER, pinned search_path, and anon/authenticated/service_role grants against the captured baseline. This rollback candidate is not to be run unless a separate rollback approval is given.

## Release blockers

This is synthetic PostgreSQL validation, not hosted Supabase testing. Before any Staging/Production application:
1. Confirm the accounting sender's real payload contract and supported numeric formatting.
2. Run the same suite against a schema-faithful disposable Supabase environment.
3. Verify the live function owner, ACLs and all dependent helper signatures.
4. Obtain explicit approval for each hosted migration or function replacement.
5. Keep merge and deploy as separate explicitly approved actions.
