-- v67: (۱) ویرایش فروش/فاکتور فقط در اختیار «مدیر سازمان» و «حسابدار»
--      (۲) حراست «درب» دارد، نه «بخش»: درب‌ها را مدیر هر سازمان خودش اضافه/کم می‌کند (مثلاً فروشگاه: ۲ درب)
-- همه‌چیز افزایشی است. گزارش‌ها و ثبت‌های قبلی حراست دست نمی‌خورند.

-- ───────── ۱) ویرایش فروش: حسابداری و مدیریت ─────────
-- قبلاً سرپرست و مدیر بخش هم می‌توانستند فروش را ویرایش کنند و فروشِ دارای فاکتور فقط مدیر سازمان.
-- حالا: مدیر سازمان و حسابدار، برای همه‌ی فروش‌های سازمان، با فاکتور یا بدون فاکتور. بقیه‌ی قانون‌ها همان v66 است.
create or replace function public.edit_org_sale_manager(
  p_sale_id uuid, p_branch_id uuid, p_description text, p_amount_minor bigint, p_items jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  s public.sales%rowtype;
  v_branch uuid; v_temp boolean; v_home uuid; v_own boolean; v_refunded bigint; v_sum bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into s from public.sales where id = p_sale_id for update;
  if not found or s.workspace_type <> 'organization' then raise exception 'Sale not found'; end if;
  if not (app_private.is_org_admin(s.organization_id) or app_private.is_org_accountant(s.organization_id)) then
    raise exception 'Accounting only';
  end if;
  if s.status <> 'completed' then raise exception 'Sale is void'; end if;
  if exists (select 1 from public.period_locks l where l.organization_id = s.organization_id
             and (s.sold_at at time zone 'Asia/Tehran')::date between l.period_start and l.period_end) then
    raise exception 'Period is closed';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Invalid amount'; end if;
  v_refunded := app_private._refunded(s.id);
  if p_amount_minor < v_refunded then raise exception 'Amount below refunds'; end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    select coalesce(sum(x.line_total_minor), 0) into v_sum
      from jsonb_to_recordset(p_items) as x(line_total_minor bigint);
    if v_sum <> p_amount_minor then raise exception 'Items do not match amount'; end if;
  end if;

  v_branch := s.branch_id; v_temp := s.is_temp_branch; v_home := s.home_branch_id;
  if p_branch_id is not null and p_branch_id is distinct from s.branch_id then
    if not exists (select 1 from public.branches b where b.id = p_branch_id and b.organization_id = s.organization_id) then
      raise exception 'Invalid section';
    end if;
    v_branch := p_branch_id;
    v_own := exists (select 1 from public.membership_branches mb where mb.membership_id = s.membership_id and mb.branch_id = p_branch_id);
    if v_own then
      v_temp := false; v_home := null;
    else
      v_temp := true;
      v_home := coalesce(s.home_branch_id,
        (select mb.branch_id from public.membership_branches mb where mb.membership_id = s.membership_id order by mb.branch_id limit 1));
    end if;
  end if;

  update public.sales set
    description = coalesce(nullif(btrim(p_description), ''), description),
    amount_minor = p_amount_minor,
    branch_id = v_branch, is_temp_branch = v_temp, home_branch_id = v_home,
    edited_at = now(), edited_by = auth.uid()
  where id = s.id;

  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    delete from public.sale_items where sale_id = s.id;
    insert into public.sale_items (sale_id,item_name,item_type,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor,currency_code)
    select s.id, x.item_name, x.item_type, x.quantity, x.unit_price_minor, coalesce(x.discount_minor,0), coalesce(x.tax_minor,0), x.line_total_minor, coalesce(x.currency_code, s.currency_code)
    from jsonb_to_recordset(p_items) as x(item_name text,item_type text,quantity numeric,unit_price_minor bigint,discount_minor bigint,tax_minor bigint,line_total_minor bigint,currency_code text);
  end if;
  return s.id;
end $function$;
revoke all on function public.edit_org_sale_manager(uuid, uuid, text, bigint, jsonb) from public, anon;
grant execute on function public.edit_org_sale_manager(uuid, uuid, text, bigint, jsonb) to authenticated;

-- خواندن فروش و اقلامش برای فرم ویرایش (حسابدار شاید به جدول‌ها دسترسی مستقیم نداشته باشد)
create or replace function public.org_sale_edit_data(p_sale_id uuid) returns jsonb
 language plpgsql stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare s public.sales%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into s from public.sales where id = p_sale_id;
  if not found or s.workspace_type <> 'organization' then raise exception 'Sale not found'; end if;
  if not (app_private.is_org_admin(s.organization_id) or app_private.is_org_accountant(s.organization_id)) then
    raise exception 'Accounting only';
  end if;
  return jsonb_build_object(
    'sale', jsonb_build_object('id', s.id, 'description', s.description, 'amount_minor', s.amount_minor, 'currency_code', s.currency_code,
      'sold_at', s.sold_at, 'created_at', s.created_at, 'payment_method', s.payment_method, 'customer_id', s.customer_id,
      'organization_id', s.organization_id, 'membership_id', s.membership_id, 'branch_id', s.branch_id, 'is_temp_branch', s.is_temp_branch,
      'home_branch_id', s.home_branch_id, 'invoice_no', s.invoice_no, 'edited_at', s.edited_at, 'status', s.status),
    'items', coalesce((select jsonb_agg(jsonb_build_object('item_name', i.item_name, 'item_type', i.item_type, 'quantity', i.quantity,
        'unit_price_minor', i.unit_price_minor, 'discount_minor', i.discount_minor, 'tax_minor', i.tax_minor) order by i.created_at, i.id)
      from public.sale_items i where i.sale_id = s.id), '[]'::jsonb));
end $function$;
revoke all on function public.org_sale_edit_data(uuid) from public, anon;
grant execute on function public.org_sale_edit_data(uuid) to authenticated;

-- ───────── ۲) درب‌های حراست ─────────
create table if not exists public.gate_doors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create unique index if not exists gate_doors_org_name_uq on public.gate_doors (organization_id, lower(btrim(name)));
alter table public.gate_doors enable row level security;   -- بدون policy: فقط از راه توابع پایین

alter table public.gate_guards    add column if not exists door_id uuid references public.gate_doors(id) on delete set null;
alter table public.gate_events    add column if not exists door_id uuid references public.gate_doors(id) on delete set null;
alter table public.gate_incidents add column if not exists door_id uuid references public.gate_doors(id) on delete set null;

-- هر ثبت ورود/خروج و حادثه خودکار درب فرد حراست را می‌گیرد (بدون دست زدن به توابع ثبت)
create or replace function public.gate_stamp_door() returns trigger
 language plpgsql security definer set search_path to 'pg_catalog','public' as $$
begin
  if new.door_id is null and new.guard_id is not null then
    select g.door_id into new.door_id from public.gate_guards g where g.id = new.guard_id;
  end if;
  return new;
end $$;
drop trigger if exists gate_events_stamp_door on public.gate_events;
create trigger gate_events_stamp_door before insert on public.gate_events for each row execute function public.gate_stamp_door();
drop trigger if exists gate_incidents_stamp_door on public.gate_incidents;
create trigger gate_incidents_stamp_door before insert on public.gate_incidents for each row execute function public.gate_stamp_door();

create or replace function public.gate_door_list(p_org uuid)
 returns table(id uuid, name text, guard_count integer)
 language plpgsql stable security definer set search_path to 'pg_catalog','public' as $$
begin
  if auth.uid() is null or not app_private.is_org_admin(p_org) then raise exception 'Not authorized'; end if;
  return query
    select d.id, d.name, (select count(*)::integer from public.gate_guards g where g.door_id = d.id)
    from public.gate_doors d where d.organization_id = p_org order by d.created_at, d.name;
end $$;

-- p_door = null → درب تازه؛ وگرنه تغییر نام
create or replace function public.gate_door_save(p_org uuid, p_door uuid, p_name text) returns uuid
 language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare v_id uuid; v_n text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or not app_private.is_org_admin(p_org) then raise exception 'Not authorized'; end if;
  if char_length(v_n) < 1 or char_length(v_n) > 40 then raise exception 'Invalid name'; end if;
  if exists (select 1 from public.gate_doors d where d.organization_id = p_org and lower(btrim(d.name)) = lower(v_n)
             and d.id is distinct from p_door) then raise exception 'Door name used'; end if;
  if p_door is null then
    if (select count(*) from public.gate_doors where organization_id = p_org) >= 20 then raise exception 'Too many doors'; end if;
    insert into public.gate_doors(organization_id, name) values (p_org, v_n) returning id into v_id;
  else
    update public.gate_doors set name = v_n where id = p_door and organization_id = p_org returning id into v_id;
    if v_id is null then raise exception 'Door not found'; end if;
  end if;
  return v_id;
end $$;

-- حذف درب: افرادی که به آن وصل بودند «همه‌ی درب‌ها» می‌شوند؛ ثبت‌های قبلی می‌مانند (door_id خالی می‌شود)
create or replace function public.gate_door_delete(p_org uuid, p_door uuid) returns void
 language plpgsql security definer set search_path to 'pg_catalog','public' as $$
begin
  if auth.uid() is null or not app_private.is_org_admin(p_org) then raise exception 'Not authorized'; end if;
  delete from public.gate_doors where id = p_door and organization_id = p_org;
  if not found then raise exception 'Door not found'; end if;
end $$;

-- وصل کردن فرد حراست به یک درب (null = همه‌ی درب‌ها)
create or replace function public.gate_guard_set_door(p_org uuid, p_guard uuid, p_door uuid) returns void
 language plpgsql security definer set search_path to 'pg_catalog','public' as $$
begin
  if auth.uid() is null or not app_private.is_org_admin(p_org) then raise exception 'Not authorized'; end if;
  if p_door is not null and not exists (select 1 from public.gate_doors where id = p_door and organization_id = p_org) then
    raise exception 'Door not found';
  end if;
  update public.gate_guards set door_id = p_door where id = p_guard and organization_id = p_org;
  if not found then raise exception 'Guard not found'; end if;
end $$;

-- فهرست حراست: ستون‌های درب اضافه شد (ستون‌های قبلی سر جایشان)
drop function if exists public.gate_guard_list(uuid);
create function public.gate_guard_list(p_org uuid)
  returns table(id uuid, name text, is_active boolean, locked boolean, has_login boolean, branch_id uuid, branch_name text, membership_id uuid, door_id uuid, door_name text)
  language plpgsql stable security definer set search_path to 'pg_catalog','public' as $$
begin
  if auth.uid() is null or not app_private.is_org_admin(p_org) then raise exception 'Not authorized'; end if;
  return query
    select g.id, g.name, g.is_active, (g.locked_until is not null and g.locked_until > now()), (g.user_id is not null),
           gd.branch_id, b.name, g.membership_id, g.door_id, dr.name
    from public.gate_guards g
    left join public.gate_devices gd on gd.membership_id = g.membership_id
    left join public.branches b on b.id = gd.branch_id
    left join public.gate_doors dr on dr.id = g.door_id
    where g.organization_id = p_org order by g.created_at;
end $$;

revoke all on function public.gate_door_list(uuid), public.gate_door_save(uuid,uuid,text), public.gate_door_delete(uuid,uuid),
  public.gate_guard_set_door(uuid,uuid,uuid), public.gate_guard_list(uuid) from public, anon;
grant execute on function public.gate_door_list(uuid), public.gate_door_save(uuid,uuid,text), public.gate_door_delete(uuid,uuid),
  public.gate_guard_set_door(uuid,uuid,uuid), public.gate_guard_list(uuid) to authenticated;
