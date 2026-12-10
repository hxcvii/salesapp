/* ===== v92: دستیار فروش — مرحله‌ی ۱ (بدون سرور تازه و بدون مدل هوش مصنوعی) =====
   پرسش‌های آماده + متن آزاد با تطبیق کلیدواژه. جواب را از داده‌ها و گزارش‌هایی می‌سازد که خود کاربر اجازه‌ی دیدنشان را دارد:
   فروش‌های خودش (DATA)، داشبورد و گزارش سازمان (فقط مدیر/حسابدار، همان RPCهای قبلی)، دفتر تقاضا، کارها.
   دستیار فقط «پیشنهاد» می‌دهد؛ هیچ کاری بدون لمس کاربر انجام نمی‌شود (مثلاً «ساخت کار»). */
(function(){
"use strict";
const g = id => document.getElementById(id);
const fa = n => Number(n || 0).toLocaleString("fa-IR");
const E = s => esc(String(s == null ? "" : s));
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const TZ = "Asia/Tehran";
const norm = s => String(s == null ? "" : s).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[‌‎‏]/g, " ").toLowerCase();
const dayKey = t => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(t));
const dayMs = k => Date.parse(k + "T00:00:00Z");
const age = t => Math.round((dayMs(dayKey(Date.now())) - dayMs(dayKey(t))) / 864e5);
const tod = t => { const p = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "numeric", hourCycle: "h23", timeZone: TZ }).formatToParts(new Date(t)); const v = k => +(p.find(x => x.type === k) || {}).value || 0; return v("hour") * 60 + v("minute"); };
const tm = rial => fa(Math.round((Number(rial) || 0) / 10)) + " تومان";   /* ریال ← تومان */
const pct = (a, b) => b > 0 ? Math.round((a - b) * 100 / b) : null;
const org = () => (window.TK91 && TK91.org && TK91.org()) || ((MY_ORGS || []).filter(m => m.status === "approved")[0] || null);
const isAdm = m => !!m && ["organization_admin", "accountant"].includes(m.role);
const isMgr = m => !!m && ["organization_admin", "area_manager", "branch_manager"].includes(m.role);
const net = s => { const a = typeof rial === "function" ? rial(s.amount_minor, s.currency_code) : (s.currency_code === "IRR" ? Number(s.amount_minor) : null); if (a === null) return null; let r = 0; try { r = (typeof REF !== "undefined" && REF[s.id] && REF[s.id].r) || 0; } catch (e) {} return a - (s.refunded_minor ? (typeof rial === "function" ? rial(s.refunded_minor, s.currency_code) || 0 : Number(s.refunded_minor)) : r); };
const secName = id => { const m = org(); const br = (m && MY_BR && MY_BR[m.membership_id]) || []; const h = br.find(b => b.id === id); return h ? h.name : "بدون بخش"; };
const bars = L => { const mx = Math.max.apply(null, [1].concat(L.map(x => x.v))); return L.map(x => '<div class="r"><span>' + E(x.l) + '</span><div class="bar"><i class="' + (x.bad ? "bad" : "") + '" style="width:' + Math.max(3, Math.round(x.v * 100 / mx)) + '%"></i></div><span>' + E(x.t) + "</span></div>").join(""); };
const act = (text, title) => '<div class="ai92-act">' + E(text) + '<br><button type="button" data-mk="' + E(title) + '">ساخت کار</button></div>';

/* ---------- جواب‌ها ---------- */
async function aSales(){
  const m = org();
  if (isMgr(m)) {
    try {
      const d = await rpc("org_live_dashboard", { p_org: m.organization_id });
      const t = +d.t_total || 0, ys = +d.y_sofar || 0, p = pct(t, ys), br = (d.branches || []).filter(x => +x.total > 0);
      let h = "فروش خالص امروز " + (m.organization_name ? "«" + E(m.organization_name) + "» " : "") + "تا الان <b>" + tm(t) + "</b> است" + (p == null ? "." : (p >= 0 ? "؛ " + fa(p) + "٪ بیشتر" : "؛ " + fa(-p) + "٪ کمتر") + " از دیروز تا همین ساعت.");
      if (br.length > 1) { const tot = br.reduce((a, x) => a + +x.total, 0) || 1; h += "<br>سهم بخش‌ها:" + bars(br.map(x => ({ l: x.name, v: +x.total, t: fa(Math.round(+x.total * 100 / tot)) + "٪" }))); }
      return h;
    } catch (e) { /* اگر داشبورد در دسترس نبود، از فروش‌های خود کاربر جواب می‌دهیم */ }
  }
  const own = (DATA || []).filter(s => !s._pending);
  const now = tod(Date.now());
  const T = own.filter(s => age(s.sold_at) === 0), Y = own.filter(s => age(s.sold_at) === 1 && tod(s.sold_at) <= now);
  const sum = a => a.reduce((x, s) => x + (net(s) || 0), 0), t = sum(T), y = sum(Y), p = pct(t, y);
  if (!T.length) return "امروز هنوز فروشی ثبت نکرده‌ای." + (y > 0 ? " دیروز تا همین ساعت " + tm(y) + " فروخته بودی." : "");
  let h = "امروز تا الان <b>" + tm(t) + "</b> فروخته‌ای (" + fa(T.length) + " فروش)" + (p == null ? "." : (p >= 0 ? "؛ " + fa(p) + "٪ بیشتر" : "؛ " + fa(-p) + "٪ کمتر") + " از دیروز تا همین ساعت.");
  const by = {}; T.forEach(s => { const k = s.branch_id || "none"; by[k] = (by[k] || 0) + (net(s) || 0); });
  const ks = Object.keys(by);
  if (ks.length > 1) { const tot = t || 1; h += "<br>سهم بخش‌ها:" + bars(ks.map(k => ({ l: k === "none" ? "بدون بخش" : secName(k), v: by[k], t: fa(Math.round(by[k] * 100 / tot)) + "٪" })).sort((a, b) => b.v - a.v)); }
  return h + (isMgr(m) ? "<br><small>این عدد فقط فروش‌های خودِ توست؛ داشبورد سازمان در دسترس نبود.</small>" : "");
}
async function report(days){
  const m = org(); if (!isAdm(m)) return null;
  const r = await sb.rpc("org_sales_report", { p_organization_id: m.organization_id, p_from: new Date(Date.now() - days * 864e5).toISOString(), p_to: new Date(Date.now() + 36e5).toISOString() });
  if (r.error) throw r.error; return r.data || [];
}
async function aDrop(){
  const m = org(); let rows = null, own = false;
  try { rows = await report(14); } catch (e) { rows = null; }
  if (!rows) { own = true; rows = (DATA || []).filter(s => !s._pending).map(s => ({ sold_at: s.sold_at, branch_name: s.branch_id ? secName(s.branch_id) : "بدون بخش", amount_minor: s.amount_minor, currency_code: s.currency_code, refunded_minor: 0, id: s.id })); }
  const cur = {}, prev = {};
  rows.forEach(s => { const a = age(s.sold_at), v = net(s); if (v === null) return; const k = s.branch_name || "بدون بخش"; if (a >= 0 && a < 7) cur[k] = (cur[k] || 0) + v; else if (a >= 7 && a < 14) prev[k] = (prev[k] || 0) + v; });
  const L = Object.keys(prev).filter(k => prev[k] > 0).map(k => ({ k, c: cur[k] || 0, p: prev[k], d: pct(cur[k] || 0, prev[k]) })).sort((a, b) => a.d - b.d);
  if (!L.length) return "برای مقایسه‌ی دو هفته هنوز فروش کافی ثبت نشده است.";
  const down = L.filter(x => x.d <= -10);
  let h = down.length ? "این بخش‌ها نسبت به هفته‌ی قبل افت دارند:" + bars(down.map(x => ({ l: x.k, v: Math.abs(x.d), t: "▼ " + fa(-x.d) + "٪", bad: true }))) : "هیچ بخشی نسبت به هفته‌ی قبل افت قابل‌توجه (بیش از ۱۰٪) ندارد. 👍";
  if (own) h += "<br><small>فقط فروش‌های خودت حساب شد.</small>";
  if (down.length) h += act("پیشنهاد: افت بخش «" + down[0].k + "» را با مسئول بخش بررسی کن.", "بررسی افت فروش بخش " + down[0].k);
  return h;
}
async function aFollow(){
  const m = org(); let list = [];
  try {
    const rows = await report(90);
    if (rows) {
      const by = {}; rows.forEach(s => { const n = (s.customer_name || "").trim(); if (!n) return; const o = by[n] || (by[n] = { n: 0, last: 0 }); o.n++; o.last = Math.max(o.last, +new Date(s.sold_at)); });
      list = Object.keys(by).map(k => ({ name: k, n: by[k].n, d: age(by[k].last) })).filter(x => x.d >= 30 && x.n >= 2);
    }
  } catch (e) { list = []; }
  if (!list.length && !isAdm(m)) {
    const by = {}; (DATA || []).forEach(s => { const c = CUST_MAP && CUST_MAP[s.customer_id]; if (!c) return; const o = by[c.id] || (by[c.id] = { name: c.name, n: 0, last: 0 }); o.n++; o.last = Math.max(o.last, +new Date(s.sold_at)); });
    list = Object.keys(by).map(k => ({ name: by[k].name, n: by[k].n, d: age(by[k].last) })).filter(x => x.d >= 30);
  }
  list.sort((a, b) => b.n - a.n || b.d - a.d);
  if (!list.length) return "الان مشتری‌ای نیست که بیشتر از ۳۰ روز خرید نکرده باشد (یا هنوز مشتری ثابتی ثبت نشده است).";
  const top = list.slice(0, 5);
  return fa(list.length) + " مشتری بیشتر از ۳۰ روز است خرید نکرده‌اند:<br>" + top.map(x => E(x.name) + " <small>(" + fa(x.n) + " خرید · " + fa(x.d) + " روز پیش)</small>").join("<br>") +
    act("پیشنهاد: یک کار برای تماس با این مشتری‌ها ساخته شود.", "تماس با " + top.slice(0, 3).map(x => x.name).join("، ") + " برای پیگیری");
}
async function aGap(){
  const m = org(); if (!m || !sb) return "دفتر تقاضا مخصوص اعضای سازمان است.";
  const cols = "item_name,qty,branch_id,created_at";
  let q = sb.from("demand_entries").select(cols).gte("created_at", new Date(Date.now() - 30 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(1000);
  q = isMgr(m) ? q.eq("organization_id", m.organization_id) : q.eq("membership_id", m.membership_id);
  const r = await q; if (r.error) return "دفتر تقاضا در دسترس نیست یا هنوز فعال نشده است.";
  const by = {}; (r.data || []).forEach(x => { const k = String(x.item_name || "").trim(); if (!k) return; by[k] = (by[k] || 0) + (+x.qty || 1); });
  const L = Object.keys(by).map(k => ({ l: k, v: by[k], t: fa(by[k]) + " بار" })).sort((a, b) => b.v - a.v).slice(0, 4);
  if (!L.length) return "در ۳۰ روز اخیر کسری یا درخواست ردشده‌ای ثبت نشده است.";
  return "بیشترین درخواستِ ردشده در ۳۰ روز اخیر" + (isMgr(m) ? "" : " (ثبت‌های خودت)") + ":" + bars(L) + act("پیشنهاد: موجودی «" + L[0].l + "» را با مسئول خرید یا بخش بررسی کن.", "بررسی کسری " + L[0].l);
}
async function aTasks(){
  if (!window.TK91 || !TK91.supported()) return "بخش کارها برای تو فعال نیست (فقط اعضای سازمان).";
  try { await TK91.reload(); } catch (e) {}
  const T = TK91.all(), td = TK91.today(), open = T.filter(t => t.status !== "done"), today = open.filter(t => t.due_on && t.due_on <= td);
  if (!open.length) return "همه‌ی کارها انجام شده است. 🎉";
  const first = (today[0] || open[0]);
  return "الان " + fa(open.length) + " کار باز داری که " + fa(today.length) + " تا برای امروز (یا عقب‌افتاده) است. اولین مورد: «" + E(first.title) + "».";
}
const INTENTS = [
  { k: ["کسری", "تقاضا", "نبود", "نداریم", "موجود نیست"], f: aGap },
  { k: ["پیگیری", "مشتری", "تماس", "نخریده", "خرید نکرده"], f: aFollow },
  { k: ["افت", "کم شده", "بخش", "کاهش", "ضعیف"], f: aDrop },
  { k: ["فروش", "امروز", "درآمد", "فروختم", "فروختی"], f: aSales },
  { k: ["کار", "وظیفه", "تسک", "مونده"], f: aTasks }
];
function pick(q){
  const n = norm(q); let best = null, bs = 0;
  INTENTS.forEach(it => { const s = it.k.filter(w => n.includes(norm(w))).length; if (s > bs) { bs = s; best = it; } });
  return best;
}

/* ---------- صفحه ---------- */
const HELP = "در این نسخه درباره‌ی فروش امروز، افت بخش‌ها، مشتری‌های وقت پیگیری، کسری‌ها و کارها جواب می‌دهم. یکی از پرسش‌های بالا را بزن.";
function say(t){
  const c = g("ai92-chat");
  c.insertAdjacentHTML("beforeend", '<div class="ai92-m u">' + E(t) + '</div><div class="ai92-m a" id="ai92-ty"><i class="ai92-dot"></i><i class="ai92-dot"></i><i class="ai92-dot"></i></div>');
  const it = pick(t), ty = g("ai92-ty");
  window.scrollTo(0, document.body.scrollHeight);
  (async () => {
    let h; try { h = it ? await it.f() : HELP; } catch (e) { h = "الان نتوانستم جواب را بسازم؛ اینترنت را چک کن و دوباره بپرس."; }
    ty.removeAttribute("id"); ty.innerHTML = h;
    window.scrollTo(0, document.body.scrollHeight);
  })();
}
function mount(){
  if (g("p-ai")) return;
  const d = document.createElement("div"); d.id = "p-ai"; d.className = "hide";
  d.innerHTML = '<div class="xp-h"><button type="button" class="xp-back glass" data-a="back" aria-label="برگشت">→</button><h2>دستیار فروش</h2></div>' +
    '<div class="sub">جواب‌ها از روی داده‌های خودت ساخته می‌شود. دستیار فقط پیشنهاد می‌دهد و بدون لمس تو کاری انجام نمی‌دهد.</div>' +
    '<div class="ai92-sg"><button type="button" class="glass" data-q="فروش امروز چطور بود؟">فروش امروز</button><button type="button" class="glass" data-q="کدام بخش افت کرده؟">افت بخش‌ها</button><button type="button" class="glass" data-q="کی باید پیگیری بشه؟">پیگیری مشتری</button><button type="button" class="glass" data-q="کسری‌های این ماه چیست؟">کسری‌ها</button><button type="button" class="glass" data-q="کارهای امروز چی مونده؟">کارها</button></div>' +
    '<div class="ai92-chat" id="ai92-chat" aria-live="polite"><div class="ai92-m a">سلام! من دستیار فروش‌ام. یکی از پرسش‌های بالا را بزن یا خودت بنویس.</div></div>' +
    '<div class="ai92-ask"><input id="ai92-in" placeholder="سؤالت را بنویس…" aria-label="سؤال" maxlength="200"><button type="button" data-a="send">ارسال</button></div>';
  (g("p-tasks") || g("p-org")).after(d);
  XPG.add("ai", null);
  d.addEventListener("click", e => {
    const b = e.target.closest("[data-q],[data-a],[data-mk]"); if (!b) return;
    if (b.dataset.q) say(b.dataset.q);
    else if (b.dataset.mk) mk(b);
    else if (b.dataset.a === "back") setPage("home");
    else if (b.dataset.a === "send") { const i = g("ai92-in"), v = i.value.trim(); if (v) { i.value = ""; say(v); } }
  });
  g("ai92-in").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); d.querySelector('[data-a="send"]').click(); } });

  const ph = g("p-home"), hero = ph && ph.querySelector(".hero");
  const hc = document.createElement("div"); hc.id = "ai92-home"; hc.className = "glass";
  hc.innerHTML = '<b>از دستیار بپرس</b><div class="sub">فروش امروز، افت بخش‌ها، مشتری‌های وقت پیگیری و کسری‌ها را در یک جمله بپرس.</div><div class="ai92-sg"><button type="button" class="glass" data-h="فروش امروز چطور بود؟">فروش امروز چطور بود؟</button><button type="button" class="glass" data-h="کی باید پیگیری بشه؟">کی باید پیگیری بشه؟</button></div>';
  hc.addEventListener("click", e => { const b = e.target.closest("[data-h]"); if (!b) return; setPage("ai"); say(b.dataset.h); });
  const anchor = g("tk91-home") || hero; if (anchor) anchor.after(hc); else if (ph) ph.appendChild(hc);
}
/* «ساخت کار» فقط با لمس کاربر؛ به کارهای واقعی (v91) وصل است */
async function mk(b){
  if (!window.TK91 || !TK91.supported()) { XPG.toast("بخش کارها برای تو فعال نیست."); return; }
  b.disabled = true;
  try { await TK91.create(b.dataset.mk, { due: TK91.today() }); b.textContent = "کار ساخته شد ✓"; XPG.toast("کار تازه به فهرست کارها اضافه شد."); }
  catch (e) { b.disabled = false; XPG.toast("کار ساخته نشد؛ اینترنت را چک کن و دوباره بزن."); }
}
mount();
window.AI92 = { open: () => setPage("ai"), ask: q => { setPage("ai"); say(q); } };
})();
