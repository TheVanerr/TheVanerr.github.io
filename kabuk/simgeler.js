/* DOCX kabuğunun simge ailesi: çubuk, ana ekran kartları, üst çubuktaki iz ve makine sayfası hep bunları kullanır.
   Hepsi aynı kurala göre çizilir: 24×24 ızgara, 1.7 çizgi, yuvarlak uç, tek renk gövde + tek kırmızı vurgu
   (class="v": kırmızı çizgi, class="vd": kırmızı dolgu). Uygulamaların kendi simgeleri (PWA, sekme simgesi) değişmez;
   bunlar yalnız DOCX'in içinde, aynı uygulamanın parçaları olduklarını göstermek için.
   Yeni uygulama: UYGULAMALAR'a (kabuk/kabuk.js) eklenince buraya da aynı kimlikle çizimi yazılır (node araclar/gezinti-test.js
   denetler). Tarayıcıda window.DocxSimgeler, Node'da module.exports. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.DocxSimgeler = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CIZIMLER = {
    // Makineler: gövde, kapak, ayaklar, kırmızı seri numarası plakası
    makine:
      '<rect x="3" y="5" width="18" height="12.5" rx="1.8"/><path d="M3 9h18M6.5 17.5V20M17.5 17.5V20"/>' +
      '<rect x="15" y="11.5" width="3" height="3.5" rx=".6"/><rect class="vd" x="6" y="11.5" width="6.5" height="3.5" rx=".8"/>',
    // DocumentX · Kılavuz: açık kitap
    documentx:
      '<path d="M12 6.8C10.2 5.5 7.6 5 4 5v13c3.6 0 6.2.5 8 1.8 1.8-1.3 4.4-1.8 8-1.8V5c-3.6 0-6.2.5-8 1.8zM12 6.8v13"/>' +
      '<path class="v" d="M14.8 9.6c1.1-.4 2.3-.7 3.4-.8M14.8 13c1.1-.4 2.3-.7 3.4-.8"/>',
    // SoftwareX · Yazılım: pencere içinde kod
    softwarex:
      '<rect x="3" y="4.5" width="18" height="15" rx="1.8"/><path d="M3 8.5h18M8.8 11.8 6.3 14.3l2.5 2.5M15.2 11.8l2.5 2.5-2.5 2.5"/>' +
      '<path class="v" d="M13 11.4 11 17.2"/>',
    // R&AX · Risk analizi ve LVD: uyarı üçgeni
    rax:
      '<path d="M12 4 21.2 19.8H2.8z"/><path class="v" d="M12 10v4.4"/><circle class="vd" cx="12" cy="17.1" r="1.05"/>',
    // ELECTRICX · Elektrik: pano ve şimşek
    electricx:
      '<rect x="4.5" y="3" width="15" height="18" rx="1.6"/><path class="v" d="M13.2 6.3 9.6 12.2h4.6L10.6 18"/>',
    // P&PX · P&ID ve pnömatik: boru hattı, vana, ölçü cihazı
    ppx:
      '<path d="M2.5 15.5H8M16 15.5h5.5M12 15.5V9.5"/><circle cx="12" cy="6.5" r="3"/>' +
      '<path class="v" d="M8 12v7l4-3.5zM16 12v7l-4-3.5z"/>',
    // LAYOUTX · Layout: yerleşim planı, kırmızı makine izi
    layoutx:
      '<rect x="3" y="3.5" width="18" height="17" rx="1.6"/><path d="M3 11h6.5v9.5M13 3.5v4"/>' +
      '<rect class="v" x="13" y="11.5" width="5" height="5.5" rx=".8"/>',
    // BOMX · Malzeme listesi: kalemler
    bomx:
      '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><rect x="3.5" y="10.5" width="3" height="3" rx=".6"/>' +
      '<rect x="3.5" y="16" width="3" height="3" rx=".6"/><rect class="vd" x="3.5" y="5" width="3" height="3" rx=".6"/>',
    // WARRANTYX · Garanti ve CE: belge ve mühür
    warrantyx:
      '<path d="M12.5 20.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5h9.5l4 4V10"/><path d="M15.5 3.5v4h4M8 9.5h6M8 13h3.5"/>' +
      '<circle class="v" cx="17" cy="14.8" r="2.7"/><path class="v" d="M15.6 17.2 15 20.8l2-1 2 1-.6-3.6"/>',
    // KaliteX · Kalite kontrol formu: pano kıskacı ve onay
    kalitex:
      '<rect x="4.5" y="4.5" width="15" height="17" rx="1.8"/><rect x="8.5" y="2.8" width="7" height="3.4" rx="1"/>' +
      '<path class="v" d="M8.5 13.5 11 16l4.5-5"/>',
    // KaliteX Ekip: kişiler
    'kalitex-ekip':
      '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 20c.5-3.3 2.9-5.3 6-5.3s5.5 2 6 5.3"/>' +
      '<circle class="v" cx="16.8" cy="9.3" r="2.5"/><path class="v" d="M16.6 14.6c2.6 0 4.2 1.7 4.6 4.4"/>',
    // KaliteX Görev: görev listesi
    'kalitex-gorev':
      '<rect x="3.5" y="4" width="5.5" height="5.5" rx="1.2"/><rect x="3.5" y="14.5" width="5.5" height="5.5" rx="1.2"/>' +
      '<path d="M12.5 6.8h8M12.5 17.2h8"/><path class="v" d="M5.1 6.8 6.5 8.2 8.9 5.5"/>',
    // KaliteX Pano: izleme panosu
    'kalitex-pano':
      '<rect x="3" y="4" width="18" height="16" rx="1.8"/><path d="M7.5 16v-3.5M12 16V8.5"/><path class="v" d="M16.5 16v-5.5"/>',
    // Üst çubuk: ana ekran
    ev:
      '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path class="v" d="M10 20v-5.5h4V20"/>'
  };

  const OZNITELIK = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';

  /** Satır içi SVG metni (renk CSS'ten: gövde currentColor, vurgu .v / .vd) */
  function metin(id) {
    const c = CIZIMLER[id];
    return c ? `<svg class="sg" ${OZNITELIK} aria-hidden="true" focusable="false">${c}</svg>` : '';
  }

  /** Satır içi SVG öğesi (tarayıcıda) */
  function svg(id) {
    const t = document.createElement('template');
    t.innerHTML = metin(id);
    return t.content.firstElementChild || document.createElement('span');
  }

  /* <img> için: koyu karo üstünde açık gövde, kırmızı vurgu (makine sayfası, karşılaştırma ekranı img.src kullanır) */
  const RENK = { kutu: '#252a34', cizgi: '#eceff4', vurgu: '#f0323a' }; // ortak/tema.css: --panel-3, --text, --dolfin
  const adresler = new Map();
  function adres(id) {
    if (adresler.has(id)) return adresler.get(id);
    const c = CIZIMLER[id];
    if (!c) return '';
    const ic = c
      .replace(/class="vd"/g, `fill="${RENK.vurgu}" stroke="none"`)
      .replace(/class="v"/g, `stroke="${RENK.vurgu}"`);
    const s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
      `<rect width="24" height="24" rx="5.5" fill="${RENK.kutu}"/>` +
      `<g transform="translate(3.6 3.6) scale(.7)" fill="none" stroke="${RENK.cizgi}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic}</g></svg>`;
    const a = `data:image/svg+xml,${encodeURIComponent(s)}`;
    adresler.set(id, a);
    return a;
  }

  return { CIZIMLER, metin, svg, adres };
});
