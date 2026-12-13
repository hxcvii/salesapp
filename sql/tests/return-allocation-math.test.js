/**
 * Pure arithmetic contract tests for cumulative return allocation.
 * No database access; PostgreSQL NUMERIC semantics for non-negative values:
 * round(x) = floor(x + 0.5). Quantities are represented in thousandths,
 * matching sale_items.quantity numeric(14,3).
 */
const test = require('node:test');
const assert = require('node:assert/strict');

function roundRatioMinor(lineTotalMinor, cumulativeMilli, soldMilli) {
  if (!Number.isSafeInteger(lineTotalMinor) || lineTotalMinor < 0) throw new Error('invalid line total');
  if (!Number.isSafeInteger(cumulativeMilli) || cumulativeMilli < 0) throw new Error('invalid cumulative quantity');
  if (!Number.isSafeInteger(soldMilli) || soldMilli <= 0 || cumulativeMilli > soldMilli) throw new Error('invalid sold quantity');
  const numerator = BigInt(lineTotalMinor) * BigInt(cumulativeMilli);
  const denominator = BigInt(soldMilli);
  return Number((2n * numerator + denominator) / (2n * denominator));
}

function allocateSequence(lineTotalMinor, soldMilli, partsMilli) {
  if (!Number.isSafeInteger(soldMilli) || soldMilli <= 0) throw new Error('invalid sold quantity');
  let priorQty = 0;
  let priorAmount = 0;
  const allocations = [];
  for (const part of partsMilli) {
    if (!Number.isSafeInteger(part) || part <= 0) throw new Error('invalid return quantity');
    const nextQty = priorQty + part;
    if (nextQty > soldMilli) throw new Error('return quantity exceeds sold quantity');
    const target = nextQty === soldMilli
      ? lineTotalMinor
      : roundRatioMinor(lineTotalMinor, nextQty, soldMilli);
    const allocation = target - priorAmount;
    if (allocation < 0) throw new Error('negative allocation');
    allocations.push(allocation);
    priorQty = nextQty;
    priorAmount = target;
  }
  return { allocations, total: priorAmount, quantity: priorQty };
}

test('100 minor / quantity 3: return 1 then 2 yields 33 + 67', () => {
  assert.deepEqual(allocateSequence(100, 3000, [1000, 2000]).allocations, [33, 67]);
});

test('100 minor / quantity 3: return 2 then 1 yields 67 + 33', () => {
  assert.deepEqual(allocateSequence(100, 3000, [2000, 1000]).allocations, [67, 33]);
});

test('full return always equals original line total', () => {
  for (let total = 0; total <= 10000; total += 37) {
    for (const qty of [1000, 2000, 3000, 10500, 9999000]) {
      const result = allocateSequence(total, qty, [Math.floor(qty / 3), qty - Math.floor(qty / 3)]);
      assert.equal(result.total, total);
      assert.equal(result.quantity, qty);
    }
  }
});

test('fractional quantity at scale 3 is allocated without floating point', () => {
  const result = allocateSequence(101, 10500, [3500, 3500, 3500]);
  assert.deepEqual(result.allocations, [34, 33, 34]);
  assert.equal(result.total, 101);
});

test('duplicate requested item lines must be aggregated before allocation', () => {
  const aggregate = [500, 500, 1000].reduce((a, b) => a + b, 0);
  assert.equal(aggregate, 2000);
  assert.deepEqual(allocateSequence(100, 3000, [aggregate, 1000]).allocations, [67, 33]);
});

test('over-return is rejected atomically', () => {
  assert.throws(() => allocateSequence(100, 3000, [2000, 1001]), /exceeds/);
});

test('zero, negative and invalid sold quantities are rejected', () => {
  assert.throws(() => allocateSequence(100, 3000, [0]), /invalid return quantity/);
  assert.throws(() => allocateSequence(100, 3000, [-1]), /invalid return quantity/);
  assert.throws(() => allocateSequence(100, 0, [1]), /invalid sold quantity/);
});

test('many deterministic partition orders conserve the exact total', () => {
  let seed = 20261213;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed; };
  for (let i = 0; i < 5000; i++) {
    const sold = 1 + (rnd() % 100000);
    const total = rnd() % 100000000;
    const cut = 1 + (rnd() % sold);
    const parts = cut === sold ? [sold] : [cut, sold - cut];
    const result = allocateSequence(total, sold, parts);
    assert.equal(result.total, total, `case ${i}`);
  }
});

function previewAllocatedItemRefund(lineTotal, soldQty, priorQty, priorRefund, requestedQty) {
  const cumulative = priorQty + requestedQty;
  const target = Math.abs(cumulative - soldQty) < 1e-9
    ? lineTotal
    : Math.round(lineTotal * cumulative / soldQty);
  return target - priorRefund;
}

test('v103 preview matches server allocations for both 100/3 split orders', () => {
  let priorQty = 0, priorRefund = 0;
  const oneThenTwo = [1, 2].map(q => {
    const amount = previewAllocatedItemRefund(100, 3, priorQty, priorRefund, q);
    priorQty += q; priorRefund += amount; return amount;
  });
  assert.deepEqual(oneThenTwo, [33, 67]);

  priorQty = 0; priorRefund = 0;
  const twoThenOne = [2, 1].map(q => {
    const amount = previewAllocatedItemRefund(100, 3, priorQty, priorRefund, q);
    priorQty += q; priorRefund += amount; return amount;
  });
  assert.deepEqual(twoThenOne, [67, 33]);
  assert.equal(priorRefund, 100);
});
