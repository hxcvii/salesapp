-- v69 — مرجع (روی دیتابیس زنده از قبل اجرا شده؛ نیازی به اجرای دوباره نیست)
-- مایگریشن‌های زنده: 20261122173851 v68_exchange_fixes_gate_settings ، 20261122190646 v69_exchange
-- متن کامل توابع را از دیتابیس بگیر:  select pg_get_functiondef('public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure);
-- این فایل فقط قرارداد (امضا و قانون‌ها) را برای کلاینت ثبت می‌کند.

-- جدول:  sale_fix_requests(id, organization_id, sale_id, requested_by, reason, status 'open'|'done'|'rejected',
--                           resolved_by, resolved_at, resolve_note, created_at)      -- RLS روشن، فقط از راه توابع
-- ستون‌های تازه:  sales.edit_reason, sales.invoice_rev (int، پیش‌فرض ۰)،
--                 sale_returns.exchange_items (jsonb), exchange_sale_id, exchange_diff_minor

-- ۱) ویرایش توسط فروشنده (۲۴ ساعت، بدون فاکتور، بدون مرجوعی) + مشتری
--    edit_org_sale_v2(p_sale_id, p_branch_id, p_description, p_amount_minor, p_items jsonb, p_customer jsonb default null)
--    p_customer = {"name": "...", "phone": "09xxxxxxxxx"} ؛ null = مشتری فعلی بدون تغییر. شماره‌ی نامعتبر ← 'Invalid phone'
--    (app_private._sale_customer: با همان شماره مشتریِ همان فروشنده را پیدا می‌کند، وگرنه مشتری تازه می‌سازد)

-- ۲) درخواست اصلاح
--    request_sale_fix(p_sale_id, p_reason)            ← فروشنده‌ی همان فروش یا کسی که به بخش دسترسی دارد؛ دلیل ۳..۵۰۰ حرف؛ یک درخواست باز برای هر فروش ('Request exists')؛ به مدیر سازمان و حسابدارها اعلان می‌رود
--    list_sale_fixes(p_org)                           ← مدیر/حسابدار همه، بقیه فقط مال خودشان (۴۰ تای آخر)
--    resolve_sale_fix(p_id, p_decision 'done'|'rejected', p_note)  ← فقط مدیر سازمان/حسابدار؛ به درخواست‌دهنده اعلان می‌رود
--    ویرایش مدیریتی (۵) خودکار درخواست‌های باز آن فروش را «done» می‌کند

-- ۳) تعویض کالا
--    exchange_sale(p_sale_id, p_return_items [{sale_item_id, quantity, unit_refund_minor}], p_new_items [{item_name,item_type,quantity,unit_price_minor}], p_reason)
--      ← returns jsonb {return_id, status, refund_minor, new_total_minor, diff_minor, new_sale_id}
--    فروشنده: status='requested' (بعد از review_return توسط مدیر، _exchange_apply فروش جدید را می‌سازد و به فروشنده اعلان می‌رود)
--    مدیر (دسترسی به بخش): status='approved' و فروش جدید همان لحظه ساخته می‌شود. حسابدار تنها (بدون دسترسی بخش) 'Not authorized'.
--    diff_minor = جمع کالای جدید − جمع مرجوعی (مثبت = مشتری می‌پردازد، منفی = به مشتری برمی‌گردد)

-- ۴) فاکتور اصلاحی
--    وقتی فروشِ دارای فاکتور با edit_org_sale_manager_v2 ویرایش شود: invoice_no ثابت می‌ماند، invoice_rev + ۱، edit_reason ثبت می‌شود.
--    issue_invoice خروجی 'revision' و 'edit_reason' و 'edited_at' دارد؛ org_sales_list ستون‌های invoice_rev, edit_reason, customer_phone.
--    نسخه‌های قبلیِ مبلغ/اقلام در audit_log (تریگرهای audit_sales و audit_sale_items) می‌ماند.

-- ۵) ویرایش مدیریتی با دلیل اجباری
--    edit_org_sale_manager_v2(p_sale_id, p_branch_id, p_description, p_amount_minor, p_items, p_reason, p_customer default null)
--    فقط مدیر سازمان/حسابدار؛ p_reason ۳..۳۰۰ حرف ('Reason required')؛ به فروشنده اعلان می‌رود (push، بدون محدودیت ساعت سکوت)
