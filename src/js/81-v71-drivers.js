/* ===== v71: دفتر راننده‌ها — ورود گروه راننده، فاکتور، خروج، پورسانت و ورودی، تسویه ===== */
/* حراست: فقط انتخاب راننده + ورود/فاکتور/خروج (overlay #drv-ov روی میز حراست). مدیر/حسابدار: بخش «راننده‌ها» در صفحه‌ی سازمان.
   سرور: sql/v71-drivers.sql — تا drv_settings_get در دیتابیس نباشد، هیچ‌چیز نشان داده نمی‌شود. */
(function(){
"use strict";
const fa = v => Number(v || 0).toLocaleString("fa-IR");
const E = s => esc(s);
const dg = v => String(v == null ? "" : v).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g, ".").replace(/[,٬،\s]/g, "");
const tm = v => fa(Math.round((+v || 0) / 10)) + " تومان";
const mil = v => { const t = Math.round((+v || 0) / 10); return t >= 1e6 ? fa(Math.round(t / 1e5) / 10) + " میلیون" : fa(t); };
const pc = (a, b) => b ? Math.round(a * 100 / b) : 0;
const VEH = { sedan: "سواری", van: "ون", bus: "اتوبوس" }, DOOR = { parking: "درب پارکینگ", main: "درب اصلی" };
const REASON = { size: "سایز نبود", price: "گران بود", notfound: "پیدا نکرد", looking: "فقط دیدن", other: "سایر" };
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const MSGS = [
  [/Driver inside/, "این راننده هنوز داخل است. اول خروج گروه قبلی را ثبت کن."], [/Visit not open|Visit not found/, "این گروه دیگر باز نیست."],
  [/Duplicate invoice/, "این شماره‌ی فاکتور قبلاً ثبت شده است."], [/Invoice number required/, "شماره‌ی فاکتور را بنویس."],
  [/Invalid invoice amount/, "مبلغ فاکتور درست نیست."], [/Invalid invoice/, "شماره‌ی فاکتور فقط عدد و حداکثر ۹ رقم است."],
  [/Invalid items/, "تعداد اقلام درست نیست."], [/Cannot void/, "حذف فاکتور فقط تا ۱۵ دقیقه و تا قبل از خروج ممکن است."],
  [/Code used/, "این کد برای راننده‌ی دیگری استفاده شده."], [/Mobile required/, "برای راننده‌ی جدید موبایل لازم است."],
  [/Invalid name/, "نام باید حداقل ۳ حرف باشد."], [/Invalid code/, "کد راننده فقط عدد است (حداکثر ۹ رقم)."],
  [/Driver not found/, "راننده پیدا نشد."], [/Invalid buyers/, "تعداد خریدار بیشتر از نفرات است."],
  [/Not authorized/, "برای این کار دسترسی ندارید."], [/Invalid period/, "بازه درست نیست."],
  [/Subscription required/, "اشتراک سازمان تمام شده است. به مدیر بگو تمدید کند. (ثبت خروج هنوز ممکن است.)"]
];
const ERR = e => { const s = String((e && e.message) || e || ""); for (const m of MSGS) if (m[0].test(s)) return m[1]; return "انجام نشد؛ اینترنت را چک کن و دوباره امتحان کن."; };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); }));
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const tmf = t => new Date(t).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
const jd = t => { try { return repJ(new Date(t)) + " " + tmf(t); } catch (e) { return ""; } };
const mins = t => Math.max(0, Math.round((Date.now() - new Date(t)) / 6e4));
const svg = (d, s) => '<svg width="' + (s || 20) + '" height="' + (s || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const IC = {
  car: svg('<path d="M5 17h14M6 17l1.5-6h9L18 17M4 17v-3a2 2 0 012-2M20 17v-3a2 2 0 00-2-2"/><circle cx="8" cy="18" r="1.6"/><circle cx="16" cy="18" r="1.6"/>', 24),
  chev: svg('<path d="M15 18l-6-6 6-6"/>', 18), back: svg('<path d="M9 6l6 6-6 6"/>', 18)
};

/* =====================  میز حراست  ===================== */
const D = { ok: null, org: null, t: 0, cfg: {}, inside: [], recent: [], sheet: null, busy: false, timer: 0 };
const G = () => window.GDX && GDX.G();
const toast = t => { try { GDX.toast(t); } catch (e) {} };

async function probe(org){
  if (D.org === org && D.ok !== null && Date.now() - D.t < 60000) return;
  D.org = org; D.t = Date.now();
  try { D.cfg = (await rpc("drv_settings_get", { p_org: org })) || {}; D.ok = true; } catch (e) { D.ok = false; return; }
  try { await desk(); } catch (e) {}
}
async function desk(){
  const r = await rpc("drv_desk", { p_org: D.org }); D.inside = r.inside || []; D.recent = r.recent || [];
  if (ov()) paint();
}
const ov = () => document.getElementById("drv-ov");
function card(){
  const n = D.inside.length;
  return '<button type="button" class="drv-card" data-gd="drv"><i class="drv-cic">' + IC.car + '</i><span><b>گروه راننده</b><small>' + (D.cfg.locked ? 'اشتراک تمام شده؛ فقط ثبت خروج ممکن است' : n ? fa(n) + ' گروه الان داخل است' : 'ورود، فاکتور و خروج گروه راننده') + '</small></span>' + IC.chev + '</button>';
}
function open(){
  if (!G()) return;
  let o = ov(); if (!o) { o = document.createElement("div"); o.id = "drv-ov"; o.className = "hz-ov"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); document.body.appendChild(o); }
  D.sheet = null; paint(); desk().catch(() => {});
  clearInterval(D.timer); D.timer = setInterval(() => { if (ov() && !D.sheet && !document.hidden) desk().catch(() => {}); }, 30000);
}
function close(){ clearInterval(D.timer); const o = ov(); if (o) o.remove(); D.sheet = null; try { GDX.G(); } catch (e) {} }

function groupCard(g){
  const sum = g.invoices.reduce((a, x) => a + (+x.amount || 0), 0);
  const inv = g.invoices.map(x => '<div class="drv-inv"><span>' + (x.no ? '<small>شماره ' + fa(x.no) + '،</small> ' : "") + tm(x.amount) + '</span><span><small>' + fa(x.items) + ' قلم</small><button type="button" class="drv-x" data-drv="void" data-id="' + E(x.id) + '" aria-label="حذف فاکتور">×</button></span></div>').join("");
  return '<div class="drv-g"><div class="drv-r"><b>' + E(g.name) + '</b><small>' + fa(mins(g.in_at)) + ' دقیقه پیش</small></div>' +
    '<div class="drv-chips"><span>' + (VEH[g.vehicle] || "") + '</span><span>' + (DOOR[g.door] || "") + '</span><span>' + fa(g.pax) + ' نفر</span>' + (g.plate ? '<span>' + E(g.plate) + '</span>' : "") + '</div>' +
    (inv ? '<div class="drv-invs">' + inv + '</div><div class="drv-sum">جمع ' + fa(g.invoices.length) + ' فاکتور: <b>' + tm(sum) + '</b></div>' : '<div class="drv-sum">هنوز فاکتوری ثبت نشده.</div>') +
    '<div class="drv-btns"><button type="button" class="drv-b" data-drv="inv" data-id="' + E(g.id) + '">ثبت فاکتور</button><button type="button" class="drv-b out" data-drv="exit" data-id="' + E(g.id) + '">خروج گروه</button></div></div>';
}
function paint(){
  const o = ov(); if (!o) return;
  const pax = D.inside.reduce((a, g) => a + g.pax, 0);
  const rec = D.recent.map(r => '<div class="drv-rec"><span>' + E(r.name) + '<small>' + (VEH[r.vehicle] || "") + '، ' + fa(r.pax) + ' نفر، ' + fa(r.buyers || 0) + ' خریدار</small></span><span><b>' + (r.amount > 0 ? mil(r.amount) : "—") + '</b><small>' + tmf(r.out_at) + '</small></span></div>').join("");
  o.innerHTML = '<div class="hz-wrap drv-wrap"><div class="drv-top"><button type="button" class="hz-exit" data-drv="back">' + IC.back + '<span>میز حراست</span></button><b>گروه راننده</b></div>' +
    '<div class="drv-hero"><small>گروه‌های داخل فروشگاه</small><b>' + fa(D.inside.length) + '</b><span>' + fa(pax) + ' نفر</span></div>' +
    '<button type="button" class="hz-ok drv-big" data-drv="enter">ورود گروه راننده</button>' +
    (D.inside.length ? D.inside.map(groupCard).join("") : '<div class="drv-empty">الان گروهی داخل نیست.</div>') +
    (rec ? '<div class="drv-recs"><b>آخرین خروج‌ها</b>' + rec + '</div>' : "") + '</div>' + sheetHTML();
  if (D.sheet && D.sheet.s === "enter" && !D.sheet.pick) { const i = o.querySelector("#drv-q"); if (i) { i.focus(); const l = i.value.length; try { i.setSelectionRange(l, l); } catch (e) {} } }
}
const stepper = (a, n) => '<div class="drv-st"><button type="button" data-drv="' + a + '" data-v="-1" aria-label="کم">−</button><b>' + fa(n) + '</b><button type="button" data-drv="' + a + '" data-v="1" aria-label="زیاد">+</button></div>';
const chips = (obj, cur, act) => '<div class="drv-cr">' + Object.keys(obj).map(k => '<button type="button" class="' + (cur === k ? "on" : "") + '" data-drv="' + act + '" data-k="' + k + '">' + obj[k] + '</button>').join("") + '</div>';
function resultsHTML(s){
  if (!s.res) return '<div class="drv-hint">نام، کد یا موبایل راننده را بنویس (حداقل ۲ حرف).</div>';
  if (!s.res.length) return '<div class="drv-hint warn">این راننده در دفتر نیست. به مدیر یا مسئول راننده‌ها خبر بده تا ثبتش کند.</div>';
  return s.res.map((r, i) => '<button type="button" class="drv-pick" data-drv="pick" data-i="' + i + '"><i>' + E((r.name || "؟").charAt(0)) + '</i><span><b>' + E(r.name) + '</b><small>کد ' + fa(r.code) + '، ' + (r.mobile ? E(r.mobile) : "بدون موبایل") + '</small></span></button>').join("");
}
function sheetHTML(){
  const s = D.sheet; if (!s) return "";
  let h = '<div class="drv-sheet" role="dialog">';
  if (s.s === "enter") {
    if (!s.pick) h += '<b>ورود گروه، انتخاب راننده</b><input id="drv-q" class="drv-in" type="search" inputmode="search" autocomplete="off" placeholder="نام، کد یا موبایل" value="' + E(s.q) + '"><div id="drv-res">' + resultsHTML(s) + '</div><button type="button" class="hz-link" data-drv="sx">انصراف</button>';
    else h += '<b>' + E(s.pick.name) + '</b><small class="drv-mut">کد ' + fa(s.pick.code) + (s.pick.mobile ? "، " + E(s.pick.mobile) : "") + '</small><div class="drv-lb">نوع خودرو</div>' + chips(VEH, s.veh, "veh") + '<div class="drv-lb">از کدام درب وارد شد؟</div>' + chips(DOOR, s.door, "door") + '<div class="drv-lb">تعداد نفرات</div>' + stepper("pax", s.pax) + '<button type="button" class="hz-ok" data-drv="esave"' + (D.busy ? " disabled" : "") + '>ثبت ورود</button><button type="button" class="hz-link" data-drv="echange">تغییر راننده</button>';
  } else if (s.s === "inv") {
    const g = D.inside.find(x => x.id === s.id), u = (G().unit || "IRT");
    h += '<b>فاکتور ' + E(g ? g.name : "") + '</b>';
    if (D.cfg.invoice_no) h += '<label class="drv-f"><span>شماره‌ی فاکتور' + (D.cfg.invoice_no_required ? "" : " (اختیاری)") + '</span><input class="drv-in ltr" data-drvf="no" inputmode="numeric" autocomplete="off" maxlength="9" placeholder="فقط عدد" value="' + E(s.no) + '"></label>';
    h += '<label class="drv-f"><span>مبلغ فاکتور</span><input class="drv-in ltr" data-drvf="amt" inputmode="numeric" autocomplete="off" maxlength="19" placeholder="مبلغ" value="' + E(s.amt) + '"></label><div class="drv-u">' + [["IRT", "تومان"], ["IRR", "ریال"]].map(x => '<button type="button" class="' + (u === x[0] ? "on" : "") + '" data-drv="unit" data-u="' + x[0] + '">' + x[1] + '</button>').join("") + '</div>' +
      '<div class="drv-lb">تعداد اقلام این فاکتور</div>' + stepper("items", s.items) + '<button type="button" class="hz-ok" data-drv="isave"' + (D.busy ? " disabled" : "") + '>ثبت فاکتور</button><button type="button" class="hz-link" data-drv="sx">انصراف</button>';
  } else if (s.s === "exit") {
    const g = D.inside.find(x => x.id === s.id); if (!g) return "";
    h += '<b>خروج ' + E(g.name) + '</b><small class="drv-mut">' + fa(g.pax) + ' نفر، ' + fa(mins(g.in_at)) + ' دقیقه داخل بودند، ' + fa(g.invoices.length) + ' فاکتور</small><div class="drv-lb">چند نفر خرید کردند؟</div>' + stepper("buyers", s.buyers);
    if (s.buyers < g.pax && D.cfg.ask_reason !== false) h += '<div class="drv-lb">اگر پرسیدی، دلیل نخریدن (اختیاری)</div>' + chips(REASON, s.reason, "why");
    h += '<button type="button" class="hz-ok" data-drv="xsave"' + (D.busy ? " disabled" : "") + '>ثبت خروج</button><button type="button" class="hz-link" data-drv="sx">انصراف</button>';
  }
  return h + '</div>';
}
function openInv(id){ D.sheet = { s: "inv", id, no: "", amt: "", items: 1, cid: uid() }; paint(); }
async function guardClick(b){
  const a = b.dataset.drv, s = D.sheet, v = +b.dataset.v;
  if (a === "back") return close();
  if (a === "sx") { D.sheet = null; return paint(); }
  if (a === "enter") { D.sheet = { s: "enter", q: "", res: null, pick: null, veh: "sedan", door: "parking", pax: 3, cid: uid() }; return paint(); }
  if (a === "pick" && s) { const r = s.res[+b.dataset.i]; s.pick = r; s.veh = r.vehicle || "sedan"; return paint(); }
  if (a === "echange" && s) { s.pick = null; s.res = null; s.q = ""; return paint(); }
  if (a === "veh" && s) { s.veh = b.dataset.k; return paint(); }
  if (a === "door" && s) { s.door = b.dataset.k; return paint(); }
  if (a === "pax" && s) { s.pax = Math.min(200, Math.max(1, s.pax + v)); return paint(); }
  if (a === "inv") return openInv(b.dataset.id);
  if (a === "items" && s) { s.items = Math.min(999, Math.max(1, s.items + v)); return paint(); }
  if (a === "unit") { G().unit = b.dataset.u === "IRR" ? "IRR" : "IRT"; try { localStorage.setItem("gd_unit", G().unit); } catch (e) {} return paint(); }
  if (a === "exit") { const g = D.inside.find(x => x.id === b.dataset.id); if (!g) return; D.sheet = { s: "exit", id: g.id, buyers: Math.min(g.invoices.length, g.pax), reason: null }; return paint(); }
  if (a === "buyers" && s) { const g = D.inside.find(x => x.id === s.id); s.buyers = Math.min(g ? g.pax : 0, Math.max(0, s.buyers + v)); return paint(); }
  if (a === "why" && s) { s.reason = s.reason === b.dataset.k ? null : b.dataset.k; return paint(); }
  if (a === "void") { try { await rpc("drv_invoice_void", { p_org: D.org, p_guard: G().guard.id, p_invoice: b.dataset.id }); toast("فاکتور حذف شد"); await desk(); } catch (e) { toast(ERR(e)); } return; }
  if (D.busy || !s) return;
  const run = async (fn, ok) => { D.busy = true; paint(); try { await fn(); D.sheet = null; toast(ok); await desk(); } catch (e) { toast(ERR(e)); } D.busy = false; paint(); };
  if (a === "esave") return run(() => rpc("drv_enter", { p_org: D.org, p_guard: G().guard.id, p_driver: s.pick.id, p_vehicle: s.veh, p_door: s.door, p_pax: s.pax, p_client: s.cid, p_at: new Date().toISOString() }), "ورود ثبت شد");
  if (a === "isave") {
    const no = D.cfg.invoice_no ? (s.no || "").trim() : "";
    if (D.cfg.invoice_no && D.cfg.invoice_no_required && !/^\d{1,9}$/.test(no)) return toast("شماره‌ی فاکتور را بنویس (فقط عدد).");
    const n = Number(dg(s.amt || "")); if (!(n > 0)) return toast("مبلغ فاکتور را بنویس.");
    const m = Math.round(n * ((G().unit || "IRT") === "IRT" ? 10 : 1)); if (!(m > 0) || m > 999999999999999) return toast("مبلغ درست نیست.");
    return run(() => rpc("drv_invoice_add", { p_org: D.org, p_guard: G().guard.id, p_visit: s.id, p_no: no, p_amount_minor: m, p_items: s.items, p_client: s.cid }), "فاکتور ثبت شد");
  }
  if (a === "xsave") return run(() => rpc("drv_exit", { p_org: D.org, p_guard: G().guard.id, p_visit: s.id, p_buyers: s.buyers, p_reason: s.reason || "", p_at: new Date().toISOString() }), "خروج ثبت شد");
}
let qt = 0;
document.addEventListener("click", ev => { const b = ev.target.closest && ev.target.closest("#drv-ov [data-drv]"); if (b) guardClick(b); });
document.addEventListener("input", ev => {
  const t = ev.target; if (!t || !D.sheet || !t.closest || !t.closest("#drv-ov")) return;
  if (t.id === "drv-q") {
    D.sheet.q = t.value; clearTimeout(qt); const q = t.value.trim();
    if (q.length < 2) { D.sheet.res = null; document.getElementById("drv-res").innerHTML = resultsHTML(D.sheet); return; }
    qt = setTimeout(async () => { try { const r = await rpc("drv_search", { p_org: D.org, p_q: dg(q) }); if (D.sheet && D.sheet.s === "enter" && !D.sheet.pick && D.sheet.q.trim() === q) { D.sheet.res = r || []; document.getElementById("drv-res").innerHTML = resultsHTML(D.sheet); } } catch (e) { toast(ERR(e)); } }, 250);
    return;
  }
  const f = t.dataset && t.dataset.drvf; if (!f) return;
  if (f === "no") { t.value = dg(t.value).replace(/\D/g, "").slice(0, 9); D.sheet.no = t.value; }
  else { try { fmtAmountInput(t); } catch (e) {} D.sheet.amt = t.value; }
});

/* =====================  مدیر / حسابدار  ===================== */
const M = { tab: "report", range: "today", day: 0, q: "", f: "", off: 0, cfg: null, busy: false };
const TABS = { admin: [["report", "گزارش"], ["alerts", "هشدار"], ["settle", "تسویه"], ["drivers", "راننده‌ها"], ["settings", "تنظیمات"]], accountant: [["report", "گزارش"], ["settle", "تسویه"]] };
function load(el){
  const role = el.dataset.role === "organization_admin" ? "admin" : "accountant", org = el.dataset.org;
  el._role = role; el._org = org; if (!TABS[role].some(t => t[0] === M.tab)) M.tab = "report";
  if (!el._wired) { el._wired = true; el.addEventListener("click", ev => { const b = ev.target.closest("[data-dm]"); if (b) mgClick(el, b); }); el.addEventListener("input", ev => mgInput(el, ev)); }
  return mgRender(el);
}
async function mgRender(el){
  const tabs = TABS[el._role].map(t => '<button type="button" class="' + (M.tab === t[0] ? "on" : "") + '" data-dm="tab" data-k="' + t[0] + '">' + t[1] + '</button>').join("");
  el.innerHTML = '<div class="drv-tabs" role="tablist">' + tabs + '</div><div class="drv-mb"><div class="sub">در حال دریافت…</div></div>';
  const body = el.querySelector(".drv-mb");
  try { body.innerHTML = await VIEW[M.tab](el); } catch (e) {
    body.innerHTML = /Could not find the function|does not exist|schema cache/i.test(String(e && e.message)) ? '<div class="sub">این بخش بعد از اجرای فایل SQL نسخه‌ی ۷۱ روی دیتابیس فعال می‌شود.</div>' : '<div class="sub">' + E(ERR(e)) + '</div>';
  }
}
const days = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const tile = (l, v, s) => '<div><small>' + l + '</small><b>' + v + '</b>' + (s ? '<small>' + s + '</small>' : "") + '</div>';
function dx(r){
  const conv = r.pax ? r.buyers / r.pax : 0;
  if (r.visits >= 2 && conv < 0.3 && r.dwell < 20) return ["short", "توقف کوتاه، احتمالاً راننده عجله دارد"];
  if (r.visits >= 2 && conv < 0.3) return ["prod", "ماندند ولی نخریدند، محصول یا قیمت را بررسی کن"];
  if (conv >= 0.6) return ["good", "نرخ خرید خوب"];
  return ["", ""];
}
const VIEW = {
  async report(el){
    const n = M.range === "today" ? 0 : M.range === "7" ? 6 : 29;
    const r = await rpc("drv_report", { p_org: el._org, p_from: days(n), p_to: days(0) }), t = r.total || {}, L = r.drivers || [];
    const seg = [["today", "امروز"], ["7", "۷ روز"], ["30", "۳۰ روز"]].map(x => '<button type="button" class="' + (M.range === x[0] ? "on" : "") + '" data-dm="range" data-k="' + x[0] + '">' + x[1] + '</button>').join("");
    const rows = L.map(d => {
      const x = dx(d), top = Object.entries(d.reasons || {}).sort((a, b) => b[1] - a[1])[0];
      return '<div class="drv-row"><div class="drv-r"><b>' + E(d.name) + '</b><small>کد ' + fa(d.code) + '</small></div><div class="drv-mini"><span>' + fa(d.visits) + ' ورود</span><span>' + fa(d.pax) + ' نفر ← ' + fa(d.buyers || 0) + ' خریدار (٪' + fa(pc(d.buyers || 0, d.pax)) + ')</span><span>توقف ' + fa(d.dwell || 0) + ' دقیقه</span><span>' + fa(d.inv_n) + ' فاکتور، ' + fa(d.items) + ' قلم</span><span>' + tm(d.inv_sum) + '</span></div>' +
        (x[1] ? '<div class="drv-dx ' + x[0] + '">' + x[1] + '</div>' : "") + (top && top[1] > 0 ? '<small class="drv-mut">بیشترین دلیل نخریدن: ' + REASON[top[0]] + ' (' + fa(top[1]) + ')</small>' : "") + '</div>';
    }).join("") || '<div class="sub">در این بازه گروه بسته‌شده‌ای نیست.</div>';
    return '<div class="drv-seg">' + seg + '</div><div class="drv-tiles">' + tile("گروه راننده", fa(t.visits)) + tile("نفرات", fa(t.pax)) + tile("خریدار", fa(t.buyers), "٪" + fa(pc(t.buyers, t.pax)) + " از نفرات") + tile("فروش فاکتورها", mil(t.sum), "تومان") + '</div>' + rows;
  },
  async alerts(el){
    const L = await rpc("drv_alerts", { p_org: el._org });
    if (!L.length) return '<div class="sub">هشداری نیست.</div>';
    return '<div class="sub" style="margin-bottom:8px">فقط پرچم است و جلوی ثبت را نمی‌گیرد. حراست این بخش را نمی‌بیند.</div>' + L.map(a => '<div class="drv-al ' + E(a.sev) + '"><b>' + E(a.title) + '</b><span>' + E(a.who || "") + (a.amount ? " · " + tm(a.amount) : "") + (a.pax != null ? " · " + fa(a.inv) + " فاکتور برای " + fa(a.pax) + " نفر" : "") + (a.visits ? " · " + fa(a.visits) + " ورود در ۱۴ روز" : "") + (a.at ? " · " + jd(a.at) : "") + '</span></div>').join("");
  },
  async settle(el){
    const day = days(M.day), L = await rpc("drv_payouts_day", { p_org: el._org, p_day: day });
    const tot = L.reduce((a, x) => a + (+x.comm || 0) + (+x.fees || 0), 0);
    const seg = [[0, "امروز"], [1, "دیروز"]].map(x => '<button type="button" class="' + (M.day === x[0] ? "on" : "") + '" data-dm="day" data-k="' + x[0] + '">' + x[1] + '</button>').join("");
    const rows = L.map(x => { const t = (+x.comm || 0) + (+x.fees || 0), paid = !!x.paid_at;
      return '<div class="drv-row"><div class="drv-r"><b>' + E(x.name) + '</b><b>' + tm(t) + '</b></div><div class="drv-mini"><span>' + fa(x.trips) + ' ورود، فروش ' + tm(x.rev) + '، ' + fa(x.items) + ' قلم</span><span>پورسانت ' + tm(x.comm) + ' + ورودی ' + tm(x.fees) + '</span><span>' + (x.card_last4 ? 'کارت •••• ' + fa(x.card_last4) + (x.bank ? "، " + E(x.bank) : "") : '<em class="drv-warn">کارت ثبت نشده</em>') + '</span></div>' +
        '<div class="drv-btns">' + (paid ? '<span class="drv-ok">واریز شد</span><button type="button" class="drv-b" data-dm="unpay" data-id="' + E(x.driver_id) + '">برگرداندن</button>' : '<button type="button" class="drv-b" data-dm="pay" data-id="' + E(x.driver_id) + '">ثبت واریز</button>') + (x.card_last4 ? '<button type="button" class="drv-b out" data-dm="card" data-id="' + E(x.driver_id) + '">شماره کارت</button>' : "") + '</div><div class="drv-cardno" data-for="' + E(x.driver_id) + '"></div></div>'; }).join("") || '<div class="sub">برای این روز خروجی ثبت نشده است.</div>';
    return '<div class="drv-seg">' + seg + '</div><div class="drv-tiles one">' + tile("جمع واریز", tm(tot), "ورودی فقط برای درب پارکینگ") + '</div>' + rows;
  },
  async drivers(el){
    const [q, r] = await Promise.all([rpc("drv_quality", { p_org: el._org }), rpc("drv_driver_list", { p_org: el._org, p_q: M.q, p_filter: M.f, p_limit: 30, p_offset: M.off })]);
    const F = [["dupmob", "موبایل تکراری"], ["dupname", "نام تکراری"], ["nomob", "بدون موبایل"], ["nocard", "بدون کارت"]];
    const fl = F.map(x => '<button type="button" class="' + (M.f === x[0] ? "on" : "") + '" data-dm="filter" data-k="' + x[0] + '"><b>' + fa(q[x[0]]) + '</b> ' + x[1] + '</button>').join("");
    const rows = r.items.map(d => '<button type="button" class="drv-dr" data-dm="edit" data-id="' + E(d.id) + '"><i>' + E((d.name || "؟").charAt(0)) + '</i><span><b>' + E(d.name) + '</b><small>کد ' + fa(d.code) + '، ' + (d.mobile ? E(d.mobile) : "بدون موبایل") + (d.card_last4 ? '، کارت ••••' + fa(d.card_last4) : "") + '</small></span></button>').join("") || '<div class="sub">موردی نیست.</div>';
    el._list = r.items;
    return '<button type="button" class="drv-b wide" data-dm="new">افزودن راننده</button><input class="drv-in" data-dm-q="1" type="search" placeholder="جستجو با نام، کد یا موبایل" value="' + E(M.q) + '"><div class="drv-fl">' + fl + '</div><div class="sub">' + fa(r.total) + ' راننده از ' + fa(q.total) + ' · کد ملی و پلاک اختیاری‌اند</div>' + rows +
      '<div class="drv-pg">' + (M.off > 0 ? '<button type="button" class="drv-b" data-dm="prev">قبلی</button>' : "") + (M.off + 30 < r.total ? '<button type="button" class="drv-b" data-dm="next">بعدی</button>' : "") + '</div>';
  },
  async settings(el){
    const c = M.cfg = await rpc("drv_settings_get", { p_org: el._org });
    const sw = (k, t, h, dis) => '<div class="drv-sw"><div><b>' + t + '</b><small>' + h + '</small></div><button type="button" class="drv-t" role="switch" aria-checked="' + !!c[k] + '" data-dm="sw" data-k="' + k + '"' + (dis ? " disabled" : "") + '><i></i></button></div>';
    const nf = (k, l, v, u) => '<label class="drv-nf"><span>' + l + '</span><input class="drv-in ltr" data-dm-n="' + k + '" inputmode="decimal" value="' + v + '"><em>' + u + '</em></label>';
    return '<div class="drv-sec"><b>آنچه حراست ثبت می‌کند</b>' + sw("invoice_no", "شماره‌ی فاکتور", "روشن شود، موقع ثبت فاکتور خانه‌ی شماره هم می‌آید و شماره‌ی تکراری قبول نمی‌شود.") + sw("invoice_no_required", "شماره‌ی فاکتور اجباری", c.invoice_no ? "بدون شماره، فاکتور ثبت نمی‌شود." : "اول «شماره‌ی فاکتور» را روشن کن.", !c.invoice_no) + sw("ask_reason", "دلیل نخریدن در خروج", "خاموش شود، حراست فقط تعداد خریدار را می‌زند.") + '<small class="drv-mut">مبلغ و تعداد اقلام هر فاکتور همیشه ثبت می‌شود.</small></div>' +
      '<div class="drv-sec"><b>نرخ‌ها</b>' + nf("base_rate", "پورسانت پایه از فروش", c.base_rate, "درصد") + nf("fee_sedan", "ورودی سواری (درب پارکینگ)", Math.round(c.fee_sedan / 10), "تومان") + nf("fee_van", "ورودی ون", Math.round(c.fee_van / 10), "تومان") + nf("fee_bus", "ورودی اتوبوس", Math.round(c.fee_bus / 10), "تومان") + '<small class="drv-mut">تغییر نرخ فقط روی ورودهای بعدی اثر دارد؛ نرخ هر گروه موقع ورود ثبت می‌شود. ورود از درب اصلی همیشه بدون ورودی است.</small></div>' +
      '<div class="drv-sec"><b>آستانه‌ی هشدارها</b>' + nf("big_amount_minor", "فاکتور بالاتر از", Math.round(c.big_amount_minor / 10), "تومان") + nf("late_hours", "گروه بسته‌نشده بعد از", c.late_hours, "ساعت") + '</div><button type="button" class="drv-b wide" data-dm="savecfg">ذخیره‌ی تنظیمات</button>';
  }
};
const num = v => Number(dg(v)) || 0;
async function mgClick(el, b){
  const a = b.dataset.dm, k = b.dataset.k;
  try {
    if (a === "tab") { M.tab = k; return mgRender(el); }
    if (a === "range") { M.range = k; return mgRender(el); }
    if (a === "day") { M.day = +k; return mgRender(el); }
    if (a === "filter") { M.f = M.f === k ? "" : k; M.off = 0; return mgRender(el); }
    if (a === "prev") { M.off = Math.max(0, M.off - 30); return mgRender(el); }
    if (a === "next") { M.off += 30; return mgRender(el); }
    if (a === "pay" || a === "unpay") { await rpc("drv_payout_mark", { p_org: el._org, p_driver: b.dataset.id, p_day: days(M.day), p_paid: a === "pay" }); return mgRender(el); }
    if (a === "card") { const c = await rpc("drv_driver_card", { p_org: el._org, p_driver: b.dataset.id }), s = el.querySelector('.drv-cardno[data-for="' + b.dataset.id + '"]'); if (s) s.innerHTML = c ? '<span class="ltr">' + E(String(c).replace(/(\d{4})(?=\d)/g, "$1 ")) + '</span>' : "ثبت نشده"; return; }
    if (a === "new") return form(el, null);
    if (a === "edit") return form(el, (el._list || []).find(x => x.id === b.dataset.id));
    if (a === "sw") { const c = M.cfg || {}; const v = !c[k]; await rpc("drv_settings_set", { p_org: el._org, p_s: { [k]: v } }); return mgRender(el); }
    if (a === "savecfg") {
      const s = {}; el.querySelectorAll("[data-dm-n]").forEach(i => { const f = i.dataset.dmN, v = num(i.value); s[f] = /^fee_|big_amount/.test(f) ? Math.round(v * 10) : v; });
      await rpc("drv_settings_set", { p_org: el._org, p_s: s }); toast2("تنظیمات ذخیره شد"); return mgRender(el);
    }
  } catch (e) { toast2(ERR(e)); }
}
function mgInput(el, ev){
  const t = ev.target; if (!t.dataset || t.dataset.dmQ == null) return;
  clearTimeout(qt); const v = t.value; qt = setTimeout(() => { M.q = v; M.off = 0; mgRender(el).then(() => { const i = el.querySelector("[data-dm-q]"); if (i) { i.focus(); const l = i.value.length; try { i.setSelectionRange(l, l); } catch (e) {} } }); }, 350);
}
function toast2(t){ try { toast(t); } catch (e) {} const x = document.getElementById("hz-toast") || document.getElementById("gd-toast"); if (!x) { try { alert(t); } catch (e) {} } }

/* فرم افزودن/ویرایش راننده (مدیر) */
function form(el, rec){
  let o = document.getElementById("drv-mg"); if (o) o.remove();
  o = document.createElement("div"); o.id = "drv-mg"; o.className = "hz-ov drv-mg"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true");
  const ed = !!rec, v = rec || {};
  o.innerHTML = '<div class="hz-wrap drv-wrap"><div class="drv-top"><button type="button" class="hz-exit" data-f="x">' + IC.back + '<span>بستن</span></button><b>' + (ed ? "ویرایش راننده" : "راننده‌ی جدید") + '</b></div><div class="drv-form">' +
    f("نام و نام خانوادگی", "name", v.name, "text") + f("شماره موبایل", "mobile", v.mobile, "tel", "ltr", "09151234567") + f("کد راننده", "code", v.code, "numeric", "ltr", ed ? "" : "کد پیشنهادی را بنویس") +
    '<label class="drv-f"><span>نوع خودروی معمول</span><select class="drv-in" data-f="vehicle">' + Object.keys(VEH).map(k => '<option value="' + k + '"' + ((v.vehicle || "sedan") === k ? " selected" : "") + '>' + VEH[k] + '</option>').join("") + '</select></label>' +
    f("پلاک (اختیاری)", "plate", v.plate, "text") + f("شماره کارت بانکی (برای واریز)", "card", "", "numeric", "ltr", ed && v.card_last4 ? "•••• " + v.card_last4 + " ثبت شده؛ خالی = بدون تغییر" : "۱۶ رقم") + f("نام بانک", "bank", v.bank, "text") +
    f("کد ملی (اختیاری)", "nid", "", "numeric", "ltr", ed && v.has_nid ? "ثبت شده؛ خالی = بدون تغییر" : "۱۰ رقم") + f("پورسانت ویژه، درصد (اختیاری)", "rate", v.rate, "decimal", "ltr", "خالی = نرخ پایه") + f("یادداشت", "note", v.note, "text") +
    '<div class="drv-err" id="drv-ferr"></div><button type="button" class="hz-ok" data-f="save">' + (ed ? "ذخیره‌ی تغییرات" : "ثبت راننده") + '</button></div></div>';
  document.body.appendChild(o);
  function f(l, k, val, im, cls, ph){ return '<label class="drv-f"><span>' + l + '</span><input class="drv-in ' + (cls || "") + '" data-f="' + k + '" inputmode="' + im + '" autocomplete="off" placeholder="' + E(ph || "") + '" value="' + E(val == null ? "" : val) + '"></label>'; }
  const g = k => { const i = o.querySelector('[data-f="' + k + '"]'); return i ? i.value : ""; };
  const err = t => { o.querySelector("#drv-ferr").textContent = t || ""; };
  o.addEventListener("click", async ev => {
    const b = ev.target.closest("[data-f]"); if (!b || !b.dataset.f) return;
    if (b.dataset.f === "x") return o.remove();
    if (b.dataset.f !== "save") return;
    const name = g("name").replace(/\s+/g, " ").trim(), code = dg(g("code")), mob = dg(g("mobile")).replace(/^(\+98|0098|98)/, "0").replace(/^9/, "09"), card = dg(g("card")), nid = dg(g("nid")), rate = dg(g("rate"));
    if (name.length < 3) return err("نام را کامل بنویس.");
    if (!/^\d{1,9}$/.test(code)) return err("کد راننده را بنویس (فقط عدد).");
    if (mob && !/^09\d{9}$/.test(mob)) return err("موبایل باید ۱۱ رقم و با ۰۹ شروع شود.");
    if (!ed && !mob) return err("برای راننده‌ی جدید موبایل لازم است.");
    if (card && !/^\d{16}$/.test(card)) return err("شماره کارت باید ۱۶ رقم باشد.");
    if (nid && !/^\d{10}$/.test(nid)) return err("کد ملی باید ۱۰ رقم باشد.");
    if (rate && !(+rate >= 0 && +rate <= 60)) return err("پورسانت ویژه بین ۰ تا ۶۰ درصد باشد.");
    b.disabled = true;
    try { await rpc("drv_driver_save", { p_org: el._org, p_id: ed ? rec.id : null, p_d: { name, code, mobile: mob, plate: g("plate").trim(), card, bank: g("bank").trim(), nid, vehicle: g("vehicle"), rate, note: g("note").trim() } }); o.remove(); toast2(ed ? "تغییرات ذخیره شد" : "راننده ثبت شد"); mgRender(el); }
    catch (e) { err(ERR(e)); b.disabled = false; }
  });
}

window.DRV = { ok: () => D.ok === true, probe, card, open, load };
})();
