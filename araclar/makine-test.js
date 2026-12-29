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
  const yan = { uygulama: 'ppx', tur: 'pid', ad: '1234567-ORNEK-KBN 2B 1650', anahtar: '1234567-ORNEK-KBN 2B 1650', yan: true };
  assert.deepStrictEqual(e('ppx', 'P&ID/projects/1234567-ORNEK-KBN 2B 1650/proje.json'), yan, 'antet: çizimin yan dosyası');
  assert.deepStrictEqual(e('ppx', 'PNOMATIK/projects/1234567-ORNEK-KBN 2B 1650/proje.json'), { ...yan, tur: 'pnomatik' });
  assert.strictEqual(e('ppx', 'P&ID/projects/1234567-ORNEK-KBN 2B 1650/pid/cikti/a.pdf'), null, 'çıktı belgenin parçası değildir');
  assert.ok(C.yanMi('ppx', 'P&ID/projects/x/proje.json') && !C.yanMi('ppx', 'P&ID/projects/1234567-X-Y/pid/cizim.json') && !C.yanMi('bomx', 'BOM/projeler/1234567-X-Y/proje.json'));
  assert.strictEqual(e('ppx', 'ML/kayitlar/1234567.json').tur, 'kodlar');
  assert.deepStrictEqual(e('ppx', 'ML/kayitlar/1234567.json').ac, { hash: '#ac=pid&makine=1234567' }, 'makinenin kendi kaydı açılır');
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

test('standart paket: klasörü düz modeldir; layout klasörü makinenin de olabilir, içindeki seri numarası esastır', () => {
  const e = C.eslestir;
  const p = e('rax', 'projects/KBN 1B P OTO 1350/00-proje.md');
  assert.deepStrictEqual([p.seri, p.firma, p.model, p.paket], ['KBN 1B P OTO 1350', '', '', true]);
  for (const ad of ['kbn-1b', 'KBN', 'README', 'YARIM-KBN 1B 1350', 'KBN 1B 1350 kopya']) assert.strictEqual(e('rax', `projects/${ad}/00-proje.md`), null, ad);
  assert.strictEqual(e('warrantyx', 'ce/KBN 1B 1350.json'), null, 'CE ve garanti belgesi pakette yoktur');
  const yol = 'projects/KBN 2B 1650/a-layout-veri.json';
  assert.strictEqual(e('layoutx', yol), null, 'içi okunmadan karar verilmez');
  assert.ok(C.seriIcerikGerekir('layoutx', yol));
  assert.deepStrictEqual([e('layoutx', yol, { makine: { seri_no: '1234567' } }).seri, e('layoutx', yol, { makine: { seri_no: 'KBN-2B-1650' } }).seri], ['1234567', 'KBN 2B 1650']);
  assert.strictEqual(C.paketTanimi('docx', 'paketler/KBN 1B P OTO 1350.json'), 'KBN 1B P OTO 1350');
  assert.strictEqual(C.paketTanimi('docx', 'paketler/not.json'), null);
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

test('antet (proje.json) P&ID ve pnömatiğin parçasıdır: değişince belge değişir, tek başına belge değildir', () => {
  const k = (yol, ek) => Object.assign({ uygulama: 'ppx', yol, uzak: true, sha: 'c', zaman: 100 }, ek || {});
  const PID = 'P&ID/projects/1234567-ORNEK-KBN 2B 1650';
  const PNO = 'PNOMATIK/projects/1234567-ORNEK-KBN 2B 1650';
  const antet = k(`${PID}/proje.json`, { sha: 'a', bekliyor: true, zaman: 300, yerel: true });
  for (const sira of [[antet, k(`${PID}/pid/cizim.json`)], [k(`${PID}/pid/cizim.json`), antet]]) {
    const [m] = C.topla([...sira, k(`${PNO}/pnomatik/cizim.json`), k(`${PNO}/proje.json`)]);
    const [pid, pno] = m.belgeler;
    assert.deepStrictEqual(m.belgeler.map((b) => b.tur), ['pid', 'pnomatik']);
    assert.deepStrictEqual(pid.dosyalar.map((f) => [f.yol, f.sha]), [[`${PID}/pid/cizim.json`, 'c'], [`${PID}/proje.json`, 'a']], 'önce belgenin kendisi');
    assert.deepStrictEqual([pid.bekliyor, pid.zaman, pno.bekliyor, pno.zaman], [true, 300, false, 100], 'yalnız anteti değişen belge gönderilmemiştir');
    assert.strictEqual(m.bekleyen, 1);
  }
  assert.deepStrictEqual(C.topla([antet]), [], 'çizimi olmayan proje listeye girmez');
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

test('gruplama: firmaya ve modele göre', () => {
  const D = require(path.join(__dirname, '..', 'kabuk', 'denetim-cekirdek.js'));
  const ms = [
    { seri: '1000001', model: 'KBN 1B P DS OTO 1850', firma: 'ORNEK', belgeler: [], son: 10 },
    { seri: '2000002', model: 'KBN 1B E DN 1850', firma: 'FIRMA', belgeler: [], son: 20 },
    { seri: '3000003', model: 'LYM 950', firma: 'ORNEK', belgeler: [], son: 5 },
    { seri: '4000004', model: '', firma: '', belgeler: [], son: 1 }
  ];
  const f = C.grupla(ms, 'firma');
  assert.deepStrictEqual(f.map((g) => [g.anahtar, g.makineler.map((m) => m.seri)]),
    [['FIRMA', ['2000002']], ['ORNEK', ['1000001', '3000003']], ['', ['4000004']]], 'ada göre, adsız en sonda');
  assert.deepStrictEqual(f[1].cesitler, ['KBN 1B P DS OTO 1850', 'LYM 950'], 'firmada modeller');
  assert.strictEqual(f[1].son, 10);
  const m = C.grupla(ms, 'model', D.modelOzu);
  assert.deepStrictEqual(m.map((g) => g.anahtar), ['KBN 1B 1850', 'LYM 950', ''], 'seçenek kelimeleri yok sayılır');
  assert.deepStrictEqual(m[0].cesitler, ['FIRMA', 'ORNEK'], 'modelde firmalar');
  assert.deepStrictEqual(m[0].yazimlar, ['KBN 1B E DN 1850', 'KBN 1B P DS OTO 1850']);
  assert.deepStrictEqual(C.grupla(ms, 'model').map((g) => g.anahtar)[0], 'KBN 1B E DN 1850', 'modelOzu yoksa modelin kendisi');
});

test('kart resmi: LayoutX görünüşü, yoksa aynı modelden', () => {
  const D = require(path.join(__dirname, '..', 'kabuk', 'denetim-cekirdek.js'));
  assert.ok(C.gorunumMu('layoutx', 'projects/1000001-ORNEK-KBN 1B 1850/views/view_iso.png'));
  assert.ok(!C.gorunumMu('layoutx', 'projects/1000001-ORNEK-KBN 1B 1850/views/view_top.png'));
  assert.ok(!C.gorunumMu('bomx', 'projects/x/views/view_iso.png'));
  const lay = (seri, klasor) => ({ uygulama: 'layoutx', tur: 'layout', dosyalar: [{ yol: `projects/${klasor}/${klasor.toLowerCase()}-layout-veri.json` }] });
  const ms = [
    { seri: '1000001', model: 'KBN 1B P DS OTO 1850', belgeler: [lay('1000001', '1000001-ORNEK-KBN 1B 1850')] },
    { seri: '2000002', model: 'KBN 1B E DN 1850', belgeler: [{ uygulama: 'bomx', tur: 'bom', dosyalar: [{ yol: 'BOM/projeler/x/proje.json' }] }] },
    { seri: '3000003', model: 'LYM 950', belgeler: [lay('3000003', 'KBN 2B 1650')] }
  ];
  assert.strictEqual(C.gorunumYolu(ms[0]), 'projects/1000001-ORNEK-KBN 1B 1850/views/view_iso.png');
  assert.strictEqual(C.gorunumYolu(ms[1]), null);
  const varolan = new Set(['projects/1000001-ORNEK-KBN 1B 1850/views/view_iso.png']);
  const r = C.kartResimleri(ms, (y) => varolan.has(y), D.modelOzu);
  assert.deepStrictEqual(r.get('1000001'), { yol: 'projects/1000001-ORNEK-KBN 1B 1850/views/view_iso.png', ornek: false, kaynakSeri: '1000001' });
  assert.deepStrictEqual(r.get('2000002'), { yol: 'projects/1000001-ORNEK-KBN 1B 1850/views/view_iso.png', ornek: true, kaynakSeri: '1000001', benzer: 'model' }, 'aynı model');
  assert.strictEqual(r.has('3000003'), false, 'görünüş dosyası yoksa resim yok');

  // Aynı model yoksa aynı seri (aile + bölme), o da yoksa aynı aile; aynı basamakta boyutu en yakın olan
  const v = (k) => `projects/${k}/views/view_iso.png`;
  const ms2 = [
    { seri: '1100001', model: 'KBN 1B 1500', belgeler: [lay('', 'A-KBN 1B 1500')] },
    { seri: '1100002', model: 'KBN 2B 1650', belgeler: [lay('', 'B-KBN 2B 1650')] },
    { seri: '1100003', model: 'KBN 2B 1350', belgeler: [lay('', 'C-KBN 2B 1350')] },
    { seri: '1100004', model: 'LYM 950', belgeler: [lay('', 'D-LYM 950')] },
    { seri: '2200001', model: 'KBN 1B P OTO 2050', belgeler: [] },
    { seri: '2200002', model: 'KBN 2B 1500', belgeler: [] },
    { seri: '2200003', model: 'KBN 3B 1850', belgeler: [] },
    { seri: '2200004', model: 'LYM', belgeler: [] },
    { seri: '2200005', model: 'VDL 2B 900', belgeler: [] },
    { seri: '2200006', model: '', belgeler: [] }
  ];
  const var2 = new Set(['A-KBN 1B 1500', 'B-KBN 2B 1650', 'C-KBN 2B 1350', 'D-LYM 950'].map(v));
  const r2 = C.kartResimleri(ms2, (y) => var2.has(y), D.modelOzu);
  const ozet = (s) => r2.has(s) ? `${r2.get(s).kaynakSeri}/${r2.get(s).benzer}` : null;
  assert.strictEqual(ozet('2200001'), '1100001/seri', 'KBN 1B 2050 → KBN 1B');
  assert.strictEqual(ozet('2200002'), '1100002/seri', 'KBN 2B 1500 → 1350 ve 1650 eşit uzaklıkta, küçük seri no');
  assert.strictEqual(ozet('2200003'), '1100002/aile', 'KBN 3B 1850 → KBN ailesinde en yakın boy (1650)');
  assert.strictEqual(ozet('2200004'), '1100004/seri', 'yalnız aile adı (LYM) → LYM 950');
  assert.strictEqual(ozet('2200005'), null, 'ailede görünüş yoksa resim yok');
  assert.strictEqual(ozet('2200006'), null, 'model yazılmamışsa ve seri öneki bilinmiyorsa resim yok');

  // Seri numarası öneki: 0226… → LYM, 032… → KBN 1B (yalnız başka yoldan resim çıkmazsa)
  const r3 = C.kartResimleri([...ms2, { seri: '0226001', model: '', belgeler: [] }, { seri: '0326001', model: '', belgeler: [] }, { seri: '0326002', model: 'KBN 2B 1650', belgeler: [] }], (y) => var2.has(y), D.modelOzu);
  assert.deepStrictEqual(r3.get('0226001'), { yol: v('D-LYM 950'), ornek: true, kaynakSeri: '1100004', benzer: 'tahmin', tahmin: 'LYM' });
  assert.strictEqual(r3.get('0326001').kaynakSeri, '1100001', '032… → KBN 1B');
  assert.strictEqual(r3.get('0326002').benzer, 'model', 'modeli yazılıysa önek kullanılmaz');
  const r4 = C.kartResimleri([...ms2, { seri: '0426001', model: '', belgeler: [] }, { seri: '0426002', model: '', belgeler: [] }, { seri: '1000009', model: 'VDL 1B 900', belgeler: [lay('', 'E-VDL 2B 900')] }].filter((m) => m.seri !== '0426002'), (y) => var2.has(y), D.modelOzu);
  assert.strictEqual(r4.has('0426001'), false, '042… → VDL, yoksa KNV; ikisinin de görünüşü yoksa resim yok');
  var2.add(v('E-VDL 2B 900'));
  const r5 = C.kartResimleri([{ seri: '0426001', model: '', belgeler: [] }, { seri: '1000009', model: 'VDL 1B 900', belgeler: [lay('', 'E-VDL 2B 900')] }], (y) => var2.has(y), D.modelOzu);
  assert.deepStrictEqual([r5.get('0426001').tahmin, r5.get('0426001').kaynakSeri], ['VDL', '1000009'], '042… → VDL görünüşü');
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
