-- Disposable PostgreSQL contract tests for the exact Staging public.save_sale implementation.
-- Snapshot source: Staging project rrnopxckvueqiidwzjzq, read-only catalog inspection 2026-12-17.
-- Live function body MD5: a1bef2d875820960b92d71e897f5b879
--
-- The table columns and CHECK constraints below are copied from the Staging catalog.
-- FK targets, RLS policies, production triggers, JWT verification and concurrency are
-- deliberately NOT emulated here. This suite tests the RPC's own validation and
-- transaction behavior, not authorization supplied by RLS or trigger side effects.

create schema auth;

create function auth.uid()
returns uuid
language sql stable
as $uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  name text not null,
  created_at timestamptz not null default now(),
  unique (id, organization_id)
);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  workspace_type text not null,
  seller_user_id uuid,
  seller_workspace_id uuid,
  organization_id uuid,
  membership_id uuid,
  branch_id uuid,
  description text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  base_currency_code text,
  exchange_rate_to_base numeric(24,10),
  sold_at timestamptz not null default now(),
  status text not null default 'completed',
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid,
  delete_reason text,
  payment_method text check (
    payment_method is null or payment_method = any(array[
      'cash','pos','card_transfer','cheque','credit','transfer','online',
      'snapppay','digipay','tara','greenpay','torobpay','azki','other'
    ])
  ),
  customer_id uuid,
  invoice_no integer,
  invoice_issued_at timestamptz,
  is_temp_branch boolean not null default false,
  home_branch_id uuid,
  edited_at timestamptz,
  edited_by uuid,
  edit_reason text,
  invoice_rev integer not null default 0,
  constraint sales_scope_check_v2 check (
    (workspace_type = 'personal' and seller_user_id is not null
      and seller_workspace_id is not null and organization_id is null
      and membership_id is null and branch_id is null)
    or
    (workspace_type = 'organization' and seller_user_id is null
      and seller_workspace_id is null and organization_id is not null
      and membership_id is not null)
  )
);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null,
  catalog_item_id uuid,
  item_name text not null,
  item_type text not null check (item_type in ('product','service')),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_name text not null default 'عدد',
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  line_total_minor bigint not null check (line_total_minor >= 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  constraint sale_items_discount_check check (
    discount_minor::numeric <= quantity * unit_price_minor::numeric
  )
);

create table public.sale_returns (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null,
  created_by uuid not null,
  reason text,
  status text not null default 'requested'
    check (status in ('requested','approved','rejected','completed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  exchange_items jsonb,
  exchange_sale_id uuid,
  exchange_diff_minor bigint,
  unique (id, sale_id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  workspace_type text not null check (workspace_type in ('personal','organization')),
  seller_user_id uuid,
  seller_workspace_id uuid,
  organization_id uuid,
  membership_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  phone text check (phone is null or char_length(phone) <= 20),
  created_at timestamptz not null default now(),
  constraint customers_scope_chk check (
    (workspace_type = 'personal' and seller_user_id is not null
      and seller_workspace_id is not null and organization_id is null
      and membership_id is null)
    or
    (workspace_type = 'organization' and organization_id is not null
      and membership_id is not null and seller_user_id is null
      and seller_workspace_id is null)
  )
);

-- Exact Staging function body/signature from the live catalog snapshot.
create function public.save_sale(
  p_sale jsonb,
  p_items jsonb default '[]'::jsonb,
  p_customer jsonb default null::jsonb
)
returns uuid
language plpgsql
set search_path to 'pg_catalog', 'public'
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

do $fingerprint$
declare
  v_md5 text;
begin
  select md5(pg_get_functiondef('public.save_sale(jsonb,jsonb,jsonb)'::regprocedure))
    into v_md5;
  if v_md5 <> 'a1bef2d875820960b92d71e897f5b879' then
    raise exception 'Staging save_sale source drift: expected %, got %',
      'a1bef2d875820960b92d71e897f5b879', v_md5;
  end if;
end;
$fingerprint$;

create function pg_temp.expect_rejected(p_sale jsonb, p_items jsonb, p_case text)
returns void language plpgsql as $test$
begin
  begin
    perform public.save_sale(p_sale, p_items, null);
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'save_sale accepted invalid case: %', p_case;
    end if;
  end;
end;
$test$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);

-- Authentication gate.
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000001"}'::jsonb,
  '[]'::jsonb, 'unauthenticated caller'
);
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);

-- Invalid sale header and item envelope.
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000001","amount_minor":0,"currency_code":"USD","exchange_rate_to_base":1}'::jsonb,
  '[]'::jsonb, 'zero sale amount'
);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000001","amount_minor":1000,"currency_code":"US","exchange_rate_to_base":1}'::jsonb,
  '[]'::jsonb, 'invalid currency'
);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000001","amount_minor":1000,"currency_code":"USD","exchange_rate_to_base":0}'::jsonb,
  '[]'::jsonb, 'zero exchange rate'
);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000001","amount_minor":1000,"currency_code":"USD","exchange_rate_to_base":1}'::jsonb,
  '{}'::jsonb, 'items must be array'
);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000001","amount_minor":1000,"currency_code":"USD","exchange_rate_to_base":1}'::jsonb,
  (select jsonb_agg(jsonb_build_object('item_name','x','item_type','product','quantity',1,'unit_price_minor',1,'line_total_minor',1,'currency_code','USD')) from generate_series(1,31)),
  'more than 30 items'
);

-- Item field validation and total reconciliation.
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000002","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"invalid qty","amount_minor":1000,"currency_code":"USD","exchange_rate_to_base":1}'::jsonb,
  '[{"item_name":"shirt","item_type":"product","quantity":0,"unit_price_minor":1000,"line_total_minor":1000,"currency_code":"USD"}]'::jsonb,
  'zero item quantity'
);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000003","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"precision","amount_minor":1000,"currency_code":"USD","exchange_rate_to_base":1}'::jsonb,
  '[{"item_name":"shirt","item_type":"product","quantity":1.0001,"unit_price_minor":1000,"line_total_minor":1000,"currency_code":"USD"}]'::jsonb,
  'quantity precision'
);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000004","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"negative price","amount_minor":1000,"currency_code":"USD","exchange_rate_to_base":1}'::jsonb,
  '[{"item_name":"shirt","item_type":"product","quantity":1,"unit_price_minor":-1,"line_total_minor":1000,"currency_code":"USD"}]'::jsonb,
  'negative unit price'
);
select pg_temp.expect_rejected(
  '{"id":"10000000-0000-4000-8000-000000000005","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"mismatch","amount_minor":1000,"currency_code":"USD","exchange_rate_to_base":1}'::jsonb,
  '[{"item_name":"shirt","item_type":"product","quantity":1,"unit_price_minor":1000,"line_total_minor":999,"currency_code":"USD"}]'::jsonb,
  'items total differs from sale amount'
);

-- Valid detailed sale; verify persisted header and item.
select public.save_sale(
  '{"id":"20000000-0000-4000-8000-000000000001","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"shirt","amount_minor":1000,"currency_code":"USD","base_currency_code":"USD","exchange_rate_to_base":1,"sold_at":"2026-12-17T00:00:00Z"}'::jsonb,
  '[{"item_name":"shirt","item_type":"product","quantity":1,"unit_price_minor":1000,"discount_minor":0,"tax_minor":0,"line_total_minor":1000,"currency_code":"USD"}]'::jsonb
);
do $valid$
begin
  if (select count(*) from public.sales where id='20000000-0000-4000-8000-000000000001') <> 1
     or (select count(*) from public.sale_items where sale_id='20000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Valid detailed sale was not persisted';
  end if;
end;
$valid$;

-- Valid quick-entry sale with no item rows.
select public.save_sale(
  '{"id":"20000000-0000-4000-8000-000000000002","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"quick entry","amount_minor":2500,"currency_code":"IRT","base_currency_code":"IRT","exchange_rate_to_base":1,"sold_at":"2026-12-17T00:00:00Z"}'::jsonb,
  '[]'::jsonb
);

-- Valid edit replaces item rows and updates the header.
select public.save_sale(
  '{"id":"20000000-0000-4000-8000-000000000001","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"shirt edited","amount_minor":1500,"currency_code":"USD","base_currency_code":"USD","exchange_rate_to_base":1,"sold_at":"2026-12-17T00:00:00Z"}'::jsonb,
  '[{"item_name":"shirt edited","item_type":"product","quantity":1,"unit_price_minor":1500,"discount_minor":0,"tax_minor":0,"line_total_minor":1500,"currency_code":"USD"}]'::jsonb
);
do $edit$
begin
  if (select amount_minor from public.sales where id='20000000-0000-4000-8000-000000000001') <> 1500
     or (select count(*) from public.sale_items where sale_id='20000000-0000-4000-8000-000000000001') <> 1
     or (select item_name from public.sale_items where sale_id='20000000-0000-4000-8000-000000000001') <> 'shirt edited' then
    raise exception 'Valid sale edit did not replace state as expected';
  end if;
end;
$edit$;

-- Invalid edit must roll back and leave the prior sale and items untouched.
select pg_temp.expect_rejected(
  '{"id":"20000000-0000-4000-8000-000000000001","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"bad edit","amount_minor":2000,"currency_code":"USD","base_currency_code":"USD","exchange_rate_to_base":1,"sold_at":"2026-12-17T00:00:00Z"}'::jsonb,
  '[{"item_name":"shirt","item_type":"product","quantity":1,"unit_price_minor":2000,"line_total_minor":1999,"currency_code":"USD"}]'::jsonb,
  'invalid edit mismatch'
);
do $rollback$
begin
  if (select amount_minor from public.sales where id='20000000-0000-4000-8000-000000000001') <> 1500
     or (select item_name from public.sale_items where sale_id='20000000-0000-4000-8000-000000000001') <> 'shirt edited' then
    raise exception 'Rejected edit changed persisted sale state';
  end if;
end;
$rollback$;

-- Any return history blocks subsequent sale edits.
insert into public.sale_returns(sale_id,created_by,reason,status)
values ('20000000-0000-4000-8000-000000000001',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','return history','requested');

select pg_temp.expect_rejected(
  '{"id":"20000000-0000-4000-8000-000000000001","workspace_type":"personal","seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","description":"must not edit","amount_minor":1500,"currency_code":"USD","base_currency_code":"USD","exchange_rate_to_base":1,"sold_at":"2026-12-17T00:00:00Z"}'::jsonb,
  '[{"item_name":"shirt","item_type":"product","quantity":1,"unit_price_minor":1500,"line_total_minor":1500,"currency_code":"USD"}]'::jsonb,
  'edit after return history'
);

do $final$
begin
  if (select amount_minor from public.sales where id='20000000-0000-4000-8000-000000000001') <> 1500
     or (select item_name from public.sale_items where sale_id='20000000-0000-4000-8000-000000000001') <> 'shirt edited' then
    raise exception 'Blocked edit modified sale state';
  end if;
  raise notice 'PASS: save_sale exact Staging body fingerprint, auth gate, header/item validation, quick entry, create/edit, atomic rejection and return-history edit lock';
end;
$final$;


-- ---------------------------------------------------------------------------
-- Customer-reference gap reproduction against the exact Staging save_sale.
-- This block deliberately runs as the authenticated role with a minimal RLS
-- policy matching the live personal-sale insert/update boundary.
-- It demonstrates that the sales policy + customer FK do not bind the
-- referenced customer to the sale's seller_workspace_id.
-- Expected outcome for THIS reproduction suite: the cross-scope references
-- are accepted, proving the known gap. This is NOT a passing security control.
-- ---------------------------------------------------------------------------

alter table public.sales
  add constraint sales_customer_fk_test
  foreign key (customer_id) references public.customers(id);

create table public.seller_workspaces (
  id uuid primary key,
  user_id uuid not null
);

insert into public.seller_workspaces(id,user_id) values
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

insert into public.customers(
  id,workspace_type,seller_user_id,seller_workspace_id,name
) values (
  '30000000-0000-4000-8000-000000000001',
  'personal',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'foreign workspace customer'
);

insert into public.customers(
  id,workspace_type,organization_id,membership_id,name
) values (
  '30000000-0000-4000-8000-000000000002',
  'organization',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'foreign organization customer'
);

do $role$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname='authenticated') then
    create role authenticated nologin;
  end if;
end;
$role$;

alter table public.seller_workspaces enable row level security;
create policy seller_workspaces_select_test
  on public.seller_workspaces for select to authenticated
  using (user_id = auth.uid());

alter table public.sales enable row level security;
create policy sales_select_personal_test
  on public.sales for select to authenticated
  using (
    workspace_type='personal'
    and seller_user_id=auth.uid()
    and exists (
      select 1 from public.seller_workspaces w
      where w.id=sales.seller_workspace_id and w.user_id=auth.uid()
    )
  );
create policy sales_insert_personal_test
  on public.sales for insert to authenticated
  with check (
    workspace_type='personal'
    and seller_user_id=auth.uid()
    and status='completed'
    and invoice_no is null
    and invoice_issued_at is null
    and deleted_at is null
    and deleted_by is null
    and delete_reason is null
    and exists (
      select 1 from public.seller_workspaces w
      where w.id=sales.seller_workspace_id and w.user_id=auth.uid()
    )
  );
create policy sales_update_personal_test
  on public.sales for update to authenticated
  using (
    workspace_type='personal'
    and seller_user_id=auth.uid()
    and exists (
      select 1 from public.seller_workspaces w
      where w.id=sales.seller_workspace_id and w.user_id=auth.uid()
    )
  )
  with check (
    workspace_type='personal'
    and seller_user_id=auth.uid()
    and exists (
      select 1 from public.seller_workspaces w
      where w.id=sales.seller_workspace_id and w.user_id=auth.uid()
    )
  );

grant usage on schema public, auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function public.save_sale(jsonb,jsonb,jsonb) to authenticated;
grant select,insert,update on public.sales to authenticated;
grant select,insert,delete on public.sale_items to authenticated;
grant select on public.sale_returns,public.branches,public.seller_workspaces to authenticated;

select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
set role authenticated;

-- Same user, different personal workspace: the sale is authorized in workspace
-- bbbb..., but the FK points to a customer owned by workspace cccc....
select public.save_sale(
  '{"id":"40000000-0000-4000-8000-000000000001",
    "workspace_type":"personal",
    "seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    "description":"cross-workspace reference",
    "amount_minor":1000,
    "currency_code":"IRT",
    "base_currency_code":"IRT",
    "exchange_rate_to_base":1,
    "sold_at":"2026-12-17T00:00:00Z",
    "customer_id":"30000000-0000-4000-8000-000000000001"}'::jsonb,
  '[]'::jsonb,
  null
);

-- A personal sale can also reference an organization-scoped customer UUID.
select public.save_sale(
  '{"id":"40000000-0000-4000-8000-000000000002",
    "workspace_type":"personal",
    "seller_user_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "seller_workspace_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    "description":"cross-scope reference",
    "amount_minor":1000,
    "currency_code":"IRT",
    "base_currency_code":"IRT",
    "exchange_rate_to_base":1,
    "sold_at":"2026-12-17T00:00:00Z",
    "customer_id":"30000000-0000-4000-8000-000000000002"}'::jsonb,
  '[]'::jsonb,
  null
);

do $reproduced$
begin
  if not exists (
    select 1 from public.sales
    where id='40000000-0000-4000-8000-000000000001'
      and customer_id='30000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'Expected cross-workspace customer reference was not reproduced';
  end if;

  if not exists (
    select 1 from public.sales
    where id='40000000-0000-4000-8000-000000000002'
      and customer_id='30000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'Expected cross-scope customer reference was not reproduced';
  end if;

  raise notice 'KNOWN GAP REPRODUCED: authenticated save_sale accepted a customer from another personal workspace and an organization customer on a personal sale; FK and personal-sale RLS did not enforce customer/sale scope equality';
end;
$reproduced$;

reset role;
