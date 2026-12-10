-- Tony8 v103 — push subscription ownership regression test
-- STAGING ONLY. Run AFTER applying:
-- docs/patches/2026-12-10-protect-push-subscription-owner.sql
--
-- Replace both UUID placeholders with two EXISTING test-user IDs from the
-- disposable staging project's auth.users table. Never use production users.
-- Run the whole script in one SQL session. It rolls back all test data.
--
-- This tests the database function logic using Supabase's request.jwt.claim.sub
-- setting, and separately checks the EXECUTE grants for anon/authenticated.
-- It does not replace a real two-device PWA test.

begin;

do $test$
declare
  v_user_a uuid := '11111111-1111-4111-8111-111111111111'; -- REPLACE
  v_user_b uuid := '22222222-2222-4222-8222-222222222222'; -- REPLACE
  v_endpoint text := 'https://staging.invalid/tony8-owner-test/' || gen_random_uuid()::text;
  v_rejected boolean := false;
  v_count integer;
  v_owner uuid;
  v_p256dh text;
  v_auth text;
  v_user_agent text;
begin
  if v_user_a = v_user_b then
    raise exception 'Test requires two different user IDs';
  end if;

  if not exists (select 1 from auth.users where id = v_user_a)
     or not exists (select 1 from auth.users where id = v_user_b) then
    raise exception 'Both UUIDs must belong to existing staging auth.users records';
  end if;

  if has_function_privilege('anon',
       'public.save_push_subscription(text,text,text,text)', 'EXECUTE') then
    raise exception 'FAIL: anon can execute save_push_subscription';
  end if;
  if not has_function_privilege('authenticated',
       'public.save_push_subscription(text,text,text,text)', 'EXECUTE') then
    raise exception 'FAIL: authenticated cannot execute save_push_subscription';
  end if;
  if has_function_privilege('anon',
       'public.delete_push_subscription(text)', 'EXECUTE') then
    raise exception 'FAIL: anon can execute delete_push_subscription';
  end if;
  if not has_function_privilege('authenticated',
       'public.delete_push_subscription(text)', 'EXECUTE') then
    raise exception 'FAIL: authenticated cannot execute delete_push_subscription';
  end if;

  -- 1. User A registers a new endpoint.
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  perform public.save_push_subscription(v_endpoint, 'key-A-first', 'auth-A-first', 'staging-A');

  -- 2. User A refreshes the same endpoint; keys and agent should update.
  perform public.save_push_subscription(v_endpoint, 'key-A-refresh', 'auth-A-refresh', 'staging-A-refresh');

  -- 3. User B must not be able to take over User A's endpoint.
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  begin
    perform public.save_push_subscription(v_endpoint, 'key-B', 'auth-B', 'staging-B');
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'FAIL: User B was able to overwrite User A endpoint';
  end if;

  select user_id, p256dh, auth, user_agent
    into v_owner, v_p256dh, v_auth, v_user_agent
    from public.push_subscriptions
   where endpoint = v_endpoint;

  if v_owner is distinct from v_user_a
     or v_p256dh is distinct from 'key-A-refresh'
     or v_auth is distinct from 'auth-A-refresh'
     or v_user_agent is distinct from 'staging-A-refresh' then
    raise exception 'FAIL: ownership or subscription data changed after User B collision';
  end if;

  -- 4. User B cannot delete User A's endpoint.
  perform public.delete_push_subscription(v_endpoint);
  select count(*) into v_count
    from public.push_subscriptions
   where endpoint = v_endpoint and user_id = v_user_a;
  if v_count <> 1 then
    raise exception 'FAIL: User B deleted or altered User A endpoint';
  end if;

  -- 5. Anonymous call must fail because auth.uid() is NULL.
  perform set_config('request.jwt.claim.sub', '', true);
  v_rejected := false;
  begin
    perform public.save_push_subscription(v_endpoint, 'anon-key', 'anon-auth', 'anon');
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'FAIL: anonymous save unexpectedly succeeded';
  end if;

  -- 6. User A can delete their own endpoint.
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  perform public.delete_push_subscription(v_endpoint);
  select count(*) into v_count
    from public.push_subscriptions
   where endpoint = v_endpoint;
  if v_count <> 0 then
    raise exception 'FAIL: User A could not delete their own endpoint';
  end if;

  raise notice 'PASS: owner refresh, cross-user takeover rejection, anon rejection, cross-user delete protection, owner delete, and grants.';
end;
$test$;

rollback;
