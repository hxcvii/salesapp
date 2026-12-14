# Production schema, trigger-function and sequence ACL snapshot — 2026-12-14

> Read-only ACL inspection from Supabase Production project `hdblioqfcudgkgdfwnlh`. No row data, secret values, or credentials were read. No grants, schema ACLs, functions, or Production objects were changed.

## Schema USAGE and CREATE ACL snapshot

| Schema | Owner | Relevant observed ACL |
|---|---|---|
| app_private | postgres | postgres: USAGE+CREATE; authenticated: USAGE |
| public | pg_database_owner | PUBLIC, anon, authenticated, service_role: USAGE; CREATE is owner-scoped |
| auth | supabase_admin | anon/authenticated/service_role: USAGE; CREATE remains admin-scoped |
| vault | supabase_admin | postgres: USAGE (grant option); service_role: USAGE; no anon/authenticated USAGE listed |
| net | supabase_admin | PUBLIC, anon, authenticated, service_role: USAGE; CREATE is admin-scoped |

This is a schema-level ACL snapshot, not a complete object-privilege export. The `app_private` schema is USAGE-accessible to authenticated, but this does not imply EXECUTE on its individual functions.

## Trigger function EXECUTE ACLs

The following functions are postgres-owned SECURITY DEFINER and have postgres-only EXECUTE ACLs in the catalog; effective EXECUTE checks for anon/authenticated/service_role returned false for all three API roles:

- `app_private.check_return_amount()`
- `app_private.check_return_quantity()`
- `app_private.push_send(uuid[], text, text)`
- `app_private.trg_push_membership()`
- `app_private.trg_push_owner()`
- `app_private.trg_push_return()`
- `app_private.trg_sales_period_lock()`

`public.audit_trg()` is postgres-owned SECURITY DEFINER with EXECUTE granted to postgres and service_role; effective EXECUTE is true for service_role and false for anon/authenticated. Its trigger attachment remains separate from direct function-call permission.

## Sequence ACL — important follow-up

The identity sequence `public.app_errors_id_seq` is postgres-owned. Its ACL explicitly lists:

- postgres: SELECT, UPDATE, USAGE
- anon: SELECT, UPDATE, USAGE
- authenticated: SELECT, UPDATE, USAGE
- service_role: SELECT, UPDATE, USAGE

This is broader than the parent `public.app_errors` table's API grants, where only service_role was listed, and the table has RLS enabled with zero policies. Sequence privileges do not grant table-row access, but anon/authenticated may be able to advance or inspect sequence state through sequence functions. Treat this as a narrow hardening candidate: first confirm whether any public ingestion/error-reporting contract relies on sequence access, then test revocation/ownership behavior in an isolated environment. **No sequence privilege was changed.**

## Staging requirements

1. Preserve schema USAGE/CREATE ACLs separately from object-level EXECUTE.
2. Preserve trigger-function ownership, SECURITY DEFINER flags, search_path configuration, and EXECUTE ACLs.
3. Include `app_errors_id_seq` ownership and ACLs in the fixture; test whether the API role's sequence access is required.
4. Review the broad sequence ACL as a separate security decision; do not revoke from Production based on this snapshot alone.
5. Continue capturing column-level grants, default privileges, and ACLs for every expanded dependency table/function.

**Status:** partial ACL inventory only. Not a complete schema clone, staging sign-off, or approval to alter Production. PR #2 remains Draft/HOLD/unmerged.
