/* Sipariş kaydı sayfası (https://thevanerr.github.io/siparis/): dışarıdaki hesap yalnız bu sayfayı kullanır. Yetkiyi sayfa
   değil sunucu işlevi denetler (sunucu/siparis-kayit.mjs). PDF'ler WarrantyX'in kendi koduyla bu tarayıcıda üretilir.
   Oturum yalnız bu sekmede durur (sessionStorage). Test modunda ve web adresi dışında kapalıdır: gerçek kayıt açılmasın. */
(function () {
  'use strict';

  const SB_URL = 'https://rhrhueocmcjtntkyyack.supabase.co';
  const SB_KEY = 'sb_publishable_T0ZpujhmI_kBuuT4M6U1Gw_BCdweMf-'; // herkese açık anahtar, kabuk/google.js'tekinin aynısı
  const ISLEV = `${SB_URL}/functions/v1/siparis-kayit`;
  const OTURUM = 'siparis_oturum';
  const GIRIS = 'siparis_giris';
  const ADLAR = { garanti: 'Garanti belgesi', ce: 'CE uygunluk beyanı (imzasız)' };
  const K = window.WxKayit;
  const $ = (id) => document.getElementById(id);

  function durum(metin, hata) {
    $('durum').textContent = metin;
    $('durum').classList.toggle('hata', !!hata);
  }
  function ekran(ad) {
    $('giris').hidden = ad !== 'giris';
    $('form').hidden = ad !== 'form';
    $('sonuc').hidden = ad !== 'sonuc';
    $('cikis').hidden = ad === 'giris' || ad === '';
  }

  async function cagir(govde) {
    let r;
    try {
      r = await fetch(ISLEV, { method: 'POST', cache: 'no-store', body: JSON.stringify(govde),
        headers: { apikey: SB_KEY, Authorization: `Bearer ${sessionStorage.getItem(OTURUM) || ''}`, 'Content-Type': 'application/json' } });
    } catch { throw new Error('Sunucuya ulaşılamadı. İnternet bağlantısını denetleyin.'); }
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.tamam) return d;
    const e = new Error(d.hata || `Sunucu hatası (${r.status}).`);
    e.giris = r.status === 401 || r.status === 403;
    throw e;
  }

  function hataGoster(e) {
    if (e.giris) { sessionStorage.removeItem(OTURUM); ekran('giris'); }
    durum(e.message, true);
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

  function sonucGoster(seri, d) {
    const ayarlar = K.ayarlariNormalize(d.ayarlar);
    $('pdfler').replaceChildren(...Object.entries(d.belgeler).map(([tur, belge]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sp-ana';
      b.textContent = `${ADLAR[tur]}: PDF indir`;
      b.addEventListener('click', async () => {
        const hepsi = [...$('pdfler').children];
        hepsi.forEach((x) => { x.disabled = true; });
        try { durum('PDF hazırlanıyor…'); await pdfIndir(tur, belge, ayarlar); durum(`${ADLAR[tur]} indirildi.`); }
        catch (e) { durum(`PDF oluşturulamadı: ${e.message}`, true); }
        finally { hepsi.forEach((x) => { x.disabled = false; }); }
      });
      return b;
    }));
    ekran('sonuc');
    const adlar = d.eklenen.map((t) => ({ kayit: 'makine kaydı', garanti: 'garanti belgesi', ce: 'CE belgesi' })[t]);
    durum(`${seri} için oluşturuldu: ${adlar.join(', ')}. PDF'leri şimdi indirin; bu sayfa kapanınca buradan yeniden açılamaz.`);
  }

  /* ─── Giriş ─────────────────────────────────────────────── */

  $('giris').addEventListener('click', () => {
    sessionStorage.setItem(GIRIS, '1');
    location.href = `${SB_URL}/auth/v1/authorize?provider=google&prompt=select_account&redirect_to=${encodeURIComponent(`${location.origin}/siparis/`)}`;
  });
  $('cikis').addEventListener('click', () => {
    const jeton = sessionStorage.getItem(OTURUM);
    sessionStorage.removeItem(OTURUM);
    if (jeton) fetch(`${SB_URL}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${jeton}` } }).catch(() => {});
    $('form').reset();
    ekran('giris');
    durum('Çıkış yapıldı.');
  });
  $('yeni').addEventListener('click', () => { $('form').reset(); ekran('form'); durum('Sipariş bilgilerini yazın.'); });
  $('form').addEventListener('submit', async (o) => {
    o.preventDefault();
    const g = Object.fromEntries(new FormData($('form')));
    $('gonder').disabled = true;
    durum('Kaydediliyor…');
    try { sonucGoster(g.seri, await cagir(g)); } catch (e) { hataGoster(e); } finally { $('gonder').disabled = false; }
  });

  async function basla() {
    const p = new URLSearchParams(location.hash.slice(1));
    const basladi = sessionStorage.getItem(GIRIS);
    if (location.hash) history.replaceState(null, '', location.pathname);
    ekran('');
    if (window.__DOCX_TEST_AYAR || location.protocol !== 'https:') { durum('Bu sayfa yalnız web adresinde çalışır; test modunda kapalıdır.'); return; }
    sessionStorage.removeItem(GIRIS);
    if (p.get('access_token') && basladi) sessionStorage.setItem(OTURUM, p.get('access_token'));
    if (p.get('error')) { ekran('giris'); durum('Giriş tamamlanmadı, yeniden deneyin.', true); return; }
    if (!sessionStorage.getItem(OTURUM)) { ekran('giris'); durum('Sipariş kaydı açmak için size yetki verilen Google hesabıyla girin.'); return; }
    try {
      const d = await cagir({ islem: 'giris' });
      ekran('form');
      durum(`${d.eposta} · Sipariş bilgilerini yazın.`);
    } catch (e) {
      ekran('giris');
      hataGoster(e);
    }
  }
  basla();
})();
