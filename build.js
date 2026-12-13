#!/usr/bin/env node
/* ساخت public/index.html از بخش‌های src/ — بدون وابستگی.
     node build.js                → public/index.html
     node build.js --check ref.html → فقط مقایسه‌ی بایت‌به‌بایت با فایل مرجع
   محافظ نسخه: خروجی قدیمی‌تر از public/index.html فعال را هرگز جایگزین نمی‌کند. */
const fs = require("fs"), path = require("path");
const root = __dirname, src = path.join(root, "src");
const target = path.join(root, "public", "index.html");
const parts = JSON.parse(fs.readFileSync(path.join(src, "manifest.json"), "utf8"));
const out = parts.map(p => {
  const f = path.join(src, p.file);
  if (!fs.existsSync(f)) { console.error("فایل پیدا نشد: src/" + p.file); process.exit(1); }
  return (p.open || "") + fs.readFileSync(f, "utf8") + (p.close || "");
}).join("");

/* جلوگیری از بازنویسی نسخه‌ی منتشرشده با سورس عقب‌مانده */
function appVersion(html) {
  const m = html.match(/\b(?:const|let|var)\s+APP_VER\s*=\s*(\d+)/);
  return m ? Number(m[1]) : null;
}
if (fs.existsSync(target)) {
  const current = fs.readFileSync(target, "utf8");
  const currentVersion = appVersion(current);
  const outputVersion = appVersion(out);
  if (currentVersion !== null && outputVersion !== null && outputVersion < currentVersion) {
    console.error("⛔ ساخت متوقف شد: نسخه‌ی سورس (" + outputVersion +
      ") از public/index.html فعلی (" + currentVersion + ") قدیمی‌تر است.");
    console.error("ابتدا src/ را با نسخه‌ی فعال هماهنگ کن؛ فایل منتشرشده دست‌نخورده باقی ماند.");
    process.exit(2);
  }
}
const i = process.argv.indexOf("--check");
if (i > -1) {
  const ref = fs.readFileSync(process.argv[i + 1], "utf8");
  if (ref === out) { console.log("OK: خروجی با مرجع یکسان است (" + out.length + " نویسه)"); process.exit(0); }
  let k = 0; while (k < out.length && out[k] === ref[k]) k++;
  console.error("تفاوت از نویسه‌ی " + k + " — فایل مرجع و خروجی یکسان نیستند"); process.exit(1);
}
fs.writeFileSync(target, out);
console.log("public/index.html ساخته شد: " + Buffer.byteLength(out) + " بایت از " + parts.length + " بخش");
