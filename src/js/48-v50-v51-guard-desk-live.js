
/* ===== v51 روی پایه‌ی v50: قفل میز حراست + حالت شلوغی ===== */
/* ===== v50: داشبورد زنده، حسابداری، حراست سرور (روی دیتابیس موجود؛ بدون تغییر SQL) ===== */
(function(){
"use strict";
const fa = v => Number(v || 0).toLocaleString("fa-IR");
const R = v => fa(Math.round(Number(v) || 0)) + " ریال";
const E = s => esc(s);
const dg = v => String(v == null ? "" : v).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g, ".").replace(/[,٬،\s]/g, "");
const pc = (a, b) => b ? Math.round(a * 100 / b) : 0;
const GERR = { code_used: "این کد برای فرد دیگری استفاده شده؛ کد دیگری بزن.", bad_code: "کد باید ۴ تا ۸ رقم و فقط عدد باشد.", bad_name: "اسم باید بین ۲ تا ۴۰ حرف باشد.", too_many: "حداکثر ۳۰ نفر حراست.", forbidden: "این کار فقط برای مدیر سازمان است.", auth: "دوباره وارد حساب شو.", bad_branch: "بخش درست نیست.", notfound: "این فرد پیدا نشد." };
const ERR = e => {
  if (e && e.gcode) return GERR[e.gcode] || "انجام نشد؛ کمی بعد دوباره امتحان کن.";
  const s = String((e && e.message) || e || "");
  if (/Not authorized/.test(s)) return "برای این کار دسترسی ندارید.";
  if (/Period not finished/.test(s)) return "این ماه هنوز تمام نشده؛ بعد از پایان ماه می‌شود آن را بست.";
  if (/Period too long|Invalid period/.test(s)) return "بازه‌ی انتخاب‌شده درست نیست.";
  if (/PIN must be 4/.test(s)) return "کد باید ۴ رقم باشد.";
  if (/PIN required/.test(s)) return "برای نفر جدید کد ۴ رقمی لازم است.";
  if (/Invalid name/.test(s)) return "اسم باید بین ۲ تا ۴۰ حرف باشد.";
  if (/Too many guards/.test(s)) return "حداکثر ۳۰ نفر حراست.";
  if (/Only a seller/.test(s)) return "فقط مشاور فروش را می‌شود میز حراست کرد.";
  if (/Invalid description/.test(s)) return "توضیح حادثه باید حداقل ۳ حرف باشد.";
  if (/Invalid photo/.test(s)) return "عکس خیلی بزرگ است یا فرمت درستی ندارد.";
  if (/Invalid tier/.test(s)) return "هر پله باید مبلغ و درصدی بین ۰ تا ۱۰۰ داشته باشد.";
  if (/Door name used/.test(s)) return "این اسم برای درب دیگری استفاده شده.";
  if (/Too many doors/.test(s)) return "حداکثر ۲۰ درب.";
  if (/Door not found/.test(s)) return "این درب پیدا نشد.";
  return "خطا؛ کمی بعد دوباره امتحان کن.";
};
async function rpc(name, args){ const r = await sb.rpc(name, args || {}); if (r.error) throw r.error; return r.data; }
const tmf = t => new Date(t).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
const dtf = t => { try { return repJ(new Date(t)) + " " + tmf(t); } catch (e) { return ""; } };
const ymd = d => d.getFullYear() + "-" + rp2(d.getMonth() + 1) + "-" + rp2(d.getDate());
const REASON = { size: "سایز نبود", price: "گران بود", notfound: "پیدا نکرد", looking: "فقط دیدن", other: "سایر", none: "بدون دلیل" };
const CAT = { theft: "سرقت", conflict: "درگیری", damage: "خسارت", medical: "پزشکی", suspicious: "مشکوک", other: "سایر" };
const SEV = { low: "کم", normal: "عادی", high: "مهم" };
const STS = { open: "باز", seen: "دیده‌شده", resolved: "رفع‌شده" };

/* ---------- ساختار کلی ---------- */
const LOAD = {};
function section(key, title, loader, o, m){
  LOAD[key] = loader;
  return acc(key, title, '<div class="v50b" data-k="' + E(key) + '" data-org="' + E(m.organization_id) + '" data-role="' + E(m.role) + '"><div class="sub">در حال دریافت…</div></div>', o);
}
function box(){
  let b = $("v50-card"); if (b) return b;
  const h = $("hz-card"); if (!h) return null;
  b = document.createElement("div"); b.id = "v50-card"; h.insertAdjacentElement("afterend", b);
  b.addEventListener("toggle", ev => { const d = ev.target, k = d && d.dataset && d.dataset.key; if (!k) return; if (d.open) { OPEN.add(k); kick(d); } else OPEN.delete(k); }, true);
  return b;
}
function kick(d){
  const el = d.querySelector && d.querySelector(".v50b"); if (!el || el._busy || !LOAD[el.dataset.k]) return;
  el._busy = true;
  Promise.resolve().then(() => LOAD[el.dataset.k](el)).catch(e => { el.innerHTML = '<div class="sub">' + E(ERR(e)) + '</div>'; }).then(() => { el._busy = false; });
}
let DEV_T = 0, DEV = null;
async function deviceCheck(b){
  const slot = $("v50-gd"); if (!slot) return;
  if (!(MY_ORGS || []).some(m => m.role === "seller")) { slot.innerHTML = ""; return; }
  try {
    if (!DEV_T || Date.now() - DEV_T > 60000) { const d = await rpc("my_gate_device"); DEV = d && d[0] || null; DEV_T = Date.now(); }
  } catch (e) { return; }
  slot.innerHTML = DEV ? '<div class="glass panel"><div class="org-sub">میز حراست</div><div class="sub">این حساب میز حراست' + (DEV.branch_name ? ' ' + E(DEV.branch_name) : "") + ' است. ثبت ورود و خروج و گزارش حادثه با کد خود حراست انجام می‌شود.</div><button type="button" class="btn" data-v50="gd-open">ورود به حالت حراست</button></div>' : "";
}
function v50Render(){
  const b = box(); if (!b) return;
  if (typeof USER === "undefined" || !USER) { b.innerHTML = ""; delete b.dataset.sig; return; }
  const list = (MY_ORGS || []).filter(m => m.status === "approved");
  if (window.SUB) SUB.probe();
  const sig = JSON.stringify(list.map(m => [m.organization_id, m.role, m.membership_id])) + (window.SUB && SUB.isOwner() ? "|own" : "");
  if (b.dataset.sig === sig) { deviceCheck(b); return; }
  b.dataset.sig = sig;
  let h = '<div id="v50-gd"></div>';
  list.forEach(m => {
    const r = m.role, O = m.organization_id, adm = r === "organization_admin", mg = adm || r === "area_manager" || r === "branch_manager", fin = adm || r === "accountant";
    let s = "";
    if (adm && window.OPS79) s += section("ops-" + O, "کارهای امروز، پشتیبان و مشتری‌ها", el => OPS79.ops(el), { open: true }, m);
    if (adm && window.INV) s += section("st-" + O, "راه‌اندازی و دعوت (لینک، QR، تأیید افراد)", el => INV.setup(el), {}, m);
    if (mg) s += section("lv-" + O, "داشبورد زنده امروز", liveLoad, { open: true }, m);
    if (fin) s += section("fn-" + O, "حسابداری: مغایرت‌گیری، بستن ماه، پورسانت پلکانی", finLoad, {}, m);
    if (mg) s += section("gt-" + O, "گزارش حراست و هشدارها", gateLoad, {}, m);
    if (mg) s += section("gi-" + O, "حوادث حراست", incLoad, {}, m);
    if (adm) s += section("gv-" + O, "فاکتورهای ثبت‌شده توسط حراست (تطبیق با فروش)", gateInvLoad, {}, m);
    if (adm || r === "accountant") s += section("dv-" + O, "راننده‌ها: گزارش، تسویه و دفتر", el => (window.DRV ? DRV.load(el) : (el.innerHTML = "")), {}, m);
    if (adm) s += section("ga-" + O, "مدیریت حراست (میز و افراد)", gateAdminLoad, {}, m);
    if ((adm || r === "accountant") && window.ACC87) s += section("ac-" + O, "اتصال به نرم‌افزار حسابداری (شاتوت و …)", el => ACC87.load(el), {}, m);
    if (adm && window.FT84) s += section("ft-" + O, "قابلیت‌ها (روشن و خاموش کردن بخش‌ها)", el => FT84.load(el), {}, m);
    if (adm && window.PL93) s += section("pl-" + O, "قوانین سازمان (حذف فروش توسط فروشنده)", el => PL93.load(el), {}, m);
    if (adm && window.SUB) s += section("sb-" + O, "اشتراک و پرداخت", el => SUB.load(el), {}, m);
    if (adm && window.SUB && SUB.isOwner()) s += section("ow-" + O, "پنل مالک: کد، پرداخت‌ها و قفل", el => SUB.owner(el), {}, m);
    if (adm) s += section("au-" + O, "سابقه تغییرات فروش", auditLoad, {}, m);
    if (s) h += '<div class="glass panel org-card"><div class="oh"><div class="oh-av">' + E((m.organization_name || "؟").trim().charAt(0)) + '</div><div class="oh-b"><h2>' + E(m.organization_name) + '</h2><span class="rolechip">' + E(ROLE_FA[r] || r) + '</span></div></div>' + s + '</div>';
  });
  b.innerHTML = h;
  b.querySelectorAll("details[open]").forEach(kick);
  deviceCheck(b);
}
const _hz = window.hzRender;
window.hzRender = function(){ try { if (_hz) _hz.apply(this, arguments); } catch (e) {} try { v50Render(); } catch (e) { if (window.__dbg) window.__dbg("v50: " + e.message); } };
const liveTick = () => { if (document.hidden) return; document.querySelectorAll('#v50-card details[open] .v50b[data-k^="lv-"]').forEach(el => { if (!el._busy) { el._busy = true; Promise.resolve(liveLoad(el)).catch(() => {}).then(() => { el._busy = false; }); } }); };
setInterval(liveTick, 10000);
document.addEventListener("visibilitychange", liveTick);
window.addEventListener("focus", liveTick);
window.addEventListener("online", liveTick);

/* ---------- ۱) داشبورد زنده ---------- */
async function liveLoad(el){
  const d = await rpc("org_live_dashboard", { p_org: el.dataset.org });
  const t = +d.t_total || 0, ys = +d.y_sofar || 0, ws = +d.w_sofar || 0, br = d.branches || [], se = d.sellers || [];
  const dl = (a, b) => b > 0 ? Math.round((a - b) * 100 / b) : null;
  const chip = (l, p) => '<div><small>' + l + '</small><b class="' + (p == null ? "" : p >= 0 ? "v50-up" : "v50-dn") + '">' + (p == null ? "—" : (p >= 0 ? "▲ " : "▼ ") + fa(Math.abs(p)) + "٪") + '</b></div>';
  const hr = new Date().getHours(), bmax = Math.max.apply(null, [1].concat(br.map(x => +x.total)));
  el.innerHTML =
    '<div class="v50-grid"><div><small>فروش خالص امروز</small><b>' + R(t) + '</b></div><div><small>تعداد فروش امروز</small><b>' + fa(d.t_count) + '</b></div>' +
    chip("نسبت به دیروز (تا همین ساعت)", dl(t, ys)) + chip("نسبت به همین روز هفته‌ی قبل", dl(t, ws)) + '</div>' +
    (ys > 0 && hr >= 12 && t < ys * 0.7 ? '<div class="v50-warn">⚠️ فروش امروز تا همین ساعت ' + fa(100 - pc(t, ys)) + '٪ کمتر از دیروز است.</div>' : "") +
    '<div class="org-sub">بخش‌ها امروز</div>' + (br.length ? br.map(x => '<div class="v50-row" style="display:block"><div style="display:flex;justify-content:space-between"><span>' + E(x.name) + '</span><b>' + R(x.total) + '</b></div><div class="v50-bar"><i style="width:' + Math.max(3, pc(+x.total, bmax)) + '%"></i></div><small class="v50-sm">' + fa(x.count) + ' فروش</small></div>').join("") : '<div class="sub">هنوز فروشی امروز ثبت نشده.</div>') +
    '<div class="org-sub">برترین مشاوران امروز</div>' + (se.length ? se.map((x, i) => '<div class="v50-row"><span>' + fa(i + 1) + '. ' + E(x.name) + '</span><span><b>' + R(x.total) + '</b> <small class="v50-sm">' + fa(x.count) + ' فروش</small></span></div>').join("") : '<div class="sub">—</div>') +
    '<div class="v50-sm" style="margin-top:8px">به‌روزرسانی ' + tmf(Date.now()) + ' · هر ۱۰ ثانیه خودکار <button type="button" class="mini" data-v50="refresh">الان</button></div>';
}

/* ---------- ۲) حسابداری ---------- */
function monthSel(){ const j = jalaliInfo(); let pm = j.jm - 1, py = j.jy; if (pm < 1) { pm = 12; py--; } return { pm, py, j }; }
function range(el){
  const per = repPeriod(+el.querySelector(".v50-y").value, +el.querySelector(".v50-m").value), l = per.last;
  return { per, from: per.fromD, to: ymd(l) };
}
async function finLoad(el){
  const O = el.dataset.org, adm = el.dataset.role === "organization_admin", s = monthSel();
  el.innerHTML = '<div class="sub">ماه شمسی را انتخاب کن؛ پیش‌فرض ماه گذشته است.</div>' +
    '<div class="v50-ctl"><select class="v50-m" aria-label="ماه">' + repMonthOpts(s.pm) + '</select><select class="v50-y" aria-label="سال">' + repYearOpts(s.j.jy) + '</select></div>' +
    '<div class="v50-ctl"><button type="button" class="btn" data-v50="rec">مغایرت‌گیری</button><button type="button" class="btn" data-v50="close">بستن این ماه</button></div>' +
    '<div class="v50-rec"></div><div class="org-sub">ماه‌های بسته‌شده</div><div class="v50-locks"><div class="sub">…</div></div>' +
    '<div class="org-sub">پورسانت پلکانی</div><div class="v50-tiers"><div class="sub">…</div></div>';
  el.querySelector(".v50-y").value = String(s.py);
  await Promise.all([locksLoad(el, adm), tiersLoad(el, adm)]);
}
async function locksLoad(el, adm){
  const L = await rpc("list_period_locks", { p_org: el.dataset.org }), out = el.querySelector(".v50-locks");
  out.innerHTML = (L && L.length) ? L.map(x => '<div class="v50-row"><span>' + repJ(new Date(x.period_start + "T00:00:00")) + ' تا ' + repJ(new Date(x.period_end + "T00:00:00")) + '<br><small class="v50-sm">' + E(x.closed_by_name || "") + (x.note ? " · " + E(x.note) : "") + '</small></span>' + (adm ? '<button type="button" class="mini" data-v50="reopen" data-id="' + E(x.id) + '">بازکردن</button>' : "") + '</div>').join("") :
    '<div class="sub">هنوز ماهی بسته نشده. بعد از بستن، ثبت و ویرایش و حذف فروش در آن ماه ممکن نیست.</div>';
}
async function tiersLoad(el, adm){
  const T = await rpc("get_commission_tiers", { p_org: el.dataset.org }), out = el.querySelector(".v50-tiers");
  const row = (mn, p) => '<div class="row2 v50-tr"><input class="ltr v50-tmin" inputmode="numeric" placeholder="از فروش خالص (ریال)" value="' + (mn === "" ? "" : E(fa(mn).replace(/٬/g, ","))) + '"' + (adm ? "" : " disabled") + '><input class="ltr v50-tpc" inputmode="decimal" placeholder="درصد" value="' + (p === "" ? "" : E(p)) + '"' + (adm ? "" : " disabled") + '></div>';
  out.innerHTML = '<div class="sub">هر پله یعنی «از این مقدار فروش خالص به بالا، این درصد». موقع محاسبه‌ی پاداش، حسابدار با دکمه‌ی «پیشنهاد پلکانی» درصد را می‌گیرد.</div>' +
    '<div class="v50-tl">' + ((T && T.length) ? T.map(x => row(x.min_minor, x.percent)).join("") : (adm ? row("", "") : '<div class="sub">پله‌ای تعریف نشده است.</div>')) + '</div>' +
    (adm ? '<div class="v50-ctl"><button type="button" class="mini" data-v50="tadd">+ پله</button><button type="button" class="btn" data-v50="tsave">ذخیره‌ی پله‌ها</button></div>' : "");
  out._row = row;
}
async function doRec(el){
  const r = range(el), out = el.querySelector(".v50-rec"); out.innerHTML = '<div class="sub">در حال محاسبه…</div>';
  const d = await rpc("org_reconcile", { p_org: el.dataset.org, p_from: r.from, p_to: r.to }), rows = d.rows || [];
  const unc = +d.unconfirmed_count || 0, aw = +d.awaiting_bonuses || 0;
  out.innerHTML = '<div class="org-sub">' + E(r.per.label) + '</div><div class="v50-grid"><div><small>فروش خالص</small><b>' + R(d.net) + '</b></div><div><small>پورسانت پرداخت‌شده</small><b>' + R(d.paid) + '</b></div><div><small>تأییدشده توسط مشاور</small><b>' + R(d.confirmed) + '</b></div><div><small>پرداخت تأییدنشده</small><b>' + fa(unc) + ' مورد</b></div></div>' +
    (unc || aw ? '<div class="v50-warn">' + (unc ? fa(unc) + ' پرداخت هنوز توسط مشاور تأیید نشده. ' : "") + (aw ? fa(aw) + ' پاداش منتظر حسابدار است.' : "") + '</div>' : '<div class="v50-ok">همه‌ی پرداخت‌ها تأیید شده و پاداشی در انتظار نیست.</div>') +
    (rows.length ? '<div class="rep-wrap"><table class="rep-t"><thead><tr><th>مشاور فروش</th><th>فروش</th><th>خالص</th><th>پرداخت</th><th>تأییدنشده</th></tr></thead><tbody>' + rows.map(x => '<tr><td>' + E(x.name) + '</td><td>' + fa(x.count) + '</td><td>' + fa(Math.round(x.net)) + '</td><td>' + fa(Math.round(x.paid)) + '</td><td>' + fa(x.unconfirmed) + '</td></tr>').join("") + '</tbody></table></div><div class="v50-sm">مبالغ به ریال.</div>' : '<div class="sub">در این ماه فروش یا پرداختی نیست.</div>');
}

/* ---------- ۳) سابقه تغییرات ---------- */
const ACT = { INSERT: "ثبت", UPDATE: "ویرایش", DELETE: "حذف" };
async function auditLoad(el){
  const L = await rpc("org_audit_feed", { p_org: el.dataset.org, p_limit: 60 });
  el.innerHTML = '<div class="sub">آخرین تغییرات فروش‌ها: چه کسی، چه موقع، چه چیزی.</div>' + ((L && L.length) ? L.map(x => {
    const am = x.old_amount != null && x.new_amount != null && x.old_amount !== x.new_amount ? ' · مبلغ ' + fa(x.old_amount) + ' ← ' + fa(x.new_amount) : (x.new_amount != null ? ' · ' + fa(x.new_amount) : (x.old_amount != null ? ' · ' + fa(x.old_amount) : ""));
    const st = x.old_status && x.new_status && x.old_status !== x.new_status ? ' · وضعیت ' + E(x.old_status) + ' ← ' + E(x.new_status) : "";
    return '<div class="v50-row" style="display:block"><b>' + E(ACT[x.action] || x.action) + '</b> · ' + E(x.actor_name || "سیستم") + '<br><small class="v50-sm">' + dtf(x.at) + am + st + (x.description ? ' · ' + E(String(x.description).slice(0, 60)) : "") + '</small></div>';
  }).join("") : '<div class="sub">هنوز تغییری ثبت نشده.</div>');
}

/* ---------- ۴) گزارش حراست برای مدیر ---------- */
let BR_CACHE = {};
async function branchesOf(O){ if (!BR_CACHE[O]) { const r = await sb.from("branches").select("id,name").eq("organization_id", O).order("created_at"); BR_CACHE[O] = r.data || []; } return BR_CACHE[O]; }
async function gateLoad(el){
  const O = el.dataset.org, adm = el.dataset.role === "organization_admin", B = await branchesOf(O);
  if (!el.querySelector(".v50-gr")) {
    el.innerHTML = '<div class="v50-ctl"><select class="v50-gro"><option value="0">امروز</option><option value="6">۷ روز اخیر</option><option value="29">۳۰ روز اخیر</option></select><select class="v50-grb">' + (adm ? '<option value="">همه‌ی بخش‌ها</option>' : "") + B.map(b => '<option value="' + E(b.id) + '">' + E(b.name) + '</option>').join("") + '</select><button type="button" class="mini" data-v50="gr">نمایش</button></div><div class="v50-gr"></div>';
  }
  await gateShow(el);
}
function gsum(d){ const o = (+d.out_m || 0) + (+d.out_f || 0), i = (+d.in_m || 0) + (+d.in_f || 0); return { i, o, conv: pc(+d.bought, o), unk: +d.unknown || 0 }; }
async function gateShow(el){
  const O = el.dataset.org, out = el.querySelector(".v50-gr"), n = +el.querySelector(".v50-gro").value, br = el.querySelector(".v50-grb").value || null;
  if (!br && el.dataset.role !== "organization_admin") { out.innerHTML = '<div class="sub">یک بخش را انتخاب کن.</div>'; return; }
  out.innerHTML = '<div class="sub">در حال دریافت…</div>';
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); const from = new Date(t0); from.setDate(from.getDate() - n); const to = new Date(t0); to.setDate(to.getDate() + 1);
  const pf = new Date(from); pf.setDate(pf.getDate() - (n + 1));
  const [d, pv] = await Promise.all([rpc("gate_report", { p_org: O, p_from: from.toISOString(), p_to: to.toISOString(), p_branch: br }), rpc("gate_report", { p_org: O, p_from: pf.toISOString(), p_to: from.toISOString(), p_branch: br }).catch(() => null)]);
  const c = gsum(d), p = pv ? gsum(pv) : null, items = +d.items || 0, bought = +d.bought || 0;
  const hrs = d.hours || [], peak = Math.max.apply(null, [0].concat(hrs.map(h => +h["in"]))), mp = pc(+d.in_m, c.i);
  const warns = [];
  if (p && p.o >= 15 && c.o >= 15 && c.conv < p.conv * 0.7) warns.push("نرخ خرید ٪" + fa(c.conv) + " است و نسبت به دوره‌ی قبل (٪" + fa(p.conv) + ") افت محسوس دارد.");
  if (p && p.i >= 20 && c.i < p.i * 0.7) warns.push("تعداد ورودی‌ها " + fa(100 - pc(c.i, p.i)) + "٪ کمتر از دوره‌ی قبل است.");
  if (c.o >= 10 && c.unk * 100 / c.o > 40) warns.push("برای ٪" + fa(pc(c.unk, c.o)) + " خروجی‌ها «خرید یا نخرید» ثبت نشده؛ از حراست بخواهید ثبت کنند.");
  if (n === 0 && c.i - c.o > 0) warns.push(fa(c.i - c.o) + " نفر طبق ثبت هنوز داخل فروشگاه هستند.");
  out.innerHTML = (warns.length ? warns.map(w => '<div class="v50-warn">⚠️ ' + E(w) + '</div>').join("") : (c.i + c.o ? '<div class="v50-ok">ناهنجاری‌ای دیده نشد.</div>' : "")) +
    '<div class="v50-grid"><div><small>ورود</small><b>' + fa(c.i) + '</b></div><div><small>خروج</small><b>' + fa(c.o) + '</b></div><div><small>خریدار از بین خروجی‌ها</small><b>٪' + fa(c.conv) + '</b></div><div><small>میانگین قلم هر خرید</small><b>' + (items > 0 && bought ? fa(Math.round(items * 10 / bought) / 10) : "—") + '</b></div></div>' +
    (c.i + c.o ? '<div class="org-sub">ورودی ساعت‌به‌ساعت</div><div class="hz-ch">' + (function(){ let lo = 24, hi = -1; hrs.forEach(h => { if (+h["in"] > 0) { lo = Math.min(lo, +h.h); hi = Math.max(hi, +h.h); } }); if (hi < 0) { lo = 9; hi = 21; } const m = {}; hrs.forEach(h => m[+h.h] = +h["in"]); let s = ""; for (let i = lo; i <= hi; i++) s += '<div class="' + (peak && m[i] === peak ? "hz-pk" : "") + '"><span class="t"><i style="height:' + (peak ? Math.max(2, pc(m[i] || 0, peak)) : 2) + '%"></i></span>' + fa(i) + '</div>'; return s; })() + '</div>' +
    '<div class="org-sub">آقا و خانم</div><div class="hz-bar"><i style="width:' + mp + '%"></i></div><div class="sub">آقا ٪' + fa(c.i ? mp : 0) + ' · خانم ٪' + fa(c.i ? 100 - mp : 0) + '</div>' +
    '<div class="org-sub">چرا نخریدند؟</div>' + ((d.reasons || []).length ? d.reasons.map(r => '<div class="v50-row"><span>' + E(REASON[r.reason] || r.reason) + '</span><b>' + fa(r.n) + '</b></div>').join("") : '<div class="sub">دلیلی ثبت نشده.</div>') +
    (n > 0 && (d.days || []).length ? '<div class="org-sub">روز به روز</div><div class="rep-wrap"><table class="rep-t"><thead><tr><th>روز</th><th>ورود</th><th>خروج</th><th>خرید</th></tr></thead><tbody>' + d.days.map(x => '<tr><td>' + repJ(new Date(x.d + "T00:00:00")) + '</td><td>' + fa(x["in"]) + '</td><td>' + fa(x.out) + '</td><td>' + fa(x.bought) + '</td></tr>').join("") + '</tbody></table></div>' : "") +
    ((d.guards || []).length ? '<div class="org-sub">ثبت‌ها به تفکیک حراست</div>' + d.guards.map(g => '<div class="v50-row"><span>' + E(g.name) + '</span><b>' + fa(g.n) + '</b></div>').join("") : "") : '<div class="sub">در این بازه ثبتی نیست.</div>');
}

/* ---------- ۵) حوادث ---------- */
function incForm(adm, B){
  return '<div class="org-sub">ثبت حادثه</div><div class="v50-ctl"><select class="v50-ic">' + Object.keys(CAT).map(k => '<option value="' + k + '">' + CAT[k] + '</option>').join("") + '</select><select class="v50-is"><option value="normal">عادی</option><option value="high">مهم</option><option value="low">کم</option></select>' +
    (adm && B ? '<select class="v50-ib"><option value="">بدون بخش</option>' + B.map(b => '<option value="' + E(b.id) + '">' + E(b.name) + '</option>').join("") + '</select>' : "") + '</div>' +
    '<textarea class="v50-ta v50-id" maxlength="2000" placeholder="چه اتفاقی افتاد؟ (حداقل ۳ حرف)"></textarea><input type="file" class="v50-if" accept="image/*" capture="environment" style="margin-top:8px"><div class="v50-ctl"><button type="button" class="btn" data-v50="isend">ثبت حادثه</button></div>';
}
function shrink(file){
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1280 / Math.max(img.width, img.height)), w = Math.round(img.width * k), h = Math.round(img.height * k), c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, w, h); URL.revokeObjectURL(u); let q = .7, d = c.toDataURL("image/jpeg", q); while (d.length > 380000 && q > .3) { q -= .1; d = c.toDataURL("image/jpeg", q); } d.length > 395000 ? rej(new Error("Invalid photo")) : res(d); };
    img.onerror = () => rej(new Error("Invalid photo")); img.src = u;
  });
}
async function incLoad(el){
  const O = el.dataset.org, adm = el.dataset.role === "organization_admin", L = await rpc("gate_incidents_list", { p_org: O, p_status: null, p_limit: 40 });
  const B = adm ? await branchesOf(O) : null;
  el.innerHTML = ((L && L.length) ? L.map(x => '<div class="v50-row" style="display:block"><b>' + E(CAT[x.category] || x.category) + '</b><span class="v50-tag ' + E(x.severity) + '">' + E(SEV[x.severity] || x.severity) + '</span><span class="v50-tag ' + E(x.status) + '">' + E(STS[x.status] || x.status) + '</span><br>' + E(x.description) + '<br><small class="v50-sm">' + dtf(x.occurred_at) + (x.branch_name ? " · " + E(x.branch_name) : "") + (x.guard_name ? " · " + E(x.guard_name) : "") + (x.resolution_note ? " · نتیجه: " + E(x.resolution_note) : "") + '</small>' +
    '<div class="v50-ph-box"></div><div class="v50-ctl">' + (x.has_photo ? '<button type="button" class="mini" data-v50="iphoto" data-id="' + E(x.id) + '">عکس</button>' : "") + (x.status === "open" ? '<button type="button" class="mini" data-v50="iseen" data-id="' + E(x.id) + '">دیدم</button>' : "") + (x.status !== "resolved" ? '<button type="button" class="mini" data-v50="ires" data-id="' + E(x.id) + '">رفع شد</button>' : "") + '</div></div>').join("") : '<div class="sub">حادثه‌ای ثبت نشده.</div>') + (adm ? incForm(true, B) : "");
}

/* ---------- ۶) مدیریت حراست (مدیر سازمان) ---------- */
async function gateInvLoad(el){
  const L = (await rpc("gate_invoice_checks", { p_org: el.dataset.org, p_limit: 50 })) || [];
  if (!L.length) { el.innerHTML = '<div class="sub">هنوز حراست شماره یا مبلغ فاکتوری ثبت نکرده. اگر فروشگاهتان این را می‌خواهد، از «مدیریت حراست» روشنش کن.</div>'; return; }
  const st = x => x.invoice_no == null ? '<span class="v50-tag">—</span>' : x.invoice_found === false ? '<span class="v50-tag high">فاکتور در فروش‌ها نیست</span>' : x.invoice_match === false ? '<span class="v50-tag high">مبلغ فروش: ' + R(x.sale_amount_minor) + '</span>' : x.invoice_match === true ? '<span class="v50-tag">مطابق ✓</span>' : '<span class="v50-tag">فاکتور هست ✓</span>';
  const bad = L.filter(x => x.invoice_found === false || x.invoice_match === false).length;
  el.innerHTML = (bad ? '<div class="v50-warn">⚠️ ' + fa(bad) + ' مورد از ' + fa(L.length) + ' ثبت اخیر با فروش‌ها نمی‌خواند.</div>' : '<div class="v50-ok">همه‌ی ' + fa(L.length) + ' ثبت اخیر مشکلی ندارند.</div>') +
    '<div class="rep-wrap"><table class="rep-t"><thead><tr><th>زمان</th><th>فاکتور</th><th>مبلغ حراست</th><th>قلم</th><th>حراست</th><th>وضعیت</th></tr></thead><tbody>' +
    L.map(x => '<tr><td>' + E(dtf(x.occurred_at)) + '</td><td>' + (x.invoice_no == null ? "—" : fd(x.invoice_no)) + '</td><td>' + (x.invoice_amount_minor == null ? "—" : R(x.invoice_amount_minor)) + '</td><td>' + (x.items_count ? fa(x.items_count) : "—") + '</td><td>' + E(x.guard_name || "") + (x.door_name ? '<br><small class="v50-sm">' + E(x.door_name) + '</small>' : "") + '</td><td>' + st(x) + '</td></tr>').join("") + '</tbody></table></div>' +
    '<div class="v50-sm" style="margin-top:8px"><button type="button" class="mini" data-v50="refresh">تازه‌سازی</button></div>';
}
async function gadm(body){
  const r = await sb.functions.invoke("guard-admin", { body: body }); let d = r.data;
  if (r.error && r.error.context && r.error.context.json) { try { d = await r.error.context.json(); } catch (e) {} }
  if (!d || !d.ok) { const e = new Error((d && d.error) || "server"); e.gcode = (d && d.error) || "server"; throw e; }
  return d;
}
async function gateAdminLoad(el){
  const O = el.dataset.org, [dev, gd, B, dr, cfg] = await Promise.all([rpc("gate_list_devices", { p_org: O }), rpc("gate_guard_list", { p_org: O }), branchesOf(O), rpc("gate_door_list", { p_org: O }), rpc("gate_settings_get", { p_org: O }).catch(() => null)]);
  const org = (MY_ORGS || []).find(x => x.organization_id === O) || {}, code = org.invite_code || "";
  const hid = new Set((gd || []).map(g => g.membership_id).filter(Boolean)), olds = (dev || []).filter(x => !hid.has(x.membership_id));
  const D = dr || [];
  /* v67: حراست پشت «درب» است نه «بخش». هر سازمان درب‌های خودش را اضافه یا کم می‌کند (فروشگاه: ۲ درب). */
  const doorSel = D.length ? '<div class="v50-ctl"><select class="v50-gb" aria-label="درب"><option value="">همه‌ی درب‌ها</option>' + D.map(d => '<option value="' + E(d.id) + '">' + E(d.name) + '</option>').join("") + '</select></div>' : "";
  /* v68: مدیر تعیین می‌کند حراست هنگام خروجِ خریدار چه چیزهایی را ثبت کند */
  const cf = cfg ? { items: cfg.items !== false, invoice_no: !!cfg.invoice_no, invoice_amount: !!cfg.invoice_amount } : null;
  const cfw = (k, t, sub) => '<label class="g63-sw"><span>' + t + '<small>' + sub + '</small></span><input type="checkbox" data-v50cf="' + k + '"' + (cf[k] ? " checked" : "") + '></label>';
  const cfgHtml = cf ? '<div class="org-sub">اطلاعات ثبت خروجِ خریدار (تعیین توسط مدیریت)</div><div class="sub">وقتی حراست «خریدار» را ثبت می‌کند فقط موارد روشن را وارد می‌کند. هر فروشگاه همان مواردی را روشن کند که حراستش واقعاً کنترل می‌کند؛ اگر همه خاموش باشد فقط ورود، خروج و خرید/نخرید ثبت می‌شود.</div>' +
    cfw("items", "تعداد اقلام", "تعداد قلم‌های خریدشده") + cfw("invoice_no", "شماره فاکتور", "اجباری برای هر خریدار؛ با فروش‌های ثبت‌شده تطبیق داده می‌شود") + cfw("invoice_amount", "مبلغ فاکتور", "اجباری برای هر خریدار؛ با مبلغ فروش مقایسه می‌شود") +
    '<button type="button" class="btn" style="margin-top:8px" data-v50="cfgsave">ذخیره‌ی تنظیمات</button>' : "";
  const doorsHtml = '<div class="org-sub">درب‌های حراست</div>' +
    (D.length ? D.map(d => '<div class="v50-row"><span><b>' + E(d.name) + '</b><br><small class="v50-sm">' + (d.guard_count ? fa(d.guard_count) + " نفر حراست" : "کسی به این درب وصل نیست") + '</small></span><span style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="mini" data-v50="drname" data-id="' + E(d.id) + '" data-n="' + E(d.name) + '">تغییر نام</button><button type="button" class="mini" data-v50="drdel" data-id="' + E(d.id) + '" data-n="' + E(d.name) + '">حذف</button></span></div>').join("")
      : '<div class="sub">هنوز دربی تعریف نشده. هر تعداد درب که سازمان دارد اضافه کن (مثلاً «درب اصلی» و «درب پارکینگ»).</div>') +
    '<div class="row2" style="margin-top:8px"><input class="v50-dn" maxlength="40" autocomplete="off" placeholder="اسم درب (مثلاً درب اصلی)"><button type="button" class="mini" data-v50="dradd">افزودن درب</button></div>';
  el.innerHTML = '<div class="sub">برای هر نفر حراست یک اسم و کد ۴ تا ۸ رقمی بساز و درب او را مشخص کن. او با «کد سازمان» و «کد شخصی» از تب «حراست» در صفحه‌ی ورود اپ (روی هر گوشی) وارد می‌شود و فقط میز حراست را می‌بیند؛ ایمیل و شماره لازم نیست.</div>' +
    '<div class="org-sub">کد سازمان (به حراست بده)</div><div class="code-row"><div class="code-box">' + E(code) + '</div><button type="button" class="mini" data-v50="gcopy" data-code="' + E(code) + '">کپی</button></div>' +
    cfgHtml + doorsHtml +
    '<div class="org-sub">افراد حراست</div>' + ((gd && gd.length) ? gd.map(g => '<div class="v50-row" style="display:block"><span><b>' + E(g.name) + '</b>' + (g.is_active ? "" : ' <span class="v50-tag">غیرفعال</span>') + (g.locked ? ' <span class="v50-tag high">قفل موقت</span>' : "") + (g.has_login ? "" : ' <span class="v50-tag">قدیمی؛ بدون ورود با کد</span>') + '<br><small class="v50-sm">' + E(g.door_name || "همه‌ی درب‌ها") + '</small></span>' +
      (g.has_login ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button type="button" class="mini" data-v50="gcode" data-id="' + E(g.id) + '" data-n="' + E(g.name) + '">تغییر کد</button><button type="button" class="mini" data-v50="gname" data-id="' + E(g.id) + '" data-n="' + E(g.name) + '">تغییر نام</button><button type="button" class="mini" data-v50="gbr" data-id="' + E(g.id) + '" data-n="' + E(g.name) + '">درب</button><button type="button" class="mini" data-v50="gact" data-id="' + E(g.id) + '" data-n="' + E(g.name) + '" data-on="' + (g.is_active ? 0 : 1) + '">' + (g.is_active ? "غیرفعال" : "فعال‌سازی") + '</button></div>' : "") + '</div>').join("") : '<div class="sub">هنوز کسی اضافه نشده.</div>') +
    '<div class="org-sub">افزودن فرد حراست</div><div class="row2"><input class="v50-gn" maxlength="40" autocomplete="off" placeholder="اسم (مثلاً آقای احمدی)"><input class="ltr v50-gp" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="کد ۴ تا ۸ رقم"></div>' +
    doorSel + '<button type="button" class="btn" style="margin-top:8px" data-v50="gadd">ساخت</button>' +
    (olds.length ? '<div class="org-sub">میزهای قدیمی (حساب مشاور فروش)</div>' + olds.map(x => '<div class="v50-row"><span>' + E(x.full_name || "بدون نام") + '<br><small class="v50-sm">' + E(x.branch_name || "بدون بخش") + '</small></span><button type="button" class="mini" data-v50="devoff" data-id="' + E(x.membership_id) + '">حذف میز</button></div>').join("") : "") + legacyBlock(B);
}
/* ---------- انتقال سابقه‌ی قدیمی حراست (ذخیره‌شده روی همین گوشی) به سرور ---------- */
const LRS = { "سایز نبود": "size", "گران بود": "price", "فقط دیدن": "looking" };
function legacyLog(){ try { const x = JSON.parse(localStorage.getItem("hz_v1") || "null"); return (x && Array.isArray(x.log)) ? x.log.filter(e => e && e.t && (e.k === "in" || e.k === "out") && (e.g === "m" || e.g === "f")) : []; } catch (e) { return []; } }
function legacyDev(){ try { let d = localStorage.getItem("hz_dev"); if (!d) { d = crypto.randomUUID(); localStorage.setItem("hz_dev", d); } return d; } catch (e) { return "x"; } }
async function legacyCid(e){
  const str = "hz|" + legacyDev() + "|" + e.t + "|" + e.k + "|" + e.g + "|" + (e.u || "");
  let h = "";
  try { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)); h = Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, "0")).join(""); }
  catch (x) { let a = 5381; for (let i = 0; i < 4; i++) { for (const c of str + i) a = (a * 33 ^ c.charCodeAt(0)) >>> 0; h += a.toString(16).padStart(8, "0"); } h = h.padEnd(32, "0"); }
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-4" + h.slice(13, 16) + "-a" + h.slice(17, 20) + "-" + h.slice(20, 32);
}
function legacyBlock(B){
  const L = legacyLog(); if (!L.length) return "";
  const ts = L.map(e => e.t), a = new Date(Math.min.apply(null, ts)), z = new Date(Math.max.apply(null, ts));
  let done = 0; try { done = +localStorage.getItem("hz_mig") || 0; } catch (e) {}
  return '<div class="org-sub">انتقال سابقه‌ی قدیمی حراست این گوشی</div><div class="sub">روی این گوشی ' + fa(L.length) + ' ثبت قدیمی هست (از ' + E(repJ(a)) + ' تا ' + E(repJ(z)) + ') که فقط روی همین گوشی ذخیره شده. با انتقال، در گزارش‌های سروری هم دیده می‌شود. چند بار زدن دکمه ثبت تکراری نمی‌سازد.</div>' +
    '<div class="v50-ctl"><button type="button" class="mini" data-v50="legacy-go">انتقال به سرور</button></div>' +
    (done ? '<div class="sub">آخرین انتقال کامل: ' + E(dtf(done)) + '</div><button type="button" class="mini" data-v50="legacy-clear">پاک کردن سابقه‌ی قدیمی این گوشی</button>' : "");
}
async function legacyGo(el){
  const L = legacyLog(), O = el.dataset.org, br = null;   /* v67: حراست فقط پشت درب است؛ بخش ندارد */
  if (!L.length) return say("سابقه‌ای روی این گوشی نیست.");
  const rows = [];
  for (const e of L) rows.push({ cid: await legacyCid(e), at: new Date(e.t).toISOString(), type: e.k, gender: e.g, name: e.u || "", bought: e.k === "out" ? (e.b === 1 ? true : e.b === 0 ? false : "") : "", items: e.n || "", reason: LRS[e.r] || "" });
  let ins = 0, skip = 0;
  for (let i = 0; i < rows.length; i += 200) {
    say("در حال انتقال… " + fa(Math.min(i + 200, rows.length)) + " از " + fa(rows.length), "ok");
    const r = await rpc("gate_import_legacy", { p_org: O, p_branch: br, p_events: rows.slice(i, i + 200) });
    ins += +r.inserted || 0; skip += +r.skipped || 0;
  }
  try { localStorage.setItem("hz_mig", String(Date.now())); } catch (e) {}
  sayOk("انتقال تمام شد: " + fa(ins) + " ثبت جدید، " + fa(skip) + " تکراری یا ردشده.");
}

/* ---------- رویدادها ---------- */
const sayOk = t => say(t, "ok");
document.addEventListener("click", async ev => {
  const b = ev.target.closest && ev.target.closest("[data-v50]"), a = b && b.dataset.v50;
  if (!a) return;
  const el = b.closest(".v50b");
  const reload = () => { if (el) { el._busy = false; return Promise.resolve(LOAD[el.dataset.k](el)).catch(() => {}); } };
  b.disabled = true;
  try {
    if (a === "refresh") await reload();
    else if (a === "rec") await doRec(el);
    else if (a === "close") {
      const r = range(el); if (!await UI.confirm("ماه «" + r.per.label + "» بسته شود؟\nبعد از بستن، ثبت و ویرایش و حذف فروش در این ماه ممکن نیست (مدیر سازمان می‌تواند دوباره بازش کند).")) return;
      await rpc("close_period", { p_org: el.dataset.org, p_start: r.from, p_end: r.to, p_note: null }); sayOk("ماه بسته شد."); await locksLoad(el, el.dataset.role === "organization_admin");
    }
    else if (a === "reopen") { if (!await UI.confirm("این ماه دوباره باز شود؟")) return; await rpc("reopen_period", { p_org: el.dataset.org, p_lock: b.dataset.id }); sayOk("ماه باز شد."); await locksLoad(el, true); }
    else if (a === "tadd") { const l = el.querySelector(".v50-tl"), o = el.querySelector(".v50-tiers"); l.insertAdjacentHTML("beforeend", o._row("", "")); }
    else if (a === "tsave") {
      const tiers = []; let bad = false;
      el.querySelectorAll(".v50-tr").forEach(r => { const mn = dg(r.querySelector(".v50-tmin").value), p = dg(r.querySelector(".v50-tpc").value); if (!mn && !p) return; const m = Number(mn), q = Number(p); if (!/^\d+$/.test(mn) || !(q > 0 && q <= 100)) bad = true; else tiers.push({ min_minor: m, percent: q }); });
      if (bad) return say("هر پله باید مبلغ (عدد) و درصدی بین ۰ تا ۱۰۰ داشته باشد.");
      if (new Set(tiers.map(x => x.min_minor)).size !== tiers.length) return say("دو پله نباید مبلغ یکسان داشته باشند.");
      await rpc("set_commission_tiers", { p_org: el.dataset.org, p_tiers: tiers }); sayOk("پله‌ها ذخیره شد."); await tiersLoad(el, true);
    }
    else if (a === "gr") await gateShow(el);
    else if (a === "iphoto") { const box = b.closest(".v50-row").querySelector(".v50-ph-box"); const ph = await rpc("gate_incident_photo", { p_id: b.dataset.id }); box.innerHTML = ph && /^data:image\//.test(ph) ? '<img class="v50-ph" alt="عکس حادثه" src="' + E(ph) + '">' : '<div class="sub">عکسی نیست.</div>'; }
    else if (a === "iseen") { await rpc("gate_incident_update", { p_id: b.dataset.id, p_status: "seen", p_note: null }); await reload(); }
    else if (a === "ires") { const n = await UI.prompt("نتیجه یا توضیح (اختیاری)") ; if (n === null) return; await rpc("gate_incident_update", { p_id: b.dataset.id, p_status: "resolved", p_note: n }); await reload(); }
    else if (a === "isend") {
      const d = el.querySelector(".v50-id").value.trim(), f = el.querySelector(".v50-if").files[0], bs = el.querySelector(".v50-ib");
      if (d.length < 3) return say("توضیح حادثه را بنویس.");
      const photo = f ? await shrink(f) : null;
      await rpc("gate_report_incident", { p_org: el.dataset.org, p_guard: null, p_in: { client_id: crypto.randomUUID(), category: el.querySelector(".v50-ic").value, severity: el.querySelector(".v50-is").value, description: d, photo: photo, branch_id: bs && bs.value || null } });
      sayOk("حادثه ثبت شد."); await reload();
    }
    else if (a === "devon") { const m = el.querySelector(".v50-ds").value; if (!m) return say("اول یک مشاور فروش انتخاب کن."); await rpc("gate_set_device", { p_membership_id: m, p_on: true, p_branch_id: el.querySelector(".v50-db").value || null }); DEV_T = 0; sayOk("میز حراست اضافه شد."); await reload(); }
    else if (a === "devoff") { if (!await UI.confirm("این میز حذف شود؟ ثبت‌های قبلی می‌ماند.")) return; await rpc("gate_set_device", { p_membership_id: b.dataset.id, p_on: false, p_branch_id: null }); DEV_T = 0; await reload(); }
    else if (a === "legacy-go") { await legacyGo(el); await reload(); }
    else if (a === "legacy-clear") {
      if (!await UI.confirm("سابقه‌ی قدیمی همین گوشی پاک شود؟ (قبلاً به سرور منتقل شده؛ افراد حراست قدیمی و کدهایشان می‌ماند.)")) return;
      try { const x = JSON.parse(localStorage.getItem("hz_v1") || "{}"); x.log = []; localStorage.setItem("hz_v1", JSON.stringify(x)); localStorage.removeItem("hz_mig"); } catch (e) { return say("پاک نشد."); }
      sayOk("پاک شد."); setTimeout(() => location.reload(), 600); return;
    }
    else if (a === "gcopy") { try { await navigator.clipboard.writeText(b.dataset.code); sayOk("کد سازمان کپی شد."); } catch (e) { say("کپی نشد؛ کد را با انگشت نگه دار و کپی کن."); } }
    else if (a === "gadd") {
      const n = el.querySelector(".v50-gn").value.trim(), p = dg(el.querySelector(".v50-gp").value), bs = el.querySelector(".v50-gb");
      if (n.length < 2) return say("اسم را بنویس."); if (!/^\d{4,8}$/.test(p)) return say("کد باید ۴ تا ۸ رقم و فقط عدد باشد.");
      const cr = await gadm({ action: "create", org: el.dataset.org, name: n, code: p, branch: null }), door = bs && bs.value || null;
      if (door) {   /* v67: درب را بعد از ساخت وصل می‌کنیم (edge function فقط بخش می‌شناسد) */
        let gid = cr.guard_id || (cr.guard && cr.guard.id) || null;
        if (!gid) { const l = await rpc("gate_guard_list", { p_org: el.dataset.org }); const m = (l || []).filter(x => x.name === n); gid = m.length ? m[m.length - 1].id : null; }
        if (gid) await rpc("gate_guard_set_door", { p_org: el.dataset.org, p_guard: gid, p_door: door });
      }
      sayOk("ساخته شد. «کد سازمان» و «کد شخصی» را به او بده."); await reload();
    }
    else if (a === "gcode") {
      const p = dg(await UI.prompt("کد جدید ۴ تا ۸ رقمی برای «" + b.dataset.n + "»", "") || ""); if (!p) return;
      if (!/^\d{4,8}$/.test(p)) return say("کد باید ۴ تا ۸ رقم و فقط عدد باشد.");
      await gadm({ action: "update", org: el.dataset.org, guard: b.dataset.id, code: p }); sayOk("کد جدید ذخیره شد."); await reload();
    }
    else if (a === "gname") {
      const n = await UI.prompt("اسم", b.dataset.n); if (n === null) return;
      if (n.trim().length < 2) return say("اسم باید حداقل ۲ حرف باشد.");
      await gadm({ action: "update", org: el.dataset.org, guard: b.dataset.id, name: n.trim() }); sayOk("ذخیره شد."); await reload();
    }
    else if (a === "gact") {
      const on = b.dataset.on === "1";
      if (!on && !await UI.confirm("«" + b.dataset.n + "» غیرفعال شود؟ دیگر نمی‌تواند وارد شود (ثبت‌های قبلی می‌ماند).", { danger: true })) return;
      await gadm({ action: "update", org: el.dataset.org, guard: b.dataset.id, active: on }); sayOk(on ? "فعال شد." : "غیرفعال شد."); await reload();
    }
    else if (a === "gbr") {
      const DD = await rpc("gate_door_list", { p_org: el.dataset.org });
      const k = await UI.choose("درب «" + b.dataset.n + "»", "این فرد پشت کدام درب است؟", [{ k: "all", t: "همه‌ی درب‌ها" }].concat((DD || []).map(x => ({ k: "d:" + x.id, t: x.name }))).concat([{ k: "x", t: "انصراف", g: 1 }]));
      if (!k || k === "x") return;
      await rpc("gate_guard_set_door", { p_org: el.dataset.org, p_guard: b.dataset.id, p_door: k === "all" ? null : k.slice(2) }); sayOk("ذخیره شد."); await reload();
    }
    else if (a === "dradd") {
      const n = el.querySelector(".v50-dn").value.trim(); if (!n) return say("اسم درب را بنویس.");
      await rpc("gate_door_save", { p_org: el.dataset.org, p_door: null, p_name: n }); sayOk("درب اضافه شد."); await reload();
    }
    else if (a === "drname") {
      const n = await UI.prompt("اسم درب", b.dataset.n); if (n === null) return; if (!n.trim()) return say("اسم درب را بنویس.");
      await rpc("gate_door_save", { p_org: el.dataset.org, p_door: b.dataset.id, p_name: n.trim() }); sayOk("ذخیره شد."); await reload();
    }
    else if (a === "drdel") {
      if (!await UI.confirm("درب «" + b.dataset.n + "» حذف شود؟ افرادی که به آن وصل‌اند «همه‌ی درب‌ها» می‌شوند و ثبت‌های قبلی می‌ماند.", { danger: true })) return;
      await rpc("gate_door_delete", { p_org: el.dataset.org, p_door: b.dataset.id }); sayOk("درب حذف شد."); await reload();
    }
    else if (a === "cfgsave") {
      const g = k => { const c = el.querySelector('[data-v50cf="' + k + '"]'); return !!(c && c.checked); };
      await rpc("gate_settings_set", { p_org: el.dataset.org, p_items: g("items"), p_invoice_no: g("invoice_no"), p_invoice_amount: g("invoice_amount") });
      sayOk("ذخیره شد. حداکثر تا یک دقیقه‌ی دیگر روی میزهای حراست اعمال می‌شود."); await reload();
    }
    else if (a === "gd-open") { if (DEV) gdOpen(); }
  } catch (e) { say(ERR(e)); }
  finally { b.disabled = false; }
});
/* پیشنهاد پلکانی روی پاداش (حسابدار) */
document.addEventListener("click", async ev => {
  const b = ev.target.closest && ev.target.closest('[data-act="bptier"]'); if (!b) return;
  const id = b.dataset.id, inp = $("bp-pct-" + id), res = $("bp-res-" + id); b.disabled = true;
  try {
    const d = await rpc("bonus_tier_suggest", { p_bonus_id: id });
    if (d && d.percent != null) { if (inp) inp.value = String(d.percent); if (res) res.innerHTML = '<div class="sub">فروش خالص ' + R(d.net_irr) + ' → پله‌ی «از ' + fa(d.tier_min) + '» با ٪' + fa(d.percent) + '. حالا «محاسبه» را بزن.</div>'; }
    else if (res) res.innerHTML = '<div class="sub">فروش خالص ' + R(d && d.net_irr) + ' به هیچ پله‌ای نمی‌رسد یا پله‌ای تعریف نشده است.</div>';
  } catch (e) { say(ERR(e)); }
  b.disabled = false;
});

/* ---------- ۷) میز حراست روی سرور (برای حساب مشاور فروش که «میز» شده) ---------- */
const GK = () => "gd_q_" + (USER ? USER.id : "x"), GS = "gd_sess";
let ME = null;
const G = { org: null, view: "pick", guards: [], guard: null, pin: "", live: null, recent: [], sheet: null, busy: false, msg: "" };
/* v68: مدیریت تعیین می‌کند حراست هنگام خروجِ خریدار چه چیزی وارد کند (تعداد اقلام / شماره فاکتور / مبلغ فاکتور). سرور: gate_settings_get/set */
const CFGD = { items: true, invoice_no: false, invoice_amount: false };
let CFG = Object.assign({}, CFGD), CFG_T = 0;
const CFGK = () => "gd_cfg_" + (G.org || "x");
function cfgLoad(){
  try { const c = JSON.parse(localStorage.getItem(CFGK()) || "null"); if (c) CFG = Object.assign({}, CFGD, c); } catch (e) {}
  try { G.unit = localStorage.getItem("gd_unit") === "IRR" ? "IRR" : "IRT"; } catch (e) { G.unit = "IRT"; }
}
async function cfgFetch(force){
  if (!force && Date.now() - CFG_T < 60000) return; CFG_T = Date.now();
  try {
    const c = await rpc("gate_settings_get", { p_org: G.org });
    if (c) { CFG = { items: c.items !== false, invoice_no: !!c.invoice_no, invoice_amount: !!c.invoice_amount }; try { localStorage.setItem(CFGK(), JSON.stringify(CFG)); } catch (e) {} }
  } catch (e) {}
}
const needForm = () => CFG.items || CFG.invoice_no || CFG.invoice_amount;
const fd = v => String(v == null ? "" : v).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);
const gq = () => { try { return JSON.parse(localStorage.getItem(GK()) || "[]"); } catch (e) { return []; } };
const gqs = q => { try { localStorage.setItem(GK(), JSON.stringify(q)); } catch (e) {} };
const gov = () => { let o = $("gd-ov"); if (!o) { o = document.createElement("div"); o.id = "gd-ov"; o.className = "hz-ov"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); document.body.appendChild(o); } return o; };
let gtt = 0;
function gtoast(t){ let e = $("gd-toast"); if (!e) { e = document.createElement("div"); e.id = "gd-toast"; e.className = "hz-toast"; e.setAttribute("role", "status"); document.body.appendChild(e); } e.textContent = t; e.classList.add("on"); clearTimeout(gtt); gtt = setTimeout(() => e.classList.remove("on"), 2200); }
function counts(){
  const L = G.live || {}, c = { im: +L.in_m || 0, iff: +L.in_f || 0, om: +L.out_m || 0, of: +L.out_f || 0, b: +L.bought || 0 };
  gq().forEach(e => { if (e.type === "in") { e.gender === "m" ? c.im++ : c.iff++; } else { e.gender === "m" ? c.om++ : c.of++; if (e.bought === true) c.b++; } });
  return c;
}
const insideM = c => Math.max(0, c.im - c.om), insideF = c => Math.max(0, c.iff - c.of);
function yesForm(){
  const s = G.sheet, u = G.unit || "IRT";
  let f = '<div class="hz-buy gd-sheet"><b>' + (s.mark ? "اطلاعات خرید" : "اطلاعات خرید (" + (s.g === "m" ? "آقا" : "خانم") + ")") + '</b>';
  if (CFG.invoice_no) f += '<label class="gd-f"><span>شماره فاکتور</span><input class="gd-in ltr" data-gdf="no" inputmode="numeric" autocomplete="off" maxlength="9" placeholder="فقط عدد" value="' + E(s.no || "") + '"></label>';
  if (CFG.invoice_amount) f += '<label class="gd-f"><span>مبلغ فاکتور</span><input class="gd-in ltr" data-gdf="amt" inputmode="numeric" autocomplete="off" maxlength="19" placeholder="مبلغ" value="' + E(s.amt || "") + '"></label><div class="gd-u" role="group" aria-label="واحد مبلغ">' + [["IRT", "تومان"], ["IRR", "ریال"]].map(x => '<button type="button" data-gd="unit" data-u="' + x[0] + '" class="' + (u === x[0] ? "on" : "") + '">' + x[1] + '</button>').join("") + '</div>';
  if (CFG.items) f += '<div class="gd-f"><span>تعداد قلم</span><div class="hz-st"><button type="button" data-gd="dec">−</button><b>' + fa(s.n) + '</b><button type="button" data-gd="inc">+</button></div></div>';
  return f + '<button type="button" class="hz-ok" data-gd="ok">ثبت</button><button type="button" class="hz-link" data-gd="sx">انصراف</button></div>';
}
/* ===== v70: ظاهر تازه‌ی میز حراست (آیکن‌ها، چیدمان، فرم حادثه) ===== */
const gsvg = (d, s) => '<svg width="' + (s || 20) + '" height="' + (s || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const GI = {
  in: gsvg('<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/>'),
  out: gsvg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>'),
  m: gsvg('<circle cx="12" cy="7" r="3.2"/><path d="M5.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/>', 26),
  f: gsvg('<circle cx="12" cy="6.5" r="3"/><path d="M12 10.5c-2 0-3.5 1.2-4.2 3.2L6 20h12l-1.8-6.3c-.7-2-2.2-3.2-4.2-3.2z"/>', 26),
  m18: gsvg('<circle cx="12" cy="7" r="3.2"/><path d="M5.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/>', 18),
  f18: gsvg('<circle cx="12" cy="6.5" r="3"/><path d="M12 10.5c-2 0-3.5 1.2-4.2 3.2L6 20h12l-1.8-6.3c-.7-2-2.2-3.2-4.2-3.2z"/>', 18),
  warn: gsvg('<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>', 24),
  chev: gsvg('<path d="M15 18l-6-6 6-6"/>', 18),
  cart: gsvg('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L21.5 8H6"/>', 16),
  crowd: gsvg('<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.6 0 4.5 1.8 4.5 4.5"/>', 18),
  logout: gsvg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>', 18),
  shield: gsvg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>', 28),
  cam: gsvg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', 20),
  theft: gsvg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 22),
  conflict: gsvg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', 22),
  damage: gsvg('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>', 22),
  medical: gsvg('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>', 22),
  suspicious: gsvg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 22),
  other: gsvg('<circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/>', 22)
};
function gdIncForm(){
  const sev = [["low", "کم"], ["normal", "عادی"], ["high", "مهم"]];
  return '<div class="gd-sh-h"><i class="gd-incic">' + GI.warn + '</i><div><b>گزارش حادثه</b><small>کوتاه و واضح بنویس؛ عکس اختیاری است</small></div></div>' +
    '<input type="hidden" class="v50-ic" value="other"><input type="hidden" class="v50-is" value="normal">' +
    '<div class="gd-lb">نوع حادثه</div><div class="gd-cats">' + Object.keys(CAT).map(k => '<button type="button" class="gd-chip' + (k === "other" ? " on" : "") + '" data-incc="' + k + '">' + GI[k] + '<span>' + CAT[k] + '</span></button>').join("") + '</div>' +
    '<div class="gd-lb">اهمیت</div><div class="gd-sev">' + sev.map(x => '<button type="button" class="gd-sv ' + x[0] + (x[0] === "normal" ? " on" : "") + '" data-incs="' + x[0] + '">' + x[1] + '</button>').join("") + '</div>' +
    '<div class="gd-lb">توضیح</div><textarea class="v50-ta v50-id" maxlength="2000" placeholder="چه اتفاقی افتاد؟ (حداقل ۳ حرف)"></textarea>' +
    '<label class="gd-photo"><input type="file" class="v50-if" accept="image/*" capture="environment"><span class="gd-pt">' + GI.cam + '<span>افزودن عکس (اختیاری)</span></span></label>' +
    '<button type="button" class="hz-ok gd-send" data-v50="isend">ثبت حادثه</button>' +
    '<button type="button" class="hz-link" data-gd="incx">انصراف</button>';
}
document.addEventListener("click", ev => {
  const t = ev.target.closest && ev.target.closest("#gd-ov [data-incc],#gd-ov [data-incs]"); if (!t) return;
  const sh = t.closest(".gd-sheet"); if (!sh) return;
  const cat = t.hasAttribute("data-incc"), at = cat ? "data-incc" : "data-incs";
  sh.querySelectorAll("[" + at + "]").forEach(x => x.classList.toggle("on", x === t));
  const inp = sh.querySelector(cat ? ".v50-ic" : ".v50-is"); if (inp) inp.value = t.getAttribute(at);
});
document.addEventListener("change", ev => {
  const f = ev.target; if (!(f && f.matches && f.matches("#gd-ov .v50-if"))) return;
  const l = f.closest(".gd-photo"); if (!l) return;
  l.classList.toggle("has", !!(f.files && f.files[0]));
  const sp = l.querySelector(".gd-pt span"); if (sp) sp.textContent = (f.files && f.files[0]) ? "عکس انتخاب شد ✓" : "افزودن عکس (اختیاری)";
});
function gdPaint(){
  const o = gov(), app = document.querySelector(".app"); if (app) app.inert = true;
  o.className = "hz-ov"; const q = gq();
  if (G.view === "pick") {
    o.innerHTML = '<div class="hz-wrap hz-lg"><div class="hz-au"><div class="hz-sh">' + GI.shield + '</div><div class="hz-t">میز حراست</div><div class="hz-sub">' + E(DEV && DEV.branch_name || "") + ' · اسم خودت را انتخاب کن</div><div class="gd-pick">' + (G.guards.length ? G.guards.map(g => '<button type="button" data-gd="pick" data-id="' + E(g.id) + '" data-n="' + E(g.name) + '"' + (g.locked ? " disabled" : "") + '><i class="gd-pav">' + E(g.name.trim().charAt(0)) + '</i><span>' + E(g.name) + (g.locked ? " (قفل موقت)" : "") + '</span>' + GI.chev + '</button>').join("") : '<div class="hz-empty">هنوز کسی برای حراست تعریف نشده؛ مدیر سازمان باید از «مدیریت حراست» اضافه کند.</div>') + '</div><div class="hz-msg" role="status">' + E(G.msg) + '</div></div>' + (lockOn() ? '<button type="button" class="hz-link" data-gd="acct">خروج از حساب میز</button>' : '<button type="button" class="hz-link" data-gd="close">بازگشت به اپ</button>') + '</div>';
    return;
  }
  if (G.view === "pin") {
    o.innerHTML = '<div class="hz-wrap hz-lg"><div class="hz-au"><i class="hz-av gd-big">' + E(G.guard.name.trim().charAt(0)) + '</i><div class="hz-t">' + E(G.guard.name) + '</div><div class="hz-sub">کد ۴ رقمی‌ات را بزن</div><div class="hz-dots">' + [0, 1, 2, 3].map(i => '<i class="' + (i < G.pin.length ? "f" : "") + '"></i>').join("") + '</div><div class="hz-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : '<button type="button" data-gd="key" data-k="' + k + '">' + (typeof k === "number" ? fa(k) : k) + '</button>').join("") + '</div><div class="hz-msg" role="status">' + E(G.msg) + '</div></div><button type="button" class="hz-link" data-gd="back">تغییر نفر</button></div>';
    return;
  }
  const c = counts(), mIn = insideM(c), fIn = insideF(c), ins = mIn + fIn, outs = c.om + c.of, ing = c.im + c.iff, bp = Math.min(100, pc(c.b, outs));
  const gb = (k, g, t, n) => '<button type="button" class="hz-b ' + k + '" data-gd="tap" data-k="' + k + '" data-g="' + g + '"><i class="gd-bi">' + GI[g] + '</i><span>' + t + '</span>' + (n != null ? '<small>الان داخل: ' + fa(n) + '</small>' : '') + '</button>';
  let h = '<div class="hz-wrap gd-desk"><div class="hz-top gd-top"><div class="hz-who"><i class="hz-av">' + E(G.guard.name.trim().charAt(0)) + '</i><div><b>' + E(G.guard.name) + '</b><div class="gd-meta"><small>' + E(DEV && DEV.branch_name || "") + '</small><span class="gd-pill' + (q.length ? ' warn' : '') + '"><i></i>' + (q.length ? fa(q.length) + ' ثبت در انتظار ارسال' : 'همگام') + '</span></div></div></div><span class="gd-acts"><button type="button" class="hz-exit' + (rush() ? ' on' : '') + '" data-gd="rush" aria-pressed="' + (rush() ? 'true' : 'false') + '">' + GI.crowd + '<span>شلوغی' + (rush() ? ' ✓' : '') + '</span></button><button type="button" class="hz-exit" data-gd="logout">' + GI.logout + '<span>خروج</span></button></span></div>' +
    '<div class="hz-hero gd-hero"><small>داخل فروشگاه</small><b>' + fa(ins) + '</b><div class="gd-split"><span class="m">' + GI.m18 + '<span>آقا</span><em>' + fa(mIn) + '</em></span><span class="f">' + GI.f18 + '<span>خانم</span><em>' + fa(fIn) + '</em></span></div><div class="hz-mini gd-stats"><span><small>ورود امروز</small><b>' + fa(ing) + '</b></span><span><small>خروج امروز</small><b>' + fa(outs) + '</b></span><span><small>خریدار</small><b>٪' + fa(pc(c.b, outs)) + '</b><i class="gd-bar"><u style="width:' + bp + '%"></u></i></span></div></div>' +
    '<div class="gd-grp"><div class="gd-lbl in">' + GI.in + '<span>ثبت ورود</span></div><div class="gd-g2">' + gb("in", "m", "ورود آقا") + gb("in", "f", "ورود خانم") + '</div></div>' +
    '<div class="gd-grp"><div class="gd-lbl out">' + GI.out + '<span>ثبت خروج</span></div><div class="gd-g2">' + gb("out", "m", "خروج آقا", mIn) + gb("out", "f", "خروج خانم", fIn) + '</div></div>' +
    (rush() ? '<div class="hz-mult" role="group" aria-label="تعداد در هر ثبت"><span>تعداد:</span>' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-gd="mult" data-n="' + n + '" class="' + ((G.mult || 1) === n ? 'on' : '') + '">' + fa(n) + '</button>').join("") + '</div>' : "") +
    (window.DRV && DRV.ok() ? DRV.card() : "") +
    '<button type="button" class="gd-inc" data-gd="inc"><i class="gd-incic">' + GI.warn + '</i><span><b>گزارش حادثه</b><small>سرقت، درگیری، خسارت، پزشکی و …</small></span>' + GI.chev + '</button>';
  if (G.sheet && G.sheet.s === "ask") h += '<div class="hz-buy gd-sheet"><b>خرید کرد؟ (' + (G.sheet.g === "m" ? "آقا" : "خانم") + ')</b><div class="hz-yn"><button type="button" class="hz-y" data-gd="yes">بله</button><button type="button" data-gd="no">نه</button></div><button type="button" class="hz-link" data-gd="unk">نمی‌دانم / ثبت بدون پاسخ</button></div>';
  else if (G.sheet && G.sheet.s === "yes") h += yesForm();
  else if (G.sheet && G.sheet.s === "why") h += '<div class="hz-buy gd-sheet"><b>دلیل نخریدن</b><div class="hz-rs">' + ["size", "price", "notfound", "looking", "other"].map(r => '<button type="button" data-gd="why" data-r="' + r + '">' + REASON[r] + '</button>').join("") + '</div><button type="button" class="hz-link" data-gd="skip">بدون دلیل</button></div>';
  else if (G.sheet && G.sheet.s === "inc") h += '<div class="hz-buy gd-sheet gd-incsheet">' + gdIncForm() + '</div>';
  const rc = G.recent.slice(0, 6).map(e => { const can = e.id && Date.now() - e.t < 14 * 6e4, un = !e.id, ask = e.type === "out" && e.bought == null; return '<div class="hz-gl"><span class="gd-ev"><i class="gd-ei ' + e.type + '">' + (e.type === "in" ? GI.in : GI.out) + '</i><span>' + (e.type === "in" ? "ورود" : "خروج") + " " + (e.gender === "m" ? "آقا" : "خانم") + (e.type === "out" ? (e.bought === true ? " · خرید" + (e.items ? " (" + fa(e.items) + " قلم)" : "") + (e.invoice_no ? " · فاکتور " + fd(e.invoice_no) : "") : e.bought === false ? " · بدون خرید" : "") : "") + (un ? " · در انتظار" : "") + '</span></span><span><small>' + tmf(e.t) + '</small>' + (ask && (can || un) ? '<button type="button" class="mini" data-gd="mark" data-c="' + E(e.cid) + '" data-v="1">خرید</button><button type="button" class="mini" data-gd="mark" data-c="' + E(e.cid) + '" data-v="0">نخرید</button>' : "") + (can || un ? '<button type="button" class="mini" data-gd="void" data-c="' + E(e.cid) + '">برگردان</button>' : "") + '</span></div>'; }).join("");
  o.innerHTML = h + (rc ? '<div class="hz-rec"><div class="gd-rh"><b>آخرین ثبت‌ها</b></div>' + rc + '</div>' : "") + '</div>';
}
async function gdLive(){ try { G.live = await rpc("gate_live", { p_org: G.org }); } catch (e) {} await cfgFetch(); try { if (window.DRV) await DRV.probe(G.org); } catch (e) {} if ($("gd-ov") && G.view === "desk") gdPaint(); }
/* v71: گذرگاه برای دفتر راننده‌ها (فایل 81) */
window.GDX = { G: () => G, toast: gtoast, rpc: rpc, fa: fa, E: E, dg: dg, ERR: ERR };
async function gdFlush(){
  if (G.busy || !G.guard && !gq().length) return; G.busy = true;
  try {
    let q = gq();
    while (q.length) {
      const e = q[0];
      try {
        const id = await rpc("gate_add_event", { p_org: G.org, p_guard: e.guard, p_event: { client_id: e.cid, type: e.type, gender: e.gender, at: new Date(e.t).toISOString(), bought: e.bought == null ? "" : e.bought, items: e.items != null ? e.items : "", reason: e.reason || "", invoice_no: e.invoice_no || "", invoice_amount: e.invoice_amount || "" } });
        const r = G.recent.find(x => x.cid === e.cid); if (r) r.id = id;
      } catch (er) { if (!(er && er.code)) break; gtoast("یک ثبت رد شد و حذف شد."); }
      q = gq().filter(x => x.cid !== e.cid); gqs(q); q = gq();
    }
  } finally { G.busy = false; }
  await gdLive();
}
function gdAdd(type, gender, extra){
  const n = rush() ? Math.max(1, Math.min(5, G.mult || 1)) : 1; G.mult = 1;
  const q = gq();
  for (let i = 0; i < n; i++) { const e = Object.assign({ cid: crypto.randomUUID(), t: Date.now(), type, gender, guard: G.guard.id, bought: null }, extra || {}); q.push(e); G.recent.unshift(e); }
  gqs(q); G.recent = G.recent.slice(0, 10);
  if (navigator.vibrate) navigator.vibrate(15);
  gtoast((type === "in" ? "ورود " : "خروج ") + (gender === "m" ? "آقا" : "خانم") + (n > 1 ? " ×" + fa(n) : "") + " ثبت شد");
  const now = Date.now(); G.ts = (G.ts || []).filter(x => now - x < 9e4).concat(now);
  if (!rush() && G.ts.length >= 6 && !G.hinted) { G.hinted = 1; setTimeout(() => gtoast("شلوغ شده؟ بالای صفحه «شلوغی» را بزن."), 2300); }
  gdPaint(); gdFlush();
}
async function gdOpen(){
  if (!DEV) return; G.org = DEV.organization_id; G.msg = ""; G.sheet = null; cfgLoad();
  if (ME && ME.organization_id === G.org) { if (!ME.is_active) { gdForceOut(); return; } G.guard = { id: ME.id, name: ME.name }; G.view = "desk"; G.guards = []; gdPaint(); gdLive(); gdFlush(); return; }
  try { const s = JSON.parse(sessionStorage.getItem(GS) || "null"); if (s && s.org === G.org) { G.guard = s.guard; G.view = "desk"; } else G.view = "pick"; } catch (e) { G.view = "pick"; }
  try { G.guards = ((await rpc("gate_list_guards", { p_org: G.org })) || []).filter(g => g.is_active); try { localStorage.setItem("gd_g_" + G.org, JSON.stringify(G.guards)); } catch (e) {} } catch (e) { try { G.guards = JSON.parse(localStorage.getItem("gd_g_" + G.org) || "[]"); } catch (x) { G.guards = []; } G.msg = G.guards.length ? "" : "اتصال برقرار نشد."; }
  gdPaint(); gdLive(); gdFlush();
}
function gdClose(){ if (lockOn()) { G.guard = null; G.view = "pick"; try { sessionStorage.removeItem(GS); } catch (e) {} gdPaint(); return; } G.guard = null; G.view = "pick"; try { sessionStorage.removeItem(GS); } catch (e) {} const o = $("gd-ov"); if (o) { o.className = "hz-ov hide"; o.innerHTML = ""; } const app = document.querySelector(".app"); if (app) app.inert = false; }
async function gdPin(){
  const p = G.pin; G.pin = ""; G.msg = "در حال بررسی…"; gdPaint();
  try {
    const r = await rpc("gate_verify_pin", { p_org: G.org, p_guard: G.guard.id, p_pin: p });
    if (r.ok) { G.msg = ""; G.view = "desk"; try { sessionStorage.setItem(GS, JSON.stringify({ org: G.org, guard: G.guard })); } catch (e) {} gdPaint(); gdLive(); gdFlush(); return; }
    G.msg = r.locked ? "چند بار اشتباه شد؛ " + fa(r.minutes || 10) + " دقیقه صبر کن." : "کد اشتباه است" + (r.left != null ? " (" + fa(r.left) + " فرصت مانده)" : ".");
    if (navigator.vibrate) navigator.vibrate([40, 40, 40]);
  } catch (e) { G.msg = "اتصال برقرار نشد؛ برای ورود اینترنت لازم است."; }
  gdPaint();
}
document.addEventListener("click", async ev => {
  const b = ev.target.closest && ev.target.closest("[data-gd]"); if (!b) return;
  const a = b.dataset.gd;
  if (a === "close") gdClose();
  else if (a === "pick") { G.guard = { id: b.dataset.id, name: b.dataset.n }; G.pin = ""; G.msg = ""; G.view = "pin"; gdPaint(); }
  else if (a === "back") { G.view = "pick"; G.pin = ""; G.msg = ""; gdPaint(); }
  else if (a === "key") { const k = b.dataset.k; if (k === "⌫") G.pin = G.pin.slice(0, -1); else if (G.pin.length < 4) G.pin += k; if (navigator.vibrate) navigator.vibrate(8); gdPaint(); if (G.pin.length === 4) gdPin(); }
  else if (a === "logout") { if (ME) return gdAcct(); await gdFlush(); try { sessionStorage.removeItem(GS); } catch (e) {} G.guard = null; G.view = "pick"; G.sheet = null; G.msg = ""; try { G.guards = ((await rpc("gate_list_guards", { p_org: G.org })) || []).filter(g => g.is_active); } catch (e) {} gdPaint(); }
  else if (a === "tap") {
    const k = b.dataset.k, g = b.dataset.g, now = Date.now(); if (now - (G.lt || 0) < 250) return; G.lt = now;
    const c = counts(); if (k === "out" && !rush() && (g === "m" ? insideM(c) : insideF(c)) < 1) return gtoast(g === "m" ? "آقایی داخل ثبت نشده؛ اول ورود آقا را ثبت کن." : "خانمی داخل ثبت نشده؛ اول ورود خانم را ثبت کن.");
    if (k === "in" || rush()) gdAdd(k, g); else { G.sheet = { s: "ask", g, n: 1 }; gdPaint(); }
  }
  else if (a === "rush") { setRush(!rush()); G.mult = 1; G.sheet = null; gtoast(rush() ? "حالت شلوغی روشن شد: خروج با یک لمس ثبت می‌شود." : "حالت شلوغی خاموش شد."); gdPaint(); }
  else if (a === "mult") { G.mult = +b.dataset.n || 1; gdPaint(); }
  else if (a === "mark") { const bo = b.dataset.v === "1"; if (bo && (CFG.invoice_no || CFG.invoice_amount)) { G.sheet = { s: "yes", mark: b.dataset.c, n: 1, no: "", amt: "" }; gdPaint(); } else gdMark(b.dataset.c, bo); }
  else if (a === "unit") { G.unit = b.dataset.u === "IRR" ? "IRR" : "IRT"; try { localStorage.setItem("gd_unit", G.unit); } catch (e) {} gdPaint(); }
  else if (a === "sx") { G.sheet = null; gdPaint(); }
  else if (a === "acct") { gdAcct(); }
  else if (a === "yes" && G.sheet) { if (!needForm()) { const s = G.sheet; G.sheet = null; gdAdd("out", s.g, { bought: true, items: 0 }); } else { G.sheet.s = "yes"; G.sheet.n = 1; G.sheet.no = ""; G.sheet.amt = ""; gdPaint(); } }
  else if (a === "no" && G.sheet) { G.sheet.s = "why"; gdPaint(); }
  else if (a === "inc" && G.sheet) { G.sheet.n = Math.min(99, G.sheet.n + 1); gdPaint(); }
  else if (a === "dec" && G.sheet) { G.sheet.n = Math.max(1, G.sheet.n - 1); gdPaint(); }
  else if (a === "ok" && G.sheet) {
    const s = G.sheet, x = { bought: true };
    if (CFG.invoice_no) { if (!/^\d{1,9}$/.test(s.no || "")) return gtoast("شماره فاکتور را بنویس (فقط عدد)."); x.invoice_no = s.no; }
    if (CFG.invoice_amount) {
      const v = Number(dg(s.amt || "")); if (!(v > 0)) return gtoast("مبلغ فاکتور را بنویس.");
      const m = Math.round(v * ((G.unit || "IRT") === "IRT" ? 10 : 1)); if (!(m > 0) || m > 999999999999999) return gtoast("مبلغ درست نیست.");
      x.invoice_amount = String(m);
    }
    x.items = CFG.items ? s.n : 0;
    G.sheet = null; if (s.mark) gdMark(s.mark, true, x); else gdAdd("out", s.g, x);
  }
  else if (a === "why" && G.sheet) { const s = G.sheet; G.sheet = null; gdAdd("out", s.g, { bought: false, reason: b.dataset.r }); }
  else if (a === "skip" && G.sheet) { const s = G.sheet; G.sheet = null; gdAdd("out", s.g, { bought: false }); }
  else if (a === "unk" && G.sheet) { const s = G.sheet; G.sheet = null; gdAdd("out", s.g); }
  else if (a === "void") {
    const cid = b.dataset.c, q = gq(), i = q.findIndex(x => x.cid === cid);
    if (i > -1) { q.splice(i, 1); gqs(q); G.recent = G.recent.filter(x => x.cid !== cid); gtoast("ثبت برگشت خورد"); gdPaint(); return; }
    const r = G.recent.find(x => x.cid === cid); if (!r || !r.id) return;
    try { await rpc("gate_void_event", { p_event: r.id }); G.recent = G.recent.filter(x => x.cid !== cid); gtoast("ثبت برگشت خورد"); await gdLive(); } catch (e) { gtoast("برگرداندن ممکن نشد (فقط تا ۱۵ دقیقه)."); }
  }
  else if (a === "inc") { G.sheet = { s: "inc" }; gdPaint(); }
  else if (a === "drv") { if (window.DRV) DRV.open(); }
  else if (a === "incx") { G.sheet = null; gdPaint(); }
});
/* v68: ورودی‌های فرم خرید (مقدار در G.sheet می‌ماند تا با تازه‌سازی صفحه پاک نشود) */
document.addEventListener("input", ev => {
  const t = ev.target; if (!t || !t.dataset || !t.dataset.gdf || !G.sheet) return;
  if (t.dataset.gdf === "no") { t.value = dg(t.value).replace(/\D/g, "").slice(0, 9); G.sheet.no = t.value; }
  else { fmtAmountInput(t); G.sheet.amt = t.value; }
});
/* ارسال حادثه از میز (data-v50="isend" داخل overlay) */
document.addEventListener("click", async ev => {
  const b = ev.target.closest && ev.target.closest('#gd-ov [data-v50="isend"]'); if (!b) return;
  ev.stopImmediatePropagation(); ev.preventDefault(); const ov = $("gd-ov");
  const d = ov.querySelector(".v50-id").value.trim(), f = ov.querySelector(".v50-if").files[0];
  if (d.length < 3) return gtoast("توضیح حادثه را بنویس.");
  b.disabled = true;
  try {
    const photo = f ? await shrink(f) : null;
    await rpc("gate_report_incident", { p_org: G.org, p_guard: G.guard.id, p_in: { client_id: crypto.randomUUID(), category: ov.querySelector(".v50-ic").value, severity: ov.querySelector(".v50-is").value, description: d, photo: photo } });
    G.sheet = null; gtoast("حادثه ثبت شد."); gdPaint();
  } catch (e) { gtoast(/Invalid photo/.test(String(e && e.message)) ? "عکس مشکل دارد." : "ثبت نشد؛ اینترنت را چک کن."); b.disabled = false; }
}, true);

/* ===== v51: حالت شلوغی، تکمیل بعدی «خرید/نخرید»، قفل میز حراست ===== */
const RK = "gd_rush";
function rush(){ try { return localStorage.getItem(RK) === "1"; } catch (e) { return false; } }
function setRush(v){ try { localStorage.setItem(RK, v ? "1" : "0"); } catch (e) {} }
function lockOn(){ return document.body.classList.contains("gd-locked"); }
async function gdMark(cid, bought, extra){
  for (let i = 0; i < 40 && G.busy; i++) await new Promise(r => setTimeout(r, 100));
  const q = gq(), i = q.findIndex(x => x.cid === cid), r = G.recent.find(x => x.cid === cid);
  if (i > -1) { q[i].bought = bought; Object.assign(q[i], extra || {}); gqs(q); if (r) { r.bought = bought; Object.assign(r, extra || {}); } gtoast("ثبت شد"); gdPaint(); return; }
  if (!r || !r.id) return;
  try { await rpc("gate_void_event", { p_event: r.id }); } catch (e) { return gtoast("تغییر ممکن نشد (فقط تا ۱۵ دقیقه)."); }
  const n = Object.assign({}, r, { cid: crypto.randomUUID(), id: null, bought: bought }, extra || {}), at = G.recent.indexOf(r);
  const q2 = gq(); q2.push(n); gqs(q2);
  if (at > -1) G.recent[at] = n; else G.recent.unshift(n);
  gtoast("ثبت شد"); gdPaint(); gdFlush();
}
async function gdForceOut(){ try { await gdFlush(); } catch (e) {} lockApply(false); LCU = null; ME = null; try { localStorage.removeItem(MK()); } catch (e) {} try { if (sb) await sb.auth.signOut(); } catch (e) {} }
async function gdAcct(){
  const pend = gq().length;
  if (!await UI.confirm((ME ? "از حساب خارج می‌شوی؟ برای ورود دوباره «کد سازمان» و «کد شخصی» لازم است." : "از حساب میز خارج می‌شوی؟ برای ورود دوباره، رمز حساب میز لازم است.") + (pend ? " (" + fa(pend) + " ثبت هنوز ارسال نشده و با ورود دوباره ارسال می‌شود.)" : ""))) return;
  await gdFlush();
  lockApply(false); LCU = null; ME = null; try { localStorage.removeItem(MK()); } catch (e) {}
  try { if (sb) await sb.auth.signOut(); } catch (e) {}
}
(function(){ const st = document.createElement("style"); st.textContent = "body.gd-locked .app{display:none!important}.hz-exit.on{background:var(--blue);color:#fff;border-color:var(--blue)}.hz-mult{display:flex;align-items:center;gap:8px;margin:12px 0 0;font-size:.9rem}.hz-mult button{min-width:46px;min-height:46px;border-radius:14px;border:1.5px solid var(--line);background:rgba(255,255,255,.8);color:var(--blue);font-weight:700}.hz-mult button.on{background:linear-gradient(135deg,var(--blue2),var(--blue));color:#fff;border-color:transparent}"; document.head.appendChild(st); })();
const DK = () => "gd_dev_" + (USER ? USER.id : "x"), MK = () => "gd_me_" + (USER ? USER.id : "x");
let LCU = null;
function lockApply(on){
  const app = document.querySelector(".app");
  if (on) {
    if (lockOn()) return;
    document.body.classList.add("gd-locked"); if (app) app.inert = true;
    if (DEV) gdOpen();
  } else {
    document.body.classList.remove("gd-locked");
    const o = $("gd-ov"); if (o) { o.className = "hz-ov hide"; o.innerHTML = ""; }
    G.guard = null; G.view = "pick"; G.sheet = null; try { sessionStorage.removeItem(GS); } catch (e) {}
    if (app) app.inert = false;
  }
}
async function lockCheck(){
  if (typeof USER === "undefined" || !USER) { if (lockOn()) lockApply(false); LCU = null; return; }
  const h = $("v-home"); if (!h || h.classList.contains("hide")) return;
  if (LCU === USER.id) return; LCU = USER.id;
  let c = null; try { c = JSON.parse(localStorage.getItem(DK()) || "null"); } catch (e) {}
  try { ME = JSON.parse(localStorage.getItem(MK()) || "null"); } catch (e) { ME = null; }
  if (c) { DEV = c; lockApply(true); }
  try {
    const [d, gm] = await Promise.all([rpc("my_gate_device"), rpc("my_gate_guard").catch(() => undefined)]), x = d && d[0] || null;
    if (gm !== undefined) { ME = gm && gm[0] || null; try { ME ? localStorage.setItem(MK(), JSON.stringify(ME)) : localStorage.removeItem(MK()); } catch (e) {} }
    DEV = x; DEV_T = Date.now();
    try { x ? localStorage.setItem(DK(), JSON.stringify(x)) : localStorage.removeItem(DK()); } catch (e) {}
    if (x) lockApply(true); else if (lockOn()) lockApply(false);
    if (x && ME && !ME.is_active) gdForceOut();
  } catch (e) { if (!c) LCU = null; }
}
(function(){ const h = $("v-home"); if (h) new MutationObserver(() => { lockCheck(); }).observe(h, { attributes: true, attributeFilter: ["class"] }); })();
setInterval(() => { if (!document.hidden) lockCheck(); }, 15000);
setInterval(() => { if (navigator.onLine !== false) LCU = null; }, 300000);
window.addEventListener("online", () => { LCU = null; lockCheck(); });
setTimeout(lockCheck, 800);
window.addEventListener("online", () => { try { if (G.org) gdFlush(); } catch (e) {} });
setInterval(() => { if (G.view === "desk" && !document.hidden) { gdFlush(); } }, 30000);
if (document.readyState !== "loading") setTimeout(() => { try { v50Render(); } catch (e) {} }, 0);
})();
