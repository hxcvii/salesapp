const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sourceRoot = process.env.V103_SOURCE_ROOT || 'source';
const sourcePath = path.join(sourceRoot, 'src/js/69-cf58.js');
const source = fs.readFileSync(sourcePath, 'utf8');

function loadCodeFormat({ target = 'org-a', learned = {} } = {}) {
  const values = new Map(
    Object.entries(learned).map(([key, value]) => [key, JSON.stringify(value)])
  );
  const window = {};
  const document = {
    addEventListener() {},
    querySelectorAll() { return []; }
  };
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, value); }
  };
  const context = {
    window,
    document,
    localStorage,
    USER: { id: 'test-user' },
    MY_ORGS: [
      { membership_id: 'membership-a', organization_id: 'org-a', organization_name: 'آراستین' },
      { membership_id: 'membership-b', organization_id: 'org-b', organization_name: 'فروشگاه دوم' }
    ],
    pickTarget() { return target; },
    console
  };
  vm.runInNewContext(source, context, { filename: '69-cf58.js' });
  return { api: window.CF58, values };
}

test('no learned product codes returns no inferred format (no hard-coded tenant seed)', () => {
  const { api } = loadCodeFormat({ target: 'membership-a' });
  assert.equal(api.fmt(), null);
});

test('three learned codes infer the common prefix and remaining length', () => {
  const { api } = loadCodeFormat({
    target: 'membership-a',
    learned: {
      'code_fmt_test-user_org-a': ['100012345', '100067890', '100098765']
    }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(api.fmt())), {
    prefix: '1000',
    tail: 5,
    last: '100098765'
  });
});

test('organization formats are isolated from one another', () => {
  const { api } = loadCodeFormat({
    target: 'membership-b',
    learned: {
      'code_fmt_test-user_org-a': ['100012345', '100067890', '100098765'],
      'code_fmt_test-user_org-b': ['200012345', '200067890', '200098765']
    }
  });
  assert.equal(api.fmt().prefix, '2000');
  assert.equal(api.fmt().tail, 5);
});

test('personal workspace has its own independent learned format', () => {
  const { api } = loadCodeFormat({
    target: 'personal',
    learned: {
      'code_fmt_test-user_org-a': ['100012345', '100067890', '100098765'],
      'code_fmt_test-user_personal': ['300012345', '300067890', '300098765']
    }
  });
  assert.equal(api.fmt().prefix, '3000');
  assert.equal(api.fmt().tail, 5);
});

test('fewer than three learned codes do not produce a speculative prefix', () => {
  const { api } = loadCodeFormat({
    target: 'membership-a',
    learned: {
      'code_fmt_test-user_org-a': ['100012345', '100067890']
    }
  });
  assert.equal(api.fmt(), null);
});
