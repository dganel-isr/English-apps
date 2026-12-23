#!/usr/bin/env python3
"""בונה את scan-me/names.txt (ברקוד<TAB>שם) מקובצי PriceFull של שקיפות מחירים.
שימוש: python3 -I tools/build_names.py scan-me/names.txt PriceFull*.xml|gz ..."""
import gzip, re, sys
from collections import Counter, defaultdict
from html import unescape

def ok(c):
    if not re.fullmatch(r'\d{8}|\d{12,13}', c): return None
    d = [int(x) for x in c]; s = sum(x * (1 if i % 2 else 3) for i, x in enumerate(d[:-1][::-1]))
    return c.zfill(13) if len(c) == 12 and (10 - s % 10) % 10 == d[-1] else c if (10 - s % 10) % 10 == d[-1] else None

names = defaultdict(Counter)
for path in sys.argv[2:]:
    raw = open(path, 'rb').read()
    if raw[:2] == b'\x1f\x8b': raw = gzip.decompress(raw)
    enc = 'utf-16' if raw[:2] in (b'\xff\xfe', b'\xfe\xff') else 'utf-8-sig'
    t = raw.decode(enc, 'replace'); n = 0
    for m in re.finditer(r'<(Item|Product|Line)>(.*?)</\1>', t, re.S | re.I):
        c = re.search(r'<ItemCode>\s*(\d+)\s*<', m[2], re.I)
        name = re.search(r'<Item(?:Name|Nm)>([^<]*)<', m[2], re.I)
        c = c and ok(c[1].lstrip('0') if len(c[1]) > 13 else c[1])
        name = name and re.sub(r'\s+', ' ', unescape(name[1])).strip()
        if c and name and len(name) > 2 and not c.startswith('2'): names[c][name[:60]] += 1; n += 1
    print(path.split('/')[-1], n)
# השם הנפוץ; בשוויון, הארוך
out = [f"{c}\t{max(v, key=lambda x: (v[x], len(x)))}" for c, v in sorted(names.items())]
open(sys.argv[1], 'w', encoding='utf-8').write('\n'.join(out)); print(len(out), 'products')
