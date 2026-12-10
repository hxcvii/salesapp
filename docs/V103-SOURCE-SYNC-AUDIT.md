# Tony8 v103 Source Sync — Verification Update

Date: 2026-12-10
Repository: hxcvii/salesapp
Working branch: chore/sync-v103-source
Base branch: main (unchanged)

## Result

The v103 ZIP has NOT been transferred into this branch. A direct comparison of the package manifest against the GitHub branch confirms the source mismatch; therefore the existing GitHub source must not be used to rebuild or overwrite the v103 frontend.

## Verified facts

- The uploaded archive contains 259 ZIP entries.
- Its `src/manifest.json` contains 127 build parts.
- The branch's GitHub `src/manifest.json` contains only 83 build parts.
- The package manifest includes later parts through v103, including `css/104-v103-owner-glass.css` and `js/105-v103-owner-glass.js`; the GitHub manifest ends at older v70-era parts.
- GitHub `src/js/63-upd56.js` still declares `APP_VER = 70`.
- GitHub `public/version.json` declares v103.
- The ZIP's packaged `public/index.html` passed the package's own read-only build check earlier: byte-for-byte match, 958220 characters.
- GitHub `public/index.html` is 958220 characters in the connector response, but this alone does not prove its source matches the ZIP.

## Required next action

Transfer the archive contents (or at minimum the complete `src/` directory and required build inputs) to this branch, preserving paths. Then run `node build.js --check public/index.html` in a controlled environment and compare the result with the packaged v103 reference.

## Safety

- Do not run the normal build command.
- Do not overwrite `public/index.html`.
- Do not merge this branch into `main`.
- Do not deploy.
- Do not execute SQL or modify Supabase/Edge Functions.
- Preserve the live v103 frontend exactly.

This branch currently contains audit documentation only; source synchronization is still blocked on binary/archive transfer.