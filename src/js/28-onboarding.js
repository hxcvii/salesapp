/* ===== v49: راهنمای اولین ورود ===== */
const ONB = [
  { e: "🛒", t: "ثبت فروش در چند ثانیه", p: "محصولات پرتکرارت به‌صورت دکمه می‌آیند. هر لمس یک عدد اضافه می‌کند." },
  { e: "🎙", t: "ثبت با صدا", p: "دکمه‌ی میکروفون را بزن و بگو: «دو تا کفش، یک میلیون و دویست هزار». اپ خودش پر می‌کند." },
  { e: "↩", t: "اشتباه شد؟ برگردان", p: "بعد از هر ثبت، ۱۰ ثانیه فرصت داری فروش را با یک لمس لغو کنی." },
  { e: "📴", t: "بدون اینترنت هم کار می‌کند", p: "فروش روی گوشی ذخیره می‌شود و با وصل شدن اینترنت خودکار می‌رود." },
  { e: "🏆", t: "نشان و جایزه", p: "با هر رکورد و هر روز پیاپی فروش، نشان تازه می‌گیری." }
];
function onbShow(){
  let i = 0, o = $("onb"); if (o) o.remove();
  o = document.createElement("div"); o.id = "onb"; document.body.appendChild(o);
  const done = () => { o.remove(); if (USER) store(() => localStorage.setItem("onb_v49_" + USER.id, "1")); };
  const paint = () => {
    const x = ONB[i], last = i === ONB.length - 1;
    o.innerHTML = '<div class="card"><div class="em">' + x.e + '</div><h3>' + esc(x.t) + '</h3><p>' + esc(x.p) + '</p><div class="dots">' + ONB.map((_, k) => '<i class="' + (k === i ? "on" : "") + '"></i>').join("") + '</div><div class="row">' + (last ? "" : '<button class="skip" type="button" id="onb-s">رد کردن</button>') + '<button type="button" id="onb-n">' + (last ? "شروع" : "بعدی") + '</button></div></div>';
    o.querySelector("#onb-n").onclick = () => { if (last) done(); else { i++; paint(); } };
    const sk = o.querySelector("#onb-s"); if (sk) sk.onclick = done;
  };
  paint();
}
function onbMaybe(){ if (USER && !store(() => localStorage.getItem("onb_v49_" + USER.id))) onbShow(); }

let HOME_LOADING = false;
/* v48: my_memberships فقط یک‌بار در چند ثانیه صدا زده می‌شود (قبلاً ۳ بار هنگام شروع) */
let _MM = null, _MM_T = 0;
function myMem(force){
  if (!force && _MM && Date.now() - _MM_T < 15000) return _MM;
  const p = Promise.resolve(sb.rpc("my_memberships")).then(r => { if (r && r.error && _MM === p) _MM = null; return r; }, e => { if (_MM === p) _MM = null; throw e; });
  _MM = p; _MM_T = Date.now(); return p;
}
async function loadHome(){
  if (HOME_LOADING) return;
  HOME_LOADING = true;
  try {
    const { data: { session } } = await sb.auth.getSession();   /* از حافظه‌ی محلی؛ بدون رفت‌وبرگشت شبکه */
    const user = session && session.user;
    if (!user) return show("v-land");
    const first = !USER || USER.id !== user.id || $("v-home").classList.contains("hide");
    USER = user;
    if ($("v-home").classList.contains("hide")) show("v-home");
    const nm = (user.user_metadata && user.user_metadata.full_name) || "";
    $("h-hello").textContent = nm ? "سلام، " + nm : "سلام 👋";
    $("h-av").textContent = (nm || user.email || "؟").trim().charAt(0).toUpperCase();
    if (first) {
      $("org-list").innerHTML = ""; $("org-list").dataset.sig = ""; ORG_T = 0; _MM = null;
      MY_ORGS = [];
      setPage("home");
      /* نمایش فوری آخرین داده‌ی ذخیره‌شده تا صفحه خالی نماند */
      const c = store(() => JSON.parse(localStorage.getItem("sales_cache_" + user.id) || "null"));
      if (c && c.length && !DATA.length) { DATA = c; try { render(); } catch (e) {} }
    }
    /* v48: اگر شناسه‌ی فضای کاری و سازمان‌ها از قبل ذخیره باشد، لیست فروش هم‌زمان با بقیه گرفته می‌شود (یک رفت‌وبرگشت کمتر) */
    const wsC = store(() => JSON.parse(localStorage.getItem("ws_" + user.id) || "null"));
    const orgC = store(() => JSON.parse(localStorage.getItem("my_orgs_" + user.id) || "null"));
    let early = null;
    if (first && !WS && wsC && wsC.id && orgC) {
      WS = { id: wsC.id }; MY_ORGS = orgC.filter(m => m.status === "approved");
      early = loadList().catch(() => {});
    }
    const [w, mm] = await Promise.all([
      sb.from("seller_workspaces").select("id").limit(1),
      myMem()
    ]);
    WS = (w.data && w.data[0]) || null;
    if (WS) store(() => localStorage.setItem("ws_" + user.id, JSON.stringify({ id: WS.id })));
    if (!WS) say("فضای کاری شخصی پیدا نشد.");
    document.body.classList.toggle("staff", !!(user.user_metadata && user.user_metadata.staff));
    if (!mm.error) { store(() => localStorage.setItem("my_orgs_" + user.id, JSON.stringify(mm.data || []))); refreshWhere(mm.data || []); accSummary(mm.data || []); }
    else { const c2 = store(() => JSON.parse(localStorage.getItem("my_orgs_" + user.id) || "null")); if (c2) refreshWhere(c2); }
    const cu = loadCustomers();           /* هم‌زمان با لیست فروش */
    const ids = a => JSON.stringify((a || []).filter(m => m.status === "approved").map(m => m.membership_id).sort());
    if (early && WS && wsC && WS.id === wsC.id && !mm.error && ids(mm.data) === ids(orgC)) await early;
    else await loadList();
    cu.then(() => { try { render(); } catch (e) {} });
    flushQueue();
    loadNotifs();
    setTimeout(onbMaybe, 1200);
  } finally { HOME_LOADING = false; }
}

