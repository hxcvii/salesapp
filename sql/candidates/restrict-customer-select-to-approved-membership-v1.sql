-- Tony8 Production security candidate: customers SELECT must require an approved membership.
-- Candidate only. Do not apply to Production without explicit approval.
-- Aligns the Production policy with the already-verified Staging policy.
-- Preserves personal-owner access and approved organization-admin access.

begin;

drop policy if exists customers_select on public.customers;

create policy customers_select
on public.customers
for select
to authenticated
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
        select 1
          from public.organization_memberships m
         where m.id = customers.membership_id
           and m.organization_id = customers.organization_id
           and m.user_id = (select auth.uid())
           and m.status = 'approved'
      )
      or app_private.is_org_admin(organization_id)
    )
  )
);

do $assert$
declare
  v_qual text;
begin
  select qual into v_qual
    from pg_catalog.pg_policies
   where schemaname = 'public'
     and tablename = 'customers'
     and policyname = 'customers_select'
     and cmd = 'SELECT';

  if v_qual is null
     or position('approved' in v_qual) = 0
     or position('organization_id' in v_qual) = 0
     or position('is_org_admin' in v_qual) = 0 then
    raise exception 'customers_select policy does not contain the expected approved-membership and admin guards';
  end if;
end
$assert$;

commit;
