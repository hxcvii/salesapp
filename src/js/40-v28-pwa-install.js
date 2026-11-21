
/* v28: PWA و دکمه نصب */
(function(){ try {
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("sw.js").catch(function(){});
  let ev = null; const b = $("inst");
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const note = function(){ try { window.dispatchEvent(new Event("pwai")); } catch (x) {} };
  /* v54: رابط مشترک برای دکمه‌ی بالا و کارت نصب صفحه‌ی اصلی */
  const api = window.PWAI = { std: !!standalone, done: false, used: false, has: function(){ return !!ev; },
    prompt: async function(){ if (!ev) return "none"; const e = ev; ev = null; api.used = true; b.classList.add("hide"); let r = "dismissed"; note();
      try { e.prompt(); const c = await e.userChoice; r = (c && c.outcome) || "dismissed"; } catch (x) { r = "error"; }
      note(); return r; } };
  window.addEventListener("beforeinstallprompt", function(e){ e.preventDefault(); ev = e; if (!standalone) b.classList.remove("hide"); note(); });
  window.addEventListener("appinstalled", function(){ ev = null; api.done = true; b.classList.add("hide"); note(); });
  b.onclick = function(){ api.prompt(); };
} catch (x) {} })();
