import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalize,createOperationEnvelope,isExactReceipt,mayRemoveFromQueue,classifyDeliveryOutcome,reconcileLegacyEntry,canCoalescePendingCreate,transitionOperation,shouldRetainOperation,selectDispatchableForOwner} from '../experimental/offline-queue/queue-core.mjs';
const hash = async p => 'sha:' + canonicalize(p);
const base = {operationId:'op-1',saleId:'sale-1',operation:'create',ownerUserId:'user-1',payload:{amount:100,items:[{sku:'A',qty:1}]}};
test('canonicalization ignores object key order',()=>assert.equal(canonicalize({b:2,a:1}),canonicalize({a:1,b:2})));
test('envelope snapshots and freezes payload',async()=>{const p=structuredClone(base.payload);const e=await createOperationEnvelope({...base,payload:p},{hash});p.amount=999;assert.equal(e.payload.amount,100);assert.ok(Object.isFrozen(e.payload.items[0]));});
test('exact receipt confirms operation, owner and hash',async()=>{const e=await createOperationEnvelope(base,{hash});const r={operationId:'op-1',ownerUserId:'user-1',saleId:'sale-1',operation:'create',payloadHash:e.payloadHash,status:'committed'};assert.equal(isExactReceipt(e,r),true);assert.equal(mayRemoveFromQueue(e,r),true);});
test('same sale ID or mismatched payload alone never acknowledges',async()=>{const e=await createOperationEnvelope(base,{hash});assert.equal(mayRemoveFromQueue(e,{saleId:'sale-1',exists:true}),false);assert.equal(mayRemoveFromQueue(e,{operationId:'op-1',ownerUserId:'user-1',saleId:'sale-1',operation:'create',payloadHash:'old',status:'committed'}),false);
assert.equal(mayRemoveFromQueue(e,{operationId:'op-1',ownerUserId:'user-1',saleId:'other-sale',operation:'create',payloadHash:e.payloadHash,status:'committed'}),false);
assert.equal(mayRemoveFromQueue(e,{operationId:'op-1',ownerUserId:'user-1',saleId:'sale-1',operation:'edit_personal',payloadHash:e.payloadHash,status:'committed'}),false);});
test('unknown errors remain reviewable even after repeated attempts',()=>{for(let i=0;i<20;i++)assert.equal(classifyDeliveryOutcome(new Error('connection reset')),'needs_review');});
test('timeouts, 5xx, rate limits and auth remain recoverable',()=>{assert.equal(classifyDeliveryOutcome({name:'TimeoutError'}),'retryable_error');assert.equal(classifyDeliveryOutcome({status:503}),'retryable_error');assert.equal(classifyDeliveryOutcome({status:429}),'retryable_error');assert.equal(classifyDeliveryOutcome({status:401}),'needs_auth');assert.equal(classifyDeliveryOutcome({status:403}),'needs_review');});
test('only explicit stable validation errors become confirmed rejection',()=>{assert.equal(classifyDeliveryOutcome({confirmed:true,permanent:true,code:'VALIDATION_BAD_TOTAL'}),'confirmed_rejection');assert.equal(classifyDeliveryOutcome({confirmed:true,permanent:true,code:'P0001'}),'needs_review');});
test('legacy rows are preserved unless exact receipt proves completion',async()=>{const e=await createOperationEnvelope(base,{hash});assert.equal(reconcileLegacyEntry({saleId:'sale-1'},null,true),'needs_review');assert.equal(reconcileLegacyEntry({saleId:'sale-2'},null,false),'preserve_pending');const r={operationId:'op-1',ownerUserId:'user-1',saleId:'sale-1',operation:'create',payloadHash:e.payloadHash,status:'committed'};assert.equal(reconcileLegacyEntry(e,r,true),'confirmed');});
test('coalescing only allows the same unsent create operation and owner',()=>{const a={...base,state:'pending',attemptCount:0};assert.equal(canCoalescePendingCreate(a,{...a}),true);assert.equal(canCoalescePendingCreate(a,{...a,operationId:'op-2'}),false);assert.equal(canCoalescePendingCreate(a,{...a,attemptCount:1}),false);assert.equal(canCoalescePendingCreate(a,{...a,ownerUserId:'user-2'}),false);assert.equal(canCoalescePendingCreate(a,{...a,operation:'edit_personal'}),false);});


test('dispatch is serialized by state and increments attempt count', async () => {
  const e = await createOperationEnvelope(base, { hash });
  const sending = transitionOperation(e, { type: 'dispatch' });
  assert.equal(sending.state, 'sending');
  assert.equal(sending.attemptCount, 1);
  assert.throws(() => transitionOperation(sending, { type: 'dispatch' }), /cannot dispatch/);
});

test('a mismatched receipt moves to review and retains the operation', async () => {
  const e = await createOperationEnvelope(base, { hash });
  const sending = transitionOperation(e, { type: 'dispatch' });
  const review = transitionOperation(sending, { type: 'receipt', receipt: { saleId: 'sale-1', exists: true } });
  assert.equal(review.state, 'needs_review');
  assert.equal(shouldRetainOperation(review), true);
});

test('retryable failures can be retried but unknown outcomes stay in review', async () => {
  const e = await createOperationEnvelope(base, { hash });
  const sending = transitionOperation(e, { type: 'dispatch' });
  const retry = transitionOperation(sending, { type: 'delivery_error', error: { status: 503 } });
  assert.equal(retry.state, 'retryable_error');
  const retrySending = transitionOperation(retry, { type: 'dispatch' });
  assert.equal(retrySending.attemptCount, 2);
  const unknown = transitionOperation(retrySending, { type: 'delivery_error', error: new Error('unknown') });
  assert.equal(unknown.state, 'needs_review');
  assert.equal(shouldRetainOperation(unknown), true);
});

test('auth recovery is explicit and does not auto-dispatch', async () => {
  const e = await createOperationEnvelope(base, { hash });
  const sending = transitionOperation(e, { type: 'dispatch' });
  const locked = transitionOperation(sending, { type: 'delivery_error', error: { status: 401 } });
  assert.equal(locked.state, 'needs_auth');
  const restored = transitionOperation(locked, { type: 'auth_restored' });
  assert.equal(restored.state, 'pending');
  assert.equal(shouldRetainOperation(restored), true);
});

test('only an exact committed receipt releases a queue operation', async () => {
  const e = await createOperationEnvelope(base, { hash });
  const sending = transitionOperation(e, { type: 'dispatch' });
  const confirmed = transitionOperation(sending, { type: 'receipt', receipt: { operationId: 'op-1', ownerUserId: 'user-1', saleId: 'sale-1', operation: 'create', payloadHash: e.payloadHash, status: 'committed' } });
  assert.equal(confirmed.state, 'confirmed');
  assert.equal(shouldRetainOperation(confirmed), false);
});


test('queue dispatch selection never mixes users or sends non-pending states', () => {
  const rows = [
    { operationId: 'a', ownerUserId: 'user-1', state: 'pending' },
    { operationId: 'b', ownerUserId: 'user-2', state: 'pending' },
    { operationId: 'c', ownerUserId: 'user-1', state: 'needs_review' },
    { operationId: 'd', ownerUserId: 'user-1', state: 'retryable_error' },
    { operationId: 'e', ownerUserId: 'user-1', state: 'sending' },
  ];
  assert.deepEqual(selectDispatchableForOwner(rows, 'user-1').map(x => x.operationId), ['a', 'd']);
  assert.deepEqual(selectDispatchableForOwner(rows, 'user-2').map(x => x.operationId), ['b']);
  assert.deepEqual(selectDispatchableForOwner(rows, null), []);
});


test('dependent edits wait for exact create receipt and operations for one sale stay ordered', () => {
  const rows = [
    { operationId: 'create-1', saleId: 'sale-9', ownerUserId: 'user-1', operation: 'create', state: 'sending', createdAt: '2026-01-01T00:00:00Z' },
    { operationId: 'edit-1', saleId: 'sale-9', ownerUserId: 'user-1', operation: 'edit_personal', state: 'pending', dependsOnOperationId: 'create-1', createdAt: '2026-01-01T00:01:00Z' },
    { operationId: 'create-2', saleId: 'sale-10', ownerUserId: 'user-1', operation: 'create', state: 'pending', createdAt: '2026-01-01T00:02:00Z' },
  ];
  assert.deepEqual(selectDispatchableForOwner(rows, 'user-1').map(x => x.operationId), ['create-2']);
  const confirmed = rows.map(x => x.operationId === 'create-1' ? { ...x, state: 'confirmed' } : x);
  assert.deepEqual(selectDispatchableForOwner(confirmed, 'user-1', ['create-1']).map(x => x.operationId), ['edit-1', 'create-2']);
});

test('same-sale later operation is blocked while an earlier operation is pending or sending', () => {
  const rows = [
    { operationId: 'edit-a', saleId: 'sale-2', ownerUserId: 'user-1', state: 'pending', createdAt: '2026-01-01T00:00:00Z' },
    { operationId: 'edit-b', saleId: 'sale-2', ownerUserId: 'user-1', state: 'pending', createdAt: '2026-01-01T00:01:00Z' },
  ];
  assert.deepEqual(selectDispatchableForOwner(rows, 'user-1').map(x => x.operationId), ['edit-a']);
});


test('later same-sale operations remain blocked behind every unresolved earlier state', () => {
  for (const blockingState of ['needs_review', 'needs_auth', 'confirmed_rejection', 'sending', 'pending', 'retryable_error']) {
    const rows = [
      { operationId: 'earlier', saleId: 'sale-3', ownerUserId: 'user-1', state: blockingState, createdAt: '2026-01-01T00:00:00Z' },
      { operationId: 'later', saleId: 'sale-3', ownerUserId: 'user-1', state: 'pending', createdAt: '2026-01-01T00:01:00Z' },
    ];
    const expected = ['pending', 'retryable_error'].includes(blockingState) ? ['earlier'] : [];
    assert.deepEqual(selectDispatchableForOwner(rows, 'user-1').map(x => x.operationId), expected, blockingState);
  }
});

test('same timestamp operations have deterministic operation-ID ordering', () => {
  const rows = [
    { operationId: 'op-b', saleId: 'sale-4', ownerUserId: 'user-1', state: 'pending', createdAt: '2026-01-01T00:00:00Z' },
    { operationId: 'op-a', saleId: 'sale-4', ownerUserId: 'user-1', state: 'pending', createdAt: '2026-01-01T00:00:00Z' },
  ];
  assert.deepEqual(selectDispatchableForOwner(rows, 'user-1').map(x => x.operationId), ['op-a']);
});
