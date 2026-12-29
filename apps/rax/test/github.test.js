/* GitHub deposu: ortak veri deposunda (docx-veri) R&AX yalnız kendi klasörünü (rax/) okur ve yazar.
   Çalıştırma (apps/rax): node --test test/github.test.js */

const test = require('node:test');
const assert = require('node:assert/strict');
const RaGitHub = require('../app/js/github.js');
const { createFakeGitHub } = require('../../../ortak-kod/depo/sahte-github.js');

const enc = (s) => new TextEncoder().encode(s);

/** İstekleri kaydeden sahte depo. h.tut bir söz (promise) ise dal ve ağaç istekleri o çözülene kadar bekletilir. */
function hub(name, opts) {
  const h = createFakeGitHub(Object.assign({ name }, opts));
  const log = [];
  const asil = h.fetchFn;
  const fetchFn = async (url, init) => {
    const yol = url.replace(`https://api.github.com/repos/${h.id}`, '');
    log.push(`${init.method || 'GET'} ${yol}`);
    if (h.tut && /^\/(branches|git\/trees)\//.test(yol)) await h.tut;
    return asil(url, Object.assign({ method: 'GET' }, init));
  };
  return Object.assign(h, { log, fetchFn, tut: null });
}
const izSha = (l) => l.replace(/\w{40}/g, '<sha>');
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const klasorler = (liste) => liste.filter((e) => e.kind === 'dir').map((e) => e.name).sort();
const remoteOf = (h, klasor) => RaGitHub.createRemote({ repo: h.id, token: h.token, fetchFn: h.fetchFn, klasor });
async function yaz(remote, entries, message) {
  let head = await remote.head();
  if (!head) { await remote.init(); head = await remote.head(); }
  return remote.commit(head, entries, message || 'test');
}
const fullTreeGets = (h) => h.log.filter((l) => /\/git\/trees\/\w+\?recursive=1$/.test(l)).length;

test('ortak depo: R&AX yalnız rax/ klasörünü görür, yazar ve siler; öbür klasör korunur', async () => {
  const h = hub('docx-veri');
  const baska = remoteOf(h, 'documentx');
  await yaz(baska, [{ path: 'projects/makine1/kilavuz.md', bytes: enc('# Kılavuz\n') }]);

  const rax = remoteOf(h, 'rax');
  assert.equal(rax.folder, 'rax');
  assert.equal(rax.id, h.id);
  assert.equal((await rax.tree((await rax.head()).treeSha)).size, 0, 'klasör yokken boş');

  await yaz(rax, [{ path: 'projects/ornek-a/00-proje.md', bytes: enc('---\nno: 1\n---\n') }, { path: 'models/A/B/00-model.md', bytes: enc('# M\n') }]);
  assert.deepEqual([...h.files().keys()].sort(), ['documentx/projects/.gitkeep', 'documentx/projects/makine1/kilavuz.md', 'rax/models/A/B/00-model.md', 'rax/projects/ornek-a/00-proje.md']);
  const map = await rax.tree((await rax.head()).treeSha);
  assert.deepEqual([...map.keys()].sort(), ['models/A/B/00-model.md', 'projects/ornek-a/00-proje.md'], 'yollar klasörsüz');
  assert.equal(new TextDecoder().decode(await rax.blob(map.get('projects/ornek-a/00-proje.md').sha)), '---\nno: 1\n---\n');

  // Kopya (var olan dosya kimliği) da klasörün içine yazılır
  await yaz(rax, [{ path: 'projects/ornek-b/00-proje.md', sha: map.get('projects/ornek-a/00-proje.md').sha }]);
  assert.ok(h.files().has('rax/projects/ornek-b/00-proje.md'));

  // Öbür program yazınca rax/ değişmez: klasör ağacı tek istekte gelir (tek düzey yürüyüş ya da tam depo ağacı yok)
  await rax.tree((await rax.head()).treeSha);
  await yaz(baska, [{ path: 'projects/makine1/kilavuz.md', bytes: enc('# Kılavuz 2\n') }]);
  const once = fullTreeGets(h);
  h.log.length = 0;
  const ayni = await rax.tree((await rax.head()).treeSha);
  assert.equal(fullTreeGets(h), once);
  assert.deepEqual(h.log.map(izSha), ['GET /branches/main', 'GET /git/trees/<sha>:rax?recursive=1']);
  assert.equal(ayni.size, 3);

  // Silme klasörün içinde kalır
  await yaz(rax, [{ path: 'projects/ornek-a/00-proje.md', remove: true }, { path: 'projects/ornek-b/00-proje.md', remove: true }]);
  assert.deepEqual([...h.files().keys()].sort(), ['documentx/projects/.gitkeep', 'documentx/projects/makine1/kilavuz.md', 'rax/models/A/B/00-model.md']);
  assert.equal(new TextDecoder().decode(h.files().get('documentx/projects/makine1/kilavuz.md')), '# Kılavuz 2\n');
});

test('ortak depo boşsa ilk commit rax/projects/.gitkeep olur', async () => {
  const h = hub('docx-veri');
  const rax = remoteOf(h, 'rax');
  await rax.init();
  assert.deepEqual([...h.files().keys()], ['rax/projects/.gitkeep']);
  assert.ok(h.log.includes('PUT /contents/rax/projects/.gitkeep'));
  assert.deepEqual([...(await rax.tree((await rax.head()).treeSha)).keys()], ['projects/.gitkeep']);
});

test('klasörsüz depo (eski riskanalizix-veri düzeni): istekler ve yollar değişmez', async () => {
  const h = hub('riskanalizix-veri');
  const rax = remoteOf(h);
  assert.equal(rax.folder, '');
  await rax.init();
  assert.ok(h.log.includes('PUT /contents/projects/.gitkeep'));
  await yaz(rax, [{ path: 'projects/ornek-a/00-proje.md', bytes: enc('x\n') }]);
  assert.deepEqual([...h.files().keys()].sort(), ['projects/.gitkeep', 'projects/ornek-a/00-proje.md']);
  h.log.length = 0;
  const map = await rax.tree((await rax.head()).treeSha);
  assert.deepEqual([...map.keys()].sort(), ['projects/.gitkeep', 'projects/ornek-a/00-proje.md']);
  // Ağaç okuması tek recursive istek; tek düzey klasör yürüyüşü yok
  assert.deepEqual(h.log.filter((l) => l.includes('/git/trees/')).map((l) => l.replace(/\w{40}/, '<sha>')), ['GET /git/trees/<sha>?recursive=1']);
  await yaz(rax, [{ path: 'projects/ornek-a/00-proje.md', remove: true }]);
  assert.deepEqual([...h.files().keys()], ['projects/.gitkeep']);
});

test('eşitleme turu: dal başı tek istekte (kimlik, ağaç, tarih), klasör ağacı tek istekte', async () => {
  const h = hub('docx-veri');
  await yaz(remoteOf(h, 'rax'), [{ path: 'projects/ornek-a/00-proje.md', bytes: enc('p\n') }]);
  const rax = remoteOf(h, 'rax');
  h.log.length = 0;
  const hd = await rax.head();
  assert.ok(hd.sha && hd.treeSha && hd.at > 0);
  assert.deepEqual([...(await rax.tree(hd.treeSha)).keys()].sort(), ['projects/.gitkeep', 'projects/ornek-a/00-proje.md']);
  assert.deepEqual(h.log.map(izSha), ['GET /branches/main', 'GET /git/trees/<sha>:rax?recursive=1']);
  // Klasör henüz yoksa (öbür program yazmış) boş harita, hata değil
  const yok = remoteOf(h, 'yok');
  assert.equal((await yok.tree((await yok.head()).treeSha)).size, 0);
});

test('varsayılan dal "main" değilse depo bilgisinden bir kez öğrenilir; boş depoda dal başı yok', async () => {
  const h = hub('docx-veri', { branch: 'ana' });
  const rax = remoteOf(h, 'rax');
  assert.equal(await rax.head(), null, 'boş depo');
  assert.deepEqual(h.log, ['GET /branches/main', 'GET ', 'GET /branches/ana']);
  await rax.init();
  h.log.length = 0;
  assert.ok(await rax.head());
  assert.deepEqual(h.log, ['GET /branches/ana'], 'dal adı artık biliniyor');
  await yaz(rax, [{ path: 'projects/a/00.md', bytes: enc('x\n') }]);
  assert.ok(h.files().has('rax/projects/a/00.md'), 'yazma da doğru dala gider');
});

/* ─── Depo katmanı (store.js): ortak anahtar ve değişiklik algısı ─── */

/** store.js her zaman TheVanerr/docx-veri'ye bağlanır: sahte depo da o adla kurulur */
const ortakHub = (opts) => hub('docx-veri', Object.assign({ owner: 'TheVanerr' }, opts));

/** Tarayıcı veritabanının (IndexedDB) store.js'in kullandığı kadarı: aç, oku, yaz. Aynı nesne yeni açılışlara verilir. */
function sahteIdb() {
  const depolar = new Map();
  const db = {
    objectStoreNames: { contains: (n) => depolar.has(n) },
    createObjectStore: (n) => depolar.set(n, new Map()),
    close() {},
    transaction(ad) {
      const t = {};
      t.objectStore = () => ({
        get(k) { const q = {}; setTimeout(() => { q.result = depolar.get(ad).get(k); if (q.onsuccess) q.onsuccess(); }); return q; },
        put(v, k) { depolar.get(ad).set(k, structuredClone(v)); setTimeout(() => { if (t.oncomplete) t.oncomplete(); }); return {}; }
      });
      return t;
    }
  };
  return {
    depolar,
    open() {
      const req = {};
      setTimeout(() => { req.result = db; if (!depolar.size && req.onupgradeneeded) req.onupgradeneeded(); if (req.onsuccess) req.onsuccess(); });
      return req;
    }
  };
}

function storeOf(h, ayar, ortak, idb) {
  const mem = new Map();
  if (ayar) mem.set('ra_ayarlar', JSON.stringify(ayar));
  if (ortak) mem.set('docx_github', JSON.stringify({ token: ortak }));
  globalThis.self = globalThis;
  if (idb) globalThis.indexedDB = idb; else delete globalThis.indexedDB;
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  globalThis.fetch = h.fetchFn;
  globalThis.RaGitHub = RaGitHub;
  delete require.cache[require.resolve('../app/js/store.js')];
  require('../app/js/store.js');
  return { store: globalThis.RaStore, mem };
}

test('ortak anahtarla sormadan açılır; öbür programın commit\'i "yeni kayıt" sayılmaz', async () => {
  const h = ortakHub();
  const baska = remoteOf(h, 'documentx');
  await yaz(baska, [{ path: 'a.md', bytes: enc('a\n') }]);
  await yaz(remoteOf(h, 'rax'), [{ path: 'projects/ornek-a/00-proje.md', bytes: enc('p\n') }]);

  const { store } = storeOf(h, { repo: h.id, klasor: 'rax' }, h.token);
  assert.equal(store.settings().mode, 'github');
  assert.equal(store.settings().token, h.token);
  assert.equal(await store.auto(), true);
  assert.equal(store.empty, false);
  assert.deepEqual((await store.list('projects')).map((e) => e.name), ['ornek-a']);
  assert.equal(await store.text('projects/ornek-a/00-proje.md'), 'p\n');
  const zaman = async (ad) => (await store.list('projects/ornek-a')).find((e) => e.name === ad).mtime;
  assert.equal(await zaman('00-proje.md'), 0, 'depo dosya zamanı vermez: uydurulmaz');

  await yaz(baska, [{ path: 'a.md', bytes: enc('a2\n') }]);
  assert.equal(await store.refresh(true), false, 'öbür klasörün değişikliği algılanmaz');

  await store.write('projects/ornek-a/01-kapsam.md', 'k\n');
  assert.ok(h.files().has('rax/projects/ornek-a/01-kapsam.md'));
  const yazildi = await zaman('01-kapsam.md');
  assert.ok(yazildi > 0, 'bu cihazdan yazılanın zamanı bilinir');
  await yaz(baska, [{ path: 'a.md', bytes: enc('a3\n') }]);
  assert.equal(await store.refresh(true), false, 'kendi commit\'imizden sonra da öbür program sessiz');

  await yaz(remoteOf(h, 'rax'), [{ path: 'projects/ornek-a/02-x.md', bytes: enc('x\n') }]);
  assert.equal(await store.refresh(true), true, 'kendi klasörü değişince algılanır');
  assert.ok(await store.exists('projects/ornek-a/02-x.md'));
  assert.equal(await zaman('01-kapsam.md'), yazildi, 'değişmeyen dosyanın zamanı sonraki okumada taşınır');
  assert.equal(await zaman('02-x.md'), 0);

  await store.remove('projects/ornek-a');
  assert.deepEqual([...h.files().keys()].sort(), ['documentx/a.md', 'documentx/projects/.gitkeep']);
});

test('ortak anahtar + eski ayar (kendi anahtarı, eski/başka depo, başka mod) → docx-veri/rax, ortak anahtarla', async () => {
  const h = hub('veri');
  const ortak = { mode: 'github', repo: 'TheVanerr/docx-veri', klasor: 'rax', token: 'ortak' };
  for (const eski of [
    null,
    { mode: 'github', repo: 'TheVanerr/riskanalizix-veri', token: 'kendi' },
    { mode: 'github', repo: 'ben/veri', token: 'kendi', klasor: 'baska' },
    { mode: 'github', repo: 'TheVanerr/docx-veri', token: 'kendi' },
    { mode: 'yerel', repo: 'x/y', token: 'kendi' },
    { mode: 'fs' }
  ]) {
    const { store, mem } = storeOf(h, eski, 'ortak');
    assert.deepEqual(store.settings(), ortak, JSON.stringify(eski));
    assert.ok(!String(mem.get('ra_ayarlar') || '').includes('kendi'), 'eski kendi anahtarı tarayıcıdan silinir');
  }
});

test('klasör modu korunur; klasör modundan ortak depoya dönüş anahtar sormadan', async () => {
  const h = ortakHub();
  await yaz(remoteOf(h, 'rax'), [{ path: 'projects/ornek-a/00-proje.md', bytes: enc('p\n') }]);
  const { store, mem } = storeOf(h, { mode: 'klasor', token: 'kendi', repo: 'ben/veri' }, h.token);
  assert.deepEqual(store.settings(), { mode: 'klasor' }, 'ortak anahtar varken de klasör modu');
  assert.deepEqual(JSON.parse(mem.get('ra_ayarlar')), { mode: 'klasor' }, 'eski anahtar silinir, seçim kalır');
  // "DOCX ortak anahtarıyla depoya bağlan": giriş yok, ortak anahtar ve ortak depo
  const r = await store.connectGitHub();
  assert.equal(r.repo, 'TheVanerr/docx-veri');
  assert.equal(store.mode, 'github');
  assert.deepEqual(klasorler(await store.list('projects')), ['ornek-a']);
  assert.deepEqual(JSON.parse(mem.get('ra_ayarlar')), {}, 'klasör seçimi kalktı');
  assert.equal(store.settings().mode, 'github');
  assert.ok(!mem.get('ra_ayarlar').includes(h.token), 'ortak anahtar uygulama ayarına yazılmaz');
});

test('ortak anahtar yoksa: kendi anahtarı kullanılmaz, hata atılmaz, "Veri bağlantısı yok"', async () => {
  const h = hub('veri');
  let istek = 0;
  const { store, mem } = storeOf(Object.assign({}, h, { fetchFn: async (...a) => { istek += 1; return h.fetchFn(...a); } }), { mode: 'github', repo: 'ben/veri', token: h.token }, null);
  const s = store.settings();
  assert.deepEqual([s.mode, s.repo, s.klasor, s.token], ['github', 'TheVanerr/docx-veri', 'rax', '']);
  assert.equal(store.hasSharedKey(), false);
  const r = await store.auto();
  assert.equal(r.nokey, true);
  assert.equal(store.ready, false);
  assert.equal(istek, 0, 'GitHub\'a hiç gidilmedi (eski kendi anahtarıyla da)');
  assert.ok(!String(mem.get('ra_ayarlar')).includes(h.token));
  await assert.rejects(store.connectGitHub(), (e) => e.nokey === true && e.message === store.NO_KEY);
  assert.match(store.NO_KEY, /^Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin\.$/);
  // Klasör modu anahtarsız da seçili kalır (tarayıcıda klasör seçici yoksa "desteklenmiyor")
  const k = storeOf(h, { mode: 'klasor' }, null).store;
  assert.deepEqual(k.settings(), { mode: 'klasor' });
  assert.deepEqual(await k.auto(), { unsupported: true });
});

test('kayıtlı listeyle açılış: dal ve ağaç beklenmez, dosyalar ağsız okunur, değişiklik arkadan gelir', async () => {
  const h = ortakHub();
  await yaz(remoteOf(h, 'rax'), [{ path: 'projects/ornek-a/00-proje.md', bytes: enc('p\n') }]);
  const idb = sahteIdb();
  const ayar = { repo: h.id, klasor: 'rax' };

  // İlk açılış: liste depodan okunur, dosya indirilir; ikisi de bu tarayıcıda saklanır
  let { store } = storeOf(h, ayar, h.token, idb);
  assert.equal(await store.auto(), true);
  assert.equal(await store.text('projects/ornek-a/00-proje.md'), 'p\n');
  await bekle(400);

  // Yeni açılış: dal ve ağaç istekleri bekletilirken açılış biter, liste ve dosya kayıtlı kopyadan gelir
  let birak;
  h.tut = new Promise((r) => { birak = r; });
  h.log.length = 0;
  ({ store } = storeOf(h, ayar, h.token, idb));
  assert.equal(await store.auto(), true, 'açılış dal/ağaç yanıtını beklemedi');
  assert.deepEqual(klasorler(await store.list('projects')), ['ornek-a']);
  assert.equal(await store.text('projects/ornek-a/00-proje.md'), 'p\n');
  assert.ok(!h.log.some((l) => l.includes('/git/blobs/')), 'dosya yeniden indirilmedi');
  birak();
  h.tut = null;
  assert.equal(await store.settled(), false, 'depoda değişiklik yok');
  assert.equal(await store.refresh(), false);

  // Başka yerden (Claude, öbür bilgisayar) gelen değişiklik: açılış eski listeyle, yenilik arkadan bildirilir
  await yaz(remoteOf(h, 'rax'), [{ path: 'projects/ornek-b/00-proje.md', bytes: enc('q\n') }]);
  ({ store } = storeOf(h, ayar, h.token, idb));
  assert.equal(await store.auto(), true);
  assert.deepEqual(klasorler(await store.list('projects')), ['ornek-a'], 'önce kayıtlı liste');
  assert.equal(await store.settled(), true, 'arka plan denetimi değişikliği buldu');
  assert.equal(await store.refresh(), true, 'ana ekran / açık rapor yenilensin');
  assert.equal(await store.refresh(), false, 'yalnız bir kez bildirilir');
  assert.deepEqual(klasorler(await store.list('projects')), ['ornek-a', 'ornek-b']);

  // Bu uygulamanın yazdığı dosya da sonraki açılışta kayıtlı listede
  await store.write('projects/ornek-a/01-kapsam.md', 'k\n');
  await bekle(400);
  ({ store } = storeOf(h, ayar, h.token, idb));
  h.tut = new Promise((r) => { birak = r; });
  assert.equal(await store.auto(), true);
  assert.equal(await store.text('projects/ornek-a/01-kapsam.md'), 'k\n');
  birak();
  h.tut = null;
});

test('kayıtlı listeyle açılışta da depo denetimi yapılır: anahtar geçersizse bağlanılmaz', async () => {
  const h = ortakHub();
  await yaz(remoteOf(h, 'rax'), [{ path: 'projects/ornek-a/00-proje.md', bytes: enc('p\n') }]);
  const idb = sahteIdb();
  let { store } = storeOf(h, { repo: h.id, klasor: 'rax' }, h.token, idb);
  assert.equal(await store.auto(), true);
  await bekle(400);
  ({ store } = storeOf(h, { repo: h.id, klasor: 'rax' }, 'yanlis-anahtar', idb));
  const r = await store.auto();
  assert.ok(r.github, 'bağlantı ekranı açılır');
  assert.equal(r.github.auth, true);
  assert.equal(r.github.message, "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı", "anahtar sorulmaz, DOCX'e yönlendirilir");
});

/* ─── Klasör adı: firma kodu (RaUtil; asıl tanım DOCX kabuk/makine-cekirdek.js > firmaKodu) ─── */

test('firma kodu: büyük harf, Türkçe harf İngilizceye, yalnız harf ve rakam, en çok 6 karakter', () => {
  const U = require('../app/js/util.js');
  assert.equal(U.firmaKodu('ORNEKFIRMA GmbH'), 'ORNEKF');
  assert.equal(U.firmaKodu('ORNEKF.GMBH'), 'ORNEKF');
  assert.equal(U.firmaKodu('Örnekçi'), 'ORNEKC');
  assert.equal(U.firmaKodu('çiğdem'), 'CIGDEM');
  assert.equal(U.firmaKodu('Öz Şahin'), 'OZSAHI');
  assert.equal(U.firmaKodu('ırmak'), 'IRMAK');
  assert.equal(U.firmaKodu('Âlîûs'), 'ALIUS');
  assert.equal(U.firmaKodu(''), '');
});

test('yeni klasör adı: <iş no>-<FİRMA KODU>-<MODEL>; makine raporu <iş no>-<FİRMA KODU>; PDF adında da kod', () => {
  const U = require('../app/js/util.js');
  assert.equal(U.klasorAdi('1234567', 'Örnek Firma GmbH', 'kbn 1b 1500'), '1234567-ORNEKF-KBN 1B 1500');
  assert.equal(U.klasorAdi('1234567', '', 'KBN 1B'), '1234567-KBN 1B', 'firma yoksa atlanır');
  assert.equal(U.klasorAdi('1234567', 'Örnek Firma GmbH'), '1234567-ORNEKF', 'makine raporu klasörü');
  assert.equal(U.klasorAdi(' 1234567 ', 'a/b', 'X:Y'), '1234567-AB-XY');
  // Eski adlı klasör olduğu gibi PDF adı olur; adında seri yoksa alanlardan, müşteri firma koduna iner
  assert.equal(U.pdfName(U.pdfBase('1234567-ORNEKFIRMA-MAKINE 1', ['1234567', 'Örnek Firma', 'MAKINE 1']), 'risk'), '1234567-ORNEKFIRMA-MAKINE 1 RISK ASSESSMENT REPORT.pdf');
  assert.equal(U.pdfName(U.pdfBase('makine1', ['1234567', 'Örnek Firma GmbH', 'MAKINE 1']), 'risk'), '1234567-ORNEKF-MAKINE 1 RISK ASSESSMENT REPORT.pdf');
  assert.equal(U.pdfName(U.pdfBase('MAKINE 1', ['MAKINE-1', 'STANDART PAKET', 'MAKINE 1']), 'risk'), 'MAKINE 1 RISK ASSESSMENT REPORT.pdf', 'standart paket');
  assert.equal(U.pdfName(U.pdfBase('1234567-ORNEKF-MAKINE 1-01', [], true), 'lvd'), '1234567-ORNEKF-MAKINE 1 LVD TEST REPORT.pdf');
});
