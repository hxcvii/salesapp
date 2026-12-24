import { selectDispatchableForOwner, isExactReceipt } from './queue-core.mjs';

const DB_NAME = 'tony8_offline_queue_experimental';
const DB_VERSION = 1;
const STORE = 'operations';

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}
function transactionResult(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
  });
}

export function openQueueDatabase(indexedDBProvider = globalThis.indexedDB) {
  if (!indexedDBProvider) return Promise.reject(new Error('IndexedDB unavailable'));
  return new Promise((resolve, reject) => {
    const request = indexedDBProvider.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'operationId' });
        store.createIndex('by_owner', 'ownerUserId', { unique: false });
        store.createIndex('by_sale', ['ownerUserId', 'saleId'], { unique: false });
      }
    };
    let settled = false;
    request.onsuccess = () => {
      const db = request.result;
      // A blocked request may still succeed after the caller has been notified.
      // Close that late connection instead of leaking it and blocking future upgrades.
      if (settled) { db.close(); return; }
      db.onversionchange = () => db.close();
      settled = true;
      resolve(db);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error ?? new Error('Could not open queue database'));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error('Queue database upgrade blocked by another tab'));
    };
  });
}

/** Insert-only: an existing operation ID is never overwritten by a changed payload. */
export async function persistOperation(db, envelope) {
  if (!db || !envelope?.operationId || !envelope?.ownerUserId) throw new TypeError('database and owned operation required');
  const tx = db.transaction(STORE, 'readwrite');
  const done = transactionResult(tx);
  tx.objectStore(STORE).add(structuredClone(envelope));
  await done;
}

/**
 * Atomically claims one eligible operation. The read and state update occur
 * inside one readwrite transaction, serializing competing tabs on this store.
 */
export async function claimNextOperation(db, authenticatedUserId, {
  now = Date.now(), leaseMs = 30_000, leaseId = globalThis.crypto?.randomUUID?.()
} = {}) {
  if (!db || typeof authenticatedUserId !== 'string' || !authenticatedUserId.trim()) return null;
  if (!leaseId || !Number.isFinite(leaseMs) || leaseMs < 1) throw new TypeError('valid lease ID and duration required');
  const tx = db.transaction(STORE, 'readwrite');
  const done = transactionResult(tx);
  const store = tx.objectStore(STORE);
  const rows = await requestResult(store.getAll());
  const confirmedIds = rows.filter(row => row.state === 'confirmed').map(row => row.operationId);
  const eligible = selectDispatchableForOwner(rows, authenticatedUserId, confirmedIds)
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
  const candidate = eligible[0];
  if (!candidate) { await done; return null; }
  const claimed = {
    ...candidate, state: 'sending',
    attemptCount: (candidate.attemptCount ?? 0) + 1,
    leaseId, leaseUntil: now + leaseMs, dispatchedAt: now
  };
  store.put(claimed);
  await done;
  return claimed;
}

/**
 * Extend a live lease only for its authenticated owner and exact lease token.
 * An expired lease cannot be revived because delivery may already have occurred.
 */
export async function renewLease(db, operationId, authenticatedUserId, leaseId, {
  now = Date.now(), leaseMs = 30_000
} = {}) {
  if (!db || typeof operationId !== 'string' || !operationId ||
      typeof authenticatedUserId !== 'string' || !authenticatedUserId.trim() ||
      typeof leaseId !== 'string' || !leaseId) return false;
  if (!Number.isFinite(now) || !Number.isFinite(leaseMs) || leaseMs < 1) {
    throw new TypeError('valid renewal time and duration required');
  }
  const tx = db.transaction(STORE, 'readwrite');
  const done = transactionResult(tx);
  const store = tx.objectStore(STORE);
  const row = await requestResult(store.get(operationId));
  if (!row || row.state !== 'sending' || row.ownerUserId !== authenticatedUserId ||
      row.leaseId !== leaseId || !Number.isFinite(row.leaseUntil) || row.leaseUntil <= now) {
    await done;
    return false;
  }
  store.put({ ...row, leaseUntil: Math.max(row.leaseUntil, now + leaseMs), leaseRenewedAt: now });
  await done;
  return true;
}

/**
 * An expired sending lease is ambiguous: the server may have committed.
 * Move it to needs_review; never blindly resend it after a tab/browser crash.
 */
export async function quarantineExpiredClaims(db, now = Date.now()) {
  const tx = db.transaction(STORE, 'readwrite');
  const done = transactionResult(tx);
  const store = tx.objectStore(STORE);
  const rows = await requestResult(store.getAll());
  const quarantined = [];
  for (const row of rows) {
    if (row.state === 'sending' && Number.isFinite(row.leaseUntil) && row.leaseUntil <= now) {
      const next = { ...row, state: 'needs_review', leaseId: null, leaseUntil: null, reviewReason: 'expired_lease_unknown_delivery' };
      store.put(next);
      quarantined.push(next);
    }
  }
  await done;
  return quarantined;
}

/** A queue row is confirmed only by a complete, exact server receipt. */
export async function applyServerReceipt(db, operationId, receipt) {
  const tx = db.transaction(STORE, 'readwrite');
  const done = transactionResult(tx);
  const store = tx.objectStore(STORE);
  const row = await requestResult(store.get(operationId));
  if (!row) { await done; return 'not_found'; }
  if (!isExactReceipt(row, receipt)) {
    const review = { ...row, state: 'needs_review', leaseId: null, leaseUntil: null, reviewReason: 'receipt_mismatch' };
    store.put(review);
    await done;
    return 'needs_review';
  }
  store.put({ ...row, state: 'confirmed', leaseId: null, leaseUntil: null, confirmedAt: Date.now(), receipt });
  await done;
  return 'confirmed';
}
