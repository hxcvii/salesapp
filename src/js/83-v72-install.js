/* ===== v72: صفحه‌ی نصب بار اول (فقط موبایل، فقط وقتی نصب نیست، فقط یک‌بار) ===== */
(function(){ try {
  const K = "inst72"; let seen = "";
  try { seen = localStorage.getItem(K) || ""; } catch (e) {}
  const P = window.PWAI || {};
  const std = P.std || matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const mob = ios || /Android/i.test(ua);
  if (/[#&](join|guard)=/.test(location.hash || "")) return;
  if (std || !mob || seen || !/^https?:$/.test(location.protocol)) return;
  const mark = () => { try { localStorage.setItem(K, "1"); } catch (e) {} };
  const ov = document.createElement("div"); ov.id = "inst72"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "نصب اپ");
  const head = '<img class="i72-ic" src="icon-192.png" alt=""><h2>اپ فروش را روی گوشی نصب کن</h2>';
  const close = () => { ov.remove(); };
  const later = '<button type="button" class="i72-l" data-i="skip">فعلاً نه، ادامه در مرورگر</button>';
  function draw(){
    if (P.done) { ov.innerHTML = head + '<p>نصب شد ✓ حالا از صفحه‌ی اصلی گوشی‌ات باز کن.</p><button type="button" class="i72-b" data-i="skip">ادامه</button>'; mark(); return; }
    if (ios) ov.innerHTML = head + '<p>با نصب، اپ تمام‌صفحه و سریع‌تر باز می‌شود.</p><ol><li>۱) دکمه‌ی <b>Share</b> پایین Safari را بزن</li><li>۲) <b>افزودن به صفحه‌ی اصلی</b> را انتخاب کن</li><li>۳) <b>افزودن</b> را بزن</li></ol>' + later;
    else if (P.has && P.has()) ov.innerHTML = head + '<p>با نصب، اپ تمام‌صفحه و سریع‌تر باز می‌شود.</p><button type="button" class="i72-b" data-i="go">نصب اپ</button>' + later;
    else ov.innerHTML = head + '<p>منوی مرورگر (⋮) را باز کن و «نصب برنامه» یا «افزودن به صفحه‌ی اصلی» را بزن.</p>' + later;
  }
  ov.addEventListener("click", async ev => {
    const b = ev.target.closest("[data-i]"); if (!b) return;
    if (b.dataset.i === "skip") { mark(); close(); }
    if (b.dataset.i === "go") { mark(); const r = await P.prompt(); if (r === "accepted") { P.done = true; draw(); } else close(); }
  });
  window.addEventListener("pwai", () => { if (document.body.contains(ov) && !P.used) draw(); });
  window.addEventListener("appinstalled", () => { if (document.body.contains(ov)) { P.done = true; draw(); } });
  draw();
  const show = () => document.body.appendChild(ov);
  if (document.body) setTimeout(show, 600); else window.addEventListener("DOMContentLoaded", show);
} catch (x) {} })();
