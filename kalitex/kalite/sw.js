// KaliteX Service Worker — v9
// Strateji:
//   - kalite.html + manifest.json + ikonlar: Network-first (her zaman güncel gelir)
//   - CDN (Tailwind, Lucide, Fonts): Cache-first
//   - Supabase REST API: Network-first, offline'da cache'den dön

  // Sürüm: kalite.html içindeki KX_SURUM ile AYNI olmalı — her yayında ikisi birlikte artırılır
  const CACHE = 'kalitex-v36';

const LOCAL_ASSETS = [
  './',
  './kalite.html',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './img/sonel-pat-820.webp',
  './img/uni-t-ut139c.webp',
  './img/uni-t-ut363.webp',
  './img/uni-t-ut201plus.webp',
  './img/uni-t-ut306a.webp',
  './img/uni-t-ut353.webp',
  './img/testo-860i.webp',
];

const CDN_ASSETS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdn.jsdelivr.net/npm/lucide@0.263.0/dist/umd/lucide.min.js',
  'https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;800;900&display=swap',
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
  // Form raporu (PDF + Excel): çevrimdışı da üretilebilsin
  'https://cdnjs.cloudflare.com/ajax/libs/pdfmake/0.2.12/pdfmake.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdfmake/0.2.12/vfs_fonts.js',
  'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
];

// ── Kurulum ─────────────────────────────────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(async cache => {
      await cache.addAll(LOCAL_ASSETS);
      await Promise.allSettled(
        CDN_ASSETS.map(url =>
          fetch(url, { mode: 'cors' })
            .then(r => { if (r.ok || r.type === 'opaque') cache.put(url, r); })
            .catch(() => null)
        )
      );
    })
  );
  self.skipWaiting();
});

// ── Etkinleştirme ────────────────────────────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// ── Fetch ────────────────────────────────────────────────────────────────────
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = request.url;

  // Supabase AUTH — her zaman network (offline'da login zaten olmaz, session localStorage'da)
  if (url.includes('supabase.co/auth/')) return;
  // Fotoğraflar (Supabase Storage) — uygulama kendisi IndexedDB'de tutar, SW önbelleğe almaz
  if (url.includes('supabase.co/storage/')) return;
  // Google API'leri (Drive dosya listeleri, OAuth) — asla önbellekten dönmemeli
  if (url.includes('www.googleapis.com/') || url.includes('accounts.google.com/o/') || url.includes('oauth2.googleapis.com')) return;

  // Supabase REST — network-first, offline'da cache'den dön
  if (url.includes('supabase.co')) {
    event.respondWith(
      fetch(request)
        .then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then(c => c.put(request, clone));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // kalite.html, manifest ve ikonlar — network-first: her zaman güncel gelsin
  if (url.endsWith('/kalite.html') || url.endsWith('/KaliteX/') || url.endsWith('/KaliteX')
      || url.endsWith('/manifest.json') || url.endsWith('/icon-192.png') || url.endsWith('/icon-512.png') || url.endsWith('/icon.svg')) {
    // cache: 'no-cache' → tarayıcının HTTP önbelleği yerine sunucuya sorar (ETag ile, değişmediyse 304).
    // GitHub Pages sayfayı 10 dk önbellekliyor; bu olmadan yeni sürüm gecikmeli geliyordu.
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then(c => c.put(request, clone));
          }
          return res;
        })
        .catch(() => caches.match('./kalite.html'))
    );
    return;
  }

  // Diğer her şey (SVG, manifest, CDN, fontlar): cache-first, dinamik cache
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;

      return fetch(request).then(res => {
        // Başarılı yanıtları ve opaque (no-cors font) yanıtları cache'le
        if (res.ok || res.type === 'opaque') {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(request, clone));
        }
        return res;
      }).catch(() => {
        // Sayfa navigasyonunda offline fallback — ana sayfayı döndür
        if (request.mode === 'navigate') {
          return caches.match('./kalite.html');
        }
      });
    })
  );
});

// ── Sürüm sorgusu: sayfa, yeni SW devreye girince kendisi eski mi diye sorar ──
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'surum' && event.ports && event.ports[0]) event.ports[0].postMessage(CACHE);
});

// ── Arkaplan sync ────────────────────────────────────────────────────────────
self.addEventListener('sync', event => {
  if (event.tag === 'sync-forms') event.waitUntil(syncPendingForms());
});

async function syncPendingForms() {
  console.log('[KaliteX SW] Bekleyen formlar kontrol ediliyor...');
}
