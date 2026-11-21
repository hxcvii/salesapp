/* ===== سازمان و عضویت ===== */
const ROLE_FA = { seller: "مشاور فروش", branch_manager: "مدیر بخش", area_manager: "سرپرست", organization_admin: "مدیر سازمان", accountant: "حسابدار" };
const ST_FA = { pending: "در انتظار تأیید", approved: "تأییدشده", rejected: "ردشده", suspended: "معلق" };
function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function orgErr(e){
  const s = (e && e.message) || "";
  if (s.includes("Invalid code")) return "کد دعوت درست نیست.";
  if (s.includes("already exists")) return "قبلاً درخواست داده‌اید یا عضو این سازمان هستید.";
  if (s.includes("Not authorized")) return "این کار فقط برای مدیر سازمان است.";
  if (s.includes("Invalid organization name")) return "نام سازمان باید بین ۲ تا ۱۰۰ حرف باشد.";
  if (s.includes("Invalid branch name")) return "نام بخش باید بین ۲ تا ۱۰۰ حرف باشد.";
  if (s.includes("Branch name already exists")) return "بخشی با این نام قبلاً ساخته شده است.";
  if (s.includes("Branch has sales history")) return "این بخش فروش، پورسانت یا هدف ثبت‌شده دارد و حذف نمی‌شود. به جای حذف، نامش را تغییر دهید.";
  if (s.includes("Branch not found")) return "بخش پیدا نشد؛ شاید قبلاً حذف شده است.";
  if (s.includes("Recipient must be an approved seller")) return "گیرنده باید مشاور فروش تأییدشده باشد.";
  if (s.includes("not assigned to this branch")) return "این مشاور فروش به بخش انتخاب‌شده وصل نیست.";
  if (s.includes("Branch assignment required") || s.includes("Branch access denied")) return "دسترسی به این بخش برای ثبت پورسانت ندارید.";
  if (s.includes("Invalid amount or currency")) return "مبلغ یا ارز درست نیست.";
  if (s.includes("confirmation not allowed")) return "این پرداخت پیدا نشد یا قبلاً تأیید شده است.";
  if (s.includes("Only accountant can pay")) return "پرداخت فقط توسط حسابدار سازمان انجام می‌شود.";
  if (s.includes("Bonus already processed")) return "این پاداش قبلاً رسیدگی شده است.";
  if (s.includes("No sales in bonus period")) return "در بازه‌ی این پاداش فروشی ثبت نشده است.";
  if (s.includes("Period is closed")) return "این ماه بسته شده و فروش‌هایش قابل تغییر نیست. مدیر سازمان می‌تواند ماه را دوباره باز کند.";
  if (s.includes("Invalid percent")) return "درصد باید بین ۰ تا ۱۰۰ باشد.";
  if (s.includes("Invalid payment period")) return "بازه‌ی تاریخ درست نیست.";
  if (s.includes("Not authorized to grant bonus")) return "فقط مدیر سازمان یا مدیر بخش می‌تواند پاداش ثبت کند.";
  return "خطا: " + s;
}

/* v45: مشاور فروش عضو سازمان، همه‌ی فروش‌هایش خودکار برای همان سازمان ثبت می‌شود؛ «ثبت در» حذف شد */
function sellOrgs(){ return (MY_ORGS || []).filter(m => m.role !== "accountant"); }
function pickTarget(){
  const so = sellOrgs();
  if (!so.length) return "personal";
  const pref = USER ? store(() => localStorage.getItem("sell_to_" + USER.id)) : null;
  if (so.length > 1 && pref === "personal") return "personal";
  const hit = so.find(m => m.membership_id === pref);
  return (hit || so[0]).membership_id;
}
function refreshWhere(list){
  MY_ORGS = (list || []).filter(m => m.status === "approved");
  loadMyBranches();
}
async function loadMyBranches(){
  const ck = "my_br_" + (USER ? USER.id : "");
  const old = store(() => JSON.parse(localStorage.getItem(ck) || "null"));
  const nb = {}; let failed = false;
  await Promise.all(MY_ORGS.slice().map(async m => {
    const [a, b] = await Promise.all([
      sb.from("membership_branches").select("branch_id").eq("membership_id", m.membership_id),
      sb.from("branches").select("id,name").eq("organization_id", m.organization_id)
    ]);
    if (a.error || b.error) failed = true;
    const nm = {}; (b.data || []).forEach(x => nm[x.id] = x.name);
    nb[m.membership_id] = (a.data || []).map(x => ({ id: x.branch_id, name: nm[x.branch_id] || "بخش" }));
  }));
  MY_BR = (failed && old) ? old : nb;
  if (!failed) store(() => localStorage.setItem(ck, JSON.stringify(nb)));
  updateBranchSel();
}
function updateBranchSel(){
  const list = MY_BR[pickTarget()] || [];
  $("s-branch").innerHTML = list.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join("");
  $("s-branch-wrap").classList.toggle("hide", list.length < 2);   /* با یک بخش، خودکار همان انتخاب می‌شود */
}
function fdt(d){
  const dt = new Date(d);
  if (isNaN(dt)) return "";
  return fdate(dt) + " · " + dt.toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
}
function fdate(d){
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(d));
  const dt = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(d);
  return dt.toLocaleDateString("fa-IR-u-ca-persian");
}

