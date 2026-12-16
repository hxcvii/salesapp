-- Isolated ACL regression test. Does not connect to Supabase.
create role anon nologin;
create role authenticated nologin;

create function public.log_client_error(integer,text,text)
returns boolean language sql security definer
as $fn$ select true $fn$;

grant execute on function public.log_client_error(integer,text,text) to anon, authenticated;

\ir ../../sql/candidates/restrict-anon-client-error-logging-v1.sql

do $$
begin
  if has_function_privilege('anon',
       'public.log_client_error(integer,text,text)', 'EXECUTE') then
    raise exception 'anon must not be able to execute log_client_error';
  end if;
  if not has_function_privilege('authenticated',
       'public.log_client_error(integer,text,text)', 'EXECUTE') then
    raise exception 'authenticated must retain execute permission';
  end if;
end
$$;

drop function public.log_client_error(integer,text,text);
drop role anon;
drop role authenticated;
