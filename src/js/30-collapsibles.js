/* ===== بخش‌های جمع‌شونده ===== */
const OPEN = new Set(), OPEN_SEEN = new Set();
const ACC_IC = {mem:["c1",'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c2 .7 3.5 2.4 3.5 5"/></svg>'],brs:["c2",'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg>'],bon:["c3",'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="5" rx="1.5"/><path d="M12 8v13M5 13v8h14v-8"/><path d="M12 8C9 8 7.5 7 7.5 5.5S10 3 12 8zM12 8c3 0 4.5-1 4.5-2.5S14 3 12 8z"/></svg>'],pay:["c4",'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 15h3"/></svg>'],sum:["c5",'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>'],mine:["c1",'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>'], bsum:["c5",'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>']};
function accIc(key){ const a = ACC_IC[String(key).split("-")[0]] || ["c1", '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/></svg>']; return '<i class="ai ' + a[0] + '">' + a[1] + '</i>'; }
function orgHero(list){
  const ok = list.filter(x => x.status === "approved"), pen = list.filter(x => x.status === "pending").length;
  const ord = ["organization_admin", "area_manager", "branch_manager", "accountant", "seller"];
  const top = ord.find(r => ok.some(x => x.role === r));
  $("og-n").textContent = list.length.toLocaleString("fa-IR");
  $("og-a").textContent = ok.length.toLocaleString("fa-IR");
  $("og-p").textContent = pen.toLocaleString("fa-IR");
  $("og-r").textContent = top ? ROLE_FA[top] : "—";
}
function acc(key, title, body, o){
  o = o || {};
  if (!OPEN_SEEN.has(key)) { OPEN_SEEN.add(key); if (o.open) OPEN.add(key); }
  const cnt = o.count ? '<span class="cnt' + (o.hot ? ' hot' : '') + '">' + Number(o.count).toLocaleString("fa-IR") + '</span>' : '';
  return '<details class="acc" data-key="' + esc(key) + '"' + (OPEN.has(key) ? ' open' : '') + '><summary>' + accIc(key) + '<span>' + esc(title) + '</span>' + cnt + '</summary><div class="acc-b">' + body + '</div></details>';
}
$("org-list").addEventListener("toggle", ev => {
  const d = ev.target, k = d && d.dataset && d.dataset.key;
  if (!k) return;
  if (d.open) OPEN.add(k); else OPEN.delete(k);
}, true);

async function loadMine(m){
  const el = $("mine-" + m.membership_id);
  if (!el) return;
  const key = "mine-" + m.membership_id;
  const { data, error } = await sb.from("sales")
    .select("id,description,amount_minor,currency_code,sold_at")
    .eq("workspace_type", "organization").eq("membership_id", m.membership_id)
    .order("sold_at", { ascending: false }).limit(10);
  if (error) { el.innerHTML = acc(key, "فروش‌های من", '<div class="sub">خطا در خواندن فروش‌های سازمانی</div>'); return; }
  const body = (data && data.length) ? data.map(x => slCard(x.description, money(x.amount_minor, x.currency_code), [{ t: fdt(x.sold_at), c: "d" }],
      '<button type="button" class="mini" data-ret="' + esc(x.id) + '">مرجوعی</button>')).join("")
    : '<div class="sub">هنوز فروشی در این سازمان ثبت نکرده‌اید. از دکمه + استفاده کنید.</div>';
  el.innerHTML = acc(key, "فروش‌های من در این سازمان", body, { count: data ? data.length : 0 });
}

async function loadBranchSum(orgId){
  const el = $("bsum-" + orgId);
  if (!el) return;
  const key = "bsum-" + orgId;
  const _r = await sb.rpc("branch_sales_summary", { p_organization_id: orgId, p_from: jalaliInfo().start.toISOString() });
  const data = _r.error ? null : mergeSum(_r.data), error = _r.error;
  if (error) { el.innerHTML = acc(key, "فروش بخش‌های من", '<div class="sub">خطا در خواندن گزارش بخش</div>'); return; }
  const body = (data && data.length) ? data.map(x => '<div class="mem"><span>' + esc(x.full_name || "بدون نام") + '<br><small class="sub">' + esc(x.branch_name) + ' · ' + Number(x.sales_count).toLocaleString("fa-IR") + ' فروش</small></span><b>' + esc(fmt(Number(x.total_minor), x.currency_code)) + ' ' + esc(CUR_FA[x.currency_code] || x.currency_code) + '</b></div>').join("")
    : '<div class="sub">در این ماه هنوز فروشی در بخش‌های شما ثبت نشده است.</div>';
  el.innerHTML = acc(key, "فروش بخش‌های من در " + jalaliInfo().name + " ماه", body, { open: true });
}

async function loadSum(orgId){
  const el = $("sum-" + orgId);
  if (!el) return;
  const key = "sum-" + orgId;
  const _r = await sb.rpc("org_sales_summary", { p_organization_id: orgId, p_from: jalaliInfo().start.toISOString() });
  const data = _r.error ? null : mergeSum(_r.data), error = _r.error;
  if (error) { el.innerHTML = acc(key, "گزارش فروش اعضا", '<div class="sub">خطا در خواندن گزارش</div>'); return; }
  const body = (data && data.length) ? data.map(x => '<div class="mem"><span>' + esc(x.full_name || "بدون نام") + '<br><small class="sub">' + Number(x.sales_count).toLocaleString("fa-IR") + ' فروش</small></span><b>' + esc(fmt(Number(x.total_minor), x.currency_code)) + ' ' + esc(CUR_FA[x.currency_code] || x.currency_code) + '</b></div>').join("")
    : '<div class="sub">در این ماه هنوز فروشی ثبت نشده است.</div>';
  let fc = "";
  try {
    const ji = jalaliInfo(), tot = (data || []).filter(x => x.currency_code === "IRR").reduce((a, x) => a + Number(x.total_minor || 0), 0);
    const el_d = Math.max(1, Math.ceil((Date.now() - ji.start.getTime()) / 864e5));
    if (tot > 0 && el_d >= 3) fc = '<div class="fcast">📈 با این روند، پایان ماه حدود <b>' + esc(fmt(Math.round(tot / el_d * ji.len), "IRR")) + '</b> ریال فروش خواهید داشت.</div>';
  } catch (e) {}
  el.innerHTML = acc(key, "فروش اعضا در " + jalaliInfo().name + " ماه", body + fc);
}

