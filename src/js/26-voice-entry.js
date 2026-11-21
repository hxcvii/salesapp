/* ===== v49: ثبت صوتی ===== */
/* v49: تجزیه‌ی جمله‌ی صوتی به نام، تعداد و قیمت */
const VN = { "صفر":0,"یک":1,"دو":2,"سه":3,"چهار":4,"پنج":5,"شش":6,"شیش":6,"هفت":7,"هشت":8,"نه":9,"ده":10,"یازده":11,"دوازده":12,"سیزده":13,"چهارده":14,"پانزده":15,"شانزده":16,"هفده":17,"هجده":18,"نوزده":19,"بیست":20,"سی":30,"چهل":40,"پنجاه":50,"شصت":60,"هفتاد":70,"هشتاد":80,"نود":90,"صد":100,"یکصد":100,"دویست":200,"سیصد":300,"چهارصد":400,"پانصد":500,"ششصد":600,"هفتصد":700,"هشتصد":800,"نهصد":900 };
const VS = { "هزار":1e3, "میلیون":1e6, "ملیون":1e6, "میلیارد":1e9 };
const V_QTY = ["تا","عدد","دانه","جفت","بسته","کیلو","متر"];
const V_STOP = new Set(["تا","عدد","دانه","جفت","بسته","قیمت","به","مبلغ","تومان","تومن","ریال","هر","کدوم","کدام","هرکدام","هرکدوم","از","برای","فروختم","فروش","ثبت","کن","کردم","با","یه","رو","را"]);
function voiceNorm(t){
  return String(t || "").replace(/ي/g, "ی").replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/(\d)[,٬،](?=\d{3})/g, "$1").replace(/٫/g, ".").replace(/[،؟?!:;"«»()]/g, " ").replace(/\.(?!\d)/g, " ")
    .replace(/\u200c/g, " ").replace(/\s+/g, " ").trim();
}
const vIsNum = t => /^\d+(\.\d+)?$/.test(t) || (t in VN) || (t in VS);
function voiceGroups(tok){
  const gs = []; let i = 0;
  while (i < tok.length) {
    if (!vIsNum(tok[i])) { i++; continue; }
    let j = i, total = 0, cur = 0, scaled = false, last = 0;
    while (j < tok.length) {
      const t = tok[j];
      if (/^\d+(\.\d+)?$/.test(t)) { const v = parseFloat(t); if (v >= 1000) { total += cur + v; cur = 0; } else cur += v; }
      else if (t in VN) cur += VN[t];
      else if (t in VS) { total += (cur || 1) * VS[t]; cur = 0; scaled = true; last = VS[t]; }
      else if (t === "نیم" && last) { total += last / 2; last = 0; }
      else if (t === "و" && j + 1 < tok.length && (vIsNum(tok[j + 1]) || tok[j + 1] === "نیم")) { j++; continue; }
      else break;
      j++;
    }
    gs.push({ val: total + cur, start: i, end: j, scaled });
    i = j;
  }
  return gs;
}
function voiceParse(text){
  const tok = voiceNorm(text).split(" ").filter(Boolean);
  const gs = voiceGroups(tok);
  const said = tok.includes("ریال") ? "rial" : "toman";
  let qg = null, pg = null;
  gs.forEach(g => { g.qtyWord = V_QTY.includes(tok[g.end]); });
  qg = gs.find(g => g.qtyWord && g.val < 1000 && !g.scaled) || null;
  const rest = gs.filter(g => g !== qg);
  pg = rest.filter(g => g.scaled || g.val >= 1000).sort((a, b) => b.val - a.val)[0] || null;
  if (!pg) {
    const kw = Math.max(tok.indexOf("قیمت"), tok.indexOf("مبلغ"));
    if (kw > -1) pg = rest.find(g => g.start > kw) || null;
    else if (rest.length === 1 && rest[0].val >= 100) pg = rest[0];
    else if (rest.length > 1) pg = rest.slice().sort((a, b) => b.val - a.val)[0];
  }
  if (!qg) qg = rest.find(g => g !== pg && g.val > 0 && g.val < 1000) || null;
  const used = new Set();
  [qg, pg].forEach(g => { if (g) for (let k = g.start; k < g.end; k++) used.add(k); });
  gs.forEach(g => { if (g === qg || g === pg) return; for (let k = g.start; k < g.end; k++) used.add(k); });
  const name = tok.filter((t, k) => !used.has(k) && !V_STOP.has(t)).join(" ").replace(/^و\s+|\s+و$/g, "").trim();
  let toman = pg ? (said === "rial" ? pg.val / 10 : pg.val) : null;
  return { name, qty: qg ? qg.val : 1, toman, said };
}

const MIC_IDLE = "🎙 ثبت صوتی";
let VREC = null;
function micReset(btn){ btn.classList.remove("rec"); btn.textContent = MIC_IDLE; const t = $("mic-tip"); if (t) t.classList.add("hide"); VREC = null; }
function voiceStart(){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, btn = $("mic-btn");
  if (VREC) { try { VREC.stop(); } catch (e) { micReset(btn); } return; }   /* لمس دوباره = توقف */
  if (!SR) return say("این مرورگر ثبت صوتی را پشتیبانی نمی‌کند. با کروم اندروید امتحان کن.");
  if (!navigator.onLine) return say("ثبت صوتی به اینترنت نیاز دارد.");
  const r = new SR(); r.lang = "fa-IR"; r.interimResults = false; r.maxAlternatives = 1;
  VREC = r; btn.classList.add("rec"); btn.textContent = "🎙 در حال شنیدن…";
  const tip = $("mic-tip"); if (tip) tip.classList.remove("hide");   /* مثال گفتار فقط وقتی ضبط شروع شد نشان داده می‌شود */
  r.onresult = e => { try { voiceApply(e.results[0][0].transcript); } catch (x) { say("ثبت صوتی انجام نشد."); } };
  r.onerror = e => say(e.error === "not-allowed" ? "اجازه‌ی میکروفون داده نشده؛ از تنظیمات مرورگر فعالش کن." : e.error === "no-speech" ? "صدایی شنیده نشد." : "ثبت صوتی انجام نشد.");
  r.onend = () => micReset(btn);
  try { r.start(); } catch (e) { r.onend(); }
}
function voiceApply(txt){
  const p = voiceParse(txt);
  if (!p.name && !p.toman) return say("متوجه نشدم: «" + txt + "». دوباره بگو.");
  let row = [...document.querySelectorAll("#items .item")].find(x => !x.querySelector(".i-name").value.trim() && !x.querySelector(".i-price").value.trim());
  if (!row) { addItem(); row = $("items").lastElementChild; }
  row.querySelector(".i-name").value = p.name || "";
  if (p.toman) row.querySelector(".i-price").value = gv(p.toman * 10 / unitF());
  row.querySelector(".i-qty").value = String(p.qty || 1);
  recalc();
  say("🎙 «" + txt + "» ← " + (p.name || "؟") + "، " + (p.qty || 1).toLocaleString("fa-IR") + " عدد، " + (p.toman ? p.toman.toLocaleString("fa-IR") + " تومان" : "قیمت را وارد کن") + ". اگر درست نیست، همین‌جا اصلاحش کن.", "ok");
}
$("mic-btn").onclick = voiceStart;

