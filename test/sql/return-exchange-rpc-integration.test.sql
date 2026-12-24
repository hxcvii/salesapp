-- Disposable integration contract fixture for Staging request_return/exchange_sale.
-- Source snapshot: Staging project rrnopxckvueqiidwzjzq, read-only catalog inspection 2026-12-17.
-- This fixture reproduces the relevant tables, FK/check constraints, auth identity,
-- authorization helpers, RPC bodies, and return amount/quantity triggers.
-- External push delivery and general audit logging are intentionally omitted.
-- No hosted database or user data is used.

create schema auth;
create schema app_private;

create table auth.users (id uuid primary key);

create function auth.uid()
returns uuid language sql stable
as $uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;

create table public.organizations (
  id uuid primary key
);

create table public.organization_memberships (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'seller'
    check (role in ('seller','branch_manager','area_manager','organization_admin','accountant')),
  status text not null default 'pending'
    check (status in ('pending','approved','suspended','rejected')),
  unique (id, organization_id),
  unique (organization_id, user_id)
);

create table public.branches (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  unique (id, organization_id)
);

create table public.membership_branches (
  membership_id uuid not null,
  organization_id uuid not null,
  branch_id uuid not null,
  primary key (membership_id, organization_id, branch_id),
  foreign key (membership_id, organization_id)
    references public.organization_memberships(id, organization_id) on delete cascade,
  foreign key (branch_id, organization_id)
    references public.branches(id, organization_id) on delete cascade
);

create table public.sales (
  id uuid primary key,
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
  payment_method text,
  customer_id uuid,
  is_temp_branch boolean not null default false,
  home_branch_id uuid,
  constraint sales_scope_check_v2 check (
    (workspace_type = 'personal' and seller_user_id is not null
      and seller_workspace_id is not null and organization_id is null
      and membership_id is null and branch_id is null)
    or
    (workspace_type = 'organization' and seller_user_id is null
      and seller_workspace_id is null and organization_id is not null
      and membership_id is not null)
  ),
  constraint sales_membership_fk_v2
    foreign key (membership_id, organization_id)
    references public.organization_memberships(id, organization_id),
  constraint sales_branch_fk_v2
    foreign key (branch_id, organization_id)
    references public.branches(id, organization_id)
);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  item_name text not null,
  item_type text not null check (item_type in ('product','service')),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  line_total_minor bigint not null check (line_total_minor >= 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  unique (id, sale_id),
  check (discount_minor::numeric <= quantity * unit_price_minor::numeric)
);

create table public.sale_returns (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  created_by uuid not null references auth.users(id),
  reason text,
  status text not null default 'requested'
    check (status in ('requested','approved','rejected','completed')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  exchange_items jsonb,
  exchange_sale_id uuid references public.sales(id) on delete set null,
  exchange_diff_minor bigint,
  unique (id, sale_id)
);

create table public.sale_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null,
  sale_id uuid not null,
  sale_item_id uuid,
  item_name text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_refund_minor bigint not null check (unit_refund_minor >= 0),
  refund_total_minor bigint not null check (refund_total_minor >= 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  foreign key (return_id, sale_id)
    references public.sale_returns(id, sale_id),
  foreign key (sale_item_id, sale_id)
    references public.sale_items(id, sale_id),
  unique (return_id, sale_item_id)
);

create function app_private.can_access_org_branch(p_org_id uuid, p_branch_id uuid)
returns boolean language sql stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
            SELECT EXISTS (
                    SELECT 1
                            FROM public.organization_memberships m
                                    WHERE m.organization_id = p_org_id
                                              AND m.user_id = auth.uid()
                                                        AND m.status = 'approved'
                                                                  AND (
                                                                                m.role = 'organization_admin'
                                                                                              OR (
                                                                                                                m.role IN ('branch_manager', 'area_manager')
                                                                                                                                  AND p_branch_id IS NOT NULL
                                                                                                                                                    AND EXISTS (
                                                                                                                                                                          SELECT 1
                                                                                                                                                                                                FROM public.membership_branches mb
                                                                                                                                                                                                                      WHERE mb.membership_id = m.id
                                                                                                                                                                                                                                              AND mb.organization_id = p_org_id
                                                                                                                                                                                                                                                                      AND mb.branch_id = p_branch_id
                                                                                                                                                                                                                                                                                        )
                                                                                                                                                                                                                                                                                                      )
                                                                                                                                                                                                                                                                                                                )
                                                                                                                                                                                                                                                                                                                    );
$function$;

create function app_private._return_auth(p_sale_id uuid)
returns text language plpgsql stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare s public.sales%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into s from public.sales where id = p_sale_id and status = 'completed';
  if not found then raise exception 'Sale not found'; end if;
  if s.workspace_type = 'personal' then
    if s.seller_user_id = auth.uid() then return 'self'; end if;
  else
    if app_private.can_access_org_branch(s.organization_id, s.branch_id) then return 'manager'; end if;
    if exists (select 1 from public.organization_memberships m where m.id = s.membership_id and m.user_id = auth.uid() and m.status = 'approved') then return 'seller'; end if;
  end if;
  raise exception 'Not authorized';
end
$function$;

create function app_private._validate_return_payload(p_sale_id uuid, p_items jsonb)
returns void language plpgsql
set search_path to ''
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

create function app_private.check_return_amount()
returns trigger language plpgsql security definer
set search_path to ''
as $function$
BEGIN
    IF NEW.refund_total_minor <>
           ROUND(NEW.quantity * NEW.unit_refund_minor)::BIGINT THEN
                   RAISE EXCEPTION 'Refund amount does not match quantity and unit amount';
                       END IF;

                           RETURN NEW;
                           END;
$function$;

create function app_private.check_return_quantity()
returns trigger language plpgsql security definer
set search_path to ''
as $function$
declare v_sold numeric(14,3); v_returned numeric(14,3); v_amt bigint; v_ret bigint;
begin
  if new.sale_item_id is null then
    select s.amount_minor into v_amt from public.sales s where s.id = new.sale_id for update;
    if not found then raise exception 'Sale not found'; end if;
    select coalesce(sum(ri.refund_total_minor),0) into v_ret from public.sale_return_items ri
      join public.sale_returns r on r.id = ri.return_id
      where ri.sale_id = new.sale_id and r.status in ('requested','approved','completed') and ri.id is distinct from new.id;
    if v_ret + new.refund_total_minor > v_amt then raise exception 'Refund exceeds sale amount'; end if;
    return new;
  end if;
  select si.quantity into v_sold from public.sale_items si where si.id = new.sale_item_id and si.sale_id = new.sale_id for update;
  if not found then raise exception 'Sale item not found'; end if;
  select coalesce(sum(ri.quantity),0) into v_returned from public.sale_return_items ri
    join public.sale_returns r on r.id = ri.return_id
    where ri.sale_item_id = new.sale_item_id and r.status in ('requested','approved','completed') and ri.id is distinct from new.id;
  if v_returned + new.quantity > v_sold then raise exception 'Return quantity exceeds sold quantity'; end if;
  return new;
end
$function$;

create trigger trg_check_return_amount
before insert or update on public.sale_return_items
for each row execute function app_private.check_return_amount();

create trigger trg_check_return_quantity
before insert on public.sale_return_items
for each row execute function app_private.check_return_quantity();

create function public.request_return(p_sale_id uuid, p_reason text, p_items jsonb)
returns uuid language plpgsql security definer
set search_path to 'pg_catalog', 'public'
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

create function app_private._exchange_apply(p_return uuid)
returns uuid language plpgsql security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare r public.sale_returns%rowtype; s public.sales%rowtype; v_new uuid := gen_random_uuid(); v_total bigint; v_refund bigint; v_desc text;
begin
  select * into r from public.sale_returns where id = p_return for update;
  if not found or r.exchange_items is null then return null; end if;
  if r.exchange_sale_id is not null then return r.exchange_sale_id; end if;
  if r.status not in ('approved','completed') then raise exception 'Return not approved'; end if;
  select * into s from public.sales where id = r.sale_id;
  select coalesce(sum(x.line_total_minor),0) into v_total from jsonb_to_recordset(r.exchange_items) as x(line_total_minor bigint);
  select coalesce(sum(refund_total_minor),0) into v_refund from public.sale_return_items where return_id = r.id;
  select string_agg(x.item_name, '، ') into v_desc from jsonb_to_recordset(r.exchange_items) as x(item_name text);
  insert into public.sales (id, workspace_type, seller_user_id, seller_workspace_id, organization_id, membership_id, branch_id, description, amount_minor,
      currency_code, base_currency_code, exchange_rate_to_base, sold_at, payment_method, customer_id, is_temp_branch, home_branch_id)
    values (v_new, s.workspace_type, s.seller_user_id, s.seller_workspace_id, s.organization_id, s.membership_id, s.branch_id, left('تعویض: ' || coalesce(v_desc,''), 120), v_total,
      s.currency_code, s.base_currency_code, s.exchange_rate_to_base, now(), s.payment_method, s.customer_id, s.is_temp_branch, s.home_branch_id);
  insert into public.sale_items (sale_id,item_name,item_type,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor,currency_code)
    select v_new, x.item_name, coalesce(x.item_type,'product'), x.quantity, x.unit_price_minor, 0, 0, x.line_total_minor, s.currency_code
    from jsonb_to_recordset(r.exchange_items) as x(item_name text,item_type text,quantity numeric,unit_price_minor bigint,line_total_minor bigint);
  update public.sale_returns set exchange_sale_id = v_new, exchange_diff_minor = v_total - v_refund where id = r.id;
  return v_new;
end
$function$;

create function public.exchange_sale(p_sale_id uuid, p_return_items jsonb, p_new_items jsonb, p_reason text)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog', 'public'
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

-- Source fingerprints prevent a future Staging change from silently invalidating this fixture.
do $fingerprints$
declare v text;
begin
  select md5(pg_get_functiondef('app_private._return_auth(uuid)'::regprocedure)) into v;
  if v <> '5d12dfab3b29d1020f3687577a96b66b' then raise exception 'return auth source drift: %',v; end if;
  select md5(pg_get_functiondef('app_private._validate_return_payload(uuid,jsonb)'::regprocedure)) into v;
  if v <> '0ce3b5223eb97fcb34e124e5f4c7a2ef' then raise exception 'return validator source drift: %',v; end if;
  select md5(pg_get_functiondef('public.request_return(uuid,text,jsonb)'::regprocedure)) into v;
  if v <> '9273c0c07c0b1c05a639b25b07ec76eb' then raise exception 'request_return source drift: %',v; end if;
  select md5(pg_get_functiondef('public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure)) into v;
  if v <> 'c267d760a2bc2e1401ae5400034835a0' then raise exception 'exchange_sale source drift: %',v; end if;
  select md5(pg_get_functiondef('app_private._exchange_apply(uuid)'::regprocedure)) into v;
  if v <> 'eb52a86cf1316e986b8f9464bef70654' then raise exception '_exchange_apply source drift: %',v; end if;
  select md5(pg_get_functiondef('app_private.check_return_amount()'::regprocedure)) into v;
  if v <> '41b7e4073628fe9c334a2fe98097a138' then raise exception 'check_return_amount source drift: %',v; end if;
  select md5(pg_get_functiondef('app_private.check_return_quantity()'::regprocedure)) into v;
  if v <> 'e99c90ffbbce75cfdf639d9522dd4743' then raise exception 'check_return_quantity source drift: %',v; end if;
  select md5(pg_get_functiondef('app_private.can_access_org_branch(uuid,uuid)'::regprocedure)) into v;
  if v <> '96bb8f3f2bc333d1cba3130bea7c1bf5' then raise exception 'can_access_org_branch source drift: %',v; end if;
end;
$fingerprints$;

-- Deterministic disposable identities and organization.
insert into auth.users(id) values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.organizations(id) values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
insert into public.organization_memberships(id,organization_id,user_id,role,status) values
('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','seller','approved'),
('ffffffff-ffff-4fff-8fff-ffffffffffff','dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','organization_admin','approved'),
('11111111-1111-4111-8111-111111111111','dddddddd-dddd-4ddd-8ddd-dddddddddddd','cccccccc-cccc-4ccc-8ccc-cccccccccccc','seller','suspended');

-- Three completed organization sales: detailed return, exchange, and quick-entry.
insert into public.sales(id,workspace_type,organization_id,membership_id,description,amount_minor,currency_code,base_currency_code,exchange_rate_to_base)
values
('20000000-0000-4000-8000-000000000001','organization','dddddddd-dddd-4ddd-8ddd-dddddddddddd','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','shirt',2000,'IRT','IRT',1),
('20000000-0000-4000-8000-000000000002','organization','dddddddd-dddd-4ddd-8ddd-dddddddddddd','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','coat',3000,'IRT','IRT',1),
('20000000-0000-4000-8000-000000000003','organization','dddddddd-dddd-4ddd-8ddd-dddddddddddd','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','quick sale',5000,'IRT','IRT',1);

insert into public.sale_items(id,sale_id,item_name,item_type,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor,currency_code)
values
('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','shirt','product',2,1000,0,0,2000,'IRT'),
('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','coat','product',2,1500,0,0,3000,'IRT');

-- Manager can process organization returns; unauthorized/suspended actors cannot.
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);

create function pg_temp.expect_return_rejected(p_sale uuid,p_reason text,p_items jsonb,p_case text)
returns void language plpgsql as $test$
begin
  begin
    perform public.request_return(p_sale,p_reason,p_items);
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm='TEST_EXPECTED_REJECTION' then raise exception 'request_return accepted invalid case: %',p_case; end if;
  end;
end;
$test$;

create function pg_temp.expect_exchange_rejected(p_sale uuid,p_return jsonb,p_new jsonb,p_reason text,p_case text)
returns void language plpgsql as $test$
begin
  begin
    perform public.exchange_sale(p_sale,p_return,p_new,p_reason);
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm='TEST_EXPECTED_REJECTION' then raise exception 'exchange_sale accepted invalid case: %',p_case; end if;
  end;
end;
$test$;

-- Atomic rejection: one valid and one invalid line must create no partial return.
select pg_temp.expect_return_rejected(
 '20000000-0000-4000-8000-000000000001','mixed invalid',
 '[{"sale_item_id":"30000000-0000-4000-8000-000000000001","quantity":1,"unit_refund_minor":1000},{"sale_item_id":"30000000-0000-4000-8000-000000000001","quantity":-1,"unit_refund_minor":1000}]'::jsonb,
 'mixed valid/invalid lines'
);
do $atomic_return$
begin
 if exists(select 1 from public.sale_returns where sale_id='20000000-0000-4000-8000-000000000001') then
   raise exception 'Rejected mixed return left a header behind';
 end if;
end;
$atomic_return$;

-- A foreign sale-item UUID is rejected before any row is written.
select pg_temp.expect_return_rejected(
 '20000000-0000-4000-8000-000000000001','foreign item',
 '[{"sale_item_id":"30000000-0000-4000-8000-000000000002","quantity":1,"unit_refund_minor":1000}]'::jsonb,
 'foreign sale item'
);

-- Unauthorized and suspended memberships cannot create returns.
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
select pg_temp.expect_return_rejected(
 '20000000-0000-4000-8000-000000000001','suspended',
 '[{"sale_item_id":"30000000-0000-4000-8000-000000000001","quantity":1,"unit_refund_minor":1000}]'::jsonb,
 'suspended member'
);
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);

-- Valid detailed return: manager path creates an approved header and one line.
select public.request_return(
 '20000000-0000-4000-8000-000000000001','approved detailed return',
 '[{"sale_item_id":"30000000-0000-4000-8000-000000000001","quantity":1,"unit_refund_minor":1000}]'::jsonb
);
do $valid_return$
begin
 if (select count(*) from public.sale_returns where sale_id='20000000-0000-4000-8000-000000000001' and status='approved') <> 1
    or (select count(*) from public.sale_return_items where sale_id='20000000-0000-4000-8000-000000000001') <> 1 then
   raise exception 'Valid detailed return did not persist as one approved request';
 end if;
end;
$valid_return$;

-- Quantity trigger prevents cumulative return above sold quantity and transaction rolls back.
select pg_temp.expect_return_rejected(
 '20000000-0000-4000-8000-000000000001','excess quantity',
 '[{"sale_item_id":"30000000-0000-4000-8000-000000000001","quantity":2,"unit_refund_minor":1000}]'::jsonb,
 'cumulative returned quantity exceeds sold quantity'
);
do $quantity_rollback$
begin
 if (select count(*) from public.sale_returns where sale_id='20000000-0000-4000-8000-000000000001') <> 1 then
   raise exception 'Rejected excess return left a partial return header';
 end if;
end;
$quantity_rollback$;

-- Quick-entry sale uses exactly one aggregate line and is bounded by sale amount.
select public.request_return(
 '20000000-0000-4000-8000-000000000003','quick aggregate',
 '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":2000}]'::jsonb
);
select pg_temp.expect_return_rejected(
 '20000000-0000-4000-8000-000000000003','quick over amount',
 '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":4000}]'::jsonb,
 'quick return exceeds sale amount'
);

-- Invalid return payload for exchange is rejected atomically before header creation.
select pg_temp.expect_exchange_rejected(
 '20000000-0000-4000-8000-000000000002',
 '[{"sale_item_id":"30000000-0000-4000-8000-000000000002","quantity":1,"unit_refund_minor":1500},{"sale_item_id":"30000000-0000-4000-8000-000000000002","quantity":0,"unit_refund_minor":1500}]'::jsonb,
 '[{"item_name":"new coat","item_type":"product","quantity":1,"unit_price_minor":2000}]'::jsonb,
 'invalid exchange',
 'mixed invalid return lines'
);
do $atomic_exchange$
begin
 if exists(select 1 from public.sale_returns where sale_id='20000000-0000-4000-8000-000000000002') then
   raise exception 'Rejected exchange left a return header behind';
 end if;
end;
$atomic_exchange$;

-- Valid manager exchange creates approved return, return item, and replacement sale/item.
do $exchange_result$
declare v jsonb; v_new uuid; v_ret uuid;
begin
 v := public.exchange_sale(
   '20000000-0000-4000-8000-000000000002',
   '[{"sale_item_id":"30000000-0000-4000-8000-000000000002","quantity":1,"unit_refund_minor":1500}]'::jsonb,
   '[{"item_name":"new coat","item_type":"product","quantity":1,"unit_price_minor":2000}]'::jsonb,
   'size exchange'
 );
 v_new := (v->>'new_sale_id')::uuid;
 v_ret := (v->>'return_id')::uuid;
 if v_new is null or v_ret is null then raise exception 'Exchange did not return linked IDs'; end if;
 if (v->>'status') <> 'approved' or (v->>'refund_minor')::bigint <> 1500
    or (v->>'new_total_minor')::bigint <> 2000 or (v->>'diff_minor')::bigint <> 500 then
   raise exception 'Exchange result amounts/status incorrect: %',v;
 end if;
 if not exists(select 1 from public.sales where id=v_new and amount_minor=2000)
    or not exists(select 1 from public.sale_items where sale_id=v_new and item_name='new coat' and line_total_minor=2000)
    or not exists(select 1 from public.sale_returns where id=v_ret and exchange_sale_id=v_new and exchange_diff_minor=500)
    or not exists(select 1 from public.sale_return_items where return_id=v_ret and sale_item_id='30000000-0000-4000-8000-000000000002') then
   raise exception 'Exchange transaction did not persist linked return/replacement rows';
 end if;
end;
$exchange_result$;

do $done$
begin
 raise notice 'PASS: request_return/exchange_sale Staging snapshots, auth helper, FK graph, atomic malformed-batch rejection, foreign item rejection, suspended member denial, quantity/amount triggers, quick-sale aggregate, and exchange replacement transaction';
end;
$done$;
