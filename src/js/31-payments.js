/* ===== پرداخت‌ها (فقط حسابدار ثبت می‌کند) ===== */
const CP_COLS = "id,amount_minor,currency_code,payment_status,payment_date,payment_method,notes,recipient_membership_id,branch_id";
function cpRow(x, names, brn, confirmInfo){
  const paid = x.payment_status === "paid";
  const who = names ? '<b style="font-weight:500">' + esc(names[x.recipient_membership_id] || "مشاور فروش") + '</b><br>' : '';
  const meta = [x.payment_date ? fdate(x.payment_date) : "", (x.branch_id && brn && brn[x.branch_id]) || "", x.payment_method || ""].filter(Boolean).map(esc).join(" · ");
  return '<div class="mem"><span>' + who + '<small class="sub">' + meta + '</small>' +
    (x.notes ? '<br><small class="sub">' + esc(x.notes) + '</small>' : '') + '</span>' +
    '<span style="text-align:left;flex:none"><b>' + esc(money(x.amount_minor, x.currency_code)) + '</b><br>' +
    '<span class="badge ' + (paid ? 'approved' : 'pending') + '" style="margin:4px 0 0">' + (paid ? 'دریافت شد' : 'در انتظار تأیید دریافت') + '</span>' +
    ((confirmInfo && !paid) ? '<br><span class="acts"><button type="button" data-act="confirmcp" data-id="' + esc(x.id) + '" data-mid="' + esc(confirmInfo.membership_id) + '" data-org="' + esc(confirmInfo.organization_id) + '" style="margin-top:6px;padding:7px 12px;border:0;border-radius:999px;font:inherit;font-size:.76rem;cursor:pointer;background:#E6EFF9;color:var(--blue)">تأیید دریافت</button></span>' : '') +
    '</span></div>';
}
async function loadCpMine(m){
  const el = $("cpm-" + m.membership_id);
  if (!el) return;
  const key = "cpm-" + m.membership_id;
  const { data, error } = await sb.from("commission_payments").select(CP_COLS)
    .eq("workspace_type", "organization").eq("organization_id", m.organization_id)
    .eq("recipient_membership_id", m.membership_id)
    .order("created_at", { ascending: false }).limit(20);
  if (error) { el.innerHTML = acc(key, "پرداخت‌های دریافتی من", '<div class="sub">خطا در خواندن پرداخت‌ها</div>'); return; }
  const waiting = (data || []).filter(x => x.payment_status !== "paid").length;
  const body = (data && data.length) ? data.map(x => cpRow(x, null, null, { membership_id: m.membership_id, organization_id: m.organization_id })).join("")
    : '<div class="sub">هنوز پرداختی برای شما ثبت نشده است.</div>';
  el.innerHTML = acc(key, "پرداخت‌های دریافتی من", body, { open: waiting > 0, count: waiting, hot: waiting > 0 });
}

