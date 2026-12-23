/* DOCX test modu: tarayıcı tarafı (koruma + canlı yenileme).
   Test sunucusu (araclar/test-sunucu.mjs) bu dosyayı her HTML sayfasının <head>'ine ilk betik olarak ekler
   (/__test/koruma.js; başına sunucunun ayarı gelir: window.__DOCX_TEST_AYAR). Her çerçevede uygulamalardan önce çalışır.

   Salt okunur: veri hiçbir yere yazılmaz.
   - GitHub API'si (api.github.com) test sunucusuna yönlenir; okuma docx-veri'nin git nesnelerinden gelir. Yazma isteği
     (PUT/POST/PATCH/DELETE) gönderilmeden 403 ile reddedilir; sunucuda da depoya yazan kod yoktur. Başka sitelere yalnız
     okuma isteği gider.
   - Deneme: kabuk/paket.js standart paketi burada denenebilsin diye __docxTest.denemeYaz'ı çağırır; istek yalnız test
     sunucusuna gider, belgeler onun geçici nesnelerinde ve belleğinde durur (depo değişmez, sunucu kapanınca biter).
   - Tarayıcıda gerçek anahtar yoktur: ortak anahtar (docx_github) sahtedir; gerçek bir GitHub anahtarı saklanmak istenirse
     sahtesiyle değişir. Bir istek bu korumayı aşsa bile GitHub sahte anahtarı reddeder (401).
   - Bilgisayardaki klasörler yalnız okunur: yazma izni istenince okuma izni istenir (uygulama klasörü açar), dosya yazma,
     oluşturma, silme ve taşıma reddedilir. Kaydetme penceresi kapalıdır: uygulamalar indirmeye düşer.
   - Service worker kapalıdır (önbellek canlı yenilemeyi bozmasın).
   - Google Drive köprüsü (Apps Script: script.google.com, script.googleusercontent.com; makine sayfası > Onayla → Drive)
     test sunucusunun sahte köprüsüne yönlenir (/__test/drive: PDF'i okur, atar, sahte dosya kimliği döner). Drive
     bağlantısı (docx_drive) sahtedir: girilen gerçek şifre sahtesiyle değişir. Google'a hiçbir istek gitmez.
   - KaliteX formları girişsiz okunamaz (kalitex/kalite/supabase-okuma-kapat.sql) ve burada giriş yapılmaz: Supabase okumayı
     reddederse (401) aynı sorguyu test sunucusu bilgisayardaki arşiv kopyasından yanıtlar (/__test/arsiv/).
   Canlı yenileme: dosya değişince yalnız o dosyayı yüklemiş çerçeve yenilenir (stil dosyası yerinde değişir); kabuk ve
   öbür uygulamalar yerinde kalır.
   Test oturumu: sunucu her başlatılışta bu adresin tarayıcı verisi (IndexedDB, localStorage) silinir, uygulamalar veriyi
   taze indirir. KORU'daki veritabanları kalır: yalnız klasör tutamağı saklarlar, klasör yeniden seçilmez.
   Uygulamaya yeni bir yazma yolu (ör. Worker içinden fetch, WebSocket) eklenirse buraya da eklenmeli.
   Test: node araclar/test-modu-test.mjs */

(function (kok, kur) {
  if (typeof module !== 'undefined' && module.exports) module.exports = kur(null);
  else if (kok) kur(kok);
})(typeof window !== 'undefined' ? window : null, function (win) {
  'use strict';

  const SAHTE_ANAHTAR = 'docx-test-modu';
  // Drive bağlantısı (kabuk/onay-cekirdek.js > ayarCoz'un kabul ettiği biçimde; istekler yine de sahte köprüye gider)
  const SAHTE_DRIVE = { url: 'https://script.google.com/macros/s/docx-test-modu-kopru/exec', sifre: 'docx-test-modu-sifre' };
  const DRIVE_SITELERI = ['script.google.com', 'script.googleusercontent.com'];
  const GERCEK_ANAHTAR = /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g;
  const OKUMA = ['GET', 'HEAD', 'OPTIONS'];
  const KORU = ['documentx', 'softwarex', 'pidx-host', 'pnomatikx-host', 'electricx-yerel'];
  const ADLAR = { documentx: 'DocumentX', softwarex: 'SoftwareX', rax: 'R&AX', electricx: 'ELECTRICX', ppx: 'P&PX', layoutx: 'LAYOUTX', bomx: 'BOMX', warrantyx: 'WARRANTYX' };

  const okumaMi = (y) => OKUMA.includes(String(y || 'GET').toUpperCase());
  /** GitHub API adresi → test sunucusundaki karşılığı; GitHub değilse null */
  const githubYolu = (u) => (u && u.hostname === 'api.github.com' ? `/__test/github${u.pathname}${u.search}` : null);
  /** Google Apps Script (Drive köprüsü) adresi → test sunucusunun sahte köprüsü; değilse null */
  const driveYolu = (u) => (u && DRIVE_SITELERI.includes(u.hostname) ? '/__test/drive' : null);
  /** Supabase tablosu (KaliteX) → test sunucusundaki arşiv kopyası; başka adresse null */
  function arsivYolu(u) {
    const m = u && /^[a-z0-9]+\.supabase\.co$/.test(u.hostname) ? /^\/rest\/v1\/(\w+)$/.exec(u.pathname) : null;
    return m ? `/__test/arsiv/${m[1]}${u.search}` : null;
  }
  const anahtarVar = (s) => new RegExp(GERCEK_ANAHTAR.source).test(String(s));
  const anahtarTemizle = (s) => String(s).replace(GERCEK_ANAHTAR, SAHTE_ANAHTAR);
  /** Adresin depodaki yolu, karşılaştırma için küçük harfle: /apps/x/ → apps/x/index.html */
  function depoYolu(yol) {
    let y = String(yol || '');
    try { y = decodeURIComponent(y); } catch (e) { /* çözülemeyen adres olduğu gibi */ }
    y = y.replace(/^\/+/, '');
    if (y === '' || y.endsWith('/')) y += 'index.html';
    return y.toLowerCase();
  }

  /** docx_drive'a yazılan ayar: adres kalır (istek yine sahte köprüye), şifre sahtesiyle değişir */
  function driveTemizle(s) {
    let v = null;
    try { v = JSON.parse(String(s)); } catch (e) { return s; }
    if (!v || typeof v !== 'object' || !v.sifre || v.sifre === SAHTE_DRIVE.sifre) return s;
    return JSON.stringify(Object.assign({}, v, { sifre: SAHTE_DRIVE.sifre }));
  }

  /** Deneme yazmasının başlığı (sunucu yalnız bununla geleni karşılar) */
  const DENEME = { 'Content-Type': 'application/json', 'X-Docx-Deneme': '1' };

  const ortak = { SAHTE_ANAHTAR, SAHTE_DRIVE, KORU, DENEME, okumaMi, githubYolu, driveYolu, arsivYolu, driveTemizle, anahtarVar, anahtarTemizle, depoYolu };
  if (!win) return ortak;
  if (win.__docxTest) return win.__docxTest;

  const AYAR = win.__DOCX_TEST_AYAR || {};
  const doc = win.document;
  const ust = (() => { try { return win.top === win; } catch (e) { return true; } })();
  const ls = (() => { try { return win.localStorage; } catch (e) { return null; } })();
  const ss = (() => { try { return win.sessionStorage; } catch (e) { return null; } })();
  const SP = win.Storage && win.Storage.prototype;
  const asilSetItem = SP && SP.setItem;
  const asilRemoveItem = SP && SP.removeItem;
  const asilFetch = win.fetch;
  const bekle = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

  /* ─── Test oturumu ─────────────────────────────────────── */

  /** Bu adresin tarayıcı verisi silinir (KORU hariç). Gerçek veriye dokunmaz: o hiç buraya yazılmadı. */
  async function sifirla() {
    try {
      const sw = win.navigator.serviceWorker;
      if (sw) for (const r of (await bekle(sw.getRegistrations(), 2000)) || []) await bekle(r.unregister(), 2000);
    } catch (e) { /* yok */ }
    try {
      if (win.caches) for (const k of await win.caches.keys()) await win.caches.delete(k);
    } catch (e) { /* yok */ }
    try {
      const liste = win.indexedDB.databases ? (await bekle(win.indexedDB.databases(), 3000)) || [] : [];
      await Promise.all(liste.filter((d) => d && d.name && !KORU.includes(d.name)).map((d) => bekle(new Promise((r) => {
        const q = win.indexedDB.deleteDatabase(d.name);
        // Başka sekmede açıksa silme o kapanınca tamamlanır; burada beklenmez
        q.onsuccess = q.onerror = q.onblocked = () => r();
      }), 4000)));
    } catch (e) { /* yok */ }
    try { ls && ls.clear(); } catch (e) { /* yok */ }
    try { ss && ss.clear(); } catch (e) { /* yok */ }
  }

  function hazirlaniyor() {
    try {
      doc.documentElement.innerHTML = '<head><meta charset="utf-8"><title>TEST · hazırlanıyor</title></head>' +
        '<body style="margin:0;height:100vh;display:grid;place-items:center;background:#1b1e25;color:#e8e9ec;font:14px/1.5 system-ui,\'Segoe UI\',sans-serif">' +
        '<div style="max-width:520px;padding:24px;text-align:center"><div style="color:#f5a524;font-weight:700;letter-spacing:.04em">TEST MODU · salt okunur</div>' +
        '<div>Yeni test oturumu: bu adresteki eski test verisi siliniyor, uygulamalar veriyi depodan taze indirecek…</div></div></body>';
    } catch (e) { /* yok */ }
  }

  // Sunucu yeniden başladıysa (yeni oturum) önce temizlik: sayfa durdurulur, uygulama kodu hiç çalışmaz
  if (ust && AYAR.oturum && ls && asilSetItem) {
    let kayitli = null;
    try { kayitli = ls.getItem('docx_test_oturum'); } catch (e) { /* yok */ }
    if (kayitli !== AYAR.oturum) {
      try { win.stop(); } catch (e) { /* yok */ }
      hazirlaniyor();
      sifirla().then(() => {
        try { asilSetItem.call(ls, 'docx_test_oturum', AYAR.oturum); } catch (e) { /* yok */ }
        win.location.reload();
      });
      win.__docxTest = { acik: true, hazirlaniyor: true };
      return win.__docxTest;
    }
  }

  /* ─── Çerçevenin kullandığı dosyalar (canlı yenileme kararı) ── */

  const kullanilan = new Set();
  function kaydet(adres) {
    try {
      const u = new URL(adres, win.location.href);
      if (u.origin !== win.location.origin || u.pathname.startsWith('/__test/')) return;
      kullanilan.add(depoYolu(u.pathname));
    } catch (e) { /* yok */ }
  }

  /** Değişen yollardan bu çerçevenin kullandığı var mı: 'yenile' | 'css' (yerinde değişti) | null */
  function karar(yollar) {
    const benim = yollar.map((y) => String(y).toLowerCase()).filter((y) => kullanilan.has(y));
    if (!benim.length) return null;
    if (benim.every((y) => y.endsWith('.css')) && stilYenile(benim)) return 'css';
    return 'yenile';
  }

  /** <link> ile yüklenen stil yeni adresiyle yeniden yüklenir; @import gibi bulunamayan varsa false (sayfa yenilenir) */
  function stilYenile(yollar) {
    const linkler = Array.from(doc.querySelectorAll('link[rel~="stylesheet"][href]'));
    let hepsi = true;
    for (const y of yollar) {
      const eslesen = linkler.filter((l) => { try { return depoYolu(new URL(l.href).pathname) === y; } catch (e) { return false; } });
      if (!eslesen.length) { hepsi = false; continue; }
      for (const l of eslesen) {
        const u = new URL(l.href);
        u.searchParams.set('__test', String(Date.now()));
        const yeni = l.cloneNode(false);
        yeni.href = u.href;
        yeni.addEventListener('load', () => l.remove());
        yeni.addEventListener('error', () => l.remove());
        l.after(yeni);
      }
    }
    return hepsi;
  }

  const api = {
    acik: true,
    oturum: AYAR.oturum || '',
    karar,
    kullanilan: () => Array.from(kullanilan),
    /** bilgi: üst pencere yenilenirken son değişiklik saklanır, yenilenince gösterilir */
    yenile(bilgi) {
      if (bilgi && ss && asilSetItem) { try { asilSetItem.call(ss, 'docx_test_son', JSON.stringify(bilgi)); } catch (e) { /* yok */ } }
      win.location.reload();
    },
    /** GitHub'a yazma isteği yerine test sunucusunun deneme ucu (git/blobs, git/trees, git/commits, git/refs); yanıtın biçimi aynı */
    denemeYaz(adres, { method, body, signal }) {
      const gh = githubYolu(adresi(adres));
      return gh ? asilFetch.call(win, gh, { method, body, signal, headers: DENEME, cache: 'no-store' }) : Promise.reject(new TypeError(`GitHub adresi değil: ${adres}`));
    },
    engellendi: null
  };
  win.__docxTest = api;

  function bildir(tur, ayrinti) {
    try { win.console.warn(`[TEST MODU] ${tur}: ${ayrinti}`); } catch (e) { /* yok */ }
    try {
      const t = win.top.__docxTest;
      if (t && typeof t.engellendi === 'function') t.engellendi(tur, ayrinti);
    } catch (e) { /* başka kaynak */ }
  }
  const kisaAdres = (s) => String(s).replace(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+/, '…').slice(0, 160);

  /* ─── ELECTRICX: kendi önizlemesi (yalnız alır, hiç göndermez; ayrı veritabanı) ── */
  try { if (ss && asilSetItem) asilSetItem.call(ss, 'electricx_onizleme', '1'); } catch (e) { /* yok */ }

  /* ─── Anahtar: tarayıcıda gerçek GitHub anahtarı durmaz ── */

  if (SP && asilSetItem && asilRemoveItem) {
    SP.setItem = function (k, v) {
      let s = String(v);
      if (k === 'docx_drive' && this === ls && driveTemizle(s) !== s) {
        s = driveTemizle(s);
        bildir('Drive şifresi', 'gerçek Drive şifresi test modunda saklanmaz; sahte şifre yazıldı');
      }
      if (anahtarVar(s)) {
        s = anahtarTemizle(s);
        bildir('anahtar', `gerçek GitHub anahtarı test modunda saklanmaz (${k}); sahte anahtar yazıldı`);
      }
      return asilSetItem.call(this, k, s);
    };
    SP.removeItem = function (k) {
      if (k === 'docx_github' && this === ls) return undefined; // sahte ortak anahtar kalır
      return asilRemoveItem.call(this, k);
    };
  }
  try {
    const s = ls ? JSON.parse(ls.getItem('docx_github') || 'null') : null;
    if (ls && asilSetItem && !(s && s.token === SAHTE_ANAHTAR)) {
      asilSetItem.call(ls, 'docx_github', JSON.stringify({ token: SAHTE_ANAHTAR, kullanici: 'test-modu', bitis: Date.now() + 365 * 86400000, kayit: Date.now() }));
    }
  } catch (e) { /* yok */ }
  try {
    if (ls && asilSetItem && !ls.getItem('docx_drive')) asilSetItem.call(ls, 'docx_drive', JSON.stringify(Object.assign({ kayit: Date.now() }, SAHTE_DRIVE)));
  } catch (e) { /* yok */ }

  /* ─── Ağ: GitHub buraya yönlenir; Drive köprüsü sahte köprüye; dışarıya yalnız okuma ── */

  function adresi(girdi) {
    try {
      const s = girdi && typeof girdi === 'object' && typeof girdi.url === 'string' ? girdi.url : String(girdi);
      return new URL(s, doc.baseURI);
    } catch (e) {
      return null;
    }
  }
  const disari = (u) => !!u && /^https?:$/.test(u.protocol) && u.origin !== win.location.origin;
  function red(yontem, adres) {
    bildir('yazma engellendi', `${yontem} ${kisaAdres(adres)}`);
    return new win.Response(JSON.stringify({
      message: `TEST MODU: salt okunur, yazma kapalı (${yontem}). Resource not accessible by personal access token`,
      documentation_url: 'https://docs.github.com/rest'
    }), { status: 403, statusText: 'Forbidden', headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }

  if (typeof asilFetch === 'function') {
    win.fetch = function fetch(girdi, ayar) {
      const u = adresi(girdi);
      const istek = win.Request && girdi instanceof win.Request ? girdi : null;
      const yontem = String((ayar && ayar.method) || (istek && istek.method) || 'GET').toUpperCase();
      const gh = githubYolu(u);
      if (gh) {
        if (!okumaMi(yontem)) return Promise.resolve(red(yontem, u.href));
        const basliklar = new win.Headers((ayar && ayar.headers) || (istek ? istek.headers : undefined));
        basliklar.delete('authorization');
        return asilFetch.call(win, gh, { method: yontem, headers: basliklar, cache: 'no-store', signal: (ayar && ayar.signal) || (istek ? istek.signal : undefined) });
      }
      const dr = driveYolu(u);
      if (dr) {
        bildir('Drive', `${yontem} köprü isteği test sunucusunun sahte köprüsüne gitti (Google'a gitmez)`);
        const govde = ayar && ayar.body !== undefined ? Promise.resolve(ayar.body) : istek && !okumaMi(yontem) ? istek.clone().text() : Promise.resolve(undefined);
        return govde.then((body) => asilFetch.call(win, dr, { method: yontem, body: okumaMi(yontem) ? undefined : body, cache: 'no-store', signal: (ayar && ayar.signal) || (istek ? istek.signal : undefined) }));
      }
      if (disari(u) && !okumaMi(yontem)) return Promise.resolve(red(yontem, u.href));
      const ar = arsivYolu(u);
      if (ar) {
        const sayfa = new win.Headers((ayar && ayar.headers) || (istek ? istek.headers : undefined)).get('range');
        return asilFetch.apply(win, arguments).then(async (r) => {
          if (r.status !== 401) return r;
          const a = await asilFetch.call(win, ar, { headers: sayfa ? { Range: sayfa } : {}, cache: 'no-store' });
          return a.ok ? a : r;
        });
      }
      return asilFetch.apply(win, arguments);
    };
  }

  const XP = win.XMLHttpRequest && win.XMLHttpRequest.prototype;
  if (XP) {
    const asilAc = XP.open;
    const asilBaslik = XP.setRequestHeader;
    XP.open = function (yontem, adres, ...kalan) {
      const u = adresi(adres);
      const y = String(yontem || 'GET').toUpperCase();
      const gh = githubYolu(u);
      this.__docxTestGh = !!gh;
      if (driveYolu(u)) {
        bildir('Drive', `${y} köprü isteği test sunucusunun sahte köprüsüne gitti (Google'a gitmez)`);
        return asilAc.call(this, y, driveYolu(u), ...kalan);
      }
      if ((gh || disari(u)) && !okumaMi(y)) {
        bildir('yazma engellendi', `${y} ${kisaAdres(u.href)}`);
        return asilAc.call(this, 'GET', '/__test/engel', ...kalan);
      }
      if (gh) return asilAc.call(this, y, gh, ...kalan);
      return asilAc.call(this, yontem, adres, ...kalan);
    };
    XP.setRequestHeader = function (ad, deger) {
      if (this.__docxTestGh && String(ad).toLowerCase() === 'authorization') return undefined;
      return asilBaslik.call(this, ad, deger);
    };
  }

  if (win.navigator && typeof win.navigator.sendBeacon === 'function') {
    const asilBeacon = win.navigator.sendBeacon.bind(win.navigator);
    win.navigator.sendBeacon = function (adres, veri) {
      const u = adresi(adres);
      if (githubYolu(u) || disari(u)) {
        bildir('yazma engellendi', `POST ${kisaAdres(u.href)}`);
        return false;
      }
      return asilBeacon(adres, veri);
    };
  }

  /* ─── Bilgisayardaki klasörler: yalnız okuma ── */

  function yazmaRed(ne) {
    bildir('klasöre yazma engellendi', ne);
    return Promise.reject(new win.DOMException('TEST MODU: bilgisayardaki dosyalara yazma kapalı (salt okunur).', 'NotAllowedError'));
  }
  const F = win.FileSystemFileHandle && win.FileSystemFileHandle.prototype;
  const D = win.FileSystemDirectoryHandle && win.FileSystemDirectoryHandle.prototype;
  const H = win.FileSystemHandle && win.FileSystemHandle.prototype;
  if (F) {
    for (const ad of ['createWritable', 'createSyncAccessHandle']) {
      if (F[ad]) F[ad] = function () { return yazmaRed(`${this.name}: yazma`); };
    }
  }
  if (D) {
    for (const ad of ['getFileHandle', 'getDirectoryHandle']) {
      const asil = D[ad];
      if (!asil) continue;
      D[ad] = function (isim, secenek) {
        if (!secenek || !secenek.create) return asil.call(this, isim, secenek);
        // Var olan dosya / klasör yine açılır; yoksa oluşturulmaz
        return asil.call(this, isim).catch((e) => {
          if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return yazmaRed(`${isim}: oluşturma`);
          throw e;
        });
      };
    }
    if (D.removeEntry) D.removeEntry = function (isim) { return yazmaRed(`${isim}: silme`); };
  }
  if (H) {
    if (H.move) H.move = function () { return yazmaRed(`${this.name}: taşıma`); };
    if (H.remove) H.remove = function () { return yazmaRed(`${this.name}: silme`); };
    for (const ad of ['queryPermission', 'requestPermission']) {
      const asil = H[ad];
      if (!asil) continue;
      // Yazma izni istenince okuma izni: uygulama klasörü açar, kaydetmeye kalkınca hata alır
      H[ad] = function (secenek) {
        return asil.call(this, secenek && secenek.mode === 'readwrite' ? Object.assign({}, secenek, { mode: 'read' }) : secenek);
      };
    }
  }
  if (typeof win.showDirectoryPicker === 'function') {
    const asilSec = win.showDirectoryPicker;
    win.showDirectoryPicker = function (secenek) { return asilSec.call(win, Object.assign({}, secenek || {}, { mode: 'read' })); };
  }
  if (typeof win.showSaveFilePicker === 'function') {
    try { delete win.showSaveFilePicker; } catch (e) { /* yok */ }
    if (typeof win.showSaveFilePicker === 'function') {
      try { Object.defineProperty(win, 'showSaveFilePicker', { value: undefined, configurable: true, writable: true }); } catch (e) { /* yok */ }
    }
  }

  /* ─── Service worker kapalı ── */

  try {
    const sw = win.navigator.serviceWorker;
    if (sw) {
      Object.getPrototypeOf(sw).register = function () {
        return Promise.reject(new win.DOMException('TEST MODU: service worker kapalı (canlı yenileme için).', 'NotSupportedError'));
      };
      if (ust) sw.getRegistrations().then((l) => l.forEach((r) => r.unregister())).catch(() => {});
    }
  } catch (e) { /* yok */ }

  /* ─── Yüklenen dosyalar ── */

  kaydet(win.location.href);
  try {
    new win.PerformanceObserver((l) => {
      // Alt çerçevenin sayfası onun kendisinindir: değişince yalnız o yenilenir
      for (const e of l.getEntries()) if (e.initiatorType !== 'iframe' && e.initiatorType !== 'frame') kaydet(e.name);
    }).observe({ type: 'resource', buffered: true });
  } catch (e) { /* yok */ }
  for (const ad of ['Worker', 'SharedWorker']) {
    const W = win[ad];
    if (typeof W !== 'function') continue;
    try {
      win[ad] = new Proxy(W, { construct(t, a, yeni) { kaydet(a[0]); return Reflect.construct(t, a, yeni); } });
    } catch (e) { /* yok */ }
  }

  if (!ust) return api;

  /* ─── Üst pencere: durum düğmesi, canlı yenileme bağlantısı ── */

  const durum = { bagli: false, veri: AYAR.veri || null, engellenen: [], sayi: 0, son: null, aliniyor: false };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const coz = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  const saat = (ms) => new Date(ms).toLocaleTimeString('tr-TR');
  const tarihYaz = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

  let sr = null;
  let hap = null;
  let panel = null;
  let duyuruKutu = null;
  let duyuruZamani = null;

  api.engellendi = (tur, ayrinti) => {
    durum.sayi += 1;
    durum.engellenen.unshift({ tur, ayrinti, zaman: Date.now() });
    durum.engellenen.length = Math.min(durum.engellenen.length, 8);
    duyur(`✋ ${tur}: ${ayrinti}`);
    ciz();
  };

  function duyur(metin) {
    if (!duyuruKutu) return;
    duyuruKutu.textContent = metin;
    duyuruKutu.hidden = !panel.hidden; // panel açıkken bilgi zaten orada
    clearTimeout(duyuruZamani);
    duyuruZamani = setTimeout(() => { duyuruKutu.hidden = true; }, 5000);
  }

  const STIL = `
    .cerceve { position: fixed; inset: 0; border: 2px solid #f5a524; pointer-events: none; z-index: 2147483646; }
    .hap { position: fixed; left: 10px; bottom: 10px; z-index: 2147483647; display: flex; align-items: center; gap: 6px;
      padding: 3px 10px 3px 8px; border-radius: 999px; border: 1px solid rgba(0,0,0,.3); background: #f5a524; color: #1b1e25;
      font: 700 11px/1.5 system-ui, 'Segoe UI', sans-serif; letter-spacing: .03em; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.35); }
    .hap:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .nokta { width: 8px; height: 8px; border-radius: 50%; background: #1a7f37; box-shadow: 0 0 0 2px rgba(255,255,255,.55); }
    .hap.kopuk .nokta { background: #cf222e; }
    .sayi { background: #1b1e25; color: #f5a524; border-radius: 999px; padding: 0 6px; font-size: 10px; }
    .panel, .duyuru { position: fixed; left: 10px; bottom: 44px; z-index: 2147483647; color: #e8e9ec;
      font: 12px/1.5 system-ui, 'Segoe UI', sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,.45); }
    .panel { width: min(400px, calc(100vw - 20px)); max-height: calc(100vh - 70px); overflow: auto; background: #1b1e25;
      border: 1px solid #f5a524; border-radius: 10px; padding: 10px 14px; }
    .duyuru { max-width: min(460px, calc(100vw - 20px)); background: #262a33; border-left: 3px solid #f5a524; border-radius: 6px;
      padding: 6px 10px; word-break: break-word; }
    [hidden] { display: none !important; }
    h3 { margin: 2px 0 6px; font-size: 13px; color: #f5a524; letter-spacing: .03em; }
    p { margin: 6px 0; }
    ul { margin: 4px 0; padding-left: 16px; }
    li { margin: 2px 0; }
    code { font: 11px/1.4 ui-monospace, Consolas, monospace; color: #c9d1d9; word-break: break-all; }
    .soluk { color: #9aa0aa; }
    .iyi { color: #3fb950; }
    .kotu, .uyari { color: #ff7b72; }
    .dugmeler { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 4px; }
    button.d { font: inherit; padding: 4px 10px; border-radius: 6px; border: 1px solid #3a3f4b; background: #262a33; color: #e8e9ec; cursor: pointer; }
    button.d:hover:not(:disabled) { border-color: #f5a524; }
    button.d:disabled { opacity: .6; cursor: default; }`;

  function arayuz() {
    if (sr || !doc.documentElement || !doc.documentElement.attachShadow) return;
    const host = doc.createElement('docx-test-modu');
    host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;';
    sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = `<style>${STIL}</style><div class="cerceve"></div><div class="duyuru" role="status" hidden></div>` +
      '<div class="panel" role="dialog" aria-label="Test modu" hidden></div>' +
      '<button type="button" class="hap kopuk" title="Test modu: veri yalnız okunur. Ayrıntı için tıklayın.">' +
      '<span class="nokta"></span><span>TEST · salt okunur</span><span class="sayi" hidden></span></button>';
    hap = sr.querySelector('.hap');
    panel = sr.querySelector('.panel');
    duyuruKutu = sr.querySelector('.duyuru');
    hap.addEventListener('click', () => { panel.hidden = !panel.hidden; duyuruKutu.hidden = true; ciz(); });
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-is]');
      if (!b) return;
      if (b.dataset.is === 'veri') veriYenile();
      else if (b.dataset.is === 'sifirla') sifirlaYenile();
      else { panel.hidden = true; ciz(); }
    });
    doc.documentElement.appendChild(host);
    // Sayfa <html>'in içini baştan yazarsa düğme geri gelir
    try { new win.MutationObserver(() => { if (!host.isConnected && doc.documentElement) doc.documentElement.appendChild(host); }).observe(doc.documentElement, { childList: true }); } catch (e) { /* yok */ }
    yerlestir();
    win.addEventListener('resize', yerlestir);
    ciz();
    // Sayfa bir değişiklik yüzünden yenilendiyse ne değiştiği gösterilir
    try {
      const son = ss && coz(ss.getItem('docx_test_son'));
      if (son) {
        ss.removeItem('docx_test_son');
        durum.son = son;
        duyur(`↻ ${son.sonuc || 'sayfa yenilendi'}: ${son.yollar.slice(0, 2).join(', ')}`);
      }
    } catch (e) { /* yok */ }
  }

  /** Kabukta düğme uygulama çubuğunun yanına (çubuğun altındaki düğmelerin üstüne binmesin) */
  function yerlestir() {
    if (!hap) return;
    let sol = 10;
    let alt = 10;
    const ray = doc.querySelector('nav.ray');
    if (ray) {
      const r = ray.getBoundingClientRect();
      if (r.width && r.height > r.width) sol = Math.round(r.right) + 10;
      else if (r.height) alt = Math.max(10, Math.round(win.innerHeight - r.top) + 10);
    }
    if (win.innerWidth <= 900) alt += 48; // dar ekranda belgenin alt düğmelerinin üstüne (sayfalardaki dar-ekran betiği)
    for (const el of [hap, panel, duyuruKutu]) el.style.left = `${sol}px`;
    hap.style.bottom = `${alt}px`;
    panel.style.bottom = `${alt + 32}px`;
    duyuruKutu.style.bottom = `${alt + 32}px`;
  }

  function ciz() {
    if (!hap) return;
    hap.classList.toggle('kopuk', !durum.bagli);
    const sayi = hap.querySelector('.sayi');
    sayi.hidden = !durum.sayi;
    sayi.textContent = String(durum.sayi);
    sayi.title = 'Engellenen yazma';
    if (panel.hidden) return;
    const v = durum.veri || {};
    const s = [];
    s.push('<h3>TEST MODU · salt okunur</h3>');
    s.push('<p>Program bu bilgisayardaki koddan gelir. Bir dosya değişince onu kullanan sayfa kendiliğinden yenilenir (stil yerinde değişir).</p>');
    s.push(`<p>Canlı yenileme: ${durum.bagli ? '<b class="iyi">bağlı</b>' : '<b class="kotu">bağlantı yok</b> (test sunucusu kapalı mı?)'}</p>`);
    s.push(`<p>Veri: <code>${esc(v.depo || '?')}</code> · ${esc(v.dal || '')} @ <code>${esc(v.kisa || '?')}</code>${v.tarih ? ` · ${esc(tarihYaz(v.tarih))}` : ''}` +
      `<br><span class="soluk">${esc(v.kaynak || '')}${v.sonAlma ? ` · son denetim ${esc(saat(v.sonAlma))}` : ''}</span></p>`);
    if (v.hata) s.push(`<p class="uyari">Depoya ulaşılamadı: ${esc(v.hata)} (son alınan hâl gösteriliyor)</p>`);
    if (v.deneme) s.push('<p class="uyari">Deneme sürüyor: tanımlanan standart paketin belgeleri yalnız bu oturumda görünür, depoya yazılmadı.</p>');
    if (v.yerel) s.push(`<p class="soluk">${esc(v.yerel)}</p>`);
    s.push(`<p>Depoya ve bilgisayardaki klasörlere yazılmaz. Engellenen yazma: <b>${durum.sayi}</b></p>`);
    if (durum.engellenen.length) {
      s.push(`<ul>${durum.engellenen.map((e) => `<li><span class="soluk">${esc(saat(e.zaman))}</span> ${esc(e.tur)}: <code>${esc(e.ayrinti)}</code></li>`).join('')}</ul>`);
    }
    if (durum.son && Array.isArray(durum.son.yollar)) {
      const y = durum.son.yollar;
      s.push(`<p>Son değişiklik <span class="soluk">${esc(saat(durum.son.zaman))}</span>: <code>${esc(y.slice(0, 3).join(', '))}</code>${y.length > 3 ? ` +${y.length - 3}` : ''}` +
        ` → ${esc(durum.son.sonuc || 'açık sayfalarda kullanılmıyor')}</p>`);
    }
    s.push(`<div class="dugmeler"><button type="button" class="d" data-is="veri"${durum.aliniyor ? ' disabled' : ''}>${durum.aliniyor ? 'Alınıyor…' : 'Veriyi yenile'}</button>` +
      '<button type="button" class="d" data-is="sifirla">Test verisini sıfırla</button><button type="button" class="d" data-is="kapat">Kapat</button></div>');
    s.push('<p class="soluk">Denemeler yalnız bu test adresinde (docx-test.localhost) kalır; test sunucusu yeniden başlatılınca silinir, veri yeniden iner.</p>');
    panel.innerHTML = s.join('');
  }

  /** Uygulamalar eşitlensin: çevrimiçi / odak olayları (uygulamalar bunlarda depoya bakar) */
  function durt(w) {
    try { w.dispatchEvent(new w.Event('online')); w.dispatchEvent(new w.Event('focus')); } catch (e) { /* başka kaynak */ }
    let n = 0;
    try { n = w.frames.length; } catch (e) { /* yok */ }
    for (let i = 0; i < n; i += 1) { try { durt(w.frames[i]); } catch (e) { /* yok */ } }
  }

  async function veriYenile() {
    durum.aliniyor = true;
    ciz();
    try {
      const once = durum.veri && durum.veri.bas;
      const r = await asilFetch.call(win, '/__test/veri-yenile', { method: 'POST', cache: 'no-store' });
      const d = await r.json();
      if (d && d.veri) durum.veri = d.veri;
      const v = durum.veri || {};
      duyur(v.bas && v.bas !== once ? `⇣ Depoda yeni veri (${v.kisa}): uygulamalar eşitleniyor` : v.hata ? `Depoya ulaşılamadı: ${v.hata}` : 'Veri güncel.');
      durt(win);
    } catch (e) {
      duyur(`Veri yenilenemedi: ${e.message}`);
    }
    durum.aliniyor = false;
    ciz();
  }

  async function sifirlaYenile() {
    if (!win.confirm('Bu test adresindeki tarayıcı verisi (denemeler, önbellek) silinsin mi?\nGerçek veriye dokunulmaz; uygulamalar veriyi depodan yeniden indirir.')) return;
    await sifirla();
    try { asilSetItem.call(ls, 'docx_test_oturum', AYAR.oturum); } catch (e) { /* yok */ }
    win.location.reload();
  }

  function cerceveAdi(w) {
    try {
      const m = /^\/apps\/([^/]+)\//.exec(w.location.pathname);
      if (m) return ADLAR[m[1]] || m[1];
    } catch (e) { /* yok */ }
    return 'DOCX';
  }

  /** Değişikliği çerçevelere dağıtır: kullanan en üstteki çerçeve yenilenir (içindekiler onunla yenilenir) */
  function dagit(w, yollar, sonuc, bilgi) {
    let t = null;
    try { t = w.__docxTest || null; } catch (e) { return; }
    if (t && typeof t.karar === 'function') {
      let k = null;
      try { k = t.karar(yollar); } catch (e) { k = null; }
      if (k === 'yenile') {
        sonuc.push({ ad: cerceveAdi(w), tur: 'yenile' });
        if (w === win) bilgi.sonuc = `${cerceveAdi(w)} yenilendi`;
        try { t.yenile(w === win ? bilgi : null); } catch (e) { /* yok */ }
        return;
      }
      if (k === 'css') sonuc.push({ ad: cerceveAdi(w), tur: 'css' });
    }
    let n = 0;
    try { n = w.frames.length; } catch (e) { /* yok */ }
    for (let i = 0; i < n; i += 1) {
      let c = null;
      try { c = w.frames[i]; } catch (e) { /* yok */ }
      if (c) dagit(c, yollar, sonuc, bilgi);
    }
  }

  function baglan() {
    if (!win.EventSource) return;
    const es = new win.EventSource('/__test/olaylar');
    es.addEventListener('merhaba', (e) => {
      const d = coz(e.data) || {};
      // Sunucu yeniden başlatıldı: yeni oturum (sayfa yenilenince test verisi temizlenir)
      if (AYAR.oturum && d.oturum && d.oturum !== AYAR.oturum) { win.location.reload(); return; }
      durum.bagli = true;
      if (d.veri) durum.veri = d.veri;
      ciz();
    });
    es.addEventListener('degisti', (e) => {
      const d = coz(e.data);
      if (!d || !Array.isArray(d.yollar)) return;
      const bilgi = { zaman: Date.now(), yollar: d.yollar, sonuc: '' };
      if (d.tamYenile) { bilgi.sonuc = 'test koruması değişti, sayfa yenilendi'; api.yenile(bilgi); return; }
      const sonuc = [];
      dagit(win, d.yollar, sonuc, bilgi);
      bilgi.sonuc = sonuc.map((x) => (x.tur === 'css' ? `${x.ad} (stil yerinde)` : `${x.ad} yenilendi`)).join(', ');
      durum.son = bilgi;
      if (sonuc.length) duyur(`↻ ${bilgi.sonuc}: ${d.yollar.slice(0, 2).join(', ')}`);
      ciz();
    });
    es.addEventListener('veri', (e) => {
      const d = coz(e.data);
      if (!d) return;
      durum.veri = d;
      // ilk: sunucu açılışındaki ilk denetim (yeni veri değil)
      if (!d.ilk) {
        duyur(d.deneme ? 'Deneme: belgeler uygulamalara iniyor (depoya yazılmadı)' : `⇣ Depoda yeni veri (${d.kisa}): uygulamalar eşitleniyor`);
        durt(win);
      }
      ciz();
    });
    es.onopen = () => { durum.bagli = true; ciz(); };
    es.onerror = () => { durum.bagli = false; ciz(); };
  }

  function baslik() {
    try { if (doc.title && !doc.title.startsWith('TEST · ')) doc.title = `TEST · ${doc.title}`; } catch (e) { /* yok */ }
  }

  function hazir() {
    arayuz();
    baslik();
    try { new win.MutationObserver(baslik).observe(doc.head || doc.documentElement, { childList: true, subtree: true, characterData: true }); } catch (e) { /* yok */ }
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', hazir);
  else hazir();
  baglan();

  return api;
});
