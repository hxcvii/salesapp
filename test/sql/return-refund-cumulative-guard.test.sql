-- Isolated PostgreSQL integration test for return-refund-cumulative-guard-v1.sql
-- Run with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f test/sql/return-refund-cumulative-guard.test.sql

create extension if not exists pgcrypto;
create schema app_private;

create table public.sales (
  id uuid primary key,
  amount_minor bigint not null
);
create table public.sale_items (
  id uuid primary key,
  sale_id uuid not null references public.sales(id),
  quantity numeric(14,3) not null,
  line_total_minor bigint not null
);
create table public.sale_returns (
  id uuid primary key,
  sale_id uuid not null references public.sales(id),
  status text not null
);
create table public.sale_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.sale_returns(id),
  sale_id uuid not null references public.sales(id),
  sale_item_id uuid references public.sale_items(id),
  quantity numeric(14,3) not null,
  refund_total_minor bigint not null
);

-- Install the expected trigger name before including the candidate; the
-- candidate deliberately fails closed if the trigger is missing/disabled.
create function app_private.check_return_quantity()
returns trigger language plpgsql as $$
begin
  return new;
end;
$$;
create trigger trg_check_return_quantity
before insert or update on public.sale_return_items
for each row execute function app_private.check_return_quantity();

\ir ../../sql/candidates/return-refund-cumulative-guard-v1.sql

create function pg_temp.expect_rejected(
  p_return_id uuid,
  p_sale_id uuid,
  p_sale_item_id uuid,
  p_quantity numeric,
  p_refund bigint
) returns void language plpgsql as $$
begin
  insert into public.sale_returns(id, sale_id, status)
  values (p_return_id, p_sale_id, 'requested');

  begin
    insert into public.sale_return_items(return_id, sale_id, sale_item_id, quantity, refund_total_minor)
    values (p_return_id, p_sale_id, p_sale_item_id, p_quantity, p_refund);

    raise exception 'TEST_EXPECTED_REJECTION';
  exception
    when others then
      if sqlerrm = 'TEST_EXPECTED_REJECTION' then
        raise exception 'Guard accepted a return that should have been rejected (return %)', p_return_id;
      end if;
  end;
end;
$$;

-- Quick sale: aggregate refund may equal, but may not exceed, sale amount.
insert into public.sales values ('00000000-0000-0000-0000-000000000001', 1000);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','requested');
insert into public.sale_return_items(id,return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',null,1,1000);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',null,1,1);

-- Detailed sale: sale-wide ceiling must also hold across different items.
insert into public.sales values ('00000000-0000-0000-0000-000000000002', 700);
insert into public.sale_items values
 ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,500),
 ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',1,500);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001',1,500);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002',0.400,200);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002',0.001,1);

-- Detailed item monetary ceiling is independent of quantity ceiling.
insert into public.sales values ('00000000-0000-0000-0000-000000000003', 1000);
insert into public.sale_items values ('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003',2,300);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000003','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000003',1,300);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000003',0.100,1);

-- Quantity ceiling remains enforced.
insert into public.sales values ('00000000-0000-0000-0000-000000000004', 1000);
insert into public.sale_items values ('30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004',1,1000);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000004','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000004',1,500);
select pg_temp.expect_rejected('10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000004',0.001,0);

-- Rejected returns release reservations.
insert into public.sales values ('00000000-0000-0000-0000-000000000005', 1000);
insert into public.sale_items values ('30000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000005',2,1000);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000005','rejected');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000005','30000000-0000-0000-0000-000000000005',2,1000);
insert into public.sale_returns values ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000005','requested');
insert into public.sale_return_items(return_id,sale_id,sale_item_id,quantity,refund_total_minor)
values ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000005','30000000-0000-0000-0000-000000000005',2,1000);

-- UPDATE excludes the row being replaced, but still enforces the new total.
update public.sale_return_items
   set refund_total_minor = 900
 where id = '20000000-0000-0000-0000-000000000001';
do $$
begin
  begin
    update public.sale_return_items
       set refund_total_minor = 1001
     where id = '20000000-0000-0000-0000-000000000001';
    raise exception 'TEST_EXPECTED_REJECTION';
  exception
    when others then
      if sqlerrm = 'TEST_EXPECTED_REJECTION' then
        raise exception 'Guard accepted an over-limit UPDATE';
      end if;
  end;
end;
$$;

do $$ begin raise notice 'PASS: return/refund cumulative guard integration cases'; end $$;
