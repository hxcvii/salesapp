
/* ===== v61: دفتر تقاضا (کسری و کالای نبوده) ===== */
(function(){
const G = { sup: null, uid: null, built: false, kind: "out", src: "درخواست مشتری", rows: [], mine: [], secs: {}, sec: "all", tab: "add", flt: "all", days: 30, conv: 60, busy: false };
const ST = ["new", "review", "ordered", "rejected"];
const STF = { new: "جدید", review: "در بررسی", ordered: "سفارش شد", rejected: "رد شد" };
const SRC = ["درخواست مشتری", "ترند شبکه‌ها", "رقیب دارد"];
const fa = n => Math.round(n).toLocaleString("fa-IR");
const g$ = id => document.getElementById(id);
function orgs(){ return (MY_ORGS || []).filter(m => m.role !== "accountant"); }
function cur(){
  const o = orgs(); if (!o.length) return null;
  const k = store(() => localStorage.getItem("gap_org_" + (USER ? USER.id : "")));
  return o.find(m => m.membership_id === k) || o[0];
}
const canAna = m => !!m && ["branch_manager", "area_manager", "organization_admin"].includes(m.role);
const canSet = m => !!m && ["area_manager", "organization_admin"].includes(m.role);
function norm(s){ return String(s || "").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200e\u200f]/g, " ").replace(/\s+/g, " ").trim().toLowerCase(); }
function p2e(s){ return String(s || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^\d+]/g, "").slice(0, 20); }
function money(minor){
  const t = minor / 10;   /* ریال ← تومان */
  if (t >= 1e6) { const n = t / 1e6; return (n >= 10 ? fa(n) : n.toLocaleString("fa-IR", { maximumFractionDigits: 1 })) + " میلیون تومان"; }
  return fa(t / 1e3) + " هزار تومان";
}
function showFeature(on){
  const a = g$("qa-gap"), b = g$("gap-link");
  if (a) a.classList.toggle("hide", !on);
  if (b) b.classList.toggle("hide", !on);
}
async function check(){
  if (!sb || !USER) return;
  if (G.uid !== USER.id) { G.uid = USER.id; G.sup = null; G.built = false; showFeature(false); }
  if (G.sup === true) { showFeature(orgs().length > 0); return; }
  if (G.sup !== null || !orgs().length) return;
  G.sup = "wait";
  try {
    const r = await sb.rpc("demand_supported");
    if (r.error) { const c = r.error.code || ""; G.sup = (c === "PGRST202" || c === "42883") ? false : null; }
    else G.sup = r.data === true;
  } catch (e) { G.sup = null; }
  showFeature(G.sup === true && orgs().length > 0);
  if (G.sup === true) flush();
}
/* ---- صف ارسال (بدون اینترنت هم ثبت می‌شود) ---- */
const qk = () => "gap_q_" + (USER ? USER.id : "");
const qGet = () => store(() => JSON.parse(localStorage.getItem(qk()) || "[]")) || [];
const qSet = a => store(() => localStorage.setItem(qk(), JSON.stringify(a)));
let FL = false;
async function flush(){
  if (FL || !sb || !USER) return; FL = true;
  try {
    let q = qGet(); const keep = []; let sent = 0, dropped = 0, stop = false;
    for (const row of q) {
      if (stop) { keep.push(row); continue; }
      let r; try { r = await sb.from("demand_entries").insert(row); } catch (e) { r = { error: { message: "fetch" } }; }
      if (!r.error || r.error.code === "23505") { sent++; continue; }
      const m = String(r.error.message || "");
      if (!navigator.onLine || /fetch|network|Failed|timeout|5\d\d/i.test(m)) { keep.push(row); stop = true; }
      else dropped++;
    }
    qSet(keep);
    if (sent && g$("p-gap") && !g$("p-gap").classList.contains("hide")) load();
    if (dropped) say("بعضی ثبت‌ها قبول نشد و حذف شد.");
  } finally { FL = false; }
}
window.addEventListener("online", () => { try { flush(); } catch (e) {} });
/* ---- ساخت صفحه ---- */
function build(){
  if (G.built) return; G.built = true;
  g$("p-gap").innerHTML =
    '<div class="glass panel gp">' +
    '<div class="pg-top"><button type="button" id="gap-back" class="mini pg-back" aria-label="برگشت"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg><span>برگشت</span></button><h1>دفتر تقاضا</h1></div>' +
    '<div id="g-orgsel"></div>' +
    '<div class="seg" id="g-seg"><button type="button" data-t="add" class="on">ثبت کسری</button><button type="button" data-t="ana" class="hide">تحلیل تقاضا</button></div>' +
    '<div id="g-add">' +
      '<div class="gp-sub">مشتری چیزی خواست که نشد بفروشی؟ همین‌جا ثبت کن.</div>' +
      '<div class="gp-k"><button type="button" id="g-k-out" class="on"><b>موجود نبود</b><small>کالای ما بود، تمام شده</small></button><button type="button" id="g-k-new"><b>اصلاً نداریم</b><small>کالا یا مدل جدید</small></button></div>' +
      '<label>نام کالا یا توضیح</label><input id="g-name" autocomplete="off" maxlength="120" placeholder="مثلاً شلوار مام مشکی">' +
      '<div class="g2"><div><label>مشخصه (سایز، رنگ، مدل)</label><input id="g-var" autocomplete="off" maxlength="120" placeholder="مثلاً سایز ۴۲"></div>' +
      '<div><label>قیمت مورد انتظار <span id="g-u"></span></label><input id="g-price" class="ltr" inputmode="numeric" autocomplete="off" placeholder="اختیاری"></div></div>' +
      '<div id="g-srcw" class="hide"><label>ایده از کجا آمد؟</label><div class="gp-chips" id="g-src"></div></div>' +
      '<div class="g2"><div><label>چند نفر خواستند؟</label><input id="g-qty" class="ltr" inputmode="numeric" value="1"></div>' +
      '<div><label>موبایل مشتری</label><input id="g-ph" class="ltr" inputmode="tel" maxlength="14" placeholder="اختیاری"></div></div>' +
      '<div id="g-brw" class="hide"><label>بخش</label><select id="g-branch"></select></div>' +
      '<button type="button" id="g-send" class="btn" style="margin-top:14px">ثبت تقاضا</button>' +
      '<div id="g-mine"></div>' +
    '</div>' +
    '<div id="g-ana" class="hide">' +
      '<div class="gp-kpi" id="g-kpi"></div>' +
      '<div class="gp-card"><label>احتمال خرید واقعی: <b id="g-cv-o">۶۰</b>٪ <span class="gp-note">(تخمین است، نه فروش قطعی)</span></label><input type="range" id="g-cv" min="10" max="100" step="5" value="60"></div>' +
      '<div class="seg gp-s" id="g-per"><button type="button" data-d="7">۷ روز</button><button type="button" data-d="30" class="on">۳۰ روز</button><button type="button" data-d="90">۹۰ روز</button><button type="button" data-d="0">همه</button></div>' +
      '<div class="seg gp-s" id="g-flt"><button type="button" data-f="all" class="on">همه</button><button type="button" data-f="out">موجود نبود</button><button type="button" data-f="new">نداریم</button></div>' +
      '<div class="gp-chips gp-secs hide" id="g-sec"></div><div id="g-list"></div>' +
    '</div></div>';
  g$("gap-back").onclick = () => setPage("home");
  g$("g-seg").onclick = e => { const b = e.target.closest("button"); if (b && !b.classList.contains("hide")) tab(b.dataset.t); };
  g$("g-k-out").onclick = () => setKind("out"); g$("g-k-new").onclick = () => setKind("new");
  SRC.forEach(x => { const b = document.createElement("button"); b.type = "button"; b.textContent = x; b.className = x === G.src ? "on" : ""; b.onclick = () => { G.src = x; [...g$("g-src").children].forEach(c => c.className = c === b ? "on" : ""); }; g$("g-src").appendChild(b); });
  g$("g-price").addEventListener("input", e => fmtAmountInput(e.target));
  g$("g-send").onclick = send;
  g$("g-cv").oninput = () => { G.conv = Number(g$("g-cv").value) || 60; renderAna(); };
  g$("g-per").onclick = e => { const b = e.target.closest("button"); if (!b) return; G.days = Number(b.dataset.d); [...g$("g-per").children].forEach(c => c.classList.toggle("on", c === b)); load(); };
  g$("g-sec").onclick = e => { const b = e.target.closest("button"); if (!b) return; G.sec = b.dataset.s; renderAna(); };
  g$("g-flt").onclick = e => { const b = e.target.closest("button"); if (!b) return; G.flt = b.dataset.f; [...g$("g-flt").children].forEach(c => c.classList.toggle("on", c === b)); renderAna(); };
}
function setKind(k){ G.kind = k; g$("g-k-out").className = k === "out" ? "on" : ""; g$("g-k-new").className = k === "new" ? "on" : ""; g$("g-srcw").classList.toggle("hide", k !== "new"); }
function tab(t){
  const m = cur(); if (t === "ana" && !canAna(m)) t = "add";
  G.tab = t;
  [...g$("g-seg").children].forEach(b => b.classList.toggle("on", b.dataset.t === t));
  g$("g-add").classList.toggle("hide", t !== "add"); g$("g-ana").classList.toggle("hide", t !== "ana");
  if (t === "ana") renderAna();
}
function prep(){
  const m = cur(); if (!m) return;
  const os = orgs(), w = g$("g-orgsel");
  if (os.length > 1) {
    w.innerHTML = '<label>سازمان</label><select id="g-org">' + os.map(o => '<option value="' + esc(o.membership_id) + '"' + (o.membership_id === m.membership_id ? " selected" : "") + '>' + esc(o.organization_name || "سازمان") + '</option>').join("") + '</select>';
    g$("g-org").onchange = () => { store(() => localStorage.setItem("gap_org_" + USER.id, g$("g-org").value)); prep(); load(); };
  } else w.innerHTML = "";
  g$("g-seg").querySelector('[data-t="ana"]').classList.toggle("hide", !canAna(m));
  if (!canAna(m) && G.tab === "ana") tab("add");
  g$("g-u").textContent = "(" + unitName(UNIT) + ")";
  const br = MY_BR[m.membership_id] || [];
  g$("g-branch").innerHTML = br.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join("");
  g$("g-brw").classList.toggle("hide", br.length < 2);
}
window.gapOpen = function(){
  if (!g$("p-gap")) return;
  build(); prep();
  ["home", "add", "list", "org"].forEach(x => { g$("p-" + x).classList.add("hide"); g$("n-" + x).classList.remove("on"); });
  g$("p-gap").classList.remove("hide"); say(""); window.scrollTo({ top: 0 });
  tab(G.tab); renderMine(); load();
};
/* ---- ثبت ---- */
async function send(){
  const m = cur(); if (!m) return say("سازمانی پیدا نشد.");
  const name = g$("g-name").value.trim();
  if (!name) return say("نام کالا یا توضیح را بنویس.");
  const q = Math.round(num(g$("g-qty").value) || 0);
  if (!(q >= 1 && q <= 1000)) return say("تعداد درست نیست.");
  const pv = g$("g-price").value.trim(), pr = pv === "" ? null : num(pv);
  if (pr !== null && !(pr >= 0)) return say("قیمت درست نیست.");
  const br = MY_BR[m.membership_id] || [], bid = br.length ? (g$("g-branch").value || br[0].id) : null;
  const ph = p2e(g$("g-ph").value);
  const row = { id: crypto.randomUUID(), organization_id: m.organization_id, membership_id: m.membership_id, branch_id: bid, kind: G.kind,
    item_name: name.slice(0, 120), variant: g$("g-var").value.trim().slice(0, 120) || null, source: G.kind === "new" ? G.src : null,
    expected_price_minor: pr === null ? null : toMinor(pr), qty: q, customer_phone: ph || null };
  const qq = qGet(); qq.push(row); qSet(qq);
  G.mine.unshift({ ...row, status: "new", created_at: new Date().toISOString(), _local: true });
  ["g-name", "g-var", "g-price", "g-ph"].forEach(i => g$(i).value = ""); g$("g-qty").value = "1";
  if (navigator.vibrate) navigator.vibrate(10);
  say(navigator.onLine ? "✅ ثبت شد." : "📴 آفلاین ذخیره شد و با اتصال اینترنت خودکار ارسال می‌شود.", "ok");
  renderMine(); g$("g-name").focus();
  await flush(); load();
}
function renderMine(){
  const b = g$("g-mine"); if (!b) return;
  const a = G.mine.slice(0, 6);
  if (!a.length) { b.innerHTML = ""; return; }
  b.innerHTML = '<div class="gp-h">ثبت‌های اخیر من</div>' + a.map(r =>
    '<div class="gp-mrow"><span>' + esc(r.item_name) + (r.variant ? ' · ' + esc(r.variant) : '') + '</span><small>' + (r.kind === "new" ? "نداریم" : "موجود نبود") + ' · ' + fa(r.qty) + ' نفر' + (r._local && qGet().some(x => x.id === r.id) ? ' · در صف ارسال' : '') + '</small></div>').join("");
}
/* ---- خواندن ---- */
async function load(){
  const m = cur(); if (!m || !sb || G.busy) return; G.busy = true;
  try {
    const cols = "id,branch_id,membership_id,kind,item_name,variant,source,expected_price_minor,qty,customer_phone,status,created_at";
    const mq = sb.from("demand_entries").select(cols).eq("membership_id", m.membership_id).order("created_at", { ascending: false }).limit(8);
    let aq = null;
    if (canAna(m)) {
      aq = sb.from("demand_entries").select(cols).eq("organization_id", m.organization_id).order("created_at", { ascending: false }).limit(1000);
      if (G.days) aq = aq.gte("created_at", new Date(Date.now() - G.days * 864e5).toISOString());
    }
    const [a, b, c] = await Promise.all([mq, aq || Promise.resolve({ data: null }), canAna(m) ? sb.from("branches").select("id,name").eq("organization_id", m.organization_id) : Promise.resolve({ data: null })]);
    if (c && !c.error && c.data) { G.secs = {}; c.data.forEach(x => { G.secs[x.id] = x.name; }); }
    if (!a.error && a.data) { const keep = G.mine.filter(r => r._local && qGet().some(x => x.id === r.id)); G.mine = [...keep, ...a.data.filter(r => !keep.some(k => k.id === r.id))]; }
    if (b && !b.error && b.data) G.rows = b.data;
    renderMine(); if (G.tab === "ana") renderAna();
  } catch (e) {} finally { G.busy = false; }
}
/* ---- تحلیل ---- */
function groups(){
  const map = new Map();
  G.rows.filter(r => (G.flt === "all" || r.kind === G.flt) && (G.sec === "all" || (r.branch_id || "none") === G.sec)).forEach(r => {
    const k = r.kind + "|" + norm(r.item_name);
    let g = map.get(k);
    if (!g) { g = { k, kind: r.kind, name: r.item_name, qty: 0, val: 0, noPrice: 0, vars: {}, srcs: {}, secs: {}, phones: new Set(), rows: [] }; map.set(k, g); }
    g.rows.push(r); g.qty += r.qty;
    { const sk = r.branch_id || "none"; g.secs[sk] = (g.secs[sk] || 0) + r.qty; }
    if (r.expected_price_minor != null) g.val += r.qty * Number(r.expected_price_minor); else g.noPrice += r.qty;
    if (r.variant) { const v = norm(r.variant); (g.vars[v] = g.vars[v] || { t: r.variant, c: 0 }).c += r.qty; }
    if (r.source) g.srcs[r.source] = (g.srcs[r.source] || 0) + r.qty;
    if (r.customer_phone) g.phones.add(r.customer_phone);
  });
  return [...map.values()].sort((a, b) => b.val - a.val || b.qty - a.qty);
}
function gst(g){
  const s = g.rows.map(r => r.status);
  return s.includes("new") ? "new" : s.includes("review") ? "review" : s.includes("ordered") ? "ordered" : "rejected";
}
function secName(id){
  if (id === "none") return "بدون بخش";
  if (G.secs[id]) return G.secs[id];
  for (const k in (MY_BR || {})) { const h = (MY_BR[k] || []).find(b => b.id === id); if (h) return h.name; }
  return "بخش";
}
function renderSecs(){
  const w = g$("g-sec"); if (!w) return;
  const ids = [...new Set(G.rows.map(r => r.branch_id || "none"))];
  if (ids.length < 2 && G.sec === "all") { w.classList.add("hide"); return; }
  w.classList.remove("hide");
  w.innerHTML = [["all", "همه بخش‌ها"], ...ids.map(i => [i, secName(i)])].map(x => '<button type="button" data-s="' + esc(x[0]) + '" class="' + (G.sec === x[0] ? "on" : "") + '">' + esc(x[1]) + '</button>').join("");
}
function renderAna(){
  const box = g$("g-list"); if (!box) return;
  renderSecs();
  const m = cur(), k = G.conv / 100; g$("g-cv-o").textContent = fa(G.conv);
  const gs = groups(), tq = gs.reduce((s, g) => s + g.qty, 0), tv = gs.reduce((s, g) => s + g.val, 0) * k;
  g$("g-kpi").innerHTML = '<div><b>' + fa(tq) + '</b><span>تقاضا</span></div><div><b>' + fa(gs.length) + '</b><span>کالای مختلف</span></div><div class="w"><b>' + money(tv) + '</b><span>فروش ازدست‌رفته (تخمین)</span></div>';
  if (!gs.length) { box.innerHTML = '<div class="gp-card gp-empty">در این بازه تقاضایی ثبت نشده.</div>'; return; }
  const mx = Math.max(...gs.map(g => g.val || g.qty)) || 1;
  box.innerHTML = gs.map((g, i) => {
    const o = g.kind === "out", st = gst(g), vs = Object.values(g.vars).sort((a, b) => b.c - a.c), ss = Object.entries(g.srcs).sort((a, b) => b[1] - a[1]);
    const sc = Object.entries(g.secs).sort((a, b) => b[1] - a[1]);
    const info = [sc.length ? "بخش: " + sc.map(x => esc(secName(x[0])) + (sc.length > 1 ? " " + fa(x[1]) : "")).join("، ") : "", vs[0] ? "بیشترین: " + esc(vs[0].t) + " (" + fa(vs[0].c) + ")" : "", ss[0] ? "ایده: " + esc(ss[0][0]) : "", g.noPrice ? fa(g.noPrice) + " مورد بدون قیمت" : ""].filter(Boolean).join(" · ");
    const ph = [...g.phones];
    return '<div class="gp-card' + (st === "rejected" ? " dim" : "") + '"><div class="gp-top"><b>' + esc(g.name) + '</b><span class="gp-b ' + (o ? "o" : "n") + '">' + (o ? "موجود نبود" : "نداریم") + '</span></div>' +
      '<div class="gp-bar"><i class="' + (o ? "o" : "n") + '" style="width:' + Math.max(4, Math.round((g.val || g.qty) / mx * 100)) + '%"></i></div>' +
      '<div class="gp-meta"><span>' + fa(g.qty) + ' نفر</span><span>' + (g.val ? "حدود " + money(g.val * k) : "قیمت ثبت نشده") + '</span></div>' +
      (info ? '<div class="gp-info">' + info + '</div>' : '') +
      (ph.length ? '<details class="gp-ph"><summary>مشتری‌های منتظر (' + fa(ph.length) + ')</summary>' + ph.map(p => '<a href="tel:' + esc(p) + '" dir="ltr">' + esc(p) + '</a>').join("") + '</details>' : '') +
      '<button type="button" class="gp-st ' + st + '" data-i="' + i + '"' + (canSet(m) ? '' : ' disabled') + '>وضعیت: ' + STF[st] + '</button></div>';
  }).join("");
  box.querySelectorAll(".gp-st").forEach(b => b.onclick = () => cycle(gs[Number(b.dataset.i)]));
}
async function cycle(g){
  const m = cur(); if (!canSet(m) || !g || G.busy) return;
  const nx = ST[(ST.indexOf(gst(g)) + 1) % ST.length], ids = g.rows.map(r => r.id);
  G.busy = true;
  try {
    const r = await sb.rpc("set_demand_status_many", { p_ids: ids, p_status: nx });
    if (r.error) return say("تغییر وضعیت انجام نشد: " + r.error.message);
    g.rows.forEach(x => x.status = nx);
  } catch (e) { say("تغییر وضعیت انجام نشد. اینترنت را بررسی کن."); } finally { G.busy = false; }
  renderAna();
}
/* ---- راه‌اندازی ---- */
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("#gap-link")) window.gapOpen(); });
let n = 0; const iv = setInterval(() => { try { check(); } catch (e) {} if (++n > 200 || G.sup === false) clearInterval(iv); }, 3000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { try { check(); flush(); } catch (e) {} } });
})();
