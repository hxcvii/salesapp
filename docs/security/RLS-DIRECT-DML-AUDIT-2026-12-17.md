# RLS and Direct Table DML Audit — 2026-12-17

Status: Audit complete; remediation design required. No hosted database changes.

## Scope and evidence

Read-only comparison of Production project \`hdblioqfcudgkgdfwnlh\` and Staging \`rrnopxckvueqiidwzjzq\`, plus static inspection of the active client \`public/index.html\` at commit \`974b5d9ceb736dfcd6121ff786cfe43c321d8937\`.

Tables:
- public.sales
- public.sale_items
- public.customers

RLS is enabled on all three in both environments. FORCE ROW LEVEL SECURITY is false in both. The policies are permissive PostgreSQL policies, so policies for the same command/role are OR-combined.

## Confirmed table grants

For \`authenticated\`, Production and Staging grants match:
- sales: SELECT, INSERT, UPDATE, DELETE
- sale_items: SELECT, INSERT, DELETE (no UPDATE)
- customers: SELECT, INSERT, UPDATE, DELETE

\`service_role\` has the corresponding table privileges in both environments. This audit does not recommend changing service_role.

The application source uses:
- \`save_sale\` RPC for sale create/edit and customer upsert
- \`delete_sale\` RPC for personal sale deletion
- \`sale_delete_own\` RPC for organization sale deletion
- \`request_return\` and \`exchange_sale\` RPCs for return/exchange
- direct SELECT from sales, sale_items and customers for reading

No direct client-side INSERT/UPDATE/DELETE calls to these three tables were found in the inspected active \`public/index.html\` source. This does not rule out older clients, external integrations, or hand-crafted Data API requests.

## Critical architectural dependency — do not revoke grants yet

\`save_sale(jsonb,jsonb,jsonb)\` is SECURITY INVOKER in both environments. Its body directly:
- inserts/updates sales
- inserts/updates customers
- deletes and inserts sale_items

Therefore the authenticated table DML grants are required by the current invoker RPC implementation. Blindly revoking those grants would break the current save path.

The Production implementation hash is \`92cfe0161e0aa8215dce8dd8d8a02d26\`; Staging is \`a1bef2d875820960b92d71e897f5b879\`. The Staging body has stronger validation and return-history checks, but remains SECURITY INVOKER.

\`delete_sale(uuid,text)\` is also SECURITY INVOKER. The current client routes personal sales through it. Organization sales use \`sale_delete_own\`, which is SECURITY DEFINER and includes explicit authentication, membership, policy-window, return-history and reason checks.

## Confirmed policy differences

### 1. customers_select — Production is weaker than Staging

Production's organization membership branch checks membership ID and user ID but does not bind membership.organization_id to customers.organization_id and does not require membership.status='approved'.

Staging adds both:
- \`m.organization_id = customers.organization_id\`
- \`m.status = 'approved'\`

Both retain the organization-admin alternative through \`app_private.is_org_admin(organization_id)\`.

Recommendation: prepare a guarded policy-alignment candidate matching Staging after verifying the exact current policy text and function behavior. This is a safe tightening direction, but it still requires JWT-based regression tests.

### 2. sales_void_org_own_recent — Production-only permissive UPDATE policy

Production has an additional policy with this name; Staging does not. It allows recently created completed organization sales to pass UPDATE USING for an approved membership, and WITH CHECK requires a voided row whose deleted_by is the caller. The predicate does not explicitly compare membership.organization_id to sales.organization_id.

Because PostgreSQL combines permissive policies with OR, this Production-only policy broadens the UPDATE path. With table-level UPDATE granted, RLS does not limit the caller to changing only status/deletion columns; any column allowed by table privileges may be modified in the same update if the final row passes a policy.

The current client uses \`sale_delete_own\` for organization deletion, not a direct sales UPDATE. That function is SECURITY DEFINER and enforces the organization/membership match. However, an older client or direct Data API caller may still exercise the table policy.

Recommendation: do not drop this policy in isolation until all deployed clients and any external consumers are inventoried. A guarded removal candidate may be appropriate after confirming the common \`sales_update_org_own_recent\` policy and delete_sale compatibility.

## Broader direct-DML risk

RLS is not a substitute for RPC-level validation. Current table grants permit direct DML, and policies authorize rows rather than constraining the exact set of changed columns.

Examples of risk:
- direct sales INSERT may bypass \`save_sale\` validation of amount/currency/items and cross-row invariants, even where row ownership is checked by RLS;
- direct sales UPDATE may bypass return-history and edit-window rules;
- direct sale_items INSERT/DELETE may change detailed sale lines without updating the sales header consistently;
- direct customers INSERT/UPDATE may bypass the intended \`save_sale\`-based workflow (although current RLS still constrains ownership).

No exploit was executed; these are authorization/integrity consequences of the observed grant + policy model.

## Correct remediation architecture

Do not simply revoke table grants now. First move trusted write workflows behind narrowly scoped SECURITY DEFINER RPCs with explicit authorization and strict search_path:
1. Harden \`save_sale\` from the exact Staging implementation, then add explicit authorization checks that are independent of RLS bypass. Validate personal seller ownership/workspace ownership; organization membership ID + organization ID + approved status + branch scope; edit ownership; return-history guard.
2. Keep customer writes inside that authorized RPC and ensure customer ownership is bound to the same seller/workspace or organization/membership.
3. Keep sale_items mutation inside the RPC and enforce atomic header/item consistency.
4. Harden \`delete_sale\` with explicit auth.uid() and personal workspace ownership before converting it to SECURITY DEFINER, or preserve a separately authorized personal-delete RPC.
5. Confirm all other legitimate application write paths and integrations.
6. Only then revoke authenticated direct INSERT/UPDATE/DELETE on sales, direct INSERT/DELETE on sale_items, and direct customer INSERT/UPDATE/DELETE as appropriate. Retain SELECT.
7. Recheck service_role and trusted backend paths separately.

SECURITY DEFINER must not be used as a shortcut. It bypasses RLS, so every tenant/actor/branch/ownership check must be explicit and tested. Keep functions in public only if the callable API is intentional, with explicit EXECUTE ACL and auth.uid() checks.

## Required regression matrix before any promotion

- no JWT / anon cannot read or mutate any of the three tables
- personal owner can create/edit/delete only own personal sales
- personal user cannot alter another user's sale, customer, or items
- approved org seller can create sale only for matching membership + organization + authorized branch
- suspended/revoked member cannot create/read/write organization data
- same membership ID with mismatched organization is rejected
- org admin access follows intended organization scope
- manager branch access follows branch scope
- detailed sale items sum to header amount
- quick sale with no items remains supported
- edit after any return history is rejected
- direct DML is denied after the RPC migration
- return/exchange and delete flows remain atomic
- concurrency tests for duplicate edits, returns and delete/edit races
- real signed JWT tests; a local auth.uid() stub is not sufficient

## Deliverables in this audit PR

- This report.
- A read-only SQL inventory query that reports RLS flags, policies, and authenticated/service_role table privileges.
- No forward DDL, no rollback DDL, no hosted writes, no migration, no merge, no deployment.

## Gate

The next implementation PR should be a coordinated SECURITY DEFINER RPC + least-privilege grant migration, not isolated REVOKE statements. It remains Draft/HOLD until disposable PostgreSQL and real JWT/RLS tests pass.
