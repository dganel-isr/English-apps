// מוצרי מדף מישראל, מתוך הקובץ הפתוח של Open Food Facts (רישיון ODbL). נבנה ב-tools/build_shelf.js
(function (root) {
  const norm = t => String(t).replace(/["'׳״`]/g, '').replace(/[^\u05d0-\u05eaa-zA-Z0-9.%]+/g, ' ').trim().toLowerCase();
  const FIN = { 'ם': 'מ', 'ן': 'נ', 'ץ': 'צ', 'ף': 'פ', 'ך': 'כ' };
  // יחיד ורבים נחשבים אותה מילה: שקד ושקדים, גבינה וגבינות
  const stem = w => (w.length > 4 ? w.replace(/(יות|ים|ות)$/, x => x === 'יות' ? 'י' : '') : w).replace(/^(.{3,})[הת]$/, '$1').replace(/[םןץףך]$/, c => FIN[c]);
  const HEAD = 'https://images.openfoodfacts.org/images/products/';
  const imgUrl = (code, s) => { if (!s) return ''; const c = code.padStart(13, '0'); return `${HEAD}${c.slice(0, 3)}/${c.slice(3, 6)}/${c.slice(6, 9)}/${c.slice(9)}/front_${s}.200.jpg`; };
  const n = v => v === '' || v == null ? null : +v;
  function row(l) {
    const [code, name, brand, qty, im, kcal, sugar, sat, salt, fiber, protein, nova, add, so, cats, dr] = l.split('\t');
    return { code, src: 'shelf', name, brand, qty, img: imgUrl(code, im), cats: cats ? cats.split(',').map(c => 'en:' + c) : [], drink: dr === '1', water: false, serv: null,
      n: { kcal: n(kcal), sugar: n(sugar), sat: n(sat), salt: n(salt), fiber: n(fiber), protein: n(protein), fruit: null }, nova: n(nova), novaEst: true, add: add ? add.split(',') : [], so: n(so), ing: [], ingText: '', al: [], tr: [], vegan: null };
  }
  const DULL = new Set('חטיף משקה מוצר בטעם טעם קל ללא לא עם של או בלי כולל טבעי מוכן שומן מלח סוכר אורגני פרוס אריזה מארז יחידות יח גרם גר מל ליטר קג מופחת נתרן מועשר תוספת קלוי קלויים שונים טעמים בדץ כשר מהדרין חדש דק דקה גדול קטן מתוק מלוח רגיל קלאסי נתחי דג סלט יבש אבקת'.split(' ').map(stem));
  const words = t => [...new Set(norm(t).replace(/[\d.%]+/g, ' ').split(' ').filter(x => x.length > 1).map(stem))];
  function parse(t) {
    const all = t.split('\n').filter(Boolean).map(row), df = {};
    for (const p of all) { p.nw = words(p.name); p.w = [...new Set([...p.nw, ...words(p.brand)])]; p.head = p.nw.find(x => !DULL.has(x)); p.he = /[א-ת]/.test(p.name); for (const x of p.w) df[x] = (df[x] || 0) + 1; }
    const wt = x => (DULL.has(x) ? .15 : 1) * Math.log((all.length + 1) / ((df[x] || 0) + 1));
    return { all, df, wt, by: new Map(all.map(p => [p.code, p])) };
  }
  // האריזה הדומה ביותר לשם: רוב המשקל של המילים חייב להתאים, ולא יותר מדי מילים זרות
  function like(S, name, brand) {
    const q = words(name), known = q.filter(x => S.df[x] && !DULL.has(x)); if (!known.length) return null;
    const tot = q.filter(x => !DULL.has(x)).reduce((a, x) => a + Math.min(S.wt(x), 7), 0), first = known[0]; let best = null;
    for (const p of S.all) {
      // המילה הראשית של המוצר (חומוס, פסטרמה) חייבת להופיע בשם שמחפשים
      if (!p.img || !p.head || !q.includes(p.head)) continue;
      const hit = known.filter(x => p.w.includes(x)); if (!hit.length) continue;
      const m = hit.reduce((a, x) => a + S.wt(x), 0), a = m / tot, own = p.nw.reduce((s, x) => s + S.wt(x), 0) || 1, b = hit.filter(x => p.nw.includes(x)).reduce((s, x) => s + S.wt(x), 0) / own;
      if (a < .55 || b < .45) continue;
      const v = a * .65 + b * .35 + (p.w.includes(first) ? .05 : 0);
      if (!best || v > best.v) best = { v, p };
    }
    return best?.p || null;
  }
  // חיפוש לפי מילים, גם כשהמילה האחרונה עוד לא הוקלדה עד הסוף
  function find(S, text, max) {
    const q = words(text); if (!q.length) return [];
    const W = q.map(x => { const k = S.all.filter(p => p.w.some(y => y === x || x.length > 2 && y.startsWith(x))).length; return k ? Math.log(S.all.length / k) + .3 : 3; }), tot = W.reduce((a, x) => a + x, 0);
    return S.all.map(p => [q.reduce((a, x, i) => a + (p.w.includes(x) ? W[i] : x.length > 2 && p.w.some(y => y.startsWith(x)) ? W[i] * .8 : 0), 0) / tot + (p.head === q[0] ? .12 : 0) + (p.img ? .06 : 0) - p.nw.length * .008, p]).filter(x => x[0] >= .6).sort((a, b) => b[0] - a[0]).slice(0, max).map(x => x[1]);
  }
  const api = { find, norm, stem, words, row, parse, like, imgUrl };
  if (typeof module !== 'undefined') module.exports = api; else root.Shelf = api;
})(this);
