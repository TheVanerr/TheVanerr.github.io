/* Belge bekleme perdesi: makine sayfasından açılan belge ekrana gelene kadar uygulamanın listesi görünmez.
   Perde parçası (sayfadaki "belge-bekle" betiği) belge açan bütün sayfalarda aynıdır ve makine-cekirdek.js'in bütün doğrudan
   bağlantılarını tanır; program perdeyi sahiplenir ve kaldırır. Çalıştır: node araclar/belge-bekle-test.js */
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../kabuk/makine-cekirdek.js');

const KOK = path.resolve(__dirname, '..');
const oku = (yol) => fs.readFileSync(path.join(KOK, yol), 'utf8').replace(/\r\n/g, '\n');

const SAYFALAR = {
  'apps/bomx/index.html': ['apps/bomx/codes/app.js'],
  'apps/warrantyx/index.html': ['apps/warrantyx/codes/app.js'],
  'apps/layoutx/index.html': ['apps/layoutx/app/app.js'],
  'apps/rax/app/index.html': ['apps/rax/app/js/app.js', 'apps/rax/app/js/lvd-app.js'],
  'apps/electricx/index.html': ['apps/electricx/index.html'],
  'apps/electricx/KUTU/index.html': ['apps/electricx/KUTU/kutu.js'],
  'apps/electricx/ETIKET/index.html': ['apps/electricx/ETIKET/index.html'],
  'apps/electricx/SEMA/index.html': ['apps/electricx/SEMA/uygulama/arayuz/projeler.js'],
  'apps/ppx/index.html': [],
  'apps/ppx/P-IDX/P&ID/codes/cizim.html': ['apps/ppx/P-IDX/P&ID/codes/engine/app.js'],
  'apps/ppx/PNOMATIKX/PNOMATIK/codes/cizim.html': ['apps/ppx/PNOMATIKX/PNOMATIK/codes/engine/app.js']
};
const parca = (html) => { const m = html.match(/<script>\n\/\* belge-bekle:[\s\S]*?<\/script>/); return m ? m[0] : ''; };

const ornek = parca(oku('apps/bomx/index.html'));
assert.ok(ornek, 'BOMX sayfasında perde yok');
for (const [sayfa, programlar] of Object.entries(SAYFALAR)) {
  const html = oku(sayfa);
  assert.strictEqual(parca(html), ornek, `${sayfa}: perde parçası öbür sayfalarla aynı değil`);
  assert.ok(html.indexOf(ornek) < html.indexOf('</head>'), `${sayfa}: perde head içinde olmalı (ilk çizimden önce)`);
  if (programlar.length) {
    assert.ok(programlar.some((p) => /BelgeBekle(\.kapat\(\)|\[acik)/.test(oku(p).replace(ornek, ''))), `${sayfa}: program perdeyi kaldırmıyor`);
  }
}

// Parçayı sahte sayfada çalıştırır; perde açıldı mı?
function perdeVar(adres) {
  const u = new URL(adres, 'https://ornek.test/x/index.html');
  const ozellik = new Map();
  const document = {
    documentElement: { setAttribute: (k, v) => ozellik.set(k, v), removeAttribute: (k) => ozellik.delete(k) },
    createElement: () => ({}), head: { appendChild() {} }
  };
  const window = { addEventListener() {} };
  const kod = ornek.replace(/^<script>/, '').replace(/<\/script>$/, '');
  new Function('window', 'document', 'location', 'setTimeout', 'clearTimeout', kod)(window, document, u, () => 0, () => {});
  assert.strictEqual(typeof window.BelgeBekle.kapat, 'function');
  const acik = ozellik.has('data-belge-bekle');
  window.BelgeBekle.kapat();
  assert.ok(!ozellik.has('data-belge-bekle'), 'kapat perdeyi kaldırır');
  return acik;
}

// Makine sayfasının bütün doğrudan bağlantıları
let sayi = 0;
for (const k of C.KURALLAR) {
  const ac = k.ac('1234567-ORNEK-KBN 2B 1650', 'projects/1234567-ORNEK-KBN 2B 1650');
  if (!ac || ac.dx) continue; // DocumentX kılavuzu kendisi açar (son kılavuz kaydı)
  assert.ok(perdeVar((ac.arama || '') + (ac.hash || '')), `${k.tur}: bağlantı perdeyi açmıyor (${JSON.stringify(ac)})`);
  sayi += 1;
}
assert.ok(sayi >= 12, `denenen bağlantı az: ${sayi}`);
// Gömülü ELECTRICX programları
for (const h of ['#p/1234567-ORNEK', '#p%2F1234567-ORNEK']) assert.ok(perdeVar(h), h);
// Liste, ayarlar ve Toplu PDF perdesiz
for (const a of ['', '#', '#/', '#/ce', '#/ce-yeni', '#kutu', '#sema', '?new=1', '?proje=', '?docx-pdf=1', '?docx-pdf=1&proje=x']) {
  assert.ok(!perdeVar(a), `perde açılmamalı: "${a}"`);
}
console.log(`belge-bekle: ${Object.keys(SAYFALAR).length} sayfa, ${sayi} bağlantı türü tamam`);
