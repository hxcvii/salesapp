'use strict';
// v112: بازطراحی فرم ثبت فروش و تنظیمات — واحد نوشتن، ترجمه‌ی زنده، هشدار مبلغ غیرعادی.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const mod = fs.readFileSync(path.join(root, 'src/modules/33-sale-form-settings-v112.html'), 'utf8');
const core = fs.readFileSync(path.join(root, 'src/modules/03-core-application-runtime.html'), 'utf8');

// توابع خالص را از خود ماژول اجرا می‌کنیم، نه کپی‌شان را
const pure = mod.match(/\/\*SF112-PURE\*\/([\s\S]*?)\/\*\/SF112-PURE\*\//)[1];
const SF = vm.runInNewContext(pure + '; ({ sfUnitFactor, sfUnitName, sfToRial, sfFromRial, sfTranslate, sfUnitExample, sfUnusualItem, sfIsStaffEmail, sfCanImportExcel, sfMoreBadge })');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name + '\n' + error.stack); process.exitCode = 1; }
}

test('هزار تومان: نوشتن ۱۵۴۰ یعنی ۱٬۵۴۰٬۰۰۰ تومان = ۱۵٬۴۰۰٬۰۰۰ ریال', () => {
  assert.equal(SF.sfToRial(1540, 'KT'), 15400000);
  assert.equal(SF.sfToRial(1540, 'KT') / 10, 1540000);
});

test('تومان و ریال با همان ضرایب هسته‌ی برنامه', () => {
  assert.equal(SF.sfToRial(1540000, 'IRT'), 15400000);
  assert.equal(SF.sfToRial(15400000, 'IRR'), 15400000);
  // ضریب‌ها با unitFactor هسته یکی است تا مبلغ ذخیره‌شده عوض نشود
  assert.ok(core.includes('u === "KT" ? 10000 : u === "IRT" ? 10 : 1'));
  assert.equal(SF.sfUnitFactor('KT'), 10000);
  assert.equal(SF.sfUnitFactor('IRT'), 10);
  assert.equal(SF.sfUnitFactor('IRR'), 1);
});

test('تعویض واحد مبلغ ریالی را نگه می‌دارد و فقط نمایش عوض می‌شود', () => {
  const rial = SF.sfToRial(1540, 'KT');
  assert.equal(SF.sfFromRial(rial, 'IRT'), 1540000);
  assert.equal(SF.sfFromRial(rial, 'IRR'), 15400000);
  assert.equal(SF.sfFromRial(rial, 'KT'), 1540);
});

test('ترجمه‌ی زنده زیر کادر قیمت برای هر سه واحد', () => {
  assert.ok(SF.sfTranslate(1540, 'KT').includes('۱٬۵۴۰٬۰۰۰ تومان'));
  assert.ok(SF.sfTranslate(1540, 'KT').includes('۱۵٬۴۰۰٬۰۰۰ ریال'));
  assert.ok(SF.sfTranslate(1540000, 'IRT').includes('۱۵٬۴۰۰٬۰۰۰ ریال'));
  assert.ok(SF.sfTranslate(15400000, 'IRR').includes('۱٬۵۴۰٬۰۰۰ تومان'));
  assert.equal(SF.sfTranslate(0, 'KT'), '');
});

test('مثال زنده‌ی تنظیمات برای هر واحد', () => {
  assert.ok(SF.sfUnitExample('KT').includes('۱٬۵۴۰ یعنی ۱٬۵۴۰٬۰۰۰ تومان'));
  assert.ok(SF.sfUnitExample('IRT').includes('۱٬۵۴۰٬۰۰۰'));
  assert.ok(SF.sfUnitExample('IRR').includes('۱۵٬۴۰۰٬۰۰۰ یعنی ۱٬۵۴۰٬۰۰۰ تومان'));
});

test('هشدار مبلغ غیرعادی: کمتر از هزار تومان یا بیشتر از صد میلیون تومان', () => {
  assert.equal(SF.sfUnusualItem(9990), true);        // ۹۹۹ تومان
  assert.equal(SF.sfUnusualItem(10000), false);      // دقیقاً ۱٬۰۰۰ تومان
  assert.equal(SF.sfUnusualItem(15400000), false);   // فروش عادی ۱٫۵۴ میلیون تومان
  assert.equal(SF.sfUnusualItem(1000000000), false); // دقیقاً ۱۰۰ میلیون تومان
  assert.equal(SF.sfUnusualItem(1000000010), true);  // بیشتر از ۱۰۰ میلیون تومان
  assert.equal(SF.sfUnusualItem(0), false);          // قلم هدیه هشدار نمی‌گیرد
});

test('ایمیل داخلی پرسنل شناخته و پنهان می‌شود، ایمیل واقعی نه', () => {
  assert.equal(SF.sfIsStaffEmail('staff-abc@staff.invalid'), true);
  assert.equal(SF.sfIsStaffEmail('  staff-abc@STAFF.INVALID '), true);
  assert.equal(SF.sfIsStaffEmail('zahra@example.com'), false);
  assert.equal(SF.sfIsStaffEmail(''), false);
  assert.equal(SF.sfIsStaffEmail(null), false);
});

test('وارد کردن محصولات از اکسل فقط برای مدیر سازمان', () => {
  assert.equal(SF.sfCanImportExcel(['organization_admin']), true);
  assert.equal(SF.sfCanImportExcel(['seller']), false);
  assert.equal(SF.sfCanImportExcel(['accountant', 'seller']), false);
  assert.equal(SF.sfCanImportExcel([]), false);
});

test('فرم: چیپ بخش، نوار چسبان و جزئیات بیشتر هست؛ تعویض واحد در فرم نیست', () => {
  for (const s of ['sf112-sec', 'sf112-bar', 'sf112-more',
                   'جزئیات بیشتر', 'sf112-eq', 'sf112-err', 'guardSave']) {
    assert.ok(mod.includes(s), s);
  }
  // واحد پول یک بار در تنظیمات تنظیم می‌شود؛ فروشنده برای هر فاکتور عوضش نمی‌کند
  for (const s of ['sf112-unit', 'sf112-units', 'sf112-unit-name']) {
    assert.ok(!mod.includes(s), 'نباید در فرم باشد: ' + s);
  }
  // ولی واحد انتخاب‌شده کنار قیمت خواندنی دیده می‌شود و ترجمه‌ی زنده می‌ماند
  assert.ok(mod.includes('unitLabel'));
  assert.ok(core.includes('قیمت واحد <span class="i-u">'));
  // دکمه‌ی ثبت همان دکمه‌ی برنامه است که به نوار چسبان منتقل می‌شود
  assert.ok(mod.includes('bar.appendChild(save)'));
});

test('تنظیمات: گروه‌ها و انتخاب واحد سه‌دکمه‌ای در ماژول هست', () => {
  for (const s of ['حساب من', 'ثبت فروش', 'نمایش و ظاهر', 'sf112-seg', 'sf112-ex']) {
    assert.ok(mod.includes(s), s);
  }
  // تنها جای تعویض واحد همین سه دکمه‌ی تنظیمات است
  assert.ok(mod.includes("seg.addEventListener"));
  const shell = fs.readFileSync(path.join(root, 'src/modules/02-app-shell-markup.html'), 'utf8');
  assert.ok(shell.includes('یک بار اینجا انتخاب کن'));
  assert.ok(!shell.includes('در فرم ثبت فروش هم می‌توانی عوضش کنی'));
});

test('جزئیات بیشتر: یک کشوی واحد با دکمه واقعی، بدون کشوی تو در تو', () => {
  // دکمه‌ی واقعی با وضعیت باز/بسته برای دسترس‌پذیری، نه details تو در تو
  for (const s of ['sf112-more-btn', 'aria-expanded', 'sf112-more-panel', 'setMore', 'paintMore']) {
    assert.ok(mod.includes(s), s);
  }
  assert.ok(!mod.includes('document.createElement("details")'), 'کشوی details تازه ساخته نمی‌شود');
  // کشوهای قدیمی توضیحات/مشتری حذف و ورودی‌ها با همان شناسه منتقل می‌شوند
  assert.ok(mod.includes('oldDs.remove()') && mod.includes('oldCu.remove()'));
  for (const s of ['"s-desc"', '"s-cph"', '"s-cust"', '"cust-dl"', '"cu-hint"']) {
    assert.ok(mod.includes(s), s);
  }
  // توضیحات چندخطی شد و مشتری چیپ انتخاب‌شده با حذف دارد
  assert.ok(mod.includes('createElement("textarea")'));
  assert.ok(mod.includes('sf112-cust-clear'));
  assert.ok(mod.includes('sf112-cust-chips'));
  // منطق ثبت فروش همان ورودی‌ها را می‌خواند؛ چیزی از داده عوض نشده
  assert.ok(core.includes('$("s-desc").value.trim()'));
  assert.ok(core.includes('custPick(orgM)'));
});

test('نشان جزئیات بیشتر وقتی بسته است چه چیزی پر شده را می‌گوید', () => {
  assert.equal(SF.sfMoreBadge('', '', ''), '');
  assert.equal(SF.sfMoreBadge('برای عید', '', ''), 'توضیحات ✓');
  assert.equal(SF.sfMoreBadge('', '09121234567', ''), 'مشتری ✓');
  assert.equal(SF.sfMoreBadge('یادداشت', '', 'زهرا'), 'توضیحات ✓ · مشتری ✓');
  assert.equal(SF.sfMoreBadge('  ', ' ', null), '');
});

test('نوار جمع کل روی ناوبری پایین نمی‌افتد و فرم فضای اسکرول کافی دارد', () => {
  // ناوبری: bottom 22 + ارتفاع 84 = لبه‌ی بالا 106؛ نوار جمع روی 118 با فاصله‌ی روشن
  assert.ok(mod.includes('bottom:calc(118px + env(safe-area-inset-bottom))'));
  assert.ok(!mod.includes('bottom:calc(96px'));
  assert.ok(mod.includes('#p-add .panel{padding-bottom:216px}'));
  assert.ok(mod.includes('scroll-margin-bottom:216px'));
});

test('عدد تعداد پهن و خواناست، دکمه‌های + و − هم‌اندازه', () => {
  assert.ok(mod.includes('#p-add .item .i-qty{flex:1;min-width:52px'));
  assert.ok(mod.includes('font-size:1.3rem;font-weight:800'));
  assert.ok(mod.includes('#p-add .item .qty-w button{flex:none;width:42px'));
});

console.log(passed + ' sale-form-settings tests passed');
