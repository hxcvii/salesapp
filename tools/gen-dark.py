#!/usr/bin/env python3
"""ساخت src/css/71-v59-dark.css از روی همه‌ی CSSهای src/css (ترتیب manifest).
اجرا:  python3 -I tools/gen-dark.py   سپس   node build.js
هر قانونِ دارای رنگ روشن/تیره، یک قانون هم‌ارز با پیشوند html[data-theme=dark] می‌گیرد."""
import re, json, colorsys, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
man = json.load(open(os.path.join(root, 'src/manifest.json'), encoding='utf8'))
css = ''.join(open(os.path.join(root, 'src', m['file']), encoding='utf8').read() + '\n' for m in man if m['file'].startswith('css/') and '71-v59' not in m['file'])
css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)

def hex2rgb(h):
    h = h.lstrip('#')
    if len(h) == 3: h = ''.join(c*2 for c in h)
    return tuple(int(h[i:i+2], 16)/255 for i in (0, 2, 4))
def rgb2hex(r, g, b): return '#%02X%02X%02X' % tuple(round(max(0, min(1, v))*255) for v in (r, g, b))
def to_dark_bg(r, g, b):
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if l < .55: return None                       # رنگ تیره/برند: دست نمی‌خورد
    if s < .2: h, s = .6, .32                      # سفید/خاکستری ← سرمه‌ای تیره (نه خاکستری مرده)
    return rgb2hex(*colorsys.hls_to_rgb(h, .09 + (1-l)*.38, min(s, .55)))
def to_light_text(r, g, b):
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if l > .5: return None                        # متن روشن (مثلاً سفید) دست نمی‌خورد
    return rgb2hex(*colorsys.hls_to_rgb(h, min(.9, .98 - l*.55), min(s, .6)))
VARS_TEXT = {'--ink': '#E6EDF7', '--mute': '#A7BEDC', '--blue': '#A9C8EE', '--blue2': '#8FB4E0'}
HEX = re.compile(r'#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b')
RGBA = re.compile(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)')
def lightness_list(val):
    ls = []
    for m in HEX.finditer(val):
        r, g, b = hex2rgb(m.group(0)); ls.append(colorsys.rgb_to_hls(r, g, b)[1])
    for m in RGBA.finditer(val):
        r, g, b = int(m.group(1))/255, int(m.group(2))/255, int(m.group(3))/255
        if m.group(4) is not None and float(m.group(4)) < .3: continue
        ls.append(colorsys.rgb_to_hls(r, g, b)[1])
    return ls
def shadow_map(val):
    def hx(m):
        r, g, b = hex2rgb(m.group(0)); l = colorsys.rgb_to_hls(r, g, b)[1]
        return 'rgba(255,255,255,.08)' if l > .85 else m.group(0)
    def rg(m):
        r, g, b = int(m.group(1))/255, int(m.group(2))/255, int(m.group(3))/255; a = float(m.group(4)) if m.group(4) is not None else 1.0
        l = colorsys.rgb_to_hls(r, g, b)[1]
        if l > .85: return 'rgba(255,255,255,%.2f)' % min(.1, a*.25)
        return 'rgba(0,0,0,%.2f)' % min(.7, a*1.7)
    return RGBA.sub(rg, HEX.sub(hx, val))
def map_value(prop, val):
    if prop == 'box-shadow': return shadow_map(val)
    kind = 'text' if prop in ('color', 'fill', 'stroke', 'caret-color') else 'bg'
    ls = lightness_list(val)
    if kind == 'bg' and ls and min(ls) < .45 and max(ls) > .55: return val   # گرادیانِ دکمه‌ی رنگی: دست نمی‌خورد
    out = val
    def hx(m):
        t = m.group(0)
        r, g, b = hex2rgb(t)
        res = to_light_text(r, g, b) if kind == 'text' else to_dark_bg(r, g, b)
        return res or t
    out = HEX.sub(hx, out)
    out = re.sub(r'\bwhite\b', '#16203A' if kind == 'bg' else 'white', out)
    def rg(m):
        r, g, b = int(m.group(1))/255, int(m.group(2))/255, int(m.group(3))/255
        a = m.group(4)
        if kind == 'bg':
            hh, l, s = colorsys.rgb_to_hls(r, g, b)
            if l < .55: return m.group(0)
            if s < .2: hh, s = .6, .32
            n = colorsys.hls_to_rgb(hh, .09 + (1-l)*.38, min(s, .55))
            return 'rgba(%d,%d,%d%s)' % (round(n[0]*255), round(n[1]*255), round(n[2]*255), (',' + a) if a is not None else '')
        res = to_light_text(r, g, b)
        if not res: return m.group(0)
        rr, gg, bb = hex2rgb(res)
        return 'rgba(%d,%d,%d%s)' % (round(rr*255), round(gg*255), round(bb*255), (',' + a) if a is not None else '')
    out = RGBA.sub(rg, out)
    for v, c in VARS_TEXT.items():
        if kind == 'text': out = out.replace('var(%s)' % v, c)
    if kind == 'bg': out = out.replace('var(--line)', '#2B3C5C')
    else: out = out.replace('var(--line)', '#2B3C5C')
    return out
PROPS = re.compile(r'^(background(?:-color|-image)?|color|border(?:-top|-bottom|-left|-right|-inline-start|-inline-end)?(?:-color)?|outline(?:-color)?|fill|stroke|caret-color|box-shadow)$')

def parse(block, atrule=None, out=None):
    i, n = 0, len(block)
    while i < n:
        j = block.find('{', i)
        if j < 0: break
        sel = block[i:j].strip()
        depth, k = 1, j+1
        while k < n and depth:
            depth += (block[k] == '{') - (block[k] == '}'); k += 1
        inner = block[j+1:k-1]
        if sel.startswith('@media') or sel.startswith('@supports'):
            sub = []; parse(inner, sel, sub)
            if sub: out.append((sel, sub))
        elif sel.startswith('@'): pass
        else:
            decls = []
            for d in re.split(r';(?![^()]*\))', inner):
                if ':' not in d or 'url(' in d: continue
                p, v = d.split(':', 1); p = p.strip().lower(); v = v.strip()
                if not PROPS.match(p): continue
                imp = '!important' in v; v = v.replace('!important', '').strip()
                nv = map_value(p, v)
                # مقدارهایی که با متغیرهای سطح (--rz …) نوشته شده‌اند در تم تاریک دوباره تأیید می‌شوند تا ترتیب cascade حفظ شود
                if nv == v and re.search(r'var\(--(?:rz|rzs|ins|inss|emb)\)', v) and p in ('background', 'background-color', 'background-image', 'box-shadow'):
                    decls.append('%s:%s%s' % (p, v, ' !important' if imp else '')); continue
                if nv != v: decls.append('%s:%s%s' % (p, nv, ' !important' if imp else ''))
            if decls:
                sels = []
                for s in sel.split(','):
                    s = s.strip()
                    if not s or s.startswith(':root'): continue
                    if s == 'html': sels.append('html[data-theme=dark]')
                    elif s.startswith('html'): sels.append('html[data-theme=dark]' + s[4:])
                    else: sels.append('html[data-theme=dark] ' + s)
                if sels: out.append((','.join(sels), decls))
        i = k
def emit(items):
    res = []
    for sel, d in items:
        if isinstance(d, list) and d and isinstance(d[0], tuple): res.append(sel + '{' + ''.join(emit(d)) + '}')
        else: res.append(sel + '{' + ';'.join(d) + '}')
    return res
items = []; parse(css, None, items)

head = '''html[data-theme=dark]{color-scheme:dark;--glass:rgba(24,36,58,.72);--glass-b:rgba(255,255,255,.09);--shadow:0 10px 30px rgba(0,0,0,.45)}
html[data-theme=dark] body{color:#E6EDF7;background:radial-gradient(520px 380px at 90% -5%,#1C2B49 0,transparent 70%),radial-gradient(480px 380px at -10% 35%,#14213A 0,transparent 70%),linear-gradient(170deg,#0B1322,#0B1322);background-attachment:fixed}
html[data-theme=dark] input,html[data-theme=dark] select,html[data-theme=dark] textarea{color:#E6EDF7;background-color:#121C32;border-color:#2B3C5C}
html[data-theme=dark] ::placeholder{color:#7F97B8}
html[data-theme=dark] img:not(.keep){filter:brightness(.92)}
'''
open(os.path.join(root, 'src/css/71-v59-dark.css'), 'w', encoding='utf8').write(head + '\n'.join(emit(items)) + '\n')
print('rules', len(items))
