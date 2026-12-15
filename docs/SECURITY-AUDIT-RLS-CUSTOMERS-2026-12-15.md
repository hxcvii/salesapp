# Tony8 RLS Audit — Organization Customer Isolation
Date: 2026-12-15
Environment: TONY8-STAGING (`rrnopxckvueqiidwzjzq`)
Branch: `qa/tony8-wave1-security-financial-tests`

## Scope
Read-only review of row-level security policies for organizations, memberships, branches, sales, sale items, returns, commissions, customers, and catalog data. No SQL changes were applied. Production was not accessed for writes.

## Finding: suspended organization members may still read assigned customer rows
**Severity: High (access-control logic gap; exploitability requires a suspended membership and an existing customer row).**

The `customers_select` policy currently allows an organization customer row when either:
- a membership row exists with `m.id = customers.membership_id` and `m.user_id = auth.uid()`; or
- `app_private.is_org_admin(customers.organization_id)` returns true.

Unlike the corresponding `customers_insert` and `customers_update` policy checks, the membership branch of `customers_select` does **not** require `m.status = 'approved'`. The membership ID is globally unique and the customer table has a composite foreign key `(membership_id, organization_id)` to `organization_memberships(id, organization_id)`, so cross-organization row substitution is constrained. However, a member whose status changes to `suspended` may continue reading customer records linked to their membership.

The admin helper was inspected and correctly requires matching `organization_id`, `auth.uid()`, role `organization_admin`, and status `approved`.

### Recommended correction (not applied)
Add `AND m.status = 'approved'` to the membership EXISTS branch in `customers_select`. Preserve the existing personal-owner and approved-organization-admin paths. Apply first to Staging through a reviewed migration, then verify:
1. approved member reads only their assigned customer rows;
2. suspended member reads zero assigned organization customer rows;
3. approved organization admin retains intended organization-wide customer visibility;
4. personal workspace customer access remains unchanged;
5. user from organization B cannot read organization A customer rows.

## Other reviewed controls
- `app_private.is_approved_org_member` is SECURITY DEFINER with empty search_path and checks organization ID, current user, and approved status.
- `app_private.can_access_org_branch` is SECURITY DEFINER with fixed `pg_catalog, public` search_path; organization admin is organization-wide, branch/area managers require an assigned branch.
- `app_private.is_org_accountant` and `app_private.is_org_admin` check organization, current user, role, and approved status.
- Sales organization read policy uses the approved membership or manager-scope helper; personal sales policies bind to the current user's workspace.
- Sale-item and return child-row policies depend on parent sales/return visibility and matching parent IDs. Their practical isolation still needs authenticated cross-tenant tests.
- Membership-branch composite foreign keys enforce that branch and membership belong to the same organization.
- Customer table has a composite membership/organization foreign key; this prevents a customer row from pointing to a membership in another organization.

## Test limitation
Staging currently has zero Auth users, organizations, memberships, sales, and customer rows. Authenticated positive/negative RLS tests cannot be completed until two synthetic Auth users are created through Supabase Authentication. Do not insert directly into internal `auth.users`.

## Current action
Finding documented only. No policy, function, data, secret, or Production change was made.
