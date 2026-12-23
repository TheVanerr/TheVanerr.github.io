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
  let suz = '';
  let yeniSeri = '';

  function el(etiket, sinif, metin) {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin !== undefined) e.textContent = metin;
    return e;
  }

  function girisEkrani(metin, hata, dugme = true) {
    if ($('pencere').open) $('pencere').close();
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

  function pdfDugmesi(s, tur) {
    if (tur === 'ce' && s.ceImzali) {
      const n = el('span', 'soluk', 'CE tamamlandı');
      n.title = 'CE belgesi son hâlini aldı; imzalı kopyasını Dolfin\'den isteyin';
      return n;
    }
    const b = el('button', 'btn btn-sm', tur === 'ce' ? 'CE PDF' : 'Garanti PDF');
    b.type = 'button';
    b.disabled = !s.belgeler[tur];
    b.title = b.disabled ? 'Bu belge bu sayfadan oluşturulmadı' : `${ADLAR[tur]}${tur === 'ce' ? ' (imzasız)' : ''}: PDF indir`;
    b.setAttribute('aria-label', `${s.seri} ${b.title}`);
    b.addEventListener('click', async () => {
      const hepsi = [...$('kartlar').querySelectorAll('.sp-pdf button:not(:disabled)')];
      hepsi.forEach((x) => { x.disabled = true; });
      $('yenile').disabled = true;
      bildir('PDF hazırlanıyor…', true, true);
      try { await pdfIndir(tur, s.belgeler[tur], ayarlar); bildir(`${s.seri} · ${ADLAR[tur]} indirildi.`, true); }
      catch (e) { bildir(`PDF oluşturulamadı: ${e.message}`); }
      finally { hepsi.forEach((x) => { x.disabled = false; }); $('yenile').disabled = false; }
    });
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
    pdf.append(pdfDugmesi(s, 'garanti'), pdfDugmesi(s, 'ce'));
    const alt = el('div', 'mk-kart-alt', 'Son değişiklik');
    alt.append(el('span', 'mk-zaman', new Date(s.guncelleme).toLocaleDateString('tr-TR')));
    k.append(resim, el('div', 'mk-seri', s.seri), el('div', 'mk-model', s.model), el('div', 'mk-firma', s.musteri), bilgi, pdf, alt);
    return k;
  }

  function ciz() {
    const sayi = (d) => siparisler.filter((s) => !d || s.durum === d).length;
    if (!sayi(suz)) suz = '';
    $('suz').replaceChildren(...DURUMLAR.filter(([d]) => !d || sayi(d)).map(([d, ad]) => {
      const b = el('button', 'mk-suz-dugme', ad);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(suz === d));
      b.append(el('span', '', sayi(d)));
      b.addEventListener('click', () => { suz = d; ciz(); $('suz').querySelector('[aria-pressed="true"]').focus(); });
      return b;
    }));
    const ara = duz($('ara').value.trim());
    const secilen = siparisler.filter((s) => (!suz || s.durum === suz) && duz(`${s.seri} ${s.model} ${s.musteri}`).includes(ara));
    $('sayi').textContent = secilen.length === siparisler.length ? `${siparisler.length} sipariş` : `${secilen.length} / ${siparisler.length} sipariş`;
    $('kartlar').replaceChildren(...secilen.map(kart));
    $('bos').hidden = secilen.length > 0;
    $('bos').textContent = siparisler.length ? 'Aramaya uyan sipariş yok.' : 'Henüz sipariş yok. "Yeni sipariş" ile ilk kaydı açın.';
    $('suz').hidden = !siparisler.length;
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

  /* ─── Yeni sipariş ──────────────────────────────────────── */

  let kaydediyor = false;
  function formDurum(metin, hata) {
    $('formDurum').textContent = metin;
    $('formDurum').classList.toggle('hata', !!hata);
  }
  $('yeni').addEventListener('click', () => { formDurum(''); $('pencere').showModal(); });
  $('vazgec').addEventListener('click', () => { if (!kaydediyor) $('pencere').close(); });
  $('pencere').addEventListener('cancel', (o) => { if (kaydediyor) o.preventDefault(); });
  $('form').addEventListener('submit', async (o) => {
    o.preventDefault();
    if (kaydediyor) return;
    kaydediyor = true;
    $('gonder').disabled = $('vazgec').disabled = true;
    formDurum('Kaydediliyor…');
    try {
      const d = await cagir(Object.fromEntries(new FormData($('form'))));
      yeniSeri = d.siparis.seri;
      siparisler = [d.siparis, ...siparisler.filter((s) => s.seri !== yeniSeri)];
      ayarlar = K.ayarlariNormalize(d.ayarlar);
      suz = '';
      $('ara').value = '';
      $('form').reset();
      $('pencere').close();
      ciz();
      const adlar = d.eklenen.map((t) => ({ kayit: 'makine kaydı', garanti: 'garanti belgesi', ce: 'CE belgesi' })[t]);
      bildir(`${yeniSeri} için oluşturuldu: ${adlar.join(', ')}.`, true);
    } catch (e) {
      if (!oturumBitti(e)) formDurum(e.message, true);
    } finally {
      kaydediyor = false;
      $('gonder').disabled = $('vazgec').disabled = false;
    }
  });

  $('ara').addEventListener('input', ciz);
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
