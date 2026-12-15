# Tony8 Production Schema Export Runbook

## Purpose
Create a schema-only export from the Production Supabase project so it can be reviewed and applied to the separate TONY8-STAGING project. This workflow does not export application rows, Auth users, Storage objects, Edge Function secrets, or project API keys.

## One-time setup (owner action)
1. Open the private repository settings: Settings → Secrets and variables → Actions.
2. Select **New repository secret**.
3. Name it exactly `SUPABASE_DB_URL`.
4. Paste the Production database connection string from Supabase Dashboard → Production project → Connect. Prefer the Session pooler connection string if direct IPv6 connectivity is unavailable. Do not paste the string into chat, source code, workflow YAML, or an issue.
5. Save the secret.

The connection string is a credential. Keep it only in GitHub Actions Secrets. Never use the anon key or service-role key in place of the database connection string.

## Run the export
1. Open Actions → **Export Production Schema (Schema Only)**.
2. Select **Run workflow** on branch `qa/tony8-wave1-security-financial-tests`.
3. Wait for the job to complete.
4. Open the successful run and download artifact **tony8-production-schema-only**.
5. Upload `schema-only.sql` to this ChatGPT conversation. Do not upload a data dump or a file containing passwords/tokens.

The artifact expires after 3 days. The repository is private; the artifact is available only to people with repository access.

## What the workflow does
- Runs the official Supabase CLI schema dump against the Production database.
- Does not pass `--data-only` or `--role-only`.
- Fails if the secret is missing, the output is empty, or obvious COPY/INSERT data statements are detected.
- Uploads the schema-only SQL as a short-lived GitHub Actions artifact.
- Does not modify Production or Staging.

## Important limitations and next steps
A schema dump is not yet a completed migration. Before applying it to Staging, it must be reviewed for environment-specific settings, extension dependencies, ownership/grants, custom schemas, and any embedded literals that resemble credentials. Then it must be applied in a controlled order and compared against Production object inventories.

Do not copy Production application data, Auth users, API keys, JWT secrets, webhook secrets, or Edge Function secrets into Staging. Create synthetic test users and fixtures only after the schema is verified.

## Current project refs
- Production: `hdblioqfcudgkgdfwnlh`
- Staging: `rrnopxckvueqiidwzjzq`

No database passwords or API secrets belong in this document.


## Status update — 2026-12-15
The initial Production-to-Staging schema baseline has now been created directly through the connected Supabase database tools. The user does **not** need to run this export workflow or upload a SQL file for the initial transfer. Keep this workflow as a controlled backup/export path for future refreshes only. The Staging baseline has been checked against Production object counts and structural hashes; see `docs/STAGING-BASELINE-STATUS.md`.
