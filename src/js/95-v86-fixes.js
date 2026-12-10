/* ===== v86 ===== */
/* ۱) معادل تومان زیر مبلغ هدف  ۲) ادامه‌ی خودکار هدف ماه قبل  ۳) دکمه‌ی روشن «تعیین هدف» */
(function(){
  function words(toman){
    toman = Math.round(toman); if (!(toman > 0)) return "";
    const fa = n => Number(n).toLocaleString("fa-IR");
    const parts = []; let r = toman;
    const b = Math.floor(r / 1e9); r -= b * 1e9;
    const m = Math.floor(r / 1e6); r -= m * 1e6;
    const t = Math.floor(r / 1e3); r -= t * 1e3;
    if (b) parts.push(fa(b) + " میلیارد"); if (m) parts.push(fa(m) + " میلیون");
    if (t) parts.push(fa(t) + " هزار"); if (r) parts.push(fa(r));
    return parts.join(" و ") + " تومان";
  }
  function eqUpdate(){
    const el = $("tg-eq"); if (!el) return;
    const v = num($("tg-in").value);
    if (!(v > 0)) { el.classList.add("hide"); el.innerHTML = ""; return; }
    const rial = Math.round(v * unitF()), toman = rial / 10;
    el.classList.remove("hide");
    el.innerHTML = '<b>معادل ' + fmt(toman, "IRR") + ' تومان</b><span class="w">' + words(toman) + '</span><span class="w">(' + fmt(rial, "IRR") + ' ریال)</span>' +
      (UNIT === "IRR" ? '<span class="warn">⚠️ واحد الان «ریال» است. اگر مبلغ را به تومان نوشتی، بالا «هدف به تومان» را انتخاب کن.</span>' : '');
  }
  $("tg-in").addEventListener("input", () => { fmtAmountInput($("tg-in")); eqUpdate(); });
  $("tg-unit").addEventListener("change", () => setTimeout(() => { fmtAmountInput($("tg-in")); eqUpdate(); }, 0));
  $("tg-btn").addEventListener("click", () => setTimeout(() => { fmtAmountInput($("tg-in")); eqUpdate(); }, 0));

  /* هدف خالی ← ذخیره نشود؛ و اگر کاربر عمداً هدف را پاک کرد، ماه بعد خودکار برنگردد */
  function offKey(){ return "tg_off_" + (USER ? USER.id : "") + "_" + currentTargetRange().start; }
  $("tg-save").addEventListener("click", () => {
    try { if ($("tg-in").value.trim() === "") localStorage.setItem(offKey(), "1"); else localStorage.removeItem(offKey()); } catch (e) {}
  }, true);

  /* ادامه‌ی خودکار هدف ماه قبل */
  window.TG_CARRIED = null;
  const _ls = loadSettings;
  loadSettings = async function(cur){
    await _ls(cur);
    try {
      if (!sb || !USER || !WS || getTarget(cur) > 0) return;
      try { if (localStorage.getItem(offKey())) return; } catch (e) {}
      const range = currentTargetRange();
      const q = await sb.from("sales_targets").select("target_amount_minor,currency_code")
        .eq("workspace_type", "personal").eq("seller_user_id", USER.id).eq("seller_workspace_id", WS.id)
        .eq("period_type", "monthly").in("currency_code", ["IRR", "IRT"]).lt("start_date", range.start)
        .order("start_date", { ascending: false }).limit(1).maybeSingle();
      const prev = q.data;
      if (!prev || !(Number(prev.target_amount_minor) > 0)) return;
      const rial = Number(prev.target_amount_minor) * (prev.currency_code === "IRT" ? 10 : 1);
      const ins = await sb.from("sales_targets").insert({
        workspace_type: "personal", seller_user_id: USER.id, seller_workspace_id: WS.id,
        target_name: "هدف ماهانه", target_amount_minor: Math.round(rial),
        currency_code: cur, period_type: "monthly", start_date: range.start, end_date: range.end
      }).select("id").single();
      if (ins.error) return;
      TARGETS[cur] = Math.round(rial); TARGET_IDS[cur] = ins.data.id; window.TG_CARRIED = range.start;
    } catch (e) {}
  };

  /* متن زیر هدف */
  const _render = render;
  render = function(){
    _render.apply(this, arguments);
    try {
      const cur = $("h-cur").value, tg = getTarget(cur), t = $("tg-txt");
      if (!(tg > 0)) {
        t.textContent = "هدفی نگذاشته‌ای. برای تعیین هدف اینجا بزن 👈";
        t.classList.add("tg-cta"); t.onclick = () => $("tg-btn").click();
        $("tg-btn").textContent = "تعیین هدف";
      } else {
        t.classList.remove("tg-cta"); t.onclick = null;
        if (window.TG_CARRIED && window.TG_CARRIED === currentTargetRange().start)
          t.textContent += " · هدف ماه قبل خودکار ادامه یافت؛ برای تغییر «هدف و پورسانت» را بزن.";
      }
    } catch (e) {}
  };
})();
