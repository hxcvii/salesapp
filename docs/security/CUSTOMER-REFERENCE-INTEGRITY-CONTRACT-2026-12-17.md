# Customer Reference Integrity Contract — 2026-12-17

Status: **TEST CONTRACT / IMPLEMENTATION HOLD**
Parent: PR52 (`security/sale-write-authorization-contract`)
Scope: customer references attached to personal and organization sales, including exchange-generated replacement sales.

## Objective

Close the cross-workspace relationship-integrity gap identified in PR52 without assuming that Row Level Security on the customer table automatically protects a foreign-key reference written into a sale.

A foreign key proves that a customer row exists. It does not prove that the actor is allowed to associate that customer with this sale. Likewise, a customer row being hidden by SELECT RLS does not, by itself, prove that a caller-supplied UUID is safe to store.

## Read-only live inventory — 2026-12-17

The following aggregate queries were run against Production and Staging. No customer names, phone numbers, user IDs, or sale IDs were retrieved. The reproducible read-only inventory is checked in at `test/sql/customer-reference-integrity-live-inventory.sql`.

| Environment | Sales | Customers | Sales with non-null customer_id | Existing linked rows | Scope mismatches |
|---|---:|---:|---:|---:|---:|
| Production | 299 | 0 | 0 | 0 | 0 |
| Staging | 0 | 0 | 0 | 0 | 0 |

Interpretation:
- There are currently no customer rows and no non-null sale-to-customer references in either environment, so no existing customer links require repair based on this snapshot.
- Production has 299 sales, but none reference a customer.
- Staging has no sales or customers, so it cannot serve as a populated behavioral test fixture.
- This zero-data result does **not** eliminate the future authorization gap: callable write paths accept customer identity data, and the invariant must be enforced before customer functionality is used.
- Re-run this inventory immediately before any enforcement migration because production data may change.

Customer RLS facts confirmed in both environments:
- `customers_insert` and `customers_update` have matching policies in Production and Staging. Personal rows require `seller_user_id = auth.uid()`; organization rows require exact `membership_id`, `organization_id`, `user_id = auth.uid()`, and approved membership.
- `customers_select` differs: Production's membership branch does not explicitly bind organization ID and approved status, while Staging does. The relationship-integrity check must not rely on customer SELECT visibility.

Schema facts confirmed in both environments:
- `sales.customer_id` is nullable UUID and its FK targets `customers.id` only.
- `customers` carries `workspace_type`, `seller_user_id`, `seller_workspace_id`, `organization_id`, and `membership_id`.
- Customer ownership/scope FKs constrain the customer row's own workspace or membership references; they do not make the sale's `customer_id` FK prove that the sale and customer share the same scope.

## Callable write-path inventory

Read-only source/ACL inspection in Production and Staging found the following customer-related paths:

| Function | Security / authenticated EXECUTE | Customer behavior |
|---|---|---|
| `public.save_sale(jsonb,jsonb,jsonb)` | INVOKER / yes | Reads `customer_id` from `p_sale`; if `p_customer` is supplied, inserts/upserts a customer using scope fields from that JSON payload, then writes `sales.customer_id`. |
| `public.edit_org_sale_v2(...,jsonb)` | DEFINER / yes | Updates the sale's customer through `app_private._sale_customer`. |
| `public.edit_org_sale_manager_v2(...,jsonb)` | DEFINER / yes | Updates the sale's customer through `app_private._sale_customer`, using the sale's seller membership. |
| `public.exchange_sale(...)` → `app_private._exchange_apply(uuid)` | DEFINER / authenticated EXECUTE yes; helper EXECUTE false | Creates a replacement sale and copies `customer_id` from the original sale. Production and Staging source hashes differ (`109d3b4ade58e0265797a73bc4fb7121` vs `c41f496443572098b27eed6224a22758`). |
| `app_private._sale_customer(...)` | DEFINER / authenticated EXECUTE false | Internal organization-customer helper. It searches/updates an existing customer only when both organization and exact membership match; new rows are created with that membership. |

Additional observations:
- `app_private._exchange_apply` copies the original sale's customer reference into the replacement sale. Exchange must therefore be part of the customer-integrity contract, not treated as an unrelated return workflow.
- `public.exchange_sale` is SECURITY DEFINER, owned by postgres, callable by authenticated (not anon), and currently has `search_path=pg_catalog, public` in both environments. Its Production/Staging source hashes differ. This is a separate privileged-RPC hardening/parity gate: source-pinned tests and review must verify its authorization path, and any future hardening should use an empty search_path with fully qualified references. This PR does not alter that RPC.
- `app_private._sale_customer` establishes that the current organization-customer behavior is **membership-scoped**, not merely organization-scoped. The contract below preserves that exact membership boundary.
- The `save_sale` customer upsert accepts caller-supplied scope fields on a new customer row. The live INSERT/UPDATE customer policies in both environments constrain personal rows to `seller_user_id = auth.uid()` and organization rows to the exact approved membership, organization, and actor. Those policies reduce spoofing risk for the customer row itself, but they do not validate that an independently supplied `p_sale.customer_id` points to a customer in the sale's scope.
- Read functions such as `org_sale_edit_data`, `org_sales_list`, `org_sales_report`, and `issue_invoice` read customer details but are not customer-reference write paths based on the inspected source.
- Legacy `edit_org_sale` and `edit_org_sale_manager` were not granted to authenticated in the inspected ACL. Keep them in the wider legacy-writer inventory before any grant revocation.

## Security invariant

Every non-null `sales.customer_id` must resolve to a customer valid for the exact sale scope at the time the sale write commits.

### Personal sale

- The authenticated actor must equal the sale's personal owner.
- The referenced customer must belong to that same user and the same personal workspace represented by the sale.
- A customer from another workspace owned by the same user is not implicitly interchangeable.
- Null customer is valid.
- A caller-supplied customer UUID is untrusted input even when `p_customer` is null.
- When `p_customer` creates a row, its `workspace_type`, owner, and workspace fields must be derived from or checked against the already-authorized sale scope, not trusted from client JSON.

### Organization sale

- The actor must independently pass the exact approved membership check for the sale.
- The referenced customer must belong to the same organization **and the exact membership_id stored on the sale**.
- A customer from another organization or another membership in the same organization is rejected under the current membership-scoped model.
- A pending, suspended, revoked, or mismatched membership cannot create or change the relationship.
- Null customer is valid.
- Manager/accountant authority to edit a sale does not make the manager's own membership the customer scope; the current manager edit passes the sale's original seller membership to `_sale_customer`. Preserve that behavior unless the product explicitly changes it.

### Exchange-generated replacement sale

- The replacement sale inherits the original sale's workspace, owner/membership, organization, and customer reference.
- The copied customer must still satisfy the same personal workspace or organization-plus-exact-membership invariant.
- If the original sale carries an invalid legacy customer reference, exchange must not silently propagate it. Reject the operation or use a separately designed, auditable repair path; do not silently null the customer.

## Required implementation properties

1. Validate the referenced customer inside the same transaction and authorization boundary as the sale header/items write.
2. Validate on create and every edit, including when the customer UUID is supplied in `p_sale` while `p_customer` is null.
3. Validate customer creation/upsert payload scope fields against the already-authorized sale scope.
4. Validate exchange-generated replacement sales before copying the customer reference.
5. Do not rely on client-side filtering, customer SELECT RLS, or foreign-key existence alone.
6. Bind the check to the authenticated actor and the already-validated sale scope; never accept an organization/workspace identity from the client as authoritative.
7. Reject invalid relationships before any persistent mutation. A failed customer check must leave the sale header, items, return/exchange records, and customer unchanged.
8. Protect against a concurrent customer-scope change between validation and commit. Use a transactionally sound row-lock/constraint strategy appropriate to the final schema; document the selected strategy and test it under concurrency.
9. Preserve valid null-customer, quick-sale, detailed-sale, online-save, offline-replay, personal-edit, seller-edit, manager-edit, and exchange behavior.
10. Keep customer creation/update authorization separate from permission to reference an existing customer.
11. Do not weaken existing customer RLS to make the relationship check work.
12. Do not revoke direct table grants until every legitimate client and integration writer has moved behind a verified authorized path.

## Compatibility and migration notes

- The current Staging `save_sale` behavior can take `customer_id` from `p_sale` even if `p_customer` is null. The new implementation must validate this path explicitly.
- The live inventory found no existing customer rows or customer-linked sales at this snapshot. Re-run the aggregate inventory immediately before enforcement; never assume this remains true.
- Organization customer ownership is currently tied to the exact membership by `_sale_customer` and the customer-membership composite FK. Do not broaden it to organization-wide sharing as part of this security change.
- Branch assignment and temporary-branch rules remain as documented in PR52 and are outside this PR.

## Acceptance matrix

The companion CSV contains 23 deterministic cases, including:
- personal owner/workspace boundaries;
- organization exact-membership boundary, including another member in the same organization;
- `p_sale.customer_id` when `p_customer` is null;
- `p_customer` scope-field spoofing;
- seller and manager edit paths;
- exchange copy of valid and invalid legacy customer references, plus exchange authorization rejection;
- RLS visibility, atomicity, concurrency, and offline replay.

The final executable suite must additionally include actual source-pinned function bodies and relevant schema/constraints, real signed JWT validation (not only a manually set subject claim), concurrency tests, and rollback verification. The companion SQL inventory is read-only and is not a behavioral test.

## Required evidence before implementation promotion

- Re-run the aggregate read-only customer-link inventory in Production and Staging.
- Exact customer ownership/scope columns, constraints, triggers, and RLS policies in both environments.
- Full source and ACL of every RPC that can create or change `sales.customer_id`, including indirect helpers such as `_exchange_apply`.
- A source-pinned disposable PostgreSQL test run.
- Client regression for all active save/edit/return/exchange paths.
- Separate approval before any Staging write; separate approval again before Production.

## Explicit non-goals

This PR does not:
- modify database functions, policies, grants, or table schemas;
- change customer visibility or organization sharing;
- rewrite existing sales/customer links;
- change branch or membership business rules;
- change the active client;
- run tests against hosted Production or Staging;
- merge or deploy.

## Current status and rollback

This is a documentation and test-contract PR only. No database or application behavior changes. No runtime test is claimed as passed or failed. Rollback is to close the Draft PR and delete its branch.
