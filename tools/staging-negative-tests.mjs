#!/usr/bin/env node
// Negative authorization tests for Supabase Staging only.
// Refuses to run against any project ref other than TONY8-STAGING.
//
// Usage:
//   STAGING_URL=https://rrnopxckvueqiidwzjzq.supabase.co \
//   STAGING_PUBLISHABLE_KEY=... \
//   SELLER_A_TOKEN=... SELLER_B_TOKEN=... GUARD_TOKEN=... \
//   ORG_B_ID=... SALE_B_ID=... \
//   node tools/staging-negative-tests.mjs
//
// Tokens are synthetic Staging user sessions. Never use production tokens.
const url = process.env.STAGING_URL || "";
if (!url.includes("rrnopxckvueqiidwzjzq")) {
  console.error("Refusing: STAGING_URL must be the TONY8-STAGING project.");
  process.exit(2);
}
const key = process.env.STAGING_PUBLISHABLE_KEY;
if (!key) {
  console.error("Missing STAGING_PUBLISHABLE_KEY.");
  process.exit(2);
}

async function call(method, path, token, body) {
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text };
}

let failures = 0;
function expectDenied(name, result) {
  const denied =
    result.status === 401 ||
    result.status === 403 ||
    result.text === "[]" ||
    /permission denied|not authorized|forbidden/i.test(result.text);
  console.log(`${denied ? "PASS" : "FAIL"} ${name} -> ${result.status} ${result.text.slice(0, 120)}`);
  if (!denied) failures += 1;
}

// Anonymous denial (no user token).
for (const table of ["sales", "organizations", "profiles"]) {
  expectDenied(`anon select ${table}`, await call("GET", `/rest/v1/${table}?select=id&limit=1`));
}
expectDenied("anon owner_revenue", await call("POST", "/rest/v1/rpc/owner_revenue", null, {}));

// Authenticated cross-tenant and guard denial (synthetic users).
const sellerA = process.env.SELLER_A_TOKEN;
const guard = process.env.GUARD_TOKEN;
const orgB = process.env.ORG_B_ID;
const saleB = process.env.SALE_B_ID;
if (sellerA && orgB) {
  expectDenied(
    "seller A reads org B sales",
    await call("GET", `/rest/v1/sales?select=id&organization_id=eq.${orgB}&limit=1`, sellerA),
  );
}
if (sellerA && saleB) {
  expectDenied(
    "seller A updates org B sale",
    await call("PATCH", `/rest/v1/sales?id=eq.${saleB}`, sellerA, { amount: 1 }),
  );
}
if (guard) {
  expectDenied("guard reads sales", await call("GET", "/rest/v1/sales?select=id&limit=1", guard));
  expectDenied("guard owner_revenue", await call("POST", "/rest/v1/rpc/owner_revenue", guard, {}));
}
if (!sellerA && !guard) {
  console.log("SKIP authenticated tests: provide SELLER_A_TOKEN and GUARD_TOKEN for synthetic Staging users.");
}

process.exit(failures ? 1 : 0);
