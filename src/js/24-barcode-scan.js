/* ===== اسکن کد محصول: بارکد را می‌خواند و نام، توضیح و قیمت را پر می‌کند ===== */
const SCAN_ALL = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];
function scanClean(c){
  return String(c || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^0-9A-Za-z\-]/g, "").trim();
}
const scanKey = () => "prod_cache_" + (USER ? USER.id : "x");
function scanRow(code, p){
  return { workspace_type: "personal", seller_user_id: USER.id, seller_workspace_id: WS.id, item_type: "product", name: p.name, description: p.desc || null, sku: code, default_price_minor: p.price == null ? null : p.price, currency_code: "IRR", is_active: true };
}
function scanCacheGet(code){ const m = store(() => JSON.parse(localStorage.getItem(scanKey()) || "{}")) || {}; return m[code] || null; }
function scanCacheSet(code, p){ const m = store(() => JSON.parse(localStorage.getItem(scanKey()) || "{}")) || {}; m[code] = p; store(() => localStorage.setItem(scanKey(), JSON.stringify(m))); }
async function scanFetchJson(url){
  const c = new AbortController(), t = setTimeout(() => c.abort(), 4500);
  try { const r = await fetch(url, { signal: c.signal }); return r.ok ? await r.json() : null; } catch (e) { return null; } finally { clearTimeout(t); }
}
async function scanLookup(code){
  const hit = scanCacheGet(code); if (hit) return hit;
  try {
    const { data, error } = await sb.from("catalog_items").select("name,description,default_price_minor").eq("sku", code).eq("is_active", true).limit(1);
    if (!error && data && data[0]) { const d = data[0], p = { name: d.name, desc: d.description || "", price: d.default_price_minor || null }; scanCacheSet(code, p); return p; }
  } catch (e) {}
  for (const host of ["world.openfoodfacts.org", "world.openbeautyfacts.org", "world.openproductsfacts.org"]) {
    const j = await scanFetchJson("https://" + host + "/api/v2/product/" + encodeURIComponent(code) + ".json?fields=product_name,product_name_fa,generic_name,brands,quantity,categories");
    const q = j && j.status === 1 && j.product;
    if (q) {
      const name = (q.product_name_fa || q.product_name || q.generic_name || "").trim();
      if (!name) continue;
      const desc = [q.brands, q.quantity, q.generic_name && q.generic_name !== name ? q.generic_name : "", q.categories].filter(Boolean).join("، ").slice(0, 160);
      const p = { name, desc, price: null }; scanCacheSet(code, p); return p;
    }
  }
  return null;
}
function scanApply(code, p){
  if (smode !== "detail") setSmode("detail");
  const rows = [...document.querySelectorAll("#items .item")];
  let row = rows.find(r => r.dataset.code === code);
  if (row) {
    const q = row.querySelector(".i-qty"); q.value = String((num(q.value) || 0) + 1);
  } else {
    row = rows.find(r => !r.querySelector(".i-name").value.trim());
    if (!row) { addItem(); row = $("items").lastElementChild; }
    row.dataset.code = code;
    row.querySelector(".i-name").value = p.name;
    row.querySelector(".i-type").value = "product";
    if (p.price) row.querySelector(".i-price").value = String(Math.round(p.price / unitF()));
  }
  row.dispatchEvent(new Event("input", { bubbles: true }));
  const d = $("s-desc"); if (!d.value.trim() && p.desc) d.value = p.desc;
  say("«" + p.name + "» اضافه شد. برای محصول بعدی دوباره اسکن کن.", "ok");
}
async function scanDecodeImage(file){
  if ("BarcodeDetector" in window) {
    try {
      const sup = await BarcodeDetector.getSupportedFormats();
      const det = new BarcodeDetector({ formats: SCAN_ALL.filter(f => sup.includes(f)) });
      const r = await det.detect(await createImageBitmap(file));
      if (r.length) return r[0].rawValue;
    } catch (e) {}
  }
  try {
    if (!window.ZXing) await new Promise((ok, no) => { const el = document.createElement("script"); el.src = "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js"; el.onload = ok; el.onerror = no; document.head.appendChild(el); });
    const url = URL.createObjectURL(file);
    const res = await new ZXing.BrowserMultiFormatReader().decodeFromImageUrl(url);
    URL.revokeObjectURL(url); return res.getText();
  } catch (e) { return null; }
}
function scanClose(){ const o = $("scan-ov"); if (o) { if (o._stop) o._stop(); o.remove(); } }
async function scanHandle(raw){
  const code = scanClean(raw); if (!code) { say("کد خوانده نشد. کد را دستی بنویس.", "err"); return; }
  scanClose(); say("در حال جست‌وجوی محصول…", "ok");
  const p = await scanLookup(code);
  if (p) { scanApply(code, p); return; }
  scanNew(code);
}
function scanNew(code){
  scanClose();
  const o = document.createElement("div"); o.id = "scan-ov"; o.className = "scan-ov";
  o.innerHTML = '<div class="card"><b>محصول تازه</b><div class="sub" style="font-size:.8rem;color:var(--mute);margin-top:4px">این کد ' + esc(code) + ' جایی پیدا نشد. یک بار وارد کن؛ دفعهٔ بعد خودکار پر می‌شود.</div>' +
    '<input id="sn-name" placeholder="نام محصول"><input id="sn-desc" placeholder="توضیح یا تعریف کوتاه"><input id="sn-price" class="ltr" inputmode="decimal" placeholder="قیمت واحد (اختیاری)">' +
    '<div class="row"><button id="sn-ok" class="btn" type="button">ذخیره و افزودن</button><button id="sn-no" class="mini" type="button">انصراف</button></div></div>';
  document.body.appendChild(o);
  $("sn-no").onclick = scanClose;
  $("sn-ok").onclick = async () => {
    const name = $("sn-name").value.trim(); if (!name) { $("sn-name").focus(); return; }
    const pr = $("sn-price").value.trim() === "" ? null : toMinor(num($("sn-price").value));
    const p = { name, desc: $("sn-desc").value.trim(), price: pr };
    scanCacheSet(code, p); scanClose(); scanApply(code, p);
    try { if (WS) await sb.from("catalog_items").upsert(scanRow(code, p), { onConflict: "seller_workspace_id,sku" }); } catch (e) {}
  };
}
async function openScanner(){
  scanClose();
  const o = document.createElement("div"); o.id = "scan-ov"; o.className = "scan-ov";
  const live = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && "BarcodeDetector" in window;
  o.innerHTML = (live ? '<div class="vbox"><video id="scan-v" playsinline muted></video><div class="frame"></div></div>' : '<div class="card"><b>اسکن با عکس</b><div style="font-size:.82rem;color:var(--mute);margin-top:4px">دوربین زنده در این حالت باز نمی‌شود. از بارکد عکس بگیر.</div></div>') +
    '<div class="card"><button id="sc-photo" class="btn" type="button">📷 عکس گرفتن از بارکد</button><input id="sc-code" class="ltr" inputmode="numeric" placeholder="یا کد را اینجا بنویس"><div class="row"><button id="sc-go" class="mini" type="button">جست‌وجو</button></div></div>' +
    '<button class="scan-x" id="sc-x" type="button">بستن</button>';
  document.body.appendChild(o);
  $("sc-x").onclick = scanClose;
  $("sc-photo").onclick = () => $("scan-file").click();
  $("sc-go").onclick = () => scanHandle($("sc-code").value);
  if (!live) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    const v = $("scan-v"); v.srcObject = stream; await v.play();
    const sup = await BarcodeDetector.getSupportedFormats();
    const det = new BarcodeDetector({ formats: SCAN_ALL.filter(f => sup.includes(f)) });
    let on = true; o._stop = () => { on = false; stream.getTracks().forEach(t => t.stop()); };
    const tick = async () => {
      if (!on) return;
      try { const r = await det.detect(v); if (r.length) { scanHandle(r[0].rawValue); return; } } catch (e) {}
      setTimeout(tick, 220);
    };
    tick();
  } catch (e) { const v = o.querySelector(".vbox"); if (v) v.remove(); }
}
$("scan-btn").onclick = openScanner;
$("scan-file").onchange = async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
  say("در حال خواندن بارکد…", "ok");
  const code = await scanDecodeImage(f);
  if (code) scanHandle(code); else { say("بارکد در عکس پیدا نشد. نزدیک‌تر و واضح‌تر عکس بگیر یا کد را بنویس.", "err"); }
};


