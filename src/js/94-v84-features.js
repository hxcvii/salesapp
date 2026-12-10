/* ===== v84: قابلیت‌ها — مدیر هر قابلیت را برای سازمان خودش روشن یا خاموش می‌کند ===== */
/* سرور: sql/v84-features.sql. پیش‌فرض همه خاموش‌اند؛ قابلیتی که قبلاً استفاده شده باشد خودکار دیده می‌شود. */
(function(){
"use strict";
const E = s => esc(String(s == null ? "" : s));
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const LIST = [
  ["gate", "میز حراست", "ثبت ورود و خروج، حوادث و فاکتورهای حراست."],
  ["drv", "دفتر راننده‌ها", "گزارش و تسویه‌ی راننده‌ها."],
  ["fin", "حسابداری و پورسانت", "مغایرت‌گیری، بستن ماه و پورسانت پلکانی."]];
const M = {}, T = {};
async function get(O, force){
  if (!force && M[O] && Date.now() - T[O] < 20000) return M[O];
  try { const d = await rpc("org_features_get", { p_org: O }); M[O] = d.modules || []; T[O] = Date.now(); } catch (e) { if (!M[O]) M[O] = null; T[O] = Date.now() - 12000; }
  return M[O];
}
const has = (O, k) => !!(M[O] && M[O].indexOf(k) >= 0);
async function set(O, k, on){ const d = await rpc("org_features_set", { p_org: O, p_module: k, p_on: !!on }); M[O] = d.modules || []; T[O] = Date.now(); return M[O]; }
async function load(el){
  const O = el.dataset.org; await get(O, true);
  el.innerHTML = '<div class="drv-sec"><b class="sub-h">قابلیت‌ها</b><div class="sub">اپ با کمترین بخش‌ها شروع می‌شود (فروش، تیم، امروز). هر قابلیتی که لازم داری روشن کن؛ هر وقت نخواستی خاموشش کن. خاموش کردن داده‌ها را پاک نمی‌کند.</div>' +
    LIST.map(f => '<label class="ft84"><input type="checkbox" data-f84="' + f[0] + '" data-o="' + E(O) + '"' + (has(O, f[0]) ? " checked" : "") + '><span><b>' + f[1] + "</b><small>" + f[2] + "</small></span></label>").join("") + '<div class="sub" id="ftr84-' + E(O) + '"></div></div>';
}
document.addEventListener("change", async e => {
  const c = e.target.closest && e.target.closest("[data-f84]"); if (!c) return; const O = c.dataset.o, out = document.getElementById("ftr84-" + O);
  c.disabled = true;
  try { await set(O, c.dataset.f84, c.checked); if (out) out.textContent = "ذخیره شد."; if (window.ROLES80) ROLES80.scan(); } catch (err) { c.checked = !c.checked; if (out) out.textContent = "ذخیره نشد؛ دوباره امتحان کن."; }
  c.disabled = false;
});
window.FT84 = { get, has, set, load, list: LIST };
})();
