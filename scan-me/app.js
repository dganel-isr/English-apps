{
const $ = s => document.querySelector(s), main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const VERSION = 10;
const API = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_he,product_name_en,brands,image_front_small_url,quantity,serving_quantity,categories_tags,nutriments,nova_group,additives_tags,ingredients,ingredients_text,ingredients_text_he,ingredients_analysis_tags,allergens_tags,traces_tags';

// ---- שמירה בטלפון בלבד ----
let S = { items: {}, hist: [], fav: [], alerts: [] };
try { S = { ...S, ...JSON.parse(localStorage.getItem('scanme') || '{}') }; } catch {}
const save = () => { try { localStorage.setItem('scanme', JSON.stringify(S)); } catch {} };
function remember(p) {
  S.items[p.code] = p;
  S.hist = [p.code, ...S.hist.filter(c => c !== p.code)].slice(0, 60);
  for (const c in S.items) if (!S.hist.includes(c) && !S.fav.includes(c)) delete S.items[c];
  save();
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
async function alternatives(p, sc) {
  const cats = p.cats.filter(c => c.startsWith('en:')).slice(-2).reverse(), found = new Map();
  const tries = [...cats.map(c => [c, true]), ...cats.slice(0, 1).map(c => [c, false])];
  for (const [c, il] of tries) {
    const j = await getJSON(`${API}/api/v2/search?categories_tags=${encodeURIComponent(c)}${il ? '&countries_tags=en:israel' : ''}&sort_by=nutriscore_score&page_size=50&fields=${FIELDS}`);
    for (const x of j.products || []) {
      const q = L.fromOFF(String(x.code), x), v = L.score(q).v;
      if (!q.name || v == null || v < sc + 5 || q.code === p.code || q.drink !== p.drink) continue;
      if (S.alerts.some(a => ['yes', 'trace'].includes(L.alertState(q, a)))) continue;
      if (!found.has(q.code)) found.set(q.code, { q, v, il });
    }
    if (found.size >= 3) break;
  }
  return [...found.values()].sort((a, b) => b.il - a.il || b.v - a.v).slice(0, 5);
}

// ---- תצוגה ----
const title = p => p.name || 'מוצר בלי שם';
const pic = p => p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy">` : '<i class="ph"></i>';
const chip = v => `<span class="sc ${L.band(v).k}">${v ?? '?'}</span>`;
const item = (p, note) => `<li><a class="item" href="#p/${esc(p.code)}">${pic(p)}<span><b>${esc(title(p))}</b><small>${esc([p.brand, note].filter(Boolean).join(' · '))}</small></span>${chip(L.score(p).v)}</a></li>`;
const known = a => a.map(c => S.items[c]).filter(Boolean);
const FACE = `<svg viewBox="0 0 330 230" role="img" aria-label="ברקוד מחייך"><rect x="35" y="26" width="260" height="188" rx="16" fill="#c79d00"/><rect x="28" y="18" width="260" height="188" rx="16" fill="#fff"/><g fill="#17150f">${[[46,8],[60,4],[70,12],[90,4],[100,6],[114,14],[134,4],[144,8],[160,4],[170,12],[190,6],[202,4],[212,14],[234,4],[244,8],[260,8]].map(([x, w], i) => `<rect x="${x}" y="36" width="${w}" height="${i > 2 && i < 13 ? 48 : 150}"/>`).join('')}</g><circle cx="126" cy="116" r="13" fill="#17150f"/><circle cx="196" cy="116" r="13" fill="#17150f"/><circle cx="130" cy="111" r="4" fill="#fff"/><circle cx="200" cy="111" r="4" fill="#fff"/><path d="M118 144q43 46 86 0z" fill="#d92b1c"/><path d="M8 212 322 212" stroke="#d92b1c" stroke-width="6" stroke-linecap="round"/></svg>`;

function home() {
  const h = known(S.hist).slice(0, 4);
  main.innerHTML = `<section class="hero">${FACE}<h1>מה יש בפנים?</h1><p>סורקים ברקוד של אוכל ומקבלים ציון מ-1 עד 100</p><button class="main" id="go">סריקת מוצר</button></section>
  <section><h2>אין ברקוד? מחפשים לפי שם</h2><input id="q" autocomplete="off" placeholder="למשל: במבה 25 גרם" aria-label="שם המוצר"><ul class="list" id="res"></ul><p style="margin-top:12px"><a class="btn wide" id="nobar" href="#">לא מוצאים? מצלמים את התווית</a></p></section>
  <section><h2>מקלידים את המספר שבברקוד</h2><form class="row" id="man"><input id="code" inputmode="numeric" autocomplete="off" placeholder="המספר שמתחת לברקוד" aria-label="מספר ברקוד"><button>בדיקה</button></form></section>
  ${h.length ? `<section><h2>נסרקו לאחרונה</h2><ul class="list">${h.map(p => item(p)).join('')}</ul></section>`
    : `<section><h2>רוצים לנסות בלי לסרוק?</h2><div class="row"><a class="btn" href="#p/3017620422003">נוטלה</a><a class="btn" href="#p/5449000000996">קוקה קולה</a></div></section>`}`;
  $('#go').onclick = openCam;
  $('#q').oninput = () => search('', $('#q').value);
  $('#nobar').href = '#m/98' + String(Date.now()).slice(-8);
  $('#man').onsubmit = e => { e.preventDefault(); const t = $('#code').value.replace(/\D/g, ''), c = codeOf(t) || (t.length === 6 ? L.toCode('7290000' + t) : null); c ? location.hash = 'p/' + c : toast('המספר לא תקין. בדקו שהקלדתם את כל הספרות.'); };
}

// מוצר בלי ברקוד מקבל מספר פנימי בן 10 ספרות: 99 לפי שם במאגר, 98 לתווית שצולמה
const inner = c => c.length === 10;
const foodCode = n => { let h = 7; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) % 99999989; return '99' + String(h).padStart(8, '0'); };
const gramsIn = t => { const m = String(t).match(/(?:^|[^\d*xX.])(\d{2,3})\s*(?:גרם|גר|ג|מ["״]?ל)(?![א-ת])/); return m && +m[1] >= 10 && +m[1] <= 100 ? +m[1] : null; };
let run = 0;
const open_ = c => { const h = '#p/' + c; location.hash === h ? route() : location.hash = h; };
async function product(code) {
  const my = ++run;
  let p = S.items[code];
  if (!p || p.src === 'off') {
    if (!p) main.innerHTML = '<section><h1>בודק…</h1><p>מחפש את המוצר במאגר</p></section>';
    try { p = (inner(code) ? await foods().then(l => { const f = l.find(f => foodCode(f[0]) === code); return f && { ...fromFood(f, code), moh: f[0] }; }) : await load(code)) || p; }
    catch { if (!p) { await nameOf(code); if (my === run) fail(code); return; } toast('אין חיבור, מוצג המידע השמור'); }
  }
  const nm = p?.name ? '' : await nameOf(code);
  if (my !== run) return;
  if (!p && nm) {
    // שם זהה בדיוק למזון במאגר משרד הבריאות: אין צורך לשאול
    const f = (await foods().catch(() => [])).find(x => norm(x[0]) === norm(nm));
    if (my !== run) return;
    if (f) p = { ...fromFood(f, code), name: nm, moh: f[0] };
  }
  if (!p) return missing(code);
  if (nm) p.name = nm;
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
  const p = S.items[code], name = p?.name || names[code] || '';
  const PHOTO = `<section class="soft"><h2>מצלמים את התווית</h2><p>מצלמים ישר ומקרוב את הטבלה ״סימון תזונתי״, והמספרים יתמלאו לבד.</p><label class="btn main wide">צילום התווית<input id="lab" type="file" accept="image/*" capture="environment"></label><p id="labMsg" role="status"></p></section>`;
  const FIND = `<section><h2>${name ? 'זה אחד מאלה?' : 'מחפשים לפי שם'}</h2>${name ? '<p>בוחרים את המוצר הזהה או הדומה ביותר.</p>' : ''}<input id="q" autocomplete="off" placeholder="למשל: במבה, קוטג׳ 5%" aria-label="שם המוצר"><ul class="list" id="res"></ul><p style="margin-top:14px"><a class="btn wide" id="fuder" href="https://www.fuder.co.il/foods/" target="_blank" rel="noopener noreferrer">חיפוש הערכים באתר Fuder</a></p><small>נפתח באתר שלהם. את המספרים מעתיקים ב״מילוי מהתווית״.</small></section>`;
  main.innerHTML = `<section><h1>${esc(name) || (offline ? 'אין חיבור למאגר' : 'מוצר חדש בשבילי')}</h1><p>${offline ? 'אין כרגע חיבור למאגר הרכיבים. אפשר לנסות שוב, או לקבל ציון גם בלעדיו:' : name ? 'זיהיתי את המוצר, אבל הערכים התזונתיים שלו לא במאגר. אפשר לקבל ציון באחת מהדרכים האלה:' : 'עדיין אפשר לקבל ציון, באחת מהדרכים האלה:'}</p>${offline ? '<button id="again">ניסיון נוסף</button>' : ''}</section>
  ${name ? FIND : PHOTO}${name ? PHOTO : FIND}
  <section><h2>או ממלאים ביד</h2><div class="acts"><a class="btn" href="#e/${esc(code)}">מילוי מהתווית</a><button id="re">סריקה אחרת</button></div>${inner(code) ? '' : `<p class="mut" style="margin-top:12px">ברקוד ${esc(code)}</p>`}</section>`;
  $('#re').onclick = openCam;
  if (offline) $('#again').onclick = () => product(code);
  $('#q').oninput = () => search(code, $('#q').value);
  if (name) { const q = name.replace(/\d+([.,*/x]\d+)*\s*(גר(ם|')?|ג|ג'|מ"?ל|מל|מיל|ליטר|ל|קג|ק"ג|יח(')?|g|ml)(?![א-תa-z])/gi, ' ').replace(/\s+/g, ' ').trim(); $('#q').value = q; search(code, q); }
  $('#lab').onchange = async e => {
    const f = e.target.files[0], my = run; e.target.value = ''; if (!f) return;
    const say = t => { if ($('#labMsg')) $('#labMsg').textContent = t; };
    try {
      const v = await readLabel(f, say); if (my !== run) return;
      if (Object.keys(v).filter(k => k !== 'bad').length < 2) return say('לא הצלחתי לקרוא את הטבלה. צלמו שוב, ישר, מקרוב ובלי צל או ברק.');
      scanned = { code, v }; location.hash = 'e/' + code;
    } catch { if (my === run) say('הקריאה נכשלה. בדקו את האינטרנט ונסו שוב, או מלאו ביד.'); }
  };
}
let scanned = null;

// ---- מאגר התזונה של משרד הבריאות ----
let foodsP; const foods = () => foodsP ||= getJSON('foods.json').catch(e => { foodsP = null; throw e; });
const norm = t => String(t).replace(/["'׳״`]/g, '').replace(/[^\u05d0-\u05eaa-zA-Z0-9.%]+/g, ' ').trim().toLowerCase();
// סוגים שהם כמעט תמיד אולטרה-מעובדים; המאגר עצמו לא מציין רמת עיבוד
const ULTRA = /^(חטיף|משקה קל|משקה אנרגיה|ממתק|סוכרי|נקניק|גלידה|מעדן|עוגיות|ופל|קרמבו|דגני בוקר)/;
const fromFood = (f, code) => ({ code, src: 'moh', name: f[0], brand: '', img: '', qty: '', cats: [], water: /^מים( מינרל|,|$)/.test(f[0]), drink: /^(משקה|מיץ|מים|נקטר|תה|קפה|בירה|יין|סודה)(?=[ ,]|$)/.test(f[0]), serv: null,
  n: { kcal: f[1], sugar: f[2], sat: f[3], salt: f[4] == null ? null : f[4] / 400, fiber: f[5], protein: f[6], fruit: null }, nova: ULTRA.test(f[0]) ? 4 : null, add: [], ing: [], ingText: '', al: [], tr: [], vegan: null });
// יחיד ורבים נחשבים אותה מילה: שקד ושקדים, גבינה וגבינות
const FIN = { 'ם': 'מ', 'ן': 'נ', 'ץ': 'צ', 'ף': 'פ', 'ך': 'כ' };
const stem = w => (w.length > 4 ? w.replace(/(יות|ים|ות)$/, x => x === 'יות' ? 'י' : '') : w).replace(/^(.{3,})[הת]$/, '$1').replace(/[םןץףך]$/, c => FIN[c]);
async function search(code, text) {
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
  $('#res').innerHTML = r.length ? r.map((p, i) => `<li><button class="item" data-i="${i}"><span><b>${esc(p.name)}</b></span>${chip(L.score(p).v)}</button></li>`).join('') : '<li class="mut">לא נמצא. נסו מילה אחת, או צלמו את התווית.</li>';
  $('#res').querySelectorAll('button').forEach(b => b.onclick = () => {
    const f = r[b.dataset.i], g = gramsIn(at), id = code || f.code, old = S.items[id];
    if (g) portion[id] = g;
    if (!code) { remember({ ...f, moh: f.name }); return open_(id); }
    remember(old ? { ...old, src: 'moh', moh: f.name, name: old.name || f.name, n: { ...f.n, ...Object.fromEntries(Object.entries(old.n).filter(x => x[1] != null)) } } : { ...f, name: names[code] || f.name, moh: f.name });
    open_(code);
  });
}
async function betterFoods(p, sc) {
  const g = x => x.split(',')[0].trim(), k = g(p.moh);
  return (await foods()).filter(f => g(f[0]) === k && f[0] !== p.moh).map(f => fromFood(f, p.code)).map(q => ({ q, v: L.score(q).v })).filter(x => x.v >= sc + 5).sort((a, b) => b.v - a.v).slice(0, 5);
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

function show(p, my) {
  const s = L.score(p), b = L.band(s.v), red = L.redLabels(p), n = p.n, u = p.drink ? 'מ״ל' : 'גרם';
  const al = S.alerts.map(a => [ALERTS[a], L.alertState(p, a)]);
  const yes = al.filter(a => a[1] === 'yes'), tr = al.filter(a => a[1] === 'trace'), unk = al.filter(a => a[1] === 'unknown');
  const ing = p.ing.map(i => ({ ...i, t: ING[(i.id || '').replace('en:', '')] || i.t.replace(/_/g, '') }));
  const top = ing.filter(i => i.p >= .5).slice(0, 8), hasPct = top.length > 1 || top.some(i => !i.est);
  const sw = (SWAPS.find(([r, , he]) => p.cats.some(c => r.test(c)) || (p.src !== 'off' && he?.test(p.name))) || [])[1];
  const fav = S.fav.includes(p.code), pack = packs[p.code], start = pack ? Math.max(5, Math.min(2000, pack.grams)) : portion[p.code] || p.serv || gramsIn(p.name) || (p.drink ? 250 : 50);
  main.innerHTML = `
  <section class="${b.k}"><div class="top"><div><h1>${esc(title(p))}</h1><p>${esc([p.brand, p.qty].filter(Boolean).join(' · '))}</p>${pack ? `<p>באריזה שלכם: ${pack.grams} גרם, ${pack.price.toFixed(2)} ₪</p>` : ''}</div>${p.img ? `<img src="${esc(p.img)}" alt="">` : ''}</div>
    ${s.v == null ? `<h2 style="margin-top:16px">עוד אין ציון</h2><p>במאגר חסרים: ${s.miss.join(', ')}. אפשר להשלים בקלות.</p><a class="btn main" href="#m/${esc(p.code)}">השלמת הנתונים</a>`
    : `<div class="num">${s.v}<i>מתוך 100</i></div><h2>${b.t}</h2><div class="scale"><i style="inset-inline-start:${s.v}%"></i></div><div class="ends"><span>1</span><span>100</span></div>`}</section>
  ${yes.length || tr.length ? `<section class="warn"><h2>שימו לב</h2>${yes.length ? `<p>לפי המאגר, במוצר: ${yes.map(a => a[0]).join(', ')}</p>` : ''}${tr.length ? `<p>עלול להכיל: ${tr.map(a => a[0]).join(', ')}</p>` : ''}</section>` : ''}
  ${unk.length ? `<section class="soft"><p>לא ידוע לגבי: ${unk.map(a => a[0]).join(', ')}. חובה לבדוק על האריזה.</p></section>` : ''}
  <section><div class="acts"><button class="main" id="re">סריקה נוספת</button><button id="fav">${fav ? 'הסרה מהמועדפים' : 'למועדפים'}</button><button id="share">שיתוף</button><a class="btn" href="#c/${esc(p.code)}">השוואה</a></div></section>
  ${red.length ? `<section><h2>סימון אדום</h2><div class="reds">${red.map(r => `<b>${r}<br>בכמות גבוהה</b>`).join('')}</div><small>חושב לפי ספי משרד הבריאות ל-100 ${u}</small></section>` : ''}
  <section class="soft"><h2>במקום זה, בריא יותר</h2>${sw ? `<ul class="swap">${sw.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}<div id="alt">${s.v == null ? (sw ? '' : '<p>אחרי שיהיה ציון אפשר יהיה להשוות למוצרים דומים.</p>') : '<p>מחפש מוצרים דומים עם ציון גבוה יותר…</p>'}</div></section>
  ${s.why.length ? `<section><h2>איך יצא הציון</h2><p class="mut">מתחילים מ-100, מורידים ומוסיפים</p>${s.why.map(w => `<div class="why"><span>${esc(w.t)}</span><b>${w.d ? (w.d > 0 ? '+' : '−') + Math.abs(w.d) : ''}</b></div>`).join('')}${p.nova == null ? '<small>רמת העיבוד של המוצר לא ידועה ולא נכללה.</small>' : ''}</section>` : ''}
  <section><h2>הרכיבים והכמויות</h2>${hasPct ? top.map(i => `<div class="bar"><div><span>${esc(i.t)}</span><span>${i.est ? 'בערך ' : ''}${i.p < 10 ? +i.p.toFixed(1) : Math.round(i.p)}%</span></div><u style="width:${Math.min(100, i.p)}%"></u></div>`).join('') + (top.some(i => i.est) ? '<small>״בערך״: הערכה של המאגר לפי סדר הרכיבים, לא נתון של היצרן.</small>' : '') : ing.length ? `<ul class="swap">${ing.map(i => `<li>${esc(i.t)}</li>`).join('')}</ul><small>הרכיבים מסודרים מהכמות הגדולה לקטנה.</small>` : '<p>רשימת הרכיבים חסרה במאגר.</p>'}
    ${p.ingText && hasPct ? `<details ${ing.every(i => i.p != null) ? "" : "open"}><summary>הרשימה המלאה</summary><p dir="auto">${esc(p.ingText.replace(/_/g, ''))}</p></details>` : ''}
    ${p.add.length ? `<details open><summary>תוספי מזון (${p.add.length})</summary>${p.add.map(a => `<div class="why"><span>${esc(ADD[a] || 'תוסף מאושר, אין לי הסבר עליו')}</span><b>E${esc(a)}</b></div>`).join('')}</details>` : ''}</section>
  ${n.kcal != null || n.sugar != null ? `<section class="soft"><h2>כמה אוכלים?</h2><label for="amt"><b id="amtT"></b></label><input type="range" id="amt" min="5" max="${Math.max(500, start)}" step="${pack ? 1 : 5}" value="${start}"><div class="acts" style="margin-bottom:14px"><button type="button" id="by100">ל-100 ${u}, כמו בתווית</button>${start !== 100 ? `<button type="button" id="byStart">${start} ${u}</button>` : ''}</div><div class="fact" id="fact"></div><div class="cubes" id="cubes" aria-hidden="true"></div><p id="per" style="font-weight:500"></p><small>כפית סוכר היא כ-4 גרם. אחוז הנתרן הוא מתוך 2,000 מ״ג ליום למבוגר, לפי ארגון הבריאות העולמי.</small></section>` : ''}
  <section><p class="mut">${p.src === 'off' ? 'הנתונים מהמאגר הפתוח <a href="' + API + '/product/' + esc(p.code) + '">Open Food Facts</a>, שמתנדבים ממלאים, ויכולות להיות בו טעויות.' : p.src === 'moh' ? 'הערכים התזונתיים ממאגר התזונה הלאומי של משרד הבריאות, עבור ״' + esc(p.moh) + '״. ייתכן הבדל קטן מהאריזה שלכם.' : 'הנתונים מולאו מהתווית.'} הציון הוא חישוב של האפליקציה ולא ייעוץ רפואי. באלרגיה קובע רק מה שכתוב על האריזה.</p><div class="acts"><a class="btn" href="#e/${esc(p.code)}">תיקון הנתונים</a>${inner(p.code) ? '' : `<a class="btn" href="https://scouthealthapp.com/p/${esc(p.code)}" target="_blank" rel="noopener noreferrer">בדיקה גם ב-Scout</a>`}</div></section>`;

  $('#re').onclick = openCam;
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
  if (p.moh && !p.cats.length) return betterFoods(p, s.v).then(r => alt(r.length ? `<ul class="list">${r.map(x => `<li class="item"><span><b>${esc(x.q.name)}</b></span>${chip(x.v)}</li>`).join('')}</ul>` : '<p>לא נמצא מוצר דומה עם ציון גבוה יותר.</p>')).catch(() => alt('<p>לא הצלחתי לחפש מוצרים דומים כרגע.</p>'));
  if (!p.cats.length) return alt(sw ? '' : '<p>סוג המוצר לא ידוע, אז אי אפשר לחפש דומים.</p>');
  alternatives(p, s.v).then(r => {
    r.forEach(x => altCache[x.q.code] = x.q);
    alt(r.length ? `<ul class="list">${r.map(x => item(x.q, x.il ? '' : 'לא בטוח שנמכר בישראל')).join('')}</ul>` : '<p>לא נמצא במאגר מוצר דומה עם ציון גבוה יותר.</p>');
  }).catch(() => alt('<p>לא הצלחתי לחפש מוצרים דומים כרגע.</p>'));
}
const altCache = {};

function edit(code) {
  const p = S.items[code] ? { ...S.items[code] } : { code, name: names[code] || '', brand: '', img: '', qty: '', cats: [], n: {}, nova: null, add: [], ing: [], ingText: '', al: [], tr: [], vegan: null, serv: null, drink: false };
  const got = scanned?.code === code ? scanned.v : null; scanned = null;
  if (got) { const { na, bad, ...g } = got; p.n = { ...p.n, ...g, ...(na == null ? {} : { salt: na / 400 }) }; }
  const n = p.n, r = v => v == null ? '' : +(+v).toFixed(2);
  const F = [['kcal', 'קלוריות', r(n.kcal)], ['sugar', 'סוכרים (גרם)', r(n.sugar)], ['sat', 'שומן רווי (גרם)', r(n.sat)], ['na', 'נתרן (מ״ג)', n.salt == null ? '' : Math.round(n.salt * 400)], ['fiber', 'סיבים (גרם), לא חובה', r(n.fiber)], ['protein', 'חלבון (גרם), לא חובה', r(n.protein)]];
  main.innerHTML = `<section><h1>מהתווית</h1>${got ? '<p><b>קראתי את התווית. בדקו כל מספר מול האריזה</b>, כי הקריאה יכולה לטעות. שדה ריק צריך להשלים.</p>' + (got.bad ? '<p class="note">לא הצלחתי לאמת את המספרים מול הקלוריות. ייתכן שאחד מהם נקרא לא נכון.</p>' : '') : ''}<p>המספרים מהעמודה של 100 גרם או 100 מ״ל. באבקה להכנה, כמו פודינג, עדיף להעתיק מהעמודה של 100 גרם <b>מוכן</b>.</p><form id="ed"><label class="f">שם המוצר<input id="e_name" required value="${esc(p.name)}"></label>
  <label class="f">סוג<select id="e_drink"><option value="">אוכל</option><option value="1" ${p.drink ? 'selected' : ''}>שתייה</option></select></label>
  <div class="two">${F.map(([k, t, v], i) => `<label class="f">${t}<input id="e_${k}" type="number" inputmode="decimal" min="0" max="${k === 'na' ? 40000 : k === 'kcal' ? 900 : 100}" step="any" ${i < 4 ? 'required' : ''} value="${v}"></label>`).join('')}</div>
  <label class="f">רכיבים, מופרדים בפסיקים<textarea id="e_ing" rows="4">${esc(p.ingText)}</textarea></label><button class="main">חישוב ציון</button></form></section>`;
  $('#ed').onsubmit = e => {
    e.preventDefault();
    const v = k => L.num($('#e_' + k).value), t = $('#e_ing').value.trim(), same = t === p.ingText;
    remember({ ...p, src: 'me', name: $('#e_name').value.trim(), drink: !!$('#e_drink').value, water: false, ingText: t,
      n: { ...n, kcal: v('kcal'), sugar: v('sugar'), sat: v('sat'), salt: v('na') / 400, fiber: v('fiber'), protein: v('protein') },
      ...(same ? {} : { ing: L.splitIngredients(t), add: L.enums(t), nova: null, vegan: null }) });
    location.replace('#p/' + code);
  };
}

function history_() {
  const f = known(S.fav), h = known(S.hist);
  main.innerHTML = `<section><h1>המוצרים שלי</h1>${f.length ? `<h2>מועדפים</h2><ul class="list">${f.map(p => item(p)).join('')}</ul>` : ''}</section><section><h2>היסטוריה</h2>${h.length ? `<ul class="list">${h.map(p => item(p)).join('')}</ul><br><button id="clr">ניקוי היסטוריה</button>` : '<p>עוד לא סרקתם כלום.</p>'}</section>`;
  const c = $('#clr');
  if (c) c.onclick = () => { if (c.dataset.s) { S.hist = []; for (const k in S.items) if (!S.fav.includes(k)) delete S.items[k]; save(); history_(); } else { c.dataset.s = 1; c.textContent = 'ללחוץ שוב כדי למחוק'; } };
}
function settings() {
  main.innerHTML = `<section><h1>התראות</h1><p>מה לסמן לכם באדום כשסורקים מוצר?</p>${Object.entries(ALERTS).map(([k, t], i) => `<label class="chk"><input type="checkbox" id="al${i}" value="${k}" ${S.alerts.includes(k) ? 'checked' : ''}>${t}</label>`).join('')}</section><section class="soft"><p>המאגר לא תמיד מלא. אם יש אלרגיה, חייבים לקרוא גם את האריזה.</p><small>הבחירות והסריקות נשמרות רק בטלפון הזה. גרסה ${VERSION}</small></section>`;
  main.querySelectorAll('.chk input').forEach(i => i.onchange = () => { S.alerts = [...main.querySelectorAll('.chk input:checked')].map(x => x.value); save(); });
}
function compare(a, b) {
  const A = S.items[a];
  if (!A) return location.replace('#p/' + a);
  const B = S.items[b];
  if (!B) {
    const o = known([...new Set([...S.fav, ...S.hist])]).filter(p => p.code !== a);
    main.innerHTML = `<section><h1>מול מה להשוות?</h1><p>${esc(title(A))} מול:</p>${o.length ? `<ul class="list">${o.map(p => item(p).replace('#p/', `#c/${esc(a)}/`)).join('')}</ul>` : '<p>צריך לסרוק עוד מוצר אחד, ואז לחזור לכאן.</p><button class="main" id="re">סריקת מוצר</button>'}</section>`;
    if ($('#re')) $('#re').onclick = openCam;
    return;
  }
  const rows = [['ציון', p => L.score(p).v, 1], ['קלוריות', p => p.n.kcal, 0], ['סוכר (גרם)', p => p.n.sugar, 0], ['שומן רווי (גרם)', p => p.n.sat, 0], ['נתרן (מ״ג)', p => p.n.salt == null ? null : p.n.salt * 400, 0], ['סיבים (גרם)', p => p.n.fiber, 1], ['חלבון (גרם)', p => p.n.protein, 1], ['תוספי מזון', p => p.ing.length ? p.add.length : null, 0]];
  const f = v => v == null ? '?' : v >= 20 ? Math.round(v) : +v.toFixed(1);
  main.innerHTML = `<section><h1>מי מנצח?</h1><table><tr><th></th><th>${esc(title(A))}</th><th>${esc(title(B))}</th></tr>${rows.map(([t, g, hi]) => { const x = g(A), y = g(B), w = x == null || y == null || f(x) === f(y) ? 0 : (x > y) === !!hi ? 1 : 2; return `<tr><td>${t}</td><td class="${w === 1 ? 'win' : ''}">${f(x)}</td><td class="${w === 2 ? 'win' : ''}">${f(y)}</td></tr>`; }).join('')}</table><p class="mut">ל-100 גרם או 100 מ״ל. המספר המודגש הוא הטוב יותר.</p></section>`;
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
function hit(c) { navigator.vibrate?.(60); closeCam(); open_(c); }
const say = t => $('#camMsg').textContent = t;
function stopCam() { camRun++; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; $('#video').srcObject = null; }
function closeCam() { stopCam(); $('#cam').hidden = true; }
async function openCam() {
  stopCam();
  const my = camRun, v = $('#video');
  $('#cam').hidden = false; $('#torch').hidden = $('#zoom').hidden = $('#lens').hidden = true; say('פותח מצלמה…');
  phone(); lib().catch(() => {});
  try {
    const st = await navigator.mediaDevices.getUserMedia({ video: { ...(camId ? { deviceId: { exact: camId } } : { facingMode: 'environment' }), width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (my !== camRun) return st.getTracks().forEach(t => t.stop());
    stream = st; v.srcObject = st; await v.play();
    if (my !== camRun) return;
    say('כוונו את הקווים לתוך המסגרת, במרחק של כ-15 ס״מ');
    const tr = st.getVideoTracks()[0], cap = tr.getCapabilities?.() || {}, set = {};
    const apply = o => { Object.assign(set, o); return tr.applyConstraints({ advanced: [{ ...set }] }).catch(() => {}); };
    if (cap.focusMode?.includes('continuous')) await apply({ focusMode: 'continuous' });
    if (cap.torch) { $('#torch').hidden = false; $('#torch').onclick = () => apply({ torch: !set.torch }); }
    if (cap.zoom?.max >= 2) { $('#zoom').hidden = false; $('#zoom').textContent = 'זום 2×'; $('#zoom').onclick = () => { const z = set.zoom === 2 ? Math.max(1, cap.zoom.min) : 2; apply({ zoom: z }); $('#zoom').textContent = z === 2 ? 'זום 1×' : 'זום 2×'; }; }
    const back = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && !/front|user|קדמית|selfie/i.test(d.label));
    if (my !== camRun) return;
    if (back.length > 1) { $('#lens').hidden = false; $('#lens').onclick = () => { const i = back.findIndex(d => d.deviceId === tr.getSettings().deviceId); camId = back[(i + 1) % back.length].deviceId; openCam(); }; }
    const t0 = Date.now(); let n = 0, last = '', tip = false, bad = 0;
    const tick = async () => {
      if (my !== camRun) return;
      if (v.videoWidth) try {
        // רוב הפעמים רק המסגרת, ומדי פעם כל התמונה
        const full = ++n % 6 === 3, c = full ? draw(v, 0, 0, v.videoWidth, v.videoHeight, 1600) : draw(v, ...inFrame(v), 1600);
        const r = n % 2 || full ? await read(c) : await readSharp(c, SHARP[(n / 2) % 3]);
        if (my !== camRun) return;
        bad = 0;
        // שתי קריאות זהות, כדי לא לפתוח מוצר לא נכון
        if (r.length) { if (r.includes(last)) return hit(last); last = r[0]; }
      } catch { if (++bad === 5) say('הסורק לא נטען. בדקו את האינטרנט, או הקלידו את המספר.'); }
      if (!tip && !bad && Date.now() - t0 > 8000) { tip = true; say('לא נקלט? הרחיקו קצת, הדליקו אור, או לחצו על ״צילום״.'); }
      timer = setTimeout(tick, 60);
    };
    tick();
  } catch (e) {
    if (my !== camRun) return;
    if (camId) { camId = ''; return openCam(); }
    say(e.name === 'NotAllowedError' ? 'אין הרשאה למצלמה. אשרו אותה בהגדרות הדפדפן, או לחצו על ״צילום״.' : 'המצלמה לא נפתחה. לחצו על ״צילום״ וצלמו את הברקוד.');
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
$('#photo').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  stopCam(); $('#cam').hidden = false; const my = camRun; say('קורא את התמונה…');
  let c = null, err = false;
  try { c = await readPhoto(f); } catch { err = true; }
  if (my !== camRun) return;
  if (c) return hit(c);
  say(err ? 'לא הצלחתי לפתוח את התמונה. נסו שוב.' : 'לא מצאתי ברקוד. צלמו שוב, חד ומואר, או סגרו והקלידו את המספר.');
};
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { stopCam(); say('המצלמה נעצרה. לחצו על ״צילום״, או סגרו ונסו שוב.'); } });

function route() {
  run++; closeCam(); scrollTo(0, 0);
  const [v, a, b] = location.hash.slice(1).split('/'), ok = /^\d{8,14}$/;
  if (v === 'p' && ok.test(a)) { if (altCache[a] && !S.items[a]) S.items[a] = altCache[a]; return product(a); }
  if (v === 'm' && ok.test(a)) return missing(a);
  if (v === 'e' && ok.test(a)) return edit(a);
  if (v === 'c' && ok.test(a)) return compare(a, ok.test(b) ? b : '');
  if (v === 'history') return history_();
  if (v === 'settings') return settings();
  home();
}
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
