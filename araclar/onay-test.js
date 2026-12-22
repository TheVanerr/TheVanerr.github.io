/* DOCX belge onayının (Onayla → Drive) çekirdek testi: kabuk/onay-cekirdek.js. Çalıştırma: node araclar/onay-test.js
   Drive'daki yol ve ad, LayoutX çıktı PDF'i seçimi, onay kaydının birleştirilmesi, "onaydan sonra değişti" kararı, Drive
   bağlantısı ayarı, köprü yanıtı. Örnek adlar geneldir (depo herkese açık). */
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const C = require(path.join(__dirname, '..', 'kabuk', 'makine-cekirdek.js'));
const O = require(path.join(__dirname, '..', 'kabuk', 'onay-cekirdek.js'));

let gecen = 0;
const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

const SHA = (c) => c.repeat(40);
const kayit = (uygulama, yol, sha) => ({ uygulama, yol, uzak: true, sha: sha || null });
function makine() {
  const ms = C.topla([
    kayit('bomx', 'BOM/projeler/1234567-ORNEKF-MAKINE 1/proje.json', SHA('a')),
    kayit('rax', 'projects/1234567-ORNEKF-MAKINE 1/00-proje.md', SHA('b')),
    kayit('rax', 'projects/1234567-ORNEKF-MAKINE 1-EK/00-proje.md', SHA('c')),
    kayit('layoutx', 'projects/1234567-ORNEKF-MAKINE 1/1234567-ornekf-makine-1-layout-veri.json', SHA('d')),
    kayit('ppx', 'ML/kayitlar/1234567.json', SHA('e'))
  ]);
  assert.strictEqual(ms.length, 1);
  return ms[0];
}
const belge = (m, tur, n = 0) => m.belgeler.filter((b) => b.tur === tur)[n];

test('Drive yolu: Machine Documents/<FİRMA>/<seri>-<FİRMA>-<MODEL>/<Toplu PDF adı>', () => {
  const m = makine();
  const p = O.plan(m, belge(m, 'bom'));
  assert.deepStrictEqual(p.klasorler, ['ORNEKF', '1234567-ORNEKF-MAKINE 1']);
  assert.strictEqual(p.dosya, '1234567-ORNEKF-MAKINE 1 BILL OF MATERIALS.pdf');
  assert.strictEqual(p.uret.sayfa, C.TUR.get('bom').pdfSayfa);
  assert.strictEqual(p.toplu.dosya, p.dosya, 'Toplu PDF ile aynı ad');
  assert.strictEqual(O.KOK_KLASOR, 'Machine Documents');
  // Aynı türden ikinci belge Toplu PDF'teki gibi " (2)"
  const r1 = O.plan(m, belge(m, 'risk', 0));
  const r2 = O.plan(m, belge(m, 'risk', 1));
  assert.strictEqual(r1.dosya, '1234567-ORNEKF-MAKINE 1 RISK ASSESSMENT REPORT.pdf');
  assert.strictEqual(r2.dosya, '1234567-ORNEKF-MAKINE 1 RISK ASSESSMENT REPORT (2).pdf');
  // Bütün planların adları Drive'da geçerli
  for (const b of m.belgeler) {
    const x = O.plan(m, b);
    if (!x.yok) assert.ok([...x.klasorler, x.dosya].every(O.adGecerli), b.id);
  }
});

test('Drive yolu: PDF\'i olmayan tür, firmasız ya da modelsiz makine onaylanamaz', () => {
  const m = makine();
  assert.ok(O.plan(m, belge(m, 'kodlar')).yok, 'makine kodlarının PDF\'i yok');
  const firmasiz = Object.assign({}, m, { firma: '' });
  assert.match(O.plan(firmasiz, belge(m, 'bom')).yok, /firma kodu/);
  const modelsiz = Object.assign({}, m, { model: '' });
  assert.match(O.plan(modelsiz, belge(m, 'bom')).yok, /modeli/);
});

test('LayoutX: PDF diğer belgeler gibi LayoutX\'in kancasıyla üretilir, adı ortak biçimde', () => {
  const m = makine();
  const p = O.plan(m, belge(m, 'layout'));
  assert.ok(!p.yok);
  assert.deepStrictEqual(p.uret, { sayfa: 'apps/layoutx/index.html' });
  assert.strictEqual(p.toplu.sayfa, 'apps/layoutx/index.html');
  assert.ok(!('depo' in p), 'depodaki çıktı PDF\'i aranmaz');
  assert.strictEqual(p.dosya, '1234567-ORNEKF-MAKINE 1 INSTALLATION LAYOUT.pdf');
});

test('Drive adı denetimi: bölü yok, boş değil, en çok 150, nokta ile başlamaz', () => {
  assert.ok(O.adGecerli('1234567-ORNEKF-MAKINE 1 USER MANUAL.pdf'));
  for (const a of ['', ' x', 'x ', 'a/b', 'a\\b', '.', '..', '.gizli', 'a\nb', 'x'.repeat(151), null]) assert.ok(!O.adGecerli(a), JSON.stringify(a));
  assert.ok(O.adGecerli('x'.repeat(150)));
});

test('onay kaydı: yolu, bozuk ya da başka makinenin kaydı boş sayılır', () => {
  assert.strictEqual(O.kayitYolu('1234567'), 'docx/onaylar/1234567.json');
  const bos = { surum: 1, seri: '1234567', belgeler: {} };
  assert.deepStrictEqual(O.kayitCoz('{bozuk', '1234567'), bos);
  assert.deepStrictEqual(O.kayitCoz(null, '1234567'), bos);
  assert.deepStrictEqual(O.kayitCoz(JSON.stringify({ seri: '7654321', belgeler: { a: { zaman: 'x' } } }), '1234567'), bos);
  const k = O.kayitCoz(JSON.stringify({ seri: '1234567', belgeler: { a: { zaman: '2026-12-09T10:00:00.000Z', kaynak: [{ yol: 'b', sha: SHA('F') }, { yol: 'a', sha: 'kisa' }] }, b: { pdf: 'zamansız' } } }), '1234567');
  assert.deepStrictEqual(Object.keys(k.belgeler), ['a'], 'zamanı olmayan onay sayılmaz');
  assert.deepStrictEqual(k.belgeler.a.kaynak, [{ yol: 'a', sha: null }, { yol: 'b', sha: SHA('f') }], 'yola göre sıralı, kimlik küçük harf, bozuk kimlik null');
});

test('onay kaydı: birleştirme öbür belgeleri korur, aynı belgeyi yeniler, kimliğe göre sıralar', () => {
  const ilk = O.kayitBirlestir(null, '1234567', 'rax|risk|x', {
    zaman: '2026-12-01T08:00:00.000Z', tur: 'risk', pdf: 'r.pdf', boyut: 10, drive: { id: 'd1', url: 'https://drive.google.com/file/d/d1/view' },
    kaynak: [{ yol: 'projects/x/00-proje.md', sha: SHA('1') }]
  });
  const ikinci = O.kayitBirlestir(JSON.parse(O.kayitMetni(ilk)), '1234567', 'bomx|bom|y', {
    zaman: '2026-12-02T08:00:00.000Z', tur: 'bom', pdf: 'b.pdf', boyut: 20, drive: { id: 'd2', url: 'u2' }, kaynak: [{ yol: 'BOM/projeler/y/proje.json', sha: SHA('2') }]
  });
  assert.deepStrictEqual(Object.keys(ikinci.belgeler), ['bomx|bom|y', 'rax|risk|x']);
  assert.deepStrictEqual(ikinci.belgeler['rax|risk|x'], ilk.belgeler['rax|risk|x'], 'öbür belge aynen kalır');
  const ucuncu = O.kayitBirlestir(O.kayitMetni(ikinci), '1234567', 'rax|risk|x', {
    zaman: '2026-12-03T08:00:00.000Z', tur: 'risk', pdf: 'r.pdf', boyut: 11, drive: { id: 'd1', url: 'https://drive.google.com/file/d/d1/view' },
    kaynak: [{ yol: 'projects/x/00-proje.md', sha: SHA('3') }]
  });
  assert.strictEqual(Object.keys(ucuncu.belgeler).length, 2);
  assert.strictEqual(ucuncu.belgeler['rax|risk|x'].zaman, '2026-12-03T08:00:00.000Z');
  assert.deepStrictEqual(ucuncu.belgeler['rax|risk|x'].kaynak, [{ yol: 'projects/x/00-proje.md', sha: SHA('3') }]);
  assert.strictEqual(ucuncu.belgeler['bomx|bom|y'].drive.id, 'd2');
  assert.ok(O.kayitMetni(ucuncu).endsWith('}\n'));
  assert.ok(!/sifre|token/i.test(O.kayitMetni(ucuncu)), 'kayıtta şifre / anahtar yok');
});

test('onaydan sonra değişti: kaynakların kimlikleri karşılaştırılır', () => {
  const giris = { zaman: '2026-12-01T08:00:00.000Z', kaynak: [{ yol: 'a.json', sha: SHA('1') }, { yol: 'b.md', sha: SHA('2') }] };
  assert.strictEqual(O.onayDurumu(null, []).durum, 'yok');
  assert.strictEqual(O.onayDurumu(giris, [{ yol: 'b.md', sha: SHA('2') }, { yol: 'a.json', sha: SHA('1').toUpperCase() }]).durum, 'onayli', 'sıra ve harf büyüklüğü önemsiz');
  const d = O.onayDurumu(giris, [{ yol: 'a.json', sha: SHA('9') }, { yol: 'b.md', sha: SHA('2') }]);
  assert.strictEqual(d.durum, 'degisti');
  assert.deepStrictEqual(d.degisen, ['a.json']);
  const e = O.onayDurumu(giris, [{ yol: 'a.json', sha: SHA('1') }, { yol: 'b.md', sha: SHA('2') }, { yol: 'c.png', sha: SHA('3') }]);
  assert.deepStrictEqual([e.durum, e.eklenen], ['degisti', ['c.png']], 'yeni kaynak dosyası');
  const s = O.onayDurumu(giris, [{ yol: 'a.json', sha: SHA('1') }]);
  assert.deepStrictEqual([s.durum, s.silinen], ['degisti', ['b.md']], 'silinen kaynak dosyası');
  assert.strictEqual(O.onayDurumu(giris, [{ yol: 'a.json', sha: null }, { yol: 'b.md', sha: SHA('2') }]).durum, 'bilinmiyor', 'şimdiki kimlik okunamadı');
  assert.strictEqual(O.onayDurumu(giris, [{ yol: 'a.json', sha: null }, { yol: 'b.md', sha: SHA('7') }]).durum, 'degisti', 'bilinen fark yine görünür');
  assert.strictEqual(O.onayDurumu(giris, []).durum, 'degisti', 'kaynaklar gitti');
});

test('kılavuzun onayı: klasördeki PDF\'e girmeyen dosyalar sayılmaz', () => {
  const K = 'projects/1234567-ORNEKF-MAKINE 1/';
  for (const y of ['01-introduction/01-intro/intro.tr.md', 'assets/kapak/foto.jpg', '1234567-ORNEKF-MAKINE 1 DATA', 'DATA', 'project.yaml', 'sozluk.yaml']) {
    assert.ok(O.kaynakGirer('kilavuz', K + y), y);
  }
  for (const y of ['MAKINE.STEP', '1234567-ORNEKF-MAKINE 1 ELECTRICAL SCHEMATIC.pdf', 'SORULAR.md', 'photos/IMG_1.jpg', 'kaynak/DATA', 'model.html']) {
    assert.ok(!O.kaynakGirer('kilavuz', K + y), y);
  }
  assert.ok(O.kaynakGirer('risk', 'projects/x/notlar.md') && O.kaynakGirer('bom', 'BOM/projeler/x/proje.json'), 'öbür türlerde süzgeç yok');
  // Eski kayıtta STEP ve PDF de var: silinmeleri, değişmeleri ya da yeni not eklenmesi onayı bozmaz
  const giris = { zaman: '2026-12-01T08:00:00.000Z', tur: 'kilavuz', kaynak: [
    { yol: `${K}01-introduction/a.md`, sha: SHA('1') }, { yol: `${K}MAKINE.STEP`, sha: SHA('2') }, { yol: `${K}BOM.pdf`, sha: SHA('3') }] };
  const d = O.onayDurumu(giris, [{ yol: `${K}01-introduction/a.md`, sha: SHA('1') }, { yol: `${K}MAKINE.STEP`, sha: SHA('9') }, { yol: `${K}SORULAR.md`, sha: SHA('4') }]);
  assert.deepStrictEqual(d, { durum: 'onayli', degisen: [], eklenen: [], silinen: [] });
  const e = O.onayDurumu(giris, [{ yol: `${K}01-introduction/a.md`, sha: SHA('1') }, { yol: `${K}assets/yeni.png`, sha: SHA('4') }]);
  assert.deepStrictEqual([e.durum, e.eklenen], ['degisti', [`${K}assets/yeni.png`]], 'kılavuzun kendi dosyası yine sayılır');
});

test('eski onayda anteti (proje.json) yazmayan P&ID: karar depodaki son kaydın zamanına kalır', () => {
  const PID = 'P&ID/projects/1234567-ORNEKF-MAKINE 1';
  const cizim = { yol: `${PID}/pid/cizim.json`, sha: SHA('1') };
  const antet = { yol: `${PID}/proje.json`, sha: SHA('2') };
  const b = { uygulama: 'ppx' };
  const giris = { zaman: '2026-12-01T08:00:00.000Z', tur: 'pid', kaynak: [cizim] };
  const onay = Date.parse(giris.zaman);
  const d = O.onayDurumu(giris, [cizim, antet]);
  assert.ok(O.yanEksik(b, d));
  assert.deepStrictEqual(O.yanKarari(giris, d, onay - 1), { durum: 'onayli', degisen: [], eklenen: [], silinen: [] });
  assert.deepStrictEqual(O.yanKarari(giris, d, onay + 1), { durum: 'degisti', degisen: [antet.yol], eklenen: [], silinen: [] });
  assert.strictEqual(O.yanKarari(giris, d, 0).durum, 'bilinmiyor', 'zaman okunamadı');
  // Başka fark varsa ya da kayıt anteti taşıyorsa zaman sorulmaz
  assert.ok(!O.yanEksik(b, O.onayDurumu(giris, [{ ...cizim, sha: SHA('9') }, antet])), 'çizim değişti');
  assert.ok(!O.yanEksik(b, O.onayDurumu({ ...giris, kaynak: [cizim, antet] }, [cizim, antet])), 'yeni kayıt, aynı');
  const yeni = O.onayDurumu({ ...giris, kaynak: [cizim, antet] }, [cizim, { ...antet, sha: SHA('3') }]);
  assert.deepStrictEqual([yeni.durum, yeni.degisen, O.yanEksik(b, yeni)], ['degisti', [antet.yol], false]);
  assert.ok(!O.yanEksik({ uygulama: 'rax' }, O.onayDurumu({ ...giris, tur: 'risk', kaynak: [] }, [{ yol: 'projects/x/yeni.md', sha: SHA('4') }])), 'yeni bölüm değişikliktir');
});

test('satır sonu farkı değişiklik değildir: CRLF kopya, LF depo, eski kayıt', () => {
  const blob = (b) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from(O.gitBlobBasligi(b.length)), Buffer.from(b)])).digest('hex');
  const lf = Buffer.from('# Başlık\nsatır\tiki\n');
  const crlf = Buffer.from('# Başlık\r\nsatır\tiki\r\n');
  assert.deepStrictEqual(Buffer.from(O.lfHali(crlf)), lf);
  assert.strictEqual(O.lfHali(lf), null, 'CRLF yoksa dönüşüm yok');
  assert.strictEqual(O.lfHali(Buffer.from([0x89, 0x50, 13, 10, 0, 1])), null, 'ikili dosya (NUL)');
  assert.strictEqual(O.lfHali(Buffer.from('a\rb\r\n')), null, 'tek başına CR: git de dönüştürmez');
  assert.strictEqual(O.lfHali(Buffer.concat([Buffer.alloc(40, 1), Buffer.from('a\r\n')])), null, 'basılamayan karakter çok');
  assert.strictEqual(O.lfHali(Buffer.alloc(0)), null);
  assert.deepStrictEqual(Buffer.from(O.crlfHali(lf)), crlf, 'tersi: Windows\'taki kopya');
  for (const x of [crlf, Buffer.from('tek satır'), Buffer.from([0, 10]), Buffer.alloc(0)]) assert.strictEqual(O.crlfHali(x), null, 'dönüşecek satır sonu yok ya da ikili');
  const simdi = [{ yol: 'a.md', sha: blob(lf), ham: blob(crlf) }];
  const giris = (sha) => ({ zaman: '2026-12-01T08:00:00.000Z', kaynak: [{ yol: 'a.md', sha }] });
  assert.strictEqual(O.onayDurumu(giris(blob(lf)), simdi).durum, 'onayli', 'yeni kayıt (depodaki kimlik)');
  assert.strictEqual(O.onayDurumu(giris(blob(crlf)), simdi).durum, 'onayli', 'eski kayıt (bilgisayardaki baytların kimliği)');
  assert.strictEqual(O.onayDurumu(giris(blob(lf)), [{ yol: 'a.md', sha: blob(lf) }]).durum, 'onayli', 'depodaki dosyayla karşılaştırma');
  assert.strictEqual(O.onayDurumu(giris(blob(Buffer.from('başka\n'))), simdi).durum, 'degisti');
  // Kayda yalnız depodaki kimlik yazılır
  const k = O.kayitBirlestir(null, '1234567', 'documentx|kilavuz|x', { zaman: 'z', tur: 'kilavuz', kaynak: simdi });
  assert.deepStrictEqual(k.belgeler['documentx|kilavuz|x'].kaynak, [{ yol: 'a.md', sha: blob(lf) }]);
});

test('git dosya kimliği: başlık + içerik = git hash-object', () => {
  const icerik = Buffer.from('hello\n');
  const sha = crypto.createHash('sha1').update(Buffer.concat([Buffer.from(O.gitBlobBasligi(icerik.length)), icerik])).digest('hex');
  assert.strictEqual(sha, 'ce013625030ba8dba906f756967f9e9ca394464a');
});

test('Drive bağlantısı ayarı: köprü adresi ve şifre', () => {
  const url = 'https://script.google.com/macros/s/AKfycbx_ornek-KIMLIK_0123456789/exec';
  const sifre = 'a'.repeat(64);
  assert.strictEqual(O.urlNormal(url), url);
  assert.strictEqual(O.urlNormal(` ${url}?x=1 `), url, 'sorgu ve boşluk atılır');
  assert.strictEqual(O.urlNormal(url.replace('/exec', '/dev')), url, 'test adresi /exec\'e döner');
  assert.strictEqual(O.urlNormal('https://script.google.com/a/ornek.com/macros/s/AKfycbx_ornek0123456789/exec'), 'https://script.google.com/a/ornek.com/macros/s/AKfycbx_ornek0123456789/exec', 'Workspace adresi');
  for (const k of ['http://script.google.com/macros/s/AKfycbx_ornek0123456789/exec', 'https://script.google.com.ornek.com/macros/s/AKfycbx_ornek0123456789/exec',
    'https://ornek.com/macros/s/AKfycbx_ornek0123456789/exec', 'https://script.google.com/macros/s/kisa/exec', '', null]) {
    assert.strictEqual(O.urlNormal(k), '', String(k));
  }
  assert.strictEqual(O.sifreNormal(` ${sifre} `), sifre);
  assert.strictEqual(O.sifreNormal('kisa'), '');
  assert.strictEqual(O.sifreNormal('a b'.repeat(10)), '', 'boşluklu şifre olmaz');
  assert.deepStrictEqual(O.ayarCoz(JSON.stringify({ url, sifre, kayit: 5 })), { url, sifre, kayit: 5, tamam: true });
  assert.deepStrictEqual(O.ayarCoz(JSON.stringify({ url })), { url, sifre: '', kayit: 0, tamam: false });
  assert.deepStrictEqual(O.ayarCoz('{bozuk'), { url: '', sifre: '', kayit: 0, tamam: false });
  assert.deepStrictEqual(O.ayarCoz(null), { url: '', sifre: '', kayit: 0, tamam: false });
  assert.strictEqual(O.AYAR_ANAHTARI, 'docx_drive');
});

test('köprü yanıtı: JSON, hata ve oturum açma sayfası', () => {
  assert.deepStrictEqual(O.yanitCoz('{"ok":true,"id":"x","url":"u","boyut":3}'), { ok: true, id: 'x', url: 'u', boyut: 3 });
  assert.deepStrictEqual(O.yanitCoz('{"ok":false,"hata":"Yetkisiz istek"}'), { ok: false, hata: 'Yetkisiz istek' });
  assert.match(O.yanitCoz('<!DOCTYPE html><html>Sign in</html>', 200).hata, /Herkes/);
  assert.match(O.yanitCoz('', 500).hata, /HTTP 500/);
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
