/* ===== v87: پل حسابداری =====
   سرور: sql/v87-accounting-bridge.sql  ·  برنامه‌ی صندوق: bridge/
   مدیر: اتصال را فعال می‌کند و اسم فروشنده‌ی حسابداری را به عضو اپ وصل می‌کند.
   فروشنده: فاکتورهای خودش خودکار در فهرست و جمع ماه و هدف می‌آید. */
(function(){
"use strict";
const E = s => esc(String(s == null ? "" : s));
const rpc = async (n, a) => { const r = await sb.rpc(n, a || {}); if (r.error) throw r.error; return r.data; };
const fa = n => Number(n).toLocaleString("fa-IR");
const rl = n => fa(Math.round(Number(n) || 0)) + " ریال";
const msg = e => String((e && e.message) || e || "خطا");
function ago(t){
  if (!t) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000));
  if (m < 1) return "همین الان";
  if (m < 60) return fa(m) + " دقیقه پیش";
  if (m < 1440) return fa(Math.round(m / 60)) + " ساعت پیش";
  return fa(Math.round(m / 1440)) + " روز پیش";
}
function summary(i){
  const names = (i.items || []).map(x => x && x.n).filter(Boolean);
  if (!names.length) return "فاکتور شماره " + i.invoice_no;
  return names.slice(0, 3).join("، ") + (names.length > 3 ? " و " + fa(names.length - 3) + " قلم دیگر" : "");
}

const _stc = {};
async function myStatus(O){
  const c = _stc[O]; if (c && Date.now() - c.t < 60000) return c.v;
  const v = await rpc("acc_my_status", { p_org: O }); _stc[O] = { t: Date.now(), v }; return v;
}
/* ---------- فروشنده: فاکتورهای حسابداری وارد فهرست می‌شوند ---------- */
async function merge(){
  if (!sb || !USER || typeof DATA === "undefined") return;
  let orgs;
  try { orgs = (await rpc("acc_my_orgs") || []).map(x => x.organization_id); } catch (e) { return; }
  if (!orgs.length) { window.ACC_ON = false; return; }
  const from = new Date(Date.now() - 70 * 864e5).toISOString(), to = new Date(Date.now() + 864e5).toISOString();
  const manual = DATA.filter(s => s._org && !s._pending && orgs.indexOf(s.organization_id) > -1);
  const used = new Set(), acc = [];
  for (const O of orgs) {
    let inv = [];
    try { inv = await rpc("acc_my_invoices", { p_org: O, p_from: from, p_to: to }) || []; } catch (e) { continue; }
    const man = manual.filter(s => s.organization_id === O);
    inv.slice().sort((a, b) => new Date(a.invoiced_at) - new Date(b.invoiced_at)).forEach(i => {
      let match = null;
      if (i.kind === "sale") {
        let best = 1e18;
        man.forEach(s => {
          if (used.has(s.id)) return;
          if (Math.round(Number(s.gross_minor != null ? s.gross_minor : s.amount_minor)) !== Number(i.amount_minor)) return;
          const d = Math.abs(new Date(s.sold_at) - new Date(i.invoiced_at));
          if (d <= 36e6 && d < best) { best = d; match = s; }
        });
        if (match) used.add(match.id);
      }
      const amt = (i.kind === "return" ? -1 : 1) * Number(i.amount_minor);
      acc.push({ id: "acc:" + i.id, description: (match && match.description) || summary(i),
        amount_minor: amt, gross_minor: amt, currency_code: "IRR", sold_at: i.invoiced_at, created_at: i.invoiced_at,
        payment_method: null, customer_id: null, organization_id: O, _acc: true, _no: i.invoice_no, _kind: i.kind });
    });
  }
  DATA = DATA.filter(s => !s._acc && !used.has(s.id));
  DATA.forEach(s => { s._wait = !!(s._org && !s._pending && orgs.indexOf(s.organization_id) > -1); });
  DATA = DATA.concat(acc).sort((a, b) => new Date(b.sold_at) - new Date(a.sold_at));
  window.ACC_ON = true;
  try {
    let n = document.getElementById("acc87-note");
    if (!n) { const l = document.getElementById("list-recent"); if (l && l.parentNode) { n = document.createElement("div"); n.id = "acc87-note"; l.parentNode.insertBefore(n, l); } }
    if (n) {
      let bad = null;
      for (const O of orgs) {
        let st = null; try { st = await myStatus(O); } catch (e) { st = null; }
        if (!st) { bad = bad || "نامشخص"; continue; }
        if (st.active && !st.mapped) bad = "نام";
        else if (st.active && !st.live && bad !== "نام") bad = "قطع";
      }
      window.ACC_ON = !bad;
      n.className = "acc87n" + (bad ? " warn" : "");
      n.textContent = !bad ? "✅ فروش‌های تو خودکار از حسابداری می‌آید؛ دستی فقط برای فروشی ثبت کن که فاکتور ندارد."
        : bad === "نام" ? "⚠️ هنوز کد پرسنلی (یا نام) تو در حسابداری به حسابت وصل نشده؛ فعلاً فروش‌هایت را دستی ثبت کن و به مدیر بگو وصل کند."
        : bad === "قطع" ? "⚠️ اتصال به حسابداری فعلاً قطع است؛ تا وصل شود فروش‌هایت را دستی ثبت کن (بعداً با فاکتور تطبیق داده می‌شود)."
        : "⚠️ وضعیت اتصال حسابداری معلوم نشد؛ اگر فاکتورت نیامد، دستی ثبت کن.";
    }
  } catch (e) {}
  try { render(); } catch (e) {}
}
const _ll = window.loadList;
window.loadList = async function(){ const r = await _ll.apply(this, arguments); try { await merge(); } catch (e) {} return r; };

const _re = window.rowEl;
window.rowEl = function(s){
  const row = _re(s);
  try {
    const sm = row.querySelector(".mid small");
    if (s && s._acc) {
      const a = row.querySelector(".row-actions"); if (a) a.remove();
      if (sm) sm.textContent = fdt(s.sold_at) + " · " + (s._kind === "return" ? "↩ برگشت از فروش" : "✅ سند حسابداری") + " · شماره " + s._no;
      row.classList.add("acc87r");
    } else if (s && s._wait && sm) sm.textContent += " · ⏳ منتظر سند حسابداری";
  } catch (e) {}
  return row;
};

/* ---------- مدیر / حسابدار ---------- */
async function load(el){
  const O = el.dataset.org, adm = el.dataset.role === "organization_admin";
  el.classList.add("acc87");
  el.innerHTML = '<div class="sub">در حال دریافت…</div>';
  let st;
  try { st = await rpc("acc_bridge_state", { p_org: O }); } catch (e) { el.innerHTML = '<div class="sub">' + E(msg(e)) + "</div>"; return; }
  if (!st.exists) {
    if (!adm) { el.innerHTML = '<div class="sub">هنوز اتصال حسابداری فعال نشده؛ مدیر سازمان باید فعالش کند.</div>'; return; }
    el.innerHTML = '<div class="sub">فاکتورهای نرم‌افزار حسابداری خودکار به گوشی هر فروشنده می‌رسد. دیگر لازم نیست فروشنده دستی ثبت کند و بحث «من فروختم» تمام می‌شود. فقط باید موقع صدور فاکتور، کد پرسنلی یا نام فروشنده در فاکتور وارد شود.</div>' +
      '<label>نام نرم‌افزار حسابداری</label><input id="a87-src" value="شاتوت">' +
      '<label>مبلغ فاکتورها در آن نرم‌افزار به چه واحدی است؟</label><select id="a87-unit"><option value="1">ریال</option><option value="10">تومان</option></select>' +
      '<div class="row-btns"><button id="a87-go" type="button">فعال‌سازی اتصال</button></div><div class="sub" id="a87-out"></div>';
    el.querySelector("#a87-go").onclick = async () => {
      const b = el.querySelector("#a87-go"); b.disabled = true;
      try {
        const r = await rpc("acc_bridge_setup", { p_org: O, p_source: el.querySelector("#a87-src").value, p_unit: Number(el.querySelector("#a87-unit").value), p_rotate: false });
        showKey(el, O, r.key, el.querySelector("#a87-src").value);
      } catch (e) { el.querySelector("#a87-out").textContent = "ناموفق: " + msg(e); b.disabled = false; }
    };
    return;
  }
  const live = st.last_seen && (Date.now() - new Date(st.last_seen).getTime()) < 20 * 60000;
  let h = '<div class="st ' + (live ? "ok" : "bad") + '">' + (st.last_seen ? (live ? "🟢 وصل است" : "🔴 قطع است") + " · آخرین ارتباط " + ago(st.last_seen) : "⏳ هنوز برنامه‌ی صندوق وصل نشده") + "</div>";
  h += '<div class="sub">' + E(st.source) + " · " + fa(st.total) + " فاکتور دریافت شده</div>";
  if (st.last) h += '<div class="sub">آخرین فاکتور: شماره ' + E(st.last.no) + " · " + rl(st.last.amount_minor) + " (معادل " + fa(Math.round(st.last.amount_minor / 10)) + " تومان) · " + E(st.last.seller || "") + " · " + ago(st.last.at) + "<br>اگر این مبلغ با فاکتور واقعی نمی‌خواند، واحد را پایین عوض کن.</div>";
  const un = (st.map || []).filter(m => !m.membership_id);
  if (un.length) h += '<div class="st bad">⚠️ ' + fa(un.length) + " نام/کد فروشنده هنوز به کسی وصل نشده؛ تا وصل نشود فروشش به هیچ گوشی‌ای نمی‌رسد.</div>";
  h += '<b class="sub-h">کد پرسنلی یا اسم در حسابداری ← عضو اپ</b>';
  (st.map || []).forEach(m => {
    h += '<div class="mp' + (m.membership_id ? "" : " un") + '"><b>' + E(m.label) + " · " + fa(m.n) + " فاکتور</b><select data-k=\"" + E(m.key) + '"><option value="">— وصل نشده —</option>' +
      (st.members || []).map(x => '<option value="' + E(x.membership_id) + '"' + (x.membership_id === m.membership_id ? " selected" : "") + ">" + E(x.name) + "</option>").join("") + "</select></div>";
  });
  if (!(st.map || []).length) h += '<div class="sub">هنوز نام یا کدی نیامده؛ بعد از اولین فاکتور اینجا پر می‌شود.</div>';
  if (adm) h += '<label>واحد مبلغ در نرم‌افزار حسابداری</label><select id="a87-unit2"><option value="1"' + (st.unit === 1 ? " selected" : "") + '>ریال</option><option value="10"' + (st.unit === 10 ? " selected" : "") + ">تومان</option></select>";
  h += '<div class="row-btns"><button id="a87-rep" type="button">گزارش این ماه: حسابداری یا ثبت دستی</button>' +
    (adm ? '<button id="a87-save" class="sec" type="button">ذخیره‌ی واحد</button><button id="a87-rot" class="sec" type="button">ساخت کلید جدید</button>' : "") + '</div><div class="sub" id="a87-out"></div><div id="a87-rp"></div>';
  el.innerHTML = h;
  const out = el.querySelector("#a87-out");
  el.querySelectorAll(".mp select").forEach(s => s.onchange = async () => {
    try { await rpc("acc_map_set", { p_org: O, p_key: s.dataset.k, p_membership: s.value || null }); if (window.ACC89) ACC89.refresh(); out.textContent = "ذخیره شد."; s.parentNode.classList.toggle("un", !s.value); }
    catch (e) { out.textContent = "ذخیره نشد: " + msg(e); }
  });
  el.querySelector("#a87-rep").onclick = () => report(el, O);
  const sv = el.querySelector("#a87-save");
  if (sv) sv.onclick = async () => { try { await rpc("acc_bridge_setup", { p_org: O, p_source: st.source, p_unit: Number(el.querySelector("#a87-unit2").value), p_rotate: false }); out.textContent = "ذخیره شد؛ از فاکتورهای بعدی اعمال می‌شود (برنامه‌ی صندوق ۳ روز اخیر را دوباره می‌فرستد و درست می‌شوند)."; } catch (e) { out.textContent = "ذخیره نشد: " + msg(e); } };
  const rt = el.querySelector("#a87-rot");
  if (rt) rt.onclick = async () => {
    if (!await UI.confirm("کلید جدید ساخته شود؟ کلید قبلی از کار می‌افتد و باید فایل تنظیمات تازه را روی کامپیوتر صندوق بگذاری.")) return;
    try { const r = await rpc("acc_bridge_setup", { p_org: O, p_source: st.source, p_unit: Number(el.querySelector("#a87-unit2").value), p_rotate: true }); showKey(el, O, r.key, st.source); } catch (e) { out.textContent = "ناموفق: " + msg(e); }
  };
}
function showKey(el, O, key, source){
  const cfg = JSON.stringify({ url: "https://hdblioqfcudgkgdfwnlh.supabase.co", anon: "sb_publishable_utooTW20Fux-zUDQW9UZPQ_uw3NZgRV", org: O, key: key, source: source || "", mode: "csv", folder: "C:\\ExportShatoot", intervalSeconds: 60 }, null, 2);
  el.innerHTML = '<div class="st ok">✅ اتصال ساخته شد</div><div class="sub">این کلید فقط همین‌جا و همین یک‌بار نشان داده می‌شود. فایل تنظیمات را دانلود کن و کنار برنامه‌ی صندوق (پوشه‌ی bridge) بگذار.</div><div class="keybox">' + E(key) + "</div>" +
    '<div class="row-btns"><button id="a87-dl" type="button">دانلود فایل تنظیمات (config.json)</button></div><ol><li>پوشه‌ی bridge را روی کامپیوتر صندوق بگذار.</li><li>config.json را داخل همان پوشه بگذار.</li><li>اول test.bat را بزن؛ باید چند فاکتور نمونه نشان بدهد. بعد روی install.bat دوبار کلیک کن. تمام.</li></ol>';
  el.querySelector("#a87-dl").onclick = () => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([cfg], { type: "application/json" })); a.download = "config.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}
async function report(el, O){
  const box = el.querySelector("#a87-rp"); box.innerHTML = '<div class="sub">در حال دریافت…</div>';
  try {
    const ji = jalaliInfo(), from = new Date(ji.start), to = new Date(ji.start); to.setDate(to.getDate() + ji.len);
    const r = await rpc("acc_org_report", { p_org: O, p_from: from.toISOString(), p_to: to.toISOString() });
    let h = "<b class=\"sub-h\">" + E(ji.name) + "</b><table><tr><th>فروشنده</th><th>حسابداری</th><th>ثبت دستی</th><th>اختلاف</th></tr>";
    (r.sellers || []).forEach(s => { const d = (Number(s.man_total) || 0) - (Number(s.acc_total) || 0); h += "<tr><td>" + E(s.name) + "</td><td>" + fa(Math.round((Number(s.acc_total) || 0) / 10)) + "</td><td>" + fa(Math.round((Number(s.man_total) || 0) / 10)) + "</td><td>" + (d ? fa(Math.round(d / 10)) : "—") + "</td></tr>"; });
    h += "</table><div class=\"sub\">همه‌ی مبلغ‌ها به تومان. «اختلاف» = ثبت دستی منهای حسابداری؛ مثبت یعنی فروشنده بیشتر از حسابداری ثبت کرده.</div>";
    if ((r.unmapped || []).length) h += '<div class="st bad">⚠️ فاکتور بدون عضو اپ: ' + r.unmapped.map(u => E(u.label) + " (" + fa(u.n) + " فاکتور، " + fa(Math.round(u.total / 10)) + " تومان)").join("، ") + "</div>";
    if ((r.unproven || []).length) {
      h += '<b class="sub-h">فروش‌های دستی بدون سند در حسابداری</b><table><tr><th>فروشنده</th><th>مبلغ (تومان)</th><th>توضیح</th></tr>';
      r.unproven.forEach(u => { h += "<tr><td>" + E(u.name || "؟") + "<br><small>" + E(fdt(u.at)) + "</small></td><td>" + fa(Math.round(u.amount_minor / 10)) + "</td><td>" + E(u.desc || "") + "</td></tr>"; });
      h += "</table>";
    } else h += '<div class="st ok">✅ همه‌ی ثبت‌های دستی سند حسابداری دارند.</div>';
    box.innerHTML = h;
  } catch (e) { box.innerHTML = '<div class="sub">' + E(msg(e)) + "</div>"; }
}
window.ACC87 = { load, merge };
})();
