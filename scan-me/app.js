{
const $ = s => document.querySelector(s), main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const VERSION = 20;
const API = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_he,product_name_en,brands,image_front_small_url,quantity,serving_quantity,categories_tags,nutriments,nova_group,additives_tags,ingredients,ingredients_text,ingredients_text_he,ingredients_analysis_tags,allergens_tags,traces_tags';

// ---- שמירה בטלפון בלבד ----
let S = { items: {}, hist: [], fav: [], alerts: [], pics: {}, mine: null, draft: {} };
try { S = { ...S, ...JSON.parse(localStorage.getItem('scanme') || '{}') }; } catch {}
// mine: מוצרים שמולאו או נבחרו ביד. נשמרים תמיד, גם אחרי ניקוי ההיסטוריה
S.mine ||= Object.values(S.items).filter(p => p.src === 'me' || p.src === 'moh' && p.code.length !== 10).map(p => p.code);
const keep = c => S.mine.includes(c) || S.fav.includes(c);
function forget(c) { delete S.items[c]; delete S.pics[c]; }
function save() {
  for (;;) try { localStorage.setItem('scanme', JSON.stringify(S)); return true; } catch {
    // הזיכרון מלא: מוותרים קודם על סריקות ישנות, ואף פעם לא על מה שהוסף ביד
    const old = [...S.hist].reverse().find(c => !keep(c)); if (!old || S.hist[0] === old) return false;
    S.hist = S.hist.filter(c => c !== old); forget(old);
  }
}
function remember(p, mine) {
  p.at = Date.now();
  S.items[p.code] = p;
  if (mine && !S.mine.includes(p.code)) S.mine = [p.code, ...S.mine];
  S.hist = [p.code, ...S.hist.filter(c => c !== p.code)].slice(0, 300);
  for (const c in S.items) if (!S.hist.includes(c) && !keep(c)) forget(c);
  const ok = save();
  if (mine) { navigator.storage?.persist?.().catch(() => {}); toast(ok ? 'נשמר. בפעם הבאה המוצר ייפתח מיד.' : 'אין מקום בטלפון, המוצר לא נשמר.'); }
  return ok;
}
let tt; const toast = m => { $('#toast').textContent = m; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 3500); };

// ---- רשת ----
async function getJSON(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (r.status === 404) return { status: 0 };
    if (!r.ok) throw Error(r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function load(code) {
  const j = await getJSON(`${API}/api/v2/product/${code}.json?fields=${FIELDS}`);
  return j.product && j.status !== 0 ? L.fromOFF(code, j.product) : null;
}
const WIDE = /^en:(snacks|beverages|desserts)$/;
const plain = q => !/מסטיק|תוסף|אבקת חלבון|תינוק|formula|gum/i.test(q.name);
// מוצרי מדף עם תמונת אריזה וציון. שמות בעברית קודם
async function onShelf(cats) {
  const D = await shelfDB(), dry = cats.some(c => /snacks|biscuits|chocolates|cereals/.test(c));
  return (D.good ||= D.all.filter(q => q.img && plain(q) && !L.alcohol(q)).map(q => ({ q, ...L.score(q) })).filter(x => x.v != null)).filter(x => x.q.cats.some(c => cats.includes(c)) && (!dry || x.q.n.kcal >= 250));
}
async function alternatives(p, sc) {
  const c = CATS.find(c => c[2].test(p.moh || p.name)), own = [...new Set([...p.cats, ...(c ? [c[3]] : [])])], tight = own.filter(x => !WIDE.test(x));
  const pick = async cs => (await onShelf(cs)).filter(x => x.v >= sc + 5 && x.q.code !== p.code && x.q.drink === p.drink && !S.alerts.some(a => ['yes', 'trace'].includes(L.alertState(x.q, a))));
  let r = tight.length ? await pick(tight) : []; if (r.length < 3 && own.length > tight.length) {
    // בקטגוריה רחבה כמו חטיפים: בלי לערבב עוגות וממתקים עם חטיפים מלוחים
    const kin = q => q.cats.every(c => WIDE.test(c) || own.includes(c) || /puffed|crisps/.test(c)) && (/עוג|cake|cookie/i.test(p.name) || !/עוג|חלוה|cake|cookie/i.test(q.name));
    r = [...r, ...(await pick(own)).filter(x => kin(x.q) && !r.some(y => y.q.code === x.q.code))];
  }
  return r.sort((a, b) => b.q.he - a.q.he || b.raw - a.raw).slice(0, 8);
}

// ---- תצוגה ----
const title = p => p.name || 'מוצר בלי שם';
// תמונה שצולמה בטלפון קודמת לתמונה מהמאגר
const img = p => S.pics[p.code] || p.img || p.like?.src || p.wiki?.src || '';
let shelfP; const shelfDB = () => shelfP ||= fetch('shelf.txt').then(r => { if (!r.ok) throw Error(r.status); return r.text(); }).then(Shelf.parse).then(async D => { try { const r = await fetch('ingr.txt'); if (r.ok) Shelf.addIng(D, await r.text()); } catch {} return D; }).catch(e => { shelfP = null; throw e; });
// מוצר מדף עם רשימת הרכיבים שלו, אם יש
const withIng = q => ({ ...q, ing: q.ingText ? L.splitIngredients(q.ingText) : [] });
const loads = src => new Promise((ok, no) => { const m = new Image(); m.onload = ok; m.onerror = no; m.src = src; });
// אין תמונה: מחפשים ערך מתאים בוויקיפדיה לפי מילים מהשם. רק ערכים שמתארים אוכל, ורק בקשה אחת למוצר
const FOODISH = /חטיף|משקה|מזון|מאכל|חלב|גבינ|יוגורט|בשר|נקניק|דג|פרי|ירק|ממתק|שוקולד|לחם|מאפה|עוגי|עוגה|קינוח|גלידה|רוטב|ממרח|תבלין|קטני|אגוז|פסטה|אטריות|דגנים|מרק|סלט|מיץ|קפה|תה|שמן|צמח|זרע/, NOTFOOD = /חברה|חברת|תאגיד|רשת|מפעל|מתקן|כלי |מבנה|פירושונים|יישוב|עיר|סרט|סדרת|להקה|זמר|שחקן|אדם|תרכוב|מחלה/, DULL = /^(חטיף|משקה|מוצר|דגני|בטעם|קל|ללא|לא|עם|טבעי|מוכן|שומן|מלח|סוכר|אורגני|פרוס|אריזה|מארז|יחידות)$/;
function wikiWords(name) {
  const w = String(name).replace(/["'׳״]/g, '').replace(/\d[\d.,%*/x-]*\s*(גרם|גר|ג|מל|ליטר|קג)?(?![א-ת])/g, ' ').split(/[^א-תa-zA-Z]+/).filter(x => x.length > 1), o = [];
  for (const k of [3, 2, 1]) for (let i = 0; i + k <= w.length && i < 5; i++) { const t = w.slice(i, i + k).join(' '); if (!(k === 1 && DULL.test(t)) && !o.includes(t)) o.push(t); }
  return o;
}
async function wikiPic(name) {
  const c = wikiWords(name); if (!c.length) return null;
  const q = (await getJSON('https://he.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1&prop=pageimages%7Cdescription&piprop=thumbnail&pilimit=50&pithumbsize=330&titles=' + encodeURIComponent(c.join('|')))).query || {};
  const to = Object.fromEntries((q.redirects || []).map(x => [x.from, x.to])), pg = Object.fromEntries((q.pages || []).map(x => [x.title, x]));
  const ok = c.map(t => pg[to[t] || t]).filter(x => x?.thumbnail && FOODISH.test(x.description || '') && !NOTFOOD.test(x.description));
  const b = ok.find(x => !/צמח/.test(x.description)) || ok[0];
  return b ? { src: b.thumbnail.source, t: b.title } : null;
}
// קודם האריזה עצמה לפי הברקוד, אחר כך אריזה של מוצר דומה, ולבסוף תמונה כללית
async function findPic(p) {
  if (img(p) || !p.name || p.picFor === p.name) return;
  const job = (async () => {
    const D = await shelfDB().catch(() => null), me = D?.by.get(p.code), q = D && Shelf.like(D, p.name);
    p.like = p.wiki = null; let miss = !D;
    if (me?.img) p.img = me.img;
    else if (q && await loads(q.img).then(() => 1, () => { miss = true; })) p.like = { src: q.img, t: q.name, c: q.code };
    else { const w = await wikiPic(p.name); if (w) await loads(w.src); p.wiki = w; }
    if (!miss) p.picFor = p.name;
    if (S.items[p.code] === p) save();
  })().catch(() => {});
  await Promise.race([job, new Promise(k => setTimeout(k, 3500))]);
}
const google = (q, pics) => 'https://www.google.com/search?' + (pics ? 'udm=2&' : '') + 'q=' + encodeURIComponent(q);
const pic = p => img(p) ? `<img src="${esc(img(p))}" alt="" loading="lazy">` : '<i class="ph"></i>';
const chip = v => `<span class="sc ${L.band(v).k}">${v ?? '?'}</span>`;
const item = (p, note) => `<li><a class="item" href="#p/${esc(p.code)}">${img(p) ? pic(p) : ''}<span><b>${esc(title(p))}</b><small>${esc([p.brand, note].filter(Boolean).join(' · '))}</small></span>${chip(L.score(p).v)}</a></li>`;
const known = a => a.map(c => S.items[c]).filter(Boolean);
const go = $s => { const e = $($s); if (e) e.onclick = () => openCam(); };
function home() {
  const h = known(S.hist).slice(0, 8), my = run;
  main.innerHTML = `${h.length ? '' : `<section class="hello"><div><h1>סורקים מוצר, מקבלים ציון</h1><p>ציון מ-1 עד 100, עם הסבר פשוט</p><button class="main" id="go">סריקת מוצר</button></div><img src="green-192.png" alt=""></section>`}
  <section><h2>הכי טובים לפי קטגוריה</h2>${chips()}</section>
  <section id="less"><div class="hd"><h2>פחות מעובדים</h2><a href="#k/snack">הכול</a></div><div class="tiles">${'<i class="tile wait"></i>'.repeat(3)}</div></section>
  <section><div class="hd"><h2>ממצאים</h2><a href="#findings">הכול</a></div><div class="tiles">${[['cereal', 'הסוכר בדגני הבוקר', 'מי מוביל, ומה עובר את הסף האדום', 'cereal'], ['bread', 'המלח שבלחם', 'באילו לחמים יש הכי הרבה נתרן', 'bread'], ['yogurt', 'יוגורט או קינוח?', 'אלה עם הכי הרבה סוכר', 'yogurt'], ['words', 'מה זה אומר על האריזה?', '״טבעי״, ״ללא תוספת סוכר״ ועוד', 'snack']].map(([k, t, d, p], x) => `<a class="find f${x}" href="#findings/${k}">${pi(p)}<b>${t}</b><span>${d}</span></a>`).join('')}</div></section>
  ${h.length ? `<section><div class="hd"><h2>סריקות אחרונות</h2><a href="#me">הכול</a></div>${row(h.map(q => ({ q, v: L.score(q).v })))}</section>` : `<section><h2>רוצים לנסות בלי לסרוק?</h2><div class="row"><a class="btn" href="#p/3017620422003">נוטלה</a><a class="btn" href="#p/5449000000996">קוקה קולה</a></div></section>`}`;
  go('#go');
  const put = a => { if (my === run && $('#less') && a.length) $('#less .tiles').outerHTML = row(a); };
  fromIsrael('en:snacks').then(r => r.filter(x => { const v = L.processing(x.q).v; return v && v < 4; }).slice(0, 10).map(x => ({ ...x, note: addNote(x.q) }))).catch(() => [])
    .then(async a => put(a.length ? a : (await scored(/^(שקדים|אגוזי|בוטנים|פיסטוק|פופקורן)/)).filter(x => x.q.nova === 1 || /^פופקורן/.test(x.q.name)).sort((x, y) => y.raw - x.raw).slice(0, 8).map(x => ({ ...x, note: 'משרד הבריאות' })))).catch(() => { if (my === run && $('#less')) $('#less').hidden = true; });
}
function searchPage() {
  main.innerHTML = `<section><h1>חיפוש</h1><input id="q" autocomplete="off" placeholder="למשל: במבה 25 גרם" aria-label="שם המוצר"><ul class="list" id="res"></ul></section>
  <section><h2>יש מספר מתחת לברקוד?</h2><form class="row" id="man"><input id="code" inputmode="numeric" autocomplete="off" placeholder="מקלידים אותו כאן" aria-label="מספר ברקוד"><button>בדיקה</button></form></section>
  <section><h2>לא מוצאים?</h2><div class="acts"><button id="goPic">צילום המוצר</button><a class="btn" id="nobar" href="#m/98${String(Date.now()).slice(-8)}">צילום התווית</a></div></section>`;
  $('#q').focus({ preventScroll: true });
  $('#q').oninput = () => search('', $('#q').value);
  $('#goPic').onclick = () => openCam('pic');
  $('#man').onsubmit = e => { e.preventDefault(); const t = $('#code').value.replace(/\D/g, ''), c = codeOf(t) || (t.length === 6 ? L.toCode('7290000' + t) : null); c ? location.hash = 'p/' + c : toast('המספר לא תקין. בדקו שהקלדתם את כל הספרות.'); };
}

// מוצר בלי ברקוד מקבל מספר פנימי בן 10 ספרות: 99 לפי שם במאגר, 98 לתווית שצולמה
const inner = c => c.length === 10;
const foodCode = n => { let h = 7; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) % 99999989; return '99' + String(h).padStart(8, '0'); };
const gramsIn = t => { const m = String(t).match(/(?:^|[^\d*xX.])(\d{2,3})\s*(?:גרם|גר|ג|מ["״]?ל)(?![א-ת])/); return m && +m[1] >= 10 && +m[1] <= 100 ? +m[1] : null; };
let run = 0;
const open_ = c => { const h = '#p/' + c; location.hash === h ? route() : location.hash = h; };
const own = c => { const o = OWN[c]; return o ? { code: c, src: 'pack', name: o.name, brand: o.brand, img: '', qty: o.qty, cats: [], drink: !!o.drink, water: false, serv: null, alco: o.alco, abv: o.abv, n: { kcal: o.kcal }, nova: null, add: L.enums(o.ing), ing: L.splitIngredients(o.ing), ingText: o.ing, al: o.al, tr: [], vegan: null } : null; };
const fromShelf = c => shelfDB().then(D => { const q = D.by.get(c); return q && L.score(q).v != null ? withIng(q) : null; }).catch(() => null);
async function product(code) {
  const my = ++run;
  let p = S.items[code];
  if (!p || p.src === 'off' || p.src === 'shelf') {
    if (!p) main.innerHTML = '<section><h1>בודק…</h1><p>מחפש את המוצר במאגר</p></section>';
    try { p = own(code) || (inner(code) ? await foods().then(l => { const f = l.find(f => foodCode(f[0]) === code); return f && { ...fromFood(f, code), moh: f[0] }; }) : await load(code)) || p || await fromShelf(code); }
    catch { p ||= await fromShelf(code); if (!p) { await nameOf(code); if (my === run) fail(code); return; } toast('אין חיבור, מוצג המידע השמור'); }
  }
  const nm = p && (p.src === 'me' || p.src === 'pack' || inner(code) || /[א-ת]/.test(p.name)) ? '' : await nameOf(code);
  if (my !== run) return;
  if (!p && nm) {
    // שם זהה בדיוק למזון במאגר משרד הבריאות: אין צורך לשאול
    const f = (await foods().catch(() => [])).find(x => norm(x[0]) === norm(nm));
    if (my !== run) return;
    if (f) p = { ...fromFood(f, code), name: nm, moh: f[0] };
    else { const g = Shelf.guess(await foods().catch(() => []), nm); if (my !== run) return; if (g) p = { ...fromFood(g, code), name: nm, moh: g[0], auto: true }; }
  }
  if (p && nm) p.name = nm;
  // במאגר חסרים חלק מהערכים: משלימים רק את החסר, לפי מזון מאותו סוג
  if (p && p.src !== 'me' && p.src !== 'pack' && !p.fill && L.score(p).v == null) {
    const g = Shelf.guess(await foods().catch(() => []), p.name || nm); if (my !== run) return;
    if (g) { const q = fromFood(g, code), miss = L.score(p).miss; p.n = { ...q.n, ...Object.fromEntries(Object.entries(p.n).filter(x => x[1] != null)) }; if (L.score(p).v != null) p.fill = { t: g[0], miss }; }
  }
  // אין רשימת רכיבים: מביאים רשימה של מוצר דומה, ומסמנים שהיא לא שלו
  if (p && !p.ing.length && !p.near && p.name && !L.alcohol(p)) { const D = await shelfDB().catch(() => null), q = D && Shelf.like(D, p.name, x => x.ingText && x.code !== code); if (my !== run) return; if (q) p.near = { c: q.code, t: title(q), x: q.ingText }; }
  if (!p) return missing(code);
  if (L.alcohol(p)) p.drink = true;
  const was = S.items[code];
  if (was && was !== p && was.picFor === p.name) { p.like = was.like; p.wiki = was.wiki; p.picFor = was.picFor; if (!p.img) p.img = was.img; }
  if (!S.pics[code] && !p.img && p.picFor !== p.name) {
    main.innerHTML = `<section><h1>${esc(title(p))}</h1><p>בודק איך המוצר נראה…</p></section>`;
    p.like = p.wiki = null;
    await findPic(p); if (my !== run) return;
  }
  remember(p); show(p, my);
}
// שמות מוצרים בישראל לפי ברקוד, מקובצי שקיפות המחירים
let namesP; const names = {};
async function nameOf(code) {
  if (names[code]) return names[code];
  try {
    const t = await (namesP ||= fetch('names.txt').then(r => { if (!r.ok) throw Error(r.status); return r.text(); })), i = ('\n' + t).indexOf('\n' + code + '\t');
    if (i >= 0) names[code] = t.slice(i + code.length + 1).split('\n')[0];
  } catch { namesP = null; }
  return names[code] || '';
}
function fail(code) { missing(code, 1); }
// מוצר שאין עליו ציון: שלוש דרכים להגיע לציון בכל זאת
function missing(code, offline) {
  if (S.draft[code] && !S.items[code]) return location.replace('#e/' + code);
  const p = S.items[code], name = p?.name || names[code] || '';
  const PHOTO = `<section class="soft"><h2>מצלמים את התווית</h2><p>מצלמים ישר ומקרוב את הטבלה ״סימון תזונתי״, והמספרים יתמלאו לבד.</p><label class="btn main wide">צילום התווית<input id="lab" type="file" accept="image/*" capture="environment"></label><p id="labMsg" role="status"></p></section>`;
  const FIND = `<section><h2>${name ? 'זה אחד מאלה?' : 'מחפשים לפי שם'}</h2>${name ? '<p>בוחרים את המוצר הזהה או הדומה ביותר.</p>' : ''}<input id="q" autocomplete="off" placeholder="למשל: במבה, קוטג׳ 5%" aria-label="שם המוצר"><ul class="list" id="res"></ul><p style="margin-top:14px"><a class="btn wide" id="fuder" href="https://www.fuder.co.il/foods/" target="_blank" rel="noopener noreferrer">חיפוש הערכים באתר Fuder</a></p><small>נפתח באתר שלהם. את המספרים מעתיקים ב״מילוי מהתווית״.</small></section>`;
  main.innerHTML = `<section><h1>${esc(name) || (offline ? 'אין חיבור למאגר' : 'מוצר חדש בשבילי')}</h1><p>${offline ? 'אין כרגע חיבור למאגר הרכיבים. אפשר לנסות שוב, או לקבל ציון גם בלעדיו:' : name ? 'זיהיתי את המוצר, אבל הערכים התזונתיים שלו לא במאגר. אפשר לקבל ציון באחת מהדרכים האלה:' : 'עדיין אפשר לקבל ציון, באחת מהדרכים האלה:'}</p>${offline ? '<button id="again">ניסיון נוסף</button>' : ''}${inner(code) ? '' : `<p><a class="btn wide" href="${google([name, code].filter(Boolean).join(' '))}" target="_blank" rel="noopener noreferrer">בדיקת המוצר בגוגל</a></p><small>בגוגל מצלמים את המסך, חוזרים לכאן ובוחרים את הצילום. האפליקציה תקרא ממנו מה המוצר.</small><label class="btn wide" style="margin-top:10px">זיהוי מצילום מסך<input id="gshot" type="file" accept="image/*"></label><p id="gMsg" role="status"></p>`}</section>
  ${name ? FIND : PHOTO}${name ? PHOTO : FIND}
  <section><h2>או ממלאים ביד</h2><div class="acts"><a class="btn" href="#e/${esc(code)}">מילוי מהתווית</a><button id="re">סריקה אחרת</button></div>${inner(code) ? '' : `<p class="mut" style="margin-top:12px">ברקוד ${esc(code)}</p>`}</section>`;
  $('#re').onclick = () => openCam();
  if (offline) $('#again').onclick = () => product(code);
  $('#q').oninput = () => search(code, $('#q').value);
  if ($('#gshot')) $('#gshot').onchange = async e => {
    const f = e.target.files[0], my = run; e.target.value = ''; if (!f) return;
    const say = t => { if (my === run) $('#gMsg').textContent = t; };
    try { say('קורא את הצילום… בפעם הראשונה זה לוקח קצת זמן'); const t = await readShot(f); if (my !== run) return; if (!t) return say('לא הבנתי מהצילום מה המוצר. כתבו את השם למטה.'); say(`נראה שזה: ${t}. בוחרים למטה את המתאים.`); $('#q').value = t; await search(code, t); $('#q').scrollIntoView({ block: 'center' }); }
    catch { say('הקריאה נכשלה. בדקו את האינטרנט ונסו שוב.'); }
  };
  if (name) { const q = name.replace(/\d+([.,*/x]\d+)*\s*(גר(ם|')?|ג|ג'|מ"?ל|מל|מיל|ליטר|ל|קג|ק"ג|יח(')?|g|ml)(?![א-תa-z])/gi, ' ').replace(/\s+/g, ' ').trim(); $('#q').value = q; search(code, q); }
  $('#lab').onchange = async e => {
    const f = e.target.files[0], my = run; e.target.value = ''; if (!f) return;
    const say = t => { if ($('#labMsg')) $('#labMsg').textContent = t; };
    try {
      const v = await readLabel(f, say); if (my !== run) return;
      if (Object.keys(v).filter(k => k !== 'bad').length < (v.abv ? 1 : 2)) return say('לא הצלחתי לקרוא את הטבלה. צלמו שוב, ישר, מקרוב ובלי צל או ברק.');
      scanned = { code, v }; location.hash = 'e/' + code;
    } catch { if (my === run) say('הקריאה נכשלה. בדקו את האינטרנט ונסו שוב, או מלאו ביד.'); }
  };
}
let scanned = null;

// ---- מאגר התזונה של משרד הבריאות ----
let foodsP; const foods = () => foodsP ||= getJSON('foods.json').catch(e => { foodsP = null; throw e; });
const { norm, stem } = Shelf;
// סוגים שהם כמעט תמיד אולטרה-מעובדים; המאגר עצמו לא מציין רמת עיבוד
const ULTRA = /^(חטיף|משקה קל|משקה אנרגיה|ממתק|סוכרי|נקניק|גלידה|מעדן|עוגיות|ופל|קרמבו|דגני בוקר)/;
// מזון שלם לפי שמו: לא מעובד
const WHOLE = /^(שקד|אגוז|בוטנים|קשיו|פיסטוק|פקאן|צנובר|תפוח|אגס|בננה|תפוז|קלמנטינ|ענבים|תות|אבטיח|מלון|אפרסק|נקטרינה|שזיף|מנגו|אבוקדו|לימון|מלפפון|עגבני|גזר|פלפל|חסה|כרוב|ברוקולי|בצל|שום|קישוא|חציל|תרד|בטטה|עדש|שעועית|חומוס, גרגרים|ביצה|ביצת|חלב \d)/, MADE = /מטוגן|מסוכר|ממותק|מצופה|משומר|שימור|מוחמץ|כבוש|רסק|מיץ|ממרח|חמאת|שמן צמחי|שמן,|קטשופ|רוטב|סלט|ריבה|מועשר|בטעם|סוכר|הפתעה|שוקו/;
const DIET = /דיאט|זירו|ZERO|DIET/i;
const fromFood = (f, code) => ({ code, src: 'moh', name: f[0], brand: '', img: '', qty: '', cats: [], water: /^מים( מינרל| מסוננים| ללא פירוט|,|$)/.test(f[0]), drink: /^(משקה|מיץ|מים|נקטר|תה|קפה|בירה|יין|סודה)(?=[ ,]|$)/.test(f[0]), serv: null,
  n: { kcal: f[1], sugar: f[2], sat: f[3], salt: f[4] == null ? null : f[4] / 400, fiber: f[5], protein: f[6], fruit: null }, sweet: DIET.test(f[0]) && /^(משקה|נקטר|מיץ|תה|סודה)/.test(f[0]), nova: ULTRA.test(f[0]) || DIET.test(f[0]) ? 4 : WHOLE.test(f[0]) && !MADE.test(f[0]) || /^(קפה|תה)[ ,].*(לא ממותק|ללא סוכר)/.test(f[0]) ? 1 : null, novaEst: true, add: [], ing: [], ingText: '', al: [], tr: [], vegan: null });
async function search(code, text) {
  if (text.trim() && !/[א-ת]/.test(text)) { const h = Shelf.hebrew(text); if (h && $('#q')?.value === text) { $('#q').value = h; text = h; if ($('#shelf')) shelf(h); } }
  if ($('#fuder')) $('#fuder').href = 'https://www.fuder.co.il/' + (text.trim() ? '?s=' + encodeURIComponent(text.trim()) : 'foods/');
  let w = norm(text).replace(/\d+ ?(גרם|גר|ג|מל|ליטר)(?= |$)/g, ' ').split(' ').filter(x => x.length > 1), at = text;
  if (!w.length) return $('#res').innerHTML = '';
  // באגוזים ושקדים "טבעי" פירושו לא קלוי
  if (/^(שקד|אגוז|בוטנ|קשיו|פיסטוק|פקאנ|צנובר|גרעינ|לוז)/.test(stem(w[0]))) w = w.flatMap(x => /^טבעי/.test(x) ? ['לא', 'קלויים'] : [x]);
  let all; try { all = await foods(); } catch { if ($('#res')) $('#res').innerHTML = '<li>החיפוש לא נטען. בדקו את האינטרנט.</li>'; return; }
  if ($('#q')?.value !== at) return;
  all.N ||= all.map(f => { const n = norm(f[0]).replace(/%/g, ' '); return { t: ' ' + n + ' ', w: new Set(n.split(' ').map(stem)), first: stem(n.split(' ')[0]) }; });
  const fit = (n, x, st) => n.t.includes(' ' + x + ' ') ? 1 : n.w.has(st) ? .95 : n.t.includes(' ' + x) ? .8 : 0;
  // מילה נדירה (במבה) שווה יותר ממילה נפוצה (חטיף), והמילה הראשונה היא בדרך כלל המוצר עצמו
  const wt = w.map(x => x.replace(/%/g, '')).filter(Boolean).map((x, i) => { const st = stem(x), k = all.N.filter(n => fit(n, x, st)).length; return [x, st, (k ? Math.log(all.length / k) + .5 : 2) * (i ? 1 : 1.5)]; });
  const tot = wt.reduce((a, x) => a + x[2], 0);
  const r = all.map((f, i) => [wt.reduce((a, [x, st, v]) => a + fit(all.N[i], x, st) * v, 0), all.N[i].t.length, f, all.N[i].first === wt[0]?.[1] ? 1.5 : 0]).filter(x => x[0] >= tot * .4).sort((a, b) => b[0] + b[3] - a[0] - a[3] || a[1] - b[1]).slice(0, 8).map(x => fromFood(x[2], code || foodCode(x[2][0])));
  const mw = w.map(stem), own = code ? [] : known(S.mine).filter(p => { const n = norm(p.name).split(' ').map(stem); return mw.filter(x => n.some(y => y === x || y.startsWith(x))).length >= Math.ceil(mw.length / 2); }).slice(0, 5);
  const pk = code ? [] : Shelf.find(await shelfDB().catch(() => ({ all: [] })), at, 8).filter(p => !own.some(o => o.code === p.code)); if ($('#q')?.value !== at) return;
  $('#res').innerHTML = own.map(p => item(p, 'שמור אצלכם')).join('') + pk.map(p => item(p, p.qty)).join('') + (pk.length && r.length ? '<li class="mut" style="padding-top:14px">ערכים כלליים, ממשרד הבריאות:</li>' : '') + (r.length ? r.map((p, i) => `<li><button class="item" data-i="${i}"><span><b>${esc(p.name)}</b></span>${chip(L.score(p).v)}</button></li>`).join('') : own.length || pk.length ? '' : '<li class="mut">לא נמצא. נסו מילה אחת, או צלמו את התווית.</li>');
  $('#res').querySelectorAll('button').forEach(b => b.onclick = () => {
    const f = r[b.dataset.i], g = gramsIn(at), id = code || f.code, old = S.items[id]?.auto ? null : S.items[id];
    if (g) portion[id] = g;
    if (!code) { remember({ ...f, moh: f.name }); return open_(id); }
    remember(old ? { ...old, src: 'moh', moh: f.name, name: old.name || f.name, n: { ...f.n, ...Object.fromEntries(Object.entries(old.n).filter(x => x[1] != null)) } } : { ...f, name: names[code] || f.name, moh: f.name }, true);
    open_(code);
  });
}
// ---- קריאת תווית מצילום ----
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(Error(src)); }; document.head.append(s); });
let ocrP; const ocr = () => ocrP ||= (async () => {
  if (!self.Tesseract) await script('ocr/tesseract.min.js');
  const u = new URL('ocr', document.baseURI).href, o = { workerPath: u + '/worker.min.js', corePath: u, langPath: u };
  const [h, d] = await Promise.all([Tesseract.createWorker('heb', 1, o), Tesseract.createWorker('eng', 1, o)]);
  await h.setParameters({ tessedit_pageseg_mode: '6' });
  await d.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789.,' });
  return [h, d];
})().catch(e => { ocrP = null; throw e; });
function stretch(g, W, H) {
  const im = g.getImageData(0, 0, W, H), d = im.data, v = [];
  for (let i = 0; i < d.length; i += 4) v.push(d[i] * .3 + d[i + 1] * .6 + d[i + 2] * .1);
  const s = [...v].sort((a, b) => a - b), lo = s[s.length * .03 | 0], hi = s[s.length * .6 | 0];
  v.forEach((a, i) => { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = (a - lo) / (hi - lo || 1) * 255; d[i * 4 + 3] = 255; });
  g.putImageData(im, 0, 0);
}
async function readLabel(file, say) {
  say('טוען את הקורא… בפעם הראשונה זה לוקח קצת זמן');
  const [heb, dig] = await ocr(); say('קורא את התווית…');
  const b = await createImageBitmap(file), k = Math.min(2, 1800 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0, c.width, c.height); b.close();
  const orig = document.createElement('canvas'); orig.width = c.width; orig.height = c.height; orig.getContext('2d').drawImage(c, 0, 0);
  x.putImageData(new ImageData(Label.clean(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height), c.width, c.height), 0, 0);
  const { data } = await heb.recognize(c, {}, { blocks: true });
  const lines = (data.blocks || []).flatMap(q => q.paragraphs.flatMap(z => z.lines)), out = [], t = document.createElement('canvas'), tx = t.getContext('2d');
  let doubt = false;
  for (const l of lines) {
    const txt = l.words.map(w => w.text).join(' '), key = Label.keyOf(txt);
    if (!key || key === 'skip') continue;
    const he = l.words.filter(w => /[א-ת]{2}/.test(w.text)), nums = [];
    // המספרים: כל מה שאינו מילה בעברית, ומחוץ לסוגריים. קוראים אותם שוב במודל של ספרות
    for (const w of l.words.filter(w => !he.includes(w) && !/[()"״]/.test(w.text)).sort((a, z) => z.bbox.x0 - a.bbox.x0).slice(0, 3)) {
      const q = w.bbox, W = q.x1 - q.x0, H = q.y1 - q.y0, z = Math.min(3, 44 / H), P = 5, got = []; if (W < 4 || H < 8) continue;
      // פעמיים, בחיתוך צר ורחב, מהתמונה המקורית (הניקוי עלול למחוק נקודה עשרונית)
      for (const X of [5, 16]) {
        t.width = (W + 2 * X) * z; t.height = (H + 2 * P) * z; tx.imageSmoothingQuality = 'high';
        tx.drawImage(orig, q.x0 - X, q.y0 - P, W + 2 * X, H + 2 * P, 0, 0, t.width, t.height); stretch(tx, t.width, t.height);
        const n = (await dig.recognize(t)).data.text.replace(/\s/g, '').replace(/^[.,]+|[.,]+$/g, ''); if (/\d/.test(n)) got.push(n);
      }
      if (got.length === 2 && got[0] !== got[1]) doubt = true;
      if (got.length) nums.push(got.sort((a, z) => z.length - a.length)[0]);
    }
    out.push(he.map(w => w.text.replace(/\d+/g, '')).join(' ') + ' ' + (nums.length ? nums.join(' ') : (txt.match(/מ-?\s?(\d[\d.,]*)/) || [])[1] || ''));
  }
  const v = Label.check(Label.parse(out.join('\n'))); return doubt ? { ...v, bad: true } : v;
}

// ---- מסך התוצאה ----
const IC = { alc: '<path d="M7 3h10l-1 8a4 4 0 0 1-8 0zM12 15v6M8 21h8"/>', nutri: '<path d="M4 20V9h4v11zM10 20V4h4v16zM16 20v-8h4v8z"/>', rank: '<path d="M4 6h16M4 12h11M4 18h6"/>', sugar: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', salt: '<path d="M8 8h8l2 12H6zM9 8a3 4 0 0 1 6 0M10 5.5h.01M14 5.5h.01M12 4.5h.01"/>', sat: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>', kcal: '<path d="M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 1 2 3 1 3-7z"/>', nova: '<path d="M3 20V10l6 4v-4l6 4V6h5v14z"/>', add: '<path d="M10 3h4M11 3v6L5 19a1.5 1.5 0 0 0 1 2h12a1.5 1.5 0 0 0 1-2L13 9V3M8 15h8"/>', ing: '<path d="M5 6h.01M9 6h11M5 12h.01M9 12h11M5 18h.01M9 18h11"/>', good: '<path d="M12 21V11M12 11C6 11 4 7 4 4c5 0 8 3 8 7zM12 14c5 0 8-3 8-7-5 0-8 3-8 7z"/>' };
const ico = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
const tag = ([t, k]) => `<em class="tag ${k}">${t}</em>`;
const ring = (v, big) => `<span class="ring ${L.band(v).k} ${big ? 'big' : ''}" role="img" aria-label="${v == null ? 'אין ציון' : `ציון ${v} מתוך 100`}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17"/>${v == null ? '' : `<circle class="arc" cx="20" cy="20" r="17" pathLength="100" stroke-dasharray="${v} 100"/>`}</svg><b>${v ?? '?'}</b><small dir="ltr">/100</small></span>`;
const card = (icon, t, sub, tg, body, open) => `<details class="card" ${open ? 'open' : ''}><summary>${ico(icon)}<span><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span>${tg ? tag(tg) : ''}</summary><div>${body}</div></details>`;
const tile = (p, v, note) => `<a class="tile" href="#p/${esc(p.code)}"><i class="sc ${L.band(v).k}">${v ?? '?'}</i>${img(p) ? `<img src="${esc(img(p))}" alt="" loading="lazy">` : `<i class="ph">${esc(title(p).split(/[ ,]/)[0])}</i>`}<small>${esc(note || p.brand)}</small><b>${esc(title(p))}</b></a>`;
const altCache = {};
let shot = null, pend = '';
const ADDPIC = `<label class="ph" for="myPic"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h4l1.500-3h5L16 8h4v11H4z"/><circle cx="12" cy="13" r="3.500"/></svg>הוספת תמונה</label>`;
const X = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>', DOTS = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.4"/></svg>';
const row = a => `<div class="tiles">${a.map(x => { altCache[x.q.code] = x.q; return tile(x.q, x.v, x.note); }).join('')}</div>`;
const fmt = d => new Date(d).toLocaleDateString('he-IL');

function show(p, my) {
  const s = L.score(p), b = L.band(s.v), red = L.redLabels(p), n = p.n, u = p.drink ? 'מ״ל' : 'גרם', pr = L.processing(p), f1 = v => +(+v).toFixed(1);
  const al = S.alerts.map(a => [ALERTS[a], L.alertState(p, a)]), yes = al.filter(a => a[1] === 'yes'), tr = al.filter(a => a[1] === 'trace'), unk = al.filter(a => a[1] === 'unknown');
  const ing = p.ing.map(i => { const en = (i.t.match(/^\s*E[\s-]?(\d{3,4})/i) || [])[1], e = explainIng(i) || (ADD[en] ? [0, `E${en}`, 'add', `${ADD[en]}. ${ENOTE[en] || ''}`] : null), raw = i.t.replace(/_/g, ''); return { ...i, e, t: ING[(i.id || '').replace('en:', '')] || (/[א-ת]/.test(raw) ? raw : e?.[1] || raw) }; });
  const alc = L.alcohol(p);
  const sw = alc ? DRY : (SWAPS.find(([r, , he]) => p.cats.some(c => r.test(c)) || (p.src !== 'off' && he?.test(p.name))) || [])[1];
  const fav = S.fav.includes(p.code), pack = packs[p.code], start = pack ? Math.max(5, Math.min(2000, pack.grams)) : portion[p.code] || p.serv || gramsIn(p.name) || (p.drink ? 250 : 50);
  const W = k => s.why.find(w => w.k === k), pts = w => w ? `<p class="mut">השפעה על הציון: <b dir="ltr">${w.d > 0 ? '+' : '−'}${Math.abs(w.d)}</b></p>` : '<p class="mut">לא מוריד מהציון.</p>';
  const lvl = (v, hi) => v > hi ? ['גבוה', 'd'] : v > hi / 2 ? ['בינוני', 'c'] : ['נמוך', 'a'], H = p.drink ? { sugar: 5, sat: 3, salt: 300 } : { sugar: 10, sat: 4, salt: 400 };
  const cards = [];
  if (alc) cards.push(card('alc', 'אלכוהול', alc.abv == null ? 'האחוז לא ידוע' : `${alc.est ? 'בערך ' : ''}${f1(alc.abv)}% מהנפח`, ['כדאי להגביל', 'd'], `<p>${W('alc')?.x || ''}</p>${alc.abv == null ? '' : `<p>ב-330 מ״ל יש כ-${Math.round(alc.abv * 3.3 * .789)} גרם אלכוהול.</p>`}<p>מגיל 18 בלבד. לא לפני נהיגה, לא בהיריון, ולא עם תרופות בלי לשאול רופא או רוקח.</p>${pts(W('alc'))}`));
  if (pr.v) { const x = LONG[pr.v]; cards.push(card('nova', 'רמת עיבוד', pr.est ? 'אומדן שלנו' : 'לפי המאגר', [x[0], x[1]], `<p>${x[2]}</p>${pr.signs?.length ? `<p>הסימנים: ${esc(pr.signs.slice(0, 4).join(', '))}.</p>` : ''}${pts(W('nova'))}<p class="mut">יש 4 רמות: לא מעובד, מרכיב למטבח, מעובד ומעובד מאוד (שיטת NOVA).</p>`)); }
  if (p.ing.length || p.add.length) {
    const rs = p.add.map(L.riskOf), mx = Math.max(-1, ...rs.map(r => r ?? -1));
    cards.push(card('add', `תוספים (${p.add.length})`, '', !p.add.length ? ['לא נמצאו', 'a'] : mx < 0 ? ['לא סווג', 'x'] : RISKT[mx], (p.add.length ? p.add.map((a, i) => `<div class="ln"><b class="e">E${esc(a)}</b><span>${esc(ADD[a] || 'תוסף מאושר, אין לי הסבר עליו')}${ENOTE[a] ? `<small>${ENOTE[a]}</small>` : ''}</span>${tag(rs[i] == null ? ['לא סווג', 'x'] : RISKT[rs[i]])}</div>`).join('') + '<p class="mut">דרגות החשש הן סיווג שלנו, על בסיס הרשות האירופית לבטיחות מזון, ארגון הבריאות העולמי והחוק באירופה. כל התוספים כאן מותרים או היו מותרים לשימוש.</p>' : '<p>לא מצאתי תוספי E ברשימת הרכיבים.</p>') + pts(W('add')) + (W('sweet') ? `<p>${W('sweet').x}</p>` + pts(W('sweet')) : '')));
  }
  const at = p.ing.findIndex(i => L.SUGARS.test(L.ingKey(i)));
  if (n.sugar != null) cards.push(card('sugar', 'סוכר', `כ-${f1(n.sugar / 4)} כפיות ב-100 ${u}`, at === 0 ? ['סוכר ראשון', 'd'] : lvl(n.sugar, H.sugar), `<p>${at === 0 ? 'סוכר הוא הרכיב הראשון ברשימה: יש ממנו יותר מכל רכיב אחר. ' : at === 1 ? 'סוכר הוא הרכיב השני ברשימה. ' : at === 2 ? 'סוכר הוא הרכיב השלישי ברשימה. ' : ''}ב-100 ${u} יש ${f1(n.sugar)} גרם סוכר. ${n.sugar > H.sugar ? `זה מעל הסף לסימון אדום (${H.sugar} גרם).` : `זה מתחת לסף לסימון אדום (${H.sugar} גרם).`}</p><p class="mut">הנתון כולל גם סוכר טבעי, כמו בחלב ובפירות.</p>${pts(W('sugar'))}`));
  // איכות תזונתית: כל שאר הערכים בכרטיס אחד
  const line = (icon, t, val, tg, w, none) => `<div class="nl"><div>${ico(icon)}<span><b>${t}</b><small>${val}</small></span>${tag(tg)}</div><p>${w?.x || none}</p>${pts(w)}</div>`, na = n.salt * 400;
  const q = [n.salt != null && line('salt', 'נתרן (מלח)', `${Math.round(na)} מ״ג`, lvl(na, H.salt), W('salt'), `מעט נתרן: ${Math.round(na / 20)}% מהכמות היומית המומלצת למבוגר.`), n.sat != null && line('sat', 'שומן רווי', `${f1(n.sat)} גרם`, lvl(n.sat, H.sat), W('sat'), 'מעט שומן רווי.'), n.kcal != null && line('kcal', 'קלוריות', Math.round(n.kcal), lvl(n.kcal, p.drink ? 40 : 400), W('kcal'), 'מעט קלוריות.'),
    n.fiber != null && line('good', 'סיבים תזונתיים', `${f1(n.fiber)} גרם`, n.fiber >= 3 ? ['מקור טוב', 'a'] : ['מעט', 'x'], W('fiber'), 'סיבים משביעים ועוזרים לעיכול. כאן אין מספיק כדי להעלות את הציון.'), n.protein != null && line('good', 'חלבון', `${f1(n.protein)} גרם`, n.protein >= 8 ? ['מקור טוב', 'a'] : ['מעט', 'x'], W('protein'), 'חלבון משביע ונחוץ לשרירים. כאן אין מספיק כדי להעלות את הציון.')].filter(Boolean);
  const qs = ['salt', 'sat', 'kcal', 'fiber', 'protein', 'fruit'].reduce((a, k) => a + (W(k)?.d || 0), 0);
  const sum = Object.keys(KIND).map(k => [k, ing.filter(i => i.e?.[2] === k).length]).filter(x => x[1]);
  cards.push(!ing.length && p.near ? card('ing', 'רכיבים של מוצר דומה', esc(p.near.t), ['לא מדויק', 'c'], `<p>הרשימה של המוצר הזה חסרה. זו הרשימה של <b>${esc(p.near.t)}</b>, והיא לא נכנסת לציון. באלרגיה בודקים רק על האריזה.</p><ol class="ings">${L.splitIngredients(p.near.x).map(i => { const e = explainIng(i); return `<li><div><b>${esc(e && !/[א-ת]/.test(i.t) ? e[1] : i.t)}</b>${e ? tag(KIND[e[2]]) : ''}</div>${e ? `<p>${e[3]}</p>` : ''}</li>`; }).join('')}</ol><a class="btn main" href="#e/${esc(p.code)}">הוספת הרכיבים האמיתיים</a>`) : ing.length ? card('ing', `רכיבים (${ing.length})`, sum.map(([k, c]) => `${KIND[k][0]}: ${c}`).join(' · '), null, `<p class="mut">החוק מחייב לכתוב קודם את הרכיב שיש ממנו הכי הרבה.</p><ol class="ings">${ing.map((i, x) => `<li><div><b>${esc(i.t)}</b>${i.p != null && i.p >= .1 ? `<span>${i.est ? 'בערך ' : ''}${i.p < 10 ? f1(i.p) : Math.round(i.p)}%</span>` : ''}${i.e ? tag(KIND[i.e[2]]) : ''}</div>${i.p >= .5 ? `<u style="width:${Math.min(100, i.p)}%"></u>` : ''}<p>${x === 0 ? 'הרכיב העיקרי. ' : ''}${i.e ? i.e[3] : 'אין לי עדיין הסבר על הרכיב הזה.'}</p></li>`).join('')}</ol>${ing.some(i => i.est && i.p >= .5) ? '<small>״בערך״: הערכה של המאגר לפי סדר הרכיבים, לא נתון של היצרן.</small>' : ''}`)
    : card('ing', 'רכיבים', 'הרשימה חסרה', ['חסר', 'x'], `<p>מצלמים את הרשימה מהאריזה ומקבלים הסבר על כל רכיב וציון מדויק יותר.</p><a class="btn main" href="#e/${esc(p.code)}">הוספת רכיבים</a>`));
  if (q.length) cards.push(card('nutri', 'איכות תזונתית', `ב-100 ${u}`, s.v == null || alc ? null : qs >= -4 ? ['גבוהה', 'a'] : qs >= -14 ? ['בינונית', 'b'] : qs >= -28 ? ['נמוכה', 'c'] : ['נמוכה מאוד', 'd'], q.join('') + (W('fruit') ? `<p>${esc(W('fruit').t)}. ${W('fruit').x}</p>${pts(W('fruit'))}` : '')));
  if (s.why.length && s.v < 100) cards.unshift(card('rank', 'מה השפיע על הציון', 'מההשפעה החזקה לחלשה', null, `<ol class="why">${s.why.map(w => `<li><div><b>${esc(w.t)}</b><b dir="ltr" class="${w.d < 0 ? 'neg' : 'pos'}">${w.d > 0 ? '+' : '−'}${Math.abs(w.d)}</b></div><u class="${w.d < 0 ? 'neg' : 'pos'}" style="width:${Math.max(3, Math.min(100, Math.abs(w.d) / .65))}%"></u><p>${w.x}</p></li>`).join('')}</ol><p class="mut">מתחילים מ-100 נקודות. <a href="#how">איך מחושב הציון?</a></p>`));
  const pic1 = shot?.code === p.code ? shot.src : '';
  main.innerHTML = `${pic1 ? `<div class="shot"><img src="${pic1}" alt="התמונה שסרקתם"><button id="shotX" aria-label="סגירה">${X}</button></div>` : ''}<div class="${pic1 ? 'sheet' : ''}">
  <section class="res"><div class="who">${img(p) ? `<img src="${esc(img(p))}" alt="">` : ADDPIC}<div><h1>${esc(title(p))}</h1><p>${esc([p.brand, p.qty].filter(Boolean).join(' · '))}</p>${S.pics[p.code] || p.img ? '' : `<p>${p.like ? `<span class="wk">אריזה דומה: <a href="#p/${esc(p.like.c)}">${esc(p.like.t)}</a><br></span>` : p.wiki ? `<span class="wk">תמונה להמחשה: <a href="https://he.wikipedia.org/wiki/${encodeURIComponent(p.wiki.t.replace(/ /g, '_'))}" target="_blank" rel="noopener noreferrer">ויקיפדיה</a><br></span>` : ''}<a href="${google([p.name, p.brand].filter(Boolean).join(' '), 1)}" target="_blank" rel="noopener noreferrer">לראות בגוגל</a></p>`}${pack ? `<p>באריזה שלכם: ${pack.grams} גרם, ${pack.price.toFixed(2)} ₪</p>` : ''}</div>${ring(s.v)}</div>
    <div class="vr"><b class="num tag ${b.k}" data-v="${s.v ?? ''}">${s.v == null ? 'עוד אין ציון' : b.t}</b>${s.v == null ? '' : '<a href="#how">איך מחושב הציון ←</a>'}</div>
    ${s.v == null ? `<p>במאגר חסרים: ${s.miss.join(', ')}.</p><a class="btn main" href="#m/${esc(p.code)}">השלמת הנתונים</a>` : s.lack?.length ? `<p class="part">ציון חלקי: חסר מידע על ${s.lack.join(' ו')}, אז הציון האמיתי יכול להיות נמוך יותר.</p>` : ''}
    ${red.length ? `<div class="reds">${red.map(r => `<b>${r}<br>בכמות גבוהה</b>`).join('')}</div>` : ''}</section>
  ${yes.length || tr.length ? `<section class="warn"><h2>שימו לב</h2>${yes.length ? `<p>לפי המאגר, במוצר: ${yes.map(a => a[0]).join(', ')}</p>` : ''}${tr.length ? `<p>עלול להכיל: ${tr.map(a => a[0]).join(', ')}</p>` : ''}</section>` : ''}
  ${unk.length ? `<section class="soft"><p>לא ידוע לגבי: ${unk.map(a => a[0]).join(', ')}. חובה לבדוק על האריזה.</p></section>` : ''}
  ${p.auto ? `<section class="soft"><h2>זיהיתי לבד לפי הברקוד</h2><p>הערכים הם של <b>${esc(p.moh)}</b>, לפי משרד הבריאות, ולא מהתווית של המוצר הזה.</p><div class="acts"><a class="btn" href="#m/${esc(p.code)}">לא מתאים? לבחור אחר</a></div></section>` : ''}
  ${p.fill ? `<section class="soft"><p>במאגר חסרו למוצר הזה: ${p.fill.miss.join(', ')}. השלמתי לפי <b>${esc(p.fill.t)}</b> ממשרד הבריאות, אז הציון הוא הערכה. <a href="#e/${esc(p.code)}">תיקון לפי התווית</a></p></section>` : ''}
  <div class="cards">${cards.join('')}</div>${ing.length || p.near ? `<p><a class="btn wide" href="#c/${esc(p.code)}">השוואת רכיבים למוצר אחר</a></p>` : ''}
  <section><h2>חלופות טובות יותר</h2><p class="mut">מוצרים דומים, עם ציון גבוה יותר</p><div id="alt">${s.v == null ? '<p>אחרי שיהיה ציון אפשר יהיה להשוות למוצרים דומים.</p>' : `<div class="tiles">${'<i class="tile wait"></i>'.repeat(3)}</div>`}</div>${sw ? `${alc ? '' : '<p style="margin-top:12px"><b>אפשר גם להכין או לבחור:</b></p>'}<ul class="swap">${sw.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}</section>
  ${n.kcal != null || n.sugar != null ? `<section ><h2>כמה אוכלים?</h2><label for="amt"><b id="amtT"></b></label><input type="range" id="amt" min="5" max="${Math.max(500, start)}" step="${pack ? 1 : 5}" value="${start}"><div class="acts" style="margin-bottom:14px"><button type="button" id="by100">ל-100 ${u}, כמו בתווית</button>${start !== 100 ? `<button type="button" id="byStart">${start} ${u}</button>` : ''}</div><div class="fact" id="fact"></div><div class="cubes" id="cubes" aria-hidden="true"></div><p id="per" style="font-weight:500"></p><small>כפית סוכר היא כ-4 גרם. אחוז הנתרן הוא מתוך 2,000 מ״ג ליום למבוגר, לפי ארגון הבריאות העולמי.</small></section>` : ''}
  <section><dl>${[['מותג', esc(p.brand)], ['כמות', esc(p.qty)], ['ברקוד', inner(p.code) ? '' : esc(p.code)], ['מקור', p.src === 'off' || p.src === 'shelf' ? `<a href="${API}/product/${esc(p.code)}">Open Food Facts</a>, מאגר פתוח` : p.src === 'pack' ? 'מהתווית שעל האריזה' : p.src === 'moh' ? `מאגר התזונה של משרד הבריאות: ${esc(p.moh)}` : 'מילאתם מהתווית, שמור בטלפון'], ['נבדק אצלכם', p.at ? fmt(p.at) : '']].filter(x => x[1]).map(([a, c]) => `<dt>${a}</dt><dd>${c}</dd>`).join('')}</dl></section>
  <div class="foot"><a class="btn" href="#e/${esc(p.code)}">מצאתם טעות? תיקון</a><button class="main" id="re">סריקה נוספת</button>${inner(p.code) ? '' : `<a href="https://scouthealthapp.com/p/${esc(p.code)}" target="_blank" rel="noopener noreferrer">בדיקה גם ב-Scout</a>`}<p class="mut">מידע כללי, לא ייעוץ רפואי. במאגרים יכולות להיות טעויות, ובאלרגיה קובע רק מה שכתוב על האריזה.</p></div></div>`;
  $('#menu').innerHTML = `<details><summary class="rnd" aria-label="עוד">${DOTS}</summary><div><button id="fav">${fav ? 'הסרה מהמועדפים' : 'למועדפים'}</button><button id="share">שיתוף</button><label for="myPic">${S.pics[p.code] || p.img ? 'החלפת התמונה' : 'הוספת תמונה שלי'}</label><a href="#c/${esc(p.code)}">השוואה למוצר אחר</a><a href="#e/${esc(p.code)}">תיקון נתונים</a>${S.mine.includes(p.code) ? '<button id="del">מחיקת מה שהוספתי</button>' : ''}</div></details>`;
  if ($('#del')) $('#del').onclick = e => {
    if (!e.target.dataset.s) { e.target.dataset.s = 1; return e.target.textContent = 'ללחוץ שוב כדי למחוק'; }
    S.mine = S.mine.filter(c => c !== p.code); S.fav = S.fav.filter(c => c !== p.code); S.hist = S.hist.filter(c => c !== p.code); forget(p.code); save(); location.hash = 'me';
  };
  $('#myPic').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const b = await createImageBitmap(f); S.pics[p.code] = snap(b, b.width, b.height, 320); b.close(); } catch { return toast('לא הצלחתי לפתוח את התמונה. נסו שוב.'); }
    toast(save() ? 'התמונה נשמרה בטלפון' : 'אין מקום לשמור. נקו את ההיסטוריה ב״אני״.');
    if (my === run) { const y = scrollY; show(p, my); scrollTo(0, y); }
  };
  document.body.classList.toggle('shotOn', !!pic1);
  if (pic1) $('#shotX').onclick = () => location.hash = '';

  $('#re').onclick = () => openCam();
  $('#fav').onclick = e => { const on = S.fav.includes(p.code); S.fav = on ? S.fav.filter(c => c !== p.code) : [p.code, ...S.fav]; save(); e.target.textContent = on ? 'למועדפים' : 'הסרה מהמועדפים'; };
  $('#share').onclick = async () => {
    const text = `${title(p)}: ${s.v == null ? 'עוד אין ציון' : `ציון ${s.v} מתוך 100, ${b.t}`}`;
    try { if (navigator.share) await navigator.share({ title: 'סרוק אותי', text, url: location.href }); else { await navigator.clipboard.writeText(text + '\n' + location.href); toast('הועתק'); } } catch (e) { if (e.name !== 'AbortError') toast('השיתוף לא הצליח'); }
  };
  const amt = $('#amt');
  if (amt) {
    const draw = () => {
      const g = +amt.value, f = v => v == null ? null : v * g / 100, sp = f(n.sugar) == null ? null : f(n.sugar) / 4;
      $('#amtT').textContent = `${g} ${u}` + (pack ? (g === pack.grams ? ', כל האריזה' : '') : g === gramsIn(p.name) ? ', המשקל שבשם המוצר' : '');
      $('#per').textContent = n.sugar == null || g === 100 ? '' : `ב-100 ${u}: ${+(n.sugar / 4).toFixed(2)} כפיות סוכר.`;
      $('#fact').innerHTML = [[f(n.kcal) == null ? '?' : Math.round(f(n.kcal)), 'קלוריות'], [sp == null ? '?' : +sp.toFixed(2), 'כפיות סוכר'], [f(n.salt) == null ? '?' : Math.round(f(n.salt) * 400 / 20) + '%', 'מהנתרן היומי']].map(([a, t]) => `<div><b>${a}</b>${t}</div>`).join('');
      $('#cubes').innerHTML = '<i></i>'.repeat(Math.min(40, Math.round(sp || 0)));
    };
    amt.oninput = draw; draw();
    $('#by100').onclick = () => { amt.value = 100; draw(); };
    if ($('#byStart')) $('#byStart').onclick = () => { amt.value = start; draw(); };
  }
  if (s.v == null) return;
  const alt = h => { if (my === run && $('#alt')) $('#alt').innerHTML = h; };
  (async () => {
    let r = [];
    if (alc) return alt('<p>הכי טוב להחליף למשקה בלי אלכוהול:</p>');
    r = await alternatives(p, s.v).catch(() => []);
    if (r.length < 3) { const m = await betterFoods(p, s.v).catch(() => []), D = await shelfDB().catch(() => null); for (const x of m) { const q = D && Shelf.like(D, x.q.name); if (q) x.q.like = { src: q.img, t: q.name, c: q.code }; } r = r.concat(m); }
    alt(r.length ? `${row(r.slice(0, 8))}` : '<p>לא מצאתי מוצר דומה עם ציון גבוה יותר.</p>');
  })();
}
async function betterFoods(p, sc) {
  const c = [...CATS, ['spread', '', /^(חמאת (בוטנים|שקדים|קשיו)|טחינה גולמית|ממרח (שוקולד|אגוז|תמרים|בוטנים|חרוב|שקדים))/, 'en:sweet-spreads'], ['candy', '', /^(שוקולד|חלבה)/, 'en:chocolates']].find(c => c[2].test(p.moh || p.name) || p.cats.includes(c[3])), g = x => x.split(',')[0].trim(), k = p.moh && g(p.moh);
  if (!c && !k) return [];
  return (await foods()).filter(f => f[0] !== p.moh && (c ? c[2].test(f[0]) : g(f[0]) === k)).map(f => fromFood(f, foodCode(f[0]))).map(q => ({ q, v: L.score(q).v, note: 'משרד הבריאות' })).filter(x => x.v >= sc + 5 && !L.alcohol(x.q)).sort((a, b) => b.v - a.v).slice(0, 6);
}

// ---- גילוי: קטגוריות וממצאים ----
const PI = {
  yogurt: '<path d="M14 24h36l-5 30a3 3 0 0 1-3 3H22a3 3 0 0 1-3-3z" fill="#f5a3b7"/><path d="M16 36h32l-2 11H18z" fill="#fff"/><rect x="11" y="18" width="42" height="7" rx="3.5" fill="#e8e9ee"/><path d="M40 18l9-11 6 4-8 9z" fill="#b9bdca"/>',
  milk: '<path d="M20 24l6-12h14l6 12v31a3 3 0 0 1-3 3H23a3 3 0 0 1-3-3z" fill="#fff" stroke="#d5dbe3" stroke-width="1.5"/><path d="M20 32h26v15H20z" fill="#4d8fe0"/><rect x="25" y="6" width="16" height="7" rx="2" fill="#4d8fe0"/>',
  cheese: '<path d="M6 34L44 14c8 2 13 9 14 20z" fill="#ffd769"/><path d="M6 34h52v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" fill="#f8bf3c"/><circle cx="20" cy="44" r="4.5" fill="#dd9d1c"/><circle cx="38" cy="47" r="3.5" fill="#dd9d1c"/><circle cx="47" cy="40" r="3" fill="#dd9d1c"/>',
  bread: '<path d="M10 30c-5-9 3-17 12-17h20c9 0 17 8 12 17v22a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z" fill="#c98645"/><path d="M15 30c-3-7 3-12 9-12h16c6 0 12 5 9 12v18a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3z" fill="#f3cf9b"/><path d="M25 28v6M32 25v6M39 28v6" stroke="#c98645" stroke-width="2.5" stroke-linecap="round"/>',
  cereal: '<circle cx="21" cy="25" r="6" fill="#e6a94e"/><circle cx="33" cy="21" r="6" fill="#d4923a"/><circle cx="44" cy="26" r="6" fill="#e6a94e"/><path d="M6 29h52c0 15-10 26-26 26S6 44 6 29z" fill="#5aa469"/><path d="M6 29h52l-.6 5H6.6z" fill="#7dc08b"/>',
  snack: '<path d="M14 10h36l-3 6 3 34-3 6H17l-3-6 3-34z" fill="#ef6f4a"/><path d="M17 16h30l.8 8H16.3z" fill="#fff" opacity=".35"/><circle cx="32" cy="36" r="9" fill="#ffd769"/>',
  drink: '<path d="M36 18l4-12 8 2" fill="none" stroke="#e0574c" stroke-width="3.5" stroke-linecap="round"/><path d="M16 18h32l-4 37a3 3 0 0 1-3 3H23a3 3 0 0 1-3-3z" fill="#dff1fb"/><path d="M17.500 30h29l-2.600 25a3 3 0 0 1-3 3H23a3 3 0 0 1-3-3z" fill="#ff9d42"/>',
  cookie: '<circle cx="32" cy="33" r="24" fill="#d99b55"/><g fill="#6b3f1f"><circle cx="24" cy="25" r="3.600"/><circle cx="39" cy="23" r="3"/><circle cx="43" cy="37" r="3.600"/><circle cx="29" cy="39" r="3"/><circle cx="19" cy="38" r="2.500"/><circle cx="36" cy="48" r="3"/></g>' };
const pi = k => `<svg viewBox="0 0 64 64" aria-hidden="true">${PI[k]}</svg>`;
const CATS = [['yogurt', 'יוגורט', /^יוגורט/, 'en:yogurts'], ['milk', 'חלב', /^(חלב |משקה סויה|משקה שקדים|משקה שיבולת)/, 'en:milks'], ['cheese', 'גבינות', /^גבינ/, 'en:cheeses'], ['bread', 'לחמים', /^(לחם|לחמני|פיתה|פית )/, 'en:breads'], ['cereal', 'דגני בוקר', /^(דגני בוקר|גרנולה|קורנפלקס|מוזלי)/, 'en:breakfast-cereals'], ['snack', 'חטיפים', /^(חטיף|פופקורן|ציפס|במבה|ביסלי)/, 'en:snacks'], ['drink', 'שתייה', /^(משקה|מיץ|נקטר|סודה)(?=[ ,])/, 'en:beverages'], ['cookie', 'עוגיות', /^(עוגי|ביסקוויט|ופל)/, 'en:biscuits']];
const chips = () => `<div class="cats">${CATS.map(c => `<a href="#k/${c[0]}"><i>${pi(c[0])}</i>${c[1]}</a>`).join('')}</div>`;
const addNote = q => !q.ing.length ? (q.add?.length ? (q.add.length === 1 ? 'תוסף אחד' : q.add.length + ' תוספים') : q.brand) : !q.add.length ? 'ללא תוספים' : q.add.length === 1 ? 'תוסף אחד' : q.add.length + ' תוספים';
const scored = async re => (await foods()).filter(f => re.test(f[0]) && !/מקדונלד|ארומה|ביתי|תרכיז|אבקה|אבקת|חלב אם|תמ"ל/.test(f[0])).map(f => fromFood(f, foodCode(f[0]))).map(q => ({ q, ...L.score(q) })).filter(x => x.v != null);
async function fromIsrael(cat) {
  const a = (await onShelf([cat])).sort((x, y) => y.raw - x.raw), he = a.filter(x => x.q.he);
  return he.length >= 6 ? he : a;
}
async function category(key) {
  const c = CATS.find(x => x[0] === key), my = ++run; if (!c) return home();
  main.innerHTML = `<section><h1>${c[1]}, הכי טובים</h1>${chips()}</section><section id="pics" hidden></section><section><div class="seg" role="group"><button id="up" aria-pressed="true">ציון גבוה</button><button id="dn" aria-pressed="false">ציון נמוך</button></div><ul class="list" id="cl"><li>טוען…</li></ul><small>לפי הערכים במאגר התזונה של משרד הבריאות. רכיבים ותוספים לא מופיעים בו, אז אלה ציונים חלקיים.</small></section>`;
  try {
    const a = (await scored(c[2])).sort((x, y) => y.raw - x.raw || x.q.name.length - y.q.name.length); if (my !== run) return;
    const draw = up => { $('#cl').innerHTML = (up ? a : [...a].reverse()).slice(0, 25).map(x => item(x.q)).join(''); $('#up').setAttribute('aria-pressed', up); $('#dn').setAttribute('aria-pressed', !up); };
    $('#up').onclick = () => draw(true); $('#dn').onclick = () => draw(false); draw(true);
  } catch { if (my === run) $('#cl').innerHTML = '<li>הרשימה לא נטענה. בדקו את האינטרנט.</li>'; }
  fromIsrael(c[3]).then(r => {
    if (my !== run || !r.length) return;
    const less = r.filter(x => { const v = L.processing(x.q).v; return v && v < 4; }).slice(0, 10), e = $('#pics'); e.hidden = false;
    e.innerHTML = `<h2>מוצרים מהמדף בישראל</h2>${row(r.slice(0, 16))}${less.length ? `<h2 style="margin-top:22px">פחות מעובדים</h2>${row(less.map(x => ({ ...x, note: addNote(x.q) })))}` : ''}`;
  }).catch(() => {});
}
const bars = (a, unit, max) => a.map(([q, v]) => `<a class="fb" href="#p/${q.code}"><span>${esc(q.name)}</span><b>${v} ${unit}</b><u style="width:${Math.max(3, v / max * 100)}%"></u></a>`).join('');
async function findings(at) {
  const my = ++run;
  main.innerHTML = `<section><h1>ממצאים</h1><p>מה גילינו כשבדקנו את מאגר משרד הבריאות, וכמה דברים שכדאי לדעת בסופר.</p></section><div id="fd"></div>
  <section id="f_words"><h2>מה זה אומר על האריזה?</h2>${[['״ללא תוספת סוכר״', 'לא הוסיפו סוכר, אבל יכול להיות הרבה סוכר טבעי, למשל במיץ. ״ללא סוכר״ זה דבר אחר: כמעט אין סוכר בכלל, ולעתים יש ממתיקים.'], ['״טבעי״', 'לא אומר שהמוצר בריא. גם סוכר ושמן דקלים הם טבעיים.'], ['״מועשר בוויטמינים״', 'הוסיפו ויטמינים. זה לא מבטל את הסוכר או המלח.'], ['״מכיל דגנים מלאים״', 'בודקים אם הדגן המלא הוא הרכיב הראשון, או רק תוספת קטנה.'], ['מדבקה אדומה', 'משרד הבריאות מחייב אותה כשיש הרבה סוכר (מעל 10 גרם), נתרן (מעל 400 מ״ג) או שומן רווי (מעל 4 גרם) ב-100 גרם. בשתייה הספים נמוכים יותר: 5 גרם, 300 מ״ג ו-3 גרם.'], ['מדבקה ירוקה', 'סימון מרצון למוצר שעומד בהמלצות התזונה של משרד הבריאות.']].map(([a, c]) => `<details class="card"><summary><span><b>${a}</b></span></summary><div><p>${c}</p></div></details>`).join('')}</section>
  <section><h2>השמות האחרים של סוכר</h2><p>כשרואים אחד מאלה ברשימת הרכיבים, זה סוכר:</p><p class="sum">${['סירופ גלוקוז', 'סירופ תירס', 'פרוקטוז', 'דקסטרוז', 'מלטוז', 'סוכר הפוך', 'דבש', 'סילאן', 'מולסה', 'רכז פרי', 'תמצית לתת'].map(x => tag([x, 'x'])).join(' ')}</p></section>`;
  try {
    const g = async k => scored(CATS.find(c => c[0] === k)[2]), [cer, bre, yog, sna] = await Promise.all(['cereal', 'bread', 'yogurt', 'snack'].map(g)); if (my !== run) return;
    const top = (a, f) => [...a].sort((x, y) => f(y.q) - f(x.q)).slice(0, 5).map(x => [x.q, Math.round(f(x.q) * 10) / 10]), sg = q => q.n.sugar, na = q => Math.round(q.n.salt * 400), pct = (a, f) => Math.round(a.filter(x => f(x.q)).length / a.length * 100);
    const sec = (id, h, t, a, un) => `<section id="f_${id}"><h2>${h}</h2><p>${t}</p>${bars(a, un, a[0][1])}</section>`;
    $('#fd').innerHTML = sec('cereal', `${pct(cer, q => sg(q) > 10)}% מדגני הבוקר עוברים את הסף האדום לסוכר`, `מתוך ${cer.length} שבדקנו. אלה עם הכי הרבה סוכר, ב-100 גרם:`, top(cer, sg), 'גרם')
      + sec('bread', `${pct(bre, q => na(q) > 400)}% מהלחמים עוברים את הסף האדום לנתרן`, `מתוך ${bre.length} שבדקנו. אלה עם הכי הרבה נתרן, ב-100 גרם:`, top(bre, na), 'מ״ג')
      + sec('yogurt', 'יוגורט: בין בריא לקינוח', `מתוך ${yog.length} שבדקנו, אלה עם הכי הרבה סוכר, ב-100 גרם:`, top(yog, sg), 'גרם')
      + sec('snack', `${pct(sna, q => q.n.sat > 4)}% מהחטיפים, מתוקים ומלוחים, עוברים את הסף האדום לשומן רווי`, `מתוך ${sna.length} שבדקנו. אלה עם הכי הרבה, ב-100 גרם:`, top(sna, q => q.n.sat), 'גרם');
    if (at) $('#f_' + at)?.scrollIntoView();
  } catch { if (my === run) $('#fd').innerHTML = '<section><p>הממצאים לא נטענו. בדקו את האינטרנט.</p></section>'; }
}
function how() {
  main.innerHTML = `<section><h1>איך מחושב הציון?</h1><p>כל מוצר מתחיל מ-100 נקודות. מורידים על מה שכדאי להגביל, ומוסיפים על מה שטוב. הכול ל-100 גרם או 100 מ״ל, כדי שההשוואה תהיה הוגנת. אם רמת העיבוד לא ידועה, הציון לא עובר 90.</p></section>
  <section class="soft"><h2>מה מוריד</h2>${[['אלכוהול', 93, 'בירה בערך 62, יין בערך 69, וודקה 93.'], ['סוכר', 35, 'מ-3 גרם, עד המקסימום ב-30 גרם. בשתייה עד 65, כבר ב-11 גרם.'], ['נתרן', 25, 'מ-100 מ״ג, עד המקסימום ב-700 מ״ג.'], ['שומן רווי', 25, 'מ-1 גרם, עד המקסימום ב-10 גרם. בשתייה עד 15.'], ['קלוריות', 15, 'מ-120, עד המקסימום ב-520. בשתייה עד 10. במזון לא מעובד מורידים רק חצי.'], ['רמת עיבוד', 15, 'מעובד מאוד 15, מעובד 5.'], ['תוספי מזון', 15, 'לכל תוסף: חשש נמוך 2, בינוני 5, גבוה 8.'], ['תחליפי סוכר', 12, 'אם יש במוצר ממתיקים.'], ['סוכר בראש הרשימה', 8, 'רכיב ראשון 8, שני 4, שלישי 2.']].map(([a, m, t]) => `<div class="hw"><b>${a}</b><b>עד ${m}</b><u class="neg" style="width:${Math.min(100, m / .35)}%"></u><p>${t}</p></div>`).join('')}</section>
  <section><h2>מה מוסיף</h2>${[['סיבים תזונתיים', 10, 'מ-1 גרם, עד המקסימום ב-8 גרם.'], ['חלבון', 8, 'מ-2 גרם, עד המקסימום ב-15 גרם. לא בשתייה.'], ['פירות, ירקות וקטניות', 8, 'מ-40% מהמוצר.']].map(([a, m, t]) => `<div class="hw"><b>${a}</b><b>עד ${m}</b><u class="pos" style="width:${m / .35}%"></u><p>${t}</p></div>`).join('')}<p class="mut">במוצר עם סימון אדום כל התוספות יחד מוגבלות ל-6 נקודות, כדי שחלבון לא יסתיר הרבה סוכר.</p></section>
  <section class="soft"><h2>מה הציון אומר</h2>${[[75, 'מצוין', '75 עד 100'], [55, 'טוב', '55 עד 74'], [35, 'חלש', '35 עד 54'], [1, 'רק לפעמים', '1 עד 34']].map(([v, t, r]) => `<div class="ln"><span class="sc ${L.band(v).k}">${v}</span><span><b>${t}</b><small>${r}</small></span></div>`).join('')}</section>
  <section><h2>חשוב לדעת</h2><p>זו שיטה שבנינו לאפליקציה הזו. היא נשענת על ספי הסימון האדום של משרד הבריאות, על שיטת NOVA לרמות עיבוד ועל פרסומים של הרשות האירופית לבטיחות מזון וארגון הבריאות העולמי, אבל אף אחד מהם לא אישר אותה. אפליקציות אחרות מחשבות אחרת.</p><p>הציון לא מתחשב בקפאין, בכמות שאוכלים או במצב בריאותי. הוא לא ייעוץ רפואי.</p></section>`;
}
function me() {
  const f = known(S.fav), m = known(S.mine), h = known(S.hist), v = h.map(p => L.score(p).v).filter(x => x != null), avg = v.length ? Math.round(v.reduce((a, x) => a + x, 0) / v.length) : null;
  main.innerHTML = `<section><h1>אני</h1>${avg == null ? '<p>עוד לא סרקתם כלום.</p>' : `<div class="verdict">${ring(avg, 1)}<div><h2>הממוצע שלי</h2><p>${v.length === 1 ? 'לפי מוצר אחד.' : `לפי ${v.length} מוצרים. בציון טוב או מצוין: ${v.filter(x => x >= 55).length}.`}</p></div></div>`}<div class="acts" style="margin-top:16px"><a class="btn" href="#settings">התראות${S.alerts.length ? ` (${S.alerts.length})` : ''}</a><a class="btn" href="#how">איך מחושב הציון</a></div></section>
  ${f.length ? `<section class="soft"><h2>מועדפים</h2><ul class="list">${f.map(p => item(p)).join('')}</ul></section>` : ''}${m.length ? `<section><h2>מוצרים שהוספתי (${m.length})</h2><p class="mut">נשמרים גם אחרי ניקוי ההיסטוריה.</p><ul class="list">${m.map(p => item(p)).join('')}</ul></section>` : ''}<section><h2>סריקות אחרונות</h2>${h.length ? `<ul class="list">${h.map(p => item(p, p.at ? fmt(p.at) : '')).join('')}</ul><br><button id="clr">ניקוי היסטוריה</button>` : '<p>כל מוצר שתסרקו יופיע כאן.</p>'}</section>`;
  const c = $('#clr');
  if (c) c.onclick = () => { if (c.dataset.s) { S.hist = []; for (const k in S.items) if (!keep(k)) forget(k); save(); me(); } else { c.dataset.s = 1; c.textContent = 'ללחוץ שוב כדי למחוק'; } };
}

// ---- זיהוי לפי צילום האריזה: קוראים את המילים ומחפשים שם דומה ----
let picP; const picOcr = () => picP ||= (async () => {
  if (!self.Tesseract) await script('ocr/tesseract.min.js');
  const u = new URL('ocr', document.baseURI).href, w = await Tesseract.createWorker('heb+eng', 1, { workerPath: u + '/worker.min.js', corePath: u, langPath: u });
  await w.setParameters({ tessedit_pageseg_mode: '11' }); return w;
})().catch(e => { picP = null; throw e; });
async function readFront(c) {
  const w = await picOcr(), { data } = await w.recognize(c, {}, { blocks: true });
  const a = (data.blocks || []).flatMap(q => q.paragraphs.flatMap(z => z.lines.flatMap(l => l.words))).map(x => ({ t: x.text.replace(/[^א-תa-zA-Z]/g, ''), c: x.confidence, h: x.bbox.y1 - x.bbox.y0 })).filter(x => x.c > 70 && (/^[א-ת]{3,}$/.test(x.t) || /^[a-zA-Z]{4,}$/.test(x.t)) && !/^(בכמות|גבוהה|סוכר|נתרן|רווי|שומן|תכולה|גרם|כשר|פתיחה)$/.test(x.t));
  // הכיתוב הגדול באריזה הוא בדרך כלל השם
  return [...new Set(a.sort((x, y) => y.h - x.h).map(x => x.t))].slice(0, 6).join(' ');
}
// צילום מסך של תוצאות גוגל: שורה בעברית שמתחילה בסוג מזון מוכר, או שם מזון בשפה זרה
async function readShot(file) {
  const w = await picOcr(), b = await createImageBitmap(file), k = Math.min(2, 2000 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = b.width * k; c.height = b.height * k; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
  await w.setParameters({ tessedit_pageseg_mode: '3' });
  let d; try { d = (await w.recognize(c, {}, { blocks: true })).data; } finally { await w.setParameters({ tessedit_pageseg_mode: '11' }); }
  const ls = (d.blocks || []).flatMap(q => q.paragraphs.flatMap(z => z.lines)).filter(l => l.confidence > 40).map(l => ({ t: l.text.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim(), h: l.bbox.y1 - l.bbox.y0 })).sort((x, y) => y.h - x.h), F = await foods();
  for (const l of ls) if (/[א-ת]{3}/.test(l.t) && Shelf.guess(F, l.t)) return norm(l.t);
  for (const l of ls) { const h = Shelf.hebrew(l.t); if (h) return h; }
  return Shelf.hebrew(ls.map(l => l.t).join(' '));
}
let front = '';
async function shelf(text) {
  const e = $('#shelf'); if (!e) return;
  let t; try { t = await (namesP ||= fetch('names.txt').then(r => { if (!r.ok) throw Error(r.status); return r.text(); })); } catch { namesP = null; return; }
  if ($('#q')?.value !== text) return;
  const N = shelf.N ||= t.split('\n').filter(Boolean).map(l => { const [c, n] = l.split('\t'); return { c, n, w: new Set(norm(n).split(' ').map(stem)) }; });
  const w = [...new Set(norm(text).split(' ').filter(x => x.length > 1).map(stem))].map(x => { const k = N.filter(n => n.w.has(x)).length; return [x, k ? Math.log(N.length / k) : 0]; }).filter(x => x[1]);
  const tot = w.reduce((a, x) => a + x[1], 0), r = N.map(n => [w.reduce((a, [x, v]) => a + (n.w.has(x) ? v : 0), 0), n]).filter(x => x[0] && x[0] >= tot * .5).sort((a, b) => b[0] - a[0] || a[1].w.size - b[1].w.size).slice(0, 8);
  const D = await shelfDB().catch(() => null); if ($('#q')?.value !== text) return;
  e.innerHTML = r.length ? r.map(([, n]) => `<li><a class="item" href="#p/${esc(n.c)}">${D?.by.get(n.c)?.img ? `<img src="${esc(D.by.get(n.c).img)}" alt="" loading="lazy">` : ''}<span><b>${esc(n.n)}</b><small>ברקוד ${esc(n.c)}</small></span></a></li>`).join('') : '<li class="mut">לא נמצא מוצר עם שם כזה.</li>';
}
function found() {
  const t = front;
  main.innerHTML = `<section><h1>איזה מוצר זה?</h1><p>${t ? 'אלה המילים שקראתי מהאריזה. אם הן לא נכונות, כתבו במקומן את שם המוצר.' : 'לא הצלחתי לקרוא את השם מהתמונה. כתבו אותו כאן:'}</p><input id="q" autocomplete="off" value="${esc(t)}" placeholder="שם המוצר" aria-label="שם המוצר"></section>
  <section><h2>מוצרים מהסופר</h2><ul class="list" id="shelf"></ul></section><section class="soft"><h2>מזונות דומים, עם ציון</h2><p class="mut">ערכים כלליים של משרד הבריאות, לא של היצרן הזה.</p><ul class="list" id="res"></ul></section>
  <section><h2>לא מופיע?</h2><div class="acts"><button id="pic2">צילום נוסף</button><a class="btn" href="#m/98${String(Date.now()).slice(-8)}">צילום התווית</a></div></section>`;
  const go = () => { search('', $('#q').value); shelf($('#q').value); };
  $('#q').oninput = go; $('#pic2').onclick = () => openCam('pic'); if (t) go();
}
// רשימת הרכיבים מצילום: מהמילה "רכיבים" ועד הערת האלרגנים
async function readIngredients(file, say) {
  say('קורא… בפעם הראשונה זה לוקח קצת זמן');
  const w = await picOcr(), b = await createImageBitmap(file), k = Math.min(2, 1800 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = b.width * k; c.height = b.height * k; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
  await w.setParameters({ tessedit_pageseg_mode: '3' });
  let t; try { t = (await w.recognize(c)).data.text; } finally { await w.setParameters({ tessedit_pageseg_mode: '11' }); }
  t = t.replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ');
  const m = t.match(/(?:רכיבים|מרכיבים)\s*[:;.]?\s*(.+)/); if (!m) return '';
  const x = m[1].split(/עלול להכיל|מכיל[:\s]|אלרגנ|הוראות|סימון תזונתי|לאחר פתיחה|יש לשמור|תאריך|מיוצר/)[0].trim().replace(/[.,;]+$/, '');
  return x.split(',').length > 1 || x.length > 5 && x.length < 40 ? x : '';
}

function edit(code) {
  const p = S.items[code] ? { ...S.items[code] } : own(code) || { code, name: names[code] || '', brand: '', img: '', qty: '', cats: [], n: {}, nova: null, add: [], ing: [], ingText: '', al: [], tr: [], vegan: null, serv: null, drink: false };
  const got = scanned?.code === code ? scanned.v : null; scanned = null;
  if (got) { const { na, bad, abv, ...g } = got; if (abv >= 1.2) { p.alco = p.drink = true; p.abv = abv; } p.n = { ...p.n, ...g, ...(na == null ? {} : { salt: na / 400 }) }; }
  const n = p.n, r = v => v == null ? '' : +(+v).toFixed(2);
  const F = [['kcal', 'קלוריות', r(n.kcal)], ['sugar', 'סוכרים (גרם)', r(n.sugar)], ['sat', 'שומן רווי (גרם)', r(n.sat)], ['na', 'נתרן (מ״ג)', n.salt == null ? '' : Math.round(n.salt * 400)], ['fiber', 'סיבים (גרם), לא חובה', r(n.fiber)], ['protein', 'חלבון (גרם), לא חובה', r(n.protein)]];
  main.innerHTML = `<section><h1>מהתווית</h1>${got ? '<p><b>קראתי את התווית. בדקו כל מספר מול האריזה</b>, כי הקריאה יכולה לטעות. שדה ריק צריך להשלים.</p>' + (got.bad ? '<p class="note">לא הצלחתי לאמת את המספרים מול הקלוריות. ייתכן שאחד מהם נקרא לא נכון.</p>' : '') : ''}<p>המספרים מהעמודה של 100 גרם או 100 מ״ל. באבקה להכנה, כמו פודינג, עדיף להעתיק מהעמודה של 100 גרם <b>מוכן</b>.</p><form id="ed"><label class="f">שם המוצר<input id="e_name" required value="${esc(p.name)}"></label>
  <label class="f">סוג<select id="e_drink"><option value="">אוכל</option><option value="1" ${p.drink && !L.alcohol(p) ? 'selected' : ''}>שתייה</option><option value="2" ${L.alcohol(p) ? 'selected' : ''}>משקה אלכוהולי</option></select></label>
  <p id="e_hint" class="mut"></p><label class="f" id="abvL">אחוז אלכוהול<input id="e_abv" type="number" inputmode="decimal" min="0" max="96" step="any" value="${p.abv ?? ''}"></label>
  <div class="two">${F.map(([k, t, v], i) => `<label class="f">${t}<input id="e_${k}" type="number" inputmode="decimal" min="0" max="${k === 'na' ? 40000 : k === 'kcal' ? 900 : 100}" step="any" ${i < 4 ? 'required' : ''} value="${v}"></label>`).join('')}</div>
  <label class="f">רכיבים, מופרדים בפסיקים<textarea id="e_ing" rows="5">${esc(p.ingText)}</textarea></label><label class="btn wide">צילום רשימת הרכיבים<input id="ingPic" type="file" accept="image/*" capture="environment"></label><p id="ingMsg" role="status" style="margin-top:8px"></p><button class="main">חישוב ציון</button></form></section>`;
  // טיוטה: מה שהוקלד נשמר גם אם יצאו באמצע
  const ids = ['name', 'drink', 'abv', ...F.map(f => f[0]), 'ing'], dr = S.draft[code];
  if (dr && !got) { ids.forEach(k => { if (dr[k]) $('#e_' + k).value = dr[k]; }); toast('המשכנו מאיפה שהפסקתם'); }
  const keepDraft = () => { delete S.draft[code]; S.draft = { ...Object.fromEntries(Object.entries(S.draft).slice(-9)), [code]: Object.fromEntries(ids.map(k => [k, $('#e_' + k).value])) }; save(); };
  // על משקה אלכוהולי כתובות לרוב רק קלוריות, אז השאר לא חובה. השם מספיק כדי לזהות בירה או יין
  const kind = () => {
    const t = $('#e_drink').value, a = t === '2';
    $('#abvL').hidden = !a; $('#e_abv').required = a && !$('#e_kcal').value; $('#e_kcal').required = !a || !$('#e_abv').value;
    ['sugar', 'sat', 'na'].forEach(k => { $('#e_' + k).required = !a; });
    $('#e_hint').textContent = a ? 'על אלכוהול לא חייבים לכתוב סוכר, שומן ונתרן. לא כתוב? משאירים ריק.' : t === '1' ? 'בירה, יין או משקה חריף? בוחרים למעלה ״משקה אלכוהולי״, ואז מספיק למלא קלוריות.' : ''; $('#e_hint').hidden = !t;
  };
  let chose = !!S.items[code]; $('#e_drink').onchange = () => { chose = true; };
  const guess = () => { if (!chose && $('#e_drink').value !== '2' && L.alcohol({ name: $('#e_name').value })) $('#e_drink').value = '2'; kind(); };
  $('#ed').oninput = e => { if (e.target.id === 'e_drink') chose = true; guess(); keepDraft(); }; guess(); if (got) keepDraft();
  $('#ingPic').onchange = async e => {
    const f = e.target.files[0], my = run; e.target.value = ''; if (!f) return;
    const say = t => { if (my === run) $('#ingMsg').textContent = t; };
    try { const t = await readIngredients(f, say); if (my !== run) return; if (t) { $('#e_ing').value = t; keepDraft(); } say(t ? 'קראתי. בדקו מול האריזה ותקנו טעויות.' : 'לא מצאתי את המילה ״רכיבים״. צלמו שוב מקרוב וישר, או הקלידו.'); }
    catch { say('הקריאה נכשלה. נסו שוב, או הקלידו.'); }
  };
  $('#ed').onsubmit = e => {
    e.preventDefault();
    const v = k => L.num($('#e_' + k).value), t = $('#e_ing').value.trim(), same = t === p.ingText;
    remember({ ...p, src: 'me', name: $('#e_name').value.trim(), drink: !!$('#e_drink').value, alco: $('#e_drink').value === '2', abv: $('#e_drink').value === '2' ? v('abv') : null, water: false, ingText: t,
      n: { ...n, kcal: v('kcal'), sugar: v('sugar'), sat: v('sat'), salt: v('na') == null ? null : v('na') / 400, fiber: v('fiber'), protein: v('protein') },
      ...(same ? {} : { ing: L.splitIngredients(t), add: L.enums(t), nova: null, vegan: null }) }, true);
    delete S.draft[code]; save();
    location.replace('#p/' + code);
  };
}

function settings() {
  main.innerHTML = `<section><h1>התראות</h1><p>מה לסמן לכם באדום כשסורקים מוצר?</p>${Object.entries(ALERTS).map(([k, t], i) => `<label class="chk"><input type="checkbox" id="al${i}" value="${k}" ${S.alerts.includes(k) ? 'checked' : ''}>${t}</label>`).join('')}</section><section class="soft"><p>המאגר לא תמיד מלא. אם יש אלרגיה, חייבים לקרוא גם את האריזה.</p><small>הבחירות והסריקות נשמרות רק בטלפון הזה. מוצרים ותמונות אריזה: Open Food Facts, ברישיון ODbL ו-CC BY-SA. גרסה ${VERSION}</small></section>`;
  main.querySelectorAll('.chk input').forEach(i => i.onchange = () => { S.alerts = [...main.querySelectorAll('.chk input:checked')].map(x => x.value); save(); });
}
function compare(a, b) {
  const A = S.items[a];
  if (!A) return location.replace('#p/' + a);
  const B = S.items[b] || altCache[b];
  if (!B && b && !compare.no) { const my = run; fromAny(b).then(q => { if (my !== run) return; if (q) altCache[b] = q; else compare.no = 1; compare(a, b); compare.no = 0; }); main.innerHTML = '<section><p>טוען…</p></section>'; return; }
  if (!B) {
    const o = known([...new Set([...S.fav, ...S.hist])]).filter(p => p.code !== a);
    main.innerHTML = `<section><h1>מול מה להשוות?</h1><p>${esc(title(A))} מול:</p>${o.length ? `<ul class="list">${o.map(p => item(p).replace('#p/', `#c/${esc(a)}/`)).join('')}</ul>` : '<p>צריך לסרוק עוד מוצר אחד, ואז לחזור לכאן.</p><button class="main" id="re">סריקת מוצר</button>'}</section>`;
    if ($('#re')) $('#re').onclick = () => openCam();
    // מוצרים דומים שיש להם רשימת רכיבים
    const my = run; shelfDB().then(D => {
      const w = Shelf.words(A.name).filter(x => D.df[x]), r = D.all.filter(q => q.ingText && q.code !== a && (w.length && q.nw.includes(w[0]) || q.cats.some(c => !WIDE.test(c) && A.cats.includes(c)))).map(q => [w.reduce((s, x) => s + (q.nw.includes(x) ? D.wt(x) : 0), 0) + (q.nw.includes(w[0]) ? 1.5 : 0) + q.cats.filter(c => A.cats.includes(c)).length * 1.5 + (q.he ? 1 : 0) + (q.img ? .5 : 0), q]).filter(x => x[0] >= 3).sort((x, y) => y[0] - x[0]).slice(0, 8);
      if (my === run && r.length) main.insertAdjacentHTML('beforeend', `<section><h2>מוצרים דומים, עם רשימת רכיבים</h2><ul class="list" id="simi">${r.map(([, q]) => item(q).replace('#p/', `#c/${esc(a)}/`)).join('')}</ul></section>`);
    }).catch(() => {});
    return;
  }
  const rows = [['ציון', p => L.score(p).v, 1], ['קלוריות', p => p.n.kcal, 0], ['סוכר (גרם)', p => p.n.sugar, 0], ['שומן רווי (גרם)', p => p.n.sat, 0], ['נתרן (מ״ג)', p => p.n.salt == null ? null : p.n.salt * 400, 0], ['סיבים (גרם)', p => p.n.fiber, 1], ['חלבון (גרם)', p => p.n.protein, 1], ['תוספי מזון', p => p.ing.length ? p.add.length : null, 0]];
  const f = v => v == null ? '?' : v >= 20 ? Math.round(v) : +v.toFixed(1);
  main.innerHTML = `<section><h1>מי מנצח?</h1><table><tr><th></th><th>${esc(title(A))}</th><th>${esc(title(B))}</th></tr>${rows.map(([t, g, hi]) => { const x = g(A), y = g(B), w = x == null || y == null || f(x) === f(y) ? 0 : (x > y) === !!hi ? 1 : 2; return `<tr><td>${t}</td><td class="${w === 1 ? 'win' : ''}">${f(x)}</td><td class="${w === 2 ? 'win' : ''}">${f(y)}</td></tr>`; }).join('')}</table><p class="mut">ל-100 גרם או 100 מ״ל. המספר המודגש הוא הטוב יותר.</p></section>${ingCompare(A, B)}`;
}
const fromAny = async c => { const D = await shelfDB().catch(() => null), q = D?.by.get(c); return q ? withIng(q) : null; };
// השוואת הרכיבים: מה יש רק באחד, ומה בשניהם
function ingCompare(A, B) {
  const list = p => { const m = new Map(); (p.ing.length ? p.ing : p.near ? L.splitIngredients(p.near.x) : []).forEach(i => { const e = explainIng(i), en = (i.t.match(/E[\s-]?(\d{3,4})/i) || [])[1], t = ING[(i.id || '').replace('en:', '')] || (/[א-ת]/.test(i.t) ? i.t.replace(/\s*\(.*$/, '').replace(/[\d.]+\s*%/, '').trim() : e?.[1] || (ADD[en] ? ADD[en] : i.t)), k = e?.[1] || norm(t); if (k && !m.has(k)) m.set(k, { t, g: e ? e[2] : ADD[en] ? 'add' : '' }); }); return m; };
  const a = list(A), b = list(B), miss = [[A, a], [B, b]].filter(x => !x[1].size).map(x => x[0]);
  if (miss.length) return `<section><h2>השוואת רכיבים</h2><p>אין רשימת רכיבים של ${miss.map(p => esc(title(p))).join(' ושל ')}. אפשר לצלם אותה מהאריזה.</p>${miss.filter(p => S.items[p.code]).map(p => `<a class="btn main" href="#e/${esc(p.code)}">הוספת רכיבים: ${esc(title(p))}</a>`).join('')}</section>`;
  const only = (x, y) => [...x].filter(([k]) => !y.has(k)).map(z => z[1]), li = r => r.length ? `<ul class="ic">${r.map(i => `<li><span>${esc(i.t)}</span>${i.g ? tag(KIND[i.g]) : ''}</li>`).join('')}</ul>` : '<p class="mut">אין.</p>', cnt = m => [...m.values()].filter(i => i.g === 'less' || i.g === 'add').length, x = cnt(a), y = cnt(b), near = [A, B].filter(p => !p.ing.length);
  return `<section><h2>השוואת רכיבים</h2><p>${x === y ? x ? `בכל אחד מהם יש ${x === 1 ? 'רכיב אחד שכדאי להגביל, או תוסף' : x + ' רכיבים שכדאי להגביל או תוספים'}.` : 'לא מצאתי בהם רכיבים שכדאי להגביל או תוספים.' : `ב<b>${esc(title(x < y ? A : B))}</b> יש פחות רכיבים שכדאי להגביל ותוספים: ${Math.min(x, y)} מול ${Math.max(x, y)}.`}</p>${near.length ? `<p class="mut">הרשימה של ${near.map(p => esc(title(p))).join(' ושל ')} לקוחה ממוצר דומה, אז ההשוואה לא מדויקת.</p>` : ''}
  <h3>רק ב: ${esc(title(A))}</h3>${li(only(a, b))}<h3>רק ב: ${esc(title(B))}</h3>${li(only(b, a))}<h3>בשניהם</h3>${li([...a].filter(([k]) => b.has(k)).map(z => z[1]))}<p class="mut">מקור הרשימות: האריזות, דרך Open Food Facts או מה שצילמתם.</p></section>`;
}

// ---- מצלמה ----
let stream, timer, zx, native, camRun = 0, camId = '';
const FMT = ['EAN-13', 'EAN-8', 'UPC-A', 'Code128'];
const lib = () => zx ||= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'lib/zxing.js'; s.onerror = () => { zx = null; s.remove(); no(Error('lib')); };
  s.onload = () => { ZXingWASM.prepareZXingModule({ overrides: { locateFile: f => new URL('lib/' + f, document.baseURI).href } }); ok(ZXingWASM); };
  document.head.append(s);
});
// הסורק המובנה של הטלפון (באנדרואיד) חזק יותר, אז הוא ראשון כשהוא קיים
const phone = () => native ||= (async () => {
  try { const f = await BarcodeDetector.getSupportedFormats(), w = ['ean_13', 'ean_8', 'upc_a', 'code_128'].filter(x => f.includes(x)); return w.includes('ean_13') ? new BarcodeDetector({ formats: w }) : null; } catch { return null; }
})();
// ברקוד ארוך (Code 128) מתקבל רק אם הוא מדבקת שקילה, כי בסוג הזה יש קריאות שווא
const packs = {}, portion = {};
const codeOf = t => { const w = L.weighed(t); if (w) packs[w.code] = w; return L.toCode(t); };
const codesIn = l => l.filter(x => !/^code_?128$/i.test(x.format) || L.weighed(x.text)).map(x => codeOf(x.text)).filter(Boolean);
async function read(cv) {
  const d = await phone();
  if (d) try { const r = codesIn((await d.detect(cv)).map(x => ({ format: x.format, text: x.rawValue }))); if (r.length) return r; } catch { native = Promise.resolve(null); }
  return zxRead(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height));
}
async function zxRead(im) {
  return codesIn((await (await lib()).readBarcodes(im, { formats: FMT, tryHarder: true, tryInvert: false, maxNumberOfSymbols: 2 })).filter(r => r.isValid !== false));
}
// חידוד לתמונה מטושטשת או חשוכה: ממצעים שורות נגד רעש, מחדדים לרוחב ומותחים ניגודיות
function sharpen(cv, d, gain) {
  const W = cv.width, H = cv.height, R = 8, rows = Math.floor(H / R), src = cv.getContext('2d').getImageData(0, 0, W, H).data;
  const out = new ImageData(W, rows * 4), a = new Float32Array(W), o = new Float32Array(W);
  for (let y = 0; y < rows; y++) {
    a.fill(0);
    for (let j = 0; j < R; j++) for (let x = 0, i = (y * R + j) * W * 4; x < W; x++, i += 4) a[x] += src[i] + 2 * src[i + 1] + src[i + 2];
    for (let x = 0; x < W; x++) o[x] = a[x] + gain * (2 * a[x] - a[Math.max(0, x - d)] - a[Math.min(W - 1, x + d)]);
    // ניגודיות מקומית לפי חלון סביב כל נקודה
    const B = 48, lo = [], hi = [];
    for (let x = 0; x < W; x += B) { let l = 1e9, h = -1e9; for (let k = x; k < Math.min(W, x + B); k++) { l = Math.min(l, o[k]); h = Math.max(h, o[k]); } lo.push(l); hi.push(h); }
    for (let x = 0; x < W; x++) {
      const k = x / B | 0, l = Math.min(lo[k], lo[k - 1] ?? 1e9, lo[k + 1] ?? 1e9), h = Math.max(hi[k], hi[k - 1] ?? -1e9, hi[k + 1] ?? -1e9);
      const v = (o[x] - l) / (h - l || 1) * 255;
      for (let j = 0; j < 4; j++) { const i = ((y * 4 + j) * W + x) * 4; out.data[i] = out.data[i + 1] = out.data[i + 2] = v; out.data[i + 3] = 255; }
    }
  }
  return out;
}
const SHARP = [[3, 1.5], [4, 3], [2, 0]];
const readSharp = async (cv, [d, g]) => zxRead(sharpen(cv, d, g));
const cvs = document.createElement('canvas'), cx = cvs.getContext('2d', { willReadFrequently: true });
function draw(src, x, y, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h));
  cvs.width = Math.round(w * k); cvs.height = Math.round(h * k);
  cx.drawImage(src, x, y, w, h, 0, 0, cvs.width, cvs.height);
  return cvs;
}
// החלק של הווידאו שנמצא בתוך המסגרת הצהובה, עם שוליים
function inFrame(v) {
  const V = v.getBoundingClientRect(), F = $('.frame').getBoundingClientRect(), k = Math.max(V.width / v.videoWidth, V.height / v.videoHeight);
  const ox = (v.videoWidth - V.width / k) / 2, oy = (v.videoHeight - V.height / k) / 2, m = 20;
  // כל הרוחב הנראה, כי ברקוד ארוך יכול לצאת מהמסגרת
  const x = Math.max(0, ox), y = Math.max(0, oy + (F.top - V.top - m) / k);
  return [x, y, Math.min(v.videoWidth - x, V.width / k), Math.min(v.videoHeight - y, (F.height + 2 * m) / k)];
}
function snap(src, w, h, max = 900) { const c = document.createElement('canvas'), k = Math.min(1, max / Math.max(w, h)); c.width = w * k; c.height = h * k; c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7); }
function hit(c, src) { navigator.vibrate?.(60); const v = $('#video'); shot = null; try { src ||= v.videoWidth && snap(v, v.videoWidth, v.videoHeight); if (src) shot = { code: c, src }; } catch {} closeCam(); open_(c); }
const say = t => $('#camMsg').textContent = t;
function stopCam() { camRun++; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; $('#video').srcObject = null; }
function closeCam() { stopCam(); $('#cam').hidden = true; }
let mode = 'bar';
function setMode(m) {
  mode = m; $('#cam').classList.toggle('pic', m === 'pic'); 
  $('#mBar').setAttribute('aria-pressed', m === 'bar'); $('#mPic').setAttribute('aria-pressed', m === 'pic');
  if (stream) say(HINT[m]);
}
const HINT = { bar: 'כוונו את הקווים לתוך המסגרת, במרחק של כ-15 ס״מ', pic: 'צלמו את חזית האריזה, כששם המוצר ישר וקריא' };
async function front_(src, w, h) {
  const c = document.createElement('canvas'), k = 1600 / Math.max(w, h); c.width = w * k; c.height = h * k; c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  stopCam(); const my = camRun; say('קורא את האריזה… בפעם הראשונה זה לוקח קצת זמן');
  try { const t = await readFront(c); if (my !== camRun) return; front = t; pend = snap(c, c.width, c.height, 320); location.hash === '#f' ? route() : location.hash = 'f'; }
  catch { if (my === camRun) say('הקריאה נכשלה. בדקו את האינטרנט ונסו שוב.'); }
}
$('#mBar').onclick = () => stream ? setMode('bar') : openCam('bar');
$('#mPic').onclick = () => stream ? setMode('pic') : openCam('pic');
$('#shoot').onclick = () => { const v = $('#video'); if (!stream || !v.videoWidth) return openCam(mode);
  if (mode === 'pic') return front_(v, v.videoWidth, v.videoHeight);
  // במצב ברקוד: תמונה אחת חדה ובדיקה יסודית שלה
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); c.toBlob(b => b && barPhoto(b), 'image/jpeg', .95); };
async function openCam(m = 'bar') {
  stopCam(); setMode(m);
  const my = camRun, v = $('#video');
  $('#cam').hidden = false; $('#torch').hidden = $('#zoom').hidden = $('#lens').hidden = true; say('פותח מצלמה…');
  phone(); lib().catch(() => {});
  try {
    const st = await navigator.mediaDevices.getUserMedia({ video: { ...(camId ? { deviceId: { exact: camId } } : { facingMode: 'environment' }), width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (my !== camRun) return st.getTracks().forEach(t => t.stop());
    stream = st; v.srcObject = st; await v.play();
    if (my !== camRun) return;
    say(HINT[mode]);
    const tr = st.getVideoTracks()[0], cap = tr.getCapabilities?.() || {}, set = {};
    const apply = o => { Object.assign(set, o); return tr.applyConstraints({ advanced: [{ ...set }] }).catch(() => {}); };
    if (cap.focusMode?.includes('continuous')) await apply({ focusMode: 'continuous' });
    if (cap.torch) { $('#torch').hidden = false; $('#torch').onclick = () => apply({ torch: !set.torch }); }
    if (cap.zoom?.max >= 2) { $('#zoom').hidden = false; $('#zoom').textContent = '2×'; $('#zoom').onclick = () => { const z = set.zoom === 2 ? Math.max(1, cap.zoom.min) : 2; apply({ zoom: z }); $('#zoom').textContent = z === 2 ? '1×' : '2×'; }; }
    const back = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && !/front|user|קדמית|selfie/i.test(d.label));
    if (my !== camRun) return;
    if (back.length > 1) { $('#lens').hidden = false; $('#lens').onclick = () => { const i = back.findIndex(d => d.deviceId === tr.getSettings().deviceId); camId = back[(i + 1) % back.length].deviceId; openCam(mode); }; }
    const t0 = Date.now(); let n = 0, last = '', tip = false, bad = 0;
    const tick = async () => {
      if (my !== camRun) return;
      if (mode === 'bar' && v.videoWidth) try {
        // רוב הפעמים רק המסגרת, ומדי פעם כל התמונה
        const full = ++n % 6 === 3, c = full ? draw(v, 0, 0, v.videoWidth, v.videoHeight, 1600) : draw(v, ...inFrame(v), 1600);
        const r = n % 2 || full ? await read(c) : await readSharp(c, SHARP[(n / 2) % 3]);
        if (my !== camRun) return;
        bad = 0;
        // שתי קריאות זהות, כדי לא לפתוח מוצר לא נכון
        if (r.length) { if (r.includes(last)) return hit(last); last = r[0]; }
      } catch { if (++bad === 5) say('הסורק לא נטען. בדקו את האינטרנט, או חפשו לפי שם.'); }
      if (mode === 'bar' && !tip && !bad && Date.now() - t0 > 8000) { tip = true; say('לא נקלט? הרחיקו קצת, הדליקו פנס, או לחצו על הכפתור העגול.'); }
      timer = setTimeout(tick, 60);
    };
    tick();
  } catch (e) {
    if (my !== camRun) return;
    if (camId) { camId = ''; return openCam(mode); }
    say(e.name === 'NotAllowedError' ? 'אין הרשאה למצלמה. אשרו אותה בהגדרות הדפדפן, או בחרו תמונה ב״מהגלריה״.' : 'המצלמה לא נפתחה. לחצו על ״מהגלריה״ ובחרו תמונה של הברקוד.');
  }
}
async function readPhoto(f) {
  const b = await createImageBitmap(f), W = b.width, H = b.height, seen = {};
  // קוד מתקבל רק אחרי שתי קריאות זהות בעיבודים שונים
  const vote = r => r.find(c => (seen[c] = (seen[c] || 0) + 1) >= 2);
  try {
    // כל התמונה בכמה גדלים, ואחר כך תקריב על המרכז
    for (const a of [[0, 0, W, H, 1600], [0, 0, W, H, 2600], [0, 0, W, H, 900], [W * .15, H * .2, W * .7, H * .6, 1600], [W * .25, H * .3, W * .5, H * .4, 1400]]) {
      const c = draw(b, ...a); let ok = vote(await read(c));
      for (const q of SHARP) if (!ok) ok = vote(await readSharp(c, q));
      if (ok) return ok;
    }
  } finally { b.close(); }
  return null;
}
$('#camClose').onclick = closeCam;
$('#newLab').onclick = () => { closeCam(); location.hash = 'm/98' + String(Date.now()).slice(-8); };
$('#photo').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (mode === 'pic') { try { const b = await createImageBitmap(f); await front_(b, b.width, b.height); } catch { say('לא הצלחתי לפתוח את התמונה. נסו שוב.'); } return; }
  barPhoto(f);
};
async function barPhoto(f) {
  stopCam(); $('#cam').hidden = false; const my = camRun; say('קורא את התמונה…');
  let c = null, err = false;
  try { c = await readPhoto(f); } catch { err = true; }
  if (my !== camRun) return;
  if (c) { let u; try { const b = await createImageBitmap(f); u = snap(b, b.width, b.height); b.close(); } catch {} if (my !== camRun) return; return hit(c, u); }
  say(err ? 'לא הצלחתי לפתוח את התמונה. נסו שוב.' : 'לא מצאתי ברקוד. צלמו שוב, חד ומואר, או סגרו וחפשו לפי שם.');
}
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { stopCam(); say('המצלמה נעצרה. סגרו ונסו שוב.'); } });

function route() {
  run++; closeCam(); scrollTo(0, 0);
  const [v, a, b] = location.hash.slice(1).split('/'), ok = /^\d{8,14}$/;
  const tab = !v || v === 'k' ? '' : v === 'findings' ? v : ['me', 'history', 'settings', 'how'].includes(v) ? 'me' : '-';
  // הצילום של חזית האריזה נשמר כתמונה של המוצר שנבחר
  if (v === 'p' && pend && !S.pics[a]) S.pics[a] = pend;
  if (v !== 'f') pend = '';
  document.body.className = v ? 'in' : 'home'; $('#menu').innerHTML = '';
  const top = !v || v === 'me' || v === 'findings';
  $('#back').hidden = top; $('#logo').hidden = !top; $('#find').hidden = !top; $('#ttl').textContent = top ? '' : { p: 'תוצאות', c: 'השוואה', e: 'מהתווית', m: 'השלמת נתונים', k: 'קטגוריה', how: 'שיטת הציון', settings: 'התראות', f: 'זיהוי מוצר', search: 'חיפוש' }[v] || '';
  document.querySelectorAll('#tabs a').forEach(x => x.getAttribute('href') === '#' + tab ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'));
  if (v === 'p' && ok.test(a)) { if (altCache[a] && !S.items[a]) S.items[a] = altCache[a]; return product(a); }
  if (v === 'm' && ok.test(a)) return missing(a);
  if (v === 'e' && ok.test(a)) return edit(a);
  if (v === 'c' && ok.test(a)) return compare(a, ok.test(b) ? b : '');
  if (v === 'history' || v === 'me') return me();
  if (v === 'k') return category(a);
  if (v === 'findings') return findings(/^[a-z]+$/.test(a || '') ? a : '');
  if (v === 'search') return searchPage();
  if (v === 'how') return how();
  if (v === 'f') return found();
  if (v === 'settings') return settings();
  home();
}
$('#scan').onclick = () => openCam();
let deep = 0; addEventListener('hashchange', () => deep++);
$('#back').onclick = () => { if (deep) { deep -= 2; history.back(); } else location.hash = ''; };
// תמונה שלא נטענה: מציגים ריבוע נקי במקום סימן שבור
document.addEventListener('error', e => { const m = e.target; if (m.tagName === 'IMG' && main.contains(m)) { const i = document.createElement('i'); i.className = 'ph'; i.innerHTML = ico('ing'); if (m.closest('.who')) { $('.wk')?.remove(); m.outerHTML = ADDPIC; } else m.replaceWith(i); } }, true);
document.addEventListener('click', e => { const d = $('#menu details[open]'); if (d && !d.contains(e.target)) d.open = false; });
addEventListener('hashchange', route); route();
if ('serviceWorker' in navigator) {
  // גרסה חדשה נכנסת לבד: בודקים בכל חזרה לאפליקציה, ומרעננים כשלא באמצע משהו
  const had = !!navigator.serviceWorker.controller; let fresh = false;
  const apply = () => { if (fresh && $('#cam').hidden && !document.querySelector('form#ed') && !$('#q')?.value && !$('#code')?.value) location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { fresh = true; apply(); } });
  addEventListener('hashchange', apply);
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
}
}
