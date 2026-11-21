
/* ===== v58: فرمت کد کالا بر اساس سازمان =====
   هر سازمان کدگذاری خودش را دارد (مثلاً آراستین: «1000» + ۵ رقم = 100028232). اپ دو کار می‌کند:
   ۱) از کدهای واقعیِ ثبت‌شده در همین گوشی، پیشوند و طول رایج سازمان را یاد می‌گیرد (برای هر سازمانی کار می‌کند)
   ۲) برای سازمان‌های شناخته‌شده یک مقدار آغازین دارد (SEED) تا از همان فروش اول مثال درست دیده شود
   اگر کاربر فقط بخش آخر کد را بزند، کد کامل پیشنهاد می‌شود (خودکار اعمال نمی‌شود) */
(function(){
"use strict";
const SEED = [{ re: /آراستین/, prefix: "1000", tail: 5 }];
const MAXK = 40;
const nz = t => String(t || "").replace(/ي/g, "ی").replace(/ك/g, "ک");
const faD = v => String(v).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);
const latin = v => String(v).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
function ctx(){
  try { const t = pickTarget(); if (t === "personal") return { id: "personal", name: "" };
    const m = (MY_ORGS || []).find(x => x.membership_id === t); return m ? { id: m.organization_id, name: m.organization_name || "" } : { id: "personal", name: "" }; }
  catch (e) { return { id: "personal", name: "" }; }
}
const key = c => "code_fmt_" + (USER ? USER.id : "") + "_" + c.id;
function load(c){ try { const a = JSON.parse(localStorage.getItem(key(c)) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function save(c, a){ try { localStorage.setItem(key(c), JSON.stringify(a.slice(-MAXK))); } catch (e) {} }
function fmt(){
  const c = ctx(), codes = load(c).filter(x => /^\d{6,}$/.test(x));
  if (codes.length >= 2) {
    const cnt = {}; codes.forEach(x => cnt[x.length] = (cnt[x.length] || 0) + 1);
    const L = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || b - a)[0], same = codes.filter(x => x.length === L);
    if (same.length >= 3) {
      let pre = same[0]; same.forEach(x => { while (!x.startsWith(pre)) pre = pre.slice(0, -1); });
      const sd0 = SEED.find(x => x.re.test(nz(c.name)));
      if (sd0 && pre.startsWith(sd0.prefix)) pre = sd0.prefix;                 /* مقدار شناخته‌شده‌ی سازمان بر حدس مقدم است */
      else if (pre.length > L - 3) pre = pre.slice(0, Math.max(2, L - 5));      /* چند کد پشت‌سرهم، پیشوند را بیش‌ازحد بلند نمی‌کند: دنباله دست‌کم ۳ رقم */
      if (pre.length >= 2 && pre.length < L) return { prefix: pre, tail: L - pre.length, last: same[same.length - 1] };
    }
  }
  const sd = SEED.find(x => x.re.test(nz(c.name)));
  return sd ? { prefix: sd.prefix, tail: sd.tail, last: null } : null;
}
function sample(f){ return f.last || (f.prefix + "28232".repeat(3).slice(0, f.tail)); }
function ph(){ const f = fmt(); return f ? "مثلاً " + faD(sample(f)) : "کد یا بارکد کالا"; }
function refresh(){ const p = ph(); document.querySelectorAll("#items .i-code").forEach(i => { if (i.placeholder !== p) i.placeholder = p; }); }
function suggest(inp){
  const b = inp.parentNode.querySelector(".code-sug"); if (!b) return;
  const f = fmt(), v = inp.value.trim();
  if (f && /^\d+$/.test(v) && v.length === f.tail && !v.startsWith(f.prefix)) { const full = f.prefix + v; b.dataset.full = full; b.textContent = "کد کامل؟ " + full; b.classList.remove("hide"); }
  else { b.classList.add("hide"); b.dataset.full = ""; }
}
document.addEventListener("input", e => {
  const t = e.target; if (!t || !t.classList || !t.classList.contains("i-code")) return;
  const v = latin(t.value); if (v !== t.value) t.value = v;   /* رقم فارسی/عربی → انگلیسی، تا با بارکد و کدهای قبلی یکی باشد */
  suggest(t);
});
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest(".code-sug"); if (!b || !b.dataset.full) return;
  const inp = b.parentNode.querySelector(".i-code"); if (!inp) return;
  inp.value = b.dataset.full; b.classList.add("hide"); b.dataset.full = "";
  inp.dispatchEvent(new Event("input", { bubbles: true }));
});
const _ubs = window.updateBranchSel;
if (typeof _ubs === "function") window.updateBranchSel = function(){ const r = _ubs.apply(this, arguments); try { refresh(); } catch (e) {} return r; };
const _sp = window.setPage;
if (typeof _sp === "function") window.setPage = function(p){ const r = _sp.apply(this, arguments); if (p === "add") try { refresh(); } catch (e) {} return r; };
window.CF58 = {
  ph,
  learn(){
    const c = ctx(), a = load(c);
    document.querySelectorAll("#items .i-code").forEach(i => {
      const v = latin(i.value).trim().replace(/\s+/g, "");
      if (v && v.length <= 30) { const k = a.indexOf(v); if (k > -1) a.splice(k, 1); a.push(v); }
    });
    save(c, a); refresh();
  },
  fmt, _ctxName: () => ctx().name
};
})();
