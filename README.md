# اپ فروش — ساختار پروژه

```
public/   فقط همین پوشه منتشر می‌شود (netlify.toml)
src/      بخش‌های index.html (html / css / js) + manifest.json ترتیب ساخت
sql/      فایل‌های SQL دیتابیس (منتشر نمی‌شوند)
docs/     یادداشت‌ها و HANDOFF (منتشر نمی‌شوند)
build.js  ساخت public/index.html از src
```

`public/index.html` دستی ویرایش نمی‌شود؛ از بخش‌های `src/` ساخته می‌شود.

```
node build.js                          # ساخت public/index.html
node build.js --check public/index.html  # مقایسه‌ی بایت‌به‌بایت با فایل موجود
```

- `src/manifest.json` ترتیب چسباندن بخش‌ها را تعیین می‌کند. ترتیب مهم است: اسکریپت‌های بعد از `core-auth-sales` به globalهای `$`, `sb`, `USER`, `DATA`, `MY_ORGS` وابسته‌اند.
- هر بخش `open` و `close` دارد (مثل `<script>` و `</script>`)؛ فقط اولین و آخرین تکه‌ی یک بلوک آن‌ها را دارند.
- برای افزودن قابلیت تازه: یک فایل جدید در `src/js` یا `src/css` بساز و یک ردیف به `manifest.json` اضافه کن، بعد `node build.js` و کامیت `public/index.html`.
- فایل‌های کنار `index.html` (فونت‌ها، `sw.js`, `_headers`, `supabase.min.js`, `push-sw.js`، آیکون‌ها) داخل `public/` هستند.

## ابزارها
```
python3 -I tools/gen-dark.py   # ساخت src/css/71-v59-dark.css از روی همه‌ی CSSها (بعد از تغییر CSS)
node build.js                  # ساخت public/index.html
```

## انتشار
- **Cloudflare Pages:** Build command را خالی بگذار، Build output directory = `public`.
- **Netlify:** `netlify.toml` همین را تنظیم کرده است.
- `public/index.html` از قبل ساخته و کامیت شده؛ بعد از هر تغییر در `src/` حتماً `node build.js` را اجرا کن و `public/index.html` را هم کامیت کن.
- فایل `_headers` (CSP و کش) در هر دو سرویس کار می‌کند.
- بعد از جابه‌جایی به دامنه‌ی جدید، آدرس تازه را در Supabase ← Authentication ← URL Configuration (Site URL و Redirect URLs) اضافه کن. 
.
