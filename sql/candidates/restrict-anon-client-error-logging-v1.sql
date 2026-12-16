-- Candidate only
begin;
revoke execute on function public.log_client_error(integer,text,text) from anon;
commit;
