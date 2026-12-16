# Tony8 — Anonymous client-error RPC restriction candidate

**Date:** 2026-12-16  
**Scope:** Read-only Production inspection plus an isolated SQL/ACL candidate. No Supabase writes or deployments.

## Finding

Production exposes `public.log_client_error(integer,text,text)` as a `SECURITY DEFINER` function. Its ACL explicitly grants EXECUTE to both `anon` and `authenticated` (and `service_role`). The function inserts into `public.app_errors` and uses `request.headers ->> 'cf-connecting-ip'` as the anonymous actor identifier for rate limiting.

The header is part of the incoming request context; a direct caller of the Supabase RPC must not be assumed to have passed through the Tony8 Cloudflare Worker. Therefore the function-level IP rate limit is not a trustworthy security boundary for anonymous callers unless the gateway is proven to overwrite and protect that header. This review did not establish that guarantee.

The active v103 UI calls this RPC from its client-side error reporter. The reporter is documented in the source as available while signed in **or** while the guard desk is open. Revoking anonymous execution will therefore stop anonymous/guard-mode telemetry, while preserving authenticated telemetry.

## Candidate mitigation

`sql/candidates/restrict-anon-client-error-logging-v1.sql` revokes only the explicit `anon` EXECUTE grant and asserts that authenticated execution remains available. It does not change the function body, table data, RLS, or any other RPC.

The isolated PostgreSQL ACL regression test verifies the intended permission boundary. It is not a hosted Supabase test.

## Decision and rollout gates

- This is a conservative security-versus-observability tradeoff: less unauthenticated telemetry in exchange for removing an exposed privileged write endpoint from the anonymous role.
- Confirm that losing guard-mode anonymous error telemetry is acceptable.
- Validate the candidate against a schema-faithful Staging environment and confirm the exact ACL there.
- Obtain explicit approval before applying any Production migration.

## Related live Advisor findings

The Production Advisor also reports four anon-executable SECURITY DEFINER functions. This candidate addresses only `log_client_error`; `acc_ingest`, `guard_request_submit`, and `invite_peek` are separate intentionally public workflows and require individual threat-model review rather than blanket revocation.
