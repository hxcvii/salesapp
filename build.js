#!/usr/bin/env node
/* Fail-closed builder.
   node build.js                  -> safe check only; never overwrites production
   node build.js --check [file]   -> byte-for-byte comparison
   node build.js --write          -> writes only when output is not smaller
   node build.js --write --force  -> explicit destructive override (use only after source recovery)
*/
const fs = require("fs"), path = require("path");
const root = __dirname, src = path.join(root, "src");
const target = path.join(root, "public", "index.html");
const parts = JSON.parse(fs.readFileSync(path.join(src, "manifest.json"), "utf8"));
const out = parts.map(p => {
  const f = path.join(src, p.file);
  if (!fs.existsSync(f)) { console.error("فایل پیدا نشد: src/" + p.file); process.exit(1); }
  return (p.open || "") + fs.readFileSync(f, "utf8") + (p.close || "");
}).join("");
const bytes = Buffer.byteLength(out, "utf8");
const checkIndex = process.argv.indexOf("--check");
const write = process.argv.includes("--write");
const force = process.argv.includes("--force");
const refPath = checkIndex > -1 ? path.resolve(process.argv[checkIndex + 1] || target) : target;

if (checkIndex > -1 || !write) {
  if (!fs.existsSync(refPath)) { console.error("فایل مرجع پیدا نشد: " + refPath); process.exit(1); }
  const ref = fs.readFileSync(refPath, "utf8");
  if (ref === out) {
    console.log("OK: سورس و خروجی مرجع یکسان‌اند (" + bytes + " بایت، " + parts.length + " بخش)");
    process.exit(0);
  }
  let k = 0; while (k < out.length && k < ref.length && out[k] === ref[k]) k++;
  console.error("BLOCKED: سورس با فایل مرجع یکسان نیست.");
  console.error("اختلاف از نویسه‌ی " + k + " شروع می‌شود؛ سورس: " + out.length + " نویسه، مرجع: " + ref.length + " نویسه.");
  if (!write) console.error("هیچ فایلی تغییر نکرد. ابتدا src/ را با نسخه‌ی فعال همگام کنید.");
  process.exit(1);
}

if (!fs.existsSync(target)) { console.error("فایل فعال public/index.html پیدا نشد؛ ساخت خودکار متوقف شد."); process.exit(1); }
const current = fs.readFileSync(target, "utf8");
const currentBytes = Buffer.byteLength(current, "utf8");
if (!force && bytes < currentBytes) {
  console.error("BLOCKED: خروجی ساخت از نسخه‌ی فعال کوچک‌تر است.");
  console.error("سورس: " + bytes + " بایت؛ نسخه‌ی فعال: " + currentBytes + " بایت.");
  console.error("احتمال حذف قابلیت‌ها وجود دارد. src/ را بازیابی کنید؛ برای override خطرناک فقط --write --force وجود دارد.");
  process.exit(1);
}
if (!force && current !== out) {
  console.error("BLOCKED: اختلاف سورس و نسخه‌ی فعال؛ برای جلوگیری از بازنویسی ناخواسته، فایل تغییر نکرد.");
  console.error("ابتدا اختلاف را بررسی و سورس را کامل همگام کنید. برای override خطرناک فقط --write --force وجود دارد.");
  process.exit(1);
}
fs.writeFileSync(target, out);
console.log("public/index.html ساخته شد: " + bytes + " بایت از " + parts.length + " بخش");
