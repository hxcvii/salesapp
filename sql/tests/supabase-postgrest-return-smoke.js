const assert = require('node:assert/strict');

const apiUrl = process.env.API_URL;
const anonKey = process.env.ANON_KEY;
const sellerId = process.env.AUTH_TEST_USER_ID;
const email = process.env.AUTH_TEST_EMAIL;
const password = process.env.AUTH_TEST_PASSWORD;
const saleId = '80000000-0000-0000-0000-000000000001';
const saleItemId = '80000000-0000-0000-0000-000000000002';

assert.ok(apiUrl && anonKey && sellerId && email && password,
  'local API, anon key, and isolated Auth test-user credentials must be exported');

function api(path) {
  return apiUrl.replace(/\/$/, '') + path;
}

async function call(path, { token, method = 'GET', body } = {}) {
  const headers = { apikey: anonKey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(api(path), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { response, data, text };
}

(async () => {
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(login.response.status, 200, 'local GoTrue password sign-in must succeed: ' + login.text);
  assert.equal(login.data.user.id, sellerId, 'GoTrue user must match the synthetic sale owner');
  const sellerToken = login.data.access_token;

  const request = await call('/rest/v1/rpc/request_return', {
    token: sellerToken,
    method: 'POST',
    body: {
      p_sale_id: saleId,
      p_reason: 'local Supabase authenticated PostgREST integration smoke',
      p_items: [{ sale_item_id: saleItemId, quantity: 1, unit_refund_minor: 34 }],
    },
  });
  assert.equal(request.response.status, 200, 'authenticated request_return RPC must succeed: ' + request.text);

  const headers = { apikey: anonKey, Authorization: 'Bearer ' + sellerToken };
  const returns = await fetch(api('/rest/v1/sale_returns?select=id,status,sale_id&sale_id=eq.' + saleId), { headers });
  const returnRows = await returns.json();
  assert.equal(returns.status, 200, 'authenticated SELECT on sale_returns must work');
  assert.equal(returnRows.length, 1, 'exactly one return header should be visible');
  assert.equal(returnRows[0].status, 'completed', 'personal self-returns should be auto-completed');

  const items = await fetch(api('/rest/v1/sale_return_items?select=quantity,refund_total_minor&sale_id=eq.' + saleId), { headers });
  const itemRows = await items.json();
  assert.equal(items.status, 200, 'authenticated SELECT on sale_return_items must work');
  assert.equal(itemRows.length, 1);
  assert.equal(Number(itemRows[0].quantity), 1);
  assert.equal(Number(itemRows[0].refund_total_minor), 33, '100/3 first cumulative allocation must be 33');

  const directInsert = await call('/rest/v1/sale_returns', {
    token: sellerToken,
    method: 'POST',
    body: { sale_id: saleId, created_by: sellerId, status: 'requested' },
  });
  assert.ok(!directInsert.response.ok, 'authenticated direct INSERT into sale_returns must be denied');

  const anonRpc = await call('/rest/v1/rpc/request_return', {
    method: 'POST',
    body: { p_sale_id: saleId, p_reason: 'anonymous must fail', p_items: [] },
  });
  assert.ok(!anonRpc.response.ok, 'anon must not execute request_return');

  const sellerReview = await call('/rest/v1/rpc/review_return', {
    token: sellerToken,
    method: 'POST',
    body: { p_return_id: returnRows[0].id, p_decision: 'approve' },
  });
  assert.ok(!sellerReview.response.ok, 'review_return must reject a completed personal self-return');

  console.log('PASS: isolated local GoTrue password authentication issued an authenticated session');
  console.log('PASS: authenticated request_return RPC persisted a 33-minor first allocation');
  console.log('PASS: authenticated SELECT policies expose only the expected synthetic return rows');
  console.log('PASS: direct authenticated INSERT, anon RPC, and invalid self-review were denied');
})().catch(error => { console.error(error); process.exitCode = 1; });
