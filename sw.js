/* v103: کش نسخه‌دار + کش CDN. شروع سریع
   - صفحه‌ی اصلی: اول شبکه، ولی اگر تا ۳ ثانیه جواب نیامد، نسخه‌ی ذخیره‌شده فوری باز می‌شود (و در پس‌زمینه تازه می‌شود)
   - فونت، عکس، آیکون و کتابخانه: اول حافظه (فوری)، و در پس‌زمینه تازه می‌شوند
   - Supabase و CDN هرگز دست نمی‌خورند */
const V = "sales-v107";
const V_CDN = "sales-cdn-v1";
const CORE = ["./", "icon-192.png", "icon-512.png", "icon-192.png?v=2", "icon-512.png?v=2", "icon-maskable-512.png?v=2", "manifest-1.webmanifest", "supabase.min.js", "iransansx-400.woff", "iransansx-500.woff", "iransansx-600.woff", "iransansx-700.woff"];
const STATIC = /\.(?:png|webp|woff2?|js|webmanifest|svg|ico)$/i;
const WAIT = 3000;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => Promise.allSettled(CORE.map(u => c.add(new Request(u, { cache: "reload" }))))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== V_CDN).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

/* v59: دو کتابخانه‌ی CDN (اسکن بارکد، ایمپورت اکسل) یک‌بار که لود شدند برای آفلاین هم کش می‌شوند (فقط همین دو آدرس ثابت و نسخه‌دار) */
const CDN_OK = /^https:\/\/(?:cdnjs\.cloudflare\.com\/ajax\/libs\/xlsx\/0\.18\.5\/|cdn\.jsdelivr\.net\/npm\/@zxing\/library@0\.21\.3\/)/;
/* اگر در کش بود همان را بده؛ وگرنه دخالت نکن (مرورگر خودش بارگیری می‌کند) و در پس‌زمینه کش را پر کن. هیچ‌وقت لود اسکریپت را خراب نمی‌کند. */
function cdnFast(e){
  const r = e.request;
  return caches.open(V_CDN).then(c => c.match(r).then(m => {
    if (m) return m;
    e.waitUntil(fetch(r.url, { mode: "no-cors" }).then(res => { if (res && (res.ok || res.type === "opaque")) return c.put(r, res); }).catch(() => {}));
    return fetch(r);
  }));
}

function toCache(r, res){
  if (res && res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)).catch(() => {}); }
  return res;
}
const fromCache = r => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match("./"));

function pageFast(e){
  const r = e.request;
  const net = fetch(r).then(res => toCache(r, res));
  e.waitUntil(net.catch(() => {}));
  return new Promise(resolve => {
    let done = false;
    const fin = v => { if (!done && v) { done = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => { fromCache(r).then(fin); }, WAIT);
    net.then(fin, () => fromCache(r).then(m => { if (!done) { done = true; clearTimeout(t); resolve(m || Response.error()); } }));
  });
}

function staticFast(e){
  const r = e.request;
  const net = fetch(r).then(res => toCache(r, res));
  e.waitUntil(net.catch(() => {}));
  return caches.match(r).then(m => m || net.catch(() => fetch(r.url, { cache: "reload" })).catch(() => Response.error()));
}

self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method === "GET" && CDN_OK.test(r.url)) return e.respondWith(cdnFast(e));
  if (r.method !== "GET" || u.origin !== location.origin) return;
  if (r.mode === "navigate" || u.pathname.endsWith("/") || u.pathname.endsWith(".html")) return e.respondWith(pageFast(e));
  if (STATIC.test(u.pathname)) return e.respondWith(staticFast(e));
});
