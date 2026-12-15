# Tony8 / SalesApp — production security snapshot

Date: 2026-12-15
Environment: production project `hdblioqfcudgkgdfwnlh`
Application baseline: v103

## Read-only audit boundary

This snapshot was produced from catalog, Supabase issue/advisor, and Edge Function source reads. No production settings, grants, functions, migrations, Edge Functions, or data were changed.

## Supabase catalog inventory

| Object | Count |
|---|---:|
| Public base tables | 60 |
| Public functions | 186 |
| Public RLS policies | 52 |
| Public triggers | 43 |
| Public constraints | 307 |
| Public indexes | 143 |
| Public tables with RLS enabled | 60 |
| Recorded migrations | 70 |

All 60 public tables currently report RLS enabled. That alone does not prove access isolation: policies, table grants, SECURITY DEFINER functions, and Edge Functions must be assessed together.

## Current Supabase issue groups (warning severity)

| Check | Findings | Assessment |
|---|---:|---|
| Anon can execute SECURITY DEFINER | 4 | Public entry points requiring contract-level review |
| Authenticated can execute SECURITY DEFINER | 164 | Mostly app RPC surface; inspect authorization inside each function, not blanket revoke |
| Leaked-password protection disabled | 1 | Auth configuration remains outstanding |
| RLS auth initplan performance | 9 | Optimization candidates |
| Duplicate indexes | 2 | Confirm usage and constraint dependencies before dropping |
| Extension in public schema | 1 (`pg_net`) | Review placement and dependencies |
| Multiple permissive policies | 6 | Check OR-composition and least-privilege intent |

### Four anon-executable SECURITY DEFINER entry points

- `acc_ingest(p_org, p_key, p_rows)`: checks active bridge, hashed shared key, lockout, payload type/size and row limits. Review key lifecycle, brute-force controls, and tenant scoping.
- `guard_request_submit(p_token, p_name)`: requires a valid unexpired guard invite and has per-invite rate limiting and pending-request cap. Review token entropy, response disclosure, and invite replay.
- `invite_peek(p_token)`: token lookup returns invite kind/role, organization name, and for guard invites the organization code. Confirm token entropy, expiry, revocation and intended disclosure.
- `log_client_error(p_ver, p_src, p_msg)`: bounds message/source lengths, derives actor from auth UID or trusted Cloudflare client-IP header, rate-limits, and stores a shortened message. Confirm header trust boundary and retention policy.

These findings are not automatically proof of exploitable vulnerabilities; they are exposed elevated-privilege RPCs and must be explicitly tested.

## Edge Function exposure snapshot

Production has 10 active Edge Functions. Only `nh-push-api-v2` currently has platform `verify_jwt=true`; several other functions have `verify_jwt=false` and rely on their own request authentication/secret checks. This setting alone is not a verdict.

- `nh-push-api` v2 has `verify_jwt=false`, wildcard CORS, uses the service-role key, and accepts subscription upsert/unsubscribe/test requests without verifying a user or proving endpoint ownership. This is a material legacy endpoint risk. The frontend baseline scan previously found no active reference to it, but before disabling it, confirm no external consumers, cron jobs, triggers, admin clients, or other integrations depend on it.
- `nh-push-api-v2` has `verify_jwt=true`, verifies the bearer token with Auth, and applies user/endpoint ownership and per-user rate limiting. It is the safer candidate for the current client.
- `nh-push-send` and `send-push` have `verify_jwt=false` but validate dedicated server-side secrets before using service-role access. Keep secrets server-side and verify rotation/cron configuration.
- `staff-login`, `staff-admin`, `guard-login`, and `guard-admin` have `verify_jwt=false` but perform their own code or bearer-token checks. Negative tests must prove missing, expired, wrong-org, and low-privilege credentials are rejected.
- `owner-assistant` must be separately reviewed for explicit Auth validation and owner authorization before it is treated as safe.

## Immediate priorities

1. Keep Production untouched while preparing staging.
2. Review and plan retirement of legacy `nh-push-api` after consumer verification; do not disable it blindly.
3. Review `owner-assistant` auth, tenant scoping, prompt/data exposure, and rate limits.
4. Configure leaked-password protection after an explicit Auth policy decision.
5. Optimize the nine RLS initplan policies and assess duplicate indexes only after staging tests and query-plan evidence.
6. Run negative tests for the four anon SECURITY DEFINER RPCs and all public Edge endpoints.

## Staging status

The separate project `rrnopxckvueqiidwzjzq` is ACTIVE_HEALTHY and empty. It has no production data, no public tables, no migrations, and no Edge Functions. Security checks returning no findings on this empty database are not a certification of the application.

## Release gate

Do not claim security certification or production readiness until the schema is reproducibly deployed to staging, synthetic-role tests pass, endpoint tests pass, and the outstanding Auth/legacy endpoint decisions are closed.


## Additional Edge Function review — owner-assistant

- Platform `verify_jwt=false`, but handler rejects requests without a Bearer token and forwards the token to Supabase Auth/RPC.
- `owner_assistant_context()` calls `app_private.sub_owner_req()`; the helper rejects null Auth UID and users not present in `public.sub_owners`. This is a meaningful owner gate.
- The Anthropic API key is read from server-side environment and is not returned to the browser.
- The current rate limiter is an in-memory timestamp shared only within one Edge Function isolate (`last`); it is not a durable per-user or globally coordinated limit. Multiple isolates/restarts can bypass it. Add a database-backed per-user rate limit before broad production exposure.
- Context data is capped at 60 KB and the prompt instructs the model to treat data as untrusted. Continue to treat this as defense-in-depth, not a substitute for authorization and output validation.
