# Return/refund cumulative guard — review and test plan

**Status:** SQL candidate only; not applied to Staging or Production.  
**Target functions:** `app_private.check_return_quantity()`, `app_private.check_return_status_reservation()`, and the lock-order-only replacement of `public.review_return(uuid,text)`  
**Evidence baseline:** Production currently has a BEFORE INSERT-only trigger named `trg_check_return_quantity`; the Staging catalog must be checked independently before migration. The Production function caps quick-sale aggregate refunds and detailed returned quantity, but does not cap detailed refund money against the sold line's `line_total_minor` or serialize the sale-wide total for detailed returns.

## Financial invariant

For every sale:
- Sum of active return reservations (`requested`, `approved`, `completed`) must not exceed `sales.amount_minor`.
- For detailed sales, returned quantity for each sale item must not exceed `sale_items.quantity`.
- For detailed sales, sum of active refund amounts for each item must not exceed `sale_items.line_total_minor`.
- Rejected returns do not reserve quantity or refund amount.
- The current row is excluded on INSERT/UPDATE by `ri.id IS DISTINCT FROM NEW.id`.
- Status reactivation requires at least one return-item row for both quick and detailed sales.
- Production's existing return-item trigger is INSERT-only; the candidate explicitly recreates it as BEFORE INSERT OR UPDATE.
- A rejected return becoming active is revalidated by a BEFORE UPDATE OF status trigger; empty return headers cannot be activated.
- Item writes lock the parent sale before reading return status, preventing a rejected-row insert from racing a status reactivation.

## Lock order

The candidate locks the parent `sales` row first for every return item, then the referenced `sale_items` row for detailed returns. This is consistent with the active `save_sale` path, which locks the parent sale before locking its item rows. The parent lock serializes returns across different line items in the same sale and protects the sale-wide monetary ceiling.

## Test matrix required before any migration

| Case | Expected |
|---|---|
| Quick sale aggregate refund exactly equals sale amount | Accept |
| Quick sale aggregate refund exceeds sale amount by one minor unit | Reject |
| Detailed return quantity exactly equals sold quantity | Accept |
| Detailed return quantity exceeds sold quantity | Reject |
| Detailed refund exactly equals item line total | Accept |
| Detailed refund exceeds item line total by one minor unit | Reject |
| Multiple returns on different items exceed overall sale amount | Reject |
| Rejected prior return followed by a new request | Prior rejected amount/quantity is not reserved |
| Requested or approved prior return followed by another request | Prior reservation is counted |
| Rejected empty return becomes active | Reject |
| UPDATE of a return-item row | Existing row excluded from aggregate before replacement values are checked |
| Two concurrent requests for different items on one sale | Parent sale lock serializes; total refund cannot exceed sale amount (covered by two-session CI test) |
| Two concurrent requests for the same item | Parent and item locks serialize; quantity and line amount cannot be exceeded (same lock path; add same-item hosted stress before migration) |
| Quick-sale aggregate row on a detailed sale | Reject |
| Detailed item reference from another sale | Reject (composite FK and server-side payload validator) |

## Compatibility and preservation checks

- Keep `check_return_amount()` unchanged; it verifies `refund_total_minor = round(quantity * unit_refund_minor)`.
- Replace Production's INSERT-only `trg_check_return_quantity` with BEFORE INSERT OR UPDATE.
- Add `trg_check_return_status_reservation` to validate activation of rejected returns.
- Change `review_return` to lock parent sale before locking the return header, then re-check the header's status and sale_id.
- Keep existing composite foreign keys, unique constraints, RLS, RPC signatures, and execute privileges unchanged.
- Keep quick sales supported: `p_items = []` in `save_sale` is still valid; return requests for quick sales use one aggregate `sale_item_id = null` line.
- Do not change the frontend's `p_items = null` compatibility until the active v103 payload is inspected.
- Do not copy Staging `save_sale`, `request_return`, or `exchange_sale` definitions wholesale; this candidate changes only the trigger function.

## Test execution boundary

The isolated PostgreSQL CI suite now includes a two-session `dblink` test: one return transaction holds the parent-sale lock while a second return on a different line waits; after the first commits, the second is rejected because the combined refund exceeds the sale ceiling. It also exercises the parent-first `review_return` candidate and duplicate-review rejection. The schema remains intentionally isolated/synthetic and does not model every live constraint. No hosted authenticated-role test has been run. No Auth users or test sales were created. Before applying to Staging, use an isolated disposable database with schema-faithful fixtures, then run the full test matrix. Production requires a separate explicit approval.


## Newly verified Production facts

- The live Production `trg_check_return_quantity` is currently **BEFORE INSERT only**, not BEFORE INSERT OR UPDATE. The first candidate version's UPDATE coverage claim was therefore incorrect; v2 explicitly drops/recreates the trigger with INSERT and UPDATE events.
- `sale_returns` has no direct UPDATE table grant for `authenticated`; its current status mutation path is the SECURITY DEFINER `public.review_return(uuid,text)` RPC. That function currently locks the return header first and reads the parent sale without a row lock.
- The replacement candidate for `review_return` acquires the parent sale lock first, then locks/rechecks the return header, preserving the existing authorization, status transition, exchange application, and notification behavior. This avoids claiming that a parent-sale lock in a child trigger alone fixes the RPC lock order.


## Current candidate revision

The candidate includes `sql/candidates/return-review-parent-lock-v1.sql`, a separate lock-order-only replacement for `public.review_return(uuid,text)`. It reads the parent key without locking the child, locks the parent sale first, then locks/rechecks the return header. It preserves the existing authorization, status transition, exchange application, and notification behavior. The isolated CI suite compiles and exercises its approval/duplicate-decision behavior against a synthetic schema; this is not a hosted Supabase authenticated-role test.


## Latest hardening revision

- `check_return_quantity()` now rejects null/zero/negative/over-maximum quantities, excess precision, negative/over-maximum unit refunds, and negative refund totals at the trigger boundary, independently of RPC validation.
- `return-review-parent-lock-v1.sql` is now present as a separate candidate file and included in the isolated CI script.
- The CI suite now uses two real PostgreSQL sessions via `dblink` to prove that concurrent return requests on separate items serialize on the parent sale and the later over-limit refund is rejected.
- The isolated review test verifies pending approval and rejects a second decision after the return is no longer pending.
- Still outstanding: hosted Supabase authenticated-role testing; same-item hosted stress testing; full schema-faithful Staging validation; and explicit review of function ACLs/dependencies before any migration.


## Production and Staging privilege baseline (read-only catalog check)

- Both environments grant `authenticated` only `SELECT` on `public.sale_returns` and `public.sale_return_items`; direct client `INSERT`, `UPDATE`, and `DELETE` on these two tables are not granted.
- Both environments grant `service_role` the table DML privileges. The return lifecycle is therefore mediated by SECURITY DEFINER RPCs / trusted server-side writes rather than direct authenticated table DML.
- Production `public.review_return(uuid,text)` is SECURITY DEFINER and remains executable by `authenticated` and `service_role`; the candidate uses `CREATE OR REPLACE` with the same signature and security/search_path attributes, preserving its existing ACL.
- Production's existing `app_private.check_return_quantity()` helper is owner-only in its current ACL. The candidate explicitly revokes API-role execution on both trigger helper functions, and isolated CI checks the effective privileges for `anon` and `authenticated`.
