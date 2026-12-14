# Tony8 — Demo Prototype

A standalone, Persian RTL, mobile-first product walkthrough.

## Open
Open `index.html` in a modern browser. No build step, Supabase project, API key, login, or server is required.

## Demo roles
Use the role selector in the header:
- **Manager:** organization overview, sales, warehouse, operations, reports, staff, and store tools. The demo supports in-session multi-item invoice entry (item name, quantity, unit price), invoice-level percentage discount, net-total calculation, and item-level partial/full returns. Organization invoices deduct matching tracked stock, reject insufficient aggregate stock (including duplicate product lines), and item returns restore the matching quantity. Seller personal invoices remain isolated and never change organization stock. The demo also supports unavailable-item request creation with product code/name/section/quantity, warehouse review and manual allocation, staff invitation, and inventory receipt/issue.
- **Sales consultant:** personal sales, personal performance, estimated commission, and only the seller's own request list. The demo explicitly models seller-first privacy: personal workspace data is not automatically visible to managers; organization sharing requires explicit permission. Seller-created demo invoices are stored in a separate in-memory collection and do not appear in the manager's organization sales list.
- **Warehouse:** stock and fulfillment workflow. Receipt confirmation updates the warehouse-originated request, increases the matching sample stock, and logs an inbound movement. Inventory receipts and issues validate quantities and update the in-session stock ledger. A seller's unavailable-item request remains pending for separate review and is not auto-completed by a stock receipt. The warehouse operator can manually fulfill it only when the matching item is registered and sufficient stock is available; fulfillment deducts the allocated quantity and records an outbound movement. A direct warehouse-originated receipt is a separate workflow and never closes a seller request.
- **Seller inventory:** read-only stock visibility with a route to submit an unavailable-item request; no stock mutation controls.

## Screens
Home, sales, warehouse, operations, reports, staff, and store tools.

## Safety and scope
- All names, amounts, products, requests, and metrics are fictional sample data.
- Multi-item sales invoices (including discount and item-level return calculations), organization stock deductions/restoration, unavailable-item requests, manual seller-request allocation, staff invitations, inventory receipts/issues, and warehouse fulfillment update in-memory demo state for the current page session only; refreshing clears these changes. Other forms only show a confirmation toast. Nothing is persisted or transmitted.
- No Supabase client, authentication, database writes, push delivery, or external business integration is included.
- This is a product-experience prototype, not a production-ready application or deployable release.
- The TONY8 mark is temporary; the final public product brand name has not been selected.
- The header environment switcher demonstrates آراستین, دستیار مالی, دفترچه, and مینی‌اپ‌ها. Finance/notebook are illustrative panels and mini-apps route to the tools screen.

## Current limitations
- Role switching is a presentation aid, not real authentication or authorization.
- Demo records are temporary in-memory state, not persistent records. This prototype does not implement a real accounting or stock audit trail.
- No automated browser/device accessibility or visual regression test has been completed.
- Google Fonts is requested externally with system-font fallback.


## Financial reporting and operational accountability (2026-12-15)
- Manager financial reporting now calculates organization-only gross sales, invoice discounts, returned amounts, net sales, return rate, inventory movement count, and open demand count from the current in-memory session data.
- Seller reporting separately calculates the seller's own gross sales, discounts, returns, net sales, and an illustrative 7% commission estimate. Seller data is not included in manager totals or the manager audit log.
- Manager operations now shows demand origin, requester label, section, quantity, status, and a recent action trail with actor, action, target, detail, and local session time.
- The in-session audit trail records organization invoices and returns, seller demand creation, staff invitations, manual inventory receipts/issues, warehouse receipt confirmation, and manual fulfillment.
- Audit events and financial totals are demo-only in-memory values; they reset on refresh and are not an immutable or legally reliable audit ledger.
