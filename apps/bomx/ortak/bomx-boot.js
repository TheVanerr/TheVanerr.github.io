/* BOMX açılışı: bağlantı ayarı (yalnız bu tarayıcıda), veritabanı, eşitleme zamanlaması.
   P&PX'in ppx-boot.js dosyasından uyarlandı. BOMX tek sayfadır: kurulum ekranı, ana ekran ve
   malzeme listesi düzenleyicisi aynı sayfadadır, sayfa değişmeden çalışılır.
   Sayfa dosyadan çift tıkla açılır; sunucu gerekmez. */

(function () {
  'use strict';

  const SETTINGS_KEY = 'bomx_ayarlar';
  const DB_NAME = 'bomx-veri';
  const FOREGROUND_SYNC_MS = 5 * 60 * 1000;
  const FOCUS_SYNC_GAP_MS = 60 * 1000;
  // Bu cihazda veri varsa açılış eşitlemeyi en çok bu kadar bekler; geç gelen değişiklik ekrana sonradan uygulanır
  const FIRST_SYNC_WAIT_MS = 600;

  let db = null;
  let readyPromise = null;
  const listeners = new Set();

  /** Varsayılan depo (kurulumda yalnız "bomx-veri" yazılınca sahibi anahtardan bulunur) */
  const DEFAULT_REPO = 'TheVanerr/bomx-veri';
  /* Veri ortak depoda: docx-veri, bomx/ klasörü (bomx-veri 30.11.2026'dan beri arşivde).
     Eski depoyu (ya da klasörsüz ortak depoyu) gösteren ayar açılışta kendiliğinden yeni yere çevrilir. */
  const TASINMA = { repo: 'TheVanerr/docx-veri', klasor: 'bomx' };
  const OLD_NAME = 'bomx-veri';
  /** Eski depo ya da ortak depo (sahibi ne olursa olsun) → aynı sahibin ortak deposundaki bomx/ klasörü; değilse null */
  function movedTarget(repo) {
    if (!TASINMA) return null;
    const [owner, name] = String(repo || '').split('/');
    if (!owner || (name !== OLD_NAME && name !== TASINMA.repo.split('/')[1])) return null;
    return { repo: `${owner}/${TASINMA.repo.split('/')[1]}`, klasor: TASINMA.klasor };
  }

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
    if (TASINMA && s.mode === 'github') s = Object.assign({}, s, movedTarget(s.repo || DEFAULT_REPO) || {});
    return s;
  }

  function saveSettings(value) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function lockFn() {
    // Sekmeler aynı anda göndermesin; tarayıcı bu dosya için kilit vermezse kilitsiz devam edilir
    try {
      await navigator.locks.query();
      return (fn) => navigator.locks.request('bomx-sync', fn);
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
    const s = settings();
    const remote = s.mode === 'github' ? BomxGitHub.createRemote({ repo: s.repo, token: s.token, klasor: s.klasor }) : null;
    const local = BomxDb.indexedDbLocal(DB_NAME);
    db = BomxDb.createDb({ local, remote, lock: await lockFn(), merge: BomxModel.mergeFile, backupFormat: 'bomx-yedek' });
    db.onStatus((status) => {
      for (const fn of listeners) fn(status);
    });
    await db.refreshPending();
    if (remote) {
      // Yerel veri varsa açılış ağa takılmaz; yoksa ilk alma bitmeden gösterilecek bir şey yok
      const first = db.sync();
      const hasData = (await db.list()).some((r) => r.path.startsWith('BOM/'));
      if (hasData) await Promise.race([first, wait(FIRST_SYNC_WAIT_MS)]);
      else await first;
      watchPage();
    }
    return db;
  }

  /** "https://github.com/ben/bomx-veri.git", "ben/bomx-veri" ya da yalnız "bomx-veri" */
  function normalizeRepo(input) {
    return String(input || '').trim()
      .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
      .replace(/^git@github\.com:/i, '')
      .replace(/\.git$/i, '')
      .replace(/\/+$/, '')
      .replace(/\s+/g, '');
  }

  /**
   * Depoyu ve anahtarı dener. Açık depoya müşteri ve fiyat bilgisi yazılmasın diye yalnız özel depo kabul edilir.
   * Depo adı yalnız "docx-veri" (ya da eski "bomx-veri") yazılmışsa sahibi anahtardan bulunur; ikisi de ortak deponun bomx/ klasörüdür.
   */
  async function connectGitHub(repoInput, tokenInput) {
    const token = String(tokenInput || '').trim();
    if (!token) throw new Error('Erişim anahtarı gerekli.');
    let repo = normalizeRepo(repoInput) || (TASINMA ? TASINMA.repo.split('/')[1] : OLD_NAME);
    if (!repo.includes('/')) {
      const me = await BomxGitHub.whoAmI(token);
      repo = `${me.login}/${repo}`;
    }
    // Ortak depo klasörsüz bağlanmaz: öbür programların dosyaları buraya inmesin
    const target = movedTarget(repo) || { repo };
    const remote = BomxGitHub.createRemote({ repo: target.repo, token, klasor: target.klasor });
    let info;
    try {
      info = await remote.info();
    } catch (e) {
      if (e && e.notFound) {
        throw new Error(`"${repo}" deposu bulunamadı ya da anahtar bu depoya izinli değil. Depo adını ve anahtarın "Only select repositories" altında bu depoyu seçtiğinizi kontrol edin.`);
      }
      throw e;
    }
    if (!info.private) throw new Error('Bu depo herkese açık. Müşteri ve fiyat bilgisi içerdiği için özel (Private) depo gerekir.');
    saveSettings(Object.assign({ mode: 'github', repo: remote.id, token, connectedAt: Date.now(), tokenExpires: info.tokenExpires || null, url: info.url },
      target.klasor ? { klasor: target.klasor } : {}));
    return { repo: remote.id, info };
  }

  window.BomxBoot = {
    DB_NAME,
    ready() {
      if (!readyPromise) readyPromise = connect();
      return readyPromise;
    },
    db: () => db,
    settings,
    normalizeRepo,
    connectGitHub,
    useLocal: () => saveSettings({ mode: 'yerel', lastRepo: settings().lastRepo || settings().repo || '' }),
    /** Anahtar silinir, veriler bu cihazda kalır; yeniden bağlanınca gönderilir */
    disconnect: () => {
      const s = settings();
      saveSettings({ mode: 'yerel', lastRepo: s.repo || s.lastRepo || '' });
    },
    onStatus(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
})();
