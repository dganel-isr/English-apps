// קבצי האפליקציה: רשת קודם, ומטמון כשאין אינטרנט
const C = 'scanme-20', FILES = ['./', 'style.css', 'logic.js', 'data.js', 'label.js', 'explain.js', 'shelf.js', 'shelf.txt', 'ingr.txt', 'foods.json', 'app.js', 'manifest.webmanifest', 'green-192.png', 'lib/zxing.js', 'lib/zxing_reader.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('scanme-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // no-cache: תמיד לשאול את השרת אם יש גרסה חדשה
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(e.request, k))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
