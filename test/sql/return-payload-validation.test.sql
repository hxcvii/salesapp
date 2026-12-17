-- Disposable PostgreSQL contract tests for the live Staging return validator.
-- Snapshot source: Staging project rrnopxckvueqiidwzjzq, read-only catalog inspection 2026-12-17.
-- Scope: unit-test app_private._validate_return_payload only.
-- This does NOT claim to integration-test request_return/exchange_sale transactions,
-- their authorization helpers, triggers, inventory effects, or concurrency behavior.

create schema app_private;

create table public.sale_items (
  id uuid primary key,
  sale_id uuid not null,
  item_name text not null
);

-- Exact function body/signature from the Staging catalog snapshot.
create function app_private._validate_return_payload(p_sale_id uuid, p_items jsonb)
returns void
language plpgsql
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

do $fingerprint$
declare
  v_md5 text;
begin
  select md5(pg_get_functiondef('app_private._validate_return_payload(uuid,jsonb)'::regprocedure))
    into v_md5;
  if v_md5 <> '0ce3b5223eb97fcb34e124e5f4c7a2ef' then
    raise exception 'Staging return validator source drift: expected %, got %',
      '0ce3b5223eb97fcb34e124e5f4c7a2ef', v_md5;
  end if;
end;
$fingerprint$;

insert into public.sale_items(id, sale_id, item_name) values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','shirt'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','coat');

create function pg_temp.expect_rejected(p_sale uuid, p_items jsonb, p_case text)
returns void language plpgsql as $test$
begin
  begin
    perform app_private._validate_return_payload(p_sale, p_items);
    raise exception 'TEST_EXPECTED_REJECTION';
  exception when others then
    if sqlerrm = 'TEST_EXPECTED_REJECTION' then
      raise exception 'Validator accepted invalid case: %', p_case;
    end if;
  end;
end;
$test$;

do $positive$
begin
  perform app_private._validate_return_payload(
    '11111111-1111-4111-8111-111111111111',
    '[{"sale_item_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","quantity":1.125,"unit_refund_minor":1200}]'::jsonb
  );
  -- Quick-entry sale: exactly one aggregate line with a null sale_item_id.
  perform app_private._validate_return_payload(
    '33333333-3333-4333-8333-333333333333',
    '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":0}]'::jsonb
  );
end;
$positive$;

select pg_temp.expect_rejected(null,
  '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":0}]'::jsonb, 'null sale id');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333', null, 'null payload');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333', '{}'::jsonb, 'non-array payload');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333', '[]'::jsonb, 'empty payload');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  (select jsonb_agg(jsonb_build_object('sale_item_id',null,'quantity',1,'unit_refund_minor',0))
   from generate_series(1,31)), '31 return lines');

select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":null,"unit_refund_minor":0}]'::jsonb, 'null quantity');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":0,"unit_refund_minor":0}]'::jsonb, 'zero quantity');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":-1,"unit_refund_minor":0}]'::jsonb, 'negative quantity');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":10000,"unit_refund_minor":0}]'::jsonb, 'quantity upper bound');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":1.0001,"unit_refund_minor":0}]'::jsonb, 'quantity precision');

select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":null}]'::jsonb, 'null refund unit');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":-1}]'::jsonb, 'negative refund unit');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":100000000001}]'::jsonb, 'refund upper bound');

select pg_temp.expect_rejected('11111111-1111-4111-8111-111111111111',
  '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":0}]'::jsonb, 'detailed sale cannot use aggregate null line');
select pg_temp.expect_rejected('11111111-1111-4111-8111-111111111111',
  '[{"sale_item_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","quantity":1,"unit_refund_minor":0}]'::jsonb, 'foreign sale item id');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","quantity":1,"unit_refund_minor":0}]'::jsonb, 'quick sale cannot reference detail item');
select pg_temp.expect_rejected('33333333-3333-4333-8333-333333333333',
  '[{"sale_item_id":null,"quantity":1,"unit_refund_minor":0},{"sale_item_id":null,"quantity":1,"unit_refund_minor":0}]'::jsonb, 'quick sale must have exactly one aggregate line');

do $done$
begin
  raise notice 'PASS: return payload validator contract (bounds, precision, refund values, detailed/quick sale identity and foreign item rejection)';
end;
$done$;
