/* P&PX kabuğu. Sitede yalnız giriş ekranı ve bu dosya durur; program kodu sitede yoktur.
   Erişim anahtarı girilince önce özel veri deposuna erişimi denetlenir, sonra program deposunun ana dalından indirilir
   (giriş ekranında yazılı kaynak: sitenin deposundaki apps/ppx klasörü, main), bu cihazın tarayıcısında saklanır
   (Cache Storage) ve hizmet çalışanı (sw.js) onu app/ altından sunar. Klasördeki her değişiklik yeni sürümdür; sonraki
   açılışta yalnız değişen dosyalar iner, deponun başka yerine yapılan push programı yeniden indirtmez.
   Anahtar yoksa, geçersizse ya da veri deposuna erişimi kalmadıysa program cihazdan silinir: site boş bir giriş ekranıdır.
   Sayfa da hizmet çalışanı da bu dosyayı kullanır; Node testleri aynı kodu çalıştırır. */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PpxKabuk = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const API = 'https://api.github.com';
  const DEFAULT_BRANCH = 'main';
  /* Program deposundan yalnız programın kendisi iner: müşteri verisi, testler, araçlar, belgeler ve bu kabuk inmez */
  const EXCLUDE = [
    /^pwa\//,
    /^_yedek\//,
    /^\.github\//,
    /(^|\/)test\//,
    /(^|\/)tools\//,
    /(^|\/)node_modules\//,
    /^P-IDX\/P&ID\/projects\//,
    /^P-IDX\/ML\//,
    /^PNOMATIKX\/PNOMATIK\/projects\//,
    /\.md$/i,
    /(^|\/)package(-lock)?\.json$/,
    /(^|\/)\.[^/]*ignore$/,
    /(^|\/)\.gitattributes$/
  ];
  const SETTINGS_KEY = 'ppx_ayarlar';
  // Sitede depo sahibi yazılmaz (test/pwa.test.js): eski veri deposu adından tanınır
  const OLD_REPO_NAME = 'ppx-veri';
  // Veri ortak depoda (ppx-boot.js > TASINMA ile aynı yer): <sahip>/docx-veri, ppx/ klasörü. Sahip eski depo ayarından
  // ya da sitenin adresinden (<sahip>.github.io) alınır; eski ppx-veri deposu arşivde.
  const TASINMA = { ad: 'docx-veri', klasor: 'ppx' };
  const isOldRepo = (repo) => String(repo || '').split('/')[1] === OLD_REPO_NAME;
  const isSharedRepo = (repo) => !!TASINMA && String(repo || '').split('/')[1] === TASINMA.ad;
  /** Eski ya da ortak depo adı → ortak deponun ppx/ klasörü (sahip aynı) */
  function movedTarget(repo) {
    const owner = String(repo || '').split('/')[0];
    return owner ? { repo: `${owner}/${TASINMA.ad}`, klasor: TASINMA.klasor } : { repo: '' };
  }
  const STATE_CACHE = 'ppx-kabuk-durum';
  const STATE_KEY = '__durum';
  const PROGRAM_CACHE = 'ppx-program-';
  const APP_DIR = 'app/';
  // GitHub isteği ~0,3 sn sürer; dosyalar bu kadarı aynı anda iner
  const PARALLEL = 12;
  // Son denetim zamanı: uygulama (ppx-boot.js) bundan sonraki denetimi arka planda yapar
  const CHECK_KEY = 'ppx_kabuk_denetim';
  // Çıkışta silinir: programların bu sitede tarayıcıya yazdığı her şey
  const LOCAL_KEYS = ['pidx_pano', 'pidx_dock', 'pnomatikx_dock', 'pidx_ml_legacy_done', 'ml_kodListesi', 'ml_makineler', 'ppx_son_esitleme', CHECK_KEY];
  const LOCAL_DATABASES = ['ppx-veri', 'pidx-host', 'pnomatikx-host'];

  const MIME = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    json: 'application/json; charset=utf-8',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    ico: 'image/x-icon',
    ttf: 'font/ttf',
    otf: 'font/otf',
    woff: 'font/woff',
    woff2: 'font/woff2',
    csv: 'text/csv',
    txt: 'text/plain; charset=utf-8',
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };

  const mimeOf = (path) => MIME[path.split('.').pop().toLowerCase()] || 'application/octet-stream';
  const isProgramFile = (path) => !EXCLUDE.some((rule) => rule.test(path));

  function failure(message, extra) {
    return Object.assign(new Error(message), extra);
  }

  function base64ToBytes(text) {
    const binary = atob(String(text).replace(/\s/g, ''));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }

  /** Git'in dosya kimliği: indirilen dosya bozuk mu diye bakılır */
  async function gitBlobSha(bytes) {
    const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
    const all = new Uint8Array(header.length + bytes.length);
    all.set(header);
    all.set(bytes, header.length);
    const digest = await crypto.subtle.digest('SHA-1', all);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  /* ─── Adresler ──────────────────────────────────────────── */

  /** Programdaki yol → saklama adresi. Her parça tek biçimde kodlanır: P&ID her zaman P%26ID olur. */
  function programUrl(scope, path) {
    return `${scope}${APP_DIR}${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  /** İstek adresi → programdaki yol; app/ dışındaysa null. Klasör adresi index.html sayılır. */
  function programPath(scope, url) {
    const target = new URL(url);
    const base = new URL(scope);
    if (target.origin !== base.origin) return null;
    const prefix = `${base.pathname}${APP_DIR}`;
    if (!target.pathname.startsWith(prefix)) return null;
    let rest;
    try {
      rest = target.pathname.slice(prefix.length).split('/').map(decodeURIComponent);
    } catch {
      return null;
    }
    if (rest.some((seg) => seg === '..' || seg === '.')) return null;
    if (rest[rest.length - 1] === '') rest[rest.length - 1] = 'index.html';
    return rest.join('/');
  }

  /* ─── Cihazdaki program ─────────────────────────────────── */

  async function readState(caches, scope) {
    const cache = await caches.open(STATE_CACHE);
    const res = await cache.match(`${scope}${STATE_KEY}`);
    if (!res) return null;
    try {
      const state = await res.json();
      return state && state.cache && state.files ? state : null;
    } catch {
      return null;
    }
  }

  async function writeState(caches, scope, state) {
    const cache = await caches.open(STATE_CACHE);
    await cache.put(`${scope}${STATE_KEY}`, new Response(JSON.stringify(state), { headers: { 'Content-Type': MIME.json } }));
  }

  /** Program ve durum kaydı silinir; bundan sonra app/ altında hiçbir şey sunulmaz */
  async function removeProgram(caches, scope) {
    const state = await caches.open(STATE_CACHE);
    await state.delete(`${scope}${STATE_KEY}`);
    for (const name of await caches.keys()) {
      if (name.startsWith(PROGRAM_CACHE)) await caches.delete(name);
    }
  }

  /** Hizmet çalışanı: app/ isteği cihazdaki programdan karşılanır. Program yoksa sayfa açılışı giriş ekranına döner. */
  async function serveProgram(caches, scope, request) {
    const path = programPath(scope, request.url);
    const state = path === null ? null : await readState(caches, scope);
    if (!state) {
      if (request.mode === 'navigate') return Response.redirect(scope, 302);
      return new Response('', { status: 404, statusText: 'Not Found' });
    }
    const hit = await (await caches.open(state.cache)).match(programUrl(scope, path));
    if (hit) return hit;
    if (request.mode === 'navigate') {
      const page = `<!DOCTYPE html><meta charset="utf-8"><title>P&amp;PX</title><p>Sayfa bulunamadı. <a href="${scope}">Ana ekran</a></p>`;
      return new Response(page, { status: 404, headers: { 'Content-Type': MIME.html } });
    }
    return new Response('', { status: 404, statusText: 'Not Found' });
  }

  /* ─── GitHub ────────────────────────────────────────────── */

  /** Hata türleri: locked = anahtar geçersiz ya da izni yok, offline = geçici, notFound = depo yok ya da erişim yok */
  async function explain(res) {
    let detail = '';
    try {
      detail = (await res.json()).message || '';
    } catch { /* gövde JSON değilse durum kodu yeter */ }
    const limited = Number(res.headers.get('retry-after')) > 0 || res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detail);
    if (res.status === 401) return failure('Erişim anahtarı geçersiz ya da süresi dolmuş.', { locked: true, status: 401 });
    if ((res.status === 403 || res.status === 429) && limited) return failure('GitHub hız sınırına ulaşıldı, biraz sonra yeniden deneyin.', { offline: true, status: res.status });
    if (res.status === 403) return failure('Erişim anahtarının bu depoyu okuma izni yok (Contents izni gerekli).', { locked: true, status: 403 });
    if (res.status === 404) return failure('Depo bulunamadı ya da erişim anahtarının bu depoya erişimi yok.', { notFound: true, status: 404 });
    if (res.status >= 500) return failure('GitHub şu an yanıt vermiyor.', { offline: true, status: res.status });
    return failure(`GitHub hatası ${res.status}: ${detail}`, { status: res.status });
  }

  function github(repo, token, fetchFn, api) {
    const [owner, name] = repo.split('/');
    const base = `${api}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    async function get(path) {
      let res;
      try {
        res = await fetchFn(`${base}${path}`, {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` }
        });
      } catch {
        throw failure('İnternet bağlantısı yok.', { offline: true });
      }
      if (!res.ok) throw await explain(res);
      return res.json();
    }
    return {
      repo,
      info: () => get(''),
      // Dal ve son commit'i (ağaç, tarih, ileti) tek yanıtta: yeni sürümde commit ayrıca sorulmaz
      branch: (name) => get(`/branches/${name}`),
      tree: (sha) => get(`/git/trees/${sha}?recursive=1`),
      // Tek düzey: programın klasörüne inerken (bütün depo listelenmez)
      dir: (sha) => get(`/git/trees/${sha}`),
      blob: async (sha) => base64ToBytes((await get(`/git/blobs/${sha}`)).content)
    };
  }

  /** "https://github.com/kullanici/depo.git" de kabul edilir */
  function normalizeRepo(text) {
    const clean = String(text || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    return /^[\w.-]+\/[\w.-]+$/.test(clean) ? clean : null;
  }

  /** Programın deposu: sayfada yazılıysa o, yazılı değilse GitHub Pages adresinden: kullanici.github.io/depo/ → kullanici/depo.
      Yazım: "kullanici/depo", "kullanici/depo@dal" ya da "kullanici/depo@dal:klasör" (program deponun o klasöründe).
      Depo yazılmazsa (":klasör", "@dal:klasör") sitenin kendi deposu: kullanici.github.io → kullanici/kullanici.github.io;
      böylece sitede depo sahibinin adı geçmez. Ana dal main. */
  function programSource(scope, declared) {
    const url = new URL(scope);
    const m = url.hostname.match(/^([^.]+)\.github\.io$/i);
    const text = String(declared || '').trim().replace(/^https?:\/\/github\.com\//i, '');
    if (text) {
      const parts = text.match(/^([^@:]*)(?:@([^:]*))?(?::(.*))?$/);
      if (!parts) return null;
      const repo = parts[1] ? normalizeRepo(parts[1]) : m ? `${m[1]}/${m[1]}.github.io` : null;
      if (!repo) return null;
      const dir = String(parts[3] || '').replace(/^\/+|\/+$/g, '');
      return Object.assign({ repo, branch: parts[2] || DEFAULT_BRANCH }, dir ? { path: dir } : {});
    }
    if (!m) return null;
    const first = url.pathname.split('/').filter(Boolean)[0];
    return { repo: `${m[1]}/${first || `${m[1]}.github.io`}`, branch: DEFAULT_BRANCH };
  }

  /** Aynı program kaynağı mı (depo adı büyük-küçük harf ayırmaz) */
  function sameSource(a, b) {
    return !!a && !!b && String(a.repo).toLowerCase() === String(b.repo).toLowerCase()
      && (a.branch || DEFAULT_BRANCH) === (b.branch || DEFAULT_BRANCH) && (a.path || '') === (b.path || '');
  }

  /** Klasörün ağacı: kökten tek düzey okunarak inilir */
  async function folderTree(gh, rootSha, dir) {
    let sha = rootSha;
    for (const name of dir.split('/')) {
      const entry = (await gh.dir(sha)).tree.find((e) => e.type === 'tree' && e.path === name);
      if (!entry) throw new Error(`${gh.repo} deposunda ${dir} klasörü yok; P&PX programı orada değil.`);
      sha = entry.sha;
    }
    return sha;
  }

  /* ─── Kabuk ─────────────────────────────────────────────── */

  /** İki sekme aynı anda yeni sürümü indirmesin: biri bitirir, öbürü aynı sürümü bulur */
  function defaultLock(fn) {
    if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) return navigator.locks.request('ppx-kabuk', fn);
    return fn();
  }

  /** options: scope (sitenin kök adresi), program ({ repo, branch }; yoksa cihazdaki programınki), caches,
      storage (localStorage), fetchFn, indexedDB, api, lock */
  function createShell(options) {
    const { scope, caches, storage } = options;
    const fetchFn = options.fetchFn || ((...args) => fetch(...args));
    const api = options.api || API;
    const withLock = options.lock || defaultLock;
    // GitHub Pages'te sitenin sahibi (<sahip>.github.io): kayıtlı depo yoksa ortak anahtar bu sahibin deposunda kullanılır
    const siteOwner = (() => {
      try {
        const host = new URL(scope).hostname;
        return /\.github\.io$/i.test(host) ? host.split('.')[0] : '';
      } catch {
        return '';
      }
    })();

    /** DOCX kabuğundaki ortak GitHub anahtarı (aynı sitedeki bütün programlar okur); yoksa boş */
    function sharedToken() {
      try {
        return String((JSON.parse(storage.getItem('docx_github')) || {}).token || '');
      } catch {
        return '';
      }
    }

    function settings() {
      let s;
      try {
        s = JSON.parse(storage.getItem(SETTINGS_KEY)) || {};
      } catch {
        s = {};
      }
      const shared = sharedToken();
      // Ortak anahtar varsa ayrıca anahtar sorulmaz; yerel mod seçildiyse dokunulmaz
      const repo = s.repo || (siteOwner && TASINMA ? `${siteOwner}/${TASINMA.ad}` : '');
      if (shared && s.mode !== 'yerel' && repo) s = Object.assign({}, s, { mode: 'github', repo, token: shared });
      if (TASINMA && s.mode === 'github' && (isOldRepo(s.repo) || isSharedRepo(s.repo))) s = Object.assign({}, s, movedTarget(s.repo));
      return s;
    }

    const saveSettings = (value) => storage.setItem(SETTINGS_KEY, JSON.stringify(value));

    /** Anahtar silinir, depo adı bir dahaki giriş için kalır */
    function dropToken() {
      const { repo } = settings();
      saveSettings(repo ? { repo } : {});
    }

    /** Yalnız değişen dosyalar indirilir; bitmeden eski program yerinde kalır, yarım indirme kullanılmaz.
        root: programın ağacı (kaynak klasörlüyse o klasörün ağacı) */
    async function install(gh, source, head, root, installed, onProgress) {
      const { sha, commit } = head;
      const tree = await gh.tree(root);
      if (tree.truncated) throw new Error('Program bir seferde okunamayacak kadar büyük');
      const files = tree.tree.filter((e) => e.type === 'blob' && isProgramFile(e.path));
      if (!files.some((f) => f.path === 'index.html')) throw new Error(`${gh.repo} deposunda index.html yok; bu depo P&PX programı değil.`);

      // Aynı commit başka kaynakla kurulu olabilir (kaynak değişti): yeni önbelleğin adı ayrılır, eski okunmadan silinmez
      const base = `${PROGRAM_CACHE}${sha}`;
      const name = installed && installed.cache === base ? `${base}-2` : base;
      await caches.delete(name);
      const cache = await caches.open(name);
      const old = installed ? await caches.open(installed.cache) : null;
      const blobs = new Map();
      const blob = (id) => {
        if (!blobs.has(id)) {
          blobs.set(id, gh.blob(id).then(async (bytes) => {
            if ((await gitBlobSha(bytes)) !== id) throw failure('İndirilen dosya bozuk, yeniden deneyin.', { offline: true });
            return bytes;
          }));
        }
        return blobs.get(id);
      };

      const progress = { done: 0, total: files.length, downloaded: 0 };
      let next = 0;
      let failed = false;
      const worker = async () => {
        while (next < files.length && !failed) {
          const file = files[next];
          next += 1;
          const key = programUrl(scope, file.path);
          let response = old && installed.files[file.path] === file.sha ? await old.match(key) : null;
          if (!response) {
            response = new Response(await blob(file.sha), { headers: { 'Content-Type': mimeOf(file.path) } });
            progress.downloaded += 1;
          }
          await cache.put(key, response);
          progress.done += 1;
          if (onProgress) onProgress(Object.assign({}, progress));
        }
      };
      try {
        await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker));
      } catch (e) {
        failed = true;
        await caches.delete(name);
        throw e;
      }

      const state = {
        cache: name,
        sha,
        tree: root,
        at: commit.committer && commit.committer.date,
        message: String(commit.message || '').split('\n')[0],
        files: Object.fromEntries(files.map((f) => [f.path, f.sha])),
        source,
        downloaded: progress.downloaded
      };
      await writeState(caches, scope, state);
      for (const key of await caches.keys()) {
        if (key.startsWith(PROGRAM_CACHE) && key !== name) await caches.delete(key);
      }
      return state;
    }

    /** Erişim kalmadı: program cihazdan silinir, anahtar unutulur */
    async function lock(message) {
      await removeProgram(caches, scope);
      dropToken();
      return { state: 'login', error: message };
    }

    const hasKey = () => {
      const s = settings();
      return s.mode === 'github' && !!s.token && !!s.repo;
    };

    /** Denetim iki istektir: anahtar veri deposuna hâlâ erişiyor mu, programın son commit'i ne.
        Program değişmediyse hiçbir şey inmez. İnternet yoksa cihazdaki program açılır.
        @returns state: ready (program açılabilir) | login (giriş gerekli) | error (açılamaz) */
    async function check(onProgress) {
      const s = settings();
      if (!hasKey()) {
        await removeProgram(caches, scope);
        return { state: 'login' };
      }
      const installed = await readState(caches, scope);
      // Programın deposu: sayfada yazılı olan, yoksa cihazdaki programın kaydı, o da yoksa site adresi
      // (eski giriş ekranı kayda depoyu yazmıyordu; o cihazlar adresten bulur ve kayıt tamamlanır)
      const program = options.program || (installed && installed.source) || programSource(scope, '');
      if (!program) return { state: 'error', error: 'Programın deposu bu adresten anlaşılamadı.' };
      if (installed && !installed.source) {
        installed.source = program;
        await writeState(caches, scope, installed);
      }
      const data = github(s.repo, s.token, fetchFn, api);
      const code = github(program.repo, s.token, fetchFn, api);
      // offline: internet yok, GitHub geçici yanıt vermiyor ya da hız sınırı; kendiliğinden düzelir
      const fallback = (message, offline) => (installed
        ? { state: 'ready', program: installed, warning: message, offline: !!offline }
        : { state: 'error', error: message, offline: !!offline });

      // Kapı: program herkese açık depoda olsa da yalnız veri deposuna erişen anahtar açar
      try {
        const info = await data.info();
        if (!info.private) return lock('Veri deposu herkese açık hâle gelmiş. Müşteri verileri için özel (Private) depo gerekir.');
      } catch (e) {
        if (e.locked || e.notFound) return lock(e.message);
        return fallback(`${e.message} Bu cihazdaki program açılıyor.`, e.offline);
      }

      let head;
      let root;
      try {
        head = (await code.branch(program.branch)).commit;
        root = program.path ? await folderTree(code, head.commit.tree.sha, program.path) : head.commit.tree.sha;
      } catch (e) {
        if (e.locked) return lock(e.message);
        if (e.notFound) return fallback(`Program deposuna (${program.repo}) erişilemiyor. Depo özelse erişim anahtarına bu depo da eklenmeli.`);
        return fallback(`${e.message} Bu cihazdaki program açılıyor.`, e.offline);
      }

      // Değişiklik yok: aynı kaynak ve aynı sürüm. Klasörlü kaynakta sürüm klasörün ağacıdır (deponun başka yerine
      // gelen commit programı değiştirmez). Kaynak değiştiyse (eski P-PX deposu) yeniden kurulur; aynı dosyalar inmez.
      const same = installed && sameSource(installed.source, program)
        && (program.path ? installed.tree === root : installed.sha === head.sha);
      if (same) return { state: 'ready', program: installed };
      try {
        const fresh = await install(code, program, head, root, installed, onProgress);
        return { state: 'ready', program: fresh, updated: !!installed };
      } catch (e) {
        if (e.locked) return lock(e.message);
        return fallback(`Programın yeni sürümü indirilemedi: ${e.message}`, e.offline);
      }
    }

    async function start(onProgress) {
      const res = await withLock(() => check(onProgress));
      if (res.state === 'ready' && !res.warning) storage.setItem(CHECK_KEY, String(Date.now()));
      return res;
    }

    /** Veri deposu özel olmalı (müşteri verisi), anahtar geçerli olmalı. Geçerse ayarlar programla ortak yere yazılır. */
    async function login(repoText, token, onProgress) {
      const typed = normalizeRepo(repoText);
      // Eski depo ya da ortak depo yazılırsa klasörsüz bağlanılmaz: öbür programların dosyaları buraya inmesin
      const target = TASINMA && (isOldRepo(typed) || isSharedRepo(typed)) ? movedTarget(typed) : { repo: typed };
      const repo = target.repo;
      if (!repo) return { state: 'login', error: 'Depo adı kullanici/depo biçiminde olmalı.' };
      if (!String(token || '').trim()) return { state: 'login', error: 'Erişim anahtarı gerekli.' };
      const key = String(token).trim();
      let info;
      try {
        info = await github(repo, key, fetchFn, api).info();
      } catch (e) {
        return { state: 'login', error: e.message };
      }
      if (!info.private) return { state: 'login', error: 'Bu depo herkese açık. Müşteri verileri için özel (Private) depo gerekir; program deposunu değil, veri deposunu girin.' };
      const previous = settings();
      // Aynı depo başka yazımla girilirse veritabanı onu yeni depo sanmasın
      const sameRepo = previous.repo && previous.repo.toLowerCase() === String(info.full_name || repo).toLowerCase();
      saveSettings(Object.assign({ mode: 'github', repo: sameRepo ? previous.repo : info.full_name || repo, token: key },
        target.klasor ? { klasor: target.klasor } : {}));
      return start(onProgress);
    }

    function deleteDatabase(name, onBlocked) {
      const idb = options.indexedDB;
      if (!idb) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const req = idb.deleteDatabase(name);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        req.onblocked = () => { if (onBlocked) onBlocked(name); };
      });
    }

    /** Çıkış: program, anahtar ve bu cihazdaki veri kopyası silinir. Depodaki veri yerinde kalır. */
    async function logout(onBlocked) {
      await removeProgram(caches, scope);
      dropToken();
      for (const key of LOCAL_KEYS) storage.removeItem(key);
      for (const name of LOCAL_DATABASES) await deleteDatabase(name, onBlocked);
    }

    return {
      settings,
      hasKey,
      start,
      login,
      logout,
      installed: () => readState(caches, scope),
      appUrl: `${scope}${APP_DIR}index.html`
    };
  }

  return {
    createShell,
    serveProgram,
    programPath,
    programUrl,
    removeProgram,
    readState,
    normalizeRepo,
    programSource,
    sameSource,
    isProgramFile,
    gitBlobSha,
    mimeOf,
    SETTINGS_KEY,
    CHECK_KEY,
    APP_DIR
  };
});
