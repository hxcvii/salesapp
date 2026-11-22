
/* ===== v69: درخواست اصلاح، تعویض کالا، فاکتور اصلاحی، دلیل ویرایش =====
   سمت سرور از قبل روی دیتابیس هست (مایگریشن v68_exchange_fixes_gate_settings و v69_exchange؛ مرجع: sql/v69-REFERENCE-fixes-exchange.sql).
   این فایل فقط کلاینت است:
   - «⋯» کنار هر فروش سازمانی: افزودن قلم / تعویض کالا / درخواست اصلاح
   - تعویض: request/exchange_sale (مرجوعی کالای قدیمی + فروش کالای جدید + اختلاف قیمت، یک تراکنش)
   - درخواست اصلاح: request_sale_fix ← حسابدار/مدیر در پنل «درخواست‌های اصلاح» ویرایش می‌کند یا رد می‌کند
   - ویرایش مدیریتی (edit_org_sale_manager_v2) و ویرایش فروشنده (edit_org_sale_v2) در 76-v65-edit-sale.js */
(function(){
"use strict";
const fa = n => Number(n || 0).toLocaleString("fa-IR");
const FX_ST = { open: "باز", done: "انجام‌شد", rejected: "ردشد" };
const FX_C = { open: "wt", done: "ok", rejected: "r" };

function fxErr(e){
  const m = String((e && e.message) || e || "");
  if (/Request exists/i.test(m)) return "برای این فروش یک درخواست اصلاح باز وجود دارد.";
  if (/Reason required/i.test(m)) return "دلیل را بنویس (حداقل ۳ حرف).";
  if (/Request not open/i.test(m)) return "این درخواست دیگر باز نیست.";
  if (/Accounting only/i.test(m)) return "فقط مدیر سازمان و حسابدار می‌تواند به درخواست پاسخ بدهد.";
  if (/Not authorized/i.test(m)) return "این فروش در محدوده‌ی دسترسی تو نیست.";
  if (/Sale not found/i.test(m)) return "فروش پیدا نشد یا ابطال شده است.";
  if (/Exchange is for/i.test(m)) return "تعویض فقط برای فروش سازمانی است.";
  if (/No new items|Invalid new items/i.test(m)) return "کالای جدید را کامل وارد کن (نام، تعداد، قیمت).";
  if (/must be positive/i.test(m)) return "جمع کالای جدید باید بیشتر از صفر باشد.";
  if (/No items selected/i.test(m)) return "کالای برگشتی را انتخاب کن.";
  if (/Period is closed/i.test(m)) return "دوره‌ی مالی بسته شده است.";
  return "ناموفق بود: " + m;
}

/* ───────── درخواست اصلاح ───────── */
async function askText(msg, title, ph, ok, max){
  for (;;) {
    const v = await UI.prompt(msg, "", { title, ph, ok });
    if (v == null) return null;
    const t = String(v).trim();
    if (t.length >= 3 && t.length <= max) return t;
    say("متن را بنویس (حداقل ۳ حرف، حداکثر " + fa(max) + ").");
  }
}
async function requestFix(saleId){
  if (!sb) return noSb();
  if (!navigator.onLine) return say("درخواست اصلاح به اینترنت نیاز دارد.");
  const why = await askText("چه چیزی در این فروش باید اصلاح شود و چرا؟ حسابدار بررسی می‌کند و نتیجه به تو اعلان می‌شود.", "درخواست اصلاح", "مثلاً: کالا اشتباه ثبت شده بود", "ارسال", 500);
  if (!why) return;
  const r = await sb.rpc("request_sale_fix", { p_sale_id: saleId, p_reason: why });
  if (r.error) return say(fxErr(r.error));
  say("✅ درخواست اصلاح برای حسابداری ارسال شد؛ نتیجه اعلان می‌شود.", "ok");
  try { if (MY_ORGS.length) loadOrg(); } catch (e) {}
}

function fixHtml(O, list, canEd){
  const open = list.filter(x => x.status === "open").length;
  const body = list.length ? list.map(x => slCard(x.description, money(x.amount_minor, "IRR"), [
      { t: FX_ST[x.status] || x.status, c: FX_C[x.status] || "" },
      { t: x.mine ? "درخواست من" : (x.requester_name || ""), c: "d" }, { t: fdt(x.created_at), c: "d" },
      x.invoice_no ? { t: "فاکتور " + fa(x.invoice_no), c: "i" } : null,
      { t: "دلیل: " + x.reason },
      x.resolve_note ? { t: "پاسخ: " + x.resolve_note, c: "d" } : null
    ], (x.status === "open" && canEd)
      ? '<button type="button" class="mini" data-mge="' + esc(x.sale_id) + '">' + (x.invoice_no ? "فاکتور اصلاحی" : "اصلاح") + '</button><button type="button" class="mini" data-fxr="' + esc(x.id) + '">رد</button>' : "")).join("")
    : '<div class="sub">درخواستی ثبت نشده است.</div>';
  return acc("fx-" + O, "درخواست‌های اصلاح", body, { count: open, hot: open > 0 && canEd, open: open > 0 && canEd });
}
window.v69FixHtml = fixHtml;

/* فروشنده‌ی ساده پنل مدیریتی ندارد؛ درخواست‌های خودش زیر «فروش‌های من» می‌آید */
async function mineFix(m){
  const el = $("mine-" + m.membership_id); if (!el || !sb) return;
  const r = await sb.rpc("list_sale_fixes", { p_org: m.organization_id });
  if (r.error || !r.data || !r.data.length) return;
  el.insertAdjacentHTML("beforeend", fixHtml(m.organization_id, r.data, false));
}
if (typeof loadMine === "function") {
  const _lm = loadMine;
  loadMine = async function(m){ const x = await _lm.apply(this, arguments); try { if (m && m.role === "seller") await mineFix(m); } catch (e) {} return x; };
}

/* ───────── تعویض کالا ───────── */
async function openExchange(saleId){
  if (!sb) return noSb();
  if (!navigator.onLine) return say("تعویض کالا به اینترنت نیاز دارد.");
  const r = await sb.rpc("return_context", { p_sale_id: saleId });
  if (r.error) return say("تعویض: " + fxErr(r.error));
  const c = r.data, items = c.items || [], hasItems = items.length > 0, un = unitName(UNIT);
  const rial = m => fmt(Math.round(m), "IRR") + " ریال" + (UNIT !== "IRR" ? " (= " + fmt(Math.round(m / unitF()), "IRR") + " " + un + ")" : "");
  const ov = document.createElement("div"); ov.className = "ov2 xc69";
  const back = hasItems ? items.map((it, i) => '<div class="rt-row"><div><b>' + esc(it.name) + '</b><small>قابل تعویض: ' + fa(it.remaining) + ' از ' + fa(it.qty) + ' · هر واحد ' + fmt(it.unit_refund, "IRR") + ' ریال</small></div><input class="ltr rt-q" type="number" inputmode="decimal" min="0" max="' + Number(it.remaining) + '" step="any" data-i="' + i + '" value="0" aria-label="تعداد برگشتی ' + esc(it.name) + '"></div>').join("")
    : '<div class="rt-row"><div><b>مبلغ کالای برگشتی (' + un + ')</b><small>این فروش قلم‌به‌قلم ثبت نشده؛ حداکثر ' + esc(rial(c.remaining_amount)) + '</small></div><input id="rt-amt" class="ltr" inputmode="decimal" aria-label="مبلغ برگشتی"></div>';
  ov.innerHTML = '<div class="sheet"><h2>تعویض کالا</h2><div class="sub">' + esc(c.description) + '</div>' +
    '<h3 class="xc-h">۱) کالایی که برمی‌گردد</h3>' + back +
    '<h3 class="xc-h">۲) کالای جدید</h3><div id="xc-new"></div><button type="button" id="xc-add" class="mini">+ کالای جدید</button>' +
    '<label for="xc-reason">دلیل تعویض</label><input id="xc-reason" maxlength="300" autocomplete="off" placeholder="مثلاً: سایز مناسب نبود">' +
    '<div class="xc-sum" id="xc-sum" role="status"></div>' +
    '<div class="row2"><button id="xc-ok" class="btn" type="button">ثبت تعویض</button><button id="xc-x" class="mini" type="button">انصراف</button></div></div>';
  document.body.appendChild(ov);
  const box = ov.querySelector("#xc-new");
  const addRow = () => {
    const d = document.createElement("div"); d.className = "xc-row";
    d.innerHTML = '<input class="xc-n" maxlength="120" autocomplete="off" placeholder="کد یا نام کالای جدید" aria-label="کالای جدید">' +
      '<div class="xc-line"><input class="ltr xc-q" inputmode="decimal" value="1" aria-label="تعداد"><input class="ltr xc-p" inputmode="decimal" placeholder="قیمت واحد (' + un + ')" aria-label="قیمت واحد"><button type="button" class="mini xc-d" aria-label="حذف این کالا">✕</button></div>';
    d.querySelector(".xc-d").onclick = () => { if (box.children.length > 1) { d.remove(); calc(); } };
    box.appendChild(d);
  };
  const read = () => {
    let refund = 0;
    if (hasItems) ov.querySelectorAll(".rt-q").forEach(q => { const it = items[+q.dataset.i]; refund += Math.round((num(q.value) || 0) * Number(it.unit_refund)); });
    else refund = toMinor(num(ov.querySelector("#rt-amt").value) || 0);
    let total = 0;
    box.querySelectorAll(".xc-row").forEach(d => { const q = num(d.querySelector(".xc-q").value) || 0, p = toMinor(num(d.querySelector(".xc-p").value) || 0); if (q > 0) total += Math.round(q * p); });
    return { refund, total, diff: total - refund };
  };
  function calc(){
    const x = read();
    ov.querySelector("#xc-sum").innerHTML = "کالای برگشتی: <b>" + esc(rial(x.refund)) + "</b><br>کالای جدید: <b>" + esc(rial(x.total)) + "</b><br>" +
      (x.total === 0 && x.refund === 0 ? "" : x.diff > 0 ? "مشتری باید <b>" + esc(rial(x.diff)) + "</b> بیشتر بپردازد." : x.diff < 0 ? "<b>" + esc(rial(-x.diff)) + "</b> به مشتری برگردانده شود." : "بدون اختلاف قیمت.");
  }
  addRow(); calc();
  ov.addEventListener("input", calc);
  ov.querySelector("#xc-add").onclick = () => { addRow(); calc(); };
  ov.querySelector("#xc-x").onclick = () => ov.remove();
  ov.addEventListener("click", e => { if (e.target === ov) ov.remove(); });
  ov.querySelector("#xc-ok").onclick = async () => {
    const back = [];
    if (hasItems) {
      for (const q of ov.querySelectorAll(".rt-q")) {
        const it = items[+q.dataset.i], v = num(q.value) || 0;
        if (v > Number(it.remaining) + 1e-9) return say("تعداد «" + it.name + "» بیشتر از قابل تعویض است.");
        if (v > 0) back.push({ sale_item_id: it.id, quantity: v, unit_refund_minor: Number(it.unit_refund) });
      }
    } else {
      const a = toMinor(num(ov.querySelector("#rt-amt").value) || 0);
      if (a > Number(c.remaining_amount)) return say("مبلغ بیشتر از مبلغ قابل برگشت است.");
      if (a > 0) back.push({ sale_item_id: null, quantity: 1, unit_refund_minor: a });
    }
    if (!back.length) return say("کالای برگشتی را مشخص کن.");
    const news = [];
    for (const d of box.querySelectorAll(".xc-row")) {
      const nm = d.querySelector(".xc-n").value.trim(), q = num(d.querySelector(".xc-q").value), ptxt = d.querySelector(".xc-p").value.trim(), p = num(ptxt);
      if (!nm && !ptxt) continue;
      if (!nm) return say("نام یا کد کالای جدید را بنویس.");
      if (!(q > 0)) return say("تعداد «" + nm + "» درست نیست.");
      if (ptxt === "" || !(p >= 0)) return say("قیمت «" + nm + "» را وارد کن.");
      news.push({ item_name: nm, item_type: "product", quantity: q, unit_price_minor: toMinor(p) });
    }
    if (!news.length) return say("حداقل یک کالای جدید وارد کن.");
    const why = ov.querySelector("#xc-reason").value.trim();
    if (why.length < 3) return say("دلیل تعویض را بنویس (حداقل ۳ حرف).");
    const x = read(); if (!(x.total > 0)) return say("جمع کالای جدید باید بیشتر از صفر باشد.");
    const btn = ov.querySelector("#xc-ok"); btn.disabled = true; btn.textContent = "در حال ثبت…";
    let res; try { res = await sb.rpc("exchange_sale", { p_sale_id: saleId, p_return_items: back, p_new_items: news, p_reason: why }); } catch (e) { res = { error: e }; }
    if (res.error) { btn.disabled = false; btn.textContent = "ثبت تعویض"; return say(fxErr(res.error)); }
    const d = res.data || {}, df = Number(d.diff_minor || 0);
    const tail = df > 0 ? " مشتری " + rial(df) + " بیشتر می‌پردازد." : df < 0 ? " " + rial(-df) + " به مشتری برمی‌گردد." : " بدون اختلاف قیمت.";
    ov.remove();
    say(d.status === "requested" ? "✅ تعویض برای تأیید مدیر ارسال شد؛ بعد از تأیید، کالای جدید به‌عنوان فروش ثبت می‌شود." + tail : "✅ تعویض انجام شد و فروش جدید ثبت شد." + tail, "ok");
    try { await loadList(); } catch (e) {}
    try { if (MY_ORGS.length) loadOrg(); } catch (e) {}
  };
}
window.v69Exchange = openExchange;

/* ───────── منوی «⋯» کنار فروش سازمانی ───────── */
async function menu(s){
  const can = typeof eo65Can === "function" ? eo65Can(s) : "";
  const btns = [];
  if (can === true) btns.push({ k: "add", t: "➕ افزودن قلم به این فروش" });
  btns.push({ k: "xch", t: "🔁 تعویض کالا" });
  if (can !== true) btns.push({ k: "fix", t: "📝 درخواست اصلاح" });
  btns.push({ k: "x", t: "بستن", g: 1 });
  const k = await UI.choose(s.description || "فروش", can === true ? "" : String(can) + " اگر باید اصلاح شود، «درخواست اصلاح» بفرست.", btns);
  if (k === "add") {
    await window.editSale(s);
    if (typeof EDITING !== "undefined" && EDITING === s.id) {
      addItem();
      const rows = document.querySelectorAll("#items .item"), last = rows[rows.length - 1];
      if (last) { try { last.scrollIntoView({ block: "center" }); const f = last.querySelector(".i-code,.i-name"); if (f) f.focus(); } catch (e) {} }
      say("قلم تازه را پر کن و «ذخیره تغییرات» را بزن.", "ok");
    }
  } else if (k === "xch") openExchange(s.id);
  else if (k === "fix") requestFix(s.id);
}
window.v69More = function(s){
  const b = document.createElement("button"); b.className = "edit-sale v69-more"; b.type = "button";
  b.setAttribute("aria-label", "گزینه‌های بیشتر: تعویض، افزودن قلم، درخواست اصلاح"); b.textContent = "⋯"; b.onclick = () => menu(s);
  return b;
};

/* ───────── پنل مدیریت: رد درخواست، درخواست اصلاح توسط مدیر بخش، تعویض ───────── */
const ol = document.getElementById("org-list");
if (ol) ol.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-fxr],[data-fxq],[data-xch]"); if (!b) return;
  if (b.dataset.xch) return openExchange(b.dataset.xch);
  if (b.dataset.fxq) return requestFix(b.dataset.fxq);
  const note = await askText("دلیل رد را برای فروشنده بنویس.", "رد درخواست اصلاح", "مثلاً: فاکتور قبلاً به مشتری تحویل شده", "رد کن", 300);
  if (!note) return;
  b.disabled = true;
  const r = await sb.rpc("resolve_sale_fix", { p_id: b.dataset.fxr, p_decision: "rejected", p_note: note });
  if (r.error) { b.disabled = false; return say(fxErr(r.error)); }
  say("درخواست رد شد و به فروشنده اعلان رفت.", "ok");
  try { loadOrg(); } catch (e) {}
});
})();
