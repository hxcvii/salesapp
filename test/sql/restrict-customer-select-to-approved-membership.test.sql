-- Isolated PostgreSQL RLS regression test for customers_select.
-- Does not connect to Supabase or create hosted test users/data.

create role authenticated nologin;
create schema auth;
create schema app_private;

create function auth.uid() returns uuid
language sql stable
as $uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;

create table public.organization_memberships (
  id uuid primary key,
  organization_id uuid not null,
  user_id uuid not null,
  role text not null,
  status text not null
);

create function app_private.is_org_admin(p_org_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $admin$
  select exists (
    select 1 from public.organization_memberships m
     where m.organization_id = p_org_id
       and m.user_id = auth.uid()
       and m.role = 'organization_admin'
       and m.status = 'approved'
  )
$admin$;

create table public.customers (
  id integer primary key,
  workspace_type text not null,
  seller_user_id uuid,
  organization_id uuid,
  membership_id uuid
);
alter table public.customers enable row level security;

create policy customers_select
on public.customers
for select to authenticated
using (
  (
    workspace_type = 'personal'
    and seller_user_id = (select auth.uid())
  )
  or
  (
    workspace_type = 'organization'
    and (
      exists (
        select 1 from public.organization_memberships m
         where m.id = customers.membership_id
           and m.organization_id = customers.organization_id
           and m.user_id = (select auth.uid())
           and m.status = 'approved'
      )
      or app_private.is_org_admin(organization_id)
    )
  )
);

grant select on public.organization_memberships, public.customers to authenticated;

insert into public.organization_memberships(id,organization_id,user_id,role,status) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','seller','approved'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','seller','pending'),
 ('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','seller','suspended'),
 ('10000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','seller','approved'),
 ('10000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003','organization_admin','approved');

insert into public.customers(id,workspace_type,seller_user_id,organization_id,membership_id) values
 (1,'personal','30000000-0000-0000-0000-000000000001',null,null),
 (2,'organization',null,'20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'),
 (3,'organization',null,'20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002'),
 (4,'organization',null,'20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003'),
 (5,'organization',null,'20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004');

set role authenticated;
set request.jwt.claim.sub = '30000000-0000-0000-0000-000000000001';
do $seller$
declare n integer;
begin
  select count(*) into n from public.customers;
  if n <> 2 then
    raise exception 'Seller must see personal + approved membership customers only; saw % rows', n;
  end if;
  if exists(select 1 from public.customers where id in (3,4,5)) then
    raise exception 'Seller can see pending, suspended, or another seller customer rows';
  end if;
end
$seller$;

set request.jwt.claim.sub = '30000000-0000-0000-0000-000000000002';
do $other_seller$
begin
  if exists(select 1 from public.customers where id <> 5) then
    raise exception 'Seller can see another membership customer row';
  end if;
end
$other_seller$;

set request.jwt.claim.sub = '30000000-0000-0000-0000-000000000003';
do $admin$
begin
  if (select count(*) from public.customers where workspace_type='organization') <> 4 then
    raise exception 'Approved organization admin must retain organization-wide customer access';
  end if;
end
$admin$;

reset role;
do $acl$
begin
  if not has_function_privilege('authenticated','app_private.is_org_admin(uuid)','EXECUTE') then
    raise exception 'Authenticated role lost required is_org_admin execution';
  end if;
end
$acl$;

drop schema app_private cascade;
drop schema auth cascade;
drop table public.customers;
drop table public.organization_memberships;
drop role authenticated;

do $final$ begin raise notice 'PASS: customer SELECT requires approved membership or approved org admin'; end $final$;
