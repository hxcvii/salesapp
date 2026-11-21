#!/usr/bin/env node
/* ساخت public/index.html از بخش‌های src/ — بدون وابستگی.
     node build.js                → public/index.html
     node build.js --check ref.html → فقط مقایسه‌ی بایت‌به‌بایت با فایل مرجع */
const fs = require("fs"), path = require("path");
const root = __dirname, src = path.join(root, "src");
const parts = JSON.parse(fs.readFileSync(path.join(src, "manifest.json"), "utf8"));
const out = parts.map(p => {
  const f = path.join(src, p.file);
  if (!fs.existsSync(f)) { console.error("فایل پیدا نشد: src/" + p.file); process.exit(1); }
  return (p.open || "") + fs.readFileSync(f, "utf8") + (p.close || "");
}).join("");
const i = process.argv.indexOf("--check");
if (i > -1) {
  const ref = fs.readFileSync(process.argv[i + 1], "utf8");
  if (ref === out) { console.log("OK: خروجی با مرجع یکسان است (" + out.length + " نویسه)"); process.exit(0); }
  let k = 0; while (k < out.length && out[k] === ref[k]) k++;
  console.error("تفاوت از نویسه‌ی " + k + " — فایل مرجع و خروجی یکسان نیستند"); process.exit(1);
}
fs.writeFileSync(path.join(root, "public", "index.html"), out);
console.log("public/index.html ساخته شد: " + Buffer.byteLength(out) + " بایت از " + parts.length + " بخش");
