/* DOCX kabuğunun gezinme çekirdeği: adres (#…) → bulunulan yer, yer → üst çubuktaki iz (Ana ekran › Makineler › seri › belge).
   Tarayıcıya bağlı değildir; Node testi aynı kodu çalıştırır (araclar/gezinti-test.js).
   Adresler: '' ya da #ana: ana ekran · #makine: makine listesi · #makine/<seri>: makinenin belgeleri ·
   #makine/<seri>/<sekme>: makine sayfasının öbür sekmeleri (SEKMELER) · #<uygulama>. Standart paketin sayfasında seri yerine
   paketin adı yazar (#makine/KBN%201B%201350).
   Uygulama makine sayfasındaki bir belgeden açıldıysa (kabuk.js > belgeAc, bağlam) iz makineden geçer:
   Ana ekran › Makineler › 1234567 · MODEL › Risk analizi (R&AX). Bağlam uygulamanın çerçevesine aittir: çerçeve o belgeyi
   gösterdikçe (çubuktan başka uygulamaya geçip dönünce de) iz aynı kalır. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.DocxGezinti = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SERI = /^(?:[0-9]{7}|[A-ZÇĞİÖŞÜ]{2,}(?: [A-ZÇĞİÖŞÜ0-9]+)+)$/; // paketin adı: kabuk/makine-cekirdek.js > PAKET_ADI
  const SEKMELER = ['belgeler', 'denetim', 'kunye', 'teknik', 'kilavuz']; // makine sayfası; ilki adreste yazılmaz

  /** hash ('#makine/1234567', '#makine/1234567/denetim', '#rax', '', '#ana') →
      { tur: 'ana' | 'makine' | 'uygulama', seri, id[, sekme] } (sekme: ilk sekme değilse).
      uygulamaVar(id): bilinen uygulama mı. Tanınmayan adres ana ekrandır; geçersiz seri makine listesidir (makine.js gibi). */
  function cozumle(hash, uygulamaVar) {
    let h = String(hash || '').replace(/^#/, '');
    try { h = decodeURIComponent(h); } catch (e) { /* bozuk adres: olduğu gibi */ }
    const [bas, ...kalan] = h.split('/');
    if (bas === 'makine') {
      const y = { tur: 'makine', seri: SERI.test(kalan[0] || '') ? kalan[0] : '', id: 'makine' };
      if (y.seri && SEKMELER.indexOf(kalan[1]) > 0) y.sekme = kalan[1]; // tanınmayan sekme: ilk sekme
      return y;
    }
    if (h && uygulamaVar && uygulamaVar(h)) return { tur: 'uygulama', seri: '', id: h };
    return { tur: 'ana', seri: '', id: 'ana' };
  }

  /** Yerin adresi (#…) */
  function adresi(yer) {
    if (yer.tur === 'makine') return yer.seri ? `#makine/${encodeURIComponent(yer.seri)}${yer.sekme && yer.sekme !== SEKMELER[0] ? `/${yer.sekme}` : ''}` : '#makine';
    if (yer.tur === 'uygulama') return `#${yer.id}`;
    return '#ana';
  }

  /**
   * Yerin izi: [{ ad, ek, adres, simge }] — sonuncusu bulunulan yer (adres: null). ek: soluk yazılan ikinci bilgi.
   * ortam: uygulama(id) → { ad } | null · makine(seri) → { model } | null · baglam(id) → { seri, model, tur } | null
   */
  function iz(yer, ortam) {
    const o = ortam || {};
    const liste = [{ ad: 'Ana ekran', ek: '', adres: '#ana', simge: 'ev' }];
    const makineler = () => liste.push({ ad: 'Makineler', ek: '', adres: '#makine', simge: 'makine' });
    const makine = (seri, model) => liste.push({ ad: seri, ek: model || '', adres: `#makine/${encodeURIComponent(seri)}`, simge: '' });

    if (yer.tur === 'makine') {
      makineler();
      if (yer.seri) {
        const m = o.makine ? o.makine(yer.seri) : null;
        makine(yer.seri, m && m.model);
      }
    } else if (yer.tur === 'uygulama') {
      const u = (o.uygulama && o.uygulama(yer.id)) || { ad: yer.id };
      const b = o.baglam ? o.baglam(yer.id) : null;
      if (b && SERI.test(b.seri || '')) {
        makineler();
        const m = o.makine ? o.makine(b.seri) : null;
        makine(b.seri, (m && m.model) || b.model);
        liste.push({ ad: b.tur || u.ad, ek: b.tur ? u.ad : '', adres: '#' + yer.id, simge: yer.id });
      } else {
        liste.push({ ad: u.ad, ek: '', adres: '#' + yer.id, simge: yer.id });
      }
    }
    liste[liste.length - 1].adres = null;
    return liste;
  }

  /** İzde bir üst yerin adresi (geride sayfa yokken geri düğmesi buraya gider); ana ekranda null */
  function ust(izListesi) {
    return izListesi.length > 1 ? izListesi[izListesi.length - 2].adres : null;
  }

  /** Yerin kısa adı (geri / ileri düğmesinin ipucu): izin son öğesi */
  function yerAdi(yer, ortam) {
    const son = iz(yer, ortam).pop();
    return son.ek && yer.tur === 'makine' ? `${son.ad} · ${son.ek}` : son.ek ? `${son.ad} (${son.ek})` : son.ad;
  }

  return { SEKMELER, cozumle, adresi, iz, ust, yerAdi };
});
