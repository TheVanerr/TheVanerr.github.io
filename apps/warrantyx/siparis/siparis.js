/* Sipariş kaydı sayfası (https://thevanerr.github.io/siparis/): dışarıdaki hesap yalnız bu sayfayı kullanır. Yetkiyi sayfa
   değil sunucu işlevi denetler (sunucu/siparis-kayit.mjs). PDF'ler WarrantyX'in kendi koduyla bu tarayıcıda üretilir.
   Oturum bu cihazda kalır (localStorage: siparis_oturum), Çıkış siler; uygulama olarak kurulunca her açılışta giriş istenmez.
   PWA: sw.js + manifest.webmanifest. Test modunda ve web adresi dışında kapalıdır: gerçek kayıt açılmasın. */
(function () {
  'use strict';

  const SB_URL = 'https://rhrhueocmcjtntkyyack.supabase.co';
  const SB_KEY = 'sb_publishable_T0ZpujhmI_kBuuT4M6U1Gw_BCdweMf-'; // herkese açık anahtar, kabuk/google.js'tekinin aynısı
  const ISLEV = `${SB_URL}/functions/v1/siparis-kayit`;
  const OTURUM = 'siparis_oturum';
  const GIRIS = 'siparis_giris';
  const ADLAR = { garanti: 'Garanti belgesi', ce: 'CE belgesi' };
  const SURE = { '13ay': '13 ay', '2yil': '2 yıl' };
  const DURUMLAR = [['', 'Hepsi'], ['bekliyor', 'Doğrulama bekliyor'], ['dogrulandi', 'Doğrulandı']];
  const K = window.WxKayit;
  const lsOku = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const lsYaz = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const $ = (id) => document.getElementById(id);
  let siparisler = [];
  let ayarlar = null;
  const TERCIH = 'siparis_gorunum';
  const tercih = Object.assign({ sira: 'son', grup: '' }, lsOku(TERCIH)); // bu cihazda hatırlanır
  const suzgec = { durum: '', model: '', musteri: '', teslim: '' };
  let yeniSeri = '';

  function el(etiket, sinif, metin) {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin !== undefined) e.textContent = metin;
    return e;
  }

  function girisEkrani(metin, hata, dugme = true) {
    for (const id of ['onizleme', 'pencere']) if ($(id).open) $(id).close();
    for (const id of ['ray', 'ust', 'liste']) $(id).hidden = true;
    $('girisEkrani').hidden = false;
    $('giris').hidden = !dugme;
    $('girisDurum').textContent = metin;
    $('girisDurum').classList.toggle('hata', !!hata);
  }

  let bildirimSaati = 0;
  function bildir(metin, tamam, kalici) {
    clearTimeout(bildirimSaati);
    $('bildirim').textContent = metin;
    $('bildirim').classList.toggle('tamam', !!tamam);
    $('bildirim').hidden = false;
    if (!kalici) bildirimSaati = setTimeout(() => { $('bildirim').hidden = true; }, 7000);
  }

  function oturumuKapat() {
    localStorage.removeItem(OTURUM);
    siparisler = [];
    ayarlar = null;
    $('kartlar').replaceChildren();
    $('hesap').textContent = '';
    $('form').reset();
  }
  /** Oturum düştüyse giriş ekranına döner; @returns döndü mü */
  function oturumBitti(e) {
    if (!e.giris) return false;
    oturumuKapat();
    girisEkrani(e.message, true);
    return true;
  }

  const oturumYaz = (token, yenile, sure) => lsYaz(OTURUM, { token, yenile, bitis: Date.now() + (Number(sure) || 3600) * 1000 });
  const girisHatasi = () => Object.assign(new Error('Oturumun süresi doldu, yeniden giriş yapın.'), { giris: true });

  /** Geçerli jeton; süresi dolmak üzereyse yenilenir (iki pencere aynı anda yenilemesin diye kilitle) */
  async function jetonAl() {
    const gecerli = () => { const o = lsOku(OTURUM); if (!o || !o.token) throw girisHatasi(); return o.bitis > Date.now() + 90000 ? o.token : ''; };
    const yenile = async () => {
      const hazir = gecerli();
      if (hazir) return hazir;
      let r;
      try {
        r = await fetch(`${SB_URL}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', cache: 'no-store',
          headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: lsOku(OTURUM).yenile || '' }) });
      } catch { throw new Error('Sunucuya ulaşılamadı. İnternet bağlantısını denetleyin.'); }
      if (r.status === 429 || r.status >= 500) throw new Error('Giriş yenilenemedi, biraz sonra yeniden deneyin.');
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.access_token) throw girisHatasi();
      if (!lsOku(OTURUM)) throw girisHatasi(); // bu sırada çıkış yapıldı
      oturumYaz(d.access_token, d.refresh_token, d.expires_in);
      return d.access_token;
    };
    return gecerli() || (navigator.locks ? navigator.locks.request(OTURUM, yenile) : yenile());
  }

  async function cagir(govde) {
    const jeton = await jetonAl();
    let r;
    try {
      r = await fetch(ISLEV, { method: 'POST', cache: 'no-store', body: JSON.stringify(govde),
        headers: { apikey: SB_KEY, Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' } });
    } catch { throw new Error('Sunucuya ulaşılamadı. İnternet bağlantısını denetleyin.'); }
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.tamam) return d;
    const e = new Error(d.hata || `Sunucu hatası (${r.status}).`);
    e.giris = r.status === 401 || r.status === 403;
    throw e;
  }

  /* ─── PDF: WarrantyX > app.js > pdfOlustur'un aynısı ───── */

  let yazi = null;
  function yaziTipleri() {
    if (!yazi) {
      yazi = new Promise((tamam, olmadi) => {
        const s = document.createElement('script');
        s.src = '/docx/apps/warrantyx/assets/gomulu-yazitipi.js';
        s.onload = tamam;
        s.onerror = () => olmadi(new Error('yazı tipleri yüklenemedi'));
        document.head.append(s);
      }).then(() => PidPdfDom.loadFonts(async (f) => {
        const b = window.WX_YAZITIPI && window.WX_YAZITIPI[f];
        return b ? { ok: true, bytes: WxDb.base64ToBytes(b) } : { ok: false };
      })).then(() => { PidPdfDom.useOnScreen('Caladea'); PidPdfDom.useOnScreen('Barlow Semi Condensed'); });
      yazi.catch(() => { yazi = null; });
    }
    return yazi;
  }

  async function pdfIndir(tur, belge, ayarlar) {
    const kok = $('printRoot');
    await yaziTipleri();
    PidPdfDom.begin();
    try {
      kok.replaceChildren();
      await document.fonts.ready;
      for (const [dil] of tur === 'ce' ? WxMetin.CE_DIL_SIRASI : WxMetin.DIL_SIRASI) { // belge hep üç dilde
        if (tur === 'ce') WxCe.olustur(kok, belge, dil, new Map(), ayarlar);
        else WxBelge.olustur(kok, belge, ayarlar, dil);
      }
      await Promise.all([...kok.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
      await new Promise((r) => { setTimeout(r, 200); });
      const ad = K.pdfDosyaAdi(belge, tur);
      const pdf = await PidPdfDom.render(kok, { title: ad.replace(/\.pdf$/, ''), producer: 'WarrantyX' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([pdf.bytes], { type: 'application/pdf' }));
      a.download = ad;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 120000);
    } finally {
      kok.replaceChildren();
      PidPdfDom.end();
    }
  }

  /* ─── Kartlar ───────────────────────────────────────────── */

  const tarihTr = (s) => String(s || '').split('-').reverse().join('.');
  const duz = (s) => String(s || '').toLocaleLowerCase('tr-TR');

  function belgeDugmesi(s, tur) {
    if (tur === 'ce' && s.ceImzali) {
      const n = el('span', 'soluk', 'CE tamamlandı');
      n.title = 'CE belgesi son hâlini aldı; imzalı kopyasını Dolfin\'den isteyin';
      return n;
    }
    const b = el('button', 'btn btn-sm', tur === 'ce' ? 'CE belgesi' : 'Garanti');
    b.type = 'button';
    b.disabled = !s.belgeler[tur];
    b.title = b.disabled ? 'Bu belge bu sayfadan oluşturulmadı' : `${ADLAR[tur]}${tur === 'ce' ? ' (imzasız)' : ''}: önizle, PDF indir`;
    b.setAttribute('aria-label', `${s.seri} ${b.title}`);
    b.addEventListener('click', () => onizle(s, tur));
    return b;
  }

  function kart(s) {
    const k = el('article', `mk-kart${s.seri === yeniSeri ? ' sp-yeni' : ''}`);
    const resim = el('div', 'mk-resim sp-simge');
    const tamam = s.durum === 'dogrulandi';
    const rozet = el('span', `mk-kart-denetim sp-rozet ${tamam ? 'tamam' : 'uyari'}`, tamam ? 'Doğrulandı' : 'Doğrulama bekliyor');
    if (!tamam) rozet.title = 'Teslim tarihi Dolfin\'de onaylanınca "Doğrulandı" olur; tarih değişirse belgeler de güncellenir';
    resim.append(DocxSimgeler.svg('makine'), rozet);
    const bilgi = el('dl', 'sp-bilgi');
    bilgi.append(el('dt', '', 'Teslim'), el('dd', '', tarihTr(s.teslim) || '-'));
    if (s.garanti) bilgi.append(el('dt', '', 'Garanti'), el('dd', '', SURE[s.garanti] || s.garanti));
    const pdf = el('div', 'sp-pdf');
    pdf.append(belgeDugmesi(s, 'garanti'), belgeDugmesi(s, 'ce'));
    const alt = el('div', 'mk-kart-alt', 'Son değişiklik');
    alt.append(el('span', 'mk-zaman', new Date(s.guncelleme).toLocaleDateString('tr-TR')));
    k.append(resim, el('div', 'mk-seri', s.seri), el('div', 'mk-model', s.model), el('div', 'mk-firma', s.musteri), bilgi, pdf, alt);
    return k;
  }

  const anahtar = (s) => String(s || '').toLocaleUpperCase('tr-TR').replace(/İ/g, 'I').replace(/[\s.-]+/g, ' ').trim(); // yazım farkı ayrı grup olmaz
  const abc = (a, b) => anahtar(a).localeCompare(anahtar(b), 'tr', { numeric: true });
  const sonOnce = (a, b) => String(b.guncelleme).localeCompare(String(a.guncelleme)) || b.seri.localeCompare(a.seri);
  const SIRALAR = {
    son: sonOnce,
    seri: (a, b) => b.seri.localeCompare(a.seri),
    model: (a, b) => abc(a.model, b.model) || sonOnce(a, b),
    musteri: (a, b) => abc(a.musteri, b.musteri) || sonOnce(a, b),
    // Bugünden sonrakiler yakından uzağa, geçmişler onların altında
    teslim: (a, b) => (gunKaldi(a) < 0) - (gunKaldi(b) < 0) || Math.abs(gunKaldi(a)) - Math.abs(gunKaldi(b)) || sonOnce(a, b)
  };
  const gunKaldi = (s) => { const n = new Date(); return Math.round((new Date(`${s.teslim}T00:00:00`) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 86400000); };
  const SUZER = {
    durum: (s, v) => s.durum === v,
    model: (s, v) => anahtar(s.model) === v,
    musteri: (s, v) => anahtar(s.musteri) === v,
    teslim: (s, v) => (v === 'gecen' ? gunKaldi(s) < 0 : gunKaldi(s) >= 0 && gunKaldi(s) <= Number(v))
  };
  /** Süzgeçlerin hepsinden geçiyor mu; haric: sayılırken kendisi uygulanmayan süzgeç */
  const gecer = (s, haric) => Object.keys(SUZER).every((k) => k === haric || !suzgec[k] || SUZER[k](s, suzgec[k]));

  /** Makine ve müşteri seçenekleri siparişlerden çıkar, sayılarıyla */
  function secenekler(kutu, alan, hepsi) {
    const say = new Map();
    for (const s of siparisler) {
      const a = anahtar(s[alan]);
      if (!say.has(a)) say.set(a, { ad: s[alan], n: 0 });
      if (gecer(s, alan)) say.get(a).n += 1;
    }
    if (!say.has(suzgec[alan])) suzgec[alan] = '';
    const secenek = (deger, ad) => { const o = el('option', '', ad); o.value = deger; return o; };
    kutu.replaceChildren(secenek('', hepsi), ...[...say].filter(([a, x]) => x.n || a === suzgec[alan]).sort((a, b) => abc(a[0], b[0])).map(([a, x]) => secenek(a, `${x.ad} (${x.n})`)));
    kutu.value = suzgec[alan];
    kutu.classList.toggle('dolu', !!suzgec[alan]);
  }

  function kartlariCiz(secilen) {
    const izgara = (liste) => { const d = el('div', 'mk-kartlar'); d.append(...liste.map(kart)); return d; };
    if (!tercih.grup) { $('kartlar').replaceChildren(izgara(secilen)); return; }
    const gruplar = new Map();
    for (const s of secilen) {
      const a = anahtar(s[tercih.grup]);
      if (!gruplar.has(a)) gruplar.set(a, []);
      gruplar.get(a).push(s);
    }
    $('kartlar').replaceChildren(...[...gruplar].sort((a, b) => abc(a[0], b[0])).map(([, liste]) => {
      const g = el('section', 'sp-grup');
      const bas = el('div', 'mk-grup-bas');
      bas.append(el('h2', '', liste[0][tercih.grup]), el('span', 'soluk', `${liste.length} sipariş`));
      g.append(bas, izgara(liste));
      return g;
    }));
  }

  function ciz() {
    const sayi = (d) => siparisler.filter((s) => (!d || s.durum === d) && gecer(s, 'durum')).length;
    $('suz').replaceChildren(...DURUMLAR.map(([d, ad]) => {
      const b = el('button', 'mk-suz-dugme', ad);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(suzgec.durum === d));
      b.append(el('span', '', sayi(d)));
      b.addEventListener('click', () => { suzgec.durum = d; ciz(); $('suz').querySelector('[aria-pressed="true"]').focus(); });
      return b;
    }));
    secenekler($('sModel'), 'model', 'Bütün makineler');
    secenekler($('sMusteri'), 'musteri', 'Bütün müşteriler');
    $('sTeslim').value = suzgec.teslim;
    $('sTeslim').classList.toggle('dolu', !!suzgec.teslim);
    if (!SIRALAR[tercih.sira]) tercih.sira = 'son';
    $('sira').value = tercih.sira;
    for (const b of $('grup').children) b.setAttribute('aria-pressed', String(b.dataset.grup === tercih.grup));
    const parcalar = duz($('ara').value).split(/\s+/).filter(Boolean);
    const secilen = siparisler.filter((s) => gecer(s) && parcalar.every((p) => duz(`${s.seri} ${s.model} ${s.musteri}`).includes(p))).sort(SIRALAR[tercih.sira]);
    $('temizle').hidden = !parcalar.length && !Object.values(suzgec).some(Boolean);
    $('sayi').textContent = secilen.length === siparisler.length ? `${siparisler.length} sipariş` : `${secilen.length} / ${siparisler.length} sipariş`;
    kartlariCiz(secilen);
    $('bos').hidden = secilen.length > 0;
    $('bos').textContent = siparisler.length ? 'Aramaya ve süzgeçlere uyan sipariş yok.' : 'Henüz sipariş yok. "Yeni sipariş" ile ilk kaydı açın.';
    $('araclar').hidden = !siparisler.length;
  }

  function suzgeciTemizle() {
    for (const k of Object.keys(suzgec)) suzgec[k] = '';
    $('ara').value = '';
  }

  async function yukle() {
    const d = await cagir({ islem: 'liste' });
    siparisler = d.siparisler;
    ayarlar = K.ayarlariNormalize(d.ayarlar);
    $('hesap').textContent = d.eposta;
    $('girisEkrani').hidden = true;
    for (const id of ['ray', 'ust', 'liste']) $(id).hidden = false;
    ciz();
  }

  /* ─── Önizleme (WarrantyX > app.js > onizle'nin aynısı) ──── */

  const OLCEKLER = [0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.5, 2];
  let on = null; // { s: kart ya da taslak, tur, dil, olcek, taslak: gönderilecek form bilgisi }
  let mesgul = false;

  function onDurum(metin, hata) {
    $('onDurum').textContent = metin;
    $('onDurum').classList.toggle('hata', !!hata);
  }
  const olcek = () => on.olcek || Math.max(0.3, Math.min(1, ($('onAlan').clientWidth - 32) / WxBelge.PAGE_W));
  function olcekle() {
    const k = olcek();
    for (const y of $('onSayfalar').children) {
      y.style.width = `${WxBelge.PAGE_W * k}px`;
      y.style.height = `${WxBelge.PAGE_H * k}px`;
      y.firstElementChild.style.transform = `scale(${k})`;
    }
    $('onOlcek').textContent = `${Math.round(k * 100)}%`;
  }

  function onCiz() {
    const { s, tur, dil } = on;
    $('onAd').textContent = on.taslak ? `Yeni sipariş: ${s.seri}` : s.seri;
    $('onAlt').textContent = `${s.model} · ${s.musteri} · Teslim ${tarihTr(s.teslim)}`;
    for (const b of $('onTur').children) { b.hidden = !s.belgeler[b.dataset.tur]; b.setAttribute('aria-pressed', String(b.dataset.tur === tur)); }
    for (const b of $('onDil').children) b.setAttribute('aria-pressed', String(b.dataset.dil === dil));
    $('onKapat').textContent = on.taslak ? 'Bilgileri düzelt' : 'Kapat';
    $('onPdf').hidden = !!on.taslak;
    $('onOlustur').hidden = !on.taslak;
    const kok = $('measureRoot');
    kok.replaceChildren();
    const sayfalar = tur === 'ce' ? WxCe.olustur(kok, s.belgeler.ce, dil, new Map(), ayarlar) : WxBelge.olustur(kok, s.belgeler.garanti, ayarlar, dil);
    $('onSayfalar').replaceChildren(...sayfalar.map((p) => { const y = el('div', 'sp-on-yer'); y.append(p); return y; }));
    kok.replaceChildren();
    olcekle();
  }

  async function onizle(s, tur, taslak) {
    on = { s, tur, dil: 'tr', olcek: 0, taslak };
    const bu = on;
    onDurum('');
    $('onSayfalar').replaceChildren();
    $('onizleme').showModal();
    onCiz();
    $('onAlan').scrollTop = 0;
    // Yazı tipleri gelince sayfa bölünmesi değişebilir: yeniden dizilir
    try { await yaziTipleri(); await document.fonts.ready; if (on === bu && !mesgul) onCiz(); } catch { /* yedek yazı tipiyle görünür */ }
  }

  function mesgulOl(evet) {
    mesgul = evet;
    for (const b of $('onizleme').querySelectorAll('button')) b.disabled = evet;
  }

  for (const b of $('onTur').children) b.addEventListener('click', () => { on.tur = b.dataset.tur; onDurum(''); onCiz(); $('onAlan').scrollTop = 0; });
  for (const b of $('onDil').children) b.addEventListener('click', () => { on.dil = b.dataset.dil; onCiz(); });
  $('onOlcek').addEventListener('click', () => { on.olcek = 0; olcekle(); });
  $('onBuyut').addEventListener('click', () => { const k = olcek(); on.olcek = OLCEKLER.find((z) => z > k + 0.001) || k; olcekle(); });
  $('onKucult').addEventListener('click', () => { const k = olcek(); on.olcek = [...OLCEKLER].reverse().find((z) => z < k - 0.001) || k; olcekle(); });
  window.addEventListener('resize', () => { if ($('onizleme').open && !on.olcek) olcekle(); });
  $('onKapat').addEventListener('click', () => $('onizleme').close());
  $('onizleme').addEventListener('cancel', (o) => { if (mesgul) o.preventDefault(); });
  $('onizleme').addEventListener('close', () => { $('onSayfalar').replaceChildren(); });
  $('onPdf').addEventListener('click', async () => {
    mesgulOl(true);
    onDurum('PDF hazırlanıyor…');
    try { await pdfIndir(on.tur, on.s.belgeler[on.tur], ayarlar); onDurum(`${ADLAR[on.tur]} indirildi (Türkçe, İngilizce, Almanca).`); }
    catch (e) { onDurum(`PDF oluşturulamadı: ${e.message}`, true); }
    finally { mesgulOl(false); }
  });

  /* ─── Yeni sipariş: bilgiler → önizleme → Oluştur ───────── */

  function formDurum(metin, hata) {
    $('formDurum').textContent = metin;
    $('formDurum').classList.toggle('hata', !!hata);
  }
  /** Kaydedilmemiş siparişin belgeleri; sunucunun yazacağıyla aynı görünür (sunucu/siparis-kayit.mjs > dosyalar) */
  function taslakKart(g) {
    const ortak = { seriNo: g.seri, model: g.model, musteri: g.musteri };
    return { ...g, belgeler: {
      garanti: K.belgeNormalize({ ...ortak, teslimTarihi: g.teslim, garantiSuresi: g.garanti }),
      ce: K.ceNormalize({ ...ortak, imalYili: g.teslim.slice(0, 4), tarih: g.teslim })
    } };
  }

  $('yeni').addEventListener('click', () => { formDurum(''); $('pencere').showModal(); });
  $('vazgec').addEventListener('click', () => $('pencere').close());
  $('form').addEventListener('submit', (o) => {
    o.preventDefault();
    const g = Object.fromEntries([...new FormData($('form'))].map(([k, v]) => [k, v.replace(/\s+/g, ' ').trim()]));
    if (!g.model || !g.musteri) { formDurum('Makine modelini ve müşteriyi yazın.', true); return; }
    if (/^[0-9]{2}00/.test(g.seri)) { formDurum('Bu seri numarası standart paketlere ayrılmıştır.', true); return; }
    formDurum('');
    onizle(taslakKart(g), 'garanti', g);
  });
  $('onOlustur').addEventListener('click', async () => {
    mesgulOl(true);
    onDurum('Oluşturuluyor…');
    try {
      const d = await cagir(on.taslak);
      yeniSeri = d.siparis.seri;
      siparisler = [d.siparis, ...siparisler.filter((s) => s.seri !== yeniSeri)];
      ayarlar = K.ayarlariNormalize(d.ayarlar);
      suzgeciTemizle();
      $('form').reset();
      $('pencere').close();
      ciz();
      const adlar = d.eklenen.map((t) => ({ kayit: 'makine kaydı', garanti: 'garanti belgesi', ce: 'CE belgesi' })[t]);
      const metin = `${yeniSeri} için oluşturuldu: ${adlar.join(', ')}.`;
      bildir(metin, true);
      // Önizleme açık kalır: PDF hemen indirilebilir
      const tur = d.siparis.belgeler[on.tur] ? on.tur : Object.keys(d.siparis.belgeler)[0];
      if (tur) { on = { ...on, s: d.siparis, tur, taslak: null }; onCiz(); onDurum(`${metin} PDF'i şimdi ya da sonra kartından indirebilirsiniz.`); }
      else $('onizleme').close();
    } catch (e) {
      if (!oturumBitti(e)) onDurum(e.message, true);
    } finally {
      mesgulOl(false);
    }
  });

  $('ara').addEventListener('input', ciz);
  for (const [id, alan] of [['sModel', 'model'], ['sMusteri', 'musteri'], ['sTeslim', 'teslim']]) $(id).addEventListener('change', () => { suzgec[alan] = $(id).value; ciz(); });
  $('temizle').addEventListener('click', () => { suzgeciTemizle(); ciz(); $('ara').focus(); });
  $('sira').addEventListener('change', () => { tercih.sira = $('sira').value; lsYaz(TERCIH, tercih); ciz(); });
  for (const b of $('grup').children) b.addEventListener('click', () => { tercih.grup = b.dataset.grup; lsYaz(TERCIH, tercih); ciz(); });
  $('yenile').addEventListener('click', async () => {
    $('yenile').disabled = true;
    try { await yukle(); bildir('Liste yenilendi.', true); } catch (e) { if (!oturumBitti(e)) bildir(e.message); } finally { $('yenile').disabled = false; }
  });

  /* ─── Giriş ─────────────────────────────────────────────── */

  $('giris').addEventListener('click', () => {
    if (lsOku(OTURUM)) { ac(); return; } // giriş duruyor, liste okunamamıştı
    lsYaz(GIRIS, Date.now());
    location.href = `${SB_URL}/auth/v1/authorize?provider=google&prompt=select_account&redirect_to=${encodeURIComponent(`${location.origin}/siparis/`)}`;
  });
  $('cikis').addEventListener('click', () => {
    const jeton = (lsOku(OTURUM) || {}).token;
    if (jeton) fetch(`${SB_URL}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${jeton}` } }).catch(() => {});
    oturumuKapat();
    $('bildirim').hidden = true;
    girisEkrani('Çıkış yapıldı.');
  });

  /* ─── Uygulama olarak kurma (PWA) ───────────────────────── */

  let kurIstegi = null;
  const kurGoster = (istek) => { kurIstegi = istek; for (const b of document.querySelectorAll('.sp-kur')) b.hidden = !istek; };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); kurGoster(e); });
  window.addEventListener('appinstalled', () => kurGoster(null));
  for (const b of document.querySelectorAll('.sp-kur')) b.addEventListener('click', () => { const e = kurIstegi; kurGoster(null); if (e) e.prompt(); });

  async function ac() {
    $('giris').textContent = 'Google ile giriş yap';
    girisEkrani('Siparişler okunuyor…', false, false);
    try { await yukle(); } catch (e) {
      if (oturumBitti(e)) return;
      girisEkrani(e.message, true);
      $('giris').textContent = 'Yeniden dene';
    }
  }

  function basla() {
    for (const k of document.querySelectorAll('[data-simge]')) k.append(DocxSimgeler.svg(k.dataset.simge));
    const p = new URLSearchParams(location.hash.slice(1));
    const basladi = Date.now() - (lsOku(GIRIS) || 0) < 15 * 60000; // girişi bu cihaz başlatmadıysa adresteki jeton alınmaz
    if (location.hash) history.replaceState(null, '', location.pathname);
    if (window.__DOCX_TEST_AYAR || location.protocol !== 'https:') { girisEkrani('Bu sayfa yalnız web adresinde çalışır; test modunda kapalıdır.', false, false); return; }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { /* çevrimdışı açılmaz, sayfa çalışır */ });
    localStorage.removeItem(GIRIS);
    if (p.get('access_token') && basladi) oturumYaz(p.get('access_token'), p.get('refresh_token'), p.get('expires_in'));
    if (p.get('error')) girisEkrani('Giriş tamamlanmadı, yeniden deneyin.', true);
    else if (!lsOku(OTURUM)) girisEkrani('Size yetki verilen Google hesabıyla girin.');
    else ac();
  }
  basla();
})();
