
/* ===== v51: تنظیمات اعلان (نوع اعلان، ساعت سکوت، اعلان آزمایشی) ===== */
(function(){
"use strict";
const panel = $("nt-panel"), closeBtn = $("nt-close"); if (!panel || !closeBtn) return;
const fa = n => Number(n).toLocaleString("fa-IR");
const box = document.createElement("details"); box.id = "nt-set"; box.style.cssText = "margin:10px 0 4px";
box.innerHTML = '<summary>تنظیمات اعلان</summary><div id="nt-set-b" class="sub">در حال دریافت…</div>';
panel.insertBefore(box, closeBtn);
let P = null, T = 0, testT = 0;
const roles = () => new Set((window.MY_ORGS || (typeof MY_ORGS !== "undefined" ? MY_ORGS : [])).filter(m => m.status === "approved").map(m => m.role));
function rows(){
  const r = roles(), adm = r.has("organization_admin"), out = [];
  if (adm) out.push(["drop_alert", "افت فروش نسبت به دیروز", "از ساعت ۱۴"]);
  if (adm || r.has("branch_manager") || r.has("area_manager")) out.push(["incident", "حادثه‌ی مهم در حراست", "همیشه فوری می‌رسد"]);
  if (adm || r.has("accountant")) out.push(["unconfirmed", "پرداخت تأییدنشده", "بیش از ۳ روز"]);
  out.push(["record", "رکورد تازه‌ی فروش من"]);
  return out;
}
const hrs = (id, v) => '<select id="' + id + '">' + Array.from({ length: 24 }, (_, h) => '<option value="' + h + '"' + (h === v ? " selected" : "") + '>' + fa(h) + ':۰۰</option>').join("") + '</select>';
function draw(){
  const b = $("nt-set-b"); if (!b || !P) return;
  b.innerHTML = '<div class="nt-grp">' + rows().map(x => '<label class="nt-row"><span>' + x[1] + (x[2] ? '<small>' + x[2] + '</small>' : '') + '</span><input type="checkbox" data-nk="' + x[0] + '"' + (P[x[0]] ? " checked" : "") + '></label>').join("") + '</div>' +
    '<div class="nt-time"><div><label for="nt-qf">ساعت سکوت از</label>' + hrs("nt-qf", +P.quiet_from) + '</div><div><label for="nt-qt">تا</label>' + hrs("nt-qt", +P.quiet_to) + '</div></div>' +
    '<div class="sub">هر نفر در روز حداکثر ۲ اعلان می‌گیرد (به‌جز حادثه‌ی مهم).</div>' +
    '<button type="button" class="mini" id="nt-test">ارسال اعلان آزمایشی</button><div class="sub" id="nt-st" role="status"></div>';
}
const st = t => { const e = $("nt-st"); if (e) e.textContent = t; };
async function load(){
  if (Date.now() - T < 30000 && P) return; T = Date.now();
  try { const r = await sb.rpc("get_notif_prefs_v2"); if (r.error) throw r.error; P = r.data; draw(); } catch (e) { const b = $("nt-set-b"); if (b) b.textContent = "دریافت تنظیمات ممکن نشد."; T = 0; }
}
async function save(){
  const g = k => { const c = box.querySelector('[data-nk="' + k + '"]'); return c ? c.checked : P[k]; };
  const n = { drop_alert: g("drop_alert"), incident: g("incident"), unconfirmed: g("unconfirmed"), record: g("record"), quiet_from: +$("nt-qf").value, quiet_to: +$("nt-qt").value };
  try { const r = await sb.rpc("set_notif_prefs_v2", { p_drop: n.drop_alert, p_incident: n.incident, p_unconf: n.unconfirmed, p_record: n.record, p_qf: n.quiet_from, p_qt: n.quiet_to }); if (r.error) throw r.error; P = n; st("ذخیره شد."); } catch (e) { st("ذخیره نشد؛ اینترنت را چک کن."); }
}
box.addEventListener("change", ev => { if (ev.target.closest("[data-nk],#nt-qf,#nt-qt")) save(); });
box.addEventListener("click", async ev => {
  const b = ev.target.closest("#nt-test"); if (!b || Date.now() - testT < 30000) return; testT = Date.now(); b.disabled = true; st("در حال ارسال…");
  try {
    const r = await sb.rpc("notif_test"); if (r.error) throw r.error; const d = r.data || {};
    st(d.ok ? "اعلان آزمایشی فرستاده شد؛ تا چند ثانیه‌ی دیگر می‌رسد. اگر نرسید، اجازه‌ی اعلان مرورگر را چک کن." : d.reason === "no_subscription" ? "این حساب هنوز اعلان فعال ندارد؛ «فعال‌سازی اعلان روی گوشی» را بزن." : "تنظیمات سرور اعلان کامل نیست؛ به مدیر سیستم خبر بده.");
  } catch (e) { st("ارسال نشد؛ اینترنت را چک کن."); }
  setTimeout(() => { b.disabled = false; }, 30000);
});
new MutationObserver(() => { if (!panel.classList.contains("hide")) { draw(); load(); } }).observe(panel, { attributes: true, attributeFilter: ["class"] });
})();
