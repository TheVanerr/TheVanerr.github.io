/* Standart paketin makineye tanımlanması testi (kabuk/paket-cekirdek.js, kabuk/paket.js, makine-cekirdek.js > paket).
   Çalıştırma: node araclar/paket-test.js
   Eşleşme, belgelerin makinenin kimliğine çevrilmesi, kalite formundan ölçüm ve kontrol sonuçları, CE ve garanti; pencerenin
   tamamı bellekteki bir depoda: tek commit, var olan belgeye dokunmama, arada başka cihaz yazınca yeniden, ölçümlerin sonradan
   alınması. Örnekler geneldir (depo herkese açık): 1234567, Örnek Firma. */
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const KOK = path.join(__dirname, '..');
const C = require(path.join(KOK, 'kabuk', 'makine-cekirdek.js'));
const P = require(path.join(KOK, 'kabuk', 'paket-cekirdek.js'));
const D = require(path.join(KOK, 'kabuk', 'denetim-belgeler.js'));
const W = require(path.join(KOK, 'apps', 'warrantyx', 'codes', 'kayit.js'));
const { sahteSayfa } = require(path.join(__dirname, 'sahte-sayfa.js'));

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const AN = '2026-12-10T09:00:00.000Z';

/* ─── Örnek paket ve depo ───────────────────────────────── */

const PAKET = { surum: 1, ad: 'KBN 1B P OTO 1350', model: 'KBN 1B P OTO 1350', musteri: 'STANDART PAKET', tarih: '2026-12-01', yil: '2026', sapma: 'EN 60204-1: 9.1.1', kabul: ['NS'], anlatir: 'Örnek donanım.' };
const PAD = 'KBN 1B P OTO 1350'; // paketin adı ve klasörleri: makinenin modeli
const KOD = 'KBN-1B-P-OTO-1350'; // belgelerde seri numarasının yerinde
const SLUG = 'kbn-1b-p-oto-1350';
const MAD = '1234567-ORNEKF-KBN 1B 1350';
const olcumTablosu = (baslik, satirlar) => [`## ${baslik}`, '| Nokta | Saat | Değer | Fotoğraf |', '|---|---|---|---|', ...satirlar.map((s) => `| ${s} |  |  |  |`), ''];
const CIFTLER = ['L1-PE', 'L2-PE', 'L3-PE', 'N-PE', 'L1-L2', 'L1-L3', 'L2-L3', 'L1-N', 'L2-N', 'L3-N'];
const OLCUM = [...olcumTablosu('Süreklilik (R_PE)', ['1', '2', '3', '4', '5']), ...olcumTablosu('Yalıtım (R_ISO)', CIFTLER), ...olcumTablosu('Gerilim (HV)', CIFTLER)];
const on = (tur, dokuman) => ['---', `tur: ${tur}`, `no: ${KOD}`, 'musteri: STANDART PAKET', 'model: KBN 1B P OTO 1350', 'yil: 2026', `dokuman: ${dokuman}`, 'tarih: 01.12.2026'];
const RISK = {
  '00-proje.md': [...on('proje', `RA-${KOD}`), '---', '# Revizyonlar', '| Rev | Tarih | Açıklama |', '|---|---|---|', '| 00 | 01.12.2026 | İlk yayın |', ''],
  '05-validasyon.md': ['# Validasyon', '## V-01 · SF-01', '- test: Kapak', '- sonuç:', '- tarih:', '- not: K4001, K4002', '', '## V-02 · SF-02', '- test: Işık perdesi', '- sonuç:', '- tarih:', '- not: K4003', '',
    '## V-03 · SF-03', '- test: Acil durdurma', '- sonuç:', '- tarih:', '- not: K4004', '', '## V-04 · SF-04', '- test: Tip doğrulaması', '- sonuç: U', '- tarih: 05.11.2026', '- not: örnek makine', ''],
  '06-olcumler.md': ['# Elektrik Testleri', '- tarih:', '- saat:', '', ...OLCUM]
};
const LVD = [...on('lvd', `LVD-${KOD}-00`), `risk analizi: projects/${PAD}`, `risk analizi no: RA-${KOD}`, '---', '# Makine', '- kurulu güç: 10 kW', '',
  '# Test Koşulları', '- tarih:', '- saat:', '- test eden: Örnek Kişi', '', '# Gözle Kontrol', '| No | Sonuç | Not |', '|---|---|---|', '| G-01 | U | etiket |', '| G-02 |  | KaliteX K4001 |', '| G-03 |  | KaliteX K4003 |', '',
  '# Fonksiyon Testleri', '| No | Test | Sonuç | Tarih | Not |', '|---|---|---|---|---|', '| F-01 | Kapak |  |  | KaliteX K4001, K4002 |', '| F-02 | Sıcaklık |  |  | KaliteX K4011 |', '| F-03 | Acil |  |  | KaliteX K4004 |', '',
  '# Ölçümler', ...OLCUM];
const BOM = { id: PAD, seriNo: KOD, musteri: 'STANDART PAKET', model: 'KBN 1B P OTO 1350', tarih: '2026-12-01', revizyonlar: [{ rev: '00', tarih: '2026-12-01' }], kalemler: [{ kod: '10 00001', ad: 'SEPET KBN 1B P OTO 1350', miktar: 1 }], zamanlar: { musteri: '2026-12-01T08:00:00.000Z' } };

/** Paketin depodaki dosyaları: yol (depo köküne göre) → metin */
function paketDosyalari() {
  const m = (l) => l.join('\n');
  return {
    [`docx/paketler/${PAD}.json`]: JSON.stringify(PAKET),
    [`layoutx/projects/${PAD}/${SLUG}-layout-veri.json`]: JSON.stringify({ makine: { seri_no: KOD, musteri: 'STANDART PAKET', model: 'KBN 1B P OTO 1350' }, belge: { dosya: `${KOD}-Layout`, not: 'Yerleşim verisi — standart paket.' } }, null, 2),
    [`layoutx/projects/${PAD}/views/view_iso.png`]: 'resim-iso',
    [`ppx/P&ID/projects/${PAD}/proje.json`]: JSON.stringify({ isNo: KOD, musteri: 'STANDART PAKET', model: 'KBN 1B P OTO 1350', tarih: '2026-12-01' }),
    [`ppx/P&ID/projects/${PAD}/pid/cizim.json`]: JSON.stringify({ sheets: [{ items: [{ tag: '=CM1-GP1' }] }] }),
    [`bomx/BOM/projeler/${PAD}/proje.json`]: `${JSON.stringify(BOM, null, 1)}\n`,
    ...Object.fromEntries(Object.entries(RISK).map(([ad, l]) => [`rax/projects/${PAD}/${ad}`, m(l)])),
    [`rax/projects/${PAD}/foto/tip-etiketi.svg`]: '<svg><text>STANDART PAKET</text><text>—</text><text>2026</text><text>K 2026</text></svg>',
    [`rax/lvd/${PAD}/lvd.md`]: m(LVD),
    [`documentx/projects/${PAD}/project.yaml`]: `proje_adi: ${PAD}\nkapak:\n  musteri: STANDART PAKET\n`,
    [`documentx/projects/${PAD}/${PAD} DATA`]: `Model: KBN 1B P OTO 1350\nİş numarası: ${KOD}\nÜretim yılı: 2026\nTarih: 01.12.2026\nStandart: EN 60204-1:2018, 2026\n`,
    [`documentx/projects/${PAD}/assets/kapak.png`]: 'resim-kapak'
  };
}

/** Kalite formu: bütün ölçümler ikişer fotoğraflı. ek: kod → değer (undefined: satır yok) */
function form(ek = {}, { fotosuz = [], ad = '1234567-ORNEKF-KBN 1B 1350', guncel = AN } = {}) {
  const deger = {};
  P.OLCUMLER.forEach((o, i) => { deger[o.kod] = o.tablo === 'R_ISO' ? '599.9' : `0.${i + 10}`; });
  Object.assign(deger, { K4001: 'EVET', K4002: 'evet', K4003: 'KD', K4004: 'HAYIR', K4011: '68' }, ek);
  const photos = P.OLCUMLER.filter((o) => !fotosuz.includes(o.kod)).flatMap((o, i) => [0, 1].map((n) => ({ kod: o.kod, at: new Date(Date.UTC(2026, 11, 7, 7, i, n * 20)).toISOString(), path: `f/${o.kod}-${n}.jpg` })));
  return { id: 'form1', name: ad, saved_at: guncel, updated_at: guncel, data: { rows: Object.entries(deger).filter(([, v]) => v !== undefined).map(([k, v]) => [k, 'soru', 'grup', v, '', 'geçmiş']), photos } };
}

/** Depodaki yollardan makine listesi: kabuk/makine.js > hesapla ile aynı yol */
function listele(dosyalar) {
  const uygulamalar = new Map();
  for (const [yol, metin] of dosyalar) {
    const [u, ...r] = yol.split('/');
    if (!uygulamalar.has(u)) uygulamalar.set(u, new Map());
    const y = u === 'documentx' ? `projects/${r[1]}/` : r.join('/');
    let icerik = null;
    if (/^(docx|warrantyx)$/.test(u) || /-layout-veri\.json$/.test(y)) { try { icerik = JSON.parse(metin); } catch (e) { /* json değil */ } }
    uygulamalar.get(u).set(y, { sha: crypto.createHash('sha1').update(metin).digest('hex'), icerik });
  }
  const kayitlar = [...uygulamalar].flatMap(([u, m]) => C.birlestir(u, null, m));
  return C.paketleriAyir(C.topla(kayitlar));
}
const ornekPaket = () => listele(Object.entries(paketDosyalari())).paketler[0];

/* ─── Paketin tanınması ve eşleşmesi ────────────────────── */

test('paket makine listesine girmez; belgeleri ve tanımıyla ayrı durur', () => {
  const { makineler, paketler } = listele([...Object.entries(paketDosyalari()), [`bomx/BOM/projeler/${MAD}/proje.json`, '{}']]);
  assert.deepStrictEqual(makineler.map((m) => m.seri), ['1234567']);
  assert.deepStrictEqual(paketler.map((p) => [p.seri, p.paket.ad, p.paket.kabul]), [[PAD, 'KBN 1B P OTO 1350', ['NS']]]);
  assert.deepStrictEqual(P.paketTurleri(paketler[0]), ['layout', 'pid', 'bom', 'risk', 'lvd', 'kilavuz', 'garanti', 'ce']);
  assert.ok(C.paketMi(paketler[0]) && !C.paketMi(makineler[0]));
  assert.deepStrictEqual([paketler[0].model, C.makineAdi(paketler[0]), C.paketKodu(PAD)], ['KBN 1B P OTO 1350', PAD, KOD], 'seri numarası ve firma kodu taşımaz');
  const tanimdan = (metin) => listele(Object.entries(paketDosyalari()).flatMap(([y, x]) => (!y.startsWith('docx/') ? [[y, x]] : metin ? [[y, metin]] : [])));
  assert.deepStrictEqual(tanimdan(''), { makineler: [], paketler: [] }, 'tanımı olmayan, yalnız modelle adlanmış klasör paket sayılmaz');
  const tanimsiz = tanimdan('bozuk').paketler;
  assert.strictEqual(tanimsiz[0].paket, null);
  assert.strictEqual(P.paketBul('KBN 1B 1350', tanimsiz), null, 'tanımı okunamayan paket kullanılmaz');
});

test('modele uyan paket: aile, bölme ve boyut aynı olmalı; paketin anlatmadığı seçenek kelimesi uymaz', () => {
  const l = [ornekPaket()];
  for (const m of ['KBN 1B P OTO 1350', 'KBN 1B 1350', 'KBN1B1350', 'kbn-1b-1350 oto', 'KBN 1B 1350 NS']) assert.strictEqual(P.paketBul(m, l), l[0], m);
  for (const m of ['', 'KBN', 'KBN 1B', 'KBN 1B 1500', 'KBN 2B 1350', 'KBN 1B E 1350', 'KBN 1B 1350 PRO', 'LYM 1350']) assert.strictEqual(P.paketBul(m, l), null, m);
});

test('markalı paket yalnız o markanın makinesine: firma kodundan ya da modeldeki marka adından', () => {
  const dosyalar = Object.entries(paketDosyalari());
  const MARKALI = `${PAD} ÖRNEKMARKA`;
  const markali = dosyalar.map(([y, x]) => {
    const metin = String(x).split(KOD).join(`${KOD}-ÖRNEKMARKA`);
    return [y.split(PAD).join(MARKALI), y.startsWith('docx/') ? JSON.stringify(Object.assign(JSON.parse(metin), { ad: MARKALI, marka: 'Örnek Marka'.replace(' ', ''), firmalar: ['Alıcı'] })) : metin];
  });
  const l = listele([...dosyalar, ...markali]).paketler;
  assert.deepStrictEqual(l.map((p) => p.seri), [PAD, MARKALI]);
  const sec = (model, firma) => { const p = P.paketBul(model, l, firma); return p && p.seri; };
  assert.strictEqual(sec('KBN 1B 1350'), PAD);
  assert.strictEqual(sec('KBN 1B 1350', 'BASKA'), PAD);
  assert.strictEqual(sec('KBN 1B 1350', C.firmaKodu('Alıcı Ltd.')), MARKALI);
  assert.strictEqual(sec('KBN 1B 1350', C.firmaKodu('Örnek Marka')), MARKALI);
  assert.strictEqual(sec('KBN 1B 1350', 'ALICIL'), MARKALI);
  assert.strictEqual(sec('KBN 1B 1350', 'ALI'), PAD);
  assert.strictEqual(sec('KBN 1B 1350 ÖRNEKMARKA', 'BASKA'), MARKALI);
  assert.strictEqual(sec('KBN 1B E 1350', C.firmaKodu('Alıcı Ltd.')), null);
  assert.strictEqual(P.paketBul('KBN 1B 1350', l.filter((p) => p.paket.marka)), null, 'markalı paket başkasına verilmez');
});

test('uyan paket yoksa serinin paketleri söylenir; modeli yazılmamış makinede seri numarasından', () => {
  const l = [ornekPaket()];
  const say = (model, seri = '1234567') => P.serininPaketleri({ model, seri }, l).length;
  assert.deepStrictEqual([say('KBN 1B 1500'), say('KBN 2B 1500'), say('VDL 50'), say('', '0334567'), say('', '9934567')], [1, 0, 0, 1, 0]);
});

test('yalnız makinede olmayan belgeler eklenir', () => {
  const { makineler } = listele([[`rax/projects/${MAD}/00-proje.md`, 'x'], ['warrantyx/ce/1234567.json', '{}']]);
  assert.deepStrictEqual(P.eksikler(makineler[0], ornekPaket()), ['layout', 'pid', 'bom', 'lvd', 'kilavuz', 'garanti']);
});

test('eksik bilgi söylenir: müşterinin tam adı ve model olmadan tanımlanmaz', () => {
  assert.strictEqual(P.kimlikEksigi({ musteri: 'Örnek Firma', model: 'M' }), '');
  assert.match(P.kimlikEksigi({ musteri: ' ', model: 'M' }), /^Müşterinin tam adı/);
  assert.match(P.kimlikEksigi({ musteri: 'Örnek', model: '' }), /^Model/);
  assert.match(P.kimlikEksigi(null), /bulunamadı/);
});

/* ─── Çeviri ────────────────────────────────────────────── */

const KIMLIK = { seri: '1234567', musteri: 'Örnek "Firma" & Oğulları | A.Ş.', firma: 'ORNEKF', model: 'KBN 1B 1350', yil: '2027' };
const K = () => P.kaynakKimlik(ornekPaket());
const H = (o = {}) => P.hedefKimlik(Object.assign({}, KIMLIK, o), '2027-01-20', '2026-12-10');

test('belgelerin tarihi bugün; önceden sevk edilen makinede sevk tarihi. Yıl kayıttan, yoksa seri numarasından', () => {
  assert.deepStrictEqual([H().tarih, H().sevk, H().yil], ['2026-12-10', '2027-01-20', '2027']);
  assert.strictEqual(P.hedefKimlik(KIMLIK, '2026-11-02', '2026-12-10').tarih, '2026-11-02');
  assert.strictEqual(P.hedefKimlik({ seri: '1226567', musteri: 'Örnek', model: 'M', yil: '' }, '2027-01-20', '2026-12-10').yil, '2026');
});

test('yol: klasör adı, "<ad> DATA" ve LayoutX\'in tireli dosya adı değişir, öbür adlar kalır', () => {
  assert.strictEqual(P.yolCevir(`projects/${PAD}/${PAD} DATA`, K(), H()), `projects/${MAD}/${MAD} DATA`);
  assert.strictEqual(P.yolCevir(`projects/${PAD}/${SLUG}-layout-veri.json`, K(), H()), `projects/${MAD}/1234567-ornekf-kbn-1b-1350-layout-veri.json`);
  assert.strictEqual(P.yolCevir(`projects/${PAD}/views/view_iso.png`, K(), H()), `projects/${MAD}/views/view_iso.png`);
});

/** Paketin bir dosyasının makine için hâli */
function cevir(tur, uygulama, yol, risk) {
  const ic = `${P.KLASORLER[tur].kok}${PAD}/${yol}`;
  return P.cevir(tur, ic, paketDosyalari()[`${uygulama}/${ic}`], K(), H(), AN, risk);
}

test('çevrilen metin dosya türüne göre yazılır: JSON kaçışı, SVG kaçışı, tabloda dik çizgi', () => {
  const j = JSON.parse(cevir('layout', 'layoutx', `${SLUG}-layout-veri.json`));
  assert.deepStrictEqual(j.makine, { seri_no: '1234567', musteri: KIMLIK.musteri, model: 'KBN 1B 1350' });
  assert.deepStrictEqual(j.belge, { dosya: '1234567-ORNEKF-KBN-1B-1350-Layout', not: 'Yerleşim verisi.' });
  assert.strictEqual(cevir('risk', 'rax', 'foto/tip-etiketi.svg'), '<svg><text>Örnek &quot;Firma&quot; &amp; Oğulları | A.Ş.</text><text>1234567</text><text>2027</text><text>K 2026</text></svg>');
  const md = cevir('lvd', 'rax', 'lvd.md');
  for (const s of ['no: 1234567', 'musteri: Örnek "Firma" & Oğulları / A.Ş.', 'model: KBN 1B 1350', 'yil: 2027', 'dokuman: LVD-1234567-00', 'tarih: 10.12.2026', `risk analizi: projects/${MAD}`, 'risk analizi no: RA-1234567']) assert.ok(md.split('\n').includes(s), s);
});

test('LVD raporu makinenin önceden var olan risk analizini gösterir', () => {
  assert.ok(cevir('lvd', 'rax', 'lvd.md', 'projects/1234567-ESKI-KBN').includes('\nrisk analizi: projects/1234567-ESKI-KBN\n'));
});

test('kılavuz verisinde yalnız üretim yılı alanı değişir; model adına bitişik rakam başka addır', () => {
  assert.strictEqual(cevir('kilavuz', 'documentx', `${PAD} DATA`), 'Model: KBN 1B 1350\nİş numarası: 1234567\nÜretim yılı: 2027\nTarih: 10.12.2026\nStandart: EN 60204-1:2018, 2026\n');
  assert.strictEqual(P.cevir('risk', 'a.md', 'KBN 1B P OTO 13500 · KBN 1B P OTO 1350', K(), H(), AN), 'KBN 1B P OTO 13500 · KBN 1B 1350');
});

test('malzeme listesi: kimlik, tarih ve yazılma anları makinenin; parça adları ve biçimi kalır', () => {
  const metin = cevir('bom', 'bomx', 'proje.json');
  const j = JSON.parse(metin);
  assert.deepStrictEqual([j.id, j.seriNo, j.musteri, j.model, j.tarih, j.revizyonlar[0].tarih], [MAD, '1234567', KIMLIK.musteri, 'KBN 1B 1350', '2026-12-10', '2026-12-10']);
  assert.strictEqual(j.kalemler[0].ad, 'SEPET KBN 1B P OTO 1350', 'stok adı');
  assert.strictEqual(j.zamanlar.musteri, AN);
  assert.ok(metin.startsWith('{\n "id"') && metin.endsWith('}\n'));
});

test('elektrik şeması yalnız paketinde varsa verilir: kimlik ve çıktı adları değişir, kapağın tarihi ve PDF özetleri kalır', () => {
  const kok = `electricx/SEMA/projeler/${PAD}/`;
  const proje = { seri: KOD, firma: '', model: 'KBN 1B P OTO 1350', kaynak: { ad: 'KBN.pdf', sha: 'a1' }, ayar: { ad: 'KBN', tarih: '2026-12-01' }, ciktilar: [{ ad: `${PAD} ELECTRICAL SCHEMATIC TR.pdf`, sha: 'b2' }] };
  const p = listele([...Object.entries(paketDosyalari()), [`${kok}proje.json`, JSON.stringify(proje, null, 1)], [`${kok}${PAD} ELECTRICAL SCHEMATIC TR.pdf`, 'pdf']]).paketler[0];
  assert.ok(P.paketTurleri(p).includes('sema') && !P.paketTurleri(ornekPaket()).includes('sema'));
  const ic = `SEMA/projeler/${PAD}/`;
  const metin = P.cevir('sema', `${ic}proje.json`, JSON.stringify(proje, null, 1), K(), H(), AN);
  assert.deepStrictEqual(JSON.parse(metin), Object.assign({}, proje, { seri: '1234567', firma: 'ORNEKF', model: 'KBN 1B 1350', ciktilar: [{ ad: `${MAD} ELECTRICAL SCHEMATIC TR.pdf`, sha: 'b2' }] }));
  assert.strictEqual(P.kalinti(metin, K()), '');
  assert.strictEqual(P.yolCevir(`${ic}${PAD} ELECTRICAL SCHEMATIC TR.pdf`, K(), H()), `SEMA/projeler/${MAD}/${MAD} ELECTRICAL SCHEMATIC TR.pdf`);
});

test('paketin adı makinenin modeliyle aynıdır: klasör adı ile model yerinden ayrılır, makinenin adındaki model bozulmaz', () => {
  const h = H({ model: PAD }); // makinenin modeli paketinkiyle aynı yazılmış
  const ad = `1234567-ORNEKF-${PAD}`;
  const cev = (tur, yol, metin, x = h) => { const s = P.cevir(tur, yol, metin, K(), x, AN); assert.strictEqual(P.kalinti(s, K(), x, tur), '', s); return s; };
  assert.strictEqual(cev('risk', 'projects/x/00-proje.md', `| K1 | ${PAD} ELECTRICAL SCHEMATIC — ${PAD} şeması | RA-${KOD} · SN ${KOD} (LVD-${KOD}-00) |`),
    `| K1 | ${ad} ELECTRICAL SCHEMATIC — ${PAD} şeması | RA-1234567 · SN 1234567 (LVD-1234567-00) |`);
  assert.strictEqual(cev('kilavuz', 'projects/x/project.yaml', `proje_adi: ${PAD}\nmodel: ${PAD}\nseri_no: '${KOD}'\n`), `proje_adi: ${ad}\nmodel: ${PAD}\nseri_no: '1234567'\n`);
  assert.strictEqual(cev('pnomatik', 'x/proje.json', `{ "pidProje": "${PAD}", "model": "${PAD}" }`), `{ "pidProje": "${ad}", "model": "${PAD}" }`);
  assert.deepStrictEqual(JSON.parse(cev('layout', 'x/a-layout-veri.json', JSON.stringify({ proje: PAD, model: PAD, seri_no: KOD, dosya_adi: `${KOD}-Layout` }))),
    { proje: ad, model: PAD, seri_no: '1234567', dosya_adi: `1234567-ORNEKF-${KOD}-Layout` });
  assert.strictEqual(cev('risk', 'x/a.md', `model: ${PAD}`, H({ model: `${PAD} NS` })), `model: ${PAD} NS`, 'modelin uzatılmış yazımı iki kez uzamaz');
  assert.strictEqual(P.yolCevir(`projects/${PAD}/foto/${PAD} önden.png`, K(), h), `projects/${ad}/foto/${PAD} önden.png`, 'belgenin gösterdiği fotoğrafın adı kalır');
  assert.strictEqual(P.kalinti(`{"kod":"${KOD}-A"}`, K(), h, 'bom'), '', 'parça kodu iz değildir');
});

test('çevrilen dosyalarda paketten iz kalmaz; kalan iz bulunur', () => {
  for (const [yol, metin] of Object.entries(paketDosyalari())) {
    const [u, ...r] = yol.split('/');
    const tur = Object.keys(P.KLASORLER).find((t) => P.KLASORLER[t].uygulama === u && r.join('/').startsWith(P.KLASORLER[t].kok));
    if (!tur || !P.metinMi(yol)) continue;
    assert.strictEqual(P.kalinti(P.cevir(tur, r.join('/'), metin, K(), H(), AN), K()), '', yol);
  }
  assert.strictEqual(P.kalinti('Müşteri: STANDART PAKET', K()), 'STANDART PAKET');
  assert.strictEqual(P.kalinti(`no: RA-${KOD}`, K(), H()), KOD);
  assert.strictEqual(P.kalinti(`risk analizi: projects/${PAD}`, K(), H()), `projects/${PAD}`);
  assert.strictEqual(P.kalinti(`${MAD} ELECTRICAL SCHEMATIC, model ${PAD}`, K(), H()), '', 'modelin kendisi iz değildir');
  assert.strictEqual(P.yolKalintisi(`projects/${PAD}/foto/a.png`, K()), PAD);
  assert.strictEqual(P.yolKalintisi(`projects/1234567-ORNEKF-${PAD}/${PAD} önden.png`, K()), '');
  assert.ok(P.metinMi(`x/${PAD} DATA`) && P.metinMi('a/b.md') && !P.metinMi('a/b.PNG') && !P.metinMi('a/b.step'));
});

/* ─── Kalite formu ──────────────────────────────────────── */

test('form okunur: son değer, geçmişi değil; eski biçim ve bozuk satır da okunur', () => {
  const f = P.formCoz([form({ K4001: ' EVET ' })]);
  assert.deepStrictEqual([f.seri, f.deger.get('K4001'), f.fotolar.get('K3070').length], ['1234567', 'EVET', 2]);
  assert.strictEqual(P.formCoz({ name: '1234567-X-Y', data: [['K3070', 's', 'g', '0.05'], 'bozuk'] }).deger.get('K3070'), '0.05');
  for (const x of [null, [], 'metin']) assert.strictEqual(P.formCoz(x), null);
  const eski = P.formCoz(form({}, { guncel: '2026-01-01T00:00:00Z' }));
  assert.strictEqual(P.sonForm([null, eski, f]), f, 'aynı makinenin sonuncusu');
});

test('arşivde makinenin formları seri numarasıyla bulunur, silinenler alınmaz', () => {
  const y = (ad, klasor) => ({ dosyalar: { pdf: { ad, yol: [klasor] } } });
  const arsiv = { formlar: { a: y('1234567-ORNEKF-KBN.pdf', '2026'), b: y('1234567-ORNEKF-KBN.pdf', 'Silinen Formlar'), c: y('7654321-BASKA-KBN.pdf', '2026') } };
  assert.deepStrictEqual(P.arsivdekiFormlar(arsiv, '1234567'), ['a']);
  assert.deepStrictEqual(P.arsivdekiFormlar(null, '1234567'), []);
});

test('ölçümler ancak hepsi yazılmış ve ikişer fotoğraflıysa alınır; eksik olan söylenir', () => {
  const d = (f) => { const x = P.olcumDurumu(f && P.formCoz(f)); return [x.hazir, x.metin]; };
  assert.deepStrictEqual(d(form()), [true, 'Kalite formunda 25 LVD ölçümünün hepsi hazır']);
  assert.deepStrictEqual(d(form({ K3072: '', K3080: 'KD' })), [false, 'Kalite formunda LVD ölçümü eksik (23 / 25)']);
  assert.deepStrictEqual(d(form({}, { fotosuz: ['K3090'] })), [false, 'Kalite formunda ölçüm fotoğrafı eksik (24 / 25 ölçümün ikişer fotoğrafı var)']);
  assert.deepStrictEqual(d(null), [false, 'Makinenin kalite formu bulunamadı']);
  assert.strictEqual(P.olcumler(P.formCoz(form({ K3072: '' }))), null);
});

test('ölçümün yazılışı: ondalık virgül, cihazın üst sınırındaki direnç ">599,9", saat atölyenin saati', () => {
  assert.deepStrictEqual([P.degerYaz('R_PE', '0.05'), P.degerYaz('R_ISO', '599.9'), P.degerYaz('R_ISO', '412'), P.degerYaz('R_ISO', '>999'), P.degerYaz('HV', '1,2'), P.degerYaz('HV', 'yok')], ['0,05', '>599,9', '412', '>999', '1,2', '']);
  assert.deepStrictEqual(P.atolyeSaati('2026-12-07T21:30:00Z'), { iso: '2026-12-08', saat: '00:30' });
  assert.strictEqual(P.atolyeSaati('bozuk'), null);
  const o = P.olcumler(P.formCoz(form()));
  assert.deepStrictEqual([o.tarih, o.saat, o.satirlar.get('R_PE|1')], ['2026-12-07', '10:00 – 10:24', { deger: '0,10', saat: '10:00', foto: '' }]);
  const s = P.olcumler(P.formCoz(form()), new Map([['K3070', { at: '2026-12-07T08:15:00Z', dosya: 'olcum/PE 1.jpg' }]]));
  assert.deepStrictEqual(s.satirlar.get('R_PE|1'), { deger: '0,10', saat: '11:15', foto: 'olcum/PE 1.jpg' }, 'rapora konan fotoğrafın saati');
});

test('kontrol sonucu: EVET uygun, hepsi kapsam dışıysa uygulanamaz, HAYIR ve boş yazılmaz; termostat 70 °C ile', () => {
  const s = (kodlar, ek) => P.kontrolSonucu(kodlar, P.formCoz(form(ek)));
  assert.deepStrictEqual([s(['K4001', 'K4002']), s(['K4001', 'K4003']), s(['K4003']), s(['K4001', 'K4004']), s(['K4999']), s([])], ['U', 'U', 'KD', '', '', '']);
  assert.deepStrictEqual([s(['K4011']), s(['K4011'], { K4011: '85' }), s(['K4011'], { K4011: 'EVET' })], ['U', '', 'U']);
});

test('tek fazlı makine: yalnız rapordaki ölçümler istenir, "L-PE" formda L1-PE satırıdır; termostat sınırı rapordaki sıcaklık', () => {
  const tek = ['# Ölçümler', '', '## Süreklilik (R_PE)', '| No | Saat | Değer | Nokta | Fotoğraf |', '|---|---|---|---|---|', '| 1 |  |  | kapak |  |', '',
    '## Yalıtım direnci (R_ISO)', '| Çift | Saat | Değer | Nokta | Fotoğraf |', '|---|---|---|---|---|', '| L-PE |  |  | faz |  |', '|  |  |  | en: phase |  |', '| N-PE |  |  | nötr |  |', '',
    '## Gerilim testi (HV)', '- durum: uygulanamaz', '| Çift | Saat | U | Değer | Nokta | Fotoğraf |', '|---|---|---|---|---|---|', '',
    '# Fonksiyon Testleri', '| No | Ref | Test | Beklenen | Sonuç | Tarih | Not |', '|---|---|---|---|---|---|---|', "| F-09 | H-05 | Termostat | Fark ≤ ±3 °C; ayar 45 °C'yi aşamaz |  |  | KaliteX K4011 |", ''].join('\n');
  const istenen = P.raporOlcumleri(tek);
  assert.deepStrictEqual(istenen.map((o) => o.kod), ['K3070', 'K3075', 'K3078']);
  assert.strictEqual(P.raporOlcumleri(LVD.join('\n')).length, 25);
  assert.strictEqual(P.raporOlcumleri('').length, 25);
  const uc = Object.fromEntries(P.OLCUMLER.filter((o) => !istenen.includes(o)).map((o) => [o.kod, 'KD']));
  const yaz = (k4011) => {
    const f = P.formCoz(form(Object.assign({ K4011: k4011 }, uc), { fotosuz: Object.keys(uc) }));
    assert.deepStrictEqual([P.olcumDurumu(f).hazir, P.olcumDurumu(f, istenen).metin], [false, 'Kalite formunda 3 LVD ölçümünün hepsi hazır']);
    return P.sonuclariYaz(new Map([['lvd/x/lvd.md', tek]]), f, P.olcumler(f, undefined, istenen)).get('lvd/x/lvd.md');
  };
  const s = yaz('45');
  assert.match(satir(s, 'L-PE'), /^\| L-PE \| \d\d:\d\d \| >599,9 \| faz \|/);
  assert.match(satir(s, 'N-PE'), /\| >599,9 \| nötr \|/);
  assert.match(satir(s, 'F-09'), /\| U \| 07\.12\.2026 \| KaliteX K4011 \|$/);
  assert.match(satir(yaz('60'), 'F-09'), /aşamaz \|  \|  \| KaliteX K4011 \|$/, '45 °C sınırlı makinede 60 °C uygun sayılmaz');
  assert.deepStrictEqual(P.bosOlcum(s), { deger: 0, foto: 3 });
});

test('fotoğrafta test cihazının ekranı turuncu çerçevesinden tanınır', () => {
  const resim = (turuncu) => Uint8ClampedArray.from({ length: 400 }, (x, i) => (Math.floor(i / 4) < turuncu ? [220, 110, 30, 255] : [90, 90, 90, 255])[i % 4]);
  assert.deepStrictEqual([P.ekranPayi(resim(0)), P.ekranPayi(resim(5))], [0, 0.05]);
});

/* ─── Sonuçların raporlara yazılması ────────────────────── */

const satir = (metin, ad) => metin.split('\n').find((s) => s.startsWith(`| ${ad} |`));

test('sonuçlar raporlara yazılır: ölçümler, gözle kontrol, fonksiyon testleri, validasyon, tarihler', () => {
  const f = P.formCoz(form());
  const m = (l) => l.join('\n');
  const raporlar = new Map([...Object.entries(RISK).map(([ad, l]) => [`projects/x/${ad}`, m(l)]), ['lvd/x/lvd.md', m(LVD)]]);
  const r = P.sonuclariYaz(raporlar, f, P.olcumler(f));
  assert.deepStrictEqual([...r.keys()].sort(), [...raporlar.keys()].sort());
  const lvd = r.get('lvd/x/lvd.md');
  assert.strictEqual(satir(lvd, 'L1-PE'), '| L1-PE | 10:05 | >599,9 |  |');
  assert.strictEqual(satir(lvd, '1'), '| 1 | 10:00 | 0,10 |  |');
  assert.deepStrictEqual(['G-01', 'G-02', 'G-03'].map((n) => satir(lvd, n)), ['| G-01 | U | etiket |', '| G-02 | U | KaliteX K4001 |', '| G-03 | UY | KaliteX K4003 |']);
  assert.deepStrictEqual(['F-01', 'F-02', 'F-03'].map((n) => satir(lvd, n)), ['| F-01 | Kapak | U | 07.12.2026 | KaliteX K4001, K4002 |', '| F-02 | Sıcaklık | U | 07.12.2026 | KaliteX K4011 |', '| F-03 | Acil |  |  | KaliteX K4004 |'], 'HAYIR olan satır boş kalır');
  assert.ok(lvd.includes('- tarih: 07.12.2026\n- saat: 10:00 – 10:24\n'));
  assert.ok(lvd.includes('\ntarih: 07.12.2026\n'), 'rapor ölçümden önceki tarihi taşımaz');
  const v = r.get('projects/x/05-validasyon.md');
  assert.ok(v.includes('- sonuç: U\n- tarih: 07.12.2026\n- not: K4001, K4002'));
  assert.ok(v.includes('- sonuç: Açıklamaya bakınız\n- tarih:\n- not: K4003: bu makinede uygulanamaz | K4003: not applicable to this machine | K4003: an dieser Maschine nicht anwendbar'));
  assert.ok(v.includes('- sonuç:\n- tarih:\n- not: K4004'));
  assert.ok(v.includes('- sonuç: U\n- tarih: 05.11.2026\n- not: örnek makine'), 'yazılmış sonuç kalır');
  assert.ok(r.get('projects/x/00-proje.md').includes('| 00 | 07.12.2026 | İlk yayın |'));
  assert.ok(r.get('projects/x/06-olcumler.md').includes('- tarih: 07.12.2026'));
});

test('yazılmış hücre ve sonraki tarih değişmez; ikinci kez alınca bir şey değişmez', () => {
  const f = P.formCoz(form());
  const o = P.olcumler(f);
  const elle = LVD.join('\n').replace('| 1 |  |  |  |', '| 1 | 08:00 | 0,99 | olcum/elle.jpg |').replace('tarih: 01.12.2026', 'tarih: 20.12.2026');
  const bir = P.sonuclariYaz(new Map([['lvd/x/lvd.md', elle]]), f, o).get('lvd/x/lvd.md');
  assert.strictEqual(satir(bir, '1'), '| 1 | 08:00 | 0,99 | olcum/elle.jpg |');
  assert.ok(bir.includes('\ntarih: 20.12.2026\n'));
  assert.strictEqual(P.sonuclariYaz(new Map([['lvd/x/lvd.md', bir]]), f, o).size, 0);
  assert.deepStrictEqual([P.bosOlcum(LVD.join('\n')), P.bosOlcum(bir)], [{ deger: 25, foto: 25 }, { deger: 0, foto: 24 }]);
});

/* ─── CE, garanti, makine kaydı ─────────────────────────── */

test('CE beyanı ve garanti belgesi sevk tarihiyle; imza öbür CE belgelerininkinden başka, kayıtta paketi yazar', () => {
  const p = ornekPaket();
  const ce = P.ceBelgesi(H(), p.paket, [{ imza: 'imza-1', tarih: '2026-12-01', olusturma: AN }], ['imza-1', 'imza-2'], AN, () => 0);
  const c = JSON.parse(ce.metin);
  assert.deepStrictEqual([ce.yol, c.tarih, c.lvdRapor, c.riskRapor, c.sapma, c.imza, c.imalYili], ['ce/1234567.json', '2027-01-20', 'LVD-1234567-00', 'RA-1234567', 'EN 60204-1: 9.1.1', 'imza-2', '2027']);
  assert.strictEqual(c.marka, 'Dolfin®');
  const markali = P.ceBelgesi(H(), Object.assign({}, p.paket, { marka: 'ÖRNEK' }), [], ['imza-1'], AN, () => 0);
  assert.strictEqual(JSON.parse(markali.metin).marka, 'ÖRNEK', 'markalı paketin CE beyanında o marka yazar');
  const g = P.garantiBelgesi(H(), AN);
  assert.deepStrictEqual([g.yol, JSON.parse(g.metin).teslimTarihi, JSON.parse(g.metin).musteri], ['belgeler/1234567.json', '2027-01-20', KIMLIK.musteri]);
  const k = P.makineKaydi(Object.assign({ tamAd: 'Örnek makine', guncelleme: '' }, KIMLIK), H(), PAD, AN);
  assert.strictEqual(k.yol, C.kayitYolu('1234567'));
  assert.deepStrictEqual(C.kayitCoz(JSON.parse(k.metin), '1234567'), { seri: '1234567', musteri: KIMLIK.musteri, firma: 'ORNEKF', model: 'KBN 1B 1350', tamAd: 'Örnek makine', yil: '2027', teslim: '2027-01-20', paket: PAD, guncelleme: AN });
});

/* ─── Denetim: pakette test sonucu aranmaz ──────────────── */

test('denetim: paketin boş test sonuçları bulgu sayılmaz, makineninki sayılır', async () => {
  const say = async (ad) => {
    const m = new Map(Object.entries(paketDosyalari()).filter(([y]) => /^(rax|docx)\//.test(y)).map(([y, x]) => [y.split(PAD).join(ad), x]));
    const l = listele(m);
    const makine = l.paketler[0] || l.makineler[0];
    const r = await D.denetle(makine, { oku: async (b, yol) => m.get(`${b.uygulama}/${yol}`) || null, liste: async () => null });
    return r.bulgular.filter((g) => g.sonucsuz).length;
  };
  assert.deepStrictEqual([await say(PAD), await say(MAD)], [0, 2]);
});

/* ─── Pencerenin tamamı: bellekteki depo ────────────────── */

const ozet = (x) => crypto.createHash('sha1').update(x).digest('hex');

/** GitHub'ın git ucu bellekte: bloblar, ağaçlar, kayıtlar ve dalın ucu. araya: dal ilerletilmeden önce başka cihazın yazdıkları */
function sahteDepo(dosyalar) {
  const bloblar = new Map();
  const agaclar = new Map();
  const kayitlar = new Map();
  const d = { bas: '', araya: [], yazma: 0 };
  const blob = (metin) => { const s = ozet(`b${metin}`); bloblar.set(s, metin); return s; };
  const agac = (m) => { const s = ozet(JSON.stringify([...m].sort())); agaclar.set(s, m); return s; };
  const kayit = (tree, mesaj, ana) => { const s = ozet(`${tree}${mesaj}${ana}`); kayitlar.set(s, { tree, mesaj, ana }); return s; };
  const dosyaHaritasi = (sha) => agaclar.get(kayitlar.get(sha).tree);
  d.yaz = (ek, mesaj) => { const m = new Map(d.bas ? dosyaHaritasi(d.bas) : []); for (const [y, x] of Object.entries(ek)) m.set(y, blob(x)); d.bas = kayit(agac(m), mesaj, d.bas); };
  d.yaz(dosyalar, 'ilk');
  d.metin = (yol) => bloblar.get(dosyaHaritasi(d.bas).get(yol));
  d.hepsi = () => [...dosyaHaritasi(d.bas)].map(([yol, s]) => [yol, bloblar.get(s)]);
  d.gecmis = () => { const l = []; for (let s = d.bas; s; s = kayitlar.get(s).ana) l.push(kayitlar.get(s).mesaj); return l; };
  d.gh = async (adres, token, bosOlur) => {
    if (adres === 'kok') return { default_branch: 'main' };
    let e = /^kok\/git\/ref\/heads\/main$/.exec(adres);
    if (e) return { object: { sha: d.bas } };
    e = /^kok\/git\/commits\/(\w+)$/.exec(adres);
    if (e) return { sha: e[1], tree: { sha: kayitlar.get(e[1]).tree } };
    e = /^kok\/git\/trees\/(\w+):([^?]+)(\?recursive=1)?$/.exec(adres);
    assert.ok(e, `beklenmeyen istek: ${adres}`);
    const kok = `${decodeURIComponent(e[2])}/`;
    const ic = [...dosyaHaritasi(e[1])].filter(([y]) => y.startsWith(kok)).map(([y, s]) => [y.slice(kok.length), s]);
    if (!ic.length) { assert.ok(bosOlur); return undefined; }
    if (e[3]) return { tree: ic.map(([p, sha]) => ({ path: p, type: 'blob', sha })) };
    return { tree: [...new Set(ic.map(([p]) => p.split('/')[0]))].map((p) => ({ path: p, type: ic.some(([y]) => y === p) ? 'blob' : 'tree', sha: 'x' })) };
  };
  d.bayt = async (sha) => new TextEncoder().encode(bloblar.get(sha));
  d.istek = async (adres, yontem, g) => {
    d.yazma += 1;
    if (yontem === 'PATCH') {
      assert.deepStrictEqual([adres, g.force], ['kok/git/refs/heads/main', false]);
      const ara = d.araya.shift();
      if (ara) d.yaz(ara, 'başka cihaz');
      if (kayitlar.get(g.sha).ana !== d.bas) throw Object.assign(new Error('dal ilerlemiş'), { degisti: true });
      d.bas = g.sha;
      return {};
    }
    if (adres === 'kok/git/blobs') return { sha: blob(Buffer.from(g.content, g.encoding).toString()) };
    if (adres === 'kok/git/trees') {
      const m = new Map(agaclar.get(g.base_tree));
      assert.ok(g.tree.length <= 80);
      for (const t of g.tree) { assert.ok(t.sha ? bloblar.has(t.sha) : typeof t.content === 'string', t.path); m.set(t.path, t.sha || blob(t.content)); }
      return { sha: agac(m) };
    }
    assert.strictEqual(adres, 'kok/git/commits');
    return { sha: kayit(g.tree, g.message, g.parents[0]) };
  };
  return d;
}

/** KaliteX hesabı: form ve fotoğraflar ("…-1.jpg" test cihazının ekranı, "…-0.jpg" makine; inmeyen: o fotoğraf okunamaz) */
function sahteHesap(f, inmeyen) {
  const h = { acik: true, durum: () => ({ acik: h.acik }) };
  h.kaliteOku = async (yol) => {
    if (yol.startsWith('/rest/v1/kf_forms?')) return { json: async () => [f] };
    const ad = yol.replace('/storage/v1/object/authenticated/kf-photos/', '');
    if (ad === inmeyen) throw new Error('fotoğraf yok');
    return { blob: async () => ({ ad, arrayBuffer: async () => new TextEncoder().encode(`foto ${ad}`).buffer }) };
  };
  return h;
}

/** kabuk/paket.js sahte sayfada, makine sayfasının yardımcıları yerine bellekteki depo */
function pencere(depo, { bugun = '2026-12-10', okunamayan = [], hesap = null } = {}) {
  const c = { bildirim: [], kayit: [], yazildi: 0 };
  const document = sahteSayfa();
  const oge = document.createElement;
  const ekran = (b) => Uint8ClampedArray.from({ length: 400 }, (x, i) => (/-1\.jpg$/.test(b.ad) ? [220, 110, 30, 255] : [90, 90, 90, 255])[i % 4]);
  document.createElement = (t) => { if (t !== 'canvas') return oge(t); let b; return { getContext: () => ({ drawImage: (x) => { b = x; }, getImageData: () => ({ data: ekran(b) }) }) }; };
  const window = { DocxMakineCekirdek: C, DocxPaketCekirdek: P, WxKayit: Object.assign({}, W, { bugun: () => bugun }), DocxKayit: { ac: (seri, sonra) => c.kayit.push([seri, sonra]) } };
  if (hesap) window.DocxGoogle = hesap;
  vm.runInContext(fs.readFileSync(path.join(KOK, 'kabuk', 'paket.js'), 'utf8'), vm.createContext({
    window, document, console: Object.assign({}, console, { warn() {} }), TextDecoder, Uint8Array, setTimeout, createImageBitmap: async (r) => ({ width: 1600, height: 900, ad: r.ad })
  }));
  let liste = listele(depo.hepsi());
  const bul = (seri) => liste.makineler.find((m) => m.seri === seri) || null;
  window.DocxPaket.baglan({
    bul, paketler: () => liste.paketler, kilavuzlariOku: async () => {}, okunamayan: () => okunamayan, denemeMi: () => false,
    kimlik: async (seri) => { const m = bul(seri); return m && C.kimlik(m); },
    ortakDepo: () => ({ token: 'x' }), depoKoku: () => 'kok', gh: depo.gh, depoBayt: (dep, sha) => depo.bayt(sha), sinirli: (f) => f(),
    ghHam: async (adres) => { const m = depo.metin(decodeURIComponent(adres.replace('kok/contents/', ''))); return m === undefined ? null : m; },
    yaz: (dep, adres, yontem, g) => depo.istek(adres, yontem, g), base64: (b) => Buffer.from(b).toString('base64'),
    bildir: (m, tamam) => c.bildirim.push(tamam ? `✓ ${m}` : m),
    oku: async (b, yol) => depo.metin(`${b.uygulama}/${yol}`),
    yazildi: async () => { c.yazildi += 1; liste = listele(depo.hepsi()); }
  });
  const pen = () => document.body.cocuklar.find((e) => e.tagName === 'DIALOG') || null;
  const durum = () => pen().hepsi().find((e) => /^ky-durum/.test(e.className)).textContent;
  return Object.assign(c, {
    X: window.DocxPaket, bul, pen, durum,
    async ac(seri) { await window.DocxPaket.ac(seri); await bekle(5); return pen(); },
    async tanimla(sevk) {
      const kutu = pen().querySelector('#pkSevk');
      kutu.value = sevk;
      kutu.dispatchEvent({ type: 'input', bubbles: true });
      pen().cocuklar[0].dispatchEvent({ type: 'submit', preventDefault() {} });
      for (let i = 0; i < 200 && pen() && !/^Tanımlanamadı/.test(durum()); i += 1) await bekle(5);
    }
  });
}
const kayitDosyasi = (o = {}) => ({ [`docx/${C.kayitYolu('1234567')}`]: C.kayitMetni(Object.assign({ seri: '1234567', musteri: 'Örnek Firma A.Ş.', firma: 'ORNEKF', model: 'KBN 1B 1350', tamAd: '', yil: '', teslim: '', guncelleme: '' }, o)) });
const arsiv = (f) => ({ 'kalitex/durum/arsiv.json': JSON.stringify({ formlar: { form1: { dosyalar: { pdf: { ad: `${f.name}.pdf`, yol: ['2026'] } } } } }), 'kalitex/veri/formlar/form1.json': JSON.stringify(f) });
const oku = (depo, yol) => depo.metin(yol).split('\n');

test('pencere: yalnız sevk tarihi sorulur; bütün belgeler tek commit\'te eklenir, ölçümler formdan yazılır', async () => {
  const depo = sahteDepo(Object.assign(paketDosyalari(), kayitDosyasi(), arsiv(form())));
  const w = pencere(depo);
  assert.strictEqual(w.X.uyan(w.bul('1234567')).seri, PAD);
  const p = await w.ac('1234567');
  assert.deepStrictEqual(p.hepsi().filter((e) => e.tagName === 'INPUT').map((e) => e.id), ['pkSevk']);
  assert.ok(p.textContent.includes(`KBN 1B P OTO 1350 → ${MAD}`) && p.textContent.includes('Örnek donanım.') && p.textContent.includes('25 LVD ölçümünün hepsi hazır'));
  await w.tanimla('');
  assert.ok(w.pen() && depo.yazma === 0, 'tarihsiz tanımlanmaz');
  await w.tanimla('2027-01-20');
  assert.strictEqual(w.pen(), null);
  assert.deepStrictEqual(depo.gecmis(), ['docx: 1234567 standart paket KBN 1B P OTO 1350 tanımlandı (8 belge)', 'ilk']);
  assert.deepStrictEqual(w.bildirim, ['✓ KBN 1B P OTO 1350 paketi tanımlandı: 8 belge eklendi.']);
  const m = w.bul('1234567');
  assert.deepStrictEqual([m.turler, m.kayit.paket, m.kayit.teslim], [['layout', 'pid', 'bom', 'risk', 'lvd', 'kilavuz', 'garanti', 'ce'], PAD, '2027-01-20']);
  assert.strictEqual(w.X.uyan(m), null, 'eklenecek belge kalmadı');
  assert.strictEqual(satir(depo.metin(`rax/lvd/${MAD}/lvd.md`), '1'), '| 1 | 10:00 | 0,10 |  |');
  assert.strictEqual(depo.metin(`layoutx/projects/${MAD}/views/view_iso.png`), 'resim-iso');
  assert.ok(depo.metin(`documentx/projects/${MAD}/${MAD} DATA`).includes('İş numarası: 1234567'));
  assert.ok(depo.hepsi().filter(([y]) => y.includes('1234567')).every(([y, x]) => !P.kalinti(y + (/^docx\//.test(y) ? '' : x), K())), 'paketten iz yok');
  for (const [yol, metin] of Object.entries(paketDosyalari())) assert.strictEqual(depo.metin(yol), metin, `paket değişmez: ${yol}`);
});

test('pencere: makinede olan belgeye dokunulmaz, LVD raporu o risk analizini gösterir', async () => {
  const eski = '1234567-ORNEKF-KBN 1B 1350 ESKI';
  const depo = sahteDepo(Object.assign(paketDosyalari(), kayitDosyasi(), { [`rax/projects/${eski}/00-proje.md`]: 'elle yazıldı', 'warrantyx/belgeler/1234567.json': '{"seriNo":"1234567"}' }));
  const w = pencere(depo);
  const p = await w.ac('1234567');
  assert.strictEqual((p.textContent.match(/Makinede var, değişmez/g) || []).length, 2);
  assert.ok(p.textContent.includes('Makinenin kalite formu bulunamadı: rapor ölçümsüz eklenir'));
  await w.tanimla('2027-01-20');
  assert.match(depo.gecmis()[0], /\(6 belge\)$/);
  assert.match(w.bildirim[0], /LVD ölçümleri kalite formu tamamlanınca alınır/);
  assert.deepStrictEqual([depo.metin(`rax/projects/${eski}/00-proje.md`), depo.metin('warrantyx/belgeler/1234567.json')], ['elle yazıldı', '{"seriNo":"1234567"}']);
  assert.ok(oku(depo, `rax/lvd/${MAD}/lvd.md`).includes(`risk analizi: projects/${eski}`));
});

test('pencere: yazarken depoya başka kayıt gelirse yeniden denenir, ikisi de kalır; aynı belge geldiyse hiçbir şey yazılmaz', async () => {
  const depo = sahteDepo(Object.assign(paketDosyalari(), kayitDosyasi()));
  depo.araya.push({ 'bomx/BOM/projeler/7654321-BASKA-KBN 2B 1650/proje.json': '{}' });
  const w = pencere(depo);
  await w.ac('1234567');
  await w.tanimla('2027-01-20');
  assert.deepStrictEqual(depo.gecmis().slice(1), ['başka cihaz', 'ilk']);
  assert.ok(depo.metin(`bomx/BOM/projeler/${MAD}/proje.json`) && depo.metin('bomx/BOM/projeler/7654321-BASKA-KBN 2B 1650/proje.json'));

  const iki = sahteDepo(Object.assign(paketDosyalari(), kayitDosyasi()));
  iki.araya.push({ 'bomx/BOM/projeler/1234567-ORNEKF-KBN 1B 1350 REV/proje.json': 'telefondan' });
  const v = pencere(iki);
  await v.ac('1234567');
  await v.tanimla('2027-01-20');
  assert.match(v.durum(), /^Tanımlanamadı: makineye bu arada belge eklenmiş \(Malzeme listesi \(BOM\)\)/);
  assert.deepStrictEqual(iki.gecmis(), ['başka cihaz', 'ilk']);
});

test('pencere: müşterinin tam adı bilinmiyorsa önce kayıt açılır, kaydedilince paketin penceresi gelir', async () => {
  const depo = sahteDepo(Object.assign(paketDosyalari(), { 'electricx/KUTU/projeler/1234567-ORNEKF-KBN 1B 1350/proje.json': '{}' }));
  const w = pencere(depo);
  assert.strictEqual(await w.ac('1234567'), null);
  assert.strictEqual(w.kayit[0][0], '1234567');
  assert.match(w.bildirim[0], /^Müşterinin tam adı makine kaydında yok\./);
  depo.yaz(kayitDosyasi(), 'kayıt');
  const v = pencere(depo);
  assert.ok(await v.ac('1234567'));
});

test('pencere: okunamayan kaynak varken açılmaz (makinenin belgesi yokmuş gibi eklenmesin)', async () => {
  const w = pencere(sahteDepo(Object.assign(paketDosyalari(), kayitDosyasi())), { okunamayan: ['BOMX'] });
  assert.strictEqual(await w.ac('1234567'), null);
  assert.match(w.bildirim[0], /^BOMX okunamadı/);
});

test('ölçümler sonradan: form tamamlanınca şeritteki düğme boş hücreleri doldurur, sonra düğme kalkar', async () => {
  const depo = sahteDepo(Object.assign(paketDosyalari(), kayitDosyasi(), arsiv(form({ K3072: '' }))));
  const w = pencere(depo);
  await w.ac('1234567');
  await w.tanimla('2027-01-20');
  const dugme = async () => { const s = w.X.serit(w.bul('1234567')); await bekle(5); return [s, s.cocuklar.find((e) => e.tagName === 'BUTTON')]; };
  let [s, d] = await dugme();
  assert.strictEqual(s.textContent, 'Standart paket: KBN 1B P OTO 1350 · Sevk 20.01.2027LVD ölçümlerini kalite formundan al');
  d.click();
  await bekle(20);
  assert.strictEqual(w.bildirim.pop(), 'Alınamadı: Kalite formunda LVD ölçümü eksik (24 / 25)');
  depo.yaz(arsiv(form()), 'kalitex: arşiv');
  d.click();
  await bekle(40);
  assert.strictEqual(w.bildirim.pop(), '✓ LVD ölçümleri kalite formundan alındı.');
  assert.strictEqual(depo.gecmis()[0], 'rax: 1234567 LVD ölçümleri kalite formundan alındı');
  assert.deepStrictEqual(P.bosOlcum(depo.metin(`rax/lvd/${MAD}/lvd.md`)), { deger: 0, foto: 25 });
  assert.ok(depo.metin(`rax/projects/${MAD}/05-validasyon.md`).includes('- sonuç: U\n- tarih: 07.12.2026'));
  [s, d] = await dugme();
  assert.strictEqual(d, undefined, 'fotoğraflar Google girişi olmadan istenmez');
  assert.match(s.textContent, /Ölçüm fotoğrafı eksik \(25\): .*Google ile giriş/, 'ama eksik olduğu söylenir');
});

test('ölçüm fotoğrafları: Google ile girişte test cihazının ekranı seçilir, iki rapora da konur; inmeyen sonradan alınır', async () => {
  const depo = sahteDepo(Object.assign(paketDosyalari(), kayitDosyasi()));
  const w = pencere(depo, { hesap: sahteHesap(form(), 'f/K3070-1.jpg') });
  assert.ok((await w.ac('1234567')).textContent.includes('hepsi hazır: rapora ve risk analizine yazılır'), 'form hesaptan okundu');
  await w.tanimla('2027-01-20');
  assert.strictEqual(satir(depo.metin(`rax/lvd/${MAD}/lvd.md`), '2'), '| 2 | 10:01 | 0,11 | olcum/PE 2.jpg |');
  for (const yer of [`rax/lvd/${MAD}`, `rax/projects/${MAD}`]) assert.strictEqual(depo.metin(`${yer}/olcum/L1-PE ISO.jpg`), 'foto f/K3075-1.jpg', 'cihazın ekranı');
  assert.strictEqual(satir(depo.metin(`rax/lvd/${MAD}/lvd.md`), '1'), '| 1 | 10:00 | 0,10 |  |', 'inmeyen fotoğrafın değeri yine yazılır');
  assert.strictEqual(depo.hepsi().filter(([y]) => /olcum\//.test(y)).length, 48);

  const v = pencere(depo, { hesap: sahteHesap(form()) });
  const s = v.X.serit(v.bul('1234567'));
  await bekle(5);
  const d = s.cocuklar.find((e) => e.tagName === 'BUTTON');
  assert.strictEqual(d.textContent, 'Ölçüm fotoğraflarını kalite formundan al');
  d.click();
  await bekle(60);
  assert.strictEqual(v.bildirim[0], '✓ LVD ölçümleri kalite formundan alındı. Ölçüm fotoğrafı: 25 / 25.');
  assert.strictEqual(satir(depo.metin(`rax/lvd/${MAD}/lvd.md`), '1'), '| 1 | 10:00 | 0,10 | olcum/PE 1.jpg |');
  assert.strictEqual(depo.hepsi().filter(([y]) => /olcum\//.test(y)).length, 50);
  const son = v.X.serit(v.bul('1234567'));
  await bekle(5);
  assert.strictEqual(son.textContent, 'Standart paket: KBN 1B P OTO 1350 · Sevk 20.01.2027', 'eksik kalmadı');
});

test('sipariş doğrulama: tarih ve garanti üç dosyaya tek commit yazılır, istenirse CE imzalanır, sonra yeniden değişir', async () => {
  const { dosyalar } = await import('../apps/warrantyx/siparis/sunucu/siparis-kayit.mjs');
  const ilk = dosyalar({ seri: '1234567', musteri: 'Örnek Firma', model: 'KNV 40', teslim: '2026-12-30', garanti: '13ay' }, '2026-12-01T00:00:00.000Z', 'a@ornek.com');
  const depo = sahteDepo(Object.assign({ 'warrantyx/imzalar/imza-01.png': 'x' }, Object.fromEntries(ilk.map((d) => [d.yol, `${JSON.stringify(d.veri, null, 2)}\n`]))));
  const w = pencere(depo);
  const json = (yol) => JSON.parse(depo.metin(yol));
  const dogrula = async (tarih, sure, imzala) => {
    const d = w.X.serit(w.bul('1234567')).cocuklar.find((e) => e.tagName === 'BUTTON');
    d.click();
    await bekle(40);
    const bul = (e, kosul) => (kosul(e) ? e : (e.cocuklar || []).map((c) => bul(c, kosul)).find(Boolean));
    const p = w.pen();
    bul(p, (e) => e.id === 'spTeslim').value = tarih;
    bul(p, (e) => e.id === 'spGaranti').value = sure;
    const kutu = bul(p, (e) => e.type === 'checkbox');
    if (kutu) { assert.strictEqual(kutu.checked, false, 'raporlar yokken imza seçili gelmez'); kutu.checked = imzala; }
    bul(p, (e) => e.tagName === 'FORM').dispatchEvent({ type: 'submit', preventDefault() {} });
    await bekle(60);
    return d.textContent;
  };
  assert.strictEqual(await dogrula('2027-02-03', '2yil', true), 'Doğrula');
  assert.match(w.bildirim.at(-1), /^✓ Doğrulandı: teslim 03\.02\.2027/);
  assert.strictEqual(depo.gecmis().length, 2, 'tek commit');
  const k = json('docx/makineler/1234567.json');
  assert.deepStrictEqual([k.teslim, k.yil, k.siparis, k.siparisAcan, k.siparisBelge], ['2027-02-03', '2027', 'dogrulandi', 'a@ornek.com', 'garanti ce']);
  const g = json('warrantyx/belgeler/1234567.json');
  assert.deepStrictEqual([g.teslimTarihi, g.garantiSuresi], ['2027-02-03', '2yil']);
  const c = json('warrantyx/ce/1234567.json');
  assert.deepStrictEqual([c.tarih, c.imalYili, c.imza, c.lvdRapor, c.riskRapor], ['2027-02-03', '2027', 'imza-01', 'LVD-1234567-00', 'RA-1234567']);
  assert.strictEqual(await dogrula('2027-03-04', '2yil'), 'Teslim tarihini değiştir');
  assert.strictEqual(json('warrantyx/ce/1234567.json').tarih, '2027-03-04');
  assert.strictEqual(json('warrantyx/ce/1234567.json').imza, 'imza-01');
});

test('sayfa: betikler sırayla yüklenir, paketlerin yeri ve makine sayfasının bağları yerinde', () => {
  const html = fs.readFileSync(path.join(KOK, 'index.html'), 'utf8');
  const sira = ['apps/warrantyx/codes/kayit.js', 'kabuk/makine-cekirdek.js', 'kabuk/denetim-cekirdek.js', 'kabuk/kayit.js', 'kabuk/paket-cekirdek.js', 'kabuk/paket.js', 'kabuk/makine.js'].map((f) => html.indexOf(`src="${f}"`));
  assert.ok(sira.every((x) => x > 0), 'hepsi sayfada');
  for (const [once, sonra] of [[0, 4], [1, 4], [2, 4], [4, 5], [5, 6]]) assert.ok(sira[once] < sira[sonra]);
  assert.ok(html.includes('id="mkPaketler"'));
  const makine = fs.readFileSync(path.join(KOK, 'kabuk', 'makine.js'), 'utf8');
  const kullanilan = new Set([...fs.readFileSync(path.join(KOK, 'kabuk', 'paket.js'), 'utf8').matchAll(/\bY\.(\w+)/g)].map((x) => x[1]));
  const bag = makine.slice(makine.indexOf('window.DocxPaket.baglan({'), makine.indexOf('/** Klasör belgesinin depodaki dosyaları'));
  for (const ad of kullanilan) assert.ok(new RegExp(`\\b${ad}\\b`).test(bag), `kabuk/makine.js vermiyor: ${ad}`);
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
