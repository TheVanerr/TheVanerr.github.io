/* DOCX kabuğu: bütün uygulamalar tek pencerede. Solda uygulama çubuğu, sağda uygulamalar.
   Her uygulama kendi çerçevesinde (iframe) açılır ve açık kalır: uygulamalar arasında geçince durum kaybolmaz.
   Adres: #<uygulama> (ör. #bomx); #ana ya da boş: ana ekran (iş masası ve arama, kabuk/masa.js); #makine: makine kartları, #makine/<seri>: makinenin
   belgeleri (kabuk/makine.js). Geri / ileri tuşları çalışır. Üst çubukta bulunulan yerin izi (kabuk/gezinti.js) ve
   geri / ileri düğmeleri; simgeler kabuğun tek simge ailesinden (kabuk/simgeler.js), uygulamaların kendi simgeleri kullanılmaz.
   Yollar depo kökünden; yayın sitesi de aynı düzendedir (araclar/site-hazirla.mjs), bu yüzden aynı dosya
   hem bilgisayarda (index.html'e çift tık) hem web adresinde çalışır.
   Dosyadan (file://) açılışta tarayıcı, çerçevedeki programların klasör seçmesine izin vermez: klasörle çalışan
   uygulamalar (DocumentX, SoftwareX) bu durumda ayrı pencerede açılır. Web adresinde bu kısıt yoktur. */
(function () {
  'use strict';

  const DOSYADAN = location.protocol === 'file:';
  const SON_ANAHTARI = 'docx_kabuk_son';
  const $ = (id) => document.getElementById(id);

  const UYGULAMALAR = [
    { id: 'documentx', ad: 'DocumentX', kisa: 'Kılavuz', grup: 'Doküman', aciklama: 'Kullanım kılavuzu. Kılavuzlar bilgisayardaki DocumentX klasöründen açılır.',
      yol: 'apps/documentx/codes/index.html', klasor: true },
    { id: 'softwarex', ad: 'SoftwareX', kisa: 'Yazılım', grup: 'Doküman', aciklama: 'PLC/HMI yazılım dokümanları: teknik doküman, servis, kullanım bilgileri, denetim raporu.',
      yol: 'apps/softwarex/index.html', klasor: true },
    { id: 'rax', ad: 'R&AX', kisa: 'Risk', grup: 'Doküman', aciklama: 'Risk analizi ve LVD test raporu.',
      yol: 'apps/rax/app/index.html' },
    { id: 'electricx', ad: 'ELECTRICX', kisa: 'Elektrik', grup: 'Mühendislik', aciklama: 'Pano malzeme listesi, pano etiketi ve şema çevirisi.',
      yol: 'apps/electricx/index.html' },
    { id: 'ppx', ad: 'P&PX', kisa: 'P&ID', grup: 'Mühendislik', aciklama: 'P&ID ve pnömatik çizimler.',
      yol: 'apps/ppx/index.html', web: '/P-PX/' },
    { id: 'layoutx', ad: 'LAYOUTX', kisa: 'Layout', grup: 'Mühendislik', aciklama: 'STEP modelinden makine yerleşim paftası.',
      yol: 'apps/layoutx/index.html' },
    { id: 'bomx', ad: 'BOMX', kisa: 'BOM', grup: 'Mühendislik', aciklama: 'Malzeme listesi: komponent kütüphanesi, projeler, revizyonlar.',
      yol: 'apps/bomx/index.html' },
    { id: 'warrantyx', ad: 'WARRANTYX', kisa: 'Garanti', grup: 'Belge', aciklama: 'Garanti belgesi ve CE uygunluk beyanı.',
      yol: 'apps/warrantyx/index.html' },
    // KaliteX uygulamaları (kalitex/): kendi adreslerinde de açılırlar (telefonlara kurulu olanlar); burada aynı adresten,
    // çerçevede açılırlar.
    { id: 'kalitex', ad: 'KaliteX', kisa: 'Kalite', grup: 'Kalite', aciklama: 'Kalite kontrol formları: makine makine kontrol, fotoğraf, rapor.',
      yol: 'kalitex/kalite/kalite.html', web: '/KaliteX/kalite.html' },
    { id: 'kalitex-ekip', ad: 'KaliteX Ekip', kisa: 'Ekip', grup: 'Kalite', aciklama: 'Kalite kontrolde HAYIR çıkan maddeler, makineyi yapan kişinin sayfasında.',
      yol: 'kalitex/ekip/index.html', web: '/kalitex-ekip/' },
    { id: 'kalitex-gorev', ad: 'KaliteX Görev', kisa: 'Görev', grup: 'Kalite', aciklama: 'Montaj ekibine görev verme.',
      yol: 'kalitex/gorev/index.html', web: '/kalitex-gorev/' },
    { id: 'kalitex-pano', ad: 'KaliteX Pano', kisa: 'Pano', grup: 'Kalite', aciklama: 'Kalite izleme panosu (salt okunur).',
      yol: 'kalitex/pano/index.html', web: '/kalitex-pano/' }
  ];
  const BUL = new Map(UYGULAMALAR.map((u) => [u.id, u]));
  const GRUPLAR = ['Doküman', 'Mühendislik', 'Belge', 'Kalite'];
  // Makine sayfası uygulama değildir (çerçevesi yok): çubuğun en üstünde, belgeleri seri numarasına göre gösterir
  const MAKINE = { id: 'makine', ad: 'Makineler', kisa: 'Makine', aciklama: 'Makine kartları: seri numarasına göre bütün belgeler (BOM, P&ID, pnömatik, risk analizi, pano, garanti…).' };

  const cerceveler = new Map(); // uygulama id → iframe
  const ayriAcilanlar = new Set(); // dosyadan açılışta "burada aç" denilenler
  const bekleyenAdres = new Map(); // uygulama id → çerçevesi açılınca gidilecek belge adresi (makine sayfasından)
  const baglamlar = new Map(); // uygulama id → { seri, model, tur }: çerçevedeki belge makine sayfasından açıldı (üst çubuktaki iz)
  let acik = 'ana';

  const tamAdres = (yol) => new URL(yol, location.href).href;

  /* GitHub Pages'te (github.io) web adresi ayrı olan uygulama oradan açılır: P&PX'in web sürümü aynı sitede kendi
     adresindedir (/P-PX/: giriş ekranı, programı bu deponun apps/ppx klasöründen indirir; program sayfası github.io'da
     doğrudan açılmaz, bkz. apps/ppx/ortak/ppx-boot.js). KaliteX uygulamaları da sitede kendi adreslerindedir
     (araclar/siteler.mjs; kalitex/ docx/ altına kopyalanmaz). Bilgisayarda (dosyadan) ve başka sunucularda depodaki kopya
     açılır (test modu sitenin adreslerini de karşılar: Pano / Ekip / Görev KaliteX'in kurallarını /KaliteX/'ten okur). */
  const GITHUB_PAGES = /\.github\.io$/i.test(location.hostname);
  const adresi = (u) => (GITHUB_PAGES && u.web) || u.yol;

  /* ─── Çizim ────────────────────────────────────────────── */

  /** Simge karosu: kabuğun simge ailesinden (kabuk/simgeler.js), renkleri CSS'ten (.karo; açık uygulamada kırmızı) */
  function karo(id) {
    const k = document.createElement('span');
    k.className = 'karo';
    k.appendChild(window.DocxSimgeler.svg(id));
    return k;
  }

  /** Çubuk: en üstte Makineler, altında uygulamalar grup grup (gruplar ince çizgiyle ayrılır) */
  function cubuguCiz() {
    const ray = $('ray');
    const oge = (u) => {
      const a = document.createElement('a');
      a.className = 'ray-ogesi';
      a.href = `#${u.id}`;
      a.dataset.uygulama = u.id;
      a.title = `${u.ad}: ${u.aciklama}`;
      a.appendChild(karo(u.id));
      const s = document.createElement('span');
      s.textContent = u.kisa;
      a.appendChild(s);
      return a;
    };
    const ayrac = () => {
      const d = document.createElement('div');
      d.className = 'ray-ayrac';
      d.setAttribute('role', 'separator');
      return d;
    };
    ray.appendChild(oge(MAKINE));
    for (const g of GRUPLAR) {
      ray.appendChild(ayrac());
      for (const u of UYGULAMALAR.filter((x) => x.grup === g)) ray.appendChild(oge(u));
    }
  }

  /** Ana ekrandaki uygulama karosu: ad ve ne işe yaradığı tek sözcükle, açıklaması ipucunda */
  function uygulamaKarosu(u) {
    const a = document.createElement('a');
    a.className = 'uy';
    a.href = `#${u.id}`;
    a.title = u.aciklama;
    a.appendChild(karo(u.id));
    const m = document.createElement('span');
    m.className = 'uy-metin';
    const b = document.createElement('b');
    b.textContent = u.ad;
    const k = document.createElement('small');
    k.textContent = u.kisa;
    m.append(b, k);
    a.appendChild(m);
    return a;
  }

  /** Ana ekranın uygulamalar bölümü, grup grup (masanın kendisi: kabuk/masa.js) */
  function anaEkraniCiz() {
    for (const g of GRUPLAR) {
      const kap = document.createElement('div');
      kap.className = 'uy-grup';
      const h = document.createElement('h3');
      h.textContent = g;
      const liste = document.createElement('div');
      liste.className = 'uy-liste';
      for (const u of UYGULAMALAR.filter((x) => x.grup === g)) liste.appendChild(uygulamaKarosu(u));
      kap.append(h, liste);
      $('gruplar').appendChild(kap);
    }
    $('dosyaNotu').hidden = !DOSYADAN;
  }

  /* ─── Açma ─────────────────────────────────────────────── */

  function cerceveAc(u) {
    let f = cerceveler.get(u.id);
    if (!f) {
      f = document.createElement('iframe');
      f.title = u.ad;
      f.src = bekleyenAdres.get(u.id) || adresi(u);
      bekleyenAdres.delete(u.id);
      // Aynı köken: kamera ve mikrofon zaten açık; açıkça yazıldı (KaliteX fotoğraf çeker, sesle yazdırır)
      f.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen; camera; microphone');
      // Ctrl+K araması uygulamanın içindeyken de açılır (sayfa her yüklendiğinde yeniden bağlanır)
      f.addEventListener('load', () => window.DocxMasa.tusBagla(f));
      $('sahne').appendChild(f);
      cerceveler.set(u.id, f);
    }
    return f;
  }

  /** Çubuk ekrana sığmayınca (telefonda yana, alçak pencerede aşağı kayar) açık uygulama görünür yere gelir */
  function gorunurKaydir(a) {
    const kap = a.closest('.ray');
    const k = kap.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    if (r.left < k.left || r.right > k.right) kap.scrollLeft += r.left - k.left - (k.width - r.width) / 2;
    if (r.top < k.top || r.bottom > k.bottom) kap.scrollTop += r.top - k.top - (k.height - r.height) / 2;
  }

  /** id: uygulama, 'makine' ya da 'ana'. alt: makine sayfasında seri numarası, sekme: o sayfanın sekmesi (adreste yazıyorsa) */
  function ac(id, alt, sekme) {
    const makine = id === MAKINE.id;
    const u = makine ? null : BUL.get(id) || null;
    const onceki = acik;
    acik = makine ? MAKINE.id : u ? u.id : 'ana';
    const klasorUyarisi = !!(u && u.klasor && DOSYADAN && !ayriAcilanlar.has(u.id));

    $('ana').hidden = !!u || makine;
    $('makine').hidden = !makine;
    $('klasorPaneli').hidden = !klasorUyarisi;
    if (u && !klasorUyarisi) cerceveAc(u);
    for (const [k, f] of cerceveler) f.classList.toggle('acik', !!u && !klasorUyarisi && k === u.id);

    if (klasorUyarisi) {
      $('klasorAd').textContent = u.ad;
      $('klasorAyri').onclick = () => ayriPenceredeAc(u);
      $('klasorBurada').onclick = () => { ayriAcilanlar.add(u.id); ac(u.id); };
    }

    for (const a of $('ray').children) {
      if (a.dataset.uygulama !== acik) { a.removeAttribute('aria-current'); continue; }
      a.setAttribute('aria-current', 'page');
      gorunurKaydir(a);
    }
    // Makine sayfasında ve ana ekranda yenile düğmesi belgeleri yeniden okur
    const yenileMetni = u ? 'Açık uygulamayı yeniden yükle' : 'Makineleri ve belgeleri yeniden oku';
    $('yenile').title = yenileMetni;
    $('yenile').setAttribute('aria-label', yenileMetni);
    $('yenile').disabled = klasorUyarisi;
    $('ayri').disabled = !u;
    document.title = u ? `${u.ad} · DOCX` : 'DOCX';
    try { localStorage.setItem(SON_ANAHTARI, acik); } catch { /* yok sayılır */ }

    yer = makine ? { tur: 'makine', seri: alt || '', id: MAKINE.id } : u ? { tur: 'uygulama', seri: '', id: u.id } : { tur: 'ana', seri: '', id: 'ana' };
    if (makine) window.DocxMakine.goster(alt || '', onceki !== MAKINE.id, { sekme: sekme || '', donus: BUL.has(onceki) });
    else if (!u) window.DocxMasa.goster();
    izCiz();
    const f = u ? cerceveler.get(u.id) : null;
    if (f && !klasorUyarisi) { try { f.focus(); } catch { /* odak verilemedi */ } }
  }

  function rota() {
    const y = G.cozumle(location.hash, (id) => BUL.has(id));
    if (y.tur === 'makine') ac(MAKINE.id, y.seri, y.sekme);
    else ac(y.tur === 'uygulama' ? y.id : 'ana');
  }

  /* ─── Üst çubuk: iz, geri / ileri ──────────────────────── */
  /* İz (kabuk/gezinti.js): Ana ekran › Makineler › seri · model › belge (uygulama). Her öğe o sayfaya döner.
     Geri / ileri tarayıcının geçmişinde kabuğun sayfaları arasında gider: Navigation API varsa (Chrome, Edge) yalnız kabuğun
     kayıtları sayılır, çerçevedeki uygulamanın kendi içindeki gezinmesi atlanır; geride sayfa yoksa geri, izde bir üst
     sayfaya gider. Alt+← / Alt+→ ve faredeki geri / ileri tuşları tarayıcınındır (uygulamanın içinde de geri gider).
     Navigation API yoksa ya da geçmişi göstermiyorsa (dosyadan açılış: köken yok) tarayıcının geri / ileri'si kullanılır. */

  const G = window.DocxGezinti;
  const NAV = window.navigation && typeof window.navigation.back === 'function' && typeof window.navigation.entries === 'function'
    ? window.navigation : null;
  /** Kullanılabilir Navigation API (geçmişi gösteriyorsa) ya da null */
  const nav = () => (NAV && NAV.currentEntry ? NAV : null);
  let yer = { tur: 'ana', seri: '', id: 'ana' };
  let izImza = '';

  const izOrtami = {
    uygulama: (id) => { const u = BUL.get(id); return u ? { ad: u.ad } : null; },
    makine: (seri) => (window.DocxMakine && window.DocxMakine.bilgi ? window.DocxMakine.bilgi(seri) : null),
    baglam: (id) => baglamlar.get(id) || null
  };

  function izCiz() {
    const liste = G.iz(yer, izOrtami);
    const imza = JSON.stringify(liste);
    if (imza !== izImza) {
      izImza = imza;
      const ol = $('izListe');
      ol.replaceChildren();
      for (const o of liste) {
        const li = document.createElement('li');
        const a = document.createElement(o.adres ? 'a' : 'span');
        a.className = 'iz-ogesi';
        if (o.adres) a.href = o.adres;
        else a.setAttribute('aria-current', 'page');
        if (o.simge) a.appendChild(window.DocxSimgeler.svg(o.simge));
        const ad = document.createElement('span');
        ad.className = 'iz-ad';
        ad.textContent = o.ad;
        a.appendChild(ad);
        if (o.ek) {
          const ek = document.createElement('span');
          ek.className = 'iz-ek';
          ek.textContent = o.ek;
          a.appendChild(ek);
        }
        a.title = o.ek ? `${o.ad} · ${o.ek}` : o.ad;
        li.appendChild(a);
        ol.appendChild(li);
      }
      // Dar ekranda iz kayar: bulunulan yer görünsün
      $('iz').scrollLeft = $('iz').scrollWidth;
    }
    gezinmeDugmeleri();
  }

  /** Geçmişteki komşu kabuk sayfası (Navigation API): { yer, ad } ya da null */
  function komsu(yon) {
    const n = nav();
    if (!n) return null;
    const e = n.entries()[n.currentEntry.index + yon];
    if (!e || !e.url) return null;
    let hash = '';
    try { hash = new URL(e.url).hash; } catch { return null; }
    const y = G.cozumle(hash, (id) => BUL.has(id));
    return { yer: y, ad: G.yerAdi(y, izOrtami) };
  }

  function gezinmeDugmeleri() {
    const ustAdres = G.ust(G.iz(yer, izOrtami));
    const g = komsu(-1);
    const i = komsu(1);
    const n = nav();
    $('geri').disabled = n ? !n.canGoBack && !ustAdres : history.length < 2;
    $('geri').title = g ? `Geri: ${g.ad} (Alt+←)` : n && ustAdres ? `Üst sayfa: ${G.yerAdi(G.cozumle(ustAdres, (id) => BUL.has(id)), izOrtami)}` : 'Geri (Alt+←)';
    $('ileri').disabled = n ? !n.canGoForward : false;
    $('ileri').title = i ? `İleri: ${i.ad} (Alt+→)` : 'İleri (Alt+→)';
  }

  function geriGit() {
    const n = nav();
    if (!n) { history.back(); return; }
    if (n.canGoBack) {
      try { n.back().finished.catch(() => { /* gezinme kesildi */ }); } catch { history.back(); }
      return;
    }
    const ustAdres = G.ust(G.iz(yer, izOrtami));
    if (ustAdres) location.hash = ustAdres;
  }

  function ileriGit() {
    const n = nav();
    if (!n) { history.forward(); return; }
    if (n.canGoForward) {
      try { n.forward().finished.catch(() => { /* gezinme kesildi */ }); } catch { history.forward(); }
    }
  }

  /* ─── Makine sayfasından belge açma ─────────────────────── */

  function ayniSayfa(f, adres) {
    try {
      const simdi = f.contentWindow.location.href.split('#')[0];
      return simdi === new URL(adres, location.href).href.split('#')[0];
    } catch {
      return false; // başka köken (dosyadan açılış): çerçeve yeniden yönlendirilir
    }
  }

  /** DocumentX açıksa kılavuz yerinde seçilir; seçilemezse (klasör bağlı değil, liste yok) false */
  function kilavuzSec(f, deger) {
    try {
      const sel = f.contentDocument && f.contentDocument.getElementById('modelSelect');
      if (!sel || ![...sel.options].some((o) => o.value === deger)) return false;
      if (sel.value !== deger) {
        sel.value = deger;
        sel.dispatchEvent(new Event('change'));
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Çerçeve başka adrese gider, tarayıcının geçmişine kayıt eklemeden (yerine koyar): geri tuşu uygulamanın önceki
      belgesine değil, kabuğun önceki sayfasına (ör. makinenin sayfasına) döner */
  function cerceveGotur(f, adres) {
    try { f.contentWindow.location.replace(tamAdres(adres)); } catch { f.src = adres; }
  }

  /** Yeni sayfa gelene kadar çerçevede önceki makinenin belgesi durmasın: açık sayfanın kendi perdesi (belge-bekle) çekilir */
  function perdeCek(f) {
    try { f.contentWindow.BelgeBekle.ac(); } catch { /* perdesi olmayan ya da başka kökenden sayfa */ }
  }

  /** Uygulama belgenin adresine gider ve öne gelir. hedef (kabuk/makine-cekirdek.js > KURALLAR):
      arama: adrese eklenen sorgu (?…; sayfa yeniden yüklenir) · hash: adres parçası (#…; uygulama kendi içinde geçer)
      dx: DocumentX kılavuzu (makine.js son kılavuz olarak yazdı: çerçeve yoksa ya da yeniden yüklenirse o açılır)
      baglam: { seri, model, tur } belge makine sayfasından açıldı: üst çubuktaki iz makineden geçer (yoksa bağlam silinir)
      Döner: çerçeve yeni sayfa yüklüyorsa true, açık sayfada kalıyorsa false (kabuk/kayit.js eski sayfaya basmasın diye) */
  function belgeAc(id, hedef, baglam) {
    const u = BUL.get(id);
    if (!u) return false;
    let yeniden = true;
    const h = hedef || {};
    const adres = adresi(u) + (h.arama || '') + (h.hash || '');
    const f = cerceveler.get(id);
    if (!f) bekleyenAdres.set(id, adres);
    else if (h.dx) { yeniden = !kilavuzSec(f, h.dx); if (yeniden) cerceveGotur(f, adres); }
    else if (h.hash && !h.arama && ayniSayfa(f, adres)) {
      // Aynı sayfa: yalnız adres parçası değişir (adres çerçevenin kendi adresine göre tam yazılır)
      try {
        const w = f.contentWindow;
        const onceki = w.location.hash;
        w.location.replace(w.location.href.split('#')[0] + h.hash);
        // Adres zaten buysa tarayıcı hashchange göndermez; uygulama kendi içinde listeye dönmüş olabilir: belge yeniden istenir
        if (w.location.hash === onceki) w.dispatchEvent(new w.HashChangeEvent('hashchange'));
        yeniden = false;
      } catch { f.src = adres; }
    } else {
      perdeCek(f);
      cerceveGotur(f, adres);
    }
    if (baglam && baglam.seri) baglamlar.set(id, { seri: String(baglam.seri), model: baglam.model || '', tur: baglam.tur || '' });
    else baglamlar.delete(id);
    if (location.hash === `#${id}`) ac(id);
    else location.hash = `#${id}`;
    return yeniden;
  }

  /* ─── Düğmeler ─────────────────────────────────────────── */

  function acikAdres(u) {
    const f = cerceveler.get(u.id);
    if (f) {
      try {
        const href = f.contentWindow.location.href;
        if (href && href !== 'about:blank') return href;
      } catch { /* başka köken (dosyadan açılış): uygulamanın başlangıç adresi */ }
    }
    return tamAdres(bekleyenAdres.get(u.id) || adresi(u));
  }

  function ayriPenceredeAc(u) {
    window.open(acikAdres(u), '_blank', 'noopener');
  }

  function yenile() {
    if (acik === MAKINE.id) {
      window.DocxMakine.yenile();
      return;
    }
    if (acik === 'ana') {
      window.DocxMasa.yenile();
      return;
    }
    const f = cerceveler.get(acik);
    if (!f) return;
    try { f.contentWindow.location.reload(); } catch { cerceveGotur(f, adresi(BUL.get(acik))); }
  }

  let kurIstegi = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    kurIstegi = e;
    $('kur').hidden = false;
  });
  window.addEventListener('appinstalled', () => { $('kur').hidden = true; kurIstegi = null; });

  /* ─── Başlangıç ────────────────────────────────────────── */

  cubuguCiz();
  anaEkraniCiz();
  window.DocxMakine.kur({
    // simge: kabuğun simge ailesinden <img> adresi (makine sayfası ve karşılaştırma ekranı)
    // 'docx': makine kaydının sahibi (docx-veri/docx/makineler/), uygulaması yoktur
    uygulamalar: new Map(UYGULAMALAR.map((u) => [u.id, { ad: u.ad, simge: window.DocxSimgeler.adres(u.id) }])
      .concat([['docx', { ad: 'Makine kaydı', simge: window.DocxSimgeler.adres('makine') }]])),
    belgeAc,
    // Makine sayfası makineleri okuyunca (model adı belli olunca) iz yenilenir
    izGuncelle: () => izCiz()
  });
  window.DocxMasa.kur({ uygulamalar: UYGULAMALAR });
  $('geri').addEventListener('click', geriGit);
  $('ileri').addEventListener('click', ileriGit);
  if (NAV) NAV.addEventListener('currententrychange', gezinmeDugmeleri);
  $('yenile').addEventListener('click', yenile);
  $('ayri').addEventListener('click', () => { const u = BUL.get(acik); if (u) ayriPenceredeAc(u); });
  $('kur').addEventListener('click', async () => {
    if (!kurIstegi) return;
    kurIstegi.prompt();
    try { await kurIstegi.userChoice; } catch { /* vazgeçildi */ }
    kurIstegi = null;
    $('kur').hidden = true;
  });
  window.addEventListener('hashchange', rota);
  rota();

  if (!DOSYADAN && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { /* çevrimdışı açılış olmaz, program çalışır */ });
  }

  // kabuk/kayit.js (belge başlatma) ve testler için
  window.DocxKabuk = { UYGULAMALAR, ac, cerceveler, belgeAc, baglamlar, iz: () => G.iz(yer, izOrtami), geriGit, ileriGit };
})();
