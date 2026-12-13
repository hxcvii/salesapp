import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
function section(start, end) {
  const a = html.indexOf(start);
  assert.notEqual(a, -1, `missing source marker: ${start}`);
  const b = html.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `missing end marker: ${end}`);
  return html.slice(a, b);
}

test('containment patch preserves the active v103 client', () => {
  assert.match(html, /APP_VER\s*=\s*103/);
});

test('unknown errors are never promoted to permanent after repeated attempts', () => {
  const fn = section('function isPermanent(', 'function rjPill()');
  assert.doesNotMatch(fn, /TRY59|>=\s*8/);
  assert.match(fn, /return \/\^\(22\|23\|42\)\//);
  assert.match(fn, /P0001/);
});

test('server sale-ID lookup is not used as queue acknowledgement', () => {
  assert.doesNotMatch(html, /async function onServer\s*\(/);
  const flush = section('async function flushQueue()', 'window.addEventListener("online"');
  assert.match(flush, /const flushOwnerId = USER\.id/);
  assert.doesNotMatch(flush, /onServer\s*\(/);
  assert.match(flush, /if\s*\(r\.error\)\s*\{/);
});

test('rejected items are not auto-cleared using sale-ID existence', () => {
  const clean = section('async function rjClean()', 'async function saveSaleRemote');
  assert.doesNotMatch(clean, /onServer|rjSet|localStorage/);
  assert.match(clean, /return;/);
});

test('rejected-list wording does not assert every item failed to reach the server', () => {
  assert.doesNotMatch(html, /این فروش‌ها به سرور نرسیدند/);
  assert.match(html, /نتیجه درخواست‌های قدیمی ممکن است نامشخص باشد/);
});

test('inline JavaScript blocks parse without syntax errors', () => {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let match, checked = 0;
  while ((match = re.exec(html))) {
    const attrs = match[1] || '';
    if (/\bsrc\s*=/.test(attrs) || /\btype\s*=\s*["'](?:application\/(?:json|ld\+json)|importmap)["']/i.test(attrs)) continue;
    const source = match[2].trim();
    if (!source) continue;
    new vm.Script(source, { filename: `inline-script-${checked + 1}.js` });
    checked++;
  }
  assert.ok(checked > 0, 'expected at least one inline JavaScript block');
});


test('only explicit SQLSTATE classes are classified as permanent', () => {
  const fn = section('function isPermanent(', 'function rjPill()');
  assert.match(fn, /22\|23\|42/);
  assert.match(fn, /P0001/);
  assert.doesNotMatch(fn, /attempt|TRY59|id/);
});


test('permanent-error classification behaves correctly at runtime', () => {
  const fn = section('function isPermanent(', 'function rjPill()');
  const isPermanent = vm.runInNewContext(fn + '; isPermanent', {
    isNet: () => false,
    isAuthErr: () => false,
  });
  for (let attempt = 0; attempt < 20; attempt++) {
    assert.equal(isPermanent({ code: 'XX999', message: 'unknown server outcome' }), false);
  }
  assert.equal(isPermanent({ code: '23505', message: 'unique violation' }), true);
  assert.equal(isPermanent({ code: 'P0001', message: 'business rule rejection' }), true);
  assert.equal(isPermanent({ code: '57014', message: 'query cancelled' }), false);
  assert.equal(isPermanent({ code: '401', message: 'unauthorized' }), false);
});


test('qAdd never merges identical sale IDs across different owners', () => {
  const fn = section('function qAdd(', '/* v59: فروش ردشده');
  let queue = [
    { t: 1, u: 'user-A', row: { id: 'same-sale', description: 'A original' }, items: ['A'], cust: null },
  ];
  let now = 10;
  const qAdd = vm.runInNewContext(fn + '; qAdd', {
    qGet: () => queue,
    qSet: next => { queue = next; },
    USER: { id: 'user-B' },
    Date: { now: () => ++now },
  });
  qAdd({ id: 'same-sale', description: 'B sale' }, ['B'], null);
  assert.equal(queue.length, 2);
  assert.equal(queue[0].u, 'user-A');
  assert.equal(queue[0].row.description, 'A original');
  assert.equal(queue[1].u, 'user-B');
  assert.equal(queue[1].row.description, 'B sale');
});

test('qAdd coalesces repeated unsent sales only for the same owner', () => {
  const fn = section('function qAdd(', '/* v59: فروش ردشده');
  let queue = [
    { t: 1, u: 'user-A', row: { id: 'same-sale', description: 'A original' }, items: ['old'], cust: null },
    { t: 2, u: 'user-B', row: { id: 'same-sale', description: 'B original' }, items: ['B'], cust: null },
  ];
  let now = 20;
  const qAdd = vm.runInNewContext(fn + '; qAdd', {
    qGet: () => queue,
    qSet: next => { queue = next; },
    USER: { id: 'user-A' },
    Date: { now: () => ++now },
  });
  qAdd({ id: 'same-sale', description: 'A updated' }, ['new'], null);
  assert.equal(queue.length, 2);
  assert.equal(queue.find(x => x.u === 'user-A').row.description, 'A updated');
  assert.deepEqual(Array.from(queue.find(x => x.u === 'user-A').items), ['new']);
  assert.equal(queue.find(x => x.u === 'user-B').row.description, 'B original');
});


test('flushQueue scopes completion and deletion to the account that started the flush', () => {
  const flush = section('async function flushQueue()', 'window.addEventListener("online"');
  assert.match(flush, /const flushOwnerId = USER\.id/);
  assert.match(flush, /USER\.id !== flushOwnerId/);
  assert.match(flush, /x\.u === flushOwnerId && done\.has\(x\.row\.id\)/);
  assert.match(flush, /x\.u === USER\.id && HOLD/);
});


test('legacy queue rows without an owner are preserved and never claimed by a signed-in user', () => {
  const fn = section('function qAdd(', '/* v59: فروش ردشده');
  let queue = [
    { t: 1, row: { id: 'legacy-sale', description: 'unknown owner' }, items: ['legacy'], cust: null },
  ];
  const qAdd = vm.runInNewContext(fn + '; qAdd', {
    qGet: () => queue,
    qSet: next => { queue = next; },
    USER: { id: 'user-B' },
    Date: { now: () => 2 },
  });
  qAdd({ id: 'legacy-sale', description: 'B sale' }, ['B'], null);
  assert.equal(queue.length, 2);
  assert.equal(queue[0].u, undefined);
  assert.equal(queue[0].row.description, 'unknown owner');
  assert.equal(queue[1].u, 'user-B');
});

test('flushQueue skips ownerless legacy rows without deleting or transmitting them', () => {
  const flush = section('async function flushQueue()', 'window.addEventListener("online"');
  assert.match(flush, /if \(x\.u !== flushOwnerId \|\| HOLD\[x\.row\.id\] > Date\.now\(\)\) continue/);
  assert.match(flush, /x\.u === flushOwnerId && done\.has\(x\.row\.id\)/);
});
