-- v57: فروش موقت در بخش (شعبه)ی دیگر
-- مشاور فروش می‌تواند یک فروش را در بخشی ثبت کند که به آن وصل نیست.
-- فروش به نام خودش (پورسانت) و در آمار همان بخشی که کالا در آن فروخته شده حساب می‌شود.
-- بخش پیش‌فرض او در home_branch_id نگه داشته می‌شود تا مدیر ببیند «موقت» بوده است.
-- همه‌چیز افزایشی است؛ ثبت فروش‌های فعلی تغییری نمی‌کند.

alter table public.sales
  add column if not exists is_temp_branch boolean not null default false,
  add column if not exists home_branch_id uuid references public.branches(id) on delete set null;

-- ثبت: بخش باید یا از بخش‌های خودش باشد، یا (فروش موقت) از بخش‌های همان سازمان
alter policy sales_insert_organization on public.sales with check (
  workspace_type = 'organization' and seller_user_id is null and seller_workspace_id is null
  and status = 'completed' and invoice_no is null and invoice_issued_at is null
  and deleted_at is null and deleted_by is null and delete_reason is null
  and exists (
    select 1 from public.organization_memberships m
    where m.id = sales.membership_id and m.organization_id = sales.organization_id
      and m.user_id = (select auth.uid()) and m.status = 'approved'
      and (
        sales.branch_id is null
        or exists (select 1 from public.membership_branches mb
                   join public.branches b on b.id = mb.branch_id and b.organization_id = m.organization_id
                   where mb.membership_id = m.id and mb.branch_id = sales.branch_id)
        or (sales.is_temp_branch and exists (select 1 from public.branches b2
                   where b2.id = sales.branch_id and b2.organization_id = m.organization_id))
      )
  )
);

-- دیدن: فروشنده فروش موقت خودش را هم در فهرست و جمع‌هایش ببیند
alter policy sales_select_organization on public.sales using (
  workspace_type = 'organization'
  and exists (
    select 1 from public.organization_memberships m
    where m.id = sales.membership_id and m.organization_id = sales.organization_id
      and m.user_id = auth.uid() and m.status = 'approved'
      and (
        sales.branch_id is null
        or sales.is_temp_branch
        or exists (select 1 from public.membership_branches mb
                   where mb.membership_id = m.id and mb.branch_id = sales.branch_id)
      )
  )
);

-- save_sale: دو فیلد تازه (بقیه‌ی تابع بدون تغییر)
create or replace function public.save_sale(p_sale jsonb, p_items jsonb default '[]'::jsonb, p_customer jsonb default null::jsonb)
 returns uuid
 language plpgsql
 set search_path to 'pg_catalog', 'public'
as $function$
declare v_id uuid := (p_sale->>'id')::uuid; n int; v_cust uuid := nullif(p_sale->>'customer_id','')::uuid;
        v_temp boolean := coalesce((p_sale->>'is_temp_branch')::boolean, false);
        v_home uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if v_temp then
    select b.id into v_home from public.branches b
    where b.id = nullif(p_sale->>'home_branch_id','')::uuid
      and b.organization_id = nullif(p_sale->>'organization_id','')::uuid;
  end if;
  if p_customer is not null then
    v_cust := (p_customer->>'id')::uuid;
    insert into public.customers (id, workspace_type, seller_user_id, seller_workspace_id, organization_id, membership_id, name, phone)
    values (v_cust, p_customer->>'workspace_type', (p_customer->>'seller_user_id')::uuid, (p_customer->>'seller_workspace_id')::uuid,
            (p_customer->>'organization_id')::uuid, (p_customer->>'membership_id')::uuid, btrim(p_customer->>'name'), nullif(btrim(p_customer->>'phone'),''))
    on conflict (id) do update set name = excluded.name, phone = excluded.phone;
  end if;
  if exists (select 1 from public.sales where id = v_id) then
    update public.sales set
      description = p_sale->>'description',
      amount_minor = (p_sale->>'amount_minor')::bigint,
      currency_code = p_sale->>'currency_code',
      base_currency_code = p_sale->>'base_currency_code',
      exchange_rate_to_base = (p_sale->>'exchange_rate_to_base')::numeric,
      sold_at = (p_sale->>'sold_at')::timestamptz,
      payment_method = nullif(p_sale->>'payment_method',''),
      customer_id = v_cust
    where id = v_id and status = 'completed';
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Not allowed or sale is void'; end if;
  else
    insert into public.sales (id, workspace_type, seller_user_id, seller_workspace_id, organization_id,
      membership_id, branch_id, description, amount_minor, currency_code, base_currency_code,
      exchange_rate_to_base, sold_at, payment_method, customer_id, is_temp_branch, home_branch_id)
    values (v_id, p_sale->>'workspace_type', (p_sale->>'seller_user_id')::uuid, (p_sale->>'seller_workspace_id')::uuid,
      (p_sale->>'organization_id')::uuid, (p_sale->>'membership_id')::uuid, (p_sale->>'branch_id')::uuid,
      p_sale->>'description', (p_sale->>'amount_minor')::bigint, p_sale->>'currency_code', p_sale->>'base_currency_code',
      (p_sale->>'exchange_rate_to_base')::numeric, (p_sale->>'sold_at')::timestamptz, nullif(p_sale->>'payment_method',''), v_cust,
      v_temp, v_home);
  end if;
  delete from public.sale_items where sale_id = v_id;
  insert into public.sale_items (sale_id,item_name,item_type,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor,currency_code)
  select v_id, x.item_name, x.item_type, x.quantity, x.unit_price_minor, coalesce(x.discount_minor,0), coalesce(x.tax_minor,0), x.line_total_minor, x.currency_code
  from jsonb_to_recordset(coalesce(p_items,'[]'::jsonb)) as x(item_name text,item_type text,quantity numeric,unit_price_minor bigint,discount_minor bigint,tax_minor bigint,line_total_minor bigint,currency_code text);
  return v_id;
end $function$;

-- اپ با این تابع می‌فهمد سرور آماده است (تا آن موقع دکمه‌ی «بخش دیگر» را نشان نمی‌دهد)
create or replace function public.temp_branch_sales_supported() returns boolean
  language sql stable set search_path to 'pg_catalog' as $$ select true $$;
revoke all on function public.temp_branch_sales_supported() from public, anon;
grant execute on function public.temp_branch_sales_supported() to authenticated;
