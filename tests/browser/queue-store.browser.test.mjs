import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, firefox } from 'playwright';

const root = process.cwd();
const mime = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript' };
const browsers = {};
let server, baseUrl;

test.before(async () => {
  server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browsers.chromium = await chromium.launch({ headless: true });
  browsers.firefox = await firefox.launch({ headless: true });
});

test.after(async () => {
  await Promise.all(Object.values(browsers).map(browser => browser.close()));
  if (server) await new Promise(resolve => server.close(resolve));
});

async function verifyQueueInBrowser(browser) {
  const context = await browser.newContext();
  try {
    const a = await context.newPage();
    const b = await context.newPage();
    await Promise.all([
      a.goto(baseUrl + '/tests/browser/queue-store-browser.html'),
      b.goto(baseUrl + '/tests/browser/queue-store-browser.html')
    ]);
    await Promise.all([a.evaluate(() => window.openQueue()), b.evaluate(() => window.openQueue())]);
    await a.evaluate(async () => {
      const row = {
        operationId: 'browser-op-1', saleId: 'sale-1', operation: 'create',
        ownerUserId: 'user-1', payloadVersion: 1, payloadHash: 'hash-browser-1',
        payload: { amount: 250 }, createdAt: new Date().toISOString(),
        attemptCount: 0, state: 'pending'
      };
      await window.queue.persistOperation(window.db, row);
    });
    const [claimA, claimB] = await Promise.all([
      a.evaluate(() => window.queue.claimNextOperation(window.db, 'user-1', { now: Date.now(), leaseMs: 1, leaseId: 'browser-tab-a' })),
      b.evaluate(() => window.queue.claimNextOperation(window.db, 'user-1', { now: Date.now(), leaseMs: 1, leaseId: 'browser-tab-b' }))
    ]);
    assert.equal([claimA, claimB].filter(Boolean).length, 1, 'only one real browser tab may claim the operation');
    assert.equal(await b.evaluate(() => window.queue.claimNextOperation(window.db, 'user-2', { leaseId: 'wrong-owner' })), null);
    await a.close();
    await b.close();

    const recovered = await context.newPage();
    await recovered.goto(baseUrl + '/tests/browser/queue-store-browser.html');
    await recovered.evaluate(() => window.openQueue());
    const persisted = await recovered.evaluate(() => window.readOperation('browser-op-1'));
    assert.equal(persisted.state, 'sending', 'operation must survive closing the tab');
    await new Promise(resolve => setTimeout(resolve, 5));
    const quarantined = await recovered.evaluate(() => window.queue.quarantineExpiredClaims(window.db, Date.now()));
    assert.equal(quarantined.length, 1);
    assert.equal(quarantined[0].state, 'needs_review');
    assert.equal(await recovered.evaluate(() => window.queue.claimNextOperation(window.db, 'user-1', { leaseId: 'must-not-retry' })), null);
    await recovered.evaluate(() => window.db.close());
  } finally {
    await context.close();
  }
}

for (const name of ['chromium', 'firefox']) {
  test(`real ${name}: concurrent tabs, owner isolation, persistence, and expired-claim quarantine`, async () => {
    await verifyQueueInBrowser(browsers[name]);
  });
}
