# Tony8 Staging Baseline — 2026-12-15

## Result
The initial Production schema baseline has been transferred directly into the separate Supabase Staging project. No file upload or database password exchange was needed.

- Production project ref: `hdblioqfcudgkgdfwnlh`
- Staging project ref: `rrnopxckvueqiidwzjzq`
- All database writes in this operation targeted Staging only.
- Production application rows, Auth users, Storage objects, and Production secrets were not copied.

## Verified database parity

| Object | Production | Staging |
|---|---:|---:|
| Public tables | 60 | 60 |
| app_private tables | 4 | 4 |
| Constraints (public) | 307 | 307 |
| Indexes (public) | 143 | 143 |
| RLS policies (public) | 52 | 52 |
| Triggers (public) | 23 | 23 |
| Functions (public + app_private) | 231 | 231 |
| Sequences (public) | 4 | 4 |
| Enabled RLS (public tables) | 60 | 60 |
| Enabled RLS (app_private tables) | 4 | 4 |

Structural MD5 checks matched for table-column definitions, function definitions, policy definitions, trigger definitions, constraints, and index definitions. Table grants, function EXECUTE grants, and PostgreSQL default privileges were reconciled to match Production. app_private schema USAGE was granted to authenticated, matching Production.

## Runtime components

- All 9 Production Edge Functions were deployed to Staging with their existing `verify_jwt` settings preserved.
- `pg_net` and `pg_cron` were enabled in Staging.
- All 9 scheduled jobs were recreated. The five HTTP push jobs target the Staging Edge Function URL, never the Production URL.
- A fresh Staging-only `cron_secret` was generated and stored in `public.nh_config`; no Production secret was copied.

## Deliberately not copied

- Auth users and passwords
- Organizations, memberships, profiles, sales, returns, catalog data, and all other Production business rows
- Push subscriptions and notification history
- Production Edge Function secrets or database configuration values
- Production cron credentials

Staging currently has zero Auth users and zero organizations. It contains only the fresh Staging cron secret configuration row. Therefore user login, sales, returns, commission, and role-isolation end-to-end tests still require synthetic Staging users and fixtures.

## Remaining setup / validation

1. Configure a new Staging-only `ANTHROPIC_API_KEY` if the `owner-assistant` function is to be tested. It is intentionally not copied from Production.
2. Generate/configure Staging push credentials and synthetic subscriptions before testing actual push delivery.
3. Create two or more synthetic Auth users and a synthetic organization in Staging, then run positive and negative RLS/RPC tests for seller/admin/accountant/branch roles.
4. Verify the nine scheduled jobs execute successfully in Staging logs; do not copy Production cron command URLs or secrets.
5. Configure Auth leaked-password protection in Staging to match Production.
6. Build a canonical, replayable migration history in the repository. Production has historical migration records that are not fully represented by source files in the repository; the current Staging migration ledger records the baseline reconstruction steps, not the original historical sequence.

## Security notes
The Staging database advisor still reports the same key SECURITY DEFINER exposure counts as Production (4 callable by anon and 164 callable by authenticated). These are inherited Production behaviors, not new findings introduced by the transfer. Do not blanket-revoke or rewrite them without per-function authorization and ownership review.

Some tables intentionally have RLS enabled but no policies and are not granted to client roles. Do not add blanket policies or disable RLS. Existing performance findings (RLS initplan, multiple permissive policies, duplicate indexes, and unindexed foreign keys) remain a separate optimization workstream.

## Safety boundary
Never use Staging credentials or SQL against Production for test data. Never copy Production data or secrets into Staging. All synthetic records must be created only in Staging and must be clearly labeled as test data.
