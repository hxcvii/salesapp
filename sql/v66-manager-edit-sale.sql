-- v66: ویرایش فروش سازمانی توسط مدیریت (اصلاح بخش، مبلغ، توضیح و اقلام)
-- چه کسی: مدیر سازمان برای همه‌ی فروش‌ها؛ سرپرست و مدیر بخش فقط برای فروش‌های بخش‌های خودشان
--         (همان قانون app_private.can_access_org_branch که دیدن فروش‌ها را هم تعیین می‌کند).
-- قانون‌ها: فروش ابطال‌نشده، دوره‌ی مالی بسته نباشد، مبلغ تازه کمتر از مرجوعی‌های تأییدشده نباشد،
--           فروشی که فاکتور دارد فقط توسط مدیر سازمان. محدودیت ۲۴ ساعت فروشنده برای مدیریت نیست.
-- ردپا: ستون‌های edited_at / edited_by روی خود فروش + audit_log (تریگر audit_sales و audit_sale_items،
--       مقدار قبل و بعد را با نام ویرایشگر نگه می‌دارند).
-- همه‌چیز افزایشی است؛ edit_org_sale (v65، ویرایش توسط خود فروشنده) تغییری نمی‌کند.

alter table public.sales add column if not exists edited_at timestamptz;
alter table public.sales add column if not exists edited_by uuid references auth.users(id) on delete set null;

create or replace function public.edit_org_sale_manager(
  p_sale_id uuid, p_branch_id uuid, p_description text, p_amount_minor bigint, p_items jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  s public.sales%rowtype;
  v_admin boolean; v_branch uuid; v_temp boolean; v_home uuid; v_own boolean; v_refunded bigint; v_sum bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into s from public.sales where id = p_sale_id for update;
  if not found or s.workspace_type <> 'organization' then raise exception 'Sale not found'; end if;
  if not app_private.can_access_org_branch(s.organization_id, s.branch_id) then raise exception 'Not authorized'; end if;
  v_admin := app_private.is_org_admin(s.organization_id);
  if s.status <> 'completed' then raise exception 'Sale is void'; end if;
  if s.invoice_no is not null and not v_admin then raise exception 'Invoice already issued'; end if;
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
    if not app_private.can_access_org_branch(s.organization_id, p_branch_id) then
      raise exception 'Not authorized for target section';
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

-- فهرست فروش‌های سازمان (پنل مدیر): ستون edited_at اضافه شد تا «ویرایش‌شده» نشان داده شود
drop function if exists public.org_sales_list(uuid, integer);
create function public.org_sales_list(p_organization_id uuid, p_limit integer default 40)
 returns table(sale_id uuid, sold_at timestamptz, description text, amount_minor bigint, refunded_minor bigint, seller_name text,
               branch_name text, payment_method text, customer_name text, invoice_no integer, edited_at timestamptz)
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
begin
  if auth.uid() is null or not app_private.is_approved_org_member(p_organization_id) then raise exception 'Not authorized'; end if;
  return query
    select s.id, s.sold_at, s.description, s.amount_minor, app_private._refunded(s.id), p.full_name, b.name, s.payment_method, c.name, s.invoice_no, s.edited_at
    from public.sales s join public.organization_memberships m on m.id = s.membership_id
    left join public.profiles p on p.id = m.user_id left join public.branches b on b.id = s.branch_id left join public.customers c on c.id = s.customer_id
    where s.workspace_type = 'organization' and s.organization_id = p_organization_id and s.status = 'completed'
      and (app_private.can_access_org_branch(p_organization_id, s.branch_id) or app_private.is_org_accountant(p_organization_id))
    order by s.sold_at desc limit least(greatest(p_limit,1),200);
end $function$;
revoke all on function public.org_sales_list(uuid, integer) from public, anon;
grant execute on function public.org_sales_list(uuid, integer) to authenticated;
