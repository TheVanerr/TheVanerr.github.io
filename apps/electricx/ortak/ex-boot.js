/* ELECTRICX açılışı: veritabanı bağlantısı ve programlarla kabuk arasındaki haberleşme.
   Programlar kabuğun (index.html) içinde iframe olarak çalışır, sekme değişince durumlarını kaybetmez.
   Depoyla yalnız kabuk eşitler; gömülü program aynı tarayıcı veritabanına yazar ve kabuğa haber verir.
   Program doğrudan açılırsa (kabuksuz) kendi eşitlemesini yapar. Sayfalar çift tıkla açılır, sunucu gerekmez. */

(function () {
  'use strict';

  /* Önizleme (salt okunur): adreste ?onizleme varsa bu sekme veriyi depodan okur ama hiçbir yere yazmaz.
     - Depoya yazma iki katta kapalı: bağlantı GET dışı isteği reddeder (ex-github), eşitleme yalnız alır (ex-db).
     - Yerel veritabanı ayrıdır (electricx-onizleme): denemeler asıl veritabanına karışmaz, sonradan da gönderilmez.
       Sekme ilk açılışta bu veritabanını sıfırlar, depodan taze iner; sayfa yenilenince denemeler kalır.
     - Bilgisayardaki klasörlere yazma (Pano Etiketi «Bu bilgisayar») kapalıdır; okuma serbesttir.
     - Ayar ayrıdır: önizlemede bağlanılan (tercihen yalnız okuma izinli) anahtar asıl ayarı değiştirmez.
     Bayrak sekmeye özeldir (sessionStorage): sekme kapanınca önizleme biter, başka sekmeler normal çalışır. */
  const ONIZLEME_KEY = 'electricx_onizleme';
  const onizleme = (() => {
    const param = new URLSearchParams(location.search).has('onizleme');
    try {
      const vardi = !!sessionStorage.getItem(ONIZLEME_KEY);
      if (param && !vardi) sessionStorage.setItem(ONIZLEME_KEY, '1');
      return { acik: param || vardi, yeni: param && !vardi };
    } catch {
      return { acik: param, yeni: false };
    }
  })();

  const ASIL_AYAR = 'electricx_ayarlar';
  const SETTINGS_KEY = onizleme.acik ? 'electricx_onizleme_ayarlar' : ASIL_AYAR;
  const DB_NAME = onizleme.acik ? 'electricx-onizleme' : 'electricx-veri';
  const FOREGROUND_SYNC_MS = 5 * 60 * 1000;
  const FOCUS_SYNC_GAP_MS = 60 * 1000;
  // Bu cihazda veri varsa açılış eşitlemeyi en çok bu kadar bekler; geç gelen değişiklik ekrana sonradan uygulanır
  const FIRST_SYNC_WAIT_MS = 600;
  // Arşiv PDF'leri büyüyebilir: her cihaz bütün arşivi indirmesin, açıldığında insin.
  // ES/ geçmiş müşteri şemalarıdır (yalnız veri deposunda); programlar okumaz, hiçbir cihaza kendiliğinden inmez.
  const lazy = (path) => /^(SEMA\/dosyalar|ES)\//.test(path);

  const ortak = new URL('.', document.currentScript.src);
  const anaUrl = new URL('../index.html', ortak).href;
  const kabuk = !!window.EX_KABUK;
  const gomulu = !kabuk && window.parent !== window;

  let db = null;
  let readyPromise = null;
  const degisenler = new Set();
  const gorunurler = new Set();

  /* Önizlemede bilgisayardaki klasörlere yazma kapalı: dosya yazma, oluşturma ve silme reddedilir.
     Kabuktaki köprü (ex-yerel) gerçek tutamaçları kullandığı için o da buradan geçer. */
  if (onizleme.acik) {
    const red = () => Promise.reject(new DOMException('Önizleme: bilgisayardaki klasöre yazma kapalı (salt okunur).', 'NotAllowedError'));
    const F = window.FileSystemFileHandle && window.FileSystemFileHandle.prototype;
    const K = window.FileSystemDirectoryHandle && window.FileSystemDirectoryHandle.prototype;
    if (F && F.createWritable) F.createWritable = red;
    if (F && F.createSyncAccessHandle) F.createSyncAccessHandle = red;
    if (K) {
      for (const ad of ['getFileHandle', 'getDirectoryHandle']) {
        const asil = K[ad];
        if (asil) K[ad] = function (isim, o) { return o && o.create ? red() : asil.call(this, isim, o); };
      }
      if (K.removeEntry) K.removeEntry = red;
    }
    if (window.showSaveFilePicker) window.showSaveFilePicker = red;
    if (!gomulu) document.title = `ÖNİZLEME · ${document.title}`;
  }

  const DEFAULT_REPO = 'TheVanerr/electricx-veri';
  /* Veri ortak depoda: docx-veri, electricx/ klasörü (electricx-veri 30.11.2026'dan beri arşivde).
     Eski depoyu (ya da klasörsüz ortak depoyu) gösteren ayar açılışta kendiliğinden yeni yere çevrilir. */
  const TASINMA = { repo: 'TheVanerr/docx-veri', klasor: 'electricx' };
  const OLD_NAME = 'electricx-veri';
  /** Eski depo ya da ortak depo (sahibi ne olursa olsun) → aynı sahibin ortak deposundaki electricx/ klasörü; değilse null */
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

  function ayarOku(key) {
    try {
      return JSON.parse(localStorage.getItem(key)) || {};
    } catch {
      return {};
    }
  }

  function settings() {
    // Önizlemenin kendi ayarı yoksa asıl ayar okunur (yazma yine kapalıdır); kendi anahtarı varsa o kullanılır
    const kendi = onizleme.acik ? ayarOku(SETTINGS_KEY) : null;
    let s = kendi && kendi.mode ? kendi : ayarOku(ASIL_AYAR);
    const shared = sharedToken();
    // Ortak anahtar varsa program ayrıca anahtar sormaz; yerel mod seçildiyse ya da önizlemeye ayrı anahtar verildiyse dokunulmaz
    if (shared && s.mode !== 'yerel' && !(kendi && kendi.token)) s = Object.assign({}, s, { mode: 'github', repo: s.repo || DEFAULT_REPO, token: shared });
    if (TASINMA && s.mode === 'github') s = Object.assign({}, s, movedTarget(s.repo || DEFAULT_REPO) || {});
    return s;
  }

  function saveSettings(value) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  }

  function afterDom(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  /* ─── Durum yazısı ──────────────────────────────────────── */

  function chipText(s) {
    if (onizleme.acik) {
      const ek = s.state === 'error' ? ` · ${s.error}` : s.state === 'syncing' ? ' · depodan alınıyor…' : s.pending ? ` · ${s.pending} değişiklik yalnız bu sekmede` : '';
      return { text: `ÖNİZLEME · salt okunur, depoya ve klasöre yazılmaz${ek}`, cls: 'warn' };
    }
    if (s.mode === 'local') return { text: 'Yerel mod: veriler yalnız bu tarayıcıda', cls: 'warn yerel' };
    if (s.state === 'error') return { text: `Depoya gönderilemedi, bu cihazda kayıtlı. ${s.error}`, cls: 'err' };
    if (s.state === 'offline') return { text: `Çevrimdışı: ${s.pending} dosya bu cihazda bekliyor`, cls: 'warn' };
    if (s.state === 'syncing') return { text: 'Eşitleniyor…', cls: '' };
    if (s.pending) return { text: `Bu cihazda kayıtlı, ${s.pending} dosya depoya gönderilecek`, cls: '' };
    const time = s.lastSync ? new Date(s.lastSync).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
    return { text: `Depoda kayıtlı${time ? ` · ${time}` : ''}`, cls: '' };
  }

  /** Program kabuksuz açıldığında köşedeki durum yazısı */
  function renderChip(status) {
    afterDom(() => {
      let chip = document.getElementById('exChip');
      if (!chip) {
        chip = document.createElement('a');
        chip.id = 'exChip';
        chip.href = anaUrl;
        chip.title = 'Ana ekran: veritabanı ve yedek';
        chip.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:900;padding:5px 10px;border-radius:6px;font:12px 'Segoe UI',system-ui,sans-serif;background:#23272f;color:#c6cbd5;border:1px solid #2f343e;box-shadow:0 4px 14px rgba(0,0,0,.35);max-width:460px;text-decoration:none";
        document.body.appendChild(chip);
      }
      const { text, cls } = chipText(status);
      chip.textContent = text;
      chip.style.color = cls.includes('err') ? '#ff8585' : cls.includes('warn') ? '#ffd479' : '#c6cbd5';
    });
  }

  /* ─── Bağlantı ──────────────────────────────────────────── */

  async function lockFn() {
    // Sekmeler aynı anda göndermesin; tarayıcı bu dosya için kilit vermezse kilitsiz devam edilir
    try {
      await navigator.locks.query();
      return (fn) => navigator.locks.request('electricx-sync', fn);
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

  /** Önizleme sekmesi ilk açılışta temiz başlar: önceki denemeler silinir, veri depodan taze iner */
  function onizlemeSifirla() {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(DB_NAME);
        req.onsuccess = req.onerror = () => resolve();
        req.onblocked = () => setTimeout(resolve, 1500);
      } catch {
        resolve();
      }
    });
  }

  async function connect() {
    const { mode, repo, token, klasor } = settings();
    const remote = mode === 'github' ? ExGitHub.createRemote({ repo, token, klasor, saltOkunur: onizleme.acik }) : null;
    if (onizleme.yeni && !gomulu) await onizlemeSifirla();
    const local = ExDb.indexedDbLocal(DB_NAME);

    if (gomulu) {
      // Depoya kabuk gönderir; bu sayfa yalnız baytı inmemiş dosyaları okumak için depoya bakar
      db = ExDb.createDb({
        local,
        remote: null,
        blobSource: remote,
        lazy,
        onWrite: () => window.parent.postMessage({ ex: 'yazildi' }, '*')
      });
      return db;
    }

    db = ExDb.createDb({ local, remote, lazy, merge: ExDb.mergeTermShards, lock: await lockFn() });
    db.onStatus((s) => {
      if (!kabuk) renderChip(s);
      if (s.state === 'ok' && s.changed && s.changed.length) for (const fn of degisenler) fn(s.changed);
    });
    if (!kabuk) renderChip(db.status());
    await db.refreshPending();
    if (remote) {
      // Yerel veri varsa açılış ağa takılmaz; yoksa ilk alma bitmeden gösterilecek bir şey yok
      const first = db.sync();
      if (ExAktar.hasProgramData(await db.list())) await Promise.race([first, new Promise((r) => setTimeout(r, FIRST_SYNC_WAIT_MS))]);
      else await first;
      watchPage();
    }
    return db;
  }

  /* ─── Kurulum (ana ekrandan) ────────────────────────────── */

  /** Depoyu dener; açık depoya müşteri verisi yazılmasın diye yalnız özel depo kabul edilir */
  async function connectGitHub(repo, token) {
    // Ortak depo klasörsüz bağlanmaz: öbür programların dosyaları buraya inmesin
    const target = movedTarget(repo || DEFAULT_REPO) || { repo };
    const remote = ExGitHub.createRemote({ repo: target.repo, token, klasor: target.klasor });
    const info = await remote.info();
    if (!info.private) throw new Error('Bu depo herkese açık. Müşteri verileri için özel (Private) depo gerekir.');
    saveSettings(Object.assign({ mode: 'github', repo: remote.id, token }, target.klasor ? { klasor: target.klasor } : {}));
  }

  /* ─── Kabukla haberleşme ────────────────────────────────── */

  if (gomulu) {
    window.addEventListener('message', (e) => {
      if (e.source !== window.parent || !e.data) return;
      if (e.data.ex === 'degisti') for (const fn of degisenler) fn(e.data.paths || []);
      if (e.data.ex === 'gorunur') for (const fn of gorunurler) fn();
    });
    afterDom(() => {
      const send = () => window.parent.postMessage({ ex: 'baslik', baslik: document.title }, '*');
      send();
      const title = document.querySelector('title');
      if (title) new MutationObserver(send).observe(title, { childList: true, characterData: true, subtree: true });
    });
  }

  const api = {
    ready() {
      if (!readyPromise) readyPromise = connect();
      return readyPromise;
    },
    db: () => db,
    settings,
    connectGitHub,
    useLocal: () => saveSettings({ mode: 'yerel' }),
    /** Anahtar silinir, veriler bu cihazda kalır */
    disconnect: () => saveSettings({ mode: 'yerel' }),
    /** Başka cihazdan ya da başka çerçeveden değişen yollar. fn(paths) */
    onChanged: (fn) => {
      degisenler.add(fn);
      return () => degisenler.delete(fn);
    },
    /** Kullanıcı bu programın sekmesine döndü */
    onVisible: (fn) => {
      gorunurler.add(fn);
      return () => gorunurler.delete(fn);
    },
    /** Kabuğun başka sekmesini açar; kabuksuz sayfada ana ekrana gider */
    git: (program) => {
      if (gomulu) window.parent.postMessage({ ex: 'git', program }, '*');
      else location.href = program === 'ana' ? anaUrl : `${anaUrl}#${program}`;
    },
    chipText,
    /** Bu sekme önizlemede (salt okunur) mı */
    onizleme: onizleme.acik,
    gomulu,
    kabuk,
    anaUrl
  };
  window.ExBoot = api;

  // Kurulum yapılmamışsa programlar veri yerini bilemez, ana ekrana dönülür
  if (!kabuk && !settings().mode && !window.claude) location.replace(anaUrl);
})();
