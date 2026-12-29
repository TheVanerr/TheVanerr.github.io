/* DOCX Makine sayfasının çekirdeği: uygulamaların veri yollarından seri numarasını ve belge türünü çıkarır, belgeleri
   makineye göre toplar. Tarayıcıya bağlı değildir; Node testi aynı kodu çalıştırır (araclar/makine-test.js).
   Makine = 7 haneli seri numarası. Uygulamalar proje klasörünü "<seri>-<FİRMA>-<MODEL>" diye adlandırır; seri yalnız
   dosya adındaysa (garanti, CE, makine kodları) model ve firma dosyanın içinden okunur (yalnız bu cihazdaki kopyadan).
   Makine kaydı (docx-veri/docx/makineler/<seri>.json) varsa kimlik oradan gelir; kayıt belge sayılmaz (aşağıda KAYIT).
   Standart paketin belgeleri makine listesine girmez (aşağıda PAKET).
   Yeni belge türü: TURLER + KURALLAR. Açılış biçimi (ac) kabuk/kabuk.js > belgeAc'ta uygulanır:
     arama: uygulama adresine eklenen sorgu (?…) · hash: eklenen adres parçası (#…)
     dx: DocumentX kılavuzu (son açılan kılavuz olarak yazılır) · pdf: dosya yeni sekmede açılır */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.DocxMakineCekirdek = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ─── Belge türleri: makine sayfasında bu gruplarla, bu sırayla ── */

  const GRUPLAR = ['Mühendislik', 'Doküman', 'Belge'];
  /* pdf: belgenin PDF adındaki İngilizce adı; bütün uygulamalarda PDF "<seri>-<FİRMA>-<MODEL> <pdf>.pdf" (dil, rev eki yok).
     Uygulamaların PDF düğmeleri de bu adı kullanır; biri değişirse uygulamadakini de değiştir.
     pdfSayfa: Toplu PDF'in belgeyi ürettiği uygulama sayfası (kabuk/toplu-pdf.js gizli çerçevede ?docx-pdf=1 ile açar,
     sayfanın window.DocxPdf kancasını çağırır). Yoksa (pdfYok: nedeni) Toplu PDF o belgeyi üretemez. */
  const TURLER = [
    { id: 'layout', ad: 'Layout paftası', kisa: 'Layout', uygulama: 'layoutx', grup: 'Mühendislik', pdf: 'INSTALLATION LAYOUT',
      pdfSayfa: 'apps/layoutx/index.html' },
    { id: 'pid', ad: 'P&ID diyagramı', kisa: 'P&ID', uygulama: 'ppx', grup: 'Mühendislik', pdf: 'P&ID DIAGRAM',
      pdfSayfa: 'apps/ppx/P-IDX/P&ID/codes/cizim.html' },
    { id: 'pnomatik', ad: 'Pnömatik diyagram', kisa: 'Pnömatik', uygulama: 'ppx', grup: 'Mühendislik', pdf: 'PNEUMATIC DIAGRAM',
      pdfSayfa: 'apps/ppx/PNOMATIKX/PNOMATIK/codes/cizim.html' },
    { id: 'kodlar', ad: 'Makine kodları', kisa: 'Kodlar', uygulama: 'ppx', grup: 'Mühendislik' },
    { id: 'bom', ad: 'Malzeme listesi (BOM)', kisa: 'BOM', uygulama: 'bomx', grup: 'Mühendislik', pdf: 'BILL OF MATERIALS',
      pdfSayfa: 'apps/bomx/index.html' },
    { id: 'pano', ad: 'Pano malzeme listesi', kisa: 'Pano', uygulama: 'electricx', grup: 'Mühendislik', pdf: 'ELECTRICAL PANEL PARTS LIST',
      pdfSayfa: 'apps/electricx/KUTU/index.html' },
    { id: 'etiket', ad: 'Pano etiketi', kisa: 'Etiket', uygulama: 'electricx', grup: 'Mühendislik', pdf: 'ELECTRICAL PANEL LABEL',
      pdfSayfa: 'apps/electricx/ETIKET/index.html' },
    { id: 'sema', ad: 'Elektrik şeması', kisa: 'Şema', uygulama: 'electricx', grup: 'Mühendislik', pdf: 'ELECTRICAL SCHEMATIC',
      pdfSayfa: 'apps/electricx/SEMA/index.html' },
    { id: 'risk', ad: 'Risk analizi', kisa: 'Risk', uygulama: 'rax', grup: 'Doküman', pdf: 'RISK ASSESSMENT REPORT',
      pdfSayfa: 'apps/rax/app/index.html' },
    { id: 'lvd', ad: 'LVD test raporu', kisa: 'LVD', uygulama: 'rax', grup: 'Doküman', pdf: 'LVD TEST REPORT',
      pdfSayfa: 'apps/rax/app/index.html' },
    { id: 'kilavuz', ad: 'Kullanım kılavuzu', kisa: 'Kılavuz', uygulama: 'documentx', grup: 'Doküman', pdf: 'USER MANUAL',
      pdfSayfa: 'apps/documentx/codes/index.html' },
    { id: 'garanti', ad: 'Garanti belgesi', kisa: 'Garanti', uygulama: 'warrantyx', grup: 'Belge', pdf: 'WARRANTY CERTIFICATE',
      pdfSayfa: 'apps/warrantyx/index.html' },
    { id: 'ce', ad: 'CE uygunluk beyanı', kisa: 'CE', uygulama: 'warrantyx', grup: 'Belge', pdf: 'EC DECLARATION OF CONFORMITY',
      pdfSayfa: 'apps/warrantyx/index.html' }
  ];
  const TUR = new Map(TURLER.map((t, i) => [t.id, Object.assign({ sira: i }, t)]));

  /* ─── Yol kuralları: uygulamanın veri deposundaki yol → belge ──
     desen: ilk grup belgenin adı (klasör ya da dosya adı). coz: farklı biçim (anahtar ≠ ad).
     adYok: adda yalnız seri var, makinenin adı (model, firma) bu belgeden okunmaz.
     icerik: dosyanın içinde model ve firma yazar (bu cihazdaki kopyadan okunur).
     seriIcerik: klasör adında seri yoksa seri (ve adIcerik ile model, firma) dosyanın içinden okunur.
     sonEk: klasör adının sonundaki sıra eki (-01) model değildir.
     yan: belgenin PDF'e giren yan dosyası (ilk grup yine belgenin adı). Değişince belge değişmiş olur ama tek başına belge
     değildir: yalnız belgesi varsa dosyalarına eklenir. */

  const enc = encodeURIComponent;
  const KURALLAR = [
    { uygulama: 'bomx', tur: 'bom', desen: /^BOM\/projeler\/([^/]+)\/proje\.json$/,
      ac: (ad) => ({ arama: `?proje=${enc(ad)}` }) },
    // P&PX giriş ekranı adres parçasındaki #ac=… ile programa geçer (apps/ppx/ortak/ppx-boot.js; web sürümünde de)
    // Antet (kontrol, onay, revizyon, tarih) çizimin yanındaki proje.json'dadır
    { uygulama: 'ppx', tur: 'pid', desen: /^P&ID\/projects\/([^/]+)\/pid\/cizim\.json$/, yan: /^P&ID\/projects\/([^/]+)\/proje\.json$/,
      ac: (ad) => ({ hash: `#ac=pid&proje=${enc(ad)}` }) },
    { uygulama: 'ppx', tur: 'pnomatik', desen: /^PNOMATIK\/projects\/([^/]+)\/pnomatik\/cizim\.json$/, yan: /^PNOMATIK\/projects\/([^/]+)\/proje\.json$/,
      ac: (ad) => ({ hash: `#ac=pnomatik&proje=${enc(ad)}` }) },
    { uygulama: 'ppx', tur: 'kodlar', desen: /^ML\/kayitlar\/([^/]+)\.json$/, adYok: true, icerik: true,
      ac: (ad) => ({ hash: `#ac=pid&makine=${enc(ad)}` }) },
    { uygulama: 'rax', tur: 'risk', desen: /^projects\/([^/_.][^/]*)\/[^/]+\.md$/i,
      ac: (ad) => ({ arama: `?ac=${enc(`projects/${ad}`)}` }) },
    // Model şablonundan üretilen rapor: models/<aile>/<model>/raporlar/<rapor>/ (aile alt modelsizse models/<aile>/raporlar/)
    { uygulama: 'rax', tur: 'risk', desen: /^(models\/(?:[^/]+\/){1,2}raporlar\/([^/_.][^/]*))\/[^/]+\.md$/i,
      coz: (m) => ({ ad: m[2], anahtar: m[1] }), ac: (ad, anahtar) => ({ arama: `?ac=${enc(anahtar)}` }) },
    { uygulama: 'rax', tur: 'lvd', desen: /^lvd\/([^/_.][^/]*)\/lvd\.md$/, sonEk: true,
      ac: (ad) => ({ arama: `?lvd=${enc(`lvd/${ad}`)}` }) },
    { uygulama: 'warrantyx', tur: 'garanti', desen: /^belgeler\/([^/]+)\.json$/, adYok: true, icerik: true,
      ac: (ad) => ({ hash: `#/belge/${enc(ad)}` }) },
    { uygulama: 'warrantyx', tur: 'ce', desen: /^ce\/([^/]+)\.json$/, adYok: true, icerik: true,
      ac: (ad) => ({ hash: `#/ce/${enc(ad)}` }) },
    // Pano: proje klasöründeki herhangi bir dosya (proje.json olmayabilir)
    { uygulama: 'electricx', tur: 'pano', desen: /^KUTU\/projeler\/([^/]+)\/.+$/,
      ac: (ad) => ({ hash: `#kutu/p/${enc(ad)}` }) },
    // Pano etiketi: #p/<ad> projeyi açar (ad .panoetiket ekiyle de olur)
    { uygulama: 'electricx', tur: 'etiket', desen: /^ETIKET\/projeler\/([^/]+)\.json$/,
      ac: (ad) => ({ hash: `#etiket/p/${enc(ad)}` }) },
    // Şema Çeviri projesi: klasördeki herhangi bir dosya (kaynak, çıktılar, sürümler; proje.json olmayabilir)
    { uygulama: 'electricx', tur: 'sema', desen: /^SEMA\/projeler\/([^/]+)\/.+$/,
      ac: (ad) => ({ hash: `#sema/p/${enc(ad)}` }) },
    // Layout klasörü bazen yalnız modelle adlanır ("KBN 2B 1650"); makinenin serisi o zaman dosyadaki makine.seri_no
    { uygulama: 'layoutx', tur: 'layout', desen: /^projects\/([^/]+)\/[^/]*-layout-veri\.json$/,
      seriIcerik: (v) => v && v.makine && v.makine.seri_no,
      adIcerik: (v) => ({ model: v && v.makine ? v.makine.model : '', firma: v && v.makine ? v.makine.musteri : '' }),
      ac: (ad) => ({ arama: `?p=${enc(ad)}` }) },
    // DocumentX: bilgisayardaki klasörün projects/ altındaki proje klasörleri (makine sayfası "projects/<ad>/" yazar)
    { uygulama: 'documentx', tur: 'kilavuz', desen: /^projects\/([^/_.][^/]*)\/$/,
      ac: (ad) => ({ dx: `proje:${ad}` }) }
  ];
  const UYGULAMA_KURALLARI = new Map();
  for (const k of KURALLAR) {
    if (!UYGULAMA_KURALLARI.has(k.uygulama)) UYGULAMA_KURALLARI.set(k.uygulama, []);
    UYGULAMA_KURALLARI.get(k.uygulama).push(k);
  }

  /* ─── Ad çözme ─────────────────────────────────────────── */

  /** Addaki 7 haneli seri numarası (başka rakama bitişik olmayan); yoksa null */
  function seriBul(ad) {
    const m = String(ad || '').match(/(?:^|[^0-9])([0-9]{7})(?![0-9])/);
    return m ? m[1] : null;
  }

  const bosluk = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  /** Firma kodu (klasör ve PDF adlarındaki FİRMA): büyük harf, Türkçe harf İngilizce harfe, yalnız harf ve rakam,
      en çok 6 karakter ("ORNEKFIRMA GmbH" → "ORNEKF", "Örnekçi" → "ORNEKC"). Uygulamaların yeni proje adları da bu kuralla. */
  const FIRMA_HARF = { 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'Â': 'A', 'Î': 'I', 'Û': 'U' };
  const FIRMA_EN = 6;
  function firmaKodu(s) {
    return String(s == null ? '' : s).toLocaleUpperCase('tr-TR')
      .replace(/[ÇĞİÖŞÜÂÎÛ]/g, (c) => FIRMA_HARF[c]).replace(/[^A-Z0-9]/g, '').slice(0, FIRMA_EN);
  }

  /** Standart paketin adı: makinenin modeli ("KBN 1B P OTO 1350"), seri numarası ve firma taşımaz. Paketin klasörleri bu adı
      taşır; tanımı olmayan ad (yalnız modelle adlanmış başka klasör) paket sayılmaz (topla) */
  const PAKET_ADI = /^[A-ZÇĞİÖŞÜ]{2,}(?: [A-ZÇĞİÖŞÜ0-9]+)+$/;

  /** "<seri>-<FİRMA>-<MODEL>" → { firma, model }; biçim farklıysa boş */
  function adCoz(ad, sonEk) {
    const m = String(ad || '').match(/^\s*[0-9]{7}\s*-\s*([^-]+?)\s*-\s*(.+?)\s*$/);
    if (!m) return { firma: '', model: '' };
    let model = m[2];
    if (sonEk) model = model.replace(/\s*-\s*[0-9]{1,2}$/, '');
    return { firma: bosluk(m[1]), model: bosluk(model) };
  }

  /** Belge dosyasının içi (garanti, CE, makine kodları) → { firma, model } */
  function icerikCoz(veri) {
    if (!veri || typeof veri !== 'object') return null;
    const metin = (v) => (typeof v === 'string' ? bosluk(v) : '');
    const model = metin(veri.model);
    const firma = metin(veri.musteri) || metin(veri.firma);
    return model || firma ? { model, firma } : null;
  }

  const metinOf = (v) => (typeof v === 'string' ? bosluk(v) : '');

  /** Uygulamanın yolu bir belgeyse { tur, ad, anahtar, seri, firma, model, adYok, icerik, ac }; değilse null.
      icerik: dosyanın içi (JSON); adında seri olmayan seriIcerik kuralında seri buradan okunur.
      Klasörün adı paket adı olabiliyorsa paket: true, seri paketin adıdır (paket mi, topla tanımına bakar).
      Belgenin yan dosyasıysa { tur, ad, anahtar, yan: true } */
  function eslestir(uygulama, yol, icerik) {
    const kurallar = UYGULAMA_KURALLARI.get(uygulama);
    if (!kurallar || typeof yol !== 'string') return null;
    for (const k of kurallar) {
      const m = yol.match(k.desen);
      if (!m) {
        const y = k.yan && yol.match(k.yan);
        if (y) return { uygulama, tur: k.tur, ad: y[1], anahtar: y[1], yan: true };
        continue;
      }
      const c = k.coz ? k.coz(m) : { ad: m[1], anahtar: m[1] };
      let seri = seriBul(c.ad);
      let isim = null;
      if (!seri && k.seriIcerik) {
        if (!icerik) return null;
        seri = seriBul(metinOf(String(k.seriIcerik(icerik) || '')));
        const a = seri && k.adIcerik ? k.adIcerik(icerik) || {} : {};
        if (seri) isim = { firma: metinOf(a.firma), model: metinOf(a.model) };
      }
      const paket = !seri;
      if (paket) {
        if (k.coz || k.adYok || !PAKET_ADI.test(c.ad)) return null;
        seri = c.ad;
        isim = { firma: '', model: '' };
      }
      if (!isim) isim = k.adYok ? { firma: '', model: '' } : adCoz(c.ad, k.sonEk);
      return {
        uygulama,
        tur: k.tur,
        ad: c.ad,
        anahtar: c.anahtar,
        seri,
        firma: isim.firma,
        model: isim.model,
        adYok: !!k.adYok,
        icerik: !!k.icerik,
        ac: k.ac(c.ad, c.anahtar),
        ...(paket ? { paket: true } : {})
      };
    }
    return null;
  }

  /** Yol bir belgenin yan dosyası mı (P&ID'nin anteti) */
  const yanMi = (uygulama, yol) => !!(eslestir(uygulama, yol) || {}).yan;

  /** Yolun adında seri yok ama seri dosyanın içinden okunabilir (seriIcerik kuralı): içerik okunmadan belge sayılamaz */
  function seriIcerikGerekir(uygulama, yol) {
    const kurallar = UYGULAMA_KURALLARI.get(uygulama);
    if (!kurallar || typeof yol !== 'string') return false;
    for (const k of kurallar) {
      const m = yol.match(k.desen);
      if (!m) continue;
      const c = k.coz ? k.coz(m) : { ad: m[1] };
      return !!k.seriIcerik && !seriBul(c.ad);
    }
    return false;
  }

  /** Yolun içeriği okunmalı mı: makine adı için (küçük kayıt dosyaları) ya da seri yalnız içindeyse */
  function icerikOkunur(uygulama, yol) {
    if (seriIcerikGerekir(uygulama, yol)) return true;
    const e = eslestir(uygulama, yol);
    return !!(e && e.icerik);
  }

  /* ─── Makine kaydı: makinenin kimliği tek yerde ───────────
     docx-veri/docx/makineler/<seri>.json; "Yeni makine" ve Künye sekmesi yazar (kabuk/kayit.js). Yalnız kimlik bilgisi:
     elektrik, ölçü gibi değerlerin sahibi kendi belgesidir. Kayıt belge değildir (makine.belgeler'e girmez, sayılmaz,
     onaylanmaz) ama denetimde kimliğin sahibidir. Kaydı olmayan makine belgelerinden okunur; kaydı olup belgesi olmayan
     makine de listededir. */
  const KAYIT = { id: 'kayit', ad: 'Makine kaydı', kisa: 'Kayıt', uygulama: 'docx', grup: '' };
  TUR.set(KAYIT.id, Object.assign({ sira: -1 }, KAYIT));
  const KAYIT_SURUM = 1;
  const KAYIT_DESENI = /^makineler\/([0-9]{7})\.json$/;
  const KAYIT_ALANLARI = ['musteri', 'firma', 'model', 'tamAd', 'yil', 'teslim'];
  const kayitYolu = (seri) => `makineler/${seri}.json`;
  /** Yol bir makine kaydıysa seri numarası, değilse null */
  function kayitSerisi(uygulama, yol) {
    const m = uygulama === KAYIT.uygulama ? KAYIT_DESENI.exec(String(yol || '')) : null;
    return m ? m[1] : null;
  }
  const tarihMi = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

  /** Dosyanın içi (JSON nesnesi) → { seri, musteri, firma, model, tamAd, yil, teslim[, paket], guncelleme }; kayıt değilse null.
      seri dosya adından; firma kodu kurala göre düzelir (yazılmamışsa müşteri adından). paket: makineye tanımlanan standart
      paketin adı (kabuk/paket.js yazar; yalnız varsa) */
  function kayitCoz(veri, seri) {
    if (!veri || typeof veri !== 'object' || Array.isArray(veri)) return null;
    const al = (a) => bosluk(typeof veri[a] === 'string' || typeof veri[a] === 'number' ? veri[a] : '');
    const k = { seri: String(seri || al('seri')) };
    for (const a of KAYIT_ALANLARI) k[a] = al(a);
    k.firma = firmaKodu(k.firma || k.musteri);
    if (!/^\d{4}$/.test(k.yil)) k.yil = '';
    if (!tarihMi(k.teslim)) k.teslim = '';
    if (PAKET_ADI.test(al('paket'))) k.paket = al('paket');
    // Sipariş sayfasından açılan makine (apps/warrantyx/siparis): 'bekliyor' → doğrulanınca 'dogrulandi' (kabuk/paket.js)
    if (['bekliyor', 'dogrulandi'].includes(al('siparis'))) {
      k.siparis = al('siparis');
      // Siparişi açan hesap ve oradan oluşan belgeler: o hesap yalnız bunları görür
      for (const a of ['siparisAcan', 'siparisBelge']) if (al(a)) k[a] = al(a);
    }
    k.guncelleme = al('guncelleme');
    return k;
  }

  /** Kaydın dosyadaki hâli: alan sırası sabit, satır sonu LF (git'te yalnız değişen satır görünür) */
  function kayitMetni(kayit) {
    const k = kayitCoz(kayit, kayit.seri);
    return `${JSON.stringify(Object.assign({ surum: KAYIT_SURUM }, k), null, 2)}\n`;
  }

  /** Kaydedilemeyecek alanlar: { alan: neden }; boşsa kayıt tamam */
  function kayitHatalari(kayit) {
    const k = kayit || {};
    const h = {};
    if (!/^[0-9]{7}$/.test(String(k.seri || ''))) h.seri = 'Seri numarası 7 rakamdır.';
    if (!bosluk(k.musteri)) h.musteri = 'Müşteri adını yazın.';
    else if (!firmaKodu(k.firma || k.musteri)) h.firma = 'Firma kodu en az bir harf ya da rakam olmalı.';
    if (!bosluk(k.model)) h.model = 'Modeli yazın.';
    else if (/[\\/:*?"<>|]/.test(k.model)) h.model = 'Model klasör adına girer: \\ / : * ? " < > | kullanılamaz.';
    if (bosluk(k.yil) && !/^(19|20)\d{2}$/.test(bosluk(k.yil))) h.yil = 'Yıl 4 rakamdır.';
    if (bosluk(k.teslim) && !tarihMi(bosluk(k.teslim))) h.teslim = 'Tarih okunamadı.';
    return h;
  }

  /* ─── Standart paket: standart makinenin hazır belge seti ──
     Paket bir makine gibi durur ama seri numarası yoktur: klasörlerinin ve sayfasının adı makinenin modelidir (PAKET_ADI,
     ör. "KBN 1B P OTO 1350"; markalı sürümde sonunda marka), müşterisi PAKET_MUSTERI. Belgelerin seri numarası yazan yerinde
     modelin tireli hâli durur (paketKodu, "KBN-1B-P-OTO-1350"): tanımlanırken makinenin seri numarası olur. Belgeleri
     uygulamaların kendi klasörlerindedir ve orada düzenlenir; makine listesinde, aramada ve sayılarda görünmez, yalnız kendi
     sayfası vardır. Tanımı docx-veri/docx/paketler/<ad>.json. Makineye tanımlanması: kabuk/paket.js, paket-cekirdek.js. */
  const PAKET_MUSTERI = 'STANDART PAKET';
  const PAKET_DESENI = /^paketler\/([^/]+)\.json$/;
  /** Yol bir paketin tanımıysa paketin adı, değilse null */
  function paketTanimi(uygulama, yol) {
    const m = uygulama === KAYIT.uygulama ? PAKET_DESENI.exec(String(yol || '')) : null;
    return m && PAKET_ADI.test(m[1]) ? m[1] : null;
  }
  /** Listedeki makine bir standart paket mi: seri numarası yerinde paketin adı durur */
  const paketMi = (m) => !!m && PAKET_ADI.test(m.seri);
  /** Paketin belgelerinde seri numarası yerinde yazan: adının tireli hâli */
  const paketKodu = (ad) => String(ad).replace(/ /g, '-');

  /** Paketin tanımı (dosyanın içi, paketin adı) → { ad, model, tarih, yil, sapma, kabul: [model eki], marka, firmalar: [firma kodu], anlatir }; okunamıyorsa null.
      tarih, yil: paketin belgelerinde yazan (tanımlanırken makineninkiyle değişir) · sapma: CE belgesindeki standart sapmaları
      kabul: modelde bulunması paketi değiştirmeyen ekler (NS) · marka, firmalar: makinenin başka markayla satılan sürümü ve
      o sürümü alan müşterilerin firma kodları (markanın kendisi yazılmasa da sayılır); marka boşsa paket herkes içindir · anlatir: belgelerin hangi donanımı anlattığı (pencerede yazar) */
  function paketCoz(veri, ad) {
    if (!veri || typeof veri !== 'object' || Array.isArray(veri)) return null;
    const al = (a) => bosluk(typeof veri[a] === 'string' || typeof veri[a] === 'number' ? veri[a] : '');
    const p = { ad: String(ad), model: al('model'), tarih: al('tarih'), yil: al('yil'), sapma: al('sapma'), anlatir: al('anlatir') };
    p.kabul = (Array.isArray(veri.kabul) ? veri.kabul : []).map((x) => bosluk(x).toLocaleUpperCase('tr')).filter(Boolean);
    p.marka = al('marka').toLocaleUpperCase('tr');
    p.firmalar = p.marka ? [p.marka, ...(Array.isArray(veri.firmalar) ? veri.firmalar : [])].map(firmaKodu).filter(Boolean) : [];
    return p.model && tarihMi(p.tarih) && /^\d{4}$/.test(p.yil) ? p : null;
  }

  /** topla'nın çıktısı ikiye ayrılır: gerçek makineler ve paketler (m.paket: tanımı; okunamıyorsa null) */
  function paketleriAyir(hepsi) {
    return { makineler: hepsi.filter((m) => !paketMi(m)), paketler: hepsi.filter(paketMi).sort((a, b) => a.seri.localeCompare(b.seri, 'tr', { numeric: true })) };
  }

  /** Müşterinin tam adı, belgelerdeki yazımlardan: firma koduna uyanların en çok yazılanı. Yalnız kod biliniyorsa ''
      (kod, belgeye yazılacak ad değildir) */
  function tamAdSec(adlar, firma) {
    return oyla(adlar.map(bosluk).filter((a) => a && a !== firma && (!firma || firmaKodu(a) === firma)));
  }

  /**
   * Makinenin kimliği: kaydı varsa kayıt; yoksa belgelerinden çıkan bilgi (kayıt penceresi ve uygulamaların "Yeni…"
   * pencereleri bununla dolar). olgular: denetimin olguları (kabuk/denetim-belgeler.js), verilmezse yalnız listedeki bilgi.
   * @returns kayıtla aynı alanlar; bilinmeyen alan ''
   */
  function kimlik(m, olgular) {
    if (m.kayit) return Object.assign({}, m.kayit);
    const l = (konu) => (olgular || []).filter((o) => o.konu === konu && !(o.kaynak && o.kaynak.klasor) && !String(o.belge).includes('::'));
    const yillar = l('yil').filter((o) => Array.isArray(o.degerler) && o.degerler.length);
    const yil = ['ce', 'garanti', 'risk'].map((t) => yillar.find((o) => String(o.belge).split('|')[1] === t)).find(Boolean) || yillar[0];
    return {
      seri: m.seri,
      musteri: m.musteri || tamAdSec(l('musteri').map((o) => o.metin), m.firma),
      firma: m.firma || '',
      model: m.model || '',
      tamAd: '',
      yil: yil ? String(yil.degerler[0].min) : '',
      teslim: '',
      guncelleme: ''
    };
  }

  /* ─── Yerel + depo birleştirme ──────────────────────────── */

  /**
   * Bir uygulamanın bu cihazdaki (IndexedDB / klasör) ve depodaki (GitHub) dosyalarını birleştirir.
   * yerel: Map yol → { silindi, bekliyor, tabanli, zaman, icerik } | null
   *   silindi: bu cihazda silindi, silme henüz gönderilmedi · bekliyor: bu cihazdaki değişiklik gönderilmedi
   *   tabanli: dosya depoyla en az bir kez eşitlendi
   * uzak: Map yol → { sha, boyut } | null (null: depo okunmadı)
   * Depo okunduysa: eşitlenmiş, değişmemiş ama depoda artık olmayan dosya başka cihazda silinmiştir, gösterilmez.
   */
  function birlestir(uygulama, yerel, uzak) {
    const out = [];
    const yollar = new Set([...(yerel ? yerel.keys() : []), ...(uzak ? uzak.keys() : [])]);
    for (const yol of yollar) {
      const y = yerel ? yerel.get(yol) : null;
      const u = uzak ? uzak.get(yol) : null;
      if (y && y.silindi) continue;
      if (y && uzak && !u && y.tabanli && !y.bekliyor) continue;
      out.push({
        uygulama,
        yol,
        yerel: !!y,
        uzak: !!u,
        bekliyor: !!(y && y.bekliyor),
        zaman: (y && y.zaman) || 0,
        icerik: (y && y.icerik) || (u && u.icerik) || null,
        sha: u ? u.sha : null,
        boyut: u ? u.boyut || 0 : 0
      });
    }
    return out;
  }

  /* ─── Makineler ─────────────────────────────────────────── */

  // Makine adı oylamasında eşitlikte öne geçen belgeler (klasör adı en özenli yazılanlar önce)
  const AD_ONCELIGI = ['bom', 'risk', 'pano', 'lvd', 'layout', 'kilavuz', 'pid', 'pnomatik', 'etiket', 'garanti', 'ce', 'kodlar', 'sema'];
  const oncelik = (tur) => {
    const i = AD_ONCELIGI.indexOf(tur);
    return i < 0 ? AD_ONCELIGI.length : i;
  };

  /** En çok yazılan değer; eşitlikte önce gelen. Büyük/küçük harf ve boşluk farkı aynı sayılır. */
  function oyla(degerler) {
    const say = new Map();
    degerler.forEach((d, i) => {
      const v = bosluk(d);
      if (!v) return;
      const k = v.toLocaleUpperCase('tr');
      const o = say.get(k) || { v, n: 0, i };
      o.n += 1;
      say.set(k, o);
    });
    let en = null;
    for (const o of say.values()) if (!en || o.n > en.n || (o.n === en.n && o.i < en.i)) en = o;
    return en ? en.v : '';
  }

  function belgeSirasi(a, b) {
    return TUR.get(a.tur).sira - TUR.get(b.tur).sira || a.ad.localeCompare(b.ad, 'tr', { numeric: true });
  }

  /**
   * kayitlar (birlestir çıktısı, bütün uygulamalar) → makineler
   * @returns [{ seri, model, firma, musteri, belgeler: [belge], turler: [tur id], son, kayit, kayitBelgesi, kayitBozuk }]
   *   belge: { id, uygulama, tur, ad, anahtar, seri, ac, yerel, uzak, bekliyor, zaman, dosyalar: [{ yol, sha, boyut }] }
   *   musteri: müşterinin tam adı (biliniyorsa) · kayit: makine kaydı ya da null · kayitBelgesi: kaydın dosyası, belge
   *   biçiminde (denetim ve karşılaştırma ekranı okur, düzeltir) · kayitBozuk: kayıt dosyası var ama okunamıyor
   *   Standart paketler de listededir (paketleriAyir ayırır): seri paketin adıdır, paket tanımı (okunamıyorsa null). Tanım
   *   dosyası olmayan paket adı (yalnız modelle adlanmış klasör) listeye girmez
   */
  function topla(kayitlar) {
    const belgeler = new Map();
    const yanlar = []; // [belge kimliği, dosya]: belgeler bittikten sonra eklenir (sıra önemsiz, ilk dosya belgenin kendisidir)
    const kayitDosyalari = new Map(); // seri → { kayit, belge }
    const tanimlar = new Map(); // paketin adı → tanımı
    for (const k of kayitlar) {
      const ad = paketTanimi(k.uygulama, k.yol);
      if (ad) tanimlar.set(ad, paketCoz(k.icerik, ad));
    }
    for (const k of kayitlar) {
      const kayitli = kayitSerisi(k.uygulama, k.yol);
      if (kayitli) {
        kayitDosyalari.set(kayitli, {
          kayit: kayitCoz(k.icerik, kayitli),
          belge: { id: `${KAYIT.uygulama}|${KAYIT.id}|${kayitli}`, uygulama: KAYIT.uygulama, tur: KAYIT.id, ad: kayitli, anahtar: kayitli, seri: kayitli, ac: {},
            yerel: !!k.yerel, uzak: !!k.uzak, bekliyor: false, zaman: 0, dosyalar: [{ yol: k.yol, sha: k.sha || null, boyut: k.boyut || 0 }] }
        });
        continue;
      }
      const e = eslestir(k.uygulama, k.yol, k.icerik);
      if (!e || (e.paket && !tanimlar.has(e.seri))) continue;
      const id = `${k.uygulama}|${e.tur}|${e.anahtar}`;
      if (e.yan) { yanlar.push([id, k]); continue; }
      let b = belgeler.get(id);
      if (!b) {
        b = Object.assign({}, e, { id, dosyalar: [], yerel: false, uzak: false, bekliyor: false, zaman: 0, icerikAd: null });
        belgeler.set(id, b);
      }
      b.dosyalar.push({ yol: k.yol, sha: k.sha || null, boyut: k.boyut || 0 });
      b.yerel = b.yerel || !!k.yerel;
      b.uzak = b.uzak || !!k.uzak;
      b.bekliyor = b.bekliyor || !!k.bekliyor;
      b.zaman = Math.max(b.zaman, k.zaman || 0);
      if (k.icerik) b.icerikAd = icerikCoz(k.icerik) || b.icerikAd;
    }
    for (const [id, k] of yanlar) {
      const b = belgeler.get(id);
      if (!b) continue;
      b.dosyalar.push({ yol: k.yol, sha: k.sha || null, boyut: k.boyut || 0 });
      b.bekliyor = b.bekliyor || !!k.bekliyor;
      b.zaman = Math.max(b.zaman, k.zaman || 0);
    }

    const makineler = new Map();
    for (const b of belgeler.values()) {
      if (!makineler.has(b.seri)) makineler.set(b.seri, { seri: b.seri, belgeler: [] });
      makineler.get(b.seri).belgeler.push(b);
    }
    for (const [seri, k] of kayitDosyalari) if (k.kayit && !makineler.has(seri)) makineler.set(seri, { seri, belgeler: [] });

    const out = [];
    for (const m of makineler.values()) {
      m.belgeler.sort(belgeSirasi);
      const adlar = m.belgeler.slice().sort((a, b) => oncelik(a.tur) - oncelik(b.tur));
      const modeller = [];
      const firmalar = [];
      for (const b of adlar) {
        if (b.model) modeller.push(b.model);
        if (b.firma) firmalar.push(b.firma);
      }
      // Dosya içinden okunan ad yalnız klasör adı hiç yoksa kullanılır (biçimi klasör adlarından farklı olabilir)
      for (const b of adlar) {
        if (!b.icerikAd) continue;
        if (!modeller.length && b.icerikAd.model) modeller.push(b.icerikAd.model);
        if (!firmalar.length && b.icerikAd.firma) firmalar.push(b.icerikAd.firma);
      }
      const turler = [...new Set(m.belgeler.map((b) => b.tur))];
      const dosya = kayitDosyalari.get(m.seri) || null;
      const kayit = dosya ? dosya.kayit : null;
      const firma = (kayit && kayit.firma) || oyla(firmalar.map(firmaKodu)); // eski yazımlar (ORNEKFIRMA, Ornekf) aynı koda düşer
      const paket = tanimlar.get(m.seri) || null;
      out.push({
        seri: m.seri,
        model: (kayit && kayit.model) || (paket ? paket.model : oyla(modeller)),
        firma,
        musteri: (kayit && kayit.musteri) || tamAdSec(adlar.map((b) => (b.icerikAd ? b.icerikAd.firma : '')), firma),
        belgeler: m.belgeler,
        turler,
        bekleyen: m.belgeler.filter((b) => b.bekliyor).length,
        son: m.belgeler.reduce((n, b) => Math.max(n, b.zaman || 0), 0) || kayitZamani(kayit),
        kayit,
        kayitBelgesi: kayit ? dosya.belge : null,
        kayitBozuk: !!dosya && !kayit,
        ...(tanimlar.has(m.seri) ? { paket } : {})
      });
    }
    return out;
  }

  /** Belge kimliği ("…::plaka" gibi alt kaynağı da olabilir) → makinenin belgesi ya da kaydının dosyası; yoksa null */
  function belgeBul(m, id) {
    const ana = String(id == null ? '' : id).split('::')[0];
    return denetlenenler(m || { belgeler: [] }).find((b) => b.id === ana) || null;
  }
  /** Denetimin okuduğu dosyalar: makine kaydı (varsa, önce) ve belgeler */
  const denetlenenler = (m) => (m.kayitBelgesi ? [m.kayitBelgesi, ...m.belgeler] : m.belgeler);
  /** Kimlik makine kaydının mı (belge sayılarına girmez) */
  const kayitMi = (id) => String(id == null ? '' : id).startsWith(`${KAYIT.uygulama}|${KAYIT.id}|`);

  /** Kaydın yazıldığı zaman (ms); yoksa 0. Belgesi olmayan makinenin son değişikliği budur */
  const kayitZamani = (kayit) => (kayit && Date.parse(kayit.guncelleme)) || 0;

  /** Sıralama: 'son' (son değişen önce; zamanı bilinmeyenler seri numarasıyla sonda) ya da 'seri' */
  function sirala(makineler, bicim) {
    const seri = (a, b) => b.seri.localeCompare(a.seri);
    return makineler.slice().sort(bicim === 'seri' ? seri : (a, b) => (b.son || 0) - (a.son || 0) || seri(a, b));
  }

  /** Arama: seri, model, firma, müşteri ve belge adlarında; boşlukla ayrılan her parça geçmeli */
  function ara(makineler, metin) {
    const parcalar = bosluk(metin).toLocaleUpperCase('tr').split(' ').filter(Boolean);
    if (!parcalar.length) return makineler;
    return makineler.filter((m) => {
      const yazi = [m.seri, m.model, m.firma, m.musteri, ...m.belgeler.map((b) => `${b.ad} ${TUR.get(b.tur).ad}`)].join(' ').toLocaleUpperCase('tr');
      return parcalar.every((p) => yazi.includes(p));
    });
  }

  /* ─── Gruplama: firmaya / modele göre ─────────────────────── */

  /** Model grubunun anahtarı ve adı: modelOzu verilirse aile + bölme + boyut (seçenek kelimeleri P, DS, OTO … yok sayılır:
      "KBN 1B P DS OTO 1850" ve "KBN 1B E DN 1850" → "KBN 1B 1850"); yoksa ya da aile çıkmazsa modelin kendisi */
  function modelGrubu(model, modelOzu) {
    const duz = bosluk(model).toLocaleUpperCase('tr');
    if (!duz) return '';
    if (typeof modelOzu === 'function') {
      const o = modelOzu(duz);
      if (o && o.aile) return bosluk([o.aile, ...(o.bolme || []), ...(o.boyut || [])].join(' '));
    }
    return duz;
  }

  /**
   * Makineleri firmaya ('firma') ya da modele ('model') göre gruplar.
   * @returns [{ anahtar, ad, makineler, cesitler: [model yazımları ya da firmalar, çoktan aza], son }]
   *   Adı olan gruplar ada göre (sayılar doğal sırayla), adsız grup ('' — firma / model yazılmamış) en sonda.
   */
  function grupla(makineler, bicim, modelOzu) {
    const gruplar = new Map();
    for (const m of makineler) {
      const anahtar = bicim === 'model' ? modelGrubu(m.model, modelOzu) : bosluk(m.firma).toLocaleUpperCase('tr');
      if (!gruplar.has(anahtar)) gruplar.set(anahtar, { anahtar, ad: anahtar, makineler: [], cesitSay: new Map(), son: 0 });
      const g = gruplar.get(anahtar);
      g.makineler.push(m);
      g.son = Math.max(g.son, m.son || 0);
      const cesit = bosluk(m.model);
      if (bicim === 'model') {
        const f = bosluk(m.firma);
        if (f) g.cesitSay.set(f, (g.cesitSay.get(f) || 0) + 1);
        if (cesit) g.modelSay = (g.modelSay || new Map()).set(cesit, ((g.modelSay && g.modelSay.get(cesit)) || 0) + 1);
      } else if (cesit) g.cesitSay.set(cesit, (g.cesitSay.get(cesit) || 0) + 1);
    }
    const coktanAza = (say) => [...(say || new Map()).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr', { numeric: true })).map((e) => e[0]);
    return [...gruplar.values()].map((g) => ({
      anahtar: g.anahtar,
      ad: g.ad,
      makineler: g.makineler,
      cesitler: coktanAza(g.cesitSay), // firmada: modeller · modelde: firmalar
      yazimlar: bicim === 'model' ? coktanAza(g.modelSay) : [], // modelde: grubun model yazımları
      son: g.son
    })).sort((a, b) => (!a.anahtar) - (!b.anahtar) || a.ad.localeCompare(b.ad, 'tr', { numeric: true }));
  }

  /* ─── Kart resmi: LayoutX'in STEP'ten ürettiği izometrik görünüş ── */

  const GORUNUM_DESENI = /^projects\/([^/]+)\/views\/view_iso\.png$/;
  /** LayoutX yolu makinenin küçük resmi mi (proje klasöründeki views/view_iso.png) */
  const gorunumMu = (uygulama, yol) => uygulama === 'layoutx' && GORUNUM_DESENI.test(String(yol || ''));

  /** Makinenin LayoutX görünüşünün yolu (layout belgesinin klasöründe); layout belgesi yoksa null */
  function gorunumYolu(m) {
    for (const b of (m && m.belgeler) || []) {
      if (b.uygulama !== 'layoutx' || b.tur !== 'layout') continue;
      for (const f of b.dosyalar || []) {
        const k = /^(projects\/[^/]+)\//.exec(f.yol || '');
        if (k) return `${k[1]}/views/view_iso.png`;
      }
    }
    return null;
  }

  /** Modeli bilinmeyen (ya da modelinden görünüş bulunamayan) makinenin seri numarası önekinden tahmin edilen model;
      ilk eşleşen önek geçerli (uzun önekler önce yazılır); birden çok model verilirse görünüşü olan ilki.
      Yalnız kart resmi için kullanılır, belgeye ya da denetime girmez. */
  const SERI_MODEL_TAHMINI = [
    ['1726', ['KNV']],
    ['0226', ['LYM']],
    ['032', ['KBN 1B']],
    ['042', ['VDL', 'KNV']]
  ];
  const seriModelTahmini = (seri) => {
    const t = SERI_MODEL_TAHMINI.find(([onek]) => String(seri || '').startsWith(onek));
    return t ? t[1] : [];
  };

  /**
   * Her makinenin kart resmi: kendi görünüşü; yoksa en yakın akrabasının görünüşü (ornek: true):
   * önce aynı model (aile + bölme + boyut), sonra aynı seri (aile + bölme, ör. KBN 1B), sonra aynı aile (KBN, LYM, VDL …);
   * aynı basamakta boyutu en yakın olan, sonra seri numarası küçük olan. benzer: 'model' | 'seri' | 'aile'.
   * Bunlardan resim çıkmazsa seri numarası önekinden tahmin edilen modelle (SERI_MODEL_TAHMINI) aynı yol; benzer: 'tahmin', tahmin: model.
   * var(yol) → görünüş dosyası var mı. @returns Map seri → { yol, ornek, kaynakSeri[, benzer] }
   */
  function kartResimleri(makineler, var_, modelOzu) {
    const out = new Map();
    const ozu = (m) => {
      const duz = bosluk(m.model).toLocaleUpperCase('tr');
      const o = duz && typeof modelOzu === 'function' ? modelOzu(duz) : null;
      if (!o || !o.aile) return duz ? { model: duz, seri: '', aile: '', boyut: NaN } : null;
      const seri = bosluk([o.aile, ...(o.bolme || [])].join(' '));
      const sayi = (o.boyut || []).map((b) => Number(String(b).replace(/\D/g, ''))).find((n) => n > 0);
      return { model: modelGrubu(duz, modelOzu), seri, aile: o.aile, boyut: sayi === undefined ? NaN : sayi };
    };
    const kaynaklar = [];
    for (const m of makineler) {
      const yol = gorunumYolu(m);
      if (yol && var_(yol)) {
        out.set(m.seri, { yol, ornek: false, kaynakSeri: m.seri });
        const o = ozu(m);
        if (o) kaynaklar.push({ yol, seri: m.seri, o });
      }
    }
    const BASAMAK = ['model', 'seri', 'aile'];
    const enYakin = (o) => {
      let en = null;
      for (const k of kaynaklar) {
        const basamak = BASAMAK.findIndex((b) => o[b] && o[b] === k.o[b]);
        if (basamak < 0) continue;
        const fark = Number.isNaN(o.boyut) || Number.isNaN(k.o.boyut) ? Infinity : Math.abs(o.boyut - k.o.boyut);
        if (!en || basamak < en.basamak || (basamak === en.basamak && (fark < en.fark || (fark === en.fark && k.seri < en.k.seri)))) en = { k, basamak, fark };
      }
      return en;
    };
    for (const m of makineler) {
      if (out.has(m.seri)) continue;
      const o = ozu(m);
      const en = o && enYakin(o);
      if (en) {
        out.set(m.seri, { yol: en.k.yol, ornek: true, kaynakSeri: en.k.seri, benzer: BASAMAK[en.basamak] });
        continue;
      }
      for (const tahmin of seriModelTahmini(m.seri)) {
        const et = enYakin(ozu({ model: tahmin }));
        if (!et) continue;
        out.set(m.seri, { yol: et.k.yol, ornek: true, kaynakSeri: et.k.seri, benzer: 'tahmin', tahmin });
        break;
      }
    }
    return out;
  }

  /* ─── Toplu PDF (kabuk/toplu-pdf.js) ───────────────────────── */

  /** Windows'ta yasak karakterler tire, boşluklar tek; sondaki nokta / boşluk atılır */
  function dosyaTemizle(s) {
    return bosluk(String(s == null ? '' : s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')).replace(/[. ]+$/, '');
  }

  /** Makinenin adı: "<seri>-<FİRMA>-<MODEL>" (makine kaydından, kaydı yoksa proje klasör adlarından; boş olan atlanır).
      Standart paketinki kendi adıdır */
  function makineAdi(m) {
    return paketMi(m) ? m.seri : dosyaTemizle([m.seri, m.firma, m.model].filter(Boolean).join('-'));
  }

  /** Toplu PDF'in klasörü: "<seri>-<FİRMA>-<MODEL> TECHNICAL DOCUMENTS" */
  function topluKlasorAdi(m) {
    return `${makineAdi(m)} TECHNICAL DOCUMENTS`;
  }

  /**
   * Makinenin Toplu PDF planı, belge sırasıyla: [{ belge, tur, dosya, sayfa }] ya da üretilemeyende { belge, tur, yok }.
   * dosya: "<seri>-<FİRMA>-<MODEL> <belge adı>.pdf"; aynı türden ikinci belge " (2)" alır. PDF'i olmayan türler (kodlar) girmez.
   */
  function topluPlan(m) {
    const ad = makineAdi(m);
    const say = new Map();
    const out = [];
    for (const b of m.belgeler) {
      const t = TUR.get(b.tur);
      if (!t || !t.pdf) continue;
      if (!t.pdfSayfa) { out.push({ belge: b, tur: t, yok: t.pdfYok || 'Bu belgenin PDF\'i burada üretilemez' }); continue; }
      const n = (say.get(t.id) || 0) + 1;
      say.set(t.id, n);
      out.push({ belge: b, tur: t, sayfa: t.pdfSayfa, dosya: `${dosyaTemizle(`${ad} ${t.pdf}`)}${n > 1 ? ` (${n})` : ''}.pdf` });
    }
    return out;
  }

  return {
    GRUPLAR, TURLER, TUR, KURALLAR, seriBul, adCoz, icerikCoz, eslestir, yanMi, seriIcerikGerekir, icerikOkunur, birlestir, topla, sirala, ara, oyla,
    dosyaTemizle, makineAdi, topluKlasorAdi, topluPlan, firmaKodu, FIRMA_EN, modelGrubu, grupla, gorunumMu, gorunumYolu, kartResimleri,
    KAYIT, kayitYolu, kayitSerisi, kayitCoz, kayitMetni, kayitHatalari, kayitZamani, kimlik, belgeBul, denetlenenler, kayitMi,
    PAKET_MUSTERI, paketTanimi, paketMi, paketKodu, paketCoz, paketleriAyir
  };
});
