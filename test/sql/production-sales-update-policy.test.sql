-- Isolated policy-catalog test for production-remove-org-direct-sale-update-policy-v1.sql
-- This validates policy selection and synthetic authenticated RLS behavior; it is not a hosted Supabase role test.

create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $auth_uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$auth_uid$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

create function public.sale_delete_own(uuid, text) returns jsonb
language sql security definer
as $sale_delete_own$ select '{"ok":true}'::jsonb $sale_delete_own$;
grant execute on function public.sale_delete_own(uuid,text) to authenticated;
create table public.seller_workspaces (id uuid primary key, user_id uuid not null);
create table public.organization_memberships (
  id uuid primary key,
  organization_id uuid not null,
  user_id uuid not null,
  status text not null
);
create table public.sales (
  id bigint primary key,
  seller_workspace_id uuid,
  seller_user_id uuid,
  workspace_type text,
  status text,
  organization_id uuid,
  membership_id uuid,
  created_at timestamptz not null default now(),
  deleted_by uuid,
  amount_minor bigint not null default 1000
);
alter table public.sales enable row level security;

create policy sales_update_personal_owner on public.sales
for update to authenticated
using (
  workspace_type = 'personal'
  and seller_user_id = (select auth.uid())
  and exists (
    select 1 from public.seller_workspaces w
     where w.id = sales.seller_workspace_id
       and w.user_id = (select auth.uid())
  )
)
with check (
  workspace_type = 'personal'
  and seller_user_id = (select auth.uid())
  and exists (
    select 1 from public.seller_workspaces w
     where w.id = sales.seller_workspace_id
       and w.user_id = (select auth.uid())
  )
);

create policy sales_void_org_own_recent on public.sales
for update to authenticated
using (
  workspace_type = 'organization'
  and status = 'completed'
  and created_at > now() - interval '10 minutes'
  and exists (
    select 1 from public.organization_memberships m
     where m.id = sales.membership_id
       and m.user_id = (select auth.uid())
       and m.status = 'approved'
  )
)
with check (
  workspace_type = 'organization'
  and status = 'voided'
  and deleted_by = (select auth.uid())
  and exists (
    select 1 from public.organization_memberships m
     where m.id = sales.membership_id
       and m.user_id = (select auth.uid())
       and m.status = 'approved'
  )
);

-- UPDATE tests also need a matching SELECT policy so PostgreSQL can identify the target row.
create policy sales_select_org_own_recent on public.sales
for select to authenticated
using (
  workspace_type = 'organization'
  and created_at > now() - interval '10 minutes'
  and exists (
    select 1 from public.organization_memberships m
     where m.id = sales.membership_id
       and m.user_id = (select auth.uid())
       and m.status = 'approved'
  )
);

-- Prove the pre-remediation policy allows a seller to alter financial data
-- while voiding their own recent sale.
insert into public.organization_memberships(id,organization_id,user_id,status)
values ('20000000-0000-0000-0000-000000000001',
        '30000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000001','approved');
insert into public.sales(id,workspace_type,status,organization_id,membership_id,amount_minor)
values (2,'organization','completed',
        '30000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001',1000);
grant select on public.organization_memberships to authenticated;
-- RLS policy subqueries require SELECT privilege even when this org row does not match the personal predicate.
grant select on public.seller_workspaces to authenticated;
grant select,update on public.sales to authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
set role authenticated;
do $baseline_exploit$
declare changed integer;
begin
  update public.sales
     set amount_minor=1,status='voided',deleted_by=auth.uid()
   where id=2;
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'Baseline policy did not reproduce direct financial-field tampering';
  end if;
end
$baseline_exploit$;
reset role;
do $baseline_assert$
begin
  if (select amount_minor from public.sales where id=2) <> 1
     or (select status from public.sales where id=2) <> 'voided' then
    raise exception 'Baseline financial tampering did not persist';
  end if;
end
$baseline_assert$;
update public.sales set amount_minor=1000,status='completed',deleted_by=null where id=2;

\ir ../../sql/candidates/production-remove-org-direct-sale-update-policy-v1.sql

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_policies
     where schemaname='public' and tablename='sales'
       and policyname='sales_update_personal_owner' and cmd='UPDATE'
  ) then
    raise exception 'Personal owner UPDATE policy was not preserved';
  end if;

  if exists (
    select 1 from pg_catalog.pg_policies
     where schemaname='public' and tablename='sales'
       and policyname='sales_void_org_own_recent' and cmd='UPDATE'
  ) then
    raise exception 'Broad organization UPDATE policy still exists';
  end if;

  if (select count(*) from pg_catalog.pg_policies
       where schemaname='public' and tablename='sales' and cmd='UPDATE') <> 1 then
    raise exception 'Unexpected sales UPDATE policy count';
  end if;

  if not has_function_privilege('authenticated', 'public.sale_delete_own(uuid,text)', 'EXECUTE') then
    raise exception 'sale_delete_own RPC execute permission was lost';
  end if;
end $$;

-- Exercise the remaining RLS behavior, not just catalog shape.
create policy sales_select_personal_owner on public.sales
for select to authenticated
using (
  workspace_type = 'personal'
  and seller_user_id = (select auth.uid())
  and exists (
    select 1 from public.seller_workspaces w
     where w.id = sales.seller_workspace_id
       and w.user_id = (select auth.uid())
  )
);

grant select on public.seller_workspaces to authenticated;
grant select, update on public.sales to authenticated;
insert into public.seller_workspaces(id,user_id)
values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
insert into public.sales(id, seller_workspace_id, seller_user_id, workspace_type, status) values
  (1, '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'personal', 'active');

set role authenticated;
do $rls$
declare
  changed integer;
begin
  if public.sale_delete_own('00000000-0000-0000-0000-000000000002', 'test') <> '{"ok":true}'::jsonb then
    raise exception 'sale_delete_own RPC could not be called by authenticated role';
  end if;

  update public.sales set status='voided' where id=2;
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'Organization row was directly updated after policy removal';
  end if;

  update public.sales set status='voided' where id=1;
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'Personal owner UPDATE behavior was not preserved';
  end if;
end $rls$;
reset role;

do $notice$ begin raise notice 'PASS: narrow sales UPDATE policy and RLS behavior'; end $notice$;
