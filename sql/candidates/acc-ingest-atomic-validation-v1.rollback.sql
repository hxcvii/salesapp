-- Exact pre-candidate Production body captured read-only on 2026-12-16.
-- Rollback only after explicit approval. CREATE OR REPLACE retains existing owner/ACL.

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
  v_min int;
  r jsonb;
  n int := 0;
  v_amt numeric;
  v_no text;
  v_at timestamptz;
  v_kind text;
  v_sk text;
  v_lbl text;
  v_items jsonb;
  v_void boolean;
begin
  select * into b
    from public.acc_bridge
   where organization_id = p_org and is_active;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;

  v_min := public.staff_lock_minutes(v_k);
  if v_min > 0 then
    return jsonb_build_object('ok', false, 'locked', true, 'minutes', v_min);
  end if;

  if p_key is null or char_length(p_key) > 256 or extensions.crypt(p_key, b.key_hash) <> b.key_hash then
    perform public.staff_bump(v_k, 10);
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;

  delete from public.staff_login_fails where key = v_k;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'bad_rows');
  end if;
  if jsonb_array_length(p_rows) > 500 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  if octet_length(p_rows::text) > 1048576 then
    return jsonb_build_object('ok', false, 'error', 'payload_too_large');
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    v_no := nullif(btrim(coalesce(r->>'no', '')), '');
    if v_no is null or char_length(v_no) > 60 then continue; end if;
    v_kind := case when lower(coalesce(r->>'kind', 'sale')) = 'return' then 'return' else 'sale' end;
    v_void := coalesce(r->>'void', '') in ('true', '1');
    if v_void then
      delete from public.acc_invoices where organization_id = p_org and kind = v_kind and invoice_no = v_no;
      n := n + 1;
      continue;
    end if;
    begin
      v_amt := nullif(regexp_replace(translate(coalesce(r->>'amount', ''), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9.]', '', 'g'), '')::numeric;
    exception when others then
      v_amt := null;
    end;
    if v_amt is null then continue; end if;
    begin
      v_at := (r->>'at')::timestamptz;
    exception when others then
      v_at := now();
    end;
    if v_at is null or v_at > now() + interval '1 day' then v_at := now(); end if;
    v_lbl := nullif(btrim(coalesce(r->>'seller', '')), '');
    v_sk := app_private.acc_norm(v_lbl);
    if v_sk = '' then v_sk := '-'; v_lbl := 'بدون فروشنده'; end if;
    v_items := '[]'::jsonb;
    if jsonb_typeof(r->'items') = 'array' and jsonb_array_length(r->'items') <= 80 then
      select coalesce(jsonb_agg(jsonb_build_object(
        'n', left(coalesce(x->>'name', ''), 80),
        'q', x->'qty',
        't', round(coalesce(nullif(regexp_replace(coalesce(x->>'total', ''), '[^0-9.]', '', 'g'), '')::numeric, 0) * b.unit_factor)
      )), '[]'::jsonb)
      into v_items
      from jsonb_array_elements(r->'items') x;
    end if;
    insert into public.acc_seller_map(organization_id, ext_key, ext_label, membership_id)
    values (
      p_org, v_sk, left(v_lbl, 60),
      (
        select case when count(*) = 1 then min(m.id::text)::uuid end
        from public.organization_memberships m
        join public.profiles p on p.id = m.user_id
        where m.organization_id = p_org
          and m.status = 'approved'
          and app_private.acc_norm(p.full_name) = v_sk
      )
    )
    on conflict do nothing;
    insert into public.acc_invoices(organization_id, invoice_no, kind, invoiced_at, seller_key, amount_minor, customer, items)
    values (
      p_org, v_no, v_kind, v_at, v_sk, round(v_amt * b.unit_factor),
      left(nullif(btrim(coalesce(r->>'customer', '')), ''), 60), v_items
    )
    on conflict (organization_id, kind, invoice_no) do update
      set invoiced_at = excluded.invoiced_at,
          seller_key = excluded.seller_key,
          amount_minor = excluded.amount_minor,
          customer = excluded.customer,
          items = excluded.items,
          updated_at = now();
    n := n + 1;
  end loop;

  update public.acc_bridge set last_seen = now(), last_count = n where organization_id = p_org;
  return jsonb_build_object(
    'ok', true,
    'saved', n,
    'unmapped', coalesce(
      (select jsonb_agg(ext_label) from public.acc_seller_map where organization_id = p_org and membership_id is null),
      '[]'::jsonb
    )
  );
end
$function$;

commit;
