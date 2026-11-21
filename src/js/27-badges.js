/* ===== v49: نشان‌ها و جایزه‌ها (از روی همان فروش‌ها حساب می‌شود) ===== */
const BADGES = [
  { k: "first", e: "🥇", t: "اولین فروش", f: S => S.n >= 1 },
  { k: "n10", e: "🎯", t: "۱۰ فروش", f: S => S.n >= 10 },
  { k: "n50", e: "🏅", t: "۵۰ فروش", f: S => S.n >= 50 },
  { k: "n100", e: "👑", t: "۱۰۰ فروش", f: S => S.n >= 100 },
  { k: "n500", e: "💎", t: "۵۰۰ فروش", f: S => S.n >= 500 },
  { k: "st3", e: "🔥", t: "۳ روز پیاپی", f: S => S.streak >= 3 },
  { k: "st7", e: "⚡", t: "۷ روز پیاپی", f: S => S.streak >= 7 },
  { k: "st14", e: "🚀", t: "۱۴ روز پیاپی", f: S => S.streak >= 14 },
  { k: "day5", e: "🌟", t: "۵ فروش در یک روز", f: S => S.maxDay >= 5 },
  { k: "tg", e: "🎉", t: "هدف ماه را زدی", f: S => S.target > 0 && S.month >= S.target },
  { k: "rec", e: "📈", t: "رکورد فروش روزانه", f: S => S.days >= 7 && S.today > 0 && S.today >= S.bestPrev }
];
function badgeStats(){
  const dk = d => { const x = new Date(d); return x.getFullYear() + "-" + (x.getMonth() + 1) + "-" + x.getDate(); };
  const byDay = {}; (DATA || []).forEach(s => { const k = dk(s.sold_at); (byDay[k] = byDay[k] || { c: 0, t: 0 }); byDay[k].c++; byDay[k].t += s.amount_minor || 0; });
  const keys = Object.keys(byDay), tk = dk(new Date());
  let streak = 0, run = 0, prev = null;
  keys.map(k => { const a = k.split("-"); return new Date(+a[0], +a[1] - 1, +a[2]).getTime(); }).sort((a, b) => a - b).forEach(t => {
    run = (prev !== null && Math.round((t - prev) / 864e5) === 1) ? run + 1 : 1; prev = t; if (run > streak) streak = run;
  });
  const ji = jalaliInfo(), mt = (DATA || []).filter(s => new Date(s.sold_at) >= ji.start).reduce((a, s) => a + (s.amount_minor || 0), 0);
  const today = byDay[tk] ? byDay[tk].t : 0;
  const bestPrev = Math.max(0, ...keys.filter(k => k !== tk).map(k => byDay[k].t));
  return { n: (DATA || []).length, streak, maxDay: Math.max(0, ...keys.map(k => byDay[k].c)), days: keys.length, today, bestPrev, month: mt, target: getTarget("IRR") };
}
function badgesRender(){
  const box = $("badges"); if (!box || !USER) return;
  const S = badgeStats(), key = "bdg_" + USER.id;
  const had = store(() => JSON.parse(localStorage.getItem(key) || "null"));
  const now = BADGES.filter(b => b.f(S)).map(b => b.k);
  box.innerHTML = BADGES.map(b => '<div class="bd' + (now.includes(b.k) ? "" : " off") + '"><i>' + b.e + '</i><b>' + esc(b.t) + '</b></div>').join("");
  if (had === null) { if (DATA && DATA.length) store(() => localStorage.setItem(key, JSON.stringify(now))); return; }
  const fresh = now.filter(k => !had.includes(k));
  if (fresh.length) { store(() => localStorage.setItem(key, JSON.stringify(now))); const b = BADGES.find(x => x.k === fresh[0]); say("🏆 نشان تازه: " + b.e + " " + b.t, "ok"); }
}
const _render0 = render;
render = function(){ _render0.apply(this, arguments); try { badgesRender(); } catch (e) {} };

