-- Real pg_net transaction semantics smoke test.
-- Runs only against the disposable local Supabase database in CI.
-- Uses loopback port 1 (no external endpoint and no real push credentials).
-- Supabase documents that HTTP requests start only after transaction commit.

DO $test$
DECLARE
  v_rolled_back_id bigint;
  v_committed_id bigint;
BEGIN
  IF to_regclass('net.http_request_queue') IS NULL
     OR to_regclass('net._http_response') IS NULL THEN
    RAISE EXCEPTION 'pg_net extension is unavailable in this isolated test database';
  END IF;

  -- Queue inside a nested transaction, then deliberately roll it back.
  BEGIN
    v_rolled_back_id := net.http_post(
      url := 'http://127.0.0.1:1/tony8-pgnet-rollback-probe',
      body := jsonb_build_object('probe', 'tony8-rollback-' || txid_current()),
      timeout_milliseconds := 250
    );
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'intentional pg_net rollback probe';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    NULL;
  END;

  IF v_rolled_back_id IS NULL THEN
    RAISE EXCEPTION 'pg_net rollback probe did not return a request id';
  END IF;

  IF EXISTS (SELECT 1 FROM net.http_request_queue WHERE id = v_rolled_back_id)
     OR EXISTS (SELECT 1 FROM net._http_response WHERE id = v_rolled_back_id) THEN
    RAISE EXCEPTION 'rolled-back pg_net request % remained queued or was processed', v_rolled_back_id;
  END IF;

  -- A committed request must be observable either waiting in the queue or
  -- already moved to the response table by the local pg_net worker.
  v_committed_id := net.http_post(
    url := 'http://127.0.0.1:1/tony8-pgnet-commit-probe',
    body := jsonb_build_object('probe', 'tony8-commit-' || txid_current()),
    timeout_milliseconds := 250
  );

  IF v_committed_id IS NULL THEN
    RAISE EXCEPTION 'pg_net commit probe did not return a request id';
  END IF;

  PERFORM pg_sleep(0.5);

  IF NOT EXISTS (SELECT 1 FROM net.http_request_queue WHERE id = v_committed_id)
     AND NOT EXISTS (SELECT 1 FROM net._http_response WHERE id = v_committed_id) THEN
    RAISE EXCEPTION 'committed pg_net request % is neither queued nor processed', v_committed_id;
  END IF;

  RAISE NOTICE 'PASS: rollback request % is absent; committed request % is queued or processed',
    v_rolled_back_id, v_committed_id;
END
$test$;
