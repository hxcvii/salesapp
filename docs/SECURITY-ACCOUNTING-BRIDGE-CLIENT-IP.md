# Tony8 — Accounting bridge client-IP trust

**Date:** 2026-12-16  
**Status:** Candidate hardening; not deployed.

## Finding

Production `app_private.acc_client_key(uuid)` derives the failed-key rate-limit bucket from `cf-connecting-ip`, but falls back to `x-real-ip` when the former is absent.

The function is called by the SECURITY DEFINER accounting-ingest RPC before password verification. The API function already has a high-entropy 128-bit generated bridge key and bcrypt-style hash verification; this finding does **not** establish that the bridge key can be guessed. It is a defense-in-depth weakness in the supplementary per-client throttling identity: a caller-controlled fallback header should not be treated as a trusted network identity.

Supabase documents that its managed API gateway supplies `cf-connecting-ip` on every request. Its documentation also says that on self-hosted deployments the chosen client-IP header must be overwritten by the proxy. The candidate therefore uses only the managed-platform header and does not fall back to `x-real-ip`.

## Candidate

`sql/candidates/trust-platform-client-ip-only-v1.sql` removes the `x-real-ip` fallback. Missing or invalid trusted IPs map to the existing per-organization `:noip` bucket. The function signature, caller permissions, password verification, and accounting data behavior are unchanged.

## Evidence

Synthetic PostgreSQL regression covers:
- valid IPv4 normalization;
- caller-supplied `x-real-ip` alone;
- invalid `cf-connecting-ip` plus forged `x-real-ip`;
- comma-separated forwarding chain rejection;
- IPv6 normalization;
- null organization behavior.

## Safety and caveat

- No Production or Staging writes were made.
- No live requests or bridge keys were used in tests.
- Hosted Supabase supplies `cf-connecting-ip` according to platform documentation; if the deployment is moved behind a different proxy, its trusted-header contract must be revalidated.
- If the trusted header is unexpectedly absent, legitimate clients share the existing `:noip` bucket. Monitor this after any approved rollout.
- Candidate requires explicit Production approval before applying.
