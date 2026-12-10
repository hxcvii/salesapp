/* ===== v89: کارت «امروز طبق حسابداری» روی صفحه‌ی اصلی (مدیر سازمان و حسابدار) =====
   سرور: sql/v89-accuracy-card.sql + sql/v89b-accuracy-card-fix.sql (acc_today_card).
   فقط وقتی اتصال حسابداری سازمان فعال باشد دیده می‌شود. */
(function(){
"use strict";
const E = s => esc(String(s == null ? "" : s));
const fa = n => Number(n || 0).toLocaleString("fa-IR");
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const LIVE_MS = 30 * 60000;
let C = {}, uid = null, T = 0, busy = false, sig = "", sub = null;
const orgs = () => ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []).filter(m => m.status === "approved" && (m.role === "organization_admin" || m.role === "accountant"));
const hm = t => new Date(t).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
const tehranHour = () => Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Tehran" }).format(new Date()));
const dayKey = t => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(new Date(t));
function ago(t){
  const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000));
  if (m < 1) return "همین الان";
  if (m < 60) return fa(m) + " دقیقه پیش";
  if (m < 1440) return fa(Math.round(m / 60)) + " ساعت پیش";
  return fa(Math.round(m / 1440)) + " روز پیش";
}
function light(d){
  const seen = d.last_seen ? new Date(d.last_seen).getTime() : 0;
  if (seen && Date.now() - seen < LIVE_MS) return ["ok", "صندوق وصل است"];
  if (!seen) return d.health.state === "never" ? ["bad", "صندوق وصل نشده"] : ["off", "منتظر اولین اتصال"];
  const h = tehranHour();
  return h >= 8 && h <= 22 ? ["bad", "صندوق قطع است"] : ["off", "صندوق خاموش (خارج از ساعت کاری)"];
}
function cardHtml(m, c, multi){
  const O = m.organization_id;
  if (!c.d || dayKey(c.at) !== dayKey(Date.now())) return '<div class="glass a89"><div class="a89-hd"><b>امروز طبق حسابداری</b></div><div class="a89-note">' + (c.err ? "وضعیت حسابداری دریافت نشد؛ اینترنت را چک کن." : "در حال دریافت…") + '</div></div>';
  const d = c.d, h = d.health, L = c.err ? ["off", "وضعیت به‌روز نیست"] : light(d), toman = Math.round((Number(d.acc_total) || 0) / 10);
  let x = '<div class="glass a89 ' + L[0] + '"><div class="a89-hd"><b>امروز طبق حسابداری</b><span class="a89-lamp ' + L[0] + '"><i aria-hidden="true"></i>' + L[1] + '</span></div>';
  if (multi) x += '<small class="a89-org">' + E(m.organization_name) + '</small>';
  x += '<div class="a89-big">' + fa(toman) + ' <small>تومان</small></div><div class="a89-sub">' + fa(d.acc_n) + ' فاکتور فروش' + (c.last ? " · آخرین فاکتور " + ago(c.last) : "") + '</div>';
  if (L[0] === "bad") x += '<div class="a89-warn">⚠️ ' + (d.last_seen ? "آخرین ارتباط " + ago(d.last_seen) + ". " : "") + "عدد امروز ممکن است ناقص باشد؛ کامپیوتر صندوق را چک کن (روشن بودن و اینترنت).</div>";
  if (d.man_n > 0) {
    const p = Number(d.accuracy) || 0, cls = p >= 95 ? "ok" : p >= 80 ? "mid" : "bad";
    x += '<div class="a89-acc"><div><b class="' + cls + '">' + fa(p) + '٪</b><span>ثبت‌های دستی امروز سند دارند<br><small>' + fa(d.proven_n) + " از " + fa(d.man_n) + (d.unproven_n ? " · " + fa(d.unproven_n) + " فروش بدون سند" : "") + '</small></span></div><div class="a89-bar" aria-hidden="true"><i class="' + cls + '" style="width:' + Math.min(100, Math.max(0, p)) + '%"></i></div></div>';
  } else x += '<div class="a89-note">امروز هنوز ثبت دستیِ قابل‌سنجشی نیست.</div>';
  if (d.unchecked_n > 0) x += '<div class="a89-note">' + fa(d.unchecked_n) + " ثبت دستی از فروشنده‌هایی که به حسابداری وصل نشده‌اند سنجیده نشده است.</div>";
  const un = [];
  if (h.unmapped > 0) un.push(fa(h.unmapped) + " نام/کد فروشنده وصل نشده");
  if (h.no_seller > 0) un.push(fa(h.no_seller) + " فاکتور بدون فروشنده (۷ روز اخیر)");
  if (un.length) x += '<div class="a89-warn soft">🔗 ' + un.join(" · ") + "</div>";
  x += '<div class="a89-btns"><button type="button" data-a89="rep" data-o="' + E(O) + '">' + (d.unproven_n ? "دیدن فروش‌های بدون سند" : "گزارش حسابداری") + "</button>" +
    (sub === false ? '<button type="button" class="sec" data-a89="push">🔔 روشن‌کردن اعلان این گوشی</button>' : "") + "</div>";
  x += '<div class="a89-foot">' + (c.err ? "به‌روز نشد · " : "") + "عدد ساعت " + hm(c.at) + "</div></div>";
  return x;
}
function paint(){
  document.querySelectorAll("[data-a89-man]").forEach(e => { const s = C[e.dataset.a89Man] && C[e.dataset.a89Man].on ? "block" : "none"; if (e.style.display !== s) e.style.display = s; });
  const ph = $("p-home"); if (!ph) return;
  const list = orgs().filter(m => { const c = C[m.organization_id]; return c && c.on; });
  let box = $("acc89");
  if (!list.length) { if (box) box.remove(); sig = ""; return; }
  if (!box) { box = document.createElement("div"); box.id = "acc89"; sig = ""; }
  if (ph.firstElementChild !== box) ph.insertBefore(box, ph.firstElementChild);
  const html = list.map(m => cardHtml(m, C[m.organization_id], list.length > 1)).join("");
  if (html !== sig) { sig = html; box.innerHTML = html; }
}
async function pushState(){
  try {
    if (!pushOK()) { sub = null; return; }
    const r = await navigator.serviceWorker.getRegistration(PUSH_SCOPE);
    sub = !!(r && await r.pushManager.getSubscription() && Notification.permission === "granted");
  } catch (e) { sub = null; }
}
async function load(){
  if (busy) return; busy = true; T = Date.now();
  const me = uid;
  try {
    await pushState();
    await Promise.all(orgs().map(async m => {
      const O = m.organization_id;
      try {
        const d = await rpc("acc_today_card", { p_org: O });
        if (me !== uid) return;
        if (!d || !d.health) { C[O] = { on: false }; return; }
        let last = C[O] && C[O].last;
        try { const s = await rpc("acc_bridge_state", { p_org: O }); last = s && s.last ? s.last.at : null; } catch (e) {}
        if (me === uid) C[O] = { on: true, d, last, at: Date.now(), err: false };
      } catch (e) { if (me === uid && C[O] && C[O].on) C[O].err = true; }
    }));
  } finally { busy = false; paint(); }
}
function openReport(O){
  const n = $("n-org"); if (n) n.click();
  let tries = 0;
  const t = setInterval(() => {
    const d = document.querySelector('#v50-card details[data-key="ac-' + O + '"]');
    if (d) {
      if (!d.dataset.a89) { d.dataset.a89 = "1"; try { ROLES80.openGroupFor("ac-" + O); } catch (e) {} d.open = true; setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 250); }
      const b = d.querySelector("#a87-rep");
      if (b) { clearInterval(t); delete d.dataset.a89; b.click(); return; }
    }
    if (++tries > 40) { clearInterval(t); if (d) delete d.dataset.a89; }
  }, 250);
}
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-a89]"); if (!b) return;
  if (b.dataset.a89 === "rep") return openReport(b.dataset.o);
  b.disabled = true;
  try { await pushOn(); } catch (e) { say("فعال‌سازی اعلان ناموفق بود."); }
  await pushState(); b.disabled = false; paint();
});
function tick(){
  if (typeof sb === "undefined" || !sb || typeof USER === "undefined" || !USER) { if (uid) { uid = null; C = {}; paint(); } return; }
  if (uid !== USER.id) { uid = USER.id; C = {}; T = 0; paint(); }
  const ph = $("p-home");
  if (orgs().length && !document.hidden && ph && Date.now() - T > (ph.classList.contains("hide") ? 180000 : 60000)) load();
  else paint();
}
setInterval(tick, 1500); tick();
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - T > 15000) T = 0; });
window.ACC89 = { has: O => !!(C[O] && C[O].on), refresh(){ T = 0; tick(); } };
})();
