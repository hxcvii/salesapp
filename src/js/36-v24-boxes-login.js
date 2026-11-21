
/* v24: باکس‌های جزئیات + ورود */
function richBoxes(month, mine, cur, ji){
  const D = 864e5, t0 = new Date(); t0.setHours(0,0,0,0);
  const vals = [];
  for (let k = 6; k >= 0; k--) {
    const a = t0.getTime() - k * D, b = a + D;
    vals.push(mine.filter(s => { const x = new Date(s.sold_at).getTime(); return x >= a && x < b; }).reduce((q, s) => q + s.amount_minor, 0));
  }
  const mx = Math.max(...vals, 1);
  $("pk-sp").innerHTML = '<svg viewBox="0 0 84 34" width="100%" height="34" style="direction:ltr">' + vals.map((v, i) => {
    const h = Math.max(3, v / mx * 30);
    return '<rect x="' + (i * 12 + 1) + '" y="' + (32 - h) + '" width="9" height="' + h + '" rx="3" fill="' + (i === 6 ? "#355982" : "#C7DAEF") + '"/>';
  }).join("") + '</svg>';
  const y = vals[5], t = vals[6], d1 = $("pk-d1");
  if (y > 0) {
    const p = Math.round((t - y) / y * 100);
    d1.textContent = (p >= 0 ? "▲ " : "▼ ") + Math.abs(p).toLocaleString("fa-IR") + "٪ نسبت به دیروز";
    d1.className = "dl " + (p >= 0 ? "up" : "dn");
  } else { d1.textContent = "دیروز فروشی ثبت نشده"; d1.className = "dl"; }
  const days = new Set(month.map(s => new Date(s.sold_at).toDateString())).size;
  $("pk-c2").textContent = "میانگین روزانه " + (month.length / ji.day).toLocaleString("fa-IR", { maximumFractionDigits: 1 }) + " فروش";
  const pc = Math.round(days / ji.day * 100), C = 2 * Math.PI * 15;
  $("pk-ring").innerHTML = '<svg viewBox="0 0 40 40" width="46" height="46"><circle cx="20" cy="20" r="15" fill="none" stroke="#E6EFF9" stroke-width="5"/><circle cx="20" cy="20" r="15" fill="none" stroke="#355982" stroke-width="5" stroke-linecap="round" stroke-dasharray="' + (C * pc / 100).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 20 20)"/></svg><em>' + pc.toLocaleString("fa-IR") + '٪</em>';
  const am = month.map(s => s.amount_minor), big = am.length ? Math.max(...am) : 0, sm = am.length ? Math.min(...am) : 0;
  $("pk-a3").textContent = am.length ? "از " + fmt(sm, cur) + " تا " + fmt(big, cur) : "هنوز فروشی ثبت نشده";
  $("pk-days").textContent = days.toLocaleString("fa-IR");
  $("pk-left").textContent = Math.max(0, ji.len - ji.day).toLocaleString("fa-IR");
  $("pk-max").textContent = big ? fmt(big, cur) : "—";
}
(function(){ try {
  const e = $("f-email"), r = $("f-rem"), k = "remember_email";
  const v = localStorage.getItem(k); if (v) { e.value = v; r.checked = true; }
  $("go").addEventListener("click", function(){ try { if (r.checked && e.value.trim()) localStorage.setItem(k, e.value.trim()); else localStorage.removeItem(k); } catch (x) {} });
  $("eye").onclick = function(){ const p = $("f-pass"); p.type = p.type === "password" ? "text" : "password"; };
} catch (x) {} })();
