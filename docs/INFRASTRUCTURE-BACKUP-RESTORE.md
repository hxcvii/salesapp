# Tony8 — Encrypted database backup and restore runbook

**Status:** Candidate workflow; not active until repository variables and secrets are configured.  
**Scope:** PostgreSQL logical backups for Production and Staging. This does not back up Supabase Storage object bytes. Database GRANT/REVOKE ACLs are included; managed Supabase roles must exist on the restore target.

## Why this exists

Both connected Supabase organizations currently report the Free plan. Supabase documents automatic daily database backups for Pro, Team and Enterprise plans; Free projects should export data and keep off-site backups. PITR is a paid add-on and requires at least Small compute.

WAL archiver counters are not evidence of user-accessible backup retention or a successful restore.

## Encryption setup (one-time, offline)

1. Install the `age` utility on a trusted local machine.
2. Generate an identity and keep its private key offline:
   ```sh
   age-keygen -o tony8-backup-identity.txt
   ```
3. Copy only the `age1...` public recipient into the GitHub repository variable `BACKUP_AGE_RECIPIENT`.
4. Never commit or upload `tony8-backup-identity.txt`. Anyone with the private identity can decrypt every retained backup.

## GitHub repository configuration

Set repository variable:
- `BACKUP_ENABLED=true` — leave unset/false until all required secrets and the age recipient are configured.
- `BACKUP_AGE_RECIPIENT=age1...` — public encryption recipient only.

Add these repository Actions secrets for Production:
- `PROD_DB_HOST`
- `PROD_DB_PORT`
- `PROD_DB_NAME`
- `PROD_DB_USER`
- `PROD_DB_PASSWORD`

Add these repository Actions secrets for Staging:
- `STAGING_DB_HOST`
- `STAGING_DB_PORT`
- `STAGING_DB_NAME`
- `STAGING_DB_USER`
- `STAGING_DB_PASSWORD`

Use a dedicated database credential with the minimum permissions required for a complete logical dump. Require SSL. Do not use the Supabase `service_role` key as a database password.

## Backup behavior

- Runs daily at 02:15 UTC and can be manually dispatched from the default `main` branch.
- Exports a PostgreSQL custom-format archive with compression, without owner reassignment while preserving GRANT/REVOKE ACL statements.
- Encrypts the archive with `age` before it leaves the ephemeral runner.
- Uploads only the encrypted dump, SHA-256 checksum, and non-sensitive metadata.
- Retains each GitHub Actions artifact for 30 days.
- Uses PostgreSQL 17 client tooling to match the current Production/Staging major versions.
- The private encryption key never enters GitHub Actions.

This is an interim off-Supabase encrypted copy. GitHub artifact retention and storage quotas are still platform dependencies; long-term immutable storage in a separate account/provider remains a follow-up.

## Restore procedure

1. Download the encrypted artifact and checksum from the private repository.
2. Verify the checksum before decryption:
   ```sh
   sha256sum --check tony8-production.dump.age.sha256
   ```
3. Decrypt on a trusted machine with the offline age identity:
   ```sh
   age --decrypt --identity tony8-backup-identity.txt \
     --output tony8-production.dump tony8-production.dump.age
   ```
4. Restore only into an isolated disposable PostgreSQL 17 target:
   ```sh
   pg_restore --exit-on-error --no-owner \
     --dbname="$ISOLATED_RESTORE_DATABASE_URL" tony8-production.dump
   ```
5. Verify schema, table/row counts, RLS, policies, function grants, triggers, critical sales/returns invariants, and Auth behavior.
6. Record restore duration (RTO), backup age at restore (RPO), and any missing external objects.
7. Never point the restore command at Production.

## Important limitations

- PostgreSQL database dumps include Storage metadata, not the underlying bytes stored through Supabase Storage. If Storage buckets contain user files, back up those objects separately.
- A green synthetic roundtrip CI test proves the backup/encryption/decryption/restore pipeline mechanics only. It does not prove that Production credentials work or that a live Production restore is valid.
- No hosted backup has been initiated by this PR. No test accounts or business data were created in Supabase.
- The actual schedule remains disabled until the repository owner configures secrets/variables and explicitly enables `BACKUP_ENABLED`.
