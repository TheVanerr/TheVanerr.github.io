// KaliteX Pano — Service Worker
//
// Yalnızca bu uygulamanın kendi dosyalarını (sayfa, simgeler, yazı tipi) saklar. Hiçbir veri (form, fotoğraf,
// Supabase yanıtı) burada saklanmaz: pano verileri yalnızca giriş yapılıyken sayfanın kendi IndexedDB'sinde
// tutar ve çıkışta siler.
//
// KaliteX ve KaliteX Ekip ile aynı sitede (thevanerr.github.io) durur ama onlara DOKUNMAZ:
//   • yalnızca adı 'kalitex-pano-' ile başlayan eski önbellekleri siler
//   • yalnızca kendi klasöründeki (/kalitex-pano/) dosyalara karışır; /KaliteX/ ve /kalitex-ekip/ isteklerine dokunmaz
//   • önbellekten okurken yalnızca kendi önbelleğine bakar
const CACHE = 'kalitex-pano-v2'; // index.html içindeki PANO_SURUM ile AYNI olmalı — her yayında ikisi birlikte artırılır
const ON_EK = 'kalitex-pano-';
const DOSYALAR = ['./', './index.html', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png'];
const FONT = 'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900&display=swap';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(async c => {
    await c.addAll(DOSYALAR.map(u => new Request(u, { cache: 'no-cache' })));
    try { const r = await fetch(FONT, { mode: 'cors' }); if (r.ok) await c.put(FONT, r); } catch (e) { /* yazı tipi sonra gelir */ }
  }));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(k => Promise.all(k.filter(x => x.startsWith(ON_EK) && x !== CACHE).map(x => caches.delete(x))))
      .then(() => self.clients.claim())
  );
});

const kendiOnbellek = istek => caches.open(CACHE).then(c => c.match(istek, { ignoreSearch: true }));

self.addEventListener('fetch', event => {
  const q = event.request;
  if (q.method !== 'GET') return;
  const u = new URL(q.url);

  // Yazı tipi: önce önbellek
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    event.respondWith(caches.open(CACHE).then(c => c.match(q).then(v => v || fetch(q).then(r => {
      if (r.ok || r.type === 'opaque') c.put(q, r.clone());
      return r;
    }))));
    return;
  }
  // Supabase, KaliteX ve diğer her şey: hiç karışma (veri asla önbelleğe girmez)
  if (u.origin !== self.location.origin) return;
  const kapsam = new URL(self.registration.scope).pathname;
  if (!u.pathname.startsWith(kapsam)) return;

  // Kendi dosyalarımız: önce ağ (yeni sürüm hemen gelsin), internet yoksa önbellek
  const ag = q.mode === 'navigate'
    ? fetch(q.url, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(q, { cache: 'no-cache' });
  event.respondWith(
    ag.then(r => {
      if (r.ok && !r.redirected) { const k = r.clone(); caches.open(CACHE).then(c => c.put(q, k)); }
      return r;
    }).catch(() => kendiOnbellek(q).then(v => v || (q.mode === 'navigate' ? kendiOnbellek('./index.html') : Response.error())))
  );
});

// Sayfa sürüm sorarsa
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'surum' && event.ports && event.ports[0]) event.ports[0].postMessage(CACHE);
});
