# Tony8 v103 — Live Supabase Backend Security Review

Date: 2026-12-10
Project ref: `hdblioqfcudgkgdfwnlh`
Git branch reviewed: `chore/sync-v103-source`

## Scope

Read-only inspection of the live Supabase project:
- project status and PostgreSQL version;
- active Edge Function inventory and deployed source;
- Supabase security issues/advisors;
- current migration history and public table metadata.

Only read-only catalog SELECT queries were executed for verification. No DDL/DML was run and no database rows were changed. No Edge Function was deployed, disabled, or edited. No production settings were changed.

## Project and active function inventory

Project status: `ACTIVE_HEALTHY`; PostgreSQL 17.11; region `eu-west-1`.

Nine active Edge Functions were found:

| Function | Version | verify_jwt |
|---|---:|---|
| send-push | 1 | false |
| staff-login | 1 | false |
| guard-login | 1 | false |
| nh-push-api-v2 | 1 | true |
| nh-push-send | 2 | false |
| guard-admin | 1 | false |
| staff-admin | 1 | false |
| owner-assistant | 1 | false |
| nh-push-api | 2 | false |

The deployed sources are retrievable from Supabase even though they are absent from the GitHub source archive. This closes the earlier source-availability gap for static inspection, but not the need to export/version them in Git.

## High-priority finding

### L-01 — Legacy `nh-push-api` remains ACTIVE and exposes service-role operations without caller authentication

Severity: Critical — immediate containment decision required.

Observed deployed source:
- creates a Supabase client using `SUPABASE_SERVICE_ROLE_KEY`;
- does not inspect an Authorization bearer token or call `auth.getUser`;
- does not validate an owner or organization identity;
- allows an unauthenticated caller to submit an endpoint and subscription keys;
- performs `nh_subs.upsert(...)` keyed by endpoint;
- allows `unsubscribe` to delete a row by endpoint alone;
- allows `test` to retrieve a stored subscription and send a push notification;
- uses a process-local 20-second map for test throttling, which is not a durable global rate limit.

Because the function is active with `verify_jwt=false`, its handler has no effective authentication boundary. CORS is not an access-control mechanism. The use of service_role bypasses normal row-level access controls.

Potential impact: unauthorized creation/overwriting/deletion of notification subscriptions and triggering test notifications. This function is not proven to expose arbitrary organization business tables, but its privileged access to the `nh_*` notification data is not safely scoped.

### L-02 — Safer `nh-push-api-v2` exists alongside the unsafe legacy endpoint

Severity: High.

The deployed v2 implementation:
- validates the bearer token with `admin.auth.getUser(token)`;
- applies a database-backed per-user action rate limit;
- scopes unsubscribe and test lookups/deletes by both endpoint and `owner_user_id`;
- calls `nh_push_subscribe` with the authenticated user's ID and rejects an endpoint already owned by another user.

This is a materially stronger implementation. However, the legacy function remains active. The frontend's actual endpoint selection must be confirmed before disabling the old endpoint. Do not assume v2 is already the only caller.

## Other Edge Function observations

- `guard-admin` authenticates the bearer token using `auth.getUser`, then requires an approved `organization_admin` membership for the requested organization before calling privileged guard RPCs.
- `staff-admin` also validates the bearer token and checks approved `organization_admin` membership scoped to the requested organization before creating staff.
- `staff-login` and `guard-login` are intentionally unauthenticated login endpoints. They call the corresponding server-side login RPC and only return a magic-link token hash after successful code verification. Their `x-forwarded-for` IP input should be checked against the actual Supabase gateway/proxy behavior before relying on IP-based throttling.
- `send-push` uses service_role but requires an `x-push-secret` matching server-side push configuration before sending to supplied user IDs. Confirm the secret is high-entropy, rotated, and never exposed to browser code.
- `nh-push-send` uses service_role and requires `x-nh-secret` to match the server-side cron secret. Keep this secret out of clients and logs.
- `owner-assistant` requires a bearer token and calls `owner_assistant_context` under that user's JWT before sending the returned context to Anthropic. Confirm the RPC's owner authorization and the privacy disclosure for external AI processing.

These are static source observations, not live exploit tests.

## Live Supabase security findings

The current security issue scan returned:

- 4 SECURITY DEFINER functions executable by `anon`: `acc_ingest`, `guard_request_submit`, `invite_peek`, and `log_client_error`.
- 166 SECURITY DEFINER functions executable by `authenticated`. This count is not proof that all are vulnerable; each function body must enforce role and organization authorization.
- Leaked-password protection is disabled.
- `pg_net` is installed in the `public` schema.
- `app_private.drv_day_start` has a mutable search_path.
- 44 tables have RLS enabled but no policies. Some may intentionally be service-role/private tables; verify grants and schema exposure before changing them.

The issue scan showed warnings, not a confirmed exploit for every listed SECURITY DEFINER function.

## Migration history

The live migration history includes the v84 isolation migration and later fixes, plus two push API migrations:
- `20261207180835 secure_nh_push_api_v2_ownership_rate_limit`
- `20261207180840 secure_nh_push_api_v2_atomic_subscription_owner`

This confirms the newer API's hardening migrations are recorded as applied. It does not justify replaying them.

## Required next actions — do not auto-execute

1. **Contain the legacy endpoint safely:** first confirm which frontend versions call `nh-push-api` versus `nh-push-api-v2`. If all supported clients use v2, disable or remove the old function after a controlled compatibility check. If older clients still use it, migrate them first. Do not disable it blindly.
2. Export all nine deployed function sources and store them in a dedicated, reviewed GitHub branch with deployment hashes and version metadata. Do not commit secrets.
3. Review the four anon-executable SECURITY DEFINER functions and all 166 authenticated-executable functions in batches, prioritizing any function accepting organization/user IDs or mutating records.
4. Verify `owner_assistant_context`, `app_private.gate_device`, RLS policies, and table grants against two synthetic organizations.
5. Enable leaked-password protection after confirming the expected sign-in flows and user impact.
6. Review pg_net schema placement and pin `app_private.drv_day_start` search_path in a separate reviewed migration.

## Decision

- Live Edge Function source retrieval: successful for all nine active functions.
- One serious legacy notification API exposure: confirmed from deployed source.
- Tenant isolation: not certified.
- Production / real customer-data sales: not approved by this review.
- No live changes were made.


## تکمیل بررسی مسیر فراخوانی Push — ۱۰ دسامبر ۲۰۲۶

### نتیجه‌ی تطبیق با Frontend فعال

فایل‌های زیر در شاخه‌ی بررسی‌شده خوانده شدند:
- `public/index.html` نسخه‌ی v103
- `src/js/42-v37-landing-notifications.js`
- `src/js/50-v51-notification-settings.js`
- `public/push-sw.js`

در کد Frontend و خروجی عمومی v103 هیچ URL یا فراخوانی مستقیمی به `nh-push-api` یا `nh-push-api-v2` دیده نشد. مسیر ثبت و حذف اشتراک مرورگر در کد فعلی از RPCهای `save_push_subscription` و `delete_push_subscription` استفاده می‌کند. اعلان آزمایشی نیز RPC `notif_test` را صدا می‌زند.

### تأیید مسیر اعلان آزمایشی در دیتابیس زنده

تعریف واقعی RPCها در دیتابیس خوانده شد:
- `save_push_subscription` فقط برای کاربر احراز هویت‌شده اجرا می‌شود و در جدول `push_subscriptions` ثبت می‌کند.
- `delete_push_subscription` حذف را به `auth.uid()` همان کاربر محدود می‌کند.
- `notif_test` کاربر را احراز هویت می‌کند و URL و secret را از Vault می‌خواند؛ درخواست را با هدر محرمانه‌ی `x-push-secret` ارسال می‌کند.
- بررسی بولی Vault (بدون نمایش یا افشای مقدار secret یا URL) نشان داد `push_url` به `send-push` اشاره می‌کند و به `nh-push-api` اشاره نمی‌کند.
- تابع `nh_push_subscribe` برای جدول جداگانه‌ی `nh_subs` موجود است و از تصاحب اشتراک متعلق به کاربر دیگر جلوگیری می‌کند.

### تصمیم عملیاتی

1. در نسخه‌ی v103 بررسی‌شده، وابستگی مستقیم Frontend به API قدیمی پیدا نشد.
2. با این حال، خاموش‌کردن `nh-push-api` هنوز انجام نمی‌شود؛ ممکن است مصرف‌کننده‌ی قدیمی یا خارجی خارج از مخزن وجود داشته باشد. پیش از حذف باید لاگ‌های فراخوانی و هر مصرف‌کننده‌ی خارج از مخزن بررسی شوند.
3. `nh-push-api-v2` فعلاً حفظ شود؛ پیاده‌سازی آن کنترل JWT و مالکیت اشتراک را اعمال می‌کند.
4. یک نکته‌ی جداگانه برای بازبینی باقی است: در `save_push_subscription`، مسیر `ON CONFLICT(endpoint)` مقدار `user_id` را به کاربر جاری تغییر می‌دهد. حذف به مالک محدود است، اما منطق برخورد endpoint در ثبت باید با سیاست مالکیت اشتراک هماهنگ و در تست چندکاربره بررسی شود.
5. هیچ تابع Edge، دیتابیس، مهاجرت، سایت فعال یا تنظیم Deploy در این مرحله تغییر نکرد.

**وضعیت:** بررسی مسیر Frontend انجام شد؛ خاموش‌سازی API قدیمی به دلیل نبود شواهد کامل از مصرف‌کننده‌های خارج از مخزن، عمداً متوقف مانده است.


### بررسی لاگ فراخوانی توابع — ۲۴ ساعت اخیر

لاگ‌های زنده‌ی Edge Function در بازه‌ی ۲۴ ساعت اخیر، با تطبیق انتهای URL ثبت‌شده، شمارش شدند:
- `nh-push-api`: صفر درخواست ثبت‌شده
- `nh-push-api-v2`: صفر درخواست ثبت‌شده
- `nh-push-send`: ۱۶۵ درخواست ثبت‌شده
- `send-push`: ۱ درخواست ثبت‌شده

این نتیجه نشان می‌دهد مسیر ارسال فعال در این بازه عمدتاً `nh-push-send` بوده است. صفر بودن لاگ دو API دیگر فقط به همین بازه‌ی ۲۴ ساعته مربوط است و ثابت نمی‌کند هیچ برنامه یا مصرف‌کننده‌ی قدیمی در بازه‌های طولانی‌تر یا خارج از لاگ‌های نگهداری‌شده وجود ندارد. بنابراین حذف یا غیرفعال‌سازی آن‌ها هنوز توصیه نمی‌شود.


## بررسی مالکیت RPC اشتراک اعلان — ۱۰ دسامبر ۲۰۲۶

### وضعیت فعلی دسترسی‌ها

- هر دو جدول `push_subscriptions` و `nh_subs` دارای RLS هستند و هیچ Policy مستقیمی برای آن‌ها تعریف نشده است.
- در `information_schema.role_table_grants`، دسترسی مستقیم جدول‌ها فقط برای `postgres` و `service_role` دیده شد؛ برای `anon` و `authenticated` دسترسی مستقیم ثبت نشده است.
- اجرای `save_push_subscription` و `delete_push_subscription` برای `authenticated` مجاز است؛ اجرای هر دو برای `anon` رد می‌شود.
- هر دو RPC از نوع SECURITY DEFINER هستند و داخل تابع هویت را با `auth.uid()` بررسی می‌کنند.

### ایراد تأییدشده

تابع زنده‌ی `save_push_subscription` در برخورد با endpoint تکراری، بدون شرط مالکیت، `user_id` را به کاربر فراخواننده تغییر می‌دهد. این رفتار با کنترل مالکیت در `delete_push_subscription` هم‌سطح نیست و باید اصلاح شود.

### اصلاح آماده‌شده، اما اجرا نشده

فایل پیشنهادی:
`docs/patches/2026-12-10-protect-push-subscription-owner.sql`

اصلاح پیشنهادی:
- درج جدید با هویت `auth.uid()` انجام می‌شود.
- به‌روزرسانی endpoint موجود فقط وقتی مجاز است که مالک فعلی همان کاربر باشد.
- برخورد با endpoint متعلق به حساب دیگر به خطا تبدیل می‌شود، نه انتقال مالکیت.
- اعتبارسنجی طول endpoint و خالی نبودن کلیدهای اشتراک اضافه شده است.
- اجرای RPC برای `anon` و `PUBLIC` لغو و برای `authenticated` و `service_role` مجاز می‌ماند.

**وضعیت:** کد SQL فقط در شاخه‌ی کاری ثبت شده است. روی دیتابیس زنده اجرا نشده و تا زمان تست دوکاربره در staging، تأیید production نمی‌شود.


## آماده‌سازی آزمون Staging — ۱۱ دسامبر ۲۰۲۶

### بررسی محیط‌های موجود
- فهرست پروژه‌های متصل Supabase بررسی شد.
- پروژه‌ی اصلی Tony8 با شناسه‌ی `hdblioqfcudgkgdfwnlh` فعال است.
- برای پروژه‌ی اصلی هیچ Development Branch ثبت نشده است.
- پروژه‌ی دیگری با نام `us-app` در وضعیت INACTIVE است؛ ارتباط آن با Tony8 تأیید نشده و برای این آزمون استفاده نشد.
- هیچ پروژه یا شاخه‌ی جدیدی ساخته نشد؛ بنابراین هزینه‌ی جدیدی ایجاد نشد.

### اسکریپت آزمون رگرسیون
فایل زیر در همین شاخه اضافه شد:
`docs/patches/2026-12-11-test-push-subscription-owner.sql`

این اسکریپت پس از اعمال Patch اصلاح مالکیت، این موارد را بررسی می‌کند:
1. ثبت endpoint توسط کاربر A؛
2. به‌روزرسانی همان endpoint توسط مالک؛
3. رد تلاش کاربر B برای تصاحب endpoint و حفظ کلیدها/مالک اصلی؛
4. جلوگیری از حذف endpoint کاربر A توسط کاربر B؛
5. رد درخواست بدون هویت؛
6. امکان حذف endpoint توسط مالک؛
7. سطح دسترسی EXECUTE برای anon و authenticated.

اسکریپت در یک تراکنش اجرا می‌شود و در پایان ROLLBACK دارد. دو UUID داخل فایل باید با شناسه‌ی دو کاربر آزمایشی موجود در پروژه‌ی staging جایگزین شوند.

**محدودیت مهم:** هنوز محیط staging قابل استفاده‌ای در حساب شناسایی نشده است؛ بنابراین اسکریپت اجرا نشده و نتیجه‌ی PASS نداریم. این تست SQL نیز جایگزین تست واقعی دو دستگاه Android/PWA نیست. Patch و تست فقط در شاخه‌ی کاری هستند؛ هیچ SQL یا تغییری روی دیتابیس اصلی اجرا نشده است.
