# Tony8 — Customer SELECT membership authorization finding

**Date:** 2026-12-16  
**Scope:** Read-only comparison of Production and Staging RLS policies plus an isolated PostgreSQL candidate test. No Supabase writes, migrations, merges, or deployments.

## Finding

Production `public.customers.customers_select` allows organization customer visibility when an `organization_memberships` row matches the customer membership ID and current user ID. It does not require the membership status to be `approved`.

A pending or suspended member can therefore continue to satisfy the SELECT predicate for customer rows associated with their membership. The composite membership/organization foreign key limits cross-organization mismatches, but the missing status check leaves an access revocation gap.

Staging already has the stricter predicate: matching membership ID, organization ID, user ID, and `status = 'approved'`, or an approved organization administrator via `app_private.is_org_admin(organization_id)`.

## Evidence

- Production policy expression omits `m.status = 'approved'` and explicit `m.organization_id = customers.organization_id`.
- Staging policy includes both conditions.
- The Production and Staging `app_private.is_org_admin(uuid)` definitions match; it requires role `organization_admin` and status `approved`.
- The table definitions and foreign-key constraints for all 60 public tables match between Production and Staging.
- Across 52 Production and 51 Staging public policies, this is the only differing shared policy besides the known Production-only `sales_void_org_own_recent` UPDATE policy. The customers SELECT policy is the other policy-expression difference.

## Candidate remediation

`sql/candidates/restrict-customer-select-to-approved-membership-v1.sql` aligns the Production SELECT policy with the verified Staging predicate. It preserves personal-owner reads and approved organization-admin reads.

The isolated test verifies:
- a seller retains personal and approved-member customer access;
- pending and suspended memberships cannot read organization customer rows;
- another seller cannot read the first seller's rows;
- an approved organization admin retains organization-wide customer access.

## Status and safety

- Candidate branch only; not merged.
- No Production or Staging writes were performed.
- No test users or customer records were created in hosted projects.
- Production remediation requires explicit approval.
