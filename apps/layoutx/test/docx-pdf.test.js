/* DOCX Toplu PDF kancası (app/docx-pdf.js): yalnız ?docx-pdf=1'de kurulur, belge kaydından proje klasörü, CSS gradyanı → SVG,
   başka uygulamanın / türün belgesini ve olmayan projeyi anlaşılır hatayla reddeder.
   Çalıştırma (apps/layoutx'te): node --test test/docx-pdf.test.js
   Sayfa dizgisi ve PDF çizimi gerçek tarayıcı ister: belge/pdf/README.md > Deneme. Örnek adlar geneldir. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'docx-pdf.js'), 'utf8');

/** docx-pdf.js'i sahte sayfada çalıştırır; LayoutWeb verilirse web kipi (proje deposu sahte) */
function yukle(arama, layoutWeb) {
  const ctx = {
    URLSearchParams, URL, Blob, Promise, setTimeout, clearTimeout, encodeURIComponent, decodeURIComponent, Math, JSON,
    location: { search: arama, href: 'https://ornek.test/docx/apps/layoutx/index.html' + arama },
    document: { readyState: 'complete', addEventListener() {} }
  };
  ctx.window = ctx;
  ctx.self = ctx;
  if (layoutWeb) ctx.LayoutWeb = layoutWeb;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return ctx;
}

function sahteWeb(projeler, durum) {
  return {
    active: true,
    Sync: { sync: async () => Object.assign({ connected: true, error: '' }, durum) },
    handle: async (method, url) => {
      const u = new URL(url, 'https://ornek.test/');
      if (u.pathname.endsWith('/api/settings')) return { kapakTasarimi: 'bant' };
      const ad = u.searchParams.get('name');
      if (!projeler[ad]) throw new Error('proje yok');
      return projeler[ad];
    },
    images: async () => ({})
  };
}

test('kanca yalnız ?docx-pdf=1 ile kurulur; arayüz o kipte açılmaz (LX_DOCX_PDF)', () => {
  const normal = yukle('?p=1234567-ORNEKF-MAKINE%201');
  assert.equal(normal.DocxPdf, undefined);
  assert.equal(normal.LX_DOCX_PDF, false);
  const k = yukle('?docx-pdf=1', sahteWeb({}));
  assert.equal(k.LX_DOCX_PDF, true);
  assert.equal(k.DocxPdf.surum, 1);
  assert.equal(typeof k.DocxPdf.uret, 'function');
});

test('web sürümü değilse (masaüstü sunucusu) hazir anlaşılır hatayla düşer', async () => {
  const k = yukle('?docx-pdf=1');
  await assert.rejects(k.DocxPdf.hazir, /yalnız web sürümünde/);
  await assert.rejects(k.DocxPdf.uret({ uygulama: 'layoutx', tur: 'layout', ad: 'x' }), /yalnız web sürümünde/);
});

test('belge kaydından proje klasörü: önce dosya yolu, sonra ad / anahtar', () => {
  const { projeAdi } = yukle('?docx-pdf=1', sahteWeb({})).LxDocxPdfIc;
  assert.equal(projeAdi({ ad: 'yanlis', dosyalar: [{ yol: 'projects/1234567-ORNEKF-MAKINE 1/1234567-ornekf-makine-1-layout-veri.json' }] }),
    '1234567-ORNEKF-MAKINE 1');
  assert.equal(projeAdi({ ad: '1234567-ORNEKF-MAKINE 1', dosyalar: [{ yol: 'projects/x/views/top.png' }] }), '1234567-ORNEKF-MAKINE 1');
  assert.equal(projeAdi({ anahtar: 'projects/1234567-ORNEKF-MAKINE 1/' }), '1234567-ORNEKF-MAKINE 1');
  assert.equal(projeAdi({}), '');
});

test('başka uygulamanın ya da türün belgesi, olmayan proje, görünümsüz proje reddedilir', async () => {
  const k = yukle('?docx-pdf=1', sahteWeb({ 'gorunumsuz': { data: { makine: {} }, views_meta: null } }));
  await assert.rejects(k.DocxPdf.uret({ uygulama: 'bomx', tur: 'bom', ad: 'x' }), /LayoutX bu belgeyi üretmez \(bomx\)/);
  await assert.rejects(k.DocxPdf.uret({ uygulama: 'layoutx', tur: 'pid', ad: 'x' }), /yalnız yerleşim planı/);
  await assert.rejects(k.DocxPdf.uret({ uygulama: 'layoutx', tur: 'layout' }), /proje klasörü adı yok/);
  await assert.rejects(k.DocxPdf.uret({ uygulama: 'layoutx', tur: 'layout', ad: '1234567-ORNEKF-YOK' }), /"1234567-ORNEKF-YOK" projesi bulunamadı/);
  await assert.rejects(k.DocxPdf.uret({ uygulama: 'layoutx', tur: 'layout', ad: 'gorunumsuz' }), /görünümleri üretilmemiş/);
  // Önceki hata meşgul bayrağını bırakır: sıradaki istek de aynı nedenle (meşgul değil) düşer
  await assert.rejects(k.DocxPdf.uret({ uygulama: 'layoutx', tur: 'layout', ad: 'gorunumsuz' }), /görünümleri üretilmemiş/);
});

test('proje bu tarayıcıda yoksa nedeni doğru yazılır: depo okunamadı, anahtar yok ya da proje gerçekten yok', async () => {
  const iste = (durum) => yukle('?docx-pdf=1', sahteWeb({}, durum)).DocxPdf.uret({ uygulama: 'layoutx', tur: 'layout', ad: '1234567-ORNEKF-YOK' });
  await assert.rejects(iste({ error: 'İnternet bağlantısı yok' }), /"1234567-ORNEKF-YOK" bu tarayıcıda yok ve LayoutX deposundan alınamadı: İnternet bağlantısı yok/);
  await assert.rejects(iste({ connected: false }), /Veri bağlantısı \(ortak anahtar\) gerekli/);
  await assert.rejects(iste({}), /projesi bulunamadı/);
});

test('CSS tekrarlı gradyan (PE yeşil-sarı) → SVG linearGradient; Chrome\'un iki yazımı ve mm birimi aynı sonucu verir', () => {
  const { gradyanSvg } = yukle('?docx-pdf=1', sahteWeb({})).LxDocxPdfIc;
  const P = 96 / 25.4;
  const yazimlar = [
    `repeating-linear-gradient(45deg, rgb(47, 154, 71) 0px, rgb(47, 154, 71) ${1.3 * P}px, rgb(240, 196, 25) ${1.3 * P}px, rgb(240, 196, 25) ${2.6 * P}px)`,
    `repeating-linear-gradient(45deg, rgb(47, 154, 71) 0px ${1.3 * P}px, rgb(240, 196, 25) ${1.3 * P}px ${2.6 * P}px)`,
    'repeating-linear-gradient(45deg, rgb(47, 154, 71) 0 1.3mm, rgb(240, 196, 25) 1.3mm 2.6mm)'
  ];
  const sonuc = yazimlar.map((y) => gradyanSvg(y, 26, 9, 4));
  for (const s of sonuc) {
    assert.ok(s, 'çevrildi');
    assert.match(s, /spreadMethod="repeat"/);
    assert.match(s, /rx="4"/);
    const v = /x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/.exec(s).slice(1).map(Number);
    // Bir dönem (2,6 mm) CSS 45° doğrultusunda (sağ üste: x artar, y azalır)
    assert.ok(Math.abs(Math.hypot(v[2] - v[0], v[3] - v[1]) - 2.6 * P) < 1e-6);
    assert.ok(v[2] > v[0] && Math.abs((v[2] - v[0]) + (v[3] - v[1])) < 1e-6);
    const ofs = [...s.matchAll(/offset="([^"]+)" stop-color="([^"]+)"/g)].map((m) => [Number(m[1]), m[2]]);
    assert.deepEqual(ofs.map((o) => Math.round(o[0] * 1000) / 1000), [0, 0.5, 0.5, 1]);
    assert.equal(ofs[0][1], 'rgb(47, 154, 71)');
    assert.equal(ofs[3][1], 'rgb(240, 196, 25)');
  }
  assert.equal(sonuc[0], sonuc[1]);
  assert.equal(gradyanSvg('linear-gradient(to right, red, blue)', 10, 10, 0).includes('spreadMethod'), false, 'tekrarsız gradyan');
  assert.equal(gradyanSvg('radial-gradient(red, blue)', 10, 10, 0), null, 'anlaşılmayan gradyan: null (uyarı olur)');
});
