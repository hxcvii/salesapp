
/* ===== v53: مشتری ثابت با شماره (پیگیری + تخفیف وفاداری) ===== */
(function(){
"use strict";
const fan = n => Number(n || 0).toLocaleString("fa-IR");
const LOYAL = 3, LOST_DAYS = 30, DISC = 5;   /* از خرید سوم «ثابت»؛ بعد از ۳۰ روز نیامدن «نیاز به پیگیری»؛ تخفیف پیشنهادی ۵٪ */
const norm = v => digitsEn(v).replace(/^(\+98|0098)/, "0");
window.custPick = function(orgM){
  const ph = norm($("s-cph").value); if (!ph) return null;
  if (!/^09\d{9}$/.test(ph)) { say("شماره‌ی موبایل باید مثل ۰۹۱۲۱۲۳۴۵۶۷ باشد."); throw new Error("bad phone"); }
  $("s-cph").value = ph;
  const mineC = c => orgM ? (c.workspace_type === "organization" && c.membership_id === orgM.membership_id) : c.workspace_type === "personal";
  const ex = (CUSTS || []).find(c => mineC(c) && c.phone === ph);
  if (!$("s-cust").value.trim()) $("s-cust").value = ex ? ex.name : "مشتری " + ph.slice(-4);
  return resolveCustomer(orgM);
};
function stats(){
  const m = {};
  (DATA || []).forEach(s => { const c = s.customer_id && CUST_MAP[s.customer_id]; if (!c) return; const o = m[c.id] || (m[c.id] = { c, n: 0, sum: 0, last: 0, cur: s.currency_code }); o.n++; o.sum += Number(s.amount_minor) || 0; o.last = Math.max(o.last, +new Date(s.sold_at)); });
  return Object.values(m).sort((a, b) => b.n - a.n || b.last - a.last);
}
function renderCust(){
  const box = $("cu-list"); if (!box) return;
  const L = stats(); if (!L.length) return;
  const now = Date.now();
  box.innerHTML = L.slice(0, 30).map(o => {
    const days = Math.floor((now - o.last) / 864e5), loyal = o.n >= LOYAL, lost = days >= LOST_DAYS;
    return '<div class="cu-row"><div><b>' + esc(o.c.name) + '</b> ' + (loyal ? '<span class="cu-tag">ثابت</span>' : "") + '<small>' + fan(o.n) + ' خرید · ' + fmt(o.sum, o.cur) + ' ' + CUR_FA[o.cur] + ' · ' + (days <= 0 ? "امروز" : fan(days) + " روز پیش") + (lost ? " · وقت پیگیری" : "") + '</small></div>' +
      (o.c.phone ? '<a class="cu-call" href="tel:' + esc(o.c.phone) + '">تماس</a>' : "") + '</div>';
  }).join("");
}
function hint(){
  const h = $("cu-hint"), ph = norm($("s-cph").value); if (!h) return;
  if (ph.length < 11) { h.textContent = ""; return; }
  const c = (CUSTS || []).find(x => x.phone === ph); if (!c) { h.textContent = "مشتری تازه؛ با این فروش ثبت می‌شود."; return; }
  if (!$("s-cust").value.trim()) $("s-cust").value = c.name;
  const n = (DATA || []).filter(s => s.customer_id === c.id).length;
  h.textContent = n >= LOYAL - 1 ? "⭐ مشتری ثابت (" + fan(n) + " خرید قبلی)؛ تخفیف وفاداری پیشنهادی " + fan(DISC) + "٪." : fan(n) + " خرید قبلی دارد.";
}
document.addEventListener("input", ev => { if (ev.target && ev.target.id === "s-cph") hint(); });
const _r = window.render; window.render = render = function(){ const x = _r.apply(this, arguments); try { renderCust(); } catch (e) {} return x; };
const _l = loadCustomers; loadCustomers = async function(){ const x = await _l.apply(this, arguments); try { renderCust(); } catch (e) {} return x; };
})();
