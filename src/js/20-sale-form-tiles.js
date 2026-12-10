/* ===== پرتکرارها: با یک لمس نام و قیمت قلم پر می‌شود ===== */
let FREQ_ALL = false;
function freqKey(){ return "freq_items_" + (USER ? USER.id : ""); }
function freqGet(){ return store(() => JSON.parse(localStorage.getItem(freqKey()) || "[]")) || []; }
function freqSave(items){
  const a = freqGet();
  (items || []).forEach(it => {
    const n = String(it.item_name || "").trim(); if (!n) return;
    const x = a.find(y => y.n === n && y.p === it.unit_price_minor);
    if (x) { x.c++; x.t = Date.now(); } else a.push({ n, p: it.unit_price_minor, c: 1, t: Date.now() });
  });
  a.sort((x, y) => y.c - x.c || y.t - x.t);
  store(() => localStorage.setItem(freqKey(), JSON.stringify(a.slice(0, 30))));
}
function useFreq(f){
  let row = [...document.querySelectorAll("#items .item")].find(r => !r.querySelector(".i-name").value.trim() && !r.querySelector(".i-price").value.trim());
  if (!row) { addItem(); row = $("items").lastElementChild; }
  row.querySelector(".i-name").value = f.n;
  row.querySelector(".i-price").value = gv(f.p / unitF());
  recalc();
}
/* v49: کاشی‌های یک‌لمسی؛ هر لمس یک عدد اضافه می‌کند و دکمه‌ی قرمز یکی کم می‌کند */
function tileRow(f){ return [...document.querySelectorAll("#items .item")].find(r => r.querySelector(".i-name").value.trim() === f.n && Math.round(toMinor(num(r.querySelector(".i-price").value) || 0)) === f.p); }
function tileAdd(f){
  const r = tileRow(f);
  if (r) { const q = r.querySelector(".i-qty"); q.value = String((num(q.value) || 0) + 1); recalc(); }
  else useFreq(f);
  if (navigator.vibrate) navigator.vibrate(10);
}
function tileSub(f){
  const r = tileRow(f); if (!r) return;
  const q = r.querySelector(".i-qty"), n = num(q.value) || 1;
  if (n > 1) { q.value = String(n - 1); recalc(); } else r.querySelector(".rm").click();
}
function tileCounts(){
  document.querySelectorAll("#freq .tile").forEach(t => {
    const f = t._f, r = f && tileRow(f), n = r ? (num(r.querySelector(".i-qty").value) || 0) : 0;
    t.classList.toggle("has", n > 0); const i = t.querySelector(".tq i"); if (i) i.textContent = n.toLocaleString("fa-IR");
  });
}
function renderFreq(){
  const box = $("freq"); if (!box) return;
  const a = freqGet(); box.innerHTML = "";
  const fb = $("freq-box"); if (fb) fb.classList.toggle("hide", !a.length);
  const fn = $("fq-n"); if (fn) fn.textContent = a.length ? "(" + Math.min(a.length, 30).toLocaleString("fa-IR") + ")" : "";
  if (!a.length) return;
  const t = document.createElement("div"); t.className = "fq-t"; t.textContent = "با لمس هر کدام، یک عدد به فاکتور اضافه می‌شود"; box.appendChild(t);
  a.slice(0, FREQ_ALL ? 30 : 6).forEach(f => {
    const b = document.createElement("div"); b.className = "tile"; b.setAttribute("role", "button"); b._f = f;
    const n = document.createElement("b"); n.textContent = f.n;
    const p = document.createElement("span"); p.textContent = fmt(f.p, "IRR") + " ریال";
    const q = document.createElement("div"); q.className = "tq";
    const i = document.createElement("i"); i.textContent = "۰";
    const u = document.createElement("u"); u.textContent = "−"; u.onclick = e => { e.stopPropagation(); tileSub(f); };
    q.append(u, i); b.append(n, p, q); b.onclick = () => tileAdd(f); box.appendChild(b);
  });
  if (a.length > 6) {
    const m = document.createElement("button"); m.type = "button"; m.className = "fq-more";
    m.textContent = FREQ_ALL ? "▲ کمتر" : "▼ محصولات بیشتر (" + (Math.min(a.length, 30) - 6).toLocaleString("fa-IR") + ")";
    m.onclick = () => { FREQ_ALL = !FREQ_ALL; renderFreq(); }; box.appendChild(m);
  }
  tileCounts();
}

function readItems(cur){
  const rows = [...document.querySelectorAll("#items .item")];
  if (!rows.length) return { err: "حداقل یک قلم اضافه کنید." };
  const items = [];
  let total = 0;
  for (let n = 0; n < rows.length; n++) {
    const r = rows[n], q = s => r.querySelector(s).value;
    const p = "قلم " + (n + 1) + ": ";
    const name = q(".i-name").trim();
    const qty = num(q(".i-qty")), price = num(q(".i-price"));
    const disc = q(".i-disc").trim() === "" ? 0 : num(q(".i-disc"));
    const tax = q(".i-tax").trim() === "" ? 0 : num(q(".i-tax"));
    const code = (r.querySelector(".i-code").value || "").trim();
    const iname = name && code ? name + " (" + code + ")" : (name || code || "کالا " + (n + 1).toLocaleString("fa-IR"));
    if (!name && !code) return { err: p + "کد کالا یا نام کالا را وارد کنید." };
    if (q(".i-price").trim() === "" || !(price >= 0)) return { err: p + "قیمت را وارد کنید (برای کالای هدیه ۰ بنویس)." };
    if (!(qty > 0)) return { err: p + "تعداد درست نیست." };
    if (!(disc >= 0) || !(tax >= 0)) return { err: p + "تخفیف یا مالیات درست نیست." };
    const u = toMinor(price, cur), dm = toMinor(disc, cur), tm = toMinor(tax, cur);
    if (dm > Math.floor(qty * u)) return { err: p + "تخفیف از مبلغ قلم بیشتر است." };
    const line = Math.round(qty * u) - dm + tm;
    total += line;
    items.push({ item_name: iname, item_type: q(".i-type"), quantity: qty, unit_price_minor: u, discount_minor: dm, tax_minor: tm, line_total_minor: line });
  }
  if (!(total > 0)) return { err: "جمع کل فاکتور باید بیشتر از صفر باشد." };
  return { items, total };
}
function recalc(){
  const rows = [...document.querySelectorAll("#items .item")];
  let sum = 0;
  rows.forEach((r, i) => {
    const v = s => r.querySelector(s).value;
    r.querySelector(".it-n").textContent = "قلم " + (i + 1).toLocaleString("fa-IR");
    const q = num(v(".i-qty")), p = num(v(".i-price")) || 0, dc = num(v(".i-disc")) || 0, tx = num(v(".i-tax")) || 0;
    const t = q > 0 ? Math.round(q * toMinor(p)) - toMinor(dc) + toMinor(tx) : NaN;
    const ts = (isFinite(t) && t > 0) ? fmt(t, "IRR") + " ریال" : "";
    r.querySelector(".it-t").textContent = ts; r.querySelector(".it-st").textContent = ts;
    const nm = r.querySelector(".i-name").value.trim(), cd = r.querySelector(".i-code").value.trim();
    r.querySelector(".it-sn").textContent = nm || cd || "قلم " + (i + 1).toLocaleString("fa-IR");
    r.querySelector(".it-sq").textContent = (q > 0 ? q.toLocaleString("fa-IR") : "؟") + " × " + fmt(toMinor(p), "IRR");
    if (isFinite(t) && t > 0) sum += t;
  });
  $("d-total").textContent = sum > 0 ? fmt(sum, "IRR") + " ریال" : "—";
  try { tileCounts(); } catch (e) {}
  $("d-cnt").textContent = rows.length > 1 ? "(" + rows.length.toLocaleString("fa-IR") + " قلم)" : "";
}

/* v59: هشدار مبلغ غیرعادی (صفر اضافه یا واحد اشتباه) قبل از ثبت */
async function amountSane(rial){
  const rs = (DATA || []).filter(s => (s.currency_code === "IRR" || !s.currency_code) && Number(s.amount_minor) > 0).slice(0, 60).map(s => Number(s.amount_minor));
  const avg = rs.length >= 5 ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
  const big = rial >= 500000000 || (avg > 0 && rial > avg * 8 && rial >= 20000000), tiny = rial < 10000;
  if (!big && !tiny) return true;
  const msg = (big ? "مبلغ این فروش خیلی بالاست:" : "مبلغ این فروش خیلی کم است:") + "\n" + fmt(rial, "IRR") + " ریال  (= " + fmt(rial / 10, "IRR") + " تومان)\n\nدرست نوشته‌ای؟ واحد انتخاب‌شده «" + unitName(UNIT) + "» است.";
  return UI.confirm(msg, { title: "یک بار دیگر نگاه کن", ok: "بله، درست است", cancel: "اصلاح می‌کنم", danger: false });
}
$("save").onclick = async () => {
  say("");
  if (!sb) return noSb();
  if (!USER || !WS) return say("فضای کاری شخصی پیدا نشد. صفحه را دوباره باز کنید.");
  const cur = "IRR";
  const EO = EDITING ? (EDIT_ORIG || {}) : {};
  const sold = (EDITING && EO.sold_at) ? new Date(EO.sold_at) : new Date(); /* v44: ثبت جدید همیشه با تاریخ و ساعت همین لحظه */
  let amount, items = [], desc = $("s-desc").value.trim();
  if (smode === "quick") {
    const v = num($("s-amount").value);
    if (!(v > 0)) return say("مبلغ را درست وارد کنید.");
    if (!desc) return say("توضیحات را بنویسید.");
    amount = toMinor(v, cur);
  } else {
    const r = readItems(cur);
    if (r.err) return say(r.err);
    items = r.items; amount = r.total;
    if (!desc) desc = items.map(i => i.item_name).join("، ").slice(0, 120);
  }
  if (!EDITING && !(await amountSane(amount))) return;
  if (EDITING && EO._org && typeof eo65Save === "function") return eo65Save(EO, amount, items, desc, cur);   /* v65 */
  $("save").disabled = true;
  const id = EDITING || crypto.randomUUID();
  const salePayload = {
    description: desc, amount_minor: amount, currency_code: cur,
    base_currency_code: cur, exchange_rate_to_base: 1, sold_at: sold.toISOString()
  };
  const where = EDITING ? "personal" : pickTarget();
  const orgM = where !== "personal" ? (MY_ORGS || []).find(m => m.membership_id === where) : null;
  if (where !== "personal" && !orgM) { $("save").disabled = false; return say("سازمان انتخاب‌شده پیدا نشد. صفحه را دوباره باز کنید."); }
  const row = EDITING ? { id, ...salePayload }
    : orgM ? { id, workspace_type: "organization", seller_user_id: null, seller_workspace_id: null,
        organization_id: orgM.organization_id, membership_id: orgM.membership_id,
        branch_id: ((MY_BR[where] || []).length ? $("s-branch").value : null), ...salePayload }
    : { id, workspace_type: "personal", seller_user_id: USER.id, seller_workspace_id: WS.id, ...salePayload };
  row.payment_method = EO.payment_method || null; row.customer_id = EO.customer_id || null; /* v44: پرداخت را مشاور وارد نمی‌کند؛ مشتری فقط اگر خودش شماره را بزند (v53) */
  try { if (window.TB56 && orgM && !EDITING) TB56.apply(row); } catch (e) {}
  let custObj = null; try { const rc = custPick(orgM); if (rc) { row.customer_id = rc.id; custObj = rc.obj; } } catch (e) {}
  $("save").textContent = "در حال ثبت…";
  let res;
  try { res = qAdd(row, items.map(i => ({ ...i, sale_id: id, currency_code: cur })), custObj); }   /* v48: اول روی گوشی ذخیره می‌شود (فوری)، ارسال در پس‌زمینه */
  catch (e) { res = { error: e }; }
  $("save").disabled = false;
  if (res.error) { $("save").textContent = EDITING ? "ذخیره تغییرات" : "ثبت فروش"; return say((EDITING ? "ویرایش" : "ثبت") + " فروش ناموفق بود: " + res.error.message); }
  try { if (window.TB56) TB56.done(); } catch (e) {}
  const queued = !navigator.onLine, wasEdit = !!EDITING;
  /* v46: فروش همان لحظه در لیست محلی می‌آید؛ همگام‌سازی با سرور در پس‌زمینه */
  const local = { id, description: salePayload.description, amount_minor: amount, gross_minor: amount, currency_code: cur, sold_at: salePayload.sold_at, payment_method: row.payment_method, customer_id: row.customer_id };
  if (wasEdit) { const k = DATA.findIndex(x => x.id === id); if (k > -1) DATA[k] = { ...DATA[k], ...local }; else DATA.unshift(local); }
  else DATA.unshift(orgM ? { ...local, _org: true } : local);
  if (!wasEdit) freqSave(items);
  try { if (window.CF58 && !wasEdit) CF58.learn(); } catch (e) {}   /* v58: فرمت کد کالای سازمان از کدهای واقعی یاد گرفته می‌شود */
  $("s-amount").value = ""; $("s-desc").value = ""; $("s-cph").value = ""; $("s-cust").value = ""; $("cu-hint").textContent = ""; $("items").innerHTML = ""; EDIT_ORIG = null;
  if (smode === "detail") addItem();
  recalc();
  EDITING = null;
  $("save").textContent = "ثبت فروش"; $("save").classList.remove("cancel-edit");
  $("h-cur").value = cur;
  try { render(); } catch (e) {}
  setPage(wasEdit ? "list" : "home");
  say(queued ? "📴 آفلاین ذخیره شد و با اتصال اینترنت خودکار ارسال می‌شود."
    : wasEdit ? "✅ تغییرات فروش ذخیره شد."
    : orgM ? ((window.TB56 && TB56.msg()) || ("✅ فروش در سازمان «" + orgM.organization_name + "» ثبت شد.")) : "✅ فروش ثبت شد.", "ok");
  if (!wasEdit) { HOLD[id] = Date.now() + 10500; showUndo(id); }
  flushQueue();
};
/* v49: لغو سریع تا ۱۰ ثانیه */
let UNDO_T = null;
function showUndo(id){
  let b = $("undo-bar"); if (!b) { b = document.createElement("div"); b.id = "undo-bar"; document.body.appendChild(b); }
  clearInterval(UNDO_T); let left = 10;
  b.innerHTML = '<span>✅ فروش ثبت شد</span><button type="button" id="undo-btn"></button>';
  const btn = b.querySelector("#undo-btn"); btn.onclick = () => undoSale(id);
  const paint = () => { btn.textContent = "↩ برگردان (" + left.toLocaleString("fa-IR") + ")"; }; paint();
  b.classList.add("on");
  UNDO_T = setInterval(() => { left--; if (left <= 0) { clearInterval(UNDO_T); b.classList.remove("on"); delete HOLD[id]; flushQueue(); } else paint(); }, 1000);
}
async function undoSale(id){
  clearInterval(UNDO_T); const b = $("undo-bar"); if (b) b.classList.remove("on");
  delete HOLD[id];
  const q = qGet(), inQ = q.some(x => x.row.id === id);
  if (inQ) qSet(q.filter(x => x.row.id !== id));
  else if (sb) {
    const r = await sb.rpc("delete_sale", { p_id: id, p_reason: "لغو سریع توسط مشاور" });
    if (r.error || !r.data) return say("لغو انجام نشد. از «همه فروش‌ها» ابطال کنید.");
  }
  DATA = DATA.filter(x => x.id !== id);
  try { render(); } catch (e) {}
  say("↩ فروش برگردانده شد.", "ok");
  if (!inQ) loadList().catch(() => {});
}


/* لیست و آمار */
const ICON_SALE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l-1 11H7z"/><path d="M9 8a3 3 0 016 0"/></svg>';
function rowEl(s){
  const row = document.createElement("div");
  row.className = "row glass";
  const dot = document.createElement("div");
  dot.className = "dot"; dot.innerHTML = ICON_SALE;
  const mid = document.createElement("div");
  mid.className = "mid";
  const t = document.createElement("span");
  t.textContent = s.description;
  const sm = document.createElement("small");
  sm.textContent = fdt(s.sold_at)
    + (REF[s.id] && REF[s.id].r ? " · مرجوعی " + fmt(REF[s.id].r, "IRR") : "") + (REF[s.id] && REF[s.id].p ? " · مرجوعی در انتظار" : "") + (s.payment_method ? " · " + (PAY_FA[s.payment_method] || "") : "") + (CUST_MAP[s.customer_id] ? " · " + CUST_MAP[s.customer_id].name : "") + (typeof eo65Tag === "function" ? eo65Tag(s) : "");
  mid.append(t, sm);
  const r = document.createElement("b");
  r.textContent = fmt(s.amount_minor, s.currency_code);
  const u = document.createElement("em");
  u.textContent = CUR_FA[s.currency_code] || s.currency_code;
  r.appendChild(u);
  const actions = document.createElement("div"); actions.className = "row-actions";
  const edit = document.createElement("button"); edit.className = "edit-sale"; edit.type = "button"; edit.setAttribute("aria-label", "ویرایش فروش");
  edit.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L8 18l-4 1 1-4Z"/></svg>';
  edit.onclick = () => editSale(s);
  const del = document.createElement("button");
  del.className = "del"; del.type = "button"; del.setAttribute("aria-label", "حذف");
  del.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
  del.onclick = () => delSale(s);
  const ret = document.createElement("button"); ret.className = "edit-sale"; ret.type = "button"; ret.setAttribute("aria-label", "مرجوعی"); ret.textContent = "↩"; ret.onclick = () => openReturn({ id: s.id });
  /* فروش سازمانی: مرجوعی؛ و تا ۱۰ دقیقه بعد از ثبت، ابطال توسط خود ثبت‌کننده (قانون سمت دیتابیس هم همین است) */
  const _fresh = s._org && !s._pending && s.created_at && (Date.now() - new Date(s.created_at).getTime()) < ((typeof DELPOL !== "undefined" && DELPOL.ms(s.organization_id)) || 600000);
  const _ed = s._org && !s._pending && s.created_at && (Date.now() - new Date(s.created_at).getTime()) < 86400000 && !s.invoice_no && !(REF[s.id] && (REF[s.id].r || REF[s.id].p));   /* v65: ویرایش فروش سازمانی تا ۲۴ ساعت */
  if (s._org) { actions.append(ret); if (_ed) actions.append(edit); if (_fresh) actions.append(del); if (!s._pending && typeof v69More === "function") actions.append(v69More(s)); }   /* v69: تعویض / افزودن قلم / درخواست اصلاح */ else actions.append(ret, edit, del);
  row.append(dot, mid, r, actions);
  return row;
}
function fillList(box, arr, emptyText){
  box.innerHTML = "";
  if (!arr.length) { box.innerHTML = '<div class="empty glass" style="padding:22px">' + emptyText + '</div>'; return; }
  arr.forEach(s => box.appendChild(rowEl(s)));
}

function tgKey(cur){ return "target_" + (USER ? USER.id : "") + "_" + cur; }
function getTarget(cur){ return Number(TARGETS[cur] || 0); }
function getComm(){ return Number(SETTINGS.commissionRate || 0); }
function dateKey(d){
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
}
function currentTargetRange(){
  const ji = jalaliInfo();
  const end = new Date(ji.start);
  end.setDate(end.getDate() + ji.len - 1);
  return { start: dateKey(ji.start), end: dateKey(end) };
}
async function loadSettings(cur){
  if (!sb || !USER || !WS) return;
  const { data: pref, error: prefError } = await sb.from("seller_preferences")
    .select("commission_rate").eq("user_id", USER.id).maybeSingle();
  if (prefError) { say("خواندن تنظیمات پورسانت ناموفق بود: " + prefError.message); return; }
  if (pref) SETTINGS.commissionRate = Number(pref.commission_rate || 0);
  else {
    // انتقال خودکار تنظیم قدیمی از حافظه همین دستگاه به حساب کاربر
    const oldRate = store(() => localStorage.getItem("comm_" + USER.id));
    const legacyRate = oldRate === null ? 0 : Number(oldRate);
    if (legacyRate >= 0 && legacyRate <= 100 && oldRate !== null) {
      const migrated = await sb.from("seller_preferences").upsert(
        { user_id: USER.id, commission_rate: legacyRate }, { onConflict: "user_id" }
      );
      if (migrated.error) { say("انتقال تنظیم پورسانت ناموفق بود: " + migrated.error.message); return; }
      SETTINGS.commissionRate = legacyRate;
    } else SETTINGS.commissionRate = 0;
  }

  const range = currentTargetRange();
  const { data: target, error: targetError } = await sb.from("sales_targets")
    .select("id,target_amount_minor,currency_code")
    .eq("workspace_type", "personal").eq("seller_user_id", USER.id)
    .eq("seller_workspace_id", WS.id).eq("period_type", "monthly")
    .in("currency_code", ["IRR", "IRT"]).eq("start_date", range.start)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (targetError) { say("خواندن هدف فروش ناموفق بود: " + targetError.message); return; }
  if (target) {
    TARGETS[cur] = Number(target.target_amount_minor || 0) * (target.currency_code === "IRT" ? 10 : 1);
    TARGET_IDS[cur] = target.id;
  } else {
    TARGETS[cur] = 0; TARGET_IDS[cur] = null;
    const legacyTarget = store(() => localStorage.getItem(tgKey(cur)));
    const legacyMinor = legacyTarget === null ? 0 : Number(legacyTarget);
    if (legacyMinor > 0) {
      const migrated = await sb.from("sales_targets").insert({
        workspace_type: "personal", seller_user_id: USER.id, seller_workspace_id: WS.id,
        target_name: "هدف ماهانه", target_amount_minor: Math.round(legacyMinor),
        currency_code: cur, period_type: "monthly", start_date: range.start, end_date: range.end
      }).select("id").single();
      if (migrated.error) { say("انتقال هدف قدیمی ناموفق بود: " + migrated.error.message); return; }
      TARGETS[cur] = Math.round(legacyMinor); TARGET_IDS[cur] = migrated.data.id;
    }
  }
}
function drawChart(month, ji, cur){
  const n = ji.len, vals = new Array(n).fill(0), W = 320, H = 120, bw = W / n;
  month.forEach(s => {
    const d = new Date(s.sold_at); d.setHours(0, 0, 0, 0);
    const i = Math.round((d - ji.start) / 864e5);
    if (i >= 0 && i < n) vals[i] += s.amount_minor;
  });
  const max = Math.max(...vals);
  let g = '<defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6E9ECC"/><stop offset="1" stop-color="#355982"/></linearGradient></defs>';
  g += '<line x1="0" x2="' + W + '" y1="' + H + '" y2="' + H + '" stroke="#CFDFF0"/>';
  vals.forEach((v, i) => {
    if (!v) return;
    const h = Math.max(4, v / max * (H - 8)), w = bw * .64, x = W - (i + 1) * bw + bw * .18;
    g += '<rect x="' + x.toFixed(1) + '" y="' + (H - h).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(4, w / 2).toFixed(1) + '" fill="' + (i === ji.day - 1 ? "url(#cg)" : "#B7CFEA") + '"/>';
  });
  [1, 10, 20, n].forEach(d => {
    g += '<text x="' + (W - (d - 1) * bw - bw / 2).toFixed(1) + '" y="' + (H + 15) + '" text-anchor="middle" font-size="9" fill="#3A5F8E" font-family="IRANSansX,Tahoma">' + d.toLocaleString("fa-IR") + '</text>';
  });
  $("chart").innerHTML = '<svg viewBox="0 0 ' + W + ' ' + (H + 22) + '" width="100%" style="direction:ltr">' + g + '</svg>';
  $("ch-sub").textContent = max ? "بیشترین روز: " + fmt(max, cur) : "هنوز فروشی ثبت نشده";
}
function filteredSales(){
  const q = ($("sale-search")?.value || "").trim().toLocaleLowerCase("fa-IR");
  const c = $("sale-currency")?.value || "all", period = $("sale-period")?.value || "all";
  const now = new Date(), ji = jalaliInfo();
  const start30 = new Date(now); start30.setDate(start30.getDate() - 29); start30.setHours(0,0,0,0);
  const _yg = toGreg(ji.jy, 1, 1), yearStart = new Date(_yg.gy, _yg.gm - 1, _yg.gd);
  return DATA.filter(s => {
    if (c !== "all" && s.currency_code !== c) return false;
    const d = new Date(s.sold_at);
    if (period === "today" && d.toDateString() !== now.toDateString()) return false;
    if (period === "month" && d < ji.start) return false;
    if (period === "30" && d < start30) return false;
    if (period === "year" && d < yearStart) return false;
    if (q) { const cu = CUST_MAP[s.customer_id] || {}; const hay = ((s.description || "") + " " + (cu.name || "") + " " + (cu.phone || "") + " " + (PAY_FA[s.payment_method] || "")).toLocaleLowerCase("fa-IR"); if (!hay.includes(q)) return false; }
    return true;
  });
}
(function(){ const t = $("t-today"), pk = t && t.closest(".pk"); if (!pk) return; pk.style.cursor = "pointer"; pk.setAttribute("role", "button");
  pk.addEventListener("click", () => { try { setPage("list"); const sp = $("sale-period"); if (sp) { sp.value = "today"; renderListOnly(); } window.scrollTo(0, 0); } catch (e) {} }); })();
["sale-search","sale-currency","sale-period"].forEach(id => {
  const el = $(id); if (el) el.addEventListener(id === "sale-search" ? "input" : "change", () => renderListOnly());
});
function renderListOnly(){
  const arr = filteredSales();
  const _old = DATA.filter(s => s.currency_code !== "IRR").length;
  $("filter-count").textContent = ($("sale-period")?.value === "today" ? "فروش امروز: " : "") + arr.length.toLocaleString("fa-IR") + " فروش از " + DATA.length.toLocaleString("fa-IR") + (_old ? " · " + _old.toLocaleString("fa-IR") + " فروش با ارز قدیمی (دلار/یورو) در جمع‌ها نیامده؛ دوباره به ریال ثبت و این را حذف کنید." : "");
  fillList($("list"), arr, "فروشی با این فیلتر پیدا نشد.");
}
async function editSale(s){
  if (!sb) return noSb();
  if (s.currency_code !== "IRR") return say("این فروش با ارز قدیمی (دلار/یورو) ثبت شده است. مبلغش را به ریال دوباره ثبت کنید و این مورد را حذف کنید.");
  if (REF[s.id] && (REF[s.id].r || REF[s.id].p)) return say("این فروش مرجوعی دارد و قابل ویرایش نیست.");
  EDITING = s.id;
  EDIT_ORIG = s;
  $("s-desc").value = s.description || "";
  { const g = (s.gross_minor != null ? s.gross_minor : s.amount_minor); if (UNIT !== "IRR" && Number(g) % unitF() !== 0) setUnit(Number(g) % 10 === 0 ? "IRT" : "IRR", false); /* مبلغ ریالیِ غیر مضرب ۱۰ را درست نشان بده */
    $("s-amount").value = groupNum(Number(g) / unitF()); }
  $("items").innerHTML = "";
  const { data: oldItems, error } = s._items ? { data: s._items, error: null } : await sb.from("sale_items").select("item_name,item_type,quantity,unit_price_minor,discount_minor,tax_minor").eq("sale_id", s.id);   /* v67: حسابدار اقلام را از org_sale_edit_data می‌گیرد */
  if (error) { EDITING = null; return say("خواندن اقلام این فروش ناموفق بود: " + error.message); }
  if (oldItems && oldItems.length) {
    setSmode("detail"); $("items").innerHTML = "";   /* v65: ردیف خالیِ خودکار حذف می‌شود تا ذخیره رد نشود */
    oldItems.forEach(it => {
      addItem(); const row = $("items").lastElementChild;
      row.querySelector(".i-name").value = it.item_name || "";
      row.querySelector(".i-type").value = it.item_type || "product";
      row.querySelector(".i-qty").value = it.quantity;
      row.querySelector(".i-price").value = gv(Number(it.unit_price_minor) * (s._f || 1) / unitF());
      row.querySelector(".i-disc").value = gv(Number(it.discount_minor || 0) * (s._f || 1) / unitF());
      row.querySelector(".i-tax").value = gv(Number(it.tax_minor || 0) * (s._f || 1) / unitF());
    });
    recalc();
  } else {
    setSmode("detail");
    const r0 = $("items").lastElementChild, g0 = Number(s.gross_minor != null ? s.gross_minor : s.amount_minor);
    if (r0) { r0.querySelector(".i-name").value = s.description || ""; r0.querySelector(".i-price").value = gv(g0 / unitF()); recalc(); }
  }
  $("save").textContent = "ذخیره تغییرات"; $("save").classList.add("cancel-edit");
  setPage("add"); say("در حال ویرایش فروش انتخاب‌شده هستی.", "ok");
}

