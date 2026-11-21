-- v59: سخت‌سازی سمت سرور (افزایشی و بی‌خطر برای داده‌های فعلی؛ در Supabase SQL Editor اجرا کن)
-- ۱) تاریخ فروش از ساعت گوشی می‌آمد؛ حالا سرور آن را محدود می‌کند:
--    - تاریخ آینده (بیش از ۵ دقیقه) یا قدیمی‌تر از ۷ روز (سقف مجاز برای ثبت آفلاین) = الان
--    - ویرایش فروش، تاریخ ثبت را عوض نمی‌کند
create or replace function public.sales_clamp_sold_at() returns trigger
  language plpgsql set search_path to 'pg_catalog', 'public' as $$
begin
  if tg_op = 'INSERT' then
    if new.sold_at is null or new.sold_at > now() + interval '5 minutes' or new.sold_at < now() - interval '7 days' then
      new.sold_at := now();
    end if;
  elsif new.sold_at is distinct from old.sold_at then
    new.sold_at := old.sold_at;
  end if;
  return new;
end $$;

drop trigger if exists trg_sales_clamp_sold_at on public.sales;
create trigger trg_sales_clamp_sold_at
  before insert or update of sold_at on public.sales
  for each row execute function public.sales_clamp_sold_at();

-- ۲) ورود پرسنل با کد ۴ تا ۸ رقمی: در edge function «staff-login» (کدش داخل zip نیست) این‌ها را مطمئن شو:
--    - شمارنده‌ی تلاش ناموفق «به‌ازای هر سازمان» (نه فقط هر کد یا هر IP) و قفل ۱۰ دقیقه‌ای بعد از ۵ خطا
--    - کد شخصی در هر سازمان یکتا باشد و فقط به‌صورت هش (bcrypt/argon2) ذخیره شود
--    - پاسخ خطا برای «سازمان نادرست» و «کد نادرست» یکسان باشد
