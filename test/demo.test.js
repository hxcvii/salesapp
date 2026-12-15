const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('demo/tony8-demo.html', 'utf8');
const scriptStart = html.indexOf('<script>');
const scriptEnd = html.indexOf('</script>', scriptStart);
const inlineScript = scriptStart >= 0 && scriptEnd > scriptStart
  ? html.slice(scriptStart + '<script>'.length, scriptEnd)
  : '';

test('demo contains a self-contained executable script', () => {
  assert.ok(inlineScript.length > 0, 'inline script must exist');
  assert.doesNotThrow(() => new vm.Script(inlineScript), 'inline JavaScript must parse');
});

test('demo supports manager and seller role switching', () => {
  assert.ok(html.includes('function setRole(next)'));
  assert.ok(html.includes('مدیر'));
  assert.ok(html.includes('فروشنده'));
});

test('demo is clearly marked as mock data and not a production feature', () => {
  assert.ok(html.includes('دموی تعاملی'));
  assert.ok(html.includes('داده نمایشی'));
  assert.ok(html.includes('پیش‌نمایش مفهومی'));
});

test('demo does not call backend or external network APIs', () => {
  assert.ok(!html.includes('fetch('));
  assert.ok(!html.includes('XMLHttpRequest'));
  assert.ok(!html.includes('WebSocket'));
  assert.ok(!html.includes('supabase.co'));
  assert.ok(!html.includes('service_role'));
});
