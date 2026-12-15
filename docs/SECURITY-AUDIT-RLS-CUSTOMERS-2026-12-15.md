# Tony8 RLS Audit — Organization Customer Isolation
Date: 2026-12-15
Environment: TONY8-STAGING (`rrnopxckvueqiidwzjzq`)
Branch: `qa/tony8-wave1-security-financial-tests`

## Scope
Read-only review of row-level security policies for organizations, memberships, branches, sales, sale items, returns, commissions, customers, and catalog data. The only database change in this report is the narrowly scoped Staging policy correction below. Production was not changed.

## Finding: suspended organization members could read assigned customer rows
**Severity: High.** The previous `customers_select` membership branch checked membership ID and user ID but omitted `m.status = 'approved'`. A suspended member could therefore continue reading customer records linked to their membership.

The customer table's composite foreign key `(membership_id, organization_id)` constrains cross-organization substitution. The approved-admin helper was also inspected and correctly requires matching organization ID, current user, role `organization_admin`, and status `approved`.

## Correction applied to Staging
Migration: `fix_customers_select_require_approved_membership`

The `customers_select` policy was recreated to require all of:
- `m.id = customers.membership_id`
- `m.organization_id = customers.organization_id`
- `m.user_id = auth.uid()`
- `m.status = 'approved'`

The personal-owner path and approved organization-admin path were preserved.

**Verification:** queried `pg_policies` after migration. Confirmed:
- RLS remains enabled on `public.customers`.
- Exactly one SELECT policy exists: `customers_select`.
- Its stored predicate contains the organization match and `status = 'approved'`.
- Existing INSERT and UPDATE policies remain present.

**Not yet proven:** authenticated positive/negative data-access tests. Staging currently has zero Auth users, organizations, memberships, and customer rows. Those require synthetic Auth users created through Supabase Authentication. Do not insert directly into internal `auth.users`.

## Other reviewed controls
- `app_private.is_approved_org_member` is SECURITY DEFINER with empty search_path and checks organization ID, current user, and approved status.
- `app_private.can_access_org_branch` is SECURITY DEFINER with fixed `pg_catalog, public` search_path; organization admin is organization-wide, branch/area managers require an assigned branch.
- `app_private.is_org_accountant` and `app_private.is_org_admin` check organization, current user, role, and approved status.
- Sales organization read policy uses the approved membership or manager-scope helper; personal sales policies bind to the current user's workspace.
- Sale-item and return child-row policies depend on parent sales/return visibility and matching parent IDs. Their practical isolation still needs authenticated cross-tenant tests.
- Membership-branch composite foreign keys enforce that branch and membership belong to the same organization.
- Customer table has a composite membership/organization foreign key.

## Current action
Staging-only policy correction applied and verified. No Production policy, function, data, or secret was changed. The canonical migration file still needs to be added to the repository's migration history after confirming the repository's authoritative migration directory.
