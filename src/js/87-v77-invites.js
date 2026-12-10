/* ===== v77: راه‌اندازی از راه دور — لینک و QR دعوت با انقضا (فروشنده و حراست)، درخواست حراست، نشان «منتظر تأیید» =====
   سرور: sql/v77-invites.sql (invite_*، guard_request_*، setup_status). QR: window.QR77 (فایل 86).
   بخش مدیر: «راه‌اندازی و دعوت» (کلید st-<سازمان>) از v50Render ساخته می‌شود.
   مهمان: لینک #join=TOKEN (فروشنده) یا #guard=TOKEN (حراست) را می‌گیرد و پنجره‌ی دعوت نشان می‌دهد.
   کلید localStorage: inv77 = دعوت ذخیره‌شده تا بعد از ورود/ثبت‌نام (۳ روز). */
(function(){
"use strict";
const E = s => esc(String(s == null ? "" : s));
const fa = v => Number(v || 0).toLocaleString("fa-IR");
const $$ = id => document.getElementById(id);
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const MSGS = [
  [/Too many invites/, "لینک فعال زیاد داری؛ یکی را باطل کن."], [/Invalid invite/, "این دعوت منقضی یا باطل شده است. از مدیر لینک تازه بخواه."],
  [/Membership already exists/, "قبلاً عضو این سازمان هستی یا درخواستت در انتظار تأیید است."], [/Too many requests/, "تعداد درخواست‌های منتظر زیاد است؛ به مدیر بگو بررسی کند."],
  [/Invalid name/, "نام را درست بنویس (۲ تا ۴۰ حرف)."], [/Code already used|Code used/, "این کد قبلاً به کس دیگری داده شده."], [/Subscription required/, "اشتراک سازمان تمام شده است."],
  [/Not authorized/, "برای این کار دسترسی نداری."], [/Authentication required/, "اول وارد شو."]
];
const ERR = e => { const s = String((e && (e.gcode || e.message)) || e || ""); for (const m of MSGS) if (m[0].test(s)) return m[1]; return "انجام نشد؛ اینترنت را چک کن و دوباره امتحان کن."; };
let tt7 = 0;
const toast = t => { let e = $$("hz-toast"); if (!e) { e = document.createElement("div"); e.id = "hz-toast"; e.className = "hz-toast"; e.setAttribute("role", "status"); document.body.appendChild(e); } e.textContent = t; e.classList.add("on"); clearTimeout(tt7); tt7 = setTimeout(() => e.classList.remove("on"), 2600); };
const base = () => location.origin + location.pathname.replace(/[^/]*$/, "");
const linkOf = (kind, tok) => base() + "install.html" + (kind === "manager" ? "?for=manager" : "") + "#" + (kind === "guard" ? "guard" : "join") + "=" + tok;
const left = t => { const m = Math.floor((new Date(t) - Date.now()) / 60000); if (m <= 0) return "تمام شده"; if (m < 60) return fa(m) + " دقیقه"; if (m < 2880) return fa(Math.floor(m / 60)) + " ساعت"; return fa(Math.floor(m / 1440)) + " روز"; };
const orgOf = O => ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []).find(m => m.organization_id === O) || {};
const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); toast(ok || "کپی شد"); } catch (e) { try { prompt("این متن را کپی کن:", t); } catch (x) {} } };
const share = async t => { try { if (navigator.share) await navigator.share({ text: t }); else window.open("https://wa.me/?text=" + encodeURIComponent(t), "_blank", "noopener"); } catch (e) {} };
const DUR = { seller: [[24, "۲۴ ساعت"], [168, "۷ روز"], [720, "۳۰ روز"]], guard: [[1, "۱ ساعت"], [24, "۲۴ ساعت"], [168, "۷ روز"]], manager: [[1, "۱ ساعت"], [24, "۲۴ ساعت"], [72, "۳ روز"], [168, "۷ روز"]] };
const USES = { seller: [[1, "۱ نفر"], [5, "۵ نفر"], [20, "۲۰ نفر"], [100, "۱۰۰ نفر"]], guard: [[1, "۱ نفر"], [3, "۳ نفر"], [10, "۱۰ نفر"]], manager: [[1, "۱ نفر"], [3, "۳ نفر"], [5, "۵ نفر"]] };
const DEF = { seller: [168, 20], guard: [24, 3], manager: [24, 1] };
const MROLES = [["branch_manager", "مدیر بخش"], ["area_manager", "سرپرست"], ["accountant", "حسابدار"]];
const mrole = r => (MROLES.find(x => x[0] === r) || [0, "مدیر"])[1];

/* ================= بخش مدیر: راه‌اندازی و دعوت ================= */
function msgOf(kind, O, tok, until, role){
  const nm = orgOf(O).organization_name || "سازمان", lk = linkOf(kind, tok);
  if (kind === "manager") return "دعوت «" + mrole(role) + "» در «" + nm + "» (اپ فروش): این لینک را باز کن، اپ را نصب کن (یا با مرورگر ادامه بده)، بعد با حساب خودت وارد شو یا ثبت‌نام کن. مدیر سازمان که تأیید کند، وارد می‌شوی.\n" + lk + "\n(تا " + left(until) + " دیگر معتبر است؛ لینک را به کسی نفرست)";
  return kind === "guard" ? "حراست «" + nm + "»: این لینک را باز کن و اسمت را بفرست تا مدیر تأییدت کند.\n" + lk + "\n(تا " + left(until) + " دیگر معتبر است)"
    : "به «" + nm + "» در اپ فروش بپیوند: این لینک را باز کن، اپ را نصب کن (یا با مرورگر ادامه بده)، بعد وارد شو یا ثبت‌نام کن؛ مدیر تأییدت می‌کند.\n" + lk + "\n(تا " + left(until) + " دیگر معتبر است)";
}
function panel(el, kind, inv){
  const O = el.dataset.org, T = kind === "guard" ? "حراست" : kind === "manager" ? "مدیران" : "فروشنده";
  const act = inv.filter(i => i.kind === kind && i.state === "active");
  const sel = (id, arr, d) => '<select id="' + id + '-' + kind + '" class="iv-sel">' + arr.map(x => '<option value="' + x[0] + '"' + (x[0] === d ? " selected" : "") + '>' + x[1] + '</option>').join("") + '</select>';
  let h = '<div class="org-sub">لینک و QR دعوت ' + T + '</div><div class="sub">' + (kind === "manager" ? "برای هر مدیر جدا لینک بساز و فقط برای خودش بفرست. لینک کوتاه‌مدت و کم‌ظرفیت است و بعد از ورود، درخواستش پیش تو می‌آید تا تأیید کنی." : kind === "guard" ? "حراست با لینک اسمش را می‌فرستد؛ تو تأیید می‌کنی و کد شخصی خودکار ساخته می‌شود." : "فروشنده با لینک (یا اسکن QR) وارد می‌شود؛ درخواستش پیش تو می‌آید تا تأیید کنی.") + '</div>' +
    '<div class="iv-ctl"><label>اعتبار' + sel("iv-d", DUR[kind], DEF[kind][0]) + '</label><label>ظرفیت' + sel("iv-u", USES[kind], DEF[kind][1]) + '</label>' + (kind === "manager" ? '<label>نقش<select id="iv-r-manager" class="iv-sel">' + MROLES.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join("") + '</select></label>' : "") + '</div>' +
    '<button type="button" class="btn" data-iv="mk" data-k="' + kind + '">ساخت لینک و QR</button>';
  const sh = el._show && el._show.kind === kind ? act.find(i => i.token === el._show.token) : null;
  if (sh) {
    const lk = linkOf(kind, sh.token);
    let qr = ""; try { qr = QR77.svg(lk, 210); } catch (e) { qr = '<div class="sub">ساخت QR انجام نشد؛ از لینک استفاده کن.</div>'; }
    h += '<div class="iv-card"><div class="iv-qr">' + qr + '</div><div class="iv-lk" dir="ltr">' + E(lk) + '</div><div class="sub">معتبر تا ' + E(left(sh.expires_at)) + ' دیگر · ' + fa(sh.used) + ' از ' + fa(sh.max_uses) + ' نفر استفاده کردند</div>' +
      '<div class="iv-btns"><button type="button" class="mini" data-iv="cl" data-t="' + E(sh.token) + '" data-k="' + kind + '">کپی لینک</button><button type="button" class="mini" data-iv="cm" data-t="' + E(sh.token) + '" data-k="' + kind + '" data-u="' + E(sh.expires_at) + '" data-r="' + E(sh.role || "") + '">کپی پیام</button><button type="button" class="mini" data-iv="sh" data-t="' + E(sh.token) + '" data-k="' + kind + '" data-u="' + E(sh.expires_at) + '" data-r="' + E(sh.role || "") + '">ارسال</button></div></div>';
  }
  if (act.length) h += '<div class="iv-list">' + act.map(i => '<div class="iv-r"><span>' + (kind === "manager" ? E(mrole(i.role)) + " · " : "") + E(left(i.expires_at)) + ' مانده · ' + fa(i.used) + '/' + fa(i.max_uses) + '</span><span class="iv-btns"><button type="button" class="mini" data-iv="qr" data-t="' + E(i.token) + '" data-k="' + kind + '">نمایش QR</button><button type="button" class="mini" data-iv="rv" data-id="' + E(i.id) + '">باطل</button></span></div>').join("") + '</div>';
  return h;
}
function pendingBox(el, mem, grq, doors){
  const n = mem.length + grq.length; if (!n) return "";
  const rf = typeof ROLE_FA !== "undefined" ? ROLE_FA : {};
  let h = '<div class="iv-pend"><b>' + fa(n) + ' نفر منتظر تأیید</b>';
  mem.forEach(x => { h += '<div class="iv-r"><span>' + E(x.full_name || x.name || "کاربر جدید") + ' <small class="iv-chip">' + E(rf[x.role] || "فروشنده") + '</small></span><span class="iv-btns"><button type="button" class="mini ok" data-iv="mok" data-id="' + E(x.membership_id) + '">تأیید</button><button type="button" class="mini" data-iv="mno" data-id="' + E(x.membership_id) + '">رد</button></span></div>'; });
  if (grq.length && doors.length) h += '<label class="iv-door">درب حراست جدید<select id="iv-door" class="iv-sel"><option value="">بدون درب (بعداً)</option>' + doors.map(d => '<option value="' + E(d.id) + '">' + E(d.name) + '</option>').join("") + '</select></label>';
  grq.forEach(x => { h += '<div class="iv-r"><span>' + E(x.name) + ' <small class="iv-chip g">حراست</small></span><span class="iv-btns"><button type="button" class="mini ok" data-iv="gok" data-id="' + E(x.id) + '" data-n="' + E(x.name) + '">تأیید و ساخت کد</button><button type="button" class="mini" data-iv="gno" data-id="' + E(x.id) + '">رد</button></span></div>'; });
  return h + '</div>';
}
function steps(el, st){
  const O = el.dataset.org, done = [st.branches > 0, st.doors > 0, st.guards > 0, st.members > 0 || st.pending_members > 0 || st.invites > 0, st.sales > 0];
  const n = done.filter(Boolean).length;
  let hid = null; try { hid = localStorage.getItem("chk82_" + O); } catch (e) {}
  if (n === 5 || hid === "1") return '<div class="iv-prog"><b>' + (n === 5 ? "✓ راه‌اندازی کامل است" : "چک‌لیست راه‌اندازی بسته شد") + "</b></div>";
  const S = (i, t, sub, body) => '<div class="iv-s ' + (done[i] ? "ok" : "") + '"><span class="iv-n">' + (done[i] ? "✓" : fa(i + 1)) + '</span><div><b>' + t + '</b>' + (done[i] ? "" : '<small>' + sub + '</small>' + (body || "")) + '</div></div>';
  const inp = (cls, ph, a, bt) => '<div class="iv-row"><input class="' + cls + '" maxlength="40" autocomplete="off" placeholder="' + ph + '"><button type="button" class="mini" data-iv="' + a + '">' + bt + '</button></div>';
  return '<div class="iv-prog"><b>راه‌اندازی: ' + fa(n) + ' از ۵</b><div class="iv-bar"><i style="width:' + (n * 20) + '%"></i></div></div>' +
    S(0, "بخش (شعبه)", "فروشنده‌ها و پورسانت‌ها به بخش وصل می‌شوند.", inp("iv-br", "نام بخش (مثلاً فروشگاه مرکزی)", "br", "افزودن")) +
    S(1, "درب حراست", "هر درب که حراست کنارش می‌نشیند، مثلاً «درب اصلی».", inp("iv-dr", "نام درب (مثلاً درب اصلی)", "dr", "افزودن")) +
    S(2, "افراد حراست", "از «لینک دعوت حراست» پایین استفاده کن یا مستقیم بساز.", '<div class="iv-row"><input class="iv-gn" maxlength="40" autocomplete="off" placeholder="اسم حراست"><button type="button" class="mini" data-iv="gd">ساخت با کد خودکار</button></div>') +
    S(3, "دعوت فروشنده‌ها", "لینک یا QR دعوت فروشنده را بساز و بفرست.", "") +
    S(4, "اولین فروش", "از تب «افزودن» یک فروش ثبت کن تا گزارش‌ها پر شوند.", "") + '<button type="button" class="mini" data-d82="hide" data-o="' + O + '">این مرحله‌ها را نمی‌خواهم</button>';
}
async function setup(el){
  const O = el.dataset.org;
  if (!el._wired) { el._wired = true; el.addEventListener("click", ev => { const b = ev.target.closest("[data-iv]"); if (b) act(el, b); }); }
  const [st, inv, grq, mem, doors] = await Promise.all([rpc("setup_status", { p_org: O }), rpc("invite_list", { p_org: O }), rpc("guard_request_list", { p_org: O }),
    rpc("list_organization_members", { p_organization_id: O }).catch(() => []), rpc("gate_door_list", { p_org: O }).catch(() => [])]);
  const pm = (mem || []).filter(x => x.status === "pending" && x.role !== "organization_admin");
  let h = pendingBox(el, pm, grq || [], doors || []);
  if (el._res) h += '<div class="iv-res"><b>' + E(el._res.title) + '</b><pre dir="rtl">' + E(el._res.text) + '</pre><div class="iv-btns"><button type="button" class="mini" data-iv="rc">کپی پیام</button><button type="button" class="mini" data-iv="rs">ارسال</button><button type="button" class="mini" data-iv="rx">بستن</button></div></div>';
  h += steps(el, st) + panel(el, "seller", inv || []) + panel(el, "guard", inv || []) + panel(el, "manager", inv || []);
  el.innerHTML = h;
  setBadge(O, pm.length + (grq || []).length);
}
function rnd6(){ const a = new Uint32Array(1); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : (a[0] = Math.floor(Math.random() * 4e9)); return String(100000 + (a[0] % 900000)); }
async function gadm(body){
  const r = await sb.functions.invoke("guard-admin", { body: body }); let d = r.data;
  if (r.error && r.error.context && r.error.context.json) { try { d = await r.error.context.json(); } catch (e) {} }
  if (!d || !d.ok) { const e = new Error((d && d.error) || "server"); e.gcode = (d && d.error) || "server"; throw e; }
  return d;
}
async function makeGuard(O, name, door){
  let code, cr, tries = 0;
  for (;;) { code = rnd6(); try { cr = await gadm({ action: "create", org: O, name: name, code: code, branch: null }); break; } catch (e) { if (/Code already used|Code used/.test(String(e.gcode || e.message)) && ++tries < 4) continue; throw e; } }
  if (door) { let gid = cr.guard_id || (cr.guard && cr.guard.id) || null;
    if (!gid) { const l = await rpc("gate_guard_list", { p_org: O }); const m = (l || []).filter(x => x.name === name); gid = m.length ? m[m.length - 1].id : null; }
    if (gid) await rpc("gate_guard_set_door", { p_org: O, p_guard: gid, p_door: door }); }
  const o = orgOf(O);
  return { title: "کد حراست «" + name + "» ساخته شد", code: code, text: "سلام " + name + "\nورود حراست «" + (o.organization_name || "سازمان") + "»:\n۱) اپ را باز کن: " + base() + "\n۲) در صفحه‌ی ورود، تب «حراست» را بزن\n۳) کد سازمان: " + (o.invite_code || "") + "\n۴) کد شخصی: " + code };
}
async function act(el, b){
  const a = b.dataset.iv, O = el.dataset.org, g = (cls) => ((el.querySelector("." + cls) || {}).value || "").trim();
  const run = async fn => { b.disabled = true; try { await fn(); } catch (e) { toast(ERR(e)); } b.disabled = false; };
  const refresh = async () => { await setup(el); try { badge(true); } catch (e) {} };
  if (a === "mk") { const k = b.dataset.k; return run(async () => { const h = +el.querySelector("#iv-d-" + k).value, u = +el.querySelector("#iv-u-" + k).value; const r = k === "manager" ? await rpc("invite_create_mgr", { p_org: O, p_role: el.querySelector("#iv-r-manager").value, p_hours: h, p_max: u }) : await rpc("invite_create", { p_org: O, p_kind: k, p_hours: h, p_max: u }); el._show = { kind: k, token: r.token }; await refresh(); }); }
  if (a === "qr") { el._show = { kind: b.dataset.k, token: b.dataset.t }; return setup(el); }
  if (a === "cl") return copy(linkOf(b.dataset.k, b.dataset.t), "لینک کپی شد");
  if (a === "cm") return copy(msgOf(b.dataset.k, O, b.dataset.t, b.dataset.u, b.dataset.r), "پیام کپی شد");
  if (a === "sh") return share(msgOf(b.dataset.k, O, b.dataset.t, b.dataset.u, b.dataset.r));
  if (a === "rv") { if (!await UI.confirm("این لینک باطل شود؟ کسی که لینک را دارد دیگر نمی‌تواند از آن استفاده کند.")) return; return run(async () => { await rpc("invite_revoke", { p_org: O, p_id: b.dataset.id }); el._show = null; await refresh(); }); }
  if (a === "br") { const n = g("iv-br"); if (n.length < 2) return toast("نام بخش را بنویس."); return run(async () => { await rpc("create_branch", { p_organization_id: O, p_name: n }); await refresh(); }); }
  if (a === "dr") { const n = g("iv-dr"); if (n.length < 2) return toast("نام درب را بنویس."); return run(async () => { await rpc("gate_door_save", { p_org: O, p_door: null, p_name: n }); await refresh(); }); }
  if (a === "gd") { const n = g("iv-gn"); if (n.length < 2) return toast("اسم حراست را بنویس."); return run(async () => { el._res = await makeGuard(O, n, ""); await refresh(); }); }
  if (a === "mok" || a === "mno") { if (a === "mno" && !await UI.confirm("این درخواست رد شود؟")) return; return run(async () => { await rpc("review_organization_membership", { p_membership_id: b.dataset.id, p_decision: a === "mok" ? "approved" : "rejected" }); toast(a === "mok" ? "عضو تأیید شد" : "رد شد"); try { if (typeof ORG_T !== "undefined") ORG_T = 0; } catch (e) {} await refresh(); }); }
  if (a === "gok") { const n = b.dataset.n, door = (el.querySelector("#iv-door") || {}).value || ""; return run(async () => { el._res = await makeGuard(O, n, door); await rpc("guard_request_decide", { p_org: O, p_id: b.dataset.id, p_approve: true }); await refresh(); }); }
  if (a === "gno") { if (!await UI.confirm("این درخواست حراست رد شود؟")) return; return run(async () => { await rpc("guard_request_decide", { p_org: O, p_id: b.dataset.id, p_approve: false }); await refresh(); }); }
  if (a === "rc") return copy(el._res.text, "پیام کپی شد");
  if (a === "rs") return share(el._res.text);
  if (a === "rx") { el._res = null; return setup(el); }
}

/* ---- باز کردن بخش از جاهای دیگر (کارت شروع سریع، نشان) ---- */
function open(O){
  try { setPage("org"); } catch (e) { const n = $$("n-org"); if (n) n.click(); }
  const go = () => { const d = document.querySelector('#v50-card details[data-key="st-' + O + '"]'); if (!d) return false; d.open = true; try { ROLES80.openGroupFor("st-" + O); } catch (e) {} setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 250); return true; };
  if (!go()) { let k = 0; const t = setInterval(() => { if (go() || ++k > 10) clearInterval(t); }, 300); }
}

/* ================= نشان «N نفر منتظر تأیید» ================= */
const PEND = {}; let badgeT = 0, bannerEl = null;
function setBadge(O, n){ PEND[O] = n; paintBadge(); }
function paintBadge(){
  const tot = Object.keys(PEND).reduce((a, k) => a + (PEND[k] || 0), 0), nb = $$("n-org");
  if (nb) { let i = nb.querySelector(".b77"); if (!i) { i = document.createElement("i"); i.className = "b77"; nb.appendChild(i); } i.textContent = fa(tot); i.classList.toggle("hide", !tot); }
  const home = $$("p-home"); if (!home) return;
  if (!bannerEl) { bannerEl = document.createElement("div"); bannerEl.id = "pb77"; bannerEl.className = "glass panel hide"; bannerEl.addEventListener("click", () => { const O = bannerEl.dataset.org; if (O) open(O); }); }
  if (bannerEl.parentNode !== home) home.insertBefore(bannerEl, home.firstChild);
  const first = Object.keys(PEND).find(k => PEND[k] > 0);
  bannerEl.dataset.org = first || "";
  bannerEl.classList.toggle("hide", !tot);
  bannerEl.innerHTML = tot ? '<b>' + fa(tot) + ' نفر منتظر تأیید</b><span>بزن تا بررسی کنی</span>' : "";
}
async function badge(force){
  if (typeof USER === "undefined" || !USER || typeof sb === "undefined" || !sb) { Object.keys(PEND).forEach(k => delete PEND[k]); paintBadge(); return; }
  if (document.hidden && !force) return; if (!force && Date.now() - badgeT < 25000) return; badgeT = Date.now();
  const adm = ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []).filter(m => m.status === "approved" && m.role === "organization_admin");
  const keep = new Set(adm.map(m => m.organization_id)); Object.keys(PEND).forEach(k => { if (!keep.has(k)) delete PEND[k]; });
  for (const m of adm) { try { const s = await rpc("setup_status", { p_org: m.organization_id }); PEND[m.organization_id] = (+s.pending_members || 0) + (+s.pending_guards || 0); } catch (e) {} }
  paintBadge();
}
setInterval(() => badge(false), 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) badge(false); });
setTimeout(() => badge(false), 2500);
setInterval(() => { if (!bannerEl || !bannerEl.parentNode) paintBadge(); }, 4000);

/* ================= مهمان: باز کردن لینک دعوت ================= */
const SK = "inv77";
const store = { get(){ try { const v = JSON.parse(localStorage.getItem(SK) || "null"); if (v && Date.now() - v.at < 3 * 864e5) return v; } catch (e) {} return null; }, set(v){ try { localStorage.setItem(SK, JSON.stringify(v)); } catch (e) {} }, clear(){ try { localStorage.removeItem(SK); } catch (e) {} } };
(function grab(){
  const m = /[#&](join|guard)=([A-Za-z0-9]{8,24})/.exec(location.hash || ""); if (!m) return;
  store.set({ k: m[1], t: m[2].toUpperCase(), at: Date.now() });
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
})();
let ov = null, shown = "";
function modal(h){ if (!ov) { ov = document.createElement("div"); ov.id = "inv77"; ov.setAttribute("role", "dialog"); document.body.appendChild(ov); } ov.innerHTML = '<div class="iv-m">' + h + '</div>'; }
function closeModal(){ if (ov) { ov.remove(); ov = null; } }
async function flow(){
  const v = store.get(); if (!v || typeof sb === "undefined" || !sb) return;
  const key = v.k + v.t + (typeof USER !== "undefined" && USER ? "1" : "0"); if (shown === key) return; shown = key;
  let pk; try { pk = await rpc("invite_peek", { p_token: v.t }); } catch (e) { shown = ""; return; }
  if (!pk || !pk.ok) { store.clear(); modal('<h3>دعوت معتبر نیست</h3><p>این لینک منقضی یا باطل شده است. از مدیر یک لینک تازه بخواه.</p><button type="button" class="btn" data-i7="x">باشه</button>'); return; }
  const org = E(pk.org_name || "سازمان");
  if (pk.kind === "seller" || pk.kind === "manager") {
    const mg = pk.kind === "manager", rl = mg ? " (" + E(mrole(pk.role)) + ")" : "";
    if (typeof USER === "undefined" || !USER) { modal('<h3>دعوت به «' + org + '»</h3><p>برای ادامه وارد شو یا ثبت‌نام کن. بعد از ورود، درخواستت' + (mg ? rl : "") + ' خودکار برای مدیر سازمان ارسال می‌شود.</p><button type="button" class="btn" data-i7="x">ادامه</button>'); return; }
    try { const r = await rpc("invite_join", { p_token: v.t }); store.clear(); try { if (typeof ORG_T !== "undefined") ORG_T = 0; if (typeof loadOrg === "function") loadOrg(); } catch (e) {}
      modal('<h3>درخواست ارسال شد ✓</h3><p>درخواست عضویتت در «' + E(r.organization_name || pk.org_name) + '» برای مدیر رفت. وقتی تأیید کند اعلان می‌گیری.</p><button type="button" class="btn" data-i7="x">باشه</button>');
    } catch (e) { store.clear(); modal('<h3>انجام نشد</h3><p>' + E(ERR(e)) + '</p><button type="button" class="btn" data-i7="x">باشه</button>'); }
    return;
  }
  /* حراست */
  const have = '<button type="button" class="iv-l" data-i7="have" data-o="' + E(pk.org_code || "") + '">کد شخصی دارم؛ وارد شوم</button>';
  modal('<h3>دعوت حراست «' + org + '»</h3><p>اسمت را بنویس تا برای مدیر برود. مدیر که تأیید کند، کد شخصی را برایت می‌فرستد.</p><input id="i7-name" maxlength="40" autocomplete="off" placeholder="اسم و فامیل"><button type="button" class="btn" data-i7="gs">ارسال درخواست</button>' + have);
}
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-i7]"); if (!b) return; const a = b.dataset.i7;
  if (a === "x") { closeModal(); return; }
  if (a === "have") { store.clear(); goGuard(b.dataset.o); closeModal(); return; }
  if (a === "gs") {
    const v = store.get(), n = (($$("i7-name") || {}).value || "").trim(); if (!v) return closeModal(); if (n.length < 2) { $$("i7-name").focus(); return; }
    b.disabled = true;
    try { const r = await rpc("guard_request_submit", { p_token: v.t, p_name: n }); store.clear();
      modal('<h3>درخواست ارسال شد ✓</h3><p>مدیر «' + E(r.org_name || "سازمان") + '» که تأیید کند، کد شخصی را برایت می‌فرستد. بعد از گرفتن کد، همین‌جا وارد شو.</p><button type="button" class="btn" data-i7="have" data-o="' + E(r.org_code || "") + '">رفتن به ورود حراست</button><button type="button" class="iv-l" data-i7="x">بعداً</button>');
    } catch (e) { b.disabled = false; toast(ERR(e)); }
  }
});
function goGuard(code){
  try { if (code) localStorage.setItem("hz_guard_org", code); } catch (e) {}
  if (typeof USER !== "undefined" && USER) { toast("اول از حساب فعلی خارج شو؛ بعد از تب «حراست» وارد شو."); return; }
  const t = $$("t-guard"); if (t) t.click(); const o = $$("gl-org"); if (o && code) o.value = code;
}
setInterval(flow, 1500); setTimeout(flow, 500);

window.INV = { setup, open, badge };
})();
