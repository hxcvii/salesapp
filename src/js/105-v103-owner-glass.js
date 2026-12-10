/* v103: پنل مالک به سبک Glisse — فقط جلوه‌ها (هیچ منطق و داده‌ای را عوض نمی‌کند)
   ۱) «لنز» لغزنده زیر تب فعال نوار پایین   ۲) نور زیر انگشت روی دکمه‌ها
   با خطا هرگز اپ را نمی‌شکند: همه‌چیز داخل try است و بدون این فایل هم پنل کار می‌کند (فقط لغزش نیست). */
(function(){
"use strict";
function place(nav, first){
  try {
    const th = nav._th, b = nav.querySelector(".ow100-t.on");
    if (!th || !b || !b.offsetWidth) return;
    if (first) th.setAttribute("data-i", "");
    th.style.width = b.offsetWidth + "px"; th.style.height = b.offsetHeight + "px";
    th.style.transform = "translate(" + b.offsetLeft + "px," + b.offsetTop + "px)";
    if (first) requestAnimationFrame(() => requestAnimationFrame(() => th.removeAttribute("data-i")));
  } catch (e) {}
}
function init(nav){
  if (nav._th) return;
  try {
    const th = document.createElement("i"); th.className = "ow100-th"; th.setAttribute("aria-hidden", "true");
    nav.insertBefore(th, nav.firstChild); nav._th = th;
    place(nav, true);
    new MutationObserver(() => place(nav)).observe(nav, { subtree: true, attributes: true, attributeFilter: ["class"] });
    if (window.ResizeObserver) new ResizeObserver(() => place(nav, true)).observe(nav);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => place(nav, true));
  } catch (e) {}
}
let q = false;
function scan(){ q = false; try { document.querySelectorAll(".ow100-tabs").forEach(init); } catch (e) {} }
try {
  new MutationObserver(() => { if (!q) { q = true; requestAnimationFrame(scan); } }).observe(document.body, { childList: true, subtree: true });
  scan();
} catch (e) {}

/* نور زیر انگشت */
const LIT = ".drv-b, .ow100-fc, .ow100-t, .ow100-kt, .o98-out";
let cur = null;
function off(){ if (cur) { cur.removeAttribute("data-pressed"); cur = null; } }
document.addEventListener("pointerdown", ev => {
  try {
    const t = ev.target.closest && ev.target.closest(LIT);
    if (!t || !(t.closest(".ow100") || t.closest("#own98")) || t.disabled) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty("--lx", (ev.clientX - r.left) + "px"); t.style.setProperty("--ly", (ev.clientY - r.top) + "px");
    off(); t.setAttribute("data-pressed", ""); cur = t;
  } catch (e) {}
}, { passive: true });
["pointerup", "pointercancel", "pointerleave", "dragstart", "scroll"].forEach(n => document.addEventListener(n, off, { passive: true, capture: true }));
})();
