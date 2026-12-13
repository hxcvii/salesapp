# Read-only review: non-default SQL patches (2026-12-13)

Scope: compare four proposed SQL files found on non-default branches with current live function definitions and catalog metadata in Supabase project `hdblioqfcudgkgdfwnlh`. All database operations in this review were SELECT/catalog reads only. No SQL patch was executed.

## 1. Push subscription ownership patch

Files:
- `docs/patches/2026-12-10-protect-push-subscription-owner.sql`
- `docs/patches/2026-12-11-test-push-subscription-owner.sql`

### Live finding — confirmed ownership flaw
The live `public.save_push_subscription(text,text,text,text)` is SECURITY DEFINER and performs:
`ON CONFLICT (endpoint) DO UPDATE SET user_id = auth.uid(), ...`
It does not constrain the conflicting row to the caller's existing `user_id`. Therefore a signed-in user who knows another user's endpoint can attempt to reassign that endpoint's subscription to themselves. This is a confirmed authorization/ownership weakness in the live function definition, not evidence that an exploit occurred.

The live `public.delete_push_subscription(text)` already scopes deletion by both endpoint and `auth.uid()`; the inspected implementation does not let a different user delete the original owner's row merely by supplying the endpoint.

Both functions are owned by postgres, SECURITY DEFINER, fixed search_path `pg_catalog, public`. Current ACL for save/delete grants EXECUTE to authenticated and service_role, not anon/PUBLIC.

### Proposed patch assessment
The proposed replacement removes the unconditional ownership reassignment and adds:
`ON CONFLICT ... DO UPDATE ... WHERE push_subscriptions.user_id = v_uid`
then checks affected row count and raises if a conflicting endpoint belongs to another account. This is directionally correct and preserves the existing authenticated/service_role execution model.

Review notes before approval:
- The endpoint syntax check only requires an `https://` prefix; it does not validate a push-service host. This matches the existing broad validation pattern but should be a conscious product/security decision.
- The staging script's SQL assertions exercise the function with simulated JWT subject settings while running as the SQL session role. Its privilege checks inspect grants, but this is not equivalent to actual PostgREST requests under anon/authenticated roles.
- The test script checks owner refresh, cross-user collision, anonymous null-UID rejection, cross-user delete protection, and owner delete; it explicitly says a real two-device PWA test is still required.
- The proposed test uses placeholder UUIDs and must never be run against production.
- No evidence was collected that the legacy warehouse push Edge Function is the same code path as the browser's authenticated `push_subscriptions` RPC flow; keep those audits separate.

Recommendation: classify this as a high-priority candidate patch, but do not apply to production until a disposable two-user staging test and Android PWA subscribe/unsubscribe/notification test pass.

## 2. Manager/seller edit and return integrity patch

File: `sql/patch-manager-edit-return-integrity.sql`

### Live findings
The live seller edit RPC `public.edit_org_sale_v2` locks the sale row and rejects sales with any return before deleting/reinserting sale items.

The live manager edit RPC `public.edit_org_sale_manager_v2` also locks the sale row, but does not reject a sale with existing returns. It may delete/reinsert `sale_items` while return history references the old sale-item IDs.

Live foreign keys confirm:
- `sale_return_items(return_id, sale_id)` references `sale_returns(id, sale_id)`.
- `sale_return_items(sale_item_id, sale_id)` references `sale_items(id, sale_id)`.

The live `request_return` and `exchange_sale` functions do not lock the parent sale row before reading/creating return records. Therefore their current behavior is not serialized on the same parent row as edits. This leaves a concurrency window in which a return can be created while an edit is replacing sale items.

### Proposed patch assessment
The patch addresses the identified gaps by:
- rejecting manager edits when any return exists;
- validating item-level amount, currency, discount, tax and total arithmetic;
- adding a shared return-item validator;
- locking the parent sale row in request_return and exchange_sale, then rechecking authorization after the lock;
- validating cumulative returned quantities and amounts against prior active returns.

The shared validator is owned by postgres in the proposed call path and is invoked from SECURITY DEFINER return RPCs owned by postgres; its explicit removal of client EXECUTE is consistent with that narrow internal use.

Review notes before approval:
- The full patch replaces four live SECURITY DEFINER functions plus an app_private helper. It needs a statement-by-statement diff against the exact live definitions and full regression coverage; do not treat it as a small isolated FK fix.
- Exercise manager edit vs return creation concurrently, seller edit vs return creation concurrently, duplicate return lines, legacy amount-only sales, partial returns, exchanges, already-approved returns, period locks, and notification side effects.
- Verify all callers and frontend payload shapes against the stricter item validator, especially legacy sales and any zero-value line-item behavior.
- Confirm the database's composite foreign-key and unique-key assumptions on a staging restore before running the patch.

Recommendation: promising correctness fix, but broader and higher regression risk than the push patch. Keep separate from the push rollout and require database-backed concurrency tests first.

## 3. Tehran commission-period boundary patch

File: `sql/patch-bonus-period-tehran-boundaries.sql`

The live database session timezone is UTC. The live `app_private.bonus_base(uuid)` compares `timestamptz sold_at` against `date::timestamptz` boundaries, which therefore resolve at UTC midnight under the observed session timezone.

The proposed replacement explicitly converts Tehran-local midnight to timestamptz using:
- `period_start::timestamp AT TIME ZONE 'Asia/Tehran'`
- `(period_end + 1)::timestamp AT TIME ZONE 'Asia/Tehran'`

This aligns commission period selection with the existing Tehran-local period-locking expression observed in live manager/seller edit functions. The logic is conceptually correct for inclusive Tehran calendar dates with an exclusive next-day boundary.

Before approval, add tests around the exact start boundary, final instant of the end date, next-day midnight in Tehran, and DST/offset rules relevant to the IANA Asia/Tehran timezone database. Compare expected sale inclusion for a UTC session.

## Decision summary

| Candidate | Live discrepancy | Review outcome |
|---|---|---|
| Push ownership | Live upsert can transfer an endpoint across users | High-priority candidate; staging + two-device tests required |
| Manager/return integrity | Manager edit lacks return guard; return paths lack shared parent-row lock | Important candidate; full concurrency and regression suite required |
| Tehran bonus boundaries | UTC session shifts date boundaries away from Tehran midnight | Conceptually sound; boundary tests required |

No production writes, function invocations, migrations, grants, or deployments were performed during this review.
