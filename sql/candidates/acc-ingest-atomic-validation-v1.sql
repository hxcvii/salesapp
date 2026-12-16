-- Tony8 accounting bridge: strict, atomic acc_ingest validation.
-- Candidate only. Never apply to Staging or Production without explicit owner approval.
-- Preserves signature, SECURITY DEFINER, pinned search_path and existing ACLs.
-- Replaces silent per-row skips with a fail-closed exception before any invoice writes.

begin;

create or replace function public.acc_ingest(p_org uuid, p_key text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  b public.acc_bridge;
  v_k text := app_private.acc_client_key(p_org);
  v_min integer;
  r jsonb;
  x jsonb;
  v_normalized jsonb := '[]'::jsonb;
  v_items jsonb;
  v_no text;
  v_kind text;
  v_void boolean;
  v_raw text;
  v_clean text;
  v_amount numeric;
  v_scaled numeric;
  v_item_total numeric;
  v_qty numeric;
  v_at timestamptz;
  v_label text;
  v_seller_key text;
  v_customer text;
  v_item_count integer;
  v_row_no integer := 0;
  v_saved integer := 0;
begin
  select *
    into b
    from public.acc_bridge
   where organization_id = p_org
     and is_active;

  if not found or b.key_hash is null then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;

  if b.unit_factor is null or b.unit_factor not in (1, 10) then
    raise exception 'Accounting bridge has invalid unit factor';
  end if;

  v_min := public.staff_lock_minutes(v_k);
  if v_min > 0 then
    return jsonb_build_object('ok', false, 'locked', true, 'minutes', v_min);
  end if;

  if p_key is null
     or char_length(p_key) > 256
     or extensions.crypt(p_key, b.key_hash) <> b.key_hash then
    perform public.staff_bump(v_k, 10);
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'bad_rows');
  end if;

  if jsonb_array_length(p_rows) > 500 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  if octet_length(p_rows::text) > 1048576 then
    return jsonb_build_object('ok', false, 'error', 'payload_too_large');
  end if;

  -- Validation pass: build a normalized in-memory batch. No invoice or seller-map
  -- rows are written until every incoming row and item has passed validation.
  for r in
    select e.value
      from jsonb_array_elements(p_rows) with ordinality as e(value, ordinality)
     order by e.ordinality
  loop
    v_row_no := v_row_no + 1;

    if jsonb_typeof(r) <> 'object' then
      raise exception 'Invalid invoice row %: expected an object', v_row_no;
    end if;

    v_no := nullif(btrim(coalesce(r->>'no', '')), '');
    if v_no is null or char_length(v_no) > 60 then
      raise exception 'Invalid invoice number at row %', v_row_no;
    end if;

    if not (r ? 'kind') or jsonb_typeof(r->'kind') = 'null' then
      v_kind := 'sale';
    else
      v_kind := lower(btrim(r->>'kind'));
      if v_kind not in ('sale', 'return') then
        raise exception 'Invalid invoice kind at row %', v_row_no;
      end if;
    end if;

    v_void := false;
    if r ? 'void' and jsonb_typeof(r->'void') <> 'null' then
      v_raw := lower(btrim(r->>'void'));
      if v_raw in ('true', '1') then
        v_void := true;
      elsif v_raw in ('false', '0', '') then
        v_void := false;
      else
        raise exception 'Invalid void flag at row %', v_row_no;
      end if;
    end if;

    -- A void event only needs the invoice identity and a valid kind, as before.
    if v_void then
      v_normalized := v_normalized || jsonb_build_array(
        jsonb_build_object('no', v_no, 'kind', v_kind, 'void', true)
      );
      continue;
    end if;

    v_raw := translate(
      coalesce(r->>'amount', ''),
      '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
      '01234567890123456789'
    );
    v_raw := replace(v_raw, '−', '-');
    if position('(' in v_raw) > 0 or position(')' in v_raw) > 0 then
      raise exception 'Invalid invoice amount at row %', v_row_no;
    end if;
    v_raw := replace(replace(v_raw, '٫', '.'), '٬', '');
    v_clean := regexp_replace(v_raw, '[^0-9.+-]', '', 'g');

    if char_length(v_clean) = 0
       or char_length(v_clean) > 64
       or v_clean !~ '^\+?([0-9]+(\.[0-9]+)?|\.[0-9]+)$' then
      raise exception 'Invalid invoice amount at row %', v_row_no;
    end if;

    v_amount := v_clean::numeric;
    if v_amount < 0 then
      raise exception 'Negative invoice amount at row %', v_row_no;
    end if;

    v_scaled := round(v_amount * b.unit_factor);
    if v_scaled > 9223372036854775807::numeric then
      raise exception 'Invoice amount exceeds bigint range at row %', v_row_no;
    end if;

    -- Preserve the previous timestamp fallback behavior for compatibility.
    begin
      v_at := (r->>'at')::timestamptz;
    exception when others then
      v_at := now();
    end;
    if v_at is null or v_at > now() + interval '1 day' then
      v_at := now();
    end if;

    v_label := nullif(btrim(coalesce(r->>'seller', '')), '');
    v_seller_key := app_private.acc_norm(v_label);
    if v_seller_key = '' then
      v_seller_key := '-';
      v_label := 'بدون فروشنده';
    end if;

    v_customer := left(nullif(btrim(coalesce(r->>'customer', '')), ''), 60);
    v_items := '[]'::jsonb;
    v_item_count := 0;

    if r ? 'items' and jsonb_typeof(r->'items') <> 'null' then
      if jsonb_typeof(r->'items') <> 'array' then
        raise exception 'Invalid items array at row %', v_row_no;
      end if;

      if jsonb_array_length(r->'items') > 80 then
        raise exception 'Too many invoice items at row %', v_row_no;
      end if;

      for x in select value from jsonb_array_elements(r->'items') loop
        v_item_count := v_item_count + 1;
        if jsonb_typeof(x) <> 'object' then
          raise exception 'Invalid item % at invoice row %: expected an object', v_item_count, v_row_no;
        end if;

        -- Quantity remains nullable for compatibility with older accounting
        -- payloads, but a supplied value must be positive and <= 3 decimals.
        v_qty := null;
        if x ? 'qty' and jsonb_typeof(x->'qty') <> 'null' then
          v_raw := translate(
            coalesce(x->>'qty', ''),
            '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
            '01234567890123456789'
          );
          v_raw := replace(v_raw, '−', '-');
          v_clean := regexp_replace(v_raw, '[^0-9.+-]', '', 'g');
          if char_length(v_clean) = 0
             or char_length(v_clean) > 64
             or v_clean !~ '^\+?([0-9]+(\.[0-9]+)?|\.[0-9]+)$' then
            raise exception 'Invalid quantity at item % of invoice row %', v_item_count, v_row_no;
          end if;
          v_qty := v_clean::numeric;
          if v_qty <= 0 or v_qty > 9999 or v_qty <> round(v_qty, 3) then
            raise exception 'Quantity out of range at item % of invoice row %', v_item_count, v_row_no;
          end if;
        end if;

        -- Missing/blank item totals historically became zero; retain that
        -- convention, but reject malformed or negative supplied values.
        v_item_total := 0;
        if x ? 'total' and jsonb_typeof(x->'total') <> 'null'
           and btrim(coalesce(x->>'total', '')) <> '' then
          v_raw := translate(
            x->>'total',
            '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
            '01234567890123456789'
          );
          v_raw := replace(v_raw, '−', '-');
          if position('(' in v_raw) > 0 or position(')' in v_raw) > 0 then
            raise exception 'Invalid item total at item % of invoice row %', v_item_count, v_row_no;
          end if;
          v_raw := replace(replace(v_raw, '٫', '.'), '٬', '');
          v_clean := regexp_replace(v_raw, '[^0-9.+-]', '', 'g');
          if char_length(v_clean) = 0
             or char_length(v_clean) > 64
             or v_clean !~ '^\+?([0-9]+(\.[0-9]+)?|\.[0-9]+)$' then
            raise exception 'Invalid item total at item % of invoice row %', v_item_count, v_row_no;
          end if;
          v_item_total := v_clean::numeric;
          if v_item_total < 0 then
            raise exception 'Negative item total at item % of invoice row %', v_item_count, v_row_no;
          end if;
        end if;

        v_scaled := round(v_item_total * b.unit_factor);
        if v_scaled > 9223372036854775807::numeric then
          raise exception 'Item total exceeds bigint range at item % of invoice row %', v_item_count, v_row_no;
        end if;

        v_items := v_items || jsonb_build_array(
          jsonb_build_object(
            'n', left(coalesce(x->>'name', ''), 80),
            'q', v_qty,
            't', v_scaled::bigint
          )
        );
      end loop;
    end if;

    v_normalized := v_normalized || jsonb_build_array(
      jsonb_build_object(
        'no', v_no,
        'kind', v_kind,
        'void', false,
        'amount_minor', (round(v_amount * b.unit_factor))::bigint,
        'at', v_at,
        'seller_key', v_seller_key,
        'seller_label', left(v_label, 60),
        'customer', v_customer,
        'items', v_items
      )
    );
  end loop;

  -- Keep the historical lockout reset semantics, but only after the payload
  -- has passed complete validation.
  delete from public.staff_login_fails where key = v_k;

  -- Apply the validated batch. Any unexpected database error aborts the RPC
  -- transaction, so clients never receive a success for a partial batch.
  for r in select value from jsonb_array_elements(v_normalized) loop
    v_no := r->>'no';
    v_kind := r->>'kind';

    if coalesce((r->>'void')::boolean, false) then
      delete from public.acc_invoices
       where organization_id = p_org
         and kind = v_kind
         and invoice_no = v_no;
      v_saved := v_saved + 1;
      continue;
    end if;

    v_seller_key := r->>'seller_key';
    v_label := r->>'seller_label';

    insert into public.acc_seller_map(organization_id, ext_key, ext_label, membership_id)
    values (
      p_org,
      v_seller_key,
      v_label,
      (
        select case when count(*) = 1 then min(m.id::text)::uuid end
          from public.organization_memberships m
          join public.profiles p on p.id = m.user_id
         where m.organization_id = p_org
           and m.status = 'approved'
           and app_private.acc_norm(p.full_name) = v_seller_key
      )
    )
    on conflict do nothing;

    insert into public.acc_invoices(
      organization_id, invoice_no, kind, invoiced_at, seller_key,
      amount_minor, customer, items
    )
    values (
      p_org, v_no, v_kind, (r->>'at')::timestamptz, v_seller_key,
      (r->>'amount_minor')::bigint, r->>'customer', r->'items'
    )
    on conflict (organization_id, kind, invoice_no) do update
      set invoiced_at = excluded.invoiced_at,
          seller_key = excluded.seller_key,
          amount_minor = excluded.amount_minor,
          customer = excluded.customer,
          items = excluded.items,
          updated_at = now();

    v_saved := v_saved + 1;
  end loop;

  update public.acc_bridge
     set last_seen = now(),
         last_count = v_saved
   where organization_id = p_org;

  return jsonb_build_object(
    'ok', true,
    'saved', v_saved,
    'unmapped', coalesce(
      (
        select jsonb_agg(ext_label)
          from public.acc_seller_map
         where organization_id = p_org
           and membership_id is null
      ),
      '[]'::jsonb
    )
  );
end
$function$;

commit;
