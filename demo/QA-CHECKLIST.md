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
- [x] Seller-created invoices write to a separate in-memory personal sales collection; manager organization sales table reads only the organization collection.
- [x] Seller personal invoice list exposes a return action; return processing selects the personal collection while Seller role is active.
- [x] Manager views show organization-level sample data; personal seller commission is not included in manager screens.
- [x] Warehouse role has an explicit receipt confirmation interaction with in-memory state.
- [x] Seller inventory view is read-only and exposes the unavailable-item request path instead of stock mutation controls.
- [x] Warehouse-originated receipt does not mark the seller's unavailable-item request complete; that request remains pending manual review.
- [x] Manager can create a multi-item invoice using semicolon-separated `name:quantity:unit-price` lines, invoice-level discount percentage, and seller; duplicate invoice codes and invalid line/discount values are rejected.
- [x] Invoice gross amount, discount amount, and net payable are calculated across all lines; the sales table displays item summary and all three totals.
- [x] Item-level partial/full return flow validates invoice code, exact item name, and remaining quantity on that line; returned amount accounts for the invoice discount and net sales reporting subtracts returned amounts.
- [x] Organization invoices deduct matching tracked inventory and create outbound movement records; seller personal invoices do not alter organization inventory.
- [x] Organization invoice creation rejects insufficient stock before writing the invoice, including aggregate quantity across duplicate product lines.
- [x] Partial/full returns restore only the returned quantity for organization invoice lines whose stock was deducted; seller personal returns do not change organization inventory.
- [x] Return action is disabled when the full invoice quantity has already been returned.
- [x] The manager demo report total is calculated from the in-session sample sales array.
- [x] A seller can submit an unavailable-item request; it appears in the seller's request list and shared operational queue.
- [x] Manager/warehouse can record inventory receipt and issue with positive-integer quantity validation; stock totals and movement log update in session state.
- [x] Warehouse-originated receipt confirmation updates only its matching request, adds the sample quantity to the matching stock item, and logs an inbound movement.
- [x] Warehouse-originated receipt does not change seller-originated request status.
- [x] Sales-originated unavailable-item requests remain in manual review and are not auto-completed by warehouse receipt.
- [x] Manager can add a fictional staff member; the invitation appears in the in-session staff list without sending a real invite.
- [x] Demo banner states sample data / no real account connection.
- [x] Header environment switcher exposes آراستین, دستیار مالی, دفترچه, and مینی‌اپ‌ها; finance/notebook open illustrative panels and mini-apps route to Store Tools.
- [x] Compact mobile CSS adds horizontally scrollable bottom navigation, tighter header controls, and horizontally scrollable data tables.
- [x] No Supabase client, API integration, or persistence code is present.
- [x] README documents role behavior, safety boundaries, and limitations.

## Manual checks still required
- [ ] Open on Android Chrome and verify bottom navigation, environment menu, compact header wrapping, modal sizing, table horizontal scrolling, and scroll behavior.
- [ ] Open on desktop browser and verify sidebar, role selector, and tables.
- [ ] Walk through each role and confirm navigation returns to Home when a role cannot access the current page.
- [ ] Create a sale as Seller, process a partial return from the personal invoice list, then switch to Manager and verify neither the personal invoice nor return appears in organization sales; switch back to Seller and verify the updated personal net amount.
- [ ] Confirm receipt button changes only the warehouse-originated request status and adds exactly four units to the matching inventory item.
- [ ] Switch to Seller and verify inventory is read-only; no stock receipt or issue controls are visible.
- [ ] Try an inventory issue greater than available stock; it must be rejected without changing stock.
- [ ] Record a valid receipt and issue; verify the movement log and stock summary update.
- [ ] Create an organization invoice for a tracked product; verify stock decreases by the sold quantity and an outbound movement is logged.
- [ ] Create an organization invoice with duplicate lines for one tracked product where the combined quantity exceeds stock; verify the entire invoice is rejected and stock is unchanged.
- [ ] Return part of an organization invoice line; verify stock increases by exactly the returned quantity and an inbound movement is logged.
- [ ] Create and return a seller personal invoice; verify organization stock and movement history remain unchanged.
- [ ] Create an invoice with at least two different item lines and a nonzero discount; verify gross, discount, and net amounts.
- [ ] Return part of one item line; verify that line's remaining quantity, returned amount, and net report total update correctly.
- [ ] Return the remaining quantity of an item line; verify full invoice return status only when all invoice quantities have been returned.
- [ ] Attempt to return more than the remaining quantity and verify rejection without state changes.
- [ ] Create a sale, navigate to Reports, and verify the net total includes the sale and subtracts any returns.
- [ ] Submit an unavailable-item request as Seller, switch to Manager/Warehouse, and verify it remains pending manual review.
- [ ] Add a fictional staff member and verify the invitation is shown as demo-only, with no email or notification sent.
- [ ] Keyboard and screen-reader review; focus management in modal; contrast and touch-target review.
- [ ] Test without Google Fonts access to confirm system fallback.

## Known limitations / release boundary
- Role selector is a demo switch, not authentication or a security boundary.
- Sales, unavailable-item requests, staff invitations, inventory receipts/issues, and warehouse fulfillment update in-memory demo state for the current page session only; a refresh clears those changes. Other forms only show a confirmation toast; records do not persist.
- No backend, real account, production database, or push integration.
- This demo branch is not staging, not a production deployment, and is not part of PR #2.
- Do not use real customer, employee, or sales data in this prototype.


## Seller demand workflow smoke test (2026-12-15)
- [x] Mocked-DOM JavaScript smoke test passed: seller creates a structured request with code, name, section, and quantity.
- [x] Attempted warehouse allocation with insufficient stock; request status and stock remained unchanged.
- [x] Added inventory through the warehouse stock-entry action; seller request remained pending.
- [x] Explicitly allocated the requested quantity; request changed to `تأمین شد`, stock decreased by exactly the allocated quantity, and an outbound movement was logged.
- [ ] Repeat the full workflow in a real browser and on Android Chrome; mocked-DOM execution is not visual, accessibility, or device certification.


## Financial reporting and operational accountability QA (2026-12-15)
- [x] Manager report calculates organization gross sales, discounts, returned amount, net sales, return rate, inventory movement count, and open demand count from current demo arrays.
- [x] Seller report calculates only personal gross sales, discounts, returns, and net sales; sample commission estimate is calculated from personal net sales.
- [x] Manager financial aggregates use only `demoSales`; personal `demoPersonalSales` are excluded.
- [x] Manager operations shows demand origin, requester label, section, quantity, and status.
- [x] Operational audit log records organization sale/return, seller demand creation, staff invitation, inventory receipt/issue, warehouse-originated receipt, and manual seller-request fulfillment.
- [x] Personal seller invoices and returns are not added to the manager audit log.
- [ ] Browser QA: create organization invoice with discount, return one item, verify gross/discount/return/net totals reconcile.
- [ ] Browser QA: create seller invoice and return, verify only seller report changes and manager report/audit remain unchanged.
- [ ] Browser QA: create demand, receive stock, fulfill manually, and verify actor/action trail and inventory movement match.
- [ ] Browser QA: verify local time display and responsive layout for long audit labels on Android Chrome.
- Note: the audit trail is mutable in-memory demo state, not persistent, immutable, or compliance-grade logging.
