# Tony8 Demo — Cloudflare Pages deployment

This directory is a static, fictional-data demo. Deploy **this directory only**; do not publish the repository root or the production application.

## Cloudflare Pages settings

1. In Cloudflare, open **Workers & Pages → Create → Pages → Connect to Git**.
2. Select the private repository `hxcvii/salesapp` and branch `demo/tony8-showcase`.
3. Set **Root directory (advanced)** to `demo`.
4. Leave the **Build command** empty (no framework/build step).
5. Set **Build output directory** to `.`.
6. Deploy. The resulting `*.pages.dev` address is the public demo URL.

Cloudflare's Git integration can deploy from a private GitHub repository without making the repository public. Keep the production branch and production Worker untouched.

## Before sharing publicly

- Confirm the deployed URL opens on mobile and desktop.
- Test each role (manager, seller, warehouse) and the environment switcher.
- Confirm all data is fictional and no real customer, employee, inventory, or sales data is present.
- Remember: role selection is a demo convenience, not authentication or authorization.
- This demo is not connected to Supabase and does not persist data.
- If the account does not allow Git integration for this private repository, do not change the repository visibility. Use a separate sanitized public demo repository as the fallback.

## Security headers

The adjacent `_headers` file applies browser security headers when served by Cloudflare Pages. The Content Security Policy permits only the inline code/styles used by this static prototype and Google Fonts; network connections from the page are blocked.
