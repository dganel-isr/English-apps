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
  const ENAMES = [[/לציטין/, 322], [/חומצת לימון/, 330], [/גואר/, 412], [/קסנטן|קסנטאן/, 415], [/פקטין/, 440], [/קרגינן|קאראגינן/, 407], [/סוכרלוז/, 955], [/אספרט/, 951], [/א[סצ]סולפאם/, 950], [/סטיב|סטביו/, 960], [/מונוסודיום|גלוטמט/, 621], [/בנזואט/, 211], [/סורבט/, 202], [/ניטריט/, 250], [/גליצרידים/, 471], [/סודה לשתי/, 500], [/צבע[^,]*קרמל/, 150], [/קרמין/, 120]];
  const enums = t => [...new Set([...[...String(t || '').matchAll(/(?:^|[^a-z0-9])E[\s-]?(\d{3,4})(?!\d)/gi)].map(m => m[1]), ...ENAMES.filter(([r]) => r.test(String(t || ''))).map(x => String(x[1]))])];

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
      nova: num(p.nova_group), abv: g('alcohol'),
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
  const SUGARS = /סוכר(?!לוז)|סירופ|דבש|סילאן|גלוקוז|פרוקטוז|דקסטרוז|מלטוז|מולסה|(^|[^a-z])(sugar|syrup|honey|glucose|fructose|dextrose|molasses|sucre)/i;
  const FACTORY = /מתחלב|חומרי? טעם|מחזק טעם|עמילן (מעובד|מותמר)|מלטודקסטרין|סירופ (גלוקוז|תירס|פרוקטוז)|שומן צמחי (מוקשה|מוקצף)|מוקשה|חלבון[^,]*(מבודד|תרכיז)|ממתיק|צבעי? מאכל|emulsifier|flavouring|modified-starch|maltodextrin|glucose-(fructose-)?syrup|invert-sugar|hydrogenated|protein-isolate|sweetener|(^|:)colour/i;
  // משקה אלכוהולי: לפי מה שסומן בטופס, לפי המאגר, ואם אין אז לפי השם. מחזיר {abv} או null
  const ALC = /^(בירה|בירות|יין|יינות|וודקה|ויסקי|וויסקי|ליקר|ערק|קוניאק|ברנדי|שמפניה|קאווה|פרוסקו|טקילה|רום|למברוסקו|סאקה|גולדסטאר|הייניקן|קרלסברג|טובורג|באדוויזר|ויינשטפן|קברנה|מרלו|שרדונה|שיראז|סוביניון|גוורצטרמינר|beer|lager|wine|vodka|whisky|whiskey|liqueur|brandy|cognac|champagne|prosecco|tequila|gin|goldstar|heineken|carlsberg|merlot|chardonnay|cabernet)$/i;
  const NOALC = /(ללא|בלי|נטול[הת]?|לא|0%|0\.0%?) ?אלכוהול|non.?alcohol|alcohol.?free|0[.,]0|מאלט|בירה שחורה|שמרי|חומץ|vinegar|לבישול|רוטב|סוכרי|נקניק|כוס|גביע|פותחן|בצק|לחם|root beer|ginger beer/i;
  // אחוז רגיל לפי הסוג, כשהוא לא ידוע
  const USUAL = [[/ליקר|liqueur/i, 20], [/וודקה|ויסקי|ערק|קוניאק|ברנדי|טקילה|(^|\s)רום(\s|$)|vodka|whisk|brandy|cognac|tequila/i, 40], [/בירה|גולדסטאר|הייניקן|קרלסברג|טובורג|באדוויזר|beer|lager|goldstar|heineken|carlsberg/i, 5], [/יין|קברנה|מרלו|שרדונה|סוביניון|wine|merlot|chardonnay|cabernet/i, 12.5]];
  function alcohol(p) {
    if (p.alco === false) return null;
    const c = p.cats || [], nm = String(p.name || ''), flav = /(בטעם|שוקולד)/.test(nm) && !/(^|\s)ליקר(\s|$)/.test(nm), off = flav || c.some(x => /non-alcoholic|alcohol-free/.test(x)) || p.abv != null && p.abv < 1.2 && p.alco !== true || NOALC.test(nm);
    if (p.alco !== true && (off || !(p.abv >= 1.2 || c.some(x => /^en:(alcoholic-beverages|beers|wines|liqueurs|hard-liquors|spirits)$/.test(x)) || nm.split(/[^א-תa-zA-Z]+/).filter(Boolean).slice(0, 3).some(w => ALC.test(w))))) return null;
    const u = p.abv == null && USUAL.find(x => x[0].test(nm));
    return { abv: p.abv ?? (u ? u[1] : null), est: !!u };
  }

  const ingKey = i => `${i.id || ''} ${i.t || ''}`;
  // רמת עיבוד 1-4 (NOVA): מהמאגר, ואם אין אז אומדן לפי הרכיבים
  function processing(p) {
    if (p.nova) return { v: p.nova, est: !!p.novaEst };
    if (!p.ing.length) return { v: null };
    const f = p.ing.filter(i => FACTORY.test(ingKey(i)));
    // חטיפים תפוחים, ממתקים ומשקאות קלים הם מוצרים תעשייתיים גם כשרשימת הרכיבים קצרה
    if ((p.cats || []).some(c => /puffed|extruded|peanut-snack|candies|sodas|energy-drinks/.test(c))) return { v: 4, est: true };
    if (f.length || p.add.some(a => +a >= 420 && +a < 500 || +a >= 620 && +a < 640 || +a >= 950 && +a < 970 || +a < 200)) return { v: 4, est: true, signs: f.map(i => i.t) };
    if (p.ing.length === 1 && !p.add.length) return { v: 1, est: true };
    return { v: 3, est: true };
  }
  // דרגת החשש שלנו לתוספים: 0 ללא, 1 נמוך, 2 בינוני, 3 גבוה. null = לא סווג
  const RISK = { 0: '100 101 160 162 163 170 270 290 296 300 301 302 306 307 308 309 322 325 326 327 330 331 332 333 334 335 336 406 410 412 414 415 422 440 460 500 501 503 504 508 509 551', 1: '120 133 141 150 200 202 211 212 234 260 261 262 263 392 401 407 420 421 464 471 472 476 481 482 621 627 631 635 953 960 965 966 967 968 1400 1404 1412 1414 1420 1422 1442 1450', 2: '102 104 110 122 124 129 131 132 151 155 213 220 221 222 223 224 226 227 228 319 320 321 338 339 340 341 433 450 451 452 466 950 951 952 954 955', 3: '171 249 250 251 252' };
  const riskOf = e => { for (const k in RISK) if (RISK[k].split(' ').includes(String(e))) return +k; return null; };

  // הציון: מתחילים מ-100. כל שורה: מה, כמה נקודות, ולמה
  function score(p) {
    const al = alcohol(p), n = { ...p.n };
    // על משקה אלכוהולי החוק לא מחייב לכתוב סוכר, שומן ונתרן. בלי קלוריות: אומדן לפי האלכוהול (7 קלוריות לגרם)
    const hid = al ? ['sugar', 'sat', 'salt'].filter(k => n[k] == null) : [];
    if (al) { hid.forEach(k => { n[k] = 0; }); if (n.kcal == null && al.abv != null) n.kcal = al.abv * 5.5; }
    const miss = Object.keys(NEED).filter(k => n[k] == null).map(k => NEED[k]);
    if (p.water && !(n.sugar > 0) && !p.add.length) return { v: 100, raw: 100, why: [{ k: 'water', t: 'מים', d: 0, x: 'מים הם המשקה הטוב ביותר שיש.' }], miss: [], lack: [] };
    if (miss.length) return { v: null, why: [], miss, lack: [] };
    const why = [], lack = [], add = (k, t, d, x) => { d = Math.round(d); if (d) why.push({ k, t, d, x }); };
    const part = (v, from, to, max) => clamp((v - from) / (to - from), 0, 1) * max;
    const fx = v => +(+v).toFixed(1), u = p.drink ? '100 מ״ל' : '100 גרם', L = p.drink ? { sugar: 5, sat: 3, na: 300 } : { sugar: 10, sat: 4, na: 400 };
    const na = n.salt * 400, red = redLabels(p), pr = processing(p);
    if (al) add('alc', al.abv == null ? 'משקה אלכוהולי' : `אלכוהול: ${al.est ? 'בערך ' : ''}${fx(al.abv)}%`, -(al.abv == null ? 63 : 58 + part(al.abv, 0, 40, 35)), 'ארגון הבריאות העולמי קובע שאין כמות אלכוהול שבטוחה לגמרי לבריאות. לכן כל משקה אלכוהולי מתחיל בהורדה גדולה, וככל שהוא חזק יותר יורד יותר.');
    if (hid.includes('sugar')) lack.push('כמות הסוכר');
    const over = (v, l, unit) => v > l ? ` זה מעל הסף לסימון אדום (${l} ${unit}).` : '';
    add('sugar', `סוכר: ${fx(n.sugar)} גרם`, -(p.drink ? part(n.sugar, 0, 11, 65) : part(n.sugar, 3, 30, 35)), `ב-${u} יש כ-${+(n.sugar / 4).toFixed(1)} כפיות סוכר.${over(n.sugar, L.sugar, 'גרם')} הנתון כולל גם סוכר טבעי, כמו בחלב ובפירות.`);
    add('salt', `נתרן: ${Math.round(na)} מ״ג`, -part(na, 100, 700, 25), `נתרן הוא המלח שבמוצר. ב-${u} יש כ-${Math.round(na / 20)}% מהכמות היומית המומלצת למבוגר.${over(na, L.na, 'מ״ג')}`);
    add('sat', `שומן רווי: ${fx(n.sat)} גרם`, -(p.drink ? part(n.sat, 0.5, 4, 15) : part(n.sat, 1, 10, 25)), `הרבה שומן רווי קשור לעלייה בכולסטרול ה״רע״.${over(n.sat, L.sat, 'גרם')}`);
    add('kcal', `קלוריות: ${Math.round(n.kcal)}`, -(p.drink ? part(n.kcal, 10, 80, 10) : part(n.kcal, 120, 520, 15) * (pr.v === 1 ? .5 : 1)), `כמות האנרגיה ב-${u}. מוצר עתיר קלוריות קל לאכול ממנו יותר מדי.${pr.v === 1 && !p.drink ? ' הורדנו רק חצי, כי זה מזון לא מעובד.' : ''}`);
    if (pr.v === 4) add('nova', 'מוצר מעובד מאוד', -15, 'יוצר בתעשייה עם רכיבים שאין במטבח ביתי. במחקרים, תזונה עם הרבה מוצרים כאלה קשורה לבריאות פחות טובה.');
    else if (pr.v === 3) add('nova', 'מוצר מעובד', -5, 'מזון שהוסיפו לו מלח, סוכר או שמן, כמו לחם, גבינה או שימורים.');
    else if (pr.v == null) lack.push('רמת העיבוד');
    const r = p.add.map(riskOf), bad = r.reduce((a, x) => a + [0, 2, 5, 8][x ?? 0], 0);
    if (bad) add('add', `תוספי מזון: ${p.add.length}`, -Math.min(15, bad), 'לפי דרגת החשש של כל תוסף: נמוך 2 נקודות, בינוני 5, גבוה 8. תוסף ללא חשש לא מוריד.');
    if (p.sweet || p.add.some(a => +a >= 950 && +a < 970)) add('sweet', 'תחליפי סוכר', -12, 'ארגון הבריאות העולמי ממליץ לא להסתמך על ממתיקים ללא סוכר כדי לשלוט במשקל.');
    const at = p.ing.length ? p.ing.findIndex(i => SUGARS.test(ingKey(i))) : p.so ?? -1;
    if (at >= 0 && at < 3) add('order', `סוכר הוא הרכיב ה${['ראשון', 'שני', 'שלישי'][at]} ברשימה`, -[8, 4, 2][at], at ? 'הרכיבים נכתבים מהכמות הגדולה לקטנה, אז יש ממנו הרבה.' : 'יש במוצר יותר סוכר מכל רכיב אחר.');
    if (!p.ing.length) lack.push('רשימת הרכיבים והתוספים');
    let room = red.length ? 6 : 26;
    const plus = (k, t, d, x) => { d = Math.min(room, Math.round(d)); room -= Math.max(0, d); add(k, t, d, x); };
    const cap = red.length ? ' כשיש סימון אדום, כל הבונוסים יחד מוגבלים ל-6 נקודות.' : '';
    if (n.fiber != null) plus('fiber', `סיבים תזונתיים: ${fx(n.fiber)} גרם`, part(n.fiber, 1, 8, 10), 'סיבים משביעים ועוזרים לעיכול.' + cap);
    if (n.protein != null && !p.drink) plus('protein', `חלבון: ${fx(n.protein)} גרם`, part(n.protein, 2, 15, 8), 'חלבון משביע ונחוץ לשרירים.' + cap);
    if (n.fruit != null) plus('fruit', `פירות, ירקות וקטניות: כ-${Math.round(n.fruit)}%`, part(n.fruit, 40, 90, 8), 'חלק גדול מהמוצר הוא מהצומח.' + cap);
    const raw = 100 + why.reduce((a, w) => a + w.d, 0);
    if (pr.v == null && raw > 90) add('cap', 'רמת העיבוד לא ידועה', 90 - raw, 'כשאין רשימת רכיבים, הציון לא עובר 90.');
    const v = clamp(100 + why.reduce((a, w) => a + w.d, 0), 1, 100);
    why.sort((a, b) => a.d - b.d);
    return { v, raw, why, miss: [], lack };
  }
  const band = v => v == null ? { k: 'x', t: 'אין מספיק נתונים' } : v >= 75 ? { k: 'a', t: 'מצוין' } :
    v >= 55 ? { k: 'b', t: 'טוב' } : v >= 35 ? { k: 'c', t: 'חלש' } : { k: 'd', t: 'רק לפעמים' };

  // מה מצאנו מול ההתראות שהמשתמש בחר: yes / trace / unknown / no
  function alertState(p, key) {
    if (key === 'vegan') return p.vegan === false ? 'yes' : p.vegan === true ? 'no' : 'unknown';
    if (p.al.includes(key)) return 'yes';
    if (p.tr.includes(key)) return 'trace';
    return 'unknown'; // היעדר סימון במאגר אינו הוכחה שהמוצר בטוח
  }
  const api = { alcohol, processing, riskOf, ingKey, SUGARS, weighed, num, checksumOk, toCode, splitIngredients, enums, fromOFF, redLabels, score, band, alertState };
  if (typeof module !== 'undefined') module.exports = api; else root.L = api;
})(this);
