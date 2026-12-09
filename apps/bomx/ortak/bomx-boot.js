/* BOMX açılışı: bağlantı, veritabanı, eşitleme zamanlaması.
   P&PX'in ppx-boot.js dosyasından uyarlandı. BOMX tek sayfadır: ana ekran ve malzeme listesi düzenleyicisi
   aynı sayfadadır, sayfa değişmeden çalışılır. Sayfa dosyadan çift tıkla açılır; sunucu gerekmez.
   Bağlantı yalnız DOCX'in ortak anahtarıyladır (DOCX ana ekranı → Veri bağlantısı, localStorage 'docx_github'):
   program kendi anahtarını sormaz, depo ortak özel depo docx-veri, klasör bomx/. Ortak anahtar yoksa
   bu tarayıcının veritabanında çalışılır; kayıtlar anahtar girilince depoya gönderilir.
   resolveSettings tarayıcıya bağlı değildir; Node testleri aynı kodu çalıştırır. */

(function (root) {
  'use strict';

  /** DOCX kabuğunun ortak anahtarı (kabuk/anahtar.js yazar): { token, kullanici, bitis, kayit } */
  const SHARED_KEY = 'docx_github';
  /** Ortak veri deposu ve BOMX klasörü (bomx-veri 30.11.2026'dan beri arşivde) */
  const VERI = { repo: 'TheVanerr/docx-veri', klasor: 'bomx' };
  /** Eski kendi bağlantı ayarı (kendi anahtarı, yerel mod seçimi): artık okunmaz, açılışta silinir */
  const OLD_SETTINGS_KEY = 'bomx_ayarlar';
  /** DOCX ana ekranı (Veri bağlantısı orada); sitede /docx/apps/bomx/ → /docx/index.html */
  const DOCX_HOME = '../../index.html#ana';
  /** Bağlantı uyarıları: program anahtar sormaz, kullanıcıyı DOCX ana ekranına gönderir */
  const MESAJ = {
    anahtarYok: 'Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda.',
    anahtarGecersiz: "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı"
  };

  /**
   * Bağlantı ayarı yalnız ortak anahtardan çıkar; eski kayıtlı ayar (yerel mod, kendi anahtarı, bomx-veri) yok sayılır.
   * @param sharedRaw localStorage 'docx_github' değeri (JSON metni ya da null)
   * @returns ortak anahtar varsa { mode: 'github', repo, klasor, token, kullanici, tokenExpires }, yoksa { mode: 'yerel' }
   */
  function resolveSettings(sharedRaw) {
    let shared;
    try {
      shared = JSON.parse(sharedRaw) || {};
    } catch {
      shared = {};
    }
    const token = typeof shared.token === 'string' ? shared.token.trim() : '';
    if (!token) return { mode: 'yerel' };
    const bitis = Number(shared.bitis);
    return {
      mode: 'github',
      repo: VERI.repo,
      klasor: VERI.klasor,
      token,
      kullanici: String(shared.kullanici || ''),
      tokenExpires: Number.isFinite(bitis) && bitis > 0 ? bitis : null
    };
  }

  const pure = { SHARED_KEY, VERI, DOCX_HOME, MESAJ, resolveSettings };
  if (typeof module === 'object' && module.exports) {
    module.exports = pure;
    return;
  }

  /* ─── Tarayıcı ─────────────────────────────────────────── */

  const DB_NAME = 'bomx-veri';
  const FOREGROUND_SYNC_MS = 5 * 60 * 1000;
  const FOCUS_SYNC_GAP_MS = 60 * 1000;
  // Bu cihazda veri varsa açılış eşitlemeyi en çok bu kadar bekler; geç gelen değişiklik ekrana sonradan uygulanır
  const FIRST_SYNC_WAIT_MS = 600;

  let db = null;
  let readyPromise = null;
  const listeners = new Set();

  function readShared() {
    try {
      return localStorage.getItem(SHARED_KEY);
    } catch {
      return null;
    }
  }

  function settings() {
    return resolveSettings(readShared());
  }

  // Açılıştaki anahtar: kabukta değişince (girildi, yenilendi, silindi) program yeniden bağlanır
  const startToken = settings().token || '';

  // Eski kendi bağlantı ayarı silinir: içindeki kendi anahtarı artık kullanılmaz, burada kalmasın
  try {
    localStorage.removeItem(OLD_SETTINGS_KEY);
  } catch { /* gizli pencere */ }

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
    // Yerel çalışmada da aynı veritabanı: kayıtlar gönderilecek diye işaretli kalır, anahtar girilince depoya gider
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

  /** DOCX ana ekranındaki ortak anahtar değişince (başka sekmede ya da kabukta) fn çağrılır */
  function onSharedKeyChange(fn) {
    window.addEventListener('storage', (e) => {
      if (e.key !== null && e.key !== SHARED_KEY) return;
      if ((settings().token || '') !== startToken) fn();
    });
  }

  /** DOCX ana ekranını açar; kabuğun çerçevesindeyse kabuğun kendisi ana ekrana döner */
  function openDocxHome() {
    const url = new URL(DOCX_HOME, location.href).href;
    try {
      window.top.location.href = url;
    } catch {
      location.href = url;
    }
  }

  root.BomxBoot = {
    DB_NAME,
    DOCX_HOME,
    MESAJ,
    openDocxHome,
    ready() {
      if (!readyPromise) readyPromise = connect();
      return readyPromise;
    },
    db: () => db,
    settings,
    onSharedKeyChange,
    onStatus(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
