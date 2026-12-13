# Follow-up findings: return rounding and frontend contract (2026-12-13)

Scope: read-only comparison of the non-default-branch manager/return patch with the active `public/index.html` v103 client and live Supabase function definitions. No writes or function invocations were performed.

## Confirmed return-rounding defect

Live `public.return_context(uuid)` returns each item's `unit_refund` as:

`round(si.line_total_minor::numeric / si.quantity)::bigint`

The v103 client uses this rounded integer for every selected quantity. The proposed `app_private._validate_sale_return_items(uuid,jsonb)` independently requires the supplied `unit_refund_minor` to equal the same rounded per-unit amount, then calculates the refund as:

`round(quantity * unit_refund_minor)`

This loses the residual whenever a line total is not evenly divisible by its quantity.

Example:
- sale item line total = 100 minor units
- quantity = 3
- displayed/stored rounded unit refund = 33
- full return quantity = 3
- computed refund = 99, not 100
- remaining quantity becomes 0, so the final 1 minor unit cannot be returned through the item-level flow.

This is not merely theoretical: the active v103 UI consumes `return_context.items[].unit_refund` and submits that integer with the chosen quantity.

### Required design correction before patch approval

Do not treat a rounded integer unit price as the authoritative amount for all quantities. The server should calculate refund totals from the original sale-item line total and cumulative prior returns, with an explicit remainder rule:
- partial return: use a documented proportional rounding rule;
- final return of all remaining quantity: refund the exact remaining line amount, including any rounding residual;
- reject over-quantity and over-amount attempts;
- return the server-calculated per-line refund amount to the caller or persist it directly, so the loop that inserts `sale_return_items` does not recompute a different amount from client input.

The helper currently returns only a bigint aggregate, while `request_return` and `exchange_sale` later recalculate each row from the submitted unit amount. A safe correction must make validation and insertion consume the same normalized server-calculated line amounts. Do not patch only the aggregate check.

### Required regression cases
1. Line total 100, quantity 3; return 1, then 2. Sum of refunds must equal exactly 100.
2. Same item; return 2, then 1. Sum must equal exactly 100.
3. Line total not divisible by quantity with fractional quantities (e.g. 10.5); test the chosen precision and rounding contract.
4. Multiple return rows for the same sale item in one request; aggregate quantities and amounts before validation.
5. Two concurrent requests for the same remaining quantity; parent sale row lock must allow at most one valid cumulative result.
6. Rejected return must not consume quantity or refund amount.
7. Requested/approved/completed returns must follow the agreed reservation/accounting policy; rejected returns must not count.
8. Amount-only legacy sale path must preserve its existing UI contract.
9. Exchange flow must persist exactly the same server-calculated refund as the normal return flow.

## Frontend compatibility confirmed

The active v103 client:
- sends detailed sale items with `item_name`, `item_type`, `quantity`, `unit_price_minor`, `discount_minor`, `tax_minor`, and `line_total_minor`;
- calculates line totals as `Math.round(quantity * unit_price_minor) - discount_minor + tax_minor`;
- submits `request_return` items with `sale_item_id`, `quantity`, and `unit_refund_minor`;
- submits exchange return items in the same shape;
- uses synthetic `sale_item_id: null`, quantity 1 for legacy amount-only sales.

The proposed sale-item arithmetic check matches the current JavaScript calculation for nonnegative inputs and the live table's item_type constraint (`product` or `service`). The client does not currently include `currency_code` in the item objects from `readItems` shown in the active code, but the edit RPC caller adds `currency_code: cur` when constructing its RPC payload.

## Push regression test limitation

The proposed push SQL regression script checks function behavior by setting `request.jwt.claim.sub` in a SQL session and separately checking EXECUTE privileges. This is useful logic coverage, but it does not prove behavior through PostgREST under real `anon` and `authenticated` request roles. It must be complemented by:
- real authenticated API calls from two separate test accounts;
- confirmation that User B cannot overwrite or delete User A's endpoint;
- a real Android PWA subscribe, refresh, unsubscribe, and notification test.

The SQL test correctly labels itself staging-only and rolls back its fixture. Do not run it on Production.

## Updated disposition

| Patch | Disposition |
|---|---|
| Push ownership | Candidate after staging API + two-device verification |
| Manager/return integrity | Hold: resolve exact per-line rounding and normalized insert values before approval |
| Tehran bonus boundaries | Candidate after explicit start/end boundary tests in a UTC session |

No Production changes, SQL writes, RPC invocations, or deployments were performed.
