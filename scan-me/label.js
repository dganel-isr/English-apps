// קריאת טבלת ערכים תזונתיים מתמונה: ניקוי התמונה ופענוח הטקסט. בלי DOM.
(function (root) {
  // שחור-לבן לפי סביבת כל נקודה, ומחיקת קווי הטבלה (כתמים מחוברים גדולים מאוד)
  function clean(d, W, H) {
    const N = W * H, g = new Uint8Array(N), I = new Float64Array((W + 1) * (H + 1));
    for (let i = 0; i < N; i++) g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
    for (let y = 0; y < H; y++) for (let x = 0, s = 0; x < W; x++) { s += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; }
    const r = Math.max(12, W / 50 | 0), ink = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = Math.max(0, x - r), b = Math.min(W, x + r + 1), c = Math.max(0, y - r), e = Math.min(H, y + r + 1);
      const m = (I[e * (W + 1) + b] - I[c * (W + 1) + b] - I[e * (W + 1) + a] + I[c * (W + 1) + a]) / ((b - a) * (e - c));
      ink[y * W + x] = g[y * W + x] < m * .86 - 4 ? 1 : 0;
    }
    const st = new Int32Array(N);
    for (let i = 0; i < N; i++) if (ink[i] === 1) {
      let n = 0, top = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; st[top++] = i; ink[i] = 2;
      while (n < top) {
        const p = st[n++], x = p % W, y = p / W | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { const X = x + dx, Y = y + dy, q = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && ink[q] === 1) { ink[q] = 2; st[top++] = q; } }
      }
      const w = x1 - x0, h = y1 - y0;
      if (w > W * .16 || h > H * .16 || top < 4) for (let k = 0; k < top; k++) ink[st[k]] = 3;
    }
    const o = new Uint8ClampedArray(N * 4);
    for (let i = 0; i < N; i++) { o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = ink[i] === 2 ? 0 : 255; o[i * 4 + 3] = 255; }
    return o;
  }

  // מרחק עריכה, כדי לזהות מילים גם כשהקריאה טעתה באות
  function dist(a, b) {
    let p = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c; }
    return p[b.length];
  }
  const KEYS = [['skip', ['כפיות', 'טרנס', 'כולסטרול']], ['sat', ['רווי', 'רוויות', 'saturated']], ['kcal', ['קלוריות', 'אנרגיה', 'energy']], ['na', ['נתרן', 'sodium']],
    ['fiber', ['סיבים', 'fiber', 'fibre']], ['protein', ['חלבונים', 'חלבון', 'protein']], ['sugar', ['סוכרים', 'סוכר', 'sugars']], ['carb', ['פחמימות']], ['fat', ['שומנים']]];
  const MAX = { kcal: 900, sugar: 100, sat: 100, na: 40000, fiber: 100, protein: 100, carb: 100, fat: 100 };
  function keyOf(line) {
    const w = line.toLowerCase().split(/[^א-תa-z]+/).filter(x => x.length > 2);
    for (const slack of [0, 1, 2]) for (const [k, l] of KEYS) for (const t of l) {
      if (slack && t.length < 4 + slack * 2 - (slack === 1 ? 2 : 0)) continue;
      if (w.some(x => dist(x.length > t.length ? x.replace(/^[והבלמ]/, '') : x, t) <= slack)) return k;
    }
    return null;
  }
  // בטבלה יש לפעמים גם עמודה למנה: באוכל 100 גרם הוא הערך הגדול, בשתייה (כוס) הקטן
  function parse(text, drink) {
    const out = {};
    for (const raw of String(text).split('\n')) {
      const line = raw.replace(/[\u200e\u200f\u202a-\u202e]/g, ''), k = keyOf(line);
      if (!k || k === 'skip' || out[k] != null) continue;
      const v = (line.match(/\d+(?:\s?[.,]\s?\d+)?/g) || []).map(x => +x.replace(/\s/g, '').replace(',', '.')).filter(x => x <= MAX[k]);
      if (v.length) out[k] = v.length === 1 ? v[0] : (drink ? Math.min : Math.max)(...v.slice(0, 2));
    }
    // אחוז אלכוהול: "4.9% כוהל בנפח", "13% alc", "אלכוהול 40%"
    const T = String(text).replace(/[\u200e\u200f\u202a-\u202e]/g, ''), a = T.match(/(\d{1,2}(?:[.,]\d{1,2})?) ?% ?(?:כוהל|כהל|אלכוהול|alc|vol)/i) || T.match(/(?:כוהל|אלכוהול|alc)[^\d\n]{0,12}(\d{1,2}(?:[.,]\d{1,2})?) ?%/i);
    if (a && +a[1].replace(',', '.') >= .5 && +a[1].replace(',', '.') <= 80) out.abv = +a[1].replace(',', '.');
    return out;
  }
  // מספרים שלא ייתכנו יחד נמחקים, וכשהקלוריות לא מתאימות לרכיבים מזהירים
  function check(v) {
    const o = { ...v };
    if (o.sat > o.fat) delete o.sat;
    if (o.sugar > o.carb) delete o.sugar;
    const parts = [o.fat, o.carb, o.protein];
    if (o.kcal == null || parts.some(x => x == null)) o.bad = true;
    else { const e = o.fat * 9 + o.carb * 4 + o.protein * 4; o.bad = Math.abs(e - o.kcal) > Math.max(15, o.kcal * .2); }
    delete o.fat; delete o.carb;
    if (!o.bad || o.abv >= 1.2) delete o.bad;
    return o;
  }
  const api = { check, clean, parse, keyOf };
  if (typeof module !== 'undefined') module.exports = api; else root.Label = api;
})(this);
