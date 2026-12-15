/* P&PX açılışı: veritabanı bağlantısı ve iki programa ortak gezinme. host.js'ten önce yüklenir.
   window.__PPX her zaman tanımlanır, host.js klasör izni istemeden buradaki kökü kullanır. Sayfalar dosyadan çift tıkla
   açılır; sunucu gerekmez.
   Bağlantı yalnız DOCX'in ortak anahtarıyladır (DOCX ana ekranı → Veri bağlantısı, localStorage 'docx_github'):
   program kendi anahtarını sormaz, depo ortak özel depo docx-veri, klasör ppx/. Ortak anahtar yoksa bu tarayıcının
   veritabanında çalışılır; kayıtlar gönderilecek diye işaretli kalır, anahtar girilince depoya gider.
   Web uygulaması (PWA) olarak açılınca program sitenin app/ klasöründen, cihazdaki kopyadan gelir (pwa/ klasörü).
   Orada yerel çalışma yoktur: ortak anahtar yoksa ya da geçersizse giriş ekranına dönülür. */

(function () {
  'use strict';

  // Tek dosyalık önizleme kendi belleğiyle çalışır
  if (window.__PNX_SEED) return;

  /** DOCX kabuğunun ortak anahtarı (kabuk/anahtar.js yazar): { token, kullanici, bitis, kayit } */
  const SHARED_KEY = 'docx_github';
  /** Eski kendi bağlantı ayarı (kendi anahtarı, yerel mod seçimi, eski ppx-veri deposu): artık okunmaz, açılışta silinir */
  const OLD_SETTINGS_KEY = 'ppx_ayarlar';
  const LOGOUT_FLAG = 'ppx_cikis';
  const LOCK_GUARD_KEY = 'ppx_kilit';
  const RECHECK_FLAG = 'ppx_denetle';
  const LOCK_GUARD_MS = 60 * 1000;
  const FOREGROUND_SYNC_MS = 5 * 60 * 1000;
  const FOCUS_SYNC_GAP_MS = 60 * 1000;
  const FIRST_SYNC_WAIT_MS = 3000;
  const LAST_SYNC_KEY = 'ppx_son_esitleme';
  const RECENT_SYNC_MS = 2 * 60 * 1000;
  // PWA: anahtar ve programın yeni sürümü her açılışta ve pencereye dönünce arka planda denetlenir; sayfalar arası
  // geçişte GitHub'a üst üste gidilmesin diye en çok bu sıklıkla (giriş ekranıyla ortak kayıt)
  const PROGRAM_CHECK_KEY = 'ppx_kabuk_denetim';
  const PROGRAM_CHECK_MS = 30 * 1000;
  const ortak = new URL('.', document.currentScript.src);
  const launcherUrl = new URL('../index.html', ortak).href;
  const pidUrl = new URL('../P-IDX/P%26ID/codes/cizim.html', ortak).href;
  const pnxUrl = new URL('../PNOMATIKX/PNOMATIK/codes/cizim.html', ortak).href;
  /** Bağlantı uyarıları: program anahtar sormaz, kullanıcıyı DOCX ana ekranına gönderir */
  const MESAJ = {
    anahtarYok: 'Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda.',
    anahtarGecersiz: "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı"
  };
  /** Ortak anahtarın kendisinden kaynaklanan eşitleme hatası (geçersiz, süresi dolmuş, izni ya da depo erişimi yok) */
  const keyProblem = (status) => !!status && status.state === 'error' && [401, 403, 404].includes(status.code);
  // PWA: sayfayı hizmet çalışanı sunar ve program app/ altındadır; giriş ekranı bir üst klasördür
  const appRoot = new URL('../', ortak);
  const pwa = !!(navigator.serviceWorker && navigator.serviceWorker.controller) && /\/app\/$/.test(appRoot.pathname);
  const shellUrl = pwa ? new URL('../', appRoot).href : null;
  /* DOCX ana ekranı (Veri bağlantısı orada): depoda apps/ppx'in iki üstündeki index.html (sitede /docx/index.html).
     Web uygulamasında (/P-PX/app/) program DOCX'in altında değildir: sitede /docx/, başka sunucuda sitenin kökü. */
  const docxHome = pwa
    ? new URL(/\.github\.io$/i.test(location.hostname) ? '/docx/#ana' : '/#ana', location.origin).href
    : new URL('../../../index.html#ana', ortak).href;

  let db = null;
  let readyPromise = null;
  let initialSyncDone = false;

  /* DOCX Toplu PDF (engine/app.js > window.DocxPdf): DOCX makine sayfası program sayfasını gizli çerçevede ?docx-pdf=1 ile
     açar. Açılış depo eşitlemesini sonuna kadar bekler; veri yoksa ana ekrana gitmek yerine hata verir. Aynı kökenli
     çerçevede açıldıysa sitedeki program kopyası da (/docx/apps/ppx/) kilitlenmez: DOCX yalnız okur ve PDF baytı alır. */
  const docxPdf = new URLSearchParams(location.search).get('docx-pdf') === '1';
  const sameOriginFrame = (() => {
    try {
      return window.parent !== window && window.parent.location.origin === location.origin;
    } catch {
      return false;
    }
  })();

  /* Ortak veri deposu ve P&PX klasörü (ppx-veri 30.11.2026'dan beri arşivde). Depo adı yazımı değişmez: cihazdaki
     veritabanı bağlı olduğu depoyu bu adla tanır (ppx-db.js > adopt), başka yazım her şeyi yeniden gönderilecek sayar. */
  const VERI = { repo: 'TheVanerr/docx-veri', klasor: 'ppx' };

  /** DOCX kabuğundaki ortak GitHub anahtarı (aynı sitedeki bütün programlar okur); yoksa boş */
  function sharedToken() {
    try {
      const token = (JSON.parse(localStorage.getItem(SHARED_KEY)) || {}).token;
      return typeof token === 'string' ? token.trim() : '';
    } catch {
      return '';
    }
  }

  /** Bağlantı yalnız ortak anahtardan çıkar; eski kayıtlı ayar (yerel mod, kendi anahtarı, ppx-veri) yok sayılır.
      Ortak anahtar varsa { mode: 'github', repo, klasor, token }, yoksa { mode: 'yerel' } (bu tarayıcının veritabanı). */
  function settings() {
    const token = sharedToken();
    return token ? { mode: 'github', repo: VERI.repo, klasor: VERI.klasor, token } : { mode: 'yerel' };
  }

  // Açılıştaki anahtar: DOCX'te değişince (girildi, yenilendi, silindi) yeni bağlantı için sayfa yenilenir
  const startToken = settings().token || '';

  // Eski kendi bağlantı ayarı silinir: içindeki kendi anahtarı artık kullanılmaz, burada kalmasın
  try {
    localStorage.removeItem(OLD_SETTINGS_KEY);
  } catch { /* gizli pencere */ }

  const hasKey = () => {
    const s = settings();
    return s.mode === 'github' && !!s.token && !!s.repo;
  };

  /** Giriş ekranı anahtarı yeniden dener, geçersizse programı cihazdan siler. Döngüye girmesin diye dakikada bir. */
  function toShell() {
    const last = Number(sessionStorage.getItem(LOCK_GUARD_KEY) || 0);
    if (Date.now() - last < LOCK_GUARD_MS) return;
    sessionStorage.setItem(LOCK_GUARD_KEY, String(Date.now()));
    // Giriş ekranı programı beklemeden açmasın, önce anahtarı denetlesin
    sessionStorage.setItem(RECHECK_FLAG, '1');
    location.replace(shellUrl);
  }

  const CSS = `
    #ppxChip { position: fixed; left: 12px; bottom: 12px; z-index: 900; padding: 5px 10px; border-radius: 6px;
      font: 12px 'Segoe UI', system-ui, sans-serif; background: #23272f; color: #c6cbd5; border: 1px solid #2f343e;
      box-shadow: 0 4px 14px rgba(0,0,0,.35); max-width: 460px; text-decoration: none; }
    #ppxChip.warn { color: #ffd479; border-color: #6b5620; }
    #ppxChip.err { color: #ff8585; border-color: #6b2b2b; }
    body:has(#app:not(.hidden)) #ppxChip { bottom: 44px; }
    body:has(#app:not(.hidden)) #ppxChip:not(.warn):not(.err), body:has(#app:not(.hidden)) #ppxChip.yerel { display: none; }
    @media print { #ppxChip { display: none !important; } }
  `;
  // Bağlıyken klasör düğmeleri anlamsız kalır
  const ACTIVE_CSS = '#btnFolder, #btnPidLink, #pidBanner { display: none !important; }';

  function addStyle(text) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.appendChild(style);
  }

  function afterDom(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  /* ─── Durum yazısı ──────────────────────────────────────── */

  function chipText(s) {
    if (s.mode === 'local') return { text: 'Veri bağlantısı yok: kayıtlar yalnız bu tarayıcıda', cls: 'warn yerel' };
    if (keyProblem(s)) return { text: MESAJ.anahtarGecersiz, cls: 'err' };
    if (s.state === 'error') return { text: `Depoya gönderilemedi, bu cihazda kayıtlı. ${s.error}`, cls: 'err' };
    if (s.state === 'offline') return { text: `Çevrimdışı: ${s.pending} dosya bu cihazda bekliyor`, cls: 'warn' };
    if (s.state === 'syncing') return { text: 'Eşitleniyor…', cls: '' };
    if (s.pending) return { text: `Bu cihazda kayıtlı, ${s.pending} dosya depoya gönderilecek`, cls: '' };
    const time = s.lastSync ? new Date(s.lastSync).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
    return { text: `Depoda kayıtlı${time ? ` · ${time}` : ''}`, cls: '' };
  }

  function renderChip(status) {
    afterDom(() => {
      let chip = document.getElementById('ppxChip');
      if (!chip) {
        chip = document.createElement('a');
        chip.id = 'ppxChip';
        chip.href = launcherUrl;
        chip.title = 'Veritabanı ve yedek';
        document.body.appendChild(chip);
      }
      const { text, cls } = chipText(status);
      chip.textContent = text;
      chip.className = cls;
    });
  }

  /** Eşitlemede başka cihazdan gelen çizim: açık çizim eski kalmış olabilir */
  let belgeBekleniyor = false;
  function warnChanged(paths) {
    const drawings = paths.filter((p) => /cizim\.json/.test(p));
    // belgeBekleniyor: proje henüz açılmadı, gelen çizim zaten güncel hâliyle açılacak
    if (!drawings.length || !initialSyncDone || belgeBekleniyor || window.PPX_LAUNCHER) return;
    afterDom(() => {
      let bar = document.getElementById('ppxChanged');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'ppxChanged';
        bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:950;padding:8px 14px;background:#6b5620;color:#fff;font:13px "Segoe UI",system-ui,sans-serif;text-align:center';
        document.body.appendChild(bar);
      }
      const conflict = drawings.some((p) => p.includes('.catisma-'));
      bar.textContent = conflict
        ? 'Çizim iki cihazda değiştirildi. Eski sürüm .catisma dosyası olarak saklandı. Sayfayı yenileyin.'
        : 'Çizim başka bir cihazda değiştirildi. Üzerine yazmamak için sayfayı yenileyin.';
    });
  }

  /* ─── Bağlantı ──────────────────────────────────────────── */

  async function lockFn() {
    // Sekmeler aynı anda göndermesin; tarayıcı bu dosya için kilit vermezse kilitsiz devam edilir
    try {
      await navigator.locks.query();
      return (fn) => navigator.locks.request('ppx-sync', fn);
    } catch {
      return (fn) => fn();
    }
  }

  function watchPage() {
    let lastFocusSync = Date.now();
    const syncIfDue = () => {
      if (Date.now() - lastFocusSync < FOCUS_SYNC_GAP_MS) return;
      lastFocusSync = Date.now();
      db.sync();
    };
    document.addEventListener('visibilitychange', () => {
      // Sayfa kapanırken gönderim yarım kalsa da kayıt cihazda bekler, sonraki açılışta gider
      if (document.visibilityState === 'hidden') db.flush();
      else syncIfDue();
    });
    setInterval(() => {
      if (document.visibilityState === 'visible') syncIfDue();
    }, FOREGROUND_SYNC_MS);
    window.addEventListener('online', () => db.sync());
  }

  async function connect() {
    const { mode, repo, token, klasor } = settings();
    const remote = mode === 'github' ? PpxGitHub.createRemote({ repo, token, klasor }) : null;
    // Ortak anahtarsız çalışmada da aynı veritabanı: kayıtlar gönderilecek diye işaretli kalır, anahtar girilince depoya gider
    const local = PpxDb.indexedDbLocal('ppx-veri');
    // Sekmeler aynı veritabanını kullanır; biri yazınca öbürlerinin yol listesi yenilenir
    db = PpxDb.createDb({ local, remote, lock: await lockFn(), channel: 'ppx-veri' });
    db.onStatus((s) => {
      renderChip(s);
      if (s.state === 'ok' && s.changed && s.changed.length) warnChanged(s.changed);
      if (s.state === 'ok' && s.lastSync) localStorage.setItem(LAST_SYNC_KEY, String(s.lastSync));
      // PWA: ortak anahtar geçersizleşti (süresi doldu, silindi). Kaydedilmemiş çizim varsa program çıkışı sorar.
      if (pwa && s.state === 'error' && s.code === 401) toShell();
    });
    renderChip(db.status());
    await db.refreshPending();
    if (remote) {
      // Yerel veri yoksa ilk alma bitmeden gösterilecek bir şey yok. Varsa açılış ağa takılmaz: ana ekran ve az önce
      // eşitlenmiş sayfa hiç beklemez (eşitleme arkada sürer), öbürleri en çok birkaç saniye bekler.
      const first = db.sync();
      const recent = Date.now() - Number(localStorage.getItem(LAST_SYNC_KEY) || 0) < RECENT_SYNC_MS;
      // DOCX Toplu PDF depodaki son hâlden üretir
      if (docxPdf || !PpxFs.hasProgramData(await db.listPaths())) await first;
      else if (!recent && !window.PPX_LAUNCHER) await Promise.race([first, new Promise((r) => setTimeout(r, FIRST_SYNC_WAIT_MS))]);
      watchPage();
    }
    initialSyncDone = true;

    // Veri henüz aktarılmamışsa programlar boş açılmasın, ana ekrana dönülür
    if (!window.PPX_LAUNCHER && !PpxFs.hasProgramData(await db.listPaths())) {
      if (docxPdf) throw new Error(`P&PX verisi bu tarayıcıda yok ve depodan alınamadı${remote ? `: ${db.status().error || 'eşitleme bitmedi'}` : ' (DOCX ana ekranı → Veri bağlantısı)'}`);
      location.replace(launcherUrl);
      return new Promise(() => {});
    }
    return PpxFs.createRoot(db, { name: 'P&PX Veritabanı' });
  }

  /* ─── Ortak anahtar değişince ───────────────────────────── */

  /** DOCX'te ortak anahtar girildi, yenilendi ya da silindi (başka sekmede ya da kabukta): ana ekran yeniden bağlanır,
      program sayfası çizim yarıda kalmasın diye "Yenile" sorar */
  function watchSharedKey() {
    window.addEventListener('storage', (e) => {
      if (e.key !== null && e.key !== SHARED_KEY) return;
      if ((settings().token || '') === startToken) return;
      if (window.PPX_LAUNCHER) location.reload();
      else showReload('DOCX\'teki veri bağlantısı değişti.');
    });
  }

  /* ─── Etkin moddaki düzeltmeler ─────────────────────────── */

  function applyActivePatches() {
    // Tarayıcının kayıt penceresi yalnız gerçek klasörü başlangıç yeri kabul eder
    if (typeof window.showSaveFilePicker === 'function') {
      const original = window.showSaveFilePicker.bind(window);
      window.showSaveFilePicker = (options) => {
        const clean = Object.assign({}, options);
        delete clean.startIn;
        return original(clean);
      };
    }
  }

  /* ─── İki program arasında gezinme ──────────────────────── */

  function addNav() {
    const nav = document.querySelector('.home-nav');
    if (!nav) return;
    const inPnomatik = location.pathname.includes('/PNOMATIK/');
    const links = [
      { href: launcherUrl, text: 'Ana Ekran' },
      inPnomatik ? { href: pidUrl, text: 'P&ID Programı' } : { href: pnxUrl, text: 'Pnömatik Programı' }
    ];
    for (const { href, text } of links) {
      const a = document.createElement('a');
      a.className = 'home-link';
      a.href = href;
      a.textContent = text;
      nav.appendChild(a);
    }
  }

  /* ─── Web uygulaması (PWA) ──────────────────────────────── */

  /** Uygulama olarak yüklenebilsin: program sayfaları da sitenin bildirimini gösterir */
  function addAppLinks() {
    for (const old of document.querySelectorAll('link[rel~="icon"]')) old.remove();
    const add = (tag, attrs) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      document.head.appendChild(el);
    };
    add('link', { rel: 'manifest', href: `${shellUrl}manifest.webmanifest` });
    add('link', { rel: 'icon', href: `${shellUrl}simge.svg`, type: 'image/svg+xml' });
    add('meta', { name: 'theme-color', content: '#14161b' });
  }

  function showUpdated() {
    showReload('Programın yeni sürümü hazır.');
  }

  /** Sağ altta "Yenile" kutusu: sayfa kendiliğinden yenilenmez, çizim yarıda kalmaz */
  function showReload(message) {
    if (document.getElementById('ppxUpdated')) return;
    const bar = document.createElement('div');
    bar.id = 'ppxUpdated';
    bar.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:950;display:flex;gap:10px;align-items:center;padding:8px 10px 8px 14px;'
      + 'background:#23272f;color:#e8eaef;border:1px solid #2f343e;border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,.35);font:13px "Segoe UI",system-ui,sans-serif';
    bar.textContent = message;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Yenile';
    button.style.cssText = 'font:inherit;font-weight:600;color:#fff;background:#d40000;border:0;border-radius:4px;padding:4px 12px;cursor:pointer';
    button.addEventListener('click', () => location.reload());
    bar.appendChild(button);
    document.body.appendChild(bar);
  }

  /** PWA: giriş ekranı beklemeden uygulamayı açar; anahtar ve yeni sürüm burada, sayfa açıldıktan sonra arka planda denetlenir.
      Anahtar geçersizse program cihazdan silinir ve giriş ekranına dönülür. Yeni sürüm iner; sayfa açıldığından beri
      kullanıcı hiçbir şeye tıklamadıysa ya da yazmadıysa kendiliğinden yenilenir, yoksa "Yenile" sorulur. */
  let shellPromise = null;
  /** Giriş ekranının kabuk dosyası (pwa/ppx-kabuk.js) bir kez yüklenir; denetim onunla yapılır */
  function loadShell() {
    if (!shellPromise) {
      shellPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${shellUrl}ppx-kabuk.js`;
        script.onload = () => resolve(window.PpxKabuk.createShell({ scope: shellUrl, caches: window.caches, storage: localStorage, indexedDB: window.indexedDB }));
        script.onerror = () => {
          shellPromise = null;
          reject(new Error('Giriş ekranının dosyası yüklenemedi.'));
        };
        document.head.appendChild(script);
      });
    }
    return shellPromise;
  }

  /* Sayfa açıldığından beri tıklama ya da tuş yoksa yarıda kalan iş de yoktur: yeni sürüm inince sayfa kendiliğinden
     yenilenir. Böylece programın içindeyken de bir kez yenilemek yeni sürümü getirir; çizim başladıysa sorulur. */
  let touched = false;
  if (pwa) {
    const touch = () => { touched = true; };
    window.addEventListener('pointerdown', touch, { capture: true, once: true });
    window.addEventListener('keydown', touch, { capture: true, once: true });
  }

  const programListeners = new Set();
  /** force: süre beklenmeden (ana ekrandaki "Güncellemeleri denetle"). Sonuç dinleyicilere de gider: hata görünür kalır. */
  async function checkProgram(force) {
    if (!force && Date.now() - Number(localStorage.getItem(PROGRAM_CHECK_KEY) || 0) < PROGRAM_CHECK_MS) return null;
    localStorage.setItem(PROGRAM_CHECK_KEY, String(Date.now()));
    let res;
    try {
      res = await (await loadShell()).start();
    } catch (e) {
      res = { state: 'error', error: e.message };
    }
    for (const fn of programListeners) fn(res);
    if (res.state === 'login') location.replace(shellUrl);
    // Ana ekranda ve dokunulmamış programda kaybolacak bir şey yok, hemen yenilenir; çizim yarıda kalmasın diye sorulur
    else if (res.updated && (window.PPX_LAUNCHER || !touched)) location.reload();
    else if (res.updated) showUpdated();
    return res;
  }

  /** Çıkış: önce depoyla eşitlenir. Gönderilemeyen kayıt varsa force olmadan çıkılmaz, çünkü giriş ekranı bu cihazdaki veriyi siler. */
  async function logout(options) {
    if (!pwa) return { ok: false, error: 'Çıkış yalnız web uygulamasında' };
    await api.ready();
    if (!(options && options.force)) {
      const s = await db.sync();
      if (s.pending) return { ok: false, pending: s.pending, error: s.error };
    }
    sessionStorage.setItem(LOGOUT_FLAG, '1');
    location.replace(shellUrl);
    return { ok: true };
  }

  // Sitede tek kapı giriş ekranıdır (pwa/). GitHub Pages yanlışlıkla deponun tamamını yayınlarsa program sayfası
  // doğrudan açılmaz; ortak anahtarsız açılan web uygulaması sayfası da hiçbir şey göstermeden giriş ekranına döner.
  // DOCX Toplu PDF'in aynı kökenli gizli çerçevesi bu kurala girmez (yukarıda docxPdf); kilitliyse yönlenmez, hata verir.
  const exposed = !pwa && /^https?:$/.test(location.protocol) && /\.github\.io$/i.test(location.hostname) && !(docxPdf && sameOriginFrame);
  const locked = exposed || (pwa && !hasKey());
  if (locked && !docxPdf) {
    document.documentElement.style.visibility = 'hidden';
    location.replace(exposed ? new URL('../pwa/', ortak).href : shellUrl);
  }

  /** DOCX Toplu PDF'in uyarısı: PDF depodaki son hâlden değil, bu cihazdaki kopyadan üretildiyse nedeni; yoksa boş */
  function syncWarning() {
    if (!db) return '';
    const s = db.status();
    if (s.mode === 'local' || !settings().token) return 'Veri bağlantısı yok: PDF bu tarayıcıdaki P&PX kopyasından üretildi';
    if (s.state === 'error' || s.state === 'offline') return `Depoyla eşitlenemedi, PDF bu cihazdaki kopyadan üretildi: ${s.error || s.state}`;
    return '';
  }

  /* ─── Doğrudan bağlantı: belge cihazda yoksa beklenir ───── */

  /** Bekleme perdesi; dönen işlev kaldırır */
  function bekleme(metin) {
    const p = document.createElement('div');
    p.setAttribute('role', 'status');
    p.style.cssText = "position:fixed;inset:0;z-index:940;display:grid;place-items:center;background:#1b1e24;color:#c6cbd5;font:15px 'Segoe UI',system-ui,sans-serif";
    p.textContent = metin;
    document.body.appendChild(p);
    return () => p.remove();
  }

  /** Adresteki proje bu cihazın kopyasında yoksa depodan alınması beklenir: DOCX makine sayfası depoyu okur, cihazdaki kopya
      geride kalmış olabilir. varMi() → (söz) proje var mı; ikinci deneme, proje depoya girmeden başlamış eşitleme içindir. */
  async function belgeBekle(varMi, metin) {
    if (!db || await varMi()) return;
    const kaldir = bekleme(metin || 'Proje açılıyor…');
    belgeBekleniyor = true;
    try {
      for (let i = 0; i < 2; i += 1) {
        await db.sync().catch(() => {});
        if (await varMi()) return;
      }
    } finally {
      belgeBekleniyor = false;
      kaldir();
    }
  }

  const api = {
    ready() {
      if (locked) {
        if (docxPdf) return Promise.reject(new Error(exposed ? 'P&PX programı bu adreste yalnız DOCX\'in içinden açılır' : MESAJ.anahtarYok));
        return new Promise(() => {});
      }
      if (!readyPromise) readyPromise = connect();
      return readyPromise;
    },
    db: () => db,
    belgeBekle,
    settings,
    docxPdf,
    syncWarning,
    /** DOCX ana ekranının adresi: ortak anahtar orada (Veri bağlantısı) girilir */
    docxHome,
    MESAJ,
    keyProblem,
    pwa,
    locked,
    shellUrl,
    logout,
    checkProgram: () => checkProgram(true),
    /** Cihazdaki programın kaydı: sha, at (commit zamanı), message (commit başlığı) */
    programInfo: async () => (pwa ? (await loadShell()).installed() : null),
    onProgramCheck: (fn) => programListeners.add(fn)
  };
  window.PpxBoot = api;

  // Programlar her zaman ortak veritabanıyla açılır (ortak anahtar yoksa bu tarayıcınınkiyle); klasör izni istenmez
  window.__PPX = api;
  applyActivePatches();

  // Doğrudan bağlantı (DOCX Makine sayfası): giriş ekranının adresi #ac=pid|pnomatik[&proje=<klasör> | &makine=<kayıt>] ise programa
  // geçilir (sayfa açıkken adres değişince de); program ?proje= ile o projeyi, P&ID ?makine= ile o makinenin kodlarını açar (engine/app.js > boot)
  if (!locked) {
    const yalin = (u) => u.split(/[?#]/)[0].replace(/index\.html$/, '');
    const dogrudan = () => {
      const q = new URLSearchParams(location.hash.slice(1));
      const hedef = { pid: pidUrl, pnomatik: pnxUrl }[q.get('ac')];
      if (!hedef || yalin(location.href) !== yalin(launcherUrl)) return;
      document.documentElement.style.visibility = 'hidden';
      const belge = ['proje', 'makine'].find((k) => q.get(k));
      location.replace(hedef + (belge ? `?${belge}=${encodeURIComponent(q.get(belge))}` : ''));
    };
    dogrudan();
    window.addEventListener('hashchange', dogrudan);
  }

  afterDom(() => {
    if (locked) return;
    addStyle(CSS + ACTIVE_CSS);
    addNav();
    watchSharedKey();
    if (pwa) {
      addAppLinks();
      // Açılışın işini engellemesin diye sayfa yüklendikten biraz sonra
      setTimeout(() => checkProgram(false), 1500);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkProgram(false);
      });
    }
  });
})();
