-- Candidate only. Do not run against hosted Production or Staging without separate approval.
-- Target: public.save_sale(jsonb,jsonb,jsonb)
-- Production source fingerprint observed read-only 2026-12-17:
--   92cfe0161e0aa8215dce8dd8d8a02d26
-- Staging validated source fingerprint observed read-only 2026-12-17:
--   a1bef2d875820960b92d71e897f5b879
-- This promotes the exact Staging body; it does not change grants, policies, triggers, or table schema.

BEGIN;

DO $preflight$
DECLARE
  v_oid oid;
  v_hash text;
BEGIN
  v_oid := to_regprocedure('public.save_sale(jsonb,jsonb,jsonb)');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'Expected public.save_sale(jsonb,jsonb,jsonb) is missing';
  END IF;
  SELECT md5(pg_get_functiondef(v_oid)) INTO v_hash;
  IF v_hash <> '92cfe0161e0aa8215dce8dd8d8a02d26' THEN
    RAISE EXCEPTION 'Production source drift: expected %, got %',
      '92cfe0161e0aa8215dce8dd8d8a02d26', v_hash;
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.save_sale(p_sale jsonb, p_items jsonb DEFAULT '[]'::jsonb, p_customer jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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

DO $verify$
DECLARE
  v_oid oid := 'public.save_sale(jsonb,jsonb,jsonb)'::regprocedure;
  v_hash text;
  v_owner text;
  v_definer boolean;
  v_config text[];
BEGIN
  SELECT md5(pg_get_functiondef(v_oid)),
         pg_get_userbyid(proowner),
         prosecdef,
         proconfig
    INTO v_hash, v_owner, v_definer, v_config
  FROM pg_proc WHERE oid = v_oid;

  IF v_hash <> 'a1bef2d875820960b92d71e897f5b879' THEN
    RAISE EXCEPTION 'save_sale candidate fingerprint mismatch: %', v_hash;
  END IF;
  IF v_owner <> 'postgres' OR v_definer THEN
    RAISE EXCEPTION 'save_sale owner/security mode changed unexpectedly';
  END IF;
  IF NOT ('search_path=pg_catalog, public' = ANY(coalesce(v_config, ARRAY[]::text[]))) THEN
    RAISE EXCEPTION 'save_sale search_path changed unexpectedly: %', v_config;
  END IF;
  IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_oid, 'EXECUTE')
     OR has_function_privilege('anon', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'save_sale EXECUTE ACL does not match expected least-privilege boundary';
  END IF;
END;
$verify$;

COMMIT;
