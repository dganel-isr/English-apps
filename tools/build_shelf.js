// בונה את scan-me/shelf.txt מתוך הקובץ הפתוח של Open Food Facts (ODbL).
// קלט: שורות של ישראל בלבד, אחרי הסינון הזה:
// curl -s https://openfoodfacts-ds.s3.eu-west-3.amazonaws.com/en.openfoodfacts.org.products.csv.gz | zcat | awk -F'\t' -v OFS='\t' \
//  'NR==1||$1~/^0*729/||$41~/israel/{print $1,$11,$14,$19,$23,$41,$43,$56,$60,$83,$84,$90,$94,$131,$147,$151,$155,$195}' > il.tsv
// הרצה: node tools/build_shelf.js il.tsv
const fs = require('fs'), path = require('path'), A = path.join(__dirname, '../scan-me/'), L = require(A + 'logic.js'), { imgUrl } = require(A + 'shelf.js');
const names = new Map(fs.readFileSync(A + 'names.txt', 'utf8').split('\n').filter(Boolean).map(l => l.split('\t')));
const KEEP = /^en:(yogurts|milks|cheeses|breads|breakfast-cereals|snacks|beverages|biscuits|sweet-spreads|chocolates|sodas|energy-drinks|candies|puffed.*|waters|juices.*|ice-creams.*|sausages|prepared-meats|desserts|crisps|cakes)$/;
const DRINK = ['en:beverages', 'en:waters', 'en:sodas', 'en:fruit-juices', 'en:energy-drinks'], he = t => /[א-ת]/.test(t), one = t => t.replace(/[\t\r\n]+/g, ' ').trim();
const ingr = [];
const num = (v, max) => v === '' || !isFinite(+v) || +v < 0 || +v > max ? null : +(+v).toFixed(2), out = []; let bad = 0;
for (const l of fs.readFileSync(process.argv[2], 'utf8').split('\n').slice(1)) {
  const f = l.split('\t'); if (f.length !== 18) continue;
  const raw = f[0].replace(/^0+/, ''), code = L.toCode(raw.padStart(raw.length > 8 ? 13 : 8, '0')); if (!code) continue;
  const m = (f[10].match(/front_([a-z]{2}\.\d+)\.200\.jpg$/) || [])[1] || '', shop = names.get(code) || '', name = one(he(f[1]) ? f[1] : shop || f[1]); if (!name) continue;
  if (m && imgUrl(code, m) !== f[10]) { bad++; continue; }
  const cats = f[4].split(',').filter(Boolean), v = [num(f[11], 900), num(f[13], 100), num(f[12], 100), num(f[16], 100), num(f[14], 100), num(f[15], 100)];
  // ערכים שלא מסתדרים עם הקלוריות הם טעות הקלדה במאגר
  if (v[0] != null && (v[1] || 0) * 3.4 + (v[5] || 0) * 3.4 + (v[2] || 0) * 8 > v[0] * 1.25 + 25) v.fill(null);
  const ok = v.slice(0, 4).every(x => x != null); if (!m && !ok) continue;
  // רשימת רכיבים נקייה בלבד: עברית או אנגלית, בלי טקסט שנסרק בטעות מכל התווית
  const txt = one(f[6].replace(/&quot;/g, '"').replace(/&[a-z]+;/g, ' ').replace(/_/g, '')).replace(/^(רכיבים|ingredients)\s*:?\s*/i, ''), li = L.splitIngredients(txt);
  const en = (txt.match(/\b(sugar|salt|water|oil|flour|milk|wheat|and|acid|natural|flavou?r|extract)\b/gi) || []).length, heb = (txt.match(/[א-ת]/g) || []).length;
  if (txt.length > 5 && txt.length < 700 && li.length <= 45 && li.every(x => x.t.length < 160) && !/קלוריות|ערך תזונתי|סימון תזונתי|calories|nutrition/i.test(txt) && !/[\u0600-\u06ff\u0400-\u04ff]/.test(txt) && (heb > txt.length * .4 || en >= 2 && !/[àâçéèêëîïôûùäöüßñ]/i.test(txt))) ingr.push(code + '\t' + txt);
  const ing = L.splitIngredients(f[6]), add = [...new Set([...f[7].matchAll(/e(\d{3,4})/g)].map(x => x[1]))], at = ing.findIndex(i => L.SUGARS.test(L.ingKey(i)));
  const nova = L.processing({ nova: +f[8] || null, ing, add, cats }).v;
  out.push([code, name, one(f[3].split(',')[0]), one(f[2]).slice(0, 18), m, ...v.map(x => x ?? ''), nova ?? '', add.join(','), at >= 0 && at < 3 ? at : '', [...new Set(cats.filter(c => KEEP.test(c)))].map(c => c.slice(3)).join(','), cats.some(c => DRINK.includes(c)) ? 1 : ''].join('\t'));
}
const uniq = [...new Map(out.map(l => [l.split('\t')[0], l])).values()].sort();
fs.writeFileSync(A + 'shelf.txt', uniq.join('\n') + '\n'); const has = new Set(uniq.map(l => l.split('\t')[0])), iu = [...new Map(ingr.map(l => [l.split('\t')[0], l])).values()].filter(l => has.has(l.split('\t')[0])).sort();
fs.writeFileSync(A + 'ingr.txt', iu.join('\n') + '\n'); console.log(iu.length, 'ingredient lists');
console.log(uniq.length, 'rows; url mismatch', bad);
