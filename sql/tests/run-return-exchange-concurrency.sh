#!/usr/bin/env bash
set -euo pipefail

psql -v ON_ERROR_STOP=1 -f sql/tests/return-exchange-postgres-concurrency-setup.sql

FIRST_LOG="$(mktemp)"
SECOND_LOG="$(mktemp)"
USER_ID="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
SALE_ID="68000000-0000-0000-0000-000000000001"
ITEM_ID="68000000-0000-0000-0000-000000000002"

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

# Race 9: actual seller edit RPC races with return creation.
# Request gets the parent lock first; the real seller edit must wait, then reject
# after it sees committed return history without deleting the original sale item.
REAL_SELLER_SALE="78000000-0000-0000-0000-000000000001"
REAL_SELLER_ITEM="78000000-0000-0000-0000-000000000002"
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${REAL_SELLER_SALE}','race-request-first-real-seller-edit',jsonb_build_array(jsonb_build_object('sale_item_id','${REAL_SELLER_ITEM}','quantity',2,'unit_refund_minor',33)));" >"${FIRST_LOG}" 2>&1 &
REAL_SELLER_REQUEST_PID=$!
sleep 0.5
set +e
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.edit_org_sale_v2('${REAL_SELLER_SALE}',NULL,'seller edit after return',100,jsonb_build_array(jsonb_build_object('item_name','real seller edit item','item_type','product','quantity',3,'unit_price_minor',34,'discount_minor',0,'tax_minor',0,'line_total_minor',100,'currency_code','IRT')),NULL);" >"${REVIEW_LOG}" 2>&1
REAL_SELLER_EDIT_STATUS=$?
wait "${REAL_SELLER_REQUEST_PID}"
REAL_SELLER_REQUEST_STATUS=$?
set -e
if [ "${REAL_SELLER_REQUEST_STATUS}" -ne 0 ] || [ "${REAL_SELLER_EDIT_STATUS}" -eq 0 ] || ! grep -qi "Sale has a return" "${REVIEW_LOG}"; then
  cat "${FIRST_LOG}" "${REVIEW_LOG}"
  echo "FAIL: actual seller edit RPC did not serialize/reject after return"
  exit 1
fi
REAL_SELLER_FINAL="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT s.description || ':' || (SELECT count(*) FROM public.sale_items i WHERE i.sale_id=s.id) || ':' || sum(ri.quantity) || ':' || sum(ri.refund_total_minor) FROM public.sales s JOIN public.sale_returns r ON r.sale_id=s.id AND r.status IN ('requested','approved','completed') JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE s.id='${REAL_SELLER_SALE}' GROUP BY s.id,s.description;")"
if [ "${REAL_SELLER_FINAL}" != "real seller edit race:1:2.000:67" ]; then
  echo "FAIL: actual seller edit race final state mismatch: ${REAL_SELLER_FINAL}"
  exit 1
fi
echo "PASS: actual seller edit RPC waited for return and rejected; original item and qty 2/refund 67 reservation preserved."


# Race 10: actual manager quick-sale edit RPC gets the parent lock first.
# A waiting seller return uses the legacy amount-only path after manager commit.
REAL_MANAGER_SALE="79000000-0000-0000-0000-000000000001"
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${MANAGER_ID}',false); SELECT public.edit_org_sale_manager_v2('${REAL_MANAGER_SALE}',NULL,'race-real-manager-edit-first',120,'[]'::jsonb,'manager race reason',NULL);" >"${REVIEW_LOG}" 2>&1 &
REAL_MANAGER_EDIT_PID=$!
sleep 0.5
psql -v ON_ERROR_STOP=1 -c "SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${REAL_MANAGER_SALE}','race-return-after-real-manager-edit',jsonb_build_array(jsonb_build_object('sale_item_id',NULL,'quantity',1,'unit_refund_minor',100)));" >"${FIRST_LOG}" 2>&1
REAL_MANAGER_REQUEST_STATUS=$?
wait "${REAL_MANAGER_EDIT_PID}"
REAL_MANAGER_EDIT_STATUS=$?
if [ "${REAL_MANAGER_REQUEST_STATUS}" -ne 0 ] || [ "${REAL_MANAGER_EDIT_STATUS}" -ne 0 ]; then
  cat "${REVIEW_LOG}" "${FIRST_LOG}"
  echo "FAIL: actual manager edit-first race lost an operation"
  exit 1
fi
REAL_MANAGER_FINAL="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT s.description || ':' || s.amount_minor || ':' || count(*) || ':' || sum(ri.refund_total_minor) FROM public.sales s JOIN public.sale_returns r ON r.sale_id=s.id AND r.status IN ('requested','approved','completed') JOIN public.sale_return_items ri ON ri.return_id=r.id WHERE s.id='${REAL_MANAGER_SALE}' GROUP BY s.id,s.description,s.amount_minor;")"
if [ "${REAL_MANAGER_FINAL}" != "race-real-manager-edit-first:120:1:100" ]; then
  echo "FAIL: actual manager edit-first final state mismatch: ${REAL_MANAGER_FINAL}"
  exit 1
fi
echo "PASS: actual manager edit RPC acquired parent lock first; waiting legacy return persisted against updated amount."

# Race 11: the validation trigger itself must acquire the parent-sale lock.
# This intentionally uses the privileged PostgreSQL role to exercise a direct
# table-write path outside the supported RPCs. The trigger must still serialize
# the item insert behind a concurrent parent-sale lock.
TRIGGER_LOCK_SALE="89000000-0000-0000-0000-000000000001"
TRIGGER_LOCK_ITEM="89000000-0000-0000-0000-000000000002"
TRIGGER_LOCK_RETURN="89000000-0000-0000-0000-000000000003"
TRIGGER_LOCK_ROW="89000000-0000-0000-0000-000000000004"
psql -v ON_ERROR_STOP=1 -c "INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code) VALUES ('${TRIGGER_LOCK_SALE}','personal','${USER_ID}','trigger-only lock test',100,'IRT'); INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code) VALUES ('${TRIGGER_LOCK_ITEM}','${TRIGGER_LOCK_SALE}','trigger lock item',1,100,100,'IRT');"

: >"${REVIEW_LOG}"
printf '%s\n' "BEGIN;" "SELECT id FROM public.sales WHERE id='${TRIGGER_LOCK_SALE}' FOR UPDATE;" "SELECT pg_sleep(3);" "COMMIT;" | stdbuf -o0 psql -At -v ON_ERROR_STOP=1 >"${REVIEW_LOG}" 2>&1 &
TRIGGER_LOCK_HOLDER_PID=$!
# Wait until the holder has printed the locked sale ID, proving FOR UPDATE ran.
for attempt in $(seq 1 50); do
  if grep -q "${TRIGGER_LOCK_SALE}" "${REVIEW_LOG}"; then break; fi
  if ! kill -0 "${TRIGGER_LOCK_HOLDER_PID}" 2>/dev/null; then
    cat "${REVIEW_LOG}"
    echo "FAIL: parent-lock holder exited before acquiring the lock"
    exit 1
  fi
  sleep 0.1
done
if ! grep -q "${TRIGGER_LOCK_SALE}" "${REVIEW_LOG}"; then
  cat "${REVIEW_LOG}"
  echo "FAIL: timed out waiting for parent-sale lock holder"
  exit 1
fi
TRIGGER_LOCK_START="$(date +%s%N)"
set +e
psql -v ON_ERROR_STOP=1 -c "BEGIN; INSERT INTO public.sale_returns(id,sale_id,created_by,status) VALUES ('${TRIGGER_LOCK_RETURN}','${TRIGGER_LOCK_SALE}','${USER_ID}','completed'); INSERT INTO public.sale_return_items(id,return_id,sale_id,sale_item_id,item_name,quantity,unit_refund_minor,refund_total_minor,currency_code) VALUES ('${TRIGGER_LOCK_ROW}','${TRIGGER_LOCK_RETURN}','${TRIGGER_LOCK_SALE}','${TRIGGER_LOCK_ITEM}','trigger lock item',1,100,100,'IRT'); COMMIT;" >"${FIRST_LOG}" 2>&1
TRIGGER_INSERT_STATUS=$?
wait "${TRIGGER_LOCK_HOLDER_PID}"
TRIGGER_HOLDER_STATUS=$?
set -e
TRIGGER_LOCK_END="$(date +%s%N)"
TRIGGER_LOCK_ELAPSED_MS="$(( (TRIGGER_LOCK_END - TRIGGER_LOCK_START) / 1000000 ))"
if [ "${TRIGGER_HOLDER_STATUS}" -ne 0 ] || [ "${TRIGGER_INSERT_STATUS}" -ne 0 ]; then
  cat "${REVIEW_LOG}" "${FIRST_LOG}"
  echo "FAIL: privileged trigger-only lock scenario failed"
  exit 1
fi
if [ "${TRIGGER_LOCK_ELAPSED_MS}" -lt 2000 ]; then
  cat "${FIRST_LOG}"
  echo "FAIL: direct return-item insert did not wait for parent-sale lock (elapsed ${TRIGGER_LOCK_ELAPSED_MS}ms)"
  exit 1
fi
TRIGGER_LOCK_FINAL="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT count(*) || ':' || coalesce(sum(refund_total_minor),0) FROM public.sale_return_items WHERE id='${TRIGGER_LOCK_ROW}';")"
if [ "${TRIGGER_LOCK_FINAL}" != "1:100" ]; then
  echo "FAIL: trigger-only lock scenario final state mismatch: ${TRIGGER_LOCK_FINAL}"
  exit 1
fi
echo "PASS: privileged direct return-item insert blocked on the parent-sale lock for ${TRIGGER_LOCK_ELAPSED_MS}ms; trigger independently enforces serialization."

\n\n# C07 / Race 12: return wins; waiting active-v103 save_sale must reject.\nSAVE_RETURN_FIRST_SALE=\"83000000-0000-0000-0000-000000000001\"\npsql -v ON_ERROR_STOP=1 -c \"SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${SAVE_RETURN_FIRST_SALE}','race-save-return-first',jsonb_build_array(jsonb_build_object('sale_item_id',NULL,'quantity',1,'unit_refund_minor',100)));\" >\"${FIRST_LOG}\" 2>&1 &\nSAVE_RETURN_REQUEST_PID=$!\nsleep 0.5\nset +e\npsql -v ON_ERROR_STOP=1 -c \"SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.save_sale(jsonb_build_object('id','${SAVE_RETURN_FIRST_SALE}','description','must-not-overwrite','amount_minor',80,'currency_code','IRT','base_currency_code','IRT','exchange_rate_to_base',1,'sold_at',now(),'payment_method','cash','customer_id',NULL,'is_temp_branch',false),'[]'::jsonb,NULL);\" >\"${REVIEW_LOG}\" 2>&1\nSAVE_AFTER_RETURN_STATUS=$?\nwait \"${SAVE_RETURN_REQUEST_PID}\"\nSAVE_RETURN_REQUEST_STATUS=$?\nset -e\nif [ \"${SAVE_RETURN_REQUEST_STATUS}\" -ne 0 ] || [ \"${SAVE_AFTER_RETURN_STATUS}\" -eq 0 ] || ! grep -qi \"Sale has return history\" \"${REVIEW_LOG}\"; then\n  cat \"${FIRST_LOG}\" \"${REVIEW_LOG}\"\n  echo \"FAIL: return-first save_sale race did not reject the waiting overwrite\"\n  exit 1\nfi\nSAVE_RETURN_FINAL=\"$(psql -At -v ON_ERROR_STOP=1 -c \"SELECT s.description || ':' || s.amount_minor || ':' || (SELECT count(*) FROM public.sale_returns r WHERE r.sale_id=s.id) || ':' || (SELECT coalesce(sum(ri.refund_total_minor),0) FROM public.sale_return_items ri WHERE ri.sale_id=s.id) FROM public.sales s WHERE s.id='${SAVE_RETURN_FIRST_SALE}';\")\"\nif [ \"${SAVE_RETURN_FINAL}\" != \"save-return-first:100:1:100\" ]; then\n  echo \"FAIL: return-first save_sale final state mismatch: ${SAVE_RETURN_FINAL}\"\n  exit 1\nfi\necho \"PASS: return-first serialized active v103 save_sale; waiting overwrite rejected and original amount/history preserved.\"\n\n# Race 13: save_sale wins; waiting legacy amount-only return uses updated amount.\nSAVE_FIRST_SALE=\"84000000-0000-0000-0000-000000000001\"\npsql -v ON_ERROR_STOP=1 -c \"SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.save_sale(jsonb_build_object('id','${SAVE_FIRST_SALE}','description','race-save-sale-first','amount_minor',120,'currency_code','IRT','base_currency_code','IRT','exchange_rate_to_base',1,'sold_at',now(),'payment_method','cash','customer_id',NULL,'is_temp_branch',false),'[]'::jsonb,NULL);\" >\"${REVIEW_LOG}\" 2>&1 &\nSAVE_FIRST_PID=$!\nsleep 0.5\npsql -v ON_ERROR_STOP=1 -c \"SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${SAVE_FIRST_SALE}','race-return-after-save-sale',jsonb_build_array(jsonb_build_object('sale_item_id',NULL,'quantity',1,'unit_refund_minor',120)));\" >\"${FIRST_LOG}\" 2>&1\nRETURN_AFTER_SAVE_STATUS=$?\nwait \"${SAVE_FIRST_PID}\"\nSAVE_FIRST_STATUS=$?\nif [ \"${SAVE_FIRST_STATUS}\" -ne 0 ] || [ \"${RETURN_AFTER_SAVE_STATUS}\" -ne 0 ]; then\n  cat \"${REVIEW_LOG}\" \"${FIRST_LOG}\"\n  echo \"FAIL: save_sale-first return race lost an operation\"\n  exit 1\nfi\nSAVE_FIRST_FINAL=\"$(psql -At -v ON_ERROR_STOP=1 -c \"SELECT s.description || ':' || s.amount_minor || ':' || (SELECT coalesce(sum(ri.refund_total_minor),0) FROM public.sale_return_items ri WHERE ri.sale_id=s.id) FROM public.sales s WHERE s.id='${SAVE_FIRST_SALE}';\")\"\nif [ \"${SAVE_FIRST_FINAL}\" != \"race-save-sale-first:120:120\" ]; then\n  echo \"FAIL: save_sale-first final state mismatch: ${SAVE_FIRST_FINAL}\"\n  exit 1\nfi\necho \"PASS: save_sale-first serialized before return; waiting return used committed amount 120.\"\n\n# Race 14: return wins; direct INSERT and DELETE on sale_items both reject.\nITEM_MUTATION_RETURN_FIRST=\"85000000-0000-0000-0000-000000000001\"\nITEM_MUTATION_ITEM=\"85000000-0000-0000-0000-000000000002\"\npsql -v ON_ERROR_STOP=1 -c \"SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${ITEM_MUTATION_RETURN_FIRST}','race-item-mutation-return-first',jsonb_build_array(jsonb_build_object('sale_item_id','${ITEM_MUTATION_ITEM}','quantity',1,'unit_refund_minor',100)));\" >\"${FIRST_LOG}\" 2>&1 &\nITEM_RETURN_PID=$!\nsleep 0.5\nINSERT_LOG=\"$(mktemp)\"\nDELETE_LOG=\"$(mktemp)\"\nset +e\npsql -v ON_ERROR_STOP=1 -c \"INSERT INTO public.sale_items(sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code) VALUES ('${ITEM_MUTATION_RETURN_FIRST}','late direct item',1,1,1,'IRT');\" >\"${INSERT_LOG}\" 2>&1 &\nDIRECT_INSERT_PID=$!\npsql -v ON_ERROR_STOP=1 -c \"DELETE FROM public.sale_items WHERE id='${ITEM_MUTATION_ITEM}';\" >\"${DELETE_LOG}\" 2>&1 &\nDIRECT_DELETE_PID=$!\nwait \"${DIRECT_INSERT_PID}\"\nDIRECT_INSERT_STATUS=$?\nwait \"${DIRECT_DELETE_PID}\"\nDIRECT_DELETE_STATUS=$?\nwait \"${ITEM_RETURN_PID}\"\nITEM_RETURN_STATUS=$?\nset -e\nif [ \"${ITEM_RETURN_STATUS}\" -ne 0 ] || [ \"${DIRECT_INSERT_STATUS}\" -eq 0 ] || [ \"${DIRECT_DELETE_STATUS}\" -eq 0 ] || ! grep -qi \"Sale has return history\" \"${INSERT_LOG}\" || ! grep -qi \"Sale has return history\" \"${DELETE_LOG}\"; then\n  cat \"${FIRST_LOG}\" \"${INSERT_LOG}\" \"${DELETE_LOG}\"\n  echo \"FAIL: return-first direct sale_items mutations did not reject\"\n  exit 1\nfi\nITEM_MUTATION_FINAL=\"$(psql -At -v ON_ERROR_STOP=1 -c \"SELECT (SELECT count(*) FROM public.sale_items WHERE sale_id='${ITEM_MUTATION_RETURN_FIRST}') || ':' || (SELECT count(*) FROM public.sale_returns WHERE sale_id='${ITEM_MUTATION_RETURN_FIRST}') || ':' || (SELECT coalesce(sum(refund_total_minor),0) FROM public.sale_return_items WHERE sale_id='${ITEM_MUTATION_RETURN_FIRST}');\")\"\nif [ \"${ITEM_MUTATION_FINAL}\" != \"1:1:100\" ]; then\n  echo \"FAIL: return-first item mutation final state mismatch: ${ITEM_MUTATION_FINAL}\"\n  exit 1\nfi\necho \"PASS: return-first serialized both direct sale_items INSERT and DELETE; both waiting mutations rejected.\"\n\n# Race 15: direct INSERT wins; waiting return sees the newly committed item.\nDIRECT_INSERT_FIRST=\"86000000-0000-0000-0000-000000000001\"\nDIRECT_INSERT_ITEM=\"86000000-0000-0000-0000-000000000002\"\npsql -v ON_ERROR_STOP=1 -c \"INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code) VALUES ('${DIRECT_INSERT_ITEM}','${DIRECT_INSERT_FIRST}','race-direct-item-first',1,50,50,'IRT');\" >\"${REVIEW_LOG}\" 2>&1 &\nDIRECT_INSERT_FIRST_PID=$!\nsleep 0.5\npsql -v ON_ERROR_STOP=1 -c \"SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${DIRECT_INSERT_FIRST}','race-return-after-direct-insert',jsonb_build_array(jsonb_build_object('sale_item_id','${DIRECT_INSERT_ITEM}','quantity',1,'unit_refund_minor',50)));\" >\"${FIRST_LOG}\" 2>&1\nRETURN_AFTER_INSERT_STATUS=$?\nwait \"${DIRECT_INSERT_FIRST_PID}\"\nDIRECT_INSERT_FIRST_STATUS=$?\nif [ \"${DIRECT_INSERT_FIRST_STATUS}\" -ne 0 ] || [ \"${RETURN_AFTER_INSERT_STATUS}\" -ne 0 ]; then\n  cat \"${REVIEW_LOG}\" \"${FIRST_LOG}\"\n  echo \"FAIL: direct-insert-first return race lost an operation\"\n  exit 1\nfi\nDIRECT_INSERT_FINAL=\"$(psql -At -v ON_ERROR_STOP=1 -c \"SELECT (SELECT count(*) FROM public.sale_items WHERE sale_id='${DIRECT_INSERT_FIRST}') || ':' || (SELECT count(*) FROM public.sale_return_items WHERE sale_id='${DIRECT_INSERT_FIRST}' AND sale_item_id='${DIRECT_INSERT_ITEM}' AND refund_total_minor=50);\")\"\nif [ \"${DIRECT_INSERT_FINAL}\" != \"2:1\" ]; then\n  echo \"FAIL: direct-insert-first final state mismatch: ${DIRECT_INSERT_FINAL}\"\n  exit 1\nfi\necho \"PASS: direct sale_items INSERT acquired parent lock first; waiting return allocated against committed item.\"\n\n# Race 16: direct DELETE wins; waiting return sees the amount-only sale shape.\nDIRECT_DELETE_FIRST=\"87000000-0000-0000-0000-000000000001\"\nDIRECT_DELETE_ITEM=\"87000000-0000-0000-0000-000000000002\"\npsql -v ON_ERROR_STOP=1 -c \"DELETE FROM public.sale_items WHERE id='${DIRECT_DELETE_ITEM}';\" >\"${REVIEW_LOG}\" 2>&1 &\nDIRECT_DELETE_FIRST_PID=$!\nsleep 0.5\npsql -v ON_ERROR_STOP=1 -c \"SELECT set_config('request.jwt.claim.sub','${USER_ID}',false); SELECT public.request_return('${DIRECT_DELETE_FIRST}','race-return-after-direct-delete',jsonb_build_array(jsonb_build_object('sale_item_id',NULL,'quantity',1,'unit_refund_minor',100)));\" >\"${FIRST_LOG}\" 2>&1\nRETURN_AFTER_DELETE_STATUS=$?\nwait \"${DIRECT_DELETE_FIRST_PID}\"\nDIRECT_DELETE_FIRST_STATUS=$?\nif [ \"${DIRECT_DELETE_FIRST_STATUS}\" -ne 0 ] || [ \"${RETURN_AFTER_DELETE_STATUS}\" -ne 0 ]; then\n  cat \"${REVIEW_LOG}\" \"${FIRST_LOG}\"\n  echo \"FAIL: direct-delete-first return race lost an operation\"\n  exit 1\nfi\nDIRECT_DELETE_FINAL=\"$(psql -At -v ON_ERROR_STOP=1 -c \"SELECT (SELECT count(*) FROM public.sale_items WHERE sale_id='${DIRECT_DELETE_FIRST}') || ':' || (SELECT count(*) FROM public.sale_return_items WHERE sale_id='${DIRECT_DELETE_FIRST}' AND sale_item_id IS NULL AND refund_total_minor=100);\")\"\nif [ \"${DIRECT_DELETE_FINAL}\" != \"0:1\" ]; then\n  echo \"FAIL: direct-delete-first final state mismatch: ${DIRECT_DELETE_FINAL}\"\n  exit 1\nfi\necho \"PASS: direct sale_items DELETE acquired parent lock first; waiting return used committed amount-only shape.\"\n