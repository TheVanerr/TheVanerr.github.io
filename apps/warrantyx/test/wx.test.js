const test = require('node:test');
const assert = require('node:assert/strict');

const WxDb = require('../ortak/wx-db.js');
const WxGitHub = require('../ortak/wx-github.js');
const WxKayit = require('../codes/kayit.js');
const WxMetin = require('../codes/metin.js');
const PidPdf = require('../codes/pdf.js');
const { createFakeGitHub } = require('./fake-github.js');

const str = (b) => new TextDecoder().decode(b);
const README = { message: 'WarrantyX veri deposu', text: '# WarrantyX veri deposu\n\nDolfin garanti belgeleri. Dosyaları elle değiştirmeyin.\n' };

function device(hub, klasor, fetchFn) {
  const remote = WxGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: fetchFn || hub.fetchFn, readme: README, klasor });
  return WxDb.createDb({
    local: WxDb.memoryLocal(),
    remote,
    now: () => { hub.clock.now += 1000; return hub.clock.now; },
    flushMs: 3600000
  });
}

/* ─── Kayıt modeli ──────────────────────────────────────── */

test('boş belge geçerli varsayılanlarla gelir, bilinmeyen değerler düzeltilir', () => {
  const b = WxKayit.belgeNormalize({ seriNo: '  0699051 ', dil: 'fr', kapak: 'yok', garantiSuresi: '5yil', bolumler: { sartlar: false, servis: true } });
  assert.equal(b.seriNo, '0699051');
  assert.equal(b.dil, 'tr');
  assert.equal(b.kapak, '');
  assert.equal(b.garantiSuresi, '13ay', 'bilinmeyen garanti süresi 13 ay olur');
  assert.deepEqual(b.bolumler, { kapak: true, sartlar: false, belge: true }, 'servis kayıt sayfası kaldırıldı');
  assert.equal(b.satici.ayni, true);
  assert.match(WxKayit.bosBelge().teslimTarihi, /^\d{4}-\d{2}-\d{2}$/);
});

test('eski kayıttaki belge no, fatura no ve tarihi, teslim yeri, iç not ve belgeye özel garanti süresi atılır', () => {
  const b = WxKayit.belgeNormalize({ seriNo: 'X', belgeNo: 'GB-2026-001', faturaNo: 'F-12', faturaTarihi: '2026-11-01', teslimYeri: 'Ankara', teslimTarihi: '2026-11-02', not: 'iç not', garantiYil: 3, garantiSaat: 4000 });
  for (const alan of ['belgeNo', 'faturaNo', 'faturaTarihi', 'teslimYeri', 'not', 'garantiYil', 'garantiSaat']) assert.ok(!(alan in b), `${alan} kalmamalı`);
  assert.equal(b.teslimTarihi, '2026-11-02', 'teslim tarihi kalır');
  for (const id of ['tr', 'en', 'de']) {
    const t = WxMetin.dil(id).belge;
    assert.ok(!('fatura' in t) && !('teslimYeri' in t), `${id}: garanti belgesinde fatura tarihi ve teslim yeri yazmaz`);
  }
});

test('garanti süresi belgede seçilir (13 ay ya da 2 yıl); çalışma saati, boş kapak ve satıcı ayarlardan gelir', () => {
  const a = WxKayit.ayarlariNormalize({ garantiYil: 3, kapakTasarimi: 'kose' });
  assert.equal(a.kapakTasarimi, 'bant', 'kaldırılan kapak tasarımı Kırmızı Bant olur');
  assert.ok(!('garantiYil' in a), 'garanti süresi ayarlarda değil, belgede');
  let e = WxKayit.etkin({ seriNo: 'X' }, a);
  assert.deepEqual(e.garanti, { sayi: 13, birim: 'ay', sartYil: 1 }, 'varsayılan 13 ay');
  assert.equal(e.garantiSaat, 2500);
  assert.equal(e.kapak, 'bant');
  assert.equal(e.satici.unvan, 'CNK ELEKTRONİK MAKİNE SANAYİ A.Ş.');
  assert.equal(e.satici.eposta, 'dolfin@dolfintr.com', 'satıcı imalatçıyla aynıyken e-posta dolfin@dolfintr.com');
  e = WxKayit.etkin({ seriNo: 'X', garantiSuresi: '2yil', garantiYil: '3', garantiSaat: 4000, kapak: 'foto', satici: { ayni: false, unvan: 'BAYİ A.Ş.' } }, a);
  assert.equal(e.belge.kapak, '');
  assert.deepEqual(e.garanti, { sayi: 2, birim: 'yil', sartYil: 2 });
  assert.equal(e.garantiSaat, 2500, 'eski belgedeki çalışma saati yok sayılır');
  assert.equal(e.kapak, 'bant');
  assert.equal(e.satici.unvan, 'BAYİ A.Ş.');
  assert.equal(e.satici.adres, '');
});

test('ayarlarda silinen alan boş kalır, eksik alan varsayılanla dolar', () => {
  const a = WxKayit.ayarlariNormalize({ surum: 2, imalatci: { faks: '', eposta: '' }, belgeNoOnek: 'GB', urunCinsi: { en: 'WASHER' } });
  assert.equal(a.imalatci.faks, '');
  assert.equal(a.imalatci.eposta, '', 'yeni ayarlarda silinen e-posta boş kalır');
  assert.equal(WxKayit.ayarlariNormalize({ surum: 1, imalatci: { eposta: '' } }).imalatci.eposta, 'dolfin@dolfintr.com', 'eski ayarlardaki boş e-posta yeni varsayılanı alır');
  assert.equal(WxKayit.ayarlariNormalize({ surum: 1, imalatci: { eposta: 'x@y.com' } }).imalatci.eposta, 'x@y.com');
  assert.equal(a.imalatci.telefon, '+90 312 267 30 15 (pbx)');
  assert.ok(!('belgeNoOnek' in a), 'belge no öneki kaldırıldı');
  assert.equal(a.urunCinsi.en, 'WASHER');
  assert.equal(a.urunCinsi.de, 'INDUSTRIELLE TEILEREINIGUNGSMASCHINE');
});

test('seri no dosya adı olur; sorunlu karakterler atılır, çakışma kopyası belge sayılmaz', () => {
  assert.equal(WxKayit.belgeYolu('0699051'), 'belgeler/0699051.json');
  assert.equal(WxKayit.belgeYolu('ÇİŞ:12*  A.'), 'belgeler/ÇİŞ_12_ A.json');
  assert.equal(WxKayit.seriHatasi(''), 'Seri No gerekli.');
  assert.ok(WxKayit.seriHatasi('a/b'));
  assert.ok(WxKayit.seriHatasi('..'));
  assert.equal(WxKayit.seriHatasi('0699051'), '');
  assert.ok(WxKayit.belgeYoluMu('belgeler/0699051.json'));
  assert.ok(!WxKayit.belgeYoluMu('belgeler/0699051.json.catisma-20261110-120000'));
  assert.ok(!WxKayit.belgeYoluMu('belgeler/alt/x.json'));
  assert.ok(!WxKayit.belgeYoluMu('ayarlar.json'));
});

test('silme onayı GitHub gibi: seri no ve /onaylıyorum baştan sona aynen yazılmalı', () => {
  assert.equal(WxKayit.silmeOnayMetni(' 0699051 '), '0699051/onaylıyorum');
  assert.ok(WxKayit.silmeOnaylandi('0699051', '0699051/onaylıyorum'));
  assert.ok(WxKayit.silmeOnaylandi('0699051', '  0699051/onaylıyorum '), 'baştaki ve sondaki boşluk sayılmaz');
  for (const yanlis of ['', '0699051', 'onaylıyorum', '0699051/onaylıyoru', '0699051/onayliyorum', '0699051/ONAYLIYORUM', '0699052/onaylıyorum', '0699051 /onaylıyorum', 'x0699051/onaylıyorum']) {
    assert.ok(!WxKayit.silmeOnaylandi('0699051', yanlis), `"${yanlis}" silmeyi açmamalı`);
  }
  assert.ok(!WxKayit.silmeOnaylandi('', '/onaylıyorum'), 'seri no boşsa silme açılmaz');
});

test('firma kodu: büyük harf, Türkçe harf İngilizceye, yalnız harf ve rakam, en çok 6 karakter', () => {
  assert.equal(WxKayit.firmaKodu('ORNEKFIRMA GmbH'), 'ORNEKF');
  assert.equal(WxKayit.firmaKodu('ORNEKF.GMBH'), 'ORNEKF');
  assert.equal(WxKayit.firmaKodu('Örnekçi'), 'ORNEKC');
  assert.equal(WxKayit.firmaKodu('çiğdem'), 'CIGDEM');
  assert.equal(WxKayit.firmaKodu('Öz Şahin'), 'OZSAHI');
  assert.equal(WxKayit.firmaKodu('ırmak'), 'IRMAK');
  assert.equal(WxKayit.firmaKodu('Âlîûs'), 'ALIUS');
  assert.equal(WxKayit.firmaKodu(''), '');
});

test('PDF dosya adı: seri-firma kodu-model WARRANTY CERTIFICATE; dil eki yok', () => {
  const b = { seriNo: '1234567', musteri: 'FIRMA', model: 'MAKINE 1', dil: 'de' };
  assert.equal(WxKayit.pdfDosyaAdi(b), '1234567-FIRMA-MAKINE 1 WARRANTY CERTIFICATE.pdf');
  assert.equal(WxKayit.pdfDosyaAdi(b, 'garanti'), '1234567-FIRMA-MAKINE 1 WARRANTY CERTIFICATE.pdf');
  // Boş alan atlanır; Windows'ta yasak işaretler "-" olur
  assert.equal(WxKayit.pdfDosyaAdi({ seriNo: '1234567', model: 'MAKINE 1' }), '1234567-MAKINE 1 WARRANTY CERTIFICATE.pdf');
  assert.equal(WxKayit.pdfDosyaAdi({ seriNo: 'A/B', musteri: 'C:D' }), 'A-B-CD WARRANTY CERTIFICATE.pdf');
  // Müşterinin tam adı belgede kalır, PDF adında firma kodu yazar
  assert.equal(WxKayit.pdfDosyaAdi({ seriNo: '1234567', musteri: 'Örnek Firma GmbH', model: 'MAKINE 1' }), '1234567-ORNEKF-MAKINE 1 WARRANTY CERTIFICATE.pdf');
  assert.equal(WxKayit.belgeNormalize({ seriNo: '1234567', musteri: 'Örnek Firma GmbH' }).musteri, 'Örnek Firma GmbH');
  assert.equal(WxKayit.tarihYaz('2026-11-10'), '10.11.2026');
  assert.equal(WxKayit.tarihYaz(''), '');
});

test('JSON dosyası Türkçe harfleri korur ve geri okunur', () => {
  const b = WxKayit.belgeNormalize({ seriNo: 'Ş1', musteri: 'İĞNE ÇÖZÜM' });
  const back = WxKayit.belgeNormalize(WxKayit.decode(WxKayit.encode(b)));
  assert.deepEqual(back, b);
  assert.ok(str(WxKayit.encode(b)).includes('İĞNE ÇÖZÜM'));
});

/* ─── CE belgesi ────────────────────────────────────────── */

test('CE belgesi: ürün bilgileri taranmış belgedeki gibi gelir, silinen alan boş kalır', () => {
  const b = WxKayit.ceNormalize({ seriNo: ' 0299089 ', dil: 'fr', imza: '../x', marka: '', urunAdi: { en: 'TURN TABLE PARTS WASHERS ™' } });
  assert.equal(b.seriNo, '0299089');
  assert.equal(b.dil, 'en', 'CE belgesi TR, EN ya da DE; bilinmeyen dil EN olur');
  assert.equal(WxKayit.ceNormalize({ dil: 'tr' }).dil, 'tr');
  assert.equal(b.model, 'LYM 1350 NS');
  assert.equal(b.urunAdi, undefined, 'ürün adı belgede tutulmaz (eski kayıttaki de alınmaz): CE metninde sabit');
  assert.equal(b.lvdRapor, '62024041.001');
  assert.equal(b.riskRapor, 'RA62024041001');
  assert.equal(b.marka, '', 'silinen alan varsayılana dönmez');
  assert.equal(b.imza, '', 'geçersiz imza adı alınmaz');
  assert.equal(b.tarih, '');
  const bos = WxKayit.bosCe(new Date(2026, 10, 16));
  assert.equal(bos.tarih, '2026-11-16');
  assert.equal(bos.imalYili, '2026');
  assert.equal(bos.seriNo, '', 'seri no ve tarih şablonda boş: belgede doldurulur');
});

test('CE distribütörü: liste ayarlardan gelir, belgede yalnız kodu durur', () => {
  assert.deepEqual(WxKayit.ayarlariNormalize(null).distributorler, [], 'programda distribütör yok: firma bilgisi veri deposunda');
  const a = WxKayit.ayarlariNormalize({
    distributorler: [
      { kod: 'Ornek-A', ad: 'ORNEK A', unvan: 'Ornek A GmbH', yetkili: ' Kisi A ', adres: { en: 'STR. 1, 10000 STADT / GERMANY', de: 'STR. 1, 10000 STADT / DEUTSCHLAND' } },
      { kod: 'ornek-a', unvan: 'tekrar' },
      { kod: '../x', unvan: 'geçersiz' },
      { kod: 'ornek-b', unvan: 'Ornek B', adres: 'ADRES B' }
    ]
  });
  assert.deepEqual(a.distributorler.map((d) => d.kod), ['ornek-a', 'ornek-b'], 'geçersiz ve tekrar eden kod alınmaz');
  assert.equal(a.distributorler[0].adres.tr, 'STR. 1, 10000 STADT / GERMANY', 'dili yazılmamış adres İngilizcesini alır');
  assert.equal(a.distributorler[0].yetkili, 'Kisi A');
  assert.equal(a.distributorler[1].yetkili, '', 'yetkili kişi isteğe bağlı');
  assert.equal(a.distributorler[1].ad, 'ORNEK-B');
  assert.equal(a.distributorler[1].adres.de, 'ADRES B');

  const b = WxKayit.ceNormalize({ seriNo: '1', distributor: 'ornek-a' });
  assert.equal(b.distributor, 'ornek-a');
  assert.equal(WxKayit.ceNormalize({}).distributor, '', 'eski CE belgesinde distribütör yok');
  assert.equal(WxKayit.ceDistributoru(b, a).unvan, 'Ornek A GmbH');
  assert.equal(WxKayit.ceDistributoru({ distributor: 'yok' }, a), null, 'ayarlardan silinen distribütör belgeye yazılmaz');
  assert.equal(WxKayit.ceDistributoru(WxKayit.ceNormalize({}), a), null);
  for (const id of ['tr', 'en', 'de']) {
    assert.ok(WxMetin.ceDil(id).abEtiket, `${id}: distribütör etiketi var`);
    assert.ok(WxMetin.ceDil(id).abYetkili, `${id}: yetkili kişi etiketi var`);
    assert.equal(WxMetin.ceDil(id).web, 'www.dolfintr.com  - dolfin@dolfintr.com');
  }
});

test('CE belgesi ce/ klasöründe durur; garanti belgesiyle aynı seri no çakışmaz', () => {
  assert.equal(WxKayit.ceYolu('0299089'), 'ce/0299089.json');
  assert.ok(WxKayit.ceYoluMu('ce/0299089.json'));
  assert.ok(!WxKayit.ceYoluMu('belgeler/0299089.json'));
  assert.ok(!WxKayit.belgeYoluMu('ce/0299089.json'));
  assert.ok(!WxKayit.ceYoluMu('ce/0299089.json.catisma-20261116-120000'));
  assert.ok(WxKayit.imzaYoluMu('imzalar/imza-07.png'));
  assert.ok(!WxKayit.imzaYoluMu('imzalar/alt/imza.png'));
  assert.equal(WxKayit.imzaAdi('imzalar/imza-07.png'), 'imza-07');
  assert.equal(WxKayit.imzaAdiTemizle('İMZA 07.PNG'), 'imza-07');
  assert.equal(WxKayit.imzaAdiTemizle('.png'), 'imza');
});

test('CE PDF dosya adı: seri-firma kodu-model EC DECLARATION OF CONFORMITY; dil eki yok', () => {
  const b = { seriNo: '1234567', musteri: 'FIRMA', model: 'MAKINE 1', dil: 'de' };
  assert.equal(WxKayit.pdfDosyaAdi(b, 'ce'), '1234567-FIRMA-MAKINE 1 EC DECLARATION OF CONFORMITY.pdf');
  assert.equal(WxKayit.pdfDosyaAdi({ seriNo: '1234567', musteri: '', model: 'MAKINE 1' }, 'ce'), '1234567-MAKINE 1 EC DECLARATION OF CONFORMITY.pdf');
  assert.equal(WxKayit.pdfDosyaAdi({ seriNo: '1234567', musteri: 'Örnek Firma GmbH', model: 'MAKINE 1' }, 'ce'), '1234567-ORNEKF-MAKINE 1 EC DECLARATION OF CONFORMITY.pdf');
  assert.deepEqual(WxMetin.CE_DIL_SIRASI.map(([id]) => id), ['tr', 'en', 'de'], 'CE dilleri TR, EN, DE sırasıyla');
});

/** Sıralı deneme üreteci: Math.random yerine */
function uretec(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const IMZALAR = Array.from({ length: 23 }, (_, i) => `imza-${String(i + 1).padStart(2, '0')}`);

test('her yeni CE belgesine rastgele imza gelir, bir önceki CE belgesindeki imza gelmez', () => {
  const rnd = uretec(7);
  const belgeler = [];
  const sayac = new Map();
  for (let i = 0; i < 2000; i += 1) {
    const imza = WxKayit.yeniCeImzasi(belgeler, IMZALAR, rnd);
    assert.ok(IMZALAR.includes(imza));
    if (belgeler.length) assert.notEqual(imza, belgeler[belgeler.length - 1].imza, `${i}. belge öncekinin imzasını aldı`);
    belgeler.push({ olusturma: new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString(), imza });
    sayac.set(imza, (sayac.get(imza) || 0) + 1);
  }
  assert.equal(sayac.size, 23, 'her imza kullanılır');
  for (const [imza, n] of sayac) assert.ok(n > 50 && n < 130, `${imza} ${n} kez: dağılım düzgün değil`);
  // Liste sırası önemli değil: bir önceki belge en son oluşturulandır
  const karisik = [belgeler[5], belgeler[belgeler.length - 1], belgeler[0]];
  for (let i = 0; i < 200; i += 1) assert.notEqual(WxKayit.yeniCeImzasi(karisik, IMZALAR, rnd), belgeler[belgeler.length - 1].imza);
});

test('imza seçimi: hiç imza yoksa boş, tek imza varsa o; imza değiştirince komşu belgelerinki gelmez', () => {
  assert.equal(WxKayit.yeniCeImzasi([], [], Math.random), '');
  assert.equal(WxKayit.yeniCeImzasi([{ olusturma: '2026-01-01', imza: 'a' }], ['a'], Math.random), 'a');
  const rnd = uretec(3);
  const belgeler = [
    { path: 'ce/1.json', belge: { olusturma: '2026-01-01T00:00:00Z', imza: 'imza-01' } },
    { path: 'ce/2.json', belge: { olusturma: '2026-01-02T00:00:00Z', imza: 'imza-02' } },
    { path: 'ce/3.json', belge: { olusturma: '2026-01-03T00:00:00Z', imza: 'imza-03' } }
  ];
  for (let i = 0; i < 300; i += 1) {
    const yeni = WxKayit.baskaCeImzasi(belgeler[1].belge, belgeler, IMZALAR, rnd, 'ce/2.json');
    assert.ok(!['imza-01', 'imza-02', 'imza-03'].includes(yeni), yeni);
  }
  // Üç imza varken ortadaki belge yalnız komşularındakinden farklı olabilir: kendi imzası kalır
  assert.equal(WxKayit.baskaCeImzasi(belgeler[1].belge, belgeler, ['imza-01', 'imza-02', 'imza-03'], rnd, 'ce/2.json'), 'imza-02');
});

/** Elle yazılmış PNG başlığı: IHDR ve pHYs (CRC denetlenmez) */
function pngBasligi(w, h, dpm) {
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, 'latin1');
    data.copy(b, 8);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  if (dpm) {
    const phys = Buffer.alloc(9);
    phys.writeUInt32BE(dpm, 0);
    phys.writeUInt32BE(dpm, 4);
    phys[8] = 1;
    parts.push(chunk('pHYs', phys));
  }
  parts.push(chunk('IDAT', Buffer.from([0, 1, 2])), chunk('IEND', Buffer.alloc(0)));
  return new Uint8Array(Buffer.concat(parts));
}

test('imza PNG boyutu ve çözünürlüğü okunur; PNG olmayan dosya alınmaz', () => {
  assert.deepEqual(WxKayit.pngBilgi(pngBasligi(390, 232, 11811)), { w: 390, h: 232, dpi: 300 });
  assert.deepEqual(WxKayit.pngBilgi(pngBasligi(400, 200, 23622)), { w: 400, h: 200, dpi: 600 });
  assert.deepEqual(WxKayit.pngBilgi(pngBasligi(10, 10)), { w: 10, h: 10, dpi: 300 }, 'pHYs yoksa tarama çözünürlüğü');
  assert.equal(WxKayit.pngBilgi(new TextEncoder().encode('GIF89a…')), null);
  assert.equal(WxKayit.pngBilgi(new Uint8Array(0)), null);
});

test('CE metni TR, EN ve DE dilinde aynı yapıda; standart açıklamaları belgedeki satırlarıyla', () => {
  const tr = WxMetin.CE.tr;
  const en = WxMetin.CE.en;
  const de = WxMetin.CE.de;
  assert.deepEqual(keysOf(de, '').sort(), keysOf(en, '').sort());
  assert.deepEqual(keysOf(tr, '').sort(), keysOf(en, '').sort());
  assert.equal(en.standartlar.length, 5);
  for (const t of [tr, de]) {
    assert.deepEqual(t.standartlar.map((s) => s.kod), en.standartlar.map((s) => s.kod));
    assert.deepEqual(t.kriterler.map((k) => k[0]), en.kriterler.map((k) => k[0]));
  }
  // TR'nin taraması yok, EN belgesinin satır yerlerine oturur: her bölüm EN ile aynı satır sayısında
  assert.deepEqual(tr.ust.map((p) => p.length), en.ust.map((p) => p.length));
  assert.deepEqual(tr.standartlar.map((s) => s.metin.length), en.standartlar.map((s) => s.metin.length));
  assert.equal(tr.beyan.length, en.beyan.length);
  assert.equal(tr.urun, 'Endüstriyel Parça Yıkama Makinesi');
  // Taranmış belgelerdeki satır sayıları: EN 5-5-3-3-2, DE 6-4-4-3-3
  assert.deepEqual(en.standartlar.map((s) => s.metin.length), [5, 5, 3, 3, 2]);
  assert.deepEqual(de.standartlar.map((s) => s.metin.length), [6, 4, 4, 3, 3]);
  assert.equal(en.beyan.length, 3);
  assert.equal(de.beyan.length, 4);
  // Ürün adı her makinede aynı: tüm makineler endüstriyel parça yıkama makinesi
  assert.equal(en.urun, 'Industrial Parts Washing Machine');
  assert.equal(de.urun, 'Industrie-Teilereinigungsmaschine');
  for (const t of [tr, en, de]) {
    for (const line of [...t.ust.flat(), ...t.beyan, ...t.standartlar.flatMap((s) => s.metin)]) {
      assert.ok(line && line === line.trim(), `satır boş ya da kenarında boşluk var: "${line}"`);
    }
  }
  assert.ok(en.standartlar[0].metin.join(' ').includes('EN 60204-1:2018 addresses requirements related to electric shock protection'));
  assert.ok(de.standartlar[0].metin.join(' ').includes('Kurzschluss- und Überstromschutz'));
});

/* ─── Metinler ──────────────────────────────────────────── */

function keysOf(obj, prefix) {
  return Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

test('üç dilde de aynı metin alanları var', () => {
  const tr = keysOf(WxMetin.DILLER.tr, '').sort();
  for (const id of ['en', 'de']) assert.deepEqual(keysOf(WxMetin.DILLER[id], '').sort(), tr, id);
});

test('şart metinlerinde doldurulmamış yer tutucu kalmaz; yapı üç dilde aynı', () => {
  const e = WxKayit.etkin({ seriNo: 'X' }, null);
  const shape = (id) => WxMetin.sartBloklari(id, e).map((b) => (b.t === 'ul' ? `ul${b.items.length}` : b.t));
  for (const id of ['tr', 'en', 'de']) {
    const blocks = WxMetin.sartBloklari(id, e);
    const all = JSON.stringify(blocks);
    assert.ok(!all.includes('{{'), `${id}: ${all.match(/\{\{\w+\}\}/)}`);
    assert.equal(blocks[0].t, 'h1');
    assert.equal(blocks[1].t, 'lead');
    assert.deepEqual(shape(id), shape('tr'), id);
  }
  const tr = JSON.stringify(WxMetin.sartBloklari('tr', e));
  assert.ok(tr.includes('Garanti süresi fatura tarihinden itibaren başlar ve 1 yıl veya 2500 (çalışma) saattir. (Hangisi önce dolarsa)'), '13 ay: şartlarda 1 yıl');
  const iki = JSON.stringify(WxMetin.sartBloklari('tr', WxKayit.etkin({ seriNo: 'X', garantiSuresi: '2yil' }, null)));
  assert.ok(iki.includes('Garanti süresi fatura tarihinden itibaren başlar ve 2 yıl veya 2500 (çalışma) saattir. (Hangisi önce dolarsa)'), '2 yıl: şartlarda 2 yıl');
  assert.ok(tr.includes('<strong>10 yıllık yedek parça temin garantisine</strong>'));
});

test('İngilizce ve Almancada tekil ve çoğul doğru yazılır', () => {
  const one = WxKayit.etkin({ seriNo: 'X', garantiSuresi: '13ay' }, null);
  const two = WxKayit.etkin({ seriNo: 'X', garantiSuresi: '2yil' }, null);
  assert.ok(JSON.stringify(WxMetin.sartBloklari('en', one)).includes('is 1 year or 2500'));
  assert.ok(JSON.stringify(WxMetin.sartBloklari('en', two)).includes('is 2 years or 2500'));
  assert.ok(JSON.stringify(WxMetin.sartBloklari('de', one)).includes('beträgt 1 Jahr oder'));
  assert.ok(JSON.stringify(WxMetin.sartBloklari('de', two)).includes('beträgt 2 Jahre oder'));
  assert.deepEqual(WxMetin.dil('en').istatistik.garanti(2, 'yil'), ['YEARS', 'WARRANTY']);
  assert.deepEqual(WxMetin.dil('en').istatistik.garanti(13, 'ay'), ['MONTHS', 'WARRANTY']);
  assert.deepEqual(WxMetin.dil('de').istatistik.garanti(13, 'ay'), ['MONATE', 'GARANTIE']);
  assert.deepEqual(WxMetin.dil('tr').istatistik.garanti(13, 'ay'), ['AY', 'GARANTİ']);
  // Kapakta ve belgede seçilen süre yazar
  assert.equal(WxMetin.dil('tr').sureDeger(one.garanti, 2500), '13 AY / 2500 SAAT');
  assert.equal(WxMetin.dil('tr').sureDeger(two.garanti, 2500), '2 YIL / 2500 SAAT');
  assert.equal(WxMetin.dil('en').sureDeger(one.garanti, 2500), '13 MONTHS / 2500 HOURS');
  assert.equal(WxMetin.dil('de').sureDeger(two.garanti, 2500), '2 JAHRE / 2500 STUNDEN');
});

test('Markdown: başlık, vurgulu kutu, madde ve kalın; HTML kaçırılır', () => {
  const blocks = WxMetin.bloklar('# Baş\n\n> **Önemli** <b>\n\nsatır bir\nsatır iki\n\n* bir\ndevamı\n* iki\n## Ara');
  assert.deepEqual(blocks, [
    { t: 'h1', html: 'Baş' },
    { t: 'lead', html: '<strong>Önemli</strong> &lt;b&gt;' },
    { t: 'p', html: 'satır bir satır iki' },
    { t: 'ul', items: ['bir devamı', 'iki'] },
    { t: 'h2', html: 'Ara' }
  ]);
});

/* ─── Veritabanı: boş warrantyx-veri deposuna ilk yazma ─── */

test('boş depoya ilk belge yazılınca README, ayarlar ve belge tek eşitlemede gider', async () => {
  const hub = createFakeGitHub({ name: 'warrantyx-veri' });
  const db = device(hub);
  const belge = WxKayit.belgeNormalize({ seriNo: '0699051', model: 'ULT M200 3B', musteri: 'ÖRNEK', teslimTarihi: '2026-11-10' });
  await db.write(WxKayit.AYARLAR_YOLU, WxKayit.encode(WxKayit.ayarlariNormalize(null)));
  await db.write(WxKayit.belgeYolu(belge.seriNo), WxKayit.encode(belge));
  const s = await db.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.equal(s.pending, 0);
  const files = hub.files();
  assert.deepEqual([...files.keys()].sort(), ['README.md', 'ayarlar.json', 'belgeler/0699051.json']);
  assert.ok(str(files.get('README.md')).includes('WarrantyX veri deposu'), 'README Türkçe harfleri bozulmadan yazılır');
  assert.ok(str(files.get('README.md')).includes('değiştirmeyin'));
  assert.equal(WxKayit.decode(files.get('belgeler/0699051.json')).musteri, 'ÖRNEK');
});

test('bir bilgisayarda oluşturulan belge öbüründe görünür, seri no değişimi taşınır', async () => {
  const hub = createFakeGitHub({ name: 'warrantyx-veri' });
  const a = device(hub);
  const b = device(hub);
  const belge = WxKayit.belgeNormalize({ seriNo: '0699051', model: 'M200' });
  await a.write(WxKayit.belgeYolu('0699051'), WxKayit.encode(belge));
  await a.sync();
  await b.sync();
  assert.ok(await b.read('belgeler/0699051.json'));
  // Seri no değişince yeni dosya yazılır, eskisi silinir
  await a.write(WxKayit.belgeYolu('0699052'), WxKayit.encode(Object.assign({}, belge, { seriNo: '0699052' })));
  await a.remove(WxKayit.belgeYolu('0699051'));
  await a.sync();
  const s = await b.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.equal(await b.read('belgeler/0699051.json'), null);
  assert.equal(WxKayit.decode((await b.read('belgeler/0699052.json')).bytes).seriNo, '0699052');
  assert.ok(s.changed.includes('belgeler/0699052.json'));
});

test('CE belgesi ve imza PNG dosyası depoya gider, öbür bilgisayara bozulmadan gelir', async () => {
  const hub = createFakeGitHub({ name: 'warrantyx-veri' });
  const a = device(hub);
  const b = device(hub);
  const png = pngBasligi(390, 232, 11811);
  const ce = WxKayit.ceNormalize({ seriNo: '0299089', tarih: '2026-10-05', imza: 'imza-07', olusturma: '2026-10-05T08:00:00.000Z' });
  await a.write(WxKayit.imzaYolu('imza-07'), png);
  await a.write(WxKayit.ceYolu('0299089'), WxKayit.encode(ce));
  const s = await a.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.deepEqual([...hub.files().keys()].sort(), ['README.md', 'ce/0299089.json', 'imzalar/imza-07.png']);
  await b.sync();
  const gelen = await b.read('imzalar/imza-07.png');
  assert.deepEqual([...gelen.bytes], [...png], 'PNG baytları aynı');
  assert.deepEqual(WxKayit.pngBilgi(gelen.bytes), { w: 390, h: 232, dpi: 300 });
  assert.equal(WxKayit.decode((await b.read('ce/0299089.json')).bytes).imza, 'imza-07');
});

test('ortak depo (docx-veri): program yalnız kendi klasörünü okur ve yazar, öbür programların dosyaları korunur', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const baska = device(hub, 'documentx');
  await baska.write('projects/makine1/kilavuz.md', new TextEncoder().encode('# Kılavuz\n'));
  assert.equal((await baska.sync()).state, 'ok');

  const a = device(hub, 'warrantyx');
  const b = device(hub, 'warrantyx');
  const belge = WxKayit.belgeNormalize({ seriNo: '0699051', model: 'M200' });
  await a.write(WxKayit.belgeYolu('0699051'), WxKayit.encode(belge));
  const s = await a.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.deepEqual([...hub.files().keys()].sort(), ['documentx/README.md', 'documentx/projects/makine1/kilavuz.md', 'warrantyx/belgeler/0699051.json']);
  assert.deepEqual((await a.list()).map((r) => r.path).sort(), ['belgeler/0699051.json'], 'öbür programın dosyası buraya inmez');

  await b.sync();
  assert.ok(await b.read('belgeler/0699051.json'), 'yollar klasörsüz okunur');
  assert.equal(await b.read('projects/makine1/kilavuz.md'), null);

  // Öbür program yazınca bu programın klasörü değişmez: dosya yeniden indirilmez, hiçbir şey silinmez
  await baska.write('projects/makine1/kilavuz.md', new TextEncoder().encode('# Kılavuz 2\n'));
  await baska.sync();
  const once = hub.stats.blobGets;
  const s2 = await b.sync();
  assert.equal(s2.state, 'ok', s2.error);
  assert.deepEqual(s2.changed, []);
  assert.equal(hub.stats.blobGets, once);

  // Silme de klasörün içinde kalır
  await b.remove(WxKayit.belgeYolu('0699051'));
  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual([...hub.files().keys()].sort(), ['documentx/README.md', 'documentx/projects/makine1/kilavuz.md']);
});

test('açık depoya bağlanılmaz: müşteri verisi yalnız özel depoda durur', async () => {
  const hub = createFakeGitHub({ name: 'warrantyx-veri', isPrivate: false });
  const remote = WxGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: hub.fetchFn });
  assert.equal((await remote.info()).private, false);
});

/* ─── Bağlantı: yalnız DOCX ana ekranındaki ortak anahtar ── */

/** wx-boot.js'i tarayıcı yerine sahte pencere, localStorage ve bellekteki veritabanıyla açar.
    docx: DOCX'in ortak anahtar kaydı, eski: eski sürümün wx_ayarlar kaydı, surum: yayın damgası (boşsa dosyadan açılmış) */
function bootAc({ docx, eski, surum = '' } = {}) {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const store = new Map();
  if (docx !== undefined) store.set('docx_github', JSON.stringify(docx));
  if (eski !== undefined) store.set('wx_ayarlar', JSON.stringify(eski));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };
  const meta = { content: surum, dataset: {} };
  const window = { addEventListener() {} };
  const document = { querySelector: () => meta, getElementById: () => null, addEventListener() {}, visibilityState: 'visible' };
  const ctx = {
    window,
    document,
    localStorage,
    navigator: {},
    WxDb: Object.assign({}, WxDb, { indexedDbLocal: () => WxDb.memoryLocal() }),
    WxGitHub,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    // Testte ağa çıkılmaz: istek olursa hata verir
    fetch: () => Promise.reject(new Error('ağ yok'))
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'ortak', 'wx-boot.js'), 'utf8'), ctx);
  return { WxBoot: window.WxBoot, store };
}

const ORNEK_BELGE = WxKayit.encode(WxKayit.belgeNormalize({ seriNo: '0699051', model: 'M200' }));
const ORTAK = { token: 'ortak-anahtar', kullanici: 'ornek', bitis: '2027-12-01', kayit: '2026-12-01T09:00:00.000Z' };

test('ortak anahtar varsa eski "yerel" ayarı ne olursa olsun docx-veri/warrantyx ortak anahtarla açılır', () => {
  for (const eski of [{ mode: 'yerel' }, { mode: 'github', repo: 'TheVanerr/warrantyx-veri', token: 'eski-kendi-anahtari' }, { mode: 'github', repo: 'baska/depo', token: 'x', klasor: 'y' }, undefined]) {
    for (const surum of ['', 'abc1234']) {
      const { WxBoot, store } = bootAc({ docx: ORTAK, eski, surum });
      const s = WxBoot.settings();
      assert.equal(s.mode, 'github', JSON.stringify(eski));
      assert.equal(s.repo, 'TheVanerr/docx-veri');
      assert.equal(s.klasor, 'warrantyx');
      assert.equal(s.token, 'ortak-anahtar', 'yalnız ortak anahtar kullanılır');
      assert.equal(WxBoot.VERI_YERI, 'TheVanerr/docx-veri/warrantyx');
      assert.equal(store.has('wx_ayarlar'), false, 'eski kendi anahtarı bu tarayıcıda kalmaz');
      assert.equal(store.get('docx_github'), JSON.stringify(ORTAK), 'DOCX\'in ortak anahtarına dokunulmaz');
    }
  }
});

test('ortak anahtar yoksa: uyarı verilir, program hata atmaz; kopyada yerel mod, yayında açılmaz', async () => {
  assert.equal(
    bootAc().WxBoot.ANAHTAR_YOK,
    'Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda.'
  );
  // Dosyadan ya da yerel sunucudan açılan kopya: eski kendi anahtarı olsa da kullanılmaz, kayıtlar bu tarayıcıda bekler
  for (const docx of [undefined, {}, { token: '' }, 'bozuk']) {
    const { WxBoot } = bootAc({ docx, eski: { mode: 'github', repo: 'TheVanerr/warrantyx-veri', token: 'eski-kendi-anahtari' } });
    const s = WxBoot.settings();
    assert.equal(s.mode, 'yerel');
    assert.equal(s.anahtarYok, true);
    assert.equal(s.token, undefined, 'eski kendi anahtarı kullanılmaz');
    const db = await WxBoot.ready();
    assert.equal(db.status().mode, 'local');
    await db.write(WxKayit.belgeYolu('0699051'), ORNEK_BELGE);
    assert.equal((await db.list()).filter((r) => r.dirty).length, 1, 'kayıt anahtar gelince gönderilmek üzere bekler');
    const { text, cls } = WxBoot.statusText(db.status());
    assert.match(text, /^Veri bağlantısı yok/);
    assert.equal(cls, 'warn');
  }
  // Yayın: program açılmaz (app.js "Veri bağlantısı yok" ekranını gösterir), hata da atmaz
  const { WxBoot } = bootAc({ eski: { mode: 'yerel' }, surum: 'abc1234' });
  assert.equal(WxBoot.PUBLISHED, true);
  assert.equal(WxBoot.settings().mode, '');
  assert.equal(WxBoot.settings().anahtarYok, true);
  // DOCX ana ekranı: sitede /docx/index.html, program /docx/apps/warrantyx/ altında
  assert.equal(new URL(WxBoot.DOCX_ANA_EKRAN, 'https://thevanerr.github.io/docx/apps/warrantyx/index.html').href, 'https://thevanerr.github.io/docx/index.html');
});

test('ortak anahtar geçersiz, süresi dolmuş ya da depoya erişimsizse DOCX ana ekranına yönlendiren hata', async () => {
  const { WxBoot } = bootAc({ docx: ORTAK });
  const MESAJ = "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı";
  assert.equal(WxGitHub.ANAHTAR_GECERSIZ, MESAJ);
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const yanlis = [
    { token: 'suresi-dolmus', repo: hub.id, fetchFn: hub.fetchFn }, // 401
    { token: hub.token, repo: 'ben/erisimsiz', fetchFn: hub.fetchFn }, // 404
    { token: hub.token, repo: hub.id, fetchFn: async () => ({ ok: false, status: 403, json: async () => ({ message: 'Resource not accessible' }), headers: { get: () => null } }) }
  ];
  for (const r of yanlis) {
    const db = WxDb.createDb({ local: WxDb.memoryLocal(), remote: WxGitHub.createRemote(Object.assign({ klasor: 'warrantyx', readme: README }, r)), flushMs: 3600000 });
    await db.write(WxKayit.belgeYolu('0699051'), ORNEK_BELGE);
    const st = await db.sync();
    assert.equal(st.state, 'error');
    assert.equal(st.auth, true);
    assert.equal(st.error, MESAJ);
    assert.deepEqual({ ...WxBoot.statusText(st) }, { text: MESAJ, cls: 'err' });
    assert.equal(st.pending, 1, 'kayıt bu cihazda bekler');
  }
  // Anahtar düzelince hata kalkar
  const db = WxDb.createDb({ local: WxDb.memoryLocal(), remote: WxGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: hub.fetchFn, klasor: 'warrantyx', readme: README }), flushMs: 3600000 });
  await db.write(WxKayit.belgeYolu('0699051'), ORNEK_BELGE);
  const st = await db.sync();
  assert.equal(st.state, 'ok', st.error);
  assert.equal(st.auth, false);
});

test('programda ayrı anahtar girme, depo seçme ve yerel moda geçme yeri yok', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const oku = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const app = oku('codes/app.js');
  const html = oku('index.html');
  for (const yasak of ['name="token"', 'name="repo"', 'connectGitHub', 'useLocal', 'WxBoot.disconnect', 'data-local', 'data-connect', 'dbShowConnect', 'dbDisconnect', 'dbConnect', 'personal-access-tokens']) {
    assert.ok(!app.includes(yasak), `app.js: ${yasak}`);
    assert.ok(!html.includes(yasak), `index.html: ${yasak}`);
  }
  const { WxBoot } = bootAc({ docx: ORTAK });
  for (const ad of ['connectGitHub', 'useLocal', 'disconnect', 'DEFAULT_REPO']) assert.equal(WxBoot[ad], undefined, ad);
  // DOCX'te anahtar girilince ya da değişince program yeniden bağlanır
  assert.ok(app.includes("addEventListener('storage'"));
  assert.ok(app.includes('WxBoot.ORTAK_ANAHTAR'));
});

/* ─── Hız: az istek, dosyalar birlikte iner ─────────────── */

/** Depoya giden istekler sırayla: "GET /branches/main" gibi; kimlikler # olur */
function logged(hub) {
  const log = [];
  const fetchFn = (url, init) => {
    log.push(`${init.method} ${url.replace(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+/, '').replace(/[0-9a-f]{40}/g, '#')}`);
    return hub.fetchFn(url, init);
  };
  return { fetchFn, take: () => log.splice(0) };
}

const belge = (seriNo) => WxKayit.encode(WxKayit.belgeNormalize({ seriNo, model: 'M200' }));
const KLASOR_AGACI = 'GET /git/trees/#:warrantyx?recursive=1';

test('ortak depodan alma: dal başı değişince iki okuma (dal ve klasörün ağacı), değişmeyince tek okuma', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const a = device(hub, 'warrantyx');
  await a.write(WxKayit.belgeYolu('0699051'), belge('0699051'));
  assert.equal((await a.sync()).state, 'ok');

  const { fetchFn, take } = logged(hub);
  const b = device(hub, 'warrantyx', fetchFn);
  // Yeni cihaz: depo bilgisi, ref ve commit ayrıca sorulmaz, klasör kökten aranmaz
  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual(take(), ['GET /branches/main', KLASOR_AGACI, 'GET /git/blobs/#', 'GET /git/blobs/#'], 'README ve belge');
  assert.ok(await b.read('belgeler/0699051.json'));

  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual(take(), ['GET /branches/main'], 'değişiklik yokken yalnız dal başı');

  await a.write(WxKayit.belgeYolu('0699052'), belge('0699052'));
  await a.sync();
  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual(take(), ['GET /branches/main', KLASOR_AGACI, 'GET /git/blobs/#'], 'yalnız yeni belge iner');
  assert.ok(await b.read('belgeler/0699052.json'));

  // Öbür program yazınca klasör aynı kalır: ağaç okunur, dosya inmez
  const baska = device(hub, 'documentx');
  await baska.write('projects/makine1/kilavuz.md', new TextEncoder().encode('# Kılavuz\n'));
  await baska.sync();
  const s = await b.sync();
  assert.deepEqual(s.changed, []);
  assert.deepEqual(take(), ['GET /branches/main', KLASOR_AGACI]);
});

test('boş depoda ilk kayıt eskisi gibi: README ve belge klasöre gider; varsayılan dal main değilse o kullanılır', async () => {
  const cases = {
    main: ['GET /branches/main', 'GET ', 'PUT /contents/warrantyx/README.md',
      'GET /branches/main', KLASOR_AGACI, 'GET /git/blobs/#', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main'],
    ana: ['GET /branches/main', 'GET ', 'GET /branches/ana', 'PUT /contents/warrantyx/README.md',
      'GET /branches/ana', KLASOR_AGACI, 'GET /git/blobs/#', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/ana']
  };
  for (const [branch, expected] of Object.entries(cases)) {
    const hub = createFakeGitHub({ name: 'docx-veri', branch });
    const { fetchFn, take } = logged(hub);
    const a = device(hub, 'warrantyx', fetchFn);
    await a.write(WxKayit.belgeYolu('0699051'), belge('0699051'));
    const s = await a.sync();
    assert.equal(s.state, 'ok', s.error);
    assert.deepEqual(take(), expected, branch);
    assert.deepEqual([...hub.files().keys()].sort(), ['warrantyx/README.md', 'warrantyx/belgeler/0699051.json'], branch);
    assert.equal((await a.sync()).state, 'ok');
    assert.deepEqual(take(), [`GET /branches/${branch}`], branch);
    const b = device(hub, 'warrantyx');
    assert.equal((await b.sync()).state, 'ok');
    assert.ok(await b.read('belgeler/0699051.json'), branch);
  }
});

test('yeni cihazda ilk eşitleme dosyaları birlikte indirir, sonuç aynı', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const writer = device(hub, 'warrantyx');
  for (let i = 0; i < 30; i += 1) await writer.write(WxKayit.belgeYolu(`06260${10 + i}`), belge(`06260${10 + i}`));
  await writer.sync();
  let active = 0;
  let peak = 0;
  let blobGets = 0;
  const slowFetch = async (url, init) => {
    const isBlob = url.includes('/git/blobs/');
    if (isBlob) {
      blobGets += 1;
      active += 1;
      peak = Math.max(peak, active);
    }
    await new Promise((r) => setTimeout(r, 5));
    try {
      return await hub.fetchFn(url, init);
    } finally {
      if (isBlob) active -= 1;
    }
  };
  const fresh = device(hub, 'warrantyx', slowFetch);
  assert.equal((await fresh.sync()).state, 'ok');
  assert.ok(peak > 1, `aynı anda en çok ${peak} dosya indi`);
  const contents = async (db) => new Map((await db.list()).map((r) => [r.path, str(r.bytes)]));
  assert.deepEqual(await contents(fresh), await contents(writer));
  assert.equal(blobGets, 31, 'README ve 30 belge, her biri bir kez');
});

test('ön indirmede hata eşitlemeyi değiştirmez: bir kez gelmeyen dosya yeniden istenir, hep gelmezse hata eskisi gibi', async () => {
  const hub = createFakeGitHub();
  const writer = device(hub);
  for (let i = 0; i < 10; i += 1) await writer.write(WxKayit.belgeYolu(`06260${10 + i}`), belge(`06260${10 + i}`));
  await writer.sync();
  const down = { status: 502, json: { message: 'Bad gateway' }, headers: {} };
  let failures = 1;
  hub.hooks.fail = (method, p) => (p.startsWith('/git/blobs/') && failures-- > 0 ? down : null);
  const b = device(hub);
  const s = await b.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.equal((await b.list()).length, 11);

  hub.hooks.fail = (method, p) => (p.startsWith('/git/blobs/') ? down : null);
  const c = device(hub);
  const failed = await c.sync();
  assert.equal(failed.state, 'offline');
  assert.match(failed.error, /yanıt vermiyor/);
  hub.hooks.fail = null;
  assert.equal((await c.sync()).state, 'ok');
  assert.equal((await c.list()).length, 11);
});

/* ─── PDF: fotoğraf JPEG olarak gömülür ─────────────────── */

test('JPEG görsel DCTDecode ile olduğu gibi gömülür', async () => {
  const doc = PidPdf.create({ title: 'Deneme', producer: 'WarrantyX' });
  const page = doc.addPage(210, 297);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
  page.image(doc.addImage({ width: 2, height: 1, jpeg }), 0, 0, 210, 100);
  const bytes = await doc.save();
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.7'));
  assert.ok(text.includes('/Filter /DCTDecode /Length 10'));
  assert.ok(Buffer.from(bytes).includes(Buffer.from(jpeg)), 'JPEG baytları değişmeden PDF içinde');
  assert.match(text, /\/XObject << \/I0 \d+ 0 R >>/, 'görsel sayfa kaynaklarında');
});

/* ─── Yayın: GitHub Pages sitesi ve uygulama (PWA) ───────── */

function siteKur() {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { hazirla } = require('../tools/yayin-hazirla.js');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-site-'));
  const r = hazirla(out, { surum: 'abc1234', tarih: '2026-11-11T09:00:00.000Z' });
  const oku = (rel) => fs.readFileSync(path.join(out, rel));
  const var_ = (rel) => fs.existsSync(path.join(out, rel));
  const ozet = (rel) => require('node:crypto').createHash('sha256').update(oku(rel)).digest('hex').slice(0, 10);
  return { out, r, oku, var: var_, ozet, temizle: () => fs.rmSync(out, { recursive: true, force: true }) };
}

test('yayın sitesi damgalanır: script ve stiller içerik özetiyle, her dosya sitede', () => {
  const site = siteKur();
  try {
    const html = site.oku('index.html').toString('utf8');
    assert.match(html, /<meta name="wx-surum" content="abc1234" data-tarih="2026-11-11T09:00:00.000Z" data-dosyalar='\{[^']+\}'>/);
    assert.deepEqual(JSON.parse(site.oku('surum.json')), { surum: 'abc1234', tarih: '2026-11-11T09:00:00.000Z' });

    // index.html'deki her yerel adresin dosyası sitededir; script ve stiller kendi içerik özetini taşır
    const yerel = [...html.matchAll(/(?:src|href)="((?:codes|ortak|assets|manifest)[^"]*)"/g)].map((m) => m[1]);
    assert.ok(yerel.length >= 15, `yalnız ${yerel.length} yerel adres bulundu`);
    for (const url of yerel) {
      const [file, query] = url.split('?');
      assert.ok(site.var(file), `${file} sitede yok`);
      if (/\.(js|css)$/.test(file)) assert.equal(query, `v=${site.ozet(file)}`, `${file} içerik özetiyle gelmeli`);
    }

    // Sonradan yüklenen yazı tipinin özeti damgada; eski dosyalar, testler ve araçlar yayınlanmaz
    const dosyalar = JSON.parse(html.match(/data-dosyalar='([^']+)'/)[1]);
    assert.equal(dosyalar['assets/gomulu-yazitipi.js'], site.ozet('assets/gomulu-yazitipi.js'));
    for (const gizli of ['_eski', 'test', 'tools', 'package.json', 'README.md', 'imzalar']) assert.ok(!site.var(gizli), `${gizli} yayınlanmamalı`);
    for (const f of ['codes/ce.js', 'codes/ce.css']) assert.ok(html.includes(`${f}?v=${site.ozet(f)}`), `${f} sayfada yok`);
  } finally {
    site.temizle();
  }
});

test('imzalar herkese açık siteye ve program deposuna girmez', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/);
  assert.ok(ignore.includes('/imzalar/'), '.gitignore imzalar klasörünü dışarıda bırakmalı');
  assert.ok(ignore.includes('/*.pdf'), '.gitignore kökteki imzalı taramaları dışarıda bırakmalı');
  const site = siteKur();
  try {
    const bak = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? bak(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const dosyalar = bak(site.out).map((f) => path.relative(site.out, f).split(path.sep).join('/'));
    assert.ok(!dosyalar.some((f) => /imza/i.test(f)), `sitede imza dosyası var: ${dosyalar.filter((f) => /imza/i.test(f))}`);
    for (const f of dosyalar.filter((x) => x.endsWith('.js'))) assert.ok(!site.oku(f).toString('utf8').includes('WX_IMZA'), `${f} imza taşıyor`);
  } finally {
    site.temizle();
  }
});

test('uygulama katmanı (sw.js) yayın sürümünü ve çevrimdışı dosya listesini taşır', () => {
  const site = siteKur();
  try {
    const sw = site.oku('sw.js').toString('utf8');
    assert.match(sw, /^const SURUM = "abc1234";$/m);
    const liste = JSON.parse(sw.match(/^const DOSYALAR = (\[.*\]);$/m)[1]);
    assert.deepEqual(liste, site.r.dosyalar);
    assert.equal(liste[0], './');
    for (const d of liste.slice(1)) assert.ok(site.var(d.split('?')[0]), `${d} sitede yok`);
    for (const f of ['codes/app.js', 'ortak/wx-boot.js', 'assets/gomulu-yazitipi.js']) {
      assert.ok(liste.includes(`${f}?v=${site.ozet(f)}`), `${f} çevrimdışı listede değil`);
    }
    for (const f of ['manifest.webmanifest', 'assets/logos/dolfin.png', 'assets/simge/simge-512.png']) assert.ok(liste.includes(f), `${f} çevrimdışı listede değil`);
  } finally {
    site.temizle();
  }
});

test('manifest kurulabilir uygulama ister: 192 ve 512 simge, maskable simge, kendi penceresi', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  // Aynı sitedeki başka uygulamayla karışmasın: kimlik depo yolu olur. './' sitenin köküne çözülür.
  assert.equal(m.id, '/WARRANTYX/');
  assert.ok(m.name && m.short_name);
  const boyut = (rel) => {
    const b = fs.readFileSync(path.join(root, rel));
    assert.equal(b.toString('latin1', 1, 4), 'PNG', `${rel} PNG değil`);
    return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
  };
  for (const i of m.icons) assert.equal(boyut(i.src), i.sizes, `${i.src} boyutu yanlış`);
  assert.ok(m.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  assert.equal(boyut('assets/simge/simge-apple-180.png'), '180x180');
});

test('yayın hazırlayıcı proje klasörünü silmez', () => {
  const path = require('node:path');
  const { hazirla } = require('../tools/yayin-hazirla.js');
  const root = path.join(__dirname, '..');
  assert.throws(() => hazirla(root, { surum: 'x' }), /proje klasörünü içeriyor/);
  assert.throws(() => hazirla(path.dirname(root), { surum: 'x' }), /proje klasörünü içeriyor/);
});

test('CE standart sapması: kayıtta korunur, standart koduna bağlanır, başlık eki üç dilde', () => {
  const kodlar = WxMetin.ceDil('en').standartlar.map((s) => s.kod);
  assert.equal(WxKayit.ceNormalize({ sapma: ' EN 60204-1: 9.1.1 ' }).sapma, 'EN 60204-1: 9.1.1');
  assert.equal(WxKayit.ceNormalize({}).sapma, '');
  assert.deepEqual(WxKayit.ceSapmalar('EN 60204-1: 9.1.1', kodlar), { 'EN 60204-1:2018': '9.1.1' });
  assert.deepEqual(WxKayit.ceSapmalar('en 60204-1:2018 §9.1.1; YOK 1', kodlar), { 'EN 60204-1:2018': '9.1.1' });
  assert.deepEqual(WxKayit.ceSapmalar('', kodlar), {});
  assert.equal(WxMetin.ceDil('tr').sapma('9.1.1', 'RA-1'), ' (§9.1.1 hariç uygulanmıştır, bkz. RA-1)');
  assert.equal(WxMetin.ceDil('en').sapma('9.1.1', ''), ' (applied except clause 9.1.1)');
  assert.equal(WxMetin.ceDil('de').sapma('9.1.1', 'RA-1'), ' (außer Abschnitt 9.1.1, siehe RA-1)');
});
