/* Dar ekran (telefon, yarım pencere) betiği: üç sütunlu belge ekranı olan her sayfada aynı `dar-ekran` parçası durur
   (belge-bekle betiğinden hemen sonra; yalnız data-dar'daki üç düğme adı sayfaya göre değişir).
   Parça değişince bütün sayfalara aynı biçimde yazılır. Çalıştır: node araclar/dar-ekran-test.js */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const KOK = path.join(__dirname, '..');
const SAYFALAR = [
  { yol: 'apps/rax/app/index.html', ek: ['apps/rax/app/js/lvd-app.js'] }, // LVD ekranını lvd-app.js kurar
  { yol: 'apps/bomx/index.html' },
  { yol: 'apps/layoutx/index.html' },
  { yol: 'apps/warrantyx/index.html' },
  { yol: 'apps/ppx/P-IDX/P&ID/codes/cizim.html' },
  { yol: 'apps/ppx/PNOMATIKX/PNOMATIK/codes/cizim.html' }
];
const oku = (yol) => fs.readFileSync(path.join(KOK, yol), 'utf8').replace(/\r\n/g, '\n');
const PARCA = /<script data-dar="([^"]*)">\n(\/\* dar-ekran:[\s\S]*?)\n<\/script>/g;

let gecen = 0;
const dene = (ad, is) => { is(); gecen += 1; console.log(`  ✓ ${ad}`); };

const parcalar = SAYFALAR.map((s) => Object.assign({ metin: oku(s.yol) }, s))
  .map((s) => Object.assign(s, { bulunan: [...s.metin.matchAll(PARCA)] }));

dene('parça her sayfada bir kez, bütün sayfalarda aynı', () => {
  for (const s of parcalar) assert.equal(s.bulunan.length, 1, `${s.yol}: dar-ekran parçası ${s.bulunan.length} kez`);
  for (const s of parcalar) assert.equal(s.bulunan[0][2], parcalar[0].bulunan[0][2], `${s.yol}: parça öbürlerinden farklı`);
});

dene('her sayfada üç kısa düğme adı', () => {
  for (const s of parcalar) {
    const adlar = s.bulunan[0][1].split('|');
    assert.equal(adlar.length, 3, s.yol);
    for (const ad of adlar) assert.ok(ad.trim() && ad.length <= 14, `${s.yol}: "${ad}"`);
  }
});

dene('betik <head> içinde, belge-bekle\'den sonra', () => {
  for (const s of parcalar) {
    const yer = s.bulunan[0].index;
    assert.ok(s.metin.indexOf('/* belge-bekle:') >= 0 && s.metin.indexOf('/* belge-bekle:') < yer, s.yol);
    assert.ok(yer < s.metin.indexOf('</head>'), s.yol);
  }
});

dene('betiğin aradığı panel ve çubuk sınıfları sayfada var', () => {
  for (const s of parcalar) {
    const govde = s.metin.slice(s.metin.indexOf('</head>')) + (s.ek || []).map(oku).join('\n');
    const sinif = (re) => new RegExp(`class="(?:[^"]* )?(?:${re})(?: [^"]*)?"`).test(govde);
    assert.ok(sinif('app|lvd-view|editor'), `${s.yol}: belge ekranı`);
    assert.ok(sinif('topbar'), `${s.yol}: üst çubuk`);
    assert.ok(sinif('left-panel|side-left'), `${s.yol}: sol panel`);
    assert.ok(sinif('right-panel|side-right'), `${s.yol}: sağ panel`);
  }
});

/* Betiği küçük bir sahte sayfada çalıştırır */
function calistir(arama) {
  const olaylar = {};
  const gozlenen = [];
  const oge = (etiket) => ({
    etiket, cocuk: [], oz: {}, dinle: {},
    setAttribute(k, v) { this.oz[k] = v; },
    getAttribute(k) { return k in this.oz ? this.oz[k] : null; },
    appendChild(c) { this.cocuk.push(c); return c; },
    addEventListener(ad, is) { this.dinle[ad] = is; }
  });
  const kok = oge('html');
  const editor = Object.assign(oge('div'), { gizli: false, classList: { contains: (c) => c === 'hidden' && editor.gizli } });
  const document = {
    documentElement: kok, head: oge('head'), body: oge('body'),
    currentScript: { getAttribute: () => 'Bir|İki|Üç' },
    createElement: oge,
    querySelectorAll: () => [editor],
    addEventListener(ad, is) { olaylar[ad] = is; }
  };
  class MutationObserver { constructor(is) { gozlenen.push(is); } observe() {} }
  new Function('document', 'location', 'MutationObserver', parcalar[0].bulunan[0][2])(document, { search: arama }, MutationObserver);
  if (olaylar.DOMContentLoaded) olaylar.DOMContentLoaded();
  return { kok, document, olaylar, editor, gozlenen, yer: () => kok.getAttribute('data-dar') };
}

dene('üç düğme; basılan bölüm açılır, belge kapanınca ortaya dönülür', () => {
  const s = calistir('');
  const nav = s.document.body.cocuk[0];
  assert.deepEqual(nav.cocuk.map((d) => [d.value, d.textContent]), [['sol', 'Bir'], ['orta', 'İki'], ['sag', 'Üç']]);
  assert.equal(s.yer(), 'orta');
  nav.cocuk[2].dinle.click();
  assert.equal(s.yer(), 'sag');
  assert.deepEqual(nav.cocuk.map((d) => d.oz['aria-pressed']), ['false', 'false', 'true']);
  s.gozlenen[0]();
  assert.equal(s.yer(), 'sag', 'belge açıkken yerinde kalır');
  s.editor.gizli = true;
  s.gozlenen[0]();
  assert.equal(s.yer(), 'orta');
});

dene('soldan başlık seçilince belgeye, bölüm seçilince alanlarına geçilir', () => {
  const s = calistir('');
  const nav = s.document.body.cocuk[0];
  const tikla = (sinif) => s.olaylar.click({ target: { closest: (q) => q === sinif } });
  tikla('.toc-item');
  assert.equal(s.yer(), 'orta', 'sol panel kapalıyken bir şey yapmaz');
  nav.cocuk[0].dinle.click(); tikla('.toc-item');
  assert.equal(s.yer(), 'orta');
  nav.cocuk[0].dinle.click(); tikla('.sec-row');
  assert.equal(s.yer(), 'sag');
  nav.cocuk[0].dinle.click(); tikla('.baska');
  assert.equal(s.yer(), 'sol');
});

dene('Toplu PDF çerçevesinde (?docx-pdf=1) hiçbir şey yapmaz', () => {
  for (const arama of ['?docx-pdf=1', '?x=1&docx-pdf=1', '?docx-pdf=1&y=2']) {
    const s = calistir(arama);
    assert.equal(s.yer(), null);
    assert.equal(s.document.head.cocuk.length, 0);
    assert.equal(s.document.body.cocuk.length, 0);
  }
  assert.equal(calistir('?docx-pdf=10').yer(), 'orta');
});

console.log(`dar-ekran-test: ${gecen} deneme geçti`);
