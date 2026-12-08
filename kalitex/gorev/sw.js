// KaliteX Görev — Service Worker
//
// Yalnızca bu uygulamanın kendi dosyalarını (sayfa, simgeler, yazı tipi) saklar; telefonda internet yokken
// uygulama yine açılır. Veriler (Supabase) burada saklanmaz: uygulama son görev listesini kendisi IndexedDB'de tutar.
//
// KaliteX ile aynı sitede (thevanerr.github.io) durur ama KaliteX'e, KaliteX Ekip'e ve Pano'ya DOKUNMAZ:
//   • yalnızca adı 'kalitex-gorev-' ile başlayan eski önbellekleri siler
//     (KaliteX'in önbelleği 'kalitex-vNN', Ekip'inki 'kalitex-ekip-vN', Pano'nunki 'kalitex-pano-vN')
//   • yalnızca kendi klasöründeki (/kalitex-gorev/) dosyalara karışır; /KaliteX/ isteklerine dokunmaz
//   • önbellekten okurken yalnızca kendi önbelleğine bakar
const CACHE = 'kalitex-gorev-v1'; // index.html içindeki GOREV_SURUM ile AYNI olmalı — her yayında ikisi birlikte artırılır
const ON_EK = 'kalitex-gorev-';
const DOSYALAR = ['./', './index.html', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png'];
const FONT = 'https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;800;900&display=swap';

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
  // Supabase, KaliteX ve diğer her şey: hiç karışma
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
