'use strict';
// v116: میز حراست با ثبت ورود/خروج چشمک نمی‌زند
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const guard=read('src/modules/05-security-and-accounting.html');
const base=read('src/modules/07-base-feature-bundles.html');
let passed=0;const test=(n,f)=>{try{f();passed++;console.log('PASS '+n)}catch(e){console.error('FAIL '+n+'\n'+e.stack);process.exitCode=1}};
test('version 116 markers',()=>{assert.ok(base.includes('APP_VER = 116'));assert.equal(JSON.parse(read('version.json')).v,116);assert.equal(JSON.parse(read('public/version.json')).v,116);assert.ok(read('sw.js').includes('sales-v116'));assert.ok(read('public/sw.js').includes('sales-v116'))});
test('identical paint skipped, no full rebuild',()=>assert.ok(guard.includes('if (o._gdHtml === html) return;')));
test('scroll and focus preserved across paint',()=>{assert.ok(guard.includes('o.scrollTop = st'));assert.ok(guard.includes('setSelectionRange'))});
test('entrance animation only first desk paint',()=>{assert.ok(guard.includes('gd-noanim'));assert.ok(base.includes('#gd-ov.gd-noanim .gd-desk>*'))});
test('open sheet does not re-animate on repaint',()=>{assert.ok(guard.includes('gd-sheet-still'));assert.ok(base.includes('#gd-ov.gd-sheet-still .gd-sheet{animation:none}'))});
test('exit tap paints once (hold during gdAdd)',()=>assert.ok(guard.includes('G.hold = 1; const cid = gdAdd("out", g); G.hold = 0;')));
test('no page reload in guard desk flow',()=>assert.ok(!/location\.reload/.test(guard.slice(guard.indexOf('میز حراست روی سرور')))));
console.log(passed+' guard-flicker-v116 tests passed');
