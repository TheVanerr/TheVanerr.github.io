/* DOCX ana ekranının (iş masası, arama, uyarılar) testi: kabuk/masa-cekirdek.js. Çalıştırma: node araclar/masa-test.js
   Tablodaki durumlar ve sıra, makinede kalan işler, son değişiklik (depodaki kayıt), okunamayan uygulamada önceki durumun
   korunması, arama, uyarılar; ekranın betiklerinin kullandığı kimlikler index.html'de var mı.
   Örnek adlar geneldir (depo herkese açık). */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const KOK = path.join(__dirname, '..');
const C = require(path.join(KOK, 'kabuk', 'makine-cekirdek.js'));
const M = require(path.join(KOK, 'kabuk', 'masa-cekirdek.js'));

let gecen = 0;
const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

const SHA = (c) => c.repeat(40);
const GUN = 86400000;
const T = new Date(2026, 2, 20, 12, 0).getTime(); // testlerin "şimdi"si: 20 Mart 2026 12:00
const kayit = (uygulama, yol, sha, ek) => Object.assign({ uygulama, yol, uzak: true, sha: sha || null }, ek);

/** Üç makine: 1234567 (BOM, P&ID, kodlar, iki risk analizi), 2234567 (BOM, kılavuz), 3234567 (garanti) */
function makineler() {
  return C.topla([
    kayit('bomx', 'BOM/projeler/1234567-ORNEKF-MAKINE 1/proje.json', SHA('a'), { zaman: T - GUN }),
    kayit('ppx', 'P&ID/projects/1234567-ORNEKF-MAKINE 1/pid/cizim.json', SHA('b'), { zaman: T - 2 * GUN }),
    kayit('ppx', 'ML/kayitlar/1234567.json', SHA('c'), { zaman: T - 3 * GUN }),
    kayit('rax', 'projects/1234567-ORNEKF-MAKINE 1/00-proje.md', SHA('d')),
    kayit('rax', 'projects/1234567-ORNEKF-MAKINE 1/01-tehlikeler.md', SHA('e')),
    kayit('rax', 'projects/1234567-ORNEKF-MAKINE 1-EK/00-proje.md', SHA('f')),
    kayit('bomx', 'BOM/projeler/2234567-DENEME-KBN 1B 1500/proje.json', SHA('1'), { zaman: T - 5 * GUN }),
    kayit('documentx', 'projects/2234567-DENEME-KBN 1B 1500/', null, { zaman: T - 4 * GUN }),
    kayit('warrantyx', 'belgeler/3234567.json', SHA('2'), { zaman: T - 40 * GUN, icerik: { model: 'MAKINE 3', musteri: 'Örnek Üç' } })
  ]);
}
const makine = (seri, ms = makineler()) => ms.find((m) => m.seri === seri);
const belge = (m, tur, n = 0) => m.belgeler.filter((b) => b.tur === tur)[n];
/** Ekranın çekirdeğe verdiği bilgi; onaylar: belge kimliği → durum (null: onay kayıtları okunmadı) */
const bilgi = ({ onaylar = {}, celiskiler = {}, sonlar = {} } = {}) => ({
  onay: (b) => (onaylar === null ? null : { durum: onaylar[b.id] || 'yok' }),
  denetim: (m) => (m.seri in celiskiler ? { celiski: celiskiler[m.seri] } : null),
  son: (b) => sonlar[b.id] || { zaman: b.zaman || 0, mesaj: '' }
});
const BOM1 = 'bomx|bom|1234567-ORNEKF-MAKINE 1';
const PID1 = 'ppx|pid|1234567-ORNEKF-MAKINE 1';
const durumlar = (s) => Object.fromEntries(s.hucreler.map((h) => [h.tur, h.durum]));

/* ─── Son değişiklik ── */

test('son değişikliğin sorulduğu yol: tek dosyada dosya, çok dosyada ortak klasör, depoda değilse boş', () => {
  const m = makine('1234567');
  assert.strictEqual(M.degisimYolu(belge(m, 'bom')), 'BOM/projeler/1234567-ORNEKF-MAKINE 1/proje.json');
  assert.strictEqual(M.degisimYolu(belge(m, 'risk')), 'projects/1234567-ORNEKF-MAKINE 1');
  assert.strictEqual(M.degisimYolu(belge(makine('2234567'), 'kilavuz')), '', 'kılavuzun kimliği klasörden gelmez');
  const f = (...yollar) => ({ dosyalar: yollar.map((yol) => ({ yol, sha: SHA('a') })) });
  assert.strictEqual(M.degisimYolu(f('a/b/c/1.png', 'a/b/2.json', 'a/b/c/d/3.json')), 'a/b');
  assert.strictEqual(M.degisimYolu(f('a/bc/1', 'a/b/1')), 'a', 'yalnız tam klasör adı ortaktır');
  assert.strictEqual(M.degisimYolu(f('projects/x/')), 'projects/x');
});

test('değişiklik imzası: dosya kimliği değişince değişir, dosya sırasından etkilenmez', () => {
  const b = (d) => ({ dosyalar: d.map(([yol, sha]) => ({ yol, sha })) });
  const ilk = M.degisimImzasi(b([['a', SHA('1')], ['b', SHA('2')]]));
  assert.ok(ilk);
  assert.strictEqual(M.degisimImzasi(b([['b', SHA('2')], ['a', SHA('1')]])), ilk);
  assert.notStrictEqual(M.degisimImzasi(b([['a', SHA('1')], ['b', SHA('3')]])), ilk);
  assert.notStrictEqual(M.degisimImzasi(b([['a', SHA('1')], ['c', SHA('2')]])), ilk);
  assert.strictEqual(M.degisimImzasi(b([['a', SHA('1')]])), '1'.repeat(16));
  assert.strictEqual(M.degisimImzasi(b([['a', null]])), '', 'depoda olmayan belge sorulmaz');
  assert.strictEqual(M.degisimImzasi({}), '');
});

test('commit mesajı ekranda: uygulama öneki, seri numarası ve kendiliğinden yazılan kayıtlar atılır', () => {
  assert.strictEqual(M.mesajTemizle('bomx: 1234567 malzeme eklendi', '1234567'), 'Malzeme eklendi');
  assert.strictEqual(M.mesajTemizle('1234567: şema Rev. 2\n\nayrıntı', '1234567'), 'Şema Rev. 2');
  assert.strictEqual(M.mesajTemizle('Kayıt: proje.json ve 3 dosya', '1234567'), '');
  assert.strictEqual(M.mesajTemizle('kayit: x', '1234567'), '');
  assert.strictEqual(M.mesajTemizle('ilk kayıt', ''), 'İlk kayıt', 'baş harf Türkçe büyütülür');
  assert.strictEqual(M.mesajTemizle('12345678 parça', '1234567'), '12345678 parça', 'başka sayının içindeki seri atılmaz');
  assert.strictEqual(M.mesajTemizle(null, '1234567'), '');
  const uzun = M.mesajTemizle('x'.repeat(400), '');
  assert.ok(uzun.length <= 160 && uzun.endsWith('…'));
});

test('son değişikliğin zamanı: gönderilmeyen değişiklik bu cihazınki, yoksa depodaki, o da yoksa kopyanınki', () => {
  const depoda = { zaman: 100, mesaj: 'm' };
  assert.deepStrictEqual(M.sonDegisim({ zaman: 500 }, depoda), { zaman: 100, mesaj: 'm' }, 'indirme anı değişiklik zamanı değildir');
  assert.deepStrictEqual(M.sonDegisim({ zaman: 500, bekliyor: true }, depoda), { zaman: 500, mesaj: '' });
  assert.deepStrictEqual(M.sonDegisim({ zaman: 500, klasorde: 'yeni' }, depoda), { zaman: 500, mesaj: '' });
  assert.deepStrictEqual(M.sonDegisim({ zaman: 500, klasorde: 'eski' }, depoda), { zaman: 100, mesaj: 'm' });
  assert.deepStrictEqual(M.sonDegisim({ zaman: 500 }, null), { zaman: 500, mesaj: '' });
  assert.deepStrictEqual(M.sonDegisim({}, null), { zaman: 0, mesaj: '' });
});

test('tarih: bugün ve dün saatiyle, bu yıl gün ay, başka yıl yılıyla', () => {
  const t = (...a) => new Date(...a).getTime();
  assert.strictEqual(M.tarihKisa(t(2026, 2, 20, 9, 5), T), 'bugün 09:05');
  assert.strictEqual(M.tarihKisa(t(2026, 2, 19, 23, 59), T), 'dün 23:59');
  assert.strictEqual(M.tarihKisa(t(2026, 2, 18, 23, 59), T), '18 Mar');
  assert.strictEqual(M.tarihKisa(t(2025, 11, 31), T), '31 Ara 2025');
  assert.strictEqual(M.tarihKisa(t(2025, 11, 31, 22, 0), t(2026, 0, 1, 1, 0)), 'dün 22:00', 'yıl başında da dün');
  assert.strictEqual(M.tarihKisa(0, T), '');
});

/* ─── Durumlar ve kalan işler ── */

test('belgenin durumu: gönderilmemiş değişiklik en önde; PDF\'i olmayan tür onay istemez', () => {
  const m = makine('1234567');
  const bom = belge(m, 'bom');
  assert.strictEqual(M.belgeDurumu(bom, { durum: 'onayli' }), 'onayli');
  assert.strictEqual(M.belgeDurumu(bom, { durum: 'degisti' }), 'degisti');
  assert.strictEqual(M.belgeDurumu(bom, { durum: 'yok' }), 'onaysiz');
  assert.strictEqual(M.belgeDurumu(bom, { durum: 'bilinmiyor' }), 'belirsiz');
  assert.strictEqual(M.belgeDurumu(bom, null), 'var', 'onay kayıtları okunmadıysa onaysız denmez');
  assert.strictEqual(M.belgeDurumu(belge(m, 'kodlar'), { durum: 'yok' }), 'var');
  assert.strictEqual(M.belgeDurumu(Object.assign({}, bom, { bekliyor: true }), { durum: 'onayli' }), 'gonderilmedi');
  assert.strictEqual(M.belgeDurumu(Object.assign({}, bom, { klasorde: 'yeni' }), { durum: 'onayli' }), 'gonderilmedi');
  assert.strictEqual(M.belgeDurumu(Object.assign({}, bom, { klasorde: 'eski' }), { durum: 'onayli' }), 'onayli');
  for (const d of ['gonderilmedi', 'degisti', 'onaysiz', 'var', 'belirsiz', 'onayli']) assert.ok(M.DURUM_ADI[d], d);
});

test('kalan işler: önemli olan önce; hiç onay yoksa tek etiket; hepsi bittiyse "tamam"', () => {
  const say = (o) => Object.assign({ gonderilmedi: 0, degisti: 0, onaysiz: 0, var: 0, belirsiz: 0, onayli: 0 }, o);
  const metin = (s, d) => M.isler(say(s), d).map((i) => i.metin);
  assert.deepStrictEqual(metin({ gonderilmedi: 1, degisti: 2, onaysiz: 3, onayli: 1 }, { celiski: 4 }), ['1 gönderilmedi', '2 değişti', '4 çelişki', '3 onaysız']);
  assert.deepStrictEqual(metin({ onaysiz: 5 }, { celiski: 0 }), ['onay yok']);
  assert.deepStrictEqual(metin({ onayli: 3, var: 1 }, { celiski: 0 }), ['tamam']);
  assert.deepStrictEqual(metin({ onayli: 3 }, null), [], 'denetlenmeyen makineye tamam denmez');
  assert.deepStrictEqual(metin({ var: 2 }, { celiski: 0 }), [], 'onayı okunmayan makineye tamam denmez');
  assert.deepStrictEqual(metin({ onayli: 2, belirsiz: 1 }, { celiski: 1 }), ['1 çelişki']);
  for (const i of M.isler(say({ gonderilmedi: 1, degisti: 1, onaysiz: 1, onayli: 1 }), { celiski: 1 })) assert.ok(i.ipucu, i.tur);
});

/* ─── Tablo ── */

test('satır: hücreler belge türü sırasında, aynı türden birkaç belgede en ağır durum ve makine sayfası', () => {
  const m = makine('1234567');
  const risk = m.belgeler.filter((b) => b.tur === 'risk');
  assert.strictEqual(risk.length, 2);
  const s = M.satir(m, bilgi({
    onaylar: { [BOM1]: 'onayli', [PID1]: 'degisti', [risk[0].id]: 'onayli' },
    celiskiler: { 1234567: 2 },
    sonlar: { [PID1]: { zaman: T - 1000, mesaj: 'ppx: 1234567 hat numarası düzeltildi' } }
  }));
  assert.deepStrictEqual(s.hucreler.map((h) => h.tur), ['pid', 'kodlar', 'bom', 'risk'], 'TURLER sırası');
  assert.deepStrictEqual(durumlar(s), { pid: 'degisti', kodlar: 'var', bom: 'onayli', risk: 'onaysiz' });
  const r = s.hucreler.find((h) => h.tur === 'risk');
  assert.strictEqual(r.n, 2);
  assert.strictEqual(r.b, null, 'hangisinin açılacağı makine sayfasında seçilir');
  const bom = s.hucreler.find((h) => h.tur === 'bom');
  assert.deepStrictEqual(bom.b, { id: BOM1, uygulama: 'bomx', tur: 'bom', ad: '1234567-ORNEKF-MAKINE 1', ac: belge(m, 'bom').ac });
  assert.deepStrictEqual(s.son, { zaman: T - 1000, tur: 'pid', mesaj: 'Hat numarası düzeltildi' });
  assert.deepStrictEqual(s.say, { gonderilmedi: 0, degisti: 1, onaysiz: 1, var: 1, belirsiz: 0, onayli: 2 });
  assert.strictEqual(s.celiski, 2);
  assert.strictEqual(s.model, 'MAKINE 1');
  assert.strictEqual(s.firma, 'ORNEKF');
});

test('tablo: son değişen makine önce; saklanıp okununca aynı', () => {
  const t = M.masa(makineler(), bilgi());
  assert.strictEqual(t.toplam, 3);
  assert.deepStrictEqual(t.satirlar.map((s) => s.seri), ['1234567', '2234567', '3234567']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(t)), t, 'düz veri (localStorage)');
  // Hiçbir zamanı bilinmeyen makineler sonda, seri numarası büyük olan önce
  const zamansiz = M.masa(makineler(), Object.assign(bilgi(), { son: () => ({ zaman: 0, mesaj: '' }) }));
  assert.deepStrictEqual(zamansiz.satirlar.map((s) => s.seri), ['3234567', '2234567', '1234567']);
});

test('tablo en çok N makine; yarım kalmış işi olan makine eskiyse de tabloda kalır', () => {
  const coklu = C.topla(Array.from({ length: 15 }, (_, i) => kayit('bomx', `BOM/projeler/12345${String(i).padStart(2, '0')}-ORNEKF-MAKINE ${i}/proje.json`, SHA('a'), { zaman: T - i * GUN })));
  const id = (i) => `bomx|bom|12345${String(i).padStart(2, '0')}-ORNEKF-MAKINE ${i}`;
  assert.strictEqual(M.masa(coklu, bilgi()).satirlar.length, M.EN_MAKINE);
  assert.strictEqual(M.masa(coklu, bilgi(), { en: 3 }).satirlar.length, 3);
  assert.strictEqual(M.masa(coklu, bilgi()).toplam, 15);
  const t = M.masa(coklu, bilgi({ onaylar: { [id(12)]: 'degisti', [id(13)]: 'onayli' }, celiskiler: { 1234514: 3 } }), { en: 3 });
  assert.deepStrictEqual(t.satirlar.map((s) => s.seri), ['1234500', '1234501', '1234502', '1234512'], 'değişti: kalır; çelişki ve onaysız: kalmaz');
});

test('okunamayan uygulamanın belgeleri önceki tablodaki durumuyla kalır', () => {
  const onaylar = { [BOM1]: 'onayli', [PID1]: 'degisti' };
  const once = JSON.parse(JSON.stringify(M.masa(makineler(), bilgi({ onaylar, celiskiler: { 1234567: 1 } }))));
  // Şimdi BOMX okunamadı: 1234567'nin öbür belgeleri var, 2234567'nin yalnız kılavuzu, 3234567'nin garantisi
  const simdi = makineler().map((m) => Object.assign({}, m, { belgeler: m.belgeler.filter((b) => b.uygulama !== 'bomx') }));
  const t = M.masa(simdi, bilgi({ onaylar }), { onceki: once, eksik: ['bomx'] });
  const s = t.satirlar.find((x) => x.seri === '1234567');
  assert.deepStrictEqual(durumlar(s), { pid: 'degisti', kodlar: 'var', bom: 'onayli', risk: 'onaysiz' });
  assert.deepStrictEqual(s.hucreler.map((h) => h.tur), ['pid', 'kodlar', 'bom', 'risk'], 'sütun sırası korunur');
  assert.strictEqual(s.say.onayli, 1);
  assert.strictEqual(s.celiski, 1, 'eksik belgeyle denetlenmedi: önceki sayı');
  assert.ok(s.isler.some((i) => i.metin === '1 çelişki'));
  assert.strictEqual(s.son.zaman, T - GUN, 'son değişiklik okunamayan belgedeyse o da kalır');
  // Uygulama okunduysa ve belge yoksa silinmiştir: önceki tablo getirmez
  const silindi = M.masa(simdi, bilgi({ onaylar }), { onceki: once, eksik: [] });
  assert.ok(!('bom' in durumlar(silindi.satirlar.find((x) => x.seri === '1234567'))));
});

test('okunamayan uygulama: makinesi tablodan düşmez; okunabilen uygulamadan silinen belgesi gelmez', () => {
  const once = JSON.parse(JSON.stringify(M.masa(makineler(), bilgi())));
  const yalniz = M.masa(makineler().filter((m) => m.seri !== '3234567'), bilgi(), { onceki: once, eksik: ['warrantyx'] });
  assert.ok(yalniz.satirlar.some((s) => s.seri === '3234567'), 'garantisi okunamayan makine kaybolmaz');
  assert.strictEqual(yalniz.toplam, 3);
  const silinen = M.masa(makineler().filter((m) => m.seri !== '2234567'), bilgi(), { onceki: once, eksik: ['bomx'] });
  const s = silinen.satirlar.find((x) => x.seri === '2234567');
  assert.deepStrictEqual(durumlar(s), { bom: 'onaysiz' }, 'kılavuz silinmiş, BOM okunamıyor');
  assert.strictEqual(s.say.onaysiz, 1);
  assert.deepStrictEqual(s.isler.map((i) => i.metin), ['onay yok']);
  // Hiçbir şey okunamıyor (internet yok, bu cihazda kopya yok): tablo olduğu gibi kalır, toplam sayı da
  const hicbiri = M.masa([], bilgi(), { onceki: Object.assign({}, once, { toplam: 31 }), eksik: ['bomx', 'ppx', 'rax', 'warrantyx', 'documentx'] });
  assert.deepStrictEqual(hicbiri.satirlar, once.satirlar);
  assert.strictEqual(hicbiri.toplam, 31);
});

test('onay kayıtları okunamayınca önceki tablodaki onaylar kullanılır', () => {
  const t = M.masa(makineler(), bilgi({ onaylar: { [BOM1]: 'onayli', [PID1]: 'degisti' } }));
  const onay = M.oncekiOnay(JSON.parse(JSON.stringify(t)));
  assert.deepStrictEqual(onay.get(BOM1), { durum: 'onayli' });
  assert.deepStrictEqual(onay.get(PID1), { durum: 'degisti' });
  assert.deepStrictEqual(onay.get('documentx|kilavuz|2234567-DENEME-KBN 1B 1500'), { durum: 'yok' });
  assert.ok(![...onay.keys()].some((k) => k.includes('|risk|')), 'iki belgeli hücrenin durumu belgeye yazılmaz');
  assert.strictEqual(M.oncekiOnay(null).size, 0);
});

test('son açılan belgeler: açılan başa geçer, aynı belge bir kez, liste sınırlı', () => {
  let l = null;
  for (const id of ['a', 'b', 'a', 'c']) l = M.sonaEkle(l, { id });
  assert.deepStrictEqual(l.map((x) => x.id), ['c', 'a', 'b']);
  for (let i = 0; i < 40; i += 1) l = M.sonaEkle(l, { id: `x${i}` });
  assert.strictEqual(l.length, M.EN_SON);
  assert.deepStrictEqual(M.sonaEkle('bozuk', { id: 'a' }), [{ id: 'a' }]);
  assert.deepStrictEqual(M.sonaEkle([null, { ad: 'kimliksiz' }], { id: 'a' }), [{ id: 'a' }]);
});

/* ─── Arama ── */

const UYGULAMALAR = [
  { id: 'bomx', ad: 'BOMX', kisa: 'BOMX', aciklama: 'Malzeme listesi' },
  { id: 'rax', ad: 'R&AX', kisa: 'R&AX', aciklama: 'Risk analizi ve LVD' },
  { id: 'ppx', ad: 'P&PX', kisa: 'P&PX', aciklama: 'P&ID ve pnömatik çizimleri' }
];
const SAYFALAR = [{ ad: 'Makineler', kisa: 'Makine listesi', aciklama: 'Bütün makineler' }, { ad: 'Veri bağlantısı', kisa: 'anahtar', aciklama: 'GitHub anahtarı' }];
const ara = (metin, ek) => M.bul(makineler(), metin, Object.assign({ uygulamalar: UYGULAMALAR, sayfalar: SAYFALAR }, ek));
const kisa = (l) => l.map((o) => (o.tur === 'belge' ? `${o.seri} ${o.b.tur}` : o.tur === 'makine' ? o.seri : o.ad));

test('arama metni: büyük harf, Türkçe harf, işaret fark etmez', () => {
  assert.strictEqual(M.sade('  P&ID  Şeması '), 'pid semasi');
  assert.strictEqual(M.sade('PNÖMATİK'), 'pnomatik');
  assert.strictEqual(M.sade('KILAVUZ'), 'kilavuz');
  assert.strictEqual(M.sade('R&AX'), 'rax');
  assert.strictEqual(M.sade(null), '');
});

test('arama: makine + belge türü yazılınca o makinenin belgesi ilk sırada', () => {
  for (const metin of ['1234567 bom', 'bom 1234567', '567 bom makine', 'ornekf bom', 'MAKİNE 1 BOM']) {
    const s = ara(metin);
    assert.strictEqual(kisa(s)[0], '1234567 bom', metin);
  }
  assert.strictEqual(kisa(ara('2234567 kılavuz'))[0], '2234567 kilavuz');
  assert.strictEqual(kisa(ara('kbn manual'))[0], '2234567 kilavuz', 'türün öbür adları da aranır');
});

test('arama: makine yazılınca makine, hemen altında belgeleri', () => {
  const s = kisa(ara('1234567'));
  assert.deepStrictEqual(s, ['1234567', '1234567 pid', '1234567 kodlar', '1234567 bom', '1234567 risk', '1234567 risk']);
  assert.strictEqual(kisa(ara('kbn 1b'))[0], '2234567');
  assert.strictEqual(kisa(ara('ornekf'))[0], '1234567', 'firma');
  // Birden çok makine eşleşirse belgeler listeyi doldurmaz
  assert.deepStrictEqual(kisa(ara('234567')), ['1234567', '2234567', '3234567']);
});

test('arama: belge türü yazılınca bütün makinelerdeki belgeler, son değişen önce', () => {
  assert.deepStrictEqual(kisa(ara('bom')).slice(0, 3), ['BOMX', '1234567 bom', '2234567 bom'], 'adı böyle başlayan uygulama en üstte');
  const son = (b) => ({ zaman: b.seri === '2234567' ? 9 : 1 });
  assert.deepStrictEqual(kisa(ara('bom', { son })).slice(0, 3), ['BOMX', '2234567 bom', '1234567 bom']);
  assert.deepStrictEqual(kisa(ara('p&id')), ['1234567 pid', 'P&PX'], 'açıklamada geçen uygulama sonda');
});

test('arama: uygulama ve sayfalar; sonuç yoksa boş; sonuç sayısı sınırlı', () => {
  assert.strictEqual(kisa(ara('r&ax'))[0], 'R&AX');
  assert.strictEqual(kisa(ara('anahtar'))[0], 'Veri bağlantısı');
  assert.strictEqual(kisa(ara('makineler'))[0], 'Makineler');
  assert.deepStrictEqual(ara('yokboyle'), []);
  assert.deepStrictEqual(ara('   '), []);
  assert.deepStrictEqual(ara('1234567 yokboyle'), []);
  assert.strictEqual(ara('1234567', { en: 2 }).length, 2);
  assert.deepStrictEqual(M.bul([], 'bom'), [], 'belgeler okunmadan da çalışır');
});

/* ─── Uyarılar ── */

test('uyarılar yalnız iş varken: anahtar yok, bitti, bitiyor', () => {
  const u = (anahtar, kaynaklar) => M.uyarilar({ anahtar, kaynaklar: kaynaklar || [], simdi: T });
  assert.deepStrictEqual(u({ var: true, bitis: null }), []);
  assert.deepStrictEqual(u({ var: true, bitis: T + (M.UYARI_GUN + 1) * GUN }), []);
  assert.strictEqual(u({ var: false })[0].eylem, 'anahtar');
  assert.strictEqual(u(null)[0].sinif, 'hata');
  assert.match(u({ var: true, bitis: T + 3 * GUN })[0].metin, /3 gün sonra/);
  assert.strictEqual(u({ var: true, bitis: T + 3 * GUN })[0].sinif, 'uyari');
  assert.match(u({ var: true, bitis: T - 1 })[0].metin, /süresi doldu/);
});

test('uyarılar: aynı nedenle okunamayan uygulamalar tek satır; anahtarsızken yinelenmez; klasör izni', () => {
  const k = (uygulama, hata, klasor) => ({ uygulama, ad: uygulama.toUpperCase(), hata: hata || '', klasor: klasor || '' });
  const u = (anahtar, kaynaklar) => M.uyarilar({ anahtar, kaynaklar, simdi: T });
  const var_ = { var: true, bitis: null };
  const a = u(var_, [k('bomx', 'internet yok'), k('ppx', 'internet yok'), k('rax', '')]);
  assert.strictEqual(a.length, 1);
  assert.match(a[0].metin, /BOMX, PPX/);
  assert.strictEqual(a[0].eylem, 'yenile');
  assert.strictEqual(u({ var: false }, [k('bomx', 'GitHub anahtarı yok')]).length, 1, 'nedeni zaten yazıldı');
  assert.strictEqual(u(var_, [k('bomx', 'GitHub anahtarı geçersiz')])[0].eylem, 'anahtar');
  const izin = u(var_, [k('documentx', '', 'izin'), k('rax', '', 'var')]);
  assert.deepStrictEqual(izin.map((x) => [x.eylem, x.uygulama]), [['izin', 'documentx']]);
});

/* ─── Makine listesi ve sayfası ── */

test('makine listesinin süzgeçleri: makinede o iş varsa girer, sayılar makine sayısıdır', () => {
  const ms = makineler();
  const satirlar = ms.map((m) => M.satir(m, bilgi({ onaylar: { [BOM1]: 'degisti', [PID1]: 'onayli' }, celiskiler: { 1234567: 2, 2234567: 0 } })));
  const seriler = (id) => satirlar.filter((s) => M.suz(s, id)).map((s) => s.seri).sort();
  assert.deepStrictEqual(seriler(''), ['1234567', '2234567', '3234567']);
  assert.deepStrictEqual(seriler('degisti'), ['1234567']);
  assert.deepStrictEqual(seriler('celiski'), ['1234567'], 'çelişkisi 0 olan girmez');
  assert.deepStrictEqual(seriler('onaysiz'), ['1234567', '2234567', '3234567']);
  assert.deepStrictEqual(seriler('gonderilmedi'), []);
  const n = M.suzgecSayilari(satirlar);
  assert.deepStrictEqual([n.degisti, n.celiski, n.onaysiz, n.gonderilmedi, n.tamam], [1, 1, 3, 0, 0]);
  assert.ok(!('' in n), 'Hepsi süzgeci sayılmaz');
  // Süzgeçlerin hepsi kalan işlerin türüdür (yeni iş türü eklenince süzgeci de düşünülsün)
  const turler = M.isler({ gonderilmedi: 1, degisti: 1, onaysiz: 1, var: 0, belirsiz: 0, onayli: 1 }, { celiski: 1 }, true).map((i) => i.tur);
  assert.deepStrictEqual(M.SUZGECLER.map((x) => x.id).filter((x) => x && x !== 'tamam'), turler);
});

test('doğrulanmayı bekleyen sipariş açık iştir; doğrulanınca düşer', () => {
  const m = makineler()[0];
  const is = (siparis, belgeler) => M.satir(Object.assign({}, m, { kayit: { seri: m.seri, siparis } }, belgeler), bilgi({})).isler.map((i) => i.tur);
  assert.strictEqual(is('bekliyor')[0], 'siparis');
  assert.ok(!is('dogrulandi').includes('siparis'));
  assert.deepStrictEqual(is('bekliyor', { belgeler: [] }), ['siparis', 'belgesiz']);
});

test('belgenin geçmişi: commit listesinden tarih, temiz mesaj, bağlantı; aynı günün kendiliğinden kayıtları tek satır', () => {
  const c = (gun, saat, message, html_url) => ({ html_url: html_url === undefined ? 'https://github.com/ornek/veri/commit/1' : html_url,
    commit: { message, author: { date: new Date(2026, 2, gun, saat).toISOString() } } });
  const r = M.gecmis([
    c(20, 11, 'Kayıt: proje.json'), c(20, 10, 'Kayıt: proje.json ve 1 dosya'), c(19, 9, 'Kayıt: proje.json'),
    c(18, 9, 'bomx: 1234567 pompa değişti\n\nayrıntı'), c(17, 9, 'x', 'javascript:alert(1)'), { commit: null }, null
  ], '1234567');
  assert.deepStrictEqual(r.map((x) => [new Date(x.zaman).getDate(), x.mesaj]), [[20, ''], [19, ''], [18, 'Pompa değişti'], [17, 'X']]);
  assert.strictEqual(r[0].adres, 'https://github.com/ornek/veri/commit/1');
  assert.strictEqual(r[3].adres, '', 'yalnız github.com bağlantısı');
  assert.deepStrictEqual(M.gecmis({ message: 'Not Found' }, '1234567'), []);
});

test('görev metni: çelişkiler yeriyle, belgelerin durumu, olmayan belgeler; yalnız denetim istenince yalnız çelişkiler', () => {
  const g = {
    seri: '1234567', model: 'MAKINE 1', firma: 'ORNEKF', kapsam: 'hepsi',
    belgeler: [{ ad: 'Risk analizi', durum: 'degisti' }, { ad: 'BOM', durum: 'onayli' }, { ad: 'LVD', durum: 'onaysiz' }],
    bulgular: [{ seviye: 'celiski', baslik: 'Hava basıncı uyuşmuyor.', aciklama: 'Belgelerde iki değer var.', kayitlar: [
      { belge: 'Pnömatik', yer: 'kapak', deger: '6 bar', ayrik: false, dosya: '', satir: 0 },
      { belge: 'Risk analizi', yer: 'Makine\n bilgileri', deger: '4 bar', ayrik: true, dosya: 'docx-veri/rax/projects/x/00-proje.md', satir: 12 }] }],
    eksikTurler: ['Garanti belgesi'], kilavuz: { doldur: 2, farkli: 0, belirsiz: 1 }
  };
  const t = M.gorevMetni(g);
  assert.match(t, /^Makine 1234567 · MAKINE 1 · ORNEKF: kalan işler\./);
  assert.match(t, /1\. Çelişki: Hava basıncı uyuşmuyor\. Belgelerde iki değer var\./);
  assert.match(t, /- Risk analizi › Makine bilgileri: 4 bar \[docx-veri\/rax\/projects\/x\/00-proje\.md:12\] ← uyuşmayan/);
  assert.match(t, /- Onaydan sonra değişti \([^)]*\): Risk analizi/);
  assert.match(t, /- Hiç onaylanmadı: LVD/);
  assert.match(t, /- Bu makinede olmayan belge türleri: Garanti belgesi/);
  assert.match(t, /- Kılavuzun DATA dosyası: 2 boş değer [^,]*, 1 değerde kaynaklar tutmuyor/);
  assert.ok(!/undefined|null|NaN/.test(t), t);
  const d = M.gorevMetni(Object.assign({}, g, { kapsam: 'denetim' }));
  assert.match(d, /belgeler arasındaki çelişkiler/);
  assert.ok(!/Belgelerin durumu/.test(d));
  assert.match(M.gorevMetni(Object.assign({}, g, { bulgular: [] })), /çelişki yok/);
  assert.match(M.gorevMetni(Object.assign({}, g, { bulgular: null })), /henüz yapılmadı/);
});

/* ─── Sayfa ── */

test('ana ekranın betiklerinin kullandığı her kimlik index.html\'de var, betikler doğru sırada', () => {
  const html = fs.readFileSync(path.join(KOK, 'index.html'), 'utf8');
  const kimlikler = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.strictEqual(new Set(kimlikler).size, kimlikler.length, 'aynı kimlik iki kez');
  for (const ad of ['masa.js', 'anahtar.js']) {
    const js = fs.readFileSync(path.join(KOK, 'kabuk', ad), 'utf8');
    for (const [, id] of js.matchAll(/\$\('([A-Za-z]+)'\)/g)) assert.ok(kimlikler.includes(id), `${ad}: ${id}`);
  }
  const yer = (ad) => { const i = html.indexOf(`<script src="kabuk/${ad}"`); assert.ok(i > 0, ad); return i; };
  assert.ok(yer('makine-cekirdek.js') < yer('masa-cekirdek.js'), 'masa çekirdeği belge türlerini kullanır');
  for (const once of ['simgeler.js', 'masa-cekirdek.js', 'onay.js', 'makine.js']) assert.ok(yer(once) < yer('masa.js'), once);
  assert.ok(yer('masa.js') < yer('kabuk.js') && yer('masa.js') < yer('anahtar.js'));
});

test('uygulamaların yönlendirdiği "Veri bağlantısı" ana ekranda duruyor', () => {
  const html = fs.readFileSync(path.join(KOK, 'index.html'), 'utf8');
  const bolum = html.slice(html.indexOf('id="veriBaglantisi"'));
  assert.match(bolum, /<summary><h2>Veri bağlantısı<\/h2>/);
  assert.ok(bolum.indexOf('id="anGiris"') > 0 && bolum.indexOf('id="drUrl"') > 0);
});

(async () => {
  for (const [ad, fn] of testler) {
    try {
      await fn();
      gecen += 1;
      console.log(`✔ ${ad}`);
    } catch (e) {
      console.error(`✖ ${ad}\n${e.stack}`);
    }
  }
  console.log(`\n${gecen}/${testler.length} test geçti`);
  if (gecen !== testler.length) process.exit(1);
})();
