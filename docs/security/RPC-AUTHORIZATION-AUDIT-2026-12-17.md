# RPC Authorization and Integrity Audit — 2026-12-17

## Status

- Scope: read-only audit of Production and Staging RPCs, function ACLs, RLS policies, direct table grants, and the active client call sites.
- Production project: `hdblioqfcudgkgdfwnlh`
- Staging project: `rrnopxckvueqiidwzjzq`
- Client source inspected: `public/index.html` on `main`, blob SHA `974b5d9ceb736dfcd6121ff786cfe43c321d8937`.
- No hosted database writes, test users, migrations, grants, policy changes, merges, or deploys were performed.
- This is a static authorization/integrity audit. No forged-JWT runtime tests were run against hosted projects.

## Executive summary

The review found meaningful Production/Staging drift in three client-facing write RPCs, a permissive direct-update policy for organization sale voiding, and an internal notification routine that is executable by the authenticated database role. Several sensitive operations have good in-function organization/role checks, but the broad SECURITY DEFINER inventory still requires a function-by-function threat model.

Do not treat Supabase Advisor's SECURITY DEFINER counts as vulnerability counts: many functions intentionally expose authenticated APIs and enforce authorization inside their bodies. Each endpoint must be judged by its caller, authorization predicate, data scope, and side effects.

## Findings

### F-01 — Production sale-save RPC is behind the Staging implementation

**Severity: High — financial data integrity**

Both environments expose `public.save_sale(jsonb,jsonb,jsonb)` to authenticated users as SECURITY INVOKER, and the active client calls this RPC directly.

Production implementation does not include several safeguards present in Staging:
- Validates the sale object, non-null UUID, positive amount, currency format, and positive exchange rate.
- Validates item array shape and maximum length.
- Validates item names, quantity range and precision, monetary bounds, currency format, and item-total equality.
- Locks the parent sale row and its item rows before replacing lines.
- Rejects edits when return history exists.

Production instead updates an existing completed sale and replaces its items without those checks/locks/return-history guard. RLS still applies because the function is SECURITY INVOKER, but RLS does not replace business validation or transaction-level concurrency controls.

Observed function body hashes:
- Production: `92cfe0161e0aa8215dce8dd8d8a02d26`
- Staging: `a1bef2d875820960b92d71e897f5b879`

**Required remediation:** review and test the Staging implementation as a candidate, reconcile it with the current production client/data contract, then prepare a reviewed migration and rollback. Do not copy it directly to Production without regression coverage.

### F-02 — Production return RPCs lack Staging payload validation

**Severity: High — refund and inventory integrity**

Production `public.request_return` and `public.exchange_sale` do not call `app_private._validate_return_payload`. The helper exists in Staging but is absent from Production.

The Staging versions validate:
- Return payload must be a JSON array with 1–30 items.
- Quantity is positive, bounded, and limited to three decimal places.
- Refund unit amount is present and bounded.
- Detailed sales must reference item IDs belonging to the sale.
- Quick-entry sales must use exactly one aggregate return line.

Production versions instead iterate over submitted items and silently `continue` past invalid quantity/refund rows. This can turn a malformed multi-line request into a partial return rather than rejecting the entire request. Staging rejects invalid input before inserting return rows.

Observed function body hashes:
- `request_return`: Production `a57bfad9fc10437b088a8796b052367e`; Staging `9273c0c07c0b1c05a639b25b07ec76eb`
- `exchange_sale`: Production `5422a5dc823bfefb139e41d4649b6a8a`; Staging `c267d760a2bc2e1401ae5400034835a0`

Existing database triggers do enforce some refund amount and quantity invariants, but they do not make the missing payload contract and partial-skip behavior equivalent to Staging.

**Required remediation:** bring Production and Staging to one reviewed return contract; add negative tests for malformed arrays, foreign sale-item IDs, partial-invalid batches, decimal precision, aggregate quick sales, and concurrent duplicate return attempts.

### F-03 — Organization sale void policy is broader than a column-specific void operation

**Severity: High — audit integrity / direct-write surface**

Production has a direct authenticated UPDATE grant on `public.sales` and a policy named `sales_void_org_own_recent`. Its USING predicate permits an approved seller to target their own completed organization sale within ten minutes. Its WITH CHECK requires the resulting row to be voided and `deleted_by = auth.uid()`.

PostgreSQL RLS policies restrict rows, not individual columns. This policy therefore does not itself limit the update to only `status`, `deleted_at`, `deleted_by`, and `delete_reason`; other writable sale fields may be changed in the same UPDATE that voids the row. The WITH CHECK predicate also does not explicitly assert that the membership's organization_id equals the row's organization_id.

Staging does not have this policy, although the direct sales UPDATE grant exists there too. This is a real environment difference, not proof by itself that cross-tenant access is possible.

**Required remediation:** prefer a narrowly authorized void RPC or column-level privilege design; explicitly bind membership, organization, and sale tenant identifiers; test attempts to change amount, membership, organization, branch, seller, and timestamps while voiding. Do not revoke direct UPDATE until client dependencies and offline behavior are mapped.

### F-04 — Internal notification scan routine is callable by authenticated database role

**Severity: Medium — side-effect abuse; API reachability needs confirmation**

`app_private.notif_scan_extra(boolean)` is SECURITY DEFINER, has a default `p_dry = false`, and contains no explicit `auth.uid()` or owner/cron-role check. Its body can call `app_private.push_soft(..., p_dry)` for sellers whose sales establish a new record.

Catalog checks show:
- authenticated has USAGE on `app_private`;
- authenticated has EXECUTE on the function;
- anon has no USAGE on `app_private`.

The PostgREST exposed-schema configuration was not readable from the inspected database setting, so direct REST RPC reachability was not established. The database-role capability is confirmed; API exposure must be checked before classifying it as externally callable.

**Required remediation:** make scheduler-only execution explicit (for example, service-role-only ACL and a non-exposed schema), preserve the scheduled job path, and verify that ordinary authenticated users cannot trigger global notifications.

### F-05 — Legacy sale-edit SECURITY DEFINER routines remain defined but are not client-callable

**Severity: Low — hygiene / future regression risk**

`public.edit_org_sale` and `public.edit_org_sale_manager` remain defined as SECURITY DEFINER functions, but catalog checks show neither anon nor authenticated has EXECUTE. The active client calls `edit_org_sale_v2` or `edit_org_sale_manager_v2`, not the legacy names.

Do not remove these functions until dependency searches and any service-role/operational callers are checked. Keep their client grants revoked and add a regression assertion that the old signatures remain unavailable to anon/authenticated.

### F-06 — Staff/guard registration functions rely on trusted server-side invocation

**Severity: Medium — caller-chain verification required**

`public.staff_register` and `public.guard_register` are SECURITY DEFINER and accept caller-supplied user/actor identifiers. Their bodies do not independently derive the actor from `auth.uid()`. Catalog checks show anon and authenticated do not have EXECUTE, and the active client source contains no direct call to these functions.

This is safe only if all invocations are from a trusted backend using service_role and the backend validates the caller, organization, and actor. The backend caller was not present in the inspected client file.

**Required remediation:** locate every server-side caller; derive actor identity server-side, validate the caller's admin scope, and keep service-role credentials out of the browser.

## Positive controls observed

- `create_commission_payment` requires an authenticated accountant membership in the supplied organization and verifies that the recipient is an approved seller in the same organization; optional branch assignment is checked against that recipient and organization.
- `confirm_commission_receipt` confirms only a pending payment addressed to the caller's own approved seller membership.
- `review_return` requires an authenticated manager with access to the sale's organization/branch and only processes pending requests.
- `invite_create` and `invite_create_mgr` require organization-admin membership and constrain token lifetime, use counts, and active-invite counts.
- `invite_join` requires authentication, locks the invite row, validates expiry/revocation/use limits, and increments use count transactionally.
- `org_backup_export` requires organization-admin membership and scopes exported records to the supplied organization.
- `sub_org_cancel` and `sub_org_grant` call `app_private.sub_owner_req()`, which checks the caller against `sub_owners`.

These are static code observations, not proof of end-to-end authorization under forged or stale JWTs.

## Direct grants and RLS observations

- Both environments have RLS enabled on `sales` and `sale_items`.
- Authenticated has direct INSERT/UPDATE/DELETE grants on `sales` and INSERT/DELETE grants on `sale_items`.
- RLS policies constrain inserts to the user's own personal workspace or approved organization membership.
- Direct DELETE on `sale_items` is limited by the current policy to personal-sale ownership; organization item replacement is performed by privileged edit paths.
- Direct UPDATE on `sales` is the area requiring the most careful column-level and void-policy review (F-03).
- Do not interpret RLS enabled as sufficient by itself; the effective boundary is the combination of grants, policies, triggers, and RPC logic.

## Anonymous SECURITY DEFINER endpoints

Supabase Security Advisor reports four anonymous SECURITY DEFINER endpoints in Production:
- `public.acc_ingest`
- `public.guard_request_submit`
- `public.invite_peek`
- `public.log_client_error`

These are already tracked by issue #39, which requires endpoint-specific threat models and abuse-control tests. Do not blanket-revoke anon access: some endpoints intentionally support unauthenticated invite/guard flows. The accounting integration is now a generic optional platform capability, not a Shatoot/Arastin-only product dependency; any future adapter must have its own organization-scoped credential and payload contract.

## Recommended remediation order

1. **P0:** Reconcile `save_sale`, `request_return`, and `exchange_sale` between Production and Staging; write disposable PostgreSQL regression tests before preparing migrations.
2. **P1:** Replace or narrow `sales_void_org_own_recent`; verify organization/membership binding and column-level mutation behavior.
3. **P1:** Restrict `notif_scan_extra` to its intended scheduler/backend caller and verify PostgREST exposure.
4. **P1:** Trace service-role callers for `staff_register` and `guard_register`.
5. **P2:** Complete threat models and negative tests for the four anonymous SECURITY DEFINER endpoints (issue #39).
6. **P2:** Continue the function-by-function review of the remaining authenticated SECURITY DEFINER API surface; Advisor counts are inventory signals, not vulnerability counts.

## Verification and release gates

- No live test users or synthetic business data were created.
- No hosted function was invoked for mutation testing.
- No Production or Staging writes were made.
- No ACL, RLS policy, Auth setting, migration, merge, or deployment was changed.
- Required next test matrix: cross-organization ID substitution; wrong membership ID; wrong branch ID; unauthorized role; stale/suspended membership; malformed JSON; oversized arrays; duplicate/concurrent returns; amount/item mismatch; sale with return history; void attempts that mutate protected columns; and notification routine invocation by ordinary authenticated role.
- A passing CI run on a disposable database is necessary but not sufficient for Production release.
