/* ===== v75: حالت ساده =====
   کاربر تازه (هنوز راهنمای اول را ندیده) پیش‌فرض «ساده» می‌گیرد؛ کاربر قدیمی «کامل» می‌ماند.
   فقط نمایش را با کلاس ui-simple روی html کم می‌کند؛ هیچ داده یا منطقی عوض نمی‌شود. کلید: ui_simple_<userId> ("1" ساده، "0" کامل) */
(function(){
"use strict";
const K = id => "ui_simple_" + id;
const root = document.documentElement;
function paint(){
  const on = root.classList.contains("ui-simple");
  const b = document.getElementById("ui-tg");
  if (b) b.textContent = on ? "ساده (برای نمایش همه‌ی قابلیت‌ها بزن)" : "کامل (برای ساده‌کردن بزن)";
}
function set(on, save){
  root.classList.toggle("ui-simple", !!on);
  if (save && typeof USER !== "undefined" && USER) store(() => localStorage.setItem(K(USER.id), on ? "1" : "0"));
  paint();
}
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-ui-tg]"); if (!b) return;
  set(!root.classList.contains("ui-simple"), true);
  if (b.id !== "ui-tg") window.scrollTo({ top: 0 });
});
let last = null;
function sync(){
  const uid = (typeof USER !== "undefined" && USER) ? USER.id : null;
  if (uid === last) return; last = uid;
  if (!uid) { root.classList.remove("ui-simple"); return; }
  let v = store(() => localStorage.getItem(K(uid)));
  if (v == null) {
    v = store(() => localStorage.getItem("onb_v49_" + uid)) ? "0" : "1";
    store(() => localStorage.setItem(K(uid), v));
  }
  /* v80: یک‌بار برای همه حالت ساده پیش‌فرض می‌شود؛ بعد از آن انتخاب خود کاربر می‌ماند */
  if (v !== "1" && !store(() => localStorage.getItem("ui80_" + uid))) { v = "1"; store(() => localStorage.setItem(K(uid), "1")); }
  store(() => localStorage.setItem("ui80_" + uid, "1"));
  set(v === "1", false);
}
setInterval(sync, 700); sync(); paint();
})();
