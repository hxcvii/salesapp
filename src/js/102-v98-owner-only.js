/* ===== v98: حالت «فقط مالک» =====
   وقتی کاربر واردشده در جدول sub_owners است (sub_owner_check = true)، یک صفحه‌ی تمام‌صفحه با «پنل مالک» نشان داده می‌شود
   و بقیه‌ی اپ (خانه، فروش‌ها، سازمان، ثبت فروش) پشتش پنهان است. مالک عضو سازمان نیست و داده‌ی فروش نمی‌بیند.
   پنل خودش همان SUB.owner (فایل 82) است: اشتراک‌ها، پرداخت‌ها، کدها، قفل سراسری، خطاها. */
(function(){
"use strict";
const $$ = id => document.getElementById(id);
let uid = null, isOwn = false, ov = null, busy = false, lastTry = 0;
const E = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function close(){ if (ov) { ov.remove(); ov = null; } document.body.classList.remove("own98"); }
function open(){
  if (ov) return;
  const mail = (typeof USER !== "undefined" && USER && USER.email) || "";
  ov = document.createElement("div"); ov.id = "own98";
  ov.innerHTML = '<div class="o98-w"><div class="o98-h"><div><b>پنل مالک اپ</b><small dir="ltr">' + E(mail) + '</small></div><button type="button" class="o98-out" id="o98-out">خروج</button></div><div class="o98-b" id="o98-body"><div class="sub">در حال بارگذاری…</div></div></div>';
  document.body.appendChild(ov); document.body.classList.add("own98");
  $$("o98-out").onclick = async () => { try { if (typeof sb !== "undefined" && sb) await sb.auth.signOut(); } catch (e) {} };
  try { window.SUB.owner($$("o98-body")); } catch (e) { $$("o98-body").innerHTML = '<div class="sub">پنل مالک باز نشد؛ صفحه را تازه کن.</div>'; }
}
async function check(){
  if (busy) return; busy = true;
  try {
    const u = (typeof USER !== "undefined" && USER) ? USER.id : null;
    if (u !== uid) { uid = u; isOwn = false; close(); }
    if (!u || typeof sb === "undefined" || !sb) return;
    if (!isOwn) {
      if (Date.now() - lastTry < 4000) return; lastTry = Date.now();
      const r = await sb.rpc("sub_owner_check");
      if (r && !r.error && r.data === true) { isOwn = true; open(); }
    } else if (!ov) open();
  } catch (e) {} finally { busy = false; }
}
setInterval(check, 1500); setTimeout(check, 600);
window.OWN98 = { check, isOwner: () => isOwn };
})();
