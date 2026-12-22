/* Makine kaydının kuralları (ekranı ve uygulamalara bağlantısı kabuk/kayit.js; kaydın biçimi kabuk/makine-cekirdek.js > KAYIT).
   DOM'suz: node araclar/kayit-test.js.
   - FORMLAR: "Yeni…" pencerelerinde seri numarası kutusu → aynı pencerede makinenin bilgisiyle dolan alanlar.
   - BASLAT: makine sayfasından başlatılan belge türünün uygulaması, ekranı ve basılacak düğmeleri.
   Alan ve düğme adları uygulamalardan gelir; biri değişirse burası da değişir (test her adı uygulamanın kaynağında arar). */
(function (root, fabrika) {
  if (typeof module === 'object' && module.exports) module.exports = fabrika(require('./makine-cekirdek.js'));
  else root.DocxKayitCekirdek = fabrika(root.DocxMakineCekirdek);
}(typeof self !== 'undefined' ? self : this, (C) => {
  'use strict';

  const bosluk = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  /* ─── Form alanları ─────────────────────────────────────── */

  /* Seri numarası kutusunun kimliği → { alan kimliği: kimlikteki alan }. Müşterinin iki yazımı vardır:
       musteri: belgeye yazılan tam ad. Bilinmiyorsa boş kalır, yerine kod yazılmaz
       firma:   klasör adına giren kod (en çok 6 harf)
       firmaAd: tam ad, bilinmiyorsa kod (yalnız makine kodları kaydı)
     Bir kimlik birden çok uygulamada olabilir (npSeri: BOMX, LayoutX, P&ID, pnömatik); pencerede olmayan alan atlanır. */
  const FORMLAR = {
    npSeri: { npMusteri: 'musteri', npModel: 'model', npTip: 'tamAd' },
    nwSeri: { nwMusteri: 'musteri', nwModel: 'model', nwTeslim: 'teslim', nwYil: 'yil' },
    npNo: { npCu: 'firma', npMo: 'model' },
    nuNo: { nuCu: 'musteri' },
    lnNo: { lnCu: 'firma', lnMo: 'model' },
    mlSeri: { mlFirma: 'firmaAd', mlModel: 'model' },
    ySeri: { yFirma: 'firma', yModel: 'aile', yBoy: 'boy' },
    // Makine kaydı penceresinin kendisi (kabuk/kayit.js)
    kySeri: { kyMusteri: 'musteri', kyFirma: 'firma', kyModel: 'model', kyYil: 'yil', kyTeslim: 'teslim', kyTamAd: 'tamAd' }
  };
  /* Aynı form var olan kaydı düzenlerken de kullanılıyor: dolu alanın üzerine yazılmaz */
  const YALNIZ_BOS = new Set(['mlSeri']);
  /* DocumentX'te seri kutusu yoktur: proje adı "<seri>-<FİRMA>-<MODEL>" tek kutuya yazılır */
  const AD_KUTUSU = 'npName';

  /** Yazılan seri numarası (boşluk ve tire atılır); 7 rakam değilse '' */
  function seriOku(metin) {
    const s = String(metin == null ? '' : metin).replace(/[\s-]/g, '');
    return /^[0-9]{7}$/.test(s) ? s : '';
  }

  const DUZENLI = /[.*+?^${}()|[\]\\]/g;
  /**
   * Model adı, seçeneklerdeki aile adlarından biriyle (en uzunuyla) başlıyorsa ikiye ayrılır:
   * "KBN 1B 1200" → { aile: 'kbn1b', boy: '1200' }. Uyan yoksa null.
   * secenekler: [{ deger, ad }]; ad "KBN 1B · 1 bölmeli kabin" olabilir (KUTU), noktanın solu aile adıdır
   */
  function aileAyir(model, secenekler) {
    const m = bosluk(model);
    const liste = (secenekler || []).map((s) => ({ deger: s.deger, ad: bosluk(String(s.ad || '').split('·')[0]) })).filter((s) => s.ad)
      .sort((a, b) => b.ad.length - a.ad.length);
    for (const s of liste) {
      const ad = s.ad.split(' ').map((p) => p.replace(DUZENLI, '\\$&')).join('\\s*');
      const e = new RegExp(`^${ad}(?![a-zçğıöşü])\\s*-?\\s*(.*)$`, 'iu').exec(m);
      if (e) return { aile: s.deger, boy: e[1] };
    }
    return null;
  }

  /** Kimliğin (C.kimlik) bir form alanına yazılacak hâli; bilinmiyorsa ''. secenekler: açılır listenin seçenekleri */
  function alanDegeri(kimlik, alan, secenekler) {
    const k = kimlik || {};
    if (alan === 'firmaAd') return bosluk(k.musteri || k.firma);
    if (alan === 'aile' || alan === 'boy') {
      const a = aileAyir(k.model, secenekler);
      return a ? a[alan] : '';
    }
    return bosluk(k[alan]);
  }

  /** DocumentX proje adı: "<seri>-<FİRMA>-<MODEL>"; firma ya da model bilinmiyorsa '' */
  function projeAdi(kimlik) {
    const k = kimlik || {};
    const firma = C.firmaKodu(k.firma || k.musteri);
    const model = bosluk(k.model);
    return k.seri && firma && model ? `${k.seri}-${firma}-${model}` : '';
  }

  /* ─── Doldurma ──────────────────────────────────────────── */

  /**
   * Alanları doldurur ve kimin yazdığını izler: kullanıcının yazdığı alana dokunulmaz; seri numarası değişince ya da
   * silinince doldurulanlar programın kendi değerine döner. Pencere kapanıp yeniden açılınca aynı alanlar boşalmış olabilir
   * (makine kodları formu sabittir): boş alan her zaman yeniden doldurulur.
   * olay(alan, tur): alana yazıldıktan sonra programa haber ('input' | 'change')
   */
  function doldurucu(olay) {
    const durum = new WeakMap(); // alan → { elle, yazdi, ilk }
    const al = (a) => {
      if (!durum.has(a)) durum.set(a, { elle: false, yazdi: null, ilk: '' });
      return durum.get(a);
    };
    const bosMu = (a) => bosluk(a.value) === '';
    const elleMi = (a) => al(a).elle && !bosMu(a);
    const listeMi = (a) => String(a.tagName || '').toUpperCase() === 'SELECT';
    const secenekler = (a) => [...(a.options || [])].map((o) => ({ deger: o.value, ad: o.text }));

    function koy(a, deger) {
      if (a.value === deger) return;
      a.value = deger;
      olay(a, 'input');
      olay(a, 'change');
    }

    function yaz(a, deger) {
      const d = al(a);
      d.elle = false;
      if (d.yazdi === null || a.value !== d.yazdi) d.ilk = a.value; // program arada kendi değerini yazmış olabilir
      koy(a, deger);
      d.yazdi = a.value; // program yazarken düzeltebilir (firma kodu)
    }

    function geriAl(a) {
      const d = al(a);
      if (!elleMi(a) && d.yazdi !== null && a.value === d.yazdi) koy(a, d.ilk);
      d.yazdi = null;
    }

    return {
      /** Kullanıcı alana kendisi yazdı */
      elle(a) { al(a).elle = true; },
      /**
       * tablo: FORMLAR'ın satırı · bul(kimlik) → alan ya da null · kimlik: makinenin bilgisi, null: makine bilinmiyor
       * yalnizBos: programın dolu alanına dokunulmaz (YALNIZ_BOS). Döner: doldurulan alan sayısı
       */
      doldur(tablo, bul, kimlik, yalnizBos) {
        let n = 0;
        const adlar = Object.keys(tablo);
        // Boy, aile listesinin seçeneklerine göre ayrılır; liste aynı penceredeki açılır kutudur
        const aile = adlar.map((ad) => (tablo[ad] === 'aile' ? bul(ad) : null)).find(Boolean) || null;
        for (const ad of adlar) {
          const a = bul(ad);
          if (!a || listeMi(a) !== (tablo[ad] === 'aile')) continue; // P&ID'de npTip makine tipi listesidir, makinenin adı değil
          if (!kimlik) { geriAl(a); continue; }
          if (elleMi(a)) continue;
          if (yalnizBos && !bosMu(a) && a.value !== al(a).yazdi) continue;
          const deger = alanDegeri(kimlik, tablo[ad], aile ? secenekler(aile) : null);
          if (deger) { yaz(a, deger); n += 1; continue; }
          // Bilinmeyen bilgi: alan programın değerinde kalır; yalnız başka müşterinin adı kalmaz (benzer belgeden kopyada)
          geriAl(a);
          if (tablo[ad] === 'musteri' && kimlik.firma && !bosMu(a) && C.firmaKodu(a.value) !== kimlik.firma) yaz(a, '');
        }
        return n;
      }
    };
  }

  /* ─── Belge başlatma ────────────────────────────────────── */

  /* Belge türü → uygulama, açılacak ekran (kabuk.js > belgeAc hedefi) ve basılacak düğmeler. adimlar sondan başa denenir:
     sondaki (yeni belge) düğmesi ekrandaysa ona, değilse bir öncekine basılır (uygulama başka sekmede ya da açık belgede
     kalmış olabilir).
       alan:  açılan pencerenin seri numarası kutusu · odak: doldurunca odaklanacak alan; yoksa ilk boş alan
       hazir: bu öğe ekrana gelmeden (ve "okunuyor…" yazarken) yeni belge düğmesine basılmaz: liste daha okunmamıştır.
              Uygulamanın Toplu PDF kancası (DocxPdf.hazir) varsa o da beklenir
       ic:    program sayfanın içindeki çerçevededir
       ara:   düğmeye yeniden basmadan önce beklenen süre: penceresini veri okuyup açan uygulamada uzun (iki pencere açılmasın)
       sure:  en çok bu kadar beklenir (DocumentX'te klasör seçilmesi gerekebilir) */
  const PROJELER = '.home-tab[data-home-tab="projects"]';
  const LISTE = '#projectList > *';
  const BASLAT = {
    layout: { uygulama: 'layoutx', hedef: {}, adimlar: [PROJELER, '#btnNewProject'], hazir: LISTE, alan: 'npSeri', ara: 9000 },
    pid: { uygulama: 'ppx', hedef: { hash: '#ac=pid' }, adimlar: [PROJELER, '#btnNewProject'], hazir: LISTE, alan: 'npSeri' },
    pnomatik: { uygulama: 'ppx', hedef: { hash: '#ac=pnomatik' }, adimlar: [PROJELER, '#btnNewProject'], hazir: LISTE, alan: 'npSeri' },
    kodlar: { uygulama: 'ppx', hedef: { hash: '#ac=pid' }, adimlar: ['.home-tab[data-home-tab="machines"]', '#mlNew'], hazir: LISTE, alan: 'mlSeri' },
    bom: { uygulama: 'bomx', hedef: {}, adimlar: [PROJELER, '#btnNewProject'], alan: 'npSeri', ara: 9000 },
    pano: { uygulama: 'electricx', hedef: { hash: '#kutu' }, ic: 'iframe.acik[data-program="kutu"]', adimlar: ['#geri', '#btnYeni'], alan: 'ySeri', odak: 'yPano' },
    risk: { uygulama: 'rax', hedef: {}, adimlar: ['#btnNewProject'], alan: 'npNo' },
    lvd: { uygulama: 'rax', hedef: {}, adimlar: ['#btnLvdHome', '#lvdNew'], hazir: '#lvdCards > *', alan: 'lnNo', ara: 9000 },
    kilavuz: { uygulama: 'documentx', hedef: {}, adimlar: ['.np-btn'], hazir: '#workspaceName:not(:empty)', alan: AD_KUTUSU, odak: 'npModel', sure: 180000 },
    garanti: { uygulama: 'warrantyx', hedef: { hash: '#/' }, adimlar: ['#btnNew'], hazir: '.home-tab.active[data-tab="belgeler"]', alan: 'nwSeri' },
    ce: { uygulama: 'warrantyx', hedef: { hash: '#/ce' }, adimlar: ['#btnNew'], hazir: '.home-tab.active[data-tab="ce"]', alan: 'nwSeri' }
  };

  return { FORMLAR, YALNIZ_BOS, AD_KUTUSU, BASLAT, seriOku, aileAyir, alanDegeri, projeAdi, doldurucu };
}));
