/* ===== ریال و تومان ===== */
/* همه‌ی حساب‌ها و حسابرسی‌ها به ریال ذخیره می‌شوند؛ کاربر فقط واحد «نوشتن» مبلغ را انتخاب می‌کند. */
/* v54: واحد سوم «هزار تومان» (KT): نوشتن ۱٬۴۵۰ یعنی ۱٬۴۵۰٬۰۰۰ تومان = ۱۴٬۵۰۰٬۰۰۰ ریال */
function unitFactor(u){ return u === "KT" ? 10000 : u === "IRT" ? 10 : 1; }
function unitName(u){ return u === "KT" ? "هزار تومان" : u === "IRT" ? "تومان" : "ریال"; }
function unitF(){ return unitFactor(UNIT); }
function toMinor(v){ return Math.round(v * unitF()); }
function rial(minor, code){
  if (!code || code === "IRR") return Number(minor);
  if (code === "IRT") return Number(minor) * 10;
  return null; // ارز قدیمی (دلار/یورو)
}
function money(minor, code){
  const r = rial(minor, code);
  return r === null ? fmt(Number(minor), code) + " " + (CUR_FA[code] || code) + " (ارز قدیمی)" : fmt(r, "IRR") + " ریال";
}
function mergeSum(rows){
  const out = [], idx = {};
  (rows || []).forEach(x => {
    const r = rial(x.total_minor, x.currency_code);
    if (r === null) { out.push(x); return; }
    const { total_minor, sales_count, currency_code, ...rest } = x;
    const k = JSON.stringify(rest);
    if (idx[k] === undefined) { idx[k] = out.length; out.push({ ...rest, total_minor: 0, sales_count: 0, currency_code: "IRR" }); }
    const o = out[idx[k]];
    o.total_minor += r; o.sales_count = Number(o.sales_count || 0) + Number(sales_count || 0);
  });
  return out;
}
/* v44: جداکننده‌ی هزارگان هنگام تایپ مبلغ (۵۶۹۸۰۰۰ ← 5,698,000) */
function groupNum(v){
  return String(Math.round(Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
function gv(v){ return v > 0 ? (Number.isInteger(v) ? groupNum(v) : String(v)) : ""; }
function fmtAmountInput(el){
  const raw = el.value, caret = el.selectionStart == null ? raw.length : el.selectionStart;
  let clean = "", before = 0;
  for (let i = 0; i < raw.length; i++) {
    let ch = raw[i];
    const a = "۰۱۲۳۴۵۶۷۸۹".indexOf(ch), b = "٠١٢٣٤٥٦٧٨٩".indexOf(ch);
    if (a > -1) ch = String(a); else if (b > -1) ch = String(b);
    if (!/\d/.test(ch)) continue;   /* کاما، نقطه، فاصله و حرف نادیده گرفته می‌شود */
    clean += ch;
    if (i < caret) before++;
  }
  clean = clean.replace(/^0+(?=\d)/, "");
  const out = clean === "" ? "" : groupNum(clean);
  if (out === raw) return;
  el.value = out;
  let n = 0, pos = 0;
  while (pos < out.length && n < before) { if (/\d/.test(out[pos])) n++; pos++; }
  try { el.setSelectionRange(pos, pos); } catch (e) {}
}
function eq(){
  const v = num($("s-amount").value), el = $("s-eq");
  el.textContent = (UNIT !== "IRR" && v > 0) ? "معادل " + (UNIT === "KT" ? fmt(toMinor(v) / 10, "IRR") + " تومان = " : "") + fmt(toMinor(v), "IRR") + " ریال" : "";
}
function unitLabel(){ const t = "(" + unitName(UNIT) + ")"; const e = $("s-amt-u"); if (e) e.textContent = t; document.querySelectorAll(".i-u").forEach(x => x.textContent = t); }
function setUnit(u, persist){
  UNIT = u === "KT" ? "KT" : u === "IRT" ? "IRT" : "IRR";
  $("s-unit").value = UNIT; $("tg-unit").value = UNIT;
  if (persist) store(() => localStorage.setItem("unit_pref", UNIT));
  fmtAmountInput($("s-amount")); unitLabel(); recalc(); eq();
}

