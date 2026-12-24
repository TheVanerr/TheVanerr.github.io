/* DOCX kabuğu (service worker): kabuk, ortak tema, DocumentX ve SoftwareX dosyaları internet yokken de açılır.
   Yalnız DOSYALAR listesindekilere karışır (önce ağ, yoksa saklanan); uygulamaların kendi service worker'ları
   kendi klasörlerini yönetir. Yayında liste ve sürüm araclar/site-hazirla.mjs ile yazılır. */
const SURUM = 'gelistirme';
const ONEK = 'docx-kabuk-';
const ONBELLEK = ONEK + SURUM;
const DOSYALAR = ['index.html', 'manifest.webmanifest', 'ortak/tema.css', 'ortak/dolfin.png', 'kabuk/kabuk.css', 'kabuk/kabuk.js', 'kabuk/makine-cekirdek.js', 'kabuk/makine.js', 'kabuk/denetim-cekirdek.js', 'kabuk/sema-cekirdek.js', 'kabuk/denetim-belgeler.js', 'kabuk/duzelt-cekirdek.js', 'kabuk/karsilastir.js', 'kabuk/simge.svg', 'kabuk/simgeler.js', 'kabuk/gezinti.js'];
const LISTE = new Set(DOSYALAR);
const KAPSAM = new URL(self.registration.scope).pathname;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(ONBELLEK);
    // Kurulumda yalnız kabuk saklanır; DocumentX ve SoftwareX dosyaları (apps/) her güncellemede baştan inmesin diye
    // kullanıldıkça saklanır (aşağıdaki fetch). no-cache: değişmeyen dosya için yalnız 304 gelir.
    await Promise.all(DOSYALAR.filter((f) => !f.startsWith('apps/')).map((f) => c.add(new Request(f, { cache: 'no-cache' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Yalnız DOCX kabuğunun eski önbellekleri silinir; aynı sitedeki diğer uygulamalarınkine dokunulmaz
    for (const ad of await caches.keys()) if (ad.startsWith(ONEK) && ad !== ONBELLEK) await caches.delete(ad);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin || !u.pathname.startsWith(KAPSAM)) return;
  let yol = u.pathname.slice(KAPSAM.length);
  try { yol = decodeURIComponent(yol); } catch { return; }
  if (yol === '' || yol.endsWith('/')) yol += 'index.html';
  if (!LISTE.has(yol)) return;
  e.respondWith((async () => {
    const c = await caches.open(ONBELLEK);
    try {
      // no-cache: tarayıcının HTTP önbelleği (GitHub Pages 10 dk) atlanır, sunucuya sorulur; değişmediyse 304 döner
      let yanit = await fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' });
      // Yönlendirilmiş yanıt sayfa açılışında kullanılamaz; gövdesiyle yeni yanıt kurulur
      if (yanit.redirected) yanit = new Response(await yanit.blob(), { status: yanit.status, statusText: yanit.statusText, headers: yanit.headers });
      if (yanit.ok) await c.put(yol, yanit.clone());
      return yanit;
    } catch {
      return (await c.match(yol)) || Response.error();
    }
  })());
});
