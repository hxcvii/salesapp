# Zero-budget database test environment assessment (2026-12-13)

Status: read-only repository/project assessment and test-plan decision. No workflow, source code, database, or deployment was changed by this assessment.

## 1. Confirmed current state

### Repository and build split

- Default branch is `main`.
- The repository README and `build.js` describe `src/manifest.json` as the source for `public/index.html`.
- The current manifest ends with v70-era modules; it does not describe the active v103 production bundle.
- The active deployed artifact is `public/index.html` (known SHA `77a82f5ad5c296603d4452eafa43dd9465909a4b`, approximately 1.04 MB); its v103 status was independently established in the active-client audit.
- Therefore, the documented `node build.js` command would reconstruct a stale v70-era artifact, not the current v103 app. Do not run the build or allow CI to overwrite `public/index.html` until source/artifact parity is restored.
- The repository tree on the receipt-spec branch contains no root `package.json`; the current offline-queue workflow installs pinned test dependencies ad hoc with `npm install --no-save --no-package-lock`.

This source/artifact divergence is a separate release-engineering blocker. The safe future fix is not to copy v103 into stale source blindly: first recover or reconstruct the exact v103 source, prove a byte-for-byte build match, then make the build contract authoritative.

### Existing GitHub Actions workflow

The existing `.github/workflows/offline-queue-tests.yml`:
- runs Node.js 22 unit tests;
- installs pinned `fake-indexeddb` and Playwright;
- installs Chromium and Firefox;
- runs Node and real-browser IndexedDB queue tests;
- has no PostgreSQL service, Supabase CLI startup, database schema restore, Auth/PostgREST, SQL regression, RLS-role, or RPC integration stage.

Its path filters intentionally exclude documentation-only changes. The workflow therefore does not validate this document or the receipt SQL design.

### Supabase state

- Live project `hdblioqfcudgkgdfwnlh` is currently `ACTIVE_HEALTHY`.
- The live ledger has 69 applied migration records, ending at `20261207180840`.
- The default Git branch contains no `supabase/migrations/` directory and only nine historical/reference/deferred SQL files under `sql/`.
- 36 live migration ledger entries predate repository creation. The remaining 33 still lack complete source-to-ledger recovery in the currently reachable repository history.
- The live schema inventory is not a complete restorable baseline.
- Existing project `us-app` is inactive and is not a staging environment.

## 2. What GitHub Actions can safely provide at zero incremental platform cost

GitHub-hosted Ubuntu runners can host an ephemeral PostgreSQL service container for a test job. That can provide repeatable SQL/function/constraint/concurrency tests once a reviewed, sanitized schema fixture exists.

However, a plain PostgreSQL service is not a faithful Supabase environment by itself. It does not automatically reproduce:
- Supabase Auth schemas, JWT verification and `auth.uid()` behavior;
- PostgREST request-role switching and API behavior;
- Supabase-managed default privileges and service integration;
- Edge Functions, Storage, Realtime, Vault, or pg_cron runtime behavior.

A PostgreSQL-only job is useful for deterministic database logic and transaction/concurrency tests, but must be labelled as such. It cannot be used as evidence that the actual Supabase API authorization boundary works.

A full local Supabase stack can be run with Supabase CLI and a Docker-compatible runtime, but it requires a sufficiently capable local machine and a complete reviewed baseline. GitHub Actions may also run a local stack, but that is a separate heavier CI job and should not be added before the schema restore is reproducible.

## 3. Selected zero-budget sequence

### Gate A — recover and protect the real application source

1. Preserve active v103 `public/index.html` unchanged.
2. Recover the exact v103 source or a reproducible source snapshot from known Git history, local exports, or another verified archive.
3. Rebuild in a disposable checkout and compare byte-for-byte with the known v103 artifact.
4. Until parity passes, keep the production bundle as a protected artifact and do not run `build.js` in release automation.

### Gate B — obtain a sanitized schema baseline locally

1. The project owner runs an authenticated Supabase CLI schema-only export locally, after confirming CLI and Docker availability.
2. Export only reviewed application-owned schemas first; keep managed schemas and extension-owned objects as a separate explicit inventory.
3. Do not export business rows, Auth users, Storage objects, secrets, database passwords, JWT secrets, or `.env` files.
4. Review the dump for sensitive literals and unsupported ownership/extension dependencies before it enters any repository.
5. Do not use `supabase db pull` as a casual export operation against Production because it can affect migration history.

### Gate C — build an isolated restore

1. Restore the sanitized baseline into an ephemeral local Postgres/Supabase environment, never Production.
2. Reconcile target default privileges and object ownership; schema-only restore does not guarantee ACL parity.
3. Compare tables, columns, constraints, indexes, functions, triggers, RLS policies, grants, default privileges, extensions, and required Auth helper behavior against the live catalog snapshot.
4. Stop if any security-relevant object differs or cannot be reproduced.

### Gate D — add database tests

Use separate CI jobs with honest labels:
- `postgres-logic`: plain PostgreSQL service; deterministic allocation, receipt transaction, rollback, unique-key replay, and concurrency tests.
- `supabase-api-integration`: local Supabase stack; real Auth users, PostgREST anon/authenticated requests, RLS, RPC grants, and cross-user negative tests.
- Keep existing Node/Chromium/Firefox queue tests separate.

Do not store Production credentials in GitHub Actions. Prefer entirely synthetic fixtures and a disposable local environment.

## 4. Hard stop conditions

Do not:
- create a paid Supabase branch or upgrade a plan to obtain staging;
- run migrations against the live project;
- infer missing migrations from ledger names;
- restore a schema dump into Production;
- merge PR11 or deploy frontend changes;
- run the stale v70 build over the active v103 bundle.

If the owner cannot run Docker/Supabase CLI on the available Windows laptop, stop before the local restore and report the exact missing prerequisite. Android-only is not an adequate host for the full Supabase local stack.

## 5. Current disposition

**No database test environment is ready yet.** The next practical prerequisite is a sanitized, reviewed schema-only export and a local Docker-capable restore. GitHub Actions can then automate repeatable tests at zero incremental hosted-platform cost, but it cannot manufacture the missing schema history or prove Supabase behavior from the current Node-only workflow.

This assessment is documentation only. No Supabase project was created or modified; no SQL, migration, grant, policy, frontend, workflow, merge, or deployment was changed.
