
/* نمایش خطاهای JavaScript روی صفحه (برای تشخیص بدون Console) */
window.__dbg = function (t) {
  var d = document.getElementById("dbg");
  if (!d) return;
  d.style.display = "block";
  d.textContent += (d.textContent ? "\n" : "") + t;
};
window.__log = function (t) {
  try {
    var k = "sa_errlog", a = JSON.parse(localStorage.getItem(k) || "[]");
    a.push(new Date().toISOString().slice(0, 16).replace("T", " ") + " | " + String(t).slice(0, 300));
    localStorage.setItem(k, JSON.stringify(a.slice(-30)));
  } catch (_) {}
};
window.addEventListener("error", function (e) {
  var m = "JS error: " + (e.message || "unknown") + (e.lineno ? " (line " + e.lineno + ")" : "");
  window.__log(m); window.__dbg(m);
});
window.addEventListener("unhandledrejection", function (e) {
  var r = e.reason, m = "Promise error: " + ((r && r.message) || r);
  window.__log(m); window.__dbg(m);
});
document.addEventListener("click", function (e) {
  var t = e.target;
  if (!t || !t.classList || !t.classList.contains("ver")) return;
  var now = Date.now();
  window.__vt = (window.__vt || []).filter(function (x) { return now - x < 3000; });
  window.__vt.push(now);
  if (window.__vt.length < 5) return;
  window.__vt = [];
  var txt = "نسخه ۴۷ | " + String(navigator.userAgent).slice(0, 90) + "\n";
  try { txt += (JSON.parse(localStorage.getItem("sa_errlog") || "[]").join("\n")) || "خطایی ثبت نشده"; } catch (_) { txt += "خطایی ثبت نشده"; }
  try {
    navigator.clipboard.writeText(txt).then(function () {
      if (typeof say === "function") say("گزارش خطا کپی شد", "ok");
    }, function () { window.__dbg(txt); });
  } catch (_) { window.__dbg(txt); }
}, true);

/* v59: چندپُر کردن crypto.randomUUID برای مرورگرهای قدیمی (iOS قدیمی‌تر از ۱۵٫۴) */
(function () {
  try {
    if (!window.crypto) window.crypto = {};
    if (typeof window.crypto.randomUUID === "function") return;
    window.crypto.randomUUID = function () {
      var b = new Uint8Array(16);
      if (window.crypto.getRandomValues) window.crypto.getRandomValues(b);
      else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
      b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
      var h = Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
      return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
    };
  } catch (_) {}
})();

/* v59: دیالوگ‌های داخلی اپ (جایگزین confirm / prompt مرورگر) — همه Promise برمی‌گردانند */
window.UI = (function () {
  var open = null;
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function show(build) {
    return new Promise(function (resolve) {
      if (open) { try { open.close(null); } catch (_) {} }
      var ov = el("div", "ui-ov"), box = el("div", "ui-box");
      ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-labelledby", "ui-t-id");
      var prevFocus = document.activeElement, done = false;
      function close(v) {
        if (done) return; done = true; open = null;
        ov.classList.remove("on");
        document.removeEventListener("keydown", onKey, true);
        setTimeout(function () { if (ov.parentNode) ov.parentNode.removeChild(ov); }, 180);
        try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (_) {}
        resolve(v);
      }
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); close(null); return; }
        if (e.key !== "Tab") return;
        var f = [].slice.call(box.querySelectorAll("button,input,textarea,select")).filter(function (x) { return !x.disabled; });
        if (!f.length) return;
        var a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
        else if (!box.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
      }
      document.addEventListener("keydown", onKey, true);
      ov.addEventListener("click", function (e) { if (e.target === ov) close(null); });
      box.appendChild(build(close));
      ov.appendChild(box); document.body.appendChild(ov);
      open = { close: close };
      requestAnimationFrame(function () {
        ov.classList.add("on");
        var f = box.querySelector("input,textarea") || box.querySelector("button.p") || box.querySelector("button");
        if (f) { try { f.focus(); if (f.select) f.select(); } catch (_) {} }
      });
    });
  }
  function body(wrap, title, msg) {
    if (title) { var h = el("h3", "ui-t", title); h.id = "ui-t-id"; wrap.appendChild(h); }
    if (msg) wrap.appendChild(el("div", "ui-m", msg));
  }
  return {
    choose: function (title, msg, btns) {
      return show(function (close) {
        var w = el("div"); body(w, title, msg);
        var row = el("div", "ui-row");
        btns.forEach(function (b) {
          var x = el("button", (b.d ? "d " : "") + (b.g ? "g " : "") + (!b.d && !b.g ? "p" : ""), b.t); x.type = "button";
          x.onclick = function () { close(b.k); }; row.appendChild(x);
        });
        w.appendChild(row); return w;
      });
    },
    confirm: function (msg, o) {
      o = o || {};
      if (o.danger == null) o.danger = /حذف|ابطال|لغو|رد شود|خارج|پاک/.test(String(msg));
      return show(function (close) {
        var w = el("div"); body(w, o.title, msg);
        var row = el("div", "ui-row"), ok = el("button", o.danger ? "d" : "p", o.ok || (o.danger ? "بله، انجام شود" : "تأیید")), no = el("button", "g", o.cancel || "انصراف");
        ok.type = no.type = "button"; ok.onclick = function () { close(true); }; no.onclick = function () { close(false); };
        row.append(ok, no); w.appendChild(row); return w;
      }).then(function (v) { return v === true; });
    },
    prompt: function (msg, def, o) {
      o = o || {};
      return show(function (close) {
        var w = el("div"); body(w, o.title, msg);
        var inp = el("input", "ui-in"); inp.value = def == null ? "" : def; if (o.ph) inp.placeholder = o.ph;
        if (o.inputmode) inp.setAttribute("inputmode", o.inputmode); inp.setAttribute("autocomplete", "off");
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") close(inp.value); });
        w.appendChild(inp);
        var row = el("div", "ui-row"), ok = el("button", "p", o.ok || "تأیید"), no = el("button", "g", "انصراف");
        ok.type = no.type = "button"; ok.onclick = function () { close(inp.value); }; no.onclick = function () { close(null); };
        row.append(ok, no); w.appendChild(row); return w;
      });
    }
  };
})();
