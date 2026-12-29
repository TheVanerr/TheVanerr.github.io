/* DOCX kabuğunun gezinme çekirdeği (kabuk/gezinti.js: adres → yer → üst çubuktaki iz) ve simge ailesi (kabuk/simgeler.js)
   testi. Tarayıcısız. Çalıştırma: node araclar/gezinti-test.js */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const KOK = path.join(__dirname, '..');
const G = require(path.join(KOK, 'kabuk', 'gezinti.js'));
const S = require(path.join(KOK, 'kabuk', 'simgeler.js'));

const kabukJs = fs.readFileSync(path.join(KOK, 'kabuk', 'kabuk.js'), 'utf8');
const UYGULAMALAR = vm.runInNewContext(/const UYGULAMALAR = (\[[\s\S]*?\n {2}\]);/.exec(kabukJs)[1]);
const BUL = new Map(UYGULAMALAR.map((u) => [u.id, u]));
const var_ = (id) => BUL.has(id);

/* ─── Adres → yer ── */

test('adres çözümü: ana ekran, makine listesi, makine, uygulama', () => {
  assert.deepStrictEqual(G.cozumle('', var_), { tur: 'ana', seri: '', id: 'ana' });
  assert.deepStrictEqual(G.cozumle('#ana', var_), { tur: 'ana', seri: '', id: 'ana' });
  assert.deepStrictEqual(G.cozumle('#makine', var_), { tur: 'makine', seri: '', id: 'makine' });
  assert.deepStrictEqual(G.cozumle('#makine/1234567', var_), { tur: 'makine', seri: '1234567', id: 'makine' });
  assert.deepStrictEqual(G.cozumle('#rax', var_), { tur: 'uygulama', seri: '', id: 'rax' });
  assert.deepStrictEqual(G.cozumle('#kalitex-ekip', var_), { tur: 'uygulama', seri: '', id: 'kalitex-ekip' });
});

test('adres çözümü: tanınmayan adres ana ekran, geçersiz seri makine listesi, kodlanmış adres çözülür', () => {
  assert.strictEqual(G.cozumle('#yok-boyle', var_).tur, 'ana');
  assert.strictEqual(G.cozumle('#%E0%A4%A', var_).tur, 'ana', 'bozuk kodlama');
  // Standart paketin sayfası: adres paketin adıyla
  for (const h of ['#makine/KBN%201B%201350', '#makine/KBN 1B 1350']) assert.deepStrictEqual(G.cozumle(h, var_), { tur: 'makine', seri: 'KBN 1B 1350', id: 'makine' });
  assert.strictEqual(G.adresi({ tur: 'makine', seri: 'KBN 1B 1350', sekme: 'denetim' }), '#makine/KBN%201B%201350/denetim');
  assert.deepStrictEqual(G.cozumle('#makine/12345', var_), { tur: 'makine', seri: '', id: 'makine' });
  assert.deepStrictEqual(G.cozumle('#makine/abc/def', var_), { tur: 'makine', seri: '', id: 'makine' });
  assert.deepStrictEqual(G.cozumle('#makine%2F1234567', var_), { tur: 'makine', seri: '1234567', id: 'makine' });
  for (const y of [G.cozumle('#makine/1234567', var_), G.cozumle('#makine/1234567/denetim', var_), G.cozumle('#makine', var_), G.cozumle('#bomx', var_), G.cozumle('', var_)]) {
    assert.deepStrictEqual(G.cozumle(G.adresi(y), var_), y, 'adresi() geri çözülür');
  }
});

test('adres çözümü: makine sayfasının sekmesi adreste; ilk sekme yazılmaz, tanınmayan sekme makineyi yine açar', () => {
  for (const s of G.SEKMELER.slice(1)) assert.deepStrictEqual(G.cozumle(`#makine/1234567/${s}`, var_), { tur: 'makine', seri: '1234567', id: 'makine', sekme: s });
  for (const h of [`#makine/1234567/${G.SEKMELER[0]}`, '#makine/1234567/', '#makine/1234567/yok-boyle']) {
    assert.deepStrictEqual(G.cozumle(h, var_), { tur: 'makine', seri: '1234567', id: 'makine' }, h);
  }
  assert.strictEqual(G.adresi({ tur: 'makine', seri: '1234567', sekme: G.SEKMELER[0] }), '#makine/1234567');
  assert.deepStrictEqual(kisa(G.iz(G.cozumle('#makine/1234567/denetim', var_), ortam({}, { 1234567: { model: 'MAKINE 1' } }))),
    [['Ana ekran', '', '#ana'], ['Makineler', '', '#makine'], ['1234567', 'MAKINE 1', null]], 'iz sekmeyi yazmaz');
});

/* ─── İz ── */

const ortam = (baglamlar = {}, makineler = {}) => ({
  uygulama: (id) => (BUL.has(id) ? { ad: BUL.get(id).ad } : null),
  makine: (seri) => makineler[seri] || null,
  baglam: (id) => baglamlar[id] || null
});
const kisa = (liste) => liste.map((o) => [o.ad, o.ek, o.adres]);

test('iz: ana ekran, makine listesi, makine (model okunduysa)', () => {
  assert.deepStrictEqual(kisa(G.iz(G.cozumle('', var_), ortam())), [['Ana ekran', '', null]]);
  assert.deepStrictEqual(kisa(G.iz(G.cozumle('#makine', var_), ortam())), [['Ana ekran', '', '#ana'], ['Makineler', '', null]]);
  assert.deepStrictEqual(kisa(G.iz(G.cozumle('#makine/1234567', var_), ortam())),
    [['Ana ekran', '', '#ana'], ['Makineler', '', '#makine'], ['1234567', '', null]], 'model henüz okunmadı');
  assert.deepStrictEqual(kisa(G.iz(G.cozumle('#makine/1234567', var_), ortam({}, { 1234567: { model: 'MAKINE 1' } }))),
    [['Ana ekran', '', '#ana'], ['Makineler', '', '#makine'], ['1234567', 'MAKINE 1', null]]);
});

test('iz: çubuktan açılan uygulama ana ekranın altında', () => {
  assert.deepStrictEqual(kisa(G.iz(G.cozumle('#bomx', var_), ortam())), [['Ana ekran', '', '#ana'], ['BOMX', '', null]]);
});

test('iz: makine sayfasından açılan belge makineden geçer (Makineler › seri · model › belge türü, uygulama)', () => {
  const o = ortam({ rax: { seri: '1234567', model: 'MAKINE 1', tur: 'Risk analizi' } });
  const iz = G.iz(G.cozumle('#rax', var_), o);
  assert.deepStrictEqual(kisa(iz), [
    ['Ana ekran', '', '#ana'], ['Makineler', '', '#makine'], ['1234567', 'MAKINE 1', '#makine/1234567'], ['Risk analizi', 'R&AX', null]
  ]);
  assert.strictEqual(iz[3].simge, 'rax', 'belgenin öğesinde uygulamanın simgesi');
  assert.strictEqual(G.ust(iz), '#makine/1234567', 'geri gidecek yer yoksa üst sayfa: makine');
  // Makine sayfası okununca modeli oradan (bağlamdaki eski ad yerine)
  const o2 = ortam({ rax: { seri: '1234567', model: 'ESKI', tur: 'Risk analizi' } }, { 1234567: { model: 'MAKINE 1' } });
  assert.strictEqual(G.iz(G.cozumle('#rax', var_), o2)[2].ek, 'MAKINE 1');
  // Bağlam yalnız kendi uygulamasınındır
  assert.deepStrictEqual(kisa(G.iz(G.cozumle('#bomx', var_), o)), [['Ana ekran', '', '#ana'], ['BOMX', '', null]]);
  // Bozuk bağlam (seri yok) yok sayılır
  assert.strictEqual(G.iz(G.cozumle('#rax', var_), ortam({ rax: { seri: '', tur: 'Risk analizi' } })).length, 2);
});

test('üst sayfa ve yer adları (geri / ileri ipucu)', () => {
  assert.strictEqual(G.ust(G.iz(G.cozumle('', var_), ortam())), null);
  assert.strictEqual(G.ust(G.iz(G.cozumle('#makine', var_), ortam())), '#ana');
  assert.strictEqual(G.ust(G.iz(G.cozumle('#bomx', var_), ortam())), '#ana');
  assert.strictEqual(G.yerAdi(G.cozumle('', var_), ortam()), 'Ana ekran');
  assert.strictEqual(G.yerAdi(G.cozumle('#makine', var_), ortam()), 'Makineler');
  assert.strictEqual(G.yerAdi(G.cozumle('#makine/1234567', var_), ortam({}, { 1234567: { model: 'MAKINE 1' } })), '1234567 · MAKINE 1');
  assert.strictEqual(G.yerAdi(G.cozumle('#rax', var_), ortam({ rax: { seri: '1234567', tur: 'Risk analizi' } })), 'Risk analizi (R&AX)');
  assert.strictEqual(G.yerAdi(G.cozumle('#ppx', var_), ortam()), 'P&PX');
});

/* ─── Simge ailesi ── */

/** Basit XML denetimi: etiketler dengeli, öznitelikler tırnaklı */
function xmlDengeli(s) {
  const yigin = [];
  for (const m of s.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) { if (yigin.pop() !== m[2]) return false; } else if (!m[4]) yigin.push(m[2]);
  }
  const etiketsiz = s.replace(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"]*")*)\s*(\/?)>/g, '');
  return !yigin.length && !/[<>]/.test(etiketsiz);
}

test('simge ailesi: çubuktaki her öğenin (Makineler + uygulamalar) ve izin ana ekranının çizimi var', () => {
  for (const id of ['makine', 'ev', ...UYGULAMALAR.map((u) => u.id)]) {
    assert.ok(S.CIZIMLER[id], `kabuk/simgeler.js: ${id} için çizim yok`);
  }
  assert.ok(!/simge:/.test(/const UYGULAMALAR = (\[[\s\S]*?\n {2}\]);/.exec(kabukJs)[1]),
    'UYGULAMALAR\'da uygulamanın kendi simgesi kalmamalı: kabuk tek simge ailesini kullanır');
});

test('simge ailesi: aynı kural (24×24 ızgara içinde, tek renk gövde + kırmızı vurgu, renk yazılmaz)', () => {
  for (const [id, c] of Object.entries(S.CIZIMLER)) {
    assert.ok(xmlDengeli(`<g>${c}</g>`), `${id}: SVG etiketleri dengeli değil`);
    assert.ok(/class="vd?"/.test(c), `${id}: kırmızı vurgu (class="v" ya da "vd") yok`);
    assert.ok(!/(fill|stroke)="#|stroke-width|style=/.test(c), `${id}: renk ve çizgi kalınlığı ortak kuraldan gelir, çizimde yazılmaz`);
    for (const [, sayi] of c.matchAll(/\b(?:x|y|cx|cy|width|height)="([-0-9.]+)"/g)) {
      const n = Number(sayi);
      assert.ok(n >= 0 && n <= 24, `${id}: ${sayi} 24×24 ızgaranın dışında`);
    }
    const metin = S.metin(id);
    assert.ok(metin.startsWith('<svg class="sg" viewBox="0 0 24 24"') && xmlDengeli(metin), `${id}: satır içi SVG`);
  }
  assert.strictEqual(S.metin('yok-boyle'), '');
});

test('simge ailesi: <img> adresi aynı çizimden, karolu ve renkleri yazılı', () => {
  for (const id of Object.keys(S.CIZIMLER)) {
    const a = S.adres(id);
    assert.ok(a.startsWith('data:image/svg+xml,'), id);
    const svg = decodeURIComponent(a.slice('data:image/svg+xml,'.length));
    assert.ok(xmlDengeli(svg), `${id}: img SVG'si dengeli değil`);
    assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'), `${id}: xmlns yok (img'de görünmez)`);
    assert.ok(!svg.includes('class='), `${id}: img'de CSS yok, vurgu rengi yazılmalı`);
    assert.ok(!svg.includes('currentColor'), `${id}: img'de currentColor çalışmaz`);
    assert.strictEqual(S.adres(id), a, 'aynı adres (önbellek)');
  }
  assert.strictEqual(S.adres('yok-boyle'), '');
});

/* ─── Sayfa ── */

test('index.html: üst çubuk öğeleri ve betik sırası (simgeler ve gezinti kabuktan ve makine sayfasından önce)', () => {
  const html = fs.readFileSync(path.join(KOK, 'index.html'), 'utf8');
  for (const id of ['ust', 'geri', 'ileri', 'iz', 'izListe', 'yenile', 'ayri', 'kur', 'ray', 'sahne']) {
    assert.ok(new RegExp(`id="${id}"`).test(html), `index.html: #${id} yok`);
  }
  const sira = (dosya) => html.indexOf(`src="kabuk/${dosya}"`);
  for (const d of ['simgeler.js', 'gezinti.js', 'makine.js', 'kabuk.js']) assert.ok(sira(d) > 0, `index.html: kabuk/${d} yüklenmiyor`);
  assert.ok(sira('simgeler.js') < sira('makine.js') && sira('gezinti.js') < sira('kabuk.js') && sira('simgeler.js') < sira('kabuk.js'));
  // Kabuğun çevrimdışı listesinde (sw.js; yayında site üreticisi yazar) yeni dosyalar da var
  const sw = fs.readFileSync(path.join(KOK, 'sw.js'), 'utf8');
  for (const d of ['kabuk/simgeler.js', 'kabuk/gezinti.js']) assert.ok(sw.includes(`'${d}'`), `sw.js: ${d}`);
});
