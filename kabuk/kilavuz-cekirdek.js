/* DOCX kılavuz verisi: makinenin öbür belgelerinden kullanım kılavuzunun (DocumentX) DATA dosyasına giren değerleri
   hazırlar. Dosyaya erişmez: tutarlılık denetiminin olguları (kabuk/denetim-belgeler.js > denetle), layout verisi ve
   DATA metni verilir; öneri satırları ve yeni DATA metni döner. Tarayıcıda makine sayfası, Node'da araclar/kilavuz.mjs
   aynı kodu çalıştırır (test: node araclar/kilavuz-test.js).

   Değer sahipliği (SAHIPLER): her bilginin doğru kabul edilen belgesi, öncelik sırasıyla. Elektrik değerleri pano malzeme
   listesinin (ELECTRICX), ölçüler ve tesisat layout'un (LAYOUTX), basınçlı hava pnömatik diyagramın (P&PX), ölçümler
   risk analizi ve LVD raporunun (R&AX). Kılavuz yalnız sahibinden doldurulur; başka belgedeki değer öneri olarak kalır.
   Tutarlılık denetiminde de doğru değer önerisi sahibin değeridir (kabuk/duzelt-cekirdek.js).

   Alan kuralları (ALANLAR): DATA anahtarı adından ve biriminden tanınır (bloğun adı model şablonuna göre değişir).
   Kural dar tutulur: yanlış anahtara değer yazmaktansa boş bırakılır. Tablo satırları (motor listesi vb.) bu adımda
   doldurulmaz.

   Durumlar: doldur (DATA'da boş, sahibinde var) · ayni · farkli (DATA'daki değer sahibinden farklı: karar kullanıcının)
   · belirsiz (sahibin belgeleri birbirini tutmuyor) · zayif (sahibinde yok, başka belgede var: yalnız öneri)
   · yok (boş ve hiçbir belgede yok). */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./denetim-cekirdek.js'), require('../apps/documentx/codes/web/data-file.js'));
  } else root.DocxKilavuzCekirdek = factory(root.DocxDenetimCekirdek, root.DXDataFile);
})(typeof self !== 'undefined' ? self : this, function (C, DXDataFile) {
  'use strict';

  const { sade, bosluk } = C;

  /* Değer sahipliği: kabuk/denetim-cekirdek.js > SAHIPLER (tutarlılık denetimiyle ortak) */
  const { SAHIPLER } = C;

  /* ─── Alanlar: DATA anahtarı → bilgi ──────────────────────
     sk: anahtarın sade() hâli · blok: DATA bloğunun adı · birim: anahtarın birimi (yoksa her birimle aranır).
     konu: değer tutarlılık denetiminin olgularından (sahibine göre) · layout: değer layout verisinin bu alanından
     (TR / EN / DE). */

  // Parça anahtarı parçanın kendisini sormuyorsa (yeri, işlevi, ekranı, dili, yedeği, süresi …) değer parça adı olamaz
  const PARCA_DISI = /konum|yeri\b|islev|gorev|boyut|ekran|\bdil|menu|adres|yedeg|sure|kilavuz|surdugu|sayisi|ayar|test|periyo|baglanti|kablo|gerilim|(?<!kacak )akim|\bguc|basinc\b|kapasite|hacim/;
  // Ölçünün kendisi anahtarın başında; kabin, sepet, pano … ölçüsü ve gövde ölçüsü makinenin dış ölçüsü değildir
  const OLCU_DISI = /kabin|sepet|pano|tank|agiz|kapak|yukleme|tasima|araba|kanal|\bcap\b|nozul|filtre|parca|ambalaj|acik|bant|sase|govde|ic olcu|\bic\b|servis/;
  const olcuKurali = (rx) => (sk) => rx.test(sk.split(/ — | - | \(/)[0]) && !OLCU_DISI.test(sk);

  const ALANLAR = [
    { id: 'gerilim', ad: 'Besleme gerilimi', konu: 'gerilim', birim: 'V',
      bul: (sk) => /^((ana|nominal) )?besleme gerilimi\b|^sebeke gerilimi\b|^nominal gerilim\b/.test(sk) && !/kumanda|kontrol/.test(sk) },
    // "Frekans invertörleri" frekans değildir: birimi Hz ya da adı tam "besleme frekansı"
    { id: 'frekans', ad: 'Besleme frekansı', konu: 'frekans', birim: 'Hz',
      bul: (sk, blok, birimi) => (birimi === 'Hz' && /^(besleme |sebeke |sebeke besleme )?frekans/.test(sk)) || /^(besleme |sebeke )?frekansi?$/.test(sk) },
    { id: 'faz', ad: 'Faz sayısı', konu: 'faz', bul: (sk) => /^faz sayisi$/.test(sk) },
    { id: 'guc', ad: 'Toplam kurulu güç', konu: 'guc', birim: 'kW',
      bul: (sk) => /^(toplam )?kurulu guc|^toplam guc/.test(sk) && !/pompa|motor|isitici|fan|haric/.test(sk) },
    { id: 'akim', ad: 'Toplam akım', konu: 'akim-nominal', birim: 'A',
      bul: (sk) => /(maksimum|toplam|nominal) akim/.test(sk) && !/kisa devre|kacak|salter|sigorta/.test(sk) },
    { id: 'anma-akimi', ad: 'Makine anma akımı', konu: 'akim-anma', birim: 'A',
      bul: (sk) => /anma akimi/.test(sk) && !/salter|sigorta|termik|kontaktor|kesici/.test(sk) },
    { id: 'ana-salter', ad: 'Ana şalter anma akımı', konu: 'ana-salter', birim: 'A',
      bul: (sk) => /^ana salter/.test(sk) && !/tip|marka|model|konum|yer/.test(sk) },
    { id: 'ip', ad: 'Elektrik panosu koruma sınıfı', konu: 'ip', metin: true,
      bul: (sk, blok) => /koruma (sinifi|derecesi)/.test(sk) && (/pano/.test(sk) || /ELEKTRIK/.test(blok)) },
    { id: 'hava', ad: 'Basınçlı hava basıncı', konu: 'hava', birim: 'bar',
      bul: (sk) => /^(basincli )?hava basinci|^basincli hava( calisma)? basinci|^calisma basinci/.test(sk) && !/salter|sensor|aralig/.test(sk) },
    { id: 'gurultu', ad: 'Gürültü (ses basınç seviyesi)', konu: 'gurultu', birim: 'dB(A)', bul: (sk) => /gurultu|ses basinc/.test(sk) && !/belirsizlik|olcum/.test(sk) },
    { id: 'yil', ad: 'Üretim yılı', konu: 'yil', bul: (sk) => /(uretim|imal|imalat) yili/.test(sk) },
    { id: 'boy', ad: 'Dış uzunluk', layout: ['geometri', 'boy'], birim: 'mm', tam: true, bul: olcuKurali(/uzunluk|\bboy\b/) },
    { id: 'en', ad: 'Dış genişlik', layout: ['geometri', 'en'], birim: 'mm', tam: true, bul: olcuKurali(/genislik/) },
    { id: 'yukseklik', ad: 'Dış yükseklik', layout: ['geometri', 'yukseklik'], birim: 'mm', tam: true, bul: olcuKurali(/yukseklik/) },
    { id: 'agirlik', ad: 'Boş ağırlık', konu: 'agirlik', birim: 'kg',
      bul: (sk) => /^(bos |net |makine )?agirlik|^bos agirlik/.test(sk) && !/dolu|calisma|sepet|yuk|tasima|parca|kapak|merkez|zemin/.test(sk) },
    // Layout metinleri (TR / EN / DE)
    { id: 'kumanda', ad: 'Kumanda devresi gerilimi', layout: ['elektrik', 'kumanda'], bul: (sk) => /^kumanda (devresi )?gerilimi$/.test(sk) },
    { id: 'hava-hazirlama', ad: 'Basınçlı hava hazırlama', layout: ['pnomatik', 'hazirlik'], bul: (sk) => /hava hazirlama|sartlandirici/.test(sk) },
    { id: 'ust-koruma', ad: 'Besleme hattı koruması (müşteri tarafı)', layout: ['elektrik', 'ust_koruma'],
      // "ön koruma" kelime başından ("korozyon koruma" değil)
      bul: (sk) => /musteri tarafi (hat )?(koruma|sigorta)|\bhat korumasi|besleme (hatti )?(korumasi|sigortasi)|\bon koruma/.test(sk) },
    // Layout'taki öneri müşteri tarafının kaçak akım korumasıdır (pano içindeki kaçak akım röleleri değil)
    { id: 'kacak-akim', ad: 'Besleme tarafı kaçak akım koruması', layout: ['elektrik', 'rcd'],
      bul: (sk) => /kacak akim/.test(sk) && /musteri|besleme|\bon koruma|\bhat\b|tesisat/.test(sk) && !/pano ici|kodu/.test(sk) },
    { id: 'kablo', ad: 'Besleme kablosu', layout: ['elektrik', 'kablo_oneri'], yedek: ['elektrik', 'kablo'],
      bul: (sk) => /^besleme kablosu( kesiti| onerisi| tipi)?$|^(besleme )?kablo kesiti/.test(sk) },
    { id: 'topraklama', ad: 'Şebeke / topraklama sistemi', layout: ['elektrik', 'topraklama'],
      bul: (sk) => /topraklama|sebeke (tipi|sistemi)/.test(sk) && !/direnc|olcum|kablo/.test(sk) },
    { id: 'faz-sirasi', ad: 'Faz sırası', layout: ['elektrik', 'faz_sirasi'], bul: (sk) => /faz sirasi/.test(sk) },
    { id: 'cos-phi', ad: 'Güç faktörü (cos φ)', layout: ['elektrik', 'cos_phi'], sayi: true, bul: (sk) => /^guc faktoru|^cos\b/.test(sk) },
    { id: 'servis-alani', ad: 'Servis alanı', layout: ['geometri', 'servis_alani'], servis: true,
      bul: (sk) => /servis alani|bakim alani|etraf(ta)? bosluk|cevre bosluk/.test(sk) && !/olcu/.test(sk) },
    // Bakım planı ([BAKIM_PERIYOT] "Haftalık bakım maddeleri", "500 saat bakım maddeleri"): BOM'daki parçaların kütüphanedeki
    // bakım işleri. Anahtar "<periyot> bakım (maddeleri)" biçiminde olmalı ("yıllık bakım sözleşmesi" değil)
    { id: 'bakim', ad: 'Bakım planı', bakim: true, bul: (sk) => !!bakimAnahtari(sk) },
    // Parçanın kimliği (marka / model): anahtar parçanın görevini söylüyor ve konumunu, işlevini, ayarını … sormuyorsa.
    // Değer parça listesinden (önce BOM, sonra pano listesi); en sonda: öbür alanlar önce denenir
    { id: 'parca', ad: 'Parça (marka / model)', parca: true, bul: (sk) => !!C.gorevBul(sk) && !PARCA_DISI.test(sk) }
  ];

  /* ─── Değerler ──────────────────────────────────────────── */

  const EKSIK = /^\[EKS[İI]K(?:\s+E\d+)?\]$/;
  const bosMu = (v) => !bosluk(v) || EKSIK.test(bosluk(v));
  const DILLER = ['en', 'de'];

  /** Sayının dildeki yazımı: TR / DE ondalık virgül, EN nokta */
  const sayiYaz = (x, dil) => (dil === 'en' ? C.fmt(x).replace(',', '.') : C.fmt(x));
  const aralikYaz = (d, dil) => (d.min === d.max ? sayiYaz(d.min, dil) : `${sayiYaz(d.min, dil)} – ${sayiYaz(d.max, dil)}`);

  function yakin(a, b, tol) {
    return Math.abs(a - b) <= Math.max(1e-9, (tol || 0) * Math.max(Math.abs(a), Math.abs(b)));
  }
  const ayniAralik = (a, b, tol) => yakin(a.min, b.min, tol) && yakin(a.max, b.max, tol);

  /** Aynı değerler bire iner (konunun toleransıyla) */
  function tekil(degerler, tol) {
    const out = [];
    for (const d of degerler) if (!out.some((x) => ayniAralik(x, d, tol))) out.push({ min: d.min, max: d.max });
    return out;
  }

  const ceviriDegeri = (v) => {
    if (v == null || v === '') return null;
    if (typeof v === 'object' && !Array.isArray(v)) {
      const tr = bosluk(v.tr);
      return tr ? { tr, en: bosluk(v.en) || '', de: bosluk(v.de) || '' } : null;
    }
    const s = bosluk(String(v));
    return s ? { tr: s, en: '', de: '' } : null;
  };

  const SERVIS = {
    tr: { on: 'ön', arka: 'arka', sol: 'sol', sag: 'sağ' },
    en: { on: 'front', arka: 'rear', sol: 'left', sag: 'right' },
    de: { on: 'vorne', arka: 'hinten', sol: 'links', sag: 'rechts' }
  };
  function servisYaz(s) {
    if (!s || typeof s !== 'object') return null;
    const yonler = ['on', 'arka', 'sol', 'sag'].filter((k) => Number(s[k]) > 0);
    if (!yonler.length) return null;
    const yaz = (dil) => yonler.map((k) => `${SERVIS[dil][k]} ${sayiYaz(Math.round(Number(s[k])), dil)} mm`).join(', ');
    return { tr: yaz('tr'), en: yaz('en'), de: yaz('de') };
  }

  const yolDegeri = (j, yol) => yol.reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), j);

  /** Layout alanının değeri: { metin: {tr,en,de} } ya da { sayi: {min,max} }; yoksa null */
  function layoutDegeri(alan, layout) {
    if (!layout) return null;
    let yol = alan.layout;
    let v = yolDegeri(layout, yol);
    if ((v == null || v === '') && alan.yedek) {
      yol = alan.yedek;
      v = yolDegeri(layout, yol);
    }
    if (v == null || v === '') return null;
    if (alan.servis) {
      const metin = servisYaz(v);
      return metin ? { metin, yol } : null;
    }
    if (alan.birim || alan.sayi) {
      const n = C.sayi(String(typeof v === 'object' ? v.tr || '' : v));
      if (!(n > 0)) return null;
      const x = alan.tam ? Math.round(n) : n;
      return { sayi: { min: x, max: x }, yol };
    }
    const metin = yerTutucuDoldur(ceviriDegeri(v), layout);
    return metin ? { metin, yol } : null;
  }

  /** Layout standart metinlerindeki yer tutucular LAYOUTX'teki gibi doldurulur: {A} ana şalter, {kesit} kablo kesiti,
   *  {V} gerilim. Değeri olmayan ya da tanınmayan yer tutucu kalırsa metin önerilmez (DATA'ya "{A}" yazılmaz). */
  function yerTutucuDoldur(metin, layout) {
    if (!metin) return null;
    const el = (layout && layout.elektrik) || {};
    const degerler = { A: el.ana_salter_a, kesit: (el.kablo || {}).kesit_mm2, V: el.gerilim_v };
    const out = {};
    for (const [dil, s] of Object.entries(metin)) {
      const t = String(s || '').replace(/\{(A|kesit|V)\}/g, (m, k) => {
        const n = C.sayi(String(degerler[k] == null ? '' : degerler[k]));
        return n > 0 ? sayiYaz(n, dil === 'en' ? 'en' : 'tr') : m;
      });
      if (/\{[A-Za-z_]+\}/.test(t)) return null;
      out[dil] = t;
    }
    return out;
  }

  /* ─── Kaynak değer (sahibine göre) ──────────────────────── */

  /**
   * Konunun değeri: önce sahiplerinde (sırayla), yoksa başka belgelerde (zayıf).
   * @returns { sahip, tur, olgular, degerler?: [{min,max}], metinler?: [string], belirsiz } | null
   */
  function konuDegeri(alan, olgular, olguTuru) {
    const k = C.KONU.get(alan.konu);
    const tol = k ? k.tol : 0;
    let ilgili = olgular.filter((o) => o.konu === alan.konu && (alan.metin ? o.metin : Array.isArray(o.degerler) && o.degerler.length));
    // Gürültüde ölçüm esastır (yazılan iddia değil)
    if (alan.konu === 'gurultu' && ilgili.some((o) => o.olcum)) ilgili = ilgili.filter((o) => o.olcum);
    if (!ilgili.length) return null;
    const sahipler = C.sahipleri(alan.konu);
    const sec = (l, sahip, tur) => {
      if (alan.metin) {
        const metinler = [...new Map(l.map((o) => [sade(o.metin), bosluk(o.metin)])).values()];
        return { sahip, tur, olgular: l, metinler, belirsiz: metinler.length > 1 };
      }
      const degerler = tekil(l.flatMap((o) => o.degerler), tol);
      return { sahip, tur, olgular: l, degerler, belirsiz: degerler.length > 1 };
    };
    for (const tur of sahipler) {
      const l = ilgili.filter((o) => olguTuru(o) === tur);
      if (l.length) return sec(l, true, tur);
    }
    const tur = olguTuru(ilgili[0]);
    return sec(ilgili.filter((o) => olguTuru(o) === tur), false, tur);
  }

  /* ─── Parça (marka / model): parça listesinden ───────────── */

  // Büyük harfle yazılmış marka (ERP): bilinen yazımı; yoksa yalnız ilk harf büyük. Türkçe küçük harf kuralı yalnız Türkçe
  // harf içeren adda ("OPAŞ" → "Opaş"); Latin adda "I" → "i" ("SCHNEIDER" → "Schneider", "Schneıder" değil)
  const MARKALAR = new Map();
  for (const m of ['Omron', 'Schneider', 'Siemens', 'Panasonic', 'Lowara', 'Delta', 'Leister', 'Yılmaz', 'Entes', 'Opaş', 'Emas', 'Dosatron',
    'Grundfos', 'Pilz', 'Sick', 'Festo', 'Pnomek', 'Mean Well', 'Weidmüller', 'Phoenix Contact', 'Danfoss', 'Eaton', 'Legrand', 'Wika',
    'ebm-papst', 'Vega', 'Endress+Hauser', 'Bürkert', 'Camozzi', 'Norgren', 'Telemecanique', 'Hager', 'Klemsan', 'Mitsubishi', 'Keyence',
    'ifm', 'Pepperl+Fuchs', 'Balluff', 'Turck', 'Autonics', 'Elektrosan', 'Fanox']) {
    MARKALAR.set(m.toUpperCase(), m);
    MARKALAR.set(m.toLocaleUpperCase('tr'), m);
  }
  const markaYaz = (s) => {
    const v = bosluk(s);
    if (!v) return v;
    const bilinen = MARKALAR.get(v.toUpperCase()) || MARKALAR.get(v.toLocaleUpperCase('tr'));
    if (bilinen) return bilinen;
    if (v.length <= 3 || v !== v.toLocaleUpperCase('tr')) return v;
    const turkce = /[ÇĞİÖŞÜ]/.test(v);
    const kucuk = turkce ? v.toLocaleLowerCase('tr') : v.toLowerCase();
    return kucuk.replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + (turkce ? b.toLocaleUpperCase('tr') : b.toUpperCase()));
  };
  const adetsiz = (s) => bosluk(String(s || '').replace(/\s*\(\d+(?:[,.]\d+)?\s*adet\)\s*$/i, ''));

  /** Görevin parçaları sahibinden: [{ metin, dilsiz, kodlar, olgu }] (aynı kodlu kalemler bir sayılır) */
  function parcaDegeri(gorev, olgular, olguTuru, bom) {
    const ilgili = olgular.filter((o) => o.konu === `parca:${gorev}` && Array.isArray(o.kodlar) && o.kodlar.length);
    for (const tur of C.sahipleri(`parca:${gorev}`)) {
      const l = ilgili.filter((o) => olguTuru(o) === tur);
      if (!l.length) continue;
      const parcalar = [];
      for (const o of l) {
        if (parcalar.some((x) => x.kodlar.some((k) => o.kodlar.includes(k)))) continue;
        const j = o.kaynak && Array.isArray(o.kaynak.json) && o.kaynak.json[0] === 'kalemler' && bom && Array.isArray(bom.kalemler) ? bom.kalemler[o.kaynak.json[1]] : null;
        const marka = j ? markaYaz(j.uretici) : '';
        const kod = j ? bosluk(j.ureticiKodu) : '';
        // Marka + üretici kodu her dilde aynıdır; yalnız ERP adı varsa Türkçedir
        parcalar.push(marka && kod ? { metin: `${marka} ${kod}`, dilsiz: true, kodlar: o.kodlar, olgu: o }
          : { metin: adetsiz(o.ham), dilsiz: false, kodlar: o.kodlar, olgu: o });
      }
      return { tur, parcalar };
    }
    return null;
  }

  const sikistir = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  /** Metindeki parça kodları sahibinin kodlarıyla örtüşüyor mu */
  function kodlarOrtusur(metin, kodlar) {
    const a = C.parcaKodlari(String(metin || '')).map(sikistir);
    const b = kodlar.map(sikistir);
    return a.some((x) => b.some((y) => x === y || x.includes(y) || y.includes(x) || C.benzerKod(x, y)));
  }

  /* ─── Bakım planı ve yedek parça (BOMX komponent kütüphanesi) ─────────────
     Bakım işleri ve yedek parça sınıfı kütüphanedeki komponentte durur (BOMX > Kütüphane > komponent: "Bakım", "Yedek
     parça sınıfı"). Makinenin BOM kalemi komponente kimlikle (komponentId), yoksa stok koduyla bağlanır; makinede olmayan
     parçanın işi plana girmez. Bakım metni satır satır "Periyot: iş" (EN / DE alanları aynı sırayla). */

  // Sıra DATA şablonundaki gibi ([BAKIM_PERIYOT]: günlük, haftalık, aylık, 250 / 500 / 1000 saat, yıllık)
  const PERIYOTLAR = [
    { id: 'gunluk', rx: /^(gunluk|her gun|daily|every day|taglich)\b/, ad: { tr: 'Günlük', en: 'Daily', de: 'Täglich' } },
    { id: 'haftalik', rx: /^(haftalik|her hafta|weekly|every week|wochentlich)\b/, ad: { tr: 'Haftalık', en: 'Weekly', de: 'Wöchentlich' } },
    { id: 'aylik', rx: /^(aylik|her ay|monthly|every month|monatlich)\b/, ad: { tr: 'Aylık', en: 'Monthly', de: 'Monatlich' } },
    { id: '3aylik', rx: /^(3 aylik|uc aylik|3 ayda bir|quarterly|every 3 months|vierteljahrlich|alle 3 monate)\b/, ad: { tr: '3 aylık', en: 'Every 3 months', de: 'Vierteljährlich' } },
    { id: '6aylik', rx: /^(6 aylik|alti aylik|6 ayda bir|half[- ]?yearly|semi[- ]?annual(ly)?|every 6 months|halbjahrlich|alle 6 monate)\b/, ad: { tr: '6 aylık', en: 'Every 6 months', de: 'Halbjährlich' } },
    { id: 'yillik', rx: /^(yillik|her yil|yearly|annual(ly)?|every year|jahrlich)\b/, ad: { tr: 'Yıllık', en: 'Yearly', de: 'Jährlich' } }
  ];
  const SAAT_SIRASI = 4.5; // çalışma saatine bağlı bakım: aylıktan sonra, yıllıktan önce (şablondaki gibi)

  /** "Haftalık", "500 saat", "Weekly", "1.000 Betriebsstunden" → { id, sira, ad: {tr,en,de} }; periyot değilse null */
  function periyotBul(etiket) {
    const s = sade(etiket).replace(/(\d)\.(\d{3})\b/g, '$1$2');
    const saat = s.match(/^(\d+)\s*(saatte bir|saatlik|saat|calisma saati|h|hours?|operating hours|betriebsstunden|stunden|std)\b/);
    if (saat) {
      const n = Number(saat[1]);
      return { id: `${n}saat`, sira: SAAT_SIRASI + n / 1e7, ad: { tr: `${n} saat`, en: `${n} operating hours`, de: `${n} Betriebsstunden` } };
    }
    const i = PERIYOTLAR.findIndex((p) => p.rx.test(s));
    if (i < 0) return null;
    return { id: PERIYOTLAR[i].id, sira: i < 3 ? i : i === 5 ? 6 : i, ad: PERIYOTLAR[i].ad };
  }
  /** DATA anahtarı "<periyot> bakım maddeleri" ise periyodu */
  function bakimAnahtari(sk) {
    const m = sk.match(/^(.+?) bakim(?: (?:maddeleri|isleri|islemleri|kontrolleri|listesi))?$/);
    return m ? periyotBul(m[1]) : null;
  }
  const PERIYOTSUZ = { id: '', sira: 99, ad: { tr: 'Periyot belirtilmemiş', en: 'Interval not given', de: 'Intervall nicht angegeben' } };

  /** Bakım metni → [{ periyot: { id, sira, ad }, is }]; periyodu tanınmayan satır periyotsuz iştir */
  function bakimMaddeleri(metin) {
    const out = [];
    for (const ham of String(metin == null ? '' : metin).split(/\r?\n/)) {
      const satir = bosluk(ham.replace(/^\s*[-•*]\s*/, ''));
      if (!satir) continue;
      const m = satir.match(/^([^:]{1,40}?)\s*:\s*(.+)$/);
      const p = m ? periyotBul(m[1]) : null;
      out.push(p ? { periyot: p, is: bosluk(m[2]) } : { periyot: PERIYOTSUZ, is: satir });
    }
    return out;
  }

  const kodAnahtari = (kod) => sade(kod).replace(/\s+/g, '');

  /**
   * Kütüphane: BOMX'in parça dosyaları (BOM/kutuphane/k*.json; metin ya da nesne) ya da komponent dizisi.
   * @returns { id: Map, kod: Map, sayi }
   */
  function kutuphaneDizini(dosyalar) {
    const id = new Map();
    const kod = new Map();
    const ekle = (c) => {
      if (!c || typeof c !== 'object' || !c.id) return;
      id.set(String(c.id), c);
      if (c.kod) kod.set(kodAnahtari(c.kod), c);
    };
    for (const d of [].concat(dosyalar || [])) {
      let j = d;
      if (typeof d === 'string') {
        try { j = JSON.parse(d.replace(/^﻿/, '')); } catch (e) { j = null; }
      }
      if (Array.isArray(j)) j.forEach(ekle);
      else if (j && Array.isArray(j.komponentler)) j.komponentler.forEach(ekle);
      else ekle(j);
    }
    return { id, kod, sayi: id.size };
  }

  /**
   * BOM kalemlerinin komponentleri (aynı komponent bir kez): [{ komponent, kalemler, adet, birim, referanslar }]
   * ve kütüphaneye bağlanamayan kalemler.
   */
  function bomKomponentleri(bom, kutuphane) {
    const kalemler = bom && Array.isArray(bom.kalemler) ? bom.kalemler : [];
    const lib = kutuphane && kutuphane.id ? kutuphane : kutuphaneDizini(kutuphane);
    const harita = new Map();
    const baglanamayan = [];
    for (const k of kalemler) {
      if (!k) continue;
      const c = (k.komponentId && lib.id.get(String(k.komponentId))) || (k.kod && lib.kod.get(kodAnahtari(k.kod))) || null;
      if (!c) {
        baglanamayan.push(k);
        continue;
      }
      let g = harita.get(c.id);
      if (!g) harita.set(c.id, (g = { komponent: c, kalemler: [], adet: 0, birim: k.birim || c.birim || '', referanslar: [] }));
      g.kalemler.push(k);
      g.adet += Number(k.miktar) || 0;
      for (const r of String(k.referans || '').split(/[\s,;]+/).filter(Boolean)) {
        const kod = r.toUpperCase();
        if (!g.referanslar.includes(kod)) g.referanslar.push(kod);
      }
    }
    const bagli = [...harita.values()];
    for (const g of bagli) g.referanslar.sort((a, b) => a.localeCompare(b, 'tr', { numeric: true }));
    return { bagli, baglanamayan, kalemSayisi: kalemler.length };
  }

  /** Parçanın kılavuzdaki adı (her dilde aynı): makine kodları, yoksa marka + model, yoksa stok kodu */
  function parcaEtiketi(g) {
    if (g.referanslar.length) return g.referanslar.join(', ');
    const c = g.komponent;
    const mm = [markaYaz(c.uretici), bosluk(c.ureticiKodu)].filter(Boolean).join(' ');
    return mm || bosluk(c.kod);
  }

  /**
   * Makinenin bakım planı (yalnız BOM'daki parçaların işleri), periyoda göre sıralı.
   * @returns [{ periyot: { id, sira, ad }, isler: [{ is, tr, en, de, parca, kod, referanslar }] }]
   */
  function bakimPlani(bom, kutuphane) {
    const gruplar = new Map();
    for (const g of bomKomponentleri(bom, kutuphane).bagli) {
      const c = g.komponent;
      const maddeler = bakimMaddeleri(c.bakim);
      if (!maddeler.length) continue;
      const ceviri = { en: bakimMaddeleri(c.bakimEn), de: bakimMaddeleri(c.bakimDe) };
      const parca = parcaEtiketi(g);
      maddeler.forEach((m) => {
        // Çeviri: aynı periyottaki aynı sıradaki satır (EN / DE alanı TR ile aynı sırayla yazılır)
        const sira = maddeler.filter((x) => x.periyot.id === m.periyot.id).indexOf(m);
        const cevir = (dil) => {
          const l = ceviri[dil].filter((x) => x.periyot.id === m.periyot.id);
          return l.length === maddeler.filter((x) => x.periyot.id === m.periyot.id).length && l[sira] ? l[sira].is : '';
        };
        const en = cevir('en');
        const de = cevir('de');
        let grup = gruplar.get(m.periyot.id);
        if (!grup) gruplar.set(m.periyot.id, (grup = { periyot: m.periyot, isler: [] }));
        grup.isler.push({ is: m.is, tr: `${m.is} (${parca})`, en: en ? `${en} (${parca})` : '', de: de ? `${de} (${parca})` : '',
          parca, kod: c.kod, referanslar: g.referanslar });
      });
    }
    return [...gruplar.values()].sort((a, b) => a.periyot.sira - b.periyot.sira);
  }

  const YEDEK_SINIFLARI = { kritik: { sira: 0, tr: 'Kritik', en: 'Critical', de: 'Kritisch' },
    onerilen: { sira: 1, tr: 'Önerilen', en: 'Recommended', de: 'Empfohlen' }, sarf: { sira: 2, tr: 'Tüketim', en: 'Consumable', de: 'Verschleißteil' } };

  /**
   * Yedek parça listesi: yedek parça sınıfı olan BOM komponentleri (kritik, önerilen, tüketim sırasıyla).
   * @param kodAciklama makine kodu → açıklama (P&PX ML listesi; isteğe bağlı): "Konum / fonksiyon" sütunu
   * @returns [{ kod, ad, sinif, sinifAdi: {tr,en,de}, adet, birim, referanslar, konum, uretici, ureticiKodu, teslimSuresi, gerekce }]
   */
  function yedekParcalar(bom, kutuphane, kodAciklama) {
    const aciklama = (k) => (kodAciklama && typeof kodAciklama.get === 'function' ? kodAciklama.get(k) : kodAciklama && kodAciklama[k]) || '';
    return bomKomponentleri(bom, kutuphane).bagli
      .filter((g) => YEDEK_SINIFLARI[g.komponent.yedekParca])
      .map((g) => {
        const c = g.komponent;
        const s = YEDEK_SINIFLARI[c.yedekParca];
        const gun = Number(c.teslimSuresi);
        return {
          kod: bosluk(c.kod), ad: bosluk(c.ad), sinif: c.yedekParca, sinifAdi: { tr: s.tr, en: s.en, de: s.de }, adet: g.adet, birim: g.birim,
          referanslar: g.referanslar, konum: g.referanslar.map((k) => (aciklama(k) ? `${k} ${aciklama(k)}` : k)).join('; '),
          uretici: markaYaz(c.uretici), ureticiKodu: bosluk(c.ureticiKodu), teslimSuresi: Number.isFinite(gun) && gun > 0 ? gun : null,
          gerekce: Number.isFinite(gun) && gun > 0 ? `Teslim süresi ${gun} gün` : ''
        };
      })
      .sort((a, b) => YEDEK_SINIFLARI[a.sinif].sira - YEDEK_SINIFLARI[b.sinif].sira || a.kod.localeCompare(b.kod, 'tr', { numeric: true }));
  }

  /** DATA [PARCA_LISTESI] satırı: "X: Sipariş kodu | Parça adı | Kategori | Önerilen stok | Konum / fonksiyon | Gerekçe" */
  function parcaListesiSatiri(y) {
    const hucre = (v) => bosluk(v).replace(/\|/g, '/');
    const ad = [y.ad, y.uretici && y.ureticiKodu && !sade(y.ad).includes(sade(y.ureticiKodu)) ? `${y.uretici} ${y.ureticiKodu}` : ''].filter(Boolean).join(' — ');
    return `X: ${[y.kod, ad, y.sinifAdi.tr, '[EKSİK]', y.konum, y.gerekce].map(hucre).join(' | ')}`;
  }

  /* ─── Risk analizinden kılavuza (R&AX) ─────────────────────
     Risk analizinin [B] önlemleri ("kullanım bilgisiyle risk azaltma": kılavuz, uyarı, KKD) kılavuzda bulunması gereken
     bilgilerdir; tehlikenin fazından kılavuz bölümü önerilir (DocumentX bölüm sırası). [Ö] önlemleri henüz uygulanmamış
     (açık) önlemlerdir: kılavuz uygulanmış önleme göre yazılır. "İşaretler" tablosu makinedeki işaretlerdir.
     Ayrıştırma R&AX'in md okuyucusuyla (apps/rax/app/js/md.js, RaMd): her dosyanın parse() sonucu verilir. */

  const FAZ_BOLUMLERI = [
    [/tasima|nakliye|kaldirma|depolama/, '4 Taşıma'],
    [/kurulum|montaj|yerlestirme|devreye alma/, '5 Kurulum'],
    [/\bayar/, '6 Ayarlar'],
    [/normal calisma|yukleme|bosaltma|dolum|hazirlik|isitma|calistirma|isletme|sepet test/, '7 Kullanım'],
    [/bakim|seviye kontrol|yaglama/, '9 Bakım'],
    [/temizlik/, '10 Temizlik'],
    [/ariza/, '11 Arıza giderme'],
    [/devreden cikarma|demontaj|sokum|hurda|bertaraf/, '12 Devreden çıkarma'],
    [/tum fazlar|butun fazlar|her faz|tum yasam/, '2 Güvenlik']
  ];
  /** Tehlikenin fazı → kılavuz bölümleri (sıralı, tekrarsız); tanınmayan faz → 2 Güvenlik */
  function fazBolumleri(faz) {
    const s = sade(faz);
    const out = FAZ_BOLUMLERI.filter(([rx]) => rx.test(s)).map(([, b]) => b);
    return out.length ? [...new Set(out)] : ['2 Güvenlik'];
  }
  const KKD_RX = /\bkkd\b|kisisel koruyucu|eldiven|gozlu[gk]|yuz siper|siperli[gk]|koruyucu ayakkabi|is ayakkabi|celik burun|kulaklik|kulak koruyucu|kulak tikac|solunum|maske|onlu[gk]|koruyucu giysi|is elbise|tulum|baret/;
  const BILGI_ETIKETI = /^(b|bilgi|info)$/i;
  const ACIK_ETIKETI = /^(ö|o)$/i;

  /**
   * @param parcalar [{ dosya, md: RaMd.parse(metin) }] (risk analizinin md dosyaları)
   * @param RaMd R&AX md okuyucusu (norm, tableObjects)
   * @returns { bilgiler: [{ tehlike, baslik, faz, bolumler, metin: {tr,en,de}, kkd, dosya, satir }], acik: [{ tehlike, baslik, metin, dosya, satir }],
   *   isaretler: [{ kod, anlam: {tr,en,de}, konum: {tr,en,de}, dosya, satir }], tehlikeSayisi }
   */
  function riskBilgileri(parcalar, RaMd) {
    const out = { bilgiler: [], acik: [], isaretler: [], tehlikeSayisi: 0, aksiyonlar: [], standartSayisi: 0 };
    if (!RaMd) return out;
    const alan = (node, ...adlar) => {
      const k = adlar.map(RaMd.norm);
      return (node.list || []).find((it) => it.key && k.includes(it.key)) || null;
    };
    const dil = (v) => ({ tr: bosluk(C.htmlsiz(v && v.tr)), en: bosluk(C.htmlsiz(v && v.en)), de: bosluk(C.htmlsiz(v && v.de)) });
    for (const { dosya, md } of parcalar || []) {
      if (!md) continue;
      const gez = (node) => {
        const m = /^(H-\d+)\s*[·:—-]?\s*(.*)$/.exec(bosluk(node.title));
        if (m && node.level >= 2) {
          out.tehlikeSayisi += 1;
          const fazAlani = alan(node, 'faz');
          const faz = fazAlani ? bosluk(fazAlani.value.tr) : '';
          const onlemler = alan(node, 'önlemler', 'onlemler', 'measures');
          for (const it of (onlemler ? onlemler.items : [])) {
            if (!it.tag) continue;
            const metin = dil(it.full);
            if (!metin.tr) continue;
            if (BILGI_ETIKETI.test(it.tag)) {
              out.bilgiler.push({ tehlike: m[1], baslik: m[2], faz, bolumler: fazBolumleri(faz), metin, kkd: KKD_RX.test(sade(metin.tr)), dosya, satir: it.line });
            } else if (ACIK_ETIKETI.test(it.tag)) out.acik.push({ tehlike: m[1], baslik: m[2], metin, dosya, satir: it.line });
          }
        }
        // Aksiyonlar (sonuç bölümü): No | Aksiyon | Ref | Sorumlu | Termin | Durum — kapanmamış olan teknik dosyayı bekletir
        if (/^aksiyonlar\b|^actions\b/.test(sade(node.title))) {
          for (const t of node.tables || []) {
            for (const r of RaMd.tableObjects(t, { no: ['no'], aksiyon: ['aksiyon', 'action'], ref: ['ref'], durum: ['durum', 'status'] })) {
              const no = bosluk(r.no && r.no.tr);
              if (!no) continue;
              const durum = bosluk(r.durum && r.durum.tr);
              // R&AX'in kuralı (app/js/doc.js > STATUS): kapandı / tamam / bitti … kapalı, uygulanmayacak … reddedildi, öbürü açık
              const k = sade(durum);
              const acik = !/kapan|kapal|tamam|done|erledigt|closed|bitti|geschlossen/.test(k) && !/uygulanmayacak|\bred\b|rejected|nicht/.test(k);
              out.aksiyonlar.push({ no, aksiyon: dil(r.aksiyon), ref: bosluk(r.ref && r.ref.tr), durum, acik, dosya, satir: r._line || null });
            }
          }
        }
        // Uygulanan standartlar (proje bölümü): tablo satırı ya da madde sayısı
        if (/^standartlar\b|^standards\b|^uygulanan standartlar/.test(sade(node.title))) {
          out.standartSayisi += (node.tables || []).reduce((n, t) => n + t.rows.filter((r) => bosluk(r[0] && r[0].tr)).length, 0) + (node.list || []).length;
        }
        if (/^isaretler\b|^isaret ve etiketler|^signs\b/.test(sade(node.title))) {
          for (const t of node.tables || []) {
            for (const r of RaMd.tableObjects(t, { kod: ['kod', 'code', 'iso 7010'], anlam: ['anlam', 'meaning', 'bedeutung'], konum: ['konum', 'yer', 'location', 'ort'] })) {
              const kod = bosluk(r.kod && r.kod.tr);
              if (kod) out.isaretler.push({ kod, anlam: dil(r.anlam), konum: dil(r.konum), dosya, satir: r._line || null });
            }
          }
        }
        for (const c of node.children || []) gez(c);
      };
      for (const s of md.sections || []) gez(s);
    }
    return out;
  }

  /* Makinedeki standart semboller (DocumentX templates/ortak/makine-sembolleri: her makinede aynı 21 sembol) ve ISO 7010
     karşılıkları. Risk analizindeki işaret bu listede yoksa kılavuzdaki sembol listesiyle makine tutmuyor demektir. */
  const STANDART_SEMBOLLER = [
    ['W001', 'warning1', 'Genel Tehlike / Dikkat'], ['W017', 'warning2', 'Sıcak Yüzey'], ['W023', 'warning3', 'Aşındırıcı / Korozif Madde'],
    ['W019', 'warning4', 'Ezilme / Sıkışma'], ['W024', 'warning4', 'Ezilme / Sıkışma (el)'], ['W011', 'warning5', 'Kaygan Zemin'],
    ['W012', 'warning7', 'Elektrik Çarpması'], ['P003', 'warning6', 'Yanıcı Madde Yasak (açık alev)'], ['M002', 'kkd1', 'Kullanım Kılavuzuna Başvurun'],
    ['M010', 'kkd2', 'İş Elbisesi'], ['M008', 'kkd3', 'Çelik Burunlu Ayakkabı'], ['M009', 'kkd4', 'Koruyucu Eldiven'], ['M004', 'kkd5', 'Koruyucu Gözlük'],
    ['M017', 'kkd6', 'Solunum Maskesi'], ['M016', 'kkd6', 'Solunum Maskesi (maske)'], ['M013', 'kkd7', 'Yüz Siperi'], ['IEC 60417-5019', 'bilgi1', 'Koruma Topraklaması']
  ];
  /** Risk analizindeki işaret → standart sembol ({ dosya, ad }) ya da null */
  function standartSembol(kod) {
    const k = sikistir(kod);
    const s = STANDART_SEMBOLLER.find(([iso]) => sikistir(iso) === k);
    return s ? { dosya: s[1], ad: s[2] } : null;
  }

  /* ─── Teknik dosya ve hazırlık ─────────────────────────────
     Makinenin teknik dosyasında bulunması gerekenler (2006/42/AT Ek VII A; 20.01.2027'den sonra (AB) 2023/1230 Ek IV A)
     ve makine sayfasındaki belge türleri; hazırlık: belgeler arası çelişki, kılavuzdaki eksik işaretleri, risk analizinin
     açık önlem ve aksiyonları. Hukuki değerlendirme değildir: dosyanın eksiğini gösteren kontrol listesidir. */

  // gruplar: her grup kendi belgelerinden biriyle karşılanır; hepsi karşılanırsa "var", bir kısmı "kismen"
  const TEKNIK_DOSYA = [
    { id: 'tanim', ad: 'Makinenin genel tanımı', gruplar: [['kilavuz', 'layout']] },
    { id: 'genel-cizim', ad: 'Genel çizim (yerleşim)', gruplar: [['layout']] },
    { id: 'kumanda', ad: 'Kumanda devreleri şemaları (elektrik; akışkan)', gruplar: [['sema', 'pano'], ['pid', 'pnomatik']] },
    { id: 'detay', ad: 'Ayrıntılı çizim ve parça listesi', gruplar: [['bom']] },
    { id: 'risk', ad: 'Risk değerlendirmesi (tehlikeler, önlemler, artık riskler)', gruplar: [['risk']] },
    { id: 'standartlar', ad: 'Uygulanan standartlar', gruplar: [['risk']], standart: true },
    { id: 'test', ad: 'Test raporları (elektrik güvenliği)', gruplar: [['lvd']] },
    { id: 'kilavuz', ad: 'Kullanım kılavuzu', gruplar: [['kilavuz']] },
    { id: 'beyan', ad: 'AB uygunluk beyanı', gruplar: [['ce']] }
  ];

  /**
   * @param p.turler makinenin belge türleri · p.bulgular denetimin bulguları (yoksa null: hazırlık o kalem için bekler)
   *   · p.data kılavuzun DATA metni (yoksa null) · p.risk riskBilgileri() sonucu (yoksa null)
   * @returns { kalemler: [{ id, ad, durum: 'var' | 'kismen' | 'yok', var: [tür], yok: [tür], not }], hazirlik: [{ id, ad, durum: 'tamam' | 'uyari' | 'bekliyor', not }] }
   */
  function teknikDosya(p) {
    const turler = new Set(p.turler || []);
    const kalemler = TEKNIK_DOSYA.map((k) => {
      const hepsi = [...new Set(k.gruplar.flat())];
      const vr = hepsi.filter((t) => turler.has(t));
      const yk = hepsi.filter((t) => !turler.has(t));
      const karsilanan = k.gruplar.filter((g) => g.some((t) => turler.has(t))).length;
      let durum = karsilanan === k.gruplar.length ? 'var' : karsilanan ? 'kismen' : 'yok';
      let not = '';
      if (k.standart && vr.length && p.risk) {
        if (!p.risk.standartSayisi) {
          durum = 'kismen';
          not = 'risk analizinde standartlar bölümü boş';
        } else not = `${p.risk.standartSayisi} standart`;
      }
      return { id: k.id, ad: k.ad, durum, var: vr, yok: yk, not };
    });
    const hazirlik = [];
    if (p.bulgular) {
      const c = p.bulgular.filter((b) => b.seviye === 'celiski').length;
      hazirlik.push({ id: 'celiski', ad: 'Belgeler arası çelişki', durum: c ? 'uyari' : 'tamam', not: c ? `${c} çelişki` : 'yok' });
    } else hazirlik.push({ id: 'celiski', ad: 'Belgeler arası çelişki', durum: 'bekliyor', not: 'denetim bekleniyor' });
    if (turler.has('kilavuz')) {
      if (p.data != null) {
        const eksik = (String(p.data).match(/\[EKS[İI]K/g) || []).length;
        hazirlik.push({ id: 'kilavuz-eksik', ad: 'Kılavuz verisinde eksik ([EKSİK])', durum: eksik ? 'uyari' : 'tamam', not: eksik ? `${eksik} yer` : 'yok' });
      } else hazirlik.push({ id: 'kilavuz-eksik', ad: 'Kılavuz verisinde eksik ([EKSİK])', durum: 'bekliyor', not: 'DATA okunamadı' });
    }
    // Belge durumları (denetimin olguları / bulguları: kabuk/denetim-belgeler.js > belgeDurumu, riskDurumlari, lvdTestleri, kilavuzDilleri)
    const olgular = p.olgular || [];
    const bulgular = p.bulgular || [];
    const durumlar = olgular.filter((o) => o.konu === 'belge-durumu' && o.yayin != null);
    if (durumlar.length) {
      const taslak = durumlar.filter((o) => o.yayin === false);
      hazirlik.push({ id: 'yayin', ad: 'Yayınlanmamış (taslak) belge', durum: taslak.length ? 'uyari' : 'tamam',
        not: taslak.length ? taslak.map((o) => `${o.dokuman || 'belge'}${o.rev ? ` Rev ${o.rev}` : ''}`).join(', ') : 'hepsi yayında' });
    }
    const durumCeliski = bulgular.filter((g) => g.konu === 'belge-durumu' && g.seviye !== 'eksik');
    if (durumlar.length || durumCeliski.length) {
      hazirlik.push({ id: 'durum-celiski', ad: 'Durum çelişkisi (kapandı / yayın / revizyon)', durum: durumCeliski.length ? 'uyari' : 'tamam',
        not: durumCeliski.length ? durumCeliski.map((g) => g.baslik).join(' · ') : 'yok' });
    }
    const testler = olgular.filter((o) => o.konu === 'test-durumu');
    const sonucsuz = bulgular.filter((g) => g.konu === 'belge-durumu' && /validasyon/.test(g.baslik));
    if (testler.length || sonucsuz.length) {
      const bos = testler.flatMap((o) => o.bos || []);
      const notlar = [bos.length ? `LVD: ${bos.map((x) => x.ad.replace(/\s*\(.*$/, '')).join(', ')}` : '', ...sonucsuz.map((g) => g.aciklama.replace(/: sonuç yok.*$/, ': validasyon sonucu yok'))].filter(Boolean);
      hazirlik.push({ id: 'testler', ad: 'Yapılmamış test / sonuçsuz validasyon', durum: notlar.length ? 'uyari' : 'tamam', not: notlar.join(' · ') || 'yok' });
    }
    const dil = olgular.find((o) => o.konu === 'kilavuz-dil');
    if (dil) {
      const sorun = bulgular.some((g) => g.konu === 'kilavuz-dil');
      hazirlik.push({ id: 'orijinal-dil', ad: 'Kılavuzun orijinal dili', durum: sorun ? 'uyari' : 'tamam',
        not: `orijinal ${dil.orijinal.map((x) => x.toUpperCase()).join(', ')}${dil.ceviri.length ? ` · çeviri ${dil.ceviri.map((x) => x.toUpperCase()).join(', ')}` : ''}${sorun ? ' (AB dilinde orijinal yok)' : ''}` });
    }
    if (p.risk) {
      const acikAksiyon = p.risk.aksiyonlar.filter((a) => a.acik);
      hazirlik.push({ id: 'risk-acik', ad: 'Risk analizinde açık önlem ([Ö])', durum: p.risk.acik.length ? 'uyari' : 'tamam', not: p.risk.acik.length ? p.risk.acik.map((a) => a.tehlike).join(', ') : 'yok' });
      hazirlik.push({ id: 'risk-aksiyon', ad: 'Risk analizinde açık aksiyon', durum: acikAksiyon.length ? 'uyari' : 'tamam',
        not: acikAksiyon.length ? acikAksiyon.map((a) => a.no).join(', ') : p.risk.aksiyonlar.length ? 'hepsi kapalı' : 'aksiyon yok' });
    }
    return { kalemler, hazirlik };
  }

  /* ─── Teslim paketi: müşteriye giden klasör ────────────────
     Sistem neyin gönderildiğini bilmez; klasör hazırlanırken içinde olması gerekenleri ve her birinin durumunu verir:
     kılavuz (orijinal dil + çeviriler, çeviriler orijinalle birlikte), kılavuzun [DOKUMANLAR] bloğunda "verilir" denen ekler,
     AB uygunluk beyanı, müşteriye verilirse risk analizi ve atıf yaptığı LVD raporu (birlikte, yayınlanmış). */
  const TESLIM_TURLERI = [
    [/uygunluk beyan|declaration of conformity|konformitatserklarung/, ['ce'], 'AB uygunluk beyanı'],
    [/devre sema|elektrik sema|elektrik devre|wiring|schaltplan/, ['sema', 'pano'], 'Elektrik şeması'],
    [/yerlesim|layout|aufstellung/, ['layout'], 'Yerleşim (layout) resmi'],
    [/garanti|warranty|garantie/, ['garanti'], 'Garanti belgesi'],
    [/pnomatik|pneumatik|pneumatic/, ['pnomatik'], 'Pnömatik şema'],
    [/p&id|akis semasi|boru ve enstruman/, ['pid'], 'P&ID diyagramı'],
    [/yedek parca|parca listesi|spare part/, ['kilavuz'], 'Yedek parça listesi'],
    [/risk/, ['risk'], 'Risk analizi'],
    [/lvd|test rapor/, ['lvd'], 'LVD test raporu']
  ];
  const VERILMEZ = /verilmez|verilmeyecek|\byok\b|hay[ıi]r|not supplied|nicht im lieferumfang/;

  /**
   * @param p.turler makinenin belge türleri · p.belgeler [{ id, tur }] · p.olgular denetimin olguları · p.data kılavuzun DATA metni
   * @returns [{ ad, durum: 'var' | 'yok' | 'uyari' | 'elle', not }]
   */
  function teslimPaketi(p) {
    const turler = new Set(p.turler || []);
    const olgular = p.olgular || [];
    const turu = new Map((p.belgeler || []).map((b) => [b.id, b.tur]));
    const ana = (id) => String(id).split('::')[0];
    const taslak = (tur) => olgular.find((o) => o.konu === 'belge-durumu' && o.yayin === false && turu.get(ana(o.belge)) === tur) || null;
    const durumu = (tur) => {
      if (!turler.has(tur)) return { durum: 'yok', not: 'sistemde yok' };
      const t = taslak(tur);
      return t ? { durum: 'uyari', not: `taslak${t.rev ? ` (Rev ${t.rev})` : ''}: yayınlanmış sürüm konmalı` } : { durum: 'var', not: '' };
    };
    const out = [];
    const ekle = (ad, d, not) => out.push({ ad, durum: d.durum, not: [d.not, not].filter(Boolean).join(' · ') });
    // Kılavuz: orijinal ve çeviriler
    const dil = olgular.find((o) => o.konu === 'kilavuz-dil');
    if (!turler.has('kilavuz')) ekle('Kullanım kılavuzu', { durum: 'yok', not: 'sistemde yok' });
    else if (dil) {
      const B = (l) => l.map((x) => x.toUpperCase()).join(', ');
      const ab = dil.orijinal.some((x) => ['bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'ga', 'hr', 'hu', 'it', 'lt', 'lv', 'mt', 'nl', 'pl', 'pt', 'ro', 'sk', 'sl', 'sv'].includes(x));
      ekle(`Kullanım kılavuzu — orijinal (${B(dil.orijinal)})`, { durum: !ab && dil.ceviri.length && !dil.acik ? 'uyari' : 'var', not: '' },
        !ab && dil.ceviri.length && !dil.acik ? 'AB\'ye giden makinede orijinal bir AB dilinde olmalı (project.yaml > orijinal_dil)' : 'kapakta "Orijinal talimatlar"');
      if (dil.ceviri.length) ekle(`Kullanım kılavuzu — çeviriler (${B(dil.ceviri)})`, { durum: 'var', not: '' }, 'orijinalle birlikte verilir (2006/42/AT Ek I 1.7.4.1 b)');
    } else ekle('Kullanım kılavuzu', durumu('kilavuz'));
    // Kılavuzun [DOKUMANLAR] bloğu: makineyle birlikte verilecek ekler
    const eklenen = new Set();
    if (p.data) {
      const d = DXDataFile.parseData(p.data);
      const blok = d.blocks.DOKUMANLAR || d.blocks[d.order.find((x) => /DOKUMAN/.test(x))];
      for (const e of blok ? blok.entries : []) {
        if (e.cells || bosMu(e.value) || VERILMEZ.test(sade(e.value))) continue;
        const sk = sade(e.key);
        const tanim = TESLIM_TURLERI.find(([rx]) => rx.test(sk));
        if (!tanim) { ekle(bosluk(e.key), { durum: 'elle', not: 'sistemde izlenmiyor: elle kontrol' }, bosluk(e.value)); continue; }
        const [, tl, ad] = tanim;
        if (tl[0] === 'kilavuz') { ekle(ad, { durum: turler.has('kilavuz') ? 'var' : 'yok', not: '' }, 'kılavuzun içinde'); continue; }
        tl.forEach((x) => eklenen.add(x));
        const var_ = tl.find((x) => turler.has(x));
        ekle(ad, var_ ? durumu(var_) : { durum: 'yok', not: 'kılavuz "verilir" diyor, sistemde yok' }, '');
      }
    }
    if (!eklenen.has('ce')) ekle('AB uygunluk beyanı', durumu('ce'));
    // Teknik dosya belgeleri müşteriye verilirse: risk analizi ve atıf yaptığı LVD raporu birlikte, yayınlanmış
    if (turler.has('risk')) {
      const atif = olgular.find((o) => o.konu === 'lvd-no' && turu.get(ana(o.belge)) === 'risk');
      ekle('Risk analizi (müşteriye verilirse)', durumu('risk'), atif ? `atıf yaptığı ${atif.metin} raporuyla birlikte` : '');
      if (atif || turler.has('lvd')) ekle(`LVD test raporu${atif ? ` (${atif.metin}: risk analizinin atfı)` : ''}`, durumu('lvd'), 'risk analiziyle birlikte verilir');
    }
    return out;
  }

  /* ─── Model + fark ─────────────────────────────────────────
     Aynı modeldeki bir makinenin kılavuzu temel alınınca yeni makinede yalnız farklar yazılır: künyede farklı değerler,
     BOM'da eklenen / çıkan / adedi değişen parçalar, iki DATA dosyasında farklı anahtarlar. */

  /** Aynı model mi: iki yazımda da aile ve boyut var ve uyumlu ("KBN 2B 1650" = "KBN 2B 1650 P"; "KBN 1B 1850" değil) */
  function ayniModel(a, b) {
    const x = C.modelOzu(a);
    const y = C.modelOzu(b);
    return !!(x.aile && y.aile && x.boyut.length && y.boyut.length && C.modelUyumlu(a, b));
  }

  /**
   * Aynı modeldeki öbür makineler, temel alınacak olan önce: kılavuzu olan, sonra seri numarası büyük (yeni) olan.
   * @param makine { seri, model } · makineler [{ seri, model, turler }]
   */
  function modelKardesleri(makine, makineler) {
    return (makineler || []).filter((x) => x.seri !== makine.seri && makine.model && x.model && ayniModel(makine.model, x.model))
      .sort((a, b) => Number(b.turler.includes('kilavuz')) - Number(a.turler.includes('kilavuz')) || String(b.seri).localeCompare(String(a.seri)));
  }

  const MAKINEYE_OZGU = ['seri', 'test-tarihi', 'lvd-no', 'ra-no', 'musteri', 'firma-kodu', 'teslim'];
  /** Künye farkı: iki makinede değeri olup farklı olanlar ve yalnız birinde olanlar [{ konu, ad, a, b }] */
  function kunyeFarki(kunyeA, kunyeB) {
    const satirlar = (k) => new Map(k.flatMap((g) => g.satirlar).map((s) => [s.konu, s]));
    const A = satirlar(kunyeA);
    const B = satirlar(kunyeB);
    const out = [];
    for (const [konu, a] of A) {
      if (MAKINEYE_OZGU.includes(konu)) continue;
      const b = B.get(konu);
      const da = bosluk(a.deger);
      const db = b ? bosluk(b.deger) : '';
      if (!da && !db) continue;
      if (sade(da) !== sade(db)) out.push({ konu, ad: a.ad, a: da, b: db });
    }
    return out;
  }

  /** BOM farkı (stok koduyla): { eklenen: kalemler (B'de var A'da yok), cikan, adet: [{ kod, ad, a, b }] } */
  function bomFarki(bomA, bomB) {
    const topla = (bom) => {
      const m = new Map();
      for (const k of (bom && Array.isArray(bom.kalemler) ? bom.kalemler : [])) {
        const anahtar = kodAnahtari(k.kod || k.ad);
        if (!anahtar) continue;
        const x = m.get(anahtar) || { kod: bosluk(k.kod), ad: bosluk(k.ad), adet: 0, birim: k.birim || '' };
        x.adet += Number(k.miktar) || 0;
        m.set(anahtar, x);
      }
      return m;
    };
    const A = topla(bomA);
    const B = topla(bomB);
    const sirala = (l) => l.sort((x, y) => x.kod.localeCompare(y.kod, 'tr', { numeric: true }));
    return {
      eklenen: sirala([...B].filter(([k]) => !A.has(k)).map(([, v]) => v)),
      cikan: sirala([...A].filter(([k]) => !B.has(k)).map(([, v]) => v)),
      adet: sirala([...B].filter(([k, v]) => A.has(k) && Math.abs(A.get(k).adet - v.adet) > 1e-9).map(([k, v]) => ({ kod: v.kod, ad: v.ad, a: A.get(k).adet, b: v.adet })))
    };
  }

  /**
   * İki DATA dosyasının farkı (Türkçe değerler; tablo satırları blokta küme olarak).
   * @returns { farkli: [{ blok, anahtar, a, b, satirB }], yalnizA: [...], yalnizB: [...], tablo: [{ blok, eklenen: [], cikan: [] }] }
   *   Boş ya da [EKSİK] değer yok sayılır: A'da dolu B'de boşsa farkli (b: '') — temel kılavuzdan alınabilir.
   */
  function dataFarki(dataA, dataB) {
    const a = DXDataFile.parseData(dataA);
    const b = DXDataFile.parseData(dataB);
    const deger = (e) => (bosMu(e.value) ? '' : bosluk(e.value));
    const out = { farkli: [], yalnizA: [], yalnizB: [], tablo: [] };
    const bloklar = [...new Set([...a.order, ...b.order])];
    for (const blok of bloklar) {
      const ea = a.blocks[blok] ? a.blocks[blok].entries : [];
      const eb = b.blocks[blok] ? b.blocks[blok].entries : [];
      // Tablo satırları (sütunlu) ve "X:" satırları küme olarak
      const satirMi = (e) => !!e.cells || /^x$/i.test(e.key);
      const yazim = (e) => (bosMu(e.value) ? '' : /^x$/i.test(e.key) ? bosluk(e.value) : `${bosluk(e.key)}: ${bosluk(e.value)}`);
      const tabloA = new Set(ea.filter(satirMi).map((e) => sade(yazim(e))).filter(Boolean));
      const tabloB = new Set(eb.filter(satirMi).map((e) => sade(yazim(e))).filter(Boolean));
      const eklenen = eb.filter(satirMi).filter((e) => yazim(e) && !tabloA.has(sade(yazim(e)))).map(yazim);
      const cikan = ea.filter(satirMi).filter((e) => yazim(e) && !tabloB.has(sade(yazim(e)))).map(yazim);
      if (eklenen.length || cikan.length) out.tablo.push({ blok, eklenen, cikan });
      const anahtarli = (l) => new Map(l.filter((e) => !satirMi(e)).map((e) => [sade(e.key), e]));
      const ma = anahtarli(ea);
      const mb = anahtarli(eb);
      for (const [k, x] of ma) {
        const y = mb.get(k);
        if (!y) {
          if (deger(x)) out.yalnizA.push({ blok, anahtar: x.key, a: deger(x) });
          continue;
        }
        if (deger(x) !== deger(y) && sade(deger(x)) !== sade(deger(y))) out.farkli.push({ blok, anahtar: y.key, a: deger(x), b: deger(y), satirB: y.line });
      }
      for (const [k, y] of mb) if (!ma.has(k) && deger(y)) out.yalnizB.push({ blok, anahtar: y.key, b: deger(y) });
    }
    return out;
  }

  /* ─── Öneriler ──────────────────────────────────────────── */

  const anaBelge = (id) => String(id).split('::')[0];

  /**
   * DATA'daki tanınan anahtarlar ve kaynaklardaki değerleri.
   * @param p.data DATA metni · p.olgular denetle() olguları (bütün belgeler) · p.belgeler makinenin belgeleri ({ id, tur })
   *   · p.layout layout verisi (JSON) ya da null · p.layoutBelge layout belgesinin kimliği
   * @returns [{ id, alan, ad, blok, anahtar, satir, mevcut: {tr,en,de}, oneri: {tr,en,de} | null, ceviriSatiri: {en,de},
   *   durum, kaynak: { tur, belge, yer, ham, konum, sahip, layoutYolu } | null, not }]
   */
  function oneriler(p) {
    const turu = new Map((p.belgeler || []).map((b) => [b.id, b.tur]));
    const olguTuru = (o) => turu.get(anaBelge(o.belge));
    const olgular = (p.olgular || []).filter((o) => olguTuru(o) && olguTuru(o) !== 'kilavuz');
    const d = DXDataFile.parseData(p.data);
    const cokDilli = d.order.some((ad) => d.blocks[ad].entries.some((e) => e.i18n && Object.keys(e.i18n).length));
    const bomBelge = (p.belgeler || []).find((b) => b.tur === 'bom');
    let plan;
    const ek = { bomBelge: bomBelge ? bomBelge.id : null, plan: () => (plan === undefined ? (plan = p.bom && p.kutuphane ? bakimPlani(p.bom, p.kutuphane) : null) : plan) };
    const out = [];
    for (const blok of d.order) {
      for (const e of d.blocks[blok].entries) {
        if (e.cells) continue; // tablo satırı
        const sk = sade(e.key);
        const birimi = C.etiketBirimi(e.key);
        const alan = ALANLAR.find((a) => (!a.birim || !birimi || birimi === a.birim) && a.bul(sk, blok, birimi));
        if (!alan) continue;
        const satir = satirYap(alan, blok, e, birimi, olgular, olguTuru, p, cokDilli, ek);
        if (satir) out.push(satir);
      }
    }
    return out;
  }

  function satirYap(alan, blok, e, birimi, olgular, olguTuru, p, cokDilli, ek) {
    const ceviri = e.i18n || {};
    const mevcut = { tr: e.value, en: ceviri.en ? ceviri.en.value : '', de: ceviri.de ? ceviri.de.value : '' };
    const ceviriSatiri = { en: ceviri.en ? ceviri.en.line : null, de: ceviri.de ? ceviri.de.line : null };
    const bos = bosMu(e.value);
    const satir = { id: `${blok}|${e.line}`, alan: alan.id, ad: alan.ad, blok, anahtar: e.key, satir: e.line, mevcut, ceviriSatiri,
      oneri: null, durum: 'yok', kaynak: null, not: '' };

    // Kaynak değer
    let sayi = null; // { min, max }
    let metin = null; // { tr, en, de }
    let parca = null; // { tur, parcalar: [{ metin, dilsiz, kodlar }] }
    let bakim = null; // { periyot, isler }
    if (alan.bakim) {
      const per = bakimAnahtari(sade(e.key));
      const plan = ek && ek.plan();
      const grup = per && plan ? plan.find((g) => g.periyot.id === per.id) : null;
      if (grup && grup.isler.length) {
        bakim = grup;
        satir.kaynak = { tur: 'bom', belge: ek.bomBelge, yer: `BOMX kütüphanesi › bakım › ${grup.periyot.ad.tr} (${grup.isler.length} iş)`,
          ham: grup.isler.map((x) => x.tr).join('; '), konum: null, sahip: true };
      }
    } else if (alan.parca) {
      const pd = parcaDegeri(C.gorevBul(sade(e.key)), olgular, olguTuru, p.bom);
      if (pd && pd.parcalar.length) {
        const o = pd.parcalar[0].olgu;
        parca = pd;
        satir.kaynak = { tur: pd.tur, belge: anaBelge(o.belge), yer: pd.parcalar.length === 1 ? o.yer : `${pd.parcalar.length} kalem`,
          ham: pd.parcalar.map((x) => x.metin).join(' · '), konum: o.kaynak || null, sahip: true };
      }
    } else if (alan.layout) {
      const v = layoutDegeri(alan, p.layout);
      if (v) {
        sayi = v.sayi || null;
        metin = v.metin || null;
        satir.kaynak = { tur: 'layout', belge: p.layoutBelge || null, yer: `Layout › ${v.yol.join(' › ')}`, ham: sayi ? aralikYaz(sayi) : metin.tr,
          konum: p.layoutDosya ? { dosya: p.layoutDosya, json: v.yol } : null, sahip: true };
      }
    } else {
      const k = konuDegeri(alan, olgular, olguTuru);
      if (k) {
        const o = k.olgular[0];
        satir.kaynak = { tur: k.tur, belge: anaBelge(o.belge), yer: o.yer, ham: k.olgular.map((x) => x.ham).join(' · '), konum: o.kaynak || null, sahip: k.sahip };
        if (k.belirsiz) {
          satir.durum = 'belirsiz';
          satir.not = 'Sahibi olan belgedeki değerler birbirini tutmuyor';
          return satir;
        }
        if (alan.metin) metin = { tr: k.metinler[0], en: '', de: '' };
        else sayi = k.degerler[0];
      }
    }
    if (!satir.kaynak) {
      if (!bos) return null; // dolu ve karşılaştıracak kaynak yok: söylenecek bir şey yok
      return satir;
    }

    // Önerilen yazım (anahtarın birimine göre: birim anahtardaysa yalnız sayı)
    const birimEki = (dil) => (birimi || !alan.birim ? '' : ` ${alan.birim}`);
    if (sayi) {
      const oneri = { tr: aralikYaz(sayi, 'tr') + birimEki('tr') };
      // Çeviri satırı doluysa (sayı her dilde ayrı yazılmış) o da güncellenir; boşsa TR değer basılır
      for (const dil of DILLER) if (ceviriSatiri[dil] && !bosMu(mevcut[dil])) oneri[dil] = aralikYaz(sayi, dil) + birimEki(dil);
      satir.oneri = oneri;
    } else if (metin) {
      const oneri = { tr: metin.tr };
      let ceviriEksik = false;
      for (const dil of DILLER) {
        if (ceviriSatiri[dil]) {
          if (metin[dil]) oneri[dil] = metin[dil];
          else ceviriEksik = true;
        } else if (cokDilli) ceviriEksik = true;
      }
      satir.oneri = oneri;
      if (ceviriEksik) satir.ceviriEksik = true;
    } else if (parca) {
      const tr = parca.parcalar.map((x) => x.metin).join(', ');
      const oneri = { tr };
      if (parca.parcalar.every((x) => x.dilsiz)) {
        for (const dil of DILLER) if (ceviriSatiri[dil] && !bosMu(mevcut[dil])) oneri[dil] = tr;
      } else if (cokDilli) satir.ceviriEksik = true;
      satir.oneri = oneri;
      // Aynı görevde birden çok parça: hangisinin yazılacağı (ya da hepsi mi) kullanıcının kararı
      if (parca.parcalar.length > 1) satir.coklu = true;
    } else if (bakim) {
      // İşler "; " ile; çeviri: her işin EN / DE karşılığı varsa (kütüphanede aynı sırayla yazılmış)
      const oneri = { tr: bakim.isler.map((x) => x.tr).join('; ') };
      for (const dil of DILLER) {
        if (ceviriSatiri[dil]) {
          if (bakim.isler.every((x) => x[dil])) oneri[dil] = bakim.isler.map((x) => x[dil]).join('; ');
          else satir.ceviriEksik = true;
        } else if (cokDilli) satir.ceviriEksik = true;
      }
      satir.oneri = oneri;
    }

    // Durum
    if (bos) {
      satir.durum = satir.kaynak.sahip ? 'doldur' : 'zayif';
      if (satir.durum === 'doldur' && satir.ceviriEksik) satir.not = 'Çeviri satırı yok ya da kaynakta çevirisi yok: EN / DE elle yazılmalı';
      else if (satir.durum === 'doldur' && satir.coklu) satir.not = 'Bu görevde birden çok parça var: yazılacak olanı seçin';
      return satir;
    }
    if (bakim) {
      // Kılavuzda başka işler de olabilir (makinenin kendi bakımı); yalnız kütüphanedeki işlerin eksiği söylenir ve eklenebilir
      const yazili = sade(e.value);
      const eksik = bakim.isler.filter((x) => !yazili.includes(sade(x.is)));
      if (!eksik.length) {
        satir.durum = 'ayni';
        satir.oneri = null;
        return satir;
      }
      const oneri = { tr: `${bosluk(e.value)}; ${eksik.map((x) => x.tr).join('; ')}` };
      delete satir.ceviriEksik;
      for (const dil of DILLER) {
        if (!ceviriSatiri[dil]) continue;
        if (!bosMu(mevcut[dil]) && eksik.every((x) => x[dil])) oneri[dil] = `${bosluk(mevcut[dil])}; ${eksik.map((x) => x[dil]).join('; ')}`;
        else satir.ceviriEksik = true;
      }
      satir.oneri = oneri;
      satir.durum = 'farkli';
      satir.not = `Kütüphanedeki ${eksik.length} iş kılavuzda yok; öneri onları ekler${satir.ceviriEksik ? ' (EN / DE elle)' : ''}`;
      return satir;
    }
    if (parca) {
      // Kılavuzdaki metinde parça kodu yoksa karşılaştırılamaz (yalnız yazım farkı)
      if (!C.parcaKodlari(String(e.value)).length) {
        satir.durum = 'yazim';
        satir.not = 'Kılavuzda parça kodu yok: parça listesiyle karşılaştırılamadı';
        return satir;
      }
      satir.durum = kodlarOrtusur(e.value, parca.parcalar.flatMap((x) => x.kodlar)) ? 'ayni' : 'farkli';
      if (satir.durum === 'ayni') satir.oneri = null;
      return satir;
    }
    const k = karsilastir(alan, e.value, birimi, sayi, metin);
    satir.durum = k === 'ayni' ? 'ayni' : k === 'yazim' ? 'yazim' : satir.kaynak.sahip ? 'farkli' : 'zayif';
    if (satir.durum === 'yazim') satir.not = 'Yazımı farklı; içindeki değerler çelişmiyor';
    if (satir.durum === 'ayni') satir.oneri = null;
    return satir;
  }

  /** Değerlerin ölçüleri (birim türü + aralık), sıralı imza */
  const olcuImzasi = (s) => C.olculer(String(s)).map((x) => `${x.tur}:${x.min}:${x.max}`).sort().join('|');

  /** 'ayni' | 'farkli' | 'yazim' (metin farklı, içindeki ölçüler çelişmiyor ya da hiç ölçü yok) */
  function karsilastir(alan, deger, birimi, sayi, metin) {
    if (metin && !sayi) {
      if (sade(bosluk(deger)) === sade(metin.tr)) return 'ayni';
      const a = olcuImzasi(deger);
      const b = olcuImzasi(metin.tr);
      if (a && b) return a === b ? 'ayni' : 'farkli';
      return 'yazim';
    }
    return ayniMi(alan, deger, birimi, sayi, metin) ? 'ayni' : 'farkli';
  }

  function ayniMi(alan, deger, birimi, sayi, metin) {
    if (sayi) {
      const tur = alan.birim || null;
      const k = alan.konu ? C.KONU.get(alan.konu) : null;
      const okunan = C.olculer(String(deger), birimi || alan.birim || undefined).filter((x) => !tur || x.tur === tur);
      if (!okunan.length) {
        const n = C.sayi(String(deger));
        return n != null && ayniAralik({ min: n, max: n }, sayi, k ? k.tol : 0);
      }
      return okunan.length === 1 && ayniAralik(okunan[0], sayi, k ? k.tol : (alan.tam ? 0.001 : 0));
    }
    if (metin) return sade(bosluk(deger)) === sade(metin.tr);
    return false;
  }

  /* ─── Yazma ─────────────────────────────────────────────── */

  /** Satırın ":" sonrasını değiştirir (anahtar ve "@en Etiket" olduğu gibi kalır) */
  function satiraYaz(satir, deger) {
    const i = satir.indexOf(':');
    if (i < 0) return satir;
    return `${satir.slice(0, i)}: ${deger}`.replace(/\s+$/, '');
  }

  /**
   * Seçilen önerileri DATA metnine yazar: TR satırı ve önerisi olan çeviri satırları. Satır sonları korunur.
   * @param secilenler oneriler() satırları (yalnız oneri'si olanlar yazılır)
   * @returns { metin, yazilan: sayı }
   */
  function uygula(metin, secilenler) {
    const s = String(metin);
    const eol = s.includes('\r\n') ? '\r\n' : '\n';
    const satirlar = s.split(/\r?\n/);
    let yazilan = 0;
    for (const r of secilenler) {
      if (!r || !r.oneri) continue;
      const yaz = (no, deger) => {
        if (!no || deger == null || !satirlar[no - 1]) return;
        const yeni = satiraYaz(satirlar[no - 1], deger);
        if (yeni !== satirlar[no - 1]) {
          satirlar[no - 1] = yeni;
          yazilan += 1;
        }
      };
      yaz(r.satir, r.oneri.tr);
      for (const dil of DILLER) if (r.oneri[dil] != null) yaz(r.ceviriSatiri && r.ceviriSatiri[dil], r.oneri[dil]);
    }
    return { metin: satirlar.join(eol), yazilan };
  }

  /** Kendiliğinden yazılabilecekler: boş, sahibinden gelen, tek değerli, çevirisi eksik olmayan */
  const yazilabilir = (r) => r.durum === 'doldur' && !!r.oneri && !r.ceviriEksik && !r.coklu;

  return { SAHIPLER, ALANLAR, oneriler, uygula, yazilabilir, bosMu, servisYaz,
    PERIYOTLAR, periyotBul, bakimMaddeleri, kutuphaneDizini, bomKomponentleri, bakimPlani, yedekParcalar, parcaListesiSatiri, YEDEK_SINIFLARI,
    riskBilgileri, fazBolumleri, standartSembol, STANDART_SEMBOLLER,
    ayniModel, modelKardesleri, kunyeFarki, bomFarki, dataFarki, TEKNIK_DOSYA, teknikDosya, teslimPaketi };
});
