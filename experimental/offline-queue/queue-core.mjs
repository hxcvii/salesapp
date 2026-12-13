/** Experimental queue-safety primitives; NOT integrated into Tony8 v103. */
const OPS = new Set(['create','edit_personal','edit_org_seller','edit_org_manager']);
export function canonicalize(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalize).join(',')}]`;
  return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonicalize(v[k])}`).join(',')}}`;
}
function freezeDeep(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v); Object.values(v).forEach(freezeDeep);
  }
  return v;
}
export async function sha256Hex(v, provider = globalThis.crypto) {
  if (!provider?.subtle) throw new Error('Web Crypto SHA-256 unavailable');
  const bytes = new TextEncoder().encode(typeof v === 'string' ? v : canonicalize(v));
  const digest = await provider.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2,'0')).join('');
}
export async function createOperationEnvelope(input, options = {}) {
  const {operationId,saleId,operation,ownerUserId,payloadVersion=1,payload,createdAt=new Date().toISOString()} = input ?? {};
  if (typeof operationId !== 'string' || !operationId.trim()) throw new TypeError('operationId required');
  if (typeof saleId !== 'string' || !saleId.trim()) throw new TypeError('saleId required');
  if (!OPS.has(operation)) throw new TypeError('unsupported operation');
  if (typeof ownerUserId !== 'string' || !ownerUserId.trim()) throw new TypeError('ownerUserId required');
  if (!Number.isInteger(payloadVersion) || payloadVersion < 1) throw new TypeError('invalid payloadVersion');
  if (payload === undefined) throw new TypeError('payload required');
  const snapshot = JSON.parse(JSON.stringify(payload));
  const payloadHash = await (options.hash ?? sha256Hex)(snapshot);
  if (typeof payloadHash !== 'string' || !payloadHash) throw new TypeError('invalid payload hash');
  return freezeDeep({operationId,saleId,operation,ownerUserId,payloadVersion,payloadHash,payload:snapshot,createdAt,attemptCount:0,state:'pending'});
}
export function isExactReceipt(envelope, receipt) {
  return Boolean(envelope && receipt &&
    receipt.operationId === envelope.operationId &&
    receipt.ownerUserId === envelope.ownerUserId &&
    receipt.saleId === envelope.saleId &&
    receipt.operation === envelope.operation &&
    receipt.payloadHash === envelope.payloadHash &&
    receipt.status === 'committed');
}
export function mayRemoveFromQueue(envelope, receipt) { return isExactReceipt(envelope, receipt); }
export function classifyDeliveryOutcome(error) {
  if (!error) return 'needs_review';
  const status = Number(error.status ?? error.statusCode), code = String(error.code ?? '');
  if (status === 401 || code === 'AUTH_REQUIRED') return 'needs_auth';
  if (status >= 500 || status === 408 || status === 429 || ['AbortError','TimeoutError'].includes(error.name)) return 'retryable_error';
  if (error.confirmed === true && error.permanent === true && code.startsWith('VALIDATION_')) return 'confirmed_rejection';
  return 'needs_review';
}
export function reconcileLegacyEntry(entry, receipt, serverSaleExists) {
  if (entry?.operationId && entry?.payloadHash && isExactReceipt(entry, receipt)) return 'confirmed';
  return serverSaleExists ? 'needs_review' : 'preserve_pending';
}
export function canCoalescePendingCreate(a,b) {
  return Boolean(a && b && a.state === 'pending' && b.state === 'pending' &&
    a.operation === 'create' && b.operation === 'create' &&
    a.operationId === b.operationId && a.saleId === b.saleId &&
    a.ownerUserId === b.ownerUserId && a.attemptCount === 0 && b.attemptCount === 0);
}


/** Deterministic state transition; persistence/locking are provided by the caller. */
export function transitionOperation(envelope, event) {
  if (!envelope || !event || typeof event.type !== 'string') throw new TypeError('envelope and event are required');
  const current = envelope.state ?? 'pending';
  let next = { ...envelope };
  if (event.type === 'dispatch') {
    if (!['pending', 'retryable_error'].includes(current)) throw new Error(`cannot dispatch from ${current}`);
    next.state = 'sending';
    next.attemptCount = (envelope.attemptCount ?? 0) + 1;
  } else if (event.type === 'receipt') {
    next.state = isExactReceipt(envelope, event.receipt) ? 'confirmed' : 'needs_review';
  } else if (event.type === 'delivery_error') {
    if (current !== 'sending') throw new Error(`cannot record delivery error from ${current}`);
    next.state = classifyDeliveryOutcome(event.error);
  } else if (event.type === 'auth_restored') {
    if (current !== 'needs_auth') throw new Error(`cannot restore auth from ${current}`);
    next.state = 'pending';
  } else {
    throw new TypeError(`unsupported event: ${event.type}`);
  }
  return freezeDeep(next);
}

/** Keep every non-confirmed operation, including rejected and ambiguous outcomes. */
export function shouldRetainOperation(envelope) {
  return Boolean(envelope && envelope.state !== 'confirmed');
}


/** Select only this authenticated user's dispatchable operations. */
export function selectDispatchableForOwner(operations, authenticatedUserId, confirmedOperationIds = []) {
  if (typeof authenticatedUserId !== 'string' || !authenticatedUserId.trim()) return [];
  const rows = Array.isArray(operations) ? operations : [];
  const confirmed = new Set(Array.isArray(confirmedOperationIds) ? confirmedOperationIds : []);
  const candidates = rows.filter(operation =>
    operation && operation.ownerUserId === authenticatedUserId &&
    ['pending', 'retryable_error'].includes(operation.state ?? 'pending') &&
    (!operation.dependsOnOperationId || confirmed.has(operation.dependsOnOperationId)) &&
    !rows.some(other => other && operation.saleId && other.saleId === operation.saleId &&
      other.ownerUserId === authenticatedUserId && other.operationId !== operation.operationId &&
      other.state === 'sending')
  );
  return candidates.filter(operation => !rows.some(other =>
    other && operation.saleId && other.saleId === operation.saleId &&
    other.ownerUserId === authenticatedUserId && other.operationId !== operation.operationId &&
    other.state !== 'confirmed' &&
    (String(other.createdAt ?? '').localeCompare(String(operation.createdAt ?? '')) < 0 ||
      (String(other.createdAt ?? '') === String(operation.createdAt ?? '') &&
       String(other.operationId ?? '').localeCompare(String(operation.operationId ?? '')) < 0))
  ));
}
