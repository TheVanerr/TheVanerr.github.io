/* Ortak kodun testi: uygulamalardaki kopyalar kaynağıyla aynı mı, üretici doğru yazıyor mu, ortak depo kodu
   (istek, GitHub katmanı, yerel veritabanı) söz verdiği gibi davranıyor mu.
   Çalıştırma: node araclar/ortak-test.mjs */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { blokOku, blokYaz, hedefler, js } from './ortak-yaz.mjs';

const require = createRequire(import.meta.url);
const GitHub = require('../ortak-kod/depo/github.js');
const Db = require('../ortak-kod/depo/db.js');
const { createFakeGitHub } = require('../ortak-kod/depo/sahte-github.js');

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

/* ─── Üretici ───────────────────────────────────────────── */

test('uygulamalardaki kopyalar kaynağıyla aynı (elle değiştirilmemiş, üretilmemiş değil)', async () => {
  const liste = await hedefler();
  assert.ok(liste.length > 0);
  const farkli = liste.filter((h) => h.eski !== h.yeni).map((h) => `${h.hedef} ← ortak-kod/${h.konu}/`);
  assert.deepEqual(farkli, [], 'değişikliği ortak-kod/ içinde yapıp "node araclar/ortak-yaz.mjs" çalıştırın');
});

test('tamamı üretilen dosyanın ilk satırı üretildiğini ve kaynağını söyler; tarafsız ad kopyada kalmaz', async () => {
  for (const h of (await hedefler()).filter((x) => !x.bloklu && x.hedef.endsWith('.js'))) {
    assert.match(h.yeni.split('\n')[0], new RegExp(`^/\\* ÜRETİLİR, elle değiştirmeyin: kaynak ortak-kod/${h.konu}/`), h.hedef);
    assert.doesNotMatch(h.yeni, /\bOrtak(PdfDom|Pdf|GitHub|Db)\b/, h.hedef);
  }
});

test("DocumentX'in gömülü yazı tipi dosyası R&AX'te üretilenin aynısı (üreticisi apps/rax/app/araclar/fontlari-gom.mjs)", () => {
  const oku = (yol) => fs.readFileSync(new URL(`../${yol}`, import.meta.url), 'latin1').replace(/\r\n/g, '\n');
  assert.ok(oku('apps/rax/app/assets/fonts/fonts.js') === oku('apps/documentx/codes/web/pdf/fonts.js'), "R&AX'teki fonts.js'i apps/documentx/codes/web/pdf/ altına kopyalayın");
});

test('blok: yalnız işaretlerin arası değişir; işaret eksik, yinelenmiş ya da ters sıradaysa hata', () => {
  const eski = 'a\n  /* X ▼ not */\n  eski\n  satırlar\n  /* X ▲ */\nb\n';
  assert.equal(blokOku(eski, 'X'), '  eski\n  satırlar');
  assert.equal(blokYaz(eski, 'X', '  yeni\n'), 'a\n  /* X ▼ not */\n  yeni\n  /* X ▲ */\nb\n');
  assert.equal(blokYaz('/* X ▼ */\n/* X ▲ */', 'X', 'iç'), '/* X ▼ */\niç\n/* X ▲ */', 'boş blok da dolar');
  assert.equal(blokYaz(blokYaz(eski, 'X', 'yeni'), 'X', 'yeni'), blokYaz(eski, 'X', 'yeni'), 'ikinci yazım aynı sonuç');
  for (const bozuk of ['a\nb', '/* X ▼ */\na', 'a\n/* X ▲ */', '/* X ▲ */\n/* X ▼ */', `${eski}${eski}`]) assert.throws(() => blokYaz(bozuk, 'X', 'y', 'dosya.js'), /dosya\.js.*işaretleri/);
});

test('ayar değeri JavaScript olarak yazılır ve aynen geri okunur', () => {
  const deger = { ad: "DOCX'teki", yol: 'a\\b', metin: 'iki\nsatır', dizi: [1, 'x', [true, null]], bos: {}, 'segoe ui': 0.86, yok: null };
  assert.deepEqual(new Function(`return ${js(deger)}`)(), deger);
  assert.equal(js({ uretici: 'P&IDX', kagit: [[210, 297]] }), "{ uretici: 'P&IDX', kagit: [[210, 297]] }");
});

/* ─── İstek: süre sınırı ────────────────────────────────── */

const uzak = (fetchFn, ek) => GitHub.createRemote(Object.assign({ repo: 'ben/veri', token: 'x', fetchFn }, ek));
const zamaninda = async (is, ustSinir) => {
  const once = Date.now();
  await is();
  assert.ok(Date.now() - once < ustSinir, `${Date.now() - once} ms sürdü`);
};

test('süre sınırı: yanıt vermeyen ve ortasında susan bağlantı bırakılır, istek iptal edilir', async () => {
  let sinyal = null;
  const hic = (url, init) => { sinyal = init.signal; return new Promise(() => {}); };
  await zamaninda(() => assert.rejects(uzak(hic, { timeoutMs: 40 }).info(), (e) => e.offline === true && /zamanında yanıt vermedi/.test(e.message)), 1500);
  assert.equal(sinyal.aborted, true);
  const susan = async () => new Response(new ReadableStream({ start(c) { c.enqueue(enc('{"private":')); } }));
  await zamaninda(() => assert.rejects(uzak(susan, { timeoutMs: 40 }).info(), (e) => e.offline === true && /zamanında yanıt vermedi/.test(e.message)), 1500);
});

test('süre sınırı sessizliğedir: sınırdan uzun süren ama akan indirme biter', async () => {
  const parcalar = ['{"private":', 'true,', '"default_branch":', '"ana",', '"full_name":', '"ben/veri"', '}'];
  const yavas = async () => new Response(new ReadableStream({
    async pull(c) {
      await bekle(30);
      if (parcalar.length) c.enqueue(enc(parcalar.shift()));
      else c.close();
    }
  }));
  const once = Date.now();
  const bilgi = await uzak(yavas, { timeoutMs: 120 }).info();
  assert.ok(Date.now() - once > 120, 'toplam süre sınırdan uzun');
  assert.deepEqual([bilgi.private, bilgi.branch, bilgi.name], [true, 'ana', 'ben/veri']);
});

test('gönderirken süre gövdenin boyuyla uzar', async () => {
  const gec = async (url, init) => {
    await bekle(init.body ? 150 : 0);
    return new Response('{"sha":"s"}', { status: 201 });
  };
  const uz = uzak(gec, { timeoutMs: 40 });
  const buyuk = { path: 'a.bin', bytes: new Uint8Array(8000).fill(255) }; // base64 gövde ≈ 10,7 KB: en az 0,5 sn beklenir
  await assert.rejects(uz.commit({ sha: 'c', treeSha: 't' }, [{ path: 'k.txt', bytes: enc('küçük') }], 'm'), /zamanında yanıt vermedi/);
  const gonderilen = [];
  const uz2 = uzak(async (url, init) => { gonderilen.push(url.split('/').slice(-2).join('/')); return gec(url, init); }, { timeoutMs: 40 });
  await assert.rejects(uz2.commit({ sha: 'c', treeSha: 't' }, [buyuk], 'm'), /zamanında yanıt vermedi/);
  assert.deepEqual(gonderilen, ['git/blobs', 'git/trees'], 'büyük dosya gitti, küçük ağaç isteği süresinde bitmedi');
});

/* ─── GitHub katmanı ────────────────────────────────────── */

/** Depoya bağlı ucu, istek günlüğü ve araya girme (once(yöntem, yol): dönerse o yanıt) */
function baglan(hub, ek) {
  const gunluk = [];
  const b = { gunluk, once: null };
  b.uzak = GitHub.createRemote(Object.assign({
    repo: hub.id,
    token: hub.token,
    fetchFn: async (url, init) => {
      const yol = url.replace(`https://api.github.com/repos/${hub.id}`, '');
      gunluk.push(`${init.method} ${yol}`);
      const y = b.once && (await b.once(init.method, yol));
      return y || hub.fetchFn(url, init);
    }
  }, ek));
  return b;
}
const ilkCommit = async (uz, dosyalar) => {
  let bas = await uz.head();
  if (!bas) { await uz.init(); bas = await uz.head(); }
  return uz.commit(bas, Object.entries(dosyalar).map(([path, metin]) => ({ path, bytes: typeof metin === 'string' ? enc(metin) : metin })), 'deneme');
};

test('ağaç: yol → kimlik, boyutlar .sizes içinde; dosya ham bayt iner, base64 yanıt da anlaşılır, bozuk içerik kullanılmaz', async () => {
  const hub = createFakeGitHub();
  const { uzak: uz, gunluk } = baglan(hub, { klasor: 'program' });
  const ikili = new Uint8Array(3000).map((_, i) => i % 251);
  await ilkCommit(uz, { 'a.json': '{"ş":1}', 'alt/b.bin': ikili, 'bos.txt': '' });
  const agac = await uz.tree((await uz.head()).treeSha);
  assert.deepEqual([...agac.keys()].sort(), ['README.md', 'a.json', 'alt/b.bin', 'bos.txt']);
  assert.deepEqual([agac.sizes.get('alt/b.bin'), agac.sizes.get('bos.txt'), agac.sizes.get('a.json')], [3000, 0, 8]);
  assert.deepEqual(await uz.blob(agac.get('alt/b.bin')), ikili);
  assert.equal((await uz.blob(agac.get('bos.txt'))).length, 0);
  gunluk.length = 0;
  // Ham bayt vermeyen sunucu: base64 JSON
  const eski = baglan(hub, { klasor: 'program' });
  eski.once = async (m, yol) => (/\/git\/blobs\//.test(yol) ? new Response(JSON.stringify(hub.handle(m, `/repos/${hub.id}${yol}`, null, { Authorization: `Bearer ${hub.token}` }).json), { headers: { 'content-type': 'application/json; charset=utf-8' } }) : null);
  assert.deepEqual(await eski.uzak.blob(agac.get('alt/b.bin')), ikili);
  // Yarım inen dosya
  eski.once = async (m, yol) => (/\/git\/blobs\//.test(yol) ? new Response(ikili.slice(0, 1500), { headers: { 'content-type': 'application/octet-stream' } }) : null);
  await assert.rejects(eski.uzak.blob(agac.get('alt/b.bin')), (e) => e.offline === true && /bozuk/.test(e.message));
});

test('anahtarın erişimi kalkınca depo ya da klasör "boş" sanılmaz, hata verilir; klasör gerçekten yoksa boş liste', async () => {
  const hub = createFakeGitHub();
  const bagli = baglan(hub, { klasor: 'program' });
  await ilkCommit(bagli.uzak, { 'a.json': '{}' });
  const bas = await bagli.uzak.head();
  assert.equal((await baglan(hub, { klasor: 'baska' }).uzak.tree(bas.treeSha)).size, 0, 'klasör yok');
  bagli.once = async () => new Response('{"message":"Not Found"}', { status: 404 });
  const yok = (e) => e.auth === true && e.notFound === true && e.status === 404 && /erişimi yok/.test(e.message);
  await assert.rejects(bagli.uzak.tree(bas.treeSha), yok);
  await assert.rejects(bagli.uzak.head(), yok);
  await assert.rejects(bagli.uzak.headSha(), yok);
});

test('hatalar: anahtar, izin, hız sınırı, sunucu ve bağlantı ayrılır', async () => {
  const dene = async (yanit) => {
    try {
      await uzak(typeof yanit === 'function' ? yanit : async () => new Response(yanit.govde || '{"message":"x"}', yanit)).info();
    } catch (e) {
      return e;
    }
    return null;
  };
  const alanlar = ({ auth, offline, status, notFound, retryAfterMs }) => JSON.parse(JSON.stringify({ auth, offline, status, notFound, retryAfterMs }));
  assert.deepEqual(alanlar(await dene({ status: 401 })), { auth: true, status: 401 });
  assert.deepEqual(alanlar(await dene({ status: 403 })), { auth: true, status: 403 });
  assert.deepEqual(alanlar(await dene({ status: 404 })), { auth: true, status: 404, notFound: true });
  assert.deepEqual(alanlar(await dene({ status: 403, headers: { 'retry-after': '90' } })), { retryAfterMs: 90000 });
  assert.deepEqual(alanlar(await dene({ status: 403, headers: { 'x-ratelimit-remaining': '0' } })), { retryAfterMs: 60000 });
  assert.deepEqual(alanlar(await dene({ status: 502, govde: '<html>' })), { offline: true });
  assert.deepEqual(alanlar(await dene(async () => { throw new TypeError('Failed to fetch'); })), { offline: true });
  assert.deepEqual(alanlar(await dene({ status: 200, govde: '<html>giriş yapın</html>' })), { offline: true }, 'araya giren ağ sayfası');
  for (const kod of [401, 403, 404]) assert.match((await dene({ status: kod })).message, /DOCX'teki ortak anahtar.*DOCX ana ekranı → Veri bağlantısı/);
  assert.throws(() => uzak(null, { repo: 'yalnız-ad' }), /kullanici\/depo/);
  assert.throws(() => uzak(null, { repo: 'a/b/c' }), /kullanici\/depo/);
});

test('salt okunur: GET dışındaki istek gönderilmeden reddedilir', async () => {
  const hub = createFakeGitHub();
  await ilkCommit(baglan(hub).uzak, { 'a.json': '{}' });
  const { uzak: uz, gunluk } = baglan(hub, { saltOkunur: true });
  const bas = await uz.head();
  assert.equal((await uz.tree(bas.treeSha)).has('a.json'), true);
  for (const is of [() => uz.commit(bas, [{ path: 'b', bytes: enc('b') }], 'm'), () => uz.init()]) await assert.rejects(is(), (e) => e.saltOkunur === true);
  assert.ok(gunluk.every((g) => g.startsWith('GET ')), gunluk.join('\n'));
});

test('verinin yeri: ortak anahtar varsa ortak depo, yoksa ya da bozuksa yerel mod', () => {
  const depo = (v) => ({ getItem: (k) => (k === GitHub.ORTAK_ANAHTAR ? v : null) });
  assert.deepEqual(GitHub.veriAyari(depo('{"token":" t "}')), { mode: 'github', repo: GitHub.VERI_DEPOSU.repo, klasor: GitHub.VERI_DEPOSU.klasor, token: 't' });
  for (const v of [null, '', '{bozuk', '{"kullanici":"x"}', 'null']) assert.deepEqual(GitHub.veriAyari(depo(v)), { mode: 'yerel' }, String(v));
  assert.deepEqual(GitHub.veriAyari(undefined), { mode: 'yerel' });
});

/* ─── Yerel veritabanı: kayıt kaybolmaz ─────────────────── */

/** Depoya bağlı cihaz. araya: { indirirken, yazarken, bakarken, okurken }: bir kez çalışan iş; eşitlemenin tam o anında
    kullanıcı kaydeder ya da kullanıcı kaydederken eşitleme biter (bakarken: tek kayıt, okurken: liste okunduktan sonra) */
function cihaz(hub, ek) {
  const araya = { indirirken: null, yazarken: null, bakarken: null, okurken: null };
  const birKez = async (ad) => { const is = araya[ad]; araya[ad] = null; if (is) await is(); };
  const local = Db.memoryLocal();
  const { swap, get, all } = local;
  local.swap = async (...a) => { await birKez('yazarken'); return swap(...a); };
  local.get = async (yol) => { const r = await get(yol); await birKez('bakarken'); return r; };
  local.all = async () => { const l = await all(); await birKez('okurken'); return l; };
  const { uzak: uz, gunluk } = baglan(hub);
  const { blob } = uz;
  uz.blob = async (id) => { await birKez('indirirken'); return blob(id); };
  const db = Db.createDb(Object.assign({ local, remote: uz, now: () => { hub.clock.now += 1000; return hub.clock.now; }, flushMs: 3600000 }, ek));
  return { db, araya, gunluk, uz, metin: async (yol) => { const r = await db.read(yol); return r ? dec(r.bytes) : null; } };
}
const kopyalar = async (c) => (await c.db.list()).filter((r) => r.path.includes('.catisma-')).map((r) => dec(r.bytes));

test('eşitleme indirirken ya da tam yazarken yapılan kayıt ezilmez; öbür cihazınki yanında saklanır', async () => {
  for (const an of ['indirirken', 'yazarken']) {
    const hub = createFakeGitHub();
    const a = cihaz(hub);
    const b = cihaz(hub);
    await a.db.write('belge.json', enc('ilk'));
    await a.db.sync();
    await b.db.sync();
    await a.db.write('belge.json', enc('öbür cihaz'));
    await a.db.sync();
    b.araya[an] = () => b.db.write('belge.json', enc('az önce burada'));
    const s = await b.db.sync();
    assert.equal(s.state, 'ok', `${an}: ${s.error}`);
    assert.equal(await b.metin('belge.json'), 'az önce burada', an);
    assert.deepEqual(await kopyalar(b), ['öbür cihaz'], an);
    await b.db.sync();
    await a.db.sync();
    assert.equal(await a.metin('belge.json'), 'az önce burada', `${an}: öbür cihaza da gider`);
    assert.equal(dec(hub.files().get('belge.json')), 'az önce burada', an);
  }
});

test('gönderim onaylanırken yapılan kayıt "gönderildi" sayılmaz, sonraki turda gider', async () => {
  const hub = createFakeGitHub();
  const c = cihaz(hub);
  await c.db.write('a.json', enc('1'));
  await c.db.sync();
  await c.db.write('a.json', enc('2'));
  c.araya.yazarken = () => c.db.write('a.json', enc('3'));
  assert.equal((await c.db.sync()).pending, 1);
  assert.equal(dec(hub.files().get('a.json')), '2');
  assert.equal(await c.metin('a.json'), '3');
  assert.equal((await c.db.sync()).pending, 0);
  assert.equal(dec(hub.files().get('a.json')), '3');
});

test('indirme sürerken silinen ya da ilk kez kaydedilen dosya da korunur', async () => {
  const hub = createFakeGitHub();
  const a = cihaz(hub);
  const b = cihaz(hub);
  await a.db.write('eski.json', enc('eski'));
  await a.db.sync();
  await b.db.sync();
  await a.db.write('yeni.json', enc('depodaki'));
  await a.db.sync();
  b.araya.indirirken = async () => {
    await b.db.write('yeni.json', enc('buradaki'));
    await b.db.remove('eski.json');
  };
  assert.equal((await b.db.sync()).state, 'ok');
  assert.equal(await b.metin('yeni.json'), 'buradaki');
  assert.deepEqual(await kopyalar(b), ['depodaki']);
  assert.equal(await b.metin('eski.json'), null, 'silinen geri gelmez');
  assert.equal(hub.files().has('eski.json'), false);
});

test('yarıda kalan indirme hiçbir şey uygulamaz, sonraki deneme kaldığı yerden sürer; bir kez gelmeyen dosya yeniden istenir', async () => {
  const hub = createFakeGitHub();
  const a = cihaz(hub);
  for (let i = 0; i < 12; i += 1) await a.db.write(`p/${i}.json`, enc(`{"no":${i}}`));
  await a.db.sync();
  const bozukKimlik = GitHub.gitBlobSha(enc('{"no":7}'));
  const c = cihaz(hub);
  const kapali = { status: 502, json: { message: 'Bad gateway' }, headers: {} };
  const kimlik = await bozukKimlik;
  hub.hooks.fail = (m, yol) => (yol === `/git/blobs/${kimlik}` ? kapali : null);
  const s = await c.db.sync();
  assert.equal(s.state, 'offline');
  assert.deepEqual([s.changed, (await c.db.list()).length], [[], 0], 'yarım veri yok');
  hub.hooks.fail = null;
  c.gunluk.length = 0;
  assert.equal((await c.db.sync()).state, 'ok');
  assert.equal((await c.db.list()).length, 13);
  assert.equal(c.gunluk.filter((g) => g.includes('/git/blobs/')).length, 1, 'yalnız eksik olan istendi');

  let kez = 1;
  hub.hooks.fail = (m, yol) => (yol.startsWith('/git/blobs/') && kez-- > 0 ? kapali : null);
  const d = cihaz(hub);
  assert.equal((await d.db.sync()).state, 'ok');
  assert.equal((await d.db.list()).length, 13);
});

test('gönderilirken silinen yeni dosya ya da proje klasörü depodan da silinir, sonra geri gelmez', async () => {
  for (const an of ['depoya yazılırken', 'silme listesi okunduktan sonra']) {
    const hub = createFakeGitHub();
    const a = cihaz(hub);
    await a.db.write('kalan.json', enc('kalan'));
    await a.db.sync();
    await a.db.write('proje/1.json', enc('1'));
    await a.db.write('proje/2.json', enc('2'));
    if (an === 'depoya yazılırken') {
      hub.hooks.beforeRefUpdate = async () => { await a.db.remove('proje'); };
      await a.db.sync();
    } else {
      // Silme, kayıtların gönderilmemiş hâlini okur; o anda gönderim biter
      a.araya.okurken = async () => { await a.db.sync(); };
      await a.db.remove('proje');
    }
    assert.equal(await a.metin('proje/1.json'), null, an);
    await a.db.sync();
    assert.deepEqual([...hub.files().keys()].filter((y) => y.startsWith('proje/')), [], `${an}: depoda kalmaz`);
    const b = cihaz(hub);
    await b.db.sync();
    await b.db.write('baska.json', enc('b'));
    await b.db.sync();
    assert.equal((await a.db.sync()).state, 'ok');
    assert.deepEqual((await a.db.list()).filter((r) => r.path.startsWith('proje')).map((r) => r.path), [], `${an}: geri gelmez`);
  }
});

test('kayıt okunup yazılırken gönderim biterse yalancı çatışma kopyası oluşmaz', async () => {
  const hub = createFakeGitHub();
  const a = cihaz(hub);
  await a.db.write('belge.json', enc('1'));
  a.araya.bakarken = async () => { await a.db.sync(); };
  await a.db.write('belge.json', enc('2'));
  assert.equal(await a.metin('belge.json'), '2');
  const b = cihaz(hub);
  await b.db.sync();
  await b.db.write('baska.json', enc('b'));
  await b.db.sync();
  await a.db.sync();
  assert.deepEqual(await kopyalar(a), []);
  assert.equal(dec(hub.files().get('belge.json')), '2');
});

test('değiştirilip geri alınan dosya boş commit üretmez; değişmeyen depoda içerik istenmez', async () => {
  const hub = createFakeGitHub();
  const a = cihaz(hub);
  const b = cihaz(hub);
  await a.db.write('x.json', enc('1'));
  await a.db.sync();
  await b.db.sync();
  await b.db.write('x.json', enc('2'));
  await b.db.write('x.json', enc('1'));
  await a.db.write('y.json', enc('y'));
  await a.db.sync();
  const once = hub.commitCount();
  b.gunluk.length = 0;
  assert.equal((await b.db.sync()).pending, 0);
  assert.equal(hub.commitCount(), once);
  assert.equal(b.gunluk.filter((g) => g.includes('/git/blobs/')).length, 1, 'yalnız y.json');
});

test('birleştirme verildiyse iki sürüm birleşir; durum anahtar sorununu taşır ve düzelince kalkar', async () => {
  const hub = createFakeGitHub();
  const merge = (yol, buradaki, depodaki) => (yol.endsWith('.liste') ? enc([...new Set(`${dec(depodaki)},${dec(buradaki)}`.split(','))].sort().join(',')) : null);
  const a = cihaz(hub, { merge });
  const b = cihaz(hub, { merge });
  await a.db.write('k.liste', enc('a'));
  await a.db.sync();
  await b.db.sync();
  await a.db.write('k.liste', enc('a,b'));
  await a.db.sync();
  await b.db.write('k.liste', enc('a,c'));
  await b.db.sync();
  assert.equal(await b.metin('k.liste'), 'a,b,c');
  assert.deepEqual(await kopyalar(b), []);

  hub.hooks.fail = () => ({ status: 403, json: { message: 'Resource not accessible' }, headers: {} });
  await b.db.write('z.json', enc('z'));
  const s = await b.db.sync();
  assert.deepEqual([s.state, s.auth, s.code, s.pending], ['error', true, 403, 1]);
  hub.hooks.fail = null;
  const t = await b.db.sync();
  assert.deepEqual([t.state, t.auth, t.code, t.pending], ['ok', false, 0, 0]);
});

test('değişen dosyalar yalnız onları getiren eşitlemede bildirilir, sonraki kayıtta yinelenmez', async () => {
  const hub = createFakeGitHub();
  const a = cihaz(hub);
  const b = cihaz(hub);
  await a.db.write('x.json', enc('1'));
  await a.db.sync();
  const bildirilen = [];
  b.db.onStatus((s) => bildirilen.push(...s.changed));
  await b.db.sync();
  await b.db.write('y.json', enc('2'));
  await b.db.sync();
  assert.deepEqual(bildirilen.sort(), ['README.md', 'x.json']);
});
