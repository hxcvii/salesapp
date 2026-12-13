const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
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
    assert.match(source, /const APP_VER = 103\\s*;/, 'served document must be the active v103 build');
    assert.deepEqual(pageErrors, [], 'browser should not throw uncaught JavaScript exceptions');

    console.log('PASS: active v103 frontend loads in Chromium with Persian RTL document metadata');
    console.log('PASS: authentication surface is present; live Supabase requests were blocked');
    console.log('PASS: no uncaught browser JavaScript exceptions during initial load');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
