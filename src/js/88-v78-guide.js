/* ===== v78: راهنمای کوتاه سه نقش + ثبت خطای اپ برای پنل سلامت =====
   دکمه‌ی «؟» گوشه‌ی صفحه (فقط وقتی وارد شده‌ای یا میز حراست باز است). خطاها با log_client_error (SQL v78) فرستاده می‌شوند. */
(function(){
"use strict";
const $$ = id => document.getElementById(id);
const E = s => esc(String(s == null ? "" : s));

/* ---- ثبت خطا: حداکثر ۵ خطای متفاوت در هر بار باز شدن اپ؛ خطای اینترنت نادیده گرفته می‌شود ---- */
let sent = 0; const seen = {};
function report(src, msg){
  try {
    msg = String(msg || "").slice(0, 300);
    if (!msg || /ResizeObserver|Script error|Non-Error promise|Load failed|Failed to fetch|NetworkError|AbortError|network/i.test(msg)) return;
    if (seen[msg] || sent >= 5) return; seen[msg] = 1; sent++;
    if (typeof sb === "undefined" || !sb) return;
    sb.rpc("log_client_error", { p_ver: typeof APP_VER !== "undefined" ? APP_VER : 0, p_src: String(src || "").slice(0, 120), p_msg: msg }).then(function(){}, function(){});
  } catch (e) {}
}
window.addEventListener("error", e => report((e.filename || "").split("/").pop() + ":" + (e.lineno || ""), e.message));
window.addEventListener("unhandledrejection", e => { const r = e.reason; report("promise", (r && r.message) || r); });

/* ---- راهنما ---- */
const G = {
  seller: ["فروشنده", [
    ["ثبت فروش", "دکمه‌ی گرد «+» پایین صفحه را بزن، مبلغ و توضیح را بنویس و ذخیره کن."],
    ["فروش امروز", "در صفحه‌ی خانه روی کارت «فروش امروز» بزن تا فقط فروش‌های امروز را ببینی."],
    ["فهرست فروش‌ها", "دکمه‌ی «فروش‌ها» پایین صفحه: جستجو کن و بازه (امروز، ماه، سال) را انتخاب کن."],
    ["ثبت اشتباه شد؟", "در «فروش‌ها» روی آیکن سطل بزن و دلیل را بنویس. تا چند ساعت اول می‌توانی فروش خودت را حذف کنی؛ مدیر از آن خبردار می‌شود."],
    ["اینترنت ضعیف است؟", "فروش روی گوشی نگه داشته می‌شود و وقتی اینترنت برگشت، خودکار ارسال می‌شود."],
    ["عضویت در سازمان", "کد یا لینک دعوت را از مدیر بگیر. بعد از تأیید مدیر، به سازمان وصل می‌شوی."]]],
  manager: ["مدیر", [
    ["راه‌اندازی", "دکمه‌ی «سازمان» ← بخش «راه‌اندازی و دعوت»: بخش، درب، حراست و لینک یا QR دعوت را همان‌جا بساز."],
    ["نشان قرمز", "عدد روی دکمه‌ی «سازمان» یعنی چند نفر منتظر تأیید تو هستند. بزن و تأیید یا رد کن."],
    ["داشبورد زنده", "بخش «داشبورد زنده امروز» هر ۱۰ ثانیه فروش تازه را نشان می‌دهد."],
    ["حراست و راننده‌ها", "حوادث، فاکتورهای حراست و دفتر راننده‌ها (پورسانت و تسویه) در همان صفحه‌ی سازمان است."],
    ["اشتراک", "بخش «اشتراک و پرداخت»: ۷ روز دموی رایگان، بعد پرداخت کارت‌به‌کارت یا ثبت کد اشتراک."]]],
  guard: ["حراست", [
    ["ورود و خروج", "با «ثبت ورود آقا یا خانم» و «ثبت خروج آقا یا خانم» هر نفر را ثبت کن."],
    ["خرید", "بعد از خروج می‌پرسد «خرید کرد؟». اگر بله، فاکتور را وارد کن؛ اگر نه، دلیل را انتخاب کن."],
    ["ثبت اشتباه", "ثبت‌های اخیر پایین صفحه است؛ ثبت اشتباه را تا ۱۴ دقیقه می‌توانی برگردانی."],
    ["حادثه", "دکمه‌ی «گزارش حادثه» را بزن، نوع و اهمیت را انتخاب کن و کوتاه توضیح بده."],
    ["راننده‌ها", "اگر کارت «دفتر راننده‌ها» دیده می‌شود، ورود گروه، فاکتور و خروج را از همان‌جا ثبت کن."]]]
};
function guardOpen(){ const g = $$("gd-ov"); if (!g || !g.children.length) return false; try { return getComputedStyle(g).display !== "none" && !g.classList.contains("hide"); } catch (e) { return false; } }
function role(){
  if (guardOpen()) return "guard";
  const L = (typeof MY_ORGS !== "undefined" && MY_ORGS) || [];
  return L.some(m => m.status === "approved" && (m.role === "organization_admin" || m.role === "accountant")) ? "manager" : "seller";
}
let fab = null, sheet = null;
const seenKey = r => "guide78_" + r;
const wasSeen = r => { try { return localStorage.getItem(seenKey(r)) === "1"; } catch (e) { return false; } };
const mark = r => { try { localStorage.setItem(seenKey(r), "1"); } catch (e) {} };
function draw(r){
  const tabs = Object.keys(G).map(k => '<button type="button" class="' + (k === r ? "on" : "") + '" data-g78="tab" data-r="' + k + '">' + G[k][0] + '</button>').join("");
  const steps = G[r][1].map((s, i) => '<li><span class="g78-n">' + (i + 1).toLocaleString("fa-IR") + '</span><div><b>' + E(s[0]) + '</b><small>' + E(s[1]) + '</small></div></li>').join("");
  sheet.innerHTML = '<div class="g78-m"><div class="g78-h"><b>راهنمای کوتاه</b><button type="button" class="g78-x" data-g78="x" aria-label="بستن">✕</button></div><div class="g78-tabs" role="tablist">' + tabs + '</div>' + diagram(r) + '<ol>' + steps + '</ol><button type="button" class="btn" data-g78="x">فهمیدم</button><div class="g78-foot"><a href="terms.html" target="_blank" rel="noopener">قوانین و حریم خصوصی</a></div></div>';
}
function diagram(r){
  const hi = k => k === r ? "#355982" : "none", tx = k => k === r ? "#fff" : "currentColor";
  if (r === "guard") return '<svg class="g78-svg" viewBox="0 0 260 90" width="260" height="90" role="img" aria-label="میز حراست"><rect x="6" y="8" width="118" height="52" rx="14" fill="#16a34a"/><text x="65" y="40" text-anchor="middle" font-size="14" fill="#fff">ورود</text><rect x="136" y="8" width="118" height="52" rx="14" fill="#dc2626"/><text x="195" y="40" text-anchor="middle" font-size="14" fill="#fff">خروج</text><text x="130" y="82" text-anchor="middle" font-size="11" fill="currentColor">دو دکمه‌ی بزرگ؛ هر نفر یک بار</text></svg>';
  const L = r === "manager" ? [["خانه", 0], ["فروش‌ها", 0], ["+", 0], ["سازمان", 1]] : [["خانه", 0], ["فروش‌ها", 0], ["+", 1], ["سازمان", 0]];
  const k = r === "manager" ? "manager" : "seller";
  const body = L.map((x, i) => '<rect x="' + (8 + i * 62) + '" y="12" width="56" height="40" rx="12" fill="' + (x[1] ? "#355982" : "none") + '" stroke="#8aa4c4"/><text x="' + (36 + i * 62) + '" y="37" text-anchor="middle" font-size="12" fill="' + (x[1] ? "#fff" : "currentColor") + '">' + x[0] + '</text>').join("") + (r === "manager" ? '<circle cx="198" cy="14" r="8" fill="#dc2626"/><text x="198" y="18" text-anchor="middle" font-size="10" fill="#fff">2</text>' : "");
  return '<svg class="g78-svg" viewBox="0 0 260 90" width="260" height="90" role="img" aria-label="نوار پایین اپ">' + body + '<text x="130" y="80" text-anchor="middle" font-size="11" fill="currentColor">' + (r === "manager" ? "عدد قرمز یعنی منتظر تأیید تو" : "برای ثبت فروش این دکمه را بزن") + '</text></svg>';
}
function open(r){
  r = r || role(); mark(r);
  if (!sheet) { sheet = document.createElement("div"); sheet.id = "g78"; sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); document.body.appendChild(sheet); }
  draw(r); if (fab) fab.classList.remove("pulse");
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-g78]"); if (!b) return; const a = b.dataset.g78;
  if (a === "x") { if (sheet) { sheet.remove(); sheet = null; } }
  else if (a === "tab") draw(b.dataset.r);
  else if (a === "fab") open();
});
function tick(){
  const logged = typeof USER !== "undefined" && USER, show = logged || guardOpen();
  if (!show) { if (fab) fab.classList.add("hide"); return; }
  if (!fab) { fab = document.createElement("button"); fab.id = "g78-fab"; fab.type = "button"; fab.setAttribute("aria-label", "راهنمای کوتاه"); fab.dataset.g78 = "fab"; fab.textContent = "؟"; document.body.appendChild(fab); }
  fab.classList.remove("hide"); fab.classList.toggle("pulse", !wasSeen(role()));
}
setInterval(tick, 2000); setTimeout(tick, 800);
window.GUIDE = { open };
})();
