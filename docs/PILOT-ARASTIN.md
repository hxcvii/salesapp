# SalesApp Pilot — Arastin Store

Goal: release SalesApp for a controlled pilot at the Arastin store, with a
parallel run against the current store process and a same-day rollback path.
Production, production Supabase, and Cloudflare production are changed only
with explicit owner approval at each gate below.

## Gate 1 — Close Staging security tests

- [x] Anonymous denial verified 2026-12-24: `sales`, `organizations`,
      `profiles`, and `owner_revenue` return 401 for anon.
- [x] Owner creates synthetic Staging users in the Supabase dashboard
      (TONY8-STAGING → Authentication → Users → Add user, auto-confirm):
      `seller-a`, `seller-b` (different organizations), and `guard-test`.
      Passwords stay with the owner; never commit or paste them in chat.
- [x] Set up two synthetic organizations (TEST-ORG-A/B) in Staging.
- [x] BLOCKER found and fixed in Staging 2026-12-24: creating a sale in Staging fails with 23502 because `audit_log.id` has no default and `audit_trg()` does not supply it, so the audit trigger aborts every `sales` INSERT via `save_sale`. Fixed by adding identity to `audit_log.id` (`sql/fix-audit-log-id-default.sql`); production parity still must be checked before pilot.
- [x] Negative tests passed 2026-12-24 after the fix: seller B created and read its own sale (positive control, amount 100000 IRR); seller A could not read, update, or void that sale; guard could not read it; `owner_revenue` returned Not authorized for guard. Sale remained unchanged.
- [ ] Record results in
      `docs/audits/2026-12-24-staging-supabase-assessment.md`.
- [ ] Verify `send-push` authentication mechanism.
- [ ] Resolve the 4 missing gate incident audio RPCs in Staging or remove
      the client calls.

## Gate 2 — Production parity (read-only)

- [~] Production parity checked read-only 2026-12-24: `audit_log.id` already has identity and 780 audit rows, so production does not have the Staging audit defect. `save_sale` is SECURITY INVOKER. All 60 public tables have RLS. HOWEVER the broad `sales_void_org_own_recent` UPDATE policy is still present in production (absent in Staging): a seller can update own recent org sale rows directly. Removing it is a production change requiring explicit owner approval; client void flow must be checked first so voiding still works via RPC.
- [ ] Confirm leaked-password protection and Auth rate limits in production.
- [ ] Decide and document any production migration as a separate reviewed PR
      with explicit owner approval before applying.

## Gate 3 — Backup and rollback proof

- [ ] Owner approves RPO/RTO targets (proposal in `docs/DR-AND-ROLLBACK.md`:
      24h / 4h).
- [ ] Encrypted off-Supabase backup created and restored into an isolated
      target; restore time measured and recorded.
- [ ] Frontend rollback rehearsed: previous Worker version identified and
      restore steps documented.
- [ ] Store fallback defined: current process stays available during pilot.

## Gate 4 — Pilot setup at Arastin

- [ ] Create Arastin organization and branch in production (owner action).
- [ ] Create seller and guard accounts; verify guard sees no sales data.
- [ ] Seed products/prices for the pilot scope only.
- [ ] Train sellers: sale, void, return/exchange, offline queue behavior,
      what to do when sync fails.
- [ ] Freeze pilot scope: which sales go through SalesApp, which stay on the
      current process.

## Gate 5 — Parallel run (1–2 weeks)

- [ ] Daily reconciliation: SalesApp totals vs store records; log every
      mismatch with cause.
- [ ] Daily check: offline queue empties, no rejected sales unreviewed,
      client errors reviewed.
- [ ] Exit criteria: zero unexplained money mismatches, no data loss,
      sellers can operate without owner intervention.

## Gate 6 — Release decision

- [ ] Tag the release, publish changelog, document deploy and rollback steps.
- [ ] Owner decision: expand, extend pilot, or roll back.
