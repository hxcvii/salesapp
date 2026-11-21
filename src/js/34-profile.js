/* v45: پروفایل و تنظیمات (آواتار یا نام بالای صفحه) */
function pfRender(){
  const nm = (USER && USER.user_metadata && USER.user_metadata.full_name) || "";
  $("pf-av").textContent = (nm || (USER && USER.email) || "؟").trim().charAt(0).toUpperCase();
  $("pf-name").textContent = nm || "نام ثبت نشده";
  $("pf-sub").textContent = (USER && USER.email) || "";
  const so = sellOrgs(), one = $("pf-org-one"), sel = $("pf-org");
  $("pf-org-row").classList.toggle("hide", !so.length);
  one.classList.toggle("hide", so.length !== 1);
  sel.classList.toggle("hide", so.length < 2);
  if (so.length === 1) one.textContent = "سازمان: " + (so[0].organization_name || "");
  if (so.length > 1) {
    sel.innerHTML = so.map(m => '<option value="' + esc(m.membership_id) + '">سازمان: ' + esc(m.organization_name) + '</option>').join("") + '<option value="personal">فروش شخصی من</option>';
    sel.value = pickTarget();
  }
}
function pfToggle(on){ ["pf-bg", "pf-panel"].forEach(i => $(i).classList.toggle("hide", !on)); if (on) pfRender(); }
$("h-av").onclick = $("h-who").onclick = () => pfToggle(true);
$("pf-bg").onclick = $("pf-close").onclick = () => pfToggle(false);
$("pf-org").onchange = () => { if (USER) store(() => localStorage.setItem("sell_to_" + USER.id, $("pf-org").value)); updateBranchSel(); };
$("xl-file").addEventListener("change", () => pfToggle(false));
$("tg-unit").onchange = () => {
  const old = UNIT, v = num($("tg-in").value);
  setUnit($("tg-unit").value, true);
  if (v > 0) $("tg-in").value = String(v * unitFactor(old) / unitF());
};
$("s-amount").addEventListener("input", () => { fmtAmountInput($("s-amount")); eq(); });

if (sb) {
  sb.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (event === "TOKEN_REFRESHED" || (event === "USER_UPDATED" && NAMING)) return;
      if (event === "PASSWORD_RECOVERY") show("v-recover");
      else if (session) {
        /* برگشت به اپ / تازه‌شدن نشست، همان کاربر است: صفحه و فرمِ نیمه‌پر را نپران */
        if (USER && session.user && USER.id === session.user.id && !$("v-home").classList.contains("hide")) { USER = session.user; return; }
        loadHome();
      }
      else { USER = null; WS = null; _MM = null; ORG_T = 0; DATA = []; ORG_XP = []; COMP_CH = []; EDITING = null; curSet = false; SETTINGS = { commissionRate: 0 }; TARGETS = {}; TARGET_IDS = {}; show("v-land"); try { NOTIFS = []; ntRender(); } catch (x) {} }
    }, 0);
  });
}
