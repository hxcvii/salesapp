
/* ===== v57: فروش موقت در بخش دیگر =====
   مشاوری که بخش پیش‌فرضش «بچگانه» است، اگر موقتاً در بخش دیگری کالایی فروخت، همان فروش را در آن بخش ثبت می‌کند.
   - فقط برای همین یک فروش؛ بعد از ثبت، خودکار به بخش خودش برمی‌گردد
   - فروش به نام خودش (پورسانت) و در آمار همان بخشی که کالا در آن فروخته شده حساب می‌شود
   - تا وقتی سرور (sql/v57-temp-branch-sale.sql) آماده نباشد، این بخش اصلاً دیده نمی‌شود
   اتصال به فرم ثبت: TB56.apply(row) پیش از ذخیره، TB56.done() و TB56.msg() بعد از ذخیره */
(function(){
"use strict";
const KOK = "tb57_ok";
let OK = false, T = null, OPEN = false, MSG = "";
const ALL = {};
const el = id => document.getElementById(id);
const tgt = () => { try { return pickTarget(); } catch (e) { return "personal"; } };
const orgM = () => { const t = tgt(); return t === "personal" ? null : ((MY_ORGS || []).find(m => m.membership_id === t) || null); };
const mine = () => (MY_BR && MY_BR[tgt()]) || [];
function home(){
  const l = mine(); if (!l.length) return null;
  const w = el("s-branch-wrap"), sel = el("s-branch");
  const id = (w && !w.classList.contains("hide") && sel && sel.value) || l[0].id;
  return l.find(b => b.id === id) || l[0];
}
function others(){
  const m = orgM(); if (!m) return [];
  const ids = new Set(mine().map(b => b.id));
  return (ALL[m.organization_id] || []).filter(b => !ids.has(b.id));
}
const eligible = () => OK && !EDITING && !!orgM() && mine().length > 0 && others().length > 0;

async function capability(){
  if (!sb || !USER) return;
  let ok = false;
  try {
    const r = await sb.rpc("temp_branch_sales_supported");
    if (r.error) ok = isNet(r.error) ? (localStorage.getItem(KOK) === "1") : false;
    else { ok = r.data === true; try { localStorage.setItem(KOK, ok ? "1" : "0"); } catch (e) {} }
  } catch (e) { try { ok = localStorage.getItem(KOK) === "1"; } catch (x) {} }
  OK = ok;
}
async function loadAll(){
  const m = orgM(); if (!m || !OK || ALL[m.organization_id] || !sb) return;
  try {
    const r = await sb.from("branches").select("id,name").eq("organization_id", m.organization_id).order("created_at");
    if (!r.error) ALL[m.organization_id] = r.data || [];
  } catch (e) {}
}
const ORDER = ["مردانه", "بچگانه", "کیف", "زنانه", "جوراب"];   /* ترتیب نمایش: مردانه، بچگانه، کیف و کفش، زنانه، جوراب و لباس زیر */
const nz = t => String(t || "").replace(/ي/g, "ی").replace(/ك/g, "ک");
const rank = n => { const i = ORDER.findIndex(k => nz(n).includes(k)); return i < 0 ? 99 : i; };
/* همه‌ی بخش‌هایی که می‌شود انتخاب کرد: بخش‌های خودش + (اگر سرور آماده باشد) بقیه‌ی بخش‌های سازمان */
function menu(){
  const m = orgM(); if (!m) return [];
  const seen = new Set(), l = [];
  mine().concat(OK ? others() : []).forEach(b => { if (!seen.has(b.id)) { seen.add(b.id); l.push(b); } });
  return l.map((b, i) => ({ b, i })).sort((x, y) => rank(x.b.name) - rank(y.b.name) || x.i - y.i).map(x => x.b);
}
function box(){
  const w = el("tb-wrap"); if (!w) return null;
  if (!w.dataset.bound) {
    w.dataset.bound = "1";
    w.addEventListener("click", ev => {
      const b = ev.target.closest("button[data-a]"); if (!b) return;
      if (b.dataset.a === "pick") {
        const id = b.dataset.id, o = others().find(x => x.id === id);
        if (o) { if (OK) T = { id: o.id, name: o.name }; }
        else if (mine().some(x => x.id === id)) { T = null; const sel = el("s-branch"); if (sel) sel.value = id; }
        paint();
      }
    });
  }
  return w;
}
/* نشانک کنار عنوان کشوها، تا وقتی بسته‌اند هم معلوم باشد چه چیزی انتخاب یا پر شده */
function hint(){
  const d = el("s-desc"), h = el("ds-h");
  if (h) { const x = d && d.value.trim() ? "<em>✓</em>" : ""; if (h.innerHTML !== x) h.innerHTML = x; }
  const sh = el("sb-h"), sb = el("sb-box");
  if (sh) {
    let x = "";
    if (sb && !sb.classList.contains("hide")) {
      if (T && eligible()) x = '<em class="t">⚡ ' + esc(T.name) + '</em>';
      else { const h2 = home(); if (h2) x = "<em>" + esc(h2.name) + "</em>"; }
    }
    if (sh.innerHTML !== x) sh.innerHTML = x;
  }
}
function paint(){
  const w = box(), sb = el("sb-box"), pa = el("p-add");
  if (T && (!eligible() || !others().some(o => o.id === T.id))) T = null;   /* سازمان یا بخش‌ها عوض شده */
  const list = menu(), show = !!orgM() && !EDITING && list.length >= 1;   /* حتی با یک بخش دیده می‌شود تا معلوم باشد فروش در کدام بخش ثبت می‌شود */
  if (sb) sb.classList.toggle("hide", !show);
  if (pa) pa.classList.toggle("sb58", show);
  if (!w) return;
  if (!show) { w.innerHTML = ""; w.dataset.h = ""; hint(); return; }
  const h = home(), hn = esc(h ? h.name : ""), cur = T ? T.id : (h ? h.id : "");
  const ownIds = new Set(mine().map(b => b.id));
  let s = '<p class="sb-p">این فروش در کدام بخش ثبت شود؟ خودت انتخاب کن.</p><div class="sb-chips" role="radiogroup" aria-label="بخش فروش">' +
    list.map(b => { const on = b.id === cur, oth = !ownIds.has(b.id);
      return '<button type="button" role="radio" aria-checked="' + (on ? "true" : "false") + '" class="sb-chip' + (on ? " on" : "") + (oth ? " oth" : "") + '" data-a="pick" data-id="' + esc(b.id) + '">' + esc(b.name) + (oth ? "<small>موقت</small>" : "") + "</button>"; }).join("") + "</div>";
  if (!OK && !others().length) s += '<p class="sb-p" style="margin:8px 0 0">فعلاً فقط بخش خودت قابل انتخاب است؛ انتخاب بخش‌های دیگر بعد از فعال‌شدن «فروش موقت» برای سازمان باز می‌شود.</p>';
  if (T) s += '<div class="tb-on" role="status"><i aria-hidden="true">⚡</i><div><b>این فروش در «' + esc(T.name) + '» ثبت می‌شود</b><small>موقت و فقط برای همین یک فروش؛ بعدش خودکار به «' + hn + '» برمی‌گردی.</small></div></div>';
  if (w.dataset.h !== s) { w.innerHTML = s; w.dataset.h = s; }
  hint();
}
async function refresh(){ try { await capability(); await loadAll(); } catch (e) {} paint(); }

/* وصل شدن به برنامه (بدون دست‌زدن به منطق قبلی) */
const _ubs = window.updateBranchSel;
if (typeof _ubs === "function") window.updateBranchSel = function(){ const r = _ubs.apply(this, arguments); try { refresh(); } catch (e) {} return r; };
const _sp = window.setPage;
if (typeof _sp === "function") window.setPage = function(p){ const r = _sp.apply(this, arguments); if (p === "add") { OPEN = false; setTimeout(() => { paint(); const sb = el("sb-box"); if (sb && !sb.classList.contains("hide")) sb.open = mine().length > 1; }, 0); } return r; };
document.addEventListener("change", e => { if (e.target && e.target.id === "s-branch") paint(); });
document.addEventListener("input", e => { if (e.target && e.target.id === "s-desc") hint(); });
setInterval(hint, 800);   /* مقدار توضیحات گاهی از برنامه پر می‌شود (اسکن، ویرایش) */

window.TB56 = {
  apply(row){
    MSG = "";
    if (!T || !row || !eligible()) return;
    const h = home();
    row.branch_id = T.id; row.is_temp_branch = true; row.home_branch_id = h ? h.id : null;
    MSG = "✅ فروش در بخش «" + T.name + "» ثبت شد (موقت).";
  },
  done(){ T = null; OPEN = false; ["ds-box", "sb-box"].forEach(i => { const b = el(i); if (b) b.open = false; }); paint(); },
  msg(){ const m = MSG; MSG = ""; return m; },
  state: () => ({ ok: OK, temp: T, eligible: eligible() }),
  _set(o){ if ("ok" in o) OK = o.ok; if (o.all) Object.assign(ALL, o.all); paint(); }   /* فقط برای تست */
};
})();
