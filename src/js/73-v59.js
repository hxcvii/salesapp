/* v59: تم تاریک، لرزش و کانفتی، بج، اشتراک فاکتور، بینش هوشمند، کارت هفتگی، کشیدن برای تازه‌سازی، میانبرها */
(function(){
"use strict";
const $q = (s, r) => (r || document).querySelector(s);
const faN = n => Number(n).toLocaleString("fa-IR");
const reduce = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };

/* ---------- تم ---------- */
const TK = "theme_v59";
const tpref = () => { try { return localStorage.getItem(TK) || "light"; } catch (e) { return "light"; } };
function applyTheme(){
  const p = tpref(), dark = p === "dark" || (p === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  const m = $q('meta[name="theme-color"]'); if (m) m.setAttribute("content", dark ? "#0B1322" : "#D0E1F2");
}
try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme); } catch (e) {}
(function themeRow(){
  const close = $("pf-close"); if (!close || $("th-row")) return;
  const r = document.createElement("div"); r.className = "pf-row"; r.id = "th-row";
  r.innerHTML = '<label for="th-sel">ظاهر اپ</label><select id="th-sel"><option value="auto">خودکار (مثل گوشی)</option><option value="light">روشن</option><option value="dark">تاریک</option></select>';
  close.parentNode.insertBefore(r, close);
  const s = $("th-sel"); s.value = tpref();
  s.onchange = () => { try { localStorage.setItem(TK, s.value); } catch (e) {} applyTheme(); };
})();

/* ---------- لرزش + کانفتی ---------- */
function confetti(n){
  if (reduce()) return;
  const cols = ["#6E9ECC", "#355982", "#F5B942", "#4CB782", "#E5646E"];
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i"); p.className = "cf-p";
    p.style.left = (10 + Math.random() * 80) + "vw"; p.style.background = cols[i % cols.length];
    p.style.setProperty("--dx", (Math.random() * 160 - 80) + "px"); p.style.setProperty("--rot", (360 + Math.random() * 540) + "deg");
    p.style.animationDelay = (Math.random() * .25) + "s";
    document.body.appendChild(p); setTimeout(() => p.remove(), 2300);
  }
}
function dayTotals(){
  const m = {};
  (typeof DATA !== "undefined" ? DATA : []).forEach(s => {
    if (s.currency_code && s.currency_code !== "IRR") return;
    const d = new Date(s.sold_at); if (isNaN(d)) return;
    const k = d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); m[k] = (m[k] || 0) + Number(s.amount_minor || 0);
  });
  return m;
}
if (typeof window.showUndo === "function") {
  const _su = window.showUndo;
  window.showUndo = function(){
    _su.apply(this, arguments);
    try {
      const t = dayTotals(), now = new Date(), k = now.getFullYear() + "-" + now.getMonth() + "-" + now.getDate();
      const others = Object.keys(t).filter(x => x !== k).map(x => t[x]);
      const rec = others.length >= 3 && t[k] > Math.max.apply(null, others);
      if (navigator.vibrate) navigator.vibrate(rec ? [14, 40, 14, 40, 30] : 14);
      confetti(rec ? 46 : 14);
      if (rec) say("✅ فروش ثبت شد — 🏆 رکورد جدید فروش روزانه!", "ok");
    } catch (e) {}
  };
}

/* ---------- بج روی آیکون اپ ---------- */
if (typeof window.qPill === "function") {
  const _qp = window.qPill;
  window.qPill = function(){
    _qp.apply(this, arguments);
    try {
      const n = qGet().filter(x => !USER || x.u === USER.id).length;
      if (n && navigator.setAppBadge) navigator.setAppBadge(n).catch(() => {});
      else if (!n && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
    } catch (e) {}
  };
}

/* ---------- اسکلت بارگذاری ---------- */
if (typeof window.loadList === "function") {
  const _ll = window.loadList;
  window.loadList = function(){
    try {
      if (typeof DATA !== "undefined" && !DATA.length) ["list-recent", "list"].forEach(id => { const b = $(id); if (b && !b.children.length) b.innerHTML = '<div class="sk59"></div><div class="sk59"></div><div class="sk59"></div>'; });
    } catch (e) {}
    return _ll.apply(this, arguments);
  };
}

/* ---------- اشتراک فاکتور ---------- */
new MutationObserver(ms => {
  ms.forEach(m => m.addedNodes.forEach(n => {
    if (!(n instanceof HTMLElement) || n.id !== "inv-ov") return;
    const bar = $q(".inv-bar", n); if (!bar || $q("#inv-share", n)) return;
    const b = document.createElement("button"); b.type = "button"; b.id = "inv-share"; b.className = "mini"; b.textContent = "اشتراک‌گذاری";
    b.onclick = async () => {
      const inv = $q(".inv", n); const text = inv ? inv.innerText.replace(/\n{3,}/g, "\n\n").trim() : "";
      try {
        if (navigator.share) await navigator.share({ title: "فاکتور فروش", text });
        else { await navigator.clipboard.writeText(text); say("متن فاکتور کپی شد.", "ok"); }
      } catch (e) { if (e && e.name !== "AbortError") say("اشتراک‌گذاری انجام نشد."); }
    };
    bar.appendChild(b);
  }));
}).observe(document.body, { childList: true });

/* ---------- بینش هوشمند + کارت هفتگی ---------- */
function stats(){
  const rows = (typeof DATA !== "undefined" ? DATA : []).filter(s => (!s.currency_code || s.currency_code === "IRR") && Number(s.amount_minor) > 0 && !isNaN(new Date(s.sold_at)));
  if (rows.length < 5) return null;
  const hour = new Array(24).fill(0), dow = new Array(7).fill(0), days = {};
  const DAY = 864e5, now = Date.now(); let last30 = 0, prev30 = 0, c30 = 0, cp = 0, w = 0, wc = 0; const wd = {};
  rows.forEach(s => {
    const d = new Date(s.sold_at), a = Number(s.amount_minor), age = now - d.getTime();
    hour[d.getHours()] += a; dow[d.getDay()] += a;
    const k = d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); days[k] = (days[k] || 0) + a;
    if (age < 30 * DAY) { last30 += a; c30++; } else if (age < 60 * DAY) { prev30 += a; cp++; }
    if (age < 7 * DAY) { w += a; wc++; wd[k] = (wd[k] || 0) + a; }
  });
  const bh = hour.indexOf(Math.max.apply(null, hour)), bd = dow.indexOf(Math.max.apply(null, dow));
  const rec = Math.max.apply(null, Object.keys(days).map(k => days[k]));
  let streak = 0; const t = new Date(); t.setHours(12, 0, 0, 0);
  const key = d => d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
  if (!days[key(t)]) t.setDate(t.getDate() - 1);
  while (days[key(t)]) { streak++; t.setDate(t.getDate() - 1); }
  const wbest = Object.keys(wd).length ? Math.max.apply(null, Object.keys(wd).map(k => wd[k])) : 0;
  const avgNow = c30 ? last30 / c30 : 0, avgPrev = cp ? prev30 / cp : 0;
  return { bh, bd, rec, streak, w, wc, wbest, avgNow, avgPrev, last30, prev30 };
}
const WD = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];
function paintInsights(){
  const home = $("p-home"), hero = home && $q(".hero", home); if (!hero) return;
  let box = $("ins59"); const s = stats();
  if (!s) { if (box) box.classList.add("hide"); return; }
  if (!box) { box = document.createElement("div"); box.id = "ins59"; box.className = "glass"; hero.parentNode.insertBefore(box, hero.nextSibling); }
  box.classList.remove("hide");
  const diff = s.avgPrev > 0 ? Math.round((s.avgNow / s.avgPrev - 1) * 100) : null;
  box.innerHTML = '<h3>✨ بینش فروش تو</h3><div class="ig">' +
    '<div><span>پرفروش‌ترین ساعت</span><b>' + faN(s.bh) + ' تا ' + faN((s.bh + 1) % 24) + '</b></div>' +
    '<div><span>بهترین روز هفته</span><b>' + WD[s.bd] + '</b></div>' +
    '<div><span>رکورد یک روز</span><b>' + fmt(s.rec, "IRR") + '</b></div>' +
    '<div><span>روزهای پشت‌سرهم فروش</span><b>' + faN(s.streak) + ' روز' + (s.streak >= 3 ? ' 🔥' : '') + '</b></div>' +
    '<div class="wide"><span>میانگین هر فروش در ۳۰ روز اخیر</span><b>' + fmt(Math.round(s.avgNow), "IRR") + ' ریال' +
    (diff === null ? '' : ' <small class="' + (diff >= 0 ? "up" : "dn") + '">' + (diff >= 0 ? "▲ " : "▼ ") + faN(Math.abs(diff)) + '٪ نسبت به ۳۰ روز قبل</small>') + '</b></div></div>' +
    '<button type="button" class="wk" id="wk59">📤 کارت فروش هفته (برای اشتراک)</button>';
  $("wk59").onclick = weekCard;
}
async function weekCard(){
  const s = stats(); if (!s) return;
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"), dark = document.documentElement.getAttribute("data-theme") === "dark";
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, dark ? "#0B1322" : "#D0E1F2"); g.addColorStop(1, dark ? "#1C2B49" : "#F3F8FD");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.direction = "rtl"; x.textAlign = "center";
  const ink = dark ? "#E6EDF7" : "#223A5E", mute = dark ? "#A7BEDC" : "#3A5F8E";
  const T = (t, y, size, col, wt) => { x.fillStyle = col; x.font = (wt || 700) + " " + size + "px IRANSansX, Tahoma, sans-serif"; x.fillText(t, W / 2, y); };
  T("فروش ۷ روز اخیر من", 210, 70, ink);
  x.fillStyle = dark ? "rgba(255,255,255,.07)" : "rgba(255,255,255,.7)"; x.beginPath(); x.roundRect ? x.roundRect(90, 300, W - 180, 520, 56) : x.rect(90, 300, W - 180, 520); x.fill();
  T(fmt(s.w, "IRR"), 520, 120, ink, 700); T("ریال", 600, 48, mute, 500);
  T(faN(s.wc) + " فروش ثبت شد", 720, 54, mute, 600);
  T("بهترین روزم: " + fmt(s.wbest, "IRR") + " ریال", 940, 50, ink, 600);
  if (s.streak >= 2) T("🔥 " + faN(s.streak) + " روز پشت‌سرهم فروش", 1040, 50, mute, 600);
  T("Tony8", 1240, 56, mute, 700);
  c.toBlob(async blob => {
    if (!blob) return say("ساخت کارت ناموفق بود.");
    const f = new File([blob], "weekly-sales.png", { type: "image/png" });
    try { if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: "فروش هفته‌ی من" }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "weekly-sales.png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    say("کارت ذخیره شد.", "ok");
  }, "image/png");
}
if (typeof window.render === "function") {
  const _r = window.render;
  window.render = function(){ const r = _r.apply(this, arguments); try { paintInsights(); } catch (e) {} return r; };
}

/* ---------- کشیدن برای تازه‌سازی ---------- */
(function(){
  let y0 = null, dy = 0, busy = false, el = null;
  const ind = () => el || (el = (() => { const d = document.createElement("div"); d.id = "ptr59"; d.innerHTML = "<span></span>"; document.body.appendChild(d); return d; })());
  document.addEventListener("touchstart", e => {
    if (busy || window.scrollY > 0 || e.touches.length !== 1 || typeof USER === "undefined" || !USER || document.querySelector(".ui-ov,#inv-ov,.ov.on")) { y0 = null; return; }
    if (e.target.closest && e.target.closest("input,textarea,select,[contenteditable],#pf-panel")) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (y0 == null) return; dy = e.touches[0].clientY - y0;
    if (dy > 12) { const i = ind(); i.style.height = Math.min(dy * .5, 64) + "px"; i.firstChild.textContent = dy > 110 ? "رها کن تا تازه شود" : "بکش پایین برای تازه‌سازی"; }
  }, { passive: true });
  document.addEventListener("touchend", async () => {
    if (y0 == null) return; const go = dy > 110; y0 = null;
    const i = ind();
    if (!go) { i.style.height = "0"; return; }
    busy = true; i.classList.add("go"); i.firstChild.textContent = "در حال تازه‌سازی…"; i.style.height = "44px";
    try { await Promise.all([flushQueue(), loadList()]); say("به‌روز شد.", "ok"); } catch (e) {}
    i.classList.remove("go"); i.style.height = "0"; busy = false;
  }, { passive: true });
})();

/* ---------- میانبرهای PWA (?a=sale | scan) ---------- */
(function(){
  let a = null; try { a = new URLSearchParams(location.search).get("a"); } catch (e) {}
  if (a !== "sale" && a !== "scan") return;
  let n = 0;
  const t = setInterval(() => {
    if (++n > 60) return clearInterval(t);
    if (typeof USER === "undefined" || !USER || $("v-home").classList.contains("hide")) return;
    clearInterval(t);
    try { setPage("add"); if (a === "scan" && $("scan-btn")) $("scan-btn").click(); history.replaceState(null, "", location.pathname); } catch (e) {}
  }, 500);
})();

applyTheme();
try { rjPill(); } catch (e) {}
})();
