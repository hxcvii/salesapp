#!/usr/bin/env bash
set -euo pipefail

psql -v ON_ERROR_STOP=1 -f sql/tests/return-exchange-postgres-concurrency-setup.sql

FIRST_LOG="$(mktemp)"
SECOND_LOG="$(mktemp)"
USER_ID="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
SALE_ID="70000000-0000-0000-0000-000000000001"
ITEM_ID="70000000-0000-0000-0000-000000000002"

set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${SALE_ID}','race-first',jsonb_build_array(jsonb_build_object('sale_item_id','${ITEM_ID}','quantity',2,'unit_refund_minor',33)));" >"$FIRST_LOG" 2>&1 &
FIRST_PID=$!
sleep 0.5
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${SALE_ID}','race-second',jsonb_build_array(jsonb_build_object('sale_item_id','${ITEM_ID}','quantity',2,'unit_refund_minor',33)));" >"$SECOND_LOG" 2>&1
SECOND_STATUS=$?
wait "$FIRST_PID"
FIRST_STATUS=$?
set -e

if [ "$FIRST_STATUS" -ne 0 ]; then
  cat "$FIRST_LOG"
  echo "FAIL: first concurrent return did not commit"
  exit 1
fi

if [ "$SECOND_STATUS" -eq 0 ]; then
  cat "$SECOND_LOG"
  echo "FAIL: second concurrent return was not rejected"
  exit 1
fi

if ! grep -q "Return exceeds remaining quantity" "$SECOND_LOG"; then
  cat "$SECOND_LOG"
  echo "FAIL: second session failed for an unexpected reason"
  exit 1
fi

ACTUAL="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT count(*) || ':' || sum(ri.quantity) || ':' || sum(ri.refund_total_minor) FROM public.sale_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE r.sale_id='${SALE_ID}' AND r.status IN ('requested','approved','completed');")"
if [ "$ACTUAL" != "1:2.000:67" ]; then
  echo "FAIL: expected exactly one reservation (qty 2, refund 67), got $ACTUAL"
  exit 1
fi

echo "PASS: parent-sale lock serialized competing returns; one reservation committed, the competing over-return was rejected."
