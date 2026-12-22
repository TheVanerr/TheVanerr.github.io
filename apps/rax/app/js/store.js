/* Depo: projelerin ve modellerin durduğu yer. Üç arka uç, aynı arayüz:
   - GitHub deposu (önerilen, P&PX ile aynı yöntem): DOCX'in ortak özel deposu (docx-veri, rax/ klasörü) veritabanıdır.
     Tarayıcı DOCX ana ekranında girilen ortak erişim anahtarıyla doğrudan GitHub API'siyle konuşur (R&AX ayrıca anahtar
     sormaz); her kayıt bir commit'tir, her bilgisayardan erişilir.
   - Klasör (File System Access API): bu bilgisayardaki R&AX klasörü. Klasör bir kez seçilir, IndexedDB'de hatırlanır.
   - HTTP: uygulama yerel sunucuyla (app/araclar/sunucu.mjs) açıldığında; geliştirme ve test.
   Yollar kökten başlar ve "/" ile ayrılır: "projects/0399066-…/00-proje.md". */

(function (root) {
  'use strict';

  const DB_NAME = 'risk-analizi';
  const DB_KEY = 'root-handle';
  const SETTINGS_KEY = 'ra_ayarlar';
  const SKIP = new Set(['_eski', 'cikti', 'kaynak', '.git', 'node_modules']);
  const GH_CHECK_MS = 15000;
  const GH_PARALLEL = 12;
  const GH_BATCH_MS = 400;

  /* ─── IndexedDB: klasör tutamağı ve GitHub dosya önbelleği ── */
  // Tek bağlantı: her okumada yeniden açılmaz; başka sekme sürüm yükseltirse kapanır ve yeniden açılır
  let dbConn = null;
  function idb() {
    if (dbConn) return dbConn;
    dbConn = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbConn = null; };
        resolve(db);
      };
      req.onerror = () => { dbConn = null; reject(req.error); };
    });
    return dbConn;
  }
  async function dbGet(store, k) {
    const db = await idb();
    return new Promise((resolve) => {
      const q = db.transaction(store).objectStore(store).get(k);
      q.onsuccess = () => resolve(q.result || null);
      q.onerror = () => resolve(null);
    });
  }
  async function dbSet(store, k, v) {
    const db = await idb();
    return new Promise((resolve) => {
      const t = db.transaction(store, 'readwrite');
      t.objectStore(store).put(v, k);
      t.oncomplete = () => resolve(true);
      t.onerror = () => resolve(false);
    });
  }

  const parts = (path) => String(path || '').split('/').filter(Boolean);
  const MIME = { md: 'text/markdown', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', pdf: 'application/pdf', json: 'application/json', txt: 'text/plain' };
  const mimeOf = (path) => MIME[String(path).split('.').pop().toLowerCase()] || 'application/octet-stream';
  async function toBytes(data) {
    if (typeof data === 'string') return new TextEncoder().encode(data);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (data && typeof data.arrayBuffer === 'function') return new Uint8Array(await data.arrayBuffer());
    return new TextEncoder().encode(String(data));
  }

  /* ─── Ayarlar (GitHub bağlantısı) ─────────────────────────── */
  /* Tek anahtar: DOCX kabuğunun ortak GitHub anahtarı (localStorage 'docx_github', DOCX ana ekranı → Veri bağlantısı).
     R&AX kendi anahtarını sormaz, depo seçtirmez: veri her zaman ortak depoda, docx-veri/rax/ klasöründe
     (eski riskanalizix-veri 30.11.2026'dan beri arşivde). Kayıtlı ayarda yalnız klasör modu seçimi durur
     ({ mode: 'klasor' }); 'api' yalnız test sunucusu (sahte GitHub) içindir. */
  const REPO = 'TheVanerr/docx-veri';
  const FOLDER = 'rax';
  const NO_KEY = 'Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin.';
  /** DOCX kabuğundaki ortak GitHub anahtarı (aynı sitedeki bütün programlar okur); yoksa boş */
  function sharedToken() {
    try { return String((JSON.parse(localStorage.getItem('docx_github')) || {}).token || '').trim(); } catch (e) { return ''; }
  }
  function rawSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch (e) { return {}; }
  }
  /** Kayıtlı ayarın sade biçimi: { mode: 'klasor' } ya da {} (+ test için api). Eski kendi anahtarı, depo adı vb. atılır. */
  function clean(s) {
    const out = {};
    if (s.mode === 'klasor') out.mode = 'klasor';
    if (s.api) out.api = s.api;
    return out;
  }
  /** Ortak depo bağlantısı (klasör modu seçili olsa da): depo, klasör, ortak anahtar */
  function githubTarget() {
    const api = clean(rawSettings()).api;
    return Object.assign({ mode: 'github', repo: REPO, klasor: FOLDER, token: sharedToken() }, api ? { api } : {});
  }
  /** Geçerli bağlantı: klasör modu seçildiyse { mode: 'klasor' }; değilse her zaman ortak depo + ortak anahtar
      (anahtar yoksa token boş: bağlanılmaz, "Veri bağlantısı yok" ekranı açılır). Eski ayarlar yok sayılır. */
  function settings() {
    const raw = rawSettings();
    const s = clean(raw);
    // Eski sürümün sakladığı kendi anahtarı (ve depo adı) tarayıcıdan silinir
    if (JSON.stringify(s) !== JSON.stringify(raw)) saveSettings(s);
    return s.mode === 'klasor' ? s : githubTarget();
  }
  function saveSettings(v) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(v)); } catch (e) { /* tarayıcı depolaması kapalı */ }
  }
  /** Klasör modu seçimini kaldırır: sonraki açılışlar ortak depoya bağlanır */
  function unpickFolder() {
    const s = clean(rawSettings());
    delete s.mode;
    saveSettings(s);
  }

  /* ─── Klasör izni ─────────────────────────────────────────── */
  function fsBackend(rootHandle) {
    async function dirOf(path, create) {
      let d = rootHandle;
      for (const p of parts(path)) d = await d.getDirectoryHandle(p, { create: !!create });
      return d;
    }
    async function fileOf(path, create) {
      const ps = parts(path);
      const name = ps.pop();
      const d = await dirOf(ps.join('/'), create);
      return d.getFileHandle(name, { create: !!create });
    }
    return {
      mode: 'fs',
      name: rootHandle.name,
      async list(path) {
        const out = [];
        try {
          const d = await dirOf(path);
          for await (const [name, h] of d.entries()) {
            if (h.kind === 'file') {
              const f = await h.getFile();
              out.push({ name, kind: 'file', size: f.size, mtime: f.lastModified, sig: `${f.size}:${f.lastModified}` });
            } else out.push({ name, kind: 'dir' });
          }
        } catch (e) { if (e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError') throw e; }
        return out;
      },
      async read(path) { return (await fileOf(path)).getFile(); },
      async write(path, data) {
        const h = await fileOf(path, true);
        const w = await h.createWritable();
        await w.write(data);
        await w.close();
      },
      async mkdir(path) { await dirOf(path, true); },
      async exists(path) {
        try { await fileOf(path); return true; } catch (e) { try { await dirOf(path); return true; } catch (x) { return false; } }
      },
      async copy(src, dst) {
        const f = await (await fileOf(src)).getFile();
        const h = await fileOf(dst, true);
        const w = await h.createWritable();
        await w.write(f);
        await w.close();
      },
      async remove(path) {
        const ps = parts(path);
        const name = ps.pop();
        try { await (await dirOf(ps.join('/'))).removeEntry(name, { recursive: true }); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
      },
      async refresh() { return false; }
    };
  }

  /* ─── HTTP (yerel sunucu) ─────────────────────────────────── */
  function httpBackend(base) {
    const url = (path) => base + parts(path).map(encodeURIComponent).join('/');
    const api = (op, path) => `${base}__api/${op}?path=${encodeURIComponent(path || '')}`;
    return {
      mode: 'http',
      name: 'R&AX (yerel sunucu)',
      async list(path) {
        const r = await fetch(api('list', path), { cache: 'no-store' });
        if (!r.ok) return [];
        return (await r.json()).map((e) => (e.kind === 'file' ? Object.assign(e, { sig: `${e.size}:${e.mtime}` }) : e));
      },
      async read(path) {
        const r = await fetch(url(path), { cache: 'no-store' });
        if (!r.ok) { const e = new Error(`Dosya bulunamadı: ${path}`); e.name = 'NotFoundError'; throw e; }
        const blob = await r.blob();
        return new File([blob], parts(path).pop(), { type: blob.type, lastModified: Date.parse(r.headers.get('last-modified') || '') || Date.now() });
      },
      async write(path, data) {
        const r = await fetch(api('write', path), { method: 'PUT', body: data });
        if (!r.ok) throw new Error(`Yazılamadı: ${path} (${r.status})`);
      },
      async mkdir(path) { await fetch(api('mkdir', path), { method: 'POST' }); },
      async exists(path) { const r = await fetch(api('stat', path), { cache: 'no-store' }); return r.ok && !!(await r.json()).exists; },
      async copy(src, dst) { await this.write(dst, await this.read(src)); },
      async remove(path) {
        const r = await fetch(api('remove', path), { method: 'POST' });
        if (!r.ok) throw new Error(`Silinemedi: ${path} (${r.status} ${await r.text()})`);
      },
      async refresh() { return false; }
    };
  }

  /* ─── GitHub deposu ───────────────────────────────────────── */
  function githubBackend(remote, onStatus) {
    let head = null;
    let stamp = 0;              // ağacın (klasörün) son değiştiği commit zamanı: okunan dosyanın lastModified'ı
    let index = new Map();      // yol → { sha, size, at? } (at: bu cihazdan yapılan son kaydın zamanı; depo dosya zamanı vermez)
    const dirs = new Set();     // boş klasörler (Git klasör tutmaz; yalnız bu oturumda)
    let lastCheck = 0;
    let checking = null;
    let queue = [];
    let timer = null;
    let flushing = null;
    const status = { state: 'ok', lastSync: null, error: '', pending: 0 };
    const emit = (patch) => { Object.assign(status, patch); if (onStatus) onStatus(Object.assign({}, status)); };

    const sameIndex = (a, b) => a.size === b.size && [...a].every(([p, e]) => b.has(p) && b.get(p).sha === e.sha);

    /* Son okunan dosya listesi (dal başı + klasör ağacı) bu tarayıcıda saklanır: açılış ağı beklemez, liste buradan gelir,
       depo arkadan denetlenir (bkz. init). Dosya içerikleri zaten 'blobs' deposunda; ikisi birlikte çevrimdışı okumayı da sağlar. */
    const SNAP_KEY = `gh-liste:${remote.id}#${remote.folder || ''}`;
    let snapTimer = null;
    function saveSnap() {
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => {
        if (head) dbSet('kv', SNAP_KEY, { v: 1, head, stamp, index: [...index], at: Date.now() }).catch(() => {});
      }, 300);
    }
    let opening = null;         // açılıştaki arka plan denetimi (kayıtlı listeyle açıldıysa)
    let openingChanged = false; // o denetim değişiklik buldu: sonraki refresh() true döner (ana ekran / açık rapor yenilenir)

    /** Dal başı değiştiyse ağacı okur. Yalnız uygulamanın kendi ağacı değiştiyse "değişti" der:
        ortak depoda öbür programların commit'leri yeniden taramaya yol açmaz. */
    async function load(force) {
      const h = await remote.head();
      if (!h) { head = null; index = new Map(); return true; }
      if (!force && head && h.sha === head.sha) return false;
      const next = await remote.tree(h.treeSha);
      for (const [p, e] of next) {
        const o = index.get(p);
        if (o && o.at && o.sha === e.sha) next.set(p, Object.assign({}, e, { at: o.at }));
      }
      const changed = !head || !sameIndex(index, next);
      head = h;
      index = next;
      if (changed || !stamp) stamp = h.at;
      saveSnap();
      emit({ lastSync: Date.now(), error: '', state: 'ok' });
      return force || changed;
    }
    function children(path) {
      const pre = parts(path).join('/');
      const prefix = pre ? `${pre}/` : '';
      const files = [];
      const sub = new Set();
      for (const [p, e] of index) {
        if (!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        const k = rest.indexOf('/');
        if (k < 0) files.push({ name: rest, kind: 'file', size: e.size, mtime: e.at || 0, sig: e.sha });
        else sub.add(rest.slice(0, k));
      }
      for (const d of dirs) {
        if (!d.startsWith(prefix)) continue;
        const rest = d.slice(prefix.length);
        if (rest) sub.add(rest.split('/')[0]);
      }
      return files.concat([...sub].map((name) => ({ name, kind: 'dir' })));
    }
    // Aynı anda en çok GH_PARALLEL indirme: GitHub ikincil hız sınırına takılmaz
    let active = 0;
    const waiting = [];
    async function limited(fn) {
      if (active >= GH_PARALLEL) await new Promise((r) => waiting.push(r));
      active += 1;
      try { return await fn(); } finally { active -= 1; const n = waiting.shift(); if (n) n(); }
    }
    async function blobBytes(sha) {
      const cached = await dbGet('blobs', sha).catch(() => null);
      if (cached) return cached;
      const bytes = await limited(() => remote.blob(sha));
      dbSet('blobs', sha, bytes).catch(() => {});
      return bytes;
    }
    async function flush() {
      if (flushing) return flushing;
      flushing = (async () => {
        while (queue.length) {
          const batch = queue;
          queue = [];
          emit({ state: 'saving', pending: batch.length });
          const entries = [];
          const seen = new Set();
          for (const it of batch.slice().reverse()) { if (!seen.has(it.path)) { seen.add(it.path); entries.unshift(it); } }
          try {
            for (let attempt = 0; ; attempt += 1) {
              if (!head) { await load(true); if (!head) { await remote.init(); await load(true); } }
              const first = entries[0].path.split('/').pop();
              const custom = entries.find((x) => x.message);
              const message = custom ? custom.message : entries.length === 1 ? `Kayıt: ${entries[0].path}` : `Kayıt: ${first} ve ${entries.length - 1} dosya (${parts(entries[0].path).slice(0, 2).join('/')})`;
              try {
                head = await remote.commit(head, entries.map((e) => (e.remove ? { path: e.path, remove: true } : e.sha ? { path: e.path, sha: e.sha } : { path: e.path, bytes: e.bytes })), message);
                break;
              } catch (e) {
                if (!e.conflict || attempt >= 4) throw e;
                await load(true);
              }
            }
            stamp = head.at;
            for (const e of entries) {
              if (e.remove) { index.delete(e.path); continue; }
              if (e.sha) { index.set(e.path, { sha: e.sha, size: e.size || 0, at: head.at }); continue; }
              const sha = await root.RaGitHub.gitBlobSha(e.bytes);
              index.set(e.path, { sha, size: e.bytes.length, at: head.at });
              dbSet('blobs', sha, e.bytes).catch(() => {});
            }
            saveSnap();
            emit({ state: 'ok', pending: queue.length, lastSync: Date.now(), error: '' });
            batch.forEach((it) => it.resolve());
          } catch (e) {
            emit({ state: 'error', pending: 0, error: e.message });
            batch.forEach((it) => it.reject(e));
          }
        }
      })().finally(() => { flushing = null; });
      return flushing;
    }
    return {
      mode: 'github',
      name: remote.id,
      status: () => Object.assign({}, status),
      /** Kayıtlı liste varsa ağ beklenmez: liste ondan yüklenir, depo arkadan denetlenir (değiştiyse sonraki refresh()
          true döner). Yoksa (ilk açılış) liste depodan okunur. Yazma eski listeyle başlasa da çakışmada depodan yeniden okunur. */
      async init() {
        const snap = await dbGet('kv', SNAP_KEY).catch(() => null);
        if (snap && snap.v === 1 && snap.head && Array.isArray(snap.index)) {
          head = snap.head;
          stamp = snap.stamp || snap.head.at;
          index = new Map(snap.index);
          status.lastSync = snap.at || null;
          lastCheck = Date.now();
          opening = checking = load(false)
            .then((ch) => { if (ch) openingChanged = true; return ch; })
            .catch((e) => { emit({ state: 'error', error: e.message }); return false; })
            .finally(() => { checking = null; opening = null; });
          return true;
        }
        await load(true);
        return !!head;
      },
      /** Açılıştaki arka plan denetimi bitince (değişiklik bulduysa true); denetim yoksa hemen false */
      settled() { return opening || Promise.resolve(false); },
      // Ortak depoda klasör henüz yoksa da boş sayılır
      get empty() { return !head || (!!remote.folder && !index.size && !dirs.size); },
      async list(path) { return children(path); },
      async read(path) {
        const key = parts(path).join('/');
        const e = index.get(key);
        if (!e) { const err = new Error(`Dosya bulunamadı: ${path}`); err.name = 'NotFoundError'; throw err; }
        const bytes = await blobBytes(e.sha);
        return new File([bytes], key.split('/').pop(), { type: mimeOf(key), lastModified: stamp || Date.now() });
      },
      /** Yazmalar kısa süre toplanır ve tek commit olarak gönderilir; söz commit tamamlanınca yerine gelir */
      async write(path, data) {
        const bytes = await toBytes(data);
        return this.enqueue({ path: parts(path).join('/'), bytes });
      },
      /** Kopya: aynı içerik yeniden yüklenmez, ağaçta var olan dosya kimliği kullanılır */
      async copy(src, dst) {
        const e = index.get(parts(src).join('/'));
        if (!e) { const err = new Error(`Dosya bulunamadı: ${src}`); err.name = 'NotFoundError'; throw err; }
        return this.enqueue({ path: parts(dst).join('/'), sha: e.sha, size: e.size });
      },
      /** Dosya ya da klasör (içindekilerle) silinir; opts.message: commit mesajı */
      async remove(path, opts) {
        const key = parts(path).join('/');
        for (const d of [...dirs]) if (d === key || d.startsWith(`${key}/`)) dirs.delete(d);
        const targets = [...index.keys()].filter((p) => p === key || p.startsWith(`${key}/`));
        const message = opts && opts.message;
        await Promise.all(targets.map((p) => this.enqueue({ path: p, remove: true, message })));
      },
      enqueue(item) {
        return new Promise((resolve, reject) => {
          queue.push(Object.assign(item, { resolve, reject }));
          clearTimeout(timer);
          timer = setTimeout(() => { flush(); }, GH_BATCH_MS);
        });
      },
      async mkdir(path) { dirs.add(parts(path).join('/')); },
      async exists(path) {
        const key = parts(path).join('/');
        if (index.has(key) || dirs.has(key)) return true;
        for (const p of index.keys()) if (p.startsWith(`${key}/`)) return true;
        return false;
      },
      /** Depoda yeni commit varsa ağacı yeniler (en sık GH_CHECK_MS'de bir sorar) */
      async refresh(force) {
        // Açılıştaki arka plan denetimi sürüyorsa onun sonucu beklenir (aynı anda ikinci denetim yapılmaz)
        if (opening) await opening;
        if (openingChanged) { openingChanged = false; return true; }
        if (!force && Date.now() - lastCheck < GH_CHECK_MS) return false;
        if (queue.length || flushing) return false;
        if (checking) return checking;
        lastCheck = Date.now();
        checking = load(false).catch((e) => { emit({ state: 'error', error: e.message }); return false; }).finally(() => { checking = null; });
        return checking;
      }
    };
  }

  let backend = null;
  let statusFn = null;

  /** Klasör yapısını doğrular: kökte projects/ veya models/ olmalı */
  async function isRoot(b) {
    const names = new Set((await b.list('')).filter((e) => e.kind === 'dir').map((e) => e.name.toLowerCase()));
    return names.has('projects') || names.has('models');
  }

  const S = {
    get ready() { return !!backend; },
    get mode() { return backend && backend.mode; },
    get name() { return backend && backend.name; },
    get empty() { return !!(backend && backend.empty); },
    supported: () => typeof root.showDirectoryPicker === 'function',
    settings,
    onStatus(fn) { statusFn = fn; },
    status: () => (backend && backend.status ? backend.status() : null),
    /** GitHub'da kayıtlı listeyle açıldıysa: arka plan denetimi bitince (değişiklik varsa true) */
    settled: () => (backend && backend.settled ? backend.settled() : Promise.resolve(false)),

    /** Kayıtlı bağlantıyla açılır. Dönüş: true | { github: hata } | { saved } | { unsupported } | { nokey, unsupported }
        nokey: klasör modu seçilmemiş ve DOCX'te ortak anahtar yok (bağlantı ekranı "Veri bağlantısı yok" der) */
    async auto() {
      const st = settings();
      if (st.mode === 'github' && st.token) {
        try {
          await S.connectGitHub(true);
          return true;
        } catch (e) { return { github: e }; }
      }
      // Yerel sunucu (app/araclar/sunucu.mjs, kökte projects / models): anahtarsız, olduğu gibi açılır
      if (typeof location !== 'undefined' && /^https?:/.test(location.protocol)) {
        const base = location.href.replace(/[^/]*$/, '').replace(/app\/$/, '');
        const b = httpBackend(base);
        try { if (await isRoot(b)) { backend = b; return true; } } catch (e) { /* sunucu API'si yok */ }
      }
      if (st.mode !== 'klasor') return { nokey: true, unsupported: !S.supported() };
      if (!S.supported()) return { unsupported: true };
      let saved = null;
      try { saved = await dbGet('kv', DB_KEY); } catch (e) { saved = null; }
      if (saved) {
        try {
          if ((await saved.queryPermission({ mode: 'readwrite' })) === 'granted') {
            const b = fsBackend(saved);
            if (await isRoot(b)) { backend = b; return true; }
          }
        } catch (e) { /* klasör taşınmış olabilir */ }
      }
      return { saved };
    },
    /** Ortak depoya (docx-veri/rax) DOCX'in ortak anahtarıyla bağlanır; anahtar sorulmaz, depo seçilmez.
        Herkese açık depo kabul edilmez: müşteri verisi özel depoda durur. Klasör modundan dönüşte seçim kaldırılır.
        quiet: açılıştaki kendiliğinden bağlantı (ayar yazılmaz) */
    async connectGitHub(quiet) {
      const t = githubTarget();
      if (!t.token) throw Object.assign(new Error(NO_KEY), { nokey: true });
      const remote = root.RaGitHub.createRemote({ repo: t.repo, token: t.token, klasor: t.klasor, api: t.api });
      const b = githubBackend(remote, (s) => { if (statusFn) statusFn(s); });
      // Depo denetimi (gizli mi, yazma izni var mı) ile ilk okuma aynı anda: ikisi sırayla beklenmez.
      // Denetim kalırsa bağlanılmaz (bağlantı ekranı açılır), okumanın sonucu kullanılmaz.
      const [inf, okumaHatasi] = await Promise.all([remote.info(), b.init().then(() => null, (e) => e)]);
      if (!inf.private) throw new Error(`"${inf.name}" deposu herkese açık (Public). Müşteri verileri için depo gizli (Private) olmalı: GitHub'da depo → Settings → General → en altta "Change repository visibility" → Private.`);
      if (!inf.push) throw Object.assign(new Error('Ortak anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli).'), { auth: true });
      if (okumaHatasi) throw okumaHatasi;
      backend = b;
      if (!quiet) unpickFolder();
      return { repo: remote.id, empty: b.empty };
    },
    /** Kayıtlı klasör için izin ister (kullanıcı tıklamasıyla) */
    async resume(saved) {
      if ((await saved.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('İzin verilmedi. Uygulama bu klasör olmadan çalışamaz.');
      const b = fsBackend(saved);
      if (!(await isRoot(b))) throw new Error(`"${saved.name}" klasöründe projects / models bulunamadı. Klasör taşınmış olabilir, yeniden seçin.`);
      backend = b;
      saveSettings(Object.assign(clean(rawSettings()), { mode: 'klasor' }));
    },
    /** Klasör seçtirir */
    async pick() {
      const h = await root.showDirectoryPicker({ id: 'risk-analizi-root', mode: 'readwrite' });
      const b = fsBackend(h);
      if (!(await isRoot(b))) throw new Error(`"${h.name}" klasöründe projects / models bulunamadı. "Risk Analizi" kısayolunun bulunduğu ana klasörü (R&AX) seçin.`);
      await dbSet('kv', DB_KEY, h);
      backend = b;
      saveSettings(Object.assign(clean(rawSettings()), { mode: 'klasor' }));
    },
    /** Klasör modu seçimini kaldırır (sonraki açılışta ortak depo) */
    forget: unpickFolder,
    /** DOCX'te ortak anahtar var mı */
    hasSharedKey: () => !!sharedToken(),
    NO_KEY,
    list: async (p) => (await backend.list(p)).sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    read: (p) => backend.read(p),
    async text(p) { return (await backend.read(p)).text(); },
    write: (p, d) => backend.write(p, d),
    mkdir: (p) => backend.mkdir(p),
    exists: (p) => backend.exists(p),
    copy: (a, b) => backend.copy(a, b),
    remove: (p, o) => backend.remove(p, o),
    refresh: (force) => backend.refresh(force),
    /** Klasördeki dosyaların göreli yolları (alt klasörler dahil; _eski, cikti, kaynak, raporlar hariç) */
    async walk(dir, skipExtra) {
      const out = [];
      const sig = [];
      const meta = {};
      const skip = new Set([...SKIP, ...(skipExtra || [])]);
      async function go(rel) {
        const entries = await backend.list(rel ? `${dir}/${rel}` : dir);
        for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, 'tr'))) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.kind === 'dir') { if (!skip.has(e.name)) await go(r); } else {
            out.push(`${dir}/${r}`);
            sig.push(`${r}:${e.sig}`);
            meta[`${dir}/${r}`] = e.sig;
          }
        }
      }
      await go('');
      return { files: out, sig: sig.join('|'), meta };
    }
  };

  root.RaStore = S;
})(typeof self !== 'undefined' ? self : this);
