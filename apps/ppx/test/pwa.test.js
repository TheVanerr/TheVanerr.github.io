const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const PpxKabuk = require('../pwa/ppx-kabuk.js');
const PpxDb = require('../ortak/ppx-db.js');
const PpxFs = require('../ortak/ppx-fs.js');
const PpxGitHub = require('../ortak/ppx-github.js');
const { createFakeGitHub, blobSha } = require('../../../ortak-kod/depo/sahte-github.js');

const ROOT = path.join(__dirname, '..');
const SCOPE = 'https://ben.github.io/P-PX/';
const PROGRAM = { repo: 'ben/P-PX', branch: 'main' };
const text = (s) => new TextEncoder().encode(s);
const str = (b) => new TextDecoder().decode(b);

/* ─── Tarayıcı parçalarının sahteleri ───────────────────── */

/** Cache Storage: silinen önbellek açık nesneden kullanılmaya devam eder ama listede görünmez (tarayıcıdaki gibi) */
function fakeCaches() {
  const stores = new Map();
  const keyOf = (req) => (typeof req === 'string' ? req : req.url);
  const box = (map) => ({
    match: async (req) => {
      const hit = map.get(keyOf(req));
      return hit ? new Response(hit.bytes, { status: hit.status, headers: hit.headers }) : undefined;
    },
    put: async (req, res) => {
      map.set(keyOf(req), { bytes: new Uint8Array(await res.arrayBuffer()), status: res.status, headers: [...res.headers] });
    },
    delete: async (req) => map.delete(keyOf(req)),
    keys: async () => [...map.keys()]
  });
  return {
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return box(stores.get(name));
    },
    delete: async (name) => stores.delete(name),
    keys: async () => [...stores.keys()],
    stores
  };
}

function fakeStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map
  };
}

function fakeIndexedDb() {
  const deleted = [];
  return {
    deleted,
    deleteDatabase(name) {
      const req = {};
      setTimeout(() => {
        deleted.push(name);
        req.onsuccess();
      }, 0);
      return req;
    }
  };
}

/* ─── Depolar: özel veri deposu ve herkese açık program deposu (bu depo) ── */

/** Program deposunun main dalı: bu depodaki bütün izlenen dosyalar, müşteri verisi ve testler dahil */
let cachedRepo = null;
function repoFiles() {
  if (!cachedRepo) {
    cachedRepo = new Map();
    const list = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT }).toString('utf8').split('\0').filter(Boolean);
    for (const p of list) {
      const file = path.join(ROOT, p);
      if (fs.existsSync(file)) cachedRepo.set(p, fs.readFileSync(file));
    }
  }
  return cachedRepo;
}
const programFiles = () => new Map([...repoFiles()].filter(([p]) => PpxKabuk.isProgramFile(p)));

/** DOCX kabuğunun ortak anahtarı (kabuk/anahtar.js yazar): P&PX yalnız bunu kullanır */
const docxKey = (token) => JSON.stringify({ token, kullanici: 'ben', bitis: 0, kayit: 0 });

/** Site ben.github.io/P-PX/: veri deposu sitenin sahibinin ortak deposu (ben/docx-veri). key: false → DOCX'te ortak
    anahtar girilmemiş; metin → o anahtar; yoksa veri deposunun geçerli anahtarı. */
function setup(options) {
  const opts = options || {};
  const data = createFakeGitHub(Object.assign({ owner: 'ben', name: 'docx-veri' }, opts.data));
  data.handle('PUT', `/repos/${data.id}/contents/README.md`, { content: Buffer.from('# veri').toString('base64'), message: 'ilk' }, { Authorization: `Bearer ${data.token}` });
  const code = createFakeGitHub({ owner: 'ben', name: 'P-PX', isPrivate: false });
  code.publish('main', repoFiles());
  const fetchFn = (url, init) => (url.includes('/repos/ben/P-PX') ? code : data).fetchFn(url, init);
  const caches = fakeCaches();
  const key = opts.key === false ? {} : { docx_github: docxKey(typeof opts.key === 'string' ? opts.key : data.token) };
  const storage = fakeStorage(Object.assign(key, opts.storage));
  const indexedDB = fakeIndexedDb();
  const shell = PpxKabuk.createShell({ scope: SCOPE, program: opts.program || PROGRAM, caches, storage, fetchFn, indexedDB });
  const both = (fn) => { fn(data); fn(code); };
  return { data, code, both, caches, storage, indexedDB, shell };
}

const programCaches = async (caches) => (await caches.keys()).filter((k) => k.startsWith('ppx-program-'));
const serve = (caches, url, mode) => PpxKabuk.serveProgram(caches, SCOPE, { url, mode: mode || 'no-cors' });
const fail = (status, message, headers) => () => ({ status, json: { message }, headers: headers || {} });

/* ─── Yalnız DOCX'in ortak anahtarı ─────────────────────── */

test('kabuk: yalnız DOCX ortak anahtarı kullanılır; eski kayıtlı ayar (yerel mod, kendi anahtarı, ppx-veri) yok sayılır', () => {
  const olds = [
    { mode: 'yerel' },
    { mode: 'github', repo: 'ben/ppx-veri', token: 'kendi-anahtari' },
    { mode: 'github', repo: 'baskasi/veri', token: 'kendi-anahtari' },
    { repo: 'ben/docx-veri' }
  ];
  for (const old of olds) {
    const s = setup({ key: 'ortak', storage: { ppx_ayarlar: JSON.stringify(old) } });
    assert.deepEqual(s.shell.settings(), { mode: 'github', repo: 'ben/docx-veri', klasor: 'ppx', token: 'ortak' }, JSON.stringify(old));
    assert.equal(s.shell.hasKey(), true);
  }
  // Ortak anahtar yoksa eski kendi anahtarı da kullanılmaz
  const none = setup({ key: false, storage: { ppx_ayarlar: JSON.stringify({ mode: 'github', repo: 'ben/docx-veri', token: 'kendi-anahtari' }) } });
  assert.deepEqual(none.shell.settings(), {});
  assert.equal(none.shell.hasKey(), false);
  // Bozuk ya da boş ortak anahtar yok sayılır
  for (const raw of ['{bozuk', JSON.stringify({ token: '' }), JSON.stringify({ token: 42 }), 'null']) {
    assert.equal(setup({ key: false, storage: { docx_github: raw } }).shell.hasKey(), false, raw);
  }
});

test('kabuk: ortak anahtar yoksa ağa gidilmez, program inmez; giriş ekranı DOCX\'e yönlendirir (anahtar sormaz)', async () => {
  const s = setup({ key: false, storage: { ppx_ayarlar: JSON.stringify({ mode: 'github', repo: 'ben/docx-veri', token: 'kendi-anahtari' }) } });
  const res = await s.shell.start();
  assert.equal(res.state, 'login');
  assert.equal(res.error, undefined);
  assert.equal(s.data.stats.get + s.code.stats.get, 0);
  assert.deepEqual(await programCaches(s.caches), []);
  assert.equal(s.shell.login, undefined, 'giriş ekranında anahtar girilmez');

  const shell = fs.readFileSync(path.join(ROOT, 'pwa/index.html'), 'utf8');
  assert.doesNotMatch(shell, /<input|<form|id="token"|id="repo"|shell\.login/);
  assert.match(shell, /P&amp;PX, DOCX'in ortak anahtarıyla açılır: bu cihazda DOCX'i açıp ana ekrandaki Veri bağlantısına anahtarı girin, sonra buraya dönün\./);
  assert.match(shell, /<a class="button primary" id="docx" href="\/docx\/#ana"/);
  // Sitede /docx/ (https://<sahip>.github.io/docx/), bilgisayardaki deneme sunucusunda sitenin kökü
  assert.match(shell, /\$\('docx'\)\.href = new URL\(\/\\\.github\\\.io\$\/i\.test\(location\.hostname\) \? '\/docx\/#ana' : '\/#ana', location\.origin\)\.href;/);
  assert.match(shell, /id="retryKey">Yeniden dene</);
  // DOCX'te anahtar girilince (storage olayı) beklemeden devam edilir
  assert.match(shell, /window\.addEventListener\('storage', \(e\) => \{\s*if \(e\.key !== null && e\.key !== PpxKabuk\.SHARED_KEY\) return;\s*if \(!\$\('login'\)\.hidden && shell\.hasKey\(\)\) retry\(\);/);
  assert.equal(PpxKabuk.SHARED_KEY, 'docx_github');
});

test('kabuk: ortak anahtarla açılış: veri deposu sitenin sahibinin docx-veri deposu, ayar yazılmaz', async () => {
  const s = setup({ storage: { ppx_ayarlar: JSON.stringify({ mode: 'yerel' }) } });
  const res = await s.shell.start();
  assert.equal(res.state, 'ready', res.error);
  assert.ok(s.data.stats.get > 0, 'veri deposuna erişim denetlendi');
  assert.equal(s.storage.getItem('docx_github'), docxKey(s.data.token));
});

/* ─── Kapı ──────────────────────────────────────────────── */

test('kabuk: cihazda program yokken app/ altında hiçbir şey sunulmaz, sayfa açılışı giriş ekranına döner', async () => {
  const caches = fakeCaches();
  const page = await serve(caches, `${SCOPE}app/index.html`, 'navigate');
  assert.equal(page.status, 302);
  assert.equal(page.headers.get('location'), SCOPE);
  const script = await serve(caches, `${SCOPE}app/ortak/ppx-db.js`);
  assert.equal(script.status, 404);
  assert.equal(await script.text(), '');
});

test('kabuk: geçersiz ortak anahtar, erişimsiz ve herkese açık depo kabul edilmez; program inmez, ortak anahtar silinmez', async () => {
  const KEY_INVALID = /DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı/;
  const wrong = setup({ key: 'yanlis' });
  let res = await wrong.shell.start();
  assert.equal(res.state, 'login');
  assert.match(res.error, KEY_INVALID);
  assert.deepEqual(await programCaches(wrong.caches), []);
  assert.equal(wrong.code.stats.blobGets, 0);
  assert.equal(wrong.storage.getItem('docx_github'), docxKey('yanlis'), 'ortak anahtar DOCX\'indir, burada silinmez');

  // Anahtarın veri deposuna erişimi yok (başka depoya izinli) ya da okuma izni yok
  for (const [status, message] of [[404, 'Not Found'], [403, 'Resource not accessible by personal access token']]) {
    const s = setup();
    s.data.hooks.fail = fail(status, message);
    res = await s.shell.start();
    assert.equal(res.state, 'login', String(status));
    assert.match(res.error, KEY_INVALID, String(status));
    assert.equal(s.code.stats.blobGets, 0);
  }

  const open = setup({ data: { isPrivate: false } });
  res = await open.shell.start();
  assert.equal(res.state, 'login');
  assert.match(res.error, /herkese açık/);
  assert.equal(open.code.stats.blobGets, 0);
});

test('kabuk: girişte program P-PX main\'den iner; sayfalar, betikler ve logolar doğru türle app/ altından sunulur', async () => {
  const { data, code, caches, storage, shell } = setup({ key: ` ${createFakeGitHub().token} ` });
  const progress = [];
  const res = await shell.start((p) => progress.push(p));
  assert.equal(res.state, 'ready', res.error);
  // Kabuk ayar yazmaz: program da ortak anahtarı DOCX'in kaydından okur
  assert.equal(storage.getItem('ppx_ayarlar'), null);
  const files = programFiles();
  assert.equal(progress.at(-1).done, files.size);
  // Aynı içerik (iki programdaki yazı tipleri) bir kez iner
  assert.equal(code.stats.blobGets, new Set([...files.values()].map(blobSha)).size);
  assert.equal(data.stats.blobGets, 0);

  const pages = ['index.html', 'P-IDX/P&ID/codes/cizim.html', 'PNOMATIKX/PNOMATIK/codes/cizim.html'];
  for (const page of pages) {
    const pageUrl = PpxKabuk.programUrl(SCOPE, page);
    const res2 = await serve(caches, pageUrl, 'navigate');
    assert.equal(res2.status, 200, page);
    assert.match(res2.headers.get('content-type'), /^text\/html/);
    const html = await res2.text();
    assert.equal(html, files.get(page).toString('utf8'));
    // Sayfanın yüklediği her dosya tarayıcının çözdüğü adresten sunulur
    for (const [, src] of html.matchAll(/(?:src|href)="([^"#:]+\.(?:js|css|png|svg))"/g)) {
      const asset = await serve(caches, new URL(src, pageUrl).href);
      assert.equal(asset.status, 200, `${page}: ${src}`);
      const type = asset.headers.get('content-type');
      if (src.endsWith('.js')) assert.match(type, /^text\/javascript/, src);
      if (src.endsWith('.css')) assert.match(type, /^text\/css/, src);
    }
  }
  // Klasör adresi index.html'dir; P&ID hem P%26ID hem P&ID yazımıyla bulunur
  assert.equal((await serve(caches, `${SCOPE}app/`, 'navigate')).status, 200);
  const logo = await serve(caches, `${SCOPE}app/P-IDX/P&ID/assets/logos/dolfin.png`);
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await logo.arrayBuffer()), files.get('P-IDX/P&ID/assets/logos/dolfin.png'));
  // Olmayan dosya ve üst klasöre çıkma sunulmaz
  assert.equal((await serve(caches, `${SCOPE}app/yok.js`)).status, 404);
  assert.equal(PpxKabuk.programPath(SCOPE, `${SCOPE}app/%2e%2e/sw.js`), null);
  assert.equal(PpxKabuk.programPath(SCOPE, `${SCOPE}index.html`), null);
  assert.equal(PpxKabuk.programPath(SCOPE, 'https://baska.site/P-PX/app/index.html'), null);
});

test('kabuk: program deposundaki müşteri verisi, testler, araçlar, belgeler ve kabuk inmez', async () => {
  const { caches, shell } = setup();
  await shell.start();
  const all = [...repoFiles().keys()];
  const skipped = all.filter((p) => !PpxKabuk.isProgramFile(p));
  for (const p of ['P-IDX/ML/kayitlar/kodlar.json', 'P-IDX/ML/KODListesi.csv', 'test/ppx.test.js', 'pwa/index.html', 'README.md', 'package.json', 'P-IDX/tools/veri-surumu.js', 'P-IDX/P&ID/codes/engine/test/engine.test.js']) {
    assert.ok(skipped.includes(p), p);
  }
  // Müşteri projeleri açık depoda tutulmaz; kural örnek bir yolla denetlenir
  assert.equal(PpxKabuk.isProgramFile('P-IDX/P&ID/projects/0000000-ORNEK/pid/cizim.json'), false, 'müşteri projesi programa girmez');
  for (const p of skipped) assert.equal((await serve(caches, PpxKabuk.programUrl(SCOPE, p))).status, 404, p);
  const state = await shell.installed();
  assert.deepEqual(Object.keys(state.files).sort(), [...programFiles().keys()].sort());
});

test('kabuk: program değişmediyse açılış iki küçük istektir; main\'e push edilince yalnız değişen dosya iner', async () => {
  const { data, code, caches, shell } = setup();
  await shell.start();
  const first = await shell.installed();

  const before = { data: data.stats.get, code: code.stats.get };
  let res = await shell.start();
  assert.equal(res.state, 'ready');
  assert.equal(res.updated, undefined);
  assert.equal(data.stats.get - before.data, 1, 'veri deposuna erişim denetimi');
  assert.equal(code.stats.get - before.code, 1, 'programın son commit\'i');

  const files = new Map(repoFiles());
  files.set('ortak/ppx-boot.js', Buffer.concat([files.get('ortak/ppx-boot.js'), Buffer.from('\n// yeni\n')]));
  files.set('ortak/yeni.js', Buffer.from('// eklendi'));
  files.set('test/yeni.test.js', Buffer.from('// inmez'));
  files.delete('P-IDX/P&ID/symbols/README.txt');
  code.publish('main', files);
  const blobs = code.stats.blobGets;
  res = await shell.start();
  assert.equal(res.state, 'ready');
  assert.equal(res.updated, true);
  assert.equal(code.stats.blobGets - blobs, 2);
  assert.equal(res.program.downloaded, 2);
  assert.notEqual(res.program.cache, first.cache);
  assert.deepEqual(await programCaches(caches), [res.program.cache]);
  assert.match(await (await serve(caches, `${SCOPE}app/ortak/ppx-boot.js`)).text(), /\/\/ yeni/);
  assert.equal((await serve(caches, `${SCOPE}app/ortak/yeni.js`)).status, 200);
  assert.equal((await serve(caches, `${SCOPE}app/P-IDX/P%26ID/symbols/README.txt`)).status, 404);
  assert.equal((await serve(caches, `${SCOPE}app/P-IDX/P%26ID/codes/host.js`)).status, 200);
});

test('kabuk: yeni sürümde program deposuna dal, ağaç ve değişen dosyalar sorulur; commit ayrıca sorulmaz', async () => {
  const s = setup();
  await s.shell.start();
  const files = new Map(repoFiles());
  files.set('ortak/yeni.js', Buffer.from('// dal yanıtı yeter'));
  const sha = s.code.publish('main', files, 'Yeni sürüm\n\nayrıntı');
  const log = [];
  const tab = PpxKabuk.createShell({
    scope: SCOPE,
    caches: s.caches,
    storage: s.storage,
    fetchFn: (u, i) => {
      if (u.includes('/repos/ben/P-PX')) log.push(u.replace(/^.*\/repos\/ben\/P-PX/, '').replace(/[0-9a-f]{40}/g, '#'));
      return (u.includes('/repos/ben/P-PX') ? s.code : s.data).fetchFn(u, i);
    }
  });
  const res = await tab.start();
  assert.equal(res.updated, true);
  assert.deepEqual(log, ['/branches/main', '/git/trees/#?recursive=1', '/git/blobs/#']);
  assert.equal(res.program.sha, sha);
  assert.equal(res.program.message, 'Yeni sürüm');
  assert.match(res.program.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('kabuk: ortak anahtar geçersizleşince ya da veri deposuna erişim kalkınca program cihazdan silinir; ortak anahtar silinmez, DOCX\'te yenilenince yeniden açılır', async () => {
  const cases = [
    ['anahtar silindi', (s) => s.both((h) => { h.hooks.fail = fail(401, 'Bad credentials'); })],
    ['veri deposu anahtardan çıkarıldı', (s) => { s.data.hooks.fail = fail(404, 'Not Found'); }],
    ['izin kaldırıldı', (s) => { s.data.hooks.fail = fail(403, 'Resource not accessible by personal access token'); }]
  ];
  for (const [label, revoke] of cases) {
    const s = setup();
    await s.shell.start();
    revoke(s);
    const res = await s.shell.start();
    assert.equal(res.state, 'login', label);
    assert.match(res.error, /DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı/, label);
    assert.deepEqual(await programCaches(s.caches), [], label);
    assert.equal(await s.shell.installed(), null, label);
    assert.equal(s.storage.getItem('docx_github'), docxKey(s.data.token), label);
    assert.equal((await serve(s.caches, `${SCOPE}app/index.html`, 'navigate')).status, 302, label);
    // DOCX'te anahtar yenilenince (erişim geri geldi) giriş ekranı yeniden dener, program yeniden iner
    s.both((h) => { h.hooks.fail = null; });
    const again = await s.shell.start();
    assert.equal(again.state, 'ready', label);
    assert.equal((await serve(s.caches, `${SCOPE}app/index.html`, 'navigate')).status, 200, label);
  }
});

test('kabuk: program deposuna erişilemezse (özel yapıldı) cihazdaki program açılır, anahtar korunur', async () => {
  const { data, code, storage, shell } = setup();
  await shell.start();
  code.hooks.fail = fail(404, 'Not Found');
  const res = await shell.start();
  assert.equal(res.state, 'ready');
  assert.match(res.warning, /Program deposuna \(ben\/P-PX\) erişilemiyor/);
  assert.equal(shell.settings().token, data.token);
  assert.equal(storage.getItem('docx_github'), docxKey(data.token));

  const fresh = setup();
  fresh.code.hooks.fail = fail(404, 'Not Found');
  const first = await fresh.shell.start();
  assert.equal(first.state, 'error');
  assert.match(first.error, /erişim anahtarına bu depo da eklenmeli/);
});

test('kabuk: GitHub hız sınırı ve sunucu hatası programı silmez', async () => {
  const { data, caches, shell } = setup();
  await shell.start();
  data.hooks.fail = fail(403, 'API rate limit exceeded', { 'x-ratelimit-remaining': '0' });
  assert.equal((await shell.start()).state, 'ready');
  data.hooks.fail = fail(502, 'Bad gateway');
  const res = await shell.start();
  assert.equal(res.state, 'ready');
  assert.match(res.warning, /yanıt vermiyor/);
  assert.equal((await serve(caches, `${SCOPE}app/index.html`, 'navigate')).status, 200);
});

test('kabuk: internet yokken cihazdaki program açılır; ilk açılışta internet gerekir', async () => {
  const s = setup();
  await s.shell.start();
  s.both((h) => { h.hooks.network = true; });
  let res = await s.shell.start();
  assert.equal(res.state, 'ready');
  assert.match(res.warning, /İnternet/);

  const fresh = setup();
  fresh.both((h) => { h.hooks.network = true; });
  res = await fresh.shell.start();
  assert.equal(res.state, 'error');
  assert.match(res.error, /İnternet/);
});

test('kabuk: bozuk ya da yarım indirme kullanılmaz, eski program yerinde kalır', async () => {
  const { code, caches, shell } = setup();
  await shell.start();
  const files = new Map(repoFiles());
  files.set('index.html', Buffer.from('<!DOCTYPE html><p>YENI-SURUM</p>'));
  code.publish('main', files);
  // GitHub başka içerik döndürürse kimlik tutmaz
  code.hooks.fail = (method, p) => (p.startsWith('/git/blobs/')
    ? { status: 200, json: { content: Buffer.from('bozuk').toString('base64'), encoding: 'base64' }, headers: {} }
    : null);
  const res = await shell.start();
  assert.equal(res.state, 'ready');
  assert.match(res.warning, /indirilemedi/);
  assert.doesNotMatch(await (await serve(caches, `${SCOPE}app/index.html`, 'navigate')).text(), /YENI-SURUM/);
  assert.equal((await programCaches(caches)).length, 1);
  // Sonraki açılışta düzgün iner
  code.hooks.fail = null;
  assert.equal((await shell.start()).updated, true);
  assert.match(await (await serve(caches, `${SCOPE}app/index.html`, 'navigate')).text(), /YENI-SURUM/);
});

test('kabuk: çıkış programı, programların tarayıcıya yazdıklarını ve veri kopyasını siler; DOCX\'in ortak anahtarı kalır', async () => {
  const old = JSON.stringify({ mode: 'github', repo: 'ben/ppx-veri', token: 'kendi-anahtari' });
  const { data, caches, storage, indexedDB, shell } = setup({ storage: { pidx_pano: '[]', pidx_dock: '{}', baska_site: 'kalir', ppx_ayarlar: old } });
  await shell.start();
  await shell.logout();
  assert.equal(storage.getItem('docx_github'), docxKey(data.token), 'ortak anahtar DOCX\'indir, çıkışta silinmez');
  assert.equal(storage.getItem('ppx_ayarlar'), null, 'eski kendi anahtarı silinir');
  assert.equal(storage.getItem('pidx_pano'), null);
  assert.equal(storage.getItem('pidx_dock'), null);
  assert.equal(storage.getItem('baska_site'), 'kalir');
  assert.deepEqual(indexedDB.deleted, ['ppx-veri', 'pidx-host', 'pnomatikx-host']);
  assert.equal(await shell.installed(), null);
  assert.equal((await serve(caches, `${SCOPE}app/index.html`, 'navigate')).status, 302);
});

test('kabuk: programın deposu GitHub Pages adresinden anlaşılır, sayfada yazılıysa o kullanılır', () => {
  assert.deepEqual(PpxKabuk.programSource('https://thevanerr.github.io/P-PX/', ''), { repo: 'thevanerr/P-PX', branch: 'main' });
  assert.deepEqual(PpxKabuk.programSource('https://ben.github.io/', ''), { repo: 'ben/ben.github.io', branch: 'main' });
  assert.deepEqual(PpxKabuk.programSource('http://localhost:8080/ppx/', 'ben/P-PX@deneme'), { repo: 'ben/P-PX', branch: 'deneme' });
  assert.equal(PpxKabuk.programSource('http://localhost:8080/ppx/', ''), null);
  // Klasörlü kaynak; depo yazılmazsa sitenin kendi deposu (sitede depo sahibinin adı geçmez)
  assert.deepEqual(PpxKabuk.programSource('https://ben.github.io/P-PX/', ':apps/ppx'), { repo: 'ben/ben.github.io', branch: 'main', path: 'apps/ppx' });
  assert.deepEqual(PpxKabuk.programSource('https://ben.github.io/P-PX/', '@deneme:/apps/ppx/'), { repo: 'ben/ben.github.io', branch: 'deneme', path: 'apps/ppx' });
  assert.deepEqual(PpxKabuk.programSource('http://localhost:8080/ppx/', 'https://github.com/ben/depo.git@main:apps/ppx'), { repo: 'ben/depo', branch: 'main', path: 'apps/ppx' });
  assert.equal(PpxKabuk.programSource('http://localhost:8080/ppx/', ':apps/ppx'), null);
  assert.ok(PpxKabuk.sameSource({ repo: 'Ben/Ben.github.io', branch: 'main', path: 'apps/ppx' }, { repo: 'ben/ben.github.io', path: 'apps/ppx' }));
  assert.ok(!PpxKabuk.sameSource({ repo: 'ben/P-PX', branch: 'main' }, { repo: 'ben/ben.github.io', branch: 'main', path: 'apps/ppx' }));
  assert.ok(!PpxKabuk.sameSource(undefined, PROGRAM));
});

test('kabuk: program sitenin deposundaki klasörden iner; eski kaynaktan kurulmuş cihaz geçer, depoya başka şey gelince inmez, klasör değişince yalnız değişen iner', async () => {
  const s = setup();
  // Eski kaynaktan (ayrı P-PX deposu) kurulmuş cihaz
  await s.shell.start();
  const site = createFakeGitHub({ owner: 'ben', name: 'ben.github.io', isPrivate: false });
  const inFolder = (files, extra) => new Map([...[...files].map(([p, b]) => [`apps/ppx/${p}`, b]),
    ...Object.entries(extra || {}).map(([p, t]) => [p, Buffer.from(t)])]);
  site.publish('main', inFolder(repoFiles(), { 'README.md': '# site', 'apps/bomx/index.html': '<!-- bomx -->' }));
  const program = PpxKabuk.programSource(SCOPE, ':apps/ppx');
  const log = [];
  const fetchFn = (u, i) => {
    if (!u.includes('/repos/ben/ben.github.io')) return s.data.fetchFn(u, i);
    log.push(u.replace(/^.*\/repos\/ben\/ben\.github\.io/, '').replace(/[0-9a-f]{40}/g, '#'));
    return site.fetchFn(u, i);
  };
  const shell = PpxKabuk.createShell({ scope: SCOPE, program, caches: s.caches, storage: s.storage, fetchFn });

  // Kaynak değişti: yeniden kurulur, içerik aynı olduğu için hiçbir dosya inmez
  let res = await shell.start();
  assert.equal(res.state, 'ready', res.error);
  assert.equal(res.updated, true);
  assert.equal(res.program.downloaded, 0);
  assert.equal(site.stats.blobGets, 0);
  assert.deepEqual(res.program.source, program);
  assert.deepEqual(Object.keys(res.program.files).sort(), [...programFiles().keys()].sort());
  assert.equal((await serve(s.caches, `${SCOPE}app/index.html`, 'navigate')).status, 200);

  // Deponun başka yerine push: program değişmedi; denetim dal ve iki tek düzey ağaçtır, bütün depo listelenmez
  site.publish('main', inFolder(repoFiles(), { 'README.md': '# site 2', 'apps/bomx/index.html': '<!-- bomx 2 -->' }));
  log.length = 0;
  res = await shell.start();
  assert.equal(res.state, 'ready');
  assert.equal(res.updated, undefined);
  assert.deepEqual(log, ['/branches/main', '/git/trees/#', '/git/trees/#']);

  // Klasörde değişiklik: yalnız değişen dosya iner
  const files = new Map(repoFiles());
  files.set('ortak/yeni.js', Buffer.from('// klasörden'));
  site.publish('main', inFolder(files, { 'README.md': '# site 2' }));
  const blobs = site.stats.blobGets;
  res = await shell.start();
  assert.equal(res.updated, true);
  assert.equal(site.stats.blobGets - blobs, 1);
  assert.equal(res.program.downloaded, 1);
  assert.equal((await serve(s.caches, `${SCOPE}app/ortak/yeni.js`)).status, 200);

  // Uygulama içi denetim kaynağı cihazdaki kayıttan bilir
  const app = PpxKabuk.createShell({ scope: SCOPE, caches: s.caches, storage: s.storage, fetchFn });
  res = await app.start();
  assert.equal(res.state, 'ready');
  assert.equal(res.updated, undefined);

  // Klasör kalkarsa cihazdaki program açılır, silinmez
  site.publish('main', new Map([['README.md', Buffer.from('# program yok')]]));
  res = await shell.start();
  assert.equal(res.state, 'ready');
  assert.match(res.warning, /apps\/ppx klasörü yok/);
  assert.equal((await serve(s.caches, `${SCOPE}app/ortak/yeni.js`)).status, 200);
});

test('kabuk: kaynak kaydı değişip commit aynı kalırsa da dosyalar yeniden inmez, eski önbellek okunmadan silinmez', async () => {
  const s = setup();
  await s.shell.start();
  const before = await s.shell.installed();
  // Cihazdaki kayıt başka kaynak yazıyor, sürüm (commit) bugünküyle aynı
  const durum = await s.caches.open('ppx-kabuk-durum');
  await durum.put(`${SCOPE}__durum`, new Response(JSON.stringify(Object.assign({}, before, { source: { repo: 'ben/eski', branch: 'main' } }))));
  const blobs = s.code.stats.blobGets;
  let res = await s.shell.start();
  assert.equal(res.state, 'ready', res.error);
  assert.equal(res.updated, true);
  assert.equal(res.program.downloaded, 0);
  assert.equal(s.code.stats.blobGets, blobs);
  assert.deepEqual(res.program.source, PROGRAM);
  assert.notEqual(res.program.cache, before.cache);
  assert.deepEqual(await programCaches(s.caches), [res.program.cache]);
  assert.equal((await serve(s.caches, `${SCOPE}app/index.html`, 'navigate')).status, 200);
  res = await s.shell.start();
  assert.equal(res.updated, undefined);
});

/* ─── Site ──────────────────────────────────────────────── */

test('site: hizmet çalışanının sakladığı her dosya var; sitede program kodu, depo adı ve dış betik yok', () => {
  const dir = path.join(ROOT, 'pwa');
  const sw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  const list = JSON.parse(sw.match(/const SHELL_FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  for (const file of list) assert.ok(fs.existsSync(path.join(dir, file || 'index.html')), file);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8'));
  // Kimlik aynı sitedeki başka uygulamalarla karışmasın: adresin kendisi değil, programa özel ad
  assert.equal(manifest.id, 'ppx-pid-pnomatik');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(dir, icon.src)), icon.src);
    assert.ok(list.includes(icon.src), `${icon.src} çevrimdışı da gerekli`);
  }
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  assert.ok(fs.existsSync(path.join(dir, '404.html')));
  assert.ok(fs.existsSync(path.join(dir, '.nojekyll')));
  for (const file of fs.readdirSync(dir)) {
    if (!/\.(html|js|webmanifest)$/.test(file)) continue;
    const content = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(content, /<script[^>]+src="https?:/i, file);
    assert.doesNotMatch(content, /ppx-db\.js|ppx-fs\.js|cizim\.html|TheVanerr/i, `${file}: program ya da depo bilgisi sitede olmamalı`);
  }
});

test('site: ana sitede P-PX/ adresinde yalnız pwa/ klasörü yayınlanır, main\'e push edilince; program apps/ppx\'ten iner', () => {
  // P&PX ana kod deposunun içindedir (apps/ppx); site deponun kökündeki yayın iş akışıyla çıkar
  const siteler = fs.readFileSync(path.join(ROOT, '../../araclar/siteler.mjs'), 'utf8');
  assert.match(siteler, /\{ yol: 'P-PX', kaynak: 'apps\/ppx\/pwa'/);
  const workflow = fs.readFileSync(path.join(ROOT, '../../.github/workflows/yayin.yml'), 'utf8');
  assert.match(workflow, /branches: \[main\]/);
  assert.match(workflow, /uses: actions\/deploy-pages@v\d+/);
  assert.match(workflow, /pages: write/);
  const shell = fs.readFileSync(path.join(ROOT, 'pwa/index.html'), 'utf8');
  assert.match(shell, /<meta name="ppx-program" content=":apps\/ppx">/);
  assert.ok(!fs.existsSync(path.join(ROOT, '.github/workflows/pages.yml')), 'eski P-PX deposunun yayın işi kalmamalı');
  // GitHub Pages yalnız sitenin kökündeki 404.html'i kullanır: tam yenilemede program sayfası oradan yeniden açılır
  // (pwa/404.html ile aynı kural; gerçek tarayıcıda: npm run test:tarayici)
  const root404 = fs.readFileSync(path.join(ROOT, '../../araclar/site-kok/404.html'), 'utf8');
  assert.match(root404, /indexOf\('\/app\/'\)/);
  assert.match(root404, /location\.reload\(\)/);
});

/* ─── Programın web uygulaması davranışı ────────────────── */

test('web uygulaması: program verilerini güncelle klasör seçmeden indirilen programın kataloğunu kullanır', async () => {
  const fetchFn = async (url) => {
    const rel = decodeURIComponent(new URL(url).pathname.replace(/^\/P-PX\/app\/P-IDX\//, ''));
    const file = path.join(ROOT, 'P-IDX', rel);
    return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('', { status: 404 });
  };
  const dir = PpxFs.programFolder(`${SCOPE}app/P-IDX/`, 'P&PX programı', fetchFn);
  const db = PpxDb.createDb({ local: PpxDb.memoryLocal() });
  await db.write('P&ID/data/kod.csv', text('KOD;AD\nV31;Eski\n'));
  await db.write('P&ID/projects/A/proje.json', text('{"ad":"A"}'));
  const plan = await PpxFs.planProgramData(db, dir);
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.files.some((f) => f.path === 'P&ID/data/kod.csv' && !f.isNew));
  assert.ok(plan.files.some((f) => f.path === 'P&ID/data/guvenlik.csv' && f.isNew));
  const res = await PpxFs.applyProgramData(db, plan);
  assert.equal(res.ok, true);
  assert.deepEqual(Buffer.from((await db.read('P&ID/data/kod.csv')).bytes), fs.readFileSync(path.join(ROOT, 'P-IDX/P&ID/data/kod.csv')));
  assert.ok(await db.read('P&ID/projects/A/proje.json'));
  // Programda olmayan dosya görünmez
  await assert.rejects(dir.getDirectoryHandle('ML'), { name: 'NotFoundError' });
});

test('web uygulaması: eşitleme durumu geçersiz anahtarı (401) bildirir', async () => {
  const hub = createFakeGitHub();
  const db = PpxDb.createDb({ local: PpxDb.memoryLocal(), remote: PpxGitHub.createRemote({ repo: hub.id, token: 'yanlis', fetchFn: hub.fetchFn }), flushMs: 3600000 });
  await db.write('a.txt', text('a'));
  const s = await db.sync();
  assert.equal(s.state, 'error');
  assert.equal(s.code, 401);
  const ok = PpxDb.createDb({ local: PpxDb.memoryLocal(), remote: PpxGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: hub.fetchFn }), flushMs: 3600000 });
  assert.equal((await ok.sync()).code, 0);
});

test('web uygulaması: anahtarsız sayfa giriş ekranına döner, yerel mod ve klasör seçimi yoktur, çıkış önce eşitler', () => {
  const boot = fs.readFileSync(path.join(ROOT, 'ortak/ppx-boot.js'), 'utf8');
  // Yalnız hizmet çalışanının app/ altından sunduğu sayfa web uygulamasıdır; dosyadan açılış eskisi gibi çalışır
  assert.match(boot, /const pwa = !!\(navigator\.serviceWorker && navigator\.serviceWorker\.controller\) && \/\\\/app\\\/\$\/\.test\(appRoot\.pathname\);/);
  assert.match(boot, /const locked = exposed \|\| \(pwa && !hasKey\(\)\);\s*if \(locked && !docxPdf\) \{[\s\S]*?location\.replace\(exposed \? new URL\('\.\.\/pwa\/', ortak\)\.href : shellUrl\);/);
  assert.match(boot, /if \(locked\) \{\s*if \(docxPdf\) return Promise\.reject\([\s\S]*?return new Promise\(\(\) => \{\}\);/);
  assert.match(boot, /if \(pwa && s\.state === 'error' && s\.code === 401\) toShell\(\);/);
  // Pages yanlışlıkla deponun tamamını yayınlarsa program doğrudan açılmaz, giriş ekranına gidilir
  assert.match(boot, /const exposed = !pwa && \/\^https\?:\$\/\.test\(location\.protocol\) && \/\\\.github\\\.io\$\/i\.test\(location\.hostname\) && !\(docxPdf && sameOriginFrame\);/);
  const logout = boot.slice(boot.indexOf('async function logout'), boot.indexOf('const locked'));
  assert.ok(logout.indexOf('db.sync()') < logout.indexOf('LOGOUT_FLAG'), 'çıkıştan önce eşitlenmeli');
  assert.match(logout, /if \(s\.pending\) return/);

  const launcher = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(launcher, /if \(PpxBoot\.locked\) return;/);
  assert.match(launcher, /PpxFs\.programFolder\(new URL\('P-IDX\/', location\.href\)\.href/);
  assert.match(launcher, /const dir = await programSource\(\);/);
  assert.match(launcher, /confirm\(`\$\{res\.pending\} dosya depoya gönderilemedi/);

  // Çıkış işareti oturuma özeldir: başka siteden bağlantıyla veri silinemez
  const shell = fs.readFileSync(path.join(ROOT, 'pwa/index.html'), 'utf8');
  assert.match(shell, /sessionStorage\.getItem\(LOGOUT_FLAG\)/);
  assert.doesNotMatch(shell, /searchParams\.(get|has)\('cikis'\)|location\.search/);
  assert.match(boot, /const LOGOUT_FLAG = 'ppx_cikis';/);
  assert.match(shell, /const LOGOUT_FLAG = 'ppx_cikis';/);
});

/* ─── Hız: yol listesi bellekte, ilk eşitleme paralel, tek sekme günceller ── */

/** Tarayıcı veritabanından tam okumaları sayar */
function countingLocal() {
  const local = PpxDb.memoryLocal();
  const counts = { all: 0 };
  const all = local.all;
  local.all = async () => {
    counts.all += 1;
    return all();
  };
  return { local, counts };
}

test('hız: klasör görünümü veritabanını her soruda baştan okumaz, bu sekmedeki yazma hemen görünür', async () => {
  const { local, counts } = countingLocal();
  const db = PpxDb.createDb({ local, channel: `ppx-hiz-${Date.now()}` }); // uygulamadaki gibi kanallı
  await db.write('P&ID/projects/A/proje.json', text('{}'));
  await db.write('P&ID/assets/fonts/buyuk.ttf', new Uint8Array(500000));
  const root = PpxFs.createRoot(db);
  const before = counts.all;
  for (let i = 0; i < 20; i += 1) {
    const projects = await (await root.getDirectoryHandle('P&ID')).getDirectoryHandle('projects');
    for await (const entry of projects.entries()) assert.ok(entry);
  }
  assert.ok(counts.all - before <= 1, `${counts.all - before} tam okuma`);
  // Yazma ve silme listeyi hemen değiştirir
  await db.write('P&ID/projects/B/proje.json', text('{}'));
  const names = async () => {
    const out = [];
    for await (const [name] of (await (await root.getDirectoryHandle('P&ID')).getDirectoryHandle('projects')).entries()) out.push(name);
    return out.sort();
  };
  assert.deepEqual(await names(), ['A', 'B']);
  await (await (await root.getDirectoryHandle('P&ID')).getDirectoryHandle('projects')).removeEntry('A');
  assert.deepEqual(await names(), ['B']);
  await assert.rejects((await root.getDirectoryHandle('P&ID')).getDirectoryHandle('projects').then((d) => d.getDirectoryHandle('A')), { name: 'NotFoundError' });
});

test('hız: başka sekme aynı veritabanına yazınca bu sekmenin yol listesi yenilenir', async () => {
  const shared = PpxDb.memoryLocal();
  const channel = `ppx-deneme-${Date.now()}`;
  const tabA = PpxDb.createDb({ local: shared, channel });
  const tabB = PpxDb.createDb({ local: shared, channel });
  await tabA.write('P&ID/projects/A/proje.json', text('{}'));
  assert.deepEqual((await tabB.listPaths()).map((r) => r.path), ['P&ID/projects/A/proje.json']);
  await tabA.write('P&ID/projects/B/proje.json', text('{}'));
  // Bildirim kısa bir gecikmeyle gider
  for (let i = 0; i < 50 && (await tabB.listPaths()).length < 2; i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await tabB.listPaths()).length, 2);
});

test('hız: yeni cihazda ilk eşitleme dosyaları birlikte indirir, içerik aynen gelir', async () => {
  const hub = createFakeGitHub();
  const writer = PpxDb.createDb({ local: PpxDb.memoryLocal(), remote: PpxGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: hub.fetchFn }), flushMs: 3600000 });
  for (let i = 0; i < 30; i += 1) await writer.write(`P&ID/projects/P${i}/proje.json`, text(`{"no":${i}}`));
  await writer.write('P&ID/assets/fonts/a.ttf', new Uint8Array(200000).fill(7));
  await writer.sync();
  let active = 0;
  let peak = 0;
  const slowFetch = async (url, init) => {
    const isBlob = url.includes('/git/blobs/');
    if (isBlob) active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    try {
      return await hub.fetchFn(url, init);
    } finally {
      if (isBlob) active -= 1;
    }
  };
  const fresh = PpxDb.createDb({ local: PpxDb.memoryLocal(), remote: PpxGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: slowFetch }), flushMs: 3600000 });
  assert.equal((await fresh.sync()).state, 'ok');
  assert.ok(peak > 1, `aynı anda en çok ${peak} dosya indi`);
  assert.equal((await fresh.read('P&ID/projects/P7/proje.json')) && str((await fresh.read('P&ID/projects/P7/proje.json')).bytes), '{"no":7}');
  assert.equal((await fresh.read('P&ID/assets/fonts/a.ttf')).bytes.length, 200000);
});

test('kabuk: iki sekme aynı anda açılınca yeni sürümü yalnız biri indirir; uygulama programın deposunu cihazdaki kayıttan bilir', async () => {
  const s = setup();
  await s.shell.start();
  const files = new Map(repoFiles());
  files.set('ortak/yeni.js', Buffer.from('// iki sekme'));
  s.code.publish('main', files);
  let chain = Promise.resolve();
  const lock = (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };
  // Uygulamadaki denetim programın deposunu vermez, cihazdaki programınkini kullanır
  const tab = () => PpxKabuk.createShell({ scope: SCOPE, caches: s.caches, storage: s.storage, fetchFn: (u, i) => (u.includes('/repos/ben/P-PX') ? s.code : s.data).fetchFn(u, i), lock });
  const blobs = s.code.stats.blobGets;
  const [a, b] = await Promise.all([tab().start(), tab().start()]);
  assert.equal(s.code.stats.blobGets - blobs, 1);
  assert.deepEqual([a.updated, b.updated].sort(), [true, undefined].sort());
  assert.equal((await serve(s.caches, `${SCOPE}app/ortak/yeni.js`)).status, 200);
  assert.deepEqual((await s.shell.installed()).source, PROGRAM);
  // Başarılı denetim zamanı yazılır; uygulama bir sonrakini 5 dakika sonra yapar
  assert.ok(Number(s.storage.getItem(PpxKabuk.CHECK_KEY)) > 0);
});

test('web uygulaması: açılış ağı beklemez; geçersiz anahtarda giriş ekranı önce denetler, yeni sürüm arkada iner', () => {
  const boot = fs.readFileSync(path.join(ROOT, 'ortak/ppx-boot.js'), 'utf8');
  const shell = fs.readFileSync(path.join(ROOT, 'pwa/index.html'), 'utf8');
  const kabuk = fs.readFileSync(path.join(ROOT, 'pwa/ppx-kabuk.js'), 'utf8');
  // Giriş ekranı: program ve anahtar varsa hemen açar, uygulama geri gönderdiyse önce denetler
  assert.match(shell, /if \(!recheck && shell\.hasKey\(\) && installed && PpxKabuk\.sameSource\(installed\.source, program\)\) \{\s*location\.replace\(shell\.appUrl \+ ileri\);/);
  const recheckKey = (src) => src.match(/const RECHECK_FLAG = '([^']+)'/)[1];
  assert.equal(recheckKey(boot), recheckKey(shell));
  assert.match(boot.slice(boot.indexOf('function toShell'), boot.indexOf('function toShell') + 500), /sessionStorage\.setItem\(RECHECK_FLAG, '1'\);\s*location\.replace\(shellUrl\);/);
  // Uygulama: arka plan denetimi giriş ekranıyla aynı zaman kaydını kullanır. Yeni sürümde ana ekran ve açıldığından beri
  // dokunulmamış program sayfası kendiliğinden yenilenir; tıklanmış ya da yazılmış sayfada "Yenile" sorulur
  assert.equal(boot.match(/const PROGRAM_CHECK_KEY = '([^']+)'/)[1], kabuk.match(/const CHECK_KEY = '([^']+)'/)[1]);
  assert.match(boot, /if \(res\.state === 'login'\) location\.replace\(shellUrl\);[\s\S]{0,200}else if \(res\.updated && \(window\.PPX_LAUNCHER \|\| !touched\)\) location\.reload\(\);\s*else if \(res\.updated\) showUpdated\(\);/);
  for (const type of ['pointerdown', 'keydown']) {
    assert.match(boot, new RegExp(`window\\.addEventListener\\('${type}', touch, \\{ capture: true, once: true \\}\\)`));
  }
  // Push'tan sonra açılışta hemen denetlenir; yalnız sayfalar arası geçişte GitHub'a üst üste gidilmez
  assert.match(boot, /const PROGRAM_CHECK_MS = 30 \* 1000;/);
  assert.match(boot, /visibilityState === 'visible'\) checkProgram\(false\)/);
  // Ana ekran ve az önce eşitlenen sayfa eşitlemeyi beklemez
  assert.match(boot, /else if \(!recent && !window\.PPX_LAUNCHER\) await Promise\.race/);
  assert.match(boot, /channel: 'ppx-veri'/);
});

/* ─── Eski giriş ekranıyla kurulmuş cihaz ───────────────── */

/** Eski giriş ekranı kayda programın deposunu (source) yazmıyordu */
async function dropSource(caches) {
  const box = await caches.open('ppx-kabuk-durum');
  const res = await box.match(`${SCOPE}__durum`);
  const state = await res.json();
  delete state.source;
  await box.put(`${SCOPE}__durum`, new Response(JSON.stringify(state)));
}

test('eski giriş ekranıyla kurulmuş cihaz: uygulama içi denetim depoyu site adresinden bulur, yeni sürümü indirir, kaydı tamamlar', async () => {
  const s = setup();
  await s.shell.start();
  await dropSource(s.caches);
  const files = new Map(repoFiles());
  files.set('ortak/yeni.js', Buffer.from('// eski kayıtlı cihaza da gelir'));
  s.code.publish('main', files);
  // Uygulama (ppx-boot.js) kabuğu programın deposunu vermeden kurar
  const app = PpxKabuk.createShell({ scope: SCOPE, caches: s.caches, storage: s.storage, fetchFn: (u, i) => (u.includes('/repos/ben/P-PX') ? s.code : s.data).fetchFn(u, i) });
  const res = await app.start();
  assert.equal(res.state, 'ready', res.error);
  assert.equal(res.updated, true);
  assert.equal((await serve(s.caches, `${SCOPE}app/ortak/yeni.js`)).status, 200);
  assert.deepEqual((await app.installed()).source, { repo: 'ben/P-PX', branch: 'main' });
});

test('eski kayıtlı cihazda değişiklik yoksa da kayıt tamamlanır; giriş ekranı o cihazı bir kez tam denetimden geçirir', async () => {
  const s = setup();
  await s.shell.start();
  await dropSource(s.caches);
  const app = PpxKabuk.createShell({ scope: SCOPE, caches: s.caches, storage: s.storage, fetchFn: (u, i) => (u.includes('/repos/ben/P-PX') ? s.code : s.data).fetchFn(u, i) });
  const res = await app.start();
  assert.equal(res.state, 'ready');
  assert.equal(res.updated, undefined);
  assert.ok((await app.installed()).source);
  const shell = fs.readFileSync(path.join(ROOT, 'pwa/index.html'), 'utf8');
  assert.match(shell, /if \(!recheck && shell\.hasKey\(\) && installed && PpxKabuk\.sameSource\(installed\.source, program\)\) \{\s*location\.replace\(shell\.appUrl \+ ileri\);/);
});

test('doğrudan bağlantı (DOCX Makine sayfası): giriş ekranı yalnız ac, proje ve makine değerini taşır, program o belgeyi açar', () => {
  const shell = fs.readFileSync(path.join(ROOT, 'pwa/index.html'), 'utf8');
  // Adres parçasından (#ac=…&proje=…) okunur: giriş ekranı sorguyu hiç okumaz (çıkış işareti testi)
  assert.match(shell, /const q = new URLSearchParams\(location\.hash\.slice\(1\)\);\s*const o = new URLSearchParams\(\);\s*for \(const k of \['ac', 'proje', 'makine'\]\)/);
  assert.equal((shell.match(/location\.replace\(shell\.appUrl \+ ileri\)/g) || []).length, 2);
  const boot = fs.readFileSync(path.join(ROOT, 'ortak/ppx-boot.js'), 'utf8');
  assert.match(boot, /const q = new URLSearchParams\(location\.hash\.slice\(1\)\);\s*const hedef = \{ pid: pidUrl, pnomatik: pnxUrl \}\[q\.get\('ac'\)\]/);
  assert.match(boot, /if \(!locked\) \{\s*const yalin/);
  assert.match(boot, /window\.addEventListener\('hashchange', dogrudan\);/);
  assert.match(boot, /\['proje', 'makine'\]\.find\(\(k\) => q\.get\(k\)\)/);
  assert.match(fs.readFileSync(path.join(ROOT, 'P-IDX/P&ID/codes/engine/app.js'), 'utf8'), /if \(istenenMakine\) await openMachineRecord\(istenenMakine\);/);
  for (const p of ['P-IDX/P&ID/codes/engine/app.js', 'PNOMATIKX/PNOMATIK/codes/engine/app.js']) {
    const app = fs.readFileSync(path.join(ROOT, p), 'utf8');
    assert.match(app, /await showHome\(\);\s*\/\/.*\s*const istenen = new URLSearchParams\(location\.search\)\.get\('proje'\);\s*if \(istenen\) \{\s*if \(window\.PpxBoot\) await window\.PpxBoot\.belgeBekle\(async \(\) => \(await api\(\)\.readProject\(istenen\)\)\.ok\);\s*await openProject\(istenen\);/, p);
  }
});

test('güncelleme zinciri tarayıcı önbelleğine takılmaz; ana ekran sürümü gösterir, denetim hatası görünür', () => {
  const shell = fs.readFileSync(path.join(ROOT, 'pwa/index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'pwa/sw.js'), 'utf8');
  const boot = fs.readFileSync(path.join(ROOT, 'ortak/ppx-boot.js'), 'utf8');
  const launcher = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(shell, /register\('sw\.js', \{ scope: '\.\/', updateViaCache: 'none' \}\)/);
  assert.match(shell, /reg\.update\(\)/);
  assert.match(sw, /fetch\(key, \{ cache: 'no-cache', credentials: 'same-origin' \}\)/);
  assert.match(boot, /for \(const fn of programListeners\) fn\(res\);/);
  assert.match(launcher, /id="checkUpdate"/);
  assert.match(launcher, /Program sürümü: \$\{info\.sha\.slice\(0, 7\)\}/);
  assert.match(launcher, /Program güncellemesi denetlenemedi: /);
});

/* ─── Açılış (ortak/ppx-boot.js): yalnız DOCX'in ortak anahtarı ── */

const BOOT_SOURCE = fs.readFileSync(path.join(ROOT, 'ortak/ppx-boot.js'), 'utf8');

/** ppx-boot.js sayfadaki gibi çalıştırılır (tarayıcı parçaları sahte). Ağ yalnız verilen sahte depoya gider.
    url: sayfanın adresi (varsayılan: bilgisayarda dosyadan açılan ana ekran); pwa: hizmet çalışanı sayfayı sunuyor */
function bootPage(options) {
  const o = options || {};
  const url = o.url || 'file:///C:/DolfinX/docx/apps/ppx/index.html';
  const page = new URL(url);
  const events = {};
  const domReady = [];
  const out = { replaced: [], reloads: 0, remotes: [] };
  const element = () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {}, remove() {} });
  const document = {
    currentScript: { src: new URL('ortak/ppx-boot.js', new URL('.', url)).href },
    documentElement: { style: {} },
    body: null,
    head: element(),
    createElement: element,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') domReady.push(fn); },
    visibilityState: 'visible'
  };
  const location = {
    href: page.href, protocol: page.protocol, hostname: page.hostname, pathname: page.pathname, hash: page.hash, origin: page.origin,
    replace: (u) => out.replaced.push(u),
    reload: () => { out.reloads += 1; }
  };
  const fetchFn = o.hub ? o.hub.fetchFn : () => Promise.reject(new Error('Bu denemede ağ yok'));
  const local = o.local || PpxDb.memoryLocal();
  const win = {
    PPX_LAUNCHER: o.launcher !== false,
    document,
    location,
    localStorage: o.storage || fakeStorage(),
    sessionStorage: fakeStorage(),
    navigator: o.pwa ? { serviceWorker: { controller: {} } } : {},
    URL,
    URLSearchParams,
    console,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 10)),
    setInterval: () => 0,
    addEventListener: (type, fn) => { (events[type] = events[type] || []).push(fn); },
    PpxDb: Object.assign({}, PpxDb, { indexedDbLocal: () => local }),
    PpxFs,
    PpxGitHub: {
      createRemote: (opts) => {
        out.remotes.push(opts);
        return PpxGitHub.createRemote(Object.assign({}, opts, { fetchFn }));
      }
    }
  };
  win.window = win;
  vm.runInNewContext(BOOT_SOURCE, win);
  return Object.assign(out, {
    win,
    boot: win.PpxBoot,
    storage: win.localStorage,
    local,
    /** Sayfa yüklendi: durum yazısı, gezinme ve ortak anahtar dinleyicisi kurulur */
    loaded() {
      document.body = element();
      for (const fn of domReady.splice(0)) fn();
    },
    /** Başka sekmede (DOCX ana ekranı) localStorage değişti */
    storageEvent(key) {
      for (const fn of events.storage || []) fn({ key });
    }
  });
}

test('açılış: ortak anahtar varken eski ayar (yerel mod, kendi anahtarı, ppx-veri) yok sayılır; docx-veri ppx/ ortak anahtarla', async () => {
  const olds = [
    { mode: 'yerel' },
    { mode: 'github', repo: 'ben/ppx-veri', token: 'kendi-anahtari' },
    { mode: 'github', repo: 'baskasi/veri', token: 'kendi-anahtari' }
  ];
  for (const old of olds) {
    const storage = fakeStorage({ docx_github: docxKey('ortak'), ppx_ayarlar: JSON.stringify(old) });
    const page = bootPage({ storage });
    const s = page.boot.settings();
    assert.equal(s.mode, 'github', JSON.stringify(old));
    assert.match(s.repo, /^[^/]+\/docx-veri$/);
    assert.equal(s.klasor, 'ppx');
    assert.equal(s.token, 'ortak');
    // Eski kendi bağlantı ayarı (içindeki kendi anahtarı) tarayıcıda bırakılmaz
    assert.equal(storage.getItem('ppx_ayarlar'), null);
    assert.equal(storage.getItem('docx_github'), docxKey('ortak'));
    assert.equal(page.win.__PPX, page.boot, 'programlar ortak veritabanıyla açılır');
  }
  // Depo bağlantısı ortak anahtarla, docx-veri'nin ppx/ klasörüne
  const hub = createFakeGitHub({ owner: 'ornek', name: 'yok' });
  const page = bootPage({ storage: fakeStorage({ docx_github: docxKey('ortak'), ppx_ayarlar: JSON.stringify({ mode: 'yerel' }) }), hub });
  await page.boot.ready();
  assert.equal(page.remotes.length, 1);
  assert.equal(page.remotes[0].token, 'ortak');
  assert.equal(page.remotes[0].klasor, 'ppx');
  assert.match(page.remotes[0].repo, /\/docx-veri$/);
  assert.equal(page.boot.db().status().mode, 'cloud');
});

test('açılış: ortak anahtar yoksa ana ekran bu tarayıcının veritabanıyla açılır; kayıtlar bekler, anahtar girilince docx-veri/ppx klasörüne gider', async () => {
  const local = PpxDb.memoryLocal();
  const storage = fakeStorage({ ppx_ayarlar: JSON.stringify({ mode: 'github', repo: 'ben/ppx-veri', token: 'kendi-anahtari' }) });
  const offline = bootPage({ storage, local });
  // Sayfanın nesnesi başka bağlamdan: alanlar karşılaştırılır
  assert.deepEqual(JSON.parse(JSON.stringify(offline.boot.settings())), { mode: 'yerel' });
  assert.equal(offline.boot.locked, false);
  assert.equal(offline.win.__PPX, offline.boot, 'program sayfaları da aynı veritabanını kullanır, klasör sorulmaz');
  const root = await offline.boot.ready();
  assert.ok(root, 'ana ekran açılır');
  assert.deepEqual(offline.remotes, [], 'eski kendi anahtarıyla bağlanılmaz');
  assert.equal(offline.boot.db().status().mode, 'local');
  assert.deepEqual(offline.replaced, []);
  await offline.boot.db().write('P&ID/projects/A/proje.json', text('{"ad":"A"}'));
  assert.deepEqual((await offline.boot.db().listPaths()).map((r) => [r.path, r.dirty]), [['P&ID/projects/A/proje.json', true]]);
  // Uyarı ve DOCX ana ekranının adresi (depoda apps/ppx'in iki üstü; sitede /docx/)
  assert.equal(offline.boot.MESAJ.anahtarYok, 'Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda.');
  assert.equal(offline.boot.docxHome, 'file:///C:/DolfinX/docx/index.html#ana');
  assert.equal(bootPage({ url: 'http://localhost:8080/docx/apps/ppx/index.html' }).boot.docxHome, 'http://localhost:8080/docx/index.html#ana');

  // DOCX'te ortak anahtar girildi: aynı veritabanındaki kayıtlar ortak deponun ppx/ klasörüne gönderilir
  const probe = bootPage({ storage: fakeStorage({ docx_github: docxKey('x') }) }).boot.settings().repo.split('/');
  const hub = createFakeGitHub({ owner: probe[0], name: probe[1], token: 'ortak' });
  const online = bootPage({ storage: fakeStorage({ docx_github: docxKey('ortak') }), local, hub });
  await online.boot.ready();
  const s = await online.boot.db().sync();
  assert.equal(s.state, 'ok', s.error);
  assert.equal(s.pending, 0);
  assert.equal(str(hub.files().get('ppx/P&ID/projects/A/proje.json')), '{"ad":"A"}');
});

test('açılış: ortak anahtar geçersizse (401/403/404) DOCX\'e yönlendiren uyarı; DOCX\'te anahtar değişince ana ekran yeniden bağlanır', () => {
  const page = bootPage({ storage: fakeStorage() });
  const { keyProblem, MESAJ } = page.boot;
  for (const code of [401, 403, 404]) assert.equal(keyProblem({ state: 'error', code }), true, String(code));
  assert.equal(keyProblem({ state: 'error', code: 0 }), false, 'hız sınırı ya da başka hata');
  assert.equal(keyProblem({ state: 'offline', code: 0 }), false);
  assert.equal(keyProblem(null), false);
  assert.equal(MESAJ.anahtarGecersiz, "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı");

  page.loaded();
  page.storageEvent('baska_anahtar');
  assert.equal(page.reloads, 0);
  page.storage.setItem('docx_github', docxKey('yeni'));
  page.storageEvent('docx_github');
  assert.equal(page.reloads, 1, 'ana ekran yeni anahtarla yeniden bağlanır');
});

test('açılış: web uygulamasında ortak anahtarsız sayfa giriş ekranına döner; DOCX ana ekranı sitede /docx/', () => {
  const url = 'https://ben.github.io/P-PX/app/index.html';
  const none = bootPage({ url, pwa: true, storage: fakeStorage({ ppx_ayarlar: JSON.stringify({ mode: 'github', repo: 'ben/docx-veri', token: 'kendi-anahtari' }) }) });
  assert.equal(none.boot.pwa, true);
  assert.equal(none.boot.locked, true);
  assert.deepEqual(none.replaced, ['https://ben.github.io/P-PX/']);
  const withKey = bootPage({ url, pwa: true, storage: fakeStorage({ docx_github: docxKey('ortak') }) });
  assert.equal(withKey.boot.locked, false);
  assert.equal(withKey.boot.docxHome, 'https://ben.github.io/docx/#ana');
  // Sitede program sayfası doğrudan açılmaz (DOCX'in iframe'i de sitede /P-PX/ adresini açar)
  const exposed = bootPage({ url: 'https://ben.github.io/docx/apps/ppx/index.html', storage: fakeStorage({ docx_github: docxKey('ortak') }) });
  assert.equal(exposed.boot.locked, true);
  assert.deepEqual(exposed.replaced, ['https://ben.github.io/docx/apps/ppx/pwa/']);
});

test('ana ekran: kendi anahtarını ya da depoyu girme, yerel moda geçme düğmesi yok; uyarı DOCX ana ekranına götürür', () => {
  const launcher = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.doesNotMatch(launcher, /<input type="(text|password)"|id="token"|id="repo"|id="localOnly"|id="showConnect"|id="connect"|connectGitHub|useLocal|PpxBoot\.disconnect/);
  assert.match(launcher, /<div class="panel" id="veriBaglantisi" role="status" hidden>/);
  assert.match(launcher, /<a id="docxHome" href="\.\.\/\.\.\/index\.html#ana" target="_top">/);
  assert.match(launcher, /\$\('docxHome'\)\.href = PpxBoot\.docxHome;/);
  assert.match(launcher, /PpxBoot\.keyProblem\(status\)/);
  assert.match(launcher, /invalid \? PpxBoot\.MESAJ\.anahtarGecersiz : PpxBoot\.MESAJ\.anahtarYok/);
  // Çıkış yalnız web uygulamasında
  assert.match(launcher, /\$\('disconnect'\)\.hidden = !pwa;/);
  assert.doesNotMatch(BOOT_SOURCE, /saveSettings|connectGitHub|useLocal|disconnect:|\/ppx-veri'/);
  for (const dir of ['P-IDX', 'PNOMATIKX']) {
    const files = execFileSync('git', ['ls-files', '-z', dir], { cwd: ROOT }).toString('utf8').split('\0').filter((p) => /\.(js|html)$/.test(p));
    for (const p of files) {
      assert.doesNotMatch(fs.readFileSync(path.join(ROOT, p), 'utf8'), /PpxBoot\.(connectGitHub|useLocal|disconnect)|ppx_ayarlar/, p);
    }
  }
});
