# Tony8 Financial & Commission Function Audit
Date: 2026-12-15
Environment: TONY8-STAGING (`rrnopxckvueqiidwzjzq`)
Branch: `qa/tony8-wave1-security-financial-tests`

## Scope
Read-only source-level review of public commission, commission-payment, sales-summary, and accounting-ingestion functions and related RLS/constraints. No financial records were created or modified. Production was not changed.

## Commission payment controls — reviewed
### `create_commission_payment(...)`
- SECURITY DEFINER with fixed `search_path = pg_catalog, public`.
- Rejects unauthenticated calls.
- Creator must be an approved `accountant` membership in the supplied organization.
- Recipient must be an approved `seller` membership in the same organization.
- If a branch is supplied, seller must be assigned to that branch in the same organization.
- Amount must be positive; currency syntax is validated; period end cannot precede period start.
- Inserts the payment as `pending`, not paid.
- Composite foreign keys tie creator, recipient, and branch to the same organization.
- No direct authenticated INSERT policy exists for organization payment rows; creation is routed through the guarded RPC.

### `confirm_commission_receipt(p_payment_id)`
- SECURITY DEFINER with fixed search_path.
- Rejects unauthenticated calls.
- Only the approved seller who is the payment recipient can confirm.
- Only pending organization payments with no prior receipt confirmation can transition to paid.
- The confirming user and timestamp are stored.
- This function does not allow an accountant or another seller to confirm on the recipient's behalf.

### `set_commission_tiers(p_org,p_tiers)`
- SECURITY DEFINER with fixed search_path.
- Requires an authenticated approved organization admin.
- Requires an array of at most 10 tiers; percentage is >0 and <=100; minimum amount is nonnegative.
- Unique constraint prevents duplicate minimum thresholds within an organization.
- Delete-and-reinsert occurs within one function transaction, so an invalid tier aborts the transaction rather than leaving a partially replaced schedule.

## Commission payment RLS
- Personal payment rows are scoped to the current user and their own seller workspace.
- Organization payments are visible through separate accountant, branch/area manager, and approved recipient policies.
- No direct authenticated UPDATE/DELETE policy was found for commission payments in the reviewed policy set; receipt confirmation is via the guarded RPC.

## Public SECURITY DEFINER functions callable by anon — reviewed
Exactly four were returned by the current privilege query:
1. `acc_ingest(p_org,p_key,p_rows)`: requires an active accounting bridge and validates the supplied key with `crypt`; limits payload to 500 rows / 1 MiB; uses IP+organization scoped lockout and caps parsed invoice fields. This is an intentional machine-ingestion endpoint, but the integration key and source-IP trust boundary require separate operational review.
2. `guard_request_submit(p_token,p_name)`: requires a valid, unrevoked, unexpired guard invite with remaining uses; rate-limits to 30 requests per invite per hour; caps pending requests per organization.
3. `invite_peek(p_token)`: read-only invite preview; returns limited invite/organization metadata after token validity checks. This is an intentional public onboarding path; token entropy, expiry, and response minimization should be covered in the invite review.
4. `log_client_error(p_ver,p_src,p_msg)`: validates and truncates fields, rate-limits per authenticated user or Cloudflare client IP, and rejects anonymous requests when no trusted client IP is available.

No blanket privilege revocations were applied: these four functions have distinct public workflows and require intentional access.

## Findings / follow-up
- **No confirmed authorization bypass found in the reviewed commission payment functions.**
- `create_commission_payment` permits a nullable payment date (the table column is nullable); confirm the UI/business rule whether date should be mandatory before tightening it.
- Currency validation checks a three-uppercase-letter code in the RPC; it does not verify the code against a canonical currency registry. Current app currencies (including IRT/IRR) fit this format, but the UI and backend should share a documented allowlist if arbitrary currency codes are not intended.
- Authenticated tenant/role tests remain blocked: Staging has no Auth users or seeded organizations/memberships/payments. Static review is not a substitute for two-user cross-tenant execution tests.
- Accounting bridge key rotation, secret entropy, and Cloudflare header provenance need operational verification before enabling external ingestion in production.

## Current action
Audit findings documented. No schema, function, grant, secret, or Production change was made in this audit stage.
