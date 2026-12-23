import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  openQueueDatabase, persistOperation, claimNextOperation,
  quarantineExpiredClaims, applyServerReceipt
} from '../experimental/offline-queue/queue-store.mjs';

const DB = 'tony8_offline_queue_experimental';
let db;
let seq = 0;

function envelope({ id = `op-${++seq}`, sale = 'sale-1', owner = 'user-1', state = 'pending', createdAt = '2026-01-01T00:00:00.000Z' } = {}) {
  return {
    operationId: id, saleId: sale, operation: 'create', ownerUserId: owner,
    payloadVersion: 1, payloadHash: `hash-${id}`, payload: { amount: 100 },
    createdAt, attemptCount: 0, state
  };
}

async function clearDatabase() {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('database deletion blocked'));
  });
}

test.beforeEach(async () => {
  if (db) db.close();
  db = null;
  await clearDatabase();
  db = await openQueueDatabase(indexedDB);
});

test.after(async () => {
  if (db) db.close();
  await clearDatabase();
});

test('persists immutable operation IDs without overwriting duplicates', async () => {
  const first = envelope();
  await persistOperation(db, first);
  await assert.rejects(() => persistOperation(db, { ...first, payloadHash: 'changed' }));
  const row = await new Promise((resolve, reject) => {
    const request = db.transaction('operations').objectStore('operations').get(first.operationId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  assert.equal(row.payloadHash, first.payloadHash);
});

test('two competing tabs cannot claim the same operation', async () => {
  await persistOperation(db, envelope({ id: 'one' }));
  const [a, b] = await Promise.all([
    claimNextOperation(db, 'user-1', { now: 1000, leaseMs: 5000, leaseId: 'tab-a' }),
    claimNextOperation(db, 'user-1', { now: 1000, leaseMs: 5000, leaseId: 'tab-b' })
  ]);
  assert.equal([a, b].filter(Boolean).length, 1);
  assert.equal([a, b].find(Boolean).state, 'sending');
});

test('claims are isolated to the authenticated owner', async () => {
  await persistOperation(db, envelope({ id: 'owned', owner: 'user-1' }));
  assert.equal(await claimNextOperation(db, 'user-2', { leaseId: 'wrong-user' }), null);
  const own = await claimNextOperation(db, 'user-1', { leaseId: 'right-user' });
  assert.equal(own.operationId, 'owned');
});

test('expired in-flight claims are quarantined, never silently retried', async () => {
  await persistOperation(db, envelope({ id: 'expired' }));
  await claimNextOperation(db, 'user-1', { now: 1000, leaseMs: 10, leaseId: 'tab-a' });
  const result = await quarantineExpiredClaims(db, 1011);
  assert.equal(result.length, 1);
  assert.equal(result[0].state, 'needs_review');
  assert.equal(result[0].reviewReason, 'expired_lease_unknown_delivery');
  assert.equal(await claimNextOperation(db, 'user-1', { now: 2000, leaseId: 'tab-b' }), null);
});

test('a mismatched receipt is quarantined and an exact receipt confirms', async () => {
  const operation = envelope({ id: 'receipt-op' });
  await persistOperation(db, operation);
  await claimNextOperation(db, 'user-1', { leaseId: 'tab-a' });
  const mismatch = await applyServerReceipt(db, operation.operationId, {
    operationId: operation.operationId, ownerUserId: operation.ownerUserId,
    saleId: 'different-sale', operation: operation.operation,
    payloadHash: operation.payloadHash, status: 'committed'
  });
  assert.equal(mismatch, 'needs_review');
  const exact = await applyServerReceipt(db, operation.operationId, {
    operationId: operation.operationId, ownerUserId: operation.ownerUserId,
    saleId: operation.saleId, operation: operation.operation,
    payloadHash: operation.payloadHash, status: 'committed'
  });
  assert.equal(exact, 'confirmed');
});
