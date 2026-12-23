/* Google girişi: DOCX'in anahtarları kullanıcının kendi hesabında durur (ana ekran > Veri bağlantısı; ekranı kabuk/anahtar.js).
   Yeni bilgisayarda bir kez Google ile girilir: GitHub anahtarı (docx_github) ve Drive bağlantısı (docx_drive) hesaptan iner.
   Bir cihazda yenilenen anahtar hesaba yazılır, öbür cihazlar bir sonraki açılışta ya da pencereye dönünce alır. Uygulamalar
   anahtarı yine localStorage'dan okur (storage olayıyla kendiliğinden yeniden bağlanırlar), bu dosyayı bilmezler.
   Hesap: KaliteX'in Supabase projesi, docx_ayarlar tablosu (kalitex/kalite/supabase-okuma-kapat.sql). Satırı yalnız onu
   yazan Google hesabı okur (RLS) ve hesap KaliteX düzenleyicisi olmalıdır (kx_is_editor). Tablo yoksa ya da bağlantı
   kurulamazsa bir şey değişmez: anahtarlar bu tarayıcıda durur, uygulamalar çalışır.
   localStorage: docx_google { token, refresh_token, email, expires_at } oturum · docx_google_giris girişin bu tarayıcıda
   başladığı an (başka yerden gelen jeton kabul edilmez: anahtarlar yabancı bir hesaba yazılmasın) · docx_google_son son eşitleme.
   Test modunda ve web adresi dışında kapalıdır: gerçek anahtar test adresine inmez. Test: node araclar/google-test.js */
(function () {
  'use strict';

  const SB_URL = 'https://rhrhueocmcjtntkyyack.supabase.co';
  const SB_KEY = 'sb_publishable_T0ZpujhmI_kBuuT4M6U1Gw_BCdweMf-'; // herkese açık anahtar, KaliteX'tekinin aynısı (testte denetlenir)
  const OTURUM = 'docx_google';
  const GIRIS = 'docx_google_giris';
  const SON = 'docx_google_son';
  const GIRIS_SURESI = 15 * 60000;
  const ESKIME = 10 * 60000;
  const ZAMAN_ASIMI = 20000;

  /* ─── Tarayıcı deposu ──────────────────────────────────── */

  const lsOku = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  function lsYaz(k, v) {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch (e) { return false; }
  }
  const oturum = () => { const s = lsOku(OTURUM); return s && s.token && s.refresh_token ? s : null; };

  /* Hesapta duran ayarlar. coz: geçerliyse sade kopyası, değilse null · imza: aynı mı karşılaştırması */
  const TURLER = {
    github: {
      anahtar: 'docx_github',
      coz(v) {
        const token = String((v && v.token) || '').trim();
        if (!/^[\x21-\x7e]{8,300}$/.test(token)) return null;
        const s = { token, kullanici: String(v.kullanici || ''), bitis: Number(v.bitis) || null, kayit: Number(v.kayit) || 0 };
        const bitisKayit = Number(v.bitisKayit) || 0; // yalnız tarihi sonradan yazılan anahtarda vardır
        return bitisKayit ? Object.assign(s, { bitisKayit }) : s;
      },
      imza: (v) => `${v.token} ${v.bitis || ''}`
    },
    drive: {
      anahtar: 'docx_drive',
      coz(v) {
        const s = v && window.DocxOnayCekirdek ? window.DocxOnayCekirdek.ayarCoz(v) : null;
        return s && s.tamam ? { url: s.url, sifre: s.sifre, kayit: s.kayit } : null;
      },
      imza: (v) => `${v.url} ${v.sifre}`
    }
  };

  /** Bu tarayıcıdaki ile hesaptaki karşılaştırılır → 'indir' | 'gonder' | '' (aynı ya da ikisi de yok). Yeni kaydedilen kazanır */
  function karar(t, yerel, hesap) {
    if (!hesap) return yerel ? 'gonder' : '';
    if (!yerel) return 'indir';
    if (t.imza(yerel) === t.imza(hesap)) return '';
    // Aynı anahtar, yalnız bitiş tarihi farklı: tarihi bilen, ikisi de biliyorsa tarihi sonra yazan kazanır
    if (yerel.token && yerel.token === hesap.token) {
      if (!yerel.bitis !== !hesap.bitis) return yerel.bitis ? 'gonder' : 'indir';
      const yazildi = (v) => Math.max(v.kayit, v.bitisKayit || 0);
      return yazildi(yerel) > yazildi(hesap) ? 'gonder' : 'indir';
    }
    return yerel.kayit > hesap.kayit ? 'gonder' : 'indir';
  }

  /* ─── Durum ────────────────────────────────────────────── */

  const TEST = !!window.__DOCX_TEST_AYAR;
  const kullanilabilir = () => !TEST && location.protocol === 'https:';
  let hata = '';            // son işlemin hatası (kullanıcıya gösterilir)
  let kurulmadi = false;    // hesapta tablo yok: SQL çalıştırılmamış
  let hesapSec = false;     // sıradaki girişte Google hesap seçtirir (yanlış hesapla girildi ya da çıkıldı)
  let girisIsleniyor = false;
  let esitleniyor = null;
  let ekran = { ciz() { /* ekran bağlanmadı */ }, indi() { /* ekran bağlanmadı */ } };

  function durum() {
    const s = oturum();
    return {
      kullanilabilir: kullanilabilir(),
      neden: TEST ? 'Test modunda Google girişi kapalıdır: gerçek anahtarlar test adresine inmez.'
        : kullanilabilir() ? '' : 'Google girişi yalnız web adresinde çalışır: thevanerr.github.io/docx',
      acik: kullanilabilir() && !!s,
      email: (s && s.email) || '',
      son: Number(lsOku(SON)) || 0,
      mesgul: girisIsleniyor || !!esitleniyor,
      kurulmadi, hata
    };
  }

  /* ─── Supabase ─────────────────────────────────────────── */

  /** tur: 'oturum' yeniden girilmeli · 'kurulmadi' tablo yok · 'yetki' · 'ag' · 'sunucu' */
  function hesapHatasi(tur, ileti) {
    const e = new Error(ileti);
    e.tur = tur;
    return e;
  }

  async function al(yol, { method = 'GET', jeton = '', govde, baslik } = {}) {
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), ZAMAN_ASIMI);
    const headers = Object.assign({ apikey: SB_KEY }, jeton ? { Authorization: `Bearer ${jeton}` } : {},
      govde === undefined ? {} : { 'Content-Type': 'application/json' }, baslik || {});
    try {
      return await fetch(SB_URL + yol, { method, headers, body: govde === undefined ? undefined : JSON.stringify(govde), cache: 'no-store', signal: ctrl.signal });
    } catch (e) {
      throw hesapHatasi('ag', ctrl.signal.aborted ? 'Hesap zamanında yanıt vermedi.' : 'İnternet bağlantısı yok.');
    } finally {
      clearTimeout(zaman);
    }
  }

  const metin = (r) => r.text().catch(() => '');
  const acikAnahtarHatasi = (m) => /invalid api key|no api key/i.test(m); // oturumun değil, SB_KEY'in sorunu

  let jetonYenileniyor = null;
  /** Geçerli erişim jetonu; süresi dolduysa (ya da zorla) yenilenir. Oturum yoksa / bittiyse '' */
  function jetonAl(zorla) {
    const s = oturum();
    if (!s) return Promise.resolve('');
    if (!zorla && s.expires_at > Date.now() / 1000 + 90) return Promise.resolve(s.token);
    if (!jetonYenileniyor) {
      const is = () => jetonYenile(s.token);
      // Yenileme jetonu bir kez kullanılır: iki pencere aynı anda yenilerse oturum düşer, kilitle sıraya girerler
      const kilit = typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request;
      jetonYenileniyor = (kilit ? navigator.locks.request('docx_google_yenile', is) : is()).finally(() => { jetonYenileniyor = null; });
    }
    return jetonYenileniyor;
  }

  async function jetonYenile(eski) {
    const s = oturum();
    if (!s) return '';
    if (s.token !== eski) return s.token; // kilit beklenirken başka pencere yeniledi
    const r = await al('/auth/v1/token?grant_type=refresh_token', { method: 'POST', govde: { refresh_token: s.refresh_token } });
    if (r.ok) {
      const d = await r.json();
      if (!oturum()) return ''; // bu sırada çıkış yapıldı
      lsYaz(OTURUM, {
        token: d.access_token, refresh_token: d.refresh_token || s.refresh_token, email: s.email,
        expires_at: Math.floor(Date.now() / 1000) + (Number(d.expires_in) || 3600)
      });
      return d.access_token;
    }
    const m = await metin(r);
    if ((r.status === 400 || r.status === 401 || r.status === 403) && !acikAnahtarHatasi(m)) {
      lsYaz(OTURUM, null);
      return '';
    }
    if (s.expires_at > Date.now() / 1000 + 5) return s.token; // sunucu geçici hata verdi, jeton hâlâ geçerli
    throw hesapHatasi('sunucu', `Hesap sunucusu yanıt vermiyor (${r.status}).`);
  }

  /** Oturumla istek; jeton reddedilirse bir kez yenilenip yeniden denenir. Başarısız yanıt hata fırlatır */
  async function istek(yol, secenek) {
    for (let deneme = 0; ; deneme += 1) {
      const jeton = await jetonAl(deneme > 0);
      if (!jeton) throw hesapHatasi('oturum', 'Google oturumunun süresi doldu: yeniden giriş yapın. Anahtarlar bu tarayıcıda duruyor.');
      const r = await al(yol, Object.assign({}, secenek, { jeton }));
      if (r.ok) return r;
      const m = await metin(r);
      if (r.status === 401 && deneme === 0 && !acikAnahtarHatasi(m)) continue;
      if (r.status === 404 || /PGRST205|42P01/.test(m)) throw hesapHatasi('kurulmadi', 'Hesap tablosu kurulmamış.');
      if (r.status === 403 || /42501/.test(m)) throw hesapHatasi('yetki', 'Bu Google hesabının anahtar saklama yetkisi yok.');
      throw hesapHatasi('sunucu', `Hesap sunucusu hata verdi (${r.status}).`);
    }
  }

  const KALITE_OKUMA = /^\/(rest\/v1\/kf_forms\?|storage\/v1\/object\/authenticated\/kf-photos\/)/;
  /** KaliteX'in kalite formu ve ölçüm fotoğrafı aynı oturumla, yalnız okuma (kabuk/paket.js: LVD ölçümleri). Döner: yanıt */
  function kaliteOku(yol) {
    if (!kullanilabilir() || !KALITE_OKUMA.test(yol)) return Promise.reject(hesapHatasi('yetki', 'Bu veri hesaptan okunamaz.'));
    return istek(yol);
  }

  /* ─── Giriş ve çıkış ───────────────────────────────────── */

  function giris() {
    if (!kullanilabilir()) return;
    lsYaz(GIRIS, Date.now());
    const donus = location.origin + location.pathname.replace(/index\.html$/, '');
    location.href = `${SB_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(donus)}${hesapSec ? '&prompt=select_account' : ''}`;
  }

  /** Google'dan dönüş adresteki #access_token=… (ya da #error=…) parçasıdır; adres çubuğunda ve geçmişte kalmasın diye hemen alınır */
  const donus = (() => {
    const h = location.hash || '';
    if (!/(?:^#|&)(?:access_token|error)=/.test(h)) return null;
    const p = new URLSearchParams(h.slice(1));
    history.replaceState(null, '', `${location.pathname}#ana`);
    return { token: p.get('access_token') || '', yenileme: p.get('refresh_token') || '', sure: Number(p.get('expires_in')) || 3600,
      hata: p.get('error') || '', aciklama: p.get('error_description') || p.get('error') || '' };
  })();

  const oturumuBirak = (jeton) => al('/auth/v1/logout?scope=local', { method: 'POST', jeton }).catch(() => { /* oturum sunucuda süresi dolunca biter */ });

  async function donusuIsle(d) {
    const basladi = Number(lsOku(GIRIS)) || 0;
    lsYaz(GIRIS, null);
    if (!d.token) {
      hata = d.hata === 'access_denied' ? 'Giriş tamamlanmadı: Google penceresinde vazgeçildi.' : `Giriş yapılamadı: ${d.aciklama || 'bilinmeyen hata'}`;
      return;
    }
    if (!kullanilabilir() || !(Math.abs(Date.now() - basladi) < GIRIS_SURESI)) {
      hata = 'Bu giriş bu tarayıcıda başlatılmadı, kabul edilmedi. "Google ile giriş yap" düğmesine basın.';
      return;
    }
    try {
      const u = await al('/auth/v1/user', { jeton: d.token });
      if (!u.ok) throw new Error('kullanıcı okunamadı');
      const email = String((await u.json()).email || '');
      const r = await al('/rest/v1/rpc/kx_is_editor', { method: 'POST', jeton: d.token, govde: {} });
      if (!r.ok) throw new Error('yetki okunamadı'); // geçici hata "yetkisiz" sayılmaz
      if ((await r.json()) !== true) {
        hesapSec = true;
        hata = `${email || 'Bu hesap'} DOCX için yetkili değil: KaliteX'e girdiğiniz Google hesabıyla girin.`;
        oturumuBirak(d.token);
        return;
      }
      if (!lsYaz(OTURUM, { token: d.token, refresh_token: d.yenileme, email, expires_at: Math.floor(Date.now() / 1000) + d.sure })) {
        hata = 'Tarayıcı depolaması kapalı: giriş saklanamadı.';
        return;
      }
      hata = '';
    } catch (e) {
      hata = 'Giriş tamamlanamadı: internet bağlantısını denetleyip yeniden deneyin.';
      oturumuBirak(d.token);
    }
  }

  /** Oturum ve hesapta duran anahtarlar bu tarayıcıdan silinir; hesaba yazılamamış anahtar silinmez (kaybolmasın).
      @returns bu tarayıcıda kalan ayarların adları */
  async function cikis() {
    const s = oturum();
    const kalan = [];
    const hesapta = s ? await hesaptakiler().catch(() => null) : null;
    for (const [ad, t] of Object.entries(TURLER)) {
      const yerel = t.coz(lsOku(t.anahtar));
      if (!yerel) continue;
      const uzak = hesapta && t.coz(hesapta.get(ad));
      if (uzak && t.imza(uzak) === t.imza(yerel)) lsYaz(t.anahtar, null);
      else kalan.push(ad);
    }
    lsYaz(OTURUM, null);
    lsYaz(SON, null);
    if (s) oturumuBirak(s.token);
    hesapSec = true;
    hata = '';
    kurulmadi = false;
    ekran.ciz();
    return kalan;
  }

  /* ─── Eşitleme ─────────────────────────────────────────── */

  async function hesaptakiler() {
    const satirlar = await (await istek('/rest/v1/docx_ayarlar?select=ad,deger')).json();
    return new Map((Array.isArray(satirlar) ? satirlar : []).map((x) => [x.ad, x.deger]));
  }

  async function esitle_() {
    const hesapta = await hesaptakiler();
    kurulmadi = false;
    const inen = [];
    for (const [ad, t] of Object.entries(TURLER)) {
      if (!oturum()) return []; // yanıt beklenirken çıkış yapıldı: silinen anahtarlar geri gelmez
      const yerel = t.coz(lsOku(t.anahtar)); // hemen önce okunur: bu sırada elle girilen anahtarın üstüne yazılmaz
      const uzak = t.coz(hesapta.get(ad));
      const k = karar(t, yerel, uzak);
      if (k === 'indir' && lsYaz(t.anahtar, uzak)) inen.push(ad);
      if (k === 'gonder') {
        await istek('/rest/v1/docx_ayarlar?on_conflict=sahip,ad', { method: 'POST', govde: { ad, deger: yerel },
          baslik: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
      }
    }
    if (!oturum()) return [];
    lsYaz(SON, Date.now());
    hata = '';
    return inen;
  }

  /** Hesapla bu tarayıcı eşitlenir; oturum yoksa bir şey yapmaz. zorla: son eşitleme yeniyse de.
      @returns hesaptan inen ayarların adları ('github', 'drive') */
  function esitle(zorla) {
    if (!kullanilabilir() || !oturum()) return Promise.resolve([]);
    if (esitleniyor) return esitleniyor;
    if (!zorla && Math.abs(Date.now() - (Number(lsOku(SON)) || 0)) < ESKIME) return Promise.resolve([]);
    esitleniyor = esitle_().catch((e) => {
      if (e.tur === 'kurulmadi') { kurulmadi = true; hata = ''; }
      else hata = e.message || String(e);
      return [];
    }).then((inen) => {
      esitleniyor = null;
      ekran.ciz();
      if (inen.length) ekran.indi(inen);
      return inen;
    });
    ekran.ciz();
    return esitleniyor;
  }

  /** Anahtar bu tarayıcıda elle değişti (kabuk/anahtar.js): hesaba yazılır. Süren eşitleme eski anahtarı okumuş olabilir: ardından bir daha */
  const degisti = () => (esitleniyor ? esitleniyor.then(() => esitle(true)) : esitle(true));

  let reddedilen = '';
  /** GitHub anahtarı reddetti (401): başka cihazda yenilenmiş olabilir, hesaba bakılır (aynı anahtar için bir kez) */
  function reddedildi(anahtar) {
    if (!anahtar || anahtar === reddedilen) return;
    reddedilen = anahtar;
    esitle(true);
  }

  /** Ekran bağlanır (kabuk/anahtar.js), Google'dan dönüldüyse giriş tamamlanır, oturum açıksa hesap okunur.
      ciz(): durum değişti · indi(adlar): hesaptan anahtar geldi */
  async function kur(ekran_) {
    ekran = ekran_;
    if (donus) {
      girisIsleniyor = true;
      ekran.ciz();
      try { await donusuIsle(donus); } finally { girisIsleniyor = false; }
      ekran.ciz();
    }
    const don = () => { if (!document.hidden) esitle(false); };
    window.addEventListener('focus', don);
    window.addEventListener('online', () => esitle(true));
    document.addEventListener('visibilitychange', don);
    window.addEventListener('storage', (e) => { if (e.key === null || e.key === OTURUM || e.key === SON) ekran.ciz(); });
    return esitle(true);
  }

  window.DocxGoogle = { durum, giris, cikis, esitle, degisti, reddedildi, kaliteOku, kur, karar, TURLER, SB_URL, SB_KEY };
})();
