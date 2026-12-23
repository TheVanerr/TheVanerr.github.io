/* Tek makine kaydı: kimlik (seri no, müşteri, model, üretim yılı, teslim) bir kez yazılır.
   Kurallar kabuk/kayit-cekirdek.js; kaydın biçimi kabuk/makine-cekirdek.js > KAYIT (docx-veri/docx/makineler/<seri>.json),
   okuma ve yazma kabuk/makine.js (kaydiOku, kaydiYaz, kaydiSil).
   - ac([seri]): "Yeni makine" / "Kaydı düzenle" penceresi. Kaydı olmayan makinede alanlar belgelerinden dolar.
   - baslat(seri, tür): makine sayfasındaki "Bu makinede henüz yok" düğmesi. Uygulama açılır, yeni belge düğmesine basılır,
     makinenin bilgisi yazılır; belge kullanıcı "Oluştur" deyince oluşur.
   - bagla(pencere): uygulamaların "Yeni…" pencerelerinde seri numarası yazılınca öbür alanlar kendiliğinden dolar
     (masa.js > tusBagla her çerçeveye bağlar). Kullanıcının yazdığı alana dokunulmaz.
   Uygulamalara bir şey kaydedilmez; yalnız ekrandaki kutular doldurulur. */
(() => {
  'use strict';

  const C = window.DocxMakineCekirdek;
  const K = window.DocxKayitCekirdek;
  const D = () => window.DocxMakine;

  const el = (etiket, sinif, metin) => {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin !== undefined) e.textContent = metin;
    return e;
  };
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  const hataYazi = (e) => (e && (e.message || e.name)) || String(e);

  /** Makineler bu açılışta henüz okunmadıysa okunur */
  async function makinelerHazir() {
    if (!D().durum().taranmis) await D().tara(false);
  }

  /* ─── Alanların kendiliğinden dolması ──────────────────── */

  function haber(a, tur, tus) {
    const w = a.ownerDocument.defaultView || window;
    a.dispatchEvent(tus ? new w.KeyboardEvent(tur, Object.assign({ bubbles: true, cancelable: true }, tus)) : new w.Event(tur, { bubbles: true }));
  }
  const dolduran = K.doldurucu(haber);
  const ALANLAR = new Set(Object.values(K.FORMLAR).flatMap((t) => Object.keys(t)));

  /** Alanın penceresi (aynı kimlikler başka pencerede de olabilir) */
  const penceresi = (a) => a.closest('.modal, .np-modal, [role="dialog"]') || a.closest('form') || a.ownerDocument;

  /** Seri numarası kutusundaki makinenin bilgisi pencerenin öbür alanlarına yazılır; makine bilinmiyorsa yazılanlar geri alınır */
  async function seridenDoldur(a) {
    const kap = penceresi(a);
    const doldur = (kimlik) => dolduran.doldur(K.FORMLAR[a.id], (id) => kap.querySelector(`#${id}`), kimlik, K.YALNIZ_BOS.has(a.id));
    const seri = K.seriOku(a.value);
    if (!seri) { doldur(null); return; }
    await makinelerHazir();
    const kimlik = await D().kimlik(seri);
    if (a.isConnected && K.seriOku(a.value) === seri) doldur(kimlik); // arada başka seri yazılmış ya da pencere kapanmış olabilir
  }

  /** Seri kutusuna yazarken makineler önerilir (tarayıcının kendi öneri listesi). DocumentX'te öneri proje adıdır */
  function onerileriKoy(a) {
    const doc = a.ownerDocument;
    const adla = a.id === K.AD_KUTUSU;
    const kimlik = adla ? 'docxMakineAdlari' : 'docxMakineler';
    let liste = doc.getElementById(kimlik);
    if (!liste) {
      liste = doc.createElement('datalist');
      liste.id = kimlik;
      doc.body.appendChild(liste);
    }
    liste.replaceChildren(...D().durum().makineler.slice().sort((x, y) => y.seri.localeCompare(x.seri)).map((m) => {
      const o = doc.createElement('option');
      o.value = adla ? K.projeAdi(m) : m.seri;
      if (!adla) o.label = [m.model, m.firma].filter(Boolean).join(' · ');
      return o;
    }).filter((o) => o.value));
    a.setAttribute('list', kimlik);
  }

  const seriKutusu = (a) => !!a && !!a.id && (Object.prototype.hasOwnProperty.call(K.FORMLAR, a.id) || a.id === K.AD_KUTUSU);

  function odaklandi(a) {
    if (!seriKutusu(a)) return;
    makinelerHazir().then(() => { if (a.isConnected) onerileriKoy(a); }).catch(() => { /* makineler okunamadı: öneri çıkmaz */ });
  }

  function yazildi(e) {
    const a = e.target;
    if (!a || !a.id) return;
    if (Object.prototype.hasOwnProperty.call(K.FORMLAR, a.id)) seridenDoldur(a).catch((h) => { console.error('Makine bilgisi:', h); });
    else if (e.isTrusted && ALANLAR.has(a.id)) dolduran.elle(a);
  }

  /** Uygulamanın penceresine bağlanır (çerçeve her yüklendiğinde, iç çerçevede ilk tıklamada) */
  function bagla(w) {
    try {
      if (!w || w.__docxKayit || !w.document) return;
      w.__docxKayit = true;
      w.addEventListener('focusin', (e) => odaklandi(e.target));
      w.addEventListener('input', yazildi, true);
      odaklandi(w.document.activeElement);
    } catch (e) { /* başka köken (dosyadan açılış) */ }
  }

  /* ─── Makine sayfasından belge başlatma ────────────────── */

  const baslar = (tur) => Object.prototype.hasOwnProperty.call(K.BASLAT, tur);

  /** Çerçevenin belgesi; başka kökende (dosyadan açılış) null */
  function icerigi(cerceve) {
    try { return cerceve.contentDocument || null; } catch (e) { return null; }
  }

  /** Öğe ekranda ve üstü örtülü değil: açılış perdesi, bağlanma ekranı ya da açık bir pencere varken basılmaz */
  function ulasilir(e) {
    if (!e || e.disabled) return false;
    let r = e.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const w = e.ownerDocument.defaultView;
    if (r.left < 0 || r.top < 0 || r.right > w.innerWidth || r.bottom > w.innerHeight) {
      e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      r = e.getBoundingClientRect();
    }
    const ust = e.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!ust && (ust === e || e.contains(ust));
  }

  const kancalar = new WeakMap(); // sayfa → Toplu PDF kancası hazır mı (uygulama açılışını bitirdi)
  function hazirMi(doc, b) {
    const w = doc.defaultView;
    const kanca = w && w.DocxPdf && w.DocxPdf.hazir;
    if (kanca && typeof kanca.then === 'function') {
      if (!kancalar.has(doc)) {
        kancalar.set(doc, false);
        const bitti = () => { kancalar.set(doc, true); };
        kanca.then(bitti, bitti);
      }
      if (!kancalar.get(doc)) return false;
    }
    if (!b.hazir) return true;
    const h = doc.querySelector(b.hazir);
    return !!h && !/okunuyor…$/.test(h.textContent.trim());
  }

  let sonIs = 0; // yeni bir başlatma öncekini bırakır

  /** Uygulamada yeni belge penceresini açar → seri numarası kutusu. Kullanıcı başka sayfaya geçerse ya da süre dolarsa null */
  async function pencereyiAc(b, no, eski) {
    const bitis = Date.now() + (b.sure || 30000);
    let basildi = 0;
    let gecildi = 0;
    let kapatildi = false;
    while (Date.now() < bitis) {
      await bekle(120);
      if (no !== sonIs || location.hash !== `#${b.uygulama}`) return null;
      const f = window.DocxKabuk.cerceveler.get(b.uygulama);
      let doc = f ? icerigi(f) : null;
      if (!doc || doc === eski) continue; // çerçeve yeni sayfaya geçiyor
      if (b.ic) { const i = doc.querySelector(b.ic); doc = i ? icerigi(i) : null; }
      if (!doc || doc.readyState !== 'complete') continue;
      const alan = doc.getElementById(b.alan);
      if (ulasilir(alan)) {
        if (basildi || kapatildi) return alan;
        // Uygulamada önceden açık kalmış pencere (başka belge türünün olabilir): Esc ile kapatılır, yenisi açılır
        kapatildi = true;
        haber(alan, 'keydown', { key: 'Escape' });
        continue;
      }
      const dugmeler = b.adimlar.map((s) => doc.querySelector(s));
      const son = dugmeler.pop();
      if (ulasilir(son)) {
        if (!hazirMi(doc, b) || Date.now() - basildi < (b.ara || 2500)) continue;
        basildi = Date.now();
        son.click();
      } else if (Date.now() - gecildi > 900) {
        const onceki = dugmeler.reverse().find(ulasilir);
        if (onceki) { gecildi = Date.now(); onceki.click(); }
      }
    }
    return null;
  }

  /** Doldurulan pencerede sıradaki iş: istenen alan, yoksa ilk boş kutu, hepsi doluysa pencerenin ana düğmesi */
  function siradakiOdak(alan, odak) {
    const kap = penceresi(alan);
    const kutular = [...kap.querySelectorAll('input, textarea')].filter((x) => !/^(hidden|checkbox|radio|file|range|color)$/.test(x.type) && !x.readOnly);
    const e = (odak && kap.querySelector(`#${odak}`)) || kutular.find((x) => !x.value.trim() && ulasilir(x)) || kap.querySelector('.btn-primary, [type="submit"]');
    if (!e) return;
    try { e.ownerDocument.defaultView.focus(); } catch (h) { /* odak verilemedi */ }
    e.focus();
  }

  /** Belge türünün uygulaması yeni belge penceresiyle açılır, makinenin bilgisi yazılır. Döner: pencere dolduruldu mu */
  async function baslat(seri, tur) {
    if (!baslar(tur)) return false;
    const b = K.BASLAT[tur];
    const no = ++sonIs;
    const m = D().bul(seri);
    const f = window.DocxKabuk.cerceveler.get(b.uygulama);
    const simdiki = f ? icerigi(f) : null;
    const yeniden = window.DocxKabuk.belgeAc(b.uygulama, b.hedef, { seri, model: (m && m.model) || '', tur: C.TUR.get(tur).ad });
    const alan = await pencereyiAc(b, no, yeniden ? simdiki : null);
    if (!alan) return false;
    bagla(alan.ownerDocument.defaultView);
    if (alan.id === K.AD_KUTUSU) {
      const ad = K.projeAdi(await D().kimlik(seri));
      if (ad) { alan.value = ad; haber(alan, 'input'); }
    } else {
      alan.value = seri;
      haber(alan, 'input');
      await seridenDoldur(alan);
    }
    await bekle(160); // uygulama penceresini açınca kendi ilk alanına odaklanır
    if (no !== sonIs || !alan.isConnected) return false;
    siradakiOdak(alan, b.odak);
    return true;
  }

  /* ─── "Yeni makine" / "Kaydı düzenle" penceresi ────────── */

  const ALAN = [
    { id: 'seri', ad: 'Seri numarası', ornek: '1234567', not: '7 rakam', sayi: true },
    { id: 'musteri', ad: 'Müşteri', not: 'Belgelerde yazacağı gibi, tam adı' },
    { id: 'firma', ad: 'Firma kodu', not: 'Klasör ve PDF adlarında; en çok 6 harf' },
    { id: 'model', ad: 'Model', ornek: 'KBN 1B 1200' },
    { id: 'yil', ad: 'Üretim yılı', istege: true, sayi: true },
    { id: 'teslim', ad: 'Teslim tarihi', istege: true, tarih: true },
    { id: 'tamAd', ad: 'Makinenin tam adı', istege: true, genis: true, ornek: 'Endüstriyel Parça Yıkama Makinesi – KBN 1B 1200', not: 'Yerleşim planının kapağında yazar' }
  ];
  const kutuKimligi = (id) => `ky${id[0].toUpperCase()}${id.slice(1)}`;

  const anahtarVar = () => {
    try { return !!(JSON.parse(localStorage.getItem('docx_github') || 'null') || {}).token; } catch (e) { return false; }
  };

  /** Listelerde bilinen müşteri adları (firma koduyla) ve modeller */
  function bilinenler() {
    const musteriler = new Map();
    const modeller = new Set();
    for (const m of D().durum().makineler) {
      if (m.musteri && !musteriler.has(m.musteri)) musteriler.set(m.musteri, m.firma || C.firmaKodu(m.musteri));
      if (m.model) modeller.add(m.model);
    }
    const sirala = (l) => [...l].sort((a, b) => a.localeCompare(b, 'tr', { numeric: true }));
    return { musteriler, adlar: sirala(musteriler.keys()), modeller: sirala(modeller) };
  }

  let pen = null;

  /**
   * seri: makinenin sayfasından ya da aramadan; verilmezse boş açılır. Bilinen makinede seri numarası değiştirilemez
   * (dosyanın adıdır; yanlış yazılan kayıt silinip yeniden açılır). sonra: kaydedilince sürecek iş (kabuk/paket.js).
   */
  function ac(seri, sonra) {
    if (pen) return;
    const kutu = {};
    const hataYeri = {};
    const bilinen = bilinenler();
    const sabit = !!seri && !!D().bul(seri);
    let okunan = null; // { seri, soz, goruldu }: yazılan seri numarasının depodaki kaydı ve bilinen bilgisi; goruldu: alanlara geldi
    let simdikiAd = ''; // belgesi olan makinenin şimdiki klasör / PDF adı
    let kodElle = false; // firma kodunu kullanıcı yazdı: müşteri adıyla değişmez
    let mesgul = false;

    const bu = el('dialog', 'ky-pencere');
    pen = bu;
    const acik = () => pen === bu;
    bu.setAttribute('aria-labelledby', 'kyBaslik');
    const form = el('form', 'ky-form');
    form.noValidate = true;
    const bas = el('div', 'tp-bas');
    const baslik = el('h2', '', 'Yeni makine');
    baslik.id = 'kyBaslik';
    bas.append(baslik, el('p', 'tp-aciklama', 'Bilgiler bir kez yazılır: yeni belgelere kendiliğinden gelir, belgeler arasında çelişki çıkarsa doğru değer sayılır. Var olan belgeler değişmez.'));

    const alanlar = el('div', 'ky-alanlar');
    for (const x of ALAN) {
      const id = kutuKimligi(x.id);
      const a = el('div', `ky-alan${x.genis ? ' genis' : ''}`);
      const etiket = el('label', '', x.ad);
      etiket.htmlFor = id;
      if (x.istege) etiket.appendChild(el('span', 'ky-istege', 'isteğe bağlı'));
      const g = el('input', 'ky-giris');
      g.id = id;
      g.type = x.tarih ? 'date' : 'text';
      g.autocomplete = 'off';
      g.spellcheck = false;
      if (x.sayi) g.inputMode = 'numeric';
      if (x.ornek) g.placeholder = x.ornek;
      const h = el('p', 'ky-hata');
      h.id = `${id}Hata`;
      h.hidden = true;
      a.append(etiket, g);
      if (x.not) { const n = el('p', 'ky-not', x.not); n.id = `${id}Not`; a.appendChild(n); }
      g.setAttribute('aria-describedby', [x.not ? `${id}Not` : '', h.id].filter(Boolean).join(' '));
      a.appendChild(h);
      alanlar.appendChild(a);
      kutu[x.id] = g;
      hataYeri[x.id] = h;
    }
    for (const [id, liste] of [['musteri', bilinen.adlar], ['model', bilinen.modeller]]) {
      const d = el('datalist');
      d.id = `${kutuKimligi(id)}Listesi`;
      for (const v of liste) { const o = el('option'); o.value = v; d.appendChild(o); }
      form.appendChild(d);
      kutu[id].setAttribute('list', d.id);
    }

    const durum = el('p', 'ky-durum');
    durum.setAttribute('role', 'status');
    const adSatiri = el('p', 'ky-ad');
    const alt = el('div', 'tp-alt');
    const sil = el('button', 'btn btn-sm ky-sil', 'Kaydı sil');
    const vazgec = el('button', 'btn btn-sm', 'Vazgeç');
    const kaydet = el('button', 'btn btn-sm btn-primary', 'Kaydet');
    sil.type = vazgec.type = 'button';
    kaydet.type = 'submit';
    sil.hidden = true;
    alt.append(sil, el('span', 'tp-bosluk'), vazgec, kaydet);
    form.prepend(bas);
    form.append(durum, alanlar, adSatiri, alt);
    bu.appendChild(form);

    // Tarayıcı pencereyi kendisi de kapatabilir (kaydederken Esc'e ikinci kez basılınca sormaz): yenisi yine açılabilsin
    const birak = () => {
      bu.remove();
      if (acik()) pen = null;
    };
    const kapat = () => {
      if (acik()) bu.close();
      birak();
    };
    bu.addEventListener('close', birak);

    function mesgulOl(evet) {
      mesgul = evet;
      kaydet.disabled = vazgec.disabled = sil.disabled = evet;
    }

    function durumYaz(metin, sinif) {
      durum.textContent = metin || '';
      durum.className = `ky-durum${sinif ? ` ${sinif}` : ''}`;
    }

    const formdaki = () => Object.fromEntries(ALAN.map((x) => [x.id, x.id === 'seri' ? K.seriOku(kutu.seri.value) || kutu.seri.value.trim() : kutu[x.id].value.trim()]));

    function hatalar(h) {
      for (const x of ALAN) {
        hataYeri[x.id].textContent = h[x.id] || '';
        hataYeri[x.id].hidden = !h[x.id];
        if (h[x.id]) kutu[x.id].setAttribute('aria-invalid', 'true');
        else kutu[x.id].removeAttribute('aria-invalid');
      }
    }

    function adYaz() {
      const k = formdaki();
      const ad = K.projeAdi({ seri: K.seriOku(k.seri), firma: k.firma, musteri: k.musteri, model: k.model });
      const degisir = !!ad && !!simdikiAd && ad !== simdikiAd;
      adSatiri.textContent = !ad ? '' : degisir
        ? `Toplu PDF ve Drive'daki ad "${simdikiAd}" yerine "${ad}" olur. Belgelerin klasörleri ve Drive'a önceden gönderilenler eski adla kalır.`
        : `Klasör ve PDF adı: ${ad}`;
      adSatiri.className = `ky-ad${degisir ? ' uyari' : ''}`;
    }

    /** Depodaki kayıt ve makinenin bilinen bilgisi: { seri, metin (kayıt yoksa null), kayit, bozuk, kimlik, belge } */
    async function oku_(s) {
      await makinelerHazir();
      const metin = await D().kaydiOku(s);
      let kayit = null;
      if (metin !== null) { try { kayit = C.kayitCoz(JSON.parse(metin), s); } catch (e) { /* bozuk dosya: aşağıda söylenir */ } }
      const m = D().bul(s);
      const belge = m ? m.belgeler.length : 0;
      return { seri: s, metin, kayit, bozuk: metin !== null && !kayit, kimlik: kayit || await D().kimlik(s), belge, ad: belge ? C.makineAdi(m) : '' };
    }

    /** Yazılan seri numarası tamamlanınca (ya da pencere makinenin sayfasından açılınca): depodaki kaydı okunur, elle
        yazılmamış alanlar dolar. Döner: okunan bilgi; okunamadıysa ya da arada başka numara yazıldıysa null */
    async function seriTamam() {
      const s = K.seriOku(kutu.seri.value);
      const tablo = K.FORMLAR.kySeri;
      const doldur = (kimlik) => dolduran.doldur(tablo, (id) => form.querySelector(`#${id}`), kimlik);
      simdikiAd = '';
      sil.hidden = true;
      baslik.textContent = 'Yeni makine';
      if (!s) {
        okunan = null;
        doldur(null);
        durumYaz('');
        adYaz();
        return null;
      }
      durumYaz('Bu seri numarası aranıyor…', 'soluk');
      const is = { seri: s, soz: oku_(s) };
      okunan = is;
      let o;
      try {
        o = await is.soz;
      } catch (e) {
        if (okunan !== is || !acik()) return null;
        okunan = null; // Kaydet yeniden dener
        durumYaz(`Depodaki kayıt okunamadı: ${hataYazi(e)}`, 'hata');
        return null;
      }
      if (okunan !== is || !acik()) return null;
      doldur(o.kimlik);
      is.goruldu = true;
      simdikiAd = o.ad;
      sil.hidden = !o.kayit && !o.bozuk;
      if (o.kayit || o.belge) baslik.textContent = o.kayit ? 'Makine kaydı' : 'Makine kaydı aç';
      if (o.bozuk) durumYaz('Kayıt dosyası bozuk, okunamadı. Bilgiler belgelerden geldi; kaydedince dosya yeniden yazılır.', 'uyari');
      else if (o.kayit) durumYaz(sabit ? '' : 'Bu makinenin kaydı var: onu düzenliyorsunuz.');
      else if (o.belge) durumYaz(`Bu makinenin ${o.belge} belgesi var. Bilgiler belgelerden geldi: kontrol edip kaydedin.`);
      else durumYaz('Bu seri numarasıyla belge yok: yeni makine.', 'soluk');
      adYaz();
      return o;
    }

    /** Zorunlu ya da yanlış yazılmış alan var mı (nedeni alanın altında yazar) */
    function eksikVar() {
      const h = C.kayitHatalari(formdaki());
      hatalar(h);
      const ilk = ALAN.find((x) => h[x.id]);
      if (ilk) kutu[ilk.id].focus();
      return !!ilk;
    }

    /** Depodaki kayıt görülmeden kaydedilmez (arama sürüyor ya da okunamadı): boş kutular var olan bilgiyi silmesin.
        Döner: kaydedilebilir mi; bilinen makine çıktıysa alanlar dolar, kullanıcı bakıp yeniden kaydeder */
    async function gorulduMu() {
      if (okunan && okunan.goruldu) return true;
      const o = await seriTamam();
      if (!o) return false;
      if (o.kayit || o.bozuk || o.belge) {
        durumYaz(`${o.kayit ? 'Bu makinenin kaydı var' : o.bozuk ? 'Bu makinenin bozuk bir kayıt dosyası var' : `Bu makinenin ${o.belge} belgesi var`}: boş bıraktığınız alanlar oradan geldi. Bakıp yeniden Kaydet'e basın.`, 'uyari');
        return false;
      }
      return !eksikVar();
    }

    async function kaydetTikla() {
      if (mesgul || eksikVar()) return;
      mesgulOl(true);
      durumYaz('Kaydediliyor…', 'soluk');
      try {
        if (!await gorulduMu()) { mesgulOl(false); return; }
        const o = await okunan.soz;
        const k = formdaki();
        if (o.kayit && o.kayit.paket) k.paket = o.kayit.paket; // formda görünmeyen alan: makineye tanımlanan standart paket
        for (const a of ['siparis', 'siparisAcan', 'siparisBelge']) if (o.kayit && o.kayit[a]) k[a] = o.kayit[a];
        // Bir şey değişmediyse depoya boş kayıt atılmaz
        const ayni = o.kayit && C.kayitMetni(Object.assign({}, k, { guncelleme: o.kayit.guncelleme })) === C.kayitMetni(o.kayit);
        durumYaz('Kaydediliyor…', 'soluk');
        const r = ayni ? null : await D().kaydiYaz(k, o.metin);
        const buradaydi = acik();
        kapat();
        if (buradaydi && location.hash.split('/')[1] !== k.seri) location.hash = `#makine/${k.seri}`;
        if (r) {
          D().bildir(r.deneme ? 'Test modu: kayıt depoya yazılmadı, yalnız bu pencerede görünür.'
            : o.metin === null ? 'Makine kaydı açıldı.' : 'Makine kaydı güncellendi.', !r.deneme);
        }
        if (sonra && buradaydi) sonra();
      } catch (e) {
        if (!acik()) { D().bildir(`Makine kaydı kaydedilemedi: ${hataYazi(e)}`); return; }
        mesgulOl(false);
        if (!e || !e.degisti) { durumYaz(`Kaydedilemedi: ${hataYazi(e)}`, 'hata'); return; }
        // Başka cihaz bu arada yazdı: yeni hâli alınır, burada elle yazılanlar kalır; kullanıcı görmeden üzerine yazılmaz
        const o = await seriTamam();
        if (!o) return;
        durumYaz(o.metin === null ? 'Kaydedilmedi: kayıt bu arada başka yerde silinmiş. Yeniden açmak için bilgilere bakıp Kaydet\'e basın.'
          : 'Kaydedilmedi: kayıt bu arada başka yerde değişmiş. Yeni hâli alındı, sizin yazdıklarınız duruyor. Bakıp yeniden Kaydet\'e basın.', 'uyari');
      }
    }

    /** Silme sorusu düğmelerin yerinde: ikinci pencere açılmaz */
    function silmeyiSor() {
      const soru = el('div', 'tp-alt ky-soru');
      const evet = el('button', 'btn btn-sm ky-sil', 'Evet, kaydı sil');
      const hayir = el('button', 'btn btn-sm', 'Vazgeç');
      evet.type = hayir.type = 'button';
      soru.append(el('span', 'ky-soru-metin', 'Yalnız makine kaydı silinir, belgelere dokunulmaz. Silinsin mi?'), el('span', 'tp-bosluk'), hayir, evet);
      alt.hidden = true;
      form.appendChild(soru);
      hayir.focus();
      hayir.addEventListener('click', () => { soru.remove(); alt.hidden = false; sil.focus(); });
      evet.addEventListener('click', async () => {
        evet.disabled = hayir.disabled = mesgul = true;
        const s = K.seriOku(kutu.seri.value);
        try {
          const r = await D().kaydiSil(s);
          kapat();
          if (!D().bul(s)) location.hash = '#makine';
          D().bildir(r.deneme ? 'Test modu: kayıt depodan silinmedi, yalnız bu pencerede kalktı.' : 'Makine kaydı silindi.', !r.deneme);
        } catch (e) {
          if (!acik()) { D().bildir(`Makine kaydı silinemedi: ${hataYazi(e)}`); return; }
          mesgul = false;
          soru.remove();
          alt.hidden = false;
          durumYaz(`Silinemedi: ${hataYazi(e)}`, 'hata');
        }
      });
    }

    form.addEventListener('input', (e) => {
      const x = ALAN.find((y) => kutu[y.id] === e.target);
      if (!x) return;
      if (hataYeri[x.id].textContent) { hataYeri[x.id].hidden = true; kutu[x.id].removeAttribute('aria-invalid'); }
      if (x.id === 'seri') { seriTamam(); return; }
      if (e.isTrusted) {
        dolduran.elle(e.target);
        if (x.id === 'firma') {
          kodElle = kutu.firma.value.trim() !== '';
          // Yazarken koda iner; yapıştırılan uzun ad da (imleç sonda değilken dokunulmaz)
          const kod = C.firmaKodu(kutu.firma.value);
          if (kod !== kutu.firma.value && kutu.firma.selectionEnd === kutu.firma.value.length) kutu.firma.value = kod;
        }
        // Firma kodu müşteri adından çıkar; daha önce bu müşteriye başka kod verilmişse odur
        if (x.id === 'musteri' && !kodElle) kutu.firma.value = bilinen.musteriler.get(kutu.musteri.value.trim()) || C.firmaKodu(kutu.musteri.value);
      } else if (x.id === 'firma') kodElle = kutu.firma.value !== ''; // belgelerden gelen kod müşteri adıyla değişmez
      adYaz();
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); kaydetTikla(); });
    vazgec.addEventListener('click', kapat);
    sil.addEventListener('click', silmeyiSor);
    bu.addEventListener('cancel', (e) => { e.preventDefault(); if (!mesgul) kapat(); });

    document.body.appendChild(bu);
    if (seri) kutu.seri.value = seri;
    kutu.seri.readOnly = sabit;
    bu.showModal();
    (sabit ? kutu.musteri : kutu.seri).focus();
    if (!anahtarVar()) {
      kaydet.disabled = true;
      durumYaz('GitHub anahtarı yok: kayıt depoya yazılamaz.', 'hata');
      const d = el('button', 'btn btn-sm', 'Veri bağlantısını aç');
      d.type = 'button';
      d.addEventListener('click', () => { kapat(); window.DocxMasa.veriAc(); });
      durum.append(' ', d);
      return;
    }
    if (seri) seriTamam();
  }

  window.DocxKayit = { ac, baslar, baslat, bagla };
})();
