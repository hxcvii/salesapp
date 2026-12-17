# Customer Reference Integrity Contract — 2026-12-17

Status: **TEST CONTRACT / IMPLEMENTATION HOLD**
Parent: PR52 (`security/sale-write-authorization-contract`)
Scope: customer references attached to personal and organization sales.

## Objective

Close the cross-workspace relationship-integrity gap identified in PR52 without assuming that Row Level Security on the customer table automatically protects a foreign-key reference written into a sale.

A foreign key proves that a customer row exists. It does not prove that the actor is allowed to associate that customer with this sale. Likewise, a customer row being hidden by SELECT RLS does not, by itself, prove that a caller-supplied UUID is safe to store.

## Read-only live inventory — 2026-12-17

The following aggregate queries were run against Production and Staging. No customer names, phone numbers, user IDs, or sale IDs were retrieved.

| Environment | Sales | Customers | Sales with non-null customer_id | Existing linked rows | Scope mismatches |
|---|---:|---:|---:|---:|---:|
| Production | 299 | 0 | 0 | 0 | 0 |
| Staging | 0 | 0 | 0 | 0 | 0 |

Interpretation:
- There are currently no customer rows and no non-null sale-to-customer references in either environment, so no existing customer links require repair based on this snapshot.
- Production has 299 sales, but none reference a customer.
- Staging has no sales or customers, so it cannot serve as a populated behavioral test fixture.
- This zero-data result does **not** eliminate the future authorization gap: the RPC still accepts a caller-supplied customer UUID path, and the invariant must be enforced before customer functionality is used.
- Re-run this inventory immediately before any enforcement migration because production data may change.

Schema facts confirmed in both environments:
- `sales.customer_id` is nullable UUID and its FK targets `customers.id` only.
- `customers` carries `workspace_type`, `seller_user_id`, `seller_workspace_id`, `organization_id`, and `membership_id`.
- Customer ownership/scope FKs constrain the customer row's own workspace or membership references; they do not make the sale's `customer_id` FK prove that the sale and customer share the same scope.

## Security invariant

Every non-null `sales.customer_id` must resolve to a customer that is valid for the exact sale scope at the time the sale write commits.

### Personal sale

- The authenticated actor must equal the sale's personal owner.
- The referenced customer must belong to that same user and the same personal workspace represented by the sale.
- A customer from another workspace owned by the same user is not implicitly interchangeable.
- Null customer is valid.
- A caller-supplied customer UUID is untrusted input even when `p_customer` is null.

### Organization sale

- The actor must have the exact approved membership represented by the sale.
- The customer must belong to the same organization as the sale.
- A customer from another organization is always rejected.
- A pending, suspended, revoked, or mismatched membership cannot create or change the relationship.
- Null customer is valid.
- This contract does not grant organization-wide sale-write authority to managers; it only constrains the customer reference after the sale actor has independently passed the sale authorization contract.

## Required implementation properties

1. Validate the referenced customer inside the same transaction and authorization boundary as the sale header/items write.
2. Validate on create and every edit, including when the customer UUID is supplied in `p_sale` while `p_customer` is null.
3. Do not rely on client-side filtering, customer SELECT RLS, or foreign-key existence alone.
4. Bind the check to the authenticated actor and the already-validated sale scope; never accept an organization/workspace identity from the client as authoritative.
5. Reject invalid relationships before any persistent mutation. A failed customer check must leave the sale header, items, and customer unchanged.
6. Protect against a concurrent customer-scope change between validation and commit. Use a transactionally sound row-lock/constraint strategy appropriate to the final schema; document the selected strategy and test it under concurrency.
7. Preserve valid null-customer, quick-sale, detailed-sale, online-save, offline-replay, personal-edit, seller-edit, and manager-edit behavior.
8. Keep customer creation/update authorization separate from permission to reference an existing customer.
9. Do not weaken existing customer RLS to make the relationship check work.
10. Do not revoke direct table grants until every legitimate client and integration writer has moved behind a verified authorized path.

## Compatibility and migration notes

- The current Staging `save_sale` behavior can take `customer_id` from `p_sale` even if `p_customer` is null. The new implementation must validate this path explicitly.
- The live inventory found no existing customer rows or customer-linked sales at this snapshot. Re-run the aggregate inventory immediately before enforcement; never assume this remains true.
- Organization customer sharing is constrained to same-organization scope here. This does not decide whether customer records are globally visible to every member; visibility remains governed by customer RLS.
- Branch assignment and temporary-branch rules remain as documented in PR52 and are outside this PR.

## Acceptance matrix

The companion CSV contains 18 deterministic cases. The final executable suite must additionally include:
- actual source-pinned function bodies and relevant schema/constraints;
- a real signed JWT (not only a manually set subject claim);
- negative tests for anon, another personal owner, another workspace, wrong organization, and non-approved membership;
- atomicity assertions across header, items, and customer reference;
- online and offline replay compatibility;
- concurrent customer-scope mutation versus sale write;
- rollback verification.

## Required evidence before implementation promotion

- Re-run the aggregate read-only customer-link inventory in Production and Staging.
- Exact customer ownership/scope columns, constraints, triggers, and RLS policies in both environments.
- Full source and ACL of every RPC that can create or change `sales.customer_id`.
- A source-pinned disposable PostgreSQL test run.
- Client regression for all active save/edit paths.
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

This is a documentation and test-contract PR only. No database or application behavior changes. Rollback is to close the Draft PR and delete its branch. No runtime test is claimed as passed or failed.
