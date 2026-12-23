-- Tony8 Production security remediation candidate
-- Purpose: remove the broad organization-sale UPDATE policy.
-- Apply only through an approved, reviewed Production migration.
-- The current v103 client uses public.sale_delete_own(p_id, p_reason) for org sale voiding.
-- This candidate does not change the personal-owner UPDATE policy.

begin;

drop policy if exists sales_void_org_own_recent on public.sales;

do $$
declare
  v_remaining integer;
  v_personal_exists boolean;
begin
  select count(*)
    into v_remaining
    from pg_catalog.pg_policies
   where schemaname = 'public'
     and tablename = 'sales'
     and cmd = 'UPDATE'
     and policyname <> 'sales_update_personal_owner';

  select exists (
    select 1
      from pg_catalog.pg_policies
     where schemaname = 'public'
       and tablename = 'sales'
       and cmd = 'UPDATE'
       and policyname = 'sales_update_personal_owner'
  ) into v_personal_exists;

  if v_remaining <> 0 then
    raise exception 'Unexpected sales UPDATE policies remain: %', v_remaining;
  end if;

  if not v_personal_exists then
    raise exception 'Expected personal-owner UPDATE policy is missing';
  end if;

  if to_regprocedure('public.sale_delete_own(uuid,text)') is null
     or not has_function_privilege('authenticated', 'public.sale_delete_own(uuid,text)', 'EXECUTE') then
    raise exception 'Supported sale_delete_own RPC is missing or not executable by authenticated';
  end if;
end
$$;

commit;
