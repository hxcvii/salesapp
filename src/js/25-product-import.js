/* ===== وارد کردن لیست محصولات از اکسل یا CSV ===== */
const XL_COLS = {
  code: ["barcode", "code", "sku", "کد", "بارکد", "کدمحصول", "کدکالا", "کدکالا"],
  name: ["name", "product", "title", "نام", "نامکالا", "ناممحصول", "عنوان", "کالا", "محصول"],
  desc: ["description", "desc", "توضیح", "توضیحات", "مشخصات", "تعریف", "شرح"],
  price: ["price", "قیمت", "قیمتواحد", "فی", "مبلغ"]
};
const xlNorm = v => String(v == null ? "" : v).replace(/[\s\u200c_\-]/g, "").toLowerCase();
async function xlLoad(){
  if (window.XLSX) return;
  await new Promise((ok, no) => { const el = document.createElement("script"); el.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; el.onload = ok; el.onerror = no; document.head.appendChild(el); });
}
function xlParse(rows){
  rows = rows.filter(r => r && r.some(c => String(c == null ? "" : c).trim() !== ""));
  if (!rows.length) return [];
  const head = rows[0].map(xlNorm), at = {};
  Object.keys(XL_COLS).forEach(k => { const i = head.findIndex(h => XL_COLS[k].some(w => h === w || (h && h.includes(w)))); if (i >= 0) at[k] = i; });
  let body = rows;
  if (at.code != null && at.name != null) body = rows.slice(1); else { at.code = 0; at.name = 1; at.desc = 2; at.price = 3; }
  const out = [], seen = new Set();
  body.slice(0, 5000).forEach(r => {
    const code = scanClean(r[at.code]), name = String(r[at.name] == null ? "" : r[at.name]).trim();
    if (!code || !name || seen.has(code)) return;
    seen.add(code);
    const pv = at.price != null && r[at.price] !== "" && r[at.price] != null ? num(String(r[at.price]).replace(/[,٬،\s]/g, "")) : NaN;
    out.push({ code, name: name.slice(0, 200), desc: String(at.desc != null && r[at.desc] != null ? r[at.desc] : "").trim().slice(0, 300), price: pv >= 0 ? toMinor(pv) : null });
  });
  return out;
}
function xlConfirm(list){
  scanClose();
  const o = document.createElement("div"); o.id = "scan-ov"; o.className = "scan-ov";
  const fa = n => n.toLocaleString("fa-IR");
  const unitNm = unitName(UNIT);
  o.innerHTML = '<div class="card"><b>' + fa(list.length) + ' محصول خوانده شد</b>' +
    '<div style="font-size:.8rem;color:var(--mute);margin-top:6px">نمونه: ' + list.slice(0, 3).map(x => x.name).join("، ") + '</div>' +
    '<div style="font-size:.8rem;color:var(--mute);margin-top:6px">قیمت‌ها به‌عنوان «' + unitNm + '» (واحد فرم فروش) خوانده شدند. کد تکراری یک‌بار حساب می‌شود.</div>' +
    '<div class="row"><button id="xl-ok" class="btn" type="button">ذخیره در کاتالوگ</button><button id="xl-no" class="mini" type="button">انصراف</button></div></div>';
  document.body.appendChild(o);
  $("xl-no").onclick = scanClose;
  $("xl-ok").onclick = async () => {
    $("xl-ok").disabled = true; $("xl-ok").textContent = "در حال ذخیره…";
    const m = store(() => JSON.parse(localStorage.getItem(scanKey()) || "{}")) || {};
    list.forEach(x => { m[x.code] = { name: x.name, desc: x.desc, price: x.price }; });
    store(() => localStorage.setItem(scanKey(), JSON.stringify(m)));
    let cloud = true;
    for (let i = 0; i < list.length; i += 200) {
      try {
        if (!WS) { cloud = false; break; }
        const { error } = await sb.from("catalog_items").upsert(list.slice(i, i + 200).map(x => scanRow(x.code, x)), { onConflict: "seller_workspace_id,sku" });
        if (error) { cloud = false; break; }
      } catch (e) { cloud = false; break; }
    }
    scanClose();
    say(fa(list.length) + " محصول ذخیره شد" + (cloud ? "." : " (فقط روی این گوشی؛ ذخیره در سرور انجام نشد)."), "ok");
  };
}
$("xl-btn").onclick = () => $("xl-file").click();
$("xl-file").onchange = async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
  say("در حال خواندن فایل…", "ok");
  try {
    await xlLoad();
    const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
    const list = xlParse(rows);
    if (!list.length) { say("محصولی پیدا نشد. ستون‌های «کد» و «نام» لازم‌اند.", "err"); return; }
    say("");
    xlConfirm(list);
  } catch (err) { say("فایل خوانده نشد. اینترنت و فرمت (xlsx یا csv) را چک کن.", "err"); }
};

async function accSummary(list){
  const box = $("acc-sum"); if (!box) return;
  box.classList.add("hide"); box.innerHTML = "";
  const accs = (list || []).filter(m => m.status === "approved" && m.role === "accountant");
  if (!accs.length) return;
  let bonus = 0, conf = 0;
  try {
    for (const m of accs) {
      const [b, p] = await Promise.all([
        fetchBonuses(m.organization_id),
        sb.from("commission_payments").select("id", { count: "exact", head: true }).eq("organization_id", m.organization_id).eq("workspace_type", "organization").eq("payment_status", "pending")
      ]);
      bonus += (b.data || []).filter(x => x.status === "awaiting_accountant").length; conf += p.count || 0;
    }
  } catch (e) { return; }
  box.innerHTML = '<div class="glass accs"><h3>خلاصه‌ی حسابدار</h3><div class="g"><div><b>' + bonus.toLocaleString("fa-IR") + '</b><span>پاداش در انتظار محاسبه</span></div><div><b>' + conf.toLocaleString("fa-IR") + '</b><span>پرداخت منتظر تأیید دریافت</span></div></div><button type="button" class="btn" id="acc-go">رفتن به پنل حسابدار</button></div>';
  box.classList.remove("hide");
  $("acc-go").onclick = () => { setPage("org"); loadOrg(); };
}
