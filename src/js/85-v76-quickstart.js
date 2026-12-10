/* ===== v76: شروع سریع ۳ مرحله‌ای (بالای صفحه‌ی خانه) =====
   ۱) نام سازمان  ۲) کد دعوت برای فروشنده  ۳) اولین فروش.
   فقط برای کاربر تازه (هنوز راهنمای اول را ندیده) و فقط وقتی هیچ سازمانی ندارد یا مدیر سازمان است.
   از RPCهای موجود استفاده می‌کند (create_organization با دکمه‌ی همان فرم، my_memberships)؛ SQL تازه ندارد.
   کلیدها: qs76_<userId> = "1" نمایش، "0" بسته؛ qs76_inv_<orgId> = کد دعوت فرستاده/رد شد */
(function(){
"use strict";
const root = document.createElement("div"); root.id = "qs76"; root.className = "glass panel hide";
const host = () => document.getElementById("p-home");
const E = s => esc(String(s == null ? "" : s));
const fa = n => Number(n).toLocaleString("fa-IR");
let last = null, uid = null, busy = false;

function mount(){
  const h = host(); if (!h) return false;
  if (root.parentNode !== h) { const a = document.getElementById("acc-sum"); if (a && a.parentNode === h) a.insertAdjacentElement("afterend", root); else h.insertBefore(root, h.firstChild); }
  return true;
}
const flag = (k, v) => v === undefined ? store(() => localStorage.getItem(k)) : store(() => localStorage.setItem(k, v));

async function refresh(force){
  if (busy) return; busy = true;
  try {
    const u = (typeof USER !== "undefined" && USER) ? USER.id : null;
    if (u !== uid) { uid = u; last = null; }
    if (!u || !mount() || typeof sb === "undefined" || !sb) { root.classList.add("hide"); return; }
    let st = flag("qs76_" + u);
    if (st == null) { st = flag("onb_v49_" + u) ? "0" : "1"; flag("qs76_" + u, st); }
    if (st !== "1") { root.classList.add("hide"); return; }
    let list = [];
    try { const r = await myMem(!!force); list = (r && r.data) || []; } catch (e) { return; }
    const adm = list.find(m => m.status === "approved" && m.role === "organization_admin");
    if (list.length && !adm) { root.classList.add("hide"); return; }     /* عضو یا در انتظار تأیید: این کارت مال او نیست */
    const full = adm && ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []).find(m => m.organization_id === adm.organization_id);
    const code = (full && full.invite_code) || adm && adm.invite_code || "";
    const O = adm ? adm.organization_id : null;
    const hasSale = typeof DATA !== "undefined" && DATA && DATA.length > 0;
    const invDone = O && flag("qs76_inv_" + O) === "1";
    const done = [!!adm, !!(adm && invDone), !!(adm && hasSale)];
    const sig = JSON.stringify([done, code, adm && adm.organization_name]);
    if (sig === last) return; last = sig;
    paint(adm, O, code, done);
  } finally { busy = false; }
}

function paint(adm, O, code, done){
  const n = done.filter(Boolean).length, cur = done.indexOf(false);
  if (n === 3) {
    root.classList.remove("hide");
    root.innerHTML = '<div class="qs-h"><b>همه‌چیز آماده است 🎉</b></div><div class="sub">سازمان ساخته شد، کد دعوت رفت و اولین فروش ثبت شد. گزارش مدیر را از تب «سازمان» ببین.</div><div class="qs-row"><button class="mini" type="button" data-qs="org">دیدن گزارش</button><button class="qs-lnk" type="button" data-qs="close">بستن</button></div>';
    return;
  }
  const S = (i, t, body) => '<div class="qs-s ' + (done[i] ? "ok" : i === cur ? "on" : "") + '"><div class="qs-n">' + (done[i] ? "✓" : fa(i + 1)) + '</div><div class="qs-b"><b>' + t + '</b>' + (i === cur ? body : "") + '</div></div>';
  const s1 = adm ? "" : '<small>اسم فروشگاه یا شرکتت را بنویس. بعداً هر وقت خواستی عوضش می‌کنی.</small><div class="qs-row"><input id="qs-name" placeholder="نام سازمان" maxlength="100" autocomplete="off"><button class="mini" type="button" data-qs="create">ساخت</button></div><button class="qs-lnk" type="button" data-qs="join">عضو یک سازمان هستم و کد دعوت دارم</button>';
  const s2 = '<small>این کد را به فروشنده‌ها بده. بعد از ورود، درخواستشان پیش تو می‌آید تا تأیید کنی.</small>' + (code ? '<div class="qs-row"><div class="qs-code">' + E(code) + '</div><button class="mini" type="button" data-qs="copy">کپی</button><button class="mini" type="button" data-qs="share">ارسال</button></div>' : '<small>در حال آماده‌سازی کد…</small>') + '<button class="qs-lnk" type="button" data-qs="setup">لینک و QR دعوت با تاریخ انقضا</button><button class="qs-lnk" type="button" data-qs="skipinv">فعلاً تنها کار می‌کنم؛ رد کن</button>';
  const s3 = '<small>یک فروش واقعی یا آزمایشی ثبت کن تا ببینی چقدر سریع است. بعد از آن گزارش‌ها پر می‌شوند.</small><div class="qs-row"><button class="mini" type="button" data-qs="sale">ثبت اولین فروش</button></div>';
  root.classList.remove("hide");
  root.dataset.org = O || "";
  root.dataset.code = code || "";
  root.dataset.name = (adm && adm.organization_name) || "";
  root.innerHTML = '<div class="qs-h"><b>شروع سریع: ' + fa(n) + ' از ۳</b><button class="qs-x" type="button" data-qs="close">بعداً</button></div><div class="qs-bar"><i style="width:' + Math.round(n / 3 * 100) + '%"></i></div>' +
    S(0, "نام سازمان", s1) + S(1, "فروشنده‌ها را دعوت کن", s2) + S(2, "اولین فروش", s3);
}

root.addEventListener("click", async e => {
  const b = e.target.closest("[data-qs]"); if (!b) return;
  const a = b.dataset.qs, O = root.dataset.org, code = root.dataset.code;
  if (a === "close") { if (uid) flag("qs76_" + uid, "0"); root.classList.add("hide"); return; }
  if (a === "org") { if (uid) flag("qs76_" + uid, "0"); root.classList.add("hide"); $("n-org").click(); return; }
  if (a === "setup") { if (window.INV && O) INV.open(O); return; }
  if (a === "sale") { $("n-add").click(); return; }
  if (a === "join") { $("n-org").click(); const d = $("org-more"); if (d) { d.open = true; setTimeout(() => { d.scrollIntoView({ behavior: "smooth" }); const c = $("org-code"); if (c) c.focus(); }, 150); } return; }
  if (a === "create") {
    const v = (root.querySelector("#qs-name") || {}).value || "";
    if (v.trim().length < 2) return say("نام سازمان را بنویس.");
    $("org-name").value = v.trim(); b.disabled = true;
    $("org-create").click();
    setTimeout(() => { last = null; refresh(true); b.disabled = false; }, 1500);
    setTimeout(() => { last = null; refresh(true); }, 3500);
    return;
  }
  if (a === "skipinv") { if (O) flag("qs76_inv_" + O, "1"); last = null; refresh(); return; }
  const txt = "به «" + (root.dataset.name || "سازمان") + "» در اپ فروش بپیوند.\nکد دعوت: " + code + "\n" + location.origin;
  if (a === "copy") {
    try { await navigator.clipboard.writeText(code); say("کد کپی شد.", "ok"); } catch (x) { say("کد: " + code); }
    if (O) flag("qs76_inv_" + O, "1"); last = null; refresh(); return;
  }
  if (a === "share") {
    try { if (navigator.share) await navigator.share({ text: txt }); else window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank", "noopener"); }
    catch (x) { return; }
    if (O) flag("qs76_inv_" + O, "1"); last = null; refresh();
  }
});

setInterval(() => refresh(false), 1500); refresh(false);
})();
