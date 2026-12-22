/* Tek makine kaydı testi (kabuk/kayit-cekirdek.js, kabuk/kayit.js, makine-cekirdek.js > KAYIT). Çalıştırma: node araclar/kayit-test.js
   Kaydın biçimi ve kuralları, makineye ve denetime katılması, uygulamaların "Yeni…" pencerelerinin dolması ve bu pencerelerin
   alan / düğme adlarının uygulamalarda gerçekten bulunması. Kayıt penceresinin iki cihazda ve kesilen bağlantıda
   başkasının yazdığını ezmemesi. Örnekler geneldir (depo herkese açık): 1234567, Örnek Firma. */
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const KOK = path.join(__dirname, '..');
const C = require(path.join(KOK, 'kabuk', 'makine-cekirdek.js'));
const M = require(path.join(KOK, 'kabuk', 'masa-cekirdek.js'));
const K = require(path.join(KOK, 'kabuk', 'kayit-cekirdek.js'));
const D = require(path.join(KOK, 'kabuk', 'denetim-belgeler.js'));
const DC = require(path.join(KOK, 'kabuk', 'denetim-cekirdek.js'));
const Z = require(path.join(KOK, 'kabuk', 'duzelt-cekirdek.js'));
const O = require(path.join(__dirname, 'ornek-makine.js'));

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);
const oku = (yol) => fs.readFileSync(path.join(KOK, yol), 'utf8');

const KAYIT = { seri: '1234567', musteri: 'Örnek Firma GmbH', firma: 'ORNEKF', model: 'KBN 1B 1200', tamAd: '', yil: '2026', teslim: '2026-12-15', guncelleme: '2026-12-01T10:00:00.000Z' };
const kayitDosyasi = (k) => ({ uygulama: 'docx', yol: C.kayitYolu(k.seri), uzak: true, sha: 'a'.repeat(40), icerik: JSON.parse(C.kayitMetni(k)) });

/* ─── Kaydın biçimi ─────────────────────────────────────── */

test('kaydın yolu ve metni: sabit alan sırası, LF; okununca aynısı', () => {
  assert.strictEqual(C.kayitYolu('1234567'), 'makineler/1234567.json');
  assert.strictEqual(C.kayitSerisi('docx', 'makineler/1234567.json'), '1234567');
  assert.strictEqual(C.kayitSerisi('docx', 'onaylar/1234567.json'), null, 'onay kaydı makine kaydı değildir');
  assert.strictEqual(C.kayitSerisi('bomx', 'makineler/1234567.json'), null);
  const metin = C.kayitMetni(KAYIT);
  assert.ok(!metin.includes('\r') && metin.endsWith('}\n'));
  assert.deepStrictEqual(Object.keys(JSON.parse(metin)).slice(0, 5), ['surum', 'seri', 'musteri', 'firma', 'model']);
  assert.deepStrictEqual(C.kayitCoz(JSON.parse(metin), '1234567'), KAYIT);
});

test('kayıt okunurken düzelir: firma kodu kurala göre, tanınmayan yıl ve tarih atılır, bozuk içerik kayıt sayılmaz', () => {
  const k = C.kayitCoz({ musteri: '  Örnek   Firma GmbH ', model: 'KBN 1B 1200', yil: '26', teslim: '15.12.2026', baska: 'x' }, '1234567');
  assert.strictEqual(k.musteri, 'Örnek Firma GmbH');
  assert.strictEqual(k.firma, 'ORNEKF');
  assert.strictEqual(k.yil, '');
  assert.strictEqual(k.teslim, '');
  assert.ok(!('baska' in k));
  for (const x of [null, 'metin', [], 5]) assert.strictEqual(C.kayitCoz(x, '1234567'), null);
});

test('kaydedilemeyecek alanlar nedeniyle söylenir', () => {
  assert.deepStrictEqual(C.kayitHatalari(KAYIT), {});
  assert.deepStrictEqual(C.kayitHatalari({ seri: '1234567', musteri: 'Örnek', model: 'M 1' }), {}, 'yıl, teslim ve tam ad isteğe bağlı');
  assert.deepStrictEqual(Object.keys(C.kayitHatalari({ seri: '123', musteri: '', model: '' })).sort(), ['model', 'musteri', 'seri']);
  assert.ok(C.kayitHatalari(Object.assign({}, KAYIT, { model: 'KBN 1B/1200' })).model, 'model klasör adına girer');
  assert.ok(C.kayitHatalari(Object.assign({}, KAYIT, { yil: '26' })).yil);
  assert.ok(C.kayitHatalari(Object.assign({}, KAYIT, { musteri: '-', firma: '' })).firma, 'koddan harf çıkmıyor');
});

/* ─── Makineye katılması ────────────────────────────────── */

test('kaydı olan makine: müşteri, firma ve model kayıttan; kayıt belge sayılmaz', () => {
  const [m] = C.topla([kayitDosyasi(KAYIT), { uygulama: 'bomx', yol: 'BOM/projeler/1234567-ORNEK-KBN 1B 1250/proje.json', uzak: true }]);
  assert.strictEqual(m.belgeler.length, 1);
  assert.deepStrictEqual([m.firma, m.model, m.musteri], ['ORNEKF', 'KBN 1B 1200', 'Örnek Firma GmbH']);
  assert.deepStrictEqual(C.denetlenenler(m).map((b) => b.tur), ['kayit', 'bom']);
  assert.ok(C.kayitMi(m.kayitBelgesi.id) && !C.kayitMi(m.belgeler[0].id));
  assert.deepStrictEqual(C.kimlik(m), KAYIT);
});

test('yalnız kaydı olan makine listededir ("belge yok"); bozuk kayıt makine açmaz ama var olanı da silmez', () => {
  const [m] = C.topla([kayitDosyasi(KAYIT)]);
  assert.strictEqual(m.belgeler.length, 0);
  assert.strictEqual(m.son, Date.parse(KAYIT.guncelleme));
  const s = M.satir(m, { onay: () => null, denetim: () => null, son: (b) => b.degisim || { zaman: 0, mesaj: '' } });
  assert.deepStrictEqual(s.isler.map((i) => i.metin), ['belge yok']);
  const bozuk = { uygulama: 'docx', yol: 'makineler/7654321.json', uzak: true, sha: 'b'.repeat(40), icerik: null };
  assert.strictEqual(C.topla([bozuk]).length, 0);
  const [b] = C.topla([bozuk, { uygulama: 'bomx', yol: 'BOM/projeler/7654321-ORNEKF-KBN 1B 1200/proje.json', uzak: true }]);
  assert.ok(b.kayitBozuk && !b.kayit && b.model === 'KBN 1B 1200');
});

test('kaydı olmayan makinenin kimliği belgelerinden: tam ad yalnız yazan belgeden, kod tam ad sayılmaz', () => {
  const [m] = C.topla([{ uygulama: 'bomx', yol: 'BOM/projeler/1234567-ORNEKF-KBN 1B 1200/proje.json', uzak: true }]);
  assert.strictEqual(C.kimlik(m).musteri, '');
  const k = C.kimlik(m, [
    { konu: 'musteri', belge: 'bomx|bom|x', metin: 'ORNEKF' }, { konu: 'musteri', belge: 'layoutx|layout|x', metin: 'Örnek Firma GmbH' },
    { konu: 'musteri', belge: 'rax|risk|x', metin: 'Başka Firma' }, { konu: 'yil', belge: 'warrantyx|ce|1234567', degerler: [{ tur: 'sayi', min: 2026, max: 2026 }] }
  ]);
  assert.deepStrictEqual([k.musteri, k.firma, k.model, k.yil], ['Örnek Firma GmbH', 'ORNEKF', 'KBN 1B 1200', '2026']);
});

/* ─── Denetim, künye, düzeltme ──────────────────────────── */

/** Örnek makine + kaydı (ornek-makine.js'in belgeleri değişmeden) */
function kayitliOrnek(ek) {
  const k = Object.assign({ seri: '1234567', musteri: 'Örnek Sanayi A.Ş.', firma: 'ORNEK', model: 'KBN 1B P DS OTO 1850', yil: '2026' }, ek);
  const [ortak] = C.topla([kayitDosyasi(k)]);
  const makine = Object.assign({}, O.ornekMakine(), { kayit: ortak.kayit, kayitBelgesi: ortak.kayitBelgesi, model: ortak.model, musteri: ortak.musteri, firma: ortak.firma });
  const dosyalar = Object.assign({}, O.DOSYALAR, { [`docx/${C.kayitYolu('1234567')}`]: C.kayitMetni(k) });
  return { makine, dosyalar, denetle: () => D.denetle(makine, O.okuyucuKur(dosyalar)) };
}
const bulgu = (r, konu) => r.bulgular.find((b) => b.konu === konu);

test('denetim: kayıt okunur; tam ad ile klasördeki firma kodu çelişki değildir, yanlış model çelişkidir', async () => {
  const x = kayitliOrnek();
  const r = await x.denetle();
  const durum = r.belgeler.find((b) => C.kayitMi(b.belge));
  assert.strictEqual(durum.durum, 'okundu', durum.neden);
  assert.deepStrictEqual(r.olgular.filter((o) => C.kayitMi(o.belge)).map((o) => o.konu).sort(), ['model', 'musteri', 'seri', 'yil']);
  const once = await D.denetle(O.ornekMakine(), O.okuyucu);
  assert.deepStrictEqual(r.bulgular.map((b) => b.konu).sort(), once.bulgular.map((b) => b.konu).sort(), 'doğru kayıt yeni bulgu çıkarmaz');
  const y = await kayitliOrnek({ musteri: 'Bambaşka Ltd.', firma: 'BAMBAS', yil: '2025' }).denetle();
  for (const konu of ['musteri', 'yil']) {
    assert.ok(bulgu(y, konu), `${konu}: çelişki`);
    assert.ok(bulgu(y, konu).kayitlar.some((k) => C.kayitMi(k.belge)));
  }
});

test('künye: kimliğin sahibi kayıttır; belge sayısına kayıt girmez', async () => {
  const x = kayitliOrnek({ tamAd: 'Örnek Yıkama Makinesi', teslim: '2026-12-15' });
  const r = await x.denetle();
  const satirlar = DC.kunye(r.olgular, r.bulgular, x.makine.belgeler, x.makine).flatMap((g) => g.satirlar);
  const s = (konu) => satirlar.find((y) => y.konu === konu);
  for (const konu of ['model', 'musteri', 'yil']) assert.strictEqual(s(konu).kaynak.tur, 'kayit', konu);
  assert.strictEqual(s('musteri').deger, 'Örnek Sanayi A.Ş.');
  assert.ok(s('model').belgeSayisi <= x.makine.belgeler.length);
  assert.strictEqual(s('firma-kodu').deger, 'ORNEK');
  assert.strictEqual(s('tam-ad').deger, 'Örnek Yıkama Makinesi');
  assert.ok(s('teslim'));
});

test('düzeltme: çelişkide kaydın değeri önerilir; belge doğruysa kaydın kendisi de düzeltilebilir', async () => {
  const x = kayitliOrnek({ yil: '2025' });
  const g = bulgu(await x.denetle(), 'yil');
  const sec = Z.secenekler(g);
  assert.ok(sec[0].sahip && sec[0].yazi.includes('2025'), 'kaydın değeri ilk sırada');
  const dogru = sec.find((s) => s.yazi.includes('2026')).deger;
  const metin = (belge, dosya) => x.dosyalar[`${String(belge).split('|')[0]}/${dosya}`] || null;
  const oneri = Z.oneriler(g, dogru, metin).find((o) => C.kayitMi(g.kayitlar[o.kayit].belge));
  assert.strictEqual(oneri.durum, 'hazir', oneri.neden);
  const yeni = Z.uygula(x.dosyalar[`docx/${C.kayitYolu('1234567')}`], oneri.degisiklikler, { json: true });
  assert.strictEqual(C.kayitCoz(JSON.parse(yeni), '1234567').yil, '2026');
});

/* ─── Formların dolması ─────────────────────────────────── */

test('seri numarası, aile ve boy, proje adı', () => {
  assert.strictEqual(K.seriOku(' 123 4567 '), '1234567');
  assert.strictEqual(K.seriOku('12345678'), '');
  assert.strictEqual(K.seriOku('123456'), '');
  const S = [{ deger: 'kbn1b', ad: 'KBN 1B · 1 bölmeli' }, { deger: 'kbn2b', ad: 'KBN 2B · 2 bölmeli' }, { deger: 'lym', ad: 'LYM · Kapaklı' }];
  assert.deepStrictEqual(K.aileAyir('KBN 1B 1200', S), { aile: 'kbn1b', boy: '1200' });
  assert.deepStrictEqual(K.aileAyir('kbn2b P OTO 1500 PRO', S), { aile: 'kbn2b', boy: 'P OTO 1500 PRO' });
  assert.deepStrictEqual(K.aileAyir('LYM950', S), { aile: 'lym', boy: '950' });
  assert.deepStrictEqual(K.aileAyir('LYM', S), { aile: 'lym', boy: '' });
  assert.strictEqual(K.aileAyir('LYMX 950', S), null, 'aile adı sözcüğün başı olamaz');
  assert.strictEqual(K.aileAyir('ULT M200 3B', S), null);
  assert.strictEqual(K.projeAdi(KAYIT), '1234567-ORNEKF-KBN 1B 1200');
  assert.strictEqual(K.projeAdi({ seri: '1234567', firma: '', musteri: '', model: 'X' }), '');
});

/** Sahte pencere: { alan kimliği: ilk değer } (liste: { deger, secenek: [[değer, ad]] }) */
function pencere(alanlar) {
  const olaylar = [];
  const kutular = {};
  for (const [id, v] of Object.entries(alanlar)) {
    const liste = v && typeof v === 'object';
    kutular[id] = { id, tagName: liste ? 'SELECT' : 'INPUT', value: liste ? v.deger : v, options: liste ? v.secenek.map(([value, text]) => ({ value, text })) : undefined };
  }
  const D_ = K.doldurucu((a, tur) => olaylar.push(`${a.id}:${tur}`));
  return {
    kutular, olaylar,
    doldur: (seri, kimlik) => D_.doldur(K.FORMLAR[seri], (id) => kutular[id] || null, kimlik, K.YALNIZ_BOS.has(seri)),
    yaz: (id, v) => { kutular[id].value = v; D_.elle(kutular[id]); },
    degerler: () => Object.fromEntries(Object.entries(kutular).map(([id, a]) => [id, a.value]))
  };
}

test('doldurma: bilinen alanlar yazılır ve program haber alır; pencerede olmayan alan atlanır', () => {
  const p = pencere({ npMusteri: '', npModel: '' });
  assert.strictEqual(p.doldur('npSeri', KAYIT), 2);
  assert.deepStrictEqual(p.degerler(), { npMusteri: 'Örnek Firma GmbH', npModel: 'KBN 1B 1200' });
  assert.deepStrictEqual(p.olaylar, ['npMusteri:input', 'npMusteri:change', 'npModel:input', 'npModel:change']);
  p.olaylar.length = 0;
  p.doldur('npSeri', KAYIT);
  assert.deepStrictEqual(p.olaylar, [], 'aynı değer yeniden yazılmaz');
});

test('kullanıcının yazdığına dokunulmaz; seri numarası değişince doldurulan geri alınır; boşaltılan alan yeniden dolar', () => {
  const p = pencere({ nwMusteri: '', nwModel: 'KBN 1B 1850', nwTeslim: '2026-12-22' });
  p.doldur('nwSeri', KAYIT);
  assert.deepStrictEqual(p.degerler(), { nwMusteri: 'Örnek Firma GmbH', nwModel: 'KBN 1B 1200', nwTeslim: '2026-12-15' });
  p.yaz('nwMusteri', 'Kendim Yazdım');
  p.doldur('nwSeri', null);
  assert.deepStrictEqual(p.degerler(), { nwMusteri: 'Kendim Yazdım', nwModel: 'KBN 1B 1850', nwTeslim: '2026-12-22' }, 'programın ilk değerleri döner');
  p.doldur('nwSeri', KAYIT);
  assert.strictEqual(p.degerler().nwMusteri, 'Kendim Yazdım');
  p.yaz('nwMusteri', '');
  p.doldur('nwSeri', KAYIT);
  assert.strictEqual(p.degerler().nwMusteri, 'Örnek Firma GmbH');
});

test('tam ad bilinmiyorsa kod yazılmaz; benzer belgeden gelen başka müşteri kalmaz', () => {
  const kodlu = Object.assign({}, KAYIT, { musteri: '' });
  const p = pencere({ nwMusteri: 'Başka Firma Ltd.', nwModel: '' });
  p.doldur('nwSeri', kodlu);
  assert.deepStrictEqual(p.degerler(), { nwMusteri: '', nwModel: 'KBN 1B 1200' });
  const ayni = pencere({ nwMusteri: 'Örnek Firma GmbH', nwModel: '' });
  ayni.doldur('nwSeri', kodlu);
  assert.strictEqual(ayni.degerler().nwMusteri, 'Örnek Firma GmbH', 'aynı firmanın adı kalır');
  const ml = pencere({ mlFirma: '', mlModel: '' });
  ml.doldur('mlSeri', kodlu);
  assert.strictEqual(ml.degerler().mlFirma, 'ORNEKF', 'makine kodları kaydına kod yazılabilir');
});

test('makine kodlarında düzenlenen kaydın dolu alanına yazılmaz', () => {
  const p = pencere({ mlFirma: 'Kayıttaki Ad', mlModel: '' });
  p.doldur('mlSeri', KAYIT);
  assert.deepStrictEqual(p.degerler(), { mlFirma: 'Kayıttaki Ad', mlModel: 'KBN 1B 1200' });
});

test('açılır liste: KUTU\'da model ailesi seçilir, boyu ayrı yazılır; P&ID\'nin makine tipi listesine dokunulmaz', () => {
  const secenek = [['kbn1b', 'KBN 1B · 1 bölmeli'], ['kbn2b', 'KBN 2B · 2 bölmeli'], ['lym', 'LYM · Kapaklı']];
  const p = pencere({ yFirma: '', yModel: { deger: 'kbn1b', secenek }, yBoy: '' });
  p.doldur('ySeri', Object.assign({}, KAYIT, { model: 'KBN 2B 1650' }));
  assert.deepStrictEqual(p.degerler(), { yFirma: 'ORNEKF', yModel: 'kbn2b', yBoy: '1650' });
  const y = pencere({ yFirma: '', yModel: { deger: 'kbn1b', secenek }, yBoy: '' });
  y.doldur('ySeri', Object.assign({}, KAYIT, { model: 'ULT M200 3B' }));
  assert.deepStrictEqual(y.degerler(), { yFirma: 'ORNEKF', yModel: 'kbn1b', yBoy: '' }, 'listede olmayan model yanlış aileye yazılmaz');
  const pid = pencere({ npMusteri: '', npModel: '', npTip: { deger: 'depo', secenek: [['depo', 'Depo tanklı'], ['banyo', 'Banyolu']] } });
  pid.doldur('npSeri', Object.assign({}, KAYIT, { tamAd: 'Örnek Yıkama Makinesi' }));
  assert.strictEqual(pid.degerler().npTip, 'depo');
});

/* ─── Uygulamalardaki adlar ─────────────────────────────── */

const PID = 'apps/ppx/P-IDX/P&ID/codes';
const PNO = 'apps/ppx/PNOMATIKX/PNOMATIK/codes';
/** Belge türünün yeni belge ekranını kuran dosyalar */
const KAYNAK = {
  layout: ['apps/layoutx/index.html', 'apps/layoutx/app/app.js'],
  pid: [`${PID}/cizim.html`, `${PID}/engine/app.js`],
  pnomatik: [`${PNO}/cizim.html`, `${PNO}/engine/app.js`],
  kodlar: [`${PID}/cizim.html`, `${PID}/engine/machines.js`],
  bom: ['apps/bomx/index.html', 'apps/bomx/codes/ui/home.js'],
  pano: ['apps/electricx/KUTU/index.html', 'apps/electricx/KUTU/kutu.js'],
  risk: ['apps/rax/app/index.html', 'apps/rax/app/js/app.js'],
  lvd: ['apps/rax/app/index.html', 'apps/rax/app/js/lvd-app.js'],
  kilavuz: ['apps/documentx/codes/index.html'],
  garanti: ['apps/warrantyx/index.html', 'apps/warrantyx/codes/app.js'],
  ce: ['apps/warrantyx/index.html', 'apps/warrantyx/codes/app.js']
};
/** Seçicinin adları (kimlik, sınıf, öznitelik) kaynakta var mı */
function adlarVar(secici, metin) {
  const eksik = [];
  for (const [, id] of secici.matchAll(/#([\w-]+)/g)) if (!metin.includes(`id="${id}"`) && !metin.includes(`id = '${id}'`)) eksik.push(`#${id}`);
  for (const [, sinif] of secici.matchAll(/\.([a-z][\w-]*)/g)) if (!new RegExp(`(class="[^"]*\\b${sinif}\\b|className = '[^']*\\b${sinif}\\b|toggle\\('${sinif}')`).test(metin)) eksik.push(`.${sinif}`);
  for (const [, ad, v] of secici.matchAll(/\[([\w-]+)="([^"]+)"\]/g)) if (!metin.includes(`${ad}="${v}"`)) eksik.push(`[${ad}="${v}"]`);
  return eksik;
}

test('belge başlatma: her türün uygulaması, düğmeleri ve seri numarası kutusu uygulamada var', () => {
  for (const [tur, b] of Object.entries(K.BASLAT)) {
    assert.ok(C.TUR.has(tur), tur);
    assert.strictEqual(C.TUR.get(tur).uygulama, b.uygulama, `${tur}: uygulaması`);
    const metin = KAYNAK[tur].map(oku).join('\n');
    for (const s of [...b.adimlar, b.hazir || '', `#${b.alan}`, b.odak ? `#${b.odak}` : '']) assert.deepStrictEqual(adlarVar(s, metin), [], `${tur}: ${s}`);
  }
  assert.ok(oku('apps/electricx/index.html').includes('data-program="kutu"'), 'ELECTRICX sekmesi');
  // Etiket ve şema başlatılmaz (dosyayla başlarlar): uygulamaları açılır
  assert.deepStrictEqual(C.TURLER.map((t) => t.id).filter((id) => !K.BASLAT[id]), ['etiket', 'sema']);
});

test('formların alanları uygulamalarda var: adı değişen kutu dolmaz olurdu', () => {
  const FORM = {
    npSeri: [['bom', ['npMusteri', 'npModel']], ['layout', ['npMusteri', 'npModel', 'npTip']], ['pid', ['npMusteri', 'npModel']], ['pnomatik', ['npMusteri', 'npModel']]],
    nwSeri: [['garanti', ['nwMusteri', 'nwModel', 'nwTeslim']], ['ce', ['nwMusteri', 'nwModel', 'nwYil']]],
    npNo: [['risk', ['npCu', 'npMo']]], nuNo: [['risk', ['nuCu']]], lnNo: [['lvd', ['lnCu', 'lnMo']]],
    mlSeri: [['kodlar', ['mlFirma', 'mlModel']]], ySeri: [['pano', ['yFirma', 'yModel', 'yBoy']]]
  };
  for (const [seri, yerler] of Object.entries(FORM)) {
    const denenen = new Set();
    for (const [tur, alanlar] of yerler) {
      const metin = KAYNAK[tur].map(oku).join('\n');
      for (const id of [seri, ...alanlar]) assert.ok(metin.includes(`id="${id}"`), `${tur}: ${id}`);
      alanlar.forEach((a) => denenen.add(a));
    }
    assert.deepStrictEqual([...denenen].sort(), Object.keys(K.FORMLAR[seri]).sort(), `${seri}: her alan en az bir uygulamada`);
  }
  const pencereAlanlari = [...oku('kabuk/kayit.js').matchAll(/\{ id: '(\w+)', ad: /g)].map((m) => `ky${m[1][0].toUpperCase()}${m[1].slice(1)}`);
  assert.deepStrictEqual(pencereAlanlari.sort(), ['kySeri', ...Object.keys(K.FORMLAR.kySeri)].sort(), 'makine kaydı penceresi');
});

test('kabuk: betikler sırayla yüklenir, düğmeler sayfada, çerçeveler bağlanır', () => {
  const html = oku('index.html');
  const sira = ['makine-cekirdek.js', 'kayit-cekirdek.js', 'kayit.js', 'makine.js', 'masa.js', 'kabuk.js'].map((f) => html.indexOf(`src="kabuk/${f}"`));
  assert.ok(sira.every((x) => x > 0), 'hepsi sayfada');
  assert.deepStrictEqual(sira.slice().sort((a, b) => a - b), sira);
  for (const id of ['mkYeni', 'msYeni']) assert.ok(html.includes(`id="${id}"`), id);
  const masa = oku('kabuk/masa.js');
  assert.ok(masa.includes('DocxKayit.bagla(w)'), 'uygulama çerçeveleri bağlanır');
  for (const id of ['mkYeni', 'msYeni']) assert.ok(masa.includes(`$('${id}').addEventListener`), id);
});

/* ─── Kayıt penceresi: iki cihaz, yavaş ve kesilen bağlantı ─────────────
   kabuk/kayit.js sahte sayfada çalışır; depoya yazma kabuk/makine.js'in kendi işlevleridir (metinden alınır). */

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const FARK = 'Kaydedilmedi: kayıt bu arada başka yerde değişmiş.';

function sahteSayfa() {
  class Oge {
    constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), cocuklar: [], ata: null, dinleyici: {}, ozellik: {}, value: '', yazi: '', className: '', hidden: false, disabled: false, readOnly: false, type: '', id: '', open: false }); }
    get selectionEnd() { return this.value.length; }
    get textContent() { return this.yazi + this.cocuklar.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
    set textContent(v) { this.yazi = String(v); this.cocuklar = []; }
    get ownerDocument() { return belge; }
    get isConnected() { let e = this; while (e.ata) e = e.ata; return e === belge.body; }
    append(...x) { for (const c of x) { if (typeof c !== 'string') c.ata = this; this.cocuklar.push(c); } }
    prepend(...x) { for (const c of x) c.ata = this; this.cocuklar.unshift(...x); }
    appendChild(c) { this.append(c); return c; }
    remove() { if (this.ata) this.ata.cocuklar = this.ata.cocuklar.filter((c) => c !== this); this.ata = null; }
    setAttribute(k, v) { this.ozellik[k] = v; }
    removeAttribute(k) { delete this.ozellik[k]; }
    addEventListener(t, f) { (this.dinleyici[t] = this.dinleyici[t] || []).push(f); }
    dispatchEvent(e) { if (!e.target) e.target = this; for (let n = this; n; n = e.bubbles ? n.ata : null) for (const f of n.dinleyici[e.type] || []) f(e); }
    hepsi() { return this.cocuklar.filter((c) => typeof c !== 'string').flatMap((c) => [c, ...c.hepsi()]); }
    querySelector(s) { return this.hepsi().find((e) => `#${e.id}` === s) || null; }
    closest() { return null; }
    focus() { /* odak denenmez */ }
    showModal() { this.open = true; }
    close() { if (this.open) { this.open = false; this.dispatchEvent({ type: 'close' }); } }
  }
  const belge = { createElement: (t) => new Oge(t), body: null, defaultView: null };
  belge.body = new Oge('body');
  return belge;
}

/** depo: { metin (null: kayıt yok), okuma / yazma: sıradaki isteğin hatası }. makineler: listede duran makineler; gecikme: her istek (ms) */
function kayitPenceresi({ depo, makineler = [], gecikme = 0 }) {
  const kaynak = oku('kabuk/makine.js').replace(/\r\n/g, '\n');
  const parca = (bas, son) => {
    const i = kaynak.indexOf(bas);
    const j = kaynak.indexOf(son, i);
    assert.ok(i > 0 && j > i, `kabuk/makine.js içinde bulunamadı: ${bas}`);
    return kaynak.slice(i, j);
  };
  const sha = (m) => crypto.createHash('sha1').update(m).digest('hex');
  const hata = (ad) => { const h = depo[ad]; depo[ad] = null; if (h) throw new Error(h); };
  const c = { depo, bildirimler: [], yazmalar: [], konum: { hash: '#makine' }, makineler };
  const yazma = {
    C, TextDecoder, atob, Uint8Array,
    sinirli: (f) => f(), icerikAdresi: (d, y) => y, kayitDeposu: () => ({ token: 'x' }), listeyeAl: async (is) => is(), yazilaniAl() {}, denemeler: new Map(),
    yeniBaytlar: (m) => Buffer.from(m), bomlu: () => false, base64: (b) => Buffer.from(b).toString('base64'),
    ghHam: async () => { await bekle(gecikme); hata('okuma'); return depo.metin; },
    gh: async () => { await bekle(gecikme); return depo.metin === null ? null : { sha: sha(depo.metin), encoding: 'base64', content: Buffer.from(depo.metin).toString('base64') }; },
    icerikIstegi: async (d, y, yontem, g) => {
      await bekle(gecikme);
      hata('yazma');
      assert.strictEqual(g.sha, depo.metin === null ? undefined : sha(depo.metin), 'dosya kimliğiyle yazılır');
      depo.metin = Buffer.from(g.content, 'base64').toString('utf8');
      c.yazmalar.push(JSON.parse(depo.metin));
      return { content: { sha: sha(depo.metin) }, commit: { sha: 'c' } };
    }
  };
  vm.createContext(yazma);
  vm.runInContext(`${parca('  const DEGISTI =', '  /** Uygulama belgeyi klasörde mi')}${parca('  async function depoyaYaz(', '  /** Depoya yazılan dosya listeye')}${parca('  async function kaydiOku(', '  /** Yazılan kayıt listeye')}${parca('  async function kaydiYaz(', '  /** Yalnız kayıt silinir')}
    this.islev = { kaydiOku, kaydiYaz };`, yazma);
  const document = sahteSayfa();
  class Olay { constructor(tur, o) { Object.assign(this, { type: tur }, o); } }
  const window = {
    DocxMakineCekirdek: C, DocxKayitCekirdek: K, DocxMasa: { veriAc() {} }, Event: Olay, KeyboardEvent: Olay,
    DocxMakine: Object.assign({
      durum: () => ({ taranmis: true, makineler }), tara: async () => {}, bul: (s) => makineler.find((m) => m.seri === s) || null,
      kimlik: async (s) => { const m = makineler.find((x) => x.seri === s); return m ? C.kimlik(m) : null; },
      kaydiSil: async () => ({}), bildir: (m) => c.bildirimler.push(m)
    }, yazma.islev)
  };
  document.defaultView = window;
  const ortam = { window, document, location: c.konum, localStorage: { getItem: () => JSON.stringify({ token: 'x' }) }, setTimeout, console };
  vm.createContext(ortam);
  vm.runInContext(oku('kabuk/kayit.js'), ortam);
  const pen = () => document.body.cocuklar.find((x) => x.tagName === 'DIALOG') || null;
  return Object.assign(c, {
    pen, ac: (seri) => window.DocxKayit.ac(seri),
    kutu: (id) => pen().querySelector(`#${id}`),
    durum: () => pen().hepsi().find((e) => /^ky-durum/.test(e.className)).textContent,
    ad: () => pen().hepsi().find((e) => /^ky-ad/.test(e.className)).textContent,
    yaz(id, v) { const e = c.kutu(id); e.value = v; e.dispatchEvent({ type: 'input', bubbles: true, isTrusted: true }); },
    async kaydet() {
      const f = pen().cocuklar[0];
      const d = f.hepsi().find((e) => e.type === 'submit');
      assert.ok(!d.disabled, 'Kaydet basılabilir');
      f.dispatchEvent({ type: 'submit', preventDefault() {} });
      for (let i = 0; i < 100 && pen() && d.disabled; i += 1) await bekle(5);
      for (let i = 0; i < 40 && pen() && /aranıyor|Kaydediliyor/.test(c.durum()); i += 1) await bekle(5);
      await bekle(5);
    },
    depoda: () => JSON.parse(depo.metin)
  });
}
const KAYITLI = () => C.kayitMetni(KAYIT);

test('pencere: başka cihaz bu arada yazdıysa ikinci Kaydet onun yazdığını ezmez, iki değişiklik birleşir', async () => {
  const p = kayitPenceresi({ depo: { metin: KAYITLI() } });
  p.ac('1234567');
  await bekle(10);
  p.depo.metin = C.kayitMetni(Object.assign({}, KAYIT, { teslim: '2027-01-15', tamAd: 'Örnek Makine – KBN 1B 1200' })); // telefon kaydetti
  p.yaz('kyYil', '2027');
  await p.kaydet();
  assert.deepStrictEqual(p.yazmalar, [], 'görmeden yazılmaz');
  assert.ok(p.durum().startsWith(FARK), p.durum());
  assert.deepStrictEqual([p.kutu('kyTeslim').value, p.kutu('kyTamAd').value, p.kutu('kyYil').value], ['2027-01-15', 'Örnek Makine – KBN 1B 1200', '2027'], 'yeni hâli geldi, elle yazılan kaldı');
  await p.kaydet();
  assert.deepStrictEqual([p.depoda().teslim, p.depoda().tamAd, p.depoda().yil], ['2027-01-15', 'Örnek Makine – KBN 1B 1200', '2027']);
  assert.strictEqual(p.pen(), null);
});

test('pencere: aynı yeni makine iki cihazda açılınca ikincisi var olan kaydı görür; başka yerde silinmişse söylenir', async () => {
  const p = kayitPenceresi({ depo: { metin: null } });
  p.ac();
  p.yaz('kySeri', '1234567');
  await bekle(10);
  p.yaz('kyMusteri', 'Örnek Firma GmbH');
  p.yaz('kyModel', 'KBN 1B 1200');
  p.depo.metin = KAYITLI();
  await p.kaydet();
  assert.ok(p.durum().startsWith(FARK), p.durum());
  assert.strictEqual(p.kutu('kyTeslim').value, '2026-12-15');
  p.depo.metin = null;
  p.yaz('kyYil', '2025');
  await p.kaydet();
  assert.match(p.durum(), /başka yerde silinmiş/);
  assert.deepStrictEqual(p.yazmalar, []);
});

test('pencere: arama sürerken ya da okuma başarısızken Kaydet, var olan kaydı boş alanlarla ezmez', async () => {
  for (const depo of [{ metin: KAYITLI() }, { metin: KAYITLI(), okuma: 'İnternet bağlantısı yok' }]) {
    const p = kayitPenceresi({ depo, gecikme: 8 });
    p.ac();
    const dustu = !!depo.okuma;
    p.yaz('kySeri', '1234567');
    if (dustu) { await bekle(40); assert.match(p.durum(), /okunamadı: İnternet/); }
    p.yaz('kyMusteri', 'Örnek Firma GmbH');
    p.yaz('kyModel', 'KBN 1B 1250');
    await p.kaydet();
    assert.deepStrictEqual(p.yazmalar, [], 'önce kayıt gösterilir');
    assert.match(p.durum(), /Bu makinenin kaydı var: boş bıraktığınız alanlar oradan geldi/);
    await p.kaydet();
    assert.deepStrictEqual([p.depoda().model, p.depoda().yil, p.depoda().teslim], ['KBN 1B 1250', '2026', '2026-12-15'], 'yalnız yazılan değişti');
  }
});

test('pencere: gerçekten yeni makine ilk Kaydet\'te açılır; okuma hâlâ düşüyorsa yazılmaz, bağlantı kesintisinden sonra araya soru girmez', async () => {
  const p = kayitPenceresi({ depo: { metin: null }, gecikme: 8 });
  p.ac();
  p.yaz('kySeri', '1234567');
  p.yaz('kyMusteri', 'Örnek Firma GmbH');
  p.yaz('kyModel', 'KBN 1B 1200');
  await p.kaydet(); // arama sürerken basıldı
  assert.strictEqual(p.yazmalar.length, 1);
  assert.deepStrictEqual([p.pen(), p.konum.hash, p.bildirimler[0]], [null, '#makine/1234567', 'Makine kaydı açıldı.']);
  p.ac('1234567');
  await bekle(40);
  p.yaz('kyYil', '2026');
  p.depo.yazma = 'GitHub zamanında yanıt vermedi';
  await p.kaydet();
  assert.strictEqual(p.durum(), 'Kaydedilemedi: GitHub zamanında yanıt vermedi');
  await p.kaydet();
  assert.strictEqual(p.depoda().yil, '2026');
  p.ac('1234567');
  p.depo.okuma = 'İnternet bağlantısı yok';
  await bekle(40);
  p.yaz('kyMusteri', 'Örnek Firma GmbH');
  p.yaz('kyModel', 'KBN 1B 1200');
  p.depo.okuma = 'İnternet bağlantısı yok';
  await p.kaydet();
  assert.match(p.durum(), /okunamadı: İnternet/);
  assert.strictEqual(p.yazmalar.length, 2);
});

test('pencere: kaydederken tarayıcı kapatırsa (ikinci Esc) sonuç bildirilir, yeni pencere açılır ve açık kalır', async () => {
  const p = kayitPenceresi({ depo: { metin: KAYITLI() }, gecikme: 10 });
  p.ac('1234567');
  await bekle(40);
  p.yaz('kyYil', '2025');
  p.depo.yazma = 'GitHub zamanında yanıt vermedi';
  const f = p.pen().cocuklar[0];
  f.dispatchEvent({ type: 'submit', preventDefault() {} });
  p.pen().close(); // tarayıcının kapatması: cancel engellenemez
  p.ac();
  assert.ok(p.pen(), 'yeni pencere açılır');
  await bekle(80);
  assert.ok(p.pen(), 'eski pencerenin işi yenisini kapatmaz');
  assert.deepStrictEqual(p.bildirimler, ['Makine kaydı kaydedilemedi: GitHub zamanında yanıt vermedi']);
});

test('pencere: belgesi olan makinenin adı değişince PDF ve Drive adının değişeceği söylenir', async () => {
  const [m] = C.topla([{ uygulama: 'bomx', yol: 'BOM/projeler/1234567-ORNEKF-KBN 1B 1200/proje.json', uzak: true }]);
  const p = kayitPenceresi({ depo: { metin: null }, makineler: [m] });
  p.ac('1234567');
  await bekle(10);
  p.yaz('kyMusteri', 'Örnek Firma GmbH');
  assert.strictEqual(p.ad(), 'Klasör ve PDF adı: 1234567-ORNEKF-KBN 1B 1200');
  p.yaz('kyModel', 'KBN 1B OTO 1200');
  assert.match(p.ad(), /"1234567-ORNEKF-KBN 1B 1200" yerine "1234567-ORNEKF-KBN 1B OTO 1200" olur/);
  p.yaz('kyModel', 'KBN 1B 1200');
  assert.strictEqual(p.ad(), 'Klasör ve PDF adı: 1234567-ORNEKF-KBN 1B 1200');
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
