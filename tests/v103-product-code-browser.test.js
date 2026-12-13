const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const sourceRoot = process.env.V103_SOURCE_ROOT || 'source';
const sourcePath = path.resolve(sourceRoot, 'src/js/69-cf58.js');

async function createPage(browser) {
  const html = `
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
  await page.evaluate(() => {
    window.USER = { id: 'browser-test-user' };
    window.MY_ORGS = [
      { membership_id: 'membership-a', organization_id: 'org-a', organization_name: 'آراستین' },
      { membership_id: 'membership-b', organization_id: 'org-b', organization_name: 'فروشگاه دوم' }
    ];
    window.__target = 'membership-a';
    window.pickTarget = () => window.__target;
  });
  await page.addScriptTag({ path: sourcePath });
  return { page, closeServer: () => new Promise(resolve => server.close(resolve)) };
}

test('real Chromium: no hard-coded organization seed and no cross-workspace leakage', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const fixture = await createPage(browser);
    const page = fixture.page;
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

    await page.evaluate(() => { window.__target = 'membership-b'; });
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

    await page.evaluate(() => { window.__target = 'membership-a'; });
    assert.equal((await page.evaluate(() => window.CF58.fmt())).prefix, '1000');

    await page.evaluate(() => { window.__target = 'personal'; });
    assert.equal(await page.evaluate(() => window.CF58.fmt()), null);
    await page.close();
    await fixture.closeServer();
  } finally {
    await browser.close();
  }
});

test('real Chromium: Persian and Arabic digits normalize and suggestion click fills full code', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await createPage(browser);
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
    await page.close();
  } finally {
    await browser.close();
  }
});
