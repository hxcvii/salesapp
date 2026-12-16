# Tony8 — Production security release blocker review

**Review date:** 2026-12-16 13:30 (+03:30)  
**Repository baseline:** `main` at `d69c5db514d80a11c53d5f5f5194eab47349fcf6`  
**Scope:** Read-only Production and Staging inspection, candidate review, and GitHub CI verification. No database writes, migrations, merges, or deployments were performed.

## Finding 1 — Broad organization sales UPDATE policy

Live catalog inspection confirmed two UPDATE policies on Production `public.sales`:

- `sales_update_personal_owner`: personal workspace owner scope.
- `sales_void_org_own_recent`: organization sale rows belonging to an approved seller in a short time window.

The second policy's `WITH CHECK` requires the resulting row to be voided and attributed to the current user, but UPDATE privilege is table-wide. It does not constrain changed columns to the void metadata. Consequently, the policy can authorize modification of other sale fields while setting status to voided.

The active Production RPC `public.sale_delete_own(uuid,text)` was inspected directly. It locks the sale row, verifies organization scope, completed status, approved membership, the configured time window, a reason for older sales, and absence of refunds/active returns. Its UPDATE changes only `status`, `deleted_at`, `deleted_by`, and `delete_reason`.

**Staging:** live catalog inspection shows only `sales_update_personal_owner` remains for UPDATE on `public.sales`; its migration history includes `qa_remove_org_direct_sale_void_policy`.

**Production:** the broad policy remains present as of this review. No Production migration was applied.

**Candidate:** `sql/candidates/production-remove-org-direct-sale-update-policy-v1.sql` drops only the organization direct-UPDATE policy and verifies that the personal-owner policy remains, no other UPDATE policy is left, and the supported void RPC remains executable. It is not applied to Production.

## Finding 2 — Return and exchange integrity

Live Production definitions of `request_return` and `exchange_sale` still iterate over submitted return items and use `continue` for invalid quantities/refunds or invalid item references. This can silently ignore malformed rows while accepting the rest of the payload.

Production also has only an INSERT-time `trg_check_return_quantity` trigger; it does not yet have the candidate's cumulative return reservation guard on status transitions. The separate `trg_check_return_amount` runs on INSERT/UPDATE but does not replace cumulative quantity/refund enforcement.

Candidate work is separated across PRs:
- PR32: cumulative refund/quantity limits and active-status reservation validation.
- PR33: parent-sale-first lock ordering for return review; its base must track the latest PR32 head.
- PR36: atomic validation of return/exchange payloads before writes.

These candidates have synthetic PostgreSQL tests, not hosted authenticated multi-role tests. No test accounts or test business data were created in either Supabase project.

## Finding 3 — Anonymous SECURITY DEFINER RPC exposure

Live catalog inspection confirms four `public` SECURITY DEFINER functions remain executable by `anon` in both environments:

- `acc_ingest(uuid,text,jsonb)`
- `guard_request_submit(text,text)`
- `invite_peek(text)`
- `log_client_error(integer,text,text)`

Their exposure must be assessed individually; blanket revocation is not safe because some endpoints support unauthenticated invite or guard workflows. PR37 is a narrow candidate for `log_client_error` only. It intentionally disables anonymous error telemetry while preserving authenticated telemetry. It remains unmerged and unapplied.

## Finding 4 — Backup and recovery evidence

At review time, `pg_stat_archiver` showed:
- Production: 14,145 archived WAL files, 0 failures; latest archive at 2026-12-16 10:00:35 UTC.
- Staging: 342 archived WAL files, 0 failures; latest archive at 2026-12-16 10:00:58 UTC.

This proves WAL archiving activity only. It does **not** prove backup retention, point-in-time recovery availability, or a successful restore. A controlled restore drill remains a release gate; no restore was triggered.

## Finding 5 — Release controls

GitHub reports `main.protected=false`; required status checks are not enforced at branch level. The connected integration does not provide repository administration permission to configure protection. Do not make the private repository public to work around this limitation.

Latest CI runs observed on the current candidate heads:
- PR22: policy/RLS test, source parity, build safety — all passed before rebase.
- PR32, PR33, PR36, PR37: their three corresponding CI checks — all passed on the inspected heads.

PR22 was 7 commits behind and 10 commits ahead of current `main` (diverged from the old common base). Its branch is being rebased onto the current main tree; CI must rerun before review. PR33 is still based on an older PR32 commit and requires dependency alignment.

## Release gates

1. Review and approve the direct-UPDATE policy candidate.
2. Run authenticated role tests proving org sellers cannot directly UPDATE sales, while the supported `sale_delete_own` RPC continues to work.
3. Port the Staging return/exchange validation and lock ordering to Production with all existing checks preserved.
4. Add/verify idempotency, over-refund, quantity-cap and concurrent-approval tests.
5. Individually threat-model the four anonymous SECURITY DEFINER endpoints.
6. Verify backup retention and complete a controlled restore drill in an isolated environment.
7. Enable branch protection / required checks through repository administration.
8. Obtain explicit Production approval before applying any migration, changing privileges, merging, or deploying.

## Evidence and limitations

- Production and Staging Supabase projects reported `ACTIVE_HEALTHY`.
- Production and Staging live catalog checks were read-only.
- No Auth users, sales, returns, or other test records were created.
- WAL archiving is active, but backup restore has not been demonstrated.
- No Production or Staging writes, migrations, merges, or Cloudflare deployments were performed.
