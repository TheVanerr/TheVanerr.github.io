/* Sipariş sayfasının hizmet çalışanı (PWA): program dosyaları cihazda saklanır, bağlantı yokken de sayfa açılır.
   Önce ağ: internet varken yeni sürüm gelir ve saklanır; ağ yoksa ya da geç kalırsa saklanan.
   Sayfa DOCX'in dosyalarını da kullanır (/docx/): yalnız bu sayfanın istekleri buradan geçer, DOCX'in kendisi etkilenmez.
   Siparişler ve giriş (supabase.co) buradan geçmez, saklanmaz. Önbellek adı "siparis-program-" ile başlar; başka uygulamanınki silinmez. */
const CACHE = 'siparis-program-v1';
const PREFIX = 'siparis-program-';
const NETWORK_WAIT = 4000;

// index.html'in istediği her dosya (apps/warrantyx/test/siparis.test.js karşılaştırır); PDF yazı tipi ilk PDF'te saklanır
const FILES = [
  './',
  'manifest.webmanifest',
  'simge/simge-32.png',
  'simge/simge-180.png',
  '/docx/apps/warrantyx/codes/belge.css',
  '/docx/apps/warrantyx/codes/ce.css',
  '/docx/ortak/tema.css',
  '/docx/kabuk/kabuk.css',
  'siparis.css',
  '/docx/ortak/dolfin.png',
  '/docx/kabuk/simgeler.js',
  '/docx/apps/warrantyx/ortak/wx-db.js',
  '/docx/apps/warrantyx/assets/gomulu-gorsel.js',
  '/docx/apps/warrantyx/codes/kayit.js',
  '/docx/apps/warrantyx/codes/metin.js',
  '/docx/apps/warrantyx/codes/belge.js',
  '/docx/apps/warrantyx/codes/ce.js',
  '/docx/apps/warrantyx/codes/pdf.js',
  '/docx/apps/warrantyx/codes/pdf-dom.js',
  'siparis.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // no-cache: sunucuya sorulur; değişmeyen dosya için yalnız 304 gelir, sayfanın az önce indirdiği dosya yeniden inmez
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function fromNetwork(request, cache) {
  // GitHub Pages dosyaları tarayıcıya 10 dakika saklatır (max-age=600); fetch(request) bu süre içinde sunucuya
  // sormadan eski dosyayı verirdi. Program dosyası her seferinde sunucuya sorulur (değişmediyse 304, veri inmez).
  // Sayfanın kendisi (navigate) olduğu gibi istenir: yeniden yüklemede tarayıcı zaten sorar.
  const response = await fetch(request.mode === 'navigate' ? request : new Request(request.url, { cache: 'no-cache', credentials: 'same-origin' }));
  if (response.ok && response.type === 'basic') {
    // Sayfa hep './' adıyla saklanır: Google dönüşünde adreste oturum anahtarı vardır, önbelleğe girmesin
    await cache.put(request.mode === 'navigate' ? './' : request, response.clone());
  }
  return response;
}

async function respond(event) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  const network = fromNetwork(request, cache);
  // Ağ cevabı geç kalsa da gelince saklanır
  event.waitUntil(network.then(() => {}, () => {}));
  const late = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT, null));
  const fresh = await Promise.race([network.catch(() => null), late]);
  if (fresh && fresh.ok) return fresh;
  // Sayfa açılışı adresteki ek bilgiden bağımsız olarak saklanan ana sayfayla karşılanır
  const saved = request.mode === 'navigate'
    ? await cache.match('./') || await cache.match(request, { ignoreSearch: true })
    : await cache.match(request, { ignoreSearch: true });
  // Saklanan yoksa ağın cevabı (hata sayfası da) olduğu gibi verilir
  return saved || fresh || network;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !/^\/(siparis|docx)\//.test(url.pathname)) return;
  event.respondWith(respond(event));
});
