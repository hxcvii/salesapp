
/* ===== v54: کارت نصب جذاب روی صفحه‌ی اصلی =====
   - فقط وقتی اپ نصب نشده؛ روی صفحه‌ی معرفی و خانه (نه فرم ورود)؛ با تأخیر کوتاه
   - اندروید/کروم: دکمه‌ی نصب یک‌لمسی (از رویداد مرورگر)؛ آیفون: راهنمای ۳ مرحله‌ای
   - «بعداً» یا بستن: ۳ روز، بار دوم ۱۴ روز، از بار سوم ۳۰ روز ساکت می‌ماند
   - در حالت قفل حراست (gd-locked) هرگز دیده نمی‌شود */
(function(){ try {
  const P = window.PWAI; if (!P || P.std) return;
  const ua = navigator.userAgent || "";
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const KEY = "ins54", DAY = 864e5;
  let st = {}; try { st = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (x) { st = {}; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (x) {} };
  const snoozed = () => !!st.done || (!!st.t && Date.now() - st.t < (st.n >= 3 ? 30 : st.n === 2 ? 14 : 3) * DAY);
  const snooze = () => { st.n = (st.n || 0) + 1; st.t = Date.now(); save(); };

  const SHARE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 00-1 1v8a1 1 0 001 1h14a1 1 0 001-1v-8a1 1 0 00-1-1h-1"/></svg>';
  const DL = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
  const el = document.createElement("div");
  el.id = "ins54"; el.className = "hide"; el.inert = true; el.setAttribute("role", "region"); el.setAttribute("aria-label", "نصب Tony8");
  el.innerHTML =
    '<div class="ins-c"><i class="ins-g"></i>' +
    '<button class="ins-x" type="button" aria-label="بستن">✕</button>' +
    '<div class="ins-h"><div class="ins-ic"><svg width="36" height="32" viewBox="49.5 30.8 496.2 441.5" aria-hidden="true"><use href="#t8m"/></svg></div>' +
    '<div class="ins-t"><b>Tony8 را نصب کن</b><small>رایگان، بدون فروشگاه اپ و در چند ثانیه؛ مثل یک اپ واقعی روی صفحه‌ی اصلی.</small></div></div>' +
    '<div class="ins-ch"><span>⚡ سریع‌تر باز می‌شود</span><span>📴 بدون اینترنت هم ثبت می‌کند</span><span>🔔 اعلان‌ها</span></div>' +
    '<ol class="ins-st hide"></ol>' +
    '<button class="ins-go" type="button"></button>' +
    '<div class="ins-ar hide" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v14M6 13l6 6 6-6"/></svg></div>' +
    '<button class="ins-later" type="button">بعداً</button></div>';
  document.body.appendChild(el);
  const q = s => el.querySelector(s);
  const go = q(".ins-go"), later = q(".ins-later"), steps = q(".ins-st"), arrow = q(".ins-ar");

  const vis = id => { const e = $(id); return !!e && !e.classList.contains("hide"); };
  const eligible = () => !snoozed() && !document.body.classList.contains("gd-locked") && (vis("v-land") || vis("v-home")) && !P.used && (P.has() || ios);

  function render(){
    if (P.has()) {
      steps.classList.add("hide"); arrow.classList.add("hide");
      go.innerHTML = DL + "<span>نصب رایگان اپ</span>"; later.classList.remove("hide");
    } else if (ios) {
      steps.innerHTML = "<li><span>دکمه‌ی اشتراک‌گذاری " + SHARE + " را پایین مرورگر بزن</span></li><li><span>گزینه‌ی «افزودن به صفحه اصلی» (Add to Home Screen) را انتخاب کن</span></li><li><span>روی «افزودن» بزن؛ آیکون اپ روی صفحه‌ات می‌آید</span></li>";
      steps.classList.remove("hide"); arrow.classList.remove("hide"); el.classList.add("ins-ios");
      go.innerHTML = "<span>متوجه شدم</span>"; later.classList.add("hide");
    }
  }

  let shown = false, nat = false, busy = false, timer = 0, hideT = 0;
  function open(){
    if (shown) return; shown = true; nat = P.has(); clearTimeout(hideT); render();
    el.classList.remove("hide"); el.inert = false; void el.offsetWidth; el.classList.add("on");
  }
  function close(){
    if (!shown) return; shown = false; el.classList.remove("on", "drag"); el.style.transform = ""; el.inert = true;
    clearTimeout(hideT); hideT = setTimeout(function(){ if (!shown) el.classList.add("hide"); }, 600);
  }
  function tick(){
    clearTimeout(timer);
    if (shown) {
      if (busy) return;
      if (nat && !P.has()) { if (!P.done) snooze(); close(); return; }
      if (!eligible()) close(); else render(); return;
    }
    if (eligible()) timer = setTimeout(function(){ if (eligible()) open(); }, 2200);
  }

  go.onclick = async function(){
    if (P.has()) {
      busy = true; go.disabled = true; let r = "none"; try { r = await P.prompt(); } catch (x) {} go.disabled = false; busy = false;
      if (r === "accepted") { st.done = 1; save(); } else snooze();
      close(); return;
    }
    snooze(); close();
  };
  later.onclick = function(){ snooze(); close(); };
  q(".ins-x").onclick = function(){ snooze(); close(); };
  document.addEventListener("keydown", function(e){ if (e.key === "Escape" && shown) { snooze(); close(); } });

  /* کشیدن به پایین برای بستن */
  let y0 = null, dy = 0;
  el.addEventListener("touchstart", function(e){ if (e.target.closest("button")) return; y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
  el.addEventListener("touchmove", function(e){ if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); el.classList.add("drag"); el.style.transform = "translateY(" + dy + "px)"; }, { passive: true });
  el.addEventListener("touchend", function(){ if (y0 === null) return; y0 = null; el.classList.remove("drag"); if (dy > 70) { snooze(); close(); } else el.style.transform = ""; });

  window.addEventListener("pwai", function(){ if (P.done) { st.done = 1; save(); close(); } else tick(); });
  const mo = new MutationObserver(tick);
  ["v-land", "v-home"].forEach(function(id){ const e = $(id); if (e) mo.observe(e, { attributes: true, attributeFilter: ["class"] }); });
  mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  tick();
} catch (x) { try { window.__dbg && window.__dbg("v54 install: " + x.message); } catch (e) {} } })();
