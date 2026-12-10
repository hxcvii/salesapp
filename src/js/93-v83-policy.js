/* ===== v83: قانون سازمان — تا چه مدت فروشنده فروش خودش را حذف کند ===== */
/* سرور: sql/v83-seller-delete.sql. پیش‌فرض ۲۴ ساعت. بعد از ۱۰ دقیقه، دلیل اجباری است و مدیر اعلان می‌گیرد. حذف نرم است (در سوابق می‌ماند). */
(function(){
"use strict";
const E = s => esc(String(s == null ? "" : s));
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const OPT = [[10, "۱۰ دقیقه"], [1440, "۲۴ ساعت (پیشنهادی)"], [4320, "۳ روز"], [10080, "۷ روز"], [43200, "۳۰ روز"]];
const M = {}, T = {};
async function load1(O){ try { const d = await rpc("org_policy_get", { p_org: O }); M[O] = +d.seller_delete_minutes || 1440; } catch (e) { if (M[O] == null) M[O] = 1440; } T[O] = Date.now(); }
function sync(){
  if (typeof USER === "undefined" || !USER) return;
  ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []).filter(m => m.status === "approved").forEach(m => { if (!T[m.organization_id] || Date.now() - T[m.organization_id] > 60000) { T[m.organization_id] = Date.now(); load1(m.organization_id); } });
}
setInterval(sync, 5000); setTimeout(sync, 1500);
async function load(el){
  const O = el.dataset.org; await load1(O);
  const cur = M[O] || 1440;
  el.innerHTML = '<div class="drv-sec"><b class="sub-h">حذف فروش توسط فروشنده</b><div class="sub">فروشنده فقط فروش خودش را و تا این مدت بعد از ثبت می‌تواند حذف کند. بعد از ۱۰ دقیقه باید دلیل بنویسد و تو اعلان می‌گیری. فروش حذف‌شده پاک نمی‌شود و در «سابقه تغییرات فروش» می‌ماند. فروشی که مرجوعی دارد یا ماه آن بسته شده حذف نمی‌شود.</div>' +
    '<select id="pl93-' + E(O) + '" class="pl93">' + OPT.map(o => '<option value="' + o[0] + '"' + (o[0] === cur ? " selected" : "") + ">" + o[1] + "</option>").join("") + '</select><button type="button" class="btn" data-p93="save" data-o="' + E(O) + '">ذخیره</button><div class="sub" id="plr93-' + E(O) + '"></div></div>';
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-p93]"); if (!b) return; const O = b.dataset.o, sel = document.getElementById("pl93-" + O), out = document.getElementById("plr93-" + O);
  b.disabled = true;
  try { const v = +sel.value; await rpc("org_policy_set", { p_org: O, p_minutes: v }); M[O] = v; if (out) out.textContent = "ذخیره شد."; } catch (err) { if (out) out.textContent = "ذخیره نشد؛ دوباره امتحان کن."; }
  b.disabled = false;
});
window.DELPOL = { ms: O => (M[O] || 1440) * 60000, mins: O => M[O] || 1440 };
window.PL93 = { load };
})();
