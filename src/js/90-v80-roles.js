/* ===== v80/v82: ساده‌سازی — صفحه بر اساس نقش، تب‌های مدیر (امروز، گزارش‌ها، بیشتر)، منوی گزارش‌ها ===== */
/* فقط نمایش را عوض می‌کند؛ هیچ داده یا تابع سروری عوض نمی‌شود. */
(function(){
"use strict";
const root = document.documentElement;
const GROUPS = [["today", "امروز"], ["rep", "گزارش‌ها"], ["team", "تیم"], ["set", "تنظیمات"]];
const MAP = { ops: "today", lv: "today", gt: "rep", gi: "rep", gv: "rep", dv: "rep", fn: "rep", au: "rep", st: "team", ga: "team", sb: "set", ow: "set", pl: "set", ft: "set", ac: "set" };
const SIMPLE_HIDE = { gt: 1, gi: 1, gv: 1, dv: 1, ga: 1, au: 1 };   /* همان‌هایی که CSS حالت ساده پنهان می‌کند */
const pre = k => String(k || "").split("-")[0];
const store = f => { try { return f(); } catch (e) { return null; } };
const E = s => esc(String(s == null ? "" : s));

function roleSync(){
  const U = typeof USER !== "undefined" && USER, L = ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []).filter(m => m.status === "approved");
  const mgr = L.some(m => m.role === "organization_admin" || m.role === "area_manager" || m.role === "branch_manager" || m.role === "accountant");
  root.classList.toggle("role-manager", !!(U && mgr));
  root.classList.toggle("role-seller", !!(U && L.length && !mgr));
}
setInterval(roleSync, 1500); roleSync();

const tabKey = O => "tab80_" + O;
const usable = (d, simple) => !d.classList.contains("h82") && !(simple && SIMPLE_HIDE[pre(d.dataset.key)]);
const secs = (card, g) => { const simple = root.classList.contains("ui-simple"); return Array.from(card.querySelectorAll("details[data-g]")).filter(d => d.dataset.g === g && usable(d, simple)); };
const title = d => { const s = d.querySelector("summary"); return s ? s.textContent.replace(/\s+/g, " ").trim() : d.dataset.key; };

function repMenu(card){
  let m = card.querySelector(".rm82");
  if (!m) { m = document.createElement("div"); m.className = "rm82"; const bar = card.querySelector(".tb80"); const x = card.querySelector(".tb80x"); (x || bar).insertAdjacentElement("afterend", m); }
  const list = secs(card, "rep"), cur = card.dataset.rep, sig = list.map(d => d.dataset.key).join(",") + "|" + (cur || "");
  if (m.dataset.sig === sig) return; m.dataset.sig = sig;
  m.innerHTML = cur ? '<button type="button" class="rb82" data-r82="back">‹ همه‌ی گزارش‌ها</button>'
    : (list.length ? list.map(d => '<button type="button" class="ri82" data-r82="' + E(d.dataset.key) + '"><span>' + E(title(d)) + "</span><i>›</i></button>").join("") : '<div class="sub">گزارشی برای نمایش نیست.</div>');
}
function pickRep(card, key){
  card.querySelectorAll("details.on82").forEach(x => x.classList.remove("on82"));
  if (!key) { delete card.dataset.rep; paintTabs(card); return; }
  const d = card.querySelector('details[data-key="' + key + '"]'); if (!d) return;
  d.classList.add("on82"); card.dataset.rep = key; d.open = true; paintTabs(card);
}
function paintTabs(card){
  const bar = card.querySelector(".tb80"); if (!bar) return;
  const vis = {}; GROUPS.forEach(g => { vis[g[0]] = secs(card, g[0]).length > 0; });
  let cur = card.dataset.tab;
  if (!vis[cur]) { const f = GROUPS.find(g => vis[g[0]]); cur = f ? f[0] : "today"; card.dataset.tab = cur; }
  const inMore = cur === "team" || cur === "set", moreVis = vis.team || vis.set;
  const shown = (vis.today ? 1 : 0) + (vis.rep ? 1 : 0) + (moreVis ? 1 : 0);
  const sh = (sel, on) => { const b = bar.querySelector(sel); if (b) b.classList.toggle("hide", !on); };
  sh('[data-g="today"]', vis.today); sh('[data-g="rep"]', vis.rep); sh('[data-g="more"]', moreVis);
  bar.querySelectorAll("button").forEach(b => { const g = b.dataset.g, on = g === "more" ? inMore : g === cur; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
  const x = card.querySelector(".tb80x");
  if (x) { x.classList.toggle("hide", !(inMore || card.dataset.more === "1") || !moreVis); x.querySelectorAll("button").forEach(b => { b.classList.toggle("hide", !vis[b.dataset.g]); b.classList.toggle("on", b.dataset.g === cur); }); }
  bar.classList.toggle("hide", shown < 2); card.classList.toggle("tabs80", shown >= 2);
  if (cur === "rep") repMenu(card);
  card.classList.toggle("repmenu", cur === "rep" && !card.dataset.rep);
}
function build(card){
  if (card.dataset.t80) return;
  const ds = Array.from(card.querySelectorAll("details[data-key]"));
  ds.forEach(d => { const g = MAP[pre(d.dataset.key)]; if (g) d.dataset.g = g; });
  if (ds.filter(d => d.dataset.g).length < 3) return;
  const O = (ds[0].dataset.key.split("-").slice(1).join("-")) || "";
  card.dataset.t80 = "1"; card.dataset.o80 = O;
  const saved = store(() => localStorage.getItem(tabKey(O)));
  card.dataset.tab = GROUPS.some(g => g[0] === saved) ? saved : "today";
  const bar = document.createElement("div"); bar.className = "tb80"; bar.setAttribute("role", "tablist");
  bar.innerHTML = '<button type="button" role="tab" data-g="today">امروز</button><button type="button" role="tab" data-g="rep">گزارش‌ها</button><button type="button" role="tab" data-g="more">بیشتر ▾</button>';
  const x = document.createElement("div"); x.className = "tb80x hide"; x.innerHTML = '<button type="button" data-g="team">تیم</button><button type="button" data-g="set">تنظیمات</button>';
  const oh = card.querySelector(".oh"); if (oh) { oh.insertAdjacentElement("afterend", bar); } else card.insertBefore(bar, card.firstChild);
  bar.insertAdjacentElement("afterend", x);
  const go = g => { card.dataset.tab = g; store(() => localStorage.setItem(tabKey(O), g)); paintTabs(card); window.scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + window.scrollY - 70), behavior: "smooth" }); };
  bar.addEventListener("click", e => { const b = e.target.closest("button[data-g]"); if (!b) return; const g = b.dataset.g;
    if (g === "more") { const open = card.dataset.more === "1" && (card.dataset.tab === "team" || card.dataset.tab === "set") ? false : true; card.dataset.more = open ? "1" : "0"; if (open && !(card.dataset.tab === "team" || card.dataset.tab === "set")) { go(secs(card, "team").length ? "team" : "set"); } else paintTabs(card); }
    else { card.dataset.more = "0"; go(g); } });
  x.addEventListener("click", e => { const b = e.target.closest("button[data-g]"); if (b) go(b.dataset.g); });
  card.addEventListener("click", e => { const b = e.target.closest("[data-r82]"); if (!b) return; pickRep(card, b.dataset.r82 === "back" ? null : b.dataset.r82); });
  paintTabs(card);
}
function scan(){ document.querySelectorAll("#v50-card .org-card").forEach(c => { build(c); if (c.dataset.t80) paintTabs(c); }); }
let q = 0; const later = () => { clearTimeout(q); q = setTimeout(scan, 80); };
function watch(){ const b = document.getElementById("v50-card"); if (!b) return false; new MutationObserver(later).observe(b, { childList: true }); scan(); return true; }
const t = setInterval(() => { if (watch()) clearInterval(t); }, 600);
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("[data-ui-tg]")) setTimeout(scan, 60); });
window.ROLES80 = { scan,
  openGroupFor(key){ const d = document.querySelector('#v50-card details[data-key="' + key + '"]'); if (!d) return; const c = d.closest(".org-card"); if (!c || !d.dataset.g || !c.dataset.t80) return;
    c.dataset.tab = d.dataset.g; if (d.dataset.g === "rep") pickRep(c, key); else paintTabs(c); } };
})();
