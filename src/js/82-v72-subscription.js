/* ===== v72: اشتراک سازمانی — دموی ۷ روزه، خرید کارت‌به‌کارت، کد اشتراک و تخفیف، پنل مالک ===== */
/* سرور: sql/v72-subscriptions.sql. قفل سراسری به‌طور پیش‌فرض خاموش است؛ تا مالک روشنش نکند هیچ سازمانی قفل نمی‌شود.
   تا توابع sub_* در دیتابیس نباشند، بخش‌ها فقط پیام «بعد از اجرای SQL» نشان می‌دهند. */
(function(){
"use strict";
const fa = v => Number(v || 0).toLocaleString("fa-IR");
const E = s => esc(s);
const tmn = v => fa(Math.round((+v || 0) / 10));
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const dg = v => String(v == null ? "" : v).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[,٬،\s]/g, "");
const MSGS = [
  [/Payment pending/, "درخواست قبلی هنوز در انتظار تأیید است."], [/Invalid code/, "کد معتبر نیست."], [/Invalid plan/, "پلن یا مدت درست نیست."],
  [/Payment not found/, "این درخواست دیگر در انتظار نیست."], [/Not authorized/, "برای این کار دسترسی ندارید."]
];
const ERR = e => { const s = String((e && e.message) || e || ""); for (const m of MSGS) if (m[0].test(s)) return m[1]; return "انجام نشد؛ اینترنت را چک کن و دوباره امتحان کن."; };
const toast = t => { try { if (window.GDX && GDX.toast) return GDX.toast(t); } catch (e) {} try { if (typeof toast2 === "function") return toast2(t); } catch (e) {} try { alert(t); } catch (e) {} };
const NEED_SQL = e => /Could not find the function|does not exist|schema cache/i.test(String(e && e.message));
const SQLMSG = '<div class="sub">این بخش بعد از اجرای فایل SQL نسخه‌ی ۷۲ روی دیتابیس فعال می‌شود.</div>';
const jd = t => { try { return repJ(new Date(t)); } catch (e) { return ""; } };
const PLAN = { basic: "سازمان پایه", pro: "سازمان حرفه‌ای" };
const FEATS = {
  basic: [["گزارش‌های مدیریتی و خروجی اکسل", 1], ["میز حراست و گزارش حادثه", 0], ["دفتر راننده‌ها و تسویه", 0], ["هشدارها", 0]],
  pro: [["گزارش‌های مدیریتی و خروجی اکسل", 1], ["میز حراست و گزارش حادثه", 1], ["دفتر راننده‌ها، پورسانت و تسویه", 1], ["هشدارها", 1]]
};
const PSTAT = { pending: ["در انتظار تأیید", "warn"], approved: ["تأیید شد", "ok"], rejected: ["رد شد", "bad"] };

/* ---------------- مدیر سازمان ---------------- */
const S = { months: 6, code: "", disc: null, st: null, pay: null };
let OWN = null, OWN_T = 0;

function banner(st){
  const d = st.days_left || 0;
  if (st.state === "active") return '<div class="sub-bn ok"><b>اشتراک ' + PLAN[st.plan] + ' فعال است</b><span>تا ' + jd(st.ends_at) + ' (' + fa(d) + ' روز مانده)</span></div>';
  if (st.state === "grace") return '<div class="sub-bn warn"><b>اشتراک تمام شده، مهلت ' + fa(d) + ' روز مانده</b><span>تمدید کن تا بخش‌های سازمانی قفل نشود.</span></div>';
  if (st.state === "expired") return '<div class="sub-bn bad"><b>' + (st.lock_on ? 'اشتراک تمام شده' : 'دمو یا اشتراک تمام شده') + '</b><span>' + (st.lock_on ? 'داده‌هایت سالم است و دیده می‌شود. ثبت و ویرایش در بخش‌های حرفه‌ای تا تمدید بسته است.' : 'قفل هنوز فعال نشده، ولی بهتر است همین حالا اشتراک بگیری.') + '</span></div>';
  const t = st.trial_days || 7;
  return '<div class="sub-bn warn"><b>' + (st.state === "none" ? fa(t) + ' روز دموی رایگان' : fa(d) + ' روز از دموی رایگان مانده') + '</b><div class="sub-bar"><i style="width:' + Math.max(4, Math.min(100, Math.round(d * 100 / t))) + '%"></i></div><span>همه‌ی امکانات پلن حرفه‌ای باز است. بعد از پایان، داده‌ها می‌مانند و فقط بخش‌های حرفه‌ای قفل می‌شوند.</span></div>';
}
const price = (st, plan) => { const r = (st.prices || []).find(x => x.plan === plan && x.months === S.months); return r ? r.monthly_minor : null; };
function planCard(st, plan, rec){
  const m = price(st, plan); if (!m) return "";
  const total = m * S.months; let dis = 0;
  if (S.disc) dis = S.disc.kind === "pct" ? Math.round(total * S.disc.value / 100) : Math.min(S.disc.value, total);
  const base6 = (st.prices || []).find(x => x.plan === plan && x.months === 6);
  const strike = S.months === 12 && base6 ? '<s>' + tmn(base6.monthly_minor) + '</s>' : "";
  const fin = total - dis;
  return '<div class="drv-sec sub-plan' + (rec ? " rec" : "") + '">' + (rec ? '<span class="sub-tag">پیشنهادی</span>' : "") +
    '<b class="sub-h">' + PLAN[plan] + '</b><small class="sub-mu">' + (plan === "basic" ? "برای فروشگاه کوچک، تا ۳ کاربر" : "برای فروشگاه‌های بزرگ، تا ۱۵ کاربر") + '</small>' +
    '<div class="sub-pr"><b>' + tmn(dis ? Math.round(fin / S.months) : m) + '</b><small>تومان در ماه</small>' + (dis ? '<s>' + tmn(m) + '</s>' : strike) + '</div>' +
    '<div class="sub-mu">مبلغ کل: ' + tmn(fin) + ' تومان برای ' + fa(S.months) + ' ماه</div>' +
    '<ul class="sub-ft">' + FEATS[plan].map(f => '<li class="' + (f[1] ? "" : "no") + '">' + f[0] + '</li>').join("") + '</ul>' +
    '<button type="button" class="drv-b wide" data-sb="buy" data-plan="' + plan + '">خرید اشتراک</button></div>';
}
function payBox(){
  if (!S.pay) return "";
  return '<div class="sub-pay"><b>درخواست ثبت شد</b><span>مبلغ ' + tmn(S.pay.total_minor) + ' تومان را واریز کن:</span><span class="sub-info">' + (E(S.pay.info) || "شماره کارت را از مالک اپ بگیر.") + '</span><span class="sub-mu">بعد از تأیید پرداخت، اشتراک خودکار فعال می‌شود. وضعیت را پایین همین بخش می‌بینی.</span></div>';
}
async function mgRender(el){
  let st;
  try { st = await rpc("sub_status", { p_org: el._org }); } catch (e) { el.innerHTML = NEED_SQL(e) ? SQLMSG : '<div class="sub">' + E(ERR(e)) + '</div>'; return; }
  S.st = st; const adm = el._adm;
  let h = banner(st);
  if (st.is_owner && !st.lock_on) h += '<div class="sub-mu">قفل سراسری خاموش است؛ هنوز هیچ سازمانی قفل نمی‌شود. (این پیام فقط برای مالک دیده می‌شود.)</div>';
  if (!adm) { el.innerHTML = h + '<div class="sub-mu">خرید و تمدید فقط با مدیر سازمان است.</div>'; return; }
  h += '<div class="drv-seg" role="group"><button type="button" class="' + (S.months === 6 ? "on" : "") + '" data-sb="mo" data-m="6">۶ ماهه</button><button type="button" class="' + (S.months === 12 ? "on" : "") + '" data-sb="mo" data-m="12">۱۲ ماهه (۲ ماه رایگان)</button></div>';
  h += planCard(st, "basic", false) + planCard(st, "pro", true);
  h += '<div class="drv-sec"><b class="sub-h">پلن اختصاصی</b><small class="sub-mu">برای چند شعبه یا نیاز ویژه، با مالک اپ صحبت کن. از ' + fa(100000) + ' تومان در ماه.</small></div>';
  h += payBox();
  h += '<div class="drv-sec"><b class="sub-h">کد اشتراک یا تخفیف دارید؟</b><div class="sub-row"><input class="drv-in ltr" id="sub-code" placeholder="AR-XXXX-XXXX" autocomplete="off" value="' + E(S.code) + '"><button type="button" class="drv-b out" data-sb="code">ثبت کد</button></div><div id="sub-cm" class="sub-mu">' + (S.disc ? 'کد تخفیف اعمال شد.' : "") + '</div></div>';
  const pays = st.payments || [];
  if (pays.length) h += '<div class="drv-sec"><b class="sub-h">درخواست‌های پرداخت</b>' + pays.map(p => { const s = PSTAT[p.status] || ["", ""]; return '<div class="sub-li"><span>' + PLAN[p.plan] + '، ' + fa(p.months) + ' ماه<br><small class="sub-mu">' + tmn(p.amount_minor) + ' تومان، ' + jd(p.at) + '</small></span><span class="sub-ch ' + s[1] + '">' + s[0] + '</span></div>'; }).join("") + '</div>';
  el.innerHTML = h;
}
async function mgClick(el, b){
  const a = b.dataset.sb;
  if (a === "mo") { S.months = +b.dataset.m; S.pay = null; return mgRender(el); }
  if (a === "code") {
    const v = ((el.querySelector("#sub-code") || {}).value || "").trim(); S.code = v.toUpperCase(); S.disc = null; S.pay = null;
    if (!v) { return mgRender(el); }
    b.disabled = true;
    try {
      const r = await rpc("sub_apply_code", { p_org: el._org, p_code: v, p_plan: "pro", p_months: S.months });
      if (!r || !r.ok) { S.code = ""; await mgRender(el); const m = el.querySelector("#sub-cm"); if (m) { m.className = "drv-err"; m.textContent = "این کد معتبر نیست، منقضی شده یا استفاده شده."; } return; }
      if (r.activated) { S.code = ""; toast("کد معتبر بود: " + fa(r.months) + " ماه " + PLAN[r.plan] + " فعال شد."); return mgRender(el); }
      S.disc = { kind: r.kind, value: r.kind === "pct" ? +r.value : +r.value };
      await mgRender(el);
    } catch (e) { toast(ERR(e)); b.disabled = false; }
    return;
  }
  if (a === "buy") {
    b.disabled = true;
    try {
      const r = await rpc("sub_pay_request", { p_org: el._org, p_plan: b.dataset.plan, p_months: S.months, p_code: S.code || null, p_note: "" });
      S.pay = { total_minor: r.total_minor, info: (S.st && S.st.pay_info) || "" }; S.code = ""; S.disc = null;
      await mgRender(el); const p = el.querySelector(".sub-pay"); if (p) p.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (e) { toast(ERR(e)); b.disabled = false; }
  }
}
function load(el){
  el._org = el.dataset.org; el._adm = el.dataset.role === "organization_admin";
  if (!el._wired) { el._wired = true; el.addEventListener("click", ev => { const b = ev.target.closest("[data-sb]"); if (b) mgClick(el, b); }); }
  return mgRender(el);
}

/* ---------------- پنل مالک ---------------- */
function probe(){
  if (OWN !== null || Date.now() - OWN_T < 30000) return; OWN_T = Date.now();
  rpc("sub_owner_check").then(v => { if (v === true) { OWN = true; try { if (window.hzRender) window.hzRender(); } catch (e) {} } else OWN = false; }).catch(() => { OWN_T = Date.now() + 600000; });
}
const KIND = { free: "اشتراک رایگان", pct: "تخفیف درصدی", amt: "تخفیف مبلغی" };
function codeDesc(c){ return KIND[c.kind] + " " + (c.kind === "free" ? fa(c.value) + " ماه" : c.kind === "pct" ? fa(c.value) + "٪" : tmn(c.value) + " تومان") + " · " + PLAN[c.plan] + " · " + (c.org || "همه‌ی سازمان‌ها"); }
function healthCard(hl){
  if (!hl) return "";
  const O = hl.orgs || [], n = k => O.filter(o => o.state === k).length, ST = { active: "فعال", trial: "دمو", grace: "مهلت", expired: "منقضی", none: "دمو شروع نشده" };
  const warn = [];
  O.forEach(o => {
    if (o.state === "trial" && o.days_left <= 2) warn.push("دموی «" + o.name + "» تا " + fa(o.days_left) + " روز دیگر تمام می‌شود.");
    if (o.state === "grace") warn.push("اشتراک «" + o.name + "» تمام شده و در مهلت است.");
    if (o.state === "expired") warn.push("«" + o.name + "» منقضی شده است.");
    if (o.members > 1 && !o.sales7 && o.state !== "none") warn.push("«" + o.name + "» در ۷ روز گذشته فروشی ثبت نکرده.");
  });
  if (hl.pending_pay > 0) warn.push(fa(hl.pending_pay) + " پرداخت منتظر تأیید توست" + (hl.oldest_pay ? " (قدیمی‌ترین: " + jd(hl.oldest_pay) + ")" : "") + ".");
  let h = '<div class="drv-sec"><b class="sub-h">سلامت سیستم</b><div class="hl-chips"><span class="hl-c">' + fa(O.length) + ' سازمان</span><span class="hl-c ok">' + fa(n("active")) + ' فعال</span><span class="hl-c warn">' + fa(n("trial")) + ' دمو</span><span class="hl-c ' + (n("expired") ? "bad" : "") + '">' + fa(n("expired") + n("grace")) + ' منقضی/مهلت</span><span class="hl-c ' + (hl.pending_pay ? "warn" : "") + '">' + fa(hl.pending_pay) + ' پرداخت منتظر</span><span class="hl-c ' + (hl.errors_24h ? "bad" : "ok") + '">' + fa(hl.errors_24h) + ' خطا در ۲۴ ساعت</span></div>';
  h += warn.length ? '<div class="hl-w">' + warn.map(w => "<div>" + E(w) + "</div>").join("") + "</div>" : '<div class="sub">هشدار فوری نداری.</div>';
  if ((hl.errors || []).length) h += '<b class="sub-h">خطاهای اخیر</b>' + hl.errors.map(e => '<div class="hl-r"><span class="hl-e">' + E(e.msg) + '</span><span>' + fa(e.n) + '×<br><small>v' + fa(e.ver) + '</small></span></div>').join("");
  h += '<b class="sub-h">تست جداسازی سازمان‌ها</b><div class="sub">مطمئن می‌شود مدیر یک سازمان هیچ‌وقت داده‌ی سازمان دیگر را نمی‌بیند. چند ثانیه طول می‌کشد و چیزی در دیتابیس نمی‌ماند.</div><button type="button" class="btn" data-v79="iso">اجرای تست</button><div id="iso79"></div>';
  return h + "</div>";
}
/* ---------- v100: پنل مالک؛ صفحه‌ی «امروز»، تب‌های پایین، شاخص سلامت سازمان ---------- */
const OT = { home: ["امروز", "🏠"], orgs: ["سازمان‌ها", "🏢"], pay: ["پرداخت‌ها", "💳"], health: ["سلامت", "🩺"], set: ["تنظیمات", "⚙️"] };
let OTAB = "home";
const OST = { active: "فعال", trial: "دمو", grace: "مهلت", expired: "منقضی", none: "دمو شروع نشده" };
const LV = [["ok", "سالم"], ["warn", "نیاز به توجه"], ["bad", "در خطر"]];
function orgScore(o) {
  let lv = 0; const why = []; const up = l => { if (l > lv) lv = l; };
  if (o.state === "expired") { up(2); why.push("اشتراک منقضی شده"); }
  else if (o.state === "grace") { up(2); why.push("در مهلت بعد از پایان اشتراک"); }
  else if (o.state === "none") { up(1); why.push("دمو شروع نشده"); }
  else if (o.state === "trial" && o.days_left <= 2) { up(1); why.push("دمو تا " + fa(o.days_left) + " روز دیگر تمام می‌شود"); }
  else if (o.state === "active" && o.days_left <= 3) { up(1); why.push("اشتراک تا " + fa(o.days_left) + " روز دیگر تمام می‌شود"); }
  if (o.members > 1 && !o.sales7 && o.state !== "none") { up(1); why.push("۷ روز است فروشی ثبت نشده"); }
  if (o.pending > 0) why.push(fa(o.pending) + " عضو منتظر تأیید مدیر");
  return { lv, why };
}
function mergeOrgs(orgs, hl) {
  const m = {}; ((hl && hl.orgs) || []).forEach(h => { m[h.id] = h; });
  return (orgs || []).map(o => Object.assign({}, m[o.id] || {}, o));
}
const nz = s => String(s == null ? "" : s).replace(/ي/g, "ی").replace(/ك/g, "ک").toLowerCase().trim();
let OQ = "", OF = "all", NOTES = {}, HASNT = false, NE = "";
const OFL = [["all", "همه"], ["attn", "نیاز به توجه"], ["active", "فعال"], ["trial", "دمو"], ["expired", "منقضی"]];
function orgMatch(x) {
  const o = x.o;
  if (OF === "attn" && !x.s.lv) return false;
  if (OF === "active" && o.state !== "active") return false;
  if (OF === "trial" && o.state !== "trial") return false;
  if (OF === "expired" && o.state !== "expired" && o.state !== "grace") return false;
  if (!OQ) return true; const nn = NOTES[o.id]; return nz(o.name + " " + (nn ? nn.note + " " + nn.tags.join(" ") : "")).includes(nz(OQ));
}
function orgItems(L) {
  const R = L.filter(orgMatch);
  const cnt = '<small class="sub-mu ow100-cnt">' + (R.length === L.length ? fa(L.length) + " سازمان" : fa(R.length) + " از " + fa(L.length) + " سازمان") + "</small>";
  if (!R.length) return cnt + '<div class="ow100-empty">سازمانی با این جست‌وجو یا فیلتر پیدا نشد.<br><button type="button" class="drv-b out" data-ow100="flt" data-f="all">پاک‌کردن فیلتر</button></div>';
  return cnt + R.map(({ o, s }) => {
    const x = LV[s.lv], mt = [], nn = NOTES[o.id] || { note: "", tags: [] };
    if (o.members != null) mt.push(fa(o.members) + " عضو");
    if (o.sales7 != null) mt.push(fa(o.sales7) + " فروش در ۷ روز");
    let ed = "";
    if (HASNT && NE === o.id) {
      const all = NTAG.concat(nn.tags.filter(t => NTAG.indexOf(t) < 0));
      ed = '<div class="ow100-ne"><div class="ow100-f ow100-fw">' + all.map(t => '<button type="button" class="ow100-fc' + (nn.tags.indexOf(t) >= 0 ? " on" : "") + '" data-ow100="tag" data-t="' + E(t) + '">' + E(t) + "</button>").join("") + '</div><textarea class="drv-in" rows="2" maxlength="500" placeholder="مثلاً: قول تخفیف داده‌ام، پیگیری شنبه">' + E(nn.note) + '</textarea><div class="sub-btns"><button type="button" class="drv-b" data-ow100="notesave" data-id="' + E(o.id) + '">ذخیره‌ی یادداشت</button><button type="button" class="drv-b out" data-ow100="notecancel">بستن</button></div></div>';
    }
    return '<div class="ow100-o ' + x[0] + '"><div class="ow100-oh"><b>' + E(o.name) + '</b><span class="hl-c ' + x[0] + '"><i class="ow100-d ' + x[0] + '"></i>' + x[1] + '</span></div>' +
      '<small class="sub-mu">' + (OST[o.state] || "") + (o.plan && o.state !== "trial" && o.state !== "none" ? "، " + PLAN[o.plan] : "") + (o.ends_at && o.state !== "none" ? "، تا " + jd(o.ends_at) : "") + '</small>' + (mt.length || o.last_sale ? '<small class="sub-mu">' + mt.join(" · ") + (o.last_sale ? (mt.length ? " · " : "") + "آخرین فروش " + jd(o.last_sale) : "") + "</small>" : "") +
      (s.why.length ? '<div class="ow100-w">' + s.why.map(w => "<span>" + E(w) + "</span>").join("") + "</div>" : "") +
      (nn.tags.length || nn.note ? '<div class="ow100-nt">' + nn.tags.map(t => '<span class="ow100-tg">' + E(t) + "</span>").join("") + (nn.note ? "<p>" + E(nn.note) + "</p>" : "") + "</div>" : "") + ed +
      '<div class="sub-btns">' + (HASNT ? '<button type="button" class="drv-b out" data-ow100="note" data-id="' + E(o.id) + '">' + (nn.note || nn.tags.length ? "ویرایش یادداشت" : "یادداشت") + "</button>" : "") + '<button type="button" class="drv-b out" data-ow="gr" data-id="' + E(o.id) + '">هدیه‌ی ماه</button><button type="button" class="drv-b out" data-ow="cx" data-id="' + E(o.id) + '" data-n="' + E(o.name) + '">لغو</button></div></div>';
  }).join("");
}
function orgRefresh(el) { const l = el.querySelector("#ow100-ol"); if (l) l.innerHTML = orgItems(el._mo || []); el.querySelectorAll("[data-f]").forEach(c => c.classList.toggle("on", c.dataset.f === OF)); }
function orgCards(orgs, hl, el) {
  const L = mergeOrgs(orgs, hl).map(o => ({ o, s: orgScore(o) })).sort((a, b) => b.s.lv - a.s.lv || String(a.o.name).localeCompare(String(b.o.name), "fa"));
  el._mo = L; NOTES = el._notes || {}; HASNT = !!el._nt;
  if (!L.length) return '<div class="drv-sec"><b class="sub-h">سازمان‌ها</b><div class="sub-mu">هنوز سازمانی ثبت نشده.</div></div>';
  return '<div class="drv-sec"><b class="sub-h">سازمان‌ها</b><input type="search" id="ow100-q" class="drv-in ow100-q" placeholder="جست‌وجوی نام، برچسب یا یادداشت…" value="' + E(OQ) + '" autocomplete="off" enterkeyhint="search">' +
    '<div class="ow100-f" role="group" aria-label="فیلتر وضعیت">' + OFL.map(f => '<button type="button" class="ow100-fc' + (f[0] === OF ? " on" : "") + '" data-ow100="flt" data-f="' + f[0] + '">' + f[1] + "</button>").join("") + '</div><div id="ow100-ol">' + orgItems(L) + "</div></div>";
}
const mil = r => { const t = Math.round((+r || 0) / 10); return t >= 1e6 ? fa(Math.round(t / 1e5) / 10) + " میلیون" : fa(t); };
function attention(orgs, hl) {
  const A = [];
  if (hl && hl.pending_pay > 0) A.push(["bad", fa(hl.pending_pay) + " پرداخت منتظر تأیید توست", hl.oldest_pay ? "قدیمی‌ترین: " + jd(hl.oldest_pay) : "", "pay"]);
  mergeOrgs(orgs, hl).map(o => ({ o, s: orgScore(o) })).filter(x => x.s.lv > 0).sort((a, b) => b.s.lv - a.s.lv).slice(0, 6)
    .forEach(({ o, s }) => A.push([LV[s.lv][0], o.name, s.why[0] || "", "orgs"]));
  if (hl && hl.errors_24h > 0) A.push(["warn", fa(hl.errors_24h) + " خطا در ۲۴ ساعت گذشته", "جزئیات در تب سلامت", "health"]);
  return A;
}
function homePane(ov, hl, rv, sr) {
  const O = mergeOrgs(ov.orgs, hl), act = O.filter(o => o.state === "active").length, tr = O.filter(o => o.state === "trial").length;
  let d = "";
  if (rv) { const a = +rv.last30 || 0, b = +rv.prev30 || 0; d = b > 0 ? (a >= b ? '<span class="ow100-up">▲ ' : '<span class="ow100-dn">▼ ') + fa(Math.round(Math.abs(a - b) / b * 100)) + '٪ نسبت به ۳۰ روز قبل</span>' : (a > 0 ? '<span class="ow100-up">اولین درآمدهای ثبت‌شده</span>' : '<span class="sub-mu">هنوز پرداخت تأییدشده‌ای نیست</span>'); }
  const A = attention(ov.orgs, hl);
  return '<div class="ow100-hero"><small>درآمد اشتراک، ۳۰ روز اخیر</small><b>' + (rv ? mil(rv.last30) + " <em>تومان</em>" : "—") + "</b>" + (rv ? d : '<span class="sub-mu">برای نمایش درآمد، SQL نسخه‌ی ۱۰۰ لازم است</span>') + "</div>" +
    '<div class="ow100-k"><button type="button" class="ow100-kt" data-ow100="tab" data-t="orgs"><b>' + fa(act) + "</b><span>سازمان فعال" + (tr ? " · " + fa(tr) + " دمو" : "") + '</span></button><button type="button" class="ow100-kt' + (hl && hl.pending_pay ? " hot" : "") + '" data-ow100="tab" data-t="pay"><b>' + fa((ov.pending || []).length) + "</b><span>پرداخت منتظر</span></button></div>" +
    '<div class="drv-sec"><b class="sub-h">نیازمند توجه</b>' + (A.length ? A.map(a => '<button type="button" class="ow100-a" data-ow100="tab" data-t="' + a[3] + '"><i class="ow100-d ' + a[0] + '"></i><span><b>' + E(a[1]) + "</b>" + (a[2] ? "<small>" + E(a[2]) + "</small>" : "") + "</span><u>‹</u></button>").join("") : '<div class="sub-mu">همه‌چیز مرتب است؛ موردی برای رسیدگی نیست.</div>') + "</div>" + trends(sr) + aiCard();
}
function badge(k, ov, hl) {
  const n = k === "pay" ? (ov.pending || []).length : k === "health" ? ((hl && hl.errors_24h) || 0) : k === "orgs" ? mergeOrgs(ov.orgs, hl).filter(o => orgScore(o).lv > 0).length : 0;
  return n ? "<em>" + (n > 99 ? "۹۹+" : fa(n)) + "</em>" : "";
}
function shell(sec, ov, hl, rv, sr) {
  const ks = Object.keys(OT);
  const bar = '<nav class="ow100-tabs" role="tablist" aria-label="بخش‌های پنل مالک">' + ks.map(k => '<button type="button" role="tab" class="ow100-t' + (k === OTAB ? " on" : "") + '" data-ow100="tab" data-t="' + k + '" aria-selected="' + (k === OTAB) + '"><i>' + OT[k][1] + "</i><span>" + OT[k][0] + "</span>" + badge(k, ov, hl) + "</button>").join("") + "</nav>";
  return '<div class="ow100">' + ks.map(k => '<section class="ow100-p" data-p="' + k + '"' + (k === OTAB ? "" : " hidden") + ">" + (k === "home" ? homePane(ov, hl, rv, sr) : k === "set" ? pushCard() + (sec.set || "") : (sec[k] || "")) + "</section>").join("") + bar + "</div>";
}
function otab(el, k) {
  if (!OT[k]) return; OTAB = k;
  el.querySelectorAll(".ow100-p").forEach(s => { s.hidden = s.dataset.p !== k; });
  el.querySelectorAll(".ow100-t").forEach(b => { const on = b.dataset.t === k; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  const sc = document.getElementById("own98"); if (sc) sc.scrollTop = 0; else { try { el.scrollIntoView({ block: "start" }); } catch (e) {} }
}
/* ---------- v102: نمودار روند، یادداشت سازمان، دستیار ---------- */
const NTAG = ["مشتری پایلوت", "پیگیری", "تخفیف داده‌ام", "VIP", "پرداخت دیررس"];
const JM = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const jym = d => { const p = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", { year: "numeric", month: "numeric" }).formatToParts(d); return [+p.find(x => x.type === "year").value, +p.find(x => x.type === "month").value]; };
function months6() { const out = []; let [y, m] = jym(new Date()); for (let i = 0; i < 6; i++) { out.unshift({ y, m, k: y * 12 + m, pay: 0, orgs: 0 }); m--; if (m < 1) { m = 12; y--; } } return out; }
function barChart(M, key, fmt, title) {
  const mx = Math.max.apply(null, M.map(b => b[key]).concat([0]));
  return '<div class="ow100-ch"><b>' + title + '</b><div class="ow100-cb" role="img" aria-label="' + E(title + ": " + M.map(b => JM[b.m - 1] + " " + fmt(b[key])).join("، ")) + '">' +
    M.map(b => '<div class="ow100-cc"><span class="ow100-cv">' + (b[key] ? fmt(b[key]) : "") + '</span><div class="ow100-bw"><i style="height:' + (mx ? Math.max(4, Math.round(b[key] / mx * 100)) : 4) + '%"' + (b[key] ? "" : ' class="z"') + "></i></div><small>" + JM[b.m - 1] + "</small></div>").join("") + "</div>" +
    (mx ? "" : '<small class="sub-mu">هنوز داده‌ای برای نمایش نیست.</small>') + "</div>";
}
function trends(sr) {
  if (!sr) return "";
  const M = months6(), by = {}; M.forEach(b => { by[b.k] = b; });
  (sr.pay || []).forEach(r => { const [y, m] = jym(new Date(r.t)), b = by[y * 12 + m]; if (b) b.pay += +r.a || 0; });
  (sr.orgs || []).forEach(r => { const [y, m] = jym(new Date(r.t)), b = by[y * 12 + m]; if (b) b.orgs += 1; });
  return '<div class="drv-sec"><b class="sub-h">روند ۶ ماه اخیر</b>' + barChart(M, "pay", v => fa(Math.round(v / 1e6) / 10), "درآمد اشتراک (میلیون تومان)") + barChart(M, "orgs", v => fa(v), "سازمان‌های جدید") + "</div>";
}
const AIQ = ["کدام سازمان‌ها این ماه کم فروختند؟", "چه کسی پرداخت نکرده؟", "امروز اول چه کاری کنم؟"];
function aiCard() {
  return '<div class="drv-sec ow100-ai"><b class="sub-h">✨ دستیار مالک</b><small class="sub-mu">از داده‌ی همین پنل جواب می‌دهد و فقط پیشنهاد می‌دهد؛ خودش هیچ کاری انجام نمی‌دهد.</small><div class="ow100-f ow100-fw">' + AIQ.map(q => '<button type="button" class="ow100-fc" data-ow100="ask" data-q="' + E(q) + '">' + E(q) + "</button>").join("") + '</div><div class="ow100-ar"><input type="text" id="ow100-ai" class="drv-in" maxlength="500" placeholder="سؤالت را بنویس…" enterkeyhint="send" autocomplete="off"><button type="button" class="drv-b" data-ow100="ask">بپرس</button></div><div id="ow100-ao" aria-live="polite"></div></div>';
}
const AIERR = { no_key: "کلید هوش مصنوعی هنوز روی سرور تنظیم نشده (Secret با نام ANTHROPIC_API_KEY در Supabase).", forbidden: "این بخش فقط برای مالک است.", slow_down: "چند ثانیه صبر کن و دوباره بپرس.", llm_failed: "سرویس هوش مصنوعی الان جواب نداد؛ کمی بعد دوباره امتحان کن.", empty: "اول سؤالت را بنویس." };
async function ask(el, q) {
  const inp = el.querySelector("#ow100-ai"), out = el.querySelector("#ow100-ao"); q = String(q || (inp && inp.value) || "").trim(); if (!q || !out) return;
  if (inp) inp.value = q;
  out.innerHTML = '<div class="ow100-aw"><i class="ow100-sp"></i> در حال تحلیل…</div>';
  let r; try { r = await sb.functions.invoke("owner-assistant", { body: { q } }); } catch (e) { r = { error: e }; }
  let d = r && r.data;
  if (r && r.error && r.error.context && typeof r.error.context.json === "function") { try { d = await r.error.context.json(); } catch (e) {} }
  if (!d || d.error || typeof d.answer !== "string") { out.innerHTML = '<div class="ow100-aw warn">' + E(AIERR[d && d.error] || "جوابی نگرفتم؛ دوباره امتحان کن.") + "</div>"; return; }
  const by = {}; (el._mo || []).forEach(x => { by[x.o.id] = x.o.name; });
  out.innerHTML = '<div class="ow100-aa">' + E(d.answer).replace(/\n/g, "<br>") + "</div>" + (d.orgs || []).filter(i => by[i]).map(i => '<button type="button" class="ow100-fc" data-ow100="goorg" data-n="' + E(by[i]) + '">' + E(by[i]) + " ‹</button>").join("") + '<small class="sub-mu">این پاسخ از داده‌ی همین پنل ساخته شده و ممکن است اشتباه باشد؛ قبل از اقدام خودت بررسی کن.</small>';
}
/* ---------- v101: پرداخت‌ها با کشیدن + «برگرداندن» ۵ ثانیه‌ای ---------- */
const DEC = {};
function payCards(pend) {
  const n = pend.length;
  return '<div class="drv-sec"><b class="sub-h">پرداخت‌های در انتظار تأیید' + (n ? " (" + fa(n) + ")" : "") + "</b>" + (n ? '<small class="sub-mu">کارت را به راست بکش = تأیید، به چپ = رد. ۵ ثانیه فرصت برگرداندن داری.</small>' : "") + (n ? pend.map(p => {
    const d = DEC[p.id];
    if (d) return '<div class="ow100-un ' + d.a + '"><span><b>' + (d.a === "ok" ? "تأیید می‌شود" : "رد می‌شود") + "</b><small>" + E(p.org) + " · " + tmn(p.amount_minor) + ' تومان</small></span><button type="button" class="drv-b out" data-ow100="undo" data-id="' + E(p.id) + '">برگرداندن</button><i class="ow100-bar"></i></div>';
    return '<div class="ow100-pw"><span class="ow100-h ok">تأیید ✓</span><span class="ow100-h no">رد ✕</span><div class="ow100-pc" data-id="' + E(p.id) + '"><div class="ow100-amt">' + tmn(p.amount_minor) + " <em>تومان</em></div><b>" + E(p.org) + '</b><small class="sub-mu">' + PLAN[p.plan] + "، " + fa(p.months) + " ماه" + (p.code ? "، کد " + E(p.code) : "") + "، " + jd(p.at) + '</small><div class="sub-btns"><button type="button" class="drv-b" data-ow100="dec" data-a="ok" data-id="' + E(p.id) + '">تأیید</button><button type="button" class="drv-b out" data-ow100="dec" data-a="no" data-id="' + E(p.id) + '">رد</button></div></div></div>';
  }).join("") : '<small class="sub-mu">موردی نیست.</small>') + "</div>";
}
function decide(el, id, ok) {
  if (DEC[id]) return;
  const tm = setTimeout(async () => {
    try { await rpc("sub_pay_decide", { p_id: id, p_approve: ok }); toast(ok ? "تأیید شد و اشتراک فعال شد" : "رد شد"); }
    catch (e) { toast(ERR(e)); }
    delete DEC[id]; await owRender(el);
  }, 5000);
  DEC[id] = { a: ok ? "ok" : "no", tm };
  owRender(el);
}
let SW = null;
function swipeInit(el) {
  if (el._sw) return; el._sw = true;
  const reset = () => { if (SW) { SW.c.style.transform = ""; if (SW.c.parentNode) SW.c.parentNode.dataset.s = ""; } SW = null; };
  el.addEventListener("pointerdown", e => { const c = e.target.closest(".ow100-pc"); if (!c || e.target.closest("button")) return; SW = { c, x: e.clientX, y: e.clientY, dx: 0, lock: false }; });
  el.addEventListener("pointermove", e => {
    if (!SW) return; const dx = e.clientX - SW.x, dy = e.clientY - SW.y;
    if (!SW.lock) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { SW = null; return; } if (Math.abs(dx) > 8) { SW.lock = true; try { SW.c.setPointerCapture(e.pointerId); } catch (x) {} } }
    if (SW && SW.lock) { SW.dx = dx; SW.c.style.transform = "translateX(" + dx + "px)"; SW.c.parentNode.dataset.s = dx > 70 ? "ok" : dx < -70 ? "no" : ""; }
  });
  el.addEventListener("pointerup", () => { if (!SW) return; const c = SW.c, dx = SW.dx, id = c.dataset.id; reset(); if (Math.abs(dx) >= 110) decide(el, id, dx > 0); });
  el.addEventListener("pointercancel", reset);
}
/* ---------- v101: اعلان مالک ---------- */
function pushCard() {
  return '<div class="drv-sec"><b class="sub-h">اعلان‌های مالک</b><small class="sub-mu">وقتی پرداخت تازه‌ای منتظر تأیید است، سازمان جدید ثبت می‌شود یا خطای تازه‌ای در اپ رخ می‌دهد (حداکثر هر ۳ ساعت یک‌بار) خبر می‌گیری؛ حتی وقتی اپ بسته است.</small><div id="ow100-np"><small class="sub-mu">در حال بررسی…</small></div></div>';
}
async function pushStatus(el) {
  const x = el.querySelector("#ow100-np"); if (!x) return; const np = window.NT_PUSH;
  if (!np || !("Notification" in window) || !np.ok()) { x.innerHTML = '<small class="sub-mu">این مرورگر اعلان پس‌زمینه را پشتیبانی نمی‌کند. روی iPhone اپ را به صفحه‌ی اصلی اضافه کن.</small>'; return; }
  const on = await np.has();
  x.innerHTML = on ? '<span class="hl-c ok"><i class="ow100-d ok"></i>روی این دستگاه فعال است</span>' : (Notification.permission === "denied" ? '<small class="sub-mu">اجازه‌ی اعلان در مرورگر بسته است؛ از تنظیمات سایت بازش کن.</small>' : '<button type="button" class="drv-b wide" data-ow100="pushon">فعال‌سازی اعلان روی این دستگاه</button>');
}
async function o100(el, t) {
  const a = t.dataset.ow100;
  if (a === "tab") return otab(el, t.dataset.t);
  if (a === "flt") { OF = t.dataset.f; return orgRefresh(el); }
  if (a === "note") { NE = NE === t.dataset.id ? "" : t.dataset.id; return orgRefresh(el); }
  if (a === "notecancel") { NE = ""; return orgRefresh(el); }
  if (a === "tag") return t.classList.toggle("on");
  if (a === "notesave") {
    const box = t.closest(".ow100-ne"), tags = [].map.call(box.querySelectorAll(".ow100-fc.on"), b => b.dataset.t), note = box.querySelector("textarea").value; t.disabled = true;
    try { await rpc("owner_note_set", { p_org: t.dataset.id, p_note: note, p_tags: tags }); toast("یادداشت ذخیره شد"); NE = ""; await owRender(el); } catch (e) { toast(ERR(e)); t.disabled = false; } return;
  }
  if (a === "ask") return ask(el, t.dataset.q);
  if (a === "goorg") { OQ = t.dataset.n; OF = "all"; otab(el, "orgs"); const q = el.querySelector("#ow100-q"); if (q) q.value = OQ; return orgRefresh(el); }
  if (a === "dec") return decide(el, t.dataset.id, t.dataset.a === "ok");
  if (a === "undo") { const d = DEC[t.dataset.id]; if (d) { clearTimeout(d.tm); delete DEC[t.dataset.id]; toast("برگردانده شد؛ هیچ تغییری ثبت نشد"); await owRender(el); } return; }
  if (a === "pushon") { t.disabled = true; try { await window.NT_PUSH.on(); } catch (e) { toast("فعال‌سازی ناموفق بود"); } return pushStatus(el); }
}
async function owRender(el){
  let ov, cl, hl, rv, sr, nt; try { [ov, cl, hl, rv, sr, nt] = await Promise.all([rpc("sub_owner_overview"), rpc("sub_code_list"), rpc("owner_health").catch(() => null), rpc("owner_revenue").catch(() => null), rpc("owner_series").catch(() => null), rpc("owner_notes_list").catch(() => null)]); } catch (e) { el.innerHTML = NEED_SQL(e) ? SQLMSG : '<div class="sub">' + E(ERR(e)) + '</div>'; return; }
  el._orgs = ov.orgs || [];
  el._notes = nt || {}; el._nt = !!nt;
  const sec = {}; let h = ""; const cut = k => { sec[k] = (sec[k] || "") + h; h = ""; }; sec.health = healthCard(hl);
  h = '<div class="drv-sec"><div class="drv-sw"><div><b>قفل سراسری اشتراک</b><small>' + (ov.lock_on ? "روشن: سازمان‌های بدون اشتراک و دموی تمام‌شده قفل می‌شوند" : "خاموش: هیچ سازمانی قفل نمی‌شود") + '</small></div><button type="button" class="drv-t" role="switch" aria-checked="' + !!ov.lock_on + '" data-ow="lock" aria-label="قفل سراسری"><i></i></button></div><small class="sub-mu">اول برای آراستین کد بساز و فعال کن، بعد قفل را روشن کن.</small></div>'; cut("set");
  h += '<div class="drv-sec"><b class="sub-h">متن پرداخت (شماره کارت و نام صاحب کارت)</b><textarea class="drv-in" id="ow-info" rows="2" maxlength="400" placeholder="مثلاً: ۶۰۳۷-xxxx-xxxx-xxxx به نام ...">' + E(ov.pay_info || "") + '</textarea><button type="button" class="drv-b out wide" data-ow="info">ذخیره‌ی متن پرداخت</button></div>'; cut("set");
  const pend = ov.pending || [];
  h += payCards(pend); cut("pay");
  h += '<div class="drv-sec"><b class="sub-h">ساخت کد تازه</b>' +
    '<div class="sub-row"><label class="drv-f"><span>سازمان</span><select class="drv-in" id="ow-org"><option value="">همه‌ی سازمان‌ها</option>' + el._orgs.map(o => '<option value="' + E(o.id) + '">' + E(o.name) + '</option>').join("") + '</select></label>' +
    '<label class="drv-f"><span>نوع کد</span><select class="drv-in" id="ow-kind"><option value="free">اشتراک رایگان</option><option value="pct">تخفیف درصدی</option><option value="amt">تخفیف مبلغی</option></select></label></div>' +
    '<div class="sub-row"><label class="drv-f"><span id="ow-vl">مدت (ماه)</span><input class="drv-in" id="ow-val" inputmode="numeric" value="12"></label>' +
    '<label class="drv-f"><span>پلن</span><select class="drv-in" id="ow-plan"><option value="pro">حرفه‌ای</option><option value="basic">پایه</option></select></label></div>' +
    '<div class="sub-row"><label class="drv-f"><span>تعداد استفاده</span><input class="drv-in" id="ow-max" inputmode="numeric" value="1"></label>' +
    '<label class="drv-f"><span>انقضا (روز)</span><input class="drv-in" id="ow-days" inputmode="numeric" value="30"></label></div>' +
    '<button type="button" class="drv-b wide" data-ow="mk">ساخت کد</button><div id="ow-new" class="sub-mu"></div></div>'; cut("pay");
  const cs = cl || [];
  h += '<div class="drv-sec"><b class="sub-h">کدها</b>' + (cs.length ? cs.map(c => '<div class="sub-li"><span><code class="sub-code">' + E(c.code) + '</code><br><small class="sub-mu">' + E(codeDesc(c)) + '<br>استفاده: ' + fa(c.used) + ' از ' + fa(c.max) + (c.expires_at ? "، تا " + jd(c.expires_at) : "") + '</small></span><span class="sub-btns"><span class="sub-ch ' + (!c.active ? "bad" : c.used >= c.max ? "" : "ok") + '">' + (!c.active ? "غیرفعال" : c.used >= c.max ? "استفاده شد" : "فعال") + '</span><button type="button" class="drv-b out" data-ow="cp" data-c="' + E(c.code) + '">کپی</button><button type="button" class="drv-b out" data-ow="tg" data-c="' + E(c.code) + '" data-a="' + (c.active ? 0 : 1) + '">' + (c.active ? "غیرفعال" : "فعال") + '</button></span></div>').join("") : '<small class="sub-mu">هنوز کدی نساخته‌ای.</small>') + '</div>'; cut("pay");
  sec.orgs = orgCards(el._orgs, hl, el);

  el.innerHTML = shell(sec, ov, hl, rv, sr); swipeInit(el); pushStatus(el);
  const k = el.querySelector("#ow-kind"); if (k) k.onchange = () => { const t = k.value; el.querySelector("#ow-vl").textContent = t === "free" ? "مدت (ماه)" : t === "pct" ? "درصد تخفیف" : "مبلغ تخفیف (تومان)"; el.querySelector("#ow-val").value = t === "free" ? 12 : t === "pct" ? 20 : 1000000; };
}
async function owClick(el, b){
  const a = b.dataset.ow, g = id => { const x = el.querySelector("#" + id); return x ? x.value : ""; };
  const run = async fn => { b.disabled = true; try { await fn(); } catch (e) { toast(ERR(e)); } b.disabled = false; };
  if (a === "lock") {
    const on = b.getAttribute("aria-checked") !== "true";
    if (on && !confirm("قفل روشن شود؟ سازمان‌هایی که اشتراک یا دموی فعال ندارند، بخش‌های حرفه‌ای‌شان قفل می‌شود.")) return;
    return run(async () => { await rpc("sub_lock_set", { p_on: on }); toast(on ? "قفل روشن شد" : "قفل خاموش شد"); await owRender(el); });
  }
  if (a === "info") return run(async () => { await rpc("sub_pay_info_set", { p_text: g("ow-info") }); toast("ذخیره شد"); });
  if (a === "ok" || a === "no") return run(async () => { await rpc("sub_pay_decide", { p_id: b.dataset.id, p_approve: a === "ok" }); toast(a === "ok" ? "تأیید شد و اشتراک فعال شد" : "رد شد"); await owRender(el); });
  if (a === "tg") return run(async () => { await rpc("sub_code_set_active", { p_code: b.dataset.c, p_active: b.dataset.a === "1" }); await owRender(el); });
  if (a === "cp") { try { await navigator.clipboard.writeText(b.dataset.c); b.textContent = "کپی شد"; } catch (e) { b.textContent = "دستی کپی کن"; } return; }
  if (a === "cx") {
    if (!await UI.confirm("اشتراک و دموی «" + b.dataset.n + "» همین الان تمام شود؟ با «هدیه‌ی ماه» می‌توانی دوباره فعالش کنی.")) return;
    return run(async () => { await rpc("sub_org_cancel", { p_org: b.dataset.id }); toast("اشتراک لغو شد"); await owRender(el); });
  }
  if (a === "gr") {
    const m = parseInt(dg(prompt("چند ماه هدیه بدهم؟ (۱ تا ۳۶)", "1") || ""), 10); if (!(m >= 1 && m <= 36)) return;
    return run(async () => { await rpc("sub_org_grant", { p_org: b.dataset.id, p_plan: "pro", p_months: m }); toast(fa(m) + " ماه پلن حرفه‌ای اضافه شد"); await owRender(el); });
  }
  if (a === "mk") {
    const kind = g("ow-kind"); let val = parseInt(dg(g("ow-val")), 10); if (!(val > 0)) return toast("مقدار کد را درست بنویس.");
    if (kind === "amt") val = val * 10;
    if (kind === "pct" && val > 100) return toast("درصد حداکثر ۱۰۰ است.");
    if (kind === "free" && val > 36) return toast("مدت حداکثر ۳۶ ماه است.");
    return run(async () => {
      const c = await rpc("sub_code_create", { p_kind: kind, p_value: val, p_plan: g("ow-plan"), p_org: g("ow-org") || null, p_max_uses: parseInt(dg(g("ow-max")), 10) || 1, p_days: parseInt(dg(g("ow-days")), 10) || 30, p_note: "" });
      await owRender(el); const n = el.querySelector("#ow-new"); if (n) n.innerHTML = 'کد ساخته شد: <code class="sub-code">' + E(c) + '</code>. همین را برای مدیر بفرست.'; toast("کد ساخته شد: " + c);
    });
  }
}
function owner(el){
  if (!el._wired) { el._wired = true; el.addEventListener("click", ev => { const t = ev.target.closest("[data-ow100]"); if (t) return o100(el, t); const b = ev.target.closest("[data-ow]"); if (b) owClick(el, b); }); }
  if (!el._kd) { el._kd = true; el.addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target.id === "ow100-ai") { ev.preventDefault(); ask(el); } }); }
  if (!el._in) { el._in = true; el.addEventListener("input", ev => { if (ev.target.id === "ow100-q") { OQ = ev.target.value; orgRefresh(el); } }); }
  return owRender(el);
}

window.SUB = { load, owner, probe, isOwner: () => OWN === true };
})();
