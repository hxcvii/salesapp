-- Disposable PostgreSQL regression suite for acc_ingest candidate.
-- No Supabase connection, Auth users, Production/Staging records, or secrets.

create role anon nologin;
create role authenticated nologin;
create schema extensions;
create schema app_private;

create function extensions.crypt(p_password text, p_salt text)
returns text language sql immutable as $crypt$
  select p_password
$crypt$;

create function app_private.acc_client_key(p_org uuid)
returns text language sql stable as $key$
  select 'acc:test-client'
$key$;

create function app_private.acc_norm(t text)
returns text language sql immutable as $norm$
  select lower(regexp_replace(coalesce(t, ''), '[[:space:]' || chr(8204) || '._/-]+', '', 'g'))
$norm$;

create function public.staff_lock_minutes(p_key text)
returns integer language sql stable as $lock$
  select 0
$lock$;

create function public.staff_bump(p_key text, p_limit integer)
returns integer language sql as $bump$
  select p_limit
$bump$;

create table public.acc_bridge (
  organization_id uuid primary key,
  key_hash text not null,
  unit_factor integer not null,
  is_active boolean not null default true,
  last_seen timestamptz,
  last_count integer
);

create table public.staff_login_fails (
  key text primary key,
  n integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz default now()
);

create table public.profiles (
  id uuid primary key,
  full_name text
);

create table public.organization_memberships (
  id uuid primary key,
  organization_id uuid not null,
  user_id uuid not null,
  status text not null
);

create table public.acc_seller_map (
  organization_id uuid not null,
  ext_key text not null,
  ext_label text not null,
  membership_id uuid,
  unique (organization_id, ext_key)
);

create table public.acc_invoices (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  invoice_no text not null,
  kind text not null,
  invoiced_at timestamptz not null,
  seller_key text not null,
  amount_minor bigint not null,
  customer text,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (organization_id, kind, invoice_no)
);

-- Seed the pre-existing RPC signature and ACL so CREATE OR REPLACE must retain them.
create function public.acc_ingest(p_org uuid, p_key text, p_rows jsonb)
returns jsonb language sql security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $stub$ select '{}'::jsonb $stub$;
grant execute on function public.acc_ingest(uuid,text,jsonb) to anon, authenticated;

insert into public.acc_bridge(organization_id,key_hash,unit_factor)
values ('11111111-2222-3333-4444-555555555555','secret-test-key',10);

\ir ../../sql/candidates/acc-ingest-atomic-validation-v1.sql

do $acl$
begin
  if not has_function_privilege('anon','public.acc_ingest(uuid,text,jsonb)','EXECUTE')
     or not has_function_privilege('authenticated','public.acc_ingest(uuid,text,jsonb)','EXECUTE') then
    raise exception 'CREATE OR REPLACE changed the existing acc_ingest execute ACL';
  end if;
  if not (
    select p.prosecdef
       and p.proconfig @> array['search_path=pg_catalog, public, extensions']
      from pg_proc p
     where p.oid='public.acc_ingest(uuid,text,jsonb)'::regprocedure
  ) then
    raise exception 'SECURITY DEFINER or pinned search_path invariant failed';
  end if;
end
$acl$;

create function pg_temp.expect_rejected(p_rows jsonb, p_label text)
returns void language plpgsql as $expect$
begin
  begin
    perform public.acc_ingest(
      '11111111-2222-3333-4444-555555555555',
      'secret-test-key',
      p_rows
    );
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'Candidate accepted invalid payload: %', p_label;
    end if;
  end;
end
$expect$;

do $valid$
declare result jsonb;
begin
  result := public.acc_ingest(
    '11111111-2222-3333-4444-555555555555',
    'secret-test-key',
    '[
      {"no":"INV-1","kind":"sale","amount":"۱۲۳۴","seller":"Ali","items":[{"name":"shirt","qty":1.25,"total":"12.50"}]},
      {"no":"RET-1","kind":"return","amount":"20","seller":"Ali","items":[]}
    ]'::jsonb
  );

  if result->>'ok' <> 'true' or (result->>'saved')::integer <> 2 then
    raise exception 'Valid batch was not accepted: %', result;
  end if;

  if (select amount_minor from public.acc_invoices where invoice_no='INV-1') <> 12340 then
    raise exception 'Persian-digit amount conversion or unit scaling failed';
  end if;

  if (select kind from public.acc_invoices where invoice_no='RET-1') <> 'return' then
    raise exception 'Valid return kind was not preserved';
  end if;

  if (select items->0->>'q' from public.acc_invoices where invoice_no='INV-1') <> '1.25'
     or (select (items->0->>'t')::bigint from public.acc_invoices where invoice_no='INV-1') <> 125 then
    raise exception 'Item quantity/total normalization failed';
  end if;
end
$valid$;

select pg_temp.expect_rejected('[{"no":"NEG","amount":"-50"}]'::jsonb,'negative invoice amount');
select pg_temp.expect_rejected('[{"no":"NEG-UNICODE","amount":"−50"}]'::jsonb,'unicode negative invoice amount');
select pg_temp.expect_rejected('[{"no":"NEG-PARENS","amount":"(50)"}]'::jsonb,'accounting-parentheses negative amount');
select pg_temp.expect_rejected('[{"no":"BAD","amount":"12-3"}]'::jsonb,'malformed invoice amount');
select pg_temp.expect_rejected('[{"no":"BAD-KIND","kind":"refund","amount":"10"}]'::jsonb,'unknown invoice kind');
select pg_temp.expect_rejected('[{"no":"BAD-VOID","void":"perhaps"}]'::jsonb,'invalid void flag');
select pg_temp.expect_rejected('[{"no":"BAD-QTY","amount":"10","items":[{"qty":0,"total":"1"}]}]'::jsonb,'zero quantity');
select pg_temp.expect_rejected('[{"no":"BAD-QTY","amount":"10","items":[{"qty":1.0001,"total":"1"}]}]'::jsonb,'quantity precision');
select pg_temp.expect_rejected('[{"no":"BAD-QTY","amount":"10","items":[{"qty":-1,"total":"1"}]}]'::jsonb,'negative quantity');
select pg_temp.expect_rejected('[{"no":"BAD-TOTAL","amount":"10","items":[{"qty":1,"total":"-1"}]}]'::jsonb,'negative item total');
select pg_temp.expect_rejected('[{"no":"BAD-TOTAL-UNICODE","amount":"10","items":[{"qty":1,"total":"−1"}]}]'::jsonb,'unicode negative item total');
select pg_temp.expect_rejected('[{"no":"BAD-TOTAL","amount":"10","items":[{"qty":1,"total":"12-3"}]}]'::jsonb,'malformed item total');
select pg_temp.expect_rejected('[{"no":"BAD-ITEMS","amount":"10","items":{}}]'::jsonb,'non-array items');
select pg_temp.expect_rejected('[{"no":"BAD-ITEM","amount":"10","items":[1]}]'::jsonb,'non-object item');
select pg_temp.expect_rejected('[{}]'::jsonb,'missing invoice number');
select pg_temp.expect_rejected('[1]'::jsonb,'non-object invoice row');

do $atomic$
begin
  begin
    perform public.acc_ingest(
      '11111111-2222-3333-4444-555555555555',
      'secret-test-key',
      '[{"no":"ATOMIC-VALID","amount":"10"},{"no":"ATOMIC-BAD","kind":"unknown","amount":"20"}]'::jsonb
    );
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'Mixed valid/invalid batch was not rejected';
    end if;
  end;

  if exists(select 1 from public.acc_invoices where invoice_no='ATOMIC-VALID') then
    raise exception 'Valid prefix of rejected batch was partially persisted';
  end if;
end
$atomic$;

do $bounds$
declare rows jsonb;
begin
  select jsonb_agg(jsonb_build_object('no','N-'||g,'amount','1'))
    into rows
    from generate_series(1,501) g;
  if public.acc_ingest('11111111-2222-3333-4444-555555555555','secret-test-key',rows)->>'error' <> 'too_many' then
    raise exception '501-row batch was not rejected by the batch cap';
  end if;

  rows := jsonb_build_array(jsonb_build_object('no','BIG','amount','1','customer',repeat('x',1049000)));
  if public.acc_ingest('11111111-2222-3333-4444-555555555555','secret-test-key',rows)->>'error' <> 'payload_too_large' then
    raise exception 'Oversized payload was not rejected';
  end if;

  if public.acc_ingest('11111111-2222-3333-4444-555555555555','secret-test-key','{}'::jsonb)->>'error' <> 'bad_rows' then
    raise exception 'Non-array top-level payload did not return bad_rows';
  end if;
end
$bounds$;

do $items_cap$
declare items jsonb;
begin
  select jsonb_agg(jsonb_build_object('name','item','qty',1,'total','1'))
    into items
    from generate_series(1,81);
  perform pg_temp.expect_rejected(
    jsonb_build_array(jsonb_build_object('no','TOO-MANY-ITEMS','amount','100','items',items)),
    '81 invoice items'
  );
end
$items_cap$;

do $idempotency$
declare result jsonb;
begin
  perform public.acc_ingest(
    '11111111-2222-3333-4444-555555555555','secret-test-key',
    '[{"no":"UPSERT-1","amount":"10"}]'::jsonb
  );
  result := public.acc_ingest(
    '11111111-2222-3333-4444-555555555555','secret-test-key',
    '[{"no":"UPSERT-1","amount":"25"}]'::jsonb
  );
  if (select count(*) from public.acc_invoices where invoice_no='UPSERT-1') <> 1
     or (select amount_minor from public.acc_invoices where invoice_no='UPSERT-1') <> 250 then
    raise exception 'Existing invoice upsert/idempotency behavior changed';
  end if;
  if result->>'ok' <> 'true' then
    raise exception 'Idempotent upsert returned failure';
  end if;
end
$idempotency$;

do $void$
declare result jsonb;
begin
  result := public.acc_ingest(
    '11111111-2222-3333-4444-555555555555','secret-test-key',
    '[{"no":"UPSERT-1","kind":"sale","void":true}]'::jsonb
  );
  if result->>'ok' <> 'true'
     or exists(select 1 from public.acc_invoices where invoice_no='UPSERT-1') then
    raise exception 'Valid void event did not delete the matching invoice';
  end if;
end
$void$;

do $done$ begin raise notice 'PASS: acc_ingest strict validation, atomic batch, bounds, ACL, upsert and void behavior'; end $done$;
