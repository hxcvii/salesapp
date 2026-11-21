
/* ورود پرسنل با کد */
(function(){
  const st = $("t-staff"), pn = $("au-staff"); if (!st || !pn) return;
  const dg = v => String(v || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).trim();
  const old = window.hzAuthOff;
  window.hzAuthOff = function(){ if (old) old(); pn.classList.add("hide"); st.classList.remove("on"); };
  st.onclick = function(){
    window.hzAuthOff();
    ["t-login", "t-signup", "t-guard"].forEach(i => $(i).classList.remove("on"));
    st.classList.add("on"); $("au-cred").classList.add("hide"); pn.classList.remove("hide"); say("");
    try { const o = localStorage.getItem("hz_staff_org"); if (o && !$("st-org").value) $("st-org").value = o; } catch (e) {}
  };
  $("t-guard").addEventListener("click", function(){ pn.classList.add("hide"); st.classList.remove("on"); }, true);
  $("st-go").onclick = async function(){
    if (!sb) return noSb();
    const org = $("st-org").value.trim().toUpperCase(), code = dg($("st-code").value);
    const wait = Number(sessionStorage.getItem("st_until") || 0) - Date.now();
    if (wait > 0) return say("چند بار اشتباه شد؛ " + Math.ceil(wait / 1000).toLocaleString("fa-IR") + " ثانیه صبر کن.");
    if (!org) return say("کد سازمان را وارد کن.");
    if (!/^[0-9]{4,8}$/.test(code)) return say("کد شخصی باید ۴ تا ۸ رقم و فقط عدد باشد.");
    const b = $("st-go"); b.disabled = true; say("");
    try {
      const r = await sb.functions.invoke("staff-login", { body: { org: org, code: code } });
      let d = r.data; if (r.error && r.error.context && r.error.context.json) { try { d = await r.error.context.json(); } catch (e) {} }
      if (!d) say("ارتباط با سرور برقرار نشد.");
      else if (!d.ok) {
        /* v59: تأخیر فزاینده سمت دستگاه (قفل اصلی همچنان سمت سرور است) */
        try { const n = Number(sessionStorage.getItem("st_fail") || 0) + 1; sessionStorage.setItem("st_fail", String(n)); if (n >= 3) sessionStorage.setItem("st_until", String(Date.now() + Math.min(300, 5 * Math.pow(2, n - 3)) * 1000)); } catch (e) {}
        say(d.locked ? "چند بار اشتباه زدی؛ " + Number(d.minutes || 10).toLocaleString("fa-IR") + " دقیقه صبر کن." : (d.error ? "خطای سرور؛ کمی بعد دوباره امتحان کن." : "کد سازمان یا کد شخصی درست نیست."));
      }
      else {
        try { localStorage.setItem("hz_staff_org", org); sessionStorage.removeItem("st_fail"); sessionStorage.removeItem("st_until"); } catch (e) {}
        const v = await sb.auth.verifyOtp({ token_hash: d.token_hash, type: "magiclink" });
        if (v.error) say("ورود انجام نشد؛ دوباره امتحان کن.");
        else $("st-code").value = "";
      }
    } catch (e) { say("ارتباط با سرور برقرار نشد."); }
    b.disabled = false;
  };
})();
