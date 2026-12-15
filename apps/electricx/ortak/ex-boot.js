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
     - Anahtar DOCX'in ortak anahtarıdır (önizleme ayrı anahtar sormaz); yazma yine programda kapalıdır.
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

  const DB_NAME = onizleme.acik ? 'electricx-onizleme' : 'electricx-veri';
  const FOREGROUND_SYNC_MS = 5 * 60 * 1000;
  const FOCUS_SYNC_GAP_MS = 60 * 1000;
  // Bu cihazda veri varsa açılış eşitlemeyi en çok bu kadar bekler; geç gelen değişiklik ekrana sonradan uygulanır
  const FIRST_SYNC_WAIT_MS = 600;
  const ESITLE_BEKLE_MS = 30000;
  // Şema projelerinin PDF'leri büyüyebilir: her cihaz bütün projeleri indirmesin, açıldığında insin.
  // ES/ geçmiş müşteri şemalarıdır (yalnız veri deposunda); programlar okumaz, hiçbir cihaza kendiliğinden inmez.
  const lazy = (path) => /^ES\//.test(path) || /^SEMA\/projeler\/.+\.pdf$/i.test(path);

  const ortak = new URL('.', document.currentScript.src);
  const anaUrl = new URL('../index.html', ortak).href;
  // DOCX ana ekranı (Veri bağlantısı burada): sitede /docx/apps/electricx/ → /docx/index.html, yerel testte depo kökü aynı düzende
  const docxUrl = new URL('../../../index.html', ortak).href;
  const kabuk = !!window.EX_KABUK;
  // DOCX Toplu PDF (?docx-pdf=1): DOCX makine sayfasının gizli çerçevesi; ELECTRICX kabuğu yoktur, sayfa kendisi eşitler
  const docxPdf = /[?&]docx-pdf=1(&|$)/.test(location.search);
  const gomulu = !kabuk && !docxPdf && window.parent !== window;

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

  /* Veri bağlantısı: yalnız DOCX ana ekranındaki ortak anahtar (ExGitHub.veriAyari). Anahtar varsa ortak depo docx-veri,
     electricx/ klasörü; yoksa program yine açılır, kayıtlar bu tarayıcının veritabanında (depoya bağlıykenki veritabanıyla aynı)
     gönderilmek üzere bekler ve anahtar girilince depoya gider. Programda ayrı anahtar, depo ya da yerel mod seçimi yoktur. */
  function tarayiciDeposu() {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  function settings() {
    return ExGitHub.veriAyari(tarayiciDeposu());
  }

  // Eski kendi ayarları (programın kendi anahtarı, yerel mod seçimi) artık okunmaz; anahtar tarayıcıda boşuna kalmasın.
  // Önizleme salt okunurdur, orada silinmez.
  if (!onizleme.acik) {
    try {
      for (const eski of ['electricx_ayarlar', 'electricx_onizleme_ayarlar']) localStorage.removeItem(eski);
    } catch { /* depolama kapalı */ }
  }

  function afterDom(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  /* ─── Durum yazısı ──────────────────────────────────────── */

  const BAGLANTI_YOK = 'Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda.';
  const ANAHTAR_GECERSIZ = "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı";

  function chipText(s) {
    if (onizleme.acik) {
      const ek = s.state === 'error' ? ` · ${s.error}` : s.state === 'syncing' ? ' · depodan alınıyor…' : s.pending ? ` · ${s.pending} değişiklik yalnız bu sekmede` : '';
      return { text: `ÖNİZLEME · salt okunur, depoya ve klasöre yazılmaz${ek}`, cls: 'warn' };
    }
    // s veritabanının durumudur (ExDb): mode 'local' = depo bağlantısı yok (DOCX'te ortak anahtar girilmemiş)
    if (s.mode === 'local') return { text: BAGLANTI_YOK, cls: 'warn yerel' };
    if (s.state === 'error' && s.auth) return { text: ANAHTAR_GECERSIZ, cls: 'err' };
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
        chip.target = '_top';
        chip.title = 'Ana ekran: veritabanı ve yedek';
        chip.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:900;padding:5px 10px;border-radius:6px;font:12px 'Segoe UI',system-ui,sans-serif;background:#23272f;color:#c6cbd5;border:1px solid #2f343e;box-shadow:0 4px 14px rgba(0,0,0,.35);max-width:460px;text-decoration:none";
        document.body.appendChild(chip);
      }
      const { text, cls } = chipText(status);
      // Anahtar yoksa ya da geçersizse köşe yazısı DOCX ana ekranına (Veri bağlantısı) götürür
      chip.href = !onizleme.acik && (status.mode === 'local' || status.auth) ? docxUrl : anaUrl;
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
      // Toplu PDF güncel veriden üretir: ilk alma her zaman beklenir
      if (!docxPdf && ExAktar.hasProgramData(await db.list())) await Promise.race([first, new Promise((r) => setTimeout(r, FIRST_SYNC_WAIT_MS))]);
      else await first;
      watchPage();
    }
    return db;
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

  /** Depoyla şimdi eşitler; gömülü programda eşitlemeyi kabuk yapar (index.html), bitince haber verir */
  let esitleNo = 0;
  function esitle() {
    if (!gomulu) return db.sync().catch(() => {});
    return new Promise((resolve) => {
      const no = ++esitleNo;
      const bitir = () => {
        clearTimeout(sure);
        window.removeEventListener('message', dinle);
        resolve();
      };
      const dinle = (e) => {
        if (e.source === window.parent && e.data && e.data.ex === 'esitlendi' && e.data.no === no) bitir();
      };
      const sure = setTimeout(bitir, ESITLE_BEKLE_MS);
      window.addEventListener('message', dinle);
      window.parent.postMessage({ ex: 'esitle', no }, '*');
    });
  }

  /** Adresteki belge bu cihazın kopyasında yoksa depodan alınması beklenir: DOCX makine sayfası depoyu okur, cihazdaki kopya
      geride kalmış olabilir. varMi() → (söz) belge var mı; ikinci deneme, belge depoya girmeden başlamış eşitleme içindir. */
  async function belgeBekle(varMi, metin) {
    if (await varMi()) return true;
    const kaldir = bekleme(metin || 'Belge açılıyor…');
    try {
      for (let i = 0; i < 2; i += 1) {
        await esitle();
        if (await varMi()) return true;
      }
      return false;
    } finally {
      kaldir();
    }
  }

  const api = {
    ready() {
      if (!readyPromise) readyPromise = connect();
      return readyPromise;
    },
    db: () => db,
    settings,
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
    belgeBekle,
    chipText,
    /** Bu sekme önizlemede (salt okunur) mı */
    onizleme: onizleme.acik,
    gomulu,
    kabuk,
    anaUrl,
    docxUrl
  };
  window.ExBoot = api;

  /* DOCX ana ekranında ortak anahtar girilince, değişince ya da silinince sayfa yeniden açılır ve yeni bağlantıyla çalışır
     (yazılanlar veritabanında durur, bekleyenler sonra gönderilir). Gömülü programları kabuk yeniler; yalnız anahtarın
     kendisine bakılır, bitiş tarihi gibi alanlar değişince yenilenmez. */
  if (!gomulu) {
    const acilistaki = settings().token || '';
    window.addEventListener('storage', (e) => {
      if (e.key !== null && e.key !== ExGitHub.ORTAK_ANAHTAR) return;
      if ((settings().token || '') !== acilistaki) location.reload();
    });
  }
})();
