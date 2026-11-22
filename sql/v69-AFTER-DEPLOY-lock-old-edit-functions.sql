-- v69 — بعد از اینکه اپ نسخه‌ی ۶۹ منتشر شد و همه‌ی دستگاه‌ها به‌روز شدند، اجرا کن (هنوز اجرا نشده).
-- چرا: توابع قدیمی بدون «دلیل» و بدون «مشتری» هنوز قابل صدا زدن‌اند و قانون «هر ویرایش مدیریتی دلیل بخواهد» را دور می‌زنند.
-- اگر زودتر اجرا شود، دستگاه‌هایی که هنوز نسخه‌ی ۶۸ را دارند هنگام ویرایش فروش خطا می‌گیرند.
revoke execute on function public.edit_org_sale_manager(uuid, uuid, text, bigint, jsonb) from authenticated;
revoke execute on function public.edit_org_sale(uuid, uuid, text, bigint, jsonb) from authenticated;
