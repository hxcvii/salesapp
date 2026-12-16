-- Tony8 security candidate — do not apply to Production without explicit approval.
-- Read-only audit found an explicit EXECUTE grant to anon on this SECURITY DEFINER RPC.
-- The active v103 UI can call this telemetry endpoint while in unauthenticated guard mode.
-- This candidate intentionally stops anonymous telemetry; authenticated telemetry remains enabled.
-- Revoke PUBLIC as defense against inherited default function EXECUTE privileges.

begin;

do $$
begin
  if to_regprocedure('public.log_client_error(integer,text,text)') is null then
    raise exception 'Expected log_client_error(integer,text,text) function is missing';
  end if;
  if not has_function_privilege('authenticated',
       'public.log_client_error(integer,text,text)', 'EXECUTE') then
    raise exception 'Authenticated EXECUTE grant is missing before remediation';
  end if;
end
$$;

revoke execute on function public.log_client_error(integer,text,text) from PUBLIC, anon;

do $$
begin
  if has_function_privilege('anon',
       'public.log_client_error(integer,text,text)', 'EXECUTE') then
    raise exception 'Anonymous EXECUTE remains effective after revocation';
  end if;
  if not has_function_privilege('authenticated',
       'public.log_client_error(integer,text,text)', 'EXECUTE') then
    raise exception 'Authenticated EXECUTE was not preserved';
  end if;
end
$$;

commit;
