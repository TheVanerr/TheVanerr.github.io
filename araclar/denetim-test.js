/* DOCX tutarlılık denetiminin testi (kabuk/denetim-cekirdek.js, kabuk/denetim-belgeler.js). Çalıştırma: node araclar/denetim-test.js
   Örnekler geneldir (depo herkese açık): seri 1234567, müşteri ORNEK; belgeler bellekte kurulur. */
'use strict';

const assert = require('assert');
const path = require('path');
const C = require(path.join(__dirname, '..', 'kabuk', 'denetim-cekirdek.js'));
const D = require(path.join(__dirname, '..', 'kabuk', 'denetim-belgeler.js'));

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);
const d = (s, b) => C.olculer(s, b).map((x) => [x.tur, +x.min.toFixed(4), +x.max.toFixed(4)]);

/* ─── Sayılar, birimler, etiketler ──────────────────────── */

test('sayılar: ondalık virgül, binlik nokta, aralık', () => {
  assert.strictEqual(C.sayi('25,16'), 25.16);
  assert.strictEqual(C.sayi('1.500'), 1500);
  assert.strictEqual(C.sayi('0.85'), 0.85);
  assert.strictEqual(C.sayi('3464.4'), 3464.4);
  assert.deepStrictEqual(d('3P/N/PE 380–415 V 50 Hz'), [['V', 380, 415], ['Hz', 50, 50]]);
  assert.deepStrictEqual(d('+5 … +40 °C'), [['°C', 5, 40]]);
  assert.deepStrictEqual(d('380–400 V AC, 50/60 Hz'), [['V', 380, 400], ['Hz', 50, 60]]);
});

test('birimler temel birime çevrilir; çarpan ve harfe bitişik sayı değer değildir', () => {
  assert.deepStrictEqual(d('0,5 MPa'), [['bar', 5, 5]]);
  assert.deepStrictEqual(d('REZİSTANS 8250W'), [['kW', 8.25, 8.25]]);
  assert.deepStrictEqual(d('4 HP (3 kW)'), [['kW', 2.9828, 2.9828], ['kW', 3, 3]]);
  assert.deepStrictEqual(d('2 × 8,25 kW = 16,5 kW'), [['kW', 8.25, 8.25], ['kW', 16.5, 16.5]]);
  assert.deepStrictEqual(d('Pako 3×63 A'), [['A', 63, 63]]);
  assert.deepStrictEqual(d('VFD004EL21W-1 (0,4 kW)'), [['kW', 0.4, 0.4]], '"EL21W" güç değildir');
  assert.deepStrictEqual(d('24VDC'), [['V', 24, 24]]);
  assert.deepStrictEqual(d('≥ 26', 'A'), [['A', 26, 26]], 'birimsiz değer etiketin biriminden');
  assert.deepStrictEqual(d('72 – 78', 'dB(A)'), [['dB(A)', 72, 78]]);
});

test('ölçüler, faz, IP, yıl, tarih', () => {
  assert.deepStrictEqual(C.boyutlar('2300 × 2000 × 2520 mm'), [[2300, 2000, 2520]]);
  assert.deepStrictEqual(C.boyutlar('3415 × 1818 × 2581', 'mm'), [[3415, 1818, 2581]]);
  assert.deepStrictEqual(C.boyutlar('710x710 mm'), []);
  assert.strictEqual(C.faz('3P/N/PE 400 V'), 3);
  assert.strictEqual(C.faz('3P+N+PE'), 3);
  assert.strictEqual(C.faz('1~ 220 V'), 1);
  assert.strictEqual(C.faz('230 V tek faz girişli'), 1);
  assert.strictEqual(C.ipBul('Pano IP 55'), 'IP55');
  assert.strictEqual(C.yilBul('üretim yılı 2026 (isim plakası)'), 2026);
  assert.strictEqual(C.tarihBul('04.11.2026'), '2026-11-04');
  assert.strictEqual(C.tarihBul('2026-11-05'), '2026-11-05');
});

test('etiket → konu: bileşik etiket, dışlama, bölüm bağlamı', () => {
  assert.deepStrictEqual(C.etiketKonulari('Toplam güç / Akım'), ['guc', 'akim-anma']);
  assert.deepStrictEqual(C.etiketKonulari('Tank hacmi · maks. sepet yükü'), ['tank', 'yuk']);
  assert.deepStrictEqual(C.etiketKonulari('Ana şalter tipi ve anma akımı'), ['ana-salter']);
  assert.deepStrictEqual(C.etiketKonulari('Besleme gerilimi ve frekansı'), ['besleme']);
  assert.deepStrictEqual(C.etiketKonulari('Besleme kablosu kesiti'), []);
  assert.deepStrictEqual(C.etiketKonulari('Yıkama sepeti ağırlığı — boş (kg)'), []);
  assert.deepStrictEqual(C.etiketKonulari('Yıkama pompası sayısı (adet)'), []);
  assert.deepStrictEqual(C.etiketKonulari('Valf çalışma basıncı aralığı (bar)'), []);
  assert.deepStrictEqual(C.etiketKonulari('Çalışma sıcaklığı'), ['sicaklik']);
  assert.deepStrictEqual(C.etiketKonulari('Çalışma sıcaklığı min / max (°C)', 'ORTAM_KOSULLARI'), [], 'ortam koşulları bloğunda');
  assert.strictEqual(C.etiketBirimi('Ses basınç seviyesi — operatör konumu (dB(A))'), 'dB(A)');
  assert.strictEqual(C.etiketBirimi('Gövde genişliği (mm)'), 'mm');
});

test('etiket + değer → olgular (konunun birimindeki sayılar)', () => {
  const o = (e, v, b) => C.etiketOlgulari(e, v, { belge: 'x' }, b).map((x) => [x.konu, x.degerler ? x.degerler.map((y) => y.min) : x.boyutlar || x.metin]);
  assert.deepStrictEqual(o('Toplam güç / Akım', '11 kW / 25 A'), [['guc', [11]], ['akim-anma', [25]]]);
  assert.deepStrictEqual(o('Dış ölçüler · ağırlık', '2300 × 2000 × 2520 mm · ≈ 1200 kg boş, dolu ≈ 1800 kg'), [['agirlik', [1200]], ['olcu', [[2300, 2000, 2520]]]]);
  assert.deepStrictEqual(o('Dış ölçüler (U × G × Y)', '1400 × 950 × 1250 mm (kapak kapalı) · 1400 × 1300 × 1650 mm (kapak 45° açık)'), [['olcu', [[1400, 950, 1250], [1400, 1300, 1650]]]]);
  assert.deepStrictEqual(o('Besleme gerilimi ve frekansı', '380 V, 50 Hz, 3 faz'), [['gerilim', [380]], ['frekans', [50]], ['faz', [3]]]);
  assert.deepStrictEqual(o('Faz sayısı', '3'), [['faz', [3]]]);
  assert.deepStrictEqual(o('Besleme gerilimi (V)', '380'), [['gerilim', [380]]]);
  assert.deepStrictEqual(o('Elektrik panosu koruma sınıfı (IP)', 'IP55'), [['ip', 'IP55']]);
  assert.deepStrictEqual(o('Taşıma arabası ağırlığı (kg)', '[EKSİK E39]'), []);
  assert.deepStrictEqual(o('Çalışma sıcaklığı', 'Tank sıvısı 0–70 °C; kurutma havası 0–120 °C'), [['sicaklik', [70]]], 'ilk değerin üst sınırı');
});

/* ─── Parça kodları ─────────────────────────────────────── */

test('parça kodları: birleştirme ve kod sayılmayanlar', () => {
  const k = (s) => C.parcaKodlari(s).sort();
  assert.deepStrictEqual(k('Pnomek DS1 A3 012, 1–12 bar'), ['DS1A3012']);
  assert.deepStrictEqual(k('GÜÇ KAYNAĞI MDR 100/24'), ['MDR10024']);
  assert.deepStrictEqual(k('24 V DC güç kaynağı MDR-100-24'), ['MDR10024']);
  assert.deepStrictEqual(k('ENTES MKS-03 faz koruma rölesi'), ['MKS03'], 'tireli yazım üretici kodu');
  assert.deepStrictEqual(k('2 adet pompa (M2, M3; K1, K2), pompa arızası (T1/T2 termik)'), [], 'şema etiketleri');
  assert.deepStrictEqual(k('2 × Omron G9SP — 20 güvenlik girişi (Si0…Si19), test çıkışları T0…T4'), ['G9SP']);
  assert.deepStrictEqual(k('EN 60204-1, 2006/42/AT, W017, PS06, SW18A, 1V1, 0B1, IP55, DN50'), [], 'standart, işaret, ML ve ISO kodları');
  assert.deepStrictEqual(k('BASINÇ ŞALTERİ 1-12 BAR 1/4" DS1A3012'), ['DS1A3012']);
  assert.deepStrictEqual(k('IŞIK BARİYERİ SF4D-H48 95CM'), ['SF4DH48']);
  assert.deepStrictEqual(k('F3SG-4RE — ışık perdesi; OSSD1 → SI4'), ['F3SG4RE']);
});

test('benzer kod: bir karakter ya da yer değiştirme (yazım hatası), farklı model değil', () => {
  assert.ok(C.benzerKod('YKL301063', 'YKL301M63'));
  assert.ok(C.benzerKod('LRK20314', 'LR2K0314'));
  assert.ok(C.benzerKod('LR2K0316', 'LR2K0314'));
  assert.ok(!C.benzerKod('L5K27MUM331', 'L5K13MUM331'));
  assert.ok(!C.benzerKod('IS10M', 'IS10E'), 'kısa kodlar');
});

test('model ve müşteri yazımları', () => {
  assert.ok(C.modelUyumlu('KBN 1B P DS OTO 1850', 'KBN 1B 1850 P DS'));
  assert.ok(C.modelUyumlu('KNV 90', 'KNV-90-7500'));
  assert.ok(!C.modelUyumlu('KBN 2B 1500', 'KBN 2B 1650'));
  assert.ok(!C.modelUyumlu('KBN 1B 1850', 'KBN 2B 1850'));
  assert.ok(C.firmaUyumlu('ORNEKF', 'ORNEKFIRMA GmbH'));
  assert.ok(C.firmaUyumlu('ÇİÇEK', 'CICEK'));
  assert.ok(C.firmaUyumlu('OFR (ORNEKFIRMA) – Almanya', 'ORNEKF'));
  assert.ok(!C.firmaUyumlu('ORNEK', 'BASKA'));
});

/* ─── Karşılaştırma ─────────────────────────────────────── */

const o = (belge, konu, ek) => Object.assign({ belge, konu, yer: konu, ham: '' }, ek);
const dg = (...v) => v.map((x) => (Array.isArray(x) ? { min: x[0], max: x[1] } : { min: x, max: x }));
const bul = (b, konu) => b.filter((x) => x.konu === konu);

test('sayısal: farklı değer çelişki, aralık ↔ tek değer fark, %3 içi küçük fark', () => {
  let b = C.karsilastir([o('a', 'guc', { degerler: dg(25) }), o('b', 'guc', { degerler: dg(23.55) })]);
  assert.strictEqual(bul(b, 'guc')[0].seviye, 'celiski');
  b = C.karsilastir([o('a', 'gerilim', { degerler: dg([380, 415]) }), o('b', 'gerilim', { degerler: dg(380) })]);
  assert.strictEqual(bul(b, 'gerilim')[0].seviye, 'fark');
  b = C.karsilastir([o('a', 'agirlik', { degerler: dg(1200) }), o('b', 'agirlik', { degerler: dg(1205) })]);
  assert.strictEqual(bul(b, 'agirlik')[0].seviye, 'fark');
  b = C.karsilastir([o('a', 'guc', { degerler: dg(25) }), o('b', 'guc', { degerler: dg(25) })]);
  assert.strictEqual(b.length, 0);
});

test('sayısal: çok değerli konularda ortak değer yeterli; belge içi tutarsızlık', () => {
  let b = C.karsilastir([o('a', 'isitici', { degerler: dg(8.25, 16.5) }), o('b', 'isitici', { degerler: dg(16.5) })]);
  assert.strictEqual(b.length, 0);
  b = C.karsilastir([o('a', 'isitici', { degerler: dg(8.25, 6) }), o('b', 'isitici', { degerler: dg(8, 11) })]);
  assert.strictEqual(bul(b, 'isitici')[0].seviye, 'celiski');
  b = C.karsilastir([o('a', 'sicaklik', { degerler: dg(70) }), o('a', 'sicaklik', { degerler: dg(85) })]);
  assert.ok(b[0].icBelge && b[0].seviye === 'celiski');
});

test('çoğunluktan ayrılan belge vurgulanır', () => {
  const b = C.karsilastir([o('a', 'guc', { degerler: dg(25) }), o('b', 'guc', { degerler: dg(25) }), o('c', 'guc', { degerler: dg(30) })]);
  assert.deepStrictEqual(b[0].kayitlar.map((k) => !!k.ayrik), [false, false, true]);
});

test('ölçüler: eksen sırası önemsiz; biri farklıysa fark, çoğu farklıysa çelişki', () => {
  let b = C.karsilastir([o('a', 'olcu', { boyutlar: [[2300, 2000, 2520]] }), o('b', 'olcu', { boyutlar: [[2000, 2520, 2300]] })]);
  assert.strictEqual(b.length, 0);
  b = C.karsilastir([o('a', 'olcu', { boyutlar: [[2300, 2000, 2520]] }), o('b', 'olcu', { boyutlar: [[2300, 2000, 2600]] })]);
  assert.strictEqual(b[0].seviye, 'fark');
  b = C.karsilastir([o('a', 'olcu', { boyutlar: [[2300, 2000, 2520]] }), o('b', 'olcu', { boyutlar: [[2000, 1950, 2213]] })]);
  assert.strictEqual(b[0].seviye, 'celiski');
  // Belgede kapak kapalı ve açık ölçüler birlikte: öbür belge hangisini veriyorsa onunla eşleşir
  b = C.karsilastir([o('a', 'olcu', { boyutlar: [[1400, 950, 1250], [1400, 1300, 1650]] }), o('b', 'olcu', { boyutlar: [[1400.2, 1300.1, 1650.4]] })]);
  assert.strictEqual(b.length, 0);
});

test('model, müşteri, seri; belge içi yazım farkı', () => {
  let b = C.karsilastir([o('a', 'model', { metin: 'KBN 2B 1500' }), o('b', 'model', { metin: 'KBN 2B P DS OTO 1500' }), o('c', 'model', { metin: 'KBN 2B 1650' })]);
  assert.strictEqual(b.length, 1);
  assert.deepStrictEqual(b[0].kayitlar.map((k) => !!k.ayrik), [false, false, true]);
  b = C.karsilastir([o('a', 'model', { metin: 'KBN 2B P DS OTO 1500' }), o('a', 'model', { metin: 'KBN 2B 1650' })]);
  assert.ok(b[0].icBelge);
  b = C.karsilastir([o('a', 'seri', { metin: '1234567' }), o('b', 'seri', { metin: '7654321' })], { seri: '1234567' });
  assert.strictEqual(b[0].kayitlar.length, 1);
  assert.strictEqual(b[0].kayitlar[0].belge, 'b');
});

test('rapor numaraları: atıf raporun kendi numarasıyla aynı olmalı, seri numarasını taşımalı', () => {
  let b = C.karsilastir([o('lvd', 'lvd-no', { metin: 'LVD-1234567-00' }), o('ce', 'lvd-no', { metin: 'LVD-1234567-00', atif: true })], { seri: '1234567' });
  assert.strictEqual(b.length, 0);
  b = C.karsilastir([o('ce', 'ra-no', { metin: 'RA99999990001', atif: true })], { seri: '1234567' });
  assert.ok(/başka makineye ait/.test(b[0].baslik));
  b = C.karsilastir([o('ra', 'ra-no', { metin: 'RA-1234567' }), o('lvd', 'ra-no', { metin: 'RA-1234567-01', atif: true })], { seri: '1234567' });
  assert.strictEqual(b.length, 0, 'eski "-01" ekli yazım aynı rapordur');
});

test('gürültü: beyan ölçülenden düşükse çelişki, ölçülen değeri içermiyorsa fark', () => {
  const olcum = o('ra', 'gurultu', { olcum: true, degerler: dg(72.9) });
  let b = C.karsilastir([olcum, o('kl', 'gurultu', { degerler: dg(70) })]);
  assert.strictEqual(b[0].seviye, 'celiski');
  b = C.karsilastir([olcum, o('kl', 'gurultu', { degerler: dg([72, 78]) })]);
  assert.strictEqual(b[0].seviye, 'fark');
  b = C.karsilastir([olcum, o('ra', 'gurultu', { degerler: dg([71.8, 74.8], 72.9) })]);
  assert.strictEqual(b.length, 0, '"operatör konumunda 72,9" ölçümle uyuşur');
});

test('elektrik testleri: aynı saatlerle farklı tarih çelişki; farklı ölçüm değil', () => {
  let b = C.karsilastir([o('ra', 'test-tarihi', { tarih: '2026-11-04', saat: '16:31 – 16:50' }), o('lvd', 'test-tarihi', { tarih: '2026-11-23', saat: '16:31 – 16:50' })]);
  assert.strictEqual(b[0].seviye, 'celiski');
  b = C.karsilastir([o('ra', 'test-tarihi', { tarih: '2026-11-04', saat: '10:00' }), o('lvd', 'test-tarihi', { tarih: '2026-11-23', saat: '15:00' })]);
  assert.strictEqual(b.length, 0);
});

test('parçalar: başka belgede bulunmayan kod çelişki, neredeyse aynı kod fark, "G9SP" ↔ "G9SP-N20S" uyumlu', () => {
  const p = (belge, gorev, ham, ek) => o(belge, `parca:${gorev}`, Object.assign({ ham, kodlar: C.parcaKodlari(ham) }, ek));
  let b = C.karsilastir([p('ra', 'basinc-salteri', 'SMC IS10M basınç şalteri'), p('bom', 'basinc-salteri', 'BASINÇ ŞALTERİ DS1A3012'), p('kl', 'basinc-salteri', 'Pnomek DS1 A3 012')]);
  assert.strictEqual(b[0].seviye, 'celiski');
  assert.deepStrictEqual(b[0].kayitlar.map((k) => !!k.ayrik), [true, false, false]);
  b = C.karsilastir([p('ra', 'termik', 'Schneider LRK20314'), p('bom', 'termik', 'TERMİK RÖLESİ LR2K0314')]);
  assert.strictEqual(b[0].seviye, 'fark');
  b = C.karsilastir([p('ra', 'guvenlik-rolesi', '2 × Omron G9SP'), p('bom', 'guvenlik-rolesi', 'EMNİYET RÖLESİ G9SP-N20S')]);
  assert.strictEqual(b.length, 0);
});

test('parça görevi parça listesinden düzeltilir (serbest metindeki tahmin)', () => {
  const liste = o('bom', 'parcalistesi', { kalemler: [{ gorev: null, kodlar: ['TK305'] }, { gorev: 'termik', kodlar: ['LR2K0314'] }] });
  const tahmin = o('ra', 'parca:termik', { ham: 'motor koruma kontağı ve sıcaklık sensörü (TK30-5)', kodlar: ['TK305'] });
  const kesin = o('kl', 'parca:termik', { ham: 'Termik: TK30-5', kodlar: ['TK305'], kesin: true });
  const yeni = C.gorevleriDuzelt([liste, tahmin, kesin]);
  assert.ok(!yeni.some((x) => x.belge === 'ra' && x.konu === 'parca:termik'), 'tahmin edilen görev atılır');
  assert.ok(yeni.some((x) => x.belge === 'kl' && x.konu === 'parca:termik'), 'etiketten gelen görev kalır');
});

test('stok adetleri ve makine kodları', () => {
  const st = (belge, l) => o(belge, 'stok', { stoklar: new Map(l.map(([k, a]) => [k, { adet: a, ad: '' }])) });
  let b = C.karsilastir([st('bom', [['10 00001', 2], ['10 00002', 1]]), st('pano', [['10 00001', 1], ['10 00002', 1]])]);
  assert.strictEqual(b.length, 1);
  assert.deepStrictEqual(b[0].ayrinti.map((x) => x.kod), ['10 00001']);
  const ml = (belge, rol, kodlar) => o(belge, 'mlkod', { rol, ad: rol, mlkodlar: new Set(kodlar) });
  b = C.karsilastir([ml('kayit', 'kayit', ['PE02', 'LS01', 'V31']), ml('pid', 'pid', ['PE02', 'LS01', 'R02']), ml('pn', 'pnomatik', ['V31', 'V20'])]);
  assert.deepStrictEqual(b.map((x) => x.kodlar), [['R02'], ['V20']]);
  assert.ok(b.every((x) => x.seviye === 'eksik'));
});

/* ─── Belgelerden okuma: örnek makine (araclar/ornek-makine.js) ─── */

const { ornekMakine, okuyucu } = require(path.join(__dirname, 'ornek-makine.js'));

test('örnek makine: bütün belge türleri okunur, bilinen çelişkiler bulunur, uyumlu değerler bulgu üretmez', async () => {
  const m = ornekMakine();
  const r = await D.denetle(m, okuyucu);
  assert.deepStrictEqual(r.belgeler.filter((x) => x.durum !== 'okundu'), [], 'her belge okunur');
  const ozet = (konu) => r.bulgular.filter((x) => x.konu === konu).map((x) => x.seviye + (x.icBelge ? ':ic' : ''));
  assert.deepStrictEqual(ozet('guc'), ['celiski'], 'toplam güç 25 ↔ 23,55 ↔ 22,74');
  assert.deepStrictEqual(ozet('kumanda'), ['celiski'], '230 V ↔ 220 V AC ve 24 V DC');
  assert.deepStrictEqual(ozet('pompa'), ['celiski'], 'pompa 2,2 kW ↔ 3 kW');
  assert.deepStrictEqual(ozet('isitici'), ['celiski'], 'pano 8 kW ↔ 8,25 kW');
  assert.deepStrictEqual(ozet('sicaklik'), ['celiski'], 'isim plakası 85 °C ↔ 70 °C');
  assert.deepStrictEqual(ozet('olcu'), ['celiski']);
  assert.deepStrictEqual(ozet('agirlik'), ['fark']);
  assert.deepStrictEqual(ozet('gerilim'), ['fark'], '380–415 V ↔ 380 V; motor listesindeki 1~ 220 V makine beslemesi değil');
  assert.deepStrictEqual(ozet('gurultu'), ['fark']);
  assert.deepStrictEqual(ozet('test-tarihi'), ['celiski']);
  assert.deepStrictEqual(ozet('model'), ['celiski'], 'makine kaydı KBN 1B 1650');
  assert.deepStrictEqual(ozet('ra-no'), ['celiski'], 'CE: başka makinenin risk analizi numarası');
  assert.deepStrictEqual(ozet('lvd-no'), []);
  assert.deepStrictEqual(ozet('musteri'), [], '"Müşteri tarafı hat koruması" müşteri adı değil');
  assert.deepStrictEqual(ozet('seri'), []);
  assert.deepStrictEqual(ozet('hava'), []);
  assert.deepStrictEqual(ozet('frekans'), []);
  assert.deepStrictEqual(ozet('faz'), []);
  assert.deepStrictEqual(ozet('parca:basinc-salteri'), ['celiski'], 'IS10M ↔ DS1A3012');
  assert.deepStrictEqual(ozet('parca:ana-salter'), ['fark'], 'ABC301063 ↔ ABC301M63');
  assert.deepStrictEqual(ozet('parca:termik'), ['fark'], 'LRK20314 ↔ LR2K0314; termokupl termiğe sayılmaz');
  assert.deepStrictEqual(ozet('parca:guvenlik-rolesi'), []);
  assert.deepStrictEqual(ozet('parca:faz-rolesi'), []);
  assert.deepStrictEqual(ozet('stok'), ['celiski'], 'G9SPN20S: BOM 2 ↔ pano 1');
  assert.deepStrictEqual(r.bulgular.filter((x) => x.konu === 'mlkod').map((x) => x.kodlar), [['R02'], ['V20']]);
  assert.deepStrictEqual(ozet('pano-ic'), ['fark:ic', 'eksik:ic'], 'yerleşimde LR2K0316 ve depoda olmayan stok kodu');
  const plaka = r.olgular.filter((x) => x.belge.endsWith('::plaka')).map((x) => x.konu).sort();
  assert.deepStrictEqual(plaka, ['frekans', 'gerilim', 'guc', 'model', 'seri', 'sicaklik', 'yil']);
  assert.strictEqual(D.altKaynak(r.olgular.find((x) => x.belge.endsWith('::plaka')).belge), 'isim plakası fotoğrafı');
  // Bulgular önce çelişki, sonra fark, sonra eksik
  const sira = r.bulgular.map((x) => ({ celiski: 0, fark: 1, eksik: 2 })[x.seviye]);
  assert.deepStrictEqual(sira, sira.slice().sort((a, b) => a - b));
});

test('kayıtların belgedeki yeri: dosya, satır (çeviri satırları), JSON yolu, klasör adı', async () => {
  const { DOSYALAR } = require(path.join(__dirname, 'ornek-makine.js'));
  const r = await D.denetle(ornekMakine(), okuyucu);
  const satiri = (k) => {
    const b = k.belge.split('|')[0];
    return DOSYALAR[`${b}/${k.kaynak.dosya}`].split('\n')[k.kaynak.satir - 1];
  };
  const guc = r.bulgular.find((x) => x.konu === 'guc');
  const risk = guc.kayitlar.find((k) => k.belge.startsWith('rax|risk|') && !k.belge.includes('::'));
  assert.match(risk.kaynak.dosya, /01-makine\.md$/);
  assert.strictEqual(satiri(risk), '| Toplam güç | 25 kW |', 'md tablo satırı');
  const dx = guc.kayitlar.find((k) => k.belge.startsWith('documentx'));
  assert.strictEqual(satiri(dx), 'Toplam kurulu güç (kW): 23,55', 'DATA satırı');
  const pano = guc.kayitlar.find((k) => k.belge.startsWith('electricx'));
  assert.match(satiri(pano), /^<p class="supply">/, 'pano başlığındaki besleme satırı');
  const plaka = guc.kayitlar.find((k) => k.belge.endsWith('::plaka'));
  assert.match(satiri(plaka), /Makine kimlik etiketi/, 'isim plakası fotoğrafının satırı');
  const test = r.bulgular.find((x) => x.konu === 'test-tarihi');
  assert.deepStrictEqual(test.kayitlar.map((k) => satiri(k)), ['- tarih: 04.11.2026', '- tarih: 23.11.2026'], 'madde satırı');
  const ce = r.bulgular.find((x) => x.konu === 'ra-no').kayitlar[0];
  assert.deepStrictEqual(ce.kaynak, { dosya: 'ce/1234567.json', json: ['riskRapor'] }, 'JSON yolu');
  const model = r.olgular.filter((o) => o.konu === 'model' && o.kaynak && o.kaynak.klasor);
  assert.ok(model.length >= 3 && model.every((o) => !o.kaynak.dosya), 'klasör adından okunan model dosya değildir');
  assert.ok(!Object.keys(guc.kayitlar[0]).includes('olgu') && guc.kayitlar[0].olgu, 'olgu kayıtta sayılmayan alanda');
});

test('makine künyesi: değer sahibinden, belge sayısı ve çelişki; değeri olmayan "yok"', async () => {
  const m = ornekMakine();
  const r = await D.denetle(m, okuyucu);
  const gruplar = C.kunye(r.olgular, r.bulgular, m.belgeler, m);
  assert.deepStrictEqual(gruplar.map((g) => g.ad), C.KUNYE.map((g) => g.ad));
  const s = (konu) => gruplar.flatMap((g) => g.satirlar).find((x) => x.konu === konu);
  assert.strictEqual(s('seri').deger, '1234567');
  assert.strictEqual(s('model').deger, m.model, 'kimlik makine sayfasının başlığındaki değer');
  assert.strictEqual(s('model').durum, 'celiski');
  const gerilim = s('gerilim');
  assert.strictEqual(gerilim.deger, '380 V');
  assert.deepStrictEqual([gerilim.kaynak.tur, gerilim.kaynak.sahip], ['pano', true], 'elektrik pano listesinden');
  assert.strictEqual(gerilim.durum, 'fark');
  assert.strictEqual(s('hava').deger, '6 bar');
  assert.strictEqual(s('hava').kaynak.tur, 'pnomatik');
  assert.strictEqual(s('hava').durum, 'tamam');
  assert.ok(s('hava').belgeSayisi >= 2);
  assert.strictEqual(s('yil').kaynak.tur, 'ce', 'üretim yılı CE beyanından');
  assert.strictEqual(s('faz').deger, '3 faz');
  assert.strictEqual(s('olcu').deger, '2300 × 2000 × 2520 mm');
  assert.strictEqual(s('olcu').kaynak.sahip, false, 'layout yok: sahibi olmayan belgeden');
  assert.strictEqual(s('gurultu').deger, '72,9 dB(A)');
  assert.match(s('test-tarihi').deger, /^\d{2}\.\d{2}\.2026/);
  assert.strictEqual(s('tank').deger, '350 L', 'birimi anahtarda kalan değer birimiyle');
  assert.strictEqual(s('tank').durum, 'tek');
  assert.strictEqual(s('ip').durum, 'yok');
  assert.strictEqual(s('ip').deger, '');
  assert.strictEqual(s('guc').bulgu, r.bulgular.find((b) => b.konu === 'guc'), 'çelişkinin bulgusu (karşılaştırma ekranı için)');
});

test('belge durumu: taslak yok (her zaman yayın), revizyon, kapandı ↔ açık önlem, açık iş, boş test, seri no alanları, orijinal dil', async () => {
  const { DOSYALAR, okuyucuKur } = require(path.join(__dirname, 'ornek-makine.js'));
  const M = require(path.join(__dirname, '..', 'kabuk', 'makine-cekirdek.js'));
  const d = JSON.parse(JSON.stringify(DOSYALAR));
  const ra = Object.keys(d).find((k) => /rax\/projects\/.*00-proje\.md$/.test(k));
  const klasor = ra.replace(/00-proje\.md$/, '');
  // Risk analizi: ön bilgide "taslak" yazsa da yayın sayılır; Rev 02 ama tablo Rev 01'de bitiyor; A-01 kapandı ama [Ö] önlemi açık; V-02 sonuçsuz
  d[ra] = ['---', 'tur: proje', 'no: 1234567', 'musteri: ORNEK', 'model: KBN 1B 1850', 'yil: 2026', 'dokuman: RA-1234567', 'rev: 02', 'tarih: 20.11.2026',
    'durum: taslak', '---', '# Revizyonlar', '| Rev | Tarih | Açıklama |', '|---|---|---|', '| 00 | 01.10.2026 | İlk yayın |', '| 01 | 20.11.2026 | Güncelleme |', ''].join('\n');
  d[`${klasor}03-tehlikeler.md`] = ['# Tehlikeler', '## H-01 · Mekanik — kesilme', '- faz: Bakım', '- önlemler:', '  - [M] Koruyucu', '  - [Ö] Çapak kontrolü → A-01',
    '## H-02 · Termal', '- önlemler:', '  - [Ö] Etiket eklenecek → A-02', ''].join('\n');
  d[`${klasor}05-validasyon.md`] = ['# Validasyon', '## V-01 · SF-01', '- sonuç: U', '## V-02 · SF-01', '- adım: Kapağı aç', '- sonuç:', ''].join('\n');
  d[`${klasor}07-sonuc.md`] = ['# Aksiyonlar', '| No | Aksiyon | Ref | Durum |', '|---|---|---|---|', '| A-01 | Çapak kontrolü | H-01 | kapandı |', '| A-02 | Etiket | H-02 | açık |', ''].join('\n');
  // LVD: yayında; artık gerilim satırı boş, hata döngüsü "kurulum yerinde"; kapakta iş no ile makine seri no farklı
  const lvd = Object.keys(d).find((k) => /lvd\.md$/.test(k));
  d[lvd] = d[lvd].replace('makine seri no: 1234567', 'makine seri no: 1234568').replace('risk analizi no: RA-1234567', 'risk analizi no: RA-1234567\ndurum: yayın')
    + ['', '## Hata döngüsü empedansı (Test 2)', '- durum: kurulum yerinde', '', '## Artık gerilim', '| No | Saat | Süre | Değer | Nokta |', '|---|---|---|---|---|', '| 1 |  | 1 |  | Fiş uçları |', ''].join('\n');
  // Kılavuz: metinde başka seri no; project.yaml diller tr, en, de (orijinal yazılmamış: TR)
  const data = Object.keys(d).find((k) => / DATA$/.test(k));
  d[data] = d[data].replace('[PROJE]', '[PROJE]\nKılavuz kapsamı: KBN 1B 1850 (seri no 7654321) ve standart donanım');
  const yaml = Object.keys(d).find((k) => /project\.yaml$/.test(k));
  d[yaml] = `${d[yaml]}\ndiller:\n  - tr\n  - en\n  - de\nvarsayilan_dil: tr\n`;
  d[`${klasor}06-olcumler.md`] = d[`${klasor}06-olcumler.md`];
  const kayitlar = [];
  for (const anahtar of Object.keys(d)) {
    const i = anahtar.indexOf('/');
    const u = anahtar.slice(0, i);
    const yol = anahtar.slice(i + 1);
    if (u === 'documentx') continue;
    const icerik = M.icerikOkunur(u, yol) ? JSON.parse(d[anahtar]) : null;
    if (M.eslestir(u, yol, icerik)) kayitlar.push({ uygulama: u, yol, yerel: true, icerik });
  }
  kayitlar.push({ uygulama: 'documentx', yol: `projects/${yaml.split('/')[2]}/`, yerel: true });
  const m = M.topla(kayitlar)[0];
  const r = await D.denetle(m, okuyucuKur(d));
  const bas = (rx) => r.bulgular.filter((g) => rx.test(g.baslik));
  assert.ok(!bas(/yayınlanmamış/).length, 'R&AX belgelerinde taslak bulgusu yok');
  assert.strictEqual(bas(/kapaktaki revizyon revizyon tablosunda son değil/).length, 1, 'Rev 02 ↔ tablo Rev 01');
  const kapandi = bas(/A-01 kapandı ama önlemi hâlâ açık/);
  assert.strictEqual(kapandi.length, 1);
  assert.strictEqual(kapandi[0].seviye, 'celiski');
  assert.strictEqual(bas(/açık aksiyon/).length, 1, 'rapor her zaman yayında: açık aksiyon çelişki');
  assert.strictEqual(bas(/sonucu girilmemiş validasyon/)[0].aciklama.startsWith('V-02'), true);
  const test = bas(/LVD raporunda yapılmamış test/);
  assert.strictEqual(test.length, 1);
  assert.strictEqual(test[0].seviye, 'celiski', 'yayınlanmış raporda');
  assert.ok(/Artık gerilim/.test(test[0].aciklama) && !/Hata döngüsü/.test(test[0].aciklama), 'kurulum yerinde yazan yapılmış sayılır');
  assert.ok(/§18\.5/.test(test[0].aciklama));
  const seri = r.bulgular.find((g) => g.konu === 'seri');
  assert.ok(seri, 'seri bulgusu');
  const yerler = seri.kayitlar.map((k) => k.yer).join(' | ');
  assert.ok(/makine seri no/.test(yerler), 'LVD kapağındaki makine seri no');
  assert.ok(/Kılavuz kapsamı \(metinde\)/.test(yerler), 'DATA metnindeki eski seri no');
  assert.ok(!bas(/orijinal talimat AB dilinde değil/).length, 'orijinal_dil yazılmamışsa EN orijinal sayılır');
  // Olgular: teknik dosya ve teslim paketi okur
  const durum = r.olgular.filter((o) => o.konu === 'belge-durumu');
  assert.deepStrictEqual(durum.map((o) => o.yayin), [true, true]);
  assert.deepStrictEqual(r.olgular.find((o) => o.konu === 'kilavuz-dil').orijinal, ['en']);
  assert.ok(r.olgular.find((o) => o.konu === 'kilavuz-dil').ceviri.includes('tr'));
  // "orijinal_dil" bilerek yazılmışsa sorulmaz
  d[yaml] = `${d[yaml]}orijinal_dil: [en, de]\n`;
  const r2 = await D.denetle(m, okuyucuKur(d));
  assert.ok(!r2.bulgular.some((g) => g.konu === 'kilavuz-dil'));
  assert.deepStrictEqual(r2.olgular.find((o) => o.konu === 'kilavuz-dil').orijinal, ['en', 'de']);
});

test('okunamayan belge raporlanır, öbürleri karşılaştırılır; PDF okuyucu yoksa şema okunamadı sayılır', async () => {
  const m = ornekMakine();
  const eksikOkuyucu = { oku: async (b, yol) => (b.tur === 'bom' ? null : okuyucu.oku(b, yol)), liste: okuyucu.liste };
  const sema = { id: 'electricx|sema|x.pdf', uygulama: 'electricx', tur: 'sema', ad: 'x.pdf', dosyalar: [{ yol: 'SEMA/projeler/x/kaynak/x.pdf' }] };
  const r = await D.denetle(Object.assign({}, m, { belgeler: [...m.belgeler, sema] }), eksikOkuyucu);
  assert.strictEqual(r.belgeler.find((x) => x.belge.startsWith('bomx')).durum, 'okunamadi');
  assert.strictEqual(r.belgeler.find((x) => x.belge === sema.id).durum, 'okunamadi');
  assert.ok(r.bulgular.some((x) => x.konu === 'guc'));
});

/* ─── Elektrik şeması (PDF) ─────────────────────────────── */

const S = require(path.join(__dirname, '..', 'kabuk', 'sema-cekirdek.js'));
const yz = (s, x, y) => ({ s, x, y, o: x });
const SEMA_SAYFALARI = [
  { no: 1, yazilar: [yz('380415 V 50 Hz', 100, 700), yz('63 A', 90, 600), yz('16 A', 90, 450), yz('SN 1234567', 400, 810), yz('KBN 1B 1000', 400, 820)] },
  { no: 2, yazilar: [yz('-M1', 200, 700), yz('3 KW', 200, 712), yz('YIKAMA', 200, 735), yz('POMPASI', 200, 745), yz('-M2', 400, 700), yz('FAN', 400, 735),
    yz('LR2K0314', 200, 400), yz('LC1D09M7', 200, 300), yz('A9F74210', 300, 300)] },
  { no: 3, yazilar: [yz('-M1', 200, 700), yz('3 KW', 200, 712), yz('WASHING PUMP', 200, 735)] }
];

test('elektrik şeması: değerler yazıların yerinden okunur', () => {
  const r = S.coz(SEMA_SAYFALARI);
  assert.deepStrictEqual([r.seri, r.model], [{ ham: '1234567', s: 1 }, { ham: 'KBN 1B 1000', s: 1 }]);
  assert.strictEqual(r.besleme.ham, '380–415 V 50 Hz', 'kaybolan aralık çizgisi');
  assert.strictEqual(r.anaSalter.a, 63, 'besleme ucuna en yakın cihaz');
  assert.deepStrictEqual(r.motorlar, [{ no: 'M1', kw: 3, ham: '3 KW', ad: 'YIKAMA POMPASI', s: 2 }], 'gücü yazmayan motor alınmaz, öbür dil yinelenmez');
  assert.deepStrictEqual([...r.kodlar], [['LR2K0314', 2], ['LC1D09M7', 2], ['A9F74210', 2]]);
  assert.deepStrictEqual(r.parcalar, [{ gorev: 'termik', kodlar: ['LR2K0314'], s: 2 }]);
});

test('elektrik şeması: okunacak PDF çıktının Türkçesidir; eski sürüm okunmaz', () => {
  assert.strictEqual(S.dosyaSec(['p/kaynak/a.pdf', 'p/surumler/A TR.pdf', 'p/A EN.pdf', 'p/A TR.pdf']), 'p/A TR.pdf');
  assert.strictEqual(S.dosyaSec(['p/kaynak/a.pdf', 'p/A DE.pdf', 'p/A EN.pdf']), 'p/A EN.pdf');
  assert.strictEqual(S.dosyaSec(['p/kaynak/a.pdf', 'p/proje.json']), 'p/kaynak/a.pdf');
  assert.strictEqual(S.dosyaSec(['p/proje.json']), null);
});

test('elektrik şeması denetime girer: pompa çelişkisi PDF sayfasını gösterir; taranmış PDF okunamadı sayılır', async () => {
  const m = ornekMakine();
  const yol = 'SEMA/projeler/x/kaynak/x.pdf';
  const sema = { id: 'electricx|sema|x', uygulama: 'electricx', tur: 'sema', ad: 'x', dosyalar: [{ yol }] };
  const makine = Object.assign({}, m, { belgeler: [...m.belgeler, sema] });
  const kur = (sf) => Object.assign({}, okuyucu, { pdf: async (b, y) => { assert.strictEqual(y, yol); return sf; } });
  const guclu = JSON.parse(JSON.stringify(SEMA_SAYFALARI).replace(/3 KW/g, '9 KW'));
  const r = await D.denetle(makine, kur(guclu));
  assert.strictEqual(r.belgeler.find((x) => x.belge === sema.id).durum, 'okundu');
  const k = r.bulgular.filter((x) => x.konu === 'pompa').flatMap((x) => x.kayitlar).find((x) => x.belge === sema.id);
  assert.deepStrictEqual(k.kaynak, { pdf: yol, sayfa: 2 });
  const bos = (await D.denetle(makine, kur([{ no: 1, yazilar: [] }]))).belgeler.find((x) => x.belge === sema.id);
  assert.strictEqual(bos.durum, 'okunamadi');
  assert.match(JSON.stringify(bos), /taranmış/);
});

test('şemadaki pano parçası pano listesinde yoksa eksik, bir karakter farklıysa fark', () => {
  const liste = { belge: 'electricx|pano|x', konu: 'parcalistesi', yer: 'Depo', ham: '', kalemler: [{ kodlar: ['LR2K0314', 'LC1D09M7'] }] };
  const kodlu = (l) => ({ belge: 'electricx|sema|x', konu: 'semakod', yer: 'Şema', ham: '', semakodlar: new Map(l) });
  const bul = (...o) => C.karsilastir(o).filter((x) => x.konu === 'semakod');
  assert.deepStrictEqual(bul(liste, kodlu([['LR2K0314', 2]])), []);
  assert.deepStrictEqual(bul(kodlu([['A9F74210', 3]])), [], 'pano listesi yoksa bakılmaz');
  const b = bul(liste, kodlu([['LRK20314', 2], ['A9F74210', 3]]));
  assert.deepStrictEqual(b.map((x) => x.seviye).sort(), ['eksik', 'fark']);
  assert.match(b.find((x) => x.seviye === 'eksik').kayitlar[0].ham, /A9F74210 \(s\. 3\)/);
});

(async () => {
  let gecen = 0;
  for (const [ad, fn] of testler) {
    try {
      await fn();
      gecen += 1;
      console.log(`TAMAM  ${ad}`);
    } catch (e) {
      console.error(`HATA   ${ad}\n${e.stack}`);
      process.exitCode = 1;
    }
  }
  console.log(`${gecen}/${testler.length} test geçti`);
})();
