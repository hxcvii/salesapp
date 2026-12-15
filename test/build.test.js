'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const sourceBuilder = path.resolve(__dirname, '..', 'build.js');
let passed = 0;

function fixture(manifest, files, active) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesapp-build-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  fs.copyFileSync(sourceBuilder, path.join(dir, 'build.js'));
  fs.writeFileSync(path.join(dir, 'src', 'manifest.json'), JSON.stringify(manifest));
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(dir, 'src', name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  fs.writeFileSync(path.join(dir, 'public', 'index.html'), active);
  return dir;
}
function run(dir, args = []) {
  return spawnSync(process.execPath, [path.join(dir, 'build.js'), ...args], { encoding: 'utf8' });
}
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name + '\\n' + error.stack); process.exitCode = 1; }
}

const exact = fixture([{ file: 'a.js', open: '<script>', close: '</script>' }], { 'a.js': 'x=1;' }, '<script>x=1;</script>');
test('default mode checks exact output and does not write', () => {
  const before = fs.readFileSync(path.join(exact, 'public/index.html'));
  const result = run(exact);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fs.readFileSync(path.join(exact, 'public/index.html')), before);
});
test('mismatch fails closed and leaves active file untouched', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'new' }, 'old-active');
  const before = fs.readFileSync(path.join(dir, 'public/index.html'));
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MISMATCH/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'public/index.html')), before);
});
test('--out writes preview without touching active file', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'preview' }, 'active');
  const before = fs.readFileSync(path.join(dir, 'public/index.html'));
  const result = run(dir, ['--out', 'dist/index.html']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(dir, 'dist/index.html'), 'utf8'), 'preview');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'public/index.html')), before);
});
test('--out refuses the active file', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'new' }, 'active');
  const before = fs.readFileSync(path.join(dir, 'public/index.html'));
  const result = run(dir, ['--out', 'public/index.html']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ممنوع/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'public/index.html')), before);
});
test('manifest path traversal is rejected', () => {
  const dir = fixture([{ file: '../outside.js' }], {}, 'active');
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /مسیر ناامن/);
});
test('duplicate manifest entries are rejected', () => {
  const dir = fixture([{ file: 'a.js' }, { file: 'a.js' }], { 'a.js': 'x' }, 'active');
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /تکراری/);
});

test('manifest source symlink escape is rejected', () => {
  const dir = fixture([{ file: 'alias.js' }], { 'a.js': 'inside' }, 'active');
  const outside = path.join(dir, 'outside.js');
  fs.writeFileSync(outside, 'outside');
  fs.symlinkSync(outside, path.join(dir, 'src', 'alias.js'));
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /پیوند نمادین/);
});

test('manifest symlink is rejected', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'inside' }, 'active');
  const manifestPath = path.join(dir, 'src', 'manifest.json');
  const outsideManifest = path.join(dir, 'manifest-outside.json');
  fs.renameSync(manifestPath, outsideManifest);
  fs.symlinkSync(outsideManifest, manifestPath);
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /manifest.json/);
});

test('src root symlink is rejected', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'inside' }, 'active');
  const sourceDir = path.join(dir, 'src');
  const realSourceDir = path.join(dir, 'src-real');
  fs.renameSync(sourceDir, realSourceDir);
  fs.symlinkSync(realSourceDir, sourceDir, 'dir');
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /پوشه src/);
});

test('--out refuses a symlink to the active file', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'new' }, 'active');
  const alias = path.join(dir, 'dist', 'alias.html');
  fs.mkdirSync(path.dirname(alias), { recursive: true });
  fs.symlinkSync(path.join(dir, 'public/index.html'), alias);
  const result = run(dir, ['--out', 'dist/alias.html']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /پیوند نمادین/);
  assert.equal(fs.readFileSync(path.join(dir, 'public/index.html'), 'utf8'), 'active');
});
test('--out refuses a symlinked parent directory', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'new' }, 'active');
  fs.symlinkSync(path.join(dir, 'public'), path.join(dir, 'dist-link'));
  const result = run(dir, ['--out', 'dist-link/index.html']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /پیوند نمادین/);
  assert.equal(fs.readFileSync(path.join(dir, 'public/index.html'), 'utf8'), 'active');
});
test('--out refuses a hard link to the active file', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'new' }, 'active');
  fs.linkSync(path.join(dir, 'public/index.html'), path.join(dir, 'hardlink.html'));
  const result = run(dir, ['--out', 'hardlink.html']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /همان فایل فعال/);
  assert.equal(fs.readFileSync(path.join(dir, 'public/index.html'), 'utf8'), 'active');
});


test('--out refuses paths outside the repository preview directory', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'preview' }, 'active');
  const before = fs.readFileSync(path.join(dir, 'public/index.html'));
  const result = run(dir, ['--out', '../outside.html']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /dist/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'public/index.html')), before);
});

test('--out refuses paths that escape dist through dot segments', () => {
  const dir = fixture([{ file: 'a.js' }], { 'a.js': 'preview' }, 'active');
  const before = fs.readFileSync(path.join(dir, 'public/index.html'));
  const result = run(dir, ['--out', 'dist/../outside.html']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /dist/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'public/index.html')), before);
});

console.log(`\\n${passed}/14 tests passed`);
