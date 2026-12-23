-- Tony8 return/refund integrity candidate v2
-- Candidate only. Not applied to Staging or Production.
--
-- Financial protections:
-- 1) serialize all active return-item writes per parent sale;
-- 2) enforce cumulative refund <= sales.amount_minor;
-- 3) for detailed sales, enforce cumulative quantity <= sold quantity and
--    cumulative refund <= sale_items.line_total_minor per line;
-- 4) enforce the same limits when a return changes from rejected to active;
-- 5) preserve quick-sale aggregate returns and existing RPC signatures.
--
-- Existing check_return_amount() remains unchanged.

begin;

create or replace function app_private.check_return_quantity()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sale_amount bigint;
  v_sale_refunded numeric;
  v_return_status text;
  v_sold_quantity numeric(14,3);
  v_returned_quantity numeric(14,3);
  v_line_total bigint;
  v_item_refunded numeric;
begin
  -- Fail closed even if an upstream RPC is bypassed or later weakened.
  if new.quantity is null
     or new.quantity <= 0
     or new.quantity > 9999
     or new.quantity <> round(new.quantity, 3)
     or new.unit_refund_minor is null
     or new.unit_refund_minor < 0
     or new.unit_refund_minor > 100000000000
     or new.refund_total_minor is null
     or new.refund_total_minor < 0 then
    raise exception 'Invalid return item quantity or refund';
  end if;

  -- Lock the parent sale BEFORE reading the return status. This serializes
  -- item writes against status reactivation (including rejected -> requested).
  select s.amount_minor
    into v_sale_amount
    from public.sales s
   where s.id = new.sale_id
   for update;

  if not found then
    raise exception 'Sale not found';
  end if;

  select r.status
    into v_return_status
    from public.sale_returns r
   where r.id = new.return_id
     and r.sale_id = new.sale_id;

  if not found then
    raise exception 'Return not found';
  end if;

  -- Rows belonging to rejected returns do not reserve money or quantity.
  -- Parent lock above prevents a concurrent activation from racing this read.
  if v_return_status not in ('requested', 'approved', 'completed') then
    return new;
  end if;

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

  if new.sale_item_id is null then
    if exists (
      select 1 from public.sale_items si where si.sale_id = new.sale_id
    ) then
      raise exception 'Detailed sale return must reference sale items';
    end if;

    -- Quick-entry sales must have exactly one aggregate row per return.
    -- Enforce this on INSERT as well: managers may create an already-approved
    -- header, which does not pass through the status-transition trigger.
    if exists (
      select 1
        from public.sale_return_items ri
       where ri.return_id = new.return_id
         and ri.sale_id = new.sale_id
         and ri.id is distinct from new.id
    ) then
      raise exception 'Quick sale requires exactly one aggregate return row';
    end if;

    return new;
  end if;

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

-- Production's current trigger is INSERT-only. Recreate it explicitly so
-- UPDATEs cannot bypass the cumulative checks.
drop trigger if exists trg_check_return_quantity on public.sale_return_items;
create trigger trg_check_return_quantity
before insert or update on public.sale_return_items
for each row execute function app_private.check_return_quantity();

-- Header status transitions can activate previously rejected return rows.
-- Validate the complete reservation set on the same parent-sale lock.
create or replace function app_private.check_return_status_reservation()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sale_amount bigint;
  v_other_refunds numeric;
  v_own_refunds numeric;
  v_has_detail boolean;
  v_row_count integer;
  v_line record;
  v_sold_quantity numeric(14,3);
  v_line_total bigint;
  v_other_quantity numeric;
  v_other_line_refund numeric;
begin
  if new.sale_id is distinct from old.sale_id then
    raise exception 'Return sale cannot be changed';
  end if;

  if new.status not in ('requested', 'approved', 'completed') then
    return new;
  end if;

  select s.amount_minor
    into v_sale_amount
    from public.sales s
   where s.id = new.sale_id
   for update;

  if not found then
    raise exception 'Sale not found';
  end if;

  select coalesce(sum(ri.refund_total_minor), 0)
    into v_other_refunds
    from public.sale_return_items ri
    join public.sale_returns r on r.id = ri.return_id
   where ri.sale_id = new.sale_id
     and r.status in ('requested', 'approved', 'completed')
     and r.id <> new.id;

  select coalesce(sum(ri.refund_total_minor), 0),
         count(*)::integer,
         coalesce(bool_or(ri.sale_item_id is not null), false)
    into v_own_refunds, v_row_count, v_has_detail
    from public.sale_return_items ri
   where ri.return_id = new.id
     and ri.sale_id = new.sale_id;

  if v_other_refunds + v_own_refunds > v_sale_amount then
    raise exception 'Refund exceeds sale amount';
  end if;

  -- Revalidate every row before any active-status transition, including
  -- requested -> approved/completed and rejected -> requested. This also
  -- catches malformed historical reservations created before this guard.
  if exists (
    select 1
      from public.sale_return_items ri
     where ri.return_id = new.id
       and ri.sale_id = new.sale_id
       and (
         ri.quantity is null
         or ri.quantity <= 0
         or ri.quantity > 9999
         or ri.quantity <> round(ri.quantity, 3)
         or ri.unit_refund_minor is null
         or ri.unit_refund_minor < 0
         or ri.unit_refund_minor > 100000000000
         or ri.refund_total_minor is null
         or ri.refund_total_minor < 0
         or ri.refund_total_minor <> round(ri.quantity * ri.unit_refund_minor)::bigint
       )
  ) then
    raise exception 'Invalid existing return item values';
  end if;

  if v_row_count = 0 then
    raise exception 'Return must contain at least one item';
  end if;

  if not exists (
    select 1 from public.sale_items si where si.sale_id = new.sale_id
  ) then
    if v_row_count <> 1 or v_has_detail then
      raise exception 'Quick sale requires exactly one aggregate return row';
    end if;
    return new;
  end if;

  if exists (
    select 1 from public.sale_return_items ri
     where ri.return_id = new.id
       and ri.sale_id = new.sale_id
       and ri.sale_item_id is null
  ) then
    raise exception 'Detailed sale return must reference sale items';
  end if;

  -- Stable item order; parent sale lock serializes all status changes for
  -- this sale, and item locks follow the same parent-then-child order.
  for v_line in
    select ri.sale_item_id,
           sum(ri.quantity) as own_quantity,
           sum(ri.refund_total_minor) as own_refund
      from public.sale_return_items ri
     where ri.return_id = new.id
       and ri.sale_id = new.sale_id
     group by ri.sale_item_id
     order by ri.sale_item_id
  loop
    select si.quantity, si.line_total_minor
      into v_sold_quantity, v_line_total
      from public.sale_items si
     where si.id = v_line.sale_item_id
       and si.sale_id = new.sale_id
     for update;

    if not found then
      raise exception 'Sale item not found';
    end if;

    select coalesce(sum(ri.quantity), 0),
           coalesce(sum(ri.refund_total_minor), 0)
      into v_other_quantity, v_other_line_refund
      from public.sale_return_items ri
      join public.sale_returns r on r.id = ri.return_id
     where ri.sale_item_id = v_line.sale_item_id
       and r.status in ('requested', 'approved', 'completed')
       and r.id <> new.id;

    if v_other_quantity + v_line.own_quantity > v_sold_quantity then
      raise exception 'Return quantity exceeds sold quantity';
    end if;

    if v_other_line_refund + v_line.own_refund > v_line_total then
      raise exception 'Refund exceeds sale item total';
    end if;
  end loop;

  return new;
end;
$function$;

-- Trigger-only helpers must not be callable directly by API roles.
revoke all on function app_private.check_return_quantity() from public, anon, authenticated;
revoke all on function app_private.check_return_status_reservation() from public, anon, authenticated;

drop trigger if exists trg_check_return_status_reservation on public.sale_returns;
create trigger trg_check_return_status_reservation
before update of status on public.sale_returns
for each row execute function app_private.check_return_status_reservation();

-- Fail closed if both required guards are present and enabled.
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
       and (t.tgtype & 2) = 2 -- BEFORE
       and (t.tgtype & 4) = 4 -- INSERT
       and (t.tgtype & 16) = 16 -- UPDATE
  ) then
    raise exception 'Expected INSERT/UPDATE return-item guard is missing or disabled';
  end if;

  if not exists (
    select 1
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'sale_returns'
       and t.tgname = 'trg_check_return_status_reservation'
       and not t.tgisinternal
       and t.tgenabled <> 'D'
       and (t.tgtype & 2) = 2 -- BEFORE
       and (t.tgtype & 16) = 16 -- UPDATE
  ) then
    raise exception 'Expected return-status reservation guard is missing or disabled';
  end if;
end
$$;

commit;
