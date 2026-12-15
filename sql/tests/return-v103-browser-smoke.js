const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  for (const key of ['API_URL', 'ANON_KEY', 'AUTH_TEST_USER_ID', 'AUTH_TEST_EMAIL', 'AUTH_TEST_PASSWORD']) {
    assert.ok(process.env[key], key + ' must be available to the isolated browser test');
  }

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    // The v104 candidate based on v103 app is configured for Production. Rewrite its Supabase
    // API traffic to the disposable local stack and replace only the API key.
    const productionApi = 'https://hdblioqfcudgkgdfwnlh.supabase.co';
    await page.route(productionApi + '/**', async route => {
      const request = route.request();
      const headers = { ...request.headers(), apikey: process.env.ANON_KEY };
      // route.continue cannot change an HTTPS request to an HTTP URL.
      // Fetch the rewritten local request, then fulfill the original route.
      const response = await route.fetch({
        url: request.url().replace(productionApi, process.env.API_URL),
        headers,
      });
      await route.fulfill({ response });
    });

    const response = await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
    assert.ok(response && response.ok(), 'v104 candidate based on v104 candidate page should load over the local static server');
    assert.equal(await page.title(), 'Tony8');
    assert.equal(await page.locator('html').getAttribute('lang'), 'fa');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.ok(await page.locator('.auth').count(), 'authentication surface should exist');
    const source = await (await page.request.get('http://127.0.0.1:4173/')).text();
    assert.match(source, /const APP_VER = 104\s*;/, 'served document must be the v104 candidate based on v103 build');

    await page.locator('#land-login').click();
    await page.locator('#f-email').fill(process.env.AUTH_TEST_EMAIL);
    await page.locator('#f-pass').fill(process.env.AUTH_TEST_PASSWORD);
    await page.locator('#go').click();
    await page.locator('#v-home').waitFor({ state: 'visible', timeout: 15000 });

    // Exercise the real v104 candidate return modal against the isolated local return_context.
    // The PostgREST smoke step has already reserved 1/3 and persisted 33, so
    // the next one-unit preview must show the exact incremental amount: 34.
    await page.evaluate(async () => {
      if (typeof window.openReturn !== 'function') throw new Error('v103 openReturn modal entry point is unavailable');
      await window.openReturn({ id: '88000000-0000-0000-0000-000000000001' });
    });
    await page.locator('.ov2 .rt-q').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.ov2 .rt-q').fill('1');
    const modalPreview = await page.locator('.ov2 #rt-tot').innerText();
    const previewMinor = modalPreview.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[^0-9]/g, '');
    assert.equal(previewMinor, '34', 'actual v104 candidate return modal must preview the incremental cumulative allocation of 34');
    await page.locator('.ov2 #rt-x').click();

    // Exercise the actual exchange modal separately: it must quote the same
    // incremental refund as the ordinary return modal for the same sale.
    await page.evaluate(async () => {
      if (typeof window.v69Exchange !== 'function') throw new Error('v104 candidate exchange modal entry point is unavailable');
      await window.v69Exchange('88000000-0000-0000-0000-000000000001');
    });
    await page.locator('.ov2.xc69 .rt-q').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.ov2.xc69 .rt-q').fill('1');
    const exchangePreview = await page.locator('.ov2.xc69 #xc-sum').innerText();
    const exchangeNormalized = exchangePreview.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
    assert.match(exchangeNormalized, /کالای برگشتی:\s*34\b/, 'actual v104 candidate exchange modal must preview the same cumulative incremental refund of 34');
    await page.locator('.ov2.xc69 #xc-x').click();

    const browserResult = await page.evaluate(async () => {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error('Tony8 login did not persist an Auth session');
      if (typeof window.allocatedItemRefund !== 'function') {
        throw new Error('shared cumulative refund allocator is not globally available to return/exchange flows');
      }
      const sample = { qty: 3, sold_quantity: 3, line_total_minor: 100, prior_quantity: 0, prior_refund_minor: 0, unit_refund: 33 };
      const first = window.allocatedItemRefund(sample, 1);
      const second = window.allocatedItemRefund({ ...sample, prior_quantity: 1, prior_refund_minor: first }, 1);
      const reverseFirst = window.allocatedItemRefund({ ...sample, prior_quantity: 0, prior_refund_minor: 0 }, 2);
      const reverseSecond = window.allocatedItemRefund({ ...sample, prior_quantity: 2, prior_refund_minor: reverseFirst }, 1);
      const rpc = await sb.rpc('request_return', {
        p_sale_id: '88000000-0000-0000-0000-000000000001',
        p_reason: 'Tony8 v104 candidate Chromium authenticated return smoke',
        p_items: [{
          sale_item_id: '88000000-0000-0000-0000-000000000002',
          quantity: 1,
          unit_refund_minor: 34,
        }],
      });
      if (rpc.error) throw rpc.error;
      const query = await sb.from('sale_return_items')
        .select('quantity,refund_total_minor')
        .eq('sale_id', '88000000-0000-0000-0000-000000000001');
      if (query.error) throw query.error;
      return {
        userId: session.user.id,
        rows: query.data,
        totalRefund: query.data.reduce((sum, row) => sum + Number(row.refund_total_minor), 0),
        allocation: [first, second, reverseFirst, reverseSecond],
      };
    });

    assert.equal(browserResult.userId, process.env.AUTH_TEST_USER_ID);
    assert.equal(browserResult.rows.length, 2, 'Node and v103 browser requests should both persist');
    assert.equal(browserResult.totalRefund, 67, 'cumulative 100/3 refund should be 33 + 34');
    assert.deepEqual(browserResult.allocation, [33, 34, 67, 33], 'shared allocator should work in both split orders from the browser runtime');
    assert.deepEqual(pageErrors, [], 'browser should not throw uncaught JavaScript exceptions');

    console.log('PASS: v104 candidate based on v104 candidate page loads in Chromium with Persian RTL metadata');
    console.log('PASS: actual Tony8 login form signs in through local GoTrue; app home becomes visible');
    console.log('PASS: v104 candidate Supabase client RPC and RLS SELECT are routed to local PostgREST');
    console.log('PASS: actual v104 candidate return and exchange modals both preview the same incremental cumulative refund');
    console.log('PASS: shared allocator is browser-global and both split orders are 33+67 / 67+33');
    console.log('PASS: cumulative refund allocation is 33 + 34 = 67 across Node and browser requests');
    console.log('PASS: no uncaught browser JavaScript exceptions');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
