'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/manifest.json'), 'utf8'));
const active = fs.readFileSync(path.join(root, 'public/index.html'));
const oldText = manifest.map((p) => (p.open || '') + fs.readFileSync(path.join(root, 'src', p.file), 'utf8') + (p.close || '')).join('');
const oldBytes = Buffer.from(oldText, 'utf8');
const chunks = [];
for (const p of manifest) {
  if (p.open) chunks.push(Buffer.from(p.open, 'utf8'));
  chunks.push(fs.readFileSync(path.join(root, 'src', p.file)));
  if (p.close) chunks.push(Buffer.from(p.close, 'utf8'));
}
const newBytes = Buffer.concat(chunks);
function firstDiff(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i === n && a.length === b.length ? -1 : i;
}
function report(label, bytes) {
  const i = firstDiff(bytes, active);
  console.log(label + ': bytes=' + bytes.length + ', matches active=' + (i === -1));
  if (i !== -1) {
    let cursor = 0;
    let owner = null;
    for (const [index, p] of manifest.entries()) {
      const openBytes = Buffer.byteLength(p.open || '', 'utf8');
      const body = fs.readFileSync(path.join(root, 'src', p.file));
      const start = cursor;
      const end = start + openBytes + body.length + Buffer.byteLength(p.close || '', 'utf8');
      if (i >= start && i < end) {
        owner = { index, file: p.file, part_offset: i - start, body_offset: i - start - openBytes, start, end };
        break;
      }
      cursor = end;
    }
    console.log('first difference offset=' + i);
    console.log('manifest owner=' + JSON.stringify(owner));
    console.log('generated=' + bytes.subarray(Math.max(0, i - 48), i + 96).toString('utf8').replace(/\\n/g, '\\n'));
    console.log('active   =' + active.subarray(Math.max(0, i - 48), i + 96).toString('utf8').replace(/\\n/g, '\\n'));
    console.log('generated hex=' + bytes.subarray(Math.max(0, i - 16), i + 32).toString('hex'));
    console.log('active hex   =' + active.subarray(Math.max(0, i - 16), i + 32).toString('hex'));
  }
}
console.log('manifest sections=' + manifest.length);
report('string-builder', oldBytes);
report('buffer-builder', newBytes);
console.log('string-builder equals buffer-builder=' + oldBytes.equals(newBytes));
