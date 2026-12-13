const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const crypto = require('node:crypto');

function makeToken() {
  const now = Math.floor(Date.now() / 1000);
  const enc = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc({
    iss: 'supabase', ref: 'salesapp-local', role: 'authenticated',
    sub: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', aud: 'authenticated',
    iat: now, exp: now + 300,
  });
  return unsigned + '.' + crypto.createHmac('sha256', process.env.JWT_SECRET).update(unsigned).digest('base64url');
}

(async () => {
  assert.ok(process.env.API_URL && process.env.ANON_KEY && process.env.JWT_SECRET, 'local Supabase env must be available to browser test');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    // Never let this browser smoke test reach the live Supabase project.
    await page.route('https://hdblioqfcudgkgdfwnlh.supabase.co/**', route => route.abort());

    const response = await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
    assert.ok(response && response.ok(), 'active v103 page should load over the local static server');
    assert.equal(await page.title(), 'Tony8');
    assert.equal(await page.locator('html').getAttribute('lang'), 'fa');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.ok(await page.locator('.auth').count(), 'login/authentication surface should exist');

    const source = await (await page.request.get('http://127.0.0.1:4173/')).text();
    assert.match(source, /const APP_VER = 103\s*;/, 'served document must be the active v103 build');
    assert.deepEqual(pageErrors, [], 'browser should not throw uncaught JavaScript exceptions');

    // Exercise the real local PostgREST endpoint from the browser context using
    // a short-lived JWT signed with the ephemeral local Supabase secret.
    const token = makeToken();
    const browserRpc = await page.evaluate(async ({ apiUrl, anonKey, token }) => {
      const response = await fetch(apiUrl.replace(/\\/$/, '') + '/rest/v1/rpc/request_return', {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_sale_id: '80000000-0000-0000-0000-000000000001',
          p_reason: 'Chromium browser-to-PostgREST smoke',
          p_items: [{ sale_item_id: '80000000-0000-0000-0000-000000000002', quantity: 1, unit_refund_minor: 34 }],
        }),
      });
      return { status: response.status, body: await response.text() };
    }, { apiUrl: process.env.API_URL, anonKey: process.env.ANON_KEY, token });
    assert.equal(browserRpc.status, 200, 'browser-origin authenticated request_return RPC must succeed: ' + browserRpc.body);

    const browserRows = await page.evaluate(async ({ apiUrl, anonKey, token }) => {
      const response = await fetch(apiUrl.replace(/\\/$/, '') + '/rest/v1/sale_return_items?select=quantity,refund_total_minor&sale_id=eq.80000000-0000-0000-0000-000000000001', {
        headers: { apikey: anonKey, Authorization: 'Bearer ' + token },
      });
      return { status: response.status, rows: await response.json() };
    }, { apiUrl: process.env.API_URL, anonKey: process.env.ANON_KEY, token });
    assert.equal(browserRows.status, 200, 'browser-origin authenticated SELECT should pass RLS');
    assert.equal(browserRows.rows.length, 2, 'Node and browser requests should both persist');
    assert.equal(browserRows.rows.reduce((sum, row) => sum + Number(row.refund_total_minor), 0), 67,
      'two cumulative returns must preserve the exact 100/3 refund allocation');

    console.log('PASS: active v103 frontend loads in Chromium with Persian RTL document metadata');
    console.log('PASS: authentication surface is present; live Supabase requests were blocked');
    console.log('PASS: browser context calls local authenticated PostgREST RPC and reads RLS-protected rows');
    console.log('PASS: cumulative refund allocation is 33 + 34 = 67 across Node and browser requests');
    console.log('PASS: no uncaught browser JavaScript exceptions during initial load');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
