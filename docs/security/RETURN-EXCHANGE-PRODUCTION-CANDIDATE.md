# Return / Exchange Production Parity Candidate

Status: Draft / HOLD. Candidate only; no hosted SQL has been applied.

## Read-only findings (2026-12-17)
Production fingerprints:
- request_return: a57bfad9fc10437b088a8796b052367e
- exchange_sale: 5422a5dc823bfefb139e41d4649b6a8a

Staging fingerprints:
- request_return: 9273c0c07c0b1c05a639b25b07ec76eb
- exchange_sale: c267d760a2bc2e1401ae5400034835a0
- app_private._validate_return_payload: 0ce3b5223eb97fcb34e124e5f4c7a2ef

The validator helper is absent in Production. _return_auth and _exchange_apply are identical in both environments (hashes 5d12dfab3b29d1020f3687577a96b66b and eb52a86cf1316e986b8f9464bef70654).

## Candidate behavior
Forward SQL is guarded by exact Production fingerprints and helper absence. It ports the inspected Staging validation behavior into the two Production RPCs. The candidate SQL is formatted independently, so its postconditions verify required logic and ACL properties rather than claiming byte-identical Staging fingerprints. The helper uses an empty search_path and has EXECUTE revoked from PUBLIC, anon, authenticated and service_role; only postgres receives explicit EXECUTE. Existing public RPC SECURITY DEFINER mode, owner, search_path and callable ACL are intended to remain unchanged.

Validation covers 1-30 rows, positive bounded quantities with 3-decimal precision, bounded nonnegative refund values, ownership of detailed sale item IDs, the single aggregate-line rule for quick sales, and validation of replacement items on exchange. Existing return amount/quantity triggers remain responsible for cumulative caps.

## Known limitations
- The validator itself does not calculate cumulative previous returns. Existing sale_return_items triggers enforce quantity/refund caps; verify their exact definitions and enabled state on target.
- SECURITY DEFINER is retained. This candidate does not redesign authorization.
- No concurrency stress test has run.
- Existing PR47 disposable integration fixture is the behavioral test reference; it omits push delivery and general audit logging and uses a local auth.uid stub, not signed JWT verification.
- Recheck Production RLS, triggers, constraints, FKs, table grants and Data API exposure immediately before any promotion.
- GitHub Actions cannot start due account spending/billing restriction. No SQL runtime test was executed; runner-start denials are neither test passes nor test failures.

## Required gates
1. Run test/sql/return-exchange-rpc-integration.test.sql in disposable PostgreSQL 15+.
2. Run the existing validator and save_sale regression fixtures.
3. Re-verify target triggers, constraints/FKs, RLS and table grants.
4. Run test/sql/return-exchange-production-parity-gate.test.sql against the intended target.
5. Independent review of forward and rollback SQL.
6. Explicit approval before any Production application.

Rollback restores the inspected Production RPC bodies and drops the newly added helper. It is fingerprint guarded and only safe if the forward candidate remains unchanged.
