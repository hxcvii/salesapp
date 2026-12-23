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
- [ ] BLOCKER found 2026-12-24: creating a sale in Staging fails with 23502 because `audit_log.id` has no default and `audit_trg()` does not supply it, so the audit trigger aborts every `sales` INSERT via `save_sale`. Fix in Staging first (add `gen_random_uuid()` default or supply id in trigger), verify, then check whether production has the same defect before pilot.
- [~] Negative tests run 2026-12-24 with synthetic users: seller A saw no org B sales and could not update/void the target sale id; guard saw no sales; `owner_revenue` returned Not authorized for guard and seller A. Positive control (seller B creating/reading own sale) is blocked by the audit trigger defect above, so cross-tenant proof must be re-run after the fix.
- [ ] Record results in
      `docs/audits/2026-12-24-staging-supabase-assessment.md`.
- [ ] Verify `send-push` authentication mechanism.
- [ ] Resolve the 4 missing gate incident audio RPCs in Staging or remove
      the client calls.

## Gate 2 — Production parity (read-only)

- [ ] Compare production catalog with Staging: RLS policies (especially the
      removed broad org sales UPDATE policy), function ACLs, migrations,
      Edge Functions, advisors. Read-only; no production writes.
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
