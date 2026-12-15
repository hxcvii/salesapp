# Tony8 v103 — Design Fidelity Specification

**Source of truth:** `public/index.html` on main, blob SHA `974b5d9ceb736dfcd6121ff786cfe43c321d8937`.  
**Scope:** Visual reference for demo, screenshots, deck and future marketing assets. This describes the current code, not an independent brand proposal.

## Verified visual system

- Layout: mobile-first application shell, max width 440px, centered on wider viewports.
- Direction/language: Persian RTL.
- Typography: IRANSansX weights 400, 500, 600, 700. The demo uses an IRANSansX-first stack and safe local fallbacks; font files are not bundled in the standalone demo.
- Light theme: page gradient from `#F3F8FD` to `#D0E1F2`; foreground `#223A5E`; muted `#3A5F8E`; primary `#355982`; secondary `#6E9ECC`; line `#CFDFF0`; inset surface `#E6EFF9`.
- Surface: translucent white glass, white edge highlight, 16–22px blur/saturation, soft blue-tinted shadows.
- Primary hero: deep blue gradient `#4A77A8 → #355982 → #223A5E`, radius around 30px.
- Cards: generally 22–28px radius; raised/inset surfaces and circular icon wells.
- Controls: pill-shaped fields and buttons; raised blue primary action.
- Bottom navigation: fixed floating pill with a raised red circular central quick action (`#ff9b90 → #ef4444 → #d92d3a`).
- Dark theme: `#0B1322` base, `#14213A` surface, `#E6EDF7` foreground, muted blue-gray text and dark translucent glass.

## Demo fidelity decisions

- The standalone demo is rebuilt around the actual 440px mobile shell, gradient background, top avatar row, blue hero, three metric tiles, raised quick actions, glass list rows and floating bottom navigation.
- A demo-only role switch is kept outside the app viewport so it does not masquerade as an in-app control.
- Light/dark toggle reflects the app's two-theme model.
- Sales records and form submissions are mock-only, in-memory, and never sent to a backend.
- Inventory and unmet-demand are not presented as live v103 capabilities.
- The standalone demo cannot guarantee pixel-identical rendering because its local font assets and exact SVG/icon assets are not bundled. It is a faithful style/layout reconstruction from the active source CSS.

## Screenshot rules

1. Capture the actual deployed app after verifying the live version before calling an image a real product screenshot.
2. Use a 390×844 mobile viewport as the primary frame; preserve safe areas and the floating bottom nav.
3. Use a 440px maximum content width for responsive web captures.
4. Never use the earlier black/mocha/gold concept as Tony8 v103 product UI.
5. Label standalone demo captures as `دموی مستقل با داده ساختگی`; label not-yet-built screens as `پیش‌نمایش مفهومی`.
6. Do not retouch colours, cards, buttons or navigation to a different design system.
