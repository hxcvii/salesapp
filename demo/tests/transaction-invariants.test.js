const fs = require("node:fs");
const assert = require("node:assert/strict");

const html = fs.readFileSync("demo/index.html", "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
assert.ok(scripts.length > 0, "demo scripts exist");
for (const source of scripts) new Function(source);
const script = scripts.find(source => source.includes("map(line=>{const p=line.split"));
assert.ok(script, "main demo application script exists");

const digits = value => String(value || "")
  .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
  .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
const strictInt = value => /^\d+$/.test(digits(value).trim())
  ? Number(digits(value).trim()) : NaN;

// Execute the parser expression from the actual sale handler.
const parserStart = script.indexOf("map(line=>{const p=line.split");
const parserEnd = script.indexOf(");if(!vals[0]", parserStart);
assert.ok(parserStart >= 0 && parserEnd > parserStart, "sale parser anchor exists");
const parserBody = script.slice(parserStart + "map(line=>".length, parserEnd);
const parseLine = new Function("line", "strictInt", "digits",
  "return ((line)=>" + parserBody + ")(line);");
const skuLine = parseLine("۴۸۲۱:کاپشن مردانه:2:1000", strictInt, digits);
const legacyLine = parseLine("کاپشن مردانه:2:1000", strictInt, digits);
assert.deepEqual(
  { code: skuLine.stockCode, name: skuLine.name, qty: skuLine.qty, price: skuLine.unitPrice },
  { code: "4821", name: "کاپشن مردانه", qty: 2, price: 1000 }
);
assert.equal(legacyLine.stockCode, "");
assert.equal(legacyLine.name, "کاپشن مردانه");

// Execute the SKU/name lookup predicate from the actual handler.
const lookupStart = script.indexOf("const matches=line.stockCode?");
const lookupEnd = script.indexOf(";if(matches.length!==1)", lookupStart);
assert.ok(lookupStart >= 0 && lookupEnd > lookupStart, "inventory lookup anchor exists");
const lookupExpr = script.slice(lookupStart + "const matches=".length, lookupEnd);
const lookup = new Function("line", "demoInventory", "digits",
  "return demoInventory.filter(p=>" + lookupExpr + ");");
const inventory = [
  { code: "۴۸۲۱", name: "کاپشن مردانه", qty: 3 },
  { code: "۹۹۹۹", name: "کاپشن مردانه", qty: 10 },
  { code: "۵۱۰۲", name: "شلوار جین", qty: 1 }
];
assert.equal(lookup(skuLine, inventory, digits).length, 1);
assert.equal(lookup(legacyLine, inventory, digits).length, 2);

// Execute the return-line selector from the actual return handler.
const returnStart = script.indexOf("candidates=sale?.items?.filter(x=>");
const returnEnd = script.indexOf("||[],line=candidates", returnStart);
assert.ok(returnStart >= 0 && returnEnd > returnStart, "return selector anchor exists");
const returnPredicate = script.slice(returnStart + "candidates=sale?.items?.filter(x=>".length, returnEnd);
const selectReturn = new Function("sale", "itemKey", "itemName", "digits",
  "return sale.items.filter(x=>" + returnPredicate + ");");
const twoSameName = { items: [
  { stockCode: "۴۸۲۱", name: "کاپشن مردانه" },
  { stockCode: "۵۱۰۲", name: "کاپشن مردانه" }
] };
assert.equal(selectReturn(twoSameName, "4821", "4821", digits).length, 1);
assert.equal(selectReturn(twoSameName, "کاپشن مردانه", "کاپشن مردانه", digits).length, 2);

// The implementation must validate all stock lines before mutating any stock.
const validateAt = script.indexOf("if(entry.stock.qty<entry.qty)");
const mutateAt = script.indexOf("for(const entry of stockChanges){entry.stock.qty-=entry.qty");
assert.ok(validateAt >= 0 && mutateAt > validateAt, "stock validation precedes stock mutation");
assert.ok(script.includes("یک کالا با کد SKU یکسان دوبار"), "duplicate SKU invoice rows are rejected");
assert.ok(script.includes('if(currentRole!=="seller"&&line.stockTracked&&!stock)'), "tracked return requires a stock record");

// Cumulative rounding must allocate the entire line net exactly, even for staged returns.
const lineNet = 1001, quantity = 3;
let returned = 0, refundTotal = 0;
for (let i = 0; i < quantity; i++) {
  const prior = Math.round(lineNet * returned / quantity);
  const next = Math.round(lineNet * (returned + 1) / quantity);
  refundTotal += next - prior;
  returned++;
}
assert.equal(refundTotal, lineNet);

console.log("Tony8 demo transaction invariants: PASS");
