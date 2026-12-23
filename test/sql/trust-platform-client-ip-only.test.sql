-- Isolated regression test: caller-supplied x-real-ip must not control
-- accounting bridge rate-limit identity. No Supabase connection or data.

create schema app_private;

create function app_private.acc_client_key(p_org uuid)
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

  ip := nullif(btrim(coalesce(h->>'cf-connecting-ip', '')), '');
  if p_org is null then return null; end if;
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

do $test$
declare
  org_id constant uuid := '11111111-2222-3333-4444-555555555555';
  got text;
begin
  -- Trusted platform header: valid IPv4 is normalized.
  perform set_config('request.headers', '{"cf-connecting-ip":"203.0.113.7"}', true);
  got := app_private.acc_client_key(org_id);
  if got <> 'acc:' || org_id::text || ':203.0.113.7' then
    raise exception 'Trusted IPv4 header not normalized: %', got;
  end if;

  -- A caller-supplied x-real-ip alone must not influence the bucket.
  perform set_config('request.headers', '{"x-real-ip":"198.51.100.99"}', true);
  got := app_private.acc_client_key(org_id);
  if got <> 'acc:' || org_id::text || ':noip' then
    raise exception 'Untrusted x-real-ip was accepted: %', got;
  end if;

  -- An invalid platform header must not trigger fallback to x-real-ip.
  perform set_config('request.headers', '{"cf-connecting-ip":"not-an-ip","x-real-ip":"198.51.100.99"}', true);
  got := app_private.acc_client_key(org_id);
  if got <> 'acc:' || org_id::text || ':noip' then
    raise exception 'Invalid trusted header fell back to x-real-ip: %', got;
  end if;

  -- Multiple addresses / whitespace are rejected rather than parsed ambiguously.
  perform set_config('request.headers', '{"cf-connecting-ip":"203.0.113.7, 198.51.100.2"}', true);
  got := app_private.acc_client_key(org_id);
  if got <> 'acc:' || org_id::text || ':noip' then
    raise exception 'Forwarded IP chain was accepted: %', got;
  end if;

  -- IPv6 normalization.
  perform set_config('request.headers', '{"cf-connecting-ip":"2001:0db8:0:0:0:0:0:1"}', true);
  got := app_private.acc_client_key(org_id);
  if got <> 'acc:' || org_id::text || ':2001:db8::1' then
    raise exception 'Trusted IPv6 header not normalized: %', got;
  end if;

  -- Null org never produces a key.
  if app_private.acc_client_key(null) is not null then
    raise exception 'Null organization unexpectedly produced a key';
  end if;
end
$test$;

drop schema app_private cascade;

do $done$ begin raise notice 'PASS: only trusted cf-connecting-ip influences acc_client_key'; end $done$;
