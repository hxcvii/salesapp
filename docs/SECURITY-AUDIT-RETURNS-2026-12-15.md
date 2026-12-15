# Tony8 Staging Security Audit — Return/Exchange Findings

Date: 2026-12-15
Environment: TONY8-STAGING (`rrnopxckvueqiidwzjzq`)
Scope: Read-only review of SECURITY DEFINER routines and return-related constraints.
Production impact: None. No production SQL or application code was changed.

## Executive summary

A high-priority financial-integrity issue was identified in the return workflow. The current RPC implementations do not fully validate returned quantities and refund values against the original sale items and the remaining refundable balance. The approval path does not independently enforce a cumulative refund ceiling.

This is a confirmed code-path weakness from static database-function inspection. It has not yet been exercised end-to-end because the staging project currently has no synthetic Auth users or sales fixtures.

## Evidence

### `public.request_return(p_sale_id, p_reason, p_items)`

- Uses `app_private._return_auth` to authorize the caller.
- For a personal sale owned by the caller, `_return_auth` returns `self`, and the RPC sets the return status directly to `completed`.
- Iterates over supplied `p_items` and inserts positive `quantity` and non-negative `unit_refund_minor` values.
- It does not compare the returned quantity with the sold quantity for the referenced sale item.
- It does not verify that `unit_refund_minor` is bounded by the original item's unit price / allowed refund policy.
- It does not enforce a cumulative remaining-refund ceiling against prior approved/completed returns.
- It does not reject a second pending/completed return for the same sale as a whole.

### `public.exchange_sale(...)`

- Uses the same authorization helper.
- Validates that new exchange items are structurally plausible.
- For the returned items, it accepts positive quantities and non-negative unit refund values but does not enforce the original sold quantity or remaining refundable amount.

### `public.review_return(p_return_id, p_decision)`

- Checks that the return is pending and that the caller can access the sale's organization/branch.
- Changes the return status to approved/rejected.
- It does not recalculate and enforce the return amount against original item quantities or the sale's remaining refundable balance before approval.

### Database constraints

The inspected constraints enforce positive return quantity, non-negative unit refund/total, foreign-key linkage to the correct sale and sale item, and unique `(return_id, sale_item_id)`. They do not enforce upper bounds against original sale-item quantities or amounts.

### Cumulative refund helper

`app_private._refunded(p_sale)` sums refund totals for returns in `approved` or `completed` status. This helper is used by sale deletion logic, but the reviewed return creation/approval paths do not use it as an approval ceiling.

## Risk

A caller may submit a return with quantities or refund values exceeding the original sale item values. In organization workspaces, a reviewer may approve such a request because the approval RPC does not revalidate the financial ceiling. In personal workspaces, the seller's return can be marked completed immediately, so this is not limited to manager approval mistakes.

Potential consequences include inflated refund totals, inaccurate return/commission reporting, and inconsistent sale deletion eligibility.

## Recommended remediation (not applied)

1. Treat client-supplied return quantities and refund amounts as requests, not trusted accounting values.
2. Derive or cap refund values server-side from the original `sale_items` rows and the product's permitted return policy.
3. Enforce per-item cumulative returned quantity <= original sold quantity.
4. Enforce cumulative approved/completed refund amount <= the original sale's refundable amount.
5. Lock the original sale row and relevant sale-item/return rows (`FOR UPDATE`) while validating and creating/approving a return to prevent concurrent over-refunds.
6. Revalidate the same invariants inside the approval RPC; never rely only on validation performed when the request was created.
7. Prevent duplicate active return requests or define and enforce a clear partial-return model.
8. Add bounds for item count, quantity, unit refund, and total amount; reject malformed JSON rather than silently skipping invalid items.
9. Add regression tests for personal returns, organization seller requests, manager approvals, duplicate requests, partial returns, concurrent approvals, and over-refund attempts.

## Other audited SECURITY DEFINER observations

- The four SECURITY DEFINER routines executable by `anon` are `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`.
- Each has a distinct public-use pattern: keyed accounting ingestion, invite-token guard request submission, invite-token preview, and rate-limited client error logging. No blanket privilege revocation was made.
- `acc_ingest` checks an active organization bridge and verifies a bcrypt-hashed secret before writing invoice data.
- `invite_peek` returns organization metadata only when a valid, unexpired, unrevoked, unused invite token is supplied; guard invite previews additionally return the organization invite code. Review whether that extra field is still required by the client.
- The inspected organization/admin RPCs generally check `auth.uid()` and organization-scoped roles. Full cross-tenant proof still requires two authenticated test users and synthetic organization fixtures.
- Fixed `search_path` settings were present on the inspected SECURITY DEFINER functions.

## Validation status

- Static function review: completed for the four anon-executable SECURITY DEFINER functions, return/exchange functions, and selected organization, accounting, staff, and subscription-owner functions.
- Unauthenticated RPC rejection tests: passed in staging in the previous QA wave.
- Authenticated tenant-isolation and return regression tests: blocked until two synthetic Auth users and test fixtures are created in staging.
- Production changes: none.
- Remediation: not applied; requires a focused migration and regression tests before staging deployment.
