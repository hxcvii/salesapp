/* ===== v63: هوش حراست — هشدار هوشمند، اختلاف‌یاب، پیام صوتی حادثه، سابقهٔ تغییرات =====
   - بدون تغییر در 48-v50: کارت جداگانهٔ «#g63-card» بعد از کارت حراست می‌نشیند
   - هشدار و اختلاف‌یاب فقط با RPCهای موجود (gate_live / gate_report / gate_incidents_list) و جدول sales کار می‌کنند
   - پیام صوتی و سابقهٔ تغییرات به sql/v63-guard-intel.sql نیاز دارند؛ تا آن SQL اجرا نشده، رابطشان نشان داده نمی‌شود */
(function(){
"use strict";
const E = s => esc(s);
const fa = v => Number(v || 0).toLocaleString("fa-IR");
const pc = (a, b) => b ? Math.round(a * 100 / b) : 0;
const MGR = r => r === "organization_admin" || r === "area_manager" || r === "branch_manager";
const hm = t => { try { return new Date(t).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } };
const dt = t => { try { return (typeof repJ === "function" ? repJ(new Date(t)) : new Date(t).toLocaleDateString("fa-IR")) + " " + hm(t); } catch (e) { return ""; } };
async function rpc(name, args){ const r = await sb.rpc(name, args || {}); if (r.error) throw r.error; return r.data; }
const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const say2 = (t, ok) => { try { ok ? sayOk(t) : say(t); } catch (e) {} };
const tst = t => { try { toast(t); } catch (e) {} };

/* ---------- تنظیمات هشدار (برای هر سازمان، روی همین گوشی) ---------- */
const CFG0 = { cap: 0, conv: 1, inc: 1, unk: 1 };
const cfgOf = O => Object.assign({}, CFG0, lsGet("g63_cfg_" + O, {}));
const cfgSet = (O, c) => lsSet("g63_cfg_" + O, c);

/* ---------- موتور هشدار ---------- */
const ALERTS = {};          /* org -> [{id,t,o,sev}] آخرین ارزیابی */
let EV_T = 0, EV_BUSY = false;
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const rep = (O, a, b, br) => rpc("gate_report", { p_org: O, p_from: new Date(a).toISOString(), p_to: new Date(b).toISOString(), p_branch: br || null });
const tot = d => { const o = (+d.out_m || 0) + (+d.out_f || 0), i = (+d.in_m || 0) + (+d.in_f || 0); return { i, o, b: +d.bought || 0, unk: +d.unknown || 0, conv: pc(+d.bought || 0, o) }; };
async function evalOrg(m){
  const O = m.organization_id, nm = m.organization_name || "سازمان", c = cfgOf(O), out = [], now = Date.now(), t0 = dayStart().getTime();
  const H3 = Math.floor(now / (3 * 36e5)), DAY = new Date(t0).toISOString().slice(0, 10);
  const [live, today, base, rec, inc] = await Promise.all([
    rpc("gate_live", { p_org: O }).catch(() => null),
    rep(O, t0, t0 + 864e5).catch(() => null),
    rep(O, t0 - 14 * 864e5, t0).catch(() => null),
    rep(O, now - 2 * 36e5, now).catch(() => null),
    rpc("gate_incidents_list", { p_org: O, p_status: null, p_limit: 30 }).catch(() => [])
  ]);
  if (live && c.cap > 0) {
    const inside = Math.max(0, (+live.in_m || 0) + (+live.in_f || 0) - (+live.out_m || 0) - (+live.out_f || 0));
    if (inside >= c.cap) out.push({ id: "g63:cap:" + O + ":" + H3, sev: "warn", t: "شلوغی: " + fa(inside) + " نفر داخل فروشگاه هستند (ظرفیت " + fa(c.cap) + ")", o: nm });
  }
  if (c.conv && rec && base) {
    const r = tot(rec), b = tot(base);
    if (r.o >= 10 && b.o >= 50 && r.conv < b.conv * 0.6) out.push({ id: "g63:conv:" + O + ":" + H3, sev: "warn", t: "۲ ساعت اخیر فقط ٪" + fa(r.conv) + " از خروجی‌ها خرید کرده‌اند (میانگین ۱۴ روز: ٪" + fa(b.conv) + ")", o: nm });
  }
  if (c.unk && today) {
    const x = tot(today);
    if (x.o >= 10 && x.unk * 100 / x.o > 40) out.push({ id: "g63:unk:" + O + ":" + DAY, sev: "info", t: "برای ٪" + fa(pc(x.unk, x.o)) + " خروجی‌های امروز «خرید یا نخرید» ثبت نشده", o: nm });
  }
  if (c.inc && Array.isArray(inc)) {
    const seen = lsGet("g63_inc_seen", {});
    inc.forEach(x => {
      const age = now - new Date(x.occurred_at).getTime(), first = !seen[x.id];
      if (x.status === "open" && x.severity === "high") {
        if (first && age < 2 * 36e5) { out.push({ id: "g63:inc:" + x.id, sev: "high", t: "حادثهٔ مهم تازه: " + String(x.description || "").slice(0, 60), o: nm + (x.branch_name ? " · " + x.branch_name : "") }); tst("⚠️ حادثهٔ مهم ثبت شد"); }
        else if (age > 15 * 6e4 && age < 24 * 36e5) out.push({ id: "g63:incw:" + x.id + ":" + H3, sev: "high", t: "حادثهٔ مهم " + fa(Math.floor(age / 6e4)) + " دقیقه است بدون بررسی مانده", o: nm });
      }
      seen[x.id] = 1;
    });
    const keep = {}; inc.forEach(x => keep[x.id] = 1); lsSet("g63_inc_seen", keep);
  }
  ALERTS[O] = out;
}
async function evalAll(force){
  if (EV_BUSY || typeof sb === "undefined" || !sb || typeof USER === "undefined" || !USER) return;
  if (!force && Date.now() - EV_T < 150000) return;
  const list = (typeof MY_ORGS !== "undefined" ? MY_ORGS : []).filter(m => m.status === "approved" && MGR(m.role));
  if (!list.length) return;
  EV_BUSY = true; EV_T = Date.now();
  try { for (const m of list) { try { await evalOrg(m); } catch (e) {} } if (typeof loadNotifs === "function") loadNotifs(); paintAlerts(); }
  finally { EV_BUSY = false; }
}
/* هشدارها داخل زنگ برنامه (و اعلان سیستمی وقتی برنامه در پس‌زمینه است — ntSystem موجود) */
function bellItems(){ const o = []; Object.keys(ALERTS).forEach(k => ALERTS[k].forEach(a => o.push({ id: a.id, t: (a.sev === "high" ? "🚨 " : a.sev === "warn" ? "⚠️ " : "ℹ️ ") + a.t, o: a.o }))); return o; }
(function hook(){
  const u = window.UPD56;
  if (u && typeof u.extra === "function" && !u.__g63) { const old = u.extra; u.extra = function(){ let a = []; try { a = old.apply(this, arguments) || []; } catch (e) {} return bellItems().concat(a); }; u.__g63 = 1; }
  else if (!u) setTimeout(hook, 1500);
})();
setInterval(() => evalAll(), 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) evalAll(); });
setTimeout(() => evalAll(true), 6000);

/* ---------- کارت مدیر ---------- */
const LOADERS = {};
const SUPPORT = {};
async function supported(fn){ if (fn in SUPPORT) return SUPPORT[fn]; try { SUPPORT[fn] = !!(await rpc(fn)); } catch (e) { SUPPORT[fn] = false; } return SUPPORT[fn]; }
function sec(key, title, loader, o, m){
  LOADERS[key] = loader;
  return acc(key, title, '<div class="g63b" data-k="' + E(key) + '" data-org="' + E(m.organization_id) + '" data-role="' + E(m.role) + '"><div class="sub">در حال دریافت…</div></div>', o);
}
function card(){
  let b = document.getElementById("g63-card"); if (b) return b;
  const h = document.getElementById("v50-card") || document.getElementById("hz-card"); if (!h) return null;
  b = document.createElement("div"); b.id = "g63-card"; h.insertAdjacentElement("afterend", b);
  b.addEventListener("toggle", ev => { const d = ev.target, k = d && d.dataset && d.dataset.key; if (!k) return; if (d.open) { OPEN.add(k); kick(d); } else OPEN.delete(k); }, true);
  b.addEventListener("click", onClick);
  b.addEventListener("change", onChange);
  return b;
}
function kick(d){
  const el = d.querySelector && d.querySelector(".g63b"); if (!el || el._busy || !LOADERS[el.dataset.k]) return;
  el._busy = true;
  Promise.resolve().then(() => LOADERS[el.dataset.k](el)).catch(e => { el.innerHTML = '<div class="sub">' + E(errMsg(e)) + '</div>'; }).then(() => { el._busy = false; });
}
function errMsg(e){ const s = String((e && e.message) || e || ""); return /Not authorized|permission|denied/i.test(s) ? "برای این بخش دسترسی ندارید." : "خطا؛ کمی بعد دوباره امتحان کن."; }
function render(){
  const b = card(); if (!b) return;
  if (typeof USER === "undefined" || !USER) { b.innerHTML = ""; delete b.dataset.sig; return; }
  const list = (MY_ORGS || []).filter(m => m.status === "approved" && MGR(m.role));
  const sig = JSON.stringify(list.map(m => [m.organization_id, m.role]));
  if (b.dataset.sig === sig) return;
  b.dataset.sig = sig;
  let h = "";
  list.forEach(m => {
    const O = m.organization_id, adm = m.role === "organization_admin";
    let s = sec("ga63-" + O, "هشدار هوشمند حراست", alertsLoad, {}, m) + sec("gr63-" + O, "اختلاف‌یاب: حراست در برابر فاکتور", reconLoad, {}, m);
    if (adm) s += sec("gl63-" + O, "سابقهٔ تغییر ثبت‌های حراست", logLoad, {}, m);
    h += '<div class="glass panel org-card"><div class="oh"><div class="oh-av">' + E((m.organization_name || "؟").trim().charAt(0)) + '</div><div class="oh-b"><h2>' + E(m.organization_name) + '</h2><span class="rolechip">هوش حراست</span></div></div>' + s + '</div>';
  });
  b.innerHTML = h;
  b.querySelectorAll("details[open]").forEach(kick);
}
const _hz = window.hzRender;
window.hzRender = function(){ try { if (_hz) _hz.apply(this, arguments); } catch (e) {} try { render(); } catch (e) { if (window.__dbg) window.__dbg("g63: " + e.message); } };

/* ---------- ۱) هشدار هوشمند ---------- */
function paintAlerts(){ document.querySelectorAll('#g63-card .g63b[data-k^="ga63-"]').forEach(el => { if (!el._busy) alertsLoad(el); }); }
async function alertsLoad(el){
  const O = el.dataset.org, c = cfgOf(O), A = ALERTS[O] || [];
  const sw = (k, t, sub) => '<label class="g63-sw"><span>' + E(t) + (sub ? '<small>' + E(sub) + '</small>' : "") + '</span><input type="checkbox" data-g63cfg="' + k + '"' + (c[k] ? " checked" : "") + '></label>';
  el.innerHTML = '<div class="sub">هر ۳ دقیقه وقتی برنامه باز یا در پس‌زمینه است بررسی می‌شود؛ هشدارها در زنگ بالای صفحه می‌آیند.</div>' +
    (A.length ? A.map(a => '<div class="v50-' + (a.sev === "info" ? "ok" : "warn") + '">' + (a.sev === "high" ? "🚨 " : a.sev === "warn" ? "⚠️ " : "ℹ️ ") + E(a.t) + '</div>').join("") : '<div class="v50-ok">الان هشداری نیست.</div>') +
    '<div class="org-sub">چه چیزهایی هشدار بدهد؟</div>' +
    sw("inc", "حادثهٔ مهم", "تازه ثبت‌شده یا بیش از ۱۵ دقیقه بدون بررسی") +
    sw("conv", "افت ناگهانی خرید", "نرخ خرید ۲ ساعت اخیر کمتر از ٪۶۰ میانگین ۱۴ روز") +
    sw("unk", "ثبت ناقص خروجی‌ها", "بیش از ٪۴۰ خروجی بدون «خرید/نخرید»") +
    '<div class="g63-sw"><span>ظرفیت فروشگاه<small>صفر = غیرفعال؛ بیش از این تعداد داخل، هشدار شلوغی</small></span><input class="g63-num ltr" inputmode="numeric" maxlength="4" data-g63cap value="' + (c.cap || "") + '" placeholder="۰"></div>' +
    '<div class="v50-ctl"><button type="button" class="mini" data-g63="now">بررسی همین حالا</button><button type="button" class="mini" data-g63="test">هشدار آزمایشی</button></div>' +
    '<div class="v50-sm">توجه: تا وقتی برنامه کاملاً بسته باشد، هشدار نمی‌رسد؛ برای آن به Push سروری (edge function) نیاز است.</div>';
}

/* ---------- ۲) اختلاف‌یاب ---------- */
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
async function reconLoad(el){
  const O = el.dataset.org, adm = el.dataset.role === "organization_admin";
  const B = (await sb.from("branches").select("id,name").eq("organization_id", O).order("created_at")).data || [];
  if (!el.querySelector(".g63-rr")) {
    el.innerHTML = '<div class="sub">تعداد خریداری که حراست ثبت کرده را با تعداد فاکتورهای ثبت‌شده مقایسه می‌کند. یک فاکتور می‌تواند چند نفر را پوشش دهد، پس فقط روزهایی که نسبتشان با معمول خودِ شما فرق دارد علامت می‌خورند؛ این یک نشانه برای بررسی است، نه اثبات.</div>' +
      '<div class="v50-ctl"><select class="g63-rn"><option value="6">۷ روز اخیر</option><option value="13">۱۴ روز اخیر</option><option value="29">۳۰ روز اخیر</option></select><select class="g63-rb">' + (adm ? '<option value="">همهٔ بخش‌ها</option>' : "") + B.map(b => '<option value="' + E(b.id) + '">' + E(b.name) + '</option>').join("") + '</select><button type="button" class="mini" data-g63="recon">نمایش</button></div><div class="g63-rr"></div>';
  }
  await reconShow(el);
}
async function reconShow(el){
  const O = el.dataset.org, out = el.querySelector(".g63-rr"), n = +el.querySelector(".g63-rn").value, br = el.querySelector(".g63-rb").value || null;
  out.innerHTML = '<div class="sub">در حال دریافت…</div>';
  const t0 = dayStart(), from = new Date(t0.getTime() - 29 * 864e5), to = new Date(t0.getTime() + 864e5);
  let g, rows;
  try {
    g = await rep(O, from, to, br);
    let q = sb.from("sales").select("sold_at").eq("workspace_type", "organization").eq("organization_id", O).gte("sold_at", from.toISOString()).lt("sold_at", to.toISOString()).limit(5000);
    if (br) q = q.eq("branch_id", br);
    const r = await q; if (r.error) throw r.error; rows = r.data || [];
  } catch (e) { out.innerHTML = '<div class="sub">' + (/column|does not exist/i.test(String(e && e.message)) ? "ساختار جدول فروش با این گزارش نمی‌خواند؛ SQL را بررسی کن." : E(errMsg(e))) + '</div>'; return; }
  const inv = {}; rows.forEach(x => { const k = ymd(new Date(x.sold_at)); inv[k] = (inv[k] || 0) + 1; });
  const days = (g.days || []).map(x => ({ d: x.d, buy: +x.bought || 0, inv: inv[x.d] || 0 }));
  const ratios = days.filter(x => x.buy >= 5).map(x => x.inv / x.buy), med = median(ratios);
  const show = days.filter(x => new Date(x.d + "T00:00:00") >= new Date(t0.getTime() - n * 864e5)).reverse();
  if (!show.length) { out.innerHTML = '<div class="sub">در این بازه ثبتی از حراست نیست.</div>'; return; }
  let flagged = 0;
  const trs = show.map(x => {
    const r = x.buy ? x.inv / x.buy : null; let tag = "", cls = "";
    if (med > 0 && x.buy >= 5 && r != null && ratios.length >= 3) {
      if (r < med * 0.6) { tag = "فاکتور کمتر از معمول"; cls = "bad"; flagged++; }
      else if (r > med * 1.4) { tag = "فاکتور بیشتر از معمول"; cls = "bad"; flagged++; }
    }
    return '<tr class="' + cls + '"><td>' + (typeof repJ === "function" ? repJ(new Date(x.d + "T00:00:00")) : E(x.d)) + '</td><td>' + fa(x.buy) + '</td><td>' + fa(x.inv) + '</td><td>' + (tag ? E(tag) : "—") + '</td></tr>';
  }).join("");
  out.innerHTML = (ratios.length >= 3 ? '<div class="' + (flagged ? "v50-warn" : "v50-ok") + '">' + (flagged ? "⚠️ " + fa(flagged) + " روز با الگوی معمول فرق دارد؛ بهتر است با حراست و فروشندگان همان روز صحبت شود." : "الگوی فاکتور به خریدار در این بازه یکنواخت است.") + ' (معمول شما: ' + fa(Math.round(med * 100) / 100) + ' فاکتور به‌ازای هر خریدار)</div>' : '<div class="sub">برای تشخیص الگو، حداقل ۳ روز با ۵ خریدار یا بیشتر لازم است.</div>') +
    '<div class="rep-wrap"><table class="rep-t g63-t"><thead><tr><th>روز</th><th>خریدار (حراست)</th><th>فاکتور</th><th>وضعیت</th></tr></thead><tbody>' + trs + '</tbody></table></div>';
}

/* ---------- ۳) سابقهٔ تغییر ثبت‌ها ---------- */
const TBL = { gate_events: "ورود/خروج", gate_incidents: "حادثه", gate_guards: "فرد حراست", gate_devices: "میز حراست" };
const OPN = { UPDATE: "ویرایش", DELETE: "حذف" };
const FLD = { bought: "خرید", items: "تعداد قلم", reason: "دلیل", gender: "جنسیت", type: "نوع", status: "وضعیت", severity: "شدت", category: "دسته", description: "توضیح", resolution_note: "نتیجه", is_active: "فعال", name: "نام", voided_at: "برگشت‌خورده" };
async function logLoad(el){
  const O = el.dataset.org;
  if (!await supported("gate_log_supported")) { el.innerHTML = '<div class="sub">این بخش بعد از اجرای <b>sql/v63-guard-intel.sql</b> روی دیتابیس فعال می‌شود. بعد از آن هر ویرایش یا حذف ثبت‌های حراست، با نام کاربر و زمان، تغییرناپذیر نگه داشته می‌شود.</div>'; return; }
  const L = await rpc("gate_change_log", { p_org: O, p_from: new Date(Date.now() - 30 * 864e5).toISOString(), p_to: new Date(Date.now() + 6e4).toISOString(), p_limit: 80 });
  el.innerHTML = '<div class="sub">۳۰ روز اخیر. این فهرست قابل ویرایش یا پاک شدن نیست.</div>' + ((L && L.length) ? L.map(x => {
    const ch = (x.changed || []).filter(k => FLD[k]).map(k => { const a = x.before && x.before[k], b = x.after && x.after[k]; return FLD[k] + ": " + (a == null ? "—" : String(a).slice(0, 24)) + " ← " + (b == null ? "—" : String(b).slice(0, 24)); });
    return '<div class="v50-row" style="display:block"><b>' + E(OPN[x.op] || x.op) + " " + E(TBL[x.table_name] || x.table_name) + '</b><span class="v50-tag">' + E(x.actor_name || "سیستم") + '</span><br><small class="v50-sm">' + dt(x.at) + (ch.length ? " · " + E(ch.join(" · ")) : "") + '</small></div>';
  }).join("") : '<div class="sub">در ۳۰ روز اخیر ویرایش یا حذفی نبوده.</div>');
}

/* ---------- رویدادهای کارت ---------- */
async function onClick(ev){
  const b = ev.target.closest && ev.target.closest("[data-g63]"); if (!b) return;
  const el = b.closest(".g63b"), a = b.dataset.g63; if (!el) return;
  try {
    if (a === "now") { b.disabled = true; await evalAll(true); b.disabled = false; await alertsLoad(el); }
    else if (a === "test") { const id = "g63:test:" + Date.now(); ALERTS[el.dataset.org] = (ALERTS[el.dataset.org] || []).concat([{ id, sev: "warn", t: "هشدار آزمایشی حراست: همه‌چیز درست کار می‌کند", o: "آزمایش" }]); if (typeof loadNotifs === "function") loadNotifs(); await alertsLoad(el); tst("هشدار آزمایشی در زنگ اضافه شد"); }
    else if (a === "recon") await reconShow(el);
  } catch (e) { say2(errMsg(e)); }
}
function onChange(ev){
  const t = ev.target, el = t.closest && t.closest(".g63b"); if (!el) return;
  const O = el.dataset.org, c = cfgOf(O);
  if (t.dataset.g63cfg) { c[t.dataset.g63cfg] = t.checked ? 1 : 0; cfgSet(O, c); }
  else if (t.hasAttribute("data-g63cap")) { const v = String(t.value).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/\D/g, ""); c.cap = Math.min(9999, +v || 0); t.value = c.cap || ""; cfgSet(O, c); }
}

/* ---------- ۴) پیام صوتی برای حادثه ---------- */
let AUDIO = null, REC = null, AUD_OK = null;
async function audioOk(){ if (AUD_OK == null) AUD_OK = await supported("gate_audio_supported"); return AUD_OK; }
const canRec = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
function recUi(box){
  box.innerHTML = AUDIO ? '<audio controls src="' + E(AUDIO) + '"></audio><button type="button" class="mini" data-g63r="del">حذف</button>' : (REC ? '<button type="button" class="mini rec on" data-g63r="stop">⏹ توقف (حداکثر ۳۰ ثانیه)</button>' : '<button type="button" class="mini rec" data-g63r="start">🎙 پیام صوتی</button>');
}
async function recStart(box){
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true }), ch = [];
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    const r = new MediaRecorder(st, Object.assign({ audioBitsPerSecond: 24000 }, mime ? { mimeType: mime } : {}));
    r.ondataavailable = e => { if (e.data && e.data.size) ch.push(e.data); };
    r.onstop = () => {
      st.getTracks().forEach(t => t.stop()); clearTimeout(r._t); REC = null;
      const blob = new Blob(ch, { type: r.mimeType || "audio/webm" }), fr = new FileReader();
      fr.onload = () => { const d = String(fr.result); if (d.length > 380000) { tst("پیام خیلی بلند است؛ کوتاه‌تر ضبط کن."); AUDIO = null; } else AUDIO = d; document.querySelectorAll(".g63-rec").forEach(recUi); };
      fr.readAsDataURL(blob);
    };
    r.start(); r._t = setTimeout(() => { try { r.stop(); } catch (e) {} }, 30000); REC = r; recUi(box);
  } catch (e) { tst("دسترسی به میکروفن داده نشد."); }
}
document.addEventListener("click", ev => {
  const b = ev.target.closest && ev.target.closest("[data-g63r]"); if (!b) return;
  ev.preventDefault(); ev.stopPropagation(); const box = b.closest(".g63-rec"), a = b.dataset.g63r;
  if (a === "start") recStart(box); else if (a === "stop" && REC) { try { REC.stop(); } catch (e) {} } else if (a === "del") { AUDIO = null; recUi(box); }
}, true);
/* فرم‌های حادثه (پنل مدیر و میز حراست) را با دکمهٔ ضبط کامل می‌کنیم */
new MutationObserver(async () => {
  const forms = document.querySelectorAll(".v50-if:not([data-g63])"); if (!forms.length) return;
  forms.forEach(i => i.setAttribute("data-g63", "1"));
  if (!canRec() || !await audioOk()) return;
  forms.forEach(i => { if (i.nextElementSibling && i.nextElementSibling.classList.contains("g63-rec")) return; const d = document.createElement("div"); d.className = "g63-rec"; i.insertAdjacentElement("afterend", d); recUi(d); });
}).observe(document.body, { childList: true, subtree: true });
/* بعد از ثبت موفق حادثه، پیام صوتی به همان حادثه وصل می‌شود (با client_id) */
const AQ = "g63_audioq";
async function flushAudio(){
  const q = lsGet(AQ, []); if (!q.length) return; const rest = [];
  for (const x of q) { try { await rpc("gate_incident_attach_audio", { p_org: x.o, p_client: x.c, p_audio: x.a }); } catch (e) { if (++x.n < 5) rest.push(x); } }
  lsSet(AQ, rest);
}
function hookRpc(){
  if (typeof sb === "undefined" || !sb || sb.__g63) return;
  const orig = sb.rpc.bind(sb); sb.__g63 = 1;
  sb.rpc = function(name, args){
    const p = orig(name, args);
    if (name === "gate_report_incident" && AUDIO && args && args.p_in) {
      const a = AUDIO, job = { o: args.p_org, c: args.p_in.client_id, a, n: 0 }; AUDIO = null;
      return Promise.resolve(p).then(r => { if (!r.error) { rpc("gate_incident_attach_audio", { p_org: job.o, p_client: job.c, p_audio: job.a }).catch(() => { const q = lsGet(AQ, []); if (JSON.stringify(q).length < 900000) { q.push(job); lsSet(AQ, q); } }); document.querySelectorAll(".g63-rec").forEach(recUi); } else AUDIO = a; return r; });
    }
    return p;
  };
}
hookRpc(); setInterval(hookRpc, 3000);
setInterval(flushAudio, 120000);
/* پخش پیام صوتی و اشتراک‌گذاری در فهرست حوادث */
let AIDS = {}, AIDS_T = {};
async function audIds(O){ if (AIDS_T[O] && Date.now() - AIDS_T[O] < 60000) return AIDS[O] || []; AIDS_T[O] = Date.now(); try { AIDS[O] = (await rpc("gate_incident_audio_ids", { p_org: O })) || []; } catch (e) { AIDS[O] = []; } return AIDS[O]; }
new MutationObserver(async () => {
  const rows = document.querySelectorAll('.v50b[data-k^="gi-"] .v50-row:not([data-g63a])'); if (!rows.length) return;
  const ok = await audioOk();
  for (const row of rows) {
    row.setAttribute("data-g63a", "1");
    const host = row.closest(".v50b"), ctl = row.querySelector(".v50-ctl"), idEl = row.querySelector("[data-id]"), id = idEl && idEl.dataset.id; if (!ctl || !id) continue;
    if (ok && (await audIds(host.dataset.org)).indexOf(id) > -1) ctl.insertAdjacentHTML("beforeend", '<button type="button" class="mini" data-g63p="' + E(id) + '">🔊 پیام صوتی</button>');
    ctl.insertAdjacentHTML("beforeend", '<button type="button" class="mini" data-g63s="1">اشتراک</button>');
  }
}).observe(document.body, { childList: true, subtree: true });
document.addEventListener("click", async ev => {
  const p = ev.target.closest && ev.target.closest("[data-g63p]"), s = ev.target.closest && ev.target.closest("[data-g63s]");
  if (p) { ev.preventDefault(); p.disabled = true; try { const a = await rpc("gate_incident_audio", { p_id: p.dataset.g63p }); const box = p.closest(".v50-row").querySelector(".v50-ph-box"); if (a && /^data:audio\//.test(a)) { box.insertAdjacentHTML("beforeend", '<audio controls autoplay src="' + E(a) + '"></audio>'); p.remove(); } else { tst("پیامی نیست."); p.disabled = false; } } catch (e) { tst("پخش نشد."); p.disabled = false; } }
  else if (s) { ev.preventDefault(); const row = s.closest(".v50-row"), txt = "گزارش حادثهٔ حراست\n" + row.innerText.replace(/\s*(عکس|دیدم|رفع شد|اشتراک|🔊 پیام صوتی)\s*/g, " ").trim(); try { if (navigator.share) await navigator.share({ text: txt }); else { await navigator.clipboard.writeText(txt); tst("متن حادثه کپی شد"); } } catch (e) {} }
}, true);
setTimeout(flushAudio, 8000);
})();
