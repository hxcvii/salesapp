/* ===== v91: کارها =====
   سرور: sql/v91-tasks.sql (جدول org_tasks + توابع task_list / task_assignees / task_add / task_set_done / task_delete).
   مدیر کار می‌سازد و به عضو می‌دهد؛ هر عضو برای خودش هم می‌سازد؛ مسئول فقط کارهای خودش را می‌بیند و تیک می‌زند.
   تا وقتی tasks_supported در سرور نباشد، دکمه‌ی «کارها» دیده نمی‌شود. */
(function(){
"use strict";
const g = id => document.getElementById(id);
const fa = n => Number(n || 0).toLocaleString("fa-IR");
const E = s => esc(String(s == null ? "" : s));
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; };
const TZ = "Asia/Tehran";
const isoOf = d => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const todayIso = () => isoOf(new Date());
const plus = n => isoOf(new Date(Date.now() + n * 864e5));
const toast = t => XPG.toast(t);
const CK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const TRASH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
const NAVI = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>';

let SUP = null, uid = null, T = [], AS = [], AS_ORG = null, flt = "all", due = "today", busy = false, T0 = 0, ERR = false, AUTO = [];
const orgs = () => (MY_ORGS || []).filter(m => m.status === "approved");
function curOrg(){
  const o = orgs(); if (!o.length) return null;
  const k = ls("tk91_org_" + (USER ? USER.id : ""));
  return o.find(m => m.organization_id === k) || o[0];
}
const isMgr = m => !!m && ["organization_admin", "area_manager", "branch_manager"].includes(m.role);

function dueLabel(t){
  if (!t.due_on) return null;
  const td = todayIso();
  if (t.due_on === td) return ["امروز", "w"];
  if (t.due_on === plus(1)) return ["فردا", "i"];
  if (t.due_on < td && t.status === "open") return ["عقب‌افتاده", "bad"];
  return [new Date(t.due_on + "T12:00:00Z").toLocaleDateString("fa-IR", { timeZone: TZ, day: "numeric", month: "long" }), "i"];
}
function sorted(a){
  const open = a.filter(t => t.status !== "done").sort((x, y) => (x.due_on || "9999") < (y.due_on || "9999") ? -1 : (x.due_on || "9999") > (y.due_on || "9999") ? 1 : String(y.created_at).localeCompare(String(x.created_at)));
  const done = a.filter(t => t.status === "done").sort((x, y) => String(y.done_at).localeCompare(String(x.done_at)));
  return open.concat(done);
}
function row(t, full){
  const dl = dueLabel(t), done = t.status === "done";
  let m = "";
  if (full) {
    m = '<div class="tk91-m"><span class="tk91-p">' + E(t.mine ? "من" : t.assignee_name) + "</span>" + (dl ? '<span class="tk91-p ' + dl[1] + '">' + E(dl[0]) + "</span>" : "") + (t.section ? '<span class="tk91-p">' + E(t.section) + "</span>" : "") + (done ? '<span class="tk91-p ok">انجام شد</span>' : "") + "</div>";
  } else if (dl) m = '<div class="tk91-m"><span class="tk91-p ' + dl[1] + '">' + E(dl[0]) + "</span></div>";
  return '<div class="tk91-r' + (done ? " done" : "") + '"><button type="button" class="tk91-ck" data-t="ck" data-id="' + E(t.id) + '" aria-label="تغییر وضعیت">' + CK + '</button><div class="tk91-t">' + E(t.title) + m + "</div>" +
    (full && t.can_delete ? '<button type="button" class="tk91-del" data-t="del" data-id="' + E(t.id) + '" aria-label="حذف کار">' + TRASH + "</button>" : "") + "</div>";
}
function filtered(){
  const td = todayIso();
  return sorted(T.filter(t => flt === "all" || (flt === "today" && t.status !== "done" && t.due_on && t.due_on <= td) || (flt === "open" && t.status !== "done") || (flt === "done" && t.status === "done") || (flt === "mine" && t.mine)));
}

/* ---------- ساخت صفحه ---------- */
function mount(){
  if (g("p-tasks")) return;
  const d = document.createElement("div"); d.id = "p-tasks"; d.className = "hide";
  d.innerHTML = '<div class="xp-h"><button type="button" class="xp-back glass" data-t="back" aria-label="برگشت">→</button><h2>کارها</h2></div>' +
    '<div class="tk91-orgs" id="tk91-orgs"></div>' +
    '<div class="tk91-prog"><div class="sub" id="tk91-p"></div><div class="tk91-bar"><i id="tk91-b"></i></div></div>' +
    '<button type="button" class="tk91-addb" data-t="addtog">+ کار تازه</button>' +
    '<div class="tk91-form glass" id="tk91-form"><input type="text" id="tk91-title" maxlength="200" placeholder="کار تازه را بنویس…" aria-label="عنوان کار">' +
    '<div id="tk91-asw"><label for="tk91-as">مسئول</label><select id="tk91-as"></select></div>' +
    '<label>مهلت</label><div class="tk91-ch" id="tk91-due"><button type="button" data-due="today" class="on">امروز</button><button type="button" data-due="tomorrow">فردا</button><button type="button" data-due="3">۳ روز دیگر</button><button type="button" data-due="">بدون مهلت</button></div>' +
    '<div id="tk91-secw"><label for="tk91-sec">بخش (اختیاری)</label><select id="tk91-sec"></select></div>' +
    '<button type="button" class="tk91-go" data-t="save">ثبت کار</button></div>' +
    '<div id="tk91-auto"></div>' +
    '<div class="tk91-flt" id="tk91-flt"><button type="button" data-f="all" class="on">همه</button><button type="button" data-f="today">امروز</button><button type="button" data-f="open">باز</button><button type="button" data-f="done">انجام‌شده</button><button type="button" data-f="mine">مال من</button></div>' +
    '<div class="glass" id="tk91-list"></div>';
  const anchor = g("p-org") || g("p-list");
  anchor.after(d);
  XPG.add("tasks", "n-tasks");
  d.addEventListener("click", onClick);

  const nb = document.createElement("button"); nb.id = "n-tasks"; nb.type = "button"; nb.className = "hide"; nb.setAttribute("aria-label", "کارها"); nb.innerHTML = NAVI + "<span>کارها</span>";
  nb.onclick = () => setPage("tasks");
  const l = g("n-list"); if (l) l.after(nb);

  const ph = g("p-home"), hero = ph && ph.querySelector(".hero");
  const hc = document.createElement("div"); hc.id = "tk91-home"; hc.className = "glass hide";
  hc.addEventListener("click", onClick);
  if (hero) hero.after(hc); else if (ph) ph.appendChild(hc);
}

/* ---------- نمایش ---------- */
function paint(){
  const m = curOrg(), ok = !!(SUP && m);
  const nb = g("n-tasks"); if (nb) nb.classList.toggle("hide", !ok);
  const td = todayIso();
  /* کارت خانه: کارهای باز خودم که امروز یا قدیمی‌ترند */
  const hc = g("tk91-home");
  if (hc) {
    const mine = sorted(T.filter(t => t.mine && t.status !== "done" && t.due_on && t.due_on <= td)).slice(0, 3);
    if (!ok || !mine.length) hc.classList.add("hide");
    else { hc.classList.remove("hide"); hc.innerHTML = '<div class="sec"><b>کارهای امروز من</b><button type="button" data-t="all">همه‌ی کارها</button></div>' + mine.map(t => row(t, false)).join(""); }
  }
  const pg = g("p-tasks"); if (!pg) return;
  const oc = g("tk91-orgs"), os = orgs();
  oc.innerHTML = os.length > 1 ? os.map(o => '<button type="button" data-o="' + E(o.organization_id) + '" class="' + (m && o.organization_id === m.organization_id ? "on" : "") + '">' + E(o.organization_name || "سازمان") + "</button>").join("") : "";
  const n = T.filter(t => t.status === "done").length;
  g("tk91-p").textContent = !m ? "" : fa(n) + " از " + fa(T.length) + " کار انجام شده";
  g("tk91-b").style.width = (T.length ? n / T.length * 100 : 0) + "%";
  g("tk91-flt").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.f === flt));
  const L = g("tk91-list");
  if (!m) L.innerHTML = '<div class="tk91-empty">کارها مخصوص اعضای سازمان است. بعد از پیوستن به یک سازمان اینجا کار می‌سازی و تیک می‌زنی.</div>';
  else if (SUP === false) L.innerHTML = '<div class="tk91-empty">این بخش هنوز روی سرور فعال نشده است.</div>';
  else if (ERR && !T.length) L.innerHTML = '<div class="tk91-empty">کارها دریافت نشد؛ اینترنت را چک کن و دوباره بیا.</div>';
  else {
    const a = filtered();
    L.innerHTML = a.length ? a.map(t => row(t, true)).join("") : '<div class="tk91-empty">' + (T.length ? "کاری در این فهرست نیست." : "هنوز کاری نداری. بالای صفحه یک کار تازه اضافه کن.") + "</div>";
  }
  /* فرم: مسئول و بخش */
  const sel = g("tk91-as"), keepA = sel.value;
  g("tk91-asw").classList.toggle("hide", AS.length < 2);
  sel.innerHTML = AS.map(a => '<option value="' + E(a.user_id) + '">' + E(a.name) + "</option>").join("");
  if (keepA && AS.some(a => a.user_id === keepA)) sel.value = keepA;
  const br = (m && MY_BR && MY_BR[m.membership_id]) || [], sc = g("tk91-sec"), keepS = sc.value;
  g("tk91-secw").classList.toggle("hide", !br.length);
  sc.innerHTML = '<option value="">—</option>' + br.map(b => '<option value="' + E(b.name) + '">' + E(b.name) + "</option>").join("");
  if (keepS) sc.value = keepS;
  paintAuto();
}
function paintAuto(){
  const b = g("tk91-auto"); if (!b) return;
  b.innerHTML = AUTO.length ? '<div class="tk91-auto glass"><b>پیشنهاد خودکار سیستم</b>' + AUTO.map(x => '<button type="button" data-t="org"><span>' + x[0] + "</span><span>" + E(x[1]) + "</span></button>").join("") + "</div>" : "";
}
async function loadAuto(){
  const m = curOrg(); AUTO = [];
  if (!isMgr(m)) { paintAuto(); return; }
  try {
    const t = await rpc("org_todo", { p_org: m.organization_id }), L = [];
    if (t.pending_members > 0) L.push(["🙋", fa(t.pending_members) + " نفر منتظر تأیید عضویت"]);
    if (t.awaiting_bonuses > 0) L.push(["🎁", fa(t.awaiting_bonuses) + " پاداش منتظر حسابدار"]);
    if (t.open_incidents > 0) L.push(["🚨", fa(t.open_incidents) + " حادثه‌ی بازِ حراست"]);
    if (t.late_deletes > 0) L.push(["🗑️", fa(t.late_deletes) + " فروش در ۲۴ ساعت اخیر حذف شد"]);
    if ((t.idle_sellers || []).length) L.push(["😴", "بدون فروش در ۳ روز اخیر: " + t.idle_sellers.slice(0, 3).join("، ")]);
    AUTO = L.slice(0, 4);
  } catch (e) { AUTO = []; }
  paintAuto();
}

/* ---------- داده ---------- */
async function load(){
  if (busy || !USER) return;
  const m = curOrg();
  if (!m) { T = []; paint(); return; }
  busy = true;
  try {
    if (SUP === null) { try { SUP = !!(await rpc("tasks_supported")); } catch (e) { SUP = false; } }
    if (SUP) {
      const O = m.organization_id;
      const [l, a] = await Promise.all([rpc("task_list", { p_org: O }), AS_ORG === O ? Promise.resolve(AS) : rpc("task_assignees", { p_org: O })]);
      if (curOrg() && curOrg().organization_id === O) { T = l || []; AS = a || []; AS_ORG = O; }
      ERR = false;
    }
  } catch (e) { ERR = true; }
  T0 = Date.now(); busy = false; paint();
}
async function toggle(id){
  const t = T.find(x => x.id === id); if (!t) return;
  const nd = t.status !== "done", old = { s: t.status, d: t.done_at };
  t.status = nd ? "done" : "open"; t.done_at = nd ? new Date().toISOString() : null; paint();
  try { await rpc("task_set_done", { p_id: id, p_done: nd }); }
  catch (e) { t.status = old.s; t.done_at = old.d; paint(); toast("نشد؛ اینترنت را چک کن و دوباره بزن."); }
}
async function create(title, o){
  o = o || {};
  const m = curOrg(); if (!m || !SUP) throw new Error("no-tasks");
  const r = await rpc("task_add", { p_org: m.organization_id, p_title: title, p_assignee: o.assignee || null, p_due: o.due || null, p_section: o.section || null });
  await load();
  return r;
}
async function save(btn){
  const title = g("tk91-title").value.trim();
  if (title.length < 2) { toast("عنوان کار را بنویس (حداقل ۲ حرف)."); g("tk91-title").focus(); return; }
  const d = due === "today" ? todayIso() : due === "tomorrow" ? plus(1) : due === "3" ? plus(3) : null;
  btn.disabled = true;
  try {
    await create(title, { assignee: AS.length > 1 ? g("tk91-as").value : null, due: d, section: g("tk91-sec").value || null });
    g("tk91-title").value = ""; g("tk91-form").classList.remove("on"); toast("کار تازه ثبت شد.");
  } catch (e) { toast("ثبت نشد؛ اینترنت را چک کن و دوباره بزن."); }
  btn.disabled = false;
}
async function del(id){
  if (!await UI.confirm("این کار حذف شود؟")) return;
  try { await rpc("task_delete", { p_id: id }); T = T.filter(t => t.id !== id); paint(); toast("کار حذف شد."); }
  catch (e) { toast("حذف نشد؛ فقط سازنده‌ی کار یا مدیر سازمان می‌تواند حذف کند."); }
}
function onClick(e){
  const b = e.target.closest("[data-t],[data-f],[data-due],[data-o]"); if (!b) return;
  if (b.dataset.f) { flt = b.dataset.f; paint(); return; }
  if (b.dataset.due !== undefined && b.closest("#tk91-due")) { due = b.dataset.due; g("tk91-due").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); return; }
  if (b.dataset.o) { ls("tk91_org_" + USER.id, b.dataset.o); T = []; AS = []; AS_ORG = null; paint(); load(); loadAuto(); return; }
  const a = b.dataset.t;
  if (a === "ck") toggle(b.dataset.id);
  else if (a === "del") del(b.dataset.id);
  else if (a === "back") setPage("home");
  else if (a === "all") setPage("tasks");
  else if (a === "org") setPage("org");
  else if (a === "addtog") { const f = g("tk91-form"); f.classList.toggle("on"); if (f.classList.contains("on")) g("tk91-title").focus(); }
  else if (a === "save") save(b);
}

mount();
document.addEventListener("xpg", e => { if (e.detail === "tasks") { load(); loadAuto(); } });
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target && e.target.id === "tk91-title") save(document.querySelector("#tk91-form .tk91-go")); });
/* بار اول بعد از ورود و تازه‌سازی ملایم؛ با عوض‌شدن کاربر همه‌چیز از نو */
setInterval(() => {
  const u = USER ? USER.id : null;
  if (u !== uid) { uid = u; SUP = null; T = []; AS = []; AS_ORG = null; AUTO = []; T0 = 0; flt = "all"; paint(); }
  if (!u || document.hidden || busy) return;
  if (orgs().length && Date.now() - T0 > 120000) load();
  else if (!orgs().length && T.length) { T = []; paint(); }
}, 2500);

window.TK91 = { all: () => T, create, reload: load, supported: () => SUP === true, org: curOrg, open: () => setPage("tasks"), today: todayIso, plus };
})();
