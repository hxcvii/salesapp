# Demo walkthrough QA checklist — 2026-12-14

Status: source-level review only; not a browser/device certification.

## Scope
Branch: `demo/tony8-showcase`
Entry point: `demo/index.html`
Data: fictional in-page constants only.

## Verified in source
- [x] Header role selector exposes Manager, Sales consultant, and Warehouse views.
- [x] Navigation is filtered by selected role; warehouse role is limited to Home, Warehouse, and Operations.
- [x] Seller home, sales, reports, and operations use personal-only sample data and carry explicit privacy messaging.
- [x] Manager views show organization-level sample data; personal seller commission is not included in manager screens.
- [x] Warehouse role has an explicit receipt confirmation interaction with in-memory state.
- [x] Warehouse-originated receipt does not mark the seller's unavailable-item request complete; that request remains pending manual review.
- [x] Demo banner states sample data / no real account connection.
- [x] No Supabase client, API integration, or persistence code is present.
- [x] README documents role behavior, safety boundaries, and limitations.

## Manual checks still required
- [ ] Open on Android Chrome and verify bottom navigation, modal sizing, and scroll behavior.
- [ ] Open on desktop browser and verify sidebar, role selector, and tables.
- [ ] Walk through each role and confirm navigation returns to Home when a role cannot access the current page.
- [ ] Confirm receipt button changes only the warehouse-originated request status.
- [ ] Keyboard and screen-reader review; focus management in modal; contrast and touch-target review.
- [ ] Test without Google Fonts access to confirm system fallback.

## Known limitations / release boundary
- Role selector is a demo switch, not authentication or a security boundary.
- Forms only show a confirmation toast; records do not persist.
- No backend, real account, production database, or push integration.
- This demo branch is not staging, not a production deployment, and is not part of PR #2.
- Do not use real customer, employee, or sales data in this prototype.
