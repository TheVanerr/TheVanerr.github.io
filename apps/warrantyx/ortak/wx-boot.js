/* WarrantyX açılışı: veritabanı bağlantısı.
   Veritabanı ortak özel GitHub deposu docx-veri'nin warrantyx/ klasörüdür (30.11.2026'ya kadar warrantyx-veri deposu;
   o depo arşivde, eski ayar açılışta kendiliğinden yeni yere çevrilir). Her kayıt önce bu cihazın tarayıcı veritabanına
   (IndexedDB) yazılır, sonra en geç 1 dakikada bir tek commit olarak depoya gönderilir.
   Bağlantı ayarı ve erişim anahtarı yalnız bu tarayıcıda (localStorage) durur.
   Yayındaki sürüm (GitHub Pages) index.html'de sürüm damgası taşır (tools/yayin-hazirla.js basar). Yayında
   program yalnız bu klasöre erişimi olan anahtarla açılır (DOCX ana ekranındaki ortak anahtar ya da programa girilen):
   yerel mod ve depo seçimi yoktur. */

(function () {
  'use strict';

  const SETTINGS_KEY = 'wx_ayarlar';
  const DB_NAME = 'warrantyx-veri';
  const DEFAULT_REPO = 'TheVanerr/warrantyx-veri';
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
  if (PUBLISHED && 'serviceWorker' in navigator) {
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

  /* Ortak veri deposuna (docx-veri) taşınınca: { repo: 'TheVanerr/docx-veri', klasor: 'warrantyx' }.
     Eski depoyu gösteren ayar açılışta kendiliğinden yeni yere çevrilir. */
  const TASINMA = { repo: 'TheVanerr/docx-veri', klasor: 'warrantyx' };

  /** DOCX kabuğundaki ortak GitHub anahtarı (aynı sitedeki bütün programlar okur); yoksa boş */
  function sharedToken() {
    try {
      return String((JSON.parse(localStorage.getItem('docx_github')) || {}).token || '');
    } catch {
      return '';
    }
  }

  function settings() {
    let s;
    try {
      s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
    } catch {
      s = {};
    }
    const shared = sharedToken();
    // Ortak anahtar varsa program ayrıca anahtar sormaz; yerel mod seçildiyse dokunulmaz
    if (shared && s.mode !== 'yerel') s = Object.assign({}, s, { mode: 'github', repo: s.repo || DEFAULT_REPO, token: shared });
    if (TASINMA && s.mode === 'github' && (!s.repo || s.repo === DEFAULT_REPO)) s = Object.assign({}, s, TASINMA);
    return s;
  }

  function saveSettings(value) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  }

  /* ─── Durum yazısı ──────────────────────────────────────── */

  function statusText(s) {
    if (!s) return { text: '', cls: '' };
    if (s.mode === 'local') return { text: 'Yerel mod: veriler yalnız bu tarayıcıda', cls: 'warn' };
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

  /** Depoyu dener; müşteri verisi açık depoya yazılmasın diye yalnız özel depo kabul edilir.
      Yayında depo sabittir: anahtar bu depoya erişemiyorsa program açılmaz. */
  async function connectGitHub(repo, token) {
    // Ortak depo yazılırsa (ya da eski depo) klasörsüz bağlanılmaz: öbür programların dosyaları buraya inmesin
    const target = TASINMA && (PUBLISHED || !repo || repo === DEFAULT_REPO || repo === TASINMA.repo) ? TASINMA : { repo: PUBLISHED ? DEFAULT_REPO : repo };
    const remote = remoteFor(target.repo, token, target.klasor);
    const info = await remote.info();
    if (!info.private) throw new Error('Bu depo herkese açık. Müşteri verileri için özel (Private) depo gerekir.');
    saveSettings(Object.assign({ mode: 'github', repo: remote.id, token }, target.klasor ? { klasor: target.klasor } : {}));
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
    DEFAULT_REPO,
    /** Verinin yeri (ekranda gösterilir): docx-veri/warrantyx ya da eski depo */
    VERI_YERI: TASINMA ? `${TASINMA.repo}/${TASINMA.klasor}` : DEFAULT_REPO,
    VERI_DEPOSU: TASINMA ? TASINMA.repo : DEFAULT_REPO,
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
    connectGitHub,
    watchVersion,
    useLocal: () => saveSettings({ mode: 'yerel' }),
    /** Anahtar silinir, veriler bu cihazda kalır. Yayında program yeniden anahtar ister. */
    disconnect: () => saveSettings(PUBLISHED ? {} : { mode: 'yerel' })
  };
})();
