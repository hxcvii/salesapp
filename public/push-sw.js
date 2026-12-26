/* v40: دریافت Web Push. این فایل جدا ثبت می‌شود و نیازی به تغییر sw.js نیست. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "اپ فروش", {
    body: d.body || "", icon: "icon-192.png", badge: "icon-192.png",
    tag: d.tag, dir: "rtl", lang: "fa", data: { url: d.url || "./" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) if ("focus" in c) { const u=(e.notification.data&&e.notification.data.url)||"./"; if(c.navigate) return c.navigate(u).then(x=>x&&x.focus()); return c.focus(); }
    return clients.openWindow((e.notification.data && e.notification.data.url) || "./");
  }));
});
