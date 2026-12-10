/* ===== v81: تقویم فروش (ماه شمسی) در صفحه‌ی «فروش‌ها» =====
   جمع هر روز روی خانه‌ی همان روز؛ با زدن روی روز، فروش‌های همان روز زیرش می‌آید. فقط از DATA می‌خواند؛ SQL تازه ندارد. */
(function(){
"use strict";
const $$ = id => document.getElementById(id);
const fa = n => Number(n).toLocaleString("fa-IR");
const WD = ["ش", "ی", "د", "س", "چ", "پ", "ج"], WN = ["شنبه", "یک‌شنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"];
const jKey = (y, m, d) => y * 10000 + m * 100 + d;
let view = null, sel = null, sig = "";
const nowJ = () => { const n = new Date(); return toJal(n.getFullYear(), n.getMonth() + 1, n.getDate()); };
const short = t => t >= 1e6 ? fa(Math.round(t / 1e5) / 10) + "م" : t >= 1e3 ? fa(Math.round(t / 1e3)) + "ه" : fa(t);
const full = t => fa(Math.round(t)) + " تومان";
function byDay(){
  const M = {};
  (DATA || []).forEach(s => {
    if (s.currency_code !== "IRR" || s.status === "voided") return;
    const d = new Date(s.sold_at), j = toJal(d.getFullYear(), d.getMonth() + 1, d.getDate()), k = jKey(j.jy, j.jm, j.jd);
    const o = M[k] || (M[k] = { t: 0, n: 0, rows: [] }); o.t += (s.amount_minor || 0) / 10; o.n++; o.rows.push(s);
  });
  return M;
}
function weekdayOf(jy, jm, jd){ const g = toGreg(jy, jm, jd); return (new Date(g.gy, g.gm - 1, g.gd).getDay() + 1) % 7; }
function render(){
  const box = $$("cal81"); if (!box || box.classList.contains("hide")) return;
  const nj = nowJ(); if (!view) view = { y: nj.jy, m: nj.jm };
  const M = byDay(), len = jMonthLen(view.y, view.m), first = weekdayOf(view.y, view.m, 1);
  let mt = 0, mn = 0, best = 0, bestD = 0, mx = 0;
  for (let d = 1; d <= len; d++) { const o = M[jKey(view.y, view.m, d)]; if (o) { mt += o.t; mn += o.n; if (o.t > best) { best = o.t; bestD = d; } if (o.t > mx) mx = o.t; } }
  let cells = ""; for (let i = 0; i < first; i++) cells += '<i class="c81 e"></i>';
  for (let d = 1; d <= len; d++) {
    const k = jKey(view.y, view.m, d), o = M[k], isT = k === jKey(nj.jy, nj.jm, nj.jd), lvl = o && mx ? Math.max(1, Math.ceil(o.t / mx * 4)) : 0;
    cells += '<button type="button" class="c81 l' + lvl + (isT ? " t" : "") + (sel === k ? " s" : "") + '" data-d="' + d + '" aria-label="' + d + " " + JM[view.m - 1] + (o ? "، " + fa(o.n) + " فروش" : "") + '"><b>' + fa(d) + "</b>" + (o ? "<small>" + short(o.t) + "</small>" : "") + "</button>";
  }
  const selD = sel && Math.floor(sel / 10000) === view.y && Math.floor(sel / 100) % 100 === view.m ? sel % 100 : 0;
  let day = '<div class="sub">یک روز را بزن تا فروش‌هایش را ببینی.</div>';
  if (selD) {
    const o = M[sel], wd = WN[weekdayOf(view.y, view.m, selD)];
    day = '<div class="d81-h"><b>' + wd + " " + fa(selD) + " " + JM[view.m - 1] + "</b><span>" + (o ? fa(o.n) + " فروش · " + full(o.t) : "فروشی نداشتی") + '</span></div><div id="d81-list"></div>';
  }
  box.innerHTML = '<div class="m81"><button type="button" data-c81="next" aria-label="ماه بعد">‹</button><div><b>' + JM[view.m - 1] + " " + String(view.y).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]) + "</b><small>" + (mn ? fa(mn) + " فروش · " + full(mt) : "فروشی در این ماه نیست") + (bestD ? " · بهترین روز: " + fa(bestD) : "") + '</small></div><button type="button" data-c81="prev" aria-label="ماه قبل">›</button></div>' +
    '<div class="w81">' + WD.map(x => "<span>" + x + "</span>").join("") + '</div><div class="g81">' + cells + '</div><div class="row81"><button type="button" class="btn ghost" data-c81="today">امروز</button></div>' + day;
  if (selD && M[sel]) { try { fillList($$("d81-list"), M[sel].rows.slice().sort((a, b) => new Date(a.sold_at) - new Date(b.sold_at)), ""); } catch (e) {} }
}
function mount(){
  const L = $$("p-list"); if (!L || $$("cal81")) return !!$$("cal81");
  const tools = L.querySelector(".list-tools"); if (!tools) return false;
  const tg = document.createElement("button"); tg.type = "button"; tg.id = "cal81-tg"; tg.className = "btn ghost cal81-tg"; tg.setAttribute("aria-expanded", "false"); tg.textContent = "📅 تقویم فروش"; tg.dataset.c81 = "toggle";
  tools.insertAdjacentElement("beforebegin", tg);
  const box = document.createElement("div"); box.id = "cal81"; box.className = "glass panel hide"; tg.insertAdjacentElement("afterend", box);
  return true;
}
function openCal(on){
  mount(); const box = $$("cal81"), tg = $$("cal81-tg"); if (!box) return;
  box.classList.toggle("hide", !on); if (tg) { tg.setAttribute("aria-expanded", on ? "true" : "false"); tg.textContent = on ? "📅 بستن تقویم" : "📅 تقویم فروش"; }
  try { localStorage.setItem("cal81_open", on ? "1" : "0"); } catch (e) {}
  if (on) render();
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-c81]"); if (b) {
    const a = b.dataset.c81;
    if (a === "toggle") openCal($$("cal81").classList.contains("hide"));
    else if (a === "prev") { view.m--; if (view.m < 1) { view.m = 12; view.y--; } render(); }
    else if (a === "next") { view.m++; if (view.m > 12) { view.m = 1; view.y++; } render(); }
    else if (a === "today") { const n = nowJ(); view = { y: n.jy, m: n.jm }; sel = jKey(n.jy, n.jm, n.jd); render(); }
    else if (a === "open") { try { setPage("list"); } catch (x) {} mount(); openCal(true); const n = nowJ(); view = { y: n.jy, m: n.jm }; render(); setTimeout(() => { const c = $$("cal81"); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" }); }, 150); }
    return;
  }
  const c = e.target.closest(".c81[data-d]"); if (c && view) { sel = jKey(view.y, view.m, +c.dataset.d); render(); const d = $$("d81-list"); if (d) setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "nearest" }), 100); }
});
/* میان‌بر در صفحه‌ی خانه، کنار «دیدن همه» */
function homeLink(){
  const s = $$("see-all"); if (!s || $$("cal81-home")) return;
  const b = document.createElement("button"); b.type = "button"; b.id = "cal81-home"; b.className = s.className; b.dataset.c81 = "open"; b.textContent = "📅 تقویم"; b.style.marginInlineStart = "8px";
  s.insertAdjacentElement("afterend", b);
}
function tick(){
  const U = typeof USER !== "undefined" && USER; if (!U) return;
  homeLink(); if (!mount()) return;
  const open = !$$("cal81").classList.contains("hide");
  if (!open && !tick.init) { tick.init = 1; let v = null; try { v = localStorage.getItem("cal81_open"); } catch (e) {} if (v === "1" || (v == null && document.documentElement.classList.contains("role-seller"))) openCal(true); }
  const L = $$("p-list"); if (!open || !L || L.classList.contains("hide")) return;
  const s2 = (DATA || []).length + ":" + ((DATA || [])[0] && DATA[0].id) + ":" + (view && view.m) + ":" + sel;
  if (s2 !== sig) { sig = s2; render(); }
}
setInterval(tick, 1500); setTimeout(tick, 900);
window.CAL81 = { render };
})();
