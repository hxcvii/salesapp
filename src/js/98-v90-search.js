/* ===== v90: جست‌وجوی سراسری (مشتری، کالا، فروش، کار) =====
   فقط کلاینت؛ از چیزی می‌خواند که اپ از قبل برای همین کاربر دارد (DATA، CUSTS، کاتالوگ گوشی، کارها).
   پس هر نقش فقط همان چیزی را می‌بیند که خودش اجازه دارد (فروشنده فقط فروش خودش). */
(function(){
"use strict";
const fa = n => Number(n || 0).toLocaleString("fa-IR");
const E = s => esc(String(s == null ? "" : s));
/* ی/ي، ک/ك، ارقام فارسی/عربی/لاتین یکسان می‌شوند؛ طول متن عوض نمی‌شود تا هایلایت درست بماند */
const norm = s => String(s == null ? "" : s).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[‌‎‏]/g, " ").toLowerCase();
const hl = (t, v) => { t = String(t == null ? "" : t); const i = norm(t).indexOf(v); return i < 0 || !v ? E(t) : E(t.slice(0, i)) + "<mark>" + E(t.slice(i, i + v.length)) + "</mark>" + E(t.slice(i + v.length)); };
const LIM = 5;
const ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
const AI = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>';
let ov = null;

function catalog(){
  try { const m = JSON.parse(localStorage.getItem("prod_cache_" + (USER ? USER.id : "x")) || "{}") || {}; return Object.keys(m).map(k => ({ code: k, name: m[k].name || "", price: m[k].price })); } catch (e) { return []; }
}
function custStats(){
  const m = {};
  (DATA || []).forEach(s => { if (!s.customer_id) return; const o = m[s.customer_id] || (m[s.customer_id] = { n: 0, last: 0 }); o.n++; o.last = Math.max(o.last, +new Date(s.sold_at)); });
  return m;
}
const money = s => { try { return fmt(s.amount_minor, s.currency_code) + " " + (CUR_FA[s.currency_code] || ""); } catch (e) { return ""; } };
const tasks = () => (window.TK91 && TK91.all ? TK91.all() : []);

function group(title, items, total){
  if (!items.length) return "";
  return '<div class="s90-gh">' + title + (total > items.length ? " · " + fa(total) + " مورد (۵ تای اول)" : "") + "</div>" + items.join("");
}
function row(kind, id, ic, main, sub){
  return '<button type="button" class="s90-r glass" data-k="' + kind + '" data-v="' + E(id) + '"><span class="ic">' + ic + "</span><div>" + main + "<small>" + sub + "</small></div></button>";
}
function results(){
  const q = norm(ov.querySelector("input").value.trim());
  const box = ov.querySelector("#s90-res");
  if (!q) {
    box.innerHTML = '<div class="s90-gh">پیشنهاد</div><div class="s90-sg"><button type="button" class="glass" data-q="مانتو">مانتو</button><button type="button" class="glass" data-q="۰۹۱۲">۰۹۱۲…</button><button type="button" class="glass" data-q="کار">کار</button><button type="button" class="glass" data-q="شال">شال</button></div><div class="s90-ov-note">با اسم، شماره‌ی موبایل، کد کالا یا بخشی از متن فروش و کار جست‌وجو کن.</div>';
    return;
  }
  const f = t => norm(t).includes(q);
  const st = custStats(), now = Date.now();
  const cu = (CUSTS || []).filter(c => f((c.name || "") + " " + (c.phone || "")));
  const pr = catalog().filter(p => f(p.code + " " + p.name));
  const sa = (DATA || []).filter(s => f((s.description || "") + " " + (s.invoice_no || "") + " " + ((CUST_MAP[s.customer_id] || {}).name || "")));
  const tk = tasks().filter(t => f(t.title + " " + (t.assignee_name || "") + " " + (t.section || "")));
  let h = "";
  h += group("مشتری‌ها", cu.slice(0, LIM).map(c => {
    const s = st[c.id], d = s ? Math.floor((now - s.last) / 864e5) : null;
    return row("cust", c.id, "👤", hl(c.name, q), hl(c.phone || "بدون شماره", q) + (s ? " · " + fa(s.n) + " خرید · " + (d <= 0 ? "امروز" : fa(d) + " روز پیش") : ""));
  }), cu.length);
  h += group("کالاها", pr.slice(0, LIM).map(p => row("prod", p.code, "🏷", hl(p.name || "بدون نام", q), "کد " + hl(p.code, q) + (p.price ? " · " + fa(Math.round(p.price / 10)) + " تومان" : ""))), pr.length);
  h += group("فروش‌ها", sa.slice(0, LIM).map(s => row("sale", s.id, "🧾", hl(s.description || "فروش", q), E(fdt(s.sold_at)) + " · " + E(money(s)))), sa.length);
  h += group("کارها", tk.slice(0, LIM).map(t => row("task", t.id, t.status === "done" ? "✅" : "✔", hl(t.title, q), E(t.assignee_name || "") + (t.due_on ? " · مهلت " + E(new Date(t.due_on + "T12:00:00Z").toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran", day: "numeric", month: "long" })) : ""))), tk.length);
  box.innerHTML = h || '<div class="empty glass" style="margin-top:14px">چیزی برای «' + E(ov.querySelector("input").value.trim()) + '» پیدا نشد. اسم را کوتاه‌تر بنویس یا فقط چند رقم کد کالا را بزن.</div>';
}
function build(){
  ov = document.createElement("div"); ov.id = "s90-ov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "جست‌وجو");
  ov.innerHTML = '<div><div class="s90-in"><input type="search" placeholder="اسم، شماره، کد کالا یا کار…" aria-label="جست‌وجو" autocomplete="off"><button type="button" class="s90-x glass" aria-label="بستن"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div id="s90-res"></div></div>';
  document.body.appendChild(ov);
  ov.querySelector("input").addEventListener("input", results);
  ov.querySelector(".s90-x").onclick = close;
  ov.addEventListener("click", e => {
    const q = e.target.closest("[data-q]"); if (q) { const i = ov.querySelector("input"); i.value = q.dataset.q; results(); i.focus(); return; }
    const r = e.target.closest("[data-k]"); if (!r) return;
    const k = r.dataset.k, v = r.dataset.v;
    close();
    if (k === "cust") { const c = (CUSTS || []).find(x => x.id === v); if (c && c.phone) location.href = "tel:" + c.phone; else say("برای این مشتری شماره‌ای ثبت نشده."); }
    else if (k === "prod") { try { navigator.clipboard.writeText(v); } catch (e) {} setPage("add"); say("کد کالا " + v + " کپی شد؛ در فرم فروش بچسبان.", "ok"); }
    else if (k === "sale") setPage("list");
    else if (k === "task") setPage("tasks");
  });
}
function open(){
  if (!USER) return;
  if (!ov) build();
  ov.querySelector("input").value = ""; results();
  ov.classList.add("on"); setTimeout(() => ov.querySelector("input").focus(), 50);
}
function close(){ if (ov) ov.classList.remove("on"); }
document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
window.S90 = { open, close };

/* ---- مسیریاب مشترک برای صفحه‌های تازه (کارها، دستیار): setPage را بدون دست‌زدن به منطق قبلی گسترش می‌دهد ---- */
const XP = window.XPG = { list: {}, add(name, navId){ XP.list[name] = navId || null; }, toast(t){
  let e = document.getElementById("xp-toast"); if (!e) { e = document.createElement("div"); e.id = "xp-toast"; e.setAttribute("role", "status"); document.body.appendChild(e); }
  e.textContent = t; e.classList.add("on"); clearTimeout(XP._t); XP._t = setTimeout(() => e.classList.remove("on"), 2400); } };
const _base = window.setPage;
window.setPage = function(p){
  const names = Object.keys(XP.list), isX = names.includes(p);
  if (!isX) { names.forEach(n => { const e = document.getElementById("p-" + n); if (e) e.classList.add("hide"); const b = XP.list[n] && document.getElementById(XP.list[n]); if (b) b.classList.remove("on"); }); return _base.apply(this, arguments); }
  _base("home");
  document.getElementById("p-home").classList.add("hide");
  document.getElementById("n-home").classList.remove("on");
  names.forEach(n => { const e = document.getElementById("p-" + n); if (e) e.classList.toggle("hide", n !== p); const b = XP.list[n] && document.getElementById(XP.list[n]); if (b) b.classList.toggle("on", n === p); });
  window.scrollTo({ top: 0 });
  document.dispatchEvent(new CustomEvent("xpg", { detail: p }));
};
/* دکمه‌ی برگشت گوشی صفحه‌ی اصلی را باز می‌گرداند؛ اگر یکی از صفحه‌های قدیمی دوباره دیده شد، صفحه‌های تازه بسته می‌شوند */
const _mo = new MutationObserver(() => {
  if (["home", "add", "list", "org"].some(x => { const e = document.getElementById("p-" + x); return e && !e.classList.contains("hide"); }))
    Object.keys(XP.list).forEach(n => { const e = document.getElementById("p-" + n); if (e) e.classList.add("hide"); const b = XP.list[n] && document.getElementById(XP.list[n]); if (b) b.classList.remove("on"); });
});
["home", "add", "list", "org"].forEach(x => { const e = document.getElementById("p-" + x); if (e) _mo.observe(e, { attributes: true, attributeFilter: ["class"] }); });

/* کادر بالای خانه + دکمه‌ی دستیار */
function mount(){
  const ph = document.getElementById("p-home"); if (!ph || document.getElementById("s90-row")) return;
  const d = document.createElement("div"); d.id = "s90-row"; d.className = "s90-row";
  d.innerHTML = '<button type="button" class="s90-bar glass" data-s90="open">' + ICON + "<span>جست‌وجوی مشتری، کالا، فروش و کار…</span></button>" +
    '<button type="button" class="s90-ai glass" data-s90="ai" aria-label="دستیار فروش">' + AI + "</button>";
  ph.insertBefore(d, ph.firstElementChild);
  d.addEventListener("click", e => { const b = e.target.closest("[data-s90]"); if (!b) return; if (b.dataset.s90 === "open") open(); else if (window.AI92) AI92.open(); });
}
mount();

/* خانه‌ی مدیر (v54) بقیه‌ی بخش‌ها را داخل «بیشتر» می‌برد؛ پس جای کادر جست‌وجو و کارت‌های تازه را همیشه درست نگه می‌داریم:
   کادر جست‌وجو اولِ صفحه، بعد کارت کارها و دستیار زیر کارت اصلی خانه */
function place(){
  const ph = document.getElementById("p-home"); if (!ph) return;
  const row = document.getElementById("s90-row");
  if (row && (row.parentElement !== ph || ph.firstElementChild !== row)) ph.insertBefore(row, ph.firstElementChild);
  let prev = ph.querySelector(":scope > #p3-home") || ph.querySelector(":scope > .hero") || row; if (!prev) return;
  ["tk91-home", "ai92-home"].forEach(id => { const e = document.getElementById(id); if (!e) return; if (e.parentElement !== ph || prev.nextElementSibling !== e) prev.after(e); prev = e; });
}
XP.place = place; place(); setInterval(place, 1500);
})();
