const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const html = readFileSync(path.join(__dirname, '../../public/index.html'), 'utf8');

test('active public frontend is v103', () => {
  assert.match(html, /const APP_VER = 103\s*;/);
});

test('return creation uses the request_return RPC', () => {
  assert.match(html, /\.rpc\(\s*["']request_return["']/);
});

test('return status is read after the RPC instead of client-side insert', () => {
  assert.match(html, /from\(\s*["']sale_returns["']\s*\)\.select\(\s*["']status["']/);
  assert.doesNotMatch(html, /from\(\s*["']sale_returns["']\s*\)\.insert\s*\(/);
  assert.doesNotMatch(html, /from\(\s*["']sale_return_items["']\s*\)\.insert\s*\(/);
});

test('exchange and review actions use their protected RPCs', () => {
  assert.match(html, /\.rpc\(\s*["']exchange_sale["']/);
  assert.match(html, /\.rpc\(\s*["']review_return["']/);
});

test('seller and manager edit actions use the expected RPC names', () => {
  assert.match(html, /edit_org_sale_v2/);
  assert.match(html, /edit_org_sale_manager_v2/);
  assert.match(html, /p_items:\s*items\.map/);
});
