-- Candidate hardening for accounting bridge failure-rate keying.
-- Supabase's managed API gateway supplies cf-connecting-ip.
-- Never fall back to caller-controlled x-real-ip.
-- Candidate only: do not apply to Production without explicit approval.

begin;

create or replace function app_private.acc_client_key(p_org uuid)
returns text
language plpgsql
stable
set search_path = pg_catalog
as $function$
declare
  h jsonb;
  ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    h := null;
  end;

  -- Trust only the client-IP header supplied by the managed Supabase edge.
  -- x-real-ip is intentionally ignored because request headers are not
  -- an application-authenticated identity signal.
  ip := nullif(btrim(coalesce(h->>'cf-connecting-ip', '')), '');

  if p_org is null then
    return null;
  end if;

  if ip is null or length(ip) > 64 or ip ~ '[,[:space:]]' then
    return 'acc:' || p_org::text || ':noip';
  end if;

  begin
    ip := host(ip::inet);
  exception when others then
    return 'acc:' || p_org::text || ':noip';
  end;

  return 'acc:' || p_org::text || ':' || ip;
end
$function$;

commit;
