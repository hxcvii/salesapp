# Tony8 v103 — Design Fidelity Specification

**Source of truth:** `public/index.html`, blob SHA `974b5d9ceb736dfcd6121ff786cfe43c321d8937`.  
**Scope:** Visual reference for demo and presentation. This describes the current code, not an independent brand proposal.

## Visual system

- Mobile-first, Persian RTL, maximum content width 440px.
- IRANSansX-first typography with local fallbacks; font files are not bundled in the standalone demo.
- Light theme: `#F3F8FD` to `#D0E1F2`; foreground `#223A5E`; primary `#355982`; secondary `#6E9ECC`; inset `#E6EFF9`.
- Glass surfaces, soft shadows, blue hero, rounded cards, pill controls and floating navigation.
- Dark theme: `#0B1322` base, `#14213A` surface, `#E6EDF7` foreground.

## Demo behavior and safety

- Standalone, mock-only, in-memory prototype. It makes no backend, network API or Supabase calls.
- Seller mode represents mock seller `سارا محمدی`. Sales created in seller mode are assigned to that identity and appear in that seller's list.
- User-entered item and seller strings are HTML-escaped before rendering.
- Submissions are temporary and disappear when the page is reloaded or closed.
- Inventory and unmet-demand are conceptual previews, not live v103 capabilities.
- Pixel-identical rendering is not guaranteed because local font and exact SVG/icon assets are not bundled.

## Verification

Run `node --test test/demo.test.js`. Tests cover JavaScript parsing, manager-versus-seller visibility, seller-sale visibility, malformed amount rejection (including mixed text, decimals, negatives and unsafe integers), Persian/Arabic-Indic digit normalization, HTML escaping for item and seller inputs, absence of network/backend calls, and visual markers. After the amount-validation fix, a focused V8 behavior harness passed 5/5 checks: malformed amount rejection, localized numeral acceptance, HTML escaping, seller identity lock, and test-source parsing. The Node test runner itself and a real browser/mobile viewport have not been executed; no GitHub Actions run was created for the latest push. These checks do not validate live Supabase behavior or production readiness.

## Screenshot rules

1. Capture the deployed application only after independently verifying its live version.
2. Use a 390×844 mobile viewport; preserve safe areas and floating bottom navigation.
3. Label captures `دموی مستقل با داده ساختگی`.
4. Label not-yet-built screens `پیش‌نمایش مفهومی`.
5. Do not alter the v103 visual system in presentation captures.
