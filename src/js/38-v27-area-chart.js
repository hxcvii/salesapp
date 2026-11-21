
/* v27: نمودار ناحیه‌ای فروش */
let CH_MODE = "week", CH_LAST = null;
function drawChart(month, ji, cur, mine){
  CH_LAST = [month, ji, cur, mine];
  const D = 864e5, W = 340, XL = 30, XR = W - 16, YT = 54, YB = 150, YF = 178;
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const sumR = (a, b) => (mine || []).reduce((q, s) => { const x = new Date(s.sold_at).getTime(); return x >= a && x < b ? q + s.amount_minor : q; }, 0);
  const wk = CH_MODE === "week";
  let vals = [], labs = [], big = 0, label = "", pill = "";
  const up = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>';
  const dn = up.replace('M3 17l6-6 4 4 8-8', 'M3 7l6 6 4-4 8 8').replace('M15 7h6v6', 'M15 17h6v-6');
  if (wk) {
    for (let k = 6; k >= 0; k--) { const a = t0.getTime() - k * D; vals.push(sumR(a, a + D)); labs.push(new Intl.DateTimeFormat("fa-IR", { weekday: "short" }).format(new Date(a))); }
    big = vals.reduce((a, b) => a + b, 0);
    const prev = sumR(t0.getTime() - 13 * D, t0.getTime() - 6 * D), d = big - prev;
    label = "فروش ۷ روز اخیر";
    pill = (!big && !prev) ? "—" : '<span dir="ltr">' + (d >= 0 ? "+" : "−") + fmt(Math.abs(d), cur) + '</span>' + (d >= 0 ? up : dn);
  } else {
    vals = new Array(ji.len).fill(0);
    month.forEach(s => { const d = new Date(s.sold_at); d.setHours(0, 0, 0, 0); const i = Math.round((d - ji.start) / D); if (i >= 0 && i < ji.len) vals[i] += s.amount_minor; });
    labs = vals.map((_, i) => [1, 10, 20, ji.len].includes(i + 1) ? (i + 1).toLocaleString("fa-IR") : "");
    big = vals.reduce((a, b) => a + b, 0);
    label = "فروش " + ji.name + " ماه";
    pill = "میانگین روزانه " + fmt(Math.round(big / Math.max(1, ji.day)), cur) + up;
  }
  $("cc-t").textContent = label;
  $("cc-v").innerHTML = fmt(big, cur) + "<small>" + CUR_FA[cur] + "</small>";
  $("cc-d").innerHTML = pill;
  $("cc-w").classList.toggle("on", wk); $("cc-m").classList.toggle("on", !wk);
  const n = vals.length, max = Math.max(...vals, 0);
  const X = i => XR - i * (XR - XL) / (n - 1), Y = v => max ? YB - v / max * (YB - YT) : YB;
  const pts = vals.map((v, i) => [X(i), Y(v)]);
  const f = p => p[0].toFixed(1) + " " + p[1].toFixed(1), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d;
  if (!wk && n > 2) { d = "M" + f(pts[0]) + " L" + f(mid(pts[0], pts[1])); for (let i = 1; i < n - 1; i++) d += " Q" + f(pts[i]) + " " + f(mid(pts[i], pts[i + 1])); d += " L" + f(pts[n - 1]); }
  else d = "M" + f(pts[0]) + pts.slice(1).map(p => " L" + f(p)).join("");
  const C = "#223A5E";
  let g = '<defs><linearGradient id="ca" gradientUnits="userSpaceOnUse" x1="0" y1="' + YT + '" x2="0" y2="' + YF + '"><stop offset="0" stop-color="#4D79A8" stop-opacity=".9"/><stop offset="1" stop-color="#4D79A8" stop-opacity="0"/></linearGradient>' +
    '<linearGradient id="cb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6E9ECC"/><stop offset="1" stop-color="#355982"/></linearGradient>' +
    '<radialGradient id="cw"><stop offset="0" stop-color="#4D79A8" stop-opacity=".45"/><stop offset="1" stop-color="#4D79A8" stop-opacity="0"/></radialGradient></defs>';
  g += '<path d="' + d + ' L' + pts[n - 1][0].toFixed(1) + " " + YF + " L" + pts[0][0].toFixed(1) + " " + YF + ' Z" fill="url(#ca)"/>';
  if (wk) pts.forEach(p => { g += '<line x1="' + p[0].toFixed(1) + '" x2="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" y2="' + YF + '" stroke="' + C + '" stroke-opacity=".13"/>'; });
  const r1 = x => { const t = Math.sin(x * 127.1 + 311.7) * 43758.5453; return t - Math.floor(t); };
  if (max) for (let k = 0; k < 30; k++) {
    const x = XL + r1(k) * (XR - XL), t = (XR - x) / (XR - XL) * (n - 1), i0 = Math.min(n - 2, Math.floor(t)), fr = t - i0;
    const yl = pts[i0][1] * (1 - fr) + pts[i0 + 1][1] * fr, room = YF - 10 - (yl + 8);
    if (room > 6) g += '<circle cx="' + x.toFixed(1) + '" cy="' + (yl + 8 + r1(k + 50) * room).toFixed(1) + '" r="' + (1.3 + r1(k + 9)).toFixed(1) + '" fill="#fff" fill-opacity=".85"/>';
  }
  g += '<path d="' + d + '" fill="none" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>';
  if (max && n > 1) {
    const a = pts[n - 1], b = pts[n - 2], L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, ux = (a[0] - b[0]) / L, uy = (a[1] - b[1]) / L;
    const tip = [a[0] + ux * 10, a[1] + uy * 10], rot = (ang) => [-ux * Math.cos(ang) + uy * Math.sin(ang), -ux * Math.sin(ang) - uy * Math.cos(ang)];
    const r = rot(.62), q = rot(-.62);
    g += '<path d="M' + f(a) + " L" + f(tip) + " M" + f([tip[0] + r[0] * 11, tip[1] + r[1] * 11]) + " L" + f(tip) + " L" + f([tip[0] + q[0] * 11, tip[1] + q[1] * 11]) + '" fill="none" stroke="' + C + '" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  const hi = max ? vals.indexOf(max) : n - 1, p = pts[hi];
  g += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="26" fill="url(#cw)"/>';
  if (max) {
    const tx = fmt(vals[hi], cur), bw = Math.max(48, tx.length * 7.6 + 22), bx = Math.min(W - 4 - bw, Math.max(4, p[0] - bw / 2)), by = p[1] - 46;
    g += '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="27" rx="13.5" fill="url(#cb)"/><path d="M' + (p[0] - 6).toFixed(1) + " " + (by + 25).toFixed(1) + " L" + (p[0] + 6).toFixed(1) + " " + (by + 25).toFixed(1) + " L" + p[0].toFixed(1) + " " + (by + 34).toFixed(1) + ' Z" fill="#4D79A8"/>' +
      '<text x="' + (bx + bw / 2).toFixed(1) + '" y="' + (by + 18).toFixed(1) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" font-family="IRANSansX,Tahoma">' + tx + '</text>';
  }
  g += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="7" fill="#fff" stroke="' + C + '" stroke-width="3.6"/>';
  labs.forEach((t, i) => { if (t) g += '<text x="' + X(i).toFixed(1) + '" y="198" text-anchor="middle" font-size="10.5" font-family="IRANSansX,Tahoma" fill="' + (i === hi && max ? "#223A5E" : "#8a93a8") + '"' + (i === hi && max ? ' font-weight="700"' : "") + '>' + t + '</text>'; });
  $("chart").innerHTML = '<svg viewBox="0 0 ' + W + ' 206" width="100%" style="direction:ltr">' + g + '</svg>';
  $("ch-sub").textContent = max ? "بیشترین روز: " + fmt(max, cur) + " " + CUR_FA[cur] : "هنوز فروشی ثبت نشده";
}
$("cc-w").onclick = () => { CH_MODE = "week"; if (CH_LAST) drawChart(...CH_LAST); };
$("cc-m").onclick = () => { CH_MODE = "month"; if (CH_LAST) drawChart(...CH_LAST); };
