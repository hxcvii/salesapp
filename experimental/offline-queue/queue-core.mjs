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
    receipt.payloadHash === envelope.payloadHash &&
    receipt.status === 'committed');
}
export function mayRemoveFromQueue(envelope, receipt) { return isExactReceipt(envelope, receipt); }
export function classifyDeliveryOutcome(error) {
  if (!error) return 'needs_review';
  const status = Number(error.status ?? error.statusCode), code = String(error.code ?? '');
  if (status === 401 || status === 403 || code === 'AUTH_REQUIRED') return 'needs_auth';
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
