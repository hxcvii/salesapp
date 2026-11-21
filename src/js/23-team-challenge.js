/* ===== رده‌بندی و چالش تیمی ===== */
let COMP_CH = [];
const RK_M = {};
const chPct = c => Math.min(100, Math.round(Number(c.current_minor) / Number(c.target_amount_minor) * 100));
function chStageName(xp){ let k = 0; COMP_STAGES.forEach((x, i) => { if (xp >= x.xp) k = i; }); return COMP_STAGES[k].name; }
function chEnded(c){ return !c.is_active || c.end_date < todayStr(); }
function chRow(c, admin){
  const pct = chPct(c), done = pct >= 100, fa = n => Number(n).toLocaleString("fa-IR"), cur = $("h-cur").value;
  return '<div class="rk-ch"><div class="top"><b>' + esc(c.title) + (c.branch_name ? ' <small class="sub">(' + esc(c.branch_name) + ')</small>' : '') + '</b>' +
    '<span class="rolechip">' + (done ? "🎉 رسیدید" : chEnded(c) ? "تمام شد" : fa(pct) + "٪") + '</span></div>' +
    '<div class="rk-bar' + (done ? " done" : "") + '"><i style="width:' + pct + '%"></i></div>' +
    '<div class="sub">' + fmt(Number(c.current_minor), cur) + ' از ' + fmt(Number(c.target_amount_minor), cur) + ' ' + CUR_FA[cur] + ' · تا ' + esc(fdate(c.end_date + "T12:00:00")) + ' · ' + fa(c.participants) + ' نفر</div>' +
    (c.reward_text ? '<div class="sub">🎁 ' + esc(c.reward_text) + '</div>' : '') +
    (admin && !chEnded(c) ? '<button type="button" class="mini" data-ch="end" data-id="' + esc(c.challenge_id) + '" data-org="' + esc(c.org) + '">پایان چالش</button>' : '') + '</div>';
}
async function loadRank(m){
  const O = m.organization_id, el = $("rk-" + O); if (!el || !sb) return;
  RK_M[O] = m;
  const admin = m.role === "organization_admin", key = "rk-" + O;
  const vis = await sb.rpc("org_leaderboard_visible", { p_organization_id: O });
  const visible = !vis.error && vis.data === true, canSee = admin || visible;
  const [lb, ch, mg] = await Promise.all([
    canSee ? sb.rpc("org_leaderboard", { p_organization_id: O, p_from: jalaliInfo().start.toISOString() }) : Promise.resolve({ data: [], error: null }),
    sb.rpc("org_challenge_progress", { p_organization_id: O }),
    admin ? sb.rpc("list_leaderboard_managers", { p_organization_id: O }) : Promise.resolve({ data: [] })
  ]);
  if (lb.error && ch.error) { el.innerHTML = acc(key, "رده‌بندی و چالش تیمی", '<div class="sub">خطا در خواندن اطلاعات</div>'); return; }
  const fa = n => Number(n).toLocaleString("fa-IR");
  const medal = ["🥇", "🥈", "🥉"];
  const rows = (lb.data || []).map((r, i) => '<div class="rk-row' + (r.membership_id === m.membership_id ? " me" : "") + '"><div class="rk-pos">' + (medal[i] || fa(i + 1)) + '</div>' +
    '<div class="rk-name">' + esc(r.full_name || "—") + (r.membership_id === m.membership_id ? " (شما)" : "") + '<small>' + esc(chStageName(r.xp_total)) + ' · ' + fa(r.sales_count) + ' فروش این ماه</small></div><div class="rk-xp">' + fa(r.xp_period) + ' امتیاز</div></div>').join("");
  const list = (ch.data || []).map(c => ({ ...c, org: O }));
  const live = list.filter(c => !chEnded(c)), old = list.filter(c => chEnded(c)).slice(0, 3);
  let form = "";
  if (admin) {
    const mgrs = (mg.data || []).map(x => '<div class="rk-row"><div class="rk-name">' + esc(x.full_name || "—") + '<small>' + esc(ROLE_FA[x.role] || x.role) + ' · ' + (x.leaderboard_access ? "دسترسی دارد" : "بدون دسترسی") + '</small></div>' +
      '<button type="button" class="mini" data-ch="mgr" data-id="' + esc(x.membership_id) + '" data-v="' + (x.leaderboard_access ? "0" : "1") + '" data-org="' + esc(O) + '">' + (x.leaderboard_access ? "لغو دسترسی" : "تأیید") + '</button></div>').join("");
    const mgrHtml = '<div class="rk-sec">دسترسی مدیران بخش و سرپرست‌ها</div>' +
      '<div class="sub">هر کدام فقط با تأیید شما رده‌بندی را می‌بینند. اگر «نمایش برای همهٔ اعضا» روشن باشد، همه می‌بینند.</div>' +
      (mgrs || '<div class="sub">مدیر بخش یا سرپرستی در این سازمان نیست.</div>');
    const br = await sb.from("branches").select("id,name").eq("organization_id", O);
    form = mgrHtml + '<div class="rk-sec">چالش تازه</div><div class="rk-form">' +
      '<input id="chn-t-' + esc(O) + '" placeholder="عنوان؛ مثلاً هدف تیمی آبان" maxlength="120">' +
      '<input id="chn-a-' + esc(O) + '" class="ltr" inputmode="decimal" placeholder="مبلغ هدف تیم (' + unitName(UNIT) + ')">' +
      '<input id="chn-e-' + esc(O) + '" type="date" min="' + todayStr() + '">' +
      '<select id="chn-b-' + esc(O) + '"><option value="">کل سازمان</option>' + ((br.data || []).map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join("")) + '</select>' +
      '<input id="chn-r-' + esc(O) + '" placeholder="جایزه (اختیاری)؛ مثلاً شام تیمی" maxlength="80">' +
      '<button type="button" class="btn" data-ch="add" data-org="' + esc(O) + '">ثبت چالش</button></div>';
  }
  const body = '<div class="rk-sec" style="margin-top:0">چالش تیمی</div>' +
    (live.length ? live.map(c => chRow(c, admin)).join("") : '<div class="sub">' + (admin ? "چالشی فعال نیست. یکی تعریف کن." : "فعلاً چالشی فعال نیست.") + '</div>') +
    (old.length ? '<div class="rk-sec">چالش‌های قبلی</div>' + old.map(c => chRow(c, false)).join("") : "") +
    '<div class="rk-sec">رده‌بندی این ماه</div>' +
    (admin ? '<div class="sub">' + (visible ? "✅ رده‌بندی برای همهٔ اعضا نمایش داده می‌شود." : "🔒 فعلاً فقط شما رده‌بندی را می‌بینید.") + '</div>' +
      '<button type="button" class="mini" style="margin:6px 0" data-ch="vis" data-v="' + (visible ? "0" : "1") + '" data-org="' + esc(O) + '">' + (visible ? "پنهان کردن از اعضا" : "نمایش برای همهٔ اعضا") + '</button>' : "") +
    (canSee ? (rows || '<div class="sub">هنوز فروشی ثبت نشده است.</div>') +
      '<div class="sub" style="margin-top:8px">امتیاز از فروش‌های ثبت‌شده در همین سازمان حساب می‌شود؛ مبلغ‌های بزرگ سقف دارند تا مشاور کم‌فروش هم برنده شود.</div>'
      : '<div class="sub">' + (m.role === "branch_manager" || m.role === "area_manager" ? "مدیر سازمان هنوز دسترسی رده‌بندی را برای شما تأیید نکرده است." : "مدیر سازمان هنوز رده‌بندی را برای اعضا فعال نکرده است.") + '</div>') + form;
  el.innerHTML = acc(key, "رده‌بندی و چالش تیمی", body, { count: live.length });
}
$("org-list").addEventListener("click", async ev => {
  const b = ev.target.closest("button[data-ch]"); if (!b || !sb) return;
  const O = b.dataset.org, m = RK_M[O];
  if (b.dataset.ch === "add") {
    const t = $("chn-t-" + O).value.trim(), a = num($("chn-a-" + O).value), e = $("chn-e-" + O).value, br = $("chn-b-" + O).value || null, rw = $("chn-r-" + O).value.trim();
    if (!t || !(a > 0) || !e) return say("عنوان، مبلغ هدف و تاریخ پایان را وارد کن.");
    if (e < todayStr()) return say("تاریخ پایان نباید گذشته باشد.");
    b.disabled = true;
    const { error } = await sb.from("org_challenges").insert({ organization_id: O, branch_id: br, title: t, target_amount_minor: toMinor(a), start_date: todayStr(), end_date: e, reward_text: rw || null });
    b.disabled = false;
    if (error) return say("ثبت نشد: " + error.message);
    say("چالش ثبت شد.", "ok");
  } else if (b.dataset.ch === "vis") {
    b.disabled = true;
    const on = b.dataset.v === "1";
    const { error } = await sb.rpc("set_leaderboard_visibility", { p_organization_id: O, p_visible: on });
    if (error) { b.disabled = false; return say("انجام نشد: " + error.message); }
    say(on ? "رده‌بندی برای همهٔ اعضا نمایش داده می‌شود." : "رده‌بندی فقط برای شما نمایش داده می‌شود.", "ok");
  } else if (b.dataset.ch === "mgr") {
    b.disabled = true;
    const on = b.dataset.v === "1";
    const { error } = await sb.rpc("set_member_leaderboard_access", { p_membership_id: b.dataset.id, p_allowed: on });
    if (error) { b.disabled = false; return say("انجام نشد: " + error.message); }
    say(on ? "دسترسی تأیید شد." : "دسترسی لغو شد.", "ok");
  } else if (b.dataset.ch === "end") {
    b.disabled = true;
    const { error } = await sb.from("org_challenges").update({ is_active: false }).eq("id", b.dataset.id);
    if (error) { b.disabled = false; return say("انجام نشد: " + error.message); }
    say("چالش بسته شد.", "ok");
  } else return;
  if (m) { await loadRank(m); loadList(); }
});
async function loadCompChallenges(){
  COMP_CH = [];
  const ms = (MY_ORGS || []).filter(x => x.role !== "accountant").slice(0, 2);
  const rs = await Promise.all(ms.map(m => sb.rpc("org_challenge_progress", { p_organization_id: m.organization_id })));
  rs.forEach((r, i) => { if (!r.error) (r.data || []).filter(c => !chEnded(c)).forEach(c => COMP_CH.push({ ...c, org_name: ms[i].organization_name })); });
}

let ORG_XP = [];
function compStats(){
  let xp = 0; const days = new Set();
  const key = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const num = k => Date.UTC(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100) / 864e5;
  DATA.concat(ORG_XP).forEach(s => {
    xp += 10 + Math.min(15, Math.floor(Math.max(0, s.amount_minor) / 5e6));
    days.add(num(key(new Date(s.sold_at))));
  });
  const arr = [...days].sort((a, b) => a - b);
  let best = 0, run = 0, prev = null;
  arr.forEach(d => { run = prev !== null && d === prev + 1 ? run + 1 : 1; prev = d; if (run > best) best = run; });
  const today = num(key(new Date()));
  let cur = 0, d = days.has(today) ? today : today - 1;
  while (days.has(d)) { cur++; d--; }
  let st = 0; COMP_STAGES.forEach((x, i) => { if (xp >= x.xp) st = i; });
  return { xp, st, cur, best };
}
function compCelebrate(name, msg){
  const m = document.createElement("div");
  m.className = "cf-msg"; m.textContent = msg || ("🎉 به مرحلهٔ «" + name + "» رسیدی!");
  document.body.appendChild(m); setTimeout(() => m.remove(), 3300);
  if (window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches) return;
  const w = document.createElement("div"); w.className = "cf-wrap";
  const cols = ["#355982", "#6E9ECC", "#f5b82e", "#e8433a", "#3cc58b"];
  for (let i = 0; i < 44; i++) {
    const e = document.createElement("i");
    e.style.left = Math.random() * 100 + "%"; e.style.background = cols[i % cols.length];
    e.style.animationDelay = Math.random() * .6 + "s"; e.style.animationDuration = 1.6 + Math.random() * 1.4 + "s";
    w.appendChild(e);
  }
  document.body.appendChild(w); setTimeout(() => w.remove(), 3500);
}
function renderCompanion(){
  const box = $("comp"); if (!box || !USER) return;
  const fa = n => n.toLocaleString("fa-IR");
  const kk = "companion_" + USER.id, sk = "comp_stage_" + USER.id;
  let kind = store(() => localStorage.getItem(kk));
  box.classList.remove("hide");
  if (!COMP_KINDS[kind]) {
    box.innerHTML = '<div class="comp-title">همراه فروشت را انتخاب کن</div><div class="comp-sub">با هر فروش رشد می‌کند و شکلش عوض می‌شود.</div><div class="comp-pick">' +
      Object.keys(COMP_KINDS).map(k => '<button type="button" data-k="' + k + '">' + compSVG(k, 1) + '<span>' + COMP_KINDS[k] + '</span></button>').join("") + '</div>';
    box.querySelectorAll("button[data-k]").forEach(b => b.onclick = () => { store(() => localStorage.setItem(kk, b.dataset.k)); renderCompanion(); });
    return;
  }
  const t = compStats(), cur = COMP_STAGES[t.st], nx = COMP_STAGES[t.st + 1];
  const pct = nx ? Math.round((t.xp - cur.xp) / (nx.xp - cur.xp) * 100) : 100;
  const medal = (n, label) => '<span class="comp-chip ' + (t.best >= n ? "on" : "off") + '">🏅 ' + label + '</span>';
  box.innerHTML = '<div class="comp-row"><div class="comp-art">' + compSVG(kind, t.st + 1) + '</div><div class="comp-info">' +
    '<div class="comp-stage">' + cur.name + '</div><div class="comp-sub">' + COMP_KINDS[kind] + " · " + fa(t.xp) + ' امتیاز</div>' +
    '<div class="comp-bar"><i style="width:' + pct + '%"></i></div>' +
    '<div class="comp-sub">' + (nx ? fa(nx.xp - t.xp) + " امتیاز تا «" + nx.name + "»" : "به بالاترین مرحله رسیدی") + '</div></div></div>' +
    '<div class="comp-chips"><span class="comp-chip on">🔥 ' + fa(t.cur) + ' روز پشت‌سرهم</span>' + medal(7, "۷ روز") + medal(30, "۳۰ روز") +
    '<button class="comp-chg" type="button" id="comp-chg">عوض کردن همراه</button></div>';
  const chBox = COMP_CH.slice(0, 2).map(c => '<div class="comp-sub" style="margin-top:8px">🏆 ' + esc(c.title) + ' · ' + chPct(c).toLocaleString("fa-IR") + '٪ <span class="comp-bar" style="display:block"><i style="width:' + chPct(c) + '%"></i></span></div>').join("");
  if (chBox) box.insertAdjacentHTML("beforeend", chBox);
  COMP_CH.forEach(c => {
    const k = "chal_done_" + (USER ? USER.id : "x") + "_" + c.challenge_id;
    if (chPct(c) >= 100 && !store(() => localStorage.getItem(k))) { store(() => localStorage.setItem(k, "1")); compCelebrate("", "🎉 چالش تیمی «" + c.title + "» کامل شد!"); }
  });
  $("comp-chg").onclick = () => { store(() => localStorage.removeItem(kk)); renderCompanion(); };
  const prev = store(() => localStorage.getItem(sk));
  if (prev !== null && Number(prev) < t.st) compCelebrate(cur.name);
  store(() => localStorage.setItem(sk, String(t.st)));
}


