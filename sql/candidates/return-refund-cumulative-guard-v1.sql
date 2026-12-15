-- Tony8 return/refund integrity candidate v1
-- Staging/Production candidate only. Do not apply to Production without review,
-- authenticated integration tests, and an approved rollback plan.
--
-- Preserves the existing trigger contract and hardens the financial invariant:
-- 1) serialize all return-item writes per parent sale;
-- 2) cap aggregate refunds at sales.amount_minor;
-- 3) for detailed sales, also cap returned quantity and refund amount per line;
-- 4) count requested/approved/completed rows as reservations; rejected rows release them.
--
-- Existing table CHECK constraints and check_return_amount() remain in place.

begin;

create or replace function app_private.check_return_quantity()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sale_amount bigint;
  v_sale_refunded bigint;
  v_sold_quantity numeric(14,3);
  v_returned_quantity numeric(14,3);
  v_line_total bigint;
  v_item_refunded bigint;
begin
  -- Parent sale is always locked before any sale-item lock. This matches
  -- save_sale's parent-then-items lock order and serializes all returns on a sale.
  select s.amount_minor
    into v_sale_amount
    from public.sales s
   where s.id = new.sale_id
   for update;

  if not found then
    raise exception 'Sale not found';
  end if;

  -- Enforce a sale-wide monetary ceiling for both quick and detailed sales.
  select coalesce(sum(ri.refund_total_minor), 0)
    into v_sale_refunded
    from public.sale_return_items ri
    join public.sale_returns r on r.id = ri.return_id
   where ri.sale_id = new.sale_id
     and r.status in ('requested', 'approved', 'completed')
     and ri.id is distinct from new.id;

  if v_sale_refunded + new.refund_total_minor > v_sale_amount then
    raise exception 'Refund exceeds sale amount';
  end if;

  -- Quick-entry sale: exactly one aggregate return row is validated by
  -- _validate_return_payload(); this trigger enforces the aggregate money cap.
  if new.sale_item_id is null then
    if exists (
      select 1
        from public.sale_items si
       where si.sale_id = new.sale_id
    ) then
      raise exception 'Detailed sale return must reference sale items';
    end if;
    return new;
  end if;

  -- Detailed sale: lock the referenced line and enforce both quantity and
  -- line-total money limits. The composite FK also guarantees sale ownership.
  select si.quantity, si.line_total_minor
    into v_sold_quantity, v_line_total
    from public.sale_items si
   where si.id = new.sale_item_id
     and si.sale_id = new.sale_id
   for update;

  if not found then
    raise exception 'Sale item not found';
  end if;

  select
    coalesce(sum(ri.quantity), 0),
    coalesce(sum(ri.refund_total_minor), 0)
    into v_returned_quantity, v_item_refunded
    from public.sale_return_items ri
    join public.sale_returns r on r.id = ri.return_id
   where ri.sale_item_id = new.sale_item_id
     and r.status in ('requested', 'approved', 'completed')
     and ri.id is distinct from new.id;

  if v_returned_quantity + new.quantity > v_sold_quantity then
    raise exception 'Return quantity exceeds sold quantity';
  end if;

  if v_item_refunded + new.refund_total_minor > v_line_total then
    raise exception 'Refund exceeds sale item total';
  end if;

  return new;
end;
$function$;

-- Fail closed if the expected trigger is missing or disabled.
do $$
begin
  if not exists (
    select 1
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'sale_return_items'
       and t.tgname = 'trg_check_return_quantity'
       and not t.tgisinternal
       and t.tgenabled <> 'D'
  ) then
    raise exception 'Expected enabled trg_check_return_quantity is missing';
  end if;
end
$$;

commit;
