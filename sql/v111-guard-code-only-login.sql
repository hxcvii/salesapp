-- v111: ورود میز حراست فقط با کد شخصی (بدون فهرست اسم و بدون تعویض نفر)
--
-- چرا: قبلاً حراست اول اسمش را از فهرست انتخاب می‌کرد و می‌توانست بین اسم‌ها
-- جابه‌جا شود. حالا فقط کد شخصی زده می‌شود و سرور از روی کد می‌فهمد چه کسی است.
--
-- ترتیب اجرا (با تأیید مدیر، بعد از بکاپ):
--   ۱) این فایل را در Supabase SQL Editor روی پروژه‌ی تولید اجرا کن.
--   ۲) بعد نسخه‌ی ۱۱۱ اپ را منتشر کن. (اگر اپ زودتر منتشر شود، ورود میز کار نمی‌کند
--      چون تابع gate_login_by_pin هنوز روی سرور نیست.)
--   ۳) با یک کد درست و یک کد اشتباه روی میز تست کن.
--
-- بررسی کد تکراری قبل از اجرا (اختیاری، فقط خواندن): اگر دو حراست فعال یک کد
-- داشته باشند، ورود با آن کد رد می‌شود تا مدیر کدها را یکتا کند:
--   select organization_id, count(*) from public.gate_guards
--    where is_active group by organization_id, pin_hash having count(*) > 1;
--   (این بررسی فقط هش یکسان را می‌بیند؛ کد یکسان با نمک متفاوت را تابع ورود
--    هنگام ورود تشخیص می‌دهد و رد می‌کند.)
--
-- برگشت (rollback): drop function if exists public.gate_login_by_pin(uuid,text);
--   و برگرداندن اپ به نسخه‌ی ۱۱۰. توابع guard_register/guard_update در این فایل
--   فقط بررسی کد تکراری‌شان سخت‌گیرانه‌تر شده؛ برگشتشان یعنی اجرای دوباره‌ی
--   تعریف‌های sql/v63-guard-code-login.sql.

-- ورود میز با کد شخصی: فقط از حساب «میز حراست» همان سازمان صدا زده می‌شود.
-- تلاش اشتباه به یک نفر نسبت داده نمی‌شود (معلوم نیست کد مال کی بوده)، پس قفل
-- روی کلید «میز+سازمان+حساب میز» با همان سازوکار staff_bump/staff_lock_minutes
-- ورود پرسنل و guard_login است: ۵ تلاش اشتباه، بعد قفل موقت.
create or replace function public.gate_login_by_pin(p_org uuid, p_pin text) returns jsonb
  language plpgsql security definer set search_path to 'pg_catalog','public','extensions' as $$
declare
  v_dev public.gate_devices;
  v_k text;
  v_min int;
  v_n int;
  v_g public.gate_guards;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_dev from app_private.gate_device(p_org);
  if not found then raise exception 'Not authorized'; end if;

  v_k := 'gdesk:' || p_org::text || ':' || auth.uid()::text;
  v_min := public.staff_lock_minutes(v_k);
  if v_min > 0 then return jsonb_build_object('ok', false, 'locked', true, 'minutes', v_min); end if;

  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    v_min := public.staff_bump(v_k, 5);
    return jsonb_build_object('ok', false, 'locked', v_min > 0, 'minutes', v_min);
  end if;

  select count(*) into v_n from public.gate_guards g
   where g.organization_id = p_org and g.is_active
     and extensions.crypt(p_pin, g.pin_hash) = g.pin_hash;

  if v_n = 0 then
    v_min := public.staff_bump(v_k, 5);
    return jsonb_build_object('ok', false, 'locked', v_min > 0, 'minutes', v_min);
  end if;

  if v_n > 1 then
    -- کد درست است ولی مال بیش از یک نفر است؛ ورود رد می‌شود تا مدیر یکتا کند.
    return jsonb_build_object('ok', false, 'duplicate', true);
  end if;

  select g.* into v_g from public.gate_guards g
   where g.organization_id = p_org and g.is_active
     and extensions.crypt(p_pin, g.pin_hash) = g.pin_hash limit 1;

  if v_g.locked_until is not null and v_g.locked_until > now() then
    return jsonb_build_object('ok', false, 'locked', true,
      'minutes', greatest(1, ceil(extract(epoch from (v_g.locked_until - now())) / 60)::int));
  end if;

  delete from public.staff_login_fails where key = v_k;
  update public.gate_guards set failed_attempts = 0, locked_until = null where id = v_g.id;
  return jsonb_build_object('ok', true, 'guard_id', v_g.id, 'name', v_g.name);
end $$;

revoke all on function public.gate_login_by_pin(uuid,text) from public, anon;
grant execute on function public.gate_login_by_pin(uuid,text) to authenticated, service_role;

-- جلوگیری از کد تکراری هنگام ساخت/ویرایش: قبلاً فقط بین حراست‌های دارای حساب
-- پنهان بررسی می‌شد؛ حالا بین همه‌ی افراد حراست سازمان بررسی می‌شود تا ورود
-- فقط با کد همیشه یک نفر را مشخص کند. (بدنه‌ها همان v63 هستند.)
create or replace function public.guard_register(p_org uuid, p_user uuid, p_name text, p_code text, p_branch uuid, p_by uuid) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog','public','extensions' as $$
declare v_m uuid; v_g uuid;
begin
  if p_code is null or p_code !~ '^[0-9]{4,8}$' then raise exception 'Invalid code format'; end if;
  if p_name is null or char_length(btrim(p_name)) < 2 or char_length(btrim(p_name)) > 40 then raise exception 'Invalid name'; end if;
  if (select count(*) from public.gate_guards where organization_id = p_org) >= 30 then raise exception 'Too many guards'; end if;
  if exists (select 1 from public.gate_guards g where g.organization_id = p_org
             and extensions.crypt(p_code, g.pin_hash) = g.pin_hash) then raise exception 'Code already used'; end if;
  if p_branch is not null and not exists (select 1 from public.branches where id = p_branch and organization_id = p_org) then raise exception 'Invalid branch'; end if;
  insert into public.organization_memberships(organization_id, user_id, role, status) values (p_org, p_user, 'seller', 'approved') returning id into v_m;
  insert into public.gate_devices(membership_id, organization_id, branch_id, created_by) values (v_m, p_org, p_branch, p_by);
  insert into public.seller_workspaces(user_id) values (p_user) on conflict do nothing;
  insert into public.gate_guards(organization_id, name, pin_hash, is_active, created_by, user_id, membership_id)
    values (p_org, btrim(p_name), extensions.crypt(p_code, extensions.gen_salt('bf')), true, p_by, p_user, v_m) returning id into v_g;
  return v_g;
end $$;

create or replace function public.guard_update(p_org uuid, p_guard uuid, p_name text, p_code text, p_active boolean, p_branch uuid, p_set_branch boolean) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog','public','extensions' as $$
declare g public.gate_guards;
begin
  select * into g from public.gate_guards where id = p_guard and organization_id = p_org for update;
  if not found then raise exception 'Guard not found'; end if;
  if p_name is not null and (char_length(btrim(p_name)) < 2 or char_length(btrim(p_name)) > 40) then raise exception 'Invalid name'; end if;
  if p_code is not null then
    if p_code !~ '^[0-9]{4,8}$' then raise exception 'Invalid code format'; end if;
    if exists (select 1 from public.gate_guards x where x.organization_id = p_org and x.id <> p_guard
               and extensions.crypt(p_code, x.pin_hash) = x.pin_hash) then raise exception 'Code already used'; end if;
  end if;
  if coalesce(p_set_branch, false) and p_branch is not null and not exists (select 1 from public.branches where id = p_branch and organization_id = p_org) then raise exception 'Invalid branch'; end if;
  update public.gate_guards set
    name = coalesce(btrim(p_name), name),
    pin_hash = case when p_code is null then pin_hash else extensions.crypt(p_code, extensions.gen_salt('bf')) end,
    is_active = coalesce(p_active, is_active),
    failed_attempts = 0, locked_until = null
  where id = p_guard;
  if coalesce(p_set_branch, false) and g.membership_id is not null then
    update public.gate_devices set branch_id = p_branch where membership_id = g.membership_id;
  end if;
  return g.user_id;
end $$;

revoke all on function public.guard_register(uuid,uuid,text,text,uuid,uuid) from public, anon, authenticated;
revoke all on function public.guard_update(uuid,uuid,text,text,boolean,uuid,boolean) from public, anon, authenticated;
grant execute on function public.guard_register(uuid,uuid,text,text,uuid,uuid), public.guard_update(uuid,uuid,text,text,boolean,uuid,boolean) to service_role;
