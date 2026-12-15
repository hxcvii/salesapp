const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('demo/tony8-demo.html', 'utf8');
const scriptMatch = html.match(/<script>([\\s\\S]*?)<\\/script>/);

test('demo contains a self-contained executable script', () => {
  assert.ok(scriptMatch, 'inline script must exist');
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), 'inline JavaScript must parse');
});

test('demo supports manager and seller role switching', () => {
  assert.match(html, /function setRole\\(next\\)/);
  assert.match(html, /مدیر/);
  assert.match(html, /فروشنده/);
});

test('demo is clearly marked as mock data and not a production feature', () => {
  assert.match(html, /دموی تعاملی/);
  assert.match(html, /داده‌های ساختگی|داده نمایشی/);
  assert.match(html, /پیش‌نمایش مفهومی/);
});

test('demo does not call backend or external network APIs', () => {
  assert.doesNotMatch(html, /fetch\\s*\\(|XMLHttpRequest|WebSocket|supabase\\.co|service_role/i);
});
