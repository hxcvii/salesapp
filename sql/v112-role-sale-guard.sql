-- v112: ثبت فروش فقط برای مشاور فروش (قانون سرور، نه فقط پنهان‌کردن دکمه)
--
-- چرا: تا امروز هر عضو تأییدشده سازمان (مدیر، سرپرست، حسابدار) می‌توانست
-- فروش ثبت کند؛ هم دکمه‌اش دیده می‌شد، هم سرور جلویش را نمی‌گرفت.
-- تصمیم مدیر: مدیر سازمان اصلاً ثبت فروش نداشته باشد؛ هر نقش فقط ابزار خودش.
--
-- ترتیب اجرا (با تأیید مدیر، بعد از بکاپ):
--   ۱) این فایل را در Supabase SQL Editor روی پروژه‌ی تولید اجرا کن.
--   ۲) بعد نسخه‌ی ۱۱۲ اپ را منتشر کن.
--   ۳) تست: فروشنده فروش ثبت کند (باید بشود)؛ مدیر/حسابدار اگر از راهی
--      به فرم رسیدند، ثبتشان با پیام فارسی رد شود.
--
-- چه چیزی عوض نمی‌شود: ویرایش و مرجوعی و اصلاح فروش‌های موجود، ثبت فاکتور
-- در میز حراست (جدول جدا دارد)، صف آفلاین فروشنده‌ها و داده‌های قبلی.
-- فروش‌های آفلاینِ مدیر که قبلاً در صف گوشی مانده باشد بعد از این قانون
-- رد می‌شود و در «فروش‌های ردشده» اپ می‌ماند تا مدیر ببیندشان.
--
-- برگشت (rollback):
--   drop trigger if exists sales_seller_only on public.sales;
--   drop function if exists public.sales_seller_only_guard();
--   و برگرداندن اپ به نسخه‌ی ۱۱۱.

create or replace function public.sales_seller_only_guard() returns trigger
  language plpgsql security definer set search_path to 'pg_catalog','public' as $$
begin
  -- فروش سازمانی: فقط عضویتی که مال خود کاربر است و نقشش مشاور فروش است
  if new.workspace_type = 'organization' then
    if not exists (
      select 1 from public.organization_memberships m
       where m.id = new.membership_id
         and m.organization_id = new.organization_id
         and m.user_id = auth.uid()
         and m.role = 'seller'
         and m.status = 'approved'
    ) then
      raise exception 'ثبت فروش فقط برای مشاور فروش است؛ نقش شما اجازه ثبت فروش ندارد.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- فروش شخصی: کاربر بدون سازمان آزاد است؛ ولی کسی که در سازمان نقش
  -- غیرفروشنده دارد (مدیر، سرپرست، حسابدار) و هیچ‌جا مشاور فروش نیست،
  -- نباید از درِ فضای شخصی فروش ثبت کند.
  if new.workspace_type = 'personal' then
    if new.seller_user_id is distinct from auth.uid() then
      raise exception 'ثبت فروش فقط برای مشاور فروش است؛ نقش شما اجازه ثبت فروش ندارد.'
        using errcode = '42501';
    end if;
    if exists (
         select 1 from public.organization_memberships m
          where m.user_id = auth.uid() and m.status = 'approved' and m.role <> 'seller'
       )
       and not exists (
         select 1 from public.organization_memberships m
          where m.user_id = auth.uid() and m.status = 'approved' and m.role = 'seller'
       ) then
      raise exception 'ثبت فروش فقط برای مشاور فروش است؛ نقش شما اجازه ثبت فروش ندارد.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'ثبت فروش فقط برای مشاور فروش است؛ نقش شما اجازه ثبت فروش ندارد.'
    using errcode = '42501';
end $$;

revoke all on function public.sales_seller_only_guard() from public, anon, authenticated;

drop trigger if exists sales_seller_only on public.sales;
create trigger sales_seller_only
  before insert on public.sales
  for each row execute function public.sales_seller_only_guard();
