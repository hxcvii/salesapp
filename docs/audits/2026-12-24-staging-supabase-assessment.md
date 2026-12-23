# Supabase Staging Assessment — 2026-12-24

Scope: read-only catalog inspection of the Staging project `TONY8-STAGING`
(`rrnopxckvueqiidwzjzq`, eu-west-1) plus anonymous negative tests against its
REST API. No business data rows were read. No writes were made to Staging,
production, or Cloudflare. Staging findings do not prove production state.

Method: scoped read-only Management API token (7-day expiry) with the
read-only database query endpoint, security/performance advisors, Edge
Function metadata and bundle inspection, and anonymous REST calls using the
publishable key. Synthetic authenticated users could not be created because
email confirmation is required and the email send rate limit was hit, so
authenticated cross-tenant tests remain pending (see `tools/staging-negative-tests.mjs`).

## Verified

- Project is `ACTIVE_HEALTHY`. 58 migrations are recorded; the latest are
  from 2026-12-15 and include `qa_sale_lifecycle_integrity_hardening` and
  `qa_remove_org_direct_sale_void_policy`.
- 61 public tables, RLS enabled on all of them. 46 tables have RLS with no
  policy, which denies API roles and forces access through RPCs. 51 policies
  exist in total (25 SELECT, 14 INSERT, 8 UPDATE, 4 DELETE).
- The broad organization sales UPDATE policy is absent in Staging. UPDATE on
  `sales` is limited to the personal-workspace owner. Organization sale
  INSERT requires an approved membership and branch scope. `save_sale` is
  `SECURITY INVOKER`, so RLS applies to it.
- 232 functions exist in `public` and `app_private`. Every
  `SECURITY DEFINER` function sets `search_path`. 155 of the 159 client RPCs
  exist in Staging; the missing four are the gate incident audio RPCs
  (`gate_change_log`, `gate_incident_attach_audio`, `gate_incident_audio`,
  `gate_incident_audio_ids`).
- 31 `SECURITY DEFINER` functions executable by `authenticated` do not check
  `auth.uid()` directly, but nearly all delegate to `app_private` guard
  helpers such as `sub_owner_req`, `drv_guard`, `can_view_gate`,
  `is_org_accountant`, and `_return_auth`. Dynamic SQL appears only in the
  owner-guarded `owner_isolation_test`. `user_metadata` is read only by the
  `handle_new_user` trigger, not for authorization.
- Anonymous executable functions are limited to `acc_ingest` (internal
  client key), `guard_request_submit` (internal rate limits), `invite_peek`,
  `log_client_error`, and two `app_private` helpers.
- Anonymous negative tests: SELECT on `sales`, `organizations`, and
  `profiles` returns 401 permission denied, and `owner_revenue` returns 401
  permission denied for anon.
- Advisors: 164 authenticated and 4 anon `SECURITY DEFINER` executable
  warnings, 46 RLS-enabled-no-policy infos, 1 extension-in-public warning
  (`pg_net`). Performance: 54 unindexed foreign keys, 50 unused indexes,
  9 auth RLS initplan warnings, 5 multiple permissive policy warnings,
  2 duplicate indexes.
- 9 Edge Functions are ACTIVE. 8 have `verify_jwt=false` and authenticate
  in-function: staff/guard login shows lock and rate handling with a
  `token_hash` session flow, admin functions call `getUser` and return
  401/403, `owner-assistant` checks the Authorization header, and
  `nh-push-api-v2` has rate limiting and `getUser`. No hardcoded JWT was
  found in the bundles.
- Staging backup list is empty and PITR is off. This says nothing about
  production backups.

## Suspected

- `send-push` shows no Authorization check in its user code segment, though
  it returns 401/403, which suggests a shared-secret header. Unverified.
- `acc_ingest` and `guard_request_submit` are anon-reachable by design and
  rely on internal keys and rate limits. Their abuse resistance is not yet
  proven by negative tests.

## Not yet investigated

- Authenticated cross-tenant behavior: seller in one organization reading or
  writing another organization's sales, guard identity reading sales, and
  return/exchange concurrency. These need synthetic authenticated users.
- Whether production matches Staging. Production remains untouched and
  unverified.

## Next steps

1. Run `tools/staging-negative-tests.mjs` with synthetic Staging users to
   prove cross-tenant, guard, and anon denial, and record results here.
2. Version-control the full schema, RLS policies, function ACLs, and Edge
   Function sources so this catalog is reviewable in the repo.
3. Add the four missing gate incident audio RPCs to Staging or remove the
   client calls, so client and Staging contracts match.
4. Decide RPO/RTO and prove an encrypted backup restore drill on an
   isolated target before claiming backup coverage.
