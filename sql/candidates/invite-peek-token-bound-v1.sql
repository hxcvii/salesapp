-- CANDIDATE ONLY — do not run against Production or Staging without explicit approval.
-- Purpose: reject malformed/oversized invite tokens before indexed lookup.
-- Generated invite tokens are exactly 12 chars from this alphabet:
-- ABCDEFGHJKLMNPQRSTUVWXYZ23456789
-- CREATE OR REPLACE preserves the existing function ACL; this script does not
-- issue GRANT/REVOKE statements or change any table/data.
CREATE OR REPLACE FUNCTION public.invite_peek(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  i public.org_invites%rowtype;
  o public.organizations%rowtype;
  v_token text := upper(btrim(coalesce(p_token, '')));
begin
  if v_token !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{12}$' then
    return jsonb_build_object('ok', false);
  end if;

  select * into i
    from public.org_invites
   where token = v_token;

  if not found or i.revoked or i.expires_at <= now() or i.used >= i.max_uses then
    return jsonb_build_object('ok', false);
  end if;

  select * into o from public.organizations where id = i.organization_id;
  return jsonb_build_object(
    'ok', true,
    'kind', i.kind,
    'role', i.role,
    'org_name', o.name,
    'expires_at', i.expires_at,
    'org_code', case when i.kind = 'guard' then o.invite_code else null end
  );
end
$function$;
