/* Açılış ve bağlantı: program yalnız DOCX'in ortak anahtarını (localStorage 'docx_github') kullanır, kendi anahtarını sormaz.
   Ortak anahtar varsa eski kayıtlı ayar (yerel mod, kendi anahtarı, bomx-veri) ne olursa olsun docx-veri/bomx deposuna bağlanır;
   yoksa kurulum ekranı olmadan bu tarayıcının veritabanında açılır, kayıtlar anahtar girilince gönderilir.
   Tarayıcı bölümü sahte pencereyle (vm) çalıştırılır; anahtarlar sahtedir. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const BomxBoot = require('../ortak/bomx-boot.js');
const BomxDb = require('../ortak/bomx-db.js');
const BomxGitHub = require('../ortak/bomx-github.js');
const M = require('../codes/model.js');
const { createFakeGitHub } = require('./fake-github.js');

const SAHTE = 'sahte-test-anahtari';
const ESKI_AYAR = JSON.stringify({ mode: 'yerel', lastRepo: 'TheVanerr/bomx-veri', repo: 'TheVanerr/bomx-veri', token: 'eski-kendi-anahtari' });
const ortak = (extra) => JSON.stringify(Object.assign({ token: SAHTE, kullanici: 'deneme', bitis: 1900000000000, kayit: 1800000000000 }, extra));
const text = (s) => new TextEncoder().encode(s);
const str = (b) => new TextDecoder().decode(b);
/** vm penceresindeki nesne bu dünyanın nesnesiyle karşılaştırılabilsin */
const plain = (x) => JSON.parse(JSON.stringify(x));
const CODE = fs.readFileSync(path.join(__dirname, '../ortak/bomx-boot.js'), 'utf8');

/** bomx-boot.js tarayıcıdaki gibi çalışır: localStorage, pencere olayları ve GitHub isteği sahte */
function browser(store, options) {
  const o = options || {};
  const items = new Map(Object.entries(store));
  const handlers = {};
  const remotes = [];
  const win = {
    addEventListener: (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); }
  };
  const ctx = {
    window: win,
    localStorage: {
      getItem: (k) => (items.has(k) ? items.get(k) : null),
      setItem: (k, v) => items.set(k, String(v)),
      removeItem: (k) => items.delete(k)
    },
    location: { href: 'https://thevanerr.github.io/docx/apps/bomx/index.html' },
    document: { visibilityState: 'visible', addEventListener: () => {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    URL,
    BomxModel: M,
    BomxDb: Object.assign({}, BomxDb, { indexedDbLocal: () => o.local || BomxDb.memoryLocal() }),
    BomxGitHub: Object.assign({}, BomxGitHub, {
      createRemote: (opts) => {
        remotes.push(opts);
        return BomxGitHub.createRemote(Object.assign({}, opts, { fetchFn: o.fetchFn }));
      }
    })
  };
  vm.runInNewContext(CODE, ctx);
  return { boot: win.BomxBoot, items, remotes, fire: (type, e) => (handlers[type] || []).forEach((fn) => fn(e)) };
}

test('ortak anahtar varsa her zaman docx-veri/bomx deposu ve ortak anahtar kullanılır', () => {
  const s = BomxBoot.resolveSettings(ortak());
  assert.deepEqual(s, { mode: 'github', repo: 'TheVanerr/docx-veri', klasor: 'bomx', token: SAHTE, kullanici: 'deneme', tokenExpires: 1900000000000 });
  assert.deepEqual(BomxBoot.resolveSettings(null), { mode: 'yerel' });
  assert.deepEqual(BomxBoot.resolveSettings('bozuk{'), { mode: 'yerel' });
  assert.deepEqual(BomxBoot.resolveSettings(JSON.stringify({ token: '  ' })), { mode: 'yerel' });
  assert.equal(BomxBoot.resolveSettings(ortak({ bitis: null })).tokenExpires, null);
});

test('ortak anahtar + eski yerel mod ayarı → GitHub modu, docx-veri/bomx, ortak anahtar; eski ayar silinir', async () => {
  const hub = createFakeGitHub({ owner: 'TheVanerr', name: 'docx-veri', token: SAHTE });
  const b = browser({ docx_github: ortak(), bomx_ayarlar: ESKI_AYAR }, { fetchFn: hub.fetchFn });
  const s = b.boot.settings();
  assert.equal(s.mode, 'github');
  assert.equal(s.repo, 'TheVanerr/docx-veri');
  assert.equal(s.klasor, 'bomx');
  assert.equal(s.token, SAHTE);
  assert.equal(b.items.has('bomx_ayarlar'), false, 'eski kendi anahtarı tarayıcıda kalmaz');
  const db = await b.boot.ready();
  assert.deepEqual(plain(b.remotes), [{ repo: 'TheVanerr/docx-veri', token: SAHTE, klasor: 'bomx' }]);
  assert.equal(db.status().mode, 'cloud');
  assert.equal(db.status().state, 'ok', db.status().error);
});

test('ortak anahtar yoksa kurulum ekranı ve hata yok: yerel veritabanında açılır, kayıtlar gönderilecek diye bekler', async () => {
  const local = BomxDb.memoryLocal();
  const b = browser({ bomx_ayarlar: JSON.stringify({ mode: 'github', repo: 'TheVanerr/bomx-veri', token: 'eski-kendi-anahtari' }) }, { local });
  assert.deepEqual(plain(b.boot.settings()), { mode: 'yerel' }, 'eski kendi anahtarı kullanılmaz');
  const db = await b.boot.ready();
  assert.deepEqual(plain(b.remotes), [], 'depoya bağlanılmaz');
  assert.equal(db.status().mode, 'local');
  await db.write('BOM/ayarlar.json', text('{"kategoriler":[]}'));
  assert.equal((await local.get('BOM/ayarlar.json')).dirty, true);
  assert.match(b.boot.MESAJ.anahtarYok, /^Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda\.$/);

  // DOCX ana ekranında anahtar girilince (başka sekme / kabuk) program haber alır
  let changed = 0;
  b.boot.onSharedKeyChange(() => { changed += 1; });
  b.fire('storage', { key: 'bomx_sekme' });
  assert.equal(changed, 0, 'başka anahtarın değişmesi bağlantıyı yenilemez');
  b.items.set('docx_github', ortak());
  b.fire('storage', { key: 'docx_github' });
  assert.equal(changed, 1);

  // Yeniden açılınca aynı veritabanı depoya bağlanır, yerel kayıt docx-veri/bomx/ altına gider
  const hub = createFakeGitHub({ owner: 'TheVanerr', name: 'docx-veri', token: SAHTE });
  const again = browser({ docx_github: ortak() }, { local, fetchFn: hub.fetchFn });
  const connected = await again.boot.ready();
  assert.equal(connected.status().state, 'ok', connected.status().error);
  assert.equal(connected.status().pending, 0);
  assert.equal(str(hub.files().get('bomx/BOM/ayarlar.json')), '{"kategoriler":[]}');
});

test('ortak anahtar geçersizse (401/403/404) durum DOCX ana ekranını gösterir, anahtar sorulmaz', async () => {
  for (const status of [401, 403, 404]) {
    const fetchFn = async () => ({ status, ok: false, headers: { get: () => null }, text: async () => '{"message":"x"}', json: async () => ({ message: 'x' }) });
    const b = browser({ docx_github: ortak() }, { fetchFn });
    const db = await b.boot.ready();
    const st = db.status();
    assert.equal(st.state, 'error', String(status));
    assert.equal(st.auth, true, String(status));
    assert.match(st.error, /DOCX'teki ortak anahtar/, String(status));
    assert.match(st.error, /DOCX ana ekranı → Veri bağlantısı$/, String(status));
  }
  assert.equal(BomxBoot.MESAJ.anahtarGecersiz, "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı");
});

test('DOCX ana ekranı bağlantısı sitede ve yerel test sunucusunda kabuğun index.html dosyasına çıkar', () => {
  assert.equal(new URL(BomxBoot.DOCX_HOME, 'https://thevanerr.github.io/docx/apps/bomx/index.html').href, 'https://thevanerr.github.io/docx/index.html#ana');
  assert.equal(new URL(BomxBoot.DOCX_HOME, 'http://localhost:8080/apps/bomx/').href, 'http://localhost:8080/index.html#ana');
  // Monorepo içindeyse kabuk gerçekten orada ve Veri bağlantısı bölümü var
  const shell = path.join(__dirname, '../../../index.html');
  if (fs.existsSync(path.join(__dirname, '../../../kabuk'))) assert.match(fs.readFileSync(shell, 'utf8'), /Veri bağlantısı/);
});
