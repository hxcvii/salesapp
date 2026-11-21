/* ===== پاداش: مدیر ثبت می‌کند، حسابدار درصد را حساب و پرداخت می‌کند ===== */
const BN_CTX = {};
const BN_ST = { awaiting_accountant: "در انتظار حسابدار", paid: "پرداخت‌شده", cancelled: "لغوشده" };
const BN_CLS = { awaiting_accountant: "pending", paid: "approved", cancelled: "suspended" };

async function loadBonusCtx(orgId, admin){
  const r = await sb.rpc("list_payable_sellers", { p_organization_id: orgId });
  const map = {};
  (r.data || []).forEach(x => {
    const s = map[x.membership_id] || (map[x.membership_id] = { membership_id: x.membership_id, full_name: x.full_name || "بدون نام", branches: [] });
    if (x.branch_id) s.branches.push({ id: x.branch_id, name: x.branch_name });
  });
  BN_CTX[orgId] = { sellers: Object.values(map), admin: !!admin };
  return BN_CTX[orgId];
}
function fetchBonuses(orgId){
  return sb.from("commission_bonuses")
    .select("id,recipient_membership_id,branch_id,period_start,period_end,notes,status,percent,created_at")
    .eq("organization_id", orgId).order("created_at", { ascending: false }).limit(30);
}
function bonusForm(orgId){
  const c = BN_CTX[orgId] || { sellers: [] }, O = esc(orgId);
  if (!c.sellers.length) return '<div class="sub">برای ثبت پاداش، اول یک مشاور فروش تأییدشده لازم است.</div>';
  return '<div class="cp-form">' +
    '<select id="bn-rec-' + O + '" data-bn-rec="' + O + '">' + c.sellers.map(s => '<option value="' + esc(s.membership_id) + '">' + esc(s.full_name) + '</option>').join("") + '</select>' +
    '<select id="bn-br-' + O + '"></select>' +
    '<small class="sub">از تاریخ (شمسی)</small><div id="bn-from-' + O + '" class="jd" data-val="' + dateKey(jalaliInfo().start) + '"></div><small class="sub">تا تاریخ (شمسی)</small><div id="bn-to-' + O + '" class="jd" data-val="' + todayStr() + '"></div>' +
    '<small class="sub">بازه‌ی فروشی که پاداش از آن حساب می‌شود (از تاریخ و تا تاریخ)</small>' +
    '<input id="bn-note-' + O + '" placeholder="توضیحات (اختیاری)" maxlength="200">' +
    '<button type="button" class="btn" data-act="addbonus" data-org="' + O + '">ثبت پاداش و ارسال به حسابدار</button></div>';
}
function fillBonusBranches(orgId){
  document.querySelectorAll("#org-list .jd").forEach(e => initJD(e));
  const c = BN_CTX[orgId], rec = $("bn-rec-" + orgId), sel = $("bn-br-" + orgId);
  if (!c || !rec || !sel) return;
  const s = c.sellers.find(x => x.membership_id === rec.value);
  const brs = s ? s.branches : [];
  sel.innerHTML = (c.admin ? '<option value="">همه‌ی بخش‌ها</option>' : '') + brs.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join("");
}
function bnRow(b, c, mode, orgId){
  const s = (c.sellers || []).find(x => x.membership_id === b.recipient_membership_id);
  const br = (b.branch_id && s) ? ((s.branches.find(x => x.id === b.branch_id) || {}).name || "") : "";
  const meta = [fdate(b.period_start) + " تا " + fdate(b.period_end), br].filter(Boolean).map(esc).join(" · ");
  const pct = (b.status === "paid" && b.percent) ? " (" + Number(b.percent).toLocaleString("fa-IR") + "٪)" : "";
  const I = esc(b.id), O = esc(orgId);
  let h = '<div class="bn"><div class="bn-top"><span><b style="font-weight:500">' + esc(s ? s.full_name : "مشاور فروش") + '</b><br><small class="sub">' + meta + '</small>' +
    (b.notes ? '<br><small class="sub">' + esc(b.notes) + '</small>' : '') + '</span>' +
    '<span class="badge ' + (BN_CLS[b.status] || "") + '" style="margin:0;flex:none">' + esc((BN_ST[b.status] || b.status) + pct) + '</span></div>';
  if (b.status === "awaiting_accountant") {
    if (mode === "accountant") {
      h += '<div class="bp"><div class="g2"><input id="bp-pct-' + I + '" class="ltr" inputmode="decimal" placeholder="درصد پاداش"><input id="bp-meth-' + I + '" placeholder="روش پرداخت"></div>' +
        '<div id="bp-res-' + I + '"></div>' +
        '<div class="g2"><button type="button" class="mini" data-act="bpreview" data-id="' + I + '">محاسبه</button><button type="button" class="mini" data-act="bppay" data-id="' + I + '" data-org="' + O + '">پرداخت</button></div>' +
        '<button type="button" class="mini" style="margin-top:6px" data-act="bptier" data-id="' + I + '">پیشنهاد پلکانی</button>' +
        '<button type="button" class="link" style="margin-top:0" data-act="bpcancel" data-id="' + I + '" data-org="' + O + '">لغو این پاداش</button></div>';
    } else {
      h += '<div class="bp"><button type="button" class="mini" data-act="bpcancel" data-id="' + I + '" data-org="' + O + '">لغو پاداش</button></div>';
    }
  }
  return h + '</div>';
}

/* حسابدار */
async function loadAccountant(orgId){
  const el = $("acc-" + orgId);
  if (!el) return;
  const [c, bn, cp] = await Promise.all([
    loadBonusCtx(orgId, false),
    fetchBonuses(orgId),
    sb.from("commission_payments").select(CP_COLS).eq("workspace_type", "organization").eq("organization_id", orgId)
      .order("created_at", { ascending: false }).limit(20)
  ]);
  const names = {}, brn = {};
  c.sellers.forEach(s => { names[s.membership_id] = s.full_name; s.branches.forEach(b => brn[b.id] = b.name); });
  const list = bn.data || [];
  const wait = list.filter(b => b.status === "awaiting_accountant");
  const done = list.filter(b => b.status !== "awaiting_accountant");
  const w = bn.error ? '<div class="sub">خطا در خواندن پاداش‌ها</div>' : (wait.length ? wait.map(b => bnRow(b, c, "accountant", orgId)).join("")
    : '<div class="sub">پاداش در انتظاری نیست. وقتی مدیر پاداشی ثبت کند، اینجا می‌آید و شما درصد را وارد و پرداخت می‌کنید.</div>');
  const d = done.length ? done.map(b => bnRow(b, c, "view", orgId)).join("") : '<div class="sub">هنوز موردی رسیدگی نشده است.</div>';
  const p = (cp.data && cp.data.length) ? cp.data.map(x => cpRow(x, names, brn, null)).join("") : '<div class="sub">هنوز پرداختی ثبت نشده است.</div>';
  el.innerHTML = acc("bnw-" + orgId, "پاداش‌های در انتظار محاسبه", w, { open: true, count: wait.length, hot: wait.length > 0 }) +
    acc("bnd-" + orgId, "پاداش‌های رسیدگی‌شده", d) +
    acc("cph-" + orgId, "پرداخت‌های ثبت‌شده", p);
}

/* مدیر بخش / سرپرست */
async function loadManager(orgId){
  const el = $("mgr-" + orgId);
  if (!el) return;
  const [c, bn] = await Promise.all([loadBonusCtx(orgId, false), fetchBonuses(orgId)]);
  const list = bn.data || [], wait = list.filter(b => b.status === "awaiting_accountant").length;
  const body = '<div class="sub">پاداش را شما ثبت می‌کنید؛ درصد را حسابدار حساب و پرداخت می‌کند.</div>' + bonusForm(orgId) +
    '<div class="org-sub">پاداش‌های ثبت‌شده</div>' + (list.length ? list.map(b => bnRow(b, c, "view", orgId)).join("") : '<div class="sub">هنوز پاداشی ثبت نشده است.</div>');
  el.innerHTML = acc("mgr-" + orgId, "پاداش دادن به مشاوران فروش", body, { count: wait });
  fillBonusBranches(orgId);
}

function orgCardsHtml(data){
  const isMgr = r => r === "branch_manager" || r === "area_manager";
  return data.map(m => {
    const ok = m.status === "approved", r = m.role, O = esc(m.organization_id), M = esc(m.membership_id);
    let inner = "";
    if (m.status === "pending") inner = '<div class="sub" style="margin-top:8px">درخواست شما ارسال شده؛ منتظر تأیید مدیر سازمان باشید.</div>';
    if (ok && r === "organization_admin") {
      inner = '<div class="org-sub">کد دعوت (به مشاوران فروش بدهید)</div><div class="code-row"><div class="code-box">' + esc(m.invite_code) + '</div><button type="button" class="mini" data-act="copycode" data-code="' + esc(m.invite_code) + '">کپی</button></div>' +
        '<div id="adm-' + O + '"></div><div id="sum-' + O + '"></div><div id="rep-' + O + '"></div><div id="ops-' + O + '"></div><div id="mine-' + M + '"></div>';
    } else if (ok && r === "accountant") {
      inner = '<div id="rep-' + O + '"></div><div id="acc-' + O + '"></div><div id="ops-' + O + '"></div>';
    } else if (ok) {
      inner = (r === "seller" ? '<div id="cpm-' + M + '"></div>' : '') +
        (isMgr(r) ? '<div id="bsum-' + O + '"></div><div id="mgr-' + O + '"></div><div id="ops-' + O + '"></div>' : '') +
        '<div id="mine-' + M + '"></div>';
    }
    if (ok && r !== "accountant") inner += '<div id="rk-' + O + '"></div>';
    return '<div class="glass panel org-card"><div class="oh"><div class="oh-av">' + esc((m.organization_name || "؟").trim().charAt(0)) + '</div>' +
      '<div class="oh-b"><h2>' + esc(m.organization_name) + '</h2><span class="rolechip">' + esc(ROLE_FA[r] || r) + '</span><span class="badge">ارز: ریال</span></div>' +
      '<span class="badge ' + esc(m.status) + '" style="margin:0">' + esc(ST_FA[m.status] || m.status) + '</span></div>' + inner + '</div>';
  }).join("");
}
let ORG_T = 0;
function loadOrgSoft(){ if (ORG_T && Date.now() - ORG_T < 45000 && $("org-list").children.length) return; return loadOrg(); }
async function loadOrg(){
  if (!sb) return noSb();
  const box = $("org-list");
  if (!$("nm-in").value && USER) $("nm-in").value = (USER.user_metadata && USER.user_metadata.full_name) || "";
  if (!box.children.length && USER) {   /* نمایش فوری از حافظه‌ی گوشی تا جواب سرور برسد */
    const c = store(() => JSON.parse(localStorage.getItem("my_orgs_" + USER.id) || "null"));
    if (c && c.length) { try { box.innerHTML = orgCardsHtml(c); box.dataset.sig = JSON.stringify(c); } catch (e) {} }
  }
  const { data, error } = await myMem(true);
  if (error) { if (!box.children.length) box.innerHTML = '<div class="empty glass">خطا در خواندن سازمان‌ها</div>'; return; }
  store(() => localStorage.setItem("my_orgs_" + USER.id, JSON.stringify(data || [])));
  try { orgHero(data || []); } catch (e) {}
  if (!data || !data.length) { box.innerHTML = '<div class="empty glass">هنوز عضو هیچ سازمانی نیستید.</div>'; $("org-more").open = true; return; }
  const isMgr = r => r === "branch_manager" || r === "area_manager";
  const sig = JSON.stringify(data);
  if (box.dataset.sig !== sig) { box.innerHTML = orgCardsHtml(data); box.dataset.sig = sig; }   /* بدون تغییر: صفحه پاک نمی‌شود */
  ORG_T = Date.now();
  refreshWhere(data);
  window.HZ_ROLES = data.filter(m => m.status === "approved").map(m => m.role); try { hzRender(); } catch (e) {}
  await Promise.all(data.filter(m => m.status === "approved").map(m => {
    const r = m.role, t = [];
    if (r !== "accountant") { t.push(loadMine(m)); t.push(loadRank(m)); }
    if (r === "seller") t.push(loadCpMine(m));
    if (r === "organization_admin" || r === "accountant" || isMgr(r)) t.push(loadOps(m));
    if (isMgr(r)) { t.push(loadBranchSum(m.organization_id)); t.push(loadManager(m.organization_id)); }
    if (r === "organization_admin" || r === "accountant") t.push(loadReport(m));
    if (r === "accountant") t.push(loadAccountant(m.organization_id));
    if (r === "organization_admin") { t.push(loadSum(m.organization_id)); t.push(loadAdmin(m.organization_id)); }
    return Promise.all(t);
  }));
}

function refreshOrgSection(orgId){
  if ($("adm-" + orgId)) return loadAdmin(orgId);
  if ($("acc-" + orgId)) return loadAccountant(orgId);
  if ($("mgr-" + orgId)) return loadManager(orgId);
}

