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
  // רשימות רכיבים לפי ברקוד, קובץ נפרד
  function addIng(S, t) { for (const l of t.split('\n')) { const [c, x] = l.split('\t'), p = S.by.get(c); if (p && x) p.ingText = x; } return S; }
  // שמות מזון בשפות זרות, כדי להבין שם שהועתק או צולם מגוגל. הראשון שמתאים מנצח
  const WORLD = [['רוטב ויניגרט בלסמי', /balsam\w* (dressing|glaze)|vinaigrette/], ['חומץ בלסמי', /balsam/], ['חומץ', /vinegar|vinaigre|aceto|etikka|essig|vinagre/], ['ממרח שוקולד', /chocolate spread|hazelnut spread|nutella/], ['חמאת בוטנים', /peanut butter/], ['שמן זית', /olive oil|olio (extra|d.?oliva)|huile d.?olive|aceite de oliva|olivenöl/], ['שמן קנולה', /canola|rapeseed oil/], ['שמן חמניות', /sunflower oil|huile de tournesol/], ['שוקולד מריר', /dark choc|noir|zartbitter|fondente/], ['שוקולד לבן', /white choc/], ['שוקולד חלב', /milk choc|chocolat|schokolade|cioccolato/], ['קטשופ', /ketchup/], ['חרדל', /mustard|moutarde|senf|senape/], ['מיונז', /mayonn?aise/], ['רוטב סויה', /soy sauce|soja ?so/], ['טחינה גולמית', /tahin/], ['חומוס', /hummus|houmous/], ['רסק עגבניות', /tomato (paste|puree)|concentrato/], ['רוטב עגבניות', /tomato sauce|passata|marinara|pasta sauce/], ['פסטו', /pesto/], ['פסטה', /spaghetti|penne|fusilli|linguine|\bpasta\b|farfalle|rigatoni|macaroni/], ['אטריות', /noodle/], ['אורז', /\brice\b|\briso\b|\breis\b|basmati/], ['שיבולת שועל', /\boat|avoine|hafer/], ['גרנולה', /granola/], ['מוזלי', /muesli|müsli/], ['קורנפלקס', /corn ?flakes/], ['ופל', /wafer|waffle/], ['עוגיות', /cookie|biscuit|biscotti|keks/], ['קרקר', /cracker/], ['צ\'יפס', /potato chips|crisps/], ['פופקורן', /popcorn/], ['טונה', /\btuna|thon\b|tonno|thunfisch/], ['סרדינים', /sardin/], ['סלמון', /salmon|saumon|lachs/], ['גבינת פרמזן', /parm(esan|igiano)/], ['גבינת מוצרלה', /mozz?arella/], ['גבינת פטה', /\bfeta/], ['גבינת גאודה', /gouda/], ['יוגורט', /yog(h)?urt|yaourt|joghurt/], ['גלידה', /ice cream|gelato/], ['חמאה', /\bbutter\b|beurre|burro\b/], ['דבש', /honey|\bmiel\b|honig|miele/], ['ריבה', /\bjam\b|marmalade|confiture|konfitüre|marmellata/], ['זיתים', /\bolive|oliven/], ['מלפפון חמוץ', /pickle|gherkin|cornichon/], ['תירס', /sweet ?corn/], ['שעועית', /\bbeans?\b/], ['עדשים', /lentil/], ['קפה', /coffee|café|caffè|kaffee|espresso/], ['תה', /\btea\b|\bthé\b/], ['משקה אנרגיה', /energy drink|red bull/], ['משקה קל, קולה', /\bcola\b/], ['מיץ תפוזים', /orange juice/], ['מיץ תפוחים', /apple juice/], ['משקה סויה', /soy milk|soya drink/], ['משקה שקדים', /almond (milk|drink)/], ['חלב', /\bmilk\b|\blait\b|\blatte\b/], ['שקדים', /almond|amande|mandel/], ['אגוזי מלך', /walnut/], ['פיסטוק', /pistach/], ['קשיו', /cashew/], ['בוטנים', /peanut/], ['לחם', /\bbread\b|\bpain\b|\bbrot\b/], ['סוכריות', /candy|candies|gummy|bonbon/], ['מרק', /\bsoup/], ['מים', /mineral water|spring water|acqua minerale/]];
  const hebrew = t => { const s = String(t).toLowerCase(); return (WORLD.find(([, r]) => r.test(s)) || [])[0] || ''; };
  // לא אוכל, גם אם השם מתחיל במילה כמו שמן, קרם או מי
  const NONFOOD = /שימושי|שפתי|עדשות|איפור|לחות|מגב|פח |ידיים|לידיים|גוף|שיער|פנים|אמבט|מדיח|כביסה|ניקוי|מרכך|שפתון|כלב|חתול|לחתול|תינוק|תמ.ל|מטרנה|סימילאק|סבון|שמפו|נייר|קרטון|פלסטיק|צלחת|כוסות|מגבות|בושם|לק |גבות|עור|שיזוף|נר |נרות|תבנית|סיר |מחבת|מברש|אקונומיקה|נוזל|משחת|דאו|ויטמין|כמוסות|טבליות|צעצוע|משחק|בעלי חיים|לציפור|גוזים/;
  // מילים שמשנות את המוצר: אם הן בשם, הן חייבות להיות גם במזון שנבחר
  const MUST = ['משקה|מ/חלב', 'חטיף|במבה|ביסלי', 'דייס', 'עוג', 'סלט', 'רוטב', 'ממרח', 'מיץ', 'אבק', 'גליד', 'פירורי', 'קמח', 'שמנ', 'מיובש', 'יבש', 'מטוגן', 'מצופ', 'ממולא|במילוי', 'קרמל', 'קפוא', 'להקצפה', 'צמחוני|טבעוני', 'שוקו', 'דיאט|זירו|zero|diet|ללא סוכר|ללא תוספת סוכר|ללת.ס', 'מרוכז|תרכיז', 'מעושנ|מעושן', 'חמוצ|חמוץ|במלח|כבוש', 'קלוי|קלוי', 'סויה', 'עיזים|עז ', 'כבשים'].map(x => new RegExp(x, 'i')), SWEET = /מסוכר|ממותק|מתוק|עם סוכר|תוספת סוכר/;
  const SELF = new Set(['סוכר', 'מלח', 'מימ']), headOf = w => SELF.has(w[0]) ? w[0] : w.find(x => !DULL.has(x)), NEUT = new Set('טרי יבש כל סוג סוגי מבושל אסמ תוספת לפנ'.split(' ').map(stem));
  // זיהוי לבד: רק כשסוג המוצר זהה, וכמעט כל המילים המוכרות מתאימות
  function guess(foods, name) {
    const text = /[א-ת]{2}/.test(name) ? name : hebrew(name); if (!text || NONFOOD.test(text + ' ')) return null;
    if (!foods.G) { const df = {}; foods.G = { df, a: foods.filter(f => !NONFOOD.test(f[0] + ' ')).map(f => { const w = words(f[0]); w.forEach(x => { df[x] = (df[x] || 0) + 1; }); return { f, w, head: headOf(w), pc: (f[0].match(/\d+(\.\d+)?(?=%)/) || [])[0] }; }) }; }
    const { df, a } = foods.G, q = words(text), head = headOf(q); if (!head || !df[head] ) return null;
    const wt = x => (DULL.has(x) ? .3 : 1) * Math.log((a.length + 1) / (df[x] || 1)), known = q.filter(x => df[x]), lost = q.filter(x => !df[x]).length, tot = known.reduce((s, x) => s + wt(x), 0), pc = (text.match(/\d+(\.\d+)?(?=%)/) || [])[0];
    if (lost > 3) return null;
    const must = MUST.filter(m => m.test(text)), sweet = SWEET.test(text.replace(/ללא (תוספת )?סוכר/g, '')), solid = known.filter(x => !DULL.has(x)).length;
    let best = null;
    for (const x of a) {
      if (x.head !== head && !(/^חטיף/.test(x.f[0]) && x.w.includes(head))) continue;
      if (must.some(m => !m.test(x.f[0])) || /^סלט/.test(x.f[0]) && !/סלט/.test(text) || sweet !== SWEET.test(x.f[0].replace(/ללא (תוספת )?סוכר/g, '')) || pc && x.pc && Math.abs(pc - x.pc) > 2) continue;
      // רק המילה הראשונה מוכרת, והמזון שנמצא הוא סוג מסוים: זה ניחוש, לא זיהוי
      if (solid < 2 && lost && x.w.some(y => !q.includes(y) && !DULL.has(y) && !NEUT.has(y))) continue;
      const cov = known.filter(y => x.w.includes(y)).reduce((s, y) => s + wt(y), 0) / tot, sum = x.w.reduce((s, y) => s + wt(y), 0) || 1, extra = x.w.filter(y => !q.includes(y)).reduce((s, y) => s + wt(y), 0) / sum;
      const v = cov - extra * .5 + (pc && x.pc ? (pc === x.pc ? .15 : -.1 - Math.min(.2, Math.abs(pc - x.pc) * .02)) : 0) - x.w.length * .004;
      if (cov >= .72 && extra <= .55 && (!best || v > best.v)) best = { v, f: x.f };
    }
    return best && best.f;
  }
  function parse(t) {
    const all = t.split('\n').filter(Boolean).map(row), df = {};
    for (const p of all) { p.nw = words(p.name); p.w = [...new Set([...p.nw, ...words(p.brand)])]; p.head = p.nw.find(x => !DULL.has(x)); p.he = /[א-ת]/.test(p.name); for (const x of p.w) df[x] = (df[x] || 0) + 1; }
    const wt = x => (DULL.has(x) ? .15 : 1) * Math.log((all.length + 1) / ((df[x] || 0) + 1));
    return { all, df, wt, by: new Map(all.map(p => [p.code, p])) };
  }
  // האריזה הדומה ביותר לשם: רוב המשקל של המילים חייב להתאים, ולא יותר מדי מילים זרות
  function like(S, name, ok = p => p.img) {
    const q = words(name), known = q.filter(x => S.df[x] && !DULL.has(x)); if (!known.length) return null;
    const tot = q.filter(x => !DULL.has(x)).reduce((a, x) => a + Math.min(S.wt(x), 7), 0), first = known[0]; let best = null;
    for (const p of S.all) {
      // המילה הראשית של המוצר (חומוס, פסטרמה) חייבת להופיע בשם שמחפשים
      if (!ok(p) || !p.head || !q.includes(p.head)) continue;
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
  const api = { addIng, hebrew, guess, find, norm, stem, words, row, parse, like, imgUrl };
  if (typeof module !== 'undefined') module.exports = api; else root.Shelf = api;
})(this);
