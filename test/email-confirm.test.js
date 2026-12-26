'use strict';
// v114: ارسال مجدد ایمیل تأیید + پیام لینک منقضی + برگشت به همین اپ
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const markup = fs.readFileSync(path.join(root, 'src/modules/02-app-shell-markup.html'), 'utf8');
const core = fs.readFileSync(path.join(root, 'src/modules/03-core-application-runtime.html'), 'utf8');
let passed = 0;
function test(name, fn){ try{ fn(); passed++; console.log('PASS '+name);}catch(e){ console.error('FAIL '+name+'\n'+e.stack); process.exitCode=1; } }

const fnSrc = core.match(/function parseAuthCallback\(search, hash\)\{[\s\S]*?\n\}/)[0];
const { parseAuthCallback } = vm.runInNewContext(fnSrc + '; ({ parseAuthCallback })', { URLSearchParams });

test('expired confirmation link error params parsed from hash', () => {
  const r = parseAuthCallback('', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
  assert.equal(r.error, 'access_denied'); assert.equal(r.errorCode, 'otp_expired');
});
test('successful signup confirmation type parsed', () => {
  assert.equal(parseAuthCallback('', '#access_token=x&type=signup').type, 'signup');
  assert.equal(parseAuthCallback('?error=access_denied', '').error, 'access_denied');
  assert.equal(parseAuthCallback('', '').error, '');
});
test('resend button exists and calls supabase resend signup to current origin', () => {
  assert.ok(markup.includes('id="resend-confirm"'));
  assert.ok(markup.includes('ارسال مجدد ایمیل تأیید'));
  assert.ok(core.includes('sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: location.origin } })'));
});
test('signup confirmation returns to current origin (prod and preview)', () => {
  assert.ok(core.includes('emailRedirectTo: location.origin } });'));
});
test('unconfirmed login and signup-without-session reveal resend button', () => {
  assert.ok(core.includes('includes("not confirmed")) showResendConfirm()'));
  assert.ok(core.includes('فقط لینک آخرین ایمیل معتبر است'));
});
test('expired link shows clear Persian message and resend path', () => {
  assert.ok(core.includes('لینک تأیید ایمیل منقضی یا قبلاً استفاده شده است'));
  assert.ok(core.includes('ایمیل شما تأیید شد. خوش آمدید!'));
});
console.log(passed + ' email-confirm tests passed');
