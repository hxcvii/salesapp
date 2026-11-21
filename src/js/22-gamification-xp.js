/* ===== همراه فروش: XP و زنجیره از روی خود فروش‌ها حساب می‌شود، نه عدد جدا ===== */
const COMP_KINDS = { fox: "روباه", hawk: "شاهین", merchant: "بازرگان‌کوچولو", lion: "شیر", elephant: "فیل" };
const COMP_IMG = { fox: 1, hawk: 1, merchant: 1, lion: 1, elephant: 1 }; // تصاویر در فایل‌های comp-<نوع>-<مرحله>.webp کنار این فایل هستند
const COMP_STAGES = [
  { name: "شاگرد بازار", xp: 0 }, { name: "دلال تازه‌کار", xp: 100 }, { name: "تاجر", xp: 400 },
  { name: "کاروان‌سالار", xp: 1000 }, { name: "سلطان بازار", xp: 2500 }
];
function compCamel(st){
  const gold = "#f5b82e", B = "#dfae6e", D = "#b9854a", L = "#efcb97";
  let b = "";
  if (st >= 5) b += '<circle cx="100" cy="100" r="92" fill="#f5b82e" opacity=".22"/>';
  b += '<path d="M46 112Q28 116 32 138" stroke="' + D + '" stroke-width="6" fill="none" stroke-linecap="round"/>';
  b += '<path d="M64 138V176M84 138V176M118 138V176M138 138V176" stroke="' + D + '" stroke-width="11" stroke-linecap="round"/>';
  b += '<ellipse cx="100" cy="120" rx="54" ry="34" fill="' + B + '"/><ellipse cx="100" cy="136" rx="32" ry="12" fill="' + L + '"/>';
  b += '<ellipse cx="86" cy="84" rx="24" ry="26" fill="' + B + '"/>';
  if (st >= 3) {
    b += '<path d="M56 100Q100 86 134 106L130 134Q100 124 58 134Z" fill="' + (st >= 5 ? "#c0392b" : "#355982") + '"/>';
    b += '<path d="M60 118Q100 106 132 122" stroke="' + gold + '" stroke-width="4" fill="none"/>';
  }
  if (st >= 5) b += '<path d="M60 134v7M72 132v7M84 130v7M96 129v7M108 129v7M120 131v7" stroke="' + gold + '" stroke-width="3" stroke-linecap="round"/>';
  if (st >= 4) b += '<path d="M60 124h18v26q-9 7-18 0z M122 124h18v26q-9 7-18 0z" fill="#c0762b"/>';
  b += '<path d="M132 112Q158 96 150 56L172 54Q184 104 150 134Z" fill="' + B + '"/>';
  if (st >= 4) b += '<path d="M140 96Q152 108 162 90" stroke="#c0392b" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="152" cy="106" r="7" fill="' + gold + '"/>';
  b += '<ellipse cx="164" cy="46" rx="25" ry="19" fill="' + B + '"/><ellipse cx="182" cy="52" rx="14" ry="11" fill="' + L + '"/>';
  b += '<ellipse cx="150" cy="30" rx="5" ry="9" fill="' + D + '" transform="rotate(-20 150 30)"/>';
  b += '<circle cx="166" cy="42" r="3.5" fill="#1b2a4a"/><circle cx="167" cy="41" r="1.1" fill="#fff"/><circle cx="188" cy="50" r="1.6" fill="#8a5a2b"/>';
  b += '<path d="M176 58Q182 62 188 58" stroke="#8a5a2b" stroke-width="2" fill="none" stroke-linecap="round"/>';
  if (st >= 5) b += '<path d="M142 36L146 14L155 26L164 8L173 26L182 14L186 36Z" fill="' + gold + '"/><circle cx="164" cy="26" r="3.2" fill="#e8433a"/>';
  else if (st >= 2) b += '<path d="M142 36Q162 6 186 34Z" fill="#355982"/><rect x="142" y="32" width="44" height="6" rx="3" fill="#223A5E"/>';
  return '<svg viewBox="0 0 200 190" role="img" aria-label="' + COMP_KINDS.camel + '" xmlns="http://www.w3.org/2000/svg">' + b + '</svg>';
}
function compSVG(kind, st, noImg){
  if (!noImg && Object.prototype.hasOwnProperty.call(COMP_IMG, kind)) {
    const n = Math.min(5, Math.max(1, Number(st) || 1));
    return '<img src="comp-' + kind + '-' + n + '.webp" alt="' + COMP_KINDS[kind] + '" draggable="false" decoding="async" onerror="this.onerror=null;this.outerHTML=compSVG(\'' + kind + '\',' + n + ',true)">';
  }
  const gold = "#f5b82e", ink = "#1b2a4a";
  let b = "";
  if (st >= 5) b += '<circle cx="60" cy="62" r="56" fill="#f5b82e" opacity=".22"/>';
  if (st >= 5) b += '<path d="M34 64Q16 100 28 114H92Q104 100 86 64Z" fill="#c0392b"/>';
  if (kind === "fox") {
    b += '<path d="M82 98Q114 92 106 60Q102 88 80 86Z" fill="#f08a3c"/><circle cx="105" cy="64" r="5" fill="#fff3e3"/>';
    b += '<ellipse cx="60" cy="96" rx="24" ry="20" fill="#f08a3c"/><ellipse cx="60" cy="100" rx="13" ry="14" fill="#fff3e3"/>';
    b += '<path d="M35 42L39 12L57 31Z M85 42L81 12L63 31Z" fill="#f08a3c"/><path d="M41 32L42 21L50 30Z M79 32L78 21L70 30Z" fill="#c9621d"/>';
    b += '<ellipse cx="60" cy="52" rx="27" ry="23" fill="#f08a3c"/><path d="M33 56Q60 86 87 56Q60 62 33 56Z" fill="#fff3e3"/>';
    b += '<circle cx="60" cy="63" r="3.6" fill="#2b1b12"/>';
  } else if (kind === "hawk") {
    b += '<ellipse cx="60" cy="96" rx="25" ry="20" fill="#8b5e3c"/><ellipse cx="60" cy="100" rx="14" ry="13" fill="#f3e3cc"/>';
    b += '<path d="M34 86Q24 100 34 112Q42 100 40 88Z M86 86Q96 100 86 112Q78 100 80 88Z" fill="#6b4529"/>';
    b += '<path d="M52 28L58 14L63 28Z" fill="#6b4529"/><circle cx="60" cy="50" r="26" fill="#8b5e3c"/><ellipse cx="60" cy="56" rx="19" ry="15" fill="#f6ecdc"/>';
    b += '<path d="M53 57L67 57L60 72Z" fill="#f4b400"/>';
  } else {
    b += '<path d="M30 114Q32 78 60 76Q88 78 90 114Z" fill="#355982"/><path d="M60 78V114" stroke="#6E9ECC" stroke-width="3"/>';
    b += '<circle cx="60" cy="52" r="23" fill="#f2c9a0"/><path d="M38 58Q60 100 82 58Q60 70 38 58Z" fill="#3b2a20"/>';
    b += '<path d="M50 63Q60 68 70 63" stroke="#f2c9a0" stroke-width="3" fill="none" stroke-linecap="round"/>';
    if (st < 2) b += '<path d="M37 46Q60 22 83 46Q60 36 37 46Z" fill="#3b2a20"/>';
  }
  const ey = kind === "hawk" ? 50 : 52, ex = kind === "hawk" ? 8 : 11;
  b += '<circle cx="' + (60 - ex) + '" cy="' + ey + '" r="3.4" fill="' + ink + '"/><circle cx="' + (60 + ex) + '" cy="' + ey + '" r="3.4" fill="' + ink + '"/>';
  b += '<circle cx="' + (61 - ex) + '" cy="' + (ey - 1) + '" r="1" fill="#fff"/><circle cx="' + (61 + ex) + '" cy="' + (ey - 1) + '" r="1" fill="#fff"/>';
  if (kind === "hawk") b += '<path d="M44 42L55 47M76 42L65 47" stroke="#4a2f18" stroke-width="3" stroke-linecap="round"/>';
  if (st >= 3) b += kind === "merchant"
    ? '<path d="M32 102Q60 112 88 102V108Q60 118 32 108Z" fill="' + gold + '"/>'
    : '<path d="M37 78Q60 92 83 78V86Q60 100 37 86Z" fill="#e8433a"/>';
  if (st >= 5) b += '<path d="M40 30L43 12L52 24L60 8L68 24L77 12L80 30Z" fill="' + gold + '"/><circle cx="60" cy="22" r="3" fill="#e8433a"/>';
  else if (st >= 2) b += kind === "merchant"
    ? '<ellipse cx="60" cy="30" rx="26" ry="12" fill="#f6e7c1"/><path d="M42 30Q60 20 78 30" stroke="#d9c48f" stroke-width="3" fill="none"/>'
    : '<path d="M38 32Q60 4 82 32Z" fill="#355982"/><rect x="38" y="30" width="44" height="5" rx="2.5" fill="#223A5E"/>';
  if (st >= 4) b += '<path d="M102 112V42" stroke="#8a5a2b" stroke-width="4" stroke-linecap="round"/><circle cx="102" cy="38" r="6" fill="' + (st >= 5 ? "#e8433a" : gold) + '"/>';
  return '<svg viewBox="0 0 120 120" role="img" aria-label="' + COMP_KINDS[kind] + '" xmlns="http://www.w3.org/2000/svg">' + b + '</svg>';
}

