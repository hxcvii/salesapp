
/* ===== جفت ۳: خانه‌ی نقش‌محور مدیر (۹) + تأیید یک‌لمسی (۱۰) =====
   بدون SQL جدید؛ فقط RPCهای موجود: list_returns/review_return، commission_payments/confirm_commission_receipt،
   commission_bonuses/pay_bonus/cancel_bonus، review_organization_membership، org_live_dashboard.
   نقش‌های تصمیم‌گیر: مدیر سازمان، مدیر بخش، سرپرست، حسابدار. مشاور فروش خانه‌اش عوض نمی‌شود. */
(function(){
"use strict";
if (window.__p3) return; window.__p3 = 1;
const fa = v => Number(v || 0).toLocaleString("fa-IR");
const R = v => fa(Math.round(Number(v) || 0)) + " ریال";
const E = s => esc(s);
const dg = v => String(v == null ? "" : v).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g, ".").replace(/[,٬،\s]/g, "");
const MGR = ["organization_admin", "branch_manager", "area_manager"], DEC = MGR.concat("accountant");
const PR = { ret: 1, bn: 2, cp: 3, mem: 4, stale: 5 };
const st = { items: [], live: [], ready: false, T: 0, busy: false, sig: "", msig: null, uid: null, fail: 0 };
const ready = () => typeof sb !== "undefined" && sb && typeof USER !== "undefined" && USER;
const approved = () => ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []).filter(m => m.status === "approved");
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };

/* ---------- دریافت داده ---------- */
async function gather(){
  if (st.busy || !ready()) return; st.busy = true;
  let fail = 0;
  const safe = async f => { try { return await f(); } catch (e) { fail++; return null; } };
  try {
    const ms = approved(), items = [], live = [], d3 = new Date(Date.now() - 3 * 864e5).toISOString();
    await Promise.all(ms.map(async m => {
      const O = m.organization_id, nm = m.organization_name || "سازمان", r = m.role, adm = r === "organization_admin", mgr = MGR.includes(r), acct = r === "accountant", t = [];
      if (mgr) t.push(safe(async () => { (await rpc("list_returns", { p_organization_id: O }) || []).filter(x => x.status === "requested").forEach(x => items.push({ k: "ret", o: O, org: nm, id: x.return_id, title: "مرجوعی · " + (x.sale_description || "فروش"), amt: R(x.refund_minor), meta: [x.seller_name, x.branch_name, x.reason].filter(Boolean).join(" · ") })); }));
      t.push(safe(async () => {
        const { data, error } = await sb.from("commission_payments").select("id,amount_minor,currency_code,payment_status,payment_date,recipient_membership_id")
          .eq("workspace_type", "organization").eq("organization_id", O).eq("recipient_membership_id", m.membership_id).order("created_at", { ascending: false }).limit(20);
        if (error) throw error;
        (data || []).filter(x => x.payment_status !== "paid").forEach(x => items.push({ k: "cp", o: O, org: nm, id: x.id, title: "پرداخت پورسانت برای شما", amt: money(x.amount_minor, x.currency_code), meta: x.payment_date ? fdate(x.payment_date) : "" }));
      }));
      if (adm || acct) t.push(safe(async () => {
        const { data, error } = await fetchBonuses(O); if (error) throw error;
        const w = (data || []).filter(b => b.status === "awaiting_accountant"); if (!w.length) return;
        let ctx = { sellers: [] }; try { ctx = await loadBonusCtx(O, adm); } catch (e) {}
        w.forEach(b => { const s = (ctx.sellers || []).find(x => x.membership_id === b.recipient_membership_id); items.push({ k: "bn", o: O, org: nm, id: b.id, pay: acct, title: "پاداش · " + (s ? s.full_name : "مشاور فروش"), amt: "", meta: fdate(b.period_start) + " تا " + fdate(b.period_end) + (b.notes ? " · " + b.notes : "") + (acct ? "" : " · منتظر پرداخت حسابدار") }); });
      }));
      if (adm) t.push(safe(async () => { (await rpc("list_organization_members", { p_organization_id: O }) || []).filter(x => x.status === "pending" && x.role !== "organization_admin").forEach(x => items.push({ k: "mem", o: O, org: nm, id: x.membership_id, title: "درخواست عضویت · " + (x.full_name || x.name || "کاربر جدید"), amt: "", meta: ROLE_FA[x.role] || "" })); }));
      if (adm || acct) t.push(safe(async () => {
        const { data, error } = await sb.from("commission_payments").select("id,amount_minor,currency_code").eq("workspace_type", "organization").eq("organization_id", O).neq("payment_status", "paid").lt("created_at", d3).limit(50);
        if (error) throw error; if (data && data.length) items.push({ k: "stale", o: O, org: nm, id: "stale", title: fa(data.length) + " پرداخت بیش از ۳ روز تأییدنشده", amt: "", meta: "گیرنده‌ها هنوز «دریافت شد» را نزده‌اند؛ یادآوری کنید." });
      }));
      if (mgr) t.push(safe(async () => { const d = await rpc("org_live_dashboard", { p_org: O }); live.push({ o: O, org: nm, t: +d.t_total || 0, ys: +d.y_sofar || 0, n: +d.t_count || 0 }); }));
      await Promise.all(t);
    }));
    items.sort((a, b) => (PR[a.k] || 9) - (PR[b.k] || 9));
    st.items = items; st.live = live.sort((a, b) => a.org.localeCompare(b.org)); st.ready = true; st.fail = fail; st.T = Date.now();
  } catch (e) { st.fail++; }
  st.busy = false; st.sig = ""; render();
}

/* ---------- ساخت HTML ---------- */
const btn = (c, tx, k, x, d) => '<button type="button" class="p3-' + c + '" data-p3="' + k + '" data-id="' + E(x.id) + '" data-org="' + E(x.o) + '"' + (d ? ' data-d="' + d + '"' : "") + '>' + tx + '</button>';
function card(x, multi){
  let a = "";
  if (x.k === "ret") a = btn("ok", "تأیید", "ret", x, "approve") + btn("no", "رد", "ret", x, "reject");
  else if (x.k === "cp") a = btn("ok", "دریافت شد ✓", "cp", x);
  else if (x.k === "mem") a = btn("ok", "تأیید", "mem", x, "approve") + btn("no", "رد", "mem", x, "reject");
  else if (x.k === "bn") a = (x.pay ? '<input class="ltr" inputmode="decimal" autocomplete="off" placeholder="درصد پاداش" aria-label="درصد پاداش">' + btn("ok", "پرداخت", "bnpay", x) : "") + btn("no", "لغو", "bncancel", x);
  return '<div class="p3-i" data-key="' + E(x.k + ":" + x.id) + '">' + (multi ? '<small class="o">' + E(x.org) + '</small>' : "") +
    '<div class="t"><b>' + E(x.title) + '</b>' + (x.amt ? '<span>' + E(x.amt) + '</span>' : "") + '</div>' + (x.meta ? '<div class="m">' + E(x.meta) + '</div>' : "") + (a ? '<div class="p3-a">' + a + '</div>' : "") + '</div>';
}
function decHtml(){
  if (!st.ready) return '<div class="p3-empty">در حال دریافت…</div>';
  const multi = new Set(st.items.map(x => x.o)).size > 1 || approved().length > 1;
  if (st.items.length) return st.items.map(x => card(x, multi)).join("") + (st.fail ? '<div class="p3-empty">بعضی موارد دریافت نشد.</div>' : "");
  return st.fail ? '<div class="p3-empty">دریافت کامل نشد؛ اینترنت را چک کن.<br><button type="button" class="mini p3-retry" data-p3="retry">دوباره</button></div>' : '<div class="p3-ok-msg">همه‌چیز مرتب است؛ موردی منتظر تصمیم شما نیست. ✅</div>';
}
function todayHtml(){
  if (!st.live.length) return "";
  const hr = new Date().getHours();
  return '<div class="glass p3-card"><div class="p3-hd"><b>امروز چه شد</b><button type="button" class="mini" data-p3="go">جزئیات زنده</button></div>' + st.live.map(x => {
    const p = x.ys > 0 ? Math.round((x.t - x.ys) * 100 / x.ys) : null;
    return '<div class="p3-live">' + (st.live.length > 1 ? '<small>' + E(x.org) + '</small>' : "") + '<small data-a89-man="' + E(x.o) + '" style="display:' + (window.ACC89 && ACC89.has(x.o) ? "block" : "none") + '">ثبت دستی فروشنده‌ها در اپ</small>' + '<b>' + R(x.t) + '</b><div class="p3-row"><span>' + fa(x.n) + ' فروش</span>' +
      (p == null ? "" : '<span class="p3-chip ' + (p >= 0 ? "up" : "dn") + '">' + (p >= 0 ? "▲ " : "▼ ") + fa(Math.abs(p)) + '٪ نسبت به دیروز تا همین ساعت</span>') + '</div>' +
      (x.ys > 0 && hr >= 12 && x.t < x.ys * 0.7 ? '<div class="p3-warn">⚠️ فروش امروز تا همین ساعت ' + fa(100 - Math.round(x.t * 100 / x.ys)) + '٪ کمتر از دیروز است.</div>' : "") + '</div>';
  }).join("") + '</div>';
}
const count = () => st.items.filter(x => x.k !== "stale").length;

/* ---------- نمایش ---------- */
function typing(){ const a = document.activeElement; return !!(a && a.closest && a.closest(".p3-a") && a.tagName === "INPUT"); }
function render(){
  if (typing()) return;
  const sig = JSON.stringify([st.ready, st.fail, st.items.map(x => x.k + x.id), st.live.map(x => [x.org, Math.round(x.t / 1e3), x.n])]);
  if (sig === st.sig) return; st.sig = sig;
  const h = $("p3-home"); if (h) h.innerHTML = todayHtml() + '<div class="glass p3-card"><div class="p3-hd"><b>نیاز به تصمیم من</b>' + (count() ? '<span class="p3-n">' + fa(count()) + '</span>' : "") + '</div>' + decHtml() + '</div>';
  const n = $("p3-nt"); if (n) n.innerHTML = (st.items.length || !st.ready || st.fail) ? '<div class="p3-hd"><b>نیاز به تصمیم</b>' + (count() ? '<span class="p3-n">' + fa(count()) + '</span>' : "") + '</div>' + decHtml() : "";
  badge();
}
function badge(){
  try {
    const b = $("bell-n"); if (!b || typeof ntGet !== "function") return;
    const rd = ntGet(NT_KEY), un = (NOTIFS || []).filter(x => !rd.includes(x.id) && !/^(ret|pay|bon):/.test(x.id)).length, tot = un + count();
    b.textContent = tot.toLocaleString("fa-IR"); b.classList.toggle("hide", !tot);
  } catch (e) {}
}
/* خبرهای تکراری (مرجوعی، پورسانت، پاداش) از فهرست قدیمی اعلان حذف می‌شود؛ جایش کارت قابل‌تأیید است */
if (typeof window.ntRender === "function") {
  const _nr = window.ntRender;
  window.ntRender = function(){
    const keep = NOTIFS;
    try { if (st.ready && !st.fail) NOTIFS = keep.filter(x => !/^(ret|pay|bon):/.test(x.id)); _nr.apply(this, arguments); } finally { NOTIFS = keep; }
    badge();
  };
}

/* ---------- چیدمان خانه ---------- */
function applyHome(on){
  const ph = $("p-home"); if (!ph) return;
  let top = $("p3-home"), more = $("p3-more");
  if (on) {
    if (!top) { top = document.createElement("div"); top.id = "p3-home"; ph.insertBefore(top, ph.firstChild); }
    if (!more) {
      more = document.createElement("details"); more.id = "p3-more"; more.className = "glass";
      more.innerHTML = '<summary>بیشتر</summary><div class="acc-b" id="p3-more-b"></div>';
      const body = more.querySelector("#p3-more-b");
      Array.from(ph.children).forEach(c => { if (c !== top) body.appendChild(c); });
      ph.appendChild(more);
    }
    st.sig = ""; render();
  } else {
    if (more) { const body = more.querySelector("#p3-more-b"); Array.from(body ? body.children : []).forEach(c => ph.appendChild(c)); more.remove(); }
    if (top) top.remove();
  }
  const nt = $("nt-panel"); if (nt && !$("p3-nt")) { const d = document.createElement("div"); d.id = "p3-nt"; nt.insertBefore(d, $("nt-list")); }
}

/* ---------- تأیید یک‌لمسی ---------- */
const eText = (k, e) => { try { return (k === "ret" ? rtErr : orgErr)(e) || "انجام نشد."; } catch (x) { return "انجام نشد."; } };
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-p3]"); if (!b || b.disabled) return;
  const k = b.dataset.p3, id = b.dataset.id, d = b.dataset.d, row = b.closest(".p3-i");
  if (k === "go") { const n = $("n-org"); if (n) n.click(); return; }
  if (k === "retry") { st.T = 0; gather(); return; }
  if (navigator.onLine === false) return say("اینترنت قطع است؛ وقتی وصل شدی دوباره بزن.");
  let call, ok;
  if (k === "ret") {
    if (d === "reject" && !await UI.confirm("این مرجوعی رد شود؟")) return;
    call = () => rpc("review_return", { p_return_id: id, p_decision: d }); ok = d === "approve" ? "مرجوعی تأیید شد." : "مرجوعی رد شد.";
  } else if (k === "cp") { call = () => rpc("confirm_commission_receipt", { p_payment_id: id }); ok = "دریافت پرداخت تأیید شد."; }
  else if (k === "mem") {
    if (d === "reject" && !await UI.confirm("این درخواست عضویت رد شود؟")) return;
    call = () => rpc("review_organization_membership", { p_membership_id: id, p_decision: d === "approve" ? "approved" : "rejected" }); ok = d === "approve" ? "عضو تأیید شد." : "درخواست رد شد.";
  } else if (k === "bncancel") {
    if (!await UI.confirm("این پاداش لغو شود؟")) return;
    call = () => rpc("cancel_bonus", { p_bonus_id: id }); ok = "پاداش لغو شد.";
  } else if (k === "bnpay") {
    const inp = row && row.querySelector("input"), pct = Number(dg(inp && inp.value));
    if (!(pct > 0 && pct <= 100)) { if (inp) inp.focus(); return say("درصد را بین ۰ تا ۱۰۰ وارد کن."); }
    if (!await UI.confirm("پاداش با درصد " + fa(pct) + " پرداخت شود؟")) return;
    call = () => rpc("pay_bonus", { p_bonus_id: id, p_percent: pct, p_payment_date: todayStr(), p_payment_method: null, p_notes: null });
    ok = "پرداخت ثبت شد؛ بعد از تأیید مشاور «دریافت شد» می‌شود.";
  } else return;
  const all = row ? Array.from(row.querySelectorAll("button")) : [b], old = b.textContent;
  all.forEach(x => { x.disabled = true; }); b.textContent = "…";
  try {
    await call();
    st.items = st.items.filter(x => !(x.k === k.replace(/^bn.+/, "bn") && x.id === id));
    say(ok, "ok"); st.sig = ""; render();
    setTimeout(() => { st.T = 0; gather(); }, 700);
    try { if (typeof loadOrg === "function" && k !== "cp") loadOrg(); } catch (e) {}
  } catch (e) { all.forEach(x => { x.disabled = false; }); b.textContent = old; say(eText(k, e)); }
});

/* ---------- زمان‌بندی و لینک عمیق (#decide از روی نوتیف Push) ---------- */
function deep(){
  if (!/^#decide/.test(location.hash) && !/[?&]decide=1/.test(location.search)) return;
  const h = $("v-home"), bell = $("bell"); if (!h || h.classList.contains("hide") || !bell) return;
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  bell.click();
}
function tick(){
  if (!ready()) { if (st.uid) { st.uid = null; st.msig = null; st.ready = false; st.items = []; st.live = []; applyHome(false); } return; }
  if (st.uid !== USER.id) { st.uid = USER.id; st.msig = null; st.ready = false; st.items = []; st.live = []; st.T = 0; }
  const ms = approved(), sig = ms.map(m => [m.organization_id, m.role, m.membership_id].join(":")).join("|");
  if (sig !== st.msig) { st.msig = sig; applyHome(ms.some(m => DEC.includes(m.role))); st.T = 0; }
  if (ms.length && !document.hidden && Date.now() - st.T > 75000) gather();
  deep();
}
setInterval(tick, 1500); tick();
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - st.T > 20000) st.T = 0; });
window.addEventListener("hashchange", deep);
const ntp = $("nt-panel");
if (ntp) new MutationObserver(() => { if (!ntp.classList.contains("hide")) { if (!$("p3-nt")) applyHome(approved().some(m => DEC.includes(m.role))); if (Date.now() - st.T > 15000) { st.T = 0; gather(); } st.sig = ""; render(); } }).observe(ntp, { attributes: true, attributeFilter: ["class"] });
})();
