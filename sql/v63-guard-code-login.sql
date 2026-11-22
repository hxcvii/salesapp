-- v63: ورود حراست با «کد سازمان + کد شخصی» (مثل ورود پرسنل)
-- هر فرد حراست یک حساب پنهان (بدون ایمیل/تلفن) دارد که «میز حراست» است و با کد وارد می‌شود.

alter table public.gate_guards add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.gate_guards add column if not exists membership_id uuid references public.organization_memberships(id) on delete set null;
create unique index if not exists gate_guards_user_uq on public.gate_guards(user_id) where user_id is not null;

-- ورود (فقط edge function با service_role صدا می‌زند)
create or replace function public.guard_login(p_org_code text, p_code text, p_ip text) returns jsonb
  language plpgsql security definer set search_path to 'pg_catalog','public','extensions' as $$
declare v_ip text := 'gip:' || coalesce(nullif(p_ip, ''), '?'); v_org uuid; v_k text; v_min int; v_g public.gate_guards;
begin
  v_min := public.staff_lock_minutes(v_ip);
  if v_min > 0 then return jsonb_build_object('ok', false, 'locked', true, 'minutes', v_min); end if;
  if p_code is null or p_code !~ '^[0-9]{4,8}$' or p_org_code is null then
    v_min := public.staff_bump(v_ip, 5);
    return jsonb_build_object('ok', false, 'locked', v_min > 0, 'minutes', v_min);
  end if;
  select id into v_org from public.organizations where invite_code = upper(btrim(p_org_code));
  if v_org is null then
    v_min := public.staff_bump(v_ip, 5);
    return jsonb_build_object('ok', false, 'locked', v_min > 0, 'minutes', v_min);
  end if;
  v_k := 'gorg:' || v_org::text;
  v_min := public.staff_lock_minutes(v_k);
  if v_min > 0 then return jsonb_build_object('ok', false, 'locked', true, 'minutes', v_min); end if;
  select g.* into v_g from public.gate_guards g
   where g.organization_id = v_org and g.is_active and g.user_id is not null
     and extensions.crypt(p_code, g.pin_hash) = g.pin_hash limit 1;
  if found then
    delete from public.staff_login_fails where key = v_ip;
    return jsonb_build_object('ok', true, 'user_id', v_g.user_id, 'guard_id', v_g.id, 'name', v_g.name);
  end if;
  v_min := greatest(public.staff_bump(v_ip, 5), public.staff_bump(v_k, 20));
  return jsonb_build_object('ok', false, 'locked', v_min > 0, 'minutes', v_min);
end $$;

-- ساخت فرد حراست (حساب پنهان از edge function ساخته می‌شود)
create or replace function public.guard_register(p_org uuid, p_user uuid, p_name text, p_code text, p_branch uuid, p_by uuid) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog','public','extensions' as $$
declare v_m uuid; v_g uuid;
begin
  if p_code is null or p_code !~ '^[0-9]{4,8}$' then raise exception 'Invalid code format'; end if;
  if p_name is null or char_length(btrim(p_name)) < 2 or char_length(btrim(p_name)) > 40 then raise exception 'Invalid name'; end if;
  if (select count(*) from public.gate_guards where organization_id = p_org) >= 30 then raise exception 'Too many guards'; end if;
  if exists (select 1 from public.gate_guards g where g.organization_id = p_org and g.user_id is not null
             and extensions.crypt(p_code, g.pin_hash) = g.pin_hash) then raise exception 'Code already used'; end if;
  if p_branch is not null and not exists (select 1 from public.branches where id = p_branch and organization_id = p_org) then raise exception 'Invalid branch'; end if;
  insert into public.organization_memberships(organization_id, user_id, role, status) values (p_org, p_user, 'seller', 'approved') returning id into v_m;
  insert into public.gate_devices(membership_id, organization_id, branch_id, created_by) values (v_m, p_org, p_branch, p_by);
  insert into public.seller_workspaces(user_id) values (p_user) on conflict do nothing;
  insert into public.gate_guards(organization_id, name, pin_hash, is_active, created_by, user_id, membership_id)
    values (p_org, btrim(p_name), extensions.crypt(p_code, extensions.gen_salt('bf')), true, p_by, p_user, v_m) returning id into v_g;
  return v_g;
end $$;

-- ویرایش (نام، کد، فعال/غیرفعال، بخش) — برمی‌گرداند user_id حساب پنهان
create or replace function public.guard_update(p_org uuid, p_guard uuid, p_name text, p_code text, p_active boolean, p_branch uuid, p_set_branch boolean) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog','public','extensions' as $$
declare g public.gate_guards;
begin
  select * into g from public.gate_guards where id = p_guard and organization_id = p_org for update;
  if not found then raise exception 'Guard not found'; end if;
  if p_name is not null and (char_length(btrim(p_name)) < 2 or char_length(btrim(p_name)) > 40) then raise exception 'Invalid name'; end if;
  if p_code is not null then
    if p_code !~ '^[0-9]{4,8}$' then raise exception 'Invalid code format'; end if;
    if exists (select 1 from public.gate_guards x where x.organization_id = p_org and x.id <> p_guard and x.user_id is not null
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

-- فهرست حراست برای مدیر
create or replace function public.gate_guard_list(p_org uuid)
  returns table(id uuid, name text, is_active boolean, locked boolean, has_login boolean, branch_id uuid, branch_name text, membership_id uuid)
  language plpgsql stable security definer set search_path to 'pg_catalog','public' as $$
begin
  if auth.uid() is null or not app_private.is_org_admin(p_org) then raise exception 'Not authorized'; end if;
  return query
    select g.id, g.name, g.is_active, (g.locked_until is not null and g.locked_until > now()), (g.user_id is not null),
           gd.branch_id, b.name, g.membership_id
    from public.gate_guards g
    left join public.gate_devices gd on gd.membership_id = g.membership_id
    left join public.branches b on b.id = gd.branch_id
    where g.organization_id = p_org order by g.created_at;
end $$;

-- «من کدام فرد حراستم؟» (برای ورود مستقیم به میز بدون انتخاب اسم)
create or replace function public.my_gate_guard()
  returns table(id uuid, name text, organization_id uuid, is_active boolean)
  language sql stable security definer set search_path to 'pg_catalog','public' as $$
  select g.id, g.name, g.organization_id, g.is_active from public.gate_guards g
  where auth.uid() is not null and g.user_id = auth.uid() limit 1;
$$;

-- حساب حراست فقط به‌نام خودش ثبت کند
create or replace function public.gate_add_event(p_org uuid, p_guard uuid, p_event jsonb) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare v_dev public.gate_devices; v_type text; v_gender text; v_bought boolean; v_items integer; v_reason text;
        v_cid uuid; v_at timestamptz; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_dev from app_private.gate_device(p_org);
  if not found then raise exception 'Not authorized'; end if;
  if exists (select 1 from public.gate_guards where user_id = auth.uid())
     and not exists (select 1 from public.gate_guards where user_id = auth.uid() and id = p_guard) then raise exception 'Not authorized'; end if;
  if not exists (select 1 from public.gate_guards where id = p_guard and organization_id = p_org and is_active)
    then raise exception 'Guard not active'; end if;
  v_type := p_event->>'type'; v_gender := p_event->>'gender';
  if v_type not in ('in','out') or v_gender not in ('m','f') then raise exception 'Invalid event'; end if;
  if v_type = 'out' and nullif(p_event->>'bought','') is not null then
    v_bought := (p_event->>'bought')::boolean;
    if v_bought then
      v_items := coalesce(nullif(p_event->>'items','')::integer, 1);
      if v_items < 0 or v_items > 999 then raise exception 'Invalid items'; end if;
    else
      v_reason := nullif(p_event->>'reason','');
      if v_reason is not null and v_reason not in ('size','price','notfound','looking','other') then raise exception 'Invalid reason'; end if;
    end if;
  end if;
  v_cid := nullif(p_event->>'client_id','')::uuid;
  v_at := coalesce(nullif(p_event->>'at','')::timestamptz, now());
  if v_at < now() - interval '3 days' or v_at > now() + interval '10 minutes' then v_at := now(); end if;
  insert into public.gate_events (client_id, organization_id, branch_id, guard_id, event_type, gender, bought, items_count, reason, occurred_at)
    values (v_cid, p_org, v_dev.branch_id, p_guard, v_type, v_gender, v_bought, v_items, v_reason, v_at)
    on conflict (client_id) do nothing returning id into v_id;
  if v_id is null and v_cid is not null then select id into v_id from public.gate_events where client_id = v_cid; end if;
  return v_id;
end $$;

create or replace function public.gate_report_incident(p_org uuid, p_guard uuid, p_in jsonb) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare v_dev public.gate_devices; v_branch uuid; v_cid uuid; v_id uuid; v_cat text; v_sev text; v_desc text; v_photo text; v_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_dev from app_private.gate_device(p_org);
  if found then
    v_branch := v_dev.branch_id;
    if exists (select 1 from public.gate_guards where user_id = auth.uid())
       and not exists (select 1 from public.gate_guards where user_id = auth.uid() and id = p_guard) then raise exception 'Not authorized'; end if;
    if p_guard is null or not exists (select 1 from public.gate_guards g where g.id = p_guard and g.organization_id = p_org and g.is_active)
      then raise exception 'Guard not active'; end if;
  elsif app_private.is_org_admin(p_org) then
    v_branch := nullif(p_in->>'branch_id','')::uuid;
    if v_branch is not null and not exists (select 1 from public.branches b where b.id = v_branch and b.organization_id = p_org) then raise exception 'Invalid branch'; end if;
    p_guard := null;
  else raise exception 'Not authorized'; end if;
  v_cat := coalesce(nullif(p_in->>'category',''),'other');
  v_sev := coalesce(nullif(p_in->>'severity',''),'normal');
  v_desc := btrim(coalesce(p_in->>'description',''));
  v_photo := nullif(p_in->>'photo','');
  if v_cat not in ('theft','conflict','damage','medical','suspicious','other') then raise exception 'Invalid category'; end if;
  if v_sev not in ('low','normal','high') then raise exception 'Invalid severity'; end if;
  if char_length(v_desc) < 3 or char_length(v_desc) > 2000 then raise exception 'Invalid description'; end if;
  if v_photo is not null and (char_length(v_photo) > 400000 or v_photo not like 'data:image/%') then raise exception 'Invalid photo'; end if;
  v_cid := nullif(p_in->>'client_id','')::uuid;
  v_at := coalesce(nullif(p_in->>'at','')::timestamptz, now());
  if v_at < now() - interval '3 days' or v_at > now() + interval '10 minutes' then v_at := now(); end if;
  insert into public.gate_incidents (client_id, organization_id, branch_id, guard_id, reported_by, category, severity, description, photo, occurred_at)
    values (v_cid, p_org, v_branch, p_guard, auth.uid(), v_cat, v_sev, v_desc, v_photo, v_at)
    on conflict (client_id) do nothing returning id into v_id;
  if v_id is null and v_cid is not null then select id into v_id from public.gate_incidents where client_id = v_cid; end if;
  return v_id;
end $$;

-- حساب‌های پنهان حراست در فهرست اعضا و پاداش نیایند
create or replace function public.list_organization_members(p_organization_id uuid)
  returns table(membership_id uuid, user_id uuid, full_name text, role text, status text, created_at timestamp with time zone)
  language plpgsql stable security definer set search_path to 'pg_catalog','public' as $$
begin
  if auth.uid() is null or not app_private.is_org_admin(p_organization_id) then raise exception 'Not authorized'; end if;
  return query
    select m.id, m.user_id, p.full_name, m.role, m.status, m.created_at
    from public.organization_memberships m
    left join public.profiles p on p.id = m.user_id
    where m.organization_id = p_organization_id
      and not exists (select 1 from public.gate_guards g where g.membership_id = m.id)
    order by (m.status='pending') desc, m.created_at desc;
end $$;

revoke all on function public.guard_login(text,text,text) from public, anon, authenticated;
revoke all on function public.guard_register(uuid,uuid,text,text,uuid,uuid) from public, anon, authenticated;
revoke all on function public.guard_update(uuid,uuid,text,text,boolean,uuid,boolean) from public, anon, authenticated;
revoke all on function public.gate_guard_list(uuid) from public, anon;
revoke all on function public.my_gate_guard() from public, anon;
grant execute on function public.guard_login(text,text,text), public.guard_register(uuid,uuid,text,text,uuid,uuid), public.guard_update(uuid,uuid,text,text,boolean,uuid,boolean) to service_role;
grant execute on function public.gate_guard_list(uuid), public.my_gate_guard() to authenticated, service_role;
