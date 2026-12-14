# Organization sale void-policy review — 2026-12-14

## Finding

The Production policy `public.sales.sales_void_org_own_recent` is broader than the active v103 application flow requires.

Read-only Production catalog inspection found:

- The policy applies to `UPDATE` for `authenticated`.
- Its old-row predicate permits the caller's own approved-membership organization sale while `status='completed'` and `created_at > now() - interval '10 minutes'`.
- Its new-row predicate requires `status='voided'`, `deleted_by=auth.uid()`, and the same approved membership.
- It does not constrain changed columns or validate `deleted_at`, `delete_reason`, refund/return state, or the organization's configured `seller_delete_minutes`.
- `authenticated` has table-level UPDATE capability over all listed `sales` columns, including amount, currency, sold_at, membership, branch, description, and void metadata.

This means a caller may be able to issue a direct PostgREST UPDATE that satisfies the policy while bypassing validation implemented in the intended RPC. The concern is not merely theoretical policy style: broad column UPDATE privileges are present, and the policy's WITH CHECK does not freeze unrelated fields.

## Active v103 path inspected

The active branch's `public/index.html` routes organization sale voiding through:

```js
sb.rpc("sale_delete_own", { p_id: s.id, p_reason: reason })
```

The Production `sale_delete_own(uuid,text)` function was read-only inspected and is:

- `SECURITY DEFINER`, owned by `postgres`, with pinned `search_path=pg_catalog, public`.
- Authenticated-executable.
- Explicitly checks `auth.uid()`, organization sale status, approved membership ownership, configured `seller_delete_minutes`, reason after 10 minutes, and refunded/pending/approved return state.
- Performs only the intended status/void-metadata update.

The other active sale-edit routes use RPCs (`save_sale`, `edit_org_sale_v2`, `edit_org_sale_manager_v2`). The inspected v103 file contains no direct `.from("sales").update(...)` call. Personal edits continue through the invoker `save_sale` function and personal-owner UPDATE policy; organization edits use SECURITY DEFINER RPCs.

## Recommended candidate remediation

Evaluate removing `sales_void_org_own_recent` so organization voiding is available only through the validated `sale_delete_own` RPC. Keep personal-owner UPDATE policy and existing edit RPCs unchanged.

Before Production adoption:
1. Add a local Supabase/PostgREST regression fixture for an organization seller and sale.
2. Prove direct authenticated PATCH/UPDATE of an organization sale is denied after the policy removal.
3. Prove `sale_delete_own` still succeeds for a valid eligible sale and rejects expired, unauthorized, returned, and invalid-reason cases.
4. Verify no supported older client or external integration depends on direct organization-sale UPDATE.
5. Review the final migration independently and rehearse rollback.

## Disposition

- Confirmed by read-only Production catalog/function inspection and active v103 source inspection.
- No Production policy, grant, function, data, Auth, or deployment was changed.
- No remediation migration has been applied.
- Treat as a high-priority authorization-hardening candidate, not as evidence of observed exploitation.
