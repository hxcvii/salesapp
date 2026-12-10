# Tony8 v103 — Source Sync Audit

Date: 2026-12-10

## Scope and safety

This branch is based on `main` and is intentionally isolated:
- Do not merge this branch into `main` until the v103 source package has been fully synchronized and verified.
- Do not deploy from this branch.
- Do not run database migrations or change Edge Functions.
- Preserve the deployed `public/index.html` v103 artifact.

## Confirmed repository state at audit time

- Repository: `hxcvii/salesapp`
- Default branch: `main`
- Main head at branch creation: `e520bd2e90e36007e178bdd4f561af6d39d429e6`
- `public/version.json` reports v103.
- Root `version.json` reports v85.
- `src/manifest.json` exists and lists source fragments through v70-era files.
- `public/install.html` is a 458-byte redirect to `../install.html`.
- README documents that only `public/` is published and that `node build.js` rewrites `public/index.html`.

## Package verification

The supplied `Tony8-v103-FINAL.zip` contains 259 archive entries. The package's own documented safe check was previously run:
`node build.js --check public/index.html`

Result:
`OK: خروجی با مرجع یکسان است (958220 نویسه)`

This proves the package source assembles to its packaged v103 HTML. It does not prove that the repository's current `src/` matches the package.

## Blocking items before source synchronization

1. Compare every package source file and `src/manifest.json` against the repository tree.
2. Identify files present only in the package, files present only in the repository, and same-path content differences.
3. Review any deletions individually; do not bulk-delete repository files based only on package omission.
4. Check deployment configuration and branch-preview behavior before opening a PR.
5. On a clean worktree, run only `node build.js --check public/index.html`; never run plain `node build.js` during this stage.
6. Confirm the packaged `public/index.html` remains byte-for-byte identical to the currently deployed v103 artifact before any merge.

## Explicitly not done

- No changes to `main`.
- No production deployment.
- No database or SQL operations.
- No Edge Function changes.
- No replacement of `public/index.html`.
- No changes to secrets or credentials.

## Next action

Complete a file-by-file comparison against the supplied archive, then create a narrowly scoped synchronization commit on this branch and a draft PR only after verifying that preview deployment cannot affect production.
