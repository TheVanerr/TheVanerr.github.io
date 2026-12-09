/* WarrantyX açılışı: veritabanı bağlantısı.
   Veritabanı ortak özel GitHub deposu docx-veri'nin warrantyx/ klasörüdür. Her kayıt önce bu cihazın tarayıcı
   veritabanına (IndexedDB) yazılır, sonra en geç 1 dakikada bir tek commit olarak depoya gönderilir.
   Anahtar yalnız DOCX ana ekranındaki "Veri bağlantısı"na girilen ortak anahtardır (localStorage 'docx_github',
   aynı sitedeki bütün programlar okur); program ayrıca anahtar ya da depo sormaz. Eski sürümlerin kendi bağlantı
   ayarı (wx_ayarlar: kendi anahtarı, yerel mod, eski warrantyx-veri deposu) artık okunmaz, açılışta silinir.
   Ortak anahtar yoksa: yayındaki sürüm (GitHub Pages, index.html'de sürüm damgası; tools/yayin-hazirla.js basar)
   açılmaz, DOCX ana ekranına yönlendirir; dosyadan ya da yerel sunucudan açılan kopya yerel modda çalışır, kayıtlar
   bu tarayıcıda bekler ve anahtar girilince depoya gönderilir. */

(function () {
  'use strict';

  /** Eski sürümlerin bağlantı ayarı (kendi anahtarı ya da yerel mod): artık okunmaz, açılışta silinir */
  const ESKI_AYAR = 'wx_ayarlar';
  /** DOCX kabuğundaki ortak GitHub anahtarı: { token, kullanici, bitis, kayit } */
  const ORTAK_ANAHTAR = 'docx_github';
  /** Verinin yeri: ortak özel depo docx-veri, WarrantyX'in klasörü */
  const VERI = { repo: 'TheVanerr/docx-veri', klasor: 'warrantyx' };
  const DB_NAME = 'warrantyx-veri';
  const ANAHTAR_YOK = 'Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda.';
  const FOREGROUND_SYNC_MS = 5 * 60 * 1000;
  const FOCUS_SYNC_GAP_MS = 60 * 1000;
  // Bu cihazda veri varsa açılış eşitlemeyi en çok bu kadar bekler; geç gelen değişiklik ekrana sonradan uygulanır
  const FIRST_SYNC_WAIT_MS = 600;
  const VERSION_CHECK_MS = 5 * 60 * 1000;

  const versionMeta = document.querySelector('meta[name="wx-surum"]');
  const VERSION = {
    surum: (versionMeta && versionMeta.content) || '',
    tarih: (versionMeta && versionMeta.dataset.tarih) || '',
    /** Sonradan yüklenen dosyaların içerik özeti */
    dosyalar: (() => {
      try {
        return JSON.parse(versionMeta.dataset.dosyalar || '{}');
      } catch {
        return {};
      }
    })()
  };
  const PUBLISHED = !!VERSION.surum;

  /** Sonradan yüklenen dosyanın adresi: yayında içerik özeti eklenir, değişmeyen dosya önbellekten gelir */
  const versioned = (src) => {
    const v = VERSION.dosyalar[src] || VERSION.surum;
    return v ? `${src}?v=${v}` : src;
  };

  // Yayında uygulama katmanı (sw.js): kurulabilir uygulama, çevrimdışı açılış, açılışta son sürüm
  // DOCX Toplu PDF (gizli çerçeve, ?docx-pdf=1): uygulama katmanı kaydedilmez
  const DOCX_PDF = typeof location !== 'undefined' && /[?&]docx-pdf=1(&|$)/.test(location.search);
  if (PUBLISHED && 'serviceWorker' in navigator && !DOCX_PDF) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { /* uygulama katmanı olmadan da çalışır */ });
    });
  }

  const README = {
    message: 'WarrantyX veri deposu',
    text: [
      '# WarrantyX veri deposu',
      '',
      'Dolfin garanti belgeleri ve CE uygunluk beyanları. Bu depo WarrantyX programı tarafından yönetilir; dosyaları elle değiştirmeyin.',
      '',
      '- `ayarlar.json`: firma bilgileri ve garanti varsayılanları',
      '- `belgeler/<Seri No>.json`: her garanti belgesi bir dosya',
      '- `ce/<Seri No>.json`: her CE belgesi bir dosya',
      '- `imzalar/<ad>.png`: CE belgelerinin imzaları (yalnız bu özel depoda; depo açılmamalı)',
      '',
      'Eski bir sürüm GitHub geçmişinden alınabilir.',
      ''
    ].join('\n')
  };

  let db = null;
  let readyPromise = null;

  /** DOCX kabuğundaki ortak GitHub anahtarı (aynı sitedeki bütün programlar okur); yoksa boş */
  function sharedToken() {
    try {
      return String((JSON.parse(localStorage.getItem(ORTAK_ANAHTAR)) || {}).token || '');
    } catch {
      return '';
    }
  }

  // Eski sürümün kendi anahtarı bu tarayıcıda kalmasın; bekleyen kayıtlar IndexedDB'de olduğu için kaybolmaz
  try {
    localStorage.removeItem(ESKI_AYAR);
  } catch { /* depolama kapalıysa okunacak eski ayar da yoktur */ }

  /** Bağlantı yalnız ortak anahtardan çıkar. Anahtar yoksa mode: yayında boş (program açılmaz), kopyada 'yerel'. */
  function settings() {
    const token = sharedToken();
    if (token) return { mode: 'github', repo: VERI.repo, klasor: VERI.klasor, token };
    return { mode: PUBLISHED ? '' : 'yerel', anahtarYok: true };
  }

  /* ─── Durum yazısı ──────────────────────────────────────── */

  function statusText(s) {
    if (!s) return { text: '', cls: '' };
    if (s.mode === 'local') return { text: 'Veri bağlantısı yok: kayıtlar yalnız bu tarayıcıda', cls: 'warn' };
    // Ortak anahtar geçersiz ya da süresi dolmuş: kayıt bu cihazda bekler, çare DOCX ana ekranındadır
    if (s.state === 'error' && s.auth) return { text: s.error, cls: 'err' };
    if (s.state === 'error') return { text: `Depoya gönderilemedi, bu cihazda kayıtlı. ${s.error}`, cls: 'err' };
    if (s.state === 'offline') return { text: `Çevrimdışı: ${s.pending} dosya bu cihazda bekliyor`, cls: 'warn' };
    if (s.state === 'syncing') return { text: 'Eşitleniyor…', cls: '' };
    if (s.pending) return { text: `Bu cihazda kayıtlı, ${s.pending} dosya depoya gönderilecek`, cls: '' };
    const time = s.lastSync ? new Date(s.lastSync).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
    return { text: `Depoda kayıtlı${time ? ` · ${time}` : ''}`, cls: 'ok' };
  }

  function renderChip(status) {
    const chip = document.getElementById('wxChip');
    if (!chip) return;
    const { text, cls } = statusText(status);
    chip.textContent = text;
    chip.className = `wx-chip ${cls}`;
    chip.hidden = !text;
  }

  /* ─── Bağlantı ──────────────────────────────────────────── */

  async function lockFn() {
    // Sekmeler aynı anda göndermesin; tarayıcı kilit vermezse kilitsiz devam edilir
    try {
      await navigator.locks.query();
      return (fn) => navigator.locks.request('wx-sync', fn);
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

  const remoteFor = (repo, token, klasor) => WxGitHub.createRemote({ repo, token, klasor, readme: README });

  async function connect() {
    const { mode, repo, token, klasor } = settings();
    const remote = mode === 'github' ? remoteFor(repo, token, klasor) : null;
    const local = WxDb.indexedDbLocal(DB_NAME);
    db = WxDb.createDb({ local, remote, lock: await lockFn() });
    db.onStatus(renderChip);
    renderChip(db.status());
    await db.refreshPending();
    if (remote) {
      // Bu cihazda veri varsa açılış ağa takılmaz; yoksa ilk alma bitmeden gösterilecek bir şey yok
      const first = db.sync();
      if ((await db.list()).length) await Promise.race([first, new Promise((r) => setTimeout(r, FIRST_SYNC_WAIT_MS))]);
      else await first;
      watchPage();
    }
    return db;
  }

  /** Yayında program açıkken yeni sürüm çıkarsa onNew bir kez çağrılır */
  function watchVersion(onNew) {
    if (!PUBLISHED) return;
    let last = 0;
    let found = false;
    const check = async () => {
      if (found || document.visibilityState !== 'visible' || Date.now() - last < FOCUS_SYNC_GAP_MS) return;
      last = Date.now();
      try {
        const res = await fetch(`surum.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const latest = await res.json();
        if (latest.surum && latest.surum !== VERSION.surum) {
          found = true;
          onNew(latest);
        }
      } catch { /* çevrimdışı: sonraki denemede bakılır */ }
    };
    document.addEventListener('visibilitychange', check);
    setInterval(check, VERSION_CHECK_MS);
    check();
  }

  window.WxBoot = {
    /** Verinin yeri (ekranda gösterilir): docx-veri/warrantyx */
    VERI_YERI: `${VERI.repo}/${VERI.klasor}`,
    ORTAK_ANAHTAR,
    ANAHTAR_YOK,
    /** DOCX ana ekranı (Veri bağlantısı orada): sitede /docx/index.html, program /docx/apps/warrantyx/ altında */
    DOCX_ANA_EKRAN: '../../index.html',
    VERSION,
    PUBLISHED,
    versioned,
    ready() {
      if (!readyPromise) readyPromise = connect();
      return readyPromise;
    },
    db: () => db,
    settings,
    statusText,
    watchVersion
  };
})();
