/* ===== v93: عکس پروفایل + تغییر نام هر ۱۴ روز یک بار =====
   سرور: sql/v93-profile.sql (ستون‌های profiles.avatar و name_changed_at + نگهبان profile_name_guard).
   عکس: برش دایره‌ای در خود اپ، ذخیره به‌صورت JPEG کوچک (۲۵۶ پیکسل) در profiles.avatar؛ نسخه‌ی محلی برای نمایش فوری.
   نام: محدودیت ۱۴ روز را خود سرور اجرا می‌کند (پیام NAME_COOLDOWN:روزهای‌مانده)؛ کلاینت فقط زودتر هشدار می‌دهد. */
(function(){
"use strict";
const g = id => document.getElementById(id);
const fa = n => Number(n || 0).toLocaleString("fa-IR");
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return null; };
const DAYS = 14, V = 260, OUT = 256;
let PF = { avatar: null, nameAt: null, name: "" }, uid = null, busy = false;

/* ---------- نمایش آواتار ---------- */
function paintAv(){
  ["h-av", "pf-av"].forEach(id => {
    const e = g(id); if (!e) return;
    if (PF.avatar) { e.classList.add("ph93"); e.style.backgroundImage = 'url("' + PF.avatar + '")'; }
    else { e.classList.remove("ph93"); e.style.backgroundImage = ""; }
  });
  const d = g("pf93-del"); if (d) d.classList.toggle("hide", !PF.avatar);
  const p = g("pf93-pick"); if (p) p.textContent = PF.avatar ? "📷 تغییر عکس" : "📷 افزودن عکس";
}
function daysLeft(){
  if (!PF.nameAt) return 0;
  const ms = +new Date(PF.nameAt) + DAYS * 864e5 - Date.now();
  return ms > 0 ? Math.ceil(ms / 864e5) : 0;
}
function paintName(){
  const i = g("pf93-name"), b = g("pf93-save"), n = g("pf93-note"); if (!i) return;
  const left = daysLeft(), cur = (USER && USER.user_metadata && USER.user_metadata.full_name) || PF.name || "";
  if (document.activeElement !== i) i.value = cur;
  i.disabled = b.disabled = left > 0 || busy;
  n.textContent = left > 0
    ? "نامت را تازه عوض کرده‌ای. " + fa(left) + " روز دیگر می‌توانی دوباره عوض کنی."
    : "هر " + fa(DAYS) + " روز یک بار می‌توانی نامت را عوض کنی. بعد از ذخیره باید صبر کنی.";
}

/* ---------- دریافت پروفایل ---------- */
async function load(){
  if (!sb || !USER) return;
  const c = ls("av93_" + USER.id); if (c && !PF.avatar) { PF.avatar = c; paintAv(); }
  try {
    const r = await sb.from("profiles").select("avatar,name_changed_at,full_name").eq("id", USER.id).maybeSingle();
    if (r.error || !r.data) return;
    PF.avatar = r.data.avatar || null; PF.nameAt = r.data.name_changed_at || null; PF.name = r.data.full_name || "";
    ls("av93_" + USER.id, PF.avatar || null);
    paintAv(); paintName();
  } catch (e) {}
}

/* ---------- برش و ذخیره‌ی عکس ---------- */
let img = null, z = 1, ox = 0, oy = 0, drag = null;
const view = () => g("pf93-cv");
function clamp(){
  const s = scale(), mx = Math.max(0, (img.width * s - V) / 2), my = Math.max(0, (img.height * s - V) / 2);
  ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy));
}
const scale = () => (V / Math.min(img.width, img.height)) * z;
function draw(cv, k){
  const ctx = cv.getContext("2d"), s = scale() * k;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, cv.width / 2 - img.width * s / 2 + ox * k, cv.height / 2 - img.height * s / 2 + oy * k, img.width * s, img.height * s);
}
const redraw = () => { if (img) { clamp(); draw(view(), 1); } };
function buildModal(){
  if (g("pf93-crop")) return;
  const d = document.createElement("div"); d.id = "pf93-crop"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "تنظیم عکس پروفایل");
  d.innerHTML = '<div class="pf93-box"><h3>تنظیم عکس پروفایل</h3><p class="sub">عکس را بکش تا جایش درست شود؛ با نوار پایین بزرگ و کوچکش کن.</p>' +
    '<div class="pf93-view" id="pf93-vw"><canvas id="pf93-cv" width="' + V + '" height="' + V + '"></canvas></div>' +
    '<input type="range" class="pf93-zoom" id="pf93-z" min="1" max="3" step="0.01" value="1" aria-label="اندازه‌ی عکس">' +
    '<div class="pf93-btns"><button type="button" class="no" id="pf93-no">انصراف</button><button type="button" class="ok" id="pf93-ok">ذخیره‌ی عکس</button></div></div>';
  document.body.appendChild(d);
  const vw = g("pf93-vw");
  vw.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, ox, oy }; vw.setPointerCapture(e.pointerId); vw.style.cursor = "grabbing"; });
  vw.addEventListener("pointermove", e => { if (!drag) return; const k = V / vw.getBoundingClientRect().width; ox = drag.ox + (e.clientX - drag.x) * k; oy = drag.oy + (e.clientY - drag.y) * k; redraw(); });
  ["pointerup", "pointercancel"].forEach(t => vw.addEventListener(t, () => { drag = null; vw.style.cursor = ""; }));
  g("pf93-z").addEventListener("input", e => { z = +e.target.value; redraw(); });
  g("pf93-no").onclick = closeModal;
  g("pf93-ok").onclick = savePhoto;
  d.addEventListener("click", e => { if (e.target === d) closeModal(); });
}
function closeModal(){ const d = g("pf93-crop"); if (d) d.classList.remove("on"); if (img && img.close) { try { img.close(); } catch (e) {} } img = null; g("pf93-file").value = ""; }
async function openFile(f){
  if (!f) return;
  if (!/^image\//.test(f.type)) { say("فقط فایل عکس را می‌شود انتخاب کرد."); return; }
  if (f.size > 15 * 1024 * 1024) { say("حجم عکس زیاد است (بیشتر از ۱۵ مگابایت). عکس کوچک‌تری بردار."); return; }
  try {
    if (window.createImageBitmap) img = await createImageBitmap(f, { imageOrientation: "from-image" });
    else img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(f); });
  } catch (e) { say("این عکس باز نشد. یک عکس دیگر امتحان کن."); return; }
  buildModal(); z = 1; ox = oy = 0; g("pf93-z").value = 1; g("pf93-ok").disabled = false;
  g("pf93-crop").classList.add("on"); redraw();
}
async function savePhoto(){
  if (!img || !sb || !USER) return;
  const ok = g("pf93-ok"); ok.disabled = true;
  let data = "";
  for (const size of [OUT, 192, 128]) {
    const c = document.createElement("canvas"); c.width = c.height = size; draw(c, size / V);
    for (const q of [0.86, 0.75, 0.62]) { data = c.toDataURL("image/jpeg", q); if (data.length <= 60000) break; }
    if (data.length <= 60000) break;
  }
  if (data.length > 60000 || !data.startsWith("data:image/jpeg")) { ok.disabled = false; say("عکس خیلی سنگین است؛ عکس ساده‌تری انتخاب کن."); return; }
  try {
    const r = await sb.from("profiles").update({ avatar: data }).eq("id", USER.id).select("id");
    if (r.error || !r.data || !r.data.length) throw (r.error || new Error("no-row"));
    PF.avatar = data; ls("av93_" + USER.id, data); paintAv(); closeModal(); say("عکس پروفایل ذخیره شد.", "ok");
  } catch (e) { ok.disabled = false; say("عکس ذخیره نشد؛ اینترنت را چک کن و دوباره بزن."); }
}
async function delPhoto(){
  if (!sb || !USER || !PF.avatar) return;
  if (!await UI.confirm("عکس پروفایل حذف شود؟")) return;
  try {
    const r = await sb.from("profiles").update({ avatar: null }).eq("id", USER.id).select("id");
    if (r.error) throw r.error;
    PF.avatar = null; ls("av93_" + USER.id, null); paintAv(); say("عکس حذف شد.", "ok");
  } catch (e) { say("حذف نشد؛ اینترنت را چک کن."); }
}

/* ---------- تغییر نام ---------- */
function nameErr(e){
  const m = /NAME_COOLDOWN:(\d+)/.exec(String((e && e.message) || ""));
  return m ? "نامت را تازه عوض کرده‌ای. " + fa(+m[1]) + " روز دیگر می‌توانی دوباره عوض کنی." : null;
}
async function saveName(){
  if (!sb || !USER) return;
  const i = g("pf93-name"), name = i.value.trim(), cur = (USER.user_metadata && USER.user_metadata.full_name) || "";
  if (name.length < 2) { say("نام را بنویس (حداقل ۲ حرف)."); i.focus(); return; }
  if (name === cur) { say("این همان نام فعلی‌ات است."); return; }
  if (daysLeft() > 0) { paintName(); return; }
  if (cur && !await UI.confirm("نامت به «" + name + "» عوض شود؟\nبعد از این " + fa(DAYS) + " روز نمی‌توانی دوباره عوض کنی.", { title: "تغییر نام", ok: "بله، عوض شود", cancel: "نه", danger: false })) return;
  busy = true; paintName();
  NAMING = true;
  try {
    const p = await sb.from("profiles").upsert({ id: USER.id, full_name: name }).select("id,name_changed_at");
    if (p.error) { const m = nameErr(p.error); if (m) { await load(); say(m); } else say("نام ذخیره نشد؛ اینترنت را چک کن و دوباره بزن."); return; }
    try { await sb.auth.updateUser({ data: { full_name: name } }); } catch (e) {}
    if (USER.user_metadata) USER.user_metadata.full_name = name;
    PF.name = name; PF.nameAt = (p.data && p.data[0] && p.data[0].name_changed_at) || new Date().toISOString();
    g("h-hello").textContent = "سلام، " + name;
    if (!PF.avatar) { g("h-av").textContent = name.charAt(0).toUpperCase(); g("pf-av").textContent = name.charAt(0).toUpperCase(); }
    g("pf-name").textContent = name;
    say("نام شما عوض شد.", "ok");
  } finally { busy = false; setTimeout(() => { NAMING = false; }, 1500); paintName(); }
}

/* ---------- ساخت بخش در پنل پروفایل ---------- */
function mount(){
  const who = document.querySelector("#pf-panel .pf-who"); if (!who || g("pf93")) return;
  const d = document.createElement("div"); d.id = "pf93"; d.className = "pf93";
  d.innerHTML = '<div class="pf93-ph"><button type="button" class="mini" id="pf93-pick">📷 افزودن عکس</button><button type="button" class="mini hide" id="pf93-del">حذف عکس</button><input type="file" id="pf93-file" accept="image/*" class="hide"></div>' +
    '<div class="pf-row"><label for="pf93-name">نام</label><div class="row2"><input id="pf93-name" maxlength="60" autocomplete="name" placeholder="نام و نام خانوادگی"><button id="pf93-save" type="button">ذخیره</button></div><small class="sub" id="pf93-note"></small></div>';
  who.after(d);
  g("pf93-pick").onclick = () => g("pf93-file").click();
  g("pf93-file").addEventListener("change", e => openFile(e.target.files && e.target.files[0]));
  g("pf93-del").onclick = delPhoto;
  g("pf93-save").onclick = saveName;
  g("pf93-name").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); saveName(); } });
  paintAv(); paintName();
}
mount();
/* با باز شدن پنل، داده‌ی تازه و حالت نام را بگیر */
["h-av", "h-who"].forEach(id => { const e = g(id); if (e) e.addEventListener("click", () => { paintAv(); paintName(); load(); }); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
/* بعد از ورود یا عوض‌شدن کاربر */
setInterval(() => {
  const u = USER ? USER.id : null;
  if (u === uid) { if (u) { const e = g("h-av"); if (PF.avatar && e && !e.classList.contains("ph93")) paintAv(); } return; }
  uid = u; PF = { avatar: null, nameAt: null, name: "" }; paintAv();
  if (u) { load(); }
}, 1500);
window.PF93 = { reload: load };
})();
