# Public SECURITY DEFINER RPC review — 2026-12-14

Scope: read-only source/privilege review of the four public RPCs flagged as executable by `anon` in the Supabase security advisor. No grants, function bodies, Auth settings, or data were changed.

## Verified database facts

All four functions are owned by `postgres`, are SECURITY DEFINER, have explicit search_path settings, and currently grant EXECUTE to `anon` and `authenticated`.

| RPC | Observed guardrails | Review disposition |
|---|---|---|
| `acc_ingest(p_org,p_key,p_rows)` | Requires an active organization bridge and matching stored crypt hash; applies per-IP failed-key lockout; validates JSON array and caps batches at 500; caps invoice items at 80. | Public endpoint may be intentional for an external accounting connector. Verify key entropy/rotation, IP trust boundary, and that bridge key hashes cannot be read through any API path. Do not revoke blindly. |
| `guard_request_submit(p_token,p_name)` | Locks invite row; requires unrevoked, unexpired guard invite with remaining uses; validates name length; caps pending requests at 15; increments invite usage for new request. | Public invite workflow appears intentional. Review returned `org_code` exposure and push side effects; verify token entropy and public UI contract. |
| `invite_peek(p_token)` | Returns invite kind/role/org name/expiry for valid unrevoked invite; for guard invites also returns organization invite code. | Public preview appears intentional, but guard invite-code disclosure is a distinct exposure requiring product-owner confirmation. Check whether the organization invite code is a secret or merely a public identifier. |
| `log_client_error(p_ver,p_src,p_msg)` | Rejects empty message; caps stored source/message lengths; uses a global 200/hour count and 2% opportunistic cleanup. | Public telemetry endpoint may be intentional. Global cap can permit cross-client exhaustion; consider per-IP/per-installation throttling and stricter payload validation in a separately tested change. |

## Important implementation detail

`app_private.acc_client_key(p_org)` derives the failed-login bucket from `cf-connecting-ip`, falling back to the rightmost `x-forwarded-for` value, then to `noip`. Confirm that public traffic reaches Postgres only through the trusted Cloudflare/Supabase proxy chain; otherwise forwarded-IP assumptions may be spoofable. The function itself has a pinned `search_path=pg_catalog`.

## Decision

- The advisor's `anon EXECUTE` finding is real, but it does not by itself prove a vulnerability: each of these functions has a plausible public workflow and function-specific controls.
- No blanket REVOKE was applied. Doing so could break external accounting ingest, guard onboarding, invite previews, or client telemetry.
- Highest-priority owner decision: confirm whether returning `organizations.invite_code` from guard-mode `invite_peek` and `guard_request_submit` is intended and safe. If not, design a backward-compatible response change and test the public guard onboarding flow.
- Separate hardening candidates: robust rate limiting for telemetry, verify trusted forwarded-IP topology, and document key rotation/entropy for accounting bridge keys.
- The other 166 authenticated-executable SECURITY DEFINER findings require a role/ownership matrix and function-by-function review; the count alone is not actionable proof of privilege escalation.

## Release gate

**HOLD.** This review is advisory only. Do not change Production privileges or function behavior until product contracts, frontend callers, external integrations, and staging tests are verified.
