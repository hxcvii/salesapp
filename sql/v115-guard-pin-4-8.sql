-- v115: کد شخصی حراست ۴ تا ۸ رقمی در میز حراست هم کار کند.
-- قبل از انتشار نسخه ۱۱۵ روی تولید اجرا شود؛ با نسخه فعلی سازگار است.
-- برگشت: اجرای دوباره تعریف gate_login_by_pin از sql/v111-guard-code-only-login.sql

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

  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' then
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

