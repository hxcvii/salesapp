# Tony8 — Unmet Demand MVP

**Status:** Product specification for implementation; no production code or database changes in this commit.
**Target:** v104 feature branch, mobile-first Persian RTL PWA.
**Primary users:** Sales staff, section supervisors, purchasing owner / organization administrator.

## Problem

A customer asks for a product that is not currently available. The sales associate needs a fast way to capture the request so the section supervisor or purchasing owner can act on it. Requests must not be mixed with warehouse stock adjustments or treated as inventory receipts.

## MVP workflow

1. A staff member opens **تقاضای ناموجود** from the organization workspace.
2. They record the product name or code, section, optional details, and optional customer contact/name (only when the customer agrees).
3. The request is saved with the current organization, branch (when applicable), creator membership, and timestamp derived by the server.
4. Authorized supervisors/admins see requests scoped to their organization and permitted sections.
5. A supervisor updates the status: **جدید**, **در حال پیگیری**, **تهیه شد**, **عدم امکان تهیه**, or **بسته شد**; they may add an internal note.
6. The creator can see the status of their own requests. Staff cannot browse another organization's requests.

## Sections

- زنانه
- مردانه
- بچگانه
- کیف و کفش
- لباس زیر و جوراب مردانه
- لباس زیر زنانه

Section values must be stored as stable identifiers, not display strings, so labels can evolve without rewriting data.

## Required fields

- Product name (required, trimmed, 2–120 chars)
- Product code (optional, 1–64 chars)
- Section (required, one of the configured section identifiers)
- Details (optional, max 500 chars)
- Customer name (optional, max 80 chars)
- Customer phone (optional; normalized and validated only if provided)
- Branch (server-derived from membership context unless the user has permission to choose among assigned branches)

The organization, creator membership, status, timestamps, and audit actor must never be accepted as trusted client-supplied values.

## Permissions

- Approved organization members may create requests within their organization.
- A creator may read their own requests.
- Supervisors and organization admins may read and update requests only within their organization and authorized sections.
- Purchasing owner / organization admin may view organization-wide demand if granted the relevant capability.
- Suspended, revoked, or pending members cannot create or read operational demand records.
- No cross-organization reads or writes.
- All writes go through narrowly scoped RPCs or equivalent server-validated operations; do not rely on UI hiding.

## UX requirements

- One-screen quick capture; no multi-step form.
- Product name first, section second; code and customer details optional/collapsible.
- Persian RTL, mobile touch targets, numeric keyboard for product code/phone.
- Search/filter by section, status, product code/name, and date.
- Show request counts by section and status to authorized supervisors.
- Empty state explains the workflow and offers a clear create action.
- Do not auto-create inventory, purchase orders, stock movements, or warehouse receipts from a demand request.

## Data and integrity

Proposed table: `organization_demand_requests` (final schema must be reconciled with current Production and Staging catalogs before migration).

Expected columns:
- `id uuid primary key`
- `organization_id uuid not null`
- `branch_id uuid null`
- `created_by_membership_id uuid not null`
- `section_key text not null`
- `product_name text not null`
- `product_code text null`
- `details text null`
- `customer_name text null`
- `customer_phone text null`
- `status text not null default 'new'`
- `resolution_note text null`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`
- `resolved_at timestamptz null`

Add audit history for status changes and notes, or a dedicated immutable event table. Do not silently overwrite the only record of a supervisor's decision.

## Acceptance criteria

1. Approved seller can create a valid request from mobile.
2. Invalid section, blank/short product name, oversized text, or malformed phone is rejected server-side.
3. Seller can read own request and see status changes.
4. A supervisor can read/update requests only within authorized organization/section scope.
5. A user from another organization cannot read, update, or infer request existence.
6. Suspended/revoked membership loses access immediately on the server.
7. Status transitions are validated and audited.
8. No request changes stock quantities or marks an item received.
9. UI remains usable at 360px viewport width and in Persian RTL.
10. Automated tests cover RLS/RPC authorization, validation, status transitions, and cross-tenant isolation.

## Release plan

- Phase A: schema and authorization review against both Staging and Production (read-only).
- Phase B: implement migration + RPCs on an isolated test database; no Production writes.
- Phase C: build the mobile UI behind an organization feature flag.
- Phase D: run automated authorization, workflow, and browser tests.
- Phase E: request explicit approval before Production migration and release.

## Out of scope for MVP

- Automatic supplier ordering
- Automatic inventory receipt or stock adjustment
- Customer-facing tracking link
- AI demand forecasting
- Supplier portal
- Automatic merging of similar product requests (can be added after observing real usage)
