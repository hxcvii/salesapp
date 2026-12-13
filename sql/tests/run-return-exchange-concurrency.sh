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


# Race 2: seller creates the final quantity reservation while a manager reviews
# an already-pending return on the same organization sale. The manager must wait
# for the parent-sale lock, then approve against the complete committed history.
REVIEW_LOG="$(mktemp)"
ORG_SALE_ID="71000000-0000-0000-0000-000000000001"
ORG_ITEM_ID="71000000-0000-0000-0000-000000000002"
PENDING_RETURN_ID="71000000-0000-0000-0000-000000000006"
MANAGER_ID="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"

set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${ORG_SALE_ID}','race-request-review',jsonb_build_array(jsonb_build_object('sale_item_id','${ORG_ITEM_ID}','quantity',2,'unit_refund_minor',33)));" >"$FIRST_LOG" 2>&1 &
REQUEST_PID=$!
sleep 0.5
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${MANAGER_ID}',false); SELECT public.review_return('${PENDING_RETURN_ID}','approve');" >"$REVIEW_LOG" 2>&1
REVIEW_STATUS=$?
wait "$REQUEST_PID"
REQUEST_STATUS=$?
set -e

if [ "$REQUEST_STATUS" -ne 0 ]; then
  cat "$FIRST_LOG"
  echo "FAIL: request-vs-review race request failed"
  exit 1
fi
if [ "$REVIEW_STATUS" -ne 0 ]; then
  cat "$REVIEW_LOG"
  echo "FAIL: manager review failed after waiting for parent-sale lock"
  exit 1
fi

RACE2="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT status FROM public.sale_returns WHERE id='${PENDING_RETURN_ID}') || ':' || count(*) || ':' || sum(ri.quantity) || ':' || sum(ri.refund_total_minor) FROM public.sale_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE r.sale_id='${ORG_SALE_ID}' AND r.status IN ('requested','approved','completed');")"
if [ "$RACE2" != "approved:2:3.000:100" ]; then
  echo "FAIL: request-vs-review final state mismatch: $RACE2"
  exit 1
fi

echo "PASS: request-vs-manager-review serialized on parent sale; final reservations total qty 3 / refund 100."


# Race 3: manager rejects an existing reservation while seller requests the
# released full quantity. Seller must wait on the parent sale, then see rejection.
REJECT_LOG="$(mktemp)"
REJECT_SALE_ID="72000000-0000-0000-0000-000000000001"
REJECT_ITEM_ID="72000000-0000-0000-0000-000000000002"
REJECT_RETURN_ID="72000000-0000-0000-0000-000000000003"
MANAGER_ID="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"

set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${MANAGER_ID}',false); SELECT public.review_return('${REJECT_RETURN_ID}','reject');" >"$REJECT_LOG" 2>&1 &
REVIEW_PID=$!
sleep 0.5
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${REJECT_SALE_ID}','race-after-rejection',jsonb_build_array(jsonb_build_object('sale_item_id','${REJECT_ITEM_ID}','quantity',3,'unit_refund_minor',34)));" >"$FIRST_LOG" 2>&1
REQUEST_STATUS=$?
wait "$REVIEW_PID"
REVIEW_STATUS=$?
set -e

if [ "$REQUEST_STATUS" -ne 0 ]; then
  cat "$FIRST_LOG"
  echo "FAIL: request after rejection failed"
  exit 1
fi
if [ "$REVIEW_STATUS" -ne 0 ]; then
  cat "$REJECT_LOG"
  echo "FAIL: manager rejection failed"
  exit 1
fi

RACE3="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT status FROM public.sale_returns WHERE id='${REJECT_RETURN_ID}') || ':' || count(*) || ':' || sum(ri.quantity) || ':' || sum(ri.refund_total_minor) FROM public.sale_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE r.sale_id='${REJECT_SALE_ID}' AND r.status IN ('requested','approved','completed');")"
if [ "$RACE3" != "rejected:1:3.000:100" ]; then
  echo "FAIL: reject-vs-request final state mismatch: $RACE3"
  exit 1
fi

echo "PASS: manager rejection released reservation before seller retry; final active reservation qty 3 / refund 100."


# Race 4: request wins the parent lock; the waiting edit must reject after
# observing the committed return history.
REQUEST_EDIT_SALE="73000000-0000-0000-0000-000000000001"
REQUEST_EDIT_ITEM="73000000-0000-0000-0000-000000000002"
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${REQUEST_EDIT_SALE}','race-request-first-edit',jsonb_build_array(jsonb_build_object('sale_item_id','${REQUEST_EDIT_ITEM}','quantity',1,'unit_refund_minor',34)));" >"$FIRST_LOG" 2>&1 &
REQUEST_PID=$!
sleep 0.5
set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.test_edit_sale_with_return_guard('${REQUEST_EDIT_SALE}');" >"$REVIEW_LOG" 2>&1
EDIT_STATUS=$?
wait "$REQUEST_PID"
REQUEST_STATUS=$?
set -e
if [ "$REQUEST_STATUS" -ne 0 ] || [ "$EDIT_STATUS" -eq 0 ] || ! grep -q "Sale has a return" "$REVIEW_LOG"; then
  cat "$FIRST_LOG" "$REVIEW_LOG"
  echo "FAIL: request-first edit race did not preserve return history"
  exit 1
fi
echo "PASS: request acquired parent lock first; waiting edit rejected after observing return history."

# Race 5: edit wins the parent lock; the waiting request proceeds after commit.
EDIT_REQUEST_SALE="74000000-0000-0000-0000-000000000001"
EDIT_REQUEST_ITEM="74000000-0000-0000-0000-000000000002"
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.test_edit_sale_with_return_guard('${EDIT_REQUEST_SALE}');" >"$REVIEW_LOG" 2>&1 &
EDIT_PID=$!
sleep 0.5
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${EDIT_REQUEST_SALE}','race-edit-first-request',jsonb_build_array(jsonb_build_object('sale_item_id','${EDIT_REQUEST_ITEM}','quantity',1,'unit_refund_minor',34)));" >"$FIRST_LOG" 2>&1
REQUEST_STATUS=$?
wait "$EDIT_PID"
EDIT_STATUS=$?
if [ "$REQUEST_STATUS" -ne 0 ] || [ "$EDIT_STATUS" -ne 0 ]; then
  cat "$FIRST_LOG" "$REVIEW_LOG"
  echo "FAIL: edit-first request race lost an operation"
  exit 1
fi
RACE5="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT description || ':' || count(*) || ':' || coalesce(sum(ri.quantity),0) FROM public.sales s LEFT JOIN public.sale_returns r ON r.sale_id=s.id AND r.status IN ('requested','approved','completed') LEFT JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE s.id='${EDIT_REQUEST_SALE}' GROUP BY s.description;")"
if [ "$RACE5" != "race-edit-first:1:1.000" ]; then
  echo "FAIL: edit-first request final state mismatch: $RACE5"
  exit 1
fi
echo "PASS: edit acquired parent lock first; subsequent request serialized and persisted."


# Race 6: seller starts an exchange first; ordinary return waits, then must
# reject an overlapping quantity reservation after the exchange commits.
EXCHANGE_SALE="75000000-0000-0000-0000-000000000001"
EXCHANGE_ITEM="75000000-0000-0000-0000-000000000002"
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.exchange_sale('${EXCHANGE_SALE}',jsonb_build_array(jsonb_build_object('sale_item_id','${EXCHANGE_ITEM}','quantity',2,'unit_refund_minor',34)),jsonb_build_array(jsonb_build_object('item_name','replacement item','item_type','product','quantity',1,'unit_price_minor',100)),'race-exchange-first');" >"$REVIEW_LOG" 2>&1 &
EXCHANGE_PID=$!
sleep 0.5
set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${EXCHANGE_SALE}','race-return-after-exchange',jsonb_build_array(jsonb_build_object('sale_item_id','${EXCHANGE_ITEM}','quantity',2,'unit_refund_minor',34)));" >"$FIRST_LOG" 2>&1
REQUEST_STATUS=$?
wait "$EXCHANGE_PID"
EXCHANGE_STATUS=$?
set -e
if [ "$EXCHANGE_STATUS" -ne 0 ] || [ "$REQUEST_STATUS" -eq 0 ] || ! grep -qi "exceeds remaining quantity" "$FIRST_LOG"; then
  cat "$REVIEW_LOG" "$FIRST_LOG"
  echo "FAIL: exchange-vs-return race did not reject overlapping reservation"
  exit 1
fi
RACE6="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT count(*) || ':' || sum(ri.quantity) || ':' || sum(ri.refund_total_minor) || ':' || bool_or(r.exchange_items IS NOT NULL) FROM public.sale_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE r.sale_id='${EXCHANGE_SALE}' AND r.status IN ('requested','approved','completed');")"
if [ "$RACE6" != "1:2.000:67:true" ]; then
  echo "FAIL: exchange-vs-return final state mismatch: $RACE6"
  exit 1
fi
echo "PASS: exchange reservation serialized first; overlapping ordinary return rejected; exchange reservation qty 2 / refund 67 retained."


# Race 7: manager approves an existing exchange while seller submits an
# overlapping ordinary return. Approval holds the parent lock through apply.
EXAPP_SALE="76000000-0000-0000-0000-000000000001"
EXAPP_ITEM="76000000-0000-0000-0000-000000000002"
EXAPP_RETURN="76000000-0000-0000-0000-000000000003"
MANAGER_ID="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${MANAGER_ID}',false); SELECT public.review_return('${EXAPP_RETURN}','approve');" >"$REVIEW_LOG" 2>&1 &
APPROVE_PID=$!
sleep 0.5
set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${EXAPP_SALE}','race-return-during-exchange-approval',jsonb_build_array(jsonb_build_object('sale_item_id','${EXAPP_ITEM}','quantity',2,'unit_refund_minor',34)));" >"$FIRST_LOG" 2>&1
REQUEST_STATUS=$?
wait "$APPROVE_PID"
APPROVE_STATUS=$?
set -e
if [ "$APPROVE_STATUS" -ne 0 ] || [ "$REQUEST_STATUS" -eq 0 ] || ! grep -qi "exceeds remaining quantity" "$FIRST_LOG"; then
  cat "$REVIEW_LOG" "$FIRST_LOG"
  echo "FAIL: exchange-approval-vs-return race did not reject overlap"
  exit 1
fi
RACE7="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT r.status || ':' || count(*) || ':' || sum(ri.quantity) || ':' || sum(ri.refund_total_minor) || ':' || (r.exchange_sale_id IS NOT NULL) FROM public.sale_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE r.id='${EXAPP_RETURN}' GROUP BY r.status,r.exchange_sale_id;")"
if [ "$RACE7" != "approved:1:2.000:67:true" ]; then
  echo "FAIL: exchange-approval-vs-return final state mismatch: $RACE7"
  exit 1
fi
echo "PASS: exchange approval/apply serialized before overlapping return; approved exchange qty 2 / refund 67 applied."


# Race 8: two exchange RPCs compete for the same original sale item.
EXEX_SALE="77000000-0000-0000-0000-000000000001"
EXEX_ITEM="77000000-0000-0000-0000-000000000002"
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.exchange_sale('${EXEX_SALE}',jsonb_build_array(jsonb_build_object('sale_item_id','${EXEX_ITEM}','quantity',2,'unit_refund_minor',34)),jsonb_build_array(jsonb_build_object('item_name','replacement one','item_type','product','quantity',1,'unit_price_minor',50)),'race-exchange-vs-exchange-first');" >"${REVIEW_LOG}" 2>&1 &
EXEX_FIRST_PID=$!
sleep 0.5
set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.exchange_sale('${EXEX_SALE}',jsonb_build_array(jsonb_build_object('sale_item_id','${EXEX_ITEM}','quantity',2,'unit_refund_minor',34)),jsonb_build_array(jsonb_build_object('item_name','replacement two','item_type','product','quantity',1,'unit_price_minor',50)),'race-exchange-vs-exchange-second');" >"${FIRST_LOG}" 2>&1
EXEX_SECOND_STATUS=$?
wait "${EXEX_FIRST_PID}"
EXEX_FIRST_STATUS=$?
set -e
if [ "${EXEX_FIRST_STATUS}" -ne 0 ] || [ "${EXEX_SECOND_STATUS}" -eq 0 ] || ! grep -qi "exceeds remaining quantity" "${FIRST_LOG}"; then
  cat "${REVIEW_LOG}" "${FIRST_LOG}"
  echo "FAIL: exchange-vs-exchange race did not reject overlapping exchange"
  exit 1
fi
RACE8="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT count(*) || ':' || sum(ri.quantity) || ':' || sum(ri.refund_total_minor) || ':' || bool_and(r.exchange_items IS NOT NULL) FROM public.sale_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE r.sale_id='${EXEX_SALE}' AND r.status IN ('requested','approved','completed');")"
if [ "${RACE8}" != "1:2.000:67:true" ]; then
  echo "FAIL: exchange-vs-exchange final state mismatch: ${RACE8}"
  exit 1
fi
echo "PASS: exchange-vs-exchange serialized on parent sale; second overlapping exchange rejected; one exchange reservation qty 2 / refund 67 retained."

