'use strict';
// v113: دکمه «امکانات پیشرفته» فقط جایی دیده می‌شود که واقعاً چیزی باز می‌کند.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const mod = fs.readFileSync(path.join(root, 'src/modules/34-advanced-button-v113.html'), 'utf8');
const hub = fs.readFileSync(path.join(root, 'src/modules/28-org-hubs.html'), 'utf8');

// تابع تصمیم و نقشه ابزارها را از خود ماژول اجرا می‌کنیم
const src = mod.match(/const ADV_ITEMS = \{[\s\S]*?\n\};/)[0] + '\n' +
  mod.match(/function advVisible\(group, hasItems\)\{[\s\S]*?\n\}/)[0];
const { advVisible, ADV_ITEMS } = vm.runInNewContext(src + '; ({ advVisible, ADV_ITEMS })');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name + '\n' + error.stack); process.exitCode = 1; }
}

test('org hub home: no advanced button (nothing behind it there)', () => {
  assert.equal(advVisible('', true), false);
  assert.equal(advVisible(null, true), false);
  // علت ریشه‌ای: در منوی اصلی کارت‌های سازمان پنهان‌اند
  assert.ok(hub.includes('html.h28-adm:not([data-h28g]) #p-org .org-card'));
  assert.ok(mod.includes('html.h28-adm:not([data-h28g]) #gd104{display:none!important}'));
});

test('each group page keeps the button when its advanced tools exist', () => {
  for (const g of ['sales', 'team', 'money', 'guard']) {
    assert.equal(advVisible(g, true), true, g);
    assert.ok(ADV_ITEMS[g].length >= 1, g);
  }
});

test('group without advanced tools in DOM: button hidden, no dead button', () => {
  for (const g of ['sales', 'team', 'money', 'guard']) {
    assert.equal(advVisible(g, false), false, g);
  }
  assert.equal(advVisible('unknown', true), false);
});

test('advanced items map matches the adv104 hide rules', () => {
  const all = Object.values(ADV_ITEMS).flat().join(' ');
  for (const pre of ['lv-', 'au-', 'dv-', 'ft-', 'pl-', 'ac-']) {
    assert.ok(all.includes('data-key^="' + pre + '"'), pre);
  }
  assert.ok(all.includes('#g63-card')); // هشدارهای حراست
});

test('opening advanced scrolls the first revealed tool into view', () => {
  assert.ok(mod.includes('scrollIntoView'));
  assert.ok(mod.includes("[data-gd104='adv']"));
});

console.log(passed + ' advanced-button tests passed');
