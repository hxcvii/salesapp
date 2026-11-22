
/* ===== v65: ویرایش فروش (مخصوصاً عوض‌کردن بخش) =====
   فروشنده تا ۲۴ ساعت بعد از ثبت می‌تواند فروش سازمانیِ خودش را باز کند و بخش، کالا و قیمت را درست کند.
   سرور (sql/v65-edit-org-sale.sql، تابع edit_org_sale) قانون‌ها را نگه می‌دارد: فقط ثبت‌کننده، ۲۴ ساعت،
   بدون فاکتور، بدون مرجوعی، دوره‌ی مالی باز. فروش شخصی مثل قبل ویرایش می‌شود.
   اتصال‌ها: eo65Tag (نشان بخش در لیست)، eo65Save (از دکمه‌ی ذخیره)، دور زدن editSale، رها کردن صفحه = انصراف */
(function(){
"use strict";
const el = id => document.getElementById(id);
const DAY = 24 * 3600 * 1000;
const BR = {}, LOADING = {};
const ORDER = ["مردانه", "بچگانه", "کیف", "زنانه", "جوراب"];
const nz = t => String(t || "").replace(/ي/g, "ی").replace(/ك/g, "ک");
const rank = n => { const i = ORDER.findIndex(k => nz(n).includes(k)); return i < 0 ? 99 : i; };
let CHOSEN = null, PRE = null;

function names(){
  const m = {};
  Object.keys(BR).forEach(o => BR[o].forEach(b => { m[b.id] = b.name; }));
  try { Object.keys(MY_BR || {}).forEach(k => (MY_BR[k] || []).forEach(b => { if (!m[b.id]) m[b.id] = b.name; })); } catch (e) {}
  return m;
}
const brName = id => (id ? (names()[id] || "") : "");
function loadBr(orgId){
  if (!orgId || !sb || BR[orgId]) return Promise.resolve();
  if (LOADING[orgId]) return LOADING[orgId];
  LOADING[orgId] = (async () => {
    try {
      const r = await sb.from("branches").select("id,name").eq("organization_id", orgId);
      if (!r.error) { BR[orgId] = r.data || []; try { render(); } catch (e) {} try { renderListOnly(); } catch (e) {} }
    } catch (e) {} finally { delete LOADING[orgId]; }
  })();
  return LOADING[orgId];
}

/* نشان کنار هر فروش در لیست: «بخش زنانه» و «ویرایش‌شده» */
window.eo65Tag = function(s){
  let t = "";
  if (s._org && s.branch_id) {
    const n = brName(s.branch_id);
    if (n) t += " · بخش " + n + (s.is_temp_branch ? " (موقت)" : "");
    else if (s.organization_id) loadBr(s.organization_id);
  }
  if (s.edited_at) t += " · ویرایش‌شده";
  return t;
};

/* آیا این فروش الان قابل ویرایش است؟ true یا متن علت */
window.eo65Can = function(s){
  if (!s._org) return true;
  if (s._mgr) return navigator.onLine ? true : "ویرایش فروش سازمانی به اینترنت نیاز دارد.";   /* v66: مدیریت محدودیت ۲۴ ساعت ندارد؛ سرور قانون‌ها را نگه می‌دارد */
  if (s._pending) return "این فروش هنوز به سرور نرسیده؛ چند لحظه بعد دوباره امتحان کن.";
  if (!s.created_at || Date.now() - new Date(s.created_at).getTime() > DAY) return "فروش سازمانی فقط تا ۲۴ ساعت بعد از ثبت قابل ویرایش است.";
  if (s.invoice_no) return "برای این فروش فاکتور صادر شده و قابل ویرایش نیست.";
  if (typeof REF !== "undefined" && REF[s.id] && (REF[s.id].r || REF[s.id].p)) return "این فروش مرجوعی یا تعویض دارد و قابل ویرایش نیست.";
  if (!navigator.onLine) return "ویرایش فروش سازمانی به اینترنت نیاز دارد.";
  return true;
};

function eo65Err(e){
  const m = String((e && e.message) || e || "");
  if (/Edit window/i.test(m)) return "فقط تا ۲۴ ساعت بعد از ثبت می‌شود فروش را ویرایش کرد.";
  if (/has a return/i.test(m)) return "این فروش مرجوعی دارد و قابل ویرایش نیست.";
  if (/Invoice already/i.test(m)) return "برای این فروش فاکتور صادر شده و قابل ویرایش نیست.";
  if (/Period is closed/i.test(m)) return "دوره‌ی مالی این فروش بسته شده و قابل ویرایش نیست.";
  if (/Only the seller/i.test(m)) return "فقط خودِ ثبت‌کننده‌ی فروش می‌تواند آن را ویرایش کند.";
  if (/Not authorized for target/i.test(m)) return "این بخش جزو بخش‌های تو نیست؛ فقط مدیر سازمان می‌تواند فروش را به آن منتقل کند.";
  if (/Accounting only/i.test(m)) return "ویرایش فروش و فاکتور فقط برای مدیر سازمان و حسابدار است.";
  if (/Not authorized/i.test(m)) return "این فروش در محدوده‌ی مدیریت تو نیست.";
  if (/below refunds/i.test(m)) return "مبلغ تازه نمی‌تواند از مرجوعی‌های تأییدشده‌ی این فروش کمتر باشد.";
  if (/do not match/i.test(m)) return "جمع اقلام با مبلغ نمی‌خواند؛ صفحه را دوباره باز کن و ویرایش را از اول انجام بده.";
  if (/void/i.test(m)) return "این فروش ابطال شده است.";
  if (/Invalid section/i.test(m)) return "بخش انتخاب‌شده درست نیست.";
  if (/Invalid phone/i.test(m)) return "شماره‌ی موبایل مشتری باید مثل ۰۹۱۲۱۲۳۴۵۶۷ باشد.";
  if (/Invalid name/i.test(m)) return "نام مشتری حداکثر ۸۰ حرف باشد.";
  if (/Reason required/i.test(m)) return "دلیل ویرایش را بنویس (حداقل ۳ حرف).";
  return "ویرایش فروش ناموفق بود: " + m;
}

function clearUI(){
  ["eo-bar", "eo-wrap"].forEach(i => { const e = el(i); if (e) e.remove(); });
  const p = el("p-add"); if (p) p.classList.remove("eo-on");
  CHOSEN = null; PRE = null;
}
/* فرم را مثل بعد از یک ثبت موفق خالی می‌کند */
function resetForm(){
  clearUI();
  $("s-amount").value = ""; $("s-desc").value = ""; $("s-cph").value = ""; $("s-cust").value = ""; $("cu-hint").textContent = ""; $("items").innerHTML = "";
  EDIT_ORIG = null; EDITING = null;
  if (smode === "detail") addItem();
  recalc();
  $("save").textContent = "ثبت فروش"; $("save").classList.remove("cancel-edit"); $("save").disabled = false;
}
const cancelEdit = () => { if (EDITING) resetForm(); };

/* v69: مشتری فروش در فرم ویرایش پر می‌شود (تلفن و نام قابل ویرایش‌اند) */
const phNorm = v => digitsEn(v).replace(/^(\+98|0098)/, "0");
function prefillCust(s){
  const c = s._cust || (typeof CUST_MAP !== "undefined" && CUST_MAP[s.customer_id]) || null;
  PRE = { name: (c && c.name) || "", phone: (c && c.phone) || "" };
  $("s-cust").value = PRE.name; $("s-cph").value = PRE.phone;
  const b = el("cu-box"); if (b) b.open = !!c;
}
/* null = تغییری نکرده (سرور مشتری فعلی را نگه می‌دارد) */
function custFromForm(){
  const name = ($("s-cust").value || "").trim(), phone = phNorm($("s-cph").value);
  if (PRE && name === PRE.name && phone === phNorm(PRE.phone)) return null;
  if (!name && !phone) return null;
  if (phone && !/^09\d{9}$/.test(phone)) { say("شماره‌ی موبایل باید مثل ۰۹۱۲۱۲۳۴۵۶۷ باشد."); throw new Error("bad phone"); }
  return { name, phone };
}
/* v69: هر ویرایش مدیریتی دلیل می‌خواهد و به فروشنده اعلان می‌رود (سرور هم اجباری می‌کند) */
async function askReason(EO){
  const inv = !!EO.invoice_no;
  for (;;) {
    const v = await UI.prompt(inv ? "شماره‌ی فاکتور همان می‌ماند و این ویرایش به‌عنوان اصلاحیه ثبت می‌شود. دلیل را بنویس؛ برای فروشنده اعلان می‌رود." : "دلیل ویرایش را بنویس؛ برای فروشنده اعلان می‌رود.", "", { title: inv ? "دلیل فاکتور اصلاحی" : "دلیل ویرایش", ph: "مثلاً: کالا اشتباه ثبت شده بود", ok: "ذخیره" });
    if (v == null) return null;
    const t = String(v).trim();
    if (t.length >= 3 && t.length <= 300) return t;
    say("دلیل را بنویس (حداقل ۳ حرف، حداکثر ۳۰۰).");
  }
}

async function showUI(s){
  clearUI();
  const top = document.querySelector("#p-add .panel .pg-top"); if (!top) return;
  const bar = document.createElement("div"); bar.id = "eo-bar"; bar.setAttribute("role", "status");
  bar.innerHTML = '<div><b>✏️ ' + (s._mgr ? (s.invoice_no ? "فاکتور اصلاحی (فاکتور شماره " + Number(s.invoice_no).toLocaleString("fa-IR") + ")" : "ویرایش فروش (حسابداری)") : "ویرایش فروش") + '</b><small>' + esc((s._seller ? s._seller + " · " : "") + (s.description || "")) + '</small></div><button type="button" id="eo-cancel">انصراف</button>';
  top.insertAdjacentElement("afterend", bar);
  el("eo-cancel").onclick = () => { const back = s._mgr ? "org" : "list"; cancelEdit(); setPage(back); };
  prefillCust(s);
  if (!s._org) return;
  el("p-add").classList.add("eo-on");
  CHOSEN = s.branch_id || null;
  await loadBr(s.organization_id);
  let list = (BR[s.organization_id] || []).slice().sort((a, b) => rank(a.name) - rank(b.name));
  if (s._mgr) {   /* v66: مدیر سازمان همه‌ی بخش‌ها؛ سرپرست و مدیر بخش فقط بخش‌های خودشان (سرور هم همین را می‌سنجد) */
    const mm = (typeof MY_ORGS !== "undefined" && MY_ORGS || []).find(x => x.organization_id === s.organization_id);
    if (mm && mm.role !== "organization_admin" && mm.role !== "accountant") { const ok = new Set(((typeof MY_BR !== "undefined" && MY_BR && MY_BR[mm.membership_id]) || []).map(b => b.id)); list = list.filter(b => ok.has(b.id) || b.id === s.branch_id); }
  }
  if (!list.length || !el("eo-bar") || EDITING !== s.id) return;
  const own = s._mgr ? new Set(list.map(b => b.id)) : new Set(((typeof MY_BR !== "undefined" && MY_BR && MY_BR[s.membership_id]) || []).map(b => b.id));
  const w = document.createElement("div"); w.id = "eo-wrap";
  bar.insertAdjacentElement("afterend", w);
  const paint = () => {
    const mine = own.has(CHOSEN);
    w.innerHTML = '<p class="eo-p">این فروش در کدام بخش ثبت شود؟ اگر بخش اشتباه است، بخش درست را بزن.</p>' +
      '<div class="eo-chips" role="radiogroup" aria-label="بخش فروش">' +
      list.map(b => '<button type="button" role="radio" aria-checked="' + (b.id === CHOSEN ? "true" : "false") + '" class="eo-chip' + (b.id === CHOSEN ? " on" : "") + '" data-id="' + esc(b.id) + '">' + esc(b.name) + (own.has(b.id) ? "" : "<small>موقت</small>") + "</button>").join("") + "</div>" +
      (CHOSEN && !mine && own.size ? '<p class="eo-note">این بخش جزو بخش‌های خودت نیست؛ فروش «موقت» ثبت می‌شود و به نام خودت می‌ماند.</p>' : "");
  };
  w.onclick = ev => { const b = ev.target.closest("button[data-id]"); if (!b) return; CHOSEN = b.dataset.id; paint(); };
  paint();
}

/* ذخیره‌ی ویرایش فروش سازمانی (از دکمه‌ی «ذخیره تغییرات») */
window.eo65Save = async function(EO, amount, items, desc, cur){
  if (!navigator.onLine) return say("ویرایش فروش سازمانی به اینترنت نیاز دارد. وقتی وصل شدی دوباره امتحان کن.");
  let cust = null; try { cust = custFromForm(); } catch (e) { return; }
  let reason = null; if (EO._mgr) { reason = await askReason(EO); if (!reason) return; }
  const btn = $("save"); btn.disabled = true; btn.textContent = "در حال ذخیره…";
  const move = (CHOSEN && CHOSEN !== EO.branch_id) ? CHOSEN : null;
  let r;
  try {
    const args = { p_sale_id: EO.id, p_branch_id: move, p_description: desc, p_amount_minor: amount, p_customer: cust,
      p_items: items.map(i => ({ ...i, sale_id: EO.id, currency_code: cur })) };
    if (EO._mgr) args.p_reason = reason;
    r = await sb.rpc(EO._mgr ? "edit_org_sale_manager_v2" : "edit_org_sale_v2", args);   /* v69: دلیل (مدیریت) + مشتری */
  } catch (e) { r = { error: e }; }
  btn.disabled = false;
  if (r.error) { btn.textContent = "ذخیره تغییرات"; return say(eo65Err(r.error)); }
  const k = DATA.findIndex(x => x.id === EO.id);
  if (k > -1) DATA[k] = { ...DATA[k], description: desc, amount_minor: amount, gross_minor: amount, branch_id: move || DATA[k].branch_id, edited_at: new Date().toISOString() };
  const to = move ? brName(move) : "";
  const back = EO._mgr ? "org" : "list";
  resetForm();
  try { render(); } catch (e) {}
  setPage(back);
  say(to ? "✅ فروش به بخش «" + to + "» منتقل و ذخیره شد." : "✅ تغییرات فروش ذخیره شد.", "ok");
  try { await loadCustomers(); } catch (e) {}
  try { await loadList(); } catch (e) {}
  if (EO._mgr) { try { await loadOrg(); } catch (e) {} }
};

/* باز کردن ویرایش: اول بررسی، بعد فرم، بعد نوار و انتخاب بخش */
const _edit = window.editSale;
if (typeof _edit === "function") window.editSale = async function(s){
  const ok = window.eo65Can(s); if (ok !== true) return say(ok);
  await _edit.apply(this, arguments);
  try { if (EDITING && EDIT_ORIG && EDIT_ORIG.id === s.id) await showUI(s); } catch (e) {}
};

/* v66: ویرایش فروش توسط مدیریت — از پنل «فروش‌های سازمان». فروش را از سرور می‌خواند (دامنه‌ی دید مدیر)، همان فرم ویرایش را باز می‌کند */
async function mgEdit(id, btn){
  if (!sb) return noSb();
  if (EDITING) return say("اول ویرایش فعلی را ذخیره یا انصراف بده.");
  if (!navigator.onLine) return say("ویرایش فروش سازمانی به اینترنت نیاز دارد.");
  if (btn) btn.disabled = true;
  try {
    const r = await sb.rpc("org_sale_edit_data", { p_sale_id: id });   /* v67: فقط مدیر سازمان و حسابدار؛ سرور هم همین را می‌سنجد */
    if (r.error) return say(/Accounting only/i.test(r.error.message || "") ? eo65Err(r.error) : "خواندن این فروش ناموفق بود. دوباره امتحان کن.");
    if (!r.data || !r.data.sale) return say("خواندن این فروش ناموفق بود. دوباره امتحان کن.");
    const x = r.data.sale;
    if (x.status !== "completed") return say("این فروش ابطال شده است.");
    const op = (typeof OPS !== "undefined" && OPS[id]) || {};
    const s = { ...x, _org: true, _mgr: true, _f: 1, gross_minor: x.amount_minor, _seller: op.seller_name || "", _items: r.data.items || [], _cust: r.data.customer || null };
    if (Number(op.refunded_minor) > 0 && typeof say === "function") say("این فروش مرجوعی دارد؛ مبلغ تازه نباید از مرجوعی کمتر شود.");
    await window.editSale(s);
  } catch (e) { say("ویرایش فروش ناموفق بود: " + ((e && e.message) || e)); }
  finally { if (btn) btn.disabled = false; }
}
const ol = el("org-list");
if (ol) ol.addEventListener("click", ev => { const b = ev.target.closest("[data-mge]"); if (b) { ev.preventDefault(); mgEdit(b.dataset.mge, b); } });

/* اگر وسط ویرایش از صفحه‌ی ثبت بیرون رفت (برگشت گوشی، منوی پایین…)، ویرایش لغو می‌شود تا فروش بعدی روی این فروش ننشیند */
const pa = el("p-add");
if (pa) {
  let vis = !pa.classList.contains("hide");
  new MutationObserver(() => { const v = !pa.classList.contains("hide"); if (vis && !v && EDITING) cancelEdit(); vis = v; })
    .observe(pa, { attributes: true, attributeFilter: ["class"] });
}
})();
