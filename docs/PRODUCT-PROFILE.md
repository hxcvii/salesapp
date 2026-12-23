# Tony8 — شناسنامه محصول (Product Profile)

**نسخه سند:** 1.1  
**تاریخ مبنا:** ۱۶ دسامبر ۲۰۲۶  
**مبنای فنی بررسی:** مخزن `hxcvii/salesapp`، شاخه `main`، commit `87506921215c8cbf47cf2203b139f96ec7986472`، نسخه مرجع برنامه v103؛ بازبینی تکمیلی ۱۶ دسامبر ۲۰۲۶  
**وضعیت سند:** نسخه اولیه مستند بر پایه کد و مستندات مخزن؛ ادعاهای عملیاتی نیازمند آزمون زنده جداگانه‌اند.

---

## ۱. معرفی کوتاه

Tony8 یک اپلیکیشن وب پیش‌رونده (PWA) برای ثبت و مدیریت عملیات فروشگاه است. محصول با تمرکز اولیه بر فروشگاه‌های پوشاک شکل گرفته و ساختار آن برای گسترش به سایر کسب‌وکارهای فروش‌محور در نظر گرفته شده است.

ارزش پیشنهادی محصول، پیوند دادن کار روزمره فروشنده با دید مدیریتی سازمان است: ثبت فروش و پیگیری فعالیت‌ها برای فروشنده، و مشاهده و مدیریت اطلاعات مجاز سازمان برای مدیران.

**وضعیت مهم:** نسخه v103 در مخزن GitHub و کنترل تطبیق سورس/خروجی بررسی شده است. در commit مرجع این سند، بررسی Cloudflare Pages برای پروژه `tony8-demo` و ساخت Worker پروژه `salesapp` هر دو موفق ثبت شده‌اند؛ این وضعیت، موفقیت build را ثابت می‌کند نه صحت عملکرد کامل اپ، نصب روی دستگاه، یا دامنه عمومی نهایی. تطبیق نسخهٔ سرویس زنده و آزمون دستگاه واقعی همچنان gate جداگانه است.

## ۲. مخاطبان و نقش‌ها

| مخاطب | نیاز اصلی | ارزش مورد انتظار |
|---|---|---|
| فروشنده | ثبت سریع فروش و پیگیری عملکرد شخصی | کاهش ثبت دستی و دسترسی سریع به سوابق خود |
| مدیر فروشگاه / مدیر سازمان | نظارت بر فروش و عملیات مجاز | دید مدیریتی و هماهنگی کارکنان |
| حسابدار | مشاهده داده‌های مالی و گزارش‌های مرتبط | پیوند اطلاعات فروش با فرآیند حسابداری |
| مالک سازمان | دید کلان نسبت به سلامت و وضعیت سازمان | مرور وضعیت کلی و قابلیت‌های مدیریتی |

مجوزهای هر نقش باید در سرور و دیتابیس enforce شوند؛ پنهان‌کردن دکمه در رابط کاربری به‌تنهایی کنترل دسترسی محسوب نمی‌شود.

## ۳. ساختار محصول

- محیط فروشنده و فضای سازمانی از نظر تجربه و سطح دسترسی تفکیک می‌شوند.
- قابلیت‌های سازمانی بر اساس عضویت، وضعیت تأیید و مجوزهای سازمان/شعبه محدود می‌شوند.
- رابط کاربری فارسی و راست‌به‌چپ است.
- برنامه به‌صورت PWA ارائه می‌شود و برای نصب روی موبایل طراحی شده است.
- ثبت فروش سریع و ثبت با اقلام جزئی در معماری محصول پشتیبانی می‌شود؛ فروش سریع می‌تواند بدون ردیف قلم ثبت شود.

## ۴. قابلیت‌ها بر اساس شواهد موجود

### ۴.۱ قابلیت‌های موجود در کد نسخه مرجع v103

این موارد در سورس/مستندات نسخه مرجع دیده شده‌اند؛ وجود کد معادل آزمون کامل روی محیط زنده نیست.

| قابلیت | شواهد موجود | وضعیت معرفی |
|---|---|---|
| ورود و ثبت‌نام و فضای اپ | پوسته و runtime اصلی | موجود در کد؛ نیازمند آزمون زنده |
| ثبت فروش و فهرست فروش‌ها | ماژول runtime و صفحات فروش | موجود در کد؛ آزمون چرخه کامل لازم |
| ثبت سریع و پرتکرارها | مستندات و ماژول runtime | موجود در کد |
| نمایش نقش‌محور خانه | ماژول خانه نقش‌محور | موجود در کد |
| هدف روزانه فروشنده | HANDOFF نسخه‌های قبلی | موجود در کد؛ وضعیت سرور/سازمان باید تطبیق شود |
| مشتریان ثابت و پیگیری | ماژول قابلیت‌های پایه | موجود در کد |
| تقویم شمسی و قالب‌بندی مبلغ | runtime اصلی | موجود در کد |
| اعلان‌ها و به‌روزرسانی PWA | ماژول افزونه‌ها و Service Worker | بخشی از قابلیت‌ها به پیکربندی سرور/دستگاه وابسته است |
| کارها و وظایف | ماژول v91 | موجود در کد؛ تست مجوزها لازم |
| جست‌وجوی سراسری | ماژول v90 | موجود در کد |
| دستیار فروش قاعده‌محور | ماژول v92 | موجود در کد؛ مدل هوش مصنوعی نیست |
| اتصال/پل حسابداری | ماژول v87 و v89 | موجود در کد؛ اتصال واقعی به سامانه حسابداری باید جداگانه تأیید شود |
| پنل مالک و داشبورد | ماژول‌های v98، v100 و v103 | موجود در کد؛ دسترسی و داده زنده باید آزمون شود |
| قابلیت نصب PWA | ماژول v28 و فایل‌های PWA | CI دارایی‌ها را بررسی می‌کند؛ نصب دستگاه واقعی هنوز لازم است |

### ۴.۲ قابلیت‌های در حال تکمیل یا نیازمند اعتبارسنجی

| موضوع | وضعیت واقعی شناخته‌شده | محدودیت |
|---|---|---|
| مرجوعی و تعویض | نسخه سخت‌سازی‌شده روی Staging اجرا شده | Production هنوز همان سخت‌سازی را دریافت نکرده و آزمون واقعی چندنقشی Staging انجام نشده |
| ابطال فروش سازمانی | مسیر RPC اختصاصی وجود دارد | Production هنوز policy قدیمی UPDATE مستقیم را دارد؛ حذف آن روی Staging تأیید شده |
| تقاضای کالای ناموجود | سند MVP در PR20 تعریف شده | هنوز قابلیت اجرایی تأییدشده نیست |
| انبار و گردش موجودی | در نقشه محصول قرار دارد | دامنه و پوشش اجرایی باید از کد و دیتابیس تأیید شود |
| اعلان Push | کد و زیرساخت‌هایی وجود دارد | تست دستگاه واقعی و تأیید تنظیمات کلیدها/Worker لازم است |
| انتشار Cloudflare | بررسی Pages پروژه `tony8-demo` و Worker پروژه `salesapp` روی commit مرجع موفق بوده است | build موفق است؛ URL عمومی نهایی، دامنه متصل، رفتار runtime و تطبیق نسخه زنده هنوز جداگانه باید تأیید شود |

### ۴.۳ قابلیت‌های برنامه‌ریزی‌شده

- تکمیل گردش تقاضای کالای ناموجود و گزارش تقاضاها
- تکمیل داشبوردهای مدیریتی و گزارش‌های سازمانی
- تکمیل مدیریت کارکنان، دعوت و شعبه‌ها
- تکمیل عملیات انبار و گردش موجودی
- تحلیل عملکرد، کمیسیون و شاخص‌های کلیدی
- بهبود تجربه موبایل، دسترس‌پذیری و فرآیند نصب
- بسته کامل معرفی، آموزش و فروش سازمانی

## ۵. معماری و فناوری (بر اساس مخزن)

- رابط کاربری: HTML، CSS و JavaScript ماژولار
- نسخه فعال در مخزن: `public/index.html`
- baseline بازیابی‌شده: `src/active-v103.html`
- ساختار سورس فعال: ۲۶ ماژول مرتب‌شده در `src/modules/` و ترتیب کنترل‌شده در `src/manifest.json`
- سازنده: `build.js` با کنترل fail-closed
- Backend و پایگاه داده: Supabase (PostgreSQL، Auth، RPC و RLS)
- PWA: manifest، Service Worker، version.json و دارایی‌های آفلاین
- کنترل کیفیت: GitHub Actions برای تطبیق سورس و خروجی فعال و کنترل دارایی‌های انتشار

**قانون نگهداری:** فایل‌های تاریخی `src/html`، `src/css` و `src/js` بدون تطبیق با baseline و manifest نباید وارد build شوند. فایل فعال Production را نباید مستقیماً و بدون فرآیند PR و تست تغییر داد.

## ۶. امنیت و حریم داده

اصول طراحی موردنیاز:
- جداسازی داده‌های شخصی و سازمانی
- کنترل دسترسی مبتنی بر عضویت، نقش و محدوده سازمان/شعبه
- RLS برای داده‌های در معرض Data API
- RPCهای محدود و اعتبارسنجی سمت سرور برای عملیات حساس
- عدم اتکا به مخفی‌سازی UI به‌عنوان کنترل امنیت
- عدم استفاده از اطلاعات واقعی مشتریان در دمو و مواد بازاریابی

**ریسک بازِ تأییدشده در Production در تاریخ مبنا:** جدول `public.sales` هنوز policy با نام `sales_void_org_own_recent` برای UPDATE دارد که در شرط نهایی فقط void شدن را بررسی می‌کند، درحالی‌که مجوز UPDATE در سطح جدول است. این موضوع می‌تواند امکان تغییر ستون‌های دیگر فروش را نیز ایجاد کند. روی Staging این policy حذف شده، اما Production هنوز اصلاح نشده است. تا رفع و آزمون این مورد، ادعای «آماده انتشار سازمانی» صحیح نیست.

همچنین توابع Production مربوط به درخواست مرجوعی و تعویض هنوز ورودی‌های نامعتبر را در برخی مسیرها با `continue` نادیده می‌گیرند و review_return ابتدا ردیف مرجوعی را قفل می‌کند، نه فروش مادر را. سخت‌سازی این منطق روی Staging انجام شده و انتقال امن آن به Production و آزمون هم‌زمانی هنوز باقی است.

## ۷. معیارهای آمادگی برای عرضه

Tony8 زمانی آماده معرفی عملیاتی به مشتری واقعی است که:
1. سیاست UPDATE مستقیم فروش سازمانی در Production اصلاح و با نقش‌های واقعی آزمون شود.
2. مرجوعی/تعویض، سقف بازپرداخت و جلوگیری از بازپرداخت تکراری در آزمون‌های یکپارچگی تأیید شوند.
3. سناریوهای فروشنده، مدیر، حسابدار و مالک با کاربران آزمایشی مجاز آزمون شوند.
4. نسخه منتشرشده روی دامنه واقعی با نسخه و دارایی‌های PWA تطبیق داده شود.
5. سناریوی دموی ساختگی از Production و داده واقعی جدا باشد.
6. محدودیت‌ها و قابلیت‌های آزمایشی در کاتالوگ و ویدیو صریحاً برچسب بخورند.

## ۸. پیام محصول

**پیام پیشنهادی:** «فروش روزانه را ساده‌تر ثبت کن؛ عملیات فروشگاه را شفاف‌تر مدیریت کن.»

این پیام توصیفی است و ادعای عملکرد اثبات‌نشده یا تضمین مالی ندارد.

## ۹. وضعیت این سند

این شناسنامه نسخه اولیه است و باید پس از:
- آزمون زنده نقش‌ها،
- بررسی تنظیمات انتشار Cloudflare،
- تکمیل قابلیت تقاضای ناموجود،
- و تأیید نهایی امنیت Production

به نسخه 1.1 ارتقا یابد.


## ۱۰. زبان بصری نسخه فعال v103

مرجع ظاهری محصول، فایل فعال `public/index.html` است؛ نه طرح مفهومی مشکی/طلایی قبلی. سیستم بصری فعلی شامل پوسته موبایل‌محور با حداکثر عرض ۴۴۰ پیکسل، پس‌زمینه گرادیانی آبی یخی، فونت IRANSansX، سطوح شیشه‌ای نیمه‌شفاف، کارت اصلی آبی، کاشی‌های برجسته و ناوبری شناور با اقدام سریع قرمز است. تم روشن و تاریک پشتیبانی می‌شود. توکن‌ها و قواعد برداشت در `docs/DEMO-VISUAL-FIDELITY.md` ثبت شده‌اند.

**قاعده رسانه‌ای:** هیچ تصویر معرفی محصول نباید از پالت مشکی/طلایی یا چیدمان داشبورد عمومی استفاده کند؛ تصاویر محصول باید از رابط واقعی v103 برداشت شوند یا صریحاً «طرح مفهومی» برچسب بخورند.


## ۱۱. بازبینی تکمیلی وضعیت انتشار — ۱۶ دسامبر ۲۰۲۶

- Worker عمومی `salesapp.ihosseinamiri75.workers.dev` با HTTP 200 پاسخ داد؛ HTML سرویس عنوان Tony8 و `APP_VER = 103` را نشان می‌دهد.
- هدرهای مشاهده‌شده شامل HSTS، CSP محدود، `X-Content-Type-Options: nosniff`، Referrer-Policy و Permissions-Policy هستند. این مشاهده، آزمون امنیتی کامل یا اثبات تطبیق byte-for-byte با فایل مخزن نیست.
- دامنه عمومی پروژه Pages یعنی `https://tony8-demo.pages.dev` با HTTP 200 پاسخ داد و عنوان صفحه `TONY8 | نسخه نمایشی` بود.
- URL پیش‌نمایش قدیمی `9fdec383.tony8-demo.pages.dev` در آزمون مستقیم 404 داد و نباید منتشر شود.
- `main` همچنان بدون branch protection است؛ Issue27 باز است.
- PR28 در head `ea9db3b` candidate تکمیلی برای محدودیت تجمعی بازپرداخت، ویرایش ردیف مرجوعی و فعال‌سازی مجدد مرجوعی ردشده دارد؛ هر چهار check شامل PostgreSQL، verify، build-safety و Cloudflare Pages پاس شده‌اند. تست نقش واقعی و هم‌زمانی میزبانی‌شده انجام نشده است.
- commit `8750692` فقط فایل Candidate مربوط به ترتیب قفل `review_return` را به‌صورت مستقیم روی main ثبت کرده است؛ این فایل هیچ runtime یا دیتابیس زنده‌ای را تغییر نمی‌دهد. این یک انحراف از فرایند PR است و تغییرات بعدی باید فقط از PR عبور کنند.
- PR22 همچنان Draft است؛ policy پرخطر UPDATE در Production حذف نشده است.
- نتیجه محصول: Tony8 برای دموی هدایت‌شده با مرزبندی صریح قابلیت‌ها قابل ارائه است؛ برای ادعای استقرار سازمانی Production-ready هنوز No-Go است.


---

## ۱۲. الحاقیه وضعیت جاری — ۱۶ دسامبر ۲۰۲۶

این بخش جایگزین برداشت‌های قدیمی‌تر از وضعیت PRها و انتشار در بندهای پیشین است.

- شاخه `main` در commit `d69c5db514d80a11c53d5f5f5194eab47349fcf6` قرار دارد.
- PR22 با عنوان اصلاح policy فروش سازمانی هنوز Draft است. هر سه GitHub Actions در head فعلی موفق‌اند، اما Cloudflare Pages preview برای همان head شکست خورده است. علت شکست از لاگ قابل دسترس تأیید نشده است.
- PR32 با عنوان محدودسازی تجمعی مرجوعی/بازپرداخت Draft است و تست PostgreSQL، build safety و source parity را گذرانده است.
- PR33 با عنوان ترتیب قفل فروش مادر و سخت‌سازی review مرجوعی Draft است؛ هر سه GitHub Actions آن موفق‌اند و Cloudflare Pages preview نیز برای head فعلی موفق گزارش شده است.
- PR32 و PR33 هنوز candidate-only هستند؛ هیچ‌کدام Merge یا روی Staging/Production اعمال نشده‌اند.
- تست‌های واقعی نقش‌های میزبانی‌شده Supabase، تست فشار روی همان قلم کالا و اعتبارسنجی کامل روی Staging همچنان باقی‌اند.
- بازبینی read-only ثبت‌شده، در شش کلاس ناهنجاری مرجوعی/بازپرداخت در هر دو محیط Production و Staging مقدار صفر گزارش کرده است؛ این snapshot باید بلافاصله پیش از هر rollout تکرار شود.
- GitHub API همچنان `main.protected=false` گزارش می‌کند؛ Issue #27 باز است و تنظیمات Branch Protection هنوز دستی است.
- تصمیم انتشار: دموی هدایت‌شده با داده ساختگی GO؛ عرضه سازمانی Production NO-GO.

برای برنامه اجرایی و معیارهای پذیرش به `docs/EXECUTION-PLAN-2026-12-16.md` مراجعه شود.


## ۱۳. وضعیت امنیتی تکمیلی — بازبینی مستقیم ۱۶ دسامبر ۲۰۲۶

بازبینی فقط‌خواندنی مستقیم Production و Staging انجام شد. هر دو پروژه `ACTIVE_HEALTHY` هستند.

- در Production، policy سازمانی `sales_void_org_own_recent` هنوز روی `public.sales` وجود دارد و یک مانع قطعی انتشار سازمانی است.
- در Staging، این policy حذف شده و فقط policy ویرایش مالک فضای شخصی باقی مانده است؛ grant سطح جدول به‌تنهایی به معنی مجاز بودن تغییر ردیف سازمانی نیست، چون RLS اعمال می‌شود.
- RPCهای Production برای درخواست مرجوعی و تعویض هنوز ردیف‌های نامعتبر را می‌توانند با `continue` رد کنند و بقیه درخواست را بپذیرند؛ نسخه Staging اعتبارسنجی اتمیک دارد.
- Supabase Advisor در هر دو محیط ۱۶۴ تابع SECURITY DEFINER قابل فراخوانی توسط authenticated و ۴ تابع قابل فراخوانی توسط anon گزارش کرده است. این تعداد به‌تنهایی اثبات آسیب‌پذیری نیست؛ کنترل دسترسی داخل هر تابع باید بررسی شود.
- در اسکن catalog، هر ۱۸۱ تابع SECURITY DEFINER در public دارای function-level search_path بودند. چهار endpoint ناشناس برای bridge ingest، درخواست حراست با دعوت‌نامه، پیش‌نمایش دعوت و ثبت خطای کلاینت به‌صورت ایستا بازبینی شدند؛ ارزیابی نفوذ یا تست سوءاستفاده انجام نشده است.
- یافته‌های تکمیلی Advisor: ۹ هشدار performance برای RLS initplan، دو جفت ایندکس تکراری، ۶ policy چندگانه permissive در Production و ۵ مورد در Staging، یک هشدار extension `pg_net` در public و غیرفعال بودن leaked-password protection. ۴۶ مورد RLS-enabled/no-policy از نوع INFO هستند و نباید با افزودن policy عمومی به‌صورت کورکورانه رفع شوند.
- هیچ Migration، DDL، DML، Auth user یا داده آزمایشی در این بازبینی ایجاد نشد.

سند شواهد: `docs/SECURITY-ADVISOR-AUDIT-2026-12-16.md`.

**تصمیم:** دموی هدایت‌شده GO؛ عرضه سازمانی Production همچنان NO-GO تا رفع policy فروش، سخت‌سازی مرجوعی و اعتبارسنجی نقش‌ها/توابع حساس.


## ۱۴. بسته معرفی قابل ویرایش

پاورپوینت معرفی ۸ اسلایدی نسخه Draft با موفقیت به Canva وارد شده و به‌صورت یک Presentation قابل ویرایش با ۸ صفحه 1920×1080 در دسترس است:

- [ویرایش در Canva](https://www.canva.com/d/ZB-OZjucEE0dVa-)
- [مشاهده نسخه Canva](https://www.canva.com/d/jEg48fmXaMdHrBL)

این نسخه همچنان Draft است؛ جایگاه تصاویر واقعی خالی است و یک ارجاع قدیمی به Product Profile v1.0 باید پیش از ارائه نهایی اصلاح شود. ویدیوی معرفی هنوز تولید نشده است.


## Correction after trigger-level catalog inspection — 16 Dec 2026, 11:28 (+03:30)

The trigger definitions were queried directly after the initial function/RPC review. This narrows the Staging claim above:

- Production and Staging both have `trg_check_return_quantity BEFORE INSERT` only on `public.sale_return_items`.
- Both environments have `trg_check_return_amount BEFORE INSERT OR UPDATE`, which checks only that `refund_total_minor = round(quantity * unit_refund_minor)`.
- Neither environment has `trg_check_return_status_reservation` on `public.sale_returns`.
- Both environments' `app_private.check_return_quantity()` are the older function. For quick-sale aggregate rows it locks the parent sale and checks sale-wide refund total. For detailed rows it locks the sale item and checks cumulative returned quantity, but does not enforce the detailed line refund ceiling or serialize all sale-level return writes.
- Staging's `app_private._validate_return_payload` is an additional RPC-level validator that rejects malformed payload arrays and invalid item references before `request_return` / `exchange_sale` inserts. It does not replace the missing UPDATE trigger, status-reactivation trigger, full cumulative line refund guard or parent-first review lock.
- Production and Staging `review_return` both remain row-first. PR33 candidate is still required.

Therefore, Staging has stronger payload validation than Production, but it does **not** yet contain the complete PR32/PR33 trigger and locking hardening. The earlier wording implying stronger Staging return lifecycle triggers is superseded by this correction. No migration or data write was performed.

## Candidate-line update — 16 Dec 2026

- PR32 and PR33 now include an INSERT-time exactly-one-aggregate-row guard for quick-sale returns, including manager-created already-approved headers that bypass status-transition triggers. Regression test added. Latest heads have all four checks green: PostgreSQL, build-safety, source-parity and Cloudflare Pages.
- PR36 adds a separate Production-only candidate to port the Staging atomic payload validator into Production `request_return` and `exchange_sale`, preserving existing RPC signatures, SECURITY DEFINER mode, search_path and authenticated-only grants. It is based on read-only Production function definitions and their recorded MD5 fingerprints. Latest head has Cloudflare Pages, build-safety and source-parity green; PostgreSQL integration test is still running at this snapshot.
- PR22 remains Draft with PostgreSQL, build-safety and source-parity green; Cloudflare Pages remains failed.
- None of PR22/32/33/36 has been merged or applied to either database.


## Final read-only anomaly preflight — 16 Dec 2026, 11:35 (+03:30)

The six return/refund anomaly queries were rerun against both Production and Staging. All six counts were zero in each environment:
1. Active refund total above sale amount.
2. Active returned quantity above sold quantity.
3. Active line refund above line total.
4. Invalid active return-item values/formula.
5. Active return headers with no item rows.
6. Active detailed returns containing an aggregate null-item row.

This is a point-in-time data-integrity snapshot only. It does not resolve the direct UPDATE policy, missing INSERT/UPDATE/status triggers, or RPC partial-payload acceptance. Re-run immediately before any rollout.
