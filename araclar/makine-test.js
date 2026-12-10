/* DOCX Makine sayfası çekirdeğinin testi (kabuk/makine-cekirdek.js). Çalıştırma: node araclar/makine-test.js
   Örnek adlar geneldir (depo herkese açık): ORNEK, FIRMA, makine modelleri. */
'use strict';

const assert = require('assert');
const path = require('path');
const C = require(path.join(__dirname, '..', 'kabuk', 'makine-cekirdek.js'));

let gecen = 0;
const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

test('seri numarası: 7 hane, başka rakama bitişik olmayan', () => {
  assert.strictEqual(C.seriBul('1234567-ORNEK-KBN 2B 1650'), '1234567');
  assert.strictEqual(C.seriBul('SEMA KBN 1B 1500-ORNEK-7654321.pdf'), '7654321');
  assert.strictEqual(C.seriBul('2345678 KBN1B ELEKTRIK.pdf'), '2345678');
  assert.strictEqual(C.seriBul('KBN 2B 1650'), null);
  assert.strictEqual(C.seriBul('20260101-120000'), null, '8 haneli tarih seri değildir');
  assert.strictEqual(C.seriBul('123456'), null);
});

test('firma kodu: büyük harf, İngilizce harf, yalnız harf/rakam, en çok 6', () => {
  assert.strictEqual(C.firmaKodu('ORNEKFIRMA GmbH'), 'ORNEKF');
  assert.strictEqual(C.firmaKodu('ORNEKF.GMBH'), 'ORNEKF');
  assert.strictEqual(C.firmaKodu('çiğdem'), 'CIGDEM');
  assert.strictEqual(C.firmaKodu('Öz Şahin'), 'OZSAHI');
  assert.strictEqual(C.firmaKodu('ırmak'), 'IRMAK');
  assert.strictEqual(C.firmaKodu('FIRMA'), 'FIRMA');
  assert.strictEqual(C.firmaKodu(''), '');
  assert.strictEqual(C.firmaKodu(null), '');
  assert.strictEqual(C.FIRMA_EN, 6);
});

test('makinenin firması: eski yazımlar aynı koda düşer', () => {
  const k = (uygulama, yol) => ({ uygulama, yol, uzak: true });
  const ms = C.topla([
    k('bomx', 'BOM/projeler/1234567-ORNEKFIRMA-MAKINE 1/proje.json'),
    k('ppx', 'P&ID/projects/1234567-ORNEKF-MAKINE 1/pid/cizim.json'),
    k('rax', 'projects/1234567-Ornekf-MAKINE 1/00-proje.md')
  ]);
  assert.strictEqual(ms.length, 1);
  assert.strictEqual(ms[0].firma, 'ORNEKF');
  assert.strictEqual(C.makineAdi(ms[0]), '1234567-ORNEKF-MAKINE 1');
});

test('klasör adı: firma ve model; LVD sıra eki modelden atılır', () => {
  assert.deepStrictEqual(C.adCoz('1234567-ORNEK-KBN 2B 1650'), { firma: 'ORNEK', model: 'KBN 2B 1650' });
  assert.deepStrictEqual(C.adCoz('1234567-ORNEK-KBN 2B 1650-01', true), { firma: 'ORNEK', model: 'KBN 2B 1650' });
  assert.deepStrictEqual(C.adCoz('1234567-ORNEK-KBN 2B 1650-01'), { firma: 'ORNEK', model: 'KBN 2B 1650-01' });
  assert.deepStrictEqual(C.adCoz('1234567.json'), { firma: '', model: '' });
});

test('yol kuralları: her uygulamanın belgesi ve açılış adresi', () => {
  const e = (u, y) => C.eslestir(u, y);
  const bom = e('bomx', 'BOM/projeler/1234567-ORNEK-KBN 2B 1650/proje.json');
  assert.strictEqual(bom.tur, 'bom');
  assert.strictEqual(bom.seri, '1234567');
  assert.deepStrictEqual(bom.ac, { arama: '?proje=1234567-ORNEK-KBN%202B%201650' });

  assert.strictEqual(e('ppx', 'P&ID/projects/1234567-ORNEK-KBN 2B 1650/pid/cizim.json').tur, 'pid');
  assert.deepStrictEqual(e('ppx', 'PNOMATIK/projects/1234567-ORNEK-KBN 2B 1650/pnomatik/cizim.json').ac,
    { hash: '#ac=pnomatik&proje=1234567-ORNEK-KBN%202B%201650' });
  assert.strictEqual(new URLSearchParams(e('ppx', 'P&ID/projects/1234567-ORNEK & CO-KBN/pid/cizim.json').ac.hash.slice(1)).get('proje'),
    '1234567-ORNEK & CO-KBN', 'adres parçasından aynen geri okunur');
  assert.strictEqual(e('ppx', 'P&ID/projects/1234567-ORNEK-KBN 2B 1650/proje.json'), null, 'çizimsiz proje belge değildir');
  assert.strictEqual(e('ppx', 'ML/kayitlar/1234567.json').tur, 'kodlar');
  assert.strictEqual(e('ppx', 'ML/kayitlar/kodlar.json'), null);

  const risk = e('rax', 'projects/1234567-ORNEK-KBN 2B 1650/00-proje.md');
  assert.strictEqual(risk.tur, 'risk');
  assert.deepStrictEqual(risk.ac, { arama: `?ac=${encodeURIComponent('projects/1234567-ORNEK-KBN 2B 1650')}` });
  assert.strictEqual(e('rax', 'projects/_sablon-1234567/00-proje.md'), null, '_ ile başlayan klasör proje değildir');
  assert.strictEqual(e('rax', 'projects/1234567-ORNEK-KBN 2B 1650/foto/a.md'), null);
  const birim = e('rax', 'models/KBN/KBN 2B/raporlar/1234567-ORNEK/00-proje.md');
  assert.strictEqual(birim.tur, 'risk');
  assert.strictEqual(birim.anahtar, 'models/KBN/KBN 2B/raporlar/1234567-ORNEK');
  assert.deepStrictEqual(birim.ac, { arama: `?ac=${encodeURIComponent('models/KBN/KBN 2B/raporlar/1234567-ORNEK')}` });
  const lvd = e('rax', 'lvd/1234567-ORNEK-KBN 2B 1650-01/lvd.md');
  assert.strictEqual(lvd.model, 'KBN 2B 1650');
  assert.deepStrictEqual(lvd.ac, { arama: `?lvd=${encodeURIComponent('lvd/1234567-ORNEK-KBN 2B 1650-01')}` });

  assert.deepStrictEqual(e('warrantyx', 'belgeler/1234567.json').ac, { hash: '#/belge/1234567' });
  assert.deepStrictEqual(e('warrantyx', 'ce/1234567.json').ac, { hash: '#/ce/1234567' });
  assert.strictEqual(e('warrantyx', 'imzalar/1234567.png'), null);

  const pano = e('electricx', 'KUTU/projeler/1234567-ORNEK-KBN 2B 1650/1234567.html');
  assert.strictEqual(pano.tur, 'pano');
  assert.deepStrictEqual(pano.ac, { hash: '#kutu/p/1234567-ORNEK-KBN%202B%201650' });
  assert.strictEqual(e('electricx', 'ETIKET/projeler/Yedekler/1234567__20260101-120000.json'), null, 'yedekler belge değildir');
  assert.deepStrictEqual(e('electricx', 'ETIKET/projeler/1234567-ORNEK-KBN_2B.panoetiket.json').ac, { hash: '#etiket/p/1234567-ORNEK-KBN_2B.panoetiket' });
  const sema = e('electricx', 'SEMA/projeler/1234567-ORNEK-KBN 2B 1650/kaynak/1234567-ORNEK-KBN 2B 1650 ELECTRICAL SCHEMATIC.pdf');
  assert.strictEqual(sema.tur, 'sema');
  assert.strictEqual(sema.ad, '1234567-ORNEK-KBN 2B 1650');
  assert.strictEqual(sema.model, 'KBN 2B 1650');
  assert.deepStrictEqual(sema.ac, { hash: '#sema/p/1234567-ORNEK-KBN%202B%201650' });
  assert.strictEqual(e('electricx', 'SEMA/projeler/1234567-ORNEK-KBN 2B 1650/proje.json').tur, 'sema');
  assert.strictEqual(e('electricx', 'ES/SEMA KBN 1B 1500-ORNEK-1234567.pdf'), null, 'ES/ yalnız şablonlar');
  assert.strictEqual(e('electricx', 'SEMA/hafiza/q00.json'), null);

  assert.deepStrictEqual(e('layoutx', 'projects/1234567-ORNEK-KBN 2B 1650/1234567-ornek-kbn-2b-1650-layout-veri.json').ac,
    { arama: '?p=1234567-ORNEK-KBN%202B%201650' });
  assert.strictEqual(e('layoutx', 'projects/KBN 2B 1650/kbn-2b-1650-layout-veri.json'), null, 'şablonun serisi yok');
  assert.strictEqual(e('layoutx', 'projects/1234567-ORNEK-KBN 2B 1650/x-layout-veri.json.catisma-20260101-120000'), null);

  assert.deepStrictEqual(e('documentx', 'projects/1234567-ORNEK-KBN 2B 1650/').ac, { dx: 'proje:1234567-ORNEK-KBN 2B 1650' });
  assert.strictEqual(e('bilinmeyen', 'projects/1234567/'), null);
});

test('birleştirme: yerelde silinen ve başka cihazda silinen dosya görünmez', () => {
  const yerel = new Map([
    ['a', { tabanli: true }],
    ['b', { silindi: true, tabanli: true }],
    ['c', { tabanli: true }],
    ['d', { bekliyor: true }],
    ['e', { tabanli: true, bekliyor: true }]
  ]);
  const uzak = new Map([['a', { sha: '1' }], ['b', { sha: '2' }], ['f', { sha: '3', boyut: 9 }]]);
  const r = C.birlestir('bomx', yerel, uzak);
  const yollar = r.map((x) => x.yol).sort();
  // c: eşitlenmiş, değişmemiş ama depoda yok → başka cihazda silindi · e: depoda yok ama bu cihazda değişti → kalır
  assert.deepStrictEqual(yollar, ['a', 'd', 'e', 'f']);
  assert.strictEqual(r.find((x) => x.yol === 'f').boyut, 9);
  assert.strictEqual(r.find((x) => x.yol === 'd').bekliyor, true);
  // Depo okunamadıysa yalnız yerel silme düşer
  assert.deepStrictEqual(C.birlestir('bomx', yerel, null).map((x) => x.yol).sort(), ['a', 'c', 'd', 'e']);
});

test('toplama: belgeler seriye göre makineye, makine adı oylamayla', () => {
  const k = (uygulama, yol, ek) => Object.assign({ uygulama, yol, uzak: true }, ek || {});
  const makineler = C.topla([
    k('bomx', 'BOM/projeler/1234567-ORNEK-KBN 2B 1650/proje.json', { zaman: 100 }),
    k('ppx', 'P&ID/projects/1234567-ORNEK-KBN 2B PS DS OTO 1650/pid/cizim.json'),
    k('ppx', 'PNOMATIK/projects/1234567-ORNEK-KBN 2B 1650/pnomatik/cizim.json', { yerel: true, uzak: false, bekliyor: true, zaman: 300 }),
    k('rax', 'projects/1234567-ORNEK-KBN 2B 1650/00-proje.md'),
    k('rax', 'projects/1234567-ORNEK-KBN 2B 1650/01-bolum.md'),
    k('electricx', 'KUTU/projeler/1234567-ORNEKM-KBN 2B 1650/proje.json'),
    k('electricx', 'KUTU/projeler/1234567-ORNEKM-KBN 2B 1650/1234567.html'),
    k('warrantyx', 'belgeler/7654321.json', { yerel: true, icerik: { model: 'LYM 1150', musteri: 'FIRMA A.Ş.' } }),
    k('electricx', 'SEMA/projeler/7654321 LYM ELEKTRIK/proje.json'),
    k('bomx', 'BOM/kutuphane/x.json')
  ]);
  assert.strictEqual(makineler.length, 2);
  const m = makineler.find((x) => x.seri === '1234567');
  assert.strictEqual(m.model, 'KBN 2B 1650', 'çoğunluğun yazdığı model');
  assert.strictEqual(m.firma, 'ORNEK');
  assert.deepStrictEqual(m.belgeler.map((b) => b.tur), ['pid', 'pnomatik', 'bom', 'pano', 'risk'], 'tür sırası');
  assert.strictEqual(m.belgeler.find((b) => b.tur === 'risk').dosyalar.length, 2, 'aynı klasörün dosyaları tek belge');
  assert.strictEqual(m.belgeler.find((b) => b.tur === 'pano').dosyalar.length, 2);
  assert.strictEqual(m.bekleyen, 1);
  assert.strictEqual(m.son, 300);
  const w = makineler.find((x) => x.seri === '7654321');
  assert.strictEqual(w.model, 'LYM 1150', 'klasör adı yoksa dosyanın içinden');
  assert.strictEqual(w.firma, 'FIRMAA', 'içerikteki tam ad da firma koduna döner');
  assert.deepStrictEqual(w.turler, ['sema', 'garanti']);
});

test('sıralama ve arama', () => {
  const ms = [
    { seri: '1000001', model: 'KBN 1B', firma: 'ORNEK', belgeler: [], son: 0 },
    { seri: '2000002', model: 'LYM 1150', firma: 'FIRMA', belgeler: [], son: 50 },
    { seri: '3000003', model: 'KBN 2B', firma: 'ORNEK', belgeler: [{ ad: 'x', tur: 'bom' }], son: 0 }
  ];
  assert.deepStrictEqual(C.sirala(ms, 'son').map((m) => m.seri), ['2000002', '3000003', '1000001']);
  assert.deepStrictEqual(C.sirala(ms, 'seri').map((m) => m.seri), ['3000003', '2000002', '1000001']);
  assert.deepStrictEqual(C.ara(ms, 'kbn ornek').map((m) => m.seri), ['1000001', '3000003']);
  assert.deepStrictEqual(C.ara(ms, '20000').map((m) => m.seri), ['2000002']);
  assert.deepStrictEqual(C.ara(ms, 'malzeme').map((m) => m.seri), ['3000003'], 'belge türü adıyla');
  assert.strictEqual(C.ara(ms, '  ').length, 3);
});

test('içerik: garanti/CE müşteri, makine kodu firma alanı', () => {
  assert.deepStrictEqual(C.icerikCoz({ model: ' KBN  2B ', musteri: 'ORNEK' }), { model: 'KBN 2B', firma: 'ORNEK' });
  assert.deepStrictEqual(C.icerikCoz({ model: '', firma: 'FIRMA' }), { model: '', firma: 'FIRMA' });
  assert.strictEqual(C.icerikCoz({ kodlar: [] }), null);
  assert.strictEqual(C.icerikCoz(null), null);
  assert.ok(C.icerikOkunur('warrantyx', 'ce/1234567.json'));
  assert.ok(!C.icerikOkunur('bomx', 'BOM/projeler/1234567-ORNEK-KBN/proje.json'));
});

test('her kural bilinen bir türe, her tür bir uygulamaya bağlı', () => {
  for (const k of C.KURALLAR) assert.ok(C.TUR.has(k.tur), k.tur);
  for (const t of C.TURLER) {
    assert.ok(C.GRUPLAR.includes(t.grup), t.id);
    assert.ok(C.KURALLAR.some((k) => k.tur === t.id && k.uygulama === t.uygulama), `${t.id} kuralı yok`);
  }
});

test('Toplu PDF: ortak ad, klasör, plan; sayfası olan her türün dosyası var', () => {
  const fs = require('fs');
  const path = require('path');
  const kok = path.join(__dirname, '..');
  const m = C.topla([
    { uygulama: 'rax', yol: 'projects/1234567-FIRMA-MAKINE 1/rapor.md' },
    { uygulama: 'rax', yol: 'lvd/1234567-FIRMA-MAKINE 1/lvd.md' },
    { uygulama: 'rax', yol: 'lvd/1234567-FIRMA-MAKINE 1-01/lvd.md' },
    { uygulama: 'electricx', yol: 'SEMA/projeler/1234567-FIRMA-MAKINE 1/proje.json' },
    { uygulama: 'layoutx', yol: 'projects/1234567-FIRMA-MAKINE 1/x-layout-veri.json' },
    { uygulama: 'ppx', yol: 'ML/kayitlar/1234567.json' }
  ])[0];
  assert.strictEqual(C.makineAdi(m), '1234567-FIRMA-MAKINE 1');
  assert.strictEqual(C.topluKlasorAdi(m), '1234567-FIRMA-MAKINE 1 TECHNICAL DOCUMENTS');
  assert.strictEqual(C.dosyaTemizle('a/b: c?. '), 'a-b- c-');
  const plan = C.topluPlan(m);
  assert.deepStrictEqual(plan.filter((p) => p.dosya).map((p) => p.dosya), [
    '1234567-FIRMA-MAKINE 1 INSTALLATION LAYOUT.pdf',
    '1234567-FIRMA-MAKINE 1 ELECTRICAL SCHEMATIC.pdf',
    '1234567-FIRMA-MAKINE 1 RISK ASSESSMENT REPORT.pdf',
    '1234567-FIRMA-MAKINE 1 LVD TEST REPORT.pdf',
    '1234567-FIRMA-MAKINE 1 LVD TEST REPORT (2).pdf'
  ]);
  assert.deepStrictEqual(plan.filter((p) => p.yok).map((p) => p.tur.id), [], 'LayoutX dahil her belge üretilir');
  assert.strictEqual(plan[0].sayfa, 'apps/layoutx/index.html');
  assert.ok(!plan.some((p) => p.tur.id === 'kodlar'), 'makine kodlarının PDF\'i yok');
  for (const t of C.TURLER) {
    if (t.pdfSayfa) assert.ok(fs.existsSync(path.join(kok, t.pdfSayfa)), `${t.id}: ${t.pdfSayfa} yok`);
    if (t.pdfSayfa || t.pdfYok) assert.ok(t.pdf, `${t.id}: PDF adı yok`);
  }
});

for (const [ad, fn] of testler) {
  try {
    fn();
    gecen += 1;
    console.log(`TAMAM  ${ad}`);
  } catch (e) {
    console.error(`HATA   ${ad}\n${e.stack}`);
    process.exitCode = 1;
  }
}
console.log(`${gecen}/${testler.length} test geçti`);
