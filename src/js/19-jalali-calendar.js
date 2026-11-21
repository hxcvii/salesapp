/* ===== تقویم شمسی ===== */
const JM = ["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
const _div = (a, b) => Math.trunc(a / b), _mod = (a, b) => a - Math.trunc(a / b) * b;
function _jalCal(jy){
  const br = [-61,9,38,199,426,686,756,818,1111,1181,1210,1635,2060,2097,2192,2262,2324,2394,2456,3178];
  const gy = jy + 621; let leapJ = -14, jp = br[0], jm, jump = 0, i;
  for (i = 1; i < br.length; i++) {
    jm = br[i]; jump = jm - jp;
    if (jy < jm) break;
    leapJ += _div(jump, 33) * 8 + _div(_mod(jump, 33), 4); jp = jm;
  }
  let n = jy - jp;
  leapJ += _div(n, 33) * 8 + _div(_mod(n, 33) + 3, 4);
  if (_mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = _div(gy, 4) - _div((_div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + _div(jump + 4, 33) * 33;
  let leap = _mod(_mod(n + 1, 33) - 1, 4); if (leap === -1) leap = 4;
  return { leap, gy, march };
}
function _g2d(gy, gm, gd){
  let d = _div((gy + _div(gm - 8, 6) + 100100) * 1461, 4) + _div(153 * _mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  return d - _div(_div(gy + 100100 + _div(gm - 8, 6), 100) * 3, 4) + 752;
}
function _d2g(jdn){
  let j = 4 * jdn + 139361631;
  j = j + _div(_div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = _div(_mod(j, 1461), 4) * 5 + 308;
  const gd = _div(_mod(i, 153), 5) + 1, gm = _mod(_div(i, 153), 12) + 1;
  return { gy: _div(j, 1461) - 100100 + _div(8 - gm, 6), gm, gd };
}
function _j2d(jy, jm, jd){ const r = _jalCal(jy); return _g2d(r.gy, 3, r.march) + (jm - 1) * 31 - _div(jm, 7) * (jm - 7) + jd - 1; }
function _d2j(jdn){
  const gy = _d2g(jdn).gy; let jy = gy - 621; const r = _jalCal(jy);
  let k = jdn - _g2d(gy, 3, r.march);
  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + _div(k, 31), jd: _mod(k, 31) + 1 };
    k -= 186;
  } else { jy -= 1; k += 179; if (r.leap === 1) k += 1; }
  return { jy, jm: 7 + _div(k, 30), jd: _mod(k, 30) + 1 };
}
function toJal(gy, gm, gd){ return _d2j(_g2d(gy, gm, gd)); }
function toGreg(jy, jm, jd){ return _d2g(_j2d(jy, jm, jd)); }
function jMonthLen(jy, jm){ return jm <= 6 ? 31 : jm <= 11 ? 30 : (_jalCal(jy).leap === 0 ? 30 : 29); }
function jalaliInfo(){
  const now = new Date(), j = toJal(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (j.jd - 1));
  return { name: JM[j.jm - 1], start, day: j.jd, len: jMonthLen(j.jy, j.jm), jy: j.jy, jm: j.jm };
}
/* انتخاب‌گر تاریخ شمسی (روز / ماه / سال)؛ خاصیت value همان تاریخ میلادی YYYY-MM-DD را می‌دهد */
function initJD(el, g){
  if (!el || el._jd) return;
  el._jd = true;
  const p2 = n => String(n).padStart(2, "0");
  const now = new Date(), cy = toJal(now.getFullYear(), now.getMonth() + 1, now.getDate()).jy;
  const sd = document.createElement("select"), sm = document.createElement("select"), sy = document.createElement("select");
  sd.setAttribute("aria-label", "روز"); sm.setAttribute("aria-label", "ماه"); sy.setAttribute("aria-label", "سال");
  sm.innerHTML = JM.map((n, i) => '<option value="' + (i + 1) + '">' + n + '</option>').join("");
  const fillYears = y => {
    const lo = Math.min(cy - 6, y), hi = Math.max(cy + 1, y); let h = "";
    for (let k = hi; k >= lo; k--) h += '<option value="' + k + '">' + k.toLocaleString("fa-IR", { useGrouping: false }) + '</option>';
    sy.innerHTML = h;
  };
  const fillDays = (len, keep) => {
    let h = "";
    for (let k = 1; k <= len; k++) h += '<option value="' + k + '">' + k.toLocaleString("fa-IR") + '</option>';
    sd.innerHTML = h; sd.value = String(Math.min(keep, len));
  };
  const setJ = j => { fillYears(j.jy); sy.value = String(j.jy); sm.value = String(j.jm); fillDays(jMonthLen(j.jy, j.jm), j.jd); };
  const onYM = () => fillDays(jMonthLen(+sy.value, +sm.value), +sd.value);
  sy.onchange = onYM; sm.onchange = onYM;
  el.append(sd, sm, sy);
  Object.defineProperty(el, "value", {
    configurable: true,
    get(){ const x = toGreg(+sy.value, +sm.value, +sd.value); return x.gy + "-" + p2(x.gm) + "-" + p2(x.gd); },
    set(v){ const a = String(v || todayStr()).slice(0, 10).split("-").map(Number); setJ(toJal(a[0], a[1], a[2])); }
  });
  el.value = g || el.dataset.val || todayStr();
}

/* ورود و ثبت‌نام */
function setMode(m){
  if (window.hzAuthOff) window.hzAuthOff();
  mode = m;
  $("t-login").classList.toggle("on", m === "login");
  $("t-signup").classList.toggle("on", m === "signup");
  $("f-name-wrap").classList.toggle("hide", m === "login");
  $("go").textContent = m === "login" ? "ورود" : "ثبت‌نام";
  $("f-pass").autocomplete = m === "login" ? "current-password" : "new-password";
  say("");
}
$("t-login").onclick = () => setMode("login");
$("t-signup").onclick = () => setMode("signup");

$("go").onclick = async () => {
  if (!sb) return noSb();
  const email = $("f-email").value.trim();
  const password = $("f-pass").value;
  if (!email || !password) return say("ایمیل و رمز عبور را وارد کنید.");
  if (mode === "signup" && password.length < 8) return say("رمز عبور باید حداقل ۸ کاراکتر باشد.");
  $("go").disabled = true;
  say("");
  try {
    if (mode === "login") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) say(fa(error));
    } else {
      const full_name = $("f-name").value.trim();
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name } } });
      if (error) say(fa(error));
      else if (!data.session) say("ثبت‌نام انجام شد. ایمیل خود را برای تأیید بررسی کنید.", "ok");
    }
  } catch (e) { say(fa(e)); }
  $("go").disabled = false;
};

$("forgot").onclick = async () => {
  if (!sb) return noSb();
  const email = $("f-email").value.trim();
  if (!email) return say("ابتدا ایمیل خود را بنویسید.");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
  if (error) say(fa(error));
  else say("اگر این ایمیل ثبت شده باشد، لینک بازیابی برایش ارسال شد.", "ok");
};

$("r-go").onclick = async () => {
  if (!sb) return noSb();
  if ($("r-pass").value.length < 8) return say("رمز عبور باید حداقل ۸ کاراکتر باشد.");
  const { error } = await sb.auth.updateUser({ password: $("r-pass").value });
  if (error) say(fa(error));
  else { say("رمز جدید ذخیره شد.", "ok"); setTimeout(() => loadHome(), 800); }
};
$("out").onclick = async () => { if (USER) store(() => localStorage.removeItem("sales_cache_" + USER.id)); if (sb) await sb.auth.signOut(); };

/* صفحه‌ها */
function setPage(p){
  ["home","add","list","org"].forEach(x => {
    $("p-" + x).classList.toggle("hide", x !== p);
    $("n-" + x).classList.toggle("on", x === p);
  });
  try { $("p-gap").classList.add("hide"); } catch (e) {}
  say("");
  window.scrollTo({ top: 0 });
  if (p === "add") { try { renderFreq(); } catch (e) {} }
}
$("n-home").onclick = () => setPage("home");
$("n-add").onclick = () => setPage("add");
$("n-list").onclick = () => setPage("list");
$("n-org").onclick = () => { setPage("org"); loadOrgSoft(); };
$("see-all").onclick = () => setPage("list");

/* ثبت فروش */
function setSmode(m){
  smode = m;
  $("m-quick").classList.toggle("on", m === "quick");
  $("m-detail").classList.toggle("on", m === "detail");
  $("q-box").classList.toggle("hide", m !== "quick");
  $("d-box").classList.toggle("hide", m !== "detail");
  if (m === "detail" && !document.querySelector("#items .item")) addItem();
  say("");
}
$("m-quick").onclick = () => setSmode("quick");
$("m-detail").onclick = () => setSmode("detail");
$("add-item").onclick = () => {
  const bad = [...document.querySelectorAll("#items .item")].find(r => !rowValid(r));
  if (bad) { activateItem(bad); bad.classList.remove("done"); bad.querySelector(".i-price").focus(); return say("اول قیمت قلم جاری را وارد کن."); }
  addItem(true);
};
const ICON_PEN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L8 18l-4 1 1-4Z"/></svg>';
const ICON_OK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>';
function rowValid(r){ return num(r.querySelector(".i-price").value) > 0; }
function activateItem(row){
  document.querySelectorAll("#items .item").forEach(r => r.classList.toggle("done", r !== row && rowValid(r)));
}
function codePh(){ try { return window.CF58 ? CF58.ph() : "کد کالا"; } catch (e) { return "کد کالا"; } }
async function codeFill(row){
  try {
    const c = row.querySelector(".i-code").value.trim(); if (!c) return;
    const nm = row.querySelector(".i-name"), pr = row.querySelector(".i-price");
    if (nm.value.trim() && pr.value.trim()) return;
    let p = scanCacheGet(c);
    if (!p && sb) {
      const { data, error } = await sb.from("catalog_items").select("name,description,default_price_minor").eq("sku", c).eq("is_active", true).limit(1);
      if (!error && data && data[0]) { const d = data[0]; p = { name: d.name, desc: d.description || "", price: d.default_price_minor || null }; scanCacheSet(c, p); }
    }
    if (!p) return;
    if (!nm.value.trim() && p.name) nm.value = p.name;
    if (!pr.value.trim() && p.price) { pr.value = gv(p.price / unitF()); }
    recalc();
  } catch (e) {}
}
function addItem(focus){
  const d = document.createElement("div");
  d.className = "item";
  d.innerHTML =
    '<div class="it-sum"><span class="it-ok">' + ICON_OK + '</span><div class="it-sm"><b class="it-sn"></b><small class="it-sq"></small></div><span class="it-st"></span>' +
    '<button type="button" class="it-edit" aria-label="ویرایش این قلم">' + ICON_PEN + '</button></div>' +
    '<div class="it-body"><div class="it-h"><b class="it-n"></b><span class="it-t"></span>' +
    '<button type="button" class="del rm" aria-label="حذف این قلم"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button></div>' +
    '<div class="g2"><div><label>کد کالا</label><input class="i-code ltr" inputmode="text" placeholder="' + codePh() + '" autocomplete="off"><button type="button" class="code-sug hide"></button></div>' +
    '<div><label>نام کالا</label><input class="i-name" placeholder="مثلاً کفش" autocomplete="off"></div></div>' +
    '<div class="g2"><div><label>قیمت واحد <span class="i-u"></span></label><input class="i-price ltr" inputmode="numeric" placeholder="0" autocomplete="off"></div>' +
    '<div><label>تعداد</label><div class="qty-w"><button type="button" class="qm" aria-label="کم">−</button><input class="i-qty ltr" inputmode="decimal" value="1"><button type="button" class="qp" aria-label="زیاد">+</button></div></div></div>' +
    '<details class="it-more"><summary>+ تخفیف، مالیات، نوع</summary>' +
    '<div class="g2"><div><label>تخفیف (مبلغ)</label><input class="i-disc ltr" inputmode="numeric" placeholder="0" autocomplete="off"></div>' +
    '<div><label>مالیات (مبلغ)</label><input class="i-tax ltr" inputmode="numeric" placeholder="0" autocomplete="off"></div></div>' +
    '<label>نوع</label><select class="i-type"><option value="product">کالا</option><option value="service">خدمت</option></select></details></div>';
  d.querySelector(".rm").onclick = () => {
    const rows = document.querySelectorAll("#items .item");
    if (rows.length <= 1) { d.querySelectorAll("input").forEach(i => { if (!i.classList.contains("i-qty")) i.value = ""; }); d.querySelector(".i-qty").value = "1"; }
    else { d.remove(); const l = $("items").lastElementChild; if (l && !l.querySelector(".it-body").offsetParent) activateItem(l); }
    recalc();
  };
  const q = d.querySelector(".i-qty");
  d.querySelector(".qm").onclick = () => { q.value = String(Math.max(1, (num(q.value) || 1) - 1)); recalc(); };
  d.querySelector(".qp").onclick = () => { q.value = String((num(q.value) || 0) + 1); recalc(); };
  d.querySelector(".it-edit").onclick = () => { activateItem(d); d.classList.remove("done"); try { d.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {} };
  d.oninput = e => { if (e.target.matches(".i-price,.i-disc,.i-tax")) fmtAmountInput(e.target); recalc(); };
  d.querySelector(".i-code").addEventListener("change", () => codeFill(d));
  $("items").appendChild(d);
  activateItem(d);
  unitLabel(); recalc();
  if (focus) { try { d.scrollIntoView({ behavior: "smooth", block: "center" }); d.querySelector(".i-code").focus({ preventScroll: true }); } catch (e) {} }
}
setSmode("detail");
