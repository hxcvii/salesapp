'use strict';
// v111: میز حراست فقط با کد شخصی وارد می‌شود؛ فهرست اسم و تعویض نفر نباید برگردد.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const mod = fs.readFileSync(path.join(root, 'src/modules/05-security-and-accounting.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'sql/v111-guard-code-only-login.sql'), 'utf8');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name + '\n' + error.stack); process.exitCode = 1; }
}

test('desk entry has no name list or switch-person', () => {
  assert.ok(!mod.includes('اسم خودت را انتخاب کن'));
  assert.ok(!mod.includes('تغییر نفر'));
  assert.ok(!mod.includes('data-gd="pick"'));
  assert.ok(!mod.includes('G.view === "pick"'));
});

test('desk entry does not fetch guard names or verify per-guard pin', () => {
  assert.ok(!mod.includes('gate_list_guards'));
  assert.ok(!mod.includes('gate_verify_pin'));
});

test('desk login resolves identity server-side by code only', () => {
  assert.ok(mod.includes('rpc("gate_login_by_pin", { p_org: G.org, p_pin: p })'));
  assert.ok(mod.includes('کد شخصی ۴ تا ۸ رقمی‌ات را بزن'));
  assert.ok(sql.includes('create or replace function public.gate_login_by_pin(p_org uuid, p_pin text)'));
});

test('server login is device-scoped, lockout-backed, duplicate-safe', () => {
  assert.ok(sql.includes('app_private.gate_device(p_org)'));
  assert.ok(sql.includes('staff_bump(v_k, 5)'));
  assert.ok(sql.includes("'duplicate', true"));
  assert.ok(sql.includes('revoke all on function public.gate_login_by_pin(uuid,text) from public, anon'));
});

console.log(passed + ' guard code-only tests passed');
