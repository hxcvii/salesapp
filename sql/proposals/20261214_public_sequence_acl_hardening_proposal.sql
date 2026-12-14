-- PROPOSAL ONLY — NOT A MIGRATION.
-- Do not run against Production.
-- Target: disposable, schema-faithful Supabase staging only, after the test gates
-- in production-acl-fk-closure-followup-2026-12-14.md have been satisfied.
--
-- Intent:
--   * Remove unnecessary anon/authenticated sequence access on existing public sequences.
--   * Prevent the same grants from being inherited by future public sequences created
--     by postgres or supabase_admin.
--   * Preserve postgres and service_role privileges.
--
-- Existing sequence ACL evidence (Production catalog, 2026-12-14):
--   app_errors_id_seq, audit_log_id_seq, nh_log_id_seq, notif_log_id_seq
--   all grant SELECT/UPDATE/USAGE to anon, authenticated, service_role, postgres.
--
-- Candidate statements for staging only:

REVOKE ALL PRIVILEGES ON SEQUENCE
  public.app_errors_id_seq,
  public.audit_log_id_seq,
  public.nh_log_id_seq,
  public.notif_log_id_seq
FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM anon, authenticated;

-- Required staging assertions (run as a privileged test harness):
--   has_sequence_privilege('anon', 'public.app_errors_id_seq', 'USAGE') = false
--   has_sequence_privilege('authenticated', 'public.app_errors_id_seq', 'USAGE') = false
--   has_sequence_privilege('service_role', 'public.app_errors_id_seq', 'USAGE') = true
--   has_sequence_privilege('postgres', 'public.app_errors_id_seq', 'USAGE') = true
-- Repeat for all four existing sequences.
--
-- Behavioral tests must prove that:
--   1. anon can still invoke the intended log_client_error RPC and the definer inserts
--      app_errors successfully without caller sequence privileges;
--   2. audit_trg can insert audit_log rows from supported business writes;
--   3. push_soft can insert notif_log rows and push delivery behavior is unchanged;
--   4. all supported service_role flows continue to work;
--   5. no client path depends on direct nextval/currval or direct inserts to these sequences.
--
-- Rollback (only if this exact proposal was applied in staging and rollback is needed):
-- GRANT SELECT, UPDATE, USAGE ON SEQUENCE
--   public.app_errors_id_seq, public.audit_log_id_seq,
--   public.nh_log_id_seq, public.notif_log_id_seq
-- TO anon, authenticated;
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
--   GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO anon, authenticated;
-- ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
--   GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO anon, authenticated;
--
-- This file is intentionally outside migration directories and is not wired to CI
-- deployment. It is a review artifact, not authorization to change Production.
