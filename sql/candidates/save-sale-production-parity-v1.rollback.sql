-- Rollback candidate only. Do not run against hosted Production without separate approval.
-- Restores the exact Production function body captured read-only 2026-12-17.
-- Expected candidate fingerprint before rollback: a1bef2d875820960b92d71e897f5b879
-- Expected restored fingerprint: 92cfe0161e0aa8215dce8dd8d8a02d26
-- CREATE OR REPLACE preserves the existing function owner and ACL; postconditions verify them.

BEGIN;

DO $preflight$
DECLARE
  v_hash text;
BEGIN
  SELECT md5(pg_get_functiondef('public.save_sale(jsonb,jsonb,jsonb)'::regprocedure))
    INTO v_hash;
  IF v_hash <> 'a1bef2d875820960b92d71e897f5b879' THEN
    RAISE EXCEPTION 'Rollback preflight failed: expected candidate source, got %', v_hash;
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.save_sale(p_sale jsonb, p_items jsonb DEFAULT '[]'::jsonb, p_customer jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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

  IF v_hash <> '92cfe0161e0aa8215dce8dd8d8a02d26' THEN
    RAISE EXCEPTION 'Rollback fingerprint mismatch: %', v_hash;
  END IF;
  IF v_owner <> 'postgres' OR v_definer THEN
    RAISE EXCEPTION 'Rollback owner/security mode mismatch';
  END IF;
  IF NOT ('search_path=pg_catalog, public' = ANY(coalesce(v_config, ARRAY[]::text[]))) THEN
    RAISE EXCEPTION 'Rollback search_path mismatch: %', v_config;
  END IF;
  IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_oid, 'EXECUTE')
     OR has_function_privilege('anon', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Rollback EXECUTE ACL mismatch';
  END IF;
END;
$verify$;

COMMIT;
