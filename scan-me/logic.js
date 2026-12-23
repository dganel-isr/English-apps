// לוגיקה טהורה: קודים, נרמול מוצר, ציון. בלי DOM, כדי שאפשר יהיה לבדוק.
(function (root) {
  const num = v => (v === '' || v == null || !isFinite(+v) || +v < 0 ? null : +v);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function checksumOk(c) {
    if (!/^(\d{8}|\d{12,14})$/.test(c)) return false;
    const d = [...c].map(Number), last = d.pop();
    const s = d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0);
    return (10 - (s % 10)) % 10 === last;
  }
  const check = c => String((10 - [...c].reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0) % 10) % 10);
  // מדבקת שקילה של החנות: 27, קוד מוצר (6), מחיר באגורות (5), משקל בגרמים (5), 4 ספרות
  function weighed(raw) {
    const m = String(raw || '').replace(/[\s-]/g, '').match(/^27(\d{6})(\d{5})(\d{5})\d{4}$/);
    if (!m || !+m[1] || !+m[3]) return null;
    const c = '729000' + m[1];
    return { code: c + check(c), grams: +m[3], price: +m[2] / 100 };
  }
  // ברקוד רגיל, או QR של מוצר (GS1) שמכיל את אותו מספר
  function toCode(raw) {
    const t = String(raw || '').trim(), w = weighed(t);
    if (w) return w.code;
    let c = null;
    if (/^[\d\s-]+$/.test(t)) c = t.replace(/\D/g, '');
    else {
      const m = t.match(/\/01\/(\d{8,14})(?!\d)/) || t.replace(/^[^\d(]+/, '').match(/^\(?01\)?(\d{14})/) ||
        t.match(/openfoodfacts\.org\/product\/(\d{8,14})/);
      if (m) c = m[1];
    }
    if (!c || !checksumOk(c)) return null;
    if (c.length === 14 && c[0] === '0') c = c.slice(1);
    if (c.length === 12) c = '0' + c;
    return c;
  }

  const DRINK = ['en:beverages', 'en:waters', 'en:sodas', 'en:fruit-juices', 'en:energy-drinks'];
  const SWEET = ['950', '951', '952', '954', '955', '960', '961', '962', '969'];
  const enums = t => [...new Set([...String(t || '').matchAll(/(?:^|[^a-z0-9])E[\s-]?(\d{3,4})(?!\d)/gi)].map(m => m[1]))];

  function splitIngredients(t) {
    const out = []; let depth = 0, cur = '';
    const s = String(t || '');
    [...s].forEach((ch, i) => {
      if ('([{'.includes(ch)) depth++;
      if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
      const decimal = ch === ',' && /\d/.test(s[i - 1] || '') && /\d/.test(s[i + 1] || '');
      if ((ch === ',' || ch === ';') && !depth && !decimal) { out.push(cur); cur = ''; } else cur += ch;
    });
    return [...out, cur].map(x => x.trim().replace(/\.$/, '')).filter(Boolean)
      .map(x => { const m = x.match(/(\d+(?:[.,]\d+)?)\s*%/); return { t: x, p: m ? +m[1].replace(',', '.') : null }; });
  }

  function fromOFF(code, p) {
    const n = p.nutriments || {}, cats = p.categories_tags || [];
    const g = k => num(n[k + '_100g']);
    const text = p.ingredients_text_he || p.ingredients_text || '';
    const kj = g('energy');
    const list = (p.ingredients || []).filter(i => i.text || i.id).map(i => {
      const p1 = num(i.percent), e = num(i.percent_estimate);
      return { id: i.id || '', t: i.text || i.id, p: p1 ?? e, est: p1 == null };
    });
    const an = p.ingredients_analysis_tags || [];
    return {
      code, src: 'off',
      name: p.product_name_he || p.product_name || p.product_name_en || '',
      brand: String(p.brands || '').split(',')[0].trim(), img: p.image_front_small_url || p.image_front_url || '',
      qty: p.quantity || '', drink: cats.some(c => DRINK.includes(c)), water: cats.includes('en:waters'), cats,
      serv: num(p.serving_quantity),
      n: {
        kcal: g('energy-kcal') ?? (kj == null ? null : kj / 4.184), sugar: g('sugars'), sat: g('saturated-fat'),
        salt: g('salt') ?? (g('sodium') == null ? null : g('sodium') * 2.5), fiber: g('fiber'), protein: g('proteins'),
        fruit: g('fruits-vegetables-legumes-estimate-from-ingredients') ?? g('fruits-vegetables-nuts-estimate-from-ingredients')
      },
      nova: num(p.nova_group),
      add: [...new Set((p.additives_tags || []).map(a => (a.match(/e(\d{3,4})/i) || [])[1]).filter(Boolean))],
      ing: list.length ? list : splitIngredients(text), ingText: text,
      al: p.allergens_tags || [], tr: p.traces_tags || [],
      vegan: an.includes('en:vegan') ? true : an.includes('en:non-vegan') ? false : null
    };
  }

  // סימון אדום של משרד הבריאות, ל-100 גרם / 100 מ"ל
  function redLabels(p) {
    const L = p.drink ? { sugar: 5, sat: 3, na: 300 } : { sugar: 10, sat: 4, na: 400 }, n = p.n, r = [];
    if (n.sugar != null && n.sugar > L.sugar) r.push('סוכר');
    if (n.salt != null && n.salt * 400 > L.na) r.push('נתרן');
    if (n.sat != null && n.sat > L.sat) r.push('שומן רווי');
    return r;
  }

  const NEED = { kcal: 'קלוריות', sugar: 'סוכר', sat: 'שומן רווי', salt: 'נתרן' };
  function score(p) {
    const n = p.n, miss = Object.keys(NEED).filter(k => n[k] == null).map(k => NEED[k]);
    if (p.water && !(n.sugar > 0) && !p.add.length) return { v: 100, why: [{ t: 'מים, הכי טוב שיש', d: 0 }], miss: [] };
    if (miss.length) return { v: null, why: [], miss };
    const why = [], add = (t, d) => { d = Math.round(d); if (d) why.push({ t, d }); };
    const part = (v, from, to, max) => clamp((v - from) / (to - from), 0, 1) * max;
    const fx = v => +(+v).toFixed(1);
    const u = p.drink ? '100 מ״ל' : '100 גרם';
    if (p.drink) {
      add(`סוכר: ${fx(n.sugar)} גרם ל-${u}`, -part(n.sugar, 0, 11, 65));
      add(`קלוריות: ${Math.round(n.kcal)} ל-${u}`, -part(n.kcal, 10, 80, 10));
      add(`שומן רווי: ${fx(n.sat)} גרם`, -part(n.sat, 0.5, 4, 15));
    } else {
      add(`סוכר: ${fx(n.sugar)} גרם ל-${u}`, -part(n.sugar, 3, 40, 32));
      add(`קלוריות: ${Math.round(n.kcal)} ל-${u}`, -part(n.kcal, 120, 520, 15));
      add(`שומן רווי: ${fx(n.sat)} גרם`, -part(n.sat, 1, 10, 25));
    }
    add(`נתרן: ${Math.round(n.salt * 400)} מ״ג`, -part(n.salt, 0.2, 1.6, 22));
    if (p.nova === 4) add('מזון אולטרה-מעובד', -10);
    add(`תוספי מזון: ${p.add.length}`, -Math.min(10, p.add.length * 2));
    if (p.add.some(a => SWEET.includes(a))) add('ממתיקים מלאכותיים או תחליפי סוכר', -12);
    if (n.fiber != null) add(`סיבים תזונתיים: ${fx(n.fiber)} גרם`, part(n.fiber, 1, 8, 10));
    if (n.protein != null && !p.drink) add(`חלבון: ${fx(n.protein)} גרם`, part(n.protein, 2, 15, 8));
    if (n.fruit != null) add(`פירות, ירקות וקטניות: כ-${Math.round(n.fruit)}%`, part(n.fruit, 40, 90, 8));
    const v = clamp(100 + why.reduce((a, w) => a + w.d, 0), 1, 100);
    why.sort((a, b) => a.d - b.d);
    return { v, why, miss: [] };
  }
  const band = v => v == null ? { k: 'x', t: 'אין מספיק נתונים' } : v >= 75 ? { k: 'a', t: 'בחירה מצוינת' } :
    v >= 55 ? { k: 'b', t: 'בסדר גמור' } : v >= 35 ? { k: 'c', t: 'עדיף במידה' } : { k: 'd', t: 'רק לפעמים' };

  // מה מצאנו מול ההתראות שהמשתמש בחר: yes / trace / unknown / no
  function alertState(p, key) {
    if (key === 'vegan') return p.vegan === false ? 'yes' : p.vegan === true ? 'no' : 'unknown';
    if (p.al.includes(key)) return 'yes';
    if (p.tr.includes(key)) return 'trace';
    return 'unknown'; // היעדר סימון במאגר אינו הוכחה שהמוצר בטוח
  }
  const api = { weighed, num, checksumOk, toCode, splitIngredients, enums, fromOFF, redLabels, score, band, alertState };
  if (typeof module !== 'undefined') module.exports = api; else root.L = api;
})(this);
