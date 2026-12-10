
let sb = null;
try {
  if (!window.supabase) throw new Error("کتابخانه Supabase در دسترس نیست.");
  sb = window.supabase.createClient(
    "https://hdblioqfcudgkgdfwnlh.supabase.co",
    "sb_publishable_utooTW20Fux-zUDQW9UZPQ_uw3NZgRV"
  );
} catch (e) {
  window.__dbg("ساخت اتصال Supabase ناموفق بود: " + e.message);
}
const $ = id => document.getElementById(id);
let UNIT = "IRR", mode = "login", smode = "quick", USER = null, WS = null, DATA = [], curSet = false, EDITING = null, EDIT_ORIG = null;
let SETTINGS = { commissionRate: 0 }, TARGETS = {}, TARGET_IDS = {}, MY_ORGS = [], MY_BR = {}, NAMING = false;
const DEC = { IRT: 0, IRR: 0, USD: 2, EUR: 2 };
const CUR_FA = { IRT: "تومان", IRR: "ریال", USD: "دلار", EUR: "یورو" };

function show(v){
  ["v-land","v-auth","v-recover","v-home"].forEach(x => $(x).classList.toggle("hide", x !== v));
  say("");
}
let _sayT = null;
function say(t, type){
  const m = $("msg");
  clearTimeout(_sayT);
  m.textContent = t || "";
  m.className = "msg" + (t ? (type === "ok" ? " ok" : " err") : "");
  if (t) _sayT = setTimeout(() => { m.className = "msg"; m.textContent = ""; }, type === "ok" ? 3500 : 7000);
}
$("msg").onclick = () => say("");
function noSb(){
  /* v94: کتابخانه‌ی اتصال روی اینترنت ضعیف لود نشده؛ خودکار دوباره می‌گیریم و صفحه را تازه می‌کنیم */
  say("اینترنت ضعیف است؛ دارم دوباره وصل می‌شوم…");
  try {
    const last = Number(sessionStorage.getItem("sb_retry") || 0);
    if (Date.now() - last < 20000) { say("اینترنت وصل نیست. اتصال را چک کن و چند ثانیه بعد دوباره امتحان کن."); return true; }
    sessionStorage.setItem("sb_retry", String(Date.now()));
    const s = document.createElement("script");
    s.src = "supabase.min.js?r=" + Date.now();
    s.onload = () => location.reload();
    s.onerror = () => say("اینترنت وصل نیست. اتصال را چک کن و چند ثانیه بعد دوباره امتحان کن.");
    document.head.appendChild(s);
  } catch (e) {}
  return true;
}
function fa(e){
  const s = (e && e.message) || "";
  if (s.includes("Invalid login")) return "ایمیل یا رمز عبور اشتباه است.";
  if (s.includes("already registered")) return "این ایمیل قبلاً ثبت‌نام کرده است.";
  if (/at least \d+/.test(s) || s.includes("weak")) return "رمز عبور باید حداقل ۸ کاراکتر باشد.";
  if (s.includes("rate limit")) return "تعداد درخواست‌ها زیاد بود. چند دقیقه بعد دوباره تلاش کنید.";
  if (s.includes("not confirmed")) return "ابتدا ایمیل خود را تأیید کنید.";
  return "خطا: " + s;
}
function num(s){
  if (s == null) return NaN;
  s = String(s)
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[,٬،\s]/g, "")
    .replace("٫", ".");
  return s === "" ? NaN : Number(s);
}
function fmt(m, c){
  const d = DEC[c] || 0;
  return (m / Math.pow(10, d)).toLocaleString("fa-IR", { maximumFractionDigits: d });
}
function todayStr(){ return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function store(fn){ try { return fn(); } catch (e) { return null; } }

