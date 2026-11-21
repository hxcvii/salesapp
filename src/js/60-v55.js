
/* ===== v55: دکمه‌ی برگشت گوشی و دکمه‌ی برگشت صفحه‌ی ثبت فروش ===== */
(function(){
"use strict";
if (typeof setPage !== "function") return;
const orig = setPage, stack = [];
let cur = "home";
window.setPage = function(p){
  if (p === cur) { orig(p); return; }
  stack.push(cur);
  try { history.pushState({ pg: p }, ""); } catch (e) {}
  cur = p; orig(p);
};
window.addEventListener("popstate", () => {
  if (!stack.length) return;
  const p = stack.pop(); cur = p; orig(p);
});
const b = document.getElementById("add-back");
if (b) b.onclick = () => {
  if (stack.length) { try { history.back(); return; } catch (e) {} }
  cur = "home"; orig("home");
};
})();
