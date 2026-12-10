/* ===== گزارش مالی برای حسابدار و مدیر سازمان (v36) ===== */
const REP = {};
const REP_LIMIT = 5000, REP_PAY_LIMIT = 1000;
const REP_H_SUM = ["مشاور فروش", "تعداد فروش", "فروش ناخالص (ریال)", "مرجوعی (ریال)", "خالص (ریال)", "پرداخت‌ها (ریال)"];
const REP_H_SALES = ["تاریخ", "ساعت", "مشاور فروش", "بخش", "مشتری", "روش پرداخت", "شماره فاکتور", "توضیحات", "مبلغ (ریال)", "مرجوعی (ریال)", "خالص (ریال)"];
const REP_H_PAY = ["تاریخ پرداخت", "گیرنده", "بخش", "نوع", "مبلغ (ریال)", "روش پرداخت", "وضعیت", "شماره پیگیری", "توضیحات"];
const rp2 = n => String(n).padStart(2, "0");
function repJ(t){ const j = toJal(t.getFullYear(), t.getMonth() + 1, t.getDate()); return j.jy + "/" + rp2(j.jm) + "/" + rp2(j.jd); }
function repT(t){ return rp2(t.getHours()) + ":" + rp2(t.getMinutes()); }
function repPeriod(jy, jm){
  const g1 = toGreg(jy, jm, 1), ny = jm === 12 ? jy + 1 : jy, nm = jm === 12 ? 1 : jm + 1, g2 = toGreg(ny, nm, 1);
  const from = new Date(g1.gy, g1.gm - 1, g1.gd), to = new Date(g2.gy, g2.gm - 1, g2.gd), last = new Date(g2.gy, g2.gm - 1, g2.gd - 1);
  return { from, to, last, fromD: g1.gy + "-" + rp2(g1.gm) + "-" + rp2(g1.gd), toD: g2.gy + "-" + rp2(g2.gm) + "-" + rp2(g2.gd), jy, jm, label: JM[jm - 1] + " " + jy };
}
function repAggregate(sales, pays, names){
  const by = {}; let legacy = 0;
  const get = id => by[id] || (by[id] = { id, name: names[id] || "مشاور فروش", n: 0, gross: 0, ref: 0, pay: 0 });
  sales.forEach(s => {
    const g = rial(s.amount_minor, s.currency_code), r = rial(s.refunded_minor, s.currency_code);
    if (g === null) { legacy++; return; }
    const x = get(s.membership_id); x.n++; x.gross += g; x.ref += r || 0;
  });
  pays.forEach(p => {
    const a = rial(p.amount_minor, p.currency_code);
    if (a === null) { legacy++; return; }
    get(p.recipient_membership_id).pay += a;
  });
  const list = Object.values(by).sort((a, b) => (b.gross - b.ref) - (a.gross - a.ref));
  const tot = list.reduce((t, x) => ({ n: t.n + x.n, gross: t.gross + x.gross, ref: t.ref + x.ref, pay: t.pay + x.pay }), { n: 0, gross: 0, ref: 0, pay: 0 });
  return { list, tot, legacy };
}
function repSaleRow(s){
  const g = rial(s.amount_minor, s.currency_code), r = rial(s.refunded_minor, s.currency_code), t = new Date(s.sold_at);
  return [repJ(t), repT(t), s.seller_name || "", s.branch_name || "", s.customer_name || "", PAY_FA[s.payment_method] || s.payment_method || "",
    s.invoice_no == null ? "" : s.invoice_no,
    (s.description || "") + (g === null ? " [ارز قدیمی: " + s.amount_minor + " " + s.currency_code + "]" : ""),
    g === null ? "" : g, g === null ? "" : (r || 0), g === null ? "" : g - (r || 0)];
}
function repPayRow(R, p){
  const a = rial(p.amount_minor, p.currency_code), isB = String(p.notes || "").trim().startsWith("پاداش");
  return [repJ(new Date(p.payment_date + "T00:00:00")), R.names[p.recipient_membership_id] || "مشاور فروش", (p.branch_id && R.brn[p.branch_id]) || "",
    isB ? "پاداش" : "پورسانت", a === null ? "" : a, PAY_FA[p.payment_method] || p.payment_method || "",
    p.payment_status === "paid" ? "دریافت شد" : "در انتظار تأیید دریافت", p.reference || "", p.notes || ""];
}
function repSumRows(R){
  return R.agg.list.map(x => [x.name, x.n, x.gross, x.ref, x.gross - x.ref, x.pay]);
}
function repWarns(R){
  const w = [];
  if (R.trunc) w.push("این ماه بیش از " + REP_LIMIT.toLocaleString("fa-IR") + " فروش دارد؛ فقط " + REP_LIMIT.toLocaleString("fa-IR") + " فروش اول در گزارش آمده و جمع‌ها ناقص است.");
  if (R.payTrunc) w.push("تعداد پرداخت‌ها از " + REP_PAY_LIMIT.toLocaleString("fa-IR") + " بیشتر است؛ فقط بخشی از پرداخت‌ها در گزارش آمده.");
  if (R.agg.legacy) w.push(R.agg.legacy.toLocaleString("fa-IR") + " مورد با ارز قدیمی (دلار/یورو) در جمع‌ها نیامده؛ در ریز فروش با مبلغ اصلی نوشته شده.");
  return w;
}

function repMonthOpts(sel){ return JM.map((n, i) => '<option value="' + (i + 1) + '"' + (i + 1 === sel ? " selected" : "") + ">" + n + "</option>").join(""); }
function repYearOpts(sel){ let o = ""; for (let y = sel - 3; y <= sel; y++) o += '<option value="' + y + '"' + (y === sel ? " selected" : "") + ">" + y.toLocaleString("fa-IR", { useGrouping: false }) + "</option>"; return o; }
function loadReport(m){
  const el = $("rep-" + m.organization_id);
  if (!el) return;
  const O = esc(m.organization_id), j = jalaliInfo();
  (REP[m.organization_id] = REP[m.organization_id] || {}).name = m.organization_name || "";
  const body = '<div class="sub">فروش، مرجوعی و پرداخت‌های یک ماه شمسی، با خروجی اکسل و PDF.</div>' +
    '<div class="rep-ctl"><select id="rpm-' + O + '" aria-label="ماه">' + repMonthOpts(j.jm) + '</select>' +
    '<select id="rpy-' + O + '" aria-label="سال">' + repYearOpts(j.jy) + '</select>' +
    '<button type="button" class="btn" data-rep="show" data-org="' + O + '">نمایش گزارش</button></div>' +
    '<div id="rpo-' + O + '"></div>';
  el.innerHTML = acc("rep-" + m.organization_id, "گزارش مالی", body);
}

async function repLoad(orgId){
  const selM = $("rpm-" + orgId), selY = $("rpy-" + orgId), out = $("rpo-" + orgId);
  if (!selM || !selY || !out) return;
  const per = repPeriod(+selY.value, +selM.value);
  out.innerHTML = '<div class="sub">در حال دریافت گزارش…</div>';
  let sr, pr, cr;
  try {
    [sr, pr, cr] = await Promise.all([
      sb.rpc("org_sales_report", { p_organization_id: orgId, p_from: per.from.toISOString(), p_to: per.to.toISOString() }),
      sb.from("commission_payments").select(CP_COLS + ",reference").eq("workspace_type", "organization").eq("organization_id", orgId)
        .gte("payment_date", per.fromD).lt("payment_date", per.toD).order("payment_date", { ascending: true }).limit(REP_PAY_LIMIT),
      sb.rpc("list_payable_sellers", { p_organization_id: orgId })
    ]);
  } catch (e) { out.innerHTML = '<div class="rep-warn">اینترنت قطع است یا سرور جواب نداد. دوباره امتحان کن.</div>'; return; }
  if (sr.error) {
    const s = String(sr.error.message || "");
    out.innerHTML = '<div class="rep-warn">' + (s.includes("Not authorized") ? "این گزارش فقط برای مدیر سازمان و حسابدار است." : "خطا در دریافت فروش‌ها. دوباره امتحان کن.") + "</div>";
    return;
  }
  if (pr.error) { out.innerHTML = '<div class="rep-warn">خطا در دریافت پرداخت‌ها. دوباره امتحان کن.</div>'; return; }
  const all = sr.data || [], pays = pr.data || [], names = {}, brn = {};
  (cr.data || []).forEach(x => { if (x.full_name) names[x.membership_id] = x.full_name; if (x.branch_id) brn[x.branch_id] = x.branch_name; });
  all.forEach(s => { if (s.seller_name && !names[s.membership_id]) names[s.membership_id] = s.seller_name; });
  const trunc = all.length > REP_LIMIT, rows = trunc ? all.slice(0, REP_LIMIT) : all;
  const R = REP[orgId] = Object.assign(REP[orgId] || {}, { per, rows, pays, names, brn, trunc, payTrunc: pays.length >= REP_PAY_LIMIT, ready: true });
  R.agg = repAggregate(rows, pays, names);
  const t = R.agg.tot, net = t.gross - t.ref, F = v => fmt(v, "IRR");
  if (!rows.length && !pays.length) { out.innerHTML = '<div class="sub" style="margin-top:10px">در ' + esc(per.label) + " فروش یا پرداختی ثبت نشده است.</div>"; return; }
  out.innerHTML = repWarns(R).map(w => '<div class="rep-warn">' + esc(w) + "</div>").join("") +
    '<div class="rep-tot"><div><small>فروش ناخالص</small><b>' + F(t.gross) + '</b></div><div><small>مرجوعی</small><b>' + F(t.ref) + "</b></div>" +
    "<div><small>خالص فروش (" + t.n.toLocaleString("fa-IR") + " فروش)</small><b>" + F(net) + "</b></div><div><small>پرداخت‌ها</small><b>" + F(t.pay) + "</b></div></div>" +
    '<div class="rep-wrap"><table class="rep-t"><thead><tr><th>مشاور فروش</th><th>فروش</th><th>ناخالص</th><th>مرجوعی</th><th>خالص</th><th>پرداخت‌ها</th></tr></thead><tbody>' +
    R.agg.list.map(x => "<tr><td>" + esc(x.name) + "</td><td>" + x.n.toLocaleString("fa-IR") + "</td><td>" + F(x.gross) + "</td><td>" + F(x.ref) + "</td><td>" + F(x.gross - x.ref) + "</td><td>" + F(x.pay) + "</td></tr>").join("") +
    "</tbody><tfoot><tr><td>جمع</td><td>" + t.n.toLocaleString("fa-IR") + "</td><td>" + F(t.gross) + "</td><td>" + F(t.ref) + "</td><td>" + F(net) + "</td><td>" + F(t.pay) + "</td></tr></tfoot></table></div>" +
    '<div class="rep-acts"><button type="button" class="btn" data-rep="xlsx" data-org="' + esc(orgId) + '">📊 خروجی اکسل</button>' +
    '<button type="button" class="btn" data-rep="pdf" data-org="' + esc(orgId) + '">📄 خروجی PDF</button></div>' +
    '<div class="sub" style="margin-top:6px">مبلغ‌ها به ریال است. «پرداخت‌ها» شامل پورسانت و پاداش با تاریخ پرداخت در همین ماه است.</div>';
}

/* اکسل */
async function repXlsx(orgId){
  const R = REP[orgId];
  if (!R || !R.ready) return say("اول گزارش را نمایش بده.");
  try { await xlLoad(); } catch (e) { say("کتابخانه‌ی اکسل بارگذاری نشد؛ فایل CSV ساخته شد."); return repCsv(orgId); }
  const X = window.XLSX, t = R.agg.tot, per = R.per;
  const head = [["گزارش مالی " + R.name], ["بازه", per.label + "  (" + repJ(per.from) + " تا " + repJ(per.last) + ")"], ["تاریخ تهیه", repJ(new Date()) + " " + repT(new Date())], []];
  const sum = head.concat([REP_H_SUM], repSumRows(R), [["جمع", t.n, t.gross, t.ref, t.gross - t.ref, t.pay]]);
  const warns = repWarns(R);
  if (warns.length) { sum.push([]); warns.forEach(w => sum.push(["هشدار: " + w])); }
  const ws1 = X.utils.aoa_to_sheet(sum), ws2 = X.utils.aoa_to_sheet([REP_H_SALES].concat(R.rows.map(repSaleRow))), ws3 = X.utils.aoa_to_sheet([REP_H_PAY].concat(R.pays.map(p => repPayRow(R, p))));
  const numFmt = (ws, cols, r0) => { const rg = X.utils.decode_range(ws["!ref"]); for (let r = r0; r <= rg.e.r; r++) cols.forEach(c => { const cell = ws[X.utils.encode_cell({ r, c })]; if (cell && cell.t === "n") cell.z = "#,##0"; }); };
  numFmt(ws1, [1, 2, 3, 4, 5], head.length + 1); numFmt(ws2, [6, 8, 9, 10], 1); numFmt(ws3, [4], 1);
  ws1["!cols"] = [{ wch: 26 }, { wch: 12 }, { wch: 20 }, { wch: 16 }, { wch: 20 }, { wch: 20 }];
  ws2["!cols"] = [{ wch: 11 }, { wch: 7 }, { wch: 20 }, { wch: 16 }, { wch: 20 }, { wch: 14 }, { wch: 12 }, { wch: 30 }, { wch: 16 }, { wch: 14 }, { wch: 16 }];
  ws3["!cols"] = [{ wch: 12 }, { wch: 20 }, { wch: 16 }, { wch: 9 }, { wch: 16 }, { wch: 14 }, { wch: 20 }, { wch: 16 }, { wch: 30 }];
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws1, "خلاصه"); X.utils.book_append_sheet(wb, ws2, "ریز فروش"); X.utils.book_append_sheet(wb, ws3, "پرداخت ها");
  wb.Workbook = { Views: [{ RTL: true }] };
  try { X.writeFile(wb, "report-" + per.jy + "-" + rp2(per.jm) + ".xlsx"); say("فایل اکسل آماده شد.", "ok"); }
  catch (e) { say("ساخت فایل اکسل ناموفق بود؛ فایل CSV ساخته شد."); repCsv(orgId); }
}

/* CSV (جایگزین وقتی کتابخانه‌ی اکسل نیست) */
function repCsvCell(v){ let s = String(v == null ? "" : v); if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
function repCsv(orgId){
  const R = REP[orgId]; if (!R || !R.ready) return;
  const out = [], row = a => out.push(a.map(repCsvCell).join(","));
  row(["گزارش مالی " + R.name + " - " + R.per.label]); out.push("");
  row(["خلاصه"]); row(REP_H_SUM); repSumRows(R).forEach(row); out.push("");
  row(["ریز فروش"]); row(REP_H_SALES); R.rows.forEach(s => row(repSaleRow(s))); out.push("");
  row(["پرداخت‌ها"]); row(REP_H_PAY); R.pays.forEach(p => row(repPayRow(R, p)));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + out.join("\n")], { type: "text/csv;charset=utf-8" }));
  a.download = "report-" + R.per.jy + "-" + rp2(R.per.jm) + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* PDF: صفحه‌ی چاپی؛ در پنجره‌ی چاپ «Save as PDF» را انتخاب کن */
function repPTable(head, rows, numCols){
  return '<table><thead><tr>' + head.map(h => "<th>" + esc(h) + "</th>").join("") + "</tr></thead><tbody>" +
    rows.map(r => "<tr>" + r.map((c, i) => "<td>" + (typeof c === "number" && numCols.includes(i) ? fmt(c, "IRR") : esc(c)) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
}
function repPrint(orgId){
  const R = REP[orgId];
  if (!R || !R.ready) return say("اول گزارش را نمایش بده.");
  const t = R.agg.tot, per = R.per, old = document.getElementById("rep-print");
  if (old) old.remove();
  const el = document.createElement("div");
  el.id = "rep-print";
  el.innerHTML = "<h1>گزارش مالی " + esc(R.name) + "</h1>" +
    "<div>بازه: " + esc(per.label) + " (" + esc(repJ(per.from)) + " تا " + esc(repJ(per.last)) + ")  |  تاریخ تهیه: " + esc(repJ(new Date())) + "</div>" +
    repWarns(R).map(w => '<div class="pw">' + esc(w) + "</div>").join("") +
    "<h2>خلاصه‌ی مشاوران فروش (ریال)</h2>" + repPTable(REP_H_SUM, repSumRows(R).concat([["جمع", t.n, t.gross, t.ref, t.gross - t.ref, t.pay]]), [2, 3, 4, 5]) +
    "<h2>پرداخت‌های پورسانت و پاداش (ریال)</h2>" + (R.pays.length ? repPTable(REP_H_PAY, R.pays.map(p => repPayRow(R, p)), [4]) : "<div>پرداختی ثبت نشده است.</div>") +
    "<h2>ریز فروش‌ها (ریال)</h2>" + (R.rows.length ? repPTable(REP_H_SALES, R.rows.map(repSaleRow), [8, 9, 10]) : "<div>فروشی ثبت نشده است.</div>");
  document.body.appendChild(el);
  setTimeout(() => { try { window.print(); } catch (e) { say("چاپ در این مرورگر پشتیبانی نمی‌شود؛ خروجی اکسل را بگیر."); } }, 200);
}
window.addEventListener("afterprint", () => { const e = document.getElementById("rep-print"); if (e) e.remove(); });

$("org-list").addEventListener("click", async ev => {
  const b = ev.target.closest("button[data-rep]");
  if (!b || !sb) return;
  const k = b.dataset.rep, O = b.dataset.org;
  if (k === "pdf") return repPrint(O);
  b.disabled = true;
  try { if (k === "show") await repLoad(O); else if (k === "xlsx") await repXlsx(O); }
  finally { b.disabled = false; }
});

async function loadAdmin(orgId){
  const el = $("adm-" + orgId);
  if (!el) return;
  const [mem, br, mb, cp, bn, ctx, stf] = await Promise.all([
    sb.rpc("list_organization_members", { p_organization_id: orgId }),
    sb.from("branches").select("id,name").eq("organization_id", orgId).order("created_at"),
    sb.rpc("list_member_branches", { p_organization_id: orgId }),
    sb.from("commission_payments").select(CP_COLS).eq("workspace_type", "organization").eq("organization_id", orgId)
      .order("created_at", { ascending: false }).limit(20),
    fetchBonuses(orgId),
    loadBonusCtx(orgId, true),
    sb.rpc("staff_list", { p_org: orgId })
  ]);
  const brs = br.data || [], mbs = mb.data || [], members = mem.data || [];
  const O = esc(orgId);

  /* اعضا */
  const rows = members.filter(r => r.role !== "organization_admin");
  const pending = rows.filter(r => r.status === "pending").length;
  let hm = rows.length ? rows.map(r => {
    const id = esc(r.membership_id);
    let acts = "";
    if (r.status === "pending") acts = '<button type="button" data-act="approved" data-id="' + id + '" data-org="' + O + '">تأیید</button><button type="button" class="no" data-act="rejected" data-id="' + id + '" data-org="' + O + '">رد</button>';
    else if (r.status === "approved") acts = '<button type="button" class="no" data-act="suspend" data-id="' + id + '" data-org="' + O + '">تعلیق</button>';
    else if (r.status === "suspended") acts = '<button type="button" data-act="resume" data-id="' + id + '" data-org="' + O + '">فعال‌سازی</button>';
    let sub = "";
    if (r.status === "approved") {
      const mine = mbs.filter(x => x.membership_id === r.membership_id);
      const free = brs.filter(b => !mine.some(x => x.branch_id === b.id));
      sub = '<div class="mem-sub"><select data-role-for="' + id + '" data-org="' + O + '">' +
        ["seller", "branch_manager", "area_manager", "accountant"].map(k => '<option value="' + k + '"' + (r.role === k ? " selected" : "") + '>' + ROLE_FA[k] + '</option>').join("") + '</select>' +
        mine.map(x => '<span class="chip">' + esc(x.branch_name) + '<button type="button" data-act="rmbranch" data-id="' + id + '" data-branch="' + esc(x.branch_id) + '" data-org="' + O + '">✕</button></span>').join("") +
        (free.length ? '<select id="addbr-' + id + '">' + free.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join("") + '</select><button type="button" class="addb" data-act="addtobranch" data-id="' + id + '" data-org="' + O + '">افزودن به بخش</button>' : '') +
        '</div>';
    }
    return '<div class="mem-wrap"><div class="mem"><span>' + esc(r.full_name || "بدون نام") + '<span class="badge ' + esc(r.status) + '">' + esc(ST_FA[r.status] || r.status) + '</span></span><span class="acts">' + acts + '</span></div>' + sub + '</div>';
  }).join("") : '<div class="sub">هنوز عضو یا درخواستی نیست.</div>';
  const hasAcc = members.some(r => r.role === "accountant" && r.status === "approved");
  if (!hasAcc) hm += '<div class="pace" style="margin-top:10px">هنوز حسابدار ندارید. از فهرست بالا نقش «حسابدار» را به یکی از اعضای تأییدشده بدهید تا پاداش‌ها را حساب و پرداخت کند.</div>';

  /* بخش‌ها */
  let hb = brs.length ? brs.map(b => '<div class="mem"><span>' + esc(b.name) + '</span><span class="acts">' +
    '<button type="button" data-act="renamebranch" data-branch="' + esc(b.id) + '" data-name="' + esc(b.name) + '" data-org="' + O + '">تغییر نام</button>' +
    '<button type="button" class="no" data-act="delbranch" data-branch="' + esc(b.id) + '" data-name="' + esc(b.name) + '" data-org="' + O + '">حذف</button>' +
    '</span></div>').join("") : '<div class="sub">هنوز بخشی نساخته‌اید.</div>';
  hb += '<div class="row2"><input id="br-in-' + O + '" placeholder="نام بخش جدید" maxlength="100"><button type="button" data-act="addbranch" data-org="' + O + '">افزودن</button></div>';

  /* پاداش */
  const bl = bn.data || [], wait = bl.filter(b => b.status === "awaiting_accountant").length;
  const hp = '<div class="sub">پاداش را شما ثبت می‌کنید؛ درصد را حسابدار حساب و پرداخت می‌کند.</div>' + bonusForm(orgId) +
    '<div class="org-sub">پاداش‌های ثبت‌شده</div>' + (bl.length ? bl.map(b => bnRow(b, ctx, "view", orgId)).join("") : '<div class="sub">هنوز پاداشی ثبت نشده است.</div>');

  /* پرداخت‌ها (فقط مشاهده) */
  const names = {}; members.forEach(r => names[r.membership_id] = r.full_name || "بدون نام");
  const brn = {}; brs.forEach(b => brn[b.id] = b.name);
  const hc = (cp.data && cp.data.length) ? cp.data.map(x => cpRow(x, names, brn, null)).join("") : '<div class="sub">هنوز پرداختی ثبت نشده است.</div>';

  /* پرسنل با کد ورود */
  const stl = stf.data || [];
  let hs = '<div class="sub">برای هر مشاور فروش یک نام و کد ۴ تا ۸ رقمی بساز. مشاور فروش با «کد سازمان» و «کد شخصی» از تب «پرسنل» وارد می‌شود و فقط پنل فروش خودش را می‌بیند.</div>';
  hs += stl.length ? stl.map(x => '<div class="mem"><span>' + esc(x.display_name) + '<span class="badge ' + (x.is_active ? "approved" : "suspended") + '">' + (x.is_active ? "فعال" : "غیرفعال") + '</span></span><span class="acts">' +
    '<button type="button" data-act="staffcode" data-id="' + esc(x.membership_id) + '" data-org="' + O + '">تغییر کد</button>' +
    '<button type="button" class="' + (x.is_active ? "no" : "") + '" data-act="staffactive" data-on="' + (x.is_active ? "0" : "1") + '" data-id="' + esc(x.membership_id) + '" data-org="' + O + '">' + (x.is_active ? "غیرفعال" : "فعال‌سازی") + '</button></span></div>').join("") : '<div class="sub">هنوز پرسنلی با کد نساخته‌ای.</div>';
  hs += '<div class="row2"><input id="stf-n-' + O + '" placeholder="نام پرسنل" maxlength="40"><input id="stf-c-' + O + '" class="ltr" inputmode="numeric" placeholder="کد ۴ تا ۸ رقمی" maxlength="8"><button type="button" data-act="addstaff" data-org="' + O + '">ساخت</button></div>';

  el.innerHTML =
    acc("stf-" + orgId, "پرسنل با کد ورود", hs, { count: stl.length }) +
    acc("mem-" + orgId, "اعضا و درخواست‌ها", hm, { open: pending > 0, count: pending || rows.length, hot: pending > 0 }) +
    acc("brs-" + orgId, "بخش‌ها", hb, { count: brs.length }) +
    acc("bon-" + orgId, "پاداش دادن", hp, { count: wait, hot: wait > 0 }) +
    acc("pay-" + orgId, "پرداخت‌های حسابدار (فقط مشاهده)", hc);
  fillBonusBranches(orgId);
}

$("org-list").onclick = async ev => {
  const b = ev.target.closest("button[data-act]");
  if (!b || !sb) return;
  const act = b.dataset.act, orgId = b.dataset.org;
  if (act === "copycode") {
    try { await navigator.clipboard.writeText(b.dataset.code); say("کد دعوت کپی شد.", "ok"); }
    catch (e) { say("کپی نشد؛ کد را با انگشت نگه دارید و کپی کنید."); }
    return;
  }
  if (act === "addstaff" || act === "staffcode" || act === "staffactive") {
    const dg = v => String(v || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).trim();
    const SE = e => { const t = (e && e.message) || String(e || ""); if (t.includes("Code already used") || t.includes("code_used")) return "این کد برای نفر دیگری استفاده شده؛ کد دیگری بزن."; if (t.includes("Invalid code") || t.includes("bad_code")) return "کد باید ۴ تا ۸ رقم و فقط عدد باشد."; if (t.includes("Not authorized") || t.includes("forbidden")) return "این کار فقط برای مدیر سازمان است."; if (t.includes("too_many") || t.includes("Too many")) return "حداکثر ۱۰۰ نفر پرسنل مجاز است."; return "انجام نشد؛ دوباره امتحان کن."; };
    b.disabled = true;
    try {
      if (act === "addstaff") {
        const name = $("stf-n-" + orgId).value.trim(), code = dg($("stf-c-" + orgId).value);
        if (name.length < 2) { say("نام پرسنل را بنویس."); b.disabled = false; return; }
        if (!/^[0-9]{4,8}$/.test(code)) { say("کد باید ۴ تا ۸ رقم و فقط عدد باشد."); b.disabled = false; return; }
        const r = await sb.functions.invoke("staff-admin", { body: { org: orgId, name: name, code: code } });
        let d = r.data; if (r.error && r.error.context && r.error.context.json) { try { d = await r.error.context.json(); } catch (e) {} }
        if (!d || !d.ok) { say(SE({ message: (d && d.error) || "" })); b.disabled = false; return; }
        say("پرسنل ساخته شد. کد را به خودش بده.", "ok");
      } else if (act === "staffcode") {
        const c = dg(await UI.prompt("کد جدید (۴ تا ۸ رقم):") || "");
        if (!c) { b.disabled = false; return; }
        const r = await sb.rpc("staff_set_code", { p_org: orgId, p_membership: b.dataset.id, p_code: c });
        if (r.error) { say(SE(r.error)); b.disabled = false; return; }
        say("کد جدید ذخیره شد.", "ok");
      } else {
        const r = await sb.rpc("staff_set_active", { p_org: orgId, p_membership: b.dataset.id, p_active: b.dataset.on === "1" });
        if (r.error) { say(SE(r.error)); b.disabled = false; return; }
        say(b.dataset.on === "1" ? "فعال شد." : "غیرفعال شد و دیگر نمی‌تواند وارد شود.", "ok");
      }
    } catch (e) { say("انجام نشد؛ اینترنت را چک کن."); }
    b.disabled = false; refreshOrgSection(orgId);
    return;
  }
  if (act === "addbonus") {
    const g = k => $("bn-" + k + "-" + orgId);
    if (!g("rec").value) return say("مشاور فروش را انتخاب کنید.");
    if (!g("from").value || !g("to").value) return say("بازه‌ی تاریخ را کامل وارد کنید.");
    b.disabled = true;
    const res = await sb.rpc("create_bonus", {
      p_organization_id: orgId, p_recipient_membership_id: g("rec").value, p_branch_id: g("br").value || null,
      p_period_start: g("from").value, p_period_end: g("to").value, p_notes: g("note").value.trim() || null
    });
    b.disabled = false;
    if (res.error) return say(orgErr(res.error));
    say("پاداش ثبت شد و برای محاسبه به حسابدار رفت.", "ok");
    refreshOrgSection(orgId);
    return;
  }
  if (act === "bpreview" || act === "bppay") {
    const id = b.dataset.id, pct = num($("bp-pct-" + id).value), box = $("bp-res-" + id);
    if (!(pct > 0 && pct <= 100)) return say("درصد را بین ۰ تا ۱۰۰ وارد کنید.");
    if (act === "bpreview") {
      b.disabled = true;
      const res = await sb.rpc("bonus_preview", { p_bonus_id: id, p_percent: pct });
      b.disabled = false;
      if (res.error) return say(orgErr(res.error));
      const rows = res.data || [];
      box.innerHTML = rows.length ? '<div class="pv">' + rows.map(x => 'فروش خالص ' + esc(money(x.sales_minor, x.currency_code)) + ' ← پاداش ' + esc(money(x.bonus_minor, x.currency_code))).join("<br>") + '</div>'
        : '<div class="pv">در این بازه فروشی ثبت نشده است.</div>';
      return;
    }
    if (!await UI.confirm("پاداش با درصد " + pct.toLocaleString("fa-IR") + " پرداخت شود؟")) return;
    b.disabled = true;
    const res = await sb.rpc("pay_bonus", {
      p_bonus_id: id, p_percent: pct, p_payment_date: todayStr(),
      p_payment_method: ($("bp-meth-" + id).value || "").trim() || null, p_notes: null
    });
    b.disabled = false;
    if (res.error) return say(orgErr(res.error));
    say("پرداخت ثبت شد؛ بعد از تأیید مشاور فروش «دریافت شد» می‌شود.", "ok");
    refreshOrgSection(orgId);
    return;
  }
  if (act === "bpcancel") {
    if (!await UI.confirm("این پاداش لغو شود؟")) return;
    b.disabled = true;
    const res = await sb.rpc("cancel_bonus", { p_bonus_id: b.dataset.id });
    b.disabled = false;
    if (res.error) return say(orgErr(res.error));
    say("پاداش لغو شد.", "ok");
    refreshOrgSection(orgId);
    return;
  }
  if (act === "confirmcp") {
    b.disabled = true;
    const res = await sb.rpc("confirm_commission_receipt", { p_payment_id: b.dataset.id });
    b.disabled = false;
    if (res.error) return say(orgErr(res.error));
    say("دریافت پرداخت تأیید شد.", "ok");
    loadCpMine({ membership_id: b.dataset.mid, organization_id: b.dataset.org });
    return;
  }
  if (act === "renamebranch" || act === "delbranch") {
    const bn = b.dataset.name || "";
    let call;
    if (act === "renamebranch") {
      const nn = await UI.prompt("نام جدید بخش:", bn);
      if (nn === null) return;
      if (nn.trim() === bn.trim()) return;
      call = () => sb.rpc("rename_branch", { p_branch_id: b.dataset.branch, p_name: nn.trim() });
    } else {
      if (!await UI.confirm("بخش «" + bn + "» حذف شود؟\nاعضای وصل‌شده از این بخش خارج می‌شوند و مدیر بخشی که بخش دیگری ندارد به مشاور فروش تبدیل می‌شود.")) return;
      call = () => sb.rpc("delete_branch", { p_branch_id: b.dataset.branch });
    }
    b.disabled = true;
    const res = await call();
    b.disabled = false;
    if (res.error) return say(orgErr(res.error));
    say(act === "renamebranch" ? "نام بخش تغییر کرد." : "بخش حذف شد.", "ok");
    await loadAdmin(orgId);
    loadMyBranches();
    return;
  }
  b.disabled = true;
  let r;
  if (act === "addbranch") {
    const name = ($("br-in-" + orgId).value || "").trim();
    r = await sb.rpc("create_branch", { p_organization_id: orgId, p_name: name });
  } else if (act === "approved" || act === "rejected") {
    r = await sb.rpc("review_organization_membership", { p_membership_id: b.dataset.id, p_decision: act });
  } else if (act === "suspend" || act === "resume") {
    r = await sb.rpc("set_member_suspended", { p_membership_id: b.dataset.id, p_suspend: act === "suspend" });
  } else if (act === "addtobranch") {
    r = await sb.rpc("assign_member_to_branch", { p_membership_id: b.dataset.id, p_branch_id: $("addbr-" + b.dataset.id).value });
  } else if (act === "rmbranch") {
    r = await sb.rpc("remove_member_from_branch", { p_membership_id: b.dataset.id, p_branch_id: b.dataset.branch });
  }
  b.disabled = false;
  if (r && r.error) return say(orgErr(r.error));
  say("انجام شد.", "ok");
  loadAdmin(orgId);
};

$("org-list").onchange = async ev => {
  const bs = ev.target.closest("select[data-bn-rec]");
  if (bs) { fillBonusBranches(bs.dataset.bnRec); return; }
  const sel = ev.target.closest("select[data-role-for]");
  if (!sel || !sb) return;
  const { error } = await sb.rpc("set_organization_member_role", { p_membership_id: sel.dataset.roleFor, p_new_role: sel.value });
  if (error) {
    say(/branch before/.test(error.message) ? "برای مدیر بخش کردن، اول عضو را به یک بخش اضافه کنید." : orgErr(error));
  } else say("نقش تغییر کرد.", "ok");
  loadAdmin(sel.dataset.org);
};

$("nm-save").onclick = async () => {
  if (!sb || !USER) return noSb();
  const name = $("nm-in").value.trim();
  if (name.length < 2) return say("نام را بنویسید.");
  $("nm-save").disabled = true;
  NAMING = true;
  const p = await sb.from("profiles").upsert({ id: USER.id, full_name: name }).select("id");
  if (p.error) { NAMING = false; $("nm-save").disabled = false; const cd = /NAME_COOLDOWN:(\d+)/.exec(String(p.error.message || "")); return say(cd ? "نامت را تازه عوض کرده‌ای. " + Number(cd[1]).toLocaleString("fa-IR") + " روز دیگر می‌توانی دوباره عوض کنی." : "ذخیره نام ناموفق بود: " + p.error.message); }
  await sb.auth.updateUser({ data: { full_name: name } });
  setTimeout(() => { NAMING = false; }, 1500);
  if (USER.user_metadata) USER.user_metadata.full_name = name;
  $("h-hello").textContent = "سلام، " + name;
  $("h-av").textContent = name.charAt(0).toUpperCase();
  $("nm-save").disabled = false;
  say("نام شما ذخیره شد.", "ok");
  loadOrg();
};

$("org-join").onclick = async () => {
  if (!sb) return noSb();
  const code = $("org-code").value.trim();
  if (!code) return say("کد دعوت را بنویسید.");
  $("org-join").disabled = true;
  const { data, error } = await sb.rpc("request_membership_by_code", { p_code: code });
  $("org-join").disabled = false;
  if (error) return say(orgErr(error));
  $("org-code").value = "";
  say("درخواست شما برای «" + ((data && data.organization_name) || "سازمان") + "» ارسال شد. منتظر تأیید مدیر باشید.", "ok");
  loadOrg();
};

$("org-create").onclick = async () => {
  if (!sb) return noSb();
  const name = $("org-name").value.trim();
  if (name.length < 2) return say("نام سازمان را بنویسید.");
  $("org-create").disabled = true;
  const { error } = await sb.rpc("create_organization", { p_name: name, p_base_currency: "IRR" });
  $("org-create").disabled = false;
  if (error) return say(orgErr(error));
  $("org-name").value = "";
  say("سازمان ساخته شد.", "ok");
  loadOrg();
};

/* ارزها */
$("h-cur").innerHTML = '<option value="IRR">ریال</option>';
UNIT = (function(u){ return u === "KT" || u === "IRT" ? u : "IRR"; })(store(() => localStorage.getItem("unit_pref")));
$("s-unit").value = UNIT; $("tg-unit").value = UNIT;
unitLabel();
$("s-unit").onchange = () => setUnit($("s-unit").value, true);

