-- Schema-faithful disposable PostgreSQL regression suite for acc_ingest candidate.
-- Catalog snapshot verified against Production and Staging on 2026-12-16.
-- This is an isolated fixture: it creates no Supabase connection, Auth users,
-- production records, credentials, or external integrations.
-- Unrelated profile/membership trigger bodies are inert stubs; trigger shape
-- and timing are preserved because their real side effects are outside this RPC.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema extensions;
create schema app_private;
create schema auth;

create extension pgcrypto with schema extensions;

create table auth.users (
  id uuid primary key
);

create function auth.uid()
returns uuid language sql stable
as $uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;

-- Minimal referenced parent table: only the referenced id contract is needed.
create table public.organizations (
  id uuid primary key
);

-- No-op stand-ins preserve the real trigger names/events without importing
-- unrelated workspace, push, or profile-guard behavior into this test.
create function public.handle_new_profile_workspace()
returns trigger language plpgsql as $trigger$
begin
  return new;
end
$trigger$;

create function app_private.profile_name_guard()
returns trigger language plpgsql as $trigger$
begin
  return new;
end
$trigger$;

create function app_private.trg_push_membership()
returns trigger language plpgsql as $trigger$
begin
  return new;
end
$trigger$;

-- Actual Production/Staging profiles shape and constraints.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  avatar text,
  name_changed_at timestamptz,
  constraint profiles_avatar_chk
    check (avatar is null or (char_length(avatar) <= 80000 and avatar like 'data:image/jpeg;base64,%'))
);
alter table public.profiles enable row level security;
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
create trigger on_profile_created_workspace
  after insert on public.profiles
  for each row execute function public.handle_new_profile_workspace();
create trigger profiles_name_guard
  before update on public.profiles
  for each row execute function app_private.profile_name_guard();

-- Actual Production/Staging organization_memberships shape, constraints,
-- relevant indexes, RLS policy and trigger signature.
create table public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'seller',
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  leaderboard_access boolean not null default false,
  constraint organization_memberships_organization_id_user_id_key unique (organization_id, user_id),
  constraint organization_memberships_role_check
    check (role = any (array['seller','branch_manager','area_manager','organization_admin','accountant'])),
  constraint organization_memberships_status_check
    check (status = any (array['pending','approved','suspended','rejected']))
);
create unique index idx_memberships_id_org on public.organization_memberships(id, organization_id);
create index idx_memberships_org on public.organization_memberships(organization_id);
create index idx_memberships_user on public.organization_memberships(user_id);
create unique index memberships_id_org_uq on public.organization_memberships(id, organization_id);
alter table public.organization_memberships enable row level security;
create policy memberships_select_own on public.organization_memberships
  for select to authenticated using (user_id = (select auth.uid()));
create trigger push_membership
  after insert or update of status on public.organization_memberships
  for each row execute function app_private.trg_push_membership();

-- Actual accounting bridge table shape and constraints.
create table public.acc_bridge (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  key_hash text not null,
  key_hint text,
  source_name text not null default 'حسابداری',
  unit_factor integer not null default 1,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  last_count integer not null default 0,
  constraint acc_bridge_unit_factor_check check (unit_factor = any (array[1,10]))
);
alter table public.acc_bridge enable row level security;

-- Actual Production/Staging lockout table shape.
create table public.staff_login_fails (
  key text primary key,
  n integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.staff_login_fails enable row level security;

-- Actual accounting invoice schema: id is UUID (not BIGINT), with live checks.
create table public.acc_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_no text not null,
  kind text not null default 'sale',
  invoiced_at timestamptz not null,
  seller_key text not null,
  amount_minor bigint not null,
  customer text,
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint acc_invoices_amount_minor_check check (amount_minor >= 0),
  constraint acc_invoices_kind_check check (kind = any (array['sale','return'])),
  constraint acc_invoices_organization_id_kind_invoice_no_key
    unique (organization_id, kind, invoice_no)
);
create index acc_invoices_org_time on public.acc_invoices(organization_id, invoiced_at desc);
alter table public.acc_invoices enable row level security;

-- Actual seller-map schema, primary key and foreign keys.
create table public.acc_seller_map (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ext_key text not null,
  ext_label text not null,
  membership_id uuid references public.organization_memberships(id) on delete set null,
  constraint acc_seller_map_pkey primary key (organization_id, ext_key)
);
alter table public.acc_seller_map enable row level security;

-- Supabase service role has table access; anon/authenticated do not receive
-- direct table privileges for these private accounting/lockout tables.
grant all on public.acc_bridge, public.acc_invoices, public.acc_seller_map,
  public.staff_login_fails, public.profiles, public.organization_memberships
  to service_role;
grant insert, select, update on public.profiles to authenticated;
grant select on public.organization_memberships to authenticated;

-- Exact helper behavior from the live catalog snapshot.
create function app_private.acc_client_key(p_org uuid)
returns text language plpgsql stable
set search_path to 'pg_catalog'
as $key$
declare
  h jsonb;
  ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    h := null;
  end;

  ip := nullif(btrim(coalesce(h->>'cf-connecting-ip', '')), '');
  if ip is null then
    ip := nullif(btrim(coalesce(h->>'x-real-ip', '')), '');
  end if;

  if p_org is null then return null; end if;
  if ip is null or length(ip) > 64 or ip ~ '[,[:space:]]' then
    return 'acc:' || p_org::text || ':noip';
  end if;

  begin
    ip := host(ip::inet);
  exception when others then
    return 'acc:' || p_org::text || ':noip';
  end;

  return 'acc:' || p_org::text || ':' || ip;
end
$key$;

create function app_private.acc_norm(t text)
returns text language sql immutable
set search_path to 'pg_catalog'
as $norm$
  select lower(regexp_replace(
    translate(coalesce(t, ''), 'يكۀ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', 'یکه01234567890123456789'),
    '[[:space:]' || chr(8204) || chr(8205) || chr(8206) || chr(8207) || '._/-]+', '', 'g'))
$norm$;

create function public.staff_lock_minutes(p_key text)
returns integer language sql stable security definer
set search_path to 'pg_catalog', 'public'
as $lock$
  select coalesce((select ceil(extract(epoch from (locked_until - now())) / 60)::int
    from public.staff_login_fails
    where key = p_key and locked_until is not null and locked_until > now()), 0);
$lock$;

create function public.staff_bump(p_key text, p_limit integer)
returns integer language plpgsql security definer
set search_path to 'pg_catalog', 'public'
as $bump$
declare v_n int;
begin
  insert into public.staff_login_fails(key, n) values (p_key, 1)
  on conflict (key) do update
    set n = public.staff_login_fails.n + 1, updated_at = now()
  returning n into v_n;

  if v_n >= p_limit then
    update public.staff_login_fails
       set n = 0, locked_until = now() + interval '10 minutes'
     where key = p_key;
    return 10;
  end if;
  return 0;
end
$bump$;

-- Match the live RPC ACL exactly before CREATE OR REPLACE.
create function public.acc_ingest(p_org uuid, p_key text, p_rows jsonb)
returns jsonb language sql security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $stub$ select '{}'::jsonb $stub$;
revoke all on function public.acc_ingest(uuid,text,jsonb) from public;
grant execute on function public.acc_ingest(uuid,text,jsonb)
  to anon, authenticated, service_role;

-- Fixed disposable identities; no external Auth service is contacted.
insert into public.organizations(id)
values ('11111111-2222-3333-4444-555555555555');
insert into auth.users(id)
values ('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
insert into public.profiles(id, full_name)
values ('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'Ali');
insert into public.organization_memberships(id, organization_id, user_id, role, status)
values (
  'bbbbbbbb-cccc-dddd-eeee-ffffffffffff',
  '11111111-2222-3333-4444-555555555555',
  'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  'seller', 'approved'
);
insert into public.acc_bridge(organization_id, key_hash, key_hint, unit_factor)
values (
  '11111111-2222-3333-4444-555555555555',
  extensions.crypt('secret-test-key', extensions.gen_salt('bf')),
  'test-only',
  10
);

\ir ../../sql/candidates/acc-ingest-atomic-validation-v1.sql

-- Schema and security parity assertions against the live catalog.
do $schema$
declare v_id_type text;
begin
  select format_type(a.atttypid,a.atttypmod) into v_id_type
    from pg_attribute a
   where a.attrelid='public.acc_invoices'::regclass
     and a.attname='id' and a.attnum>0 and not a.attisdropped;
  if v_id_type <> 'uuid' then
    raise exception 'Schema parity failure: acc_invoices.id must be uuid, got %', v_id_type;
  end if;

  if not exists (select 1 from information_schema.columns
    where table_schema='public' and table_name='acc_bridge' and column_name='key_hint')
     or not exists (select 1 from information_schema.columns
    where table_schema='public' and table_name='acc_bridge' and column_name='source_name') then
    raise exception 'Schema parity failure: acc_bridge live columns missing';
  end if;

  if not exists (select 1 from pg_constraint where conrelid='public.acc_seller_map'::regclass
      and conname='acc_seller_map_membership_id_fkey')
     or not exists (select 1 from pg_constraint where conrelid='public.acc_invoices'::regclass
      and conname='acc_invoices_amount_minor_check')
     or not exists (select 1 from pg_constraint where conrelid='public.acc_invoices'::regclass
      and conname='acc_invoices_kind_check') then
    raise exception 'Schema parity failure: accounting constraints/FKs missing';
  end if;

  if not (select bool_and(relrowsecurity and not relforcerowsecurity)
    from pg_class where oid=any(array[
      'public.acc_bridge'::regclass,
      'public.acc_invoices'::regclass,
      'public.acc_seller_map'::regclass,
      'public.staff_login_fails'::regclass,
      'public.profiles'::regclass,
      'public.organization_memberships'::regclass
    ])) then
    raise exception 'Schema parity failure: RLS flags differ from live tables';
  end if;

  if not exists (select 1 from pg_trigger where tgrelid='public.organization_memberships'::regclass
      and tgname='push_membership' and not tgisinternal)
     or not exists (select 1 from pg_trigger where tgrelid='public.profiles'::regclass
      and tgname='profiles_name_guard' and not tgisinternal) then
    raise exception 'Schema parity failure: support-table trigger signatures missing';
  end if;

  if has_table_privilege('anon','public.acc_bridge','SELECT')
     or has_table_privilege('authenticated','public.acc_bridge','SELECT')
     or has_table_privilege('anon','public.acc_invoices','SELECT')
     or has_table_privilege('authenticated','public.acc_invoices','SELECT')
     or has_table_privilege('anon','public.acc_seller_map','SELECT')
     or has_table_privilege('authenticated','public.acc_seller_map','SELECT')
     or has_table_privilege('anon','public.staff_login_fails','SELECT')
     or has_table_privilege('authenticated','public.staff_login_fails','SELECT') then
    raise exception 'Schema parity failure: accounting/lockout direct table grants should be absent for anon/authenticated';
  end if;

  if not has_table_privilege('authenticated','public.profiles','SELECT')
     or not has_table_privilege('authenticated','public.profiles','INSERT')
     or not has_table_privilege('authenticated','public.profiles','UPDATE')
     or not has_table_privilege('authenticated','public.organization_memberships','SELECT')
     or not has_table_privilege('service_role','public.acc_invoices','INSERT') then
    raise exception 'Schema parity failure: expected authenticated/service_role table grants are missing';
  end if;
end
$schema$;

do $acl$
declare v_owner text; v_acl_count integer; v_public_exec boolean;
begin
  select p.proowner::regrole::text,
         (select count(*) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))),
         exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0)
    into v_owner,v_acl_count,v_public_exec
    from pg_proc p
   where p.oid='public.acc_ingest(uuid,text,jsonb)'::regprocedure;

  if v_owner <> 'postgres' then
    raise exception 'Function owner changed: %', v_owner;
  end if;
  if v_acl_count <> 4 or v_public_exec then
    raise exception 'Function ACL differs from live baseline (expected owner + anon + authenticated + service_role; no PUBLIC)';
  end if;
  if not has_function_privilege('anon','public.acc_ingest(uuid,text,jsonb)','EXECUTE')
     or not has_function_privilege('authenticated','public.acc_ingest(uuid,text,jsonb)','EXECUTE')
     or not has_function_privilege('service_role','public.acc_ingest(uuid,text,jsonb)','EXECUTE') then
    raise exception 'CREATE OR REPLACE changed live acc_ingest execute ACL';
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

-- Real bcrypt verification and live lockout helper behavior.
do $auth$
declare result jsonb; v_key text := 'acc:11111111-2222-3333-4444-555555555555:noip';
begin
  result := public.acc_ingest(
    '11111111-2222-3333-4444-555555555555',
    'wrong-test-key',
    '[]'::jsonb
  );
  if result->>'error' <> 'bad_key'
     or (select n from public.staff_login_fails where key=v_key) <> 1 then
    raise exception 'Real key verification / staff_bump behavior failed: %', result;
  end if;
  if public.staff_lock_minutes(v_key) <> 0 then
    raise exception 'Unexpected lockout after one failed attempt';
  end if;
end
$auth$;

do $valid$
declare result jsonb; v_id uuid;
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

  select id into v_id from public.acc_invoices where invoice_no='INV-1';
  if v_id is null then
    raise exception 'Live UUID primary key default did not generate an invoice id';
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
  if (select membership_id from public.acc_seller_map where organization_id='11111111-2222-3333-4444-555555555555' and ext_key='ali')
      <> 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff'::uuid then
    raise exception 'Seller-to-membership mapping failed against live FK shape';
  end if;
end
$valid$;

select pg_temp.expect_rejected('[{"no":"NEG","amount":"-50"}]'::jsonb,'negative invoice amount');
select pg_temp.expect_rejected('[{"no":"NEG-UNICODE","amount":"−50"}]'::jsonb,'unicode negative invoice amount');
select pg_temp.expect_rejected('[{"no":"NEG-PARENS","amount":"(50)"}]'::jsonb,'accounting-parentheses negative amount');
select pg_temp.expect_rejected('[{"no":"BAD","amount":"12-3"}]'::jsonb,'malformed invoice amount');
select pg_temp.expect_rejected('[{"no":"OVERFLOW","amount":"9223372036854775808"}]'::jsonb,'invoice bigint overflow');
select pg_temp.expect_rejected('[{"no":"BAD-KIND","kind":"refund","amount":"10"}]'::jsonb,'unknown invoice kind');
select pg_temp.expect_rejected('[{"no":"BAD-VOID","void":"perhaps"}]'::jsonb,'invalid void flag');
select pg_temp.expect_rejected('[{"no":"BAD-QTY","amount":"10","items":[{"qty":0,"total":"1"}]}]'::jsonb,'zero quantity');
select pg_temp.expect_rejected('[{"no":"BAD-QTY","amount":"10","items":[{"qty":1.0001,"total":"1"}]}]'::jsonb,'quantity precision');
select pg_temp.expect_rejected('[{"no":"BAD-QTY","amount":"10","items":[{"qty":-1,"total":"1"}]}]'::jsonb,'negative quantity');
select pg_temp.expect_rejected('[{"no":"BAD-QTY","amount":"10","items":[{"qty":10000,"total":"1"}]}]'::jsonb,'quantity upper bound');
select pg_temp.expect_rejected('[{"no":"BAD-TOTAL","amount":"10","items":[{"qty":1,"total":"-1"}]}]'::jsonb,'negative item total');
select pg_temp.expect_rejected('[{"no":"BAD-TOTAL-UNICODE","amount":"10","items":[{"qty":1,"total":"−1"}]}]'::jsonb,'unicode negative item total');
select pg_temp.expect_rejected('[{"no":"BAD-TOTAL","amount":"10","items":[{"qty":1,"total":"12-3"}]}]'::jsonb,'malformed item total');
select pg_temp.expect_rejected('[{"no":"BAD-TOTAL-OVERFLOW","amount":"10","items":[{"qty":1,"total":"9223372036854775808"}]}]'::jsonb,'item bigint overflow');
select pg_temp.expect_rejected('[{"no":"BAD-ITEMS","amount":"10","items":{}}]'::jsonb,'non-array items');
select pg_temp.expect_rejected('[{"no":"BAD-ITEM","amount":"10","items":[1]}]'::jsonb,'non-object item');
select pg_temp.expect_rejected('[{}]'::jsonb,'missing invoice number');
select pg_temp.expect_rejected('[1]'::jsonb,'non-object invoice row');

-- A later invalid row must not persist the earlier invoice or seller mapping.
do $atomic$
begin
  begin
    perform public.acc_ingest(
      '11111111-2222-3333-4444-555555555555',
      'secret-test-key',
      '[{"no":"ATOMIC-VALID","amount":"10","seller":"No Persist"},{"no":"ATOMIC-BAD","kind":"unknown","amount":"20"}]'::jsonb
    );
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'Mixed valid/invalid batch was not rejected';
    end if;
  end;

  if exists(select 1 from public.acc_invoices where invoice_no='ATOMIC-VALID')
     or exists(select 1 from public.acc_seller_map where ext_key='nopersist') then
    raise exception 'Valid prefix of rejected batch was partially persisted';
  end if;
end
$atomic$;

do $bounds$
declare rows jsonb;
begin
  select jsonb_agg(jsonb_build_object('no','N-'||g,'amount','1'))
    into rows from generate_series(1,501) g;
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
    into items from generate_series(1,81);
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

do $done$
begin
  raise notice 'PASS: live-shape schema, real pgcrypto/helper behavior, exact RPC ACL, RLS, constraints/FKs, validation, atomicity, upsert and void';
end
$done$;
