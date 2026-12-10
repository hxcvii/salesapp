
/* ===== v37: صفحه معرفی و اعلان‌ها (بدون تغییر دیتابیس؛ از داده‌های موجود ساخته می‌شود) ===== */
(function(){
  $("land-signup").onclick = () => { setMode("signup"); show("v-auth"); };
  $("land-staff").onclick = () => { setMode("login"); show("v-auth"); setTimeout(() => $("t-staff").click(), 0); };
  $("land-guard").onclick = () => { setMode("login"); show("v-auth"); setTimeout(() => $("t-guard").click(), 0); };
  $("land-login").onclick = () => { setMode("login"); show("v-auth"); };
  $("au-back").onclick = () => show("v-land");
  if (!sb) show("v-land");
})();
const NT_KEY = "nt_read_v1", NT_SYS = "nt_sys_v1";
let NOTIFS = [], NT_BUSY = false;
const ntGet = k => store(() => JSON.parse(localStorage.getItem(k) || "[]")) || [];
const ntPut = (k, a) => store(() => localStorage.setItem(k, JSON.stringify(a.slice(-200))));
async function loadNotifs(){
  if (!sb || !USER || NT_BUSY) return;
  NT_BUSY = true;
  try {
    const out = [], mr = await myMem(), ms = mr.error ? [] : (mr.data || []);
    const safe = async f => { try { return await f(); } catch (e) { return 0; } };
    for (const m of ms) {
      const O = m.organization_id, nm = m.organization_name || "سازمان", r = m.role;
      if (m.status === "pending") { out.push({ id: "pend:" + m.membership_id, t: "درخواست عضویت شما در «" + nm + "» منتظر تأیید مدیر است." }); continue; }
      if (m.status !== "approved") continue;
      const adm = r === "organization_admin", mgr = adm || r === "branch_manager" || r === "area_manager", acct = r === "accountant";
      const add = (k, n, t) => { if (n) out.push({ id: k + ":" + m.membership_id + ":" + n, t: n.toLocaleString("fa-IR") + " " + t, o: nm }); };
      add("pay", await safe(async () => { const { data } = await sb.from("commission_payments").select("payment_status").eq("workspace_type", "organization").eq("organization_id", O).eq("recipient_membership_id", m.membership_id).limit(20); return (data || []).filter(x => x.payment_status !== "paid").length; }), "پرداخت پورسانت منتظر تأیید دریافت شماست.");
      if (adm) add("mem", await safe(async () => { const { data } = await sb.rpc("list_organization_members", { p_organization_id: O }); return (data || []).filter(x => x.status === "pending").length; }), "درخواست عضویت منتظر تأیید شماست.");
      if (adm || acct) add("bon", await safe(async () => { const { data } = await fetchBonuses(O); return (data || []).filter(b => b.status === "awaiting_accountant").length; }), acct ? "پاداش منتظر پرداخت شماست." : "پاداش منتظر پرداخت حسابدار است.");
      if (mgr) add("ret", await safe(async () => { const { data } = await sb.rpc("list_returns", { p_organization_id: O }); return (data || []).filter(x => x.status === "requested").length; }), "درخواست مرجوعی منتظر بررسی است.");
    }
    NOTIFS = (window.UPD56 ? UPD56.extra() : []).concat(out); ntRender(); ntSystem();
  } catch (e) {}
  NT_BUSY = false;
}
function ntRender(){
  const rd = ntGet(NT_KEY), un = NOTIFS.filter(x => !rd.includes(x.id)).length, b = $("bell-n");
  if (!b) return;
  b.textContent = un.toLocaleString("fa-IR"); b.classList.toggle("hide", !un);
  $("nt-list").innerHTML = NOTIFS.length ? NOTIFS.map(x => '<div class="nt-i' + (rd.includes(x.id) ? "" : " new") + '">' + esc(x.t) + (x.o ? '<small>' + esc(x.o) + '</small>' : "") + '</div>').join("") : '<div class="sub">اعلان جدیدی ندارید.</div>';
}
function ntSystem(){
  if (!("Notification" in window) || Notification.permission !== "granted" || !document.hidden) return;
  const rd = ntGet(NT_KEY), sy = ntGet(NT_SYS);
  NOTIFS.filter(x => !rd.includes(x.id) && !sy.includes(x.id)).forEach(x => {
    const o = { body: x.t, icon: "icon-192.png", tag: x.id, dir: "rtl", lang: "fa" };
    try { navigator.serviceWorker.ready.then(r => r.showNotification("Tony8", o)).catch(() => new Notification("Tony8", o)); sy.push(x.id); } catch (e) {}
  });
  ntPut(NT_SYS, sy);
}
function ntToggle(on){
  ["nt-bg", "nt-panel"].forEach(i => $(i).classList.toggle("hide", !on));
  if (!on) return;
  ntPermShow();
  ntRender();
  ntPut(NT_KEY, ntGet(NT_KEY).concat(NOTIFS.map(x => x.id)));
  setTimeout(ntRender, 1500);
}
$("bell").onclick = () => { loadNotifs(); ntToggle(true); };
$("nt-bg").onclick = $("nt-close").onclick = () => ntToggle(false);
/* Web Push واقعی (v39): تا VAPID_PUBLIC پر نشود، فقط اعلان ساده‌ی بالا کار می‌کند */
const VAPID_PUBLIC = "BHI1sUWqFCiEyzH9sVCio5_CVxKN0rqO3sZchcHfCDsX1biV3PfVSQNH1P0bRnJRJvPehMf_0vCueKvSZ5mID7M";
const pushOK = () => !!VAPID_PUBLIC && "PushManager" in window && "serviceWorker" in navigator && "Notification" in window;
const b64u = t => { const b = atob((t + "=".repeat((4 - t.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };
/* ثبت‌کننده‌ی جدا برای Push: sw.js اصلی اصلاً تغییر نمی‌کند */
const PUSH_SW = "push-sw.js", PUSH_SCOPE = "./push-scope/";
async function pushReg(){
  const r = (await navigator.serviceWorker.getRegistration(PUSH_SCOPE)) || await navigator.serviceWorker.register(PUSH_SW, { scope: PUSH_SCOPE });
  const w = r.installing || r.waiting;
  if (w && !r.active) await new Promise(ok => { const f = () => { if (w.state === "activated") { w.removeEventListener("statechange", f); ok(); } }; w.addEventListener("statechange", f); f(); });
  return r;
}
window.NT_PUSH = { ok: pushOK, on: pushOn, has: async () => { try { const r = await navigator.serviceWorker.getRegistration(PUSH_SCOPE); return !!(r && await r.pushManager.getSubscription()); } catch (e) { return false; } } };
async function ntPermShow(){
  let sh = "Notification" in window && Notification.permission === "default";
  if (pushOK()) { try { const r = await navigator.serviceWorker.getRegistration(PUSH_SCOPE); sh = !(r && await r.pushManager.getSubscription()); } catch (e) {} }
  $("nt-perm").classList.toggle("hide", !sh);
}
async function pushOn(){
  if (await Notification.requestPermission() !== "granted") return say("اجازه‌ی اعلان داده نشد. از تنظیمات مرورگر می‌توانی فعالش کنی.");
  const reg = await pushReg();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUBLIC) });
  const j = sub.toJSON();
  const { error } = await sb.rpc("save_push_subscription", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: String(navigator.userAgent).slice(0, 120) });
  if (error) { await sub.unsubscribe(); return say("فعال‌سازی ناموفق بود. دوباره تلاش کن."); }
  say("اعلان فعال شد. حتی وقتی اپ بسته است خبر می‌گیری.", "ok");
}
async function pushOff(){
  try {
    const r = await navigator.serviceWorker.getRegistration(PUSH_SCOPE), sub = r && await r.pushManager.getSubscription();
    if (sub) { const ep = sub.endpoint; sb.rpc("delete_push_subscription", { p_endpoint: ep }); await sub.unsubscribe(); }
  } catch (e) {}
}
$("out").addEventListener("click", () => { if (pushOK()) pushOff(); }, true);
$("nt-perm").onclick = async () => {
  try { if (pushOK()) await pushOn(); else await Notification.requestPermission(); } catch (e) { say("فعال‌سازی ناموفق بود."); }
  $("nt-perm").classList.add("hide");
};
setInterval(loadNotifs, 90000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadNotifs(); });
/* ===== v43: حراست هوشمند (شمارش ورود و خروج دم در؛ فقط روی همین دستگاه ذخیره می‌شود، بدون تغییر دیتابیس) ===== */
(function(){
const K = "hz_v1", SK = "hz_sess", fn = n => Number(n).toLocaleString("fa-IR");
let S = null; try { S = JSON.parse(localStorage.getItem(K) || "null"); } catch (e) {}
S = S || {}; S.guards = S.guards || []; S.log = S.log || []; S.mgr = S.mgr || ""; S.lock = S.lock || 0; S.fails = S.fails || 0;
let cur = null, origin = "app", view = "off", pad = "guard", sel = null, pin = "", pend = null, ed = null, range = "today", shift = "all", lastTap = 0, tt = 0;
const save = () => { try { localStorage.setItem(K, JSON.stringify(S)); } catch (e) { if (window.__dbg) window.__dbg("ذخیره حراست ناموفق"); } };
const ss = v => { try { v ? sessionStorage.setItem(SK, JSON.stringify(v)) : sessionStorage.removeItem(SK); } catch (e) {} };
const nd = v => String(v || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).trim();
async function hh(p){ try { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("hz|" + p)); return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, "0")).join(""); } catch (e) { let h = 5381; for (const c of "hz|" + p) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; return "p|" + h; } }
const isMgr = () => (window.HZ_ROLES || []).some(r => r === "organization_admin" || r === "area_manager" || r === "branch_manager");
const msg = t => { const m = $("hz-msg"); if (m) m.textContent = t; const d = document.querySelector(".hz-dots"); if (d) { d.classList.remove("shake"); void d.offsetWidth; d.classList.add("shake"); } if (navigator.vibrate) navigator.vibrate([40, 40, 40]); };
const tm = t => new Date(t).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
const mid = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
function ov(){ let o = $("hz-ov"); if (!o) { o = document.createElement("div"); o.id = "hz-ov"; o.className = "hz-ov hide"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); document.body.appendChild(o); } return o; }
function toast(t){ let e = $("hz-toast"); if (!e) { e = document.createElement("div"); e.id = "hz-toast"; e.className = "hz-toast"; e.setAttribute("role", "status"); document.body.appendChild(e); } e.textContent = t; e.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => e.classList.remove("on"), 1800); }
function insideG(g){ let n = 0; S.log.forEach(e => { if (e.t >= mid() && e.g === g) n += e.k === "in" ? 1 : -1; }); return Math.max(0, n); }
function inside(){ return insideG("m") + insideG("f"); }
function okLog(L){ const c = { m: 0, f: 0 }, m0 = mid(); return L.filter(e => e.t >= m0).sort((a, b) => a.t - b.t).every(e => { c[e.g] += e.k === "in" ? 1 : -1; return c[e.g] >= 0; }); }
const BAD = "این تغییر ممکن نیست؛ تعداد آقا یا خانم داخل منفی می‌شود.";
function today(){ const L = S.log.filter(e => e.t >= mid()), o = L.filter(e => e.k === "out"); return { i: L.length - o.length, o: o.length, b: o.filter(e => e.b === 1).length }; }
const ic = k => '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (k === "in" ? "M12 4v13M6 12l6 6 6-6" : "M12 20V7M6 12l6-6 6 6") + '"/></svg>';

const SH = '<div class="hz-sh" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.500-7-10V6z"/><path d="M9 12l2.200 2.200L15.500 10"/></svg></div>';
function loginHTML(){
  const mg = pad === "mgr", none = !mg && !S.guards.length;
  if (none) return SH + '<div class="hz-t">ورود حراست</div><div class="hz-empty">هنوز کسی برای حراست روی این دستگاه تعریف نشده است. مدیر باید از بخش «حراست هوشمند» یک نفر را با کد ۴ رقمی اضافه کند.</div>';
  return SH + '<div class="hz-t">' + (mg ? "کد مدیر را بزن" : "ورود حراست") + '</div><div class="hz-sub">' + (mg ? "برای خروج از حالت حراست" : "کد ۴ رقمی‌ات را بزن") + '</div>' +
    '<div class="hz-dots" aria-label="' + fn(pin.length) + ' از ۴ رقم">' + [0, 1, 2, 3].map(i => '<i class="' + (i < pin.length ? 'f' : '') + '"></i>').join("") + '</div><div class="hz-pad">' +
    [1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : '<button type="button" data-hz="key" data-k="' + k + '" aria-label="' + (k === "⌫" ? "پاک کردن" : k) + '">' + (typeof k === "number" ? fn(k) : k) + '</button>').join("") + '</div><div class="hz-msg" id="hz-msg" role="status"></div>';
}
function editHTML(){
  const d = ed.d, tg = (f, v, l, on) => '<button type="button" class="' + (on ? 'on' : '') + '" data-hz="eset" data-f="' + f + '" data-v="' + v + '">' + l + '</button>';
  let h = '<div class="hz-buy"><b>ویرایش ثبت · ' + tm(ed.t) + '</b><div class="hz-rs">' + tg("k", "in", "ورود", d.k === "in") + tg("k", "out", "خروج", d.k === "out") + '</div><div class="hz-rs">' + tg("g", "m", "آقا", d.g === "m") + tg("g", "f", "خانم", d.g === "f") + '</div>';
  if (d.k === "out") {
    h += '<small>خرید کرد؟</small><div class="hz-rs">' + tg("b", "1", "بله", d.b === 1) + tg("b", "0", "نه", d.b === 0) + tg("b", "x", "ثبت نشده", d.b == null) + '</div>';
    if (d.b === 1) h += '<small>تعداد قلم</small><div class="hz-st"><button type="button" data-hz="en" data-d="-1" aria-label="کم">−</button><b>' + fn(d.n || 1) + '</b><button type="button" data-hz="en" data-d="1" aria-label="زیاد">+</button></div>';
    if (d.b === 0) h += '<small>دلیل</small><div class="hz-rs">' + ["سایز نبود", "گران بود", "فقط دیدن"].map(r => tg("r", r, r, d.r === r)).join("") + '</div>';
  }
  return h + '<div class="hz-yn"><button type="button" class="hz-y" data-hz="esave">ذخیره</button><button type="button" data-hz="ecancel">انصراف</button></div><button type="button" class="hz-link" data-hz="edel">حذف این ثبت</button></div>';
}

function deskHTML(){
  const u = S.guards.find(g => g.id === cur) || { name: "" }, d = new Date(), t = today(), x = S.log[S.log.length - 1];
  const can = x && x.ui === cur && Date.now() - x.t < 6e5;
  let h = '<div class="hz-wrap"><div class="hz-top"><div class="hz-who"><i class="hz-av">' + esc(u.name.trim().charAt(0)) + '</i><div><b>' + esc(u.name) + '</b><small>شیفت ' + (d.getHours() < 15 ? "صبح" : "عصر") + ' · <span id="hz-clk">' + tm(d) + '</span></small></div></div>' +
    '<button type="button" class="hz-exit" data-hz="logout"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/></svg>خروج</button></div>' +
    '<div class="hz-hero"><small>داخل فروشگاه</small><b>' + fn(inside()) + '</b><div class="hz-mini"><span>ورود امروز<b>' + fn(t.i) + '</b></span><span>خروج امروز<b>' + fn(t.o) + '</b></span><span>خریدار<b>٪' + fn(t.o ? Math.round(t.b * 100 / t.o) : 0) + '</b></span></div></div><div class="hz-g4">' +
    [["in", "m", "ورود آقا"], ["in", "f", "ورود خانم"], ["out", "m", "خروج آقا"], ["out", "f", "خروج خانم"]].map(a => '<button type="button" class="hz-b ' + a[0] + '" data-hz="tap" data-k="' + a[0] + '" data-g="' + a[1] + '">' + ic(a[0]) + a[2] + '</button>').join("") + '</div>';
  if (ed) h += editHTML();
  else if (pend) {
    h += '<div class="hz-buy"><b>خرید کرد؟</b>';
    if (pend.s === "ask") h += '<div class="hz-yn"><button type="button" class="hz-y" data-hz="yes">بله</button><button type="button" data-hz="no">نه</button></div>';
    else if (pend.s === "yes") h += '<small>تعداد قلم</small><div class="hz-st"><button type="button" data-hz="dec" aria-label="کم">−</button><b>' + fn(pend.n) + '</b><button type="button" data-hz="inc" aria-label="زیاد">+</button></div><button type="button" class="hz-ok" data-hz="ok">ثبت</button>';
    else h += '<small>دلیل (اختیاری)</small><div class="hz-rs">' + ["سایز نبود", "گران بود", "فقط دیدن"].map(r => '<button type="button" data-hz="why" data-r="' + r + '">' + r + '</button>').join("") + '</div><button type="button" class="hz-link" data-hz="skip">بدون دلیل</button>';
    h += '</div>';
  }
  const rc = S.log.filter(e => e.t >= mid()).slice(-5).reverse().map(e => '<div class="hz-gl"><span>' + (e.k === "in" ? "ورود" : "خروج") + " " + (e.g === "m" ? "آقا" : "خانم") + (e.k === "out" ? (e.b === 1 ? " · خرید (" + fn(e.n || 1) + " قلم)" : e.b === 0 ? " · بدون خرید" : "") : "") + (e.ed ? " · ویرایش‌شده" : "") + '</span><span><small>' + tm(e.t) + '</small><button type="button" class="mini" data-hz="edit" data-t="' + e.t + '">ویرایش</button></span></div>').join("");
  return h + (rc ? '<div class="hz-rec">' + rc + '</div>' : "") + '<button type="button" class="hz-link" data-hz="undo"' + (can ? "" : " disabled") + '>↩ برگردان آخرین ثبت</button></div>';
}

function paint(){
  const o = ov(), au = $("hz-auth"), app = document.querySelector(".app");
  if (view === "off") { o.className = "hz-ov hide"; o.innerHTML = ""; if (app) app.inert = false; if (au && !au.classList.contains("hide")) au.innerHTML = loginHTML(); return; }
  if (app) app.inert = true;
  o.className = "hz-ov";
  o.innerHTML = view === "desk" ? deskHTML() : '<div class="hz-wrap hz-lg"><div class="hz-au">' + loginHTML() + '</div><button type="button" class="hz-link" data-hz="' + (pad === "mgr" ? "back" : "tomgr") + '">' + (pad === "mgr" ? "بازگشت" : "خروج مدیر") + '</button></div>';
}
function leave(){ cur = null; pend = null; ed = null; pin = ""; view = "off"; ss(null); paint(); }
function authOn(){
  origin = "auth"; pad = "guard"; pin = ""; if (!S.guards.some(g => g.id === sel)) sel = S.guards[0] && S.guards[0].id;
  ["t-login", "t-signup"].forEach(i => $(i).classList.remove("on")); $("t-guard").classList.add("on");
  $("au-cred").classList.add("hide"); $("hz-auth").classList.remove("hide"); paint();
}
window.hzAuthOff = () => { const g = $("t-guard"); if (!g) return; g.classList.remove("on"); $("au-cred").classList.remove("hide"); $("hz-auth").classList.add("hide"); pin = ""; };

async function tryPin(){
  const p = pin; pin = "";
  if (Date.now() < S.lock) { paint(); return msg("ورود چند لحظه قفل است؛ بعداً دوباره امتحان کن."); }
  let ok = false, g = null; const h = await hh(p);
  if (pad === "mgr") ok = !!S.mgr && h === S.mgr;
  else { g = S.guards.find(x => x.h === h); ok = !!g; }
  if (ok) { S.fails = 0; save(); if (pad === "mgr") { leave(); render(); return; } cur = g.id; pend = null; ed = null; view = "desk"; ss({ cur: cur, origin: origin }); return paint(); }
  S.fails++; const locked = S.fails >= 5; if (locked) { S.lock = Date.now() + 60000; S.fails = 0; } save(); paint();
  msg(locked ? "پنج بار اشتباه شد؛ ورود یک دقیقه قفل است." : "کد اشتباه است.");
}
function press(k){ if (navigator.vibrate) navigator.vibrate(8); if (k === "⌫") pin = pin.slice(0, -1); else if (pin.length < 4) pin += k; paint(); if (pin.length === 4) tryPin(); }

function stats(){
  const from = range === "today" ? mid() : mid() - 6 * 864e5;
  const L = S.log.filter(e => e.t >= from && (shift === "all" || (shift === "am") === (new Date(e.t).getHours() < 15)));
  const ins = L.filter(e => e.k === "in"), outs = L.filter(e => e.k === "out"), by = outs.filter(e => e.b === 1), no = outs.filter(e => e.b === 0 && e.r);
  const hrs = Array(24).fill(0); ins.forEach(e => hrs[new Date(e.t).getHours()]++);
  const rs = {}; no.forEach(e => rs[e.r] = (rs[e.r] || 0) + 1);
  return { L, ins, outs, by, no, hrs, rs, men: ins.filter(e => e.g === "m").length };
}
function dash(){
  const s = stats(), pc = (a, b) => b ? Math.round(a * 100 / b) : 0;
  const items = s.by.reduce((a, e) => a + (e.n || 0), 0), peak = Math.max.apply(null, s.hrs);
  let lo = s.hrs.findIndex(x => x > 0), hi = 23 - s.hrs.slice().reverse().findIndex(x => x > 0);
  if (lo < 0) { lo = 9; hi = 21; }
  let ch = ""; for (let i = lo; i <= hi; i++) ch += '<div class="' + (peak && s.hrs[i] === peak ? 'hz-pk' : '') + '"><span class="t"><i style="height:' + (peak ? Math.max(2, Math.round(s.hrs[i] * 100 / peak)) : 2) + '%"></i></span>' + fn(i) + '</div>';
  const mp = pc(s.men, s.ins.length), tot = s.no.length, op = (v, t, l) => '<option value="' + v + '"' + (t === v ? " selected" : "") + '>' + l + '</option>';
  return '<div class="hz-ctl"><select data-hz="range" aria-label="بازه">' + op("today", range, "امروز") + op("week", range, "۷ روز اخیر") + '</select><select data-hz="shift" aria-label="شیفت">' + op("all", shift, "همه شیفت‌ها") + op("am", shift, "صبح") + op("pm", shift, "عصر") + '</select></div>' +
    '<div class="hz-tl"><div><small>ورود</small><b>' + fn(s.ins.length) + '</b></div><div><small>خروج</small><b>' + fn(s.outs.length) + '</b></div><div><small>خریدار از بین خروجی‌ها</small><b>٪' + fn(pc(s.by.length, s.outs.length)) + '</b></div><div><small>میانگین قلم</small><b>' + fn(s.by.length ? Math.round(items * 10 / s.by.length) / 10 : 0) + '</b></div></div>' +
    '<div class="org-sub">ورودی ساعت‌به‌ساعت</div><div class="hz-ch">' + ch + '</div>' +
    '<div class="org-sub">آقا و خانم</div><div class="hz-bar"><i style="width:' + mp + '%"></i></div><div class="sub">آقا ٪' + fn(s.ins.length ? mp : 0) + ' · خانم ٪' + fn(s.ins.length ? 100 - mp : 0) + '</div>' +
    '<div class="org-sub">چرا نخریدند؟</div>' + (tot ? Object.keys(s.rs).map(r => '<div class="hz-gl"><span>' + esc(r) + '</span><b>٪' + fn(pc(s.rs[r], tot)) + '</b></div>').join("") : '<div class="sub">هنوز دلیلی ثبت نشده.</div>') +
    '<button type="button" class="mini" style="margin-top:10px" data-hz="csv">خروجی اکسل (CSV)</button>';
}
function render(){
  const el = $("hz-card"); if (!el) return;
  if (!isMgr()) { el.innerHTML = ""; return; }
  const gl = S.guards.map(g => '<div class="hz-gl"><span>' + esc(g.name) + '</span><span><button type="button" class="mini" data-hz="chg" data-id="' + esc(g.id) + '">تغییر کد</button><button type="button" class="mini" data-hz="del" data-id="' + esc(g.id) + '">حذف</button></span></div>').join("") || '<div class="sub">هنوز کسی برای حراست اضافه نشده.</div>';
  const body = '<div class="sub">هر نفر حراست با اسم و کد ۴ رقمی، فقط با کد خودش (بدون انتخاب اسم) از تب «حراست» در صفحه‌ی ورود اپ وارد می‌شود؛ پس کد هر نفر باید یکتا باشد. فقط صفحه‌ی حراست باز می‌شود؛ فروش و گزارش مالی دیده نمی‌شود. ثبت‌ها فقط روی همین گوشی ذخیره می‌شوند و بدون اینترنت هم کار می‌کنند. ثبت فقط شمارش است، بدون نام یا عکس مشتری.</div>' +
    '<div class="org-sub">کد مدیر (برای خروج از حالت حراست)</div><div class="row2"><input id="hz-mgr" class="ltr" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="' + (S.mgr ? "کد ذخیره شده؛ برای تغییر، کد جدید" : "۴ رقم") + '"><button type="button" data-hz="setmgr">ذخیره</button></div>' +
    '<div class="org-sub">افراد حراست</div>' + gl + '<div class="row2"><input id="hz-gn" maxlength="30" autocomplete="off" placeholder="اسم (مثلاً آقای احمدی)"><input id="hz-gp" class="ltr" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="کد ۴ رقمی"></div><button type="button" class="btn" style="margin-top:8px" data-hz="addg">افزودن به حراست</button>' +
    '<button type="button" class="btn" style="margin-top:12px" data-hz="start">شروع حالت حراست روی این گوشی</button><div class="sub" id="hz-note" role="status"></div>' +
    '<div class="org-sub">داشبورد حراست</div>' + dash();
  el.innerHTML = acc("hz", "حراست هوشمند", body, { open: false });
}
function csv(){
  const c = v => { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const rows = [["تاریخ", "ساعت", "شیفت", "نوع", "آقا/خانم", "ثبت‌کننده (حراست)", "خرید", "تعداد قلم", "دلیل نخریدن", "ویرایش‌شده"]].concat(S.log.map(e => { const d = new Date(e.t); return [d.toLocaleDateString("fa-IR"), tm(e.t), d.getHours() < 15 ? "صبح" : "عصر", e.k === "in" ? "ورود" : "خروج", e.g === "m" ? "آقا" : "خانم", e.u, e.k === "out" ? (e.b === 1 ? "بله" : e.b === 0 ? "نه" : "ثبت نشده") : "", e.n || "", e.r || "", e.ed ? "بله" : ""]; }));
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(c).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
  a.download = "herasat-" + new Date().toISOString().slice(0, 10) + ".csv"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

document.addEventListener("change", ev => { const t = ev.target, a = t && t.dataset && t.dataset.hz; if (a === "range") { range = t.value; render(); } else if (a === "shift") { shift = t.value; render(); } });
document.addEventListener("keydown", ev => {
  const au = $("hz-auth"), on = view === "login" || (view === "off" && au && !au.classList.contains("hide"));
  if (!on || ev.ctrlKey || ev.metaKey || (ev.target.matches && ev.target.matches("input,select,textarea"))) return;
  const k = nd(ev.key); if (/^\d$/.test(k)) press(k); else if (ev.key === "Backspace") press("⌫");
});
document.addEventListener("click", async ev => {
  const b = ev.target.closest && ev.target.closest("[data-hz]"); if (!b) return;
  const a = b.dataset.hz, note = t => { const n = $("hz-note"); if (n) n.textContent = t; };
  if (a === "range" || a === "shift") return;
  if (a === "setmgr") { const v = nd($("hz-mgr").value); if (!/^\d{4}$/.test(v)) return note("کد مدیر باید ۴ رقم باشد."); const mh = await hh(v); if (S.guards.some(g => g.h === mh)) return note("این کد مال یکی از افراد حراست است؛ کد دیگری بگذار."); S.mgr = mh; save(); render(); note("کد مدیر ذخیره شد."); }
  else if (a === "addg") { const n = $("hz-gn").value.trim().slice(0, 30), p = nd($("hz-gp").value); if (!n) return note("اسم را بنویس."); if (!/^\d{4}$/.test(p)) return note("کد باید ۴ رقم باشد."); if (S.guards.some(g => g.name === n)) return note("این اسم قبلاً ثبت شده است."); const ph = await hh(p); if (S.guards.some(g => g.h === ph) || (S.mgr && S.mgr === ph)) return note("این کد قبلاً استفاده شده؛ کد دیگری انتخاب کن."); if (S.guards.length >= 12) return note("حداکثر ۱۲ نفر."); S.guards.push({ id: "g" + Date.now().toString(36), name: n, h: ph }); save(); render(); }
  else if (a === "chg") { const g = S.guards.find(x => x.id === b.dataset.id), p = g && nd(await UI.prompt("کد جدید ۴ رقمی برای «" + g.name + "»") || ""); if (p) { if (/^\d{4}$/.test(p)) { const ph = await hh(p); if (S.guards.some(x => x !== g && x.h === ph) || (S.mgr && S.mgr === ph)) return note("این کد قبلاً استفاده شده؛ کد دیگری انتخاب کن."); g.h = ph; save(); note("کد جدید ذخیره شد."); } else note("کد باید ۴ رقم باشد."); } }
  else if (a === "del") { if (await UI.confirm("این فرد از حراست حذف شود؟ ثبت‌های قبلی او می‌ماند.")) { S.guards = S.guards.filter(g => g.id !== b.dataset.id); save(); render(); } }
  else if (a === "start") { if (!S.guards.length) return note("اول یک نفر برای حراست اضافه کن."); if (!S.mgr) return note("اول کد مدیر را ذخیره کن."); origin = "app"; pad = "guard"; pin = ""; view = "login"; ss({ origin: "app", login: 1 }); paint(); }
  else if (a === "csv") { if (!S.log.length) return note("هنوز ثبتی نیست."); csv(); }
  else if (a === "pick") { sel = b.dataset.id; pin = ""; paint(); }
  else if (a === "key") press(b.dataset.k);
  else if (a === "tomgr") { pad = "mgr"; pin = ""; paint(); }
  else if (a === "back") { pad = "guard"; pin = ""; paint(); }
  else if (a === "logout") {
    pend = null; ed = null; cur = null; pin = "";
    if (origin === "auth") { leave(); if (typeof show === "function") show("v-auth"); authOn(); }
    else { sel = S.guards[0] && S.guards[0].id; view = "login"; ss({ origin: "app", login: 1 }); paint(); }
  }
  else if (a === "tap") {
    const u = S.guards.find(g => g.id === cur); if (!u) return;
    const now = Date.now(); if (now - lastTap < 250) return; lastTap = now;
    const k = b.dataset.k, g = b.dataset.g; ed = null;
    if (k === "out" && insideG(g) < 1) return toast(g === "m" ? "آقایی داخل ثبت نشده؛ اول ورود آقا را ثبت کن." : "خانمی داخل ثبت نشده؛ اول ورود خانم را ثبت کن.");
    const e = { t: now, k: k, g: g, u: u.name, ui: u.id, b: null, n: 0, r: "" };
    S.log.push(e); save(); pend = k === "out" ? { e: e, s: "ask", n: 1 } : null;
    if (navigator.vibrate) navigator.vibrate(15);
    toast((k === "in" ? "ورود " : "خروج ") + (g === "m" ? "آقا" : "خانم") + " ثبت شد"); paint();
  }
  else if (a === "undo") { const x = S.log[S.log.length - 1]; if (!x || x.ui !== cur || Date.now() - x.t > 6e5) return; S.log.pop(); if (pend && pend.e === x) pend = null; save(); toast("آخرین ثبت برگشت خورد"); paint(); }
  else if (a === "edit") { const e = S.log.find(x => String(x.t) === b.dataset.t); if (!e) return; pend = null; ed = { t: e.t, d: { k: e.k, g: e.g, b: e.b == null ? null : e.b, n: e.n || 0, r: e.r || "" } }; paint(); }
  else if (a === "eset" && ed) { const f = b.dataset.f, v = b.dataset.v; if (f === "b") { ed.d.b = v === "x" ? null : +v; if (ed.d.b === 1 && !ed.d.n) ed.d.n = 1; } else ed.d[f] = v; paint(); }
  else if (a === "en" && ed) { ed.d.n = Math.max(1, Math.min(99, (ed.d.n || 1) + +b.dataset.d)); paint(); }
  else if (a === "ecancel") { ed = null; paint(); }
  else if (a === "edel" && ed) { if (!await UI.confirm("این ثبت حذف شود؟")) return; const i = S.log.findIndex(x => x.t === ed.t); if (i > -1) { if (!okLog(S.log.filter((_, j) => j !== i))) return toast(BAD); if (pend && pend.e === S.log[i]) pend = null; S.log.splice(i, 1); save(); } ed = null; toast("ثبت حذف شد"); paint(); }
  else if (a === "esave" && ed) { const e = S.log.find(x => x.t === ed.t), d = ed.d; if (e && !okLog(S.log.map(x => x === e ? { t: x.t, k: d.k, g: d.g } : x))) return toast(BAD); if (e) { e.k = d.k; e.g = d.g; if (d.k === "out") { e.b = d.b; e.n = d.b === 1 ? (d.n || 1) : 0; e.r = d.b === 0 ? d.r : ""; } else { e.b = null; e.n = 0; e.r = ""; } e.ed = 1; if (pend && pend.e === e) pend = null; save(); } ed = null; toast("ویرایش ذخیره شد"); paint(); }
  else if (!pend) return;
  else if (a === "yes") { pend.s = "yes"; paint(); } else if (a === "no") { pend.e.b = 0; pend.s = "why"; save(); paint(); }
  else if (a === "inc") { pend.n = Math.min(99, pend.n + 1); paint(); } else if (a === "dec") { pend.n = Math.max(1, pend.n - 1); paint(); }
  else if (a === "ok") { pend.e.b = 1; pend.e.n = pend.n; pend = null; save(); paint(); }
  else if (a === "why") { pend.e.r = b.dataset.r; pend = null; save(); paint(); }
  else if (a === "skip") { pend = null; paint(); }
});
const tg = $("t-guard"); if (tg) tg.onclick = authOn;
const hzCard = $("hz-card");
if (hzCard) hzCard.addEventListener("toggle", ev => { const d = ev.target, k = d && d.dataset && d.dataset.key; if (!k) return; if (d.open) OPEN.add(k); else OPEN.delete(k); }, true);
$("n-org").addEventListener("click", () => { try { render(); } catch (e) {} });
setInterval(() => { const c = $("hz-clk"); if (c) c.textContent = tm(Date.now()); }, 20000);
try { const x = JSON.parse(sessionStorage.getItem(SK) || "null"); if (x) { origin = x.origin || "app"; if (x.cur && S.guards.some(g => g.id === x.cur)) { cur = x.cur; view = "desk"; } else if (x.login && S.guards.length) { sel = S.guards[0].id; view = "login"; } paint(); } } catch (e) {}
window.hzRender = render;
})();
