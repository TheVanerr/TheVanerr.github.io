/* DOCX Toplu PDF kancası (window.DocxPdf, sürüm 1).
   DOCX makine sayfası bu sayfayı gizli çerçevede index.html?docx-pdf=1 ile açar, hazir'ı bekler ve uret(belge) ile her
   belgenin PDF baytlarını alır. Risk analizi (tur 'risk': projects/<ad> ya da models/…/raporlar/<ad>) ve LVD test raporu
   (tur 'lvd': lvd/<ad>) aynı sayfadan üretilir. PDF belgenin bütün dillerini (ön bilgideki diller: sırasıyla) tek dosyada
   taşır; PDF penceresinin varsayılanıyla aynı. İndirme, kaydetme, depoya yazma yapılmaz; arayüz durumu değişmez. */

(function (root) {
  'use strict';

  const domHazir = () => (document.readyState === 'loading' ? new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true })) : Promise.resolve());
  const hazir = (async () => {
    await domHazir();
    if (!root.RaApp || !root.RaApp.ready) throw new Error('R&AX başlatılamadı');
    await root.RaApp.ready;
    if (!root.RaLvdApp) throw new Error('R&AX: LVD modülü yüklenemedi');
  })();
  hazir.catch(() => { /* hata uret'te ve hazir'ı bekleyende görünür */ });

  const klasor = (yol) => String(yol || '').split('/').slice(0, -1).join('/');

  /** Belge kaydından (kabuk/makine-cekirdek.js > topla) uygulamanın açacağı yol: KURALLAR'daki ac adresiyle aynı */
  function yolBul(belge) {
    const ad = String(belge.ad || '').trim();
    const anahtar = String(belge.anahtar || '').trim();
    const yollar = (belge.dosyalar || []).map((d) => String((d && d.yol) || ''));
    if (belge.tur === 'lvd') {
      if (ad) return `lvd/${ad}`;
      const y = yollar.find((x) => /^lvd\/[^/]+\/lvd\.md$/.test(x));
      if (y) return klasor(y);
    } else if (belge.tur === 'risk') {
      // Model şablonundan üretilen makine raporu: anahtar models/<aile>/[<model>/]raporlar/<rapor>
      if (/^models\/.+\/raporlar\/[^/]+$/.test(anahtar)) return anahtar;
      if (ad) return `projects/${ad}`;
      const y = yollar.find((x) => /^(projects\/[^/]+|models\/.+\/raporlar\/[^/]+)\/[^/]+\.md$/i.test(x));
      if (y) return klasor(y);
    }
    return '';
  }

  let sira = Promise.resolve();
  async function uret1(belge) {
    if (!belge || typeof belge !== 'object') throw new Error('R&AX: belge bilgisi yok');
    if (belge.uygulama && belge.uygulama !== 'rax') throw new Error(`R&AX bu belgeyi üretemez (uygulama: ${belge.uygulama})`);
    if (belge.tur !== 'risk' && belge.tur !== 'lvd') throw new Error(`R&AX bu belge türünü üretemez: ${belge.tur || '(boş)'}`);
    await hazir;
    const yol = yolBul(belge);
    if (!yol) throw new Error(`R&AX: belgenin klasörü bulunamadı (${belge.ad || belge.anahtar || 'ad yok'})`);
    const r = belge.tur === 'lvd' ? await root.RaLvdApp.pdfFor(yol) : await root.RaApp.pdfFor(yol);
    const bayt = r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes);
    return { bayt, sayfa: r.pages, ad: r.name, uyari: r.warnings || [] };
  }

  root.DocxPdf = {
    surum: 1,
    hazir,
    /** belge: { uygulama, tur, ad, anahtar, seri, dosyalar: [{ yol }] } → { bayt, sayfa, ad, uyari } (çağrılar sıraya girer) */
    uret(belge) {
      const is = sira.then(() => uret1(belge));
      sira = is.catch(() => null);
      return is;
    }
  };
})(typeof self !== 'undefined' ? self : this);
