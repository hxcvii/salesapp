const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const sourceRoot = process.env.V103_SOURCE_ROOT || 'source';
const sourcePath = path.resolve(sourceRoot, 'src/js/69-cf58.js');
const orgRuntimePath = path.resolve(sourceRoot, 'src/js/29-organization.js');

async function createPage(browser) {
  const html = `
    <style>.hide { display: none !important; }</style>
    <div id="items">
      <div class="item"><input class="i-code"><button class="code-sug hide" type="button"></button></div>
      <div class="item"><input class="i-code"><button class="code-sug hide" type="button"></button></div>
      <div class="item"><input class="i-code"><button class="code-sug hide" type="button"></button></div>
    </div>
  `;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${address.port}/`);
  await page.addScriptTag({ content: `
    let USER = { id: 'browser-test-user' };
    let MY_ORGS = [
      { membership_id: 'membership-a', organization_id: 'org-a', organization_name: 'آراستین', role: 'seller', status: 'approved' },
      { membership_id: 'membership-b', organization_id: 'org-b', organization_name: 'فروشگاه دوم', role: 'seller', status: 'approved' }
    ];
    function store(fn) { try { return fn(); } catch (e) { return null; } }
  ` });
  await page.addScriptTag({ path: orgRuntimePath });
  await page.addScriptTag({ path: sourcePath });
  return {
    page,
    async close() {
      await page.close();
      await new Promise(resolve => server.close(resolve));
    }
  };
}

test('real Chromium: no hard-coded organization seed and no cross-workspace leakage', async () => {
  const browser = await chromium.launch({ headless: true });
  let fixture;
  try {
    fixture = await createPage(browser);
    const { page } = fixture;
    assert.equal(await page.evaluate(() => window.CF58.fmt()), null);

    await page.locator('.i-code').nth(0).fill('100012345');
    await page.locator('.i-code').nth(1).fill('100067890');
    await page.locator('.i-code').nth(2).fill('100098765');
    await page.evaluate(() => window.CF58.learn());
    assert.deepEqual(await page.evaluate(() => window.CF58.fmt()), {
      prefix: '1000',
      tail: 5,
      last: '100098765'
    });

    await page.evaluate(() => localStorage.setItem('sell_to_browser-test-user', 'membership-b'));
    assert.equal(await page.evaluate(() => window.CF58.fmt()), null);

    await page.locator('.i-code').nth(0).fill('200012345');
    await page.locator('.i-code').nth(1).fill('200067890');
    await page.locator('.i-code').nth(2).fill('200098765');
    await page.evaluate(() => window.CF58.learn());
    assert.deepEqual(await page.evaluate(() => window.CF58.fmt()), {
      prefix: '2000',
      tail: 5,
      last: '200098765'
    });

    await page.evaluate(() => localStorage.setItem('sell_to_browser-test-user', 'membership-a'));
    assert.equal((await page.evaluate(() => window.CF58.fmt())).prefix, '1000');

    await page.evaluate(() => localStorage.setItem('sell_to_browser-test-user', 'personal'));
    assert.equal(await page.evaluate(() => window.CF58.fmt()), null);
  } finally {
    if (fixture) await fixture.close();
    await browser.close();
  }
});

test('real Chromium: Persian and Arabic digits normalize and suggestion click fills full code', async () => {
  const browser = await chromium.launch({ headless: true });
  let fixture;
  try {
    fixture = await createPage(browser);
    const { page } = fixture;
    await page.locator('.i-code').nth(0).fill('100012345');
    await page.locator('.i-code').nth(1).fill('100067890');
    await page.locator('.i-code').nth(2).fill('100098765');
    await page.evaluate(() => window.CF58.learn());

    const input = page.locator('.i-code').nth(0);
    const suggestion = page.locator('.code-sug').nth(0);
    await input.fill('۱۲۳۴۵');
    assert.equal(await input.inputValue(), '12345');
    assert.equal(await suggestion.isVisible(), true);
    assert.match(await suggestion.textContent(), /100012345/);
    await suggestion.click();
    assert.equal(await input.inputValue(), '100012345');
    assert.equal(await suggestion.isVisible(), false);

    await input.fill('١٢٣٤٥');
    assert.equal(await input.inputValue(), '12345');
    assert.equal(await suggestion.isVisible(), true);
  } finally {
    if (fixture) await fixture.close();
    await browser.close();
  }
});
