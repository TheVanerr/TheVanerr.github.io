/* DOCX kılavuz verisinin testi (kabuk/kilavuz-cekirdek.js) ve layout'un dosyadaki seriyle makineye bağlanması
   (kabuk/makine-cekirdek.js). Çalıştırma: node araclar/kilavuz-test.js
   Örnekler geneldir (depo herkese açık): seri 1234567, müşteri ORNEK; belgeler bellekte (araclar/ornek-makine.js + layout). */
'use strict';

const assert = require('assert');
const path = require('path');
const M = require(path.join(__dirname, '..', 'kabuk', 'makine-cekirdek.js'));
const D = require(path.join(__dirname, '..', 'kabuk', 'denetim-belgeler.js'));
const K = require(path.join(__dirname, '..', 'kabuk', 'kilavuz-cekirdek.js'));
const O = require(path.join(__dirname, 'ornek-makine.js'));

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

/* ─── Örnek: araclar/ornek-makine.js + adı seri numarasız layout + kılavuz DATA'sı ── */

const LAYOUT_YOLU = 'projects/KBN 1B 1850/kbn-1b-1850-layout-veri.json';
const LAYOUT = {
  makine: { seri_no: '1234567', model: 'KBN 1B 1850', musteri: 'ORNEK' },
  elektrik: {
    besleme: { tr: '3~ 400 V AC + N + PE, 50 Hz', en: '3-phase 400 V AC + N + PE, 50 Hz', de: '3~ 400 V AC + N + PE, 50 Hz' },
    kumanda: { tr: '24 V DC / 220 V AC kontaktör bobinleri', en: '24 V DC / 220 V AC contactor coils', de: '24 V DC / 220 V AC Schützspulen' },
    // LAYOUTX standart metinleri: {A} ana şalter, {kesit} kablo kesiti, {V} gerilim
    ana_salter_a: 40,
    kablo: { kesit_mm2: 10 },
    ust_koruma: { tr: 'Müşteri panosunda {A} A gG sigorta', en: '{A} A gG fuses in the customer board', de: '{A} A gG Sicherungen kundenseitig' },
    kablo_oneri: { tr: '5 × {kesit} mm² Cu', en: '5 × {kesit} mm² Cu', de: '5 × {kesit} mm² Cu' },
    yukler: [{ ref: 'M1', ad: { tr: 'Yıkama pompası', en: 'Washing pump', de: 'Waschpumpe' }, kw: '3', koruma: 'termik', sayfa: '4' }]
  },
  pnomatik: { basinc: { tr: '~6 bar, kuru hava', en: '~6 bar, dry air', de: '~6 bar, trockene Luft' }, hazirlik: { tr: 'Filtre-regülatör → ana valf', en: 'Filter regulator → main valve', de: 'Filterregler → Hauptventil' } },
  geometri: { boy: 2310.4, en: 1942.8, yukseklik: 2520.2, servis_alani: { on: 1000, arka: 800, sol: 600, sag: 600 } }
};
const DATA = [
  '[PROJE]',
  'Üretim yılı:',
  '@en Year of manufacture:',
  '[ELEKTRIK]',
  'Besleme gerilimi (V):',
  '@en Supply voltage (V):',
  'Besleme frekansı (Hz): 60',
  'Faz sayısı:',
  'Toplam kurulu güç (kW): [EKSİK E3]',
  'Kumanda devresi gerilimi:',
  '@en Control circuit voltage:',
  '@de Steuerspannung:',
  'Önerilen besleme sigortası / devre kesici:',
  '@en Recommended supply fuse:',
  'Besleme kablosu kesiti:',
  '@en Supply cable cross-section:',
  '@de Querschnitt der Netzleitung:',
  'Pano içi kaçak akım koruması: 30 mA',
  '[KONTROLLER]',
  'Frekans invertörleri: Delta VFD004',
  'Güvenlik kontrolörü:',
  'Motor koruma (termik) rölesi: Schneider LR2K0314',
  '[TESISAT]',
  'Basınçlı hava basıncı (bar):',
  'Basınçlı hava hazırlama grubu:',
  '[TEKNIK]',
  'Dış uzunluk L (mm):',
  'Dış genişlik W (mm): 2000',
  'Dış yükseklik H — normal (mm):',
  'Kabin ölçüleri — genişlik (mm):',
  'Gövde yüksekliği (mm): 2213',
  '[PLC_SABITLERI]',
  'Kurutma ısıtıcısı soğutma süresi (sn): 30',
  '[ORTAM_KOSULLARI]',
  'Ses basınç seviyesi — operatör konumu (dB(A)):',
  '[LAYOUT]',
  'Servis alanı:',
  '@en Service area:',
  '@de Servicebereich:',
  ''
].join('\n');

function ornek() {
  const dosyalar = JSON.parse(JSON.stringify(O.DOSYALAR));
  // Güvenlik kontrolörünün üreticisi ve kodu: kılavuza "Omron G9SP-N20S" (her dilde aynı) yazılır
  const bom = JSON.parse(dosyalar[`bomx/BOM/projeler/${O.AD}/proje.json`]);
  Object.assign(bom.kalemler.find((k) => k.id === 'c'), { uretici: 'OMRON', ureticiKodu: 'G9SP-N20S' });
  dosyalar[`bomx/BOM/projeler/${O.AD}/proje.json`] = JSON.stringify(bom);
  dosyalar[`layoutx/${LAYOUT_YOLU}`] = JSON.stringify(LAYOUT);
  dosyalar[`documentx/projects/${O.DX}/${O.DX} DATA`] = DATA;
  const kayitlar = [];
  for (const anahtar of Object.keys(dosyalar)) {
    const i = anahtar.indexOf('/');
    const uygulama = anahtar.slice(0, i);
    const yol = anahtar.slice(i + 1);
    if (uygulama === 'documentx') continue;
    const icerik = M.icerikOkunur(uygulama, yol) ? JSON.parse(dosyalar[anahtar]) : null;
    if (M.eslestir(uygulama, yol, icerik)) kayitlar.push({ uygulama, yol, yerel: true, icerik });
  }
  kayitlar.push({ uygulama: 'documentx', yol: `projects/${O.DX}/`, yerel: true });
  const makineler = M.topla(kayitlar);
  assert.strictEqual(makineler.length, 1, 'bütün belgeler tek makinede');
  return { makine: makineler[0], dosyalar, bom };
}

async function hazirla() {
  const { makine, dosyalar, bom } = ornek();
  const r = await D.denetle(makine, O.okuyucuKur(dosyalar));
  const layoutBelge = makine.belgeler.find((b) => b.tur === 'layout');
  const satirlar = K.oneriler({ data: DATA, olgular: r.olgular, belgeler: makine.belgeler, layout: LAYOUT, layoutBelge: layoutBelge.id, layoutDosya: LAYOUT_YOLU, bom });
  const bul = (anahtar) => satirlar.find((x) => x.anahtar === anahtar);
  return { makine, satirlar, bul };
}

/* ─── Layout: seri dosyanın içinde ──────────────────────── */

test('adı seri numarasız layout dosyadaki seriyle makineye bağlanır', () => {
  assert.strictEqual(M.eslestir('layoutx', LAYOUT_YOLU), null, 'içerik okunmadan belge sayılmaz');
  assert.strictEqual(M.seriIcerikGerekir('layoutx', LAYOUT_YOLU), true);
  assert.strictEqual(M.icerikOkunur('layoutx', LAYOUT_YOLU), true);
  assert.strictEqual(M.seriIcerikGerekir('layoutx', 'projects/1234567-ORNEK-KBN 1B 1850/a-layout-veri.json'), false, 'adında seri varsa içerik gerekmez');
  const e = M.eslestir('layoutx', LAYOUT_YOLU, LAYOUT);
  assert.strictEqual(e.seri, '1234567');
  assert.strictEqual(e.model, 'KBN 1B 1850');
  assert.strictEqual(e.firma, 'ORNEK');
  const serisiz = { makine: { seri_no: '' } };
  assert.strictEqual(M.eslestir('layoutx', LAYOUT_YOLU, serisiz).paket, true, 'serisiz layout yalnız standart paket adayıdır');
  assert.deepStrictEqual(M.topla([{ uygulama: 'layoutx', yol: LAYOUT_YOLU, icerik: serisiz }]), [], 'paketin tanımı yoksa makineye bağlanmaz');
  const { makine } = ornek();
  assert.ok(makine.belgeler.some((b) => b.tur === 'layout' && b.ad === 'KBN 1B 1850'), 'makinenin belgeleri arasında');
  // Depodaki içerikten de (bu cihazda kopya yokken)
  const u = M.birlestir('layoutx', null, new Map([[LAYOUT_YOLU, { sha: 'x', boyut: 1, icerik: LAYOUT }]]));
  assert.strictEqual(M.topla(u)[0].seri, '1234567');
});

/* ─── Öneriler ──────────────────────────────────────────── */

test('boş anahtarlar sahibinden dolar: elektrik pano listesinden, ölçü ve tesisat layout\'tan, ölçüm risk analizinden', async () => {
  const { bul } = await hazirla();
  const beklenen = {
    'Üretim yılı': ['2026', 'ce'],
    'Besleme gerilimi (V)': ['380', 'pano'],
    'Faz sayısı': ['3', 'layout'], // pano listesinin besleme satırında faz yok: sıradaki sahip
    'Toplam kurulu güç (kW)': ['22,74', 'pano'], // [EKSİK E3] boş sayılır
    'Basınçlı hava basıncı (bar)': ['6', 'pnomatik'], // pnömatik diyagramın hava kaynağı notu (layout'tan önce)
    'Dış uzunluk L (mm)': ['2310', 'layout'],
    'Dış yükseklik H — normal (mm)': ['2520', 'layout'],
    'Ses basınç seviyesi — operatör konumu (dB(A))': ['72,9', 'risk'], // operatör konumlarındaki en yüksek ölçüm
    'Güvenlik kontrolörü': ['Omron G9SP-N20S', 'bom']
  };
  for (const [anahtar, [deger, tur]] of Object.entries(beklenen)) {
    const r = bul(anahtar);
    assert.ok(r, `${anahtar}: tanınmadı`);
    assert.strictEqual(r.durum, 'doldur', `${anahtar}: ${r.durum} ${r.not}`);
    assert.strictEqual(r.oneri.tr, deger, anahtar);
    assert.strictEqual(r.kaynak.tur, tur, `${anahtar}: kaynak`);
    assert.ok(K.yazilabilir(r), `${anahtar}: kendiliğinden yazılır`);
    assert.strictEqual(r.oneri.en, undefined, `${anahtar}: sayı / marka-kod çeviri satırına yazılmaz (boşsa Türkçe değer basılır)`);
  }
});

test('metin değeri üç dilde layout\'tan; çeviri satırı eksikse kendiliğinden yazılmaz', async () => {
  const { bul } = await hazirla();
  const k = bul('Kumanda devresi gerilimi');
  assert.strictEqual(k.durum, 'doldur');
  assert.deepStrictEqual(k.oneri, { tr: '24 V DC / 220 V AC kontaktör bobinleri', en: '24 V DC / 220 V AC contactor coils', de: '24 V DC / 220 V AC Schützspulen' });
  assert.ok(K.yazilabilir(k));
  const s = bul('Servis alanı');
  assert.deepStrictEqual(s.oneri, { tr: 'ön 1000 mm, arka 800 mm, sol 600 mm, sağ 600 mm', en: 'front 1000 mm, rear 800 mm, left 600 mm, right 600 mm', de: 'vorne 1000 mm, hinten 800 mm, links 600 mm, rechts 600 mm' });
  const kablo = bul('Besleme kablosu kesiti');
  assert.ok(K.yazilabilir(kablo), 'kablo önerisi üç dilde');
  assert.strictEqual(kablo.oneri.tr, '5 × 10 mm² Cu', 'layout yer tutucusu ({kesit}) değeriyle');
  const sigorta = bul('Önerilen besleme sigortası / devre kesici');
  assert.strictEqual(sigorta.durum, 'doldur');
  assert.strictEqual(sigorta.oneri.tr, 'Müşteri panosunda 40 A gG sigorta', '{A} ana şalter akımıyla');
  assert.ok(sigorta.ceviriEksik && !K.yazilabilir(sigorta), 'DE satırı yok: elle');
  const hava = bul('Basınçlı hava hazırlama grubu');
  assert.ok(hava.ceviriEksik && !K.yazilabilir(hava), 'çok dilli DATA, çeviri satırı yok');
});

test('dolu değer sahibinden farklıysa gösterilir, üstüne yazılmaz; aynıysa sessiz', async () => {
  const { bul } = await hazirla();
  const f = bul('Besleme frekansı (Hz)');
  assert.strictEqual(f.durum, 'farkli');
  assert.strictEqual(f.oneri.tr, '50');
  assert.ok(!K.yazilabilir(f));
  const w = bul('Dış genişlik W (mm)');
  assert.strictEqual(w.durum, 'farkli');
  assert.strictEqual(w.oneri.tr, '1943');
  assert.strictEqual(bul('Motor koruma (termik) rölesi').durum, 'ayni', 'aynı parça kodu (LR2K0314)');
});

test('yanlış anahtara yazılmaz: kabin / gövde ölçüsü, frekans invertörü, süre, pano içi kaçak akım', async () => {
  const { satirlar, bul } = await hazirla();
  for (const a of ['Kabin ölçüleri — genişlik (mm)', 'Gövde yüksekliği (mm)', 'Kurutma ısıtıcısı soğutma süresi (sn)']) assert.strictEqual(bul(a), undefined, a);
  const inv = bul('Frekans invertörleri');
  assert.ok(!inv || inv.alan !== 'frekans', 'frekans invertörü besleme frekansı değildir');
  const rcd = bul('Pano içi kaçak akım koruması');
  assert.ok(!rcd || rcd.alan !== 'kacak-akim', 'pano içindeki röleler müşteri tarafı önerisi değildir');
  // "korozyon koruma" içindeki "on koruma" ön koruma değildir; "Ön koruma sigortası" ise müşteri tarafı korumasıdır
  const alanOf = (anahtar) => (K.ALANLAR.find((a) => a.bul(anahtar.toLowerCase().replace(/ö/g, 'o').replace(/ı/g, 'i'), 'TASIMA', null)) || {}).id;
  assert.strictEqual(alanOf('Nem koruma / korozyon koruma'), undefined, 'taşıma ambalajı besleme koruması değildir');
  assert.strictEqual(alanOf('Ön koruma sigortası'), 'ust-koruma');
  assert.ok(satirlar.every((r) => r.durum !== 'doldur' || r.oneri), 'her doldurma önerisinin değeri var');
});

test('değer sahipliği: sahibin değeri önce; sahibinde yoksa öneri; sahibinin belgeleri tutmuyorsa belirsiz', () => {
  const belgeler = [{ id: 'p', tur: 'pano' }, { id: 'r', tur: 'risk' }, { id: 'k', tur: 'kilavuz' }];
  const o = (belge, konu, v) => ({ belge, konu, yer: 'x', ham: String(v), degerler: [{ min: v, max: v }] });
  const data = '[ELEKTRIK]\nBesleme gerilimi (V):\nToplam kurulu güç (kW):\nFaz sayısı:\n';
  const s = K.oneriler({ data, olgular: [o('r', 'gerilim', 400), o('p', 'gerilim', 380), o('p', 'guc', 10), o('p', 'guc', 12), o('r', 'faz', 3), o('k', 'faz', 1)], belgeler });
  const bul = (a) => s.find((x) => x.anahtar === a);
  assert.strictEqual(bul('Besleme gerilimi (V)').oneri.tr, '380', 'pano risk analizinden önce');
  assert.strictEqual(bul('Toplam kurulu güç (kW)').durum, 'belirsiz');
  const faz = bul('Faz sayısı');
  assert.strictEqual(faz.durum, 'zayif', 'risk analizi elektrik değerinin sahibi değil');
  assert.ok(!K.yazilabilir(faz));
  assert.strictEqual(faz.kaynak.tur, 'risk', 'kılavuzun kendi değeri kaynak sayılmaz');
});

test('aynı görevde birden çok parça: liste önerilir, kendiliğinden yazılmaz', () => {
  const belgeler = [{ id: 'b', tur: 'bom' }];
  const parca = (i, kod) => ({ belge: 'b', konu: 'parca:termik', yer: `Kalem ${i}`, ham: `TERMİK ${kod} (1 adet)`, kodlar: [kod], kaynak: { dosya: 'proje.json', json: ['kalemler', i] } });
  const bom = { kalemler: [{ uretici: 'SCHNEIDER', ureticiKodu: 'GV2ME14' }, { uretici: 'SCHNEIDER', ureticiKodu: 'GV2ME10' }] };
  const s = K.oneriler({ data: '[GUVENLIK]\nMotor koruma rölesi:\n', olgular: [parca(0, 'GV2ME14'), parca(1, 'GV2ME10')], belgeler, bom });
  assert.strictEqual(s[0].oneri.tr, 'Schneider GV2ME14, Schneider GV2ME10', 'Latin harfli markada "I" → "i"');
  assert.ok(s[0].coklu && !K.yazilabilir(s[0]));
  // Türkçe harfli marka Türkçe kuralla; bilinen marka kendi yazımıyla
  const tek = (uretici) => K.oneriler({ data: '[G]\nMotor koruma rölesi:\n', olgular: [parca(0, 'GV2ME14')], belgeler, bom: { kalemler: [{ uretici, ureticiKodu: 'GV2ME14' }] } })[0].oneri.tr;
  assert.strictEqual(tek('YILMAZ'), 'Yılmaz GV2ME14');
  assert.strictEqual(tek('ÖZDİSAN'), 'Özdisan GV2ME14');
  assert.strictEqual(tek('SMC'), 'SMC GV2ME14');
  assert.strictEqual(tek('Pnomek'), 'Pnomek GV2ME14');
});

/* ─── Bakım planı ve yedek parça (BOMX kütüphanesi) ───────── */

const KUTUPHANE = [
  { format: 'bomx-kutuphane', komponentler: [
    { id: 'a1', kod: '10 00001', ad: 'POMPA ORNEK P-100', uretici: 'ORNEK', ureticiKodu: 'P-100', teslimSuresi: 45, yedekParca: 'kritik',
      bakim: 'Haftalık: Salmastra kaçağını kontrol et\n500 saat: Rulmanları gresle', bakimEn: 'Weekly: Check the seal for leaks\n500 h: Grease the bearings',
      bakimDe: 'Wöchentlich: Dichtung auf Leckage prüfen' },
    { id: 'b2', kod: '10 00002', ad: 'FILTRE KARTUSU', yedekParca: 'sarf', bakim: 'Haftalık: Filtreyi temizle\nYıllık: Kartuşu değiştir',
      bakimEn: 'Weekly: Clean the filter\nYearly: Replace the cartridge' }
  ] },
  { komponentler: [
    { id: 'c3', kod: '10 00003', ad: 'SENSOR ORNEK S-1', yedekParca: 'onerilen' },
    { id: 'd4', kod: '10 00004', ad: 'KULLANILMAYAN PARCA', yedekParca: 'kritik', bakim: 'Günlük: Bu iş plana girmez' }
  ] }
];
const BOM_BAKIM = { kalemler: [
  { id: 'k1', komponentId: 'a1', kod: '10 00001', miktar: 1, referans: 'PE02' },
  { id: 'k2', komponentId: 'a1', kod: '10 00001', miktar: 1, referans: 'PE01' },
  { id: 'k3', komponentId: null, kod: '1000002', miktar: 2, birim: 'Adet' }, // kimliksiz: stok koduyla (boşluk fark etmez)
  { id: 'k4', komponentId: 'c3', kod: '10 00003', miktar: 4, referans: 'LS01, LS02' },
  { id: 'k5', kod: '99 99999', ad: 'SERBEST KALEM', miktar: 1 }
] };

test('bakım planı yalnız makinedeki parçalardan, periyot sırasıyla; aynı parça bir kez, kodlarıyla', () => {
  const kutuphane = K.kutuphaneDizini(KUTUPHANE.map((x) => JSON.stringify(x)));
  assert.strictEqual(kutuphane.sayi, 4);
  const b = K.bomKomponentleri(BOM_BAKIM, kutuphane);
  assert.strictEqual(b.bagli.length, 3, 'a1 iki kalemde, bir kez');
  assert.deepStrictEqual(b.bagli[0].referanslar, ['PE01', 'PE02']);
  assert.strictEqual(b.bagli[0].adet, 2);
  assert.strictEqual(b.baglanamayan.length, 1, 'serbest kalem kütüphanede yok');
  const plan = K.bakimPlani(BOM_BAKIM, kutuphane);
  assert.deepStrictEqual(plan.map((g) => g.periyot.id), ['haftalik', '500saat', 'yillik'], 'günlük iş (kullanılmayan parça) yok; saat yıllıktan önce');
  const haftalik = plan[0].isler;
  assert.deepStrictEqual(haftalik.map((x) => x.tr), ['Salmastra kaçağını kontrol et (PE01, PE02)', 'Filtreyi temizle (10 00002)']);
  assert.strictEqual(haftalik[0].en, 'Check the seal for leaks (PE01, PE02)');
  assert.strictEqual(haftalik[0].de, 'Dichtung auf Leckage prüfen (PE01, PE02)');
  assert.strictEqual(haftalik[1].de, '', 'DE yazılmamış');
  assert.strictEqual(plan[1].isler[0].de, '', 'DE alanında 500 saat satırı yok: çeviri yok');
  // Periyotlar: Türkçe, İngilizce, Almanca ve çalışma saati
  for (const [etiket, id] of [['Günlük', 'gunluk'], ['her hafta', 'haftalik'], ['Monthly', 'aylik'], ['3 ayda bir', '3aylik'], ['Halbjährlich', '6aylik'],
    ['Jährlich', 'yillik'], ['1.000 Betriebsstunden', '1000saat'], ['250 saatte bir', '250saat'], ['Not', null]]) {
    assert.strictEqual((K.periyotBul(etiket) || {}).id || null, id, etiket);
  }
});

test('yedek parça listesi: sınıf sırasıyla, konumu makine kodlarından; DATA satırı şablon biçiminde', () => {
  const kutuphane = K.kutuphaneDizini(KUTUPHANE);
  const y = K.yedekParcalar(BOM_BAKIM, kutuphane, new Map([['PE01', 'Yıkama pompası'], ['LS01', 'Seviye sensörü']]));
  assert.deepStrictEqual(y.map((x) => [x.kod, x.sinif]), [['10 00001', 'kritik'], ['10 00003', 'onerilen'], ['10 00002', 'sarf']], 'kullanılmayan kritik parça yok');
  assert.strictEqual(y[0].konum, 'PE01 Yıkama pompası; PE02');
  assert.strictEqual(K.parcaListesiSatiri(y[0]), 'X: 10 00001 | POMPA ORNEK P-100 | Kritik | [EKSİK] | PE01 Yıkama pompası; PE02 | Teslim süresi 45 gün');
  assert.strictEqual(K.parcaListesiSatiri(y[2]), 'X: 10 00002 | FILTRE KARTUSU | Tüketim | [EKSİK] |  | ');
  assert.strictEqual(y[1].adet, 4);
});

test('DATA bakım anahtarları kütüphaneden dolar; çevirisi eksikse ya da kılavuzda eksik iş varsa kendiliğinden yazılmaz', () => {
  const data = ['[BAKIM_PERIYOT]', 'Günlük bakım maddeleri:', 'Haftalık bakım maddeleri:', '@en Weekly maintenance items:', '500 saat bakım maddeleri:',
    'Yıllık bakım maddeleri: Tankı boşalt ve temizle; Kartuşu değiştir (10 00002)', '[BAKIM_GENEL]', 'Yıllık bakım sözleşmesi:', ''].join('\n');
  const belgeler = [{ id: 'bom1', tur: 'bom' }];
  const s = K.oneriler({ data, olgular: [], belgeler, bom: BOM_BAKIM, kutuphane: K.kutuphaneDizini(KUTUPHANE) });
  const bul = (a) => s.find((x) => x.anahtar === a);
  assert.strictEqual(bul('Günlük bakım maddeleri').durum, 'yok', 'makinede günlük iş yok');
  const h = bul('Haftalık bakım maddeleri');
  assert.strictEqual(h.durum, 'doldur');
  assert.strictEqual(h.oneri.tr, 'Salmastra kaçağını kontrol et (PE01, PE02); Filtreyi temizle (10 00002)');
  assert.strictEqual(h.oneri.en, 'Check the seal for leaks (PE01, PE02); Clean the filter (10 00002)');
  assert.ok(h.ceviriEksik && !K.yazilabilir(h), 'çok dilli DATA, DE satırı yok: elle');
  assert.strictEqual(h.kaynak.tur, 'bom');
  assert.strictEqual(h.kaynak.belge, 'bom1');
  const y = bul('Yıllık bakım maddeleri');
  assert.strictEqual(y.durum, 'ayni', 'kütüphanedeki iş kılavuzda var; makinenin kendi işi sorun değil');
  assert.ok(!bul('Yıllık bakım sözleşmesi'), 'bakım maddesi anahtarı değil');
  // Tek dilli DATA: çeviri gerekmez, kendiliğinden yazılır; kılavuzda eksik iş varsa eklenir (kullanıcı seçerse)
  const tek = K.oneriler({ data: '[B]\n500 saat bakım maddeleri:\nHaftalık bakım maddeleri: Filtreyi temizle\n', olgular: [], belgeler, bom: BOM_BAKIM, kutuphane: KUTUPHANE });
  const t500 = tek.find((x) => x.anahtar === '500 saat bakım maddeleri');
  assert.ok(K.yazilabilir(t500));
  assert.strictEqual(t500.oneri.tr, 'Rulmanları gresle (PE01, PE02)');
  const th = tek.find((x) => x.anahtar === 'Haftalık bakım maddeleri');
  assert.strictEqual(th.durum, 'farkli');
  assert.strictEqual(th.oneri.tr, 'Filtreyi temizle; Salmastra kaçağını kontrol et (PE01, PE02)');
  const r = K.uygula('[B]\n500 saat bakım maddeleri:\n', [t500]);
  assert.strictEqual(r.metin, '[B]\n500 saat bakım maddeleri: Rulmanları gresle (PE01, PE02)\n');
  // Kütüphane verilmezse bakım anahtarı yalnız boş olarak görünür
  assert.strictEqual(K.oneriler({ data, olgular: [], belgeler, bom: BOM_BAKIM }).find((x) => x.anahtar === 'Haftalık bakım maddeleri').durum, 'yok');
});

/* ─── Risk analizinden kılavuza ──────────────────────────── */

test('risk analizi: [B] önlemleri fazına göre kılavuz bölümüne, açık [Ö] önlemleri ve işaretler; KKD işaretlenir', () => {
  const RaMd = require(path.join(__dirname, '..', 'apps', 'rax', 'app', 'js', 'md.js'));
  const tehlikeler = ['# Tehlikeler', '## H-01 · Mekanik — ezilme (kapak)', '- tür: Mekanik', '- faz: Yükleme, boşaltma, bakım', '- önlemler:',
    '  - [M] Işık perdesi', '  - [B] Kapanma bölgesinde kimse bulunmamalı; bu kılavuzda belirtilmiştir', '    - en: Nobody in the closing zone', '    - de: Niemand im Schließbereich',
    '  - [Ö] Kenar koruması eklenecek', '## H-02 · Termal — sıcak yüzey', '- faz: Tüm fazlar', '- önlemler:',
    '  - [B] <b>UYARI</b> Koruyucu eldiven (M009) kullanılır', '  - [M] Yalıtım', '## H-03 · Elektrik', '- faz: Devreye alma', '- önlemler:', '  - [M] Pano kilitli', ''].join('\n');
  const sonuc = ['# Sonuç', 'Tamam.', '# İşaretler', '| Kod | Anlam | Konum |', '|---|---|---|', '| W017 | Sıcak yüzey | Tank kapağı |', '|  | en: Hot surface | en: Tank lid |',
    '| M003 | Kulaklık kullanın | Kabin |', ''].join('\n');
  const r = K.riskBilgileri([{ dosya: '03-tehlikeler.md', md: RaMd.parse(tehlikeler) }, { dosya: '07-sonuc.md', md: RaMd.parse(sonuc) }], RaMd);
  assert.strictEqual(r.tehlikeSayisi, 3);
  assert.strictEqual(r.bilgiler.length, 2, 'yalnız [B]');
  const [b1, b2] = r.bilgiler;
  assert.deepStrictEqual([b1.tehlike, b1.bolumler], ['H-01', ['7 Kullanım', '9 Bakım']]);
  assert.strictEqual(b1.metin.en, 'Nobody in the closing zone');
  assert.strictEqual(b1.metin.de, 'Niemand im Schließbereich');
  assert.strictEqual(b1.dosya, '03-tehlikeler.md');
  assert.ok(b1.satir > 0);
  assert.strictEqual(b1.kkd, false);
  assert.deepStrictEqual(b2.bolumler, ['2 Güvenlik']);
  assert.strictEqual(b2.metin.tr, 'UYARI Koruyucu eldiven (M009) kullanılır', 'HTML temizlenir');
  assert.strictEqual(b2.kkd, true);
  assert.deepStrictEqual(r.acik.map((a) => [a.tehlike, a.metin.tr]), [['H-01', 'Kenar koruması eklenecek']]);
  assert.deepStrictEqual(r.isaretler.map((x) => [x.kod, x.anlam.tr, x.konum.en]), [['W017', 'Sıcak yüzey', 'Tank lid'], ['M003', 'Kulaklık kullanın', '']]);
  assert.strictEqual(K.standartSembol('W017').dosya, 'warning2');
  assert.strictEqual(K.standartSembol('m 009').dosya, 'kkd4', 'yazım farkı önemsiz');
  assert.strictEqual(K.standartSembol('M003'), null, 'kulaklık standart 20 sembolde yok');
  assert.deepStrictEqual(K.fazBolumleri('Taşıma, kurulum, devreden çıkarma'), ['4 Taşıma', '5 Kurulum', '12 Devreden çıkarma']);
  assert.deepStrictEqual(K.fazBolumleri(''), ['2 Güvenlik'], 'tanınmayan faz güvenlik bölümüne');
  assert.deepStrictEqual(K.riskBilgileri([], null), { bilgiler: [], acik: [], isaretler: [], tehlikeSayisi: 0, aksiyonlar: [], standartSayisi: 0 }, 'okuyucu yoksa boş');
});

test('teknik dosya: belge türleri kalemlere, hazırlık (çelişki, [EKSİK], açık önlem ve aksiyon)', () => {
  const RaMd = require(path.join(__dirname, '..', 'apps', 'rax', 'app', 'js', 'md.js'));
  const proje = ['# Standartlar', '| Standart | Konu |', '|---|---|', '| EN ISO 12100 | Risk |', '| EN 60204-1 | Elektrik |', ''].join('\n');
  const sonuc = ['# Aksiyonlar', '| No | Aksiyon | Ref | Sorumlu | Termin | Durum |', '|---|---|---|---|---|---|',
    '| A-01 | Çapak kontrolü | H-12 | Kalite | Sevk | açık |', '|  | en: Burr check |  |  |  |  |', '| A-02 | Etiket | H-16 | Üretim | Sevk | kapalı |', ''].join('\n');
  const risk = K.riskBilgileri([{ dosya: '00-proje.md', md: RaMd.parse(proje) }, { dosya: '07-sonuc.md', md: RaMd.parse(sonuc) }], RaMd);
  assert.strictEqual(risk.standartSayisi, 2);
  assert.deepStrictEqual(risk.aksiyonlar.map((a) => [a.no, a.acik, a.aksiyon.en]), [['A-01', true, 'Burr check'], ['A-02', false, '']]);
  const td = K.teknikDosya({ turler: ['layout', 'pano', 'bom', 'risk', 'kilavuz'], bulgular: [{ seviye: 'celiski' }, { seviye: 'fark' }],
    data: '[A]\nX: [EKSİK]\nY: [EKSİK E3]\nZ: 1\n', risk });
  const k = (id) => td.kalemler.find((x) => x.id === id);
  assert.strictEqual(k('tanim').durum, 'var', 'kılavuz ya da layout yeter');
  assert.strictEqual(k('kumanda').durum, 'kismen', 'elektrik var, akışkan şeması (P&ID / pnömatik) yok');
  assert.deepStrictEqual(k('kumanda').yok, ['sema', 'pid', 'pnomatik']);
  assert.strictEqual(k('standartlar').durum, 'var');
  assert.strictEqual(k('standartlar').not, '2 standart');
  assert.strictEqual(k('test').durum, 'yok');
  assert.strictEqual(k('beyan').durum, 'yok');
  const h = (id) => td.hazirlik.find((x) => x.id === id);
  assert.deepStrictEqual([h('celiski').durum, h('celiski').not], ['uyari', '1 çelişki']);
  assert.deepStrictEqual([h('kilavuz-eksik').durum, h('kilavuz-eksik').not], ['uyari', '2 yer']);
  assert.deepStrictEqual([h('risk-acik').durum, h('risk-aksiyon').durum, h('risk-aksiyon').not], ['tamam', 'uyari', 'A-01']);
  // Denetim bitmeden çelişki "bekliyor"; kılavuzu olmayan makinede kılavuz satırı yok
  const bos = K.teknikDosya({ turler: ['bom'], bulgular: null, data: null, risk: null });
  assert.strictEqual(bos.hazirlik.find((x) => x.id === 'celiski').durum, 'bekliyor');
  assert.ok(!bos.hazirlik.some((x) => x.id === 'kilavuz-eksik'));
  assert.strictEqual(bos.kalemler.filter((x) => x.durum === 'var').length, 1, 'yalnız parça listesi');
});

test('teslim paketi ve hazırlık: orijinal dil, kılavuzun "verilir" dediği ekler, taslak belge, risk analizi + LVD; "kapandı" kapalıdır', () => {
  const belgeler = [{ id: 'k', tur: 'kilavuz' }, { id: 'r', tur: 'risk' }, { id: 'l', tur: 'lvd' }, { id: 'c', tur: 'ce' }, { id: 's', tur: 'sema' }];
  const olgular = [
    { belge: 'k', konu: 'kilavuz-dil', orijinal: ['tr'], ceviri: ['en', 'de'], diller: ['tr', 'en', 'de'], acik: false },
    { belge: 'r', konu: 'belge-durumu', yayin: false, rev: '01', dokuman: 'RA-1' },
    { belge: 'l', konu: 'belge-durumu', yayin: true, rev: '00', dokuman: 'LVD-1-00' },
    { belge: 'r', konu: 'lvd-no', metin: 'LVD-1-00' },
    { belge: 'l', konu: 'test-durumu', bos: [{ ad: 'Artık gerilim', madde: '§18.5 · §6.2.4' }] }
  ];
  const data = ['[DOKUMANLAR]', 'AB Uygunluk Beyanı: Makineyle birlikte verilir', 'Elektrik devre şeması: Makineyle birlikte ek doküman olarak verilir',
    'Yerleşim (layout) resmi: Makineyle birlikte verilir', 'Pnömatik şema: verilmez', 'Yedek parça listesi: Bu kılavuzun 13.3 bölümünde verilir',
    'Bileşen kullanım kılavuzları: ek olarak verilir', ''].join('\n');
  const t = K.teslimPaketi({ turler: belgeler.map((b) => b.tur), belgeler, olgular, data });
  const bul = (rx) => t.find((x) => rx.test(x.ad));
  assert.strictEqual(bul(/orijinal \(TR\)/).durum, 'uyari');
  assert.strictEqual(bul(/çeviriler \(EN, DE\)/).durum, 'var');
  assert.strictEqual(bul(/Yerleşim/).durum, 'yok', 'kılavuz "verilir" diyor, sistemde yok');
  assert.strictEqual(bul(/Elektrik şeması/).durum, 'var');
  assert.ok(!bul(/Pnömatik/), '"verilmez" yazan girmez');
  assert.strictEqual(bul(/Yedek parça/).durum, 'var');
  assert.strictEqual(bul(/Bileşen kullanım/).durum, 'elle');
  assert.strictEqual(t.filter((x) => /AB uygunluk/.test(x.ad)).length, 1, 'beyan bir kez');
  assert.strictEqual(bul(/Risk analizi/).durum, 'uyari', 'taslak');
  assert.ok(/LVD-1-00/.test(bul(/LVD test raporu/).ad));
  // Orijinal dil bilerek yazılmışsa uyarı yok
  const t2 = K.teslimPaketi({ turler: ['kilavuz'], belgeler, olgular: [{ belge: 'k', konu: 'kilavuz-dil', orijinal: ['en'], ceviri: ['tr', 'de'], acik: true }], data: null });
  assert.strictEqual(t2[0].durum, 'var');
  assert.ok(t2.some((x) => /AB uygunluk/.test(x.ad) && x.durum === 'yok'));
  // Hazırlık: taslak, yapılmamış test, orijinal dil
  const bulgular = [{ konu: 'kilavuz-dil', seviye: 'eksik', baslik: 'x' }, { konu: 'belge-durumu', seviye: 'celiski', baslik: 'Risk analizi: A-01 kapandı ama önlemi hâlâ açık ([Ö])' }];
  const td = K.teknikDosya({ turler: belgeler.map((b) => b.tur), bulgular, olgular, data: '', risk: null });
  const h = (id) => td.hazirlik.find((x) => x.id === id);
  assert.deepStrictEqual([h('yayin').durum, h('yayin').not], ['uyari', 'RA-1 Rev 01']);
  assert.strictEqual(h('durum-celiski').durum, 'uyari');
  assert.ok(/Artık gerilim/.test(h('testler').not));
  assert.strictEqual(h('orijinal-dil').durum, 'uyari');
  // Aksiyon durumu R&AX kuralıyla: "kapandı", "kapalı", "tamam" kapalı; "uygulanmayacak" reddedildi; öbürü açık
  const RaMd = require(path.join(__dirname, '..', 'apps', 'rax', 'app', 'js', 'md.js'));
  const md = RaMd.parse(['# Aksiyonlar', '| No | Aksiyon | Durum |', '|---|---|---|', '| A-01 | x | kapandı |', '| A-02 | y | kapalı |', '| A-03 | z | açık |',
    '| A-04 | w | uygulanmayacak |', '| A-05 | v | devam ediyor |', ''].join('\n'));
  assert.deepStrictEqual(K.riskBilgileri([{ dosya: 'x.md', md }], RaMd).aksiyonlar.filter((a) => a.acik).map((a) => a.no), ['A-03', 'A-05']);
});

/* ─── Model + fark ──────────────────────────────────────── */

test('model + fark: aynı model, temel seçimi; künye, BOM ve DATA farkı', () => {
  assert.ok(K.ayniModel('KBN 2B 1650', 'KBN 2B 1650 P'));
  assert.ok(K.ayniModel('ORN-90', 'ORN 90 7500 2B'), 'kısa yazım');
  assert.ok(!K.ayniModel('KBN 2B 1650', 'KBN 1B 1850'));
  assert.ok(!K.ayniModel('KBN 2B 1650', 'KBN 2B 1350'));
  assert.ok(!K.ayniModel('KBN', 'KBN 2B 1650'), 'boyutsuz yazım aynı model sayılmaz');
  const makineler = [
    { seri: '1000003', model: 'KBN 2B 1650', turler: ['bom'] },
    { seri: '1000001', model: 'KBN 2B 1650', turler: ['bom', 'kilavuz'] },
    { seri: '1000002', model: 'KBN 2B 1650 P', turler: ['kilavuz'] },
    { seri: '1000004', model: 'KBN 1B 1850', turler: ['kilavuz'] }
  ];
  assert.deepStrictEqual(K.modelKardesleri(makineler[0], makineler).map((m) => m.seri), ['1000002', '1000001'], 'kılavuzu olan, sonra yeni seri önce');
  // Künye farkı: makineye özgü bilgiler (seri, müşteri, rapor no, test tarihi) sayılmaz
  const kunye = (deger) => [{ ad: 'X', satirlar: Object.entries(deger).map(([konu, d]) => ({ konu, ad: konu, deger: d })) }];
  const f = K.kunyeFarki(kunye({ seri: '1', musteri: 'A', guc: '22,74 kW', gerilim: '400 V', agirlik: '1200 kg' }), kunye({ seri: '2', musteri: 'B', guc: '25 kW', gerilim: '400 V', hava: '6 bar' }));
  assert.deepStrictEqual(f.map((x) => [x.konu, x.a, x.b]), [['guc', '22,74 kW', '25 kW'], ['agirlik', '1200 kg', '']]);
  // BOM farkı stok koduyla (boşluk fark etmez), aynı kodun kalemleri toplanır
  const b = K.bomFarki({ kalemler: [{ kod: '10 00001', ad: 'POMPA', miktar: 1 }, { kod: '10 00001', ad: 'POMPA', miktar: 1 }, { kod: '10 00002', ad: 'VALF', miktar: 4 }] },
    { kalemler: [{ kod: '1000001', ad: 'POMPA', miktar: 3 }, { kod: '10 00003', ad: 'SENSOR', miktar: 1 }] });
  assert.deepStrictEqual(b.eklenen.map((x) => x.kod), ['10 00003']);
  assert.deepStrictEqual(b.cikan.map((x) => x.kod), ['10 00002']);
  assert.deepStrictEqual(b.adet.map((x) => [x.kod, x.a, x.b]), [['1000001', 2, 3]]);
  // DATA farkı: farklı değer, boş/eksik yok sayılır, tablo satırları küme
  const A = ['[PROJE]', 'Seri numarası: 1000001', 'Model: KBN 2B 1650', 'Opsiyon: Kurutma', '[ELEKTRIK]', 'Toplam güç (kW): 22,74', 'Notlar: [EKSİK]',
    '[MOTOR]', 'M1: Pompa | 3', 'M2: Fan | 1,5', '[PARCA_LISTESI]', 'X: 10 00001 | Pompa | Kritik', 'X: ', ''].join('\n');
  const B = ['[PROJE]', 'Seri numarası: 1000003', 'Model: KBN 2B 1650', 'Yeni anahtar: var', '[ELEKTRIK]', 'Toplam güç (kW): 25', 'Notlar:',
    '[MOTOR]', 'M1: Pompa | 3', 'M2: Fan | 2,2', '[PARCA_LISTESI]', 'X: 10 00001 | Pompa | Kritik', 'X: 10 00003 | Sensör | Önerilen', ''].join('\n');
  const d = K.dataFarki(A, B);
  assert.deepStrictEqual(d.farkli.map((x) => [x.blok, x.anahtar, x.a, x.b]), [['PROJE', 'Seri numarası', '1000001', '1000003'], ['ELEKTRIK', 'Toplam güç (kW)', '22,74', '25']]);
  assert.deepStrictEqual(d.yalnizA.map((x) => x.anahtar), ['Opsiyon']);
  assert.deepStrictEqual(d.yalnizB.map((x) => x.anahtar), ['Yeni anahtar']);
  assert.deepStrictEqual(d.tablo, [{ blok: 'MOTOR', eklenen: ['M2: Fan | 2,2'], cikan: ['M2: Fan | 1,5'] },
    { blok: 'PARCA_LISTESI', eklenen: ['10 00003 | Sensör | Önerilen'], cikan: [] }]);
});

/* ─── Yazma ─────────────────────────────────────────────── */

test('yazma: yalnız seçilen satırlar ve çeviri satırları değişir, satır sonları korunur', async () => {
  const { satirlar } = await hazirla();
  const secilen = satirlar.filter(K.yazilabilir);
  const crlf = DATA.replace(/\n/g, '\r\n');
  const r = K.uygula(crlf, secilen);
  assert.ok(r.yazilan >= secilen.length);
  assert.ok(!/[^\r]\n/.test(r.metin), 'CRLF kalır');
  const satir = (s) => r.metin.split('\r\n').find((x) => x.startsWith(s));
  assert.strictEqual(satir('Besleme gerilimi (V)'), 'Besleme gerilimi (V): 380');
  assert.strictEqual(satir('@en Supply voltage (V)'), '@en Supply voltage (V):', 'boş çeviri satırı boş kalır');
  assert.strictEqual(satir('Toplam kurulu güç (kW)'), 'Toplam kurulu güç (kW): 22,74');
  assert.strictEqual(satir('@de Steuerspannung'), '@de Steuerspannung: 24 V DC / 220 V AC Schützspulen');
  assert.strictEqual(satir('Besleme frekansı (Hz)'), 'Besleme frekansı (Hz): 60', 'farklı değere dokunulmaz');
  assert.strictEqual(satir('Önerilen besleme sigortası'), 'Önerilen besleme sigortası / devre kesici:', 'çevirisi eksik olan yazılmaz');
  assert.strictEqual(satir('Gövde yüksekliği (mm)'), 'Gövde yüksekliği (mm): 2213');
  // Yazılan metin yeniden okununca o anahtarlar artık "aynı"
  const { makine } = ornek();
  const tekrar = K.oneriler({ data: r.metin, olgular: (await D.denetle(makine, O.okuyucuKur(ornek().dosyalar))).olgular, belgeler: makine.belgeler, layout: LAYOUT,
    layoutBelge: makine.belgeler.find((b) => b.tur === 'layout').id, bom: ornek().bom });
  for (const s of secilen) assert.strictEqual(tekrar.find((x) => x.anahtar === s.anahtar).durum, 'ayni', `${s.anahtar}: yazıldıktan sonra aynı`);
});

/* ─── Çalıştır ──────────────────────────────────────────── */

(async () => {
  let gecen = 0;
  for (const [ad, fn] of testler) {
    try {
      await fn();
      gecen += 1;
      console.log(`TAMAM  ${ad}`);
    } catch (e) {
      console.log(`HATA   ${ad}\n       ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e}`);
    }
  }
  console.log(`${gecen}/${testler.length} test geçti`);
  if (gecen !== testler.length) process.exit(1);
})();
