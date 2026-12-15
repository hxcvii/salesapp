#!/usr/bin/env node
/*
 * Safe builder for the modular source tree.
 * Default: compare generated source with public/index.html; never write.
 * --check <file>: compare against another reference; never write.
 * --out <file>: write a preview/build artifact, but never overwrite the active app.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const srcRoot = path.resolve(root, 'src');
const activeFile = path.resolve(root, 'public', 'index.html');
const previewRoot = path.resolve(root, 'dist');

function fail(message) {
  console.error('BUILD ERROR: ' + message);
  process.exit(1);
}

function parseArgs(argv) {
  let mode = 'default-check';
  let target = activeFile;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { mode: 'help' };
    if (arg === '--check') {
      if (mode !== 'default-check') fail('از --check و --out به‌صورت هم‌زمان استفاده نکنید.');
      mode = 'check';
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) target = path.resolve(root, argv[++i]);
      continue;
    }
    if (arg === '--out') {
      if (mode !== 'default-check') fail('از --check و --out به‌صورت هم‌زمان استفاده نکنید.');
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) fail('مسیر خروجی پس از --out مشخص نشده است.');
      mode = 'out';
      target = path.resolve(root, argv[++i]);
      continue;
    }
    fail('گزینه ناشناخته: ' + arg);
  }
  return { mode, target };
}

function buildOutput() {
  const manifestPath = path.join(srcRoot, 'manifest.json');
  let manifest;
  try {
    const sourceRootStat = fs.lstatSync(srcRoot);
    if (sourceRootStat.isSymbolicLink() || !sourceRootStat.isDirectory()) {
      fail('پوشه src باید یک پوشه واقعی باشد و پیوند نمادین نباشد.');
    }
    const manifestStat = fs.lstatSync(manifestPath);
    if (manifestStat.isSymbolicLink() || !manifestStat.isFile()) {
      fail('src/manifest.json باید یک فایل معمولی باشد و پیوند نمادین نباشد.');
    }
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    fail('خواندن src/manifest.json ناموفق بود: ' + error.message);
  }
  if (!Array.isArray(manifest) || manifest.length === 0) fail('Manifest باید آرایه‌ای غیرخالی باشد.');

  const seen = new Set();
  const chunks = [];
  for (const [index, item] of manifest.entries()) {
    if (!item || typeof item !== 'object' || typeof item.file !== 'string' || !item.file.trim()) {
      fail(`ورودی شماره ${index + 1} در Manifest فاقد مسیر معتبر است.`);
    }
    const normalized = item.file.replace(/\\/g, '/');
    if (path.isAbsolute(normalized) || path.win32.isAbsolute(normalized) || normalized.split('/').includes('..')) {
      fail('مسیر ناامن در Manifest: ' + item.file);
    }
    const filePath = path.resolve(srcRoot, normalized);
    if (filePath !== srcRoot && !filePath.startsWith(srcRoot + path.sep)) {
      fail('مسیر خارج از src در Manifest: ' + item.file);
    }
    if (seen.has(filePath)) fail('فایل تکراری در Manifest: ' + item.file);
    seen.add(filePath);
    if (item.open != null && typeof item.open !== 'string') fail('مقدار open نامعتبر است: ' + item.file);
    if (item.close != null && typeof item.close !== 'string') fail('مقدار close نامعتبر است: ' + item.file);
    let body;
    try {
      // Reject symlinks in every source path component. A lexically safe
      // manifest path must not be able to escape srcRoot through a symlink.
      const sourceParts = normalized.split('/').filter(Boolean);
      let currentSourcePath = srcRoot;
      for (let partIndex = 0; partIndex < sourceParts.length; partIndex++) {
        currentSourcePath = path.join(currentSourcePath, sourceParts[partIndex]);
        const sourceStat = fs.lstatSync(currentSourcePath);
        if (sourceStat.isSymbolicLink()) {
          fail('مسیر ورودی شامل پیوند نمادین است: ' + item.file);
        }
        const isLast = partIndex === sourceParts.length - 1;
        if (!isLast && !sourceStat.isDirectory()) {
          fail('بخش میانی مسیر ورودی پوشه نیست: ' + item.file);
        }
        if (isLast && !sourceStat.isFile()) {
          fail('مسیر ورودی فایل معمولی نیست: ' + item.file);
        }
      }
      body = fs.readFileSync(filePath);
    } catch (error) {
      fail('فایل ورودی قابل خواندن نیست (' + item.file + '): ' + error.message);
    }
    if (item.open) chunks.push(Buffer.from(item.open, 'utf8'));
    chunks.push(body);
    if (item.close) chunks.push(Buffer.from(item.close, 'utf8'));
  }
  return Buffer.concat(chunks);
}

function assertSafeOutput(target) {
  if (target === activeFile) fail('بازنویسی فایل فعال public/index.html ممنوع است.');
  if (target === srcRoot || target.startsWith(srcRoot + path.sep)) {
    fail('مسیر خروجی نباید داخل src باشد.');
  }
  if (target !== previewRoot && !target.startsWith(previewRoot + path.sep)) {
    fail('مسیر خروجی فقط باید داخل پوشه dist باشد.');
  }

  // Reject symlinked path components so an apparently safe output path cannot
  // resolve back to the active app or into the source tree.
  const parsed = path.parse(target);
  let current = parsed.root;
  for (const part of target.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) {
        fail('مسیر خروجی شامل پیوند نمادین است و برای ایمنی پذیرفته نمی‌شود.');
      }
    } catch (error) {
      if (error && error.code === 'ENOENT') break;
      throw error;
    }
  }

  // Also reject hard links: their path differs but their inode is the active file.
  try {
    const targetStat = fs.statSync(target);
    const activeStat = fs.statSync(activeFile);
    if (targetStat.dev === activeStat.dev && targetStat.ino === activeStat.ino) {
      fail('مسیر خروجی به همان فایل فعال اشاره می‌کند و پذیرفته نمی‌شود.');
    }
  } catch (error) {
    if (error && error.code === 'ENOENT') return;
    throw error;
  }
}

function compare(actual, reference, label) {
  if (actual.equals(reference)) {
    console.log(`OK: خروجی با ${label} یکسان است (${actual.length} بایت).`);
    return true;
  }
  const limit = Math.min(actual.length, reference.length);
  let offset = 0;
  while (offset < limit && actual[offset] === reference[offset]) offset++;
  console.error(`MISMATCH: خروجی با ${label} یکسان نیست؛ نخستین اختلاف در بایت ${offset}.`);
  console.error(`طول خروجی: ${actual.length} بایت؛ طول مرجع: ${reference.length} بایت.`);
  return false;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.mode === 'help') {
    console.log('استفاده: node build.js [--check [reference.html] | --out preview.html]');
    console.log('حالت پیش‌فرض فقط مقایسه می‌کند و هیچ فایلی را تغییر نمی‌دهد.');
    console.log('--out فقط فایل خروجی آزمایشی می‌سازد و اجازه بازنویسی public/index.html را نمی‌دهد.');
    process.exit(0);
  }

  const output = buildOutput();
  if (options.mode === 'out') {
    assertSafeOutput(options.target);
    fs.mkdirSync(path.dirname(options.target), { recursive: true });
    assertSafeOutput(options.target);
    fs.writeFileSync(options.target, output, { flag: 'w' });
    console.log(`PREVIEW WRITTEN: ${path.relative(root, options.target)} (${output.length} بایت)`);
    return;
  }

  let reference;
  try {
    reference = fs.readFileSync(options.target);
  } catch (error) {
    fail('فایل مرجع قابل خواندن نیست (' + path.relative(root, options.target) + '): ' + error.message);
  }
  if (!compare(output, reference, path.relative(root, options.target))) process.exit(1);
}

main();
