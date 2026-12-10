/* ===== v77: سازنده‌ی کد QR (بدون کتابخانه‌ی بیرونی، بدون اینترنت) =====
   حالت بایت، سطح تصحیح خطا M، نسخه‌های ۱ تا ۱۰ (تا حدود ۲۱۴ بایت). برای لینک دعوت کافی است.
   QR77.matrix(text) ← آرایه‌ی دوبعدی ۰/۱؛ QR77.svg(text, px) ← رشته‌ی SVG */
(function(root){
"use strict";
/* [تعداد بایت تصحیح در هر بلوک، [تعداد بلوک، بایت داده] ...] برای سطح M */
const BLK = { 1: [10, [1, 16]], 2: [16, [1, 28]], 3: [26, [1, 44]], 4: [18, [2, 32]], 5: [24, [2, 43]], 6: [16, [4, 27]], 7: [18, [4, 31]],
  8: [22, [2, 38], [2, 39]], 9: [22, [3, 36], [2, 37]], 10: [26, [4, 43], [1, 44]] };
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
const dataCw = v => BLK[v].slice(1).reduce((a, g) => a + g[0] * g[1], 0);
const EXP = new Array(512), LOG = new Array(256);
(function(){ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const mul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;
function rsGen(n){ let g = [1]; for (let i = 0; i < n; i++) { const r = new Array(g.length + 1).fill(0); for (let j = 0; j < g.length; j++) { r[j] ^= g[j]; r[j + 1] ^= mul(g[j], EXP[i]); } g = r; } return g; }
function rsEnc(data, n){ const g = rsGen(n), r = new Array(n).fill(0); for (let i = 0; i < data.length; i++) { const f = data[i] ^ r[0]; r.shift(); r.push(0); if (f) for (let j = 0; j < n; j++) r[j] ^= mul(g[j + 1], f); } return r; }
function utf8(s){ return Array.from(unescape(encodeURIComponent(s)), c => c.charCodeAt(0)); }

function build(text, fm){
  const bytes = utf8(text);
  let ver = 0;
  for (let v = 1; v <= 10; v++) { const need = 4 + (v < 10 ? 8 : 16) + bytes.length * 8; if (need <= dataCw(v) * 8) { ver = v; break; } }
  if (!ver) throw new Error("QR: متن بلند است");
  /* بیت‌های داده */
  const bits = [], put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
  const cap = dataCw(ver) * 8;
  for (let i = 0; i < 4 && bits.length < cap; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; cw.push(b); }
  for (let p = 0; cw.length < dataCw(ver); p ^= 1) cw.push(p ? 0x11 : 0xec);
  /* بلوک‌ها و تصحیح خطا */
  const ecn = BLK[ver][0], blocks = []; let pos = 0;
  BLK[ver].slice(1).forEach(g => { for (let i = 0; i < g[0]; i++) { const d = cw.slice(pos, pos + g[1]); pos += g[1]; blocks.push({ d, e: rsEnc(d, ecn) }); } });
  const out = [], maxD = Math.max.apply(null, blocks.map(b => b.d.length));
  for (let i = 0; i < maxD; i++) blocks.forEach(b => { if (i < b.d.length) out.push(b.d[i]); });
  for (let i = 0; i < ecn; i++) blocks.forEach(b => out.push(b.e[i]));
  const fin = []; out.forEach(c => put2(fin, c, 8)); const rem = ver >= 2 && ver <= 6 ? 7 : 0; for (let i = 0; i < rem; i++) fin.push(0);
  function put2(a, val, len){ for (let i = len - 1; i >= 0; i--) a.push((val >>> i) & 1); }

  const n = ver * 4 + 17, M = [], F = [];
  for (let i = 0; i < n; i++) { M.push(new Array(n).fill(0)); F.push(new Array(n).fill(false)); }
  const set = (r, c, v) => { M[r][c] = v ? 1 : 0; F[r][c] = true; };
  const finder = (r0, c0) => { for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) { const rr = r0 + r, cc = c0 + c; if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
    set(rr, cc, (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4)); } };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const al = ALIGN[ver];
  al.forEach(r => al.forEach(c => { if ((r <= 8 && c <= 8) || (r <= 8 && c >= n - 9) || (r >= n - 9 && c <= 8)) return; for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1); }));
  set(n - 8, 8, 1);
  /* جای اطلاعات قالب و نسخه را رزرو کن */
  for (let i = 0; i < 9; i++) { if (!F[8][i]) { F[8][i] = true; } if (!F[i][8]) { F[i][8] = true; } }
  for (let i = 0; i < 8; i++) { F[8][n - 1 - i] = true; F[n - 1 - i][8] = true; }
  if (ver >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { F[i][n - 11 + j] = true; F[n - 11 + j][i] = true; }
  /* قرار دادن داده به‌صورت زیگزاگ */
  let k = 0, up = true;
  const data = [];
  for (let c = n - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (let d = 0; d < 2; d++) { const cc = c - d; if (!F[r][cc]) { data.push([r, cc, k < fin.length ? fin[k++] : 0]); } } }
    up = !up;
  }
  const MASK = [(r, c) => (r + c) % 2 === 0, (r, c) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => (r * c) % 2 + (r * c) % 3 === 0, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0];
  const fmtBits = m => { let d = (0 << 3) | m, r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) & 1 ? 0x537 : 0); return (((d << 10) | (r & 0x3ff)) ^ 0x5412); };
  const verBits = () => { let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) & 1 ? 0x1f25 : 0); return (ver << 12) | (r & 0xfff); };
  function penalty(G){
    let p = 0;
    for (let t = 0; t < 2; t++) for (let i = 0; i < n; i++) { let run = 1; for (let j = 1; j < n; j++) { const a = t ? G[j][i] : G[i][j], b = t ? G[j - 1][i] : G[i][j - 1]; if (a === b) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) { const v = G[i][j]; if (v === G[i][j + 1] && v === G[i + 1][j] && v === G[i + 1][j + 1]) p += 3; }
    const pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = pat.slice().reverse();
    for (let t = 0; t < 2; t++) for (let i = 0; i < n; i++) for (let j = 0; j <= n - 11; j++) { let a = true, b = true; for (let q = 0; q < 11; q++) { const v = t ? G[j + q][i] : G[i][j + q]; if (v !== pat[q]) a = false; if (v !== pat2[q]) b = false; } if (a) p += 40; if (b) p += 40; }
    let dark = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) dark += G[i][j]; p += Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
    return p;
  }
  let best = null, bp = 1e9;
  for (let m = (fm == null ? 0 : fm); m < (fm == null ? 8 : fm + 1); m++) {
    const G = M.map(r => r.slice());
    data.forEach(d => { G[d[0]][d[1]] = d[2] ^ (MASK[m](d[0], d[1]) ? 1 : 0); });
    const fb = fmtBits(m);
    const sb = (col, row, i) => { G[row][col] = (fb >>> i) & 1; };
    for (let i = 0; i <= 5; i++) sb(8, i, i);
    sb(8, 7, 6); sb(8, 8, 7); sb(7, 8, 8);
    for (let i = 9; i < 15; i++) sb(14 - i, 8, i);
    for (let i = 0; i < 8; i++) sb(n - 1 - i, 8, i);
    for (let i = 8; i < 15; i++) sb(8, n - 15 + i, i);
    G[n - 8][8] = 1;
    if (ver >= 7) { const vb = verBits(); for (let i = 0; i < 18; i++) { const b = (vb >>> i) & 1, r = Math.floor(i / 3), c = n - 11 + (i % 3); G[r][c] = b; G[c][r] = b; } }
    const p = penalty(G); if (p < bp) { bp = p; best = G; }
  }
  return best;
}
function svg(text, px){
  const G = build(text), n = G.length, q = 4, s = n + q * 2; let d = "";
  for (let r = 0; r < n; r++) { let c = 0; while (c < n) { if (G[r][c]) { let e = c; while (e < n && G[r][e]) e++; d += "M" + (c + q) + " " + (r + q) + "h" + (e - c) + "v1h-" + (e - c) + "z"; c = e; } else c++; } }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + " " + s + '" width="' + (px || 220) + '" height="' + (px || 220) + '" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}
root.QR77 = { matrix: build, svg: svg };
if (typeof module !== "undefined" && module.exports) module.exports = root.QR77;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
