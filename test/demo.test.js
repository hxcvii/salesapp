const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('demo/tony8-demo.html', 'utf8');
const start = html.indexOf('<script>');
const end = html.indexOf('</script>', start);
const js = start >= 0 && end > start ? html.slice(start + 8, end) : '';

function boot() {
  const make = () => ({
    value: '', textContent: '', innerHTML: '', readOnly: false, style: {},
    content: '', attrs: {},
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] || null; }
  });
  const ids = ['managerRole','sellerRole','avatar','greeting','roleLabel','heroKicker','activityTitle','goalTitle','goalPercent','goalBar','goalCaption','heroAmount','metrics','recentSales','searchSales','salesList','itemName','saleAmount','sellerName','toast'];
  const nodes = Object.fromEntries(ids.map(id => [id, make()]));
  const panels = ['home','sales','add','more'].map(id => Object.assign(make(), { id }));
  const nav = ['home','sales','more'].map(page => Object.assign(make(), { dataset: { page } }));
  const root = make();
  root.attrs['data-theme'] = 'light';
  const document = {
    documentElement: root,
    getElementById(id) { return nodes[id] || (nodes[id] = make()); },
    querySelectorAll(selector) { return selector === '.panel' ? panels : selector === '.nav [data-page]' ? nav : []; },
    querySelector() { return make(); }
  };
  const context = { document, Intl, Number, String, Math, Date, setTimeout: () => 1, clearTimeout: () => {} };
  vm.runInNewContext(js, context);
  return { context, nodes };
}

test('demo inline JavaScript parses', () => {
  assert.ok(js.length > 0);
  assert.doesNotThrow(() => new vm.Script(js));
});
test('manager and seller roles switch seller identity safely', () => {
  const { context, nodes } = boot();
  context.setRole('seller');
  assert.equal(nodes.sellerName.value, 'سارا محمدی');
  assert.equal(nodes.sellerName.readOnly, true);
  context.setRole('manager');
  assert.equal(nodes.sellerName.readOnly, false);
});
test('seller-created sales appear in the seller list', () => {
  const { context, nodes } = boot();
  context.setRole('seller');
  nodes.itemName.value = 'پیراهن آزمایشی';
  nodes.saleAmount.value = '500000';
  context.addSale();
  assert.match(nodes.salesList.innerHTML, /پیراهن آزمایشی/);
  assert.match(nodes.salesList.innerHTML, /سارا محمدی/);
});
test('untrusted item and seller text are escaped before HTML rendering', () => {
  const { context, nodes } = boot();
  nodes.itemName.value = '<img src=x onerror=alert(1)>';
  nodes.saleAmount.value = '500000';
  nodes.sellerName.value = '<svg onload=alert(2)>';
  context.addSale();
  assert.ok(nodes.salesList.innerHTML.includes('&lt;img'));
  assert.ok(nodes.salesList.innerHTML.includes('&lt;svg'));
  assert.ok(!nodes.salesList.innerHTML.includes('<img'));
  assert.ok(!nodes.salesList.innerHTML.includes('<svg'));
});
test('demo has no backend or network calls', () => {
  for (const token of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'supabase.co', 'service_role']) {
    assert.ok(!html.includes(token), 'unexpected ' + token);
  }
});
test('demo retains v103 visual markers and mock-data labels', () => {
  for (const token of ['#223A5E','#355982','#6E9ECC','#D0E1F2','#E6EFF9','IRANSansX','width:min(440px,100%)','backdrop-filter:blur','class="nav"','class="plus"','داده ساختگی','پیش‌نمایش مفهومی']) {
    assert.ok(html.includes(token), 'missing ' + token);
  }
  assert.ok(html.includes('function toggleTheme()'));
});

test('manager sees team sales while seller sees only their own', () => {
  const { context, nodes } = boot();
  context.go('sales');
  assert.match(nodes.salesList.innerHTML, /علی رضایی/);
  assert.match(nodes.salesList.innerHTML, /نگار کریمی/);
  context.setRole('seller');
  context.go('sales');
  assert.match(nodes.salesList.innerHTML, /سارا محمدی/);
  assert.doesNotMatch(nodes.salesList.innerHTML, /علی رضایی|نگار کریمی/);
});
test('zero or non-numeric amounts are rejected without adding a sale', () => {
  for (const invalidAmount of ['0', 'abc', '', '1abc', '1.5', '-1', '999999999999999999999']) {
    const { context, nodes } = boot();
    const before = nodes.salesList.innerHTML;
    nodes.itemName.value = 'کالای نامعتبر';
    nodes.saleAmount.value = invalidAmount;
    context.addSale();
    assert.doesNotMatch(nodes.salesList.innerHTML, /کالای نامعتبر/);
    assert.match(nodes.toast.textContent, /مبلغ معتبر/);
  }
});
test('manager-entered seller names are escaped too', () => {
  const { context, nodes } = boot();
  nodes.itemName.value = 'کالای آزمایشی';
  nodes.saleAmount.value = '250000';
  nodes.sellerName.value = '<img src=x onerror=alert(3)>';
  context.addSale();
  assert.ok(nodes.salesList.innerHTML.includes('&lt;img'));
  assert.ok(!nodes.salesList.innerHTML.includes('<img'));
});


test('Persian and Arabic-Indic digit amounts are accepted as positive integers', () => {
  for (const localizedAmount of ['۱۲۳۴۵', '١٢٣٤٥']) {
    const { context, nodes } = boot();
    nodes.itemName.value = 'کالای ارقام فارسی';
    nodes.saleAmount.value = localizedAmount;
    context.addSale();
    assert.match(nodes.salesList.innerHTML, /کالای ارقام فارسی/);
    assert.match(nodes.salesList.innerHTML, /۱۲٬۳۴۵/);
  }
});
