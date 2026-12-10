/* ===== v82: میز مدیر ساده‌تر — کارت‌های خلاصه، مخفی‌سازی هوشمند بخش‌های بی‌استفاده، پنهان‌شدن چک‌لیست ===== */
/* سرور: org_usage (sql/v82-usage.sql)، org_todo (v79)، org_live_dashboard. فقط نمایش را عوض می‌کند. */
(function(){
"use strict";
const fa = n => Number(n || 0).toLocaleString("fa-IR");
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const flag = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} };
const U = {}, UT = {};   /* usage cache per org */
async function usage(O){
  if (U[O] && Date.now() - UT[O] < 90000) return U[O];
  try { U[O] = await rpc("org_usage", { p_org: O }); UT[O] = Date.now(); } catch (e) { U[O] = U[O] || null; UT[O] = Date.now() - 60000; }
  return U[O];
}
function hidden(O, u, hasFt){
  const H = {}; if (!u) return H;
  const gateUsed = u.guards > 0 || u.gate_events > 0 || u.incidents > 0, drvUsed = u.drivers > 0 || u.drv_visits > 0;
  const on = k => !window.FT84 || FT84.has(O, k) || flag("show82_" + O + "_" + k) === "1";
  if (!gateUsed && !on("gate")) ["gt", "gi", "gv", "ga"].forEach(k => H[k] = "gate");
  if (!drvUsed && !on("drv")) H.dv = "drv";
  if (hasFt && !on("fin")) H.fn = "fin";
  return H;
}
function applyHide(card, O, H){
  let ch = false;
  card.querySelectorAll("details[data-key]").forEach(d => { const k = d.dataset.key.split("-")[0], on = !!H[k]; if (d.classList.contains("h82") !== on) { d.classList.toggle("h82", on); ch = true; } });
  let en = card.querySelector(".en82");
  const feats = Array.from(new Set(Object.values(H)));
  if (!feats.length) { if (en) en.remove(); }
  else {
    if (!en) { en = document.createElement("div"); en.className = "en82"; card.appendChild(en); }
    const label = { gate: "میز حراست (ورود و خروج، حوادث)", drv: "دفتر راننده‌ها", fin: "حسابداری و پورسانت" };
    en.innerHTML = '<b>بخش‌های خاموش</b><small>این بخش‌ها هنوز استفاده نشده‌اند و برای ساده‌تر شدن صفحه پنهان‌اند.</small>' + feats.map(f => '<button type="button" class="btn ghost" data-e82="' + f + '" data-o="' + O + '">+ فعال‌سازی ' + label[f] + "</button>").join("");
  }
  if (ch && window.ROLES80) ROLES80.scan();
}
/* ---- کارت‌های خلاصه ---- */
function cardsHtml(s){
  const t = s.todo || {}, wait = (t.pending_members || 0) + (t.pending_guards || 0), att = (t.open_incidents || 0) + (t.unconfirmed_payments || 0) + (t.awaiting_bonuses || 0) + (t.late_deletes || 0) + (t.idle_sellers || []).length + ((t.acc && t.acc.alerts) || 0);
  const c = (k, ic, lab, val, cls) => '<button type="button" class="sc82-c ' + cls + '" data-s82="' + k + '"><span>' + ic + "</span><b>" + val + "</b><small>" + lab + "</small></button>";
  return c("sales", "💰", s.acc ? "ثبت دستی امروز (تومان)" : "فروش امروز (تومان)", s.sales == null ? "—" : fa(Math.round(s.sales / 10)), "") + c("wait", "🙋", "منتظر تأیید", fa(wait), wait ? "warn" : "") + c("att", "⚠️", "نیاز به توجه", fa(att), att ? "bad" : "ok");
}
async function cards(card, O){
  let box = card.querySelector(".sc82"); if (!box) { box = document.createElement("div"); box.className = "sc82"; const a = card.querySelector(".tb80x") || card.querySelector(".tb80") || card.querySelector(".oh"); (a || card.firstChild).insertAdjacentElement("afterend", box); }
  if (box._busy) return; box._busy = true;
  try {
    const [todo, live] = await Promise.all([rpc("org_todo", { p_org: O }).catch(() => null), rpc("org_live_dashboard", { p_org: O }).catch(() => null)]);
    box._s = { todo, sales: live ? +live.t_total || 0 : null, acc: !!(todo && todo.acc) };
    box.innerHTML = cardsHtml(box._s);
  } finally { box._busy = false; }
}
async function run(){
  if (document.hidden) return;
  const cs = document.querySelectorAll("#v50-card .org-card[data-t80]");
  for (const card of cs) {
    const O = card.dataset.o80; if (!O) continue;
    const u = await usage(O); if (window.FT84) await FT84.get(O); applyHide(card, O, hidden(O, u, !!card.querySelector('details[data-key^="ft-"]')));
    if (card.querySelector('details[data-key^="ops-"]')) { const box = card.querySelector(".sc82"); if (!box || !box._at || Date.now() - box._at > 30000) { await cards(card, O); const b = card.querySelector(".sc82"); if (b) b._at = Date.now(); } }
  }
}
setInterval(run, 4000); setTimeout(run, 1500);
const jump = (card, key) => { const O = card.dataset.o80; if (window.ROLES80) ROLES80.openGroupFor(key + "-" + O); const d = card.querySelector('details[data-key="' + key + "-" + O + '"]'); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 200); } };
document.addEventListener("click", e => {
  const en = e.target.closest("[data-e82]"); if (en) { const O = en.dataset.o, f = en.dataset.e82; en.disabled = true; (window.FT84 ? FT84.set(O, f, true) : Promise.reject()).catch(() => flag("show82_" + O + "_" + f, "1")).then(() => { const card = en.closest(".org-card"); if (card) applyHide(card, O, hidden(O, U[O], !!card.querySelector('details[data-key^="ft-"]'))); }); return; }
  const s = e.target.closest("[data-s82]"); if (s) {
    const card = s.closest(".org-card"), O = card.dataset.o80, t = (card.querySelector(".sc82") || {})._s, td = t && t.todo || {}, k = s.dataset.s82;
    if (k === "sales") jump(card, "lv");
    else if (k === "wait") { if (window.INV) INV.open(O); }
    else if (td.open_incidents > 0) jump(card, "gi");
    else jump(card, "ops");
    return;
  }
  const h = e.target.closest("[data-d82]"); if (h) { flag("chk82_" + h.dataset.o, "1"); const el = h.closest(".v50b"); if (el && window.INV) INV.setup(el); }
});
})();
