-- Sale lifecycle integrity hardening (Staging first; Production must remain untouched)
-- Keeps quick-entry sales valid (p_items = []), but validates every supplied detailed/return line atomically.

create or replace function app_private._validate_return_payload(p_sale_id uuid, p_items jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_sale_has_items boolean;
  v_null_lines integer;
begin
  if p_sale_id is null then
    raise exception 'Sale is required';
  end if;

  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) < 1
     or pg_catalog.jsonb_array_length(p_items) > 30 then
    raise exception 'Invalid return items';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_items) as x(
      sale_item_id uuid,
      quantity numeric,
      unit_refund_minor bigint
    )
    where x.quantity is null
       or x.quantity <= 0
       or x.quantity > 9999
       or x.quantity <> pg_catalog.round(x.quantity, 3)
       or x.unit_refund_minor is null
       or x.unit_refund_minor < 0
       or x.unit_refund_minor > 100000000000
  ) then
    raise exception 'Invalid return item values';
  end if;

  select exists (
    select 1 from public.sale_items si where si.sale_id = p_sale_id
  ) into v_sale_has_items;

  select count(*) into v_null_lines
  from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid)
  where x.sale_item_id is null;

  -- Quick-entry sales have no item rows and use one aggregate return line.
  -- Detailed sales must reference actual item IDs belonging to this sale.
  if v_sale_has_items and exists (
    select 1 from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid)
    where x.sale_item_id is null
  ) then
    raise exception 'Detailed sale return must reference sale items';
  end if;

  if not v_sale_has_items and (
    exists (
      select 1 from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid)
      where x.sale_item_id is not null
    ) or v_null_lines <> 1
  ) then
    raise exception 'Quick sale requires one aggregate return line';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid)
    where x.sale_item_id is not null
      and not exists (
        select 1 from public.sale_items si
        where si.id = x.sale_item_id and si.sale_id = p_sale_id
      )
  ) then
    raise exception 'Return item does not belong to sale';
  end if;
end;
$function$;

revoke all on function app_private._validate_return_payload(uuid, jsonb) from public, anon, authenticated;

create or replace function public.request_return(p_sale_id uuid, p_reason text, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_role text;
  s public.sales%rowtype;
  v_status text;
  v_id uuid := gen_random_uuid();
  x record;
  v_name text;
begin
  v_role := app_private._return_auth(p_sale_id);
  select * into s from public.sales where id = p_sale_id;
  if not found then raise exception 'Sale not found'; end if;

  perform app_private._validate_return_payload(p_sale_id, p_items);

  v_status := case
    when v_role = 'self' then 'completed'
    when v_role = 'manager' then 'approved'
    else 'requested'
  end;

  insert into public.sale_returns (
    id, sale_id, created_by, reason, status, reviewed_by, reviewed_at
  )
  values (
    v_id, p_sale_id, auth.uid(), nullif(btrim(p_reason), ''), v_status,
    case when v_status <> 'requested' then auth.uid() end,
    case when v_status <> 'requested' then now() end
  );

  for x in
    select * from pg_catalog.jsonb_to_recordset(p_items) as t(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    )
  loop
    if x.sale_item_id is null then
      v_name := s.description;
    else
      select si.item_name into v_name
      from public.sale_items si
      where si.id = x.sale_item_id and si.sale_id = p_sale_id;
    end if;

    insert into public.sale_return_items (
      return_id, sale_id, sale_item_id, item_name, quantity,
      unit_refund_minor, refund_total_minor, currency_code
    )
    values (
      v_id, p_sale_id, x.sale_item_id, coalesce(v_name, s.description),
      x.quantity, x.unit_refund_minor,
      round(x.quantity * x.unit_refund_minor)::bigint, s.currency_code
    );
  end loop;

  return v_id;
end;
$function$;

create or replace function public.exchange_sale(
  p_sale_id uuid,
  p_return_items jsonb,
  p_new_items jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_role text;
  s public.sales%rowtype;
  v_status text;
  v_id uuid := gen_random_uuid();
  x record;
  v_name text;
  v_new jsonb;
  v_total bigint;
  v_refund bigint := 0;
  v_sale uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  v_role := app_private._return_auth(p_sale_id);
  select * into s from public.sales where id = p_sale_id;
  if not found then raise exception 'Sale not found'; end if;
  if s.workspace_type <> 'organization' then raise exception 'Exchange is for organization sales'; end if;
  if v_role not in ('seller', 'manager') then raise exception 'Not authorized'; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 then raise exception 'Reason required'; end if;

  perform app_private._validate_return_payload(p_sale_id, p_return_items);

  if p_new_items is null
     or jsonb_typeof(p_new_items) <> 'array'
     or jsonb_array_length(p_new_items) not between 1 and 30 then
    raise exception 'No new items';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_new_items) as t(
      item_name text, item_type text, quantity numeric, unit_price_minor bigint
    )
    where btrim(coalesce(t.item_name, '')) = ''
       or char_length(t.item_name) > 120
       or t.quantity is null or t.quantity <= 0 or t.quantity > 9999
       or t.quantity <> round(t.quantity, 3)
       or t.unit_price_minor is null or t.unit_price_minor < 0
       or t.unit_price_minor > 100000000000
  ) then
    raise exception 'Invalid new items';
  end if;

  select
    jsonb_agg(jsonb_build_object(
      'item_name', btrim(t.item_name),
      'item_type', coalesce(nullif(t.item_type, ''), 'product'),
      'quantity', t.quantity,
      'unit_price_minor', t.unit_price_minor,
      'line_total_minor', round(t.quantity * t.unit_price_minor)::bigint
    )),
    coalesce(sum(round(t.quantity * t.unit_price_minor)::bigint), 0)
  into v_new, v_total
  from jsonb_to_recordset(p_new_items) as t(
    item_name text, item_type text, quantity numeric, unit_price_minor bigint
  );

  if v_total <= 0 then raise exception 'New items total must be positive'; end if;

  v_status := case when v_role = 'manager' then 'approved' else 'requested' end;

  insert into public.sale_returns (
    id, sale_id, created_by, reason, status, reviewed_by, reviewed_at, exchange_items
  )
  values (
    v_id, p_sale_id, auth.uid(), 'تعویض: ' || v_reason, v_status,
    case when v_status <> 'requested' then auth.uid() end,
    case when v_status <> 'requested' then now() end,
    v_new
  );

  for x in
    select * from jsonb_to_recordset(p_return_items) as t(
      sale_item_id uuid, quantity numeric, unit_refund_minor bigint
    )
  loop
    if x.sale_item_id is null then
      v_name := s.description;
    else
      select si.item_name into v_name
      from public.sale_items si
      where si.id = x.sale_item_id and si.sale_id = p_sale_id;
    end if;

    insert into public.sale_return_items (
      return_id, sale_id, sale_item_id, item_name, quantity,
      unit_refund_minor, refund_total_minor, currency_code
    )
    values (
      v_id, p_sale_id, x.sale_item_id, coalesce(v_name, s.description),
      x.quantity, x.unit_refund_minor,
      round(x.quantity * x.unit_refund_minor)::bigint, s.currency_code
    );

    v_refund := v_refund + round(x.quantity * x.unit_refund_minor)::bigint;
  end loop;

  if v_status = 'approved' then
    v_sale := app_private._exchange_apply(v_id);
  end if;

  update public.sale_returns
  set exchange_diff_minor = v_total - v_refund
  where id = v_id;

  return jsonb_build_object(
    'return_id', v_id,
    'status', v_status,
    'refund_minor', v_refund,
    'new_total_minor', v_total,
    'diff_minor', v_total - v_refund,
    'new_sale_id', v_sale
  );
end;
$function$;

create or replace function public.save_sale(
  p_sale jsonb,
  p_items jsonb default '[]'::jsonb,
  p_customer jsonb default null::jsonb
)
returns uuid
language plpgsql
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_id uuid := nullif(p_sale->>'id', '')::uuid;
  n integer;
  v_cust uuid := nullif(p_sale->>'customer_id', '')::uuid;
  v_temp boolean := coalesce((p_sale->>'is_temp_branch')::boolean, false);
  v_home uuid;
  v_existing public.sales%rowtype;
  v_items_total bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_sale is null or jsonb_typeof(p_sale) <> 'object' or v_id is null then
    raise exception 'Invalid sale';
  end if;
  if nullif(p_sale->>'amount_minor', '') is null
     or (p_sale->>'amount_minor')::bigint <= 0 then
    raise exception 'Invalid sale amount';
  end if;
  if nullif(p_sale->>'currency_code', '') is null
     or p_sale->>'currency_code' !~ '^[A-Z]{3}$' then
    raise exception 'Invalid currency';
  end if;
  if nullif(p_sale->>'exchange_rate_to_base', '') is null
     or (p_sale->>'exchange_rate_to_base')::numeric <= 0 then
    raise exception 'Invalid exchange rate';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) > 30 then
    raise exception 'Invalid sale items';
  end if;

  -- Empty array remains supported for quick-entry sales.
  if jsonb_array_length(p_items) > 0 then
    if exists (
      select 1
      from jsonb_to_recordset(p_items) as x(
        item_name text, item_type text, quantity numeric,
        unit_price_minor bigint, discount_minor bigint,
        tax_minor bigint, line_total_minor bigint, currency_code text
      )
      where btrim(coalesce(x.item_name, '')) = ''
         or char_length(x.item_name) > 120
         or x.quantity is null or x.quantity <= 0 or x.quantity > 9999
         or x.quantity <> round(x.quantity, 3)
         or x.unit_price_minor is null or x.unit_price_minor < 0
         or x.unit_price_minor > 100000000000
         or coalesce(x.discount_minor, 0) < 0
         or coalesce(x.tax_minor, 0) < 0
         or x.line_total_minor is null or x.line_total_minor < 0
         or (x.currency_code is not null and x.currency_code !~ '^[A-Z]{3}$')
    ) then
      raise exception 'Invalid sale item values';
    end if;

    select coalesce(sum(x.line_total_minor), 0)
    into v_items_total
    from jsonb_to_recordset(p_items) as x(line_total_minor bigint);

    if v_items_total <> (p_sale->>'amount_minor')::bigint then
      raise exception 'Items do not match sale amount';
    end if;
  end if;

  if v_temp then
    select b.id into v_home
    from public.branches b
    where b.id = nullif(p_sale->>'home_branch_id', '')::uuid
      and b.organization_id = nullif(p_sale->>'organization_id', '')::uuid;
    if v_home is null then raise exception 'Invalid home branch'; end if;
  end if;

  select * into v_existing
  from public.sales
  where id = v_id
  for update;

  if found then
    if v_existing.status <> 'completed' then raise exception 'Not allowed or sale is void'; end if;

    -- Lock detailed lines too. Return triggers lock the same item rows;
    -- quick-sale return triggers lock the parent sale row.
    perform 1
    from public.sale_items si
    where si.sale_id = v_id
    order by si.id
    for update;

    if exists (select 1 from public.sale_returns r where r.sale_id = v_id) then
      raise exception 'Sale with return history cannot be edited';
    end if;

    update public.sales set
      description = p_sale->>'description',
      amount_minor = (p_sale->>'amount_minor')::bigint,
      currency_code = p_sale->>'currency_code',
      base_currency_code = p_sale->>'base_currency_code',
      exchange_rate_to_base = (p_sale->>'exchange_rate_to_base')::numeric,
      sold_at = (p_sale->>'sold_at')::timestamptz,
      payment_method = nullif(p_sale->>'payment_method', ''),
      customer_id = v_cust
    where id = v_id and status = 'completed';

    get diagnostics n = row_count;
    if n = 0 then raise exception 'Not allowed or sale is void'; end if;
  else
    insert into public.sales (
      id, workspace_type, seller_user_id, seller_workspace_id,
      organization_id, membership_id, branch_id, description,
      amount_minor, currency_code, base_currency_code,
      exchange_rate_to_base, sold_at, payment_method, customer_id,
      is_temp_branch, home_branch_id
    )
    values (
      v_id, p_sale->>'workspace_type', (p_sale->>'seller_user_id')::uuid,
      (p_sale->>'seller_workspace_id')::uuid, (p_sale->>'organization_id')::uuid,
      (p_sale->>'membership_id')::uuid, (p_sale->>'branch_id')::uuid,
      p_sale->>'description', (p_sale->>'amount_minor')::bigint,
      p_sale->>'currency_code', p_sale->>'base_currency_code',
      (p_sale->>'exchange_rate_to_base')::numeric,
      (p_sale->>'sold_at')::timestamptz, nullif(p_sale->>'payment_method', ''),
      v_cust, v_temp, v_home
    );
  end if;

  if p_customer is not null then
    v_cust := (p_customer->>'id')::uuid;
    insert into public.customers (
      id, workspace_type, seller_user_id, seller_workspace_id,
      organization_id, membership_id, name, phone
    )
    values (
      v_cust, p_customer->>'workspace_type',
      (p_customer->>'seller_user_id')::uuid,
      (p_customer->>'seller_workspace_id')::uuid,
      (p_customer->>'organization_id')::uuid,
      (p_customer->>'membership_id')::uuid,
      btrim(p_customer->>'name'),
      nullif(btrim(p_customer->>'phone'), '')
    )
    on conflict (id) do update
      set name = excluded.name, phone = excluded.phone;

    update public.sales set customer_id = v_cust where id = v_id;
  end if;

  delete from public.sale_items where sale_id = v_id;

  insert into public.sale_items (
    sale_id, item_name, item_type, quantity, unit_price_minor,
    discount_minor, tax_minor, line_total_minor, currency_code
  )
  select
    v_id, x.item_name, x.item_type, x.quantity, x.unit_price_minor,
    coalesce(x.discount_minor, 0), coalesce(x.tax_minor, 0),
    x.line_total_minor, x.currency_code
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(
    item_name text, item_type text, quantity numeric,
    unit_price_minor bigint, discount_minor bigint,
    tax_minor bigint, line_total_minor bigint, currency_code text
  );

  return v_id;
end;
$function$;
