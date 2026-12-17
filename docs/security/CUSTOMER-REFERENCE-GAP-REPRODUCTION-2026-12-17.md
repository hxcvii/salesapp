# Customer Reference Gap Reproduction — 2026-12-17

Status: **SOURCE-PINNED REPRODUCTION / IMPLEMENTATION HOLD**
Parent: PR53 (`test/customer-reference-integrity-contract`)
Target: disposable PostgreSQL only. No hosted database writes.

## Purpose

This test deliberately reproduces the customer-reference integrity gap in the current Staging `public.save_sale(jsonb,jsonb,jsonb)` implementation.

It is a **vulnerability reproduction**, not a security acceptance test. A successful run means the known gap was reproduced; it must never be reported as proof that the gap is fixed.

## Live source evidence

Read-only catalog inspection on 2026-12-17:

| Environment | Function | `md5(prosrc)` | Security | Authenticated EXECUTE |
|---|---|---|---|---|
| Staging | `public.save_sale(jsonb,jsonb,jsonb)` | `6d77f000aa230149547a634be3238d36` | INVOKER | yes |
| Production | `public.save_sale(jsonb,jsonb,jsonb)` | `e73512d7cb2805c6b1b99150f4bef8c8` | INVOKER | yes |

The disposable fixture pins the exact Staging function definition with:
`md5(pg_get_functiondef('public.save_sale(jsonb,jsonb,jsonb)'::regprocedure)) = a1bef2d875820960b92d71e897f5b879`.

The live Staging `sales_insert_personal` policy verifies the actor and seller workspace. It does not compare the referenced customer's owner/workspace to the sale's seller workspace. The sale's `customer_id` foreign key proves only that the customer UUID exists. The exact live Staging policy expression was read-only inspected and is recorded in PR53's contract.

## What the disposable reproduction does

1. Reuses the exact source-pinned Staging `save_sale` fixture already used for the sales validation contract.
2. Adds a customer foreign key to the fixture's `sales.customer_id`.
3. Creates a minimal `authenticated` role and a personal-sale RLS policy that mirrors the live actor/workspace boundary.
4. Seeds two customers: one in another personal workspace belonging to the same user, and one organization-scoped customer.
5. Calls `save_sale` as `authenticated`, with `p_customer = NULL`, while the sale belongs to a different personal workspace.
6. Asserts that both cross-scope references were persisted. This is the expected reproduction of the current weakness.

## Coverage and limits

Covered:
- exact Staging `save_sale` source fingerprint;
- authenticated invoker execution;
- personal seller/workspace authorization boundary;
- FK existence check;
- same-user, different-personal-workspace reference;
- personal sale referencing an organization customer;
- `p_sale.customer_id` path while `p_customer` is null.

Not covered:
- real Supabase JWT signature verification (the fixture uses the local claim GUC, as the earlier PR47 fixture does);
- live Production or Staging writes;
- organization membership RLS behavior;
- customer INSERT/UPDATE RLS and `p_customer` upsert spoofing;
- `edit_org_sale_v2`, `edit_org_sale_manager_v2`, `exchange_sale`, or `_exchange_apply` runtime behavior;
- production triggers, full FK graph, or concurrency.

The separate 23-case acceptance matrix remains in PR53. Those cases are target behavior, not all implemented as executable tests yet. The companion `test/sql/customer-reference-rpc-source-gate.test.sql` pins the current Staging source and privilege metadata for `save_sale`, both organization edit RPCs, `exchange_sale`, `_sale_customer`, and `_exchange_apply`. It verifies function fingerprints, owner, SECURITY mode, non-empty search_path, and anon/authenticated EXECUTE boundaries; it does not execute their business logic. This read-only DO gate was executed against live Staging on 2026-12-17 and returned without exception. No table data or schema was changed.

## Additional live call-graph evidence

A fresh read-only catalog query in both environments confirms:
- `save_sale` is SECURITY INVOKER, owner `postgres`, authenticated EXECUTE true, anon EXECUTE false.
- `edit_org_sale_v2`, `edit_org_sale_manager_v2`, and `exchange_sale` are SECURITY DEFINER, owner `postgres`, authenticated EXECUTE true, anon EXECUTE false.
- `_sale_customer` and `_exchange_apply` are SECURITY DEFINER, owner `postgres`, and not directly executable by authenticated or anon.
- All six currently use `search_path=pg_catalog, public`; this remains a hardening issue for the public SECURITY DEFINER entry points and internal helpers.
- The seller edit, manager edit, both internal helpers, and their source fingerprints match between Production and Staging. `save_sale` and `exchange_sale` intentionally differ between environments.

## Promotion requirements

Before any fix can be promoted:
1. Build an implementation candidate that rejects cross-workspace and cross-scope customer references before writes.
2. Add executable positive/negative tests for personal scope, organization exact-membership scope, customer upsert scope, both organization edit RPCs, and exchange propagation.
3. Include atomicity assertions and real signed JWT tests.
4. Test customer-scope concurrency using a justified locking/constraint design.
5. Run the entire suite in a disposable PostgreSQL 16 environment.
6. Re-run live read-only source/ACL/schema inventory immediately before Staging.
7. Obtain separate explicit approval for Staging writes and Production writes.

## Safety

This PR adds a disposable test fixture and documentation only. It does not alter application source, hosted database schema, functions, grants, RLS policies, data, or configuration. No hosted writes, merge, or deploy occurred. No runtime PostgreSQL test is claimed as executed.

GitHub Actions remains blocked before runner startup by account billing/spending controls. No billing change or retry was attempted.

## Interpretation

Expected test output is `KNOWN GAP REPRODUCED`. A later fixed implementation must replace this reproduction gate with a regression test that expects rejection. Do not retain the current "accepted cross-scope reference" assertion as a permanent green security test.
