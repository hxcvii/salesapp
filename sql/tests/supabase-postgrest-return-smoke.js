const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const apiUrl = process.env.API_URL;
const anonKey = process.env.ANON_KEY;
const jwtSecret = process.env.JWT_SECRET;
const sellerId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const saleId = '80000000-0000-0000-0000-000000000001';
const saleItemId = '80000000-0000-0000-0000-000000000002';

assert.ok(apiUrl && anonKey && jwtSecret, 'API_URL, ANON_KEY and JWT_SECRET must be exported by supabase status -o env');

function b64url(value) {
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
}
function signJwt(sub, role) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: 'HS256', typ: 'JWT' });
  const payload = b64url({ iss: 'supabase', ref: 'salesapp-local', role, sub, aud: role, iat: now, exp: now + 300 });
  const unsigned = header + '.' + payload;
  const signature = crypto.createHmac('sha256', jwtSecret).update(unsigned).digest('base64url');
  return unsigned + '.' + signature;
}

async function call(path, { token, method = 'GET', body } = {}) {
  const headers = { apikey: anonKey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(apiUrl.replace(/\\/$/, '') + path, {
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
  const sellerToken = signJwt(sellerId, 'authenticated');
  const request = await call('/rest/v1/rpc/request_return', {
    token: sellerToken,
    method: 'POST',
    body: {
      p_sale_id: saleId,
      p_reason: 'local Supabase PostgREST integration smoke',
      p_items: [{ sale_item_id: saleItemId, quantity: 1, unit_refund_minor: 34 }],
    },
  });
  assert.equal(request.response.status, 200, 'authenticated request_return RPC must succeed: ' + request.text);

  const headers = { apikey: anonKey, Authorization: 'Bearer ' + sellerToken };
  const returns = await fetch(apiUrl.replace(/\\/$/, '') + '/rest/v1/sale_returns?select=id,status,sale_id&sale_id=eq.' + saleId, { headers });
  const returnRows = await returns.json();
  assert.equal(returns.status, 200, 'authenticated SELECT on sale_returns must work');
  assert.equal(returnRows.length, 1, 'exactly one return header should be visible');
  assert.equal(returnRows[0].status, 'requested');

  const items = await fetch(apiUrl.replace(/\\/$/, '') + '/rest/v1/sale_return_items?select=quantity,refund_total_minor&sale_id=eq.' + saleId, { headers });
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
  assert.ok(!sellerReview.response.ok, 'seller must not approve a return through review_return');

  console.log('PASS: local Supabase Auth-signed JWT accepted by PostgREST');
  console.log('PASS: authenticated request_return RPC persisted a 33-minor first allocation');
  console.log('PASS: authenticated SELECT policies expose only the expected synthetic return rows');
  console.log('PASS: direct authenticated INSERT, anon RPC, and seller approval were denied');
})().catch(error => { console.error(error); process.exitCode = 1; });
