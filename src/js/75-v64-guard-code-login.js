
/* v64: ورود حراست با «کد سازمان + کد شخصی» (روی هر گوشی)؛ جایگزین تب حراستِ محلی */
(function(){
  const tg = $("t-guard"), staffPn = $("au-staff"); if (!tg || !staffPn) return;
  const dg = v => String(v || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).trim();
  /* حراستِ هوشمندِ محلی (فقط روی همان گوشی) دیگر نشان داده نمی‌شود؛ جایش «مدیریت حراست» سروری است */
  const st = document.createElement("style"); st.textContent = "#hz-card{display:none!important}"; document.head.appendChild(st);
  const pn = document.createElement("div"); pn.id = "au-guard"; pn.className = "hide";
  pn.innerHTML = '<div class="sub" style="margin-top:14px">کد سازمان را از مدیر بگیر؛ بعد کد شخصی حراست خودت را وارد کن.</div>' +
    '<div class="fld"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg><input id="gl-org" class="ltr" autocomplete="off" autocapitalize="characters" placeholder="کد سازمان" maxlength="12"></div>' +
    '<div class="fld"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="3"/><path d="M8 11V8a4 4 0 018 0v3"/></svg><input id="gl-code" class="ltr" type="password" inputmode="numeric" autocomplete="off" placeholder="کد شخصی (۴ تا ۸ رقم)" maxlength="8"></div>' +
    '<button id="gl-go" class="btn" type="button" style="margin-top:16px">ورود حراست</button>';
  staffPn.insertAdjacentElement("afterend", pn);
  const old = window.hzAuthOff;
  window.hzAuthOff = function(){ if (old) old(); pn.classList.add("hide"); tg.classList.remove("on"); };
  tg.onclick = function(){
    window.hzAuthOff();
    ["t-login", "t-signup", "t-staff"].forEach(i => { const e = $(i); if (e) e.classList.remove("on"); });
    tg.classList.add("on"); $("au-cred").classList.add("hide"); staffPn.classList.add("hide"); pn.classList.remove("hide"); say("");
    warm();
    try { const o = localStorage.getItem("hz_guard_org") || localStorage.getItem("hz_staff_org"); if (o && !$("gl-org").value) $("gl-org").value = o; } catch (e) {}
  };
  /* v94: سرورِ ورود حراست را از همین حالا بیدار کن تا بعد از زدن «ورود» معطل نشود */
  let _warm = 0;
  function warm(){
    if (Date.now() - _warm < 240000) return; _warm = Date.now();
    try { fetch("https://hdblioqfcudgkgdfwnlh.supabase.co/functions/v1/guard-login", { method: "OPTIONS" }).catch(() => {}); } catch (e) {}
  }
  const slow = (p, ms) => Promise.race([p, new Promise((_, rj) => setTimeout(() => rj(new Error("timeout")), ms))]);
  const go = async function(){
    if (!sb) return noSb();
    const org = $("gl-org").value.trim().toUpperCase(), code = dg($("gl-code").value);
    const wait = Number(sessionStorage.getItem("gl_until") || 0) - Date.now();
    if (wait > 0) return say("چند بار اشتباه شد؛ " + Math.ceil(wait / 1000).toLocaleString("fa-IR") + " ثانیه صبر کن.");
    if (!org) return say("کد سازمان را وارد کن.");
    if (!/^[0-9]{4,8}$/.test(code)) return say("کد شخصی باید ۴ تا ۸ رقم و فقط عدد باشد.");
    const b = $("gl-go"); b.disabled = true; say("");
    try { if (window.SPL) SPL.show("در حال ورود حراست…"); } catch (e) {}
    let okLogin = false;
    try {
      const r = await slow(sb.functions.invoke("guard-login", { body: { org: org, code: code } }), 25000);
      let d = r.data; if (r.error && r.error.context && r.error.context.json) { try { d = await r.error.context.json(); } catch (e) {} }
      if (!d) say("ارتباط با سرور برقرار نشد.");
      else if (!d.ok) {
        try { const n = Number(sessionStorage.getItem("gl_fail") || 0) + 1; sessionStorage.setItem("gl_fail", String(n)); if (n >= 3) sessionStorage.setItem("gl_until", String(Date.now() + Math.min(300, 5 * Math.pow(2, n - 3)) * 1000)); } catch (e) {}
        say(d.locked ? "چند بار اشتباه زدی؛ " + Number(d.minutes || 10).toLocaleString("fa-IR") + " دقیقه صبر کن." : (d.error ? "خطای سرور؛ کمی بعد دوباره امتحان کن." : "کد سازمان یا کد شخصی درست نیست."));
      } else {
        try { localStorage.setItem("hz_guard_org", org); sessionStorage.removeItem("gl_fail"); sessionStorage.removeItem("gl_until"); } catch (e) {}
        try { if (window.SPL) SPL.text("ورود انجام شد؛ در حال باز کردن میز…"); } catch (e) {}
        const v = await slow(sb.auth.verifyOtp({ token_hash: d.token_hash, type: "magiclink" }), 25000);
        if (v.error) say("ورود انجام نشد؛ دوباره امتحان کن.");
        else { $("gl-code").value = ""; okLogin = true; }
      }
    } catch (e) { say(e && e.message === "timeout" ? "اینترنت کند است؛ چند ثانیه بعد دوباره امتحان کن." : "ارتباط با سرور برقرار نشد."); }
    try { if (window.SPL) { if (okLogin) SPL.whenHome(); else SPL.hide(); } } catch (e) {}
    b.disabled = false;
  };
  $("gl-go").onclick = go;
  ["gl-org", "gl-code"].forEach(i => $(i).addEventListener("keydown", ev => { if (ev.key === "Enter") go(); }));
})();

