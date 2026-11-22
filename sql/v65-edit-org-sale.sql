-- v65: ویرایش فروش سازمانی توسط خود فروشنده (مثلاً اگر اشتباهی کالای بخش دیگری ثبت شد)
-- قانون‌ها: فقط خودِ ثبت‌کننده، تا ۲۴ ساعت بعد از ثبت، فروش ابطال‌نشده، بدون فاکتور،
-- بدون هیچ مرجوعی، و فقط اگر دوره‌ی مالی بسته نشده باشد. هر تغییر در لاگ حسابرسی (audit) هم ثبت می‌شود.
-- همه‌چیز افزایشی است؛ ثبت و ابطال فعلی تغییری نمی‌کند.

alter table public.sales add column if not exists edited_at timestamptz;

create or replace function public.edit_org_sale(
  p_sale_id uuid, p_branch_id uuid, p_description text, p_amount_minor bigint, p_items jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  s public.sales%rowtype;
  m public.organization_memberships%rowtype;
  v_branch uuid; v_temp boolean; v_home uuid; v_own boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into s from public.sales where id = p_sale_id for update;
  if not found or s.workspace_type <> 'organization' then raise exception 'Sale not found'; end if;
  select * into m from public.organization_memberships where id = s.membership_id;
  if m.user_id is distinct from auth.uid() or m.status <> 'approved' then raise exception 'Only the seller can edit this sale'; end if;
  if s.status <> 'completed' then raise exception 'Sale is void'; end if;
  if s.invoice_no is not null then raise exception 'Invoice already issued'; end if;
  if s.created_at < now() - interval '24 hours' then raise exception 'Edit window has passed'; end if;
  if exists (select 1 from public.sale_returns r where r.sale_id = s.id) then raise exception 'Sale has a return'; end if;
  if exists (select 1 from public.period_locks l where l.organization_id = s.organization_id
             and (s.sold_at at time zone 'Asia/Tehran')::date between l.period_start and l.period_end) then
    raise exception 'Period is closed';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Invalid amount'; end if;

  v_branch := s.branch_id; v_temp := s.is_temp_branch; v_home := s.home_branch_id;
  if p_branch_id is not null and p_branch_id is distinct from s.branch_id then
    if not exists (select 1 from public.branches b where b.id = p_branch_id and b.organization_id = s.organization_id) then
      raise exception 'Invalid section';
    end if;
    v_branch := p_branch_id;
    v_own := exists (select 1 from public.membership_branches mb where mb.membership_id = m.id and mb.branch_id = p_branch_id);
    if v_own then
      v_temp := false; v_home := null;
    else
      v_temp := true;
      v_home := coalesce(s.home_branch_id,
        (select mb.branch_id from public.membership_branches mb where mb.membership_id = m.id order by mb.branch_id limit 1));
    end if;
  end if;

  update public.sales set
    description = coalesce(nullif(btrim(p_description), ''), description),
    amount_minor = p_amount_minor,
    branch_id = v_branch, is_temp_branch = v_temp, home_branch_id = v_home,
    edited_at = now()
  where id = s.id;

  delete from public.sale_items where sale_id = s.id;
  insert into public.sale_items (sale_id,item_name,item_type,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor,currency_code)
  select s.id, x.item_name, x.item_type, x.quantity, x.unit_price_minor, coalesce(x.discount_minor,0), coalesce(x.tax_minor,0), x.line_total_minor, x.currency_code
  from jsonb_to_recordset(coalesce(p_items,'[]'::jsonb)) as x(item_name text,item_type text,quantity numeric,unit_price_minor bigint,discount_minor bigint,tax_minor bigint,line_total_minor bigint,currency_code text);
  return s.id;
end $function$;

revoke all on function public.edit_org_sale(uuid, uuid, text, bigint, jsonb) from public, anon;
grant execute on function public.edit_org_sale(uuid, uuid, text, bigint, jsonb) to authenticated;
