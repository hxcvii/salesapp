# Tony8 — Demo Prototype

A standalone, Persian RTL, mobile-first product walkthrough.

## Open
Open `index.html` in a modern browser. No build step, Supabase project, API key, login, or server is required.

## Demo roles
Use the role selector in the header:
- **Manager:** organization overview, sales, warehouse, operations, reports, staff, and store tools.
- **Sales consultant:** personal sales, personal performance, estimated commission, and only the seller's own request list. The demo explicitly models seller-first privacy: personal workspace data is not automatically visible to managers; organization sharing requires explicit permission.
- **Warehouse:** stock and fulfillment workflow. A request initiated from the warehouse workflow can be marked received after confirmation. A seller's unavailable-item request remains pending for separate review and is not auto-completed by a stock receipt.

## Screens
Home, sales, warehouse, operations, reports, staff, and store tools.

## Safety and scope
- All names, amounts, products, requests, and metrics are fictional sample data.
- Interactions are local to the current page session; they do not persist or transmit data.
- No Supabase client, authentication, database writes, push delivery, or external business integration is included.
- This is a product-experience prototype, not a production-ready application or deployable release.
- The TONY8 mark is temporary; the final public product brand name has not been selected.
- Environment switching and some mini-apps are illustrative only.

## Current limitations
- Role switching is a presentation aid, not real authentication or authorization.
- Forms demonstrate intent with a toast; they do not create persistent records.
- No automated browser/device accessibility or visual regression test has been completed.
- Google Fonts is requested externally with system-font fallback.
