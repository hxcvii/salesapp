# Tony8 v103 — Backend and Tenant-Isolation Review

Date: 2026-12-10
Repository: hxcvii/salesapp
Branch: chore/sync-v103-source

## Scope and limits

Static review of files present in this branch only. No Supabase project was queried, no SQL was executed, no Edge Function was deployed, and no customer data was accessed. This is not a live backend security certification.

## Inventory result

- The branch contains SQL reference/migration files under `sql/` and frontend callers under `src/js/`.
- No `supabase/functions/` source tree is present in the branch archive. In particular, source for `staff-login`, `guard-login`, `send-push`, `nh-push-api`, `nh-push-send`, and the other active Edge Functions cannot be audited from this repository snapshot.
- The SQL comments explicitly describe the staff-login Edge Function source as absent from the archive.
- Because deployed function code and live database definitions are unavailable here, no claim is made that the SQL in this repository matches production.

## Findings

### B-01 — Active Edge Function implementations are absent
Severity: High / verification blocker.
The frontend invokes `staff-login` and `guard-login`, but their server implementations are not in this branch. The push backend implementations are also absent. Their authentication, service-role handling, CORS, rate limiting, tenant authorization, input validation, and token issuance cannot be verified.
Required action: recover the exact deployed function sources (or export them from Supabase), record their deployed versions, and review each before modifying or redeploying.

### B-02 — Guard SQL relies on trusted service-role Edge Functions for privileged operations
Severity: High / conditional.
`guard_login`, `guard_register`, and `guard_update` are SECURITY DEFINER functions and are revoked from public/anon/authenticated, then granted to service_role. This is a sound database boundary only if the Edge Function authenticates and authorizes every caller before using service_role. That essential server-side check is not verifiable because the function source is missing.
Required action: inspect the deployed Edge Function and verify manager membership/role and organization ownership on every registration/update request; never trust a client-supplied organization or actor ID alone.

### B-03 — Guard event RPC authorization depends on app_private.gate_device
Severity: Medium / verification blocker.
`gate_add_event` and `gate_report_incident` are SECURITY DEFINER and require an authenticated user plus a matching gate device. Guard-user IDs are additionally checked against the selected guard. The implementation and grants of `app_private.gate_device`, plus the live RLS policies and function grants, are not available in the reviewed source set. Therefore cross-organization isolation cannot be confirmed.
Required action: retrieve the live definitions and grants for `app_private.gate_device`, `gate_add_event`, `gate_report_incident`, and the underlying gate tables; test with two synthetic organizations and users.

### B-04 — SQL files are historical reference material, not proof of deployed state
Severity: High / operational.
The repository contains versioned SQL scripts with comments indicating some were not run or require post-deploy steps. The branch also lacks a live schema/function snapshot. Re-running these scripts against production without comparing the current database could overwrite newer definitions or create inconsistent state.
Required action: export current schema, RLS policies, function definitions, grants, triggers, and migration history from the actual Supabase project. Compare first; do not replay old SQL files blindly.

### B-05 — Staff login rate limiting and PIN handling are specified but not verifiable
Severity: High / verification blocker.
`sql/v59-hardening.sql` explicitly says the staff-login Edge Function source is missing and lists required controls: per-organization failed-attempt tracking, a 10-minute lock after five failures, hashed PIN storage, and uniform failure responses. These requirements cannot be confirmed from the client code.
Required action: verify server-side bcrypt/Argon2 hash verification, organization-scoped throttling, non-enumerating responses, and resistance to IP/header spoofing.

## Positive controls visible in reviewed SQL

- Guard login and guard administration RPCs are not executable by anon/authenticated roles in the checked-in v63 script; execution is granted to service_role.
- Guard PIN values are stored through `extensions.crypt(..., extensions.gen_salt('bf'))` in the checked-in registration/update SQL.
- Guard list access checks `auth.uid()` and `app_private.is_org_admin(p_org)`.
- Gate event/incident functions validate the organization and branch context in the checked-in definitions.

These observations apply only to the checked-in SQL text, not necessarily the live database.

## Decision

- Static backend review: INCOMPLETE — critical server source and live schema are missing.
- Tenant-isolation assurance: NOT ESTABLISHED.
- Production / real customer data: NOT APPROVED by this review.
- No database, Edge Function, deployment, or `main` branch changes were made.

## Safest next step

Obtain read-only exports from the actual Supabase project:
1. deployed Edge Function source for every active function;
2. live SQL definitions and grants for SECURITY DEFINER functions;
3. RLS policies and table grants for organization-owned tables;
4. current migration history and function deployment timestamps.

Then compare these exports against the branch before proposing any production changes.
