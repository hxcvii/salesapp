-- Tony8 v103 — proposed hardening patch for push subscription ownership.
-- STATUS: REVIEW ONLY. NOT EXECUTED against Supabase.
-- Project: hdblioqfcudgkgdfwnlh
--
-- Finding:
-- save_push_subscription() currently performs ON CONFLICT(endpoint) DO UPDATE
-- and unconditionally assigns user_id = auth.uid(). A caller who can submit
-- another user's endpoint could reassign that endpoint's subscription.
--
-- This replacement allows updates only when the conflicting row already
-- belongs to the authenticated caller. A collision owned by another user
-- raises an error and does not change ownership.
--
-- Apply only after staging backup + two-user regression tests. Do not apply
-- directly to production from this file.

begin;

create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_ua text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := auth.uid();
  v_rows integer;
begin
  if v_uid is null then
    raise exception 'Not authorized';
  end if;

  if coalesce(length(p_endpoint), 0) < 10
     or length(p_endpoint) > 600
     or p_endpoint !~ '^https://'
     or coalesce(btrim(p_p256dh), '') = ''
     or coalesce(btrim(p_auth), '') = '' then
    raise exception 'Invalid subscription';
  end if;

  insert into public.push_subscriptions
    (user_id, endpoint, p256dh, auth, user_agent)
  values
    (v_uid, p_endpoint, p_p256dh, p_auth, left(p_ua, 120))
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent
    where public.push_subscriptions.user_id = v_uid;

  get diagnostics v_rows = row_count;

  if v_rows <> 1 then
    raise exception 'Subscription endpoint belongs to another account';
  end if;
end;
$function$;

-- Keep execution limited to signed-in users and trusted server-side code.
revoke all on function public.save_push_subscription(text, text, text, text)
  from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text)
  to authenticated, service_role;

commit;

-- Required staging verification before production approval:
-- 1) User A registers a new endpoint: succeeds.
-- 2) User A refreshes the same endpoint: succeeds and updates its keys.
-- 3) User B submits User A's endpoint: fails; owner, keys and user_agent unchanged.
-- 4) Anonymous caller: fails.
-- 5) User A deletes their own endpoint: succeeds.
-- 6) User B cannot delete User A's endpoint.
-- 7) Re-run the normal Android PWA subscribe/unsubscribe and test-notification flow.
-- Verify all assertions against a disposable staging database with two test users.
