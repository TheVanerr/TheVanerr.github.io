/* Web kipi anahtar seçimi: LayoutX yalnız DOCX'in ortak anahtarını (localStorage 'docx_github') kullanır,
   yalnız docx-veri/layoutx'e bağlanır; eski kayıtlı bağlantı (kendi anahtarı, eski depo, yerel kip) yok sayılır.
   Çalıştırma (apps/layoutx'te): node --test test/web-anahtar.test.js
   app/web.js tarayıcı dosyasıdır: burada sahte localStorage, IndexedDB ve fetch ile bir vm bağlamında çalıştırılır.
   Anahtarlar sahtedir; gerçek GitHub'a istek gitmez. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'web.js'), 'utf8');
const KAYNAK = fs.readFileSync(path.join(__dirname, '..', 'belge', 'kaynak.js'), 'utf8');
const KEY_ERROR = "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı";

/** En küçük IndexedDB taklidi: web.js'in kullandığı get / getAll / put / delete ve işlem tamamlanması */
function fakeIndexedDB(seed) {
  const stores = { files: new Map(), meta: new Map(Object.entries(seed || {})) };
  const db = {
    transaction(name) {
      const x = { oncomplete: null, onerror: null };
      let open = 0;
      const request = (fn) => {
        const r = { onsuccess: null, onerror: null, result: undefined };
        open += 1;
        setTimeout(() => {
          r.result = fn();
          if (r.onsuccess) r.onsuccess();
          open -= 1;
          if (!open) setTimeout(() => x.oncomplete && x.oncomplete());
        });
        return r;
      };
      const m = stores[name];
      x.objectStore = () => ({
        get: (k) => request(() => (m.has(k) ? structuredClone(m.get(k)) : undefined)),
        getAll: () => request(() => [...m.values()].map((v) => structuredClone(v))),
        put: (v, k) => request(() => { m.set(k === undefined ? v.path : k, structuredClone(v)); }),
        delete: (k) => request(() => { m.delete(k); })
      });
      return x;
    }
  };
  return {
    stores,
    open() {
      const r = { result: db, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(() => r.onsuccess && r.onsuccess());
      return r;
    }
  };
}

/** web.js'i yeni bir bağlamda yükler. shared: ortak anahtar kaydı (yoksa yok), meta: IndexedDB'deki eski 'db' kaydı */
function load({ shared, meta, respond } = {}) {
  const ls = new Map();
  if (shared !== undefined) ls.set('docx_github', typeof shared === 'string' ? shared : JSON.stringify(shared));
  const calls = [];
  const idb = fakeIndexedDB(meta ? { db: meta } : {});
  const ctx = vm.createContext({
    document: { querySelector: () => null },
    location: { protocol: 'http:', hostname: '127.0.0.1', search: '', href: 'http://127.0.0.1/' },   // web kipi kendiliğinden başlamaz
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) },
    indexedDB: idb,
    fetch: async (url, opt) => {
      calls.push({ url, auth: (opt.headers || {}).Authorization || '' });
      return (respond || (() => reply({ status: 401, body: { message: 'Bad credentials' } })))(url, opt);
    },
    TextEncoder, TextDecoder, URL, Blob, atob, btoa, crypto: globalThis.crypto, structuredClone,
    setTimeout, clearTimeout, setInterval, clearInterval, console
  });
  vm.runInContext(KAYNAK, ctx, { filename: 'kaynak.js' });   // LayoutKaynak (firmaKodu); sayfada da web.js'ten önce yüklenir
  vm.runInContext(SRC, ctx, { filename: 'web.js' });
  const W = vm.runInContext('LayoutWeb', ctx);
  return { W, ls, calls, idb };
}

/** fetch yanıtı */
const reply = ({ status = 200, body = {}, headers = {} }) => new Response(JSON.stringify(body), { status, headers });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('ortak anahtar: docx_github.token okunur, yoksa ya da bozuksa boş', () => {
  assert.equal(load().W._ic.sharedToken(), '');
  assert.equal(load({ shared: { token: '  ortak-test  ', kullanici: 'x' } }).W._ic.sharedToken(), 'ortak-test');
  assert.equal(load({ shared: { kullanici: 'x' } }).W._ic.sharedToken(), '');
  assert.equal(load({ shared: '{bozuk' }).W._ic.sharedToken(), '');
});

test('kayıtlı durum: kendi anahtarı, yerel kip ve eski depo atılır; ortak depo/klasör sabit', () => {
  const { dbState } = load().W._ic;
  const plain = (o) => JSON.parse(JSON.stringify(o));
  assert.deepEqual(plain(dbState(null)), { repo: 'TheVanerr/docx-veri', klasor: 'layoutx' });
  // eski depo (layoutx-veri): eşitleme geçmişi ve anahtar gider
  assert.deepEqual(plain(dbState({ repo: 'TheVanerr/layoutx-veri', token: 'kendi-test', private: true, base: { a: '1' }, head: { sha: 'h' } })),
    { repo: 'TheVanerr/docx-veri', klasor: 'layoutx' });
  // bağlantısı kaldırılmış (yerel) eski kayıt: yine ortak depoya
  assert.deepEqual(plain(dbState({ repo: 'TheVanerr/docx-veri', yerel: true })), { repo: 'TheVanerr/docx-veri', klasor: 'layoutx' });
  // doğru yer: eşitleme geçmişi kalır, yalnız kendi anahtarı ve yerel bayrağı silinir
  const same = plain(dbState({ repo: 'TheVanerr/docx-veri', klasor: 'layoutx', token: 'kendi-test', yerel: true, private: true, base: { a: '1' }, last: 5 }));
  assert.deepEqual(same, { repo: 'TheVanerr/docx-veri', klasor: 'layoutx', private: true, base: { a: '1' }, last: 5 });
});

test('GitHub 401 / 403 / 404: ortak anahtar uyarısı; hız sınırı (403) anahtar hatası sayılmaz', async () => {
  for (const status of [401, 403, 404]) {
    const { W } = load({ respond: () => reply({ status, body: { message: 'x' } }) });
    const R = W._ic.remote('TheVanerr/docx-veri', 'ortak-test', 'layoutx');
    await assert.rejects(R.info(), (e) => e.message === KEY_ERROR && e.auth === true);
  }
  const { W } = load({ respond: () => reply({ status: 403, body: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0' } }) });
  await assert.rejects(W._ic.remote('TheVanerr/docx-veri', 'ortak-test').info(), (e) => !e.auth && e.retryAfter > 0);
});

test('ortak anahtar yok: eski kendi anahtarı kullanılmaz, istek gitmez, eski kayıt temizlenir', async () => {
  const { W, calls, idb } = load({ meta: { repo: 'TheVanerr/layoutx-veri', token: 'kendi-test', private: true, base: { x: '1' } } });
  const st = await W.Sync.sync();
  assert.equal(st.connected, false);
  assert.equal(st.repo, 'TheVanerr/docx-veri');
  assert.equal(st.klasor, 'layoutx');
  assert.equal(calls.length, 0);
  const saved = idb.stores.meta.get('db');
  assert.equal(saved.token, undefined, 'kendi anahtarı tarayıcıda kalmamalı');
  assert.equal(saved.repo, 'TheVanerr/docx-veri');
});

test('ortak anahtar var: yerel kip ve kendi anahtarı yok sayılır, docx-veri ortak anahtarla denenir; geçersizse uyarı', async () => {
  const { W, calls } = load({ shared: { token: 'ortak-test' }, meta: { repo: 'TheVanerr/docx-veri', yerel: true, token: 'kendi-test' } });
  const st = await W.Sync.sync();
  assert.equal(st.connected, true);
  assert.ok(calls.length > 0);
  calls.forEach((c) => {
    assert.match(c.url, /^https:\/\/api\.github\.com\/repos\/TheVanerr\/docx-veri(\/|$)/);
    assert.equal(c.auth, 'Bearer ortak-test');
  });
  assert.equal(st.error, KEY_ERROR);
  assert.equal(st.auth, true);
  assert.equal(st.yerel, undefined);
});

test('DOCX\'te anahtar girilince (storage olayı) hata silinir ve hemen yeni anahtarla eşitlenir', async () => {
  const { W, ls, calls } = load({ meta: { repo: 'TheVanerr/docx-veri', klasor: 'layoutx', error: 'eski hata', authError: true, retryAt: Date.now() / 1000 + 300 } });
  assert.equal((await W.Sync.status()).connected, false);
  ls.set('docx_github', JSON.stringify({ token: 'yeni-test' }));
  const st = await W.Sync.keyChanged();
  assert.equal(st.connected, true);
  assert.equal(st.busy, true);
  assert.equal(st.error, '');
  for (let i = 0; i < 50 && !calls.length; i += 1) await wait(10);
  assert.ok(calls.length > 0, 'eşitleme başlamalı');
  assert.equal(calls[0].auth, 'Bearer yeni-test');
  while (W.Sync.isBusy()) await wait(10);
});

test('web /api: kendi anahtarıyla bağlanma ve bağlantıyı kaldırma uçları yok', async () => {
  const { W } = load();
  await assert.rejects(W.handle('POST', 'http://127.0.0.1/api/db/connect', { repo: 'a/b', token: 'kendi-test' }), /yok/);
  await assert.rejects(W.handle('POST', 'http://127.0.0.1/api/db/disconnect', {}), /yok/);
});

test('yeni proje (web): klasör adında müşterinin firma kodu, veri dosyası klasör adından, müşteri yazıldığı gibi', async () => {
  const { W, idb } = load({ respond: (url) => (String(url).includes('sablon-layout-veri.json') ? reply({ body: { makine: {} } }) : reply({ status: 401 })) });
  const r = await W._ic.create({ makine: { seri_no: '1234567', musteri: 'Örnek Firma GmbH', model: 'MAKINE 1' } });
  assert.equal(r.name, '1234567-ORNEKF-MAKINE 1');
  const rec = idb.stores.files.get('projects/1234567-ORNEKF-MAKINE 1/1234567-ornekf-makine-1-layout-veri.json');
  assert.ok(rec, 'veri dosyası: <klasör adı slug, küçük harf>-layout-veri.json');
  const mk = JSON.parse(new TextDecoder().decode(rec.bytes)).makine;
  assert.equal(mk.musteri, 'Örnek Firma GmbH');
  assert.equal(mk.proje, '1234567-ORNEKF-MAKINE 1');
  assert.equal(mk.dosya_adi, '1234567-ORNEKF-MAKINE-1-Layout');
  await assert.rejects(W._ic.create({ makine: { seri_no: '1234568', musteri: '&&', model: 'M' } }), /firma kodu/);
});

test('listede son değişiklik: depodan inen dosyanın indirme anı yazılmaz; depodaki kayıt, gönderim ya da bekleyen değişiklik', async () => {
  const gun = (g) => Date.UTC(2026, 0, g);
  const yol = (ad) => `projects/${ad}/veri-layout-veri.json`;
  const adlar = ['1234561-ORNEKF-MAKINE 1', '1234562-ORNEKF-MAKINE 1', '1234563-ORNEKF-MAKINE 1', '1234564-ORNEKF-MAKINE 1'];
  const { W, ls, idb } = load({ meta: { repo: 'TheVanerr/docx-veri', klasor: 'layoutx', sent: { [adlar[2]]: gun(12) },
    base: Object.fromEntries(adlar.map((ad) => [yol(ad), `sha-${ad}`])) } });
  const bytes = new TextEncoder().encode('{"makine":{}}').buffer;
  // Hepsi az önce indirilmiş; ikincisi sonra bu tarayıcıda değiştirilmiş (depodaki kimlikten farklı, gönderilmedi)
  adlar.forEach((ad, i) => idb.stores.files.set(yol(ad), { path: yol(ad), bytes, size: 13, sha: i === 1 ? 'yeni' : `sha-${ad}`, mtime: i === 1 ? gun(15) : gun(20) }));
  ls.set('docx_zamanlar', JSON.stringify({ [`layoutx|layout|${adlar[0]}`]: ['imza', gun(10), ''], [`layoutx|layout|${adlar[2]}`]: ['imza', gun(5), ''] }));
  const list = await W.handle('GET', 'http://127.0.0.1/api/projects');
  assert.deepEqual(JSON.parse(JSON.stringify(list.map((p) => [p.name, p.updated * 1000]))),
    [[adlar[1], gun(15)], [adlar[2], gun(12)], [adlar[0], gun(10)], [adlar[3], 0]]);
  ls.set('docx_zamanlar', '{bozuk');
  assert.equal((await W.handle('GET', 'http://127.0.0.1/api/projects')).find((p) => p.name === adlar[0]).updated, 0);
});

test('firma kodu (belge/kaynak.js): büyük harf, Türkçe harfsiz, yalnız harf-rakam, en çok 6; PDF adında da kod', () => {
  const K = require('../belge/kaynak.js');
  assert.equal(K.firmaKodu('ORNEKFIRMA GmbH'), 'ORNEKF');
  assert.equal(K.firmaKodu('ORNEKF.GMBH'), 'ORNEKF');
  assert.equal(K.firmaKodu('Örnekçi'), 'ORNEKC');
  assert.equal(K.firmaKodu('Öz Şahin'), 'OZSAHI');
  assert.equal(K.firmaKodu('ırmak'), 'IRMAK');
  assert.equal(K.fileName({ makine: { proje: '1234567-ORNEKF-MAKINE 1' } }), '1234567-ORNEKF-MAKINE 1 INSTALLATION LAYOUT');
  // Adında seri olmayan eski proje: seri, müşterinin firma kodu, model
  assert.equal(K.fileName({ makine: { proje: 'makine1', seri_no: '1234567', musteri: { tr: 'Örnek Firma GmbH' }, model: 'MAKINE 1' } }), '1234567-ORNEKF-MAKINE 1 INSTALLATION LAYOUT');
});
