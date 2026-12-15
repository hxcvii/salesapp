/* v31: صف آفلاین + ذخیره اتمیک + حذف نرم + خروجی CSV */
/* v33: مرجوعی + فاکتور سازمانی */
let REF = {};
async function loadRefunds(){
  REF = {}; if (!sb || !USER) return;
  const r = await sb.rpc("my_sale_refunds"); if (r.error) return;
  (r.data || []).forEach(x => REF[x.sale_id] = { r: Number(x.refunded_minor), p: Number(x.pending_minor) });
}
const RT_ST = { requested: "در انتظار تأیید", approved: "تأییدشده", rejected: "ردشده", completed: "انجام‌شده" };
function rtErr(e){
  const m = (e && e.message) || "";
  if (/exceeds/i.test(m)) return "مقدار مرجوعی بیشتر از مقدار فروش است.";
  if (/Not authorized/i.test(m)) return "دسترسی لازم را ندارید.";
  if (/No items/i.test(m)) return "هیچ موردی انتخاب نشده است.";
  return m;
}
function allocatedItemRefund(it, requested) {
  const sold = Number(it.sold_quantity || it.qty), line = Number(it.line_total_minor);
  const priorQty = Number(it.prior_quantity || 0), priorRefund = Number(it.prior_refund_minor || 0);
  if (!(sold > 0) || !Number.isFinite(line)) return Math.round(requested * Number(it.unit_refund));
  const cumulative = priorQty + requested;
  const target = Math.abs(cumulative - sold) < 1e-9 ? line : Math.round(line * cumulative / sold);
  return target - priorRefund;
}
async function openReturn(sale){
  if (!sb) return noSb();
  const r = await sb.rpc("return_context", { p_sale_id: sale.id });
  if (r.error) return say("مرجوعی: " + rtErr(r.error));
  const c = r.data, items = c.items || [], hasItems = items.length > 0;
  const ov = document.createElement("div"); ov.className = "ov2";
  const body = hasItems ? items.map((it, i) => '<div class="rt-row"><div><b>' + esc(it.name) + '</b><small>قابل مرجوع: ' + Number(it.remaining).toLocaleString("fa-IR") + ' از ' + Number(it.qty).toLocaleString("fa-IR") + ' · هر واحد ' + fmt(it.unit_refund, "IRR") + ' ریال</small></div><input class="ltr rt-q" type="number" inputmode="decimal" min="0" max="' + Number(it.remaining) + '" step="any" data-i="' + i + '" value="0"></div>').join("")
    : '<div class="rt-row"><div><b>مبلغ مرجوعی (ریال)</b><small>حداکثر ' + fmt(c.remaining_amount, "IRR") + '</small></div><input id="rt-amt" class="ltr" inputmode="decimal"></div>';
  ov.innerHTML = '<div class="sheet"><h2>ثبت مرجوعی</h2><div class="sub">' + esc(c.description) + '</div>' + body +
    '<label>دلیل مرجوعی</label><input id="rt-reason" maxlength="200"><div class="rt-tot">جمع مرجوعی: <b id="rt-tot">۰</b> ریال</div>' +
    '<div class="row2"><button id="rt-ok" class="btn" type="button">ثبت مرجوعی</button><button id="rt-x" class="mini" type="button">انصراف</button></div></div>';
  document.body.appendChild(ov);
  const calc = () => {
    if (!hasItems) return Math.round(num(ov.querySelector("#rt-amt").value) || 0);
    let t = 0; ov.querySelectorAll(".rt-q").forEach(q => { const it = items[+q.dataset.i]; t += allocatedItemRefund(it, Number(q.value) || 0); }); return t;
  };
  ov.addEventListener("input", () => { ov.querySelector("#rt-tot").textContent = fmt(calc(), "IRR"); });
  ov.querySelector("#rt-x").onclick = () => ov.remove();
  ov.addEventListener("click", e => { if (e.target === ov) ov.remove(); });
  ov.querySelector("#rt-ok").onclick = async () => {
    let list = [];
    if (hasItems) {
      for (const q of ov.querySelectorAll(".rt-q")) {
        const it = items[+q.dataset.i], v = Number(q.value) || 0;
        if (v > Number(it.remaining) + 1e-9) return say("مقدار «" + it.name + "» بیشتر از قابل مرجوع است.");
        if (v > 0) list.push({ sale_item_id: it.id, quantity: v, unit_refund_minor: Number(it.unit_refund) });
      }
    } else {
      const a = calc(); if (a > 0) list.push({ sale_item_id: null, quantity: 1, unit_refund_minor: a });
      if (a > Number(c.remaining_amount)) return say("مبلغ بیشتر از مبلغ قابل مرجوع است.");
    }
    if (!list.length) return say("مقدار مرجوعی را وارد کنید.");
    const btn = ov.querySelector("#rt-ok"); btn.disabled = true;
    const res = await sb.rpc("request_return", { p_sale_id: sale.id, p_reason: ov.querySelector("#rt-reason").value, p_items: list });
    if (res.error) { btn.disabled = false; return say("ثبت مرجوعی ناموفق بود: " + rtErr(res.error)); }
    const st = await sb.from("sale_returns").select("status").eq("id", res.data).limit(1);
    ov.remove();
    const s0 = st.data && st.data[0] && st.data[0].status;
    say(s0 === "requested" ? "✅ مرجوعی ثبت شد و برای تأیید مدیر ارسال شد." : "✅ مرجوعی ثبت و اعمال شد.", "ok");
    await loadList(); if (MY_ORGS.length) loadOrg();
  };
}
const OPS = {};
function amtHtml(m){ const t = String(m), ri = / ریال$/.test(t); return esc(ri ? t.replace(/ ریال$/, "") : t) + (ri ? "<em>ریال</em>" : ""); }
function slCard(title, amount, chips, actions){
  return '<div class="sl"><div class="sl-h"><b class="sl-t">' + esc(title) + '</b><b class="sl-a">' + amtHtml(amount) + '</b></div>' +
    '<div class="sl-m">' + chips.filter(c => c && c.t).map(c => '<span' + (c.c ? ' class="' + c.c + '"' : '') + '>' + esc(c.t) + '</span>').join("") + '</div>' +
    (actions ? '<div class="sl-x">' + actions + '</div>' : '') + '</div>';
}
async function loadOps(m){
  const O = m.organization_id, el = $("ops-" + O); if (!el) return;
  const isAdmin = m.role === "organization_admin", canRv = m.role !== "accountant", canEd = isAdmin || m.role === "accountant";   /* v66: ویرایش فروش توسط مدیریت */
  const [sl, rt, og, fx] = await Promise.all([
    sb.rpc("org_sales_list", { p_organization_id: O, p_limit: 40 }),
    sb.rpc("list_returns", { p_organization_id: O }),
    isAdmin ? sb.from("organizations").select("legal_name,economic_code,national_id,phone,address").eq("id", O).limit(1) : Promise.resolve({ data: null }),
    sb.rpc("list_sale_fixes", { p_org: O })   /* v69 */
  ]);
  let html = "";
  const rts = rt.data || [], pend = rts.filter(x => x.status === "requested").length;
  const RT_C = { requested: "wt", approved: "ok", completed: "ok", rejected: "r" };
  const rBody = rt.error ? '<div class="sub">خطا در خواندن مرجوعی‌ها</div>' : rts.length ? rts.map(x =>
    slCard(x.sale_description, money(x.refund_minor, "IRR"), [
      { t: RT_ST[x.status] || x.status, c: RT_C[x.status] || "" }, { t: x.seller_name || "", c: "d" }, { t: x.branch_name || "" }, { t: x.reason || "" }
    ], (x.status === "requested" && canRv) ? '<button type="button" class="mini" data-rvw="' + esc(x.return_id) + '" data-d="approve"' + (/^تعویض/.test(x.reason || "") ? ' data-ex="1"' : "") + '>تأیید</button><button type="button" class="mini" data-rvw="' + esc(x.return_id) + '" data-d="reject">رد</button>' : "")).join("")
    : '<div class="sub">مرجوعی ثبت نشده است.</div>';
  html += acc("rt-" + O, "مرجوعی‌ها", rBody, { count: pend, hot: pend > 0, open: pend > 0 });
  if (!fx.error && typeof v69FixHtml === "function") html += v69FixHtml(O, fx.data || [], canEd);   /* v69: درخواست‌های اصلاح */
  const ss = sl.data || [];
  ss.forEach(x => OPS[x.sale_id] = x);
  const sBody = sl.error ? '<div class="sub">خطا در خواندن فروش‌ها</div>' : ss.length ? ss.map(x =>
    slCard(x.description, money(Number(x.amount_minor) - Number(x.refunded_minor || 0), "IRR"), [
      { t: fdt(x.sold_at), c: "d" }, { t: x.seller_name || "" }, { t: x.branch_name || "" },
      { t: x.payment_method ? (PAY_FA[x.payment_method] || "") : "" }, { t: x.customer_name || "" },
      Number(x.refunded_minor) > 0 ? { t: "مرجوعی " + fmt(x.refunded_minor, "IRR"), c: "r" } : null,
      x.invoice_no ? { t: "فاکتور " + Number(x.invoice_no).toLocaleString("fa-IR"), c: "i" } : null,
      x.edited_at ? { t: "ویرایش‌شده", c: "d" } : null,
      Number(x.invoice_rev) > 0 ? { t: "اصلاحیه " + Number(x.invoice_rev).toLocaleString("fa-IR"), c: "i" } : null,
      (x.edited_at && x.edit_reason) ? { t: "دلیل ویرایش: " + String(x.edit_reason).slice(0, 60), c: "d" } : null
    ], '<button type="button" class="mini" data-inv="' + esc(x.sale_id) + '">فاکتور</button><button type="button" class="mini" data-ret="' + esc(x.sale_id) + '">مرجوعی</button>' + (canEd ? '<button type="button" class="mini" data-mge="' + esc(x.sale_id) + '">' + (x.invoice_no ? "فاکتور اصلاحی" : "ویرایش") + '</button>' : '<button type="button" class="mini" data-fxq="' + esc(x.sale_id) + '">درخواست اصلاح</button>') + (canRv ? '<button type="button" class="mini" data-xch="' + esc(x.sale_id) + '">تعویض</button>' : ""))).join("")
    : '<div class="sub">هنوز فروشی ثبت نشده است.</div>';
  html += acc("ops-" + O, "فروش‌های سازمان و فاکتور", sBody, { count: ss.length });
  if (isAdmin) {
    const p = (og.data && og.data[0]) || {};
    const f = (k, ph) => '<input id="op-' + k + '-' + esc(O) + '" placeholder="' + ph + '" maxlength="120" value="' + esc(p[k] || "") + '">';
    html += acc("prof-" + O, "مشخصات روی فاکتور", '<div class="sub">این اطلاعات بالای فاکتورهای سازمان چاپ می‌شود.</div>' + f("legal_name", "نام حقوقی / نام فروشگاه") + f("economic_code", "کد اقتصادی") + f("national_id", "شناسه ملی / کد ملی") + f("phone", "تلفن") + f("address", "آدرس") + '<button type="button" class="mini" data-prof="' + esc(O) + '" style="margin-top:8px">ذخیره</button>');
  }
  el.innerHTML = html;
}
async function openInvoice(saleId){
  if (!sb) return noSb();
  const r = await sb.rpc("issue_invoice", { p_sale_id: saleId });
  if (r.error) return say("صدور فاکتور ناموفق بود: " + rtErr(r.error));
  const d = r.data, o = d.org || {}, n = v => Number(v || 0).toLocaleString("fa-IR");
  const rows = (d.items && d.items.length) ? d.items.map((it, i) => '<tr><td>' + n(i + 1) + '</td><td>' + esc(it.name) + '</td><td>' + n(it.qty) + '</td><td>' + n(it.unit_price) + '</td><td>' + n(it.discount) + '</td><td>' + n(it.tax) + '</td><td>' + n(it.total) + '</td></tr>').join("")
    : '<tr><td>' + n(1) + '</td><td>' + esc(d.description) + '</td><td>' + n(1) + '</td><td>' + n(d.amount_minor) + '</td><td>' + n(0) + '</td><td>' + n(0) + '</td><td>' + n(d.amount_minor) + '</td></tr>';
  const dt = new Date(d.sold_at).toLocaleDateString("fa-IR-u-ca-persian", { year: "numeric", month: "long", day: "numeric" });
  const ref = Number(d.refunded_minor || 0);
  const ov = document.createElement("div"); ov.id = "inv-ov";
  ov.innerHTML = '<div class="noprint inv-bar"><button id="inv-print" class="btn" type="button">چاپ / ذخیره PDF</button><button id="inv-close" class="mini" type="button">بستن</button></div>' +
    '<div class="inv"><h1>' + (Number(d.revision) > 0 ? "فاکتور اصلاحی" : "فاکتور فروش") + '</h1>' + (Number(d.revision) > 0 ? '<div class="inv-rev">اصلاحیه شماره ' + n(d.revision) + ' از فاکتور شماره ' + n(d.invoice_no) + (d.edited_at ? ' · ' + esc(new Date(d.edited_at).toLocaleDateString("fa-IR-u-ca-persian", { year: "numeric", month: "long", day: "numeric" })) : '') + (d.edit_reason ? '<br>دلیل اصلاح: ' + esc(d.edit_reason) : '') + '<br>شماره‌ی فاکتور تغییر نمی‌کند؛ نسخه‌های قبلی در سابقه‌ی حسابرسی سازمان می‌ماند.</div>' : '') + '<div class="hd"><div><b>' + esc(o.legal_name || o.name) + '</b><br>' + (o.economic_code ? 'کد اقتصادی: ' + esc(o.economic_code) + '<br>' : '') + (o.national_id ? 'شناسه ملی: ' + esc(o.national_id) + '<br>' : '') + (o.phone ? 'تلفن: ' + esc(o.phone) + '<br>' : '') + (o.address ? esc(o.address) : '') + '</div>' +
    '<div>شماره فاکتور: <b>' + n(d.invoice_no) + '</b><br>تاریخ: ' + esc(dt) + (d.branch ? '<br>بخش: ' + esc(d.branch) : '') + (d.seller ? '<br>مشاور فروش: ' + esc(d.seller) : '') + '</div></div>' +
    '<div class="hd"><div>خریدار: <b>' + esc(d.customer_name || "مشتری گذری") + '</b>' + (d.customer_phone ? ' · ' + esc(d.customer_phone) : '') + '</div><div>روش پرداخت: ' + esc(PAY_FA[d.payment_method] || "—") + '</div></div>' +
    '<table><tr><th>#</th><th>شرح</th><th>تعداد</th><th>فی (ریال)</th><th>تخفیف</th><th>مالیات</th><th>جمع (ریال)</th></tr>' + rows + '</table>' +
    '<table class="tot"><tr><td>جمع کل</td><td>' + n(d.amount_minor) + ' ریال</td></tr>' + (ref > 0 ? '<tr><td>مرجوعی</td><td>' + n(ref) + ' ریال</td></tr><tr><td><b>مبلغ نهایی</b></td><td><b>' + n(Number(d.amount_minor) - ref) + ' ریال</b></td></tr>' : '') + '</table>' +
    '<div class="sg"><span>مهر و امضای مشاور فروش</span><span>امضای خریدار</span></div>' +
    '<div class="ft">این سند صورت‌حساب داخلی سازمان است و جایگزین صورت‌حساب الکترونیکی سامانه مودیان مالیاتی نیست.</div></div>';
  document.body.appendChild(ov);
  ov.querySelector("#inv-close").onclick = () => { ov.remove(); loadOrg(); };
  ov.querySelector("#inv-print").onclick = () => window.print();
}
$("org-list").addEventListener("click", async ev => {
  const b = ev.target.closest("[data-ret],[data-inv],[data-rvw],[data-prof]"); if (!b) return;
  if (b.dataset.ret) return openReturn({ id: b.dataset.ret });
  if (b.dataset.inv) return openInvoice(b.dataset.inv);
  if (b.dataset.rvw) {
    if (b.dataset.d === "reject" && !await UI.confirm("این مرجوعی رد شود؟")) return;
    b.disabled = true;
    const r = await sb.rpc("review_return", { p_return_id: b.dataset.rvw, p_decision: b.dataset.d });
    if (r.error) { b.disabled = false; return say("خطا: " + rtErr(r.error)); }
    say(b.dataset.d === "approve" ? (b.dataset.ex ? "تعویض تأیید شد و فروش جدید ثبت شد." : "مرجوعی تأیید شد.") : (b.dataset.ex ? "تعویض رد شد." : "مرجوعی رد شد."), "ok"); return loadOrg();
  }
  if (b.dataset.prof) {
    const O = b.dataset.prof, g = k => ($("op-" + k + "-" + O).value || "");
    const r = await sb.rpc("update_org_profile", { p_org: O, p_profile: { legal_name: g("legal_name"), economic_code: g("economic_code"), national_id: g("national_id"), phone: g("phone"), address: g("address") } });
    say(r.error ? "ذخیره ناموفق بود: " + rtErr(r.error) : "✅ مشخصات فاکتور ذخیره شد.", r.error ? undefined : "ok");
  }
});
/* v32: روش پرداخت + مشتری */
const PAY_FA = { cash: "نقد", pos: "کارت‌خوان", card_transfer: "کارت به کارت", transfer: "حواله/شبا", online: "درگاه اینترنتی", cheque: "چک", credit: "نسیه", snapppay: "اسنپ‌پی", digipay: "دیجی‌پی", tara: "تارا", greenpay: "گرین‌پی", torobpay: "ترب‌پی", azki: "ازکی", other: "سایر" };
let CUSTS = [], CUST_MAP = {};
function digitsEn(v){ return String(v || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^\d+]/g, ""); }
async function loadCustomers(){
  if (!sb || !USER) return;
  const r = await sb.from("customers").select("id,name,phone,workspace_type,seller_user_id,seller_workspace_id,organization_id,membership_id").order("name").limit(1000);
  if (r.error) return;
  CUSTS = r.data || []; CUST_MAP = {}; CUSTS.forEach(c => CUST_MAP[c.id] = c);
  const dl = $("cust-dl"); if (!dl) return; dl.innerHTML = ""; const seen = new Set();
  CUSTS.forEach(c => { if (seen.has(c.name)) return; seen.add(c.name); const o = document.createElement("option"); o.value = c.name; if (c.phone) o.label = c.phone; dl.appendChild(o); });
}
function resolveCustomer(orgM){
  const name = ($("s-cust").value || "").trim(); if (!name) return null;
  const phone = digitsEn($("s-cph").value) || null;
  const mine = c => orgM ? (c.workspace_type === "organization" && c.membership_id === orgM.membership_id) : c.workspace_type === "personal";
  const hit = CUSTS.find(c => mine(c) && c.name === name && (!phone || !c.phone || c.phone === phone));
  if (hit) { if (phone && hit.phone !== phone) { hit.phone = phone; return { id: hit.id, obj: { ...hit } }; } return { id: hit.id, obj: null }; }
  const id = crypto.randomUUID();
  const obj = orgM ? { id, workspace_type: "organization", organization_id: orgM.organization_id, membership_id: orgM.membership_id, name, phone }
                   : { id, workspace_type: "personal", seller_user_id: USER.id, seller_workspace_id: WS.id, name, phone };
  CUSTS.push(obj); CUST_MAP[id] = obj; return { id, obj };
}
const SQ = "sale_queue_v1";
function qGet(){ return store(() => JSON.parse(localStorage.getItem(SQ) || "[]")) || []; }
function qSet(a){ store(() => localStorage.setItem(SQ, JSON.stringify(a))); try { qPill(); } catch (e) {} }
function isNet(e){ return !!e && /fetch|network|load failed|timeout/i.test(e.message || String(e)); }
/* v59: ویرایشِ فروشی که هنوز ارسال نشده، ردیف اصلی را کامل نگه می‌دارد (قبلاً فیلدهای سازمان/فروشنده گم می‌شد و فروش رد می‌شد) */
function qAdd(row, items, cust){
  const all = qGet(), old = all.find(x => x.row.id === row.id);
  const q = all.filter(x => x.row.id !== row.id);
  q.push({ t: Date.now(), u: (old && old.u) || (USER && USER.id), row: old ? { ...old.row, ...row } : row, items, cust: cust || (old && old.cust) || null, tries: 0 });
  qSet(q); return { queued: true };
}
/* v59: فروش ردشده‌ی واقعی (خطای دیتابیس) هرگز بی‌صدا پاک نمی‌شود؛ در «ردشده‌ها» می‌ماند تا کاربر ببیند */
const SRJ = "sale_rejected_v1";
function rjGet(){ return store(() => JSON.parse(localStorage.getItem(SRJ) || "[]")) || []; }
function rjSet(a){ store(() => localStorage.setItem(SRJ, JSON.stringify(a.slice(-50)))); try { rjPill(); } catch (e) {} }
function isAuthErr(e){ const m = (e && (e.message || "")) + " " + ((e && e.code) || ""); return /jwt|token|expired|authentication required|not authenticated|401|PGRST30/i.test(m); }
/* فقط خطای قطعیِ دیتابیس/قانون (کلاس ۲۲، ۲۳، ۴۲، P0) دائمی است؛ شبکه، ۵xx، احراز هویت و ناشناخته دوباره امتحان می‌شود */
const TRY59 = {};
function isPermanent(e, id){
  if (!e || isNet(e) || isAuthErr(e)) return false;
  if (/^(22|23|42|P0)/.test(String(e.code || ""))) return true;
  /* خطای ناشناخته (نه شبکه): بعد از ۸ بار تلاش دیگر صف را گیر نمی‌اندازد و به «ردشده‌ها» می‌رود */
  return !!id && (TRY59[id] = (TRY59[id] || 0) + 1) >= 8;
}
function rjPill(){
  const n = rjGet().filter(x => !USER || x.u === USER.id).length; let e = $("rj-pill");
  if (!n) { if (e) e.remove(); return; }
  if (!e) { e = document.createElement("button"); e.id = "rj-pill"; e.type = "button"; e.onclick = rjShow; document.body.appendChild(e); }
  e.textContent = "⚠️ " + n.toLocaleString("fa-IR") + " فروش ردشده؛ بررسی کن";
}
async function rjShow(){
  const list = rjGet().filter(x => !USER || x.u === USER.id);
  if (!list.length) return rjPill();
  const lines = list.map(x => "• " + (x.row.description || "—") + " — " + fmt(x.row.amount_minor || 0, "IRR") + " ریال\n   علت: " + (x.err || "نامشخص")).join("\n");
  const r = await UI.choose("فروش‌های ردشده", lines + "\n\nاین فروش‌ها به سرور نرسیدند. می‌توانی متن‌شان را کپی کنی و به مدیر بدهی.", [{ k: "copy", t: "کپی اطلاعات" }, { k: "del", t: "حذف از فهرست", d: 1 }, { k: "x", t: "بستن", g: 1 }]);
  if (r === "copy") { try { await navigator.clipboard.writeText(JSON.stringify(list.map(x => ({ ...x.row, items: x.items, error: x.err })), null, 1)); say("کپی شد.", "ok"); } catch (e) { say("کپی نشد."); } }
  else if (r === "del") { rjSet(rjGet().filter(x => USER && x.u !== USER.id)); say("از فهرست پاک شد.", "ok"); }
}
/* v84: اگر فروش قبلاً به سرور رسیده (جواب اولین ارسال گم شده)، ارسال دوباره خطا می‌دهد ولی فروش سالم است؛ ردش نکن */
async function onServer(id){
  try { const r = await withTO(sb.from("sales").select("id").eq("id", id).maybeSingle(), 15000); return !!(r && r.data && r.data.id); } catch (e) { return false; }
}
let RJCLEAN = false;
async function rjClean(){
  if (RJCLEAN || !USER) return; RJCLEAN = true;
  const all = rjGet(), mine = all.filter(x => x.u === USER.id); if (!mine.length) return;
  const gone = new Set();
  for (const x of mine) { if (x.row && x.row.id && await onServer(x.row.id)) gone.add(x.row.id); }
  if (gone.size) rjSet(rjGet().filter(x => !(x.u === USER.id && x.row && gone.has(x.row.id))));
}
async function saveSaleRemote(row, items, cust){
  if (!navigator.onLine) return qAdd(row, items, cust);
  try {
    const r = await sb.rpc("save_sale", { p_sale: row, p_items: items, p_customer: cust || null });
    if (r.error && isNet(r.error)) return qAdd(row, items, cust);
    return r;
  } catch (e) { return qAdd(row, items, cust); }
}
const HOLD = {};
let FLUSHING = false, FLUSH_T = null;
const withTO = (p, ms) => Promise.race([Promise.resolve(p), new Promise((_, rj) => setTimeout(() => rj(new Error("timeout")), ms))]);
function qPill(){
  let n = 0; try { n = qGet().filter(x => (!USER || x.u === USER.id) && !(HOLD[x.row.id] > Date.now())).length; } catch (e) {}
  let e = $("q-pill");
  if (!n) { if (e) e.remove(); return; }
  if (!e) {
    e = document.createElement("div"); e.id = "q-pill";
    e.style.cssText = "position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);left:50%;transform:translateX(-50%);z-index:9999;background:#1f3a8a;color:#fff;font:600 12px/1 IRANSansX,sans-serif;padding:8px 14px;border-radius:99px;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer";
    e.onclick = () => { flushQueue(); };
    document.body.appendChild(e);
  }
  e.textContent = "⏳ " + n.toLocaleString("fa-IR") + " فروش در انتظار ارسال (لمس کن)";
}
async function flushQueue(){
  if (FLUSHING || !sb || !USER || !navigator.onLine) return;
  FLUSHING = true; rjClean();
  let sent = 0, dropped = 0, netFail = false;
  try {
    const done = new Map();
    for (const x of qGet()) {
      if (x.u !== USER.id || HOLD[x.row.id] > Date.now()) continue;
      try {
        const r = await withTO(sb.rpc("save_sale", { p_sale: x.row, p_items: x.items, p_customer: x.cust || null }), 20000);
        if (r.error && !isPermanent(r.error, x.row.id)) { netFail = true; if (isAuthErr(r.error)) say("نشست ورود منقضی شده؛ دوباره وارد شو. فروش‌هایت روی گوشی محفوظ است."); break; }
        done.set(x.row.id, x.t);
        if (r.error && await onServer(x.row.id)) { sent++; continue; }
        if (r.error) { dropped++; rjSet(rjGet().concat([{ ...x, err: r.error.message }])); say("یک فروش رد شد و در «ردشده‌ها» نگه داشته شد: " + r.error.message); } else sent++;
      } catch (e) { netFail = true; break; }
    }
    /* فقط همان نسخه‌ای که فرستاده شد حذف می‌شود؛ فروش‌های تازه‌ثبت‌شده در حین ارسال می‌مانند */
    if (done.size) qSet(qGet().filter(x => !(done.has(x.row.id) && done.get(x.row.id) === x.t)));
    if (sent || dropped) { await loadList(); if (sent && !dropped) say("✅ " + sent + " فروش به سرور ارسال شد.", "ok"); }
  } finally { FLUSHING = false; }
  clearTimeout(FLUSH_T);
  const left = qGet().some(x => USER && x.u === USER.id);
  if (left) FLUSH_T = setTimeout(flushQueue, netFail ? 30000 : (qGet().some(x => HOLD[x.row.id] > Date.now()) ? 1500 : 300));
}
window.addEventListener("online", flushQueue);
document.addEventListener("visibilitychange", () => { if (!document.hidden) flushQueue(); });
try { qPill(); } catch (e) {}
function exportCsv(){
  const rows = (filteredSales() || []).map(s => [new Date(s.sold_at).toLocaleDateString("fa-IR-u-nu-latn"), PAY_FA[s.payment_method] || "", (CUST_MAP[s.customer_id] || {}).name || "", (CUST_MAP[s.customer_id] || {}).phone || "", '"' + String(s.description || "").replace(/"/g, '""') + '"', s.amount_minor]);
  const csv = "\ufeffتاریخ,روش پرداخت,مشتری,موبایل,توضیحات,مبلغ (ریال)\n" + rows.map(r => r.join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = "sales-" + todayStr() + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function delSale(s){
  if (!sb || !await UI.confirm("این فروش ابطال شود؟\n" + s.description)) return;
  const rk = await UI.choose("دلیل ابطال", "", [{ k: "مبلغ اشتباه ثبت شد", t: "مبلغ اشتباه" }, { k: "کالا یا توضیح اشتباه ثبت شد", t: "کالا/توضیح اشتباه" }, { k: "انصراف مشتری", t: "انصراف مشتری" }, { k: "other", t: "دلیل دیگر…" }, { k: "none", t: "بدون دلیل", g: 1 }]);
  if (rk === null) return;
  const reason = rk === "none" ? "" : rk === "other" ? ((await UI.prompt("دلیل ابطال را بنویس:", "")) || "") : rk;
  const old = s._org && s.created_at && (Date.now() - new Date(s.created_at).getTime()) > 10 * 60 * 1000;
  if (old && reason.trim().length < 3) return say("برای حذف این فروش باید دلیل بنویسی.");
  const r = s._org ? await sb.rpc("sale_delete_own", { p_id: s.id, p_reason: reason }) : await sb.rpc("delete_sale", { p_id: s.id, p_reason: reason });
  if (r.error) {
    const m = String(r.error.message || "");
    if (/Window closed/.test(m)) return say("زمان حذف این فروش تمام شده است. اگر لازم است، از «درخواست اصلاح» یا مرجوعی استفاده کن.");
    if (/Has returns/.test(m)) return say("این فروش مرجوعی دارد و حذف نمی‌شود.");
    if (/Period is closed/.test(m)) return say("ماه این فروش بسته شده است؛ حذفش ممکن نیست.");
    if (/Reason required/.test(m)) return say("برای حذف این فروش باید دلیل بنویسی.");
    if (/Not authorized|Sale not found/.test(m)) return say("این فروش را فقط خودِ ثبت‌کننده می‌تواند حذف کند.");
    return say("ابطال ناموفق بود؛ دوباره امتحان کن.");
  }
  if (!r.data) return say("ابطال انجام نشد؛ دسترسی لازم وجود ندارد.");
  await loadList(); say("فروش ابطال شد (در سوابق باقی می‌ماند).", "ok");
}
function render(){
  const cur = $("h-cur").value;
  const ji = jalaliInfo();
  $("h-month").textContent = ji.name;
  const mine = DATA.filter(s => s.currency_code === cur);
  const month = mine.filter(s => new Date(s.sold_at) >= ji.start);
  const total = month.reduce((a, s) => a + s.amount_minor, 0);
  const tstr = new Date().toDateString();
  const today = mine.filter(s => new Date(s.sold_at).toDateString() === tstr).reduce((a, s) => a + s.amount_minor, 0);
  $("h-total").textContent = fmt(total, cur);
  $("h-unit").textContent = CUR_FA[cur];
  $("t-today").textContent = fmt(today, cur);
  $("t-count").textContent = month.length.toLocaleString("fa-IR");
  $("t-avg").textContent = month.length ? fmt(Math.round(total / month.length), cur) : "۰";

  const tg = getTarget(cur);
  if (tg > 0) {
    const pct = Math.min(100, Math.round(total / tg * 100));
    $("tg-bar").style.width = pct + "%";
    $("tg-txt").textContent = total >= tg
      ? "🎉 به هدف رسیدی!"
      : pct.toLocaleString("fa-IR") + "٪ از هدف رسیده‌ای، " + fmt(tg - total, cur) + " " + CUR_FA[cur] + " مانده است.";
    $("tg-btn").textContent = "هدف و پورسانت";
  } else {
    $("tg-bar").style.width = "0%";
    $("tg-txt").textContent = "هدفی تعیین نشده است.";
    $("tg-btn").textContent = "هدف و پورسانت";
  }
  const rate = getComm();
  $("cm-val").textContent = rate > 0 ? fmt(Math.round(total * rate / 100), cur) + " " + CUR_FA[cur] : "—";
  $("cm-txt").textContent = rate > 0 ? "با نرخ " + rate.toLocaleString("fa-IR") + "٪ از فروش ماه" : "نرخ را از «هدف و پورسانت» وارد کن.";
  const left = Math.max(1, ji.len - ji.day + 1), pc = $("pace");
  if (tg > 0 && total < tg) {
    /* v53: هدف روزانه = باقی‌مانده‌ی هدف ماه (بدون امروز) تقسیم بر روزهای مانده؛ یک عدد و یک نوار */
    const dayGoal = Math.max(1, Math.ceil((tg - (total - today)) / left)), dp = Math.min(100, Math.round(today / dayGoal * 100)), fan = n => Number(n).toLocaleString("fa-IR");
    pc.classList.remove("hide");
    pc.innerHTML = '<div class="dg-row"><span>هدف امروز</span><b>' + fmt(dayGoal, cur) + ' ' + CUR_FA[cur] + '</b></div><div class="dg-bar' + (dp >= 100 ? ' done' : '') + '"><i style="width:' + dp + '%"></i></div>' +
      '<small>' + (dp >= 100 ? "🎉 هدف امروز را زدی!" : fan(dp) + '٪ انجام شد؛ ' + fmt(dayGoal - today, cur) + ' ' + CUR_FA[cur] + ' مانده') + ' · ' + fan(left) + ' روز تا پایان ماه</small>';
  } else pc.classList.add("hide");
  drawChart(month, ji, cur, mine);
  try { renderCompanion(); } catch (e) {}
  try { richBoxes(month, mine, cur, ji); } catch (e) {}
  fillList($("list-recent"), DATA.slice(0, 5), "هنوز فروشی ثبت نشده است.");
  renderListOnly();
}
$("h-cur").onchange = async () => {
  const cur = $("h-cur").value;
  await loadSettings(cur);
  render();
};

$("tg-btn").onclick = () => {
  const cur = $("h-cur").value;
  const tg = getTarget(cur);
  $("tg-in").value = tg ? String(tg / unitF()) : "";
  $("tg-edit").classList.toggle("hide");
  $("cm-in").value = getComm() ? String(getComm()) : "";
  $("tg-in").focus();
};
$("tg-save").onclick = async () => {
  if (!sb || !USER || !WS) return noSb();
  const cur = $("h-cur").value;
  const raw = $("tg-in").value.trim();
  const cr = $("cm-in").value.trim();
  const rate = cr === "" ? 0 : num(cr);
  if (!(rate >= 0 && rate <= 100)) return say("درصد پورسانت باید بین ۰ تا ۱۰۰ باشد.");
  let targetMinor = 0;
  if (raw !== "") {
    const v = num(raw);
    if (!(v > 0)) return say("مبلغ هدف را درست وارد کنید.");
    targetMinor = toMinor(v, cur);
  }
  $("tg-save").disabled = true;
  const prefSave = await sb.from("seller_preferences").upsert(
    { user_id: USER.id, commission_rate: rate, updated_at: new Date().toISOString() },
    { onConflict: "user_id" }
  );
  if (prefSave.error) { $("tg-save").disabled = false; return say("ذخیره پورسانت ناموفق بود: " + prefSave.error.message); }

  const range = currentTargetRange();
  let targetSave;
  if (targetMinor > 0 && TARGET_IDS[cur]) {
    targetSave = await sb.from("sales_targets").update({
      target_amount_minor: targetMinor, target_name: "هدف ماهانه", end_date: range.end, currency_code: cur
    }).eq("id", TARGET_IDS[cur]).select("id").single();
  } else if (targetMinor > 0) {
    targetSave = await sb.from("sales_targets").insert({
      workspace_type: "personal", seller_user_id: USER.id, seller_workspace_id: WS.id,
      target_name: "هدف ماهانه", target_amount_minor: targetMinor,
      currency_code: cur, period_type: "monthly", start_date: range.start, end_date: range.end
    }).select("id").single();
  } else if (TARGET_IDS[cur]) {
    targetSave = await sb.from("sales_targets").delete().eq("id", TARGET_IDS[cur]).select("id").single();
  }
  if (targetSave && targetSave.error) {
    $("tg-save").disabled = false;
    return say("پورسانت ذخیره شد، اما ذخیره هدف ناموفق بود: " + targetSave.error.message);
  }
  SETTINGS.commissionRate = rate;
  TARGETS[cur] = targetMinor;
  if (targetMinor > 0 && targetSave && targetSave.data) TARGET_IDS[cur] = targetSave.data.id;
  else if (!targetMinor) TARGET_IDS[cur] = null;
  $("tg-save").disabled = false;
  $("tg-edit").classList.add("hide");
  render();
  say("تنظیمات در حساب شما ذخیره شد.", "ok");
};

async function loadList(){
  const cols = "id,description,amount_minor,currency_code,sold_at,created_at,payment_method,customer_id,organization_id,membership_id,branch_id,is_temp_branch,home_branch_id,invoice_no,edited_at";
  const mids = (MY_ORGS || []).map(m => m.membership_id);
  const [pr, orr] = await Promise.all([
    sb.from("sales").select(cols).eq("workspace_type", "personal")
      .is("deleted_at", null).order("sold_at", { ascending: false }).limit(300),
    mids.length ? sb.from("sales").select(cols).eq("workspace_type", "organization").in("membership_id", mids)
      .is("deleted_at", null).order("sold_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
    loadRefunds()
  ]);
  if (pr.error) {
    $("list-recent").innerHTML = '<div class="empty glass">خطا در خواندن فروش‌ها</div>';
    $("list").innerHTML = '<div class="empty glass">خطا در خواندن فروش‌ها</div>';
    return;
  }
  const toR = s => { const r = rial(s.amount_minor, s.currency_code); return r === null ? s : { ...s, _f: s.currency_code === "IRT" ? 10 : 1, amount_minor: r, currency_code: "IRR" }; };
  DATA = (pr.data || []).map(toR);
  ORG_XP = [];   /* v45: فروش سازمانی مستقیم داخل DATA می‌آید؛ XP از همان حساب می‌شود */
  if (!orr.error && (orr.data || []).length) DATA = DATA.concat(orr.data.map(x => ({ ...toR(x), _org: true })))
    .sort((x, y) => new Date(y.sold_at) - new Date(x.sold_at));
  try {   /* v48: فروش‌های هنوز ارسال‌نشده از لیست ناپدید نمی‌شوند */
    (USER ? qGet().filter(x => x.u === USER.id) : []).forEach(x => {
      const r = x.row, loc = { id: r.id, description: r.description, amount_minor: r.amount_minor, currency_code: r.currency_code, sold_at: r.sold_at, payment_method: r.payment_method || null, customer_id: r.customer_id || null, _pending: true };
      if (r.workspace_type === "organization") loc._org = true;
      const k = DATA.findIndex(d => d.id === r.id);
      if (k > -1) DATA[k] = { ...DATA[k], ...loc }; else DATA.unshift(loc);
    });
    DATA.sort((a, b) => new Date(b.sold_at) - new Date(a.sold_at));
  } catch (e) {}
  DATA.forEach(s => { const f = REF[s.id]; s.gross_minor = s.amount_minor; if (f && f.r) s.amount_minor = Math.max(0, s.amount_minor - f.r); });
  if (USER) store(() => localStorage.setItem("sales_cache_" + USER.id, JSON.stringify(DATA.slice(0, 80))));
  curSet = true;
  render();   /* نخستین نمایش بلافاصله؛ بقیه در پس‌زمینه */
  Promise.all([
    (USER && WS) ? loadSettings($("h-cur").value).catch(() => {}) : null,
    loadCompChallenges().catch(() => { COMP_CH = []; })
  ]).then(() => { try { render(); } catch (e) {} });
}


