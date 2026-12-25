'use strict';
// v112: هر نقش فقط ابزار خودش را می‌بیند؛ مدیر اصلاً ثبت فروش ندارد.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const mod = fs.readFileSync(path.join(root, 'src/modules/32-role-tools-v112.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'sql/v112-role-sale-guard.sql'), 'utf8');
const nav14 = fs.readFileSync(path.join(root, 'src/modules/14-v80-v81-navigation-and-calendar.html'), 'utf8');

// تابع خالص ماتریس را از خود ماژول اجرا می‌کنیم، نه کپی‌اش را
const fnSrc = mod.match(/function roleTools\(roles\)\{[\s\S]*?\n\}/)[0];
const roleTools = vm.runInNewContext(fnSrc + '; roleTools');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name + '\n' + error.stack); process.exitCode = 1; }
}

test('seller keeps sale registration and personal sales', () => {
  const t = roleTools(['seller']);
  assert.equal(t.canSell, true); assert.equal(t.personalSales, true); assert.equal(t.tasks, true);
});

test('manager has NO sale registration at all', () => {
  const t = roleTools(['organization_admin']);
  assert.equal(t.canSell, false); assert.equal(t.personalSales, false); assert.equal(t.tasks, true);
});

test('supervisor and accountant have no sale registration', () => {
  for (const r of ['branch_manager', 'area_manager', 'accountant']) {
    const t = roleTools([r]);
    assert.equal(t.canSell, false, r); assert.equal(t.personalSales, false, r);
  }
});

test('dual role: seller membership grants sale registration', () => {
  assert.equal(roleTools(['organization_admin', 'seller']).canSell, true);
  assert.equal(roleTools(['accountant', 'seller']).canSell, true);
});

test('no organization yet: personal workspace keeps sale registration', () => {
  assert.equal(roleTools([]).canSell, true);
});

test('client hides every sale entry point for non-sellers', () => {
  for (const sel of ['html.r112-nosale #n-add', 'html.r112-nosale #n-list',
                     'button[onclick*="n-add"]', 'html.r112-nosale #p-home .pb']) {
    assert.ok(mod.includes(sel), sel);
  }
});

test('needed tools are unhidden per role', () => {
  for (const sel of ['r112-seller.ui-simple #p-org [data-key^="rk-"]',
                     'r112-acct.ui-simple #p-org [data-key^="bnw-"]',
                     'r112-sup.ui-simple #p-org [data-key^="gt-"]',
                     'r112-sup:not(.h28-adm) #g63-card']) {
    assert.ok(mod.includes(sel), sel);
  }
  assert.ok(nav14.includes('SUP_HIDE_OK'));
});

test('server enforces seller-only sale creation with Persian error', () => {
  assert.ok(sql.includes('create trigger sales_seller_only'));
  assert.ok(sql.includes("m.role = 'seller'"));
  assert.ok(sql.includes('ثبت فروش فقط برای مشاور فروش است'));
  assert.ok(sql.includes("new.workspace_type = 'personal'"));
  assert.ok(!/before update/i.test(sql)); // ویرایش/مرجوعی موجود دست نمی‌خورد
});

console.log(passed + ' role-tools tests passed');
