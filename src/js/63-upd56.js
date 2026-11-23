
/* ===== v56: اعلان به‌روزرسانی (بنر + زنگ) و پیام «تازه‌های نسخه» بعد از اولین باز شدن =====
   روش انتشار نسخه‌ی تازه (سه کار، همیشه با هم):
   ۱) APP_VER را بالا ببر  ۲) یک ردیف تازه به اول RELEASES اضافه کن  ۳) همان عدد را در version.json بگذار
   - کاربرانی که اپ را باز دارند: از روی version.json بنر «نسخه‌ی تازه آماده است» + یک اعلان در زنگ می‌بینند
   - بعد از بستن و بازکردن اپ: همین‌جا تازه‌ها یک‌بار (برای هر دستگاه) نشان داده می‌شود */
(function(){
"use strict";
const APP_VER = 70;
const SEEN = "upd56_seen";
const RELEASES = [
  { v: 70, date: "2026-11-23", items: [
    { e: "🛡️", k: "new", t: "ظاهر تازه‌ی میز حراست", p: "چیدمان جدید با شمار آقا و خانم داخل فروشگاه، دکمه‌های بزرگ‌تر ورود و خروج، و فهرست آخرین ثبت‌ها با آیکن." },
    { e: "⚠️", k: "new", t: "گزارش حادثه زیباتر و سریع‌تر", p: "نوع حادثه و اهمیت با یک لمس انتخاب می‌شود و فرم از پایین صفحه باز می‌شود." }
  ] },
  { v: 69, date: "2026-11-22", items: [
    { e: "📝", k: "new", t: "درخواست اصلاح", p: "اگر فروش بعد از ۲۴ ساعت یا بعد از صدور فاکتور اشتباه بود، از «⋯» کنار فروش دلیل را بنویس و درخواست بده. حسابدار بررسی می‌کند، اصلاح می‌کند یا با دلیل رد می‌کند و نتیجه به تو اعلان می‌شود." },
    { e: "🔁", k: "new", t: "تعویض کالا", p: "کالای قدیمی مرجوع و کالای جدید ثبت می‌شود و اختلاف قیمت همان‌جا حساب می‌شود؛ حساب تمیز می‌ماند. تعویض فروشنده بعد از تأیید مدیر نهایی می‌شود." },
    { e: "📞", k: "new", t: "ویرایش نام و موبایل مشتری", p: "تا ۲۴ ساعت و پیش از فاکتور، نام و موبایل مشتری هم در فرم ویرایش قابل اصلاح است." },
    { e: "🧾", k: "new", t: "فاکتور اصلاحی و دلیل ویرایش", p: "ویرایش مدیریتی دلیل می‌خواهد و به فروشنده اعلان می‌رود. بعد از صدور فاکتور، حسابدار «فاکتور اصلاحی» می‌زند؛ شماره‌ی فاکتور همان می‌ماند و شماره‌ی اصلاحیه و دلیل روی فاکتور چاپ می‌شود." },
  ] },
  { v: 68, date: "2026-11-22", items: [
    { e: "🚪", k: "new", t: "مدیریت تعیین می‌کند حراست چه چیزی ثبت کند", p: "مدیر سازمان در «مدیریت حراست» روشن/خاموش می‌کند: تعداد اقلام، شماره فاکتور و مبلغ فاکتور. فروشگاهی که فقط ورود، خروج و تعداد اقلام را کنترل می‌کند همان را نگه دارد؛ فروشگاهی که فاکتور هم می‌خواهد روشنش کند." },
    { e: "🧾", k: "new", t: "تطبیق فاکتور حراست با فروش", p: "مدیر در «فاکتورهای ثبت‌شده توسط حراست» می‌بیند شماره و مبلغی که حراست زده با فروش ثبت‌شده می‌خواند یا نه." },
  ] },
  { v: 67, date: "2026-11-22", items: [
    { e: "🧾", k: "new", t: "ویرایش فروش و فاکتور در اختیار حسابداری", p: "ویرایش فروش‌های ثبت‌شده و فاکتورها فقط برای مدیر سازمان و حسابدار است؛ هر ویرایش با نام ویرایشگر در سابقه می‌ماند." },
    { e: "🚪", k: "new", t: "حراست پشت درب است", p: "مدیر هر سازمان درب‌های خودش را اضافه یا حذف می‌کند (مثلاً فروشگاه دو درب دارد) و هر فرد حراست را به یک درب وصل می‌کند." },
  ] },
  { v: 66, date: "2026-11-22", items: [
    { e: "✏️", k: "new", t: "ویرایش فروش توسط مدیریت", p: "مدیر سازمان، سرپرست و مدیر بخش از «فروش‌های سازمان» می‌توانند هر فروش را باز کنند و بخش، کالا، قیمت و توضیح را درست کنند. محدودیت ۲۴ ساعت برای مدیریت نیست و هر ویرایش با نام ویرایشگر ثبت می‌شود." },
  ] },
  { v: 65, date: "2026-11-22", items: [
    { e: "✏️", k: "new", t: "ویرایش فروش و عوض‌کردن بخش", p: "اگر فروشی را اشتباهی در بخش دیگری ثبت کردی، تا ۲۴ ساعت بعد از ثبت می‌توانی آن را باز کنی، بخش یا کالا و قیمت را درست کنی و ذخیره کنی. بخش هر فروش هم زیر آن نوشته می‌شود." },
  ] },
  { v: 64, date: "2026-11-22", items: [
    { e: "🛡️", k: "new", t: "ورود حراست با کد سازمان", p: "مدیر برای هر فرد حراست اسم و کد می‌سازد؛ حراست روی هر گوشی با «کد سازمان + کد شخصی» از تب «حراست» وارد می‌شود، بدون ایمیل و شماره." },
  ] },
  { v: 63, date: "2026-11-22", items: [
    { e: "🚨", k: "new", t: "هشدار هوشمند حراست", p: "مدیر برای شلوغی، افت ناگهانی خرید، حادثهٔ مهم و ثبت ناقص، هشدار در زنگ می‌گیرد؛ ظرفیت فروشگاه قابل تنظیم است." },
    { e: "⚖️", k: "new", t: "اختلاف‌یاب حراست و فاکتور", p: "روزهایی که تعداد فاکتور نسبت به خریدارِ ثبت‌شده با الگوی معمول فرق دارد علامت می‌خورند." },
    { e: "🎙", k: "new", t: "پیام صوتی برای حادثه", p: "هنگام ثبت حادثه می‌شود تا ۳۰ ثانیه پیام صوتی هم ضبط کرد؛ مدیر از فهرست حوادث پخشش می‌کند و می‌تواند گزارش را به‌اشتراک بگذارد." },
    { e: "🧾", k: "new", t: "سابقهٔ تغییر ثبت‌های حراست", p: "مدیر سازمان می‌بیند چه کسی، کی، چه ثبتی را ویرایش یا حذف کرده؛ این فهرست قابل پاک شدن نیست." },
  ] },
  { v: 62, date: "2026-11-21", items: [
    { e: "🏷", k: "better", t: "نام «شعبه» شد «بخش»", p: "در همه‌ی اپ، شعبه‌ها حالا «بخش» نام دارند (زنانه، مردانه، کیف و کفش، شال و روسری، بچگانه)." },
    { e: "📊", k: "new", t: "دفتر تقاضا به تفکیک بخش", p: "مدیر می‌تواند تقاضای هر بخش را جدا ببیند و هر کالا نشان می‌دهد از کدام بخش‌ها خواسته شده." },
  ] },
  { v: 61, date: "2026-11-21", items: [
    { e: "📝", k: "new", t: "دفتر تقاضا", p: "اگر مشتری کالایی خواست که نبود یا اصلاً نداشتیم، از «کسری» روی صفحه‌ی خانه ثبت کن. مدیران و سرپرست‌ها تحلیل تقاضا و فروش ازدست‌رفته را می‌بینند." },
  ] },
  { v: 60, date: "2026-11-21", items: [
    { e: "🧾", k: "better", t: "ثبت فروش ساده‌تر شد", p: "کد کالا، نام کالا، قیمت و تعداد حالا بالای صفحه است. محصولات پرتکرار داخل یک کشو هستند و با لمس باز می‌شوند. با نوشتن کد کالا، نام و قیمت خودکار پر می‌شود." },
  ] },
  { v: 59, date: "2026-11-20", items: [
    { e: "🛡", k: "better", t: "فروش هیچ‌وقت بی‌صدا گم نمی‌شود", p: "اگر سرور فروشی را رد کند، در «ردشده‌ها» می‌ماند تا ببینی؛ ویرایش فروشِ هنوز ارسال‌نشده هم دیگر آن را خراب نمی‌کند." },
    { e: "🌙", k: "new", t: "حالت تاریک", p: "از «پروفایل و تنظیمات ← ظاهر اپ»: خودکار، روشن یا تاریک." },
    { e: "✨", k: "new", t: "بینش فروش و کارت هفته", p: "پرفروش‌ترین ساعت و روز، رکورد، روزهای پشت‌سرهم و کارت تصویری فروش هفته برای اشتراک." },
    { e: "↓", k: "new", t: "کشیدن برای تازه‌سازی", p: "در بالای صفحه به پایین بکش تا فروش‌ها به‌روز شود و صف ارسال خالی شود." },
    { e: "⚠️", k: "better", t: "هشدار مبلغ غیرعادی", p: "اگر مبلغ خیلی بالا یا خیلی کم باشد، قبل از ثبت یک بار از تو تأیید می‌گیرد." },
    { e: "📲", k: "new", t: "میانبر روی آیکون", p: "آیکون اپ را نگه دار: «ثبت فروش» و «اسکن کد» مستقیم باز می‌شود. تعداد فروش‌های در صف روی آیکون دیده می‌شود." },
    { e: "💬", k: "better", t: "پنجره‌های تازه", p: "تأیید و پرسش‌ها حالا داخل خود اپ و با دکمه‌های بزرگ‌تر نشان داده می‌شود؛ دلیل ابطال با یک لمس." }
  ] },
  { v: 57, date: "2026-11-20", items: [
    { e: "🗂", k: "new", t: "انتخاب بخش فروش", p: "در صفحه‌ی ثبت فروش، کشوی «بخش فروش» را باز کن و بخش را خودت انتخاب کن؛ اگر موقتاً در بخش دیگری فروختی، همین‌جا مشخصش کن." },
    { e: "🎙", k: "better", t: "ثبت صوتی کنار اسکن", p: "دو دکمه‌ی اسکن و ثبت صوتی کنار هم‌اند؛ با لمس ثبت صوتی، مثال گفتار را می‌بینی." },
    { e: "🔢", k: "better", t: "کد کالا هوشمندتر", p: "مثال کد کالا مطابق کدگذاری سازمان خودت نشان داده می‌شود و با زدن چند رقم آخر، کد کامل پیشنهاد می‌شود." }
  ] },
  { v: 56, date: "2026-11-20", items: [
    { e: "🔔", k: "new", t: "خبر به‌روزرسانی، همان لحظه", p: "وقتی نسخه‌ی تازه‌ای می‌آید، بالای صفحه و در زنگ اعلان‌ها خبرش را می‌گیری. فقط کافی است اپ را یک‌بار ببندی و دوباره باز کنی." },
    { e: "✨", k: "new", t: "تازه‌ها را همین‌جا ببین", p: "بعد از هر به‌روزرسانی، یک‌بار فهرست تغییرات را در همین پیام می‌بینی؛ دیگر لازم نیست دنبالشان بگردی." }
  ] },
  { v: 55, items: [
    { e: "↩️", k: "better", t: "دکمه‌ی برگشت گوشی", p: "در صفحه‌ی ثبت فروش و صفحه‌های دیگر، برگشت گوشی تو را یک صفحه عقب می‌برد و از اپ بیرون نمی‌اندازد." },
    { e: "🎛", k: "better", t: "تنظیمات اعلان، مرتب‌تر", p: "نوع اعلان، ساعت سکوت و اعلان آزمایشی حالا ظاهر تمیزتری دارند." }
  ] },
  { v: 54, items: [
    { e: "📲", k: "new", t: "کارت نصب اپ", p: "نصب اپ روی صفحه‌ی گوشی با یک کارت جذاب در صفحه‌ی اصلی." },
    { e: "💰", k: "new", t: "واحد «هزار تومان»", p: "مبلغ‌ها را کوتاه‌تر بنویس: ۱٬۴۵۰ یعنی یک میلیون و ۴۵۰ هزار تومان." }
  ] },
  { v: 53, items: [
    { e: "👥", k: "new", t: "مشتریان من", p: "مشتری ثابت با شماره، یادآوری وقت پیگیری و دکمه‌ی تماس." },
    { e: "🎯", k: "new", t: "هدف روزانه", p: "یک عدد و یک نوار پیشرفت در کارت اول صفحه‌ی اصلی." }
  ] }
];
const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const el = id => document.getElementById(id);
const fa = n => Number(n).toLocaleString("fa-IR", { useGrouping: false });
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fdate = d => { try { return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", year: "numeric" }).format(new Date(d + "T12:00:00")); } catch (e) { return ""; } };
const reduce = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };

/* ---------- ۱) بنر «نسخه‌ی تازه آماده است» ---------- */
let pending = null, lastCheck = 0, dismissedAt = 0, bn = null;
const SYNC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/><path d="M3 12A9 9 0 0 1 18.5 5.8L21 8"/><path d="M21 3v5h-5"/></svg>';
function hideBanner(){
  if (!bn) return; const b = bn; bn = null;
  b.classList.remove("on"); setTimeout(() => b.remove(), 600);
}
async function refreshNow(btn){
  btn.disabled = true; btn.textContent = "در حال به‌روزرسانی…";
  try { await Promise.race([fetch(location.pathname || "./", { cache: "reload" }).catch(() => 0), new Promise(r => setTimeout(r, 4000))]); } catch (e) {}
  location.reload();
}
function showBanner(){
  if (bn || el("upd-nw")) return;
  const v = pending ? pending.v : APP_VER + 1;
  const b = document.createElement("div");
  b.id = "upd-bn"; b.setAttribute("role", "status"); b.setAttribute("aria-live", "polite");
  b.innerHTML =
    '<div class="r"><div class="ic">' + SYNC + '</div><div class="tx"><b>نسخه‌ی ' + fa(v) + ' آماده است ✨</b>' +
    '<span>برای فعال شدن تازه‌ها، برنامه را یک‌بار ببند و دوباره باز کن.</span></div>' +
    '<button class="x" type="button" aria-label="بستن">×</button></div>' +
    '<div class="gd"><ol><li>برنامه را از لیست برنامه‌های اخیر گوشی ببند.</li><li>دوباره Tony8 را باز کن؛ تازه‌ها را همان‌جا نشانت می‌دهیم.</li></ol></div>' +
    '<div class="ac"><button class="go" type="button">همین حالا به‌روز کن</button><button class="hp" type="button" aria-expanded="false">چطوری؟</button></div>';
  document.body.appendChild(b); bn = b;
  b.querySelector(".x").onclick = () => { dismissedAt = Date.now(); hideBanner(); };
  b.querySelector(".go").onclick = e => refreshNow(e.currentTarget);
  const hp = b.querySelector(".hp");
  hp.onclick = () => { const o = b.classList.toggle("open"); hp.setAttribute("aria-expanded", o ? "true" : "false"); };
  requestAnimationFrame(() => requestAnimationFrame(() => b.classList.add("on")));
}
function offer(){
  if (typeof loadNotifs === "function") { try { loadNotifs(); } catch (e) {} }
  if (Date.now() - dismissedAt > 2 * 3600 * 1000) showBanner();
}
async function check(force){
  const now = Date.now();
  if (!force && now - lastCheck < 30000) return; lastCheck = now;
  if (navigator.onLine === false) return;
  let t = 0;
  try {
    const c = typeof AbortController === "function" ? new AbortController() : null;
    if (c) t = setTimeout(() => c.abort(), 8000);
    const r = await fetch("version.json?_=" + now, { cache: "no-store", signal: c ? c.signal : undefined });
    clearTimeout(t);
    if (!r.ok) return;
    const j = await r.json(), v = Number(j && j.v);
    if (!isFinite(v) || v <= APP_VER) return;
    pending = { v: v, title: String(j.title || "") };
    offer();
  } catch (e) { clearTimeout(t); }
}

/* ---------- ۲) پیام «تازه‌های نسخه» ---------- */
function confetti(host){
  if (reduce()) return;
  const cols = ["#f6dc93", "#d9a93f", "#6E9ECC", "#ffffff", "#9bc3ea"];
  for (let i = 0; i < 18; i++) {
    const s = document.createElement("i"); s.className = "cf";
    s.style.cssText = "left:" + (4 + Math.random() * 92).toFixed(1) + "%;background:" + cols[i % cols.length] + ";animation-delay:" + (Math.random() * 0.7).toFixed(2) + "s;width:" + (6 + Math.random() * 5).toFixed(0) + "px";
    host.appendChild(s);
  }
}
const TAG = { new: "جدید", better: "بهبود", fix: "رفع اشکال" };
function showWhatsNew(list){
  if (el("upd-nw") || !list.length) return;
  const prev = document.activeElement, multi = list.length > 1;
  const o = document.createElement("div");
  o.id = "upd-nw"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-labelledby", "upd-nw-t");
  let n = 0, body = "";
  list.forEach(r => {
    if (multi) body += '<div class="rh">نسخه‌ی ' + fa(r.v) + '</div>';
    r.items.forEach(x => { body += '<div class="it" style="animation-delay:' + (0.25 + n++ * 0.09).toFixed(2) + 's"><div class="e" aria-hidden="true">' + x.e + '</div><div><b>' + esc(x.t) + (x.k && TAG[x.k] ? '<span class="tg ' + x.k + '">' + TAG[x.k] + '</span>' : "") + '</b><p>' + esc(x.p) + '</p></div></div>'; });
  });
  const top = list[0], dt = top.date ? fdate(top.date) : "";
  o.innerHTML =
    '<div class="cd"><div class="hero"><div class="spk"><svg viewBox="49.5 30.8 496.2 441.5" aria-hidden="true"><use href="#t8m"/></svg></div>' +
    '<span class="pill">نسخه‌ی ' + fa(top.v) + '</span><h2 id="upd-nw-t">تازه‌های Tony8</h2>' + (dt ? '<div class="dt">' + dt + '</div>' : "") + '</div>' +
    '<div class="bd">' + body + '</div><div class="ft"><button class="ok" type="button">عالیه، بزن بریم</button></div></div>';
  document.body.appendChild(o);
  confetti(o.querySelector(".hero"));
  const btn = o.querySelector(".ok");
  const close = () => {
    document.removeEventListener("keydown", key, true);
    o.classList.remove("on"); setTimeout(() => o.remove(), 400);
    try { if (prev && prev.focus) prev.focus(); } catch (e) {}
  };
  const key = e => { if (e.key === "Escape") { e.preventDefault(); close(); } else if (e.key === "Tab") { e.preventDefault(); btn.focus(); } };
  document.addEventListener("keydown", key, true);
  btn.onclick = close;
  o.addEventListener("click", e => { if (e.target === o) close(); });
  requestAnimationFrame(() => requestAnimationFrame(() => { o.classList.add("on"); try { btn.focus({ preventScroll: true }); } catch (e) {} }));
}
/* نصب تازه (هیچ کلیدی از این اپ ندارد) بی‌صدا نسخه را ثبت می‌کند؛ کاربر قدیمی بدون ثبت، فقط تازه‌ترین نسخه را می‌بیند */
function existingUser(){
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ""; if (/^sb-.*-auth-token$/.test(k) || /^(onb_v49_|my_orgs_|hz_v1|nt_read_v1)/.test(k)) return true; } } catch (e) {}
  return false;
}
function unseen(){
  let s = Number(get(SEEN));
  if (!isFinite(s) || s < 1) s = APP_VER - 1;
  return RELEASES.filter(r => r.v > s && r.v <= APP_VER).sort((a, b) => b.v - a.v).slice(0, 3);
}
function appReady(){
  try {
    return typeof USER !== "undefined" && !!USER && !!el("v-home") && !el("v-home").classList.contains("hide") &&
      !document.body.classList.contains("gd-locked") && !el("onb") && !el("upd-nw") && document.visibilityState === "visible";
  } catch (e) { return false; }
}
function init(){
  try { const v = el("app-ver"); if (v) v.textContent = fa(APP_VER); } catch (e) {}
  const s = get(SEEN);
  if (s == null && !existingUser()) put(SEEN, String(APP_VER));
  const tick = setInterval(() => {
    if (!unseen().length) return clearInterval(tick);
    if (!appReady()) return;
    clearInterval(tick);
    const list = unseen(); put(SEEN, String(APP_VER)); showWhatsNew(list);
  }, 1200);
  setTimeout(() => check(true), 4000);
  setInterval(() => { if (document.visibilityState === "visible") check(); }, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  window.addEventListener("online", () => check(true));
}

/* ---------- رابط برای زنگ اعلان‌ها + حالت نمایش آزمایشی ---------- */
window.UPD56 = {
  ver: APP_VER,
  extra: () => pending ? [{ id: "upd:" + pending.v, t: "نسخه‌ی " + fa(pending.v) + " آماده است؛ برنامه را یک‌بار ببند و دوباره باز کن.", o: "به‌روزرسانی برنامه" }] : [],
  check: check,
  /* آزمایش بدون سرور: ‎?updDemo=banner ‎ یا ‎?updDemo=new ‎ یا ‎?updDemo=multi */
  demo: m => {
    if (m === "banner") { pending = { v: APP_VER + 1, title: "" }; dismissedAt = 0; showBanner(); if (typeof loadNotifs === "function") loadNotifs(); }
    else if (m === "new") showWhatsNew(RELEASES.slice(0, 1));
    else if (m === "multi") showWhatsNew(RELEASES.slice(0, 3));
  }
};
try { const m = new URLSearchParams(location.search).get("updDemo"); if (m) setTimeout(() => window.UPD56.demo(m), 600); } catch (e) {}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
