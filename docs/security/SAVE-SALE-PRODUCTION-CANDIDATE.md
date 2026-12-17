# save_sale Production parity candidate

**Disposition: Draft / HOLD.** This is a reviewable candidate only. No hosted SQL was executed and no database object was changed.

## Evidence captured read-only on 2026-12-17

| Attribute | Production | Staging |
|---|---|---|
| Function signature | `save_sale(jsonb,jsonb,jsonb)` | same |
| Body MD5 | `92cfe0161e0aa8215dce8dd8d8a02d26` | `a1bef2d875820960b92d71e897f5b879` |
| Owner | `postgres` | `postgres` |
| SECURITY DEFINER | false | false |
| search_path | `pg_catalog, public` | same |
| EXECUTE | authenticated, service_role | same |
| anon EXECUTE | absent | absent |

The Production and Staging function metadata are aligned; the function body is not. The candidate promotes the exact Staging body, with a preflight fingerprint check and postcondition checks. It does not modify grants, policies, triggers, columns, or constraints.

## What the candidate body adds

- Validates the sale object and UUID, positive sale amount, ISO-style 3-letter currency code, and positive exchange rate.
- Requires `p_items` to be a JSON array with at most 30 entries.
- Validates item names, quantity positivity/range/three-decimal precision, prices, discounts, taxes, line totals, and optional item currency format.
- Requires detailed item totals to equal the sale header amount. Empty item arrays remain supported for quick-entry sales.
- Locks the existing sale row and its detailed item rows before editing.
- Refuses edits to voided sales and any sale with return history.
- Preserves customer upsert, temporary-branch validation, function signature, invoker mode, search_path, owner, and ACL.

## App payload compatibility

Read-only inspection of `public/index.html` confirms the current client calls `save_sale(p_sale, p_items, p_customer)`. Detailed items are created with item name/type, quantity, unit price, discount, tax and line total; before local queueing, the app adds `sale_id` and `currency_code`. Quick-entry sales send an empty item array. The candidate retains these contracts.

## Important boundaries and remaining concerns

- The function is `SECURITY INVOKER`; row-level policies and triggers remain part of the authorization and business-rule boundary.
- The candidate does not fix or alter the broader Production/Staging RLS policy differences, including the Production-only `sales_void_org_own_recent` policy and the different `customers_select` policy. Those require separate, independently reviewed candidates.
- The existing PR47 fixture pins the exact Staging body and exercises its RPC validation and transaction behavior. Its documented limitations remain: it does not emulate live RLS, real JWT signature verification, Production triggers, full FK graph, or concurrency.
- A separate read-only promotion gate checks source fingerprint, owner, invoker mode, search_path and execute privileges.
- Do not infer that a successful disposable fixture proves hosted authorization behavior.

## Files

- `sql/candidates/save-sale-production-parity-v1.sql`: guarded forward candidate; refuses to apply if Production source drifted.
- `sql/candidates/save-sale-production-parity-v1.rollback.sql`: guarded rollback to the captured Production body.
- `test/sql/save-sale-production-parity-gate.test.sql`: read-only metadata/fingerprint gate.
- `test/sql/save-sale-validation.test.sql` (from stacked PR47): behavioral disposable PostgreSQL fixture for the exact Staging body.

## Verification required before promotion

1. Execute PR47's PostgreSQL 16 `save_sale` fixture in a disposable environment.
2. Execute the promotion gate against a disposable clone after applying the candidate there.
3. Add/complete two-session edit-vs-return concurrency tests.
4. Exercise RLS with genuine disposable Supabase Auth users/JWTs and the exact Production policies.
5. Compare Production and Staging table constraints, indexes, relevant triggers, and policy behavior again immediately before any hosted rollout.
6. Obtain explicit owner approval for a separate Staging migration; then verify and separately approve Production rollout.

## Rollback

Use the rollback candidate only if the forward candidate has been applied to a disposable environment and the operator confirms the current body fingerprint is the candidate fingerprint. Hosted rollback requires separate explicit approval.
