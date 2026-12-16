-- Isolated PostgreSQL integration test for atomic return/exchange payload validation.
create extension if not exists pgcrypto;
create schema app_private;
create schema auth;
create role anon nologin;
create role authenticated nologin;

create function auth.uid() returns uuid language sql stable as $uid$
  select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid
$uid$;

create table public.sales(
 id uuid primary key, workspace_type text not null default 'organization',
 amount_minor bigint not null, description text, currency_code text default 'IRR'
);
create table public.sale_items(
 id uuid primary key, sale_id uuid not null references public.sales(id),
 item_name text not null, quantity numeric(14,3) not null, line_total_minor bigint not null
);
create table public.sale_returns(
 id uuid primary key, sale_id uuid not null references public.sales(id),
 created_by uuid, reason text, status text, reviewed_by uuid, reviewed_at timestamptz,
 exchange_items jsonb, exchange_diff_minor bigint
);
create table public.sale_return_items(
 id uuid primary key default gen_random_uuid(), return_id uuid not null references public.sale_returns(id),
 sale_id uuid not null references public.sales(id), sale_item_id uuid references public.sale_items(id),
 item_name text, quantity numeric(14,3), unit_refund_minor bigint,
 refund_total_minor bigint, currency_code text
);
create function app_private._return_auth(uuid) returns text language sql stable as $auth$
 select 'manager'::text
$auth$;
create function app_private._exchange_apply(uuid) returns uuid language sql as $apply$
 select null::uuid
$apply$;

-- Pre-existing RPCs and ACLs: CREATE OR REPLACE must preserve their grants and security mode.
create function public.request_return(uuid,text,jsonb) returns uuid
language sql security definer set search_path to 'pg_catalog','public'
as $request_stub$ select null::uuid $request_stub$;
create function public.exchange_sale(uuid,jsonb,jsonb,text) returns jsonb
language sql security definer set search_path to 'pg_catalog','public'
as $exchange_stub$ select '{}'::jsonb $exchange_stub$;
revoke all on function public.request_return(uuid,text,jsonb) from public, anon, authenticated;
revoke all on function public.exchange_sale(uuid,jsonb,jsonb,text) from public, anon, authenticated;
grant execute on function public.request_return(uuid,text,jsonb) to authenticated;
grant execute on function public.exchange_sale(uuid,jsonb,jsonb,text) to authenticated;

\ir ../../sql/candidates/atomic-return-payload-validation-v1.sql

insert into public.sales(id,workspace_type,amount_minor,description,currency_code)
values
 ('00000000-0000-0000-0000-000000000001','organization',1000,'quick','IRR'),
 ('00000000-0000-0000-0000-000000000002','organization',1000,'detailed','IRR');
insert into public.sale_items(id,sale_id,item_name,quantity,line_total_minor)
values ('30000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000002','shirt',2,1000);

-- Valid quick-sale payload: one aggregate row.
select public.request_return(
 '00000000-0000-0000-0000-000000000001','test',
 '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":200}]'::jsonb
);

-- Two aggregate rows for a quick sale must fail before any header is inserted.
do $quick_atomic$
begin
 begin
  perform public.request_return(
   '00000000-0000-0000-0000-000000000001','test',
   '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":100},{"sale_item_id":null,"quantity":1,"unit_refund_minor":100}]'::jsonb
  );
  raise exception 'TEST_EXPECTED_REJECTION';
 exception when others then
  if sqlerrm='TEST_EXPECTED_REJECTION' then
   raise exception 'Quick-sale multi-row payload was accepted';
  end if;
 end;
 if exists(select 1 from public.sale_returns where sale_id='00000000-0000-0000-0000-000000000001' and reason='test' and status='approved' having count(*) > 1) then
  raise exception 'Rejected quick-sale payload left a partial return header';
 end if;
end;
$quick_atomic$;

-- Detailed sale must reference its own item and reject foreign/nonexistent IDs.
do $foreign_item$
begin
 begin
  perform public.request_return(
   '00000000-0000-0000-0000-000000000002','foreign',
   '[{"sale_item_id":"30000000-0000-0000-0000-000000000099","quantity":1,"unit_refund_minor":100}]'::jsonb
  );
  raise exception 'TEST_EXPECTED_REJECTION';
 exception when others then
  if sqlerrm='TEST_EXPECTED_REJECTION' then
   raise exception 'Foreign/nonexistent sale item was accepted';
  end if;
 end;
end;
$foreign_item$;

-- Invalid quantity/precision and oversized refund inputs fail closed.
do $bounds$
begin
 begin
  perform public.request_return(
   '00000000-0000-0000-0000-000000000002','bad quantity',
   '[{"sale_item_id":"30000000-0000-0000-0000-000000000001","quantity":0,"unit_refund_minor":100}]'::jsonb
  );
  raise exception 'TEST_EXPECTED_REJECTION';
 exception when others then
  if sqlerrm='TEST_EXPECTED_REJECTION' then raise exception 'Zero quantity accepted'; end if;
 end;
 begin
  perform public.request_return(
   '00000000-0000-0000-0000-000000000002','bad precision',
   '[{"sale_item_id":"30000000-0000-0000-0000-000000000001","quantity":0.0001,"unit_refund_minor":100}]'::jsonb
  );
  raise exception 'TEST_EXPECTED_REJECTION';
 exception when others then
  if sqlerrm='TEST_EXPECTED_REJECTION' then raise exception 'Excess quantity precision accepted'; end if;
 end;
end;
$bounds$;

-- Exchange payload is validated before a return header or exchange side effect.
do $exchange_atomic$
begin
 begin
  perform public.exchange_sale(
   '00000000-0000-0000-0000-000000000002',
   '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":100}]'::jsonb,
   '[{"item_name":"new shirt","item_type":"product","quantity":1,"unit_price_minor":100}]'::jsonb,
   'size'
  );
  raise exception 'TEST_EXPECTED_REJECTION';
 exception when others then
  if sqlerrm='TEST_EXPECTED_REJECTION' then
   raise exception 'Detailed-sale exchange accepted aggregate return row';
  end if;
 end;
 if exists(select 1 from public.sale_returns where sale_id='00000000-0000-0000-0000-000000000002' and reason='تعویض: size') then
  raise exception 'Rejected exchange left a return header';
 end if;
end;
$exchange_atomic$;

do $final$ begin raise notice 'PASS: atomic return/exchange payload validation'; end $final$;
