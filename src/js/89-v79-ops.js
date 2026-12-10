/* ===== v79: کارهای امروز، پشتیبان، ورود مشتری از اکسل، پیام قفل اشتراک، تست جداسازی (مالک) ===== */
/* سرور: sql/v79-ops.sql */
(function(){
"use strict";
const $$ = id => document.getElementById(id);
const E = s => esc(String(s == null ? "" : s));
const fa = v => Number(v || 0).toLocaleString("fa-IR");
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const toast = t => { let e = $$("hz-toast"); if (!e) { e = document.createElement("div"); e.id = "hz-toast"; e.className = "hz-toast"; e.setAttribute("role", "status"); document.body.appendChild(e); } e.textContent = t; e.classList.add("show"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("show"), 2600); };
const NEED = e => /Could not find the function|does not exist|schema cache/i.test(String(e && e.message));
const myOrgs = () => ((typeof MY_ORGS !== "undefined" && MY_ORGS) || []);
const adminOrg = () => { const m = myOrgs().find(x => x.status === "approved" && x.role === "organization_admin"); return m ? m.organization_id : null; };
const goSection = (key, O) => {
  try { setPage("org"); } catch (e) { const n = $$("n-org"); if (n) n.click(); }
  let tries = 0; const t = setInterval(() => { const d = document.querySelector('#v50-card details[data-key="' + key + "-" + O + '"]'); if (d) { clearInterval(t); d.open = true; try { ROLES80.openGroupFor(key + "-" + O); } catch (e) {} setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 250); } else if (++tries > 20) clearInterval(t); }, 250);
};
const download = (name, text, type) => { const b = new Blob(["﻿", text], { type: type || "application/json" }), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); };
const csvCell = v => { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const today = () => new Date().toISOString().slice(0, 10);

/* ---------- بخش «کارهای امروز، پشتیبان و مشتری‌ها» ---------- */
function todoItems(t, O) {
  const L = [];
  if (t.pending_members > 0) L.push(["🙋", fa(t.pending_members) + " نفر منتظر تأیید عضویت", "st", O]);
  if (t.pending_guards > 0) L.push(["💂", fa(t.pending_guards) + " درخواست حراست منتظر تأیید", "st", O]);
  if (t.unconfirmed_payments > 0) L.push(["💳", fa(t.unconfirmed_payments) + " پرداخت پورسانت هنوز تأیید دریافت نشده", "", O]);
  if (t.awaiting_bonuses > 0) L.push(["🎁", fa(t.awaiting_bonuses) + " پاداش منتظر حسابدار", "", O]);
  if (t.open_incidents > 0) L.push(["🚨", fa(t.open_incidents) + " حادثه‌ی بازِ حراست", "gt", O]);
  if (t.late_deletes > 0) L.push(["🗑️", fa(t.late_deletes) + " فروش در ۲۴ ساعت اخیر توسط فروشنده حذف شد", "au", O]);
  if ((t.idle_sellers || []).length) L.push(["😴", "فروشنده‌های بدون فروش در ۳ روز اخیر: " + t.idle_sellers.join("، "), "", O]);
  if (t.sub_state === "trial" || t.sub_state === "grace" || t.sub_state === "expired" || (t.sub_days_left != null && t.sub_days_left <= 7 && t.sub_state !== "none")) L.push(["⏳", t.sub_state === "expired" ? "اشتراک تمام شده است" : t.sub_state === "grace" ? "اشتراک در مهلت است؛ تمدید کن" : "اشتراک تا " + fa(t.sub_days_left) + " روز دیگر تمام می‌شود", "sb", O]);
  const A = t.acc;
  if (A && A.state === "silent") L.push(["🔌", "پل حسابداری " + fa(A.silent_minutes) + " دقیقه است ساکت است؛ کامپیوتر صندوق را چک کن (روشن بودن، اینترنت)", "ac", O]);
  if (A && A.state === "never") L.push(["🔌", "برنامه‌ی صندوق هنوز وصل نشده؛ مرحله‌ی نصب روی کامپیوتر صندوق را کامل کن", "ac", O]);
  if (A && A.no_seller > 0) L.push(["🧾", fa(A.no_seller) + " فاکتور در ۷ روز اخیر بدون فروشنده آمد؛ موقع صدور فاکتور باید کد پرسنلی فروشنده وارد شود", "ac", O]);
  if (A && A.unmapped > 0) L.push(["🔗", "نام/کد این فروشنده‌ها هنوز به کسی وصل نشده: " + (A.unmapped_names || []).join("، "), "ac", O]);
  if (t.branches === 0) L.push(["🏬", "هنوز بخشی نساخته‌ای", "st", O]);
  if (t.guards === 0) L.push(["🛂", "هنوز حراستی تعریف نشده", "st", O]);
  return L;
}
function lastBackup(O) { try { return localStorage.getItem("bk79_" + O) || ""; } catch (e) { return ""; } }
async function ops(el) {
  const O = el.dataset.org;
  el.innerHTML = '<div class="sub">در حال بارگذاری…</div>';
  let t = null, err = null;
  try { t = await rpc("org_todo", { p_org: O }); } catch (e) { err = e; }
  if (err && NEED(err)) { el.innerHTML = '<div class="sub">این بخش بعد از اجرای SQL نسخه‌ی ۷۹ فعال می‌شود.</div>'; return; }
  const items = t ? todoItems(t, O) : [];
  const lb = lastBackup(O);
  el.innerHTML =
    '<div class="drv-sec"><b class="sub-h">امروز چه کار کنم؟</b>' +
    (items.length ? '<div class="td79">' + items.map(i => '<button type="button" class="td79-i" data-v79="go" data-k="' + i[2] + '" data-o="' + i[3] + '"><span>' + i[0] + '</span><span>' + E(i[1]) + '</span></button>').join("") + "</div>" : '<div class="sub">کار فوری نداری. ✓</div>') + "</div>" +
    '<div class="drv-sec"><b class="sub-h">پشتیبان‌گیری</b><div class="sub">یک نسخه از فروش‌ها، مشتری‌ها و ورود و خروج‌ها روی گوشی خودت ذخیره می‌شود. هفته‌ای یک‌بار بگیر و در جای امن (مثلاً فضای ابری) نگه دار.' + (lb ? " آخرین پشتیبانِ این گوشی: " + E(lb) : " هنوز پشتیبانی نگرفته‌ای.") + '</div>' +
    '<div class="row79"><button type="button" class="btn" data-v79="bk" data-o="' + O + '">دانلود پشتیبان کامل</button><button type="button" class="btn ghost" data-v79="csv" data-o="' + O + '">دانلود فروش‌ها (اکسل)</button></div></div>' +
    '<div class="drv-sec"><b class="sub-h">ورود مشتری‌ها از اکسل</b><div class="sub">در اکسل دو ستون نام و تلفن را انتخاب و کپی کن، بعد اینجا بچسبان. یا فایل CSV بده. تکراری‌ها خودکار حذف می‌شوند.</div>' +
    '<textarea class="im79" id="im79-' + O + '" rows="5" placeholder="علی رضایی&#9;09121234567"></textarea>' +
    '<div class="row79"><label class="btn ghost fl79">فایل CSV<input type="file" accept=".csv,text/csv,text/plain" data-v79="file" data-o="' + O + '" hidden></label><button type="button" class="btn" data-v79="imp" data-o="' + O + '">وارد کن</button></div><div class="sub" id="imr79-' + O + '"></div></div>';
}
function parseRows(txt) {
  const rows = []; let first = true;
  String(txt || "").split(/\r?\n/).forEach(line => {
    line = line.trim(); if (!line) return;
    const c = line.split(/\t|;|,|،/).map(x => x.trim().replace(/^"|"$/g, ""));
    if (first) { first = false; if (/^(نام|name|مشتری)/i.test(c[0])) return; }
    let n = c[0] || "", p = c[1] || "";
    if (/^[\d۰-۹+\s-]{6,}$/.test(n) && p && !/^[\d۰-۹+\s-]{6,}$/.test(p)) { const x = n; n = p; p = x; }
    if (n) rows.push({ name: n, phone: p });
  });
  return rows;
}
async function doImport(O) {
  const ta = $$("im79-" + O), out = $$("imr79-" + O); if (!ta) return;
  const rows = parseRows(ta.value); if (!rows.length) return toast("اول لیست را بچسبان.");
  out.textContent = "در حال وارد کردن…"; let add = 0, dup = 0, bad = 0;
  for (let i = 0; i < rows.length; i += 500) { const r = await rpc("customers_import", { p_org: O, p_rows: rows.slice(i, i + 500) }); add += r.added; dup += r.duplicates; bad += r.invalid; }
  out.textContent = fa(add) + " مشتری اضافه شد" + (dup ? "، " + fa(dup) + " تکراری" : "") + (bad ? "، " + fa(bad) + " نامعتبر" : "") + ".";
  ta.value = ""; toast("وارد شد");
}
async function readFile(inp, O) {
  const f = inp.files && inp.files[0]; if (!f) return; const buf = await f.arrayBuffer();
  let s = new TextDecoder("utf-8").decode(buf); if (s.indexOf("�") >= 0) { try { s = new TextDecoder("windows-1256").decode(buf); } catch (e) {} }
  const ta = $$("im79-" + O); if (ta) ta.value = s; inp.value = "";
}
async function backup(O, csv) {
  const d = await rpc("org_backup_export", { p_org: O });
  if (csv) {
    const h = ["تاریخ", "شماره فاکتور", "شرح", "مبلغ", "واحد", "پرداخت", "وضعیت"];
    const lines = [h.join(",")].concat((d.sales || []).map(s => [s.sold_at, s.invoice_no, s.description, s.amount_minor, s.currency_code, s.payment_method, s.status].map(csvCell).join(",")));
    download("sales-" + today() + ".csv", lines.join("\r\n"), "text/csv;charset=utf-8");
  } else download("backup-" + today() + ".json", JSON.stringify(d), "application/json");
  if (!csv) { try { localStorage.setItem("bk79_" + O, new Date().toLocaleDateString("fa-IR")); } catch (e) {} }
  toast("فایل ساخته شد");
}

/* ---------- تست جداسازی (مالک) ---------- */
async function isoTest(b) {
  const out = $$("iso79"); if (!out) return; b.disabled = true; out.innerHTML = '<div class="sub">در حال تست…</div>';
  try {
    const r = await rpc("owner_isolation_test"), bad = (r.rows || []).filter(x => x.ok !== true);
    out.innerHTML = '<div class="hl-chips"><span class="hl-c ' + (r.failed ? "bad" : "ok") + '">' + (r.failed ? fa(r.failed) + " مورد مشکل دارد (از " + fa(r.total) + " بررسی)" : "همه‌ی " + fa(r.total) + " بررسی سالم است" + (r.warnings ? " · " + fa(r.warnings) + " هشدار" : "")) + '</span></div>' +
      (bad.length ? '<div class="hl-t">' + bad.map(x => '<div class="hl-r"><span>' + E(x.fn) + '</span><small>' + E(x.note) + "</small></div>").join("") + "</div>" : '<div class="sub">مدیر یک سازمان نتوانست داده‌ی سازمان دیگر را ببیند. داده‌های آزمایشی بعد از تست پاک شدند.</div>');
  } catch (e) { out.innerHTML = '<div class="sub">' + (NEED(e) ? "اول SQL نسخه‌ی ۷۹ را اجرا کن." : "تست انجام نشد.") + "</div>"; }
  b.disabled = false;
}

/* ---------- پیام روشنِ «اشتراک تمام شده» ---------- */
let lastLock = 0;
function lockModal() {
  if (Date.now() - lastLock < 20000) return; lastLock = Date.now();
  const O = adminOrg(); let m = $$("lk79"); if (m) m.remove();
  m = document.createElement("div"); m.id = "lk79"; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true");
  m.innerHTML = '<div class="lk79-m"><b>این بخش قفل است</b><p>' + (O ? "اشتراک سازمان شما تمام شده یا پلن فعلی این بخش را شامل نمی‌شود. با تمدید، همه‌چیز دوباره باز می‌شود و اطلاعات شما حفظ است." : "اشتراک سازمان تمام شده است. به مدیر سازمان بگو اشتراک را تمدید کند.") + '</p>' + (O ? '<button type="button" class="btn" data-v79="renew" data-o="' + O + '">تمدید اشتراک</button>' : "") + '<button type="button" class="btn ghost" data-v79="lkx">بستن</button></div>';
  document.body.appendChild(m);
}
const _f = window.fetch;
if (_f) window.fetch = function () {
  const u = String(arguments[0] && arguments[0].url || arguments[0] || "");
  const p = _f.apply(this, arguments);
  if (u.indexOf("/rpc/") > -1) p.then(r => { if (r && r.status >= 400 && r.status < 500) r.clone().text().then(t => { if (/Subscription required/.test(t)) lockModal(); }).catch(() => {}); }).catch(() => {});
  return p;
};

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-v79]"); if (!b) return; const a = b.dataset.v79, O = b.dataset.o;
  try {
    if (a === "go") { const k = b.dataset.k; if (k === "st" && window.INV) INV.open(O); else if (k) goSection(k, O); }
    else if (a === "bk") { b.disabled = true; await backup(O, false); b.disabled = false; }
    else if (a === "csv") { b.disabled = true; await backup(O, true); b.disabled = false; }
    else if (a === "imp") { b.disabled = true; await doImport(O); b.disabled = false; }
    else if (a === "iso") await isoTest(b);
    else if (a === "renew") { const x = $$("lk79"); if (x) x.remove(); goSection("sb", O); }
    else if (a === "lkx") { const x = $$("lk79"); if (x) x.remove(); }
  } catch (err) { b.disabled = false; toast("انجام نشد؛ دوباره امتحان کن."); }
});
document.addEventListener("change", e => { const i = e.target.closest('[data-v79="file"]'); if (i) readFile(i, i.dataset.o).catch(() => toast("فایل خوانده نشد.")); });
window.OPS79 = { ops };
})();
