/* DOCX veri bağlantısı (ana ekran > Veri bağlantısı): Google hesabı, ortak GitHub anahtarı, Drive bağlantısı.
   Google ile girilince (kabuk/google.js) anahtarlar hesapta durur: başka bilgisayarda yalnız giriş yapmak yeter, bir yerde
   yenilenen anahtar öbürlerine kendiliğinden gelir. Giriş yapılmadan da çalışır: anahtar elle girilir, yalnız bu tarayıcıda durur.
   Tek GitHub anahtarı: aynı sitedeki bütün uygulamalar (BOMX, P&PX, R&AX, ELECTRICX, LAYOUTX, WARRANTYX) ve makine sayfası
   kendi anahtarları yerine bunu kullanır. localStorage 'docx_github' = { token, kullanici, bitis, kayit, bitisKayit }
   (kayit: anahtarın, bitisKayit: yalnız tarihinin yazıldığı an; hesapla eşitlemede yeni olan bunlardan anlaşılır).
   Bitiş tarihi: GitHub anahtarın bitişini veren başlığı (github-authentication-token-expiration) tarayıcıya açmaz
   (Access-Control-Expose-Headers'ta yok); tarih kullanıcıdan alınır, başlık okunabilirse o kullanılır.
   Drive bağlantısı (aynı panelde): belge onayının Apps Script köprüsü, localStorage 'docx_drive' (aşağıda driveKur).
   Bölüm kapalı durur, başlığında özeti yazar; anahtar yoksa ya da süresi dolduysa açık gelir (ozetCiz). */
(function () {
  'use strict';

  const ANAHTAR = 'docx_github';
  const VERI_DEPOSU = 'TheVanerr/docx-veri';
  const UYARI_GUN = 14;
  const $ = (id) => document.getElementById(id);

  function oku() {
    try { return JSON.parse(localStorage.getItem(ANAHTAR)) || {}; } catch (e) { return {}; }
  }

  async function gh(yol, token) {
    let res;
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), 20000);
    try {
      res = await fetch(`https://api.github.com${yol}`, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
        signal: ctrl.signal
      });
    } catch (e) {
      throw new Error(ctrl.signal.aborted ? 'GitHub zamanında yanıt vermedi, yeniden deneyin.' : 'İnternet bağlantısı yok');
    } finally {
      clearTimeout(zaman);
    }
    return res;
  }

  /** Anahtarı dener: geçerli mi, kimin, ne zaman bitiyor, veri deposuna yazabiliyor mu */
  async function dene(token) {
    const ben = await gh('/user', token);
    if (ben.status === 401) throw new Error('Anahtar geçersiz ya da süresi dolmuş.');
    if (!ben.ok) throw new Error(`GitHub hatası ${ben.status}`);
    const kullanici = (await ben.json()).login || '';
    const bitisBasligi = ben.headers.get('github-authentication-token-expiration');
    const bitis = bitisBasligi ? Date.parse(bitisBasligi.replace(' UTC', 'Z').replace(' ', 'T')) || null : null;
    const depo = await gh(`/repos/${VERI_DEPOSU}`, token);
    let veri = 'yok';
    if (depo.ok) {
      const d = await depo.json();
      veri = d.private === false ? 'acik' : d.permissions && d.permissions.push === false ? 'okuma' : 'yazma';
    }
    return { kullanici, bitis, veri };
  }

  const tarih = (ms) => new Date(ms).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  /** Tarih kutusundaki gün (yyyy-aa-gg) → o günün sonu (yerel saat); boş ya da geçersizse null */
  function girilenBitis() {
    const k = $('anBitis');
    const m = k && String(k.value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59).getTime();
    return Number.isFinite(t) ? t : null;
  }
  const kutuya = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  /* ─── Google hesabı (kabuk/google.js) ──────────────────── */

  const hesap = () => (window.DocxGoogle ? window.DocxGoogle.durum() : { kullanilabilir: false, acik: false, neden: '' });
  /** Bağlantılar Google girişiyle alınabilir (henüz girilmedi) */
  const googleIle = () => { const h = hesap(); return h.kullanilabilir && !h.acik; };

  function hesapCiz() {
    const durum = $('gDurum');
    if (!durum || !window.DocxGoogle) return;
    const h = hesap();
    $('gGiris').hidden = h.acik;
    $('gGiris').disabled = !h.kullanilabilir || h.mesgul;
    $('gCikis').hidden = !h.acik;
    $('gCikis').disabled = h.mesgul;
    durum.className = 'an-durum';
    let sinif = '';
    if (!h.kullanilabilir) durum.textContent = h.neden;
    else if (h.mesgul) durum.textContent = h.acik ? `${h.email} · hesabınız okunuyor…` : 'Giriş tamamlanıyor…';
    else if (h.acik && h.kurulmadi) {
      durum.textContent = `${h.email} · giriş yapıldı, ama anahtarların duracağı tablo Supabase'de henüz kurulmamış (supabase-okuma-kapat.sql bir kez çalıştırılmalı). O zamana kadar anahtarlar yalnız bu tarayıcıda.`;
      sinif = 'uyari';
    } else if (h.acik && h.hata) {
      durum.textContent = `${h.email} · ${h.hata} Anahtarlar bu tarayıcıda duruyor, uygulamalar çalışır.`;
      sinif = 'uyari';
    } else if (h.acik) {
      const saat = h.son ? new Date(h.son).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
      durum.textContent = `${h.email} · anahtarlar hesabınızda saklı${saat ? `, son eşitleme ${saat}` : ''}. Başka bilgisayarda ve telefonda yalnız Google ile giriş yapmanız yeter.`;
      sinif = 'tamam';
    } else if (h.hata) {
      durum.textContent = h.hata;
      sinif = 'hata';
    } else durum.textContent = 'Bir kez girin: anahtarlar hesabınızda saklanır, başka bilgisayarda ve telefonda yeniden girmeniz gerekmez.';
    if (sinif) durum.classList.add(sinif);
  }

  async function hesaptanCik() {
    if (!window.confirm('Bu tarayıcıdan çıkılsın mı? GitHub anahtarı ve Drive bağlantısı bu tarayıcıdan silinir, hesabınızda kalır: yeniden girince geri gelirler. Uygulamaların bu tarayıcıdaki belge kopyaları silinmez.')) return;
    $('gCikis').disabled = true;
    const kalan = await window.DocxGoogle.cikis();
    $('anNot').textContent = kalan.length ? 'Çıkış yapıldı. Hesabınıza yazılamamış olan bağlantı bu tarayıcıda bırakıldı.' : 'Çıkış yapıldı.';
    yenidenCiz();
    anahtarDegisti();
  }

  /** Giriş, çıkış ya da eşitleme durumu değişti. Süren denemenin iletisi (ör. "Köprü deneniyor…") ezilmez */
  function hesapDegisti() {
    ozetCiz();
    if (window.DocxMasa) window.DocxMasa.hesapDegisti();
    if (!oku().token && !$('anKaydet').disabled && !$('anDurum').classList.contains('hata')) ciz();
    if ($('drDurum') && OC() && !driveOku().tamam && !$('drDurum').classList.contains('hata')) driveCiz();
  }

  /** Hesaptan anahtar indi: ekran ve ana ekran yenilenir (açık uygulamalar storage olayıyla kendileri bağlanır) */
  function hesaptanIndi(adlar) {
    yenidenCiz();
    $('anNot').textContent = adlar.includes('github') ? 'GitHub anahtarı hesabınızdan alındı.' : 'Drive bağlantısı hesabınızdan alındı.';
    if (adlar.includes('github')) anahtarDegisti();
  }

  /** Bölümün bütünü, saklananlardan yeniden */
  function yenidenCiz() {
    ciz();
    if ($('anBitis')) $('anBitis').value = kutuya(oku().bitis);
    if ($('drDurum') && OC()) {
      $('drUrl').value = driveOku().url || '';
      driveCiz();
    }
  }

  /** Elle giriş bölümleri kapalı durur; bağlantı yoksa ve onu verecek hesap da yoksa açık gelir (değişince bir kez) */
  const elleGerekli = {};
  function elleBolumu(id, ad, eksik, metin) {
    if (!$(id)) return;
    $(ad).textContent = metin;
    const h = hesap();
    // Hesap ilk kez okunurken beklenir (bağlantıyı verebilir); sonraki okumalarda açık bölüm kapanmaz: kullanıcı yazıyor olabilir
    const bekleniyor = h.mesgul && !h.son && !h.kurulmadi && !h.hata;
    const gerekli = eksik && (h.acik ? !bekleniyor : !h.kullanilabilir);
    if (gerekli !== elleGerekli[id]) $(id).open = gerekli;
    elleGerekli[id] = gerekli;
  }

  /** Bölüm başlığındaki özet: GitHub ve Drive bağlantısı var mı, anahtar kaç gün geçerli, nerede saklı */
  function ozetCiz() {
    const s = oku();
    const gun = s.bitis ? Math.ceil((s.bitis - Date.now()) / 86400000) : null;
    const bitti = gun !== null && gun <= 0;
    const drive = driveOku().tamam;
    const h = hesap();
    hesapCiz();
    // Hesapta duran bağlantı buradan silinse de geri gelir: oturum açıkken "Çıkış yap" kullanılır
    if ($('anSil')) $('anSil').hidden = !s.token || h.acik;
    if ($('drSil')) $('drSil').hidden = (!driveOku().url && !driveOku().sifre) || h.acik;
    elleBolumu('anElle', 'anElleAd', !s.token || bitti, s.token ? 'Anahtarı değiştir' : 'Anahtarı elle gir');
    elleBolumu('drElle', 'drElleAd', !drive, drive ? 'Bağlantıyı değiştir' : 'Bağlantıyı elle gir');
    const o = $('anOzet');
    if (!o) return;
    const yer = !h.kullanilabilir || !s.token ? '' : h.acik && !h.kurulmadi ? ' · Google hesabınızda saklı' : ' · yalnız bu tarayıcıda';
    o.textContent = `${!s.token ? 'GitHub anahtarı yok' : bitti ? 'GitHub anahtarının süresi doldu' : `GitHub bağlı${gun === null ? '' : ` (${gun} gün)`}`} · ${drive ? 'Drive bağlı' : 'Drive bağlantısı yok'}${yer}`;
    if ((!s.token || bitti) && $('veriBaglantisi')) $('veriBaglantisi').open = true;
  }

  /** Ana ekran yeni anahtarla yeniden okur (kabuk/masa.js) */
  const anahtarDegisti = () => { if (window.DocxMasa) window.DocxMasa.anahtarDegisti(); };
  /** Elle girilen bağlantı Google hesabına da yazılır (oturum açıksa): öbür cihazlar oradan alır */
  const hesabaYaz = () => { if (window.DocxGoogle) window.DocxGoogle.degisti(); };

  function ciz(ileti, sinif) {
    ozetCiz();
    const s = oku();
    const durum = $('anDurum');
    durum.className = 'an-durum';
    if (ileti) {
      durum.textContent = ileti;
      if (sinif) durum.classList.add(sinif); // boş sınıf adı DOM hatası verir
      return;
    }
    if (!s.token) {
      durum.textContent = `Anahtar yok: uygulamalar veri deposuna bağlanamaz, kayıtlar yalnız bu tarayıcıda kalır. ${googleIle() ? 'Google ile girin ya da anahtarı elle girin.' : 'Anahtarı aşağıya girin.'}`;
      return;
    }
    const parcalar = [`Ortak anahtar kayıtlı${s.kullanici ? ` (${s.kullanici})` : ''}.`];
    if (!s.bitis) parcalar.push('Bitiş tarihi girilmedi: girerseniz süre dolmadan uyarılırsınız.');
    else {
      const gun = Math.ceil((s.bitis - Date.now()) / 86400000);
      if (gun <= 0) {
        parcalar.push(`Süresi ${tarih(s.bitis)} tarihinde doldu: yeni anahtar girin.`);
        durum.classList.add('hata');
      } else {
        parcalar.push(`Bitiş: ${tarih(s.bitis)} (${gun} gün).`);
        if (gun <= UYARI_GUN) durum.classList.add('uyari');
      }
    }
    durum.textContent = parcalar.join(' ');
  }

  async function kaydet() {
    const token = $('anGiris').value.trim();
    const bitis = girilenBitis();
    if (!token) {
      // Yalnız bitiş tarihi değişti: kayıtlı anahtar yeniden denenmez
      const s = oku();
      if (!s.token || !bitis) return;
      // kayit değişmez: tarihi yazılan eski anahtar, başka cihazda girilmiş yeni anahtarın yerine geçmesin
      localStorage.setItem(ANAHTAR, JSON.stringify(Object.assign({}, s, { bitis, bitisKayit: Date.now() })));
      ciz();
      $('anNot').textContent = 'Bitiş tarihi kaydedildi.';
      anahtarDegisti();
      hesabaYaz();
      return;
    }
    $('anKaydet').disabled = true;
    try {
      ciz('Anahtar deneniyor…');
      const r = await dene(token);
      if (r.veri === 'acik') throw new Error(`${VERI_DEPOSU} herkese açık görünüyor: müşteri verisi için gizli olmalı. Anahtar kaydedilmedi.`);
      localStorage.setItem(ANAHTAR, JSON.stringify({ token, kullanici: r.kullanici, bitis: r.bitis || bitis, kayit: Date.now() }));
      $('anGiris').value = '';
      ciz();
      if ($('anBitis')) $('anBitis').value = kutuya(oku().bitis);
      const ek = r.veri === 'yok' ? ` Not: anahtarın ${VERI_DEPOSU} deposuna erişimi yok.` : r.veri === 'okuma' ? ` Not: anahtar ${VERI_DEPOSU} deposuna yazamıyor (Contents: Read and write gerekli).` : '';
      $('anNot').textContent = `Kaydedildi. Açık uygulamalar yeni anahtarla kendiliğinden bağlanır.${ek}`;
      anahtarDegisti();
      hesabaYaz();
    } catch (e) {
      ciz(e.message || String(e), 'hata');
    } finally {
      $('anKaydet').disabled = false;
    }
  }

  function sil() {
    if (!window.confirm('Anahtar bu tarayıcıdan silinsin mi? Uygulamalar veri deposuyla bağlantısını keser (kayıtlar bu tarayıcıda kalır).')) return;
    localStorage.removeItem(ANAHTAR);
    if ($('anBitis')) $('anBitis').value = '';
    $('anNot').textContent = 'Silindi.';
    ciz();
    anahtarDegisti();
  }

  /* ─── Drive bağlantısı (makine sayfası > Onayla → Drive; kabuk/onay.js) ───
     localStorage 'docx_drive' = { url, sifre, kayit }: Apps Script köprüsünün adresi ve DOCX şifresi (Kod.gs > docxKurulum).
     Bu tarayıcıda (Google ile girildiyse hesapta da) durur; veri deposuna girmez (docx-veri .gitignore: şifre depoya girmez). */

  const OC = () => window.DocxOnayCekirdek || null;
  const driveOku = () => {
    const c = OC();
    try { return c ? c.ayarCoz(localStorage.getItem(c.AYAR_ANAHTARI)) : { tamam: false }; } catch (e) { return { tamam: false }; }
  };

  let driveDeneniyor = false;
  function driveCiz(ileti, sinif) {
    ozetCiz();
    const durum = $('drDurum');
    durum.className = 'an-durum';
    const s = driveOku();
    $('drTest').disabled = driveDeneniyor || !s.tamam;
    $('drTest').hidden = !s.tamam;
    if (ileti) {
      durum.textContent = ileti;
      if (sinif) durum.classList.add(sinif);
      return;
    }
    if (!s.tamam) {
      durum.textContent = `Drive bağlantısı yok: belgeler onaylanamaz. ${googleIle() ? 'Google ile girin ya da bağlantıyı elle girin.' : 'Köprü adresini ve DOCX şifresini girin.'}`;
      return;
    }
    durum.textContent = `Drive bağlantısı kayıtlı${s.kayit ? ` (${tarih(s.kayit)})` : ''}. Denemek için Test.`;
  }

  async function driveTest() {
    const s = driveOku();
    if (!s.tamam || !window.DocxOnay || driveDeneniyor) return;
    driveDeneniyor = true;
    driveCiz('Köprü deneniyor…');
    try {
      const r = await window.DocxOnay.kopru(s, { islem: 'test' });
      // KaliteX şifresi de test'e yanıt verir ama belgeYukle'yi açmaz; eski köprüde DOCX şifresi hiç yok
      if (!r.docx) throw new Error('köprü bu şifreyi DOCX şifresi olarak tanımadı (KaliteX şifresi mi girildi?)');
      driveCiz(`Bağlantı tamam: ${r.hesap || 'hesap'} · klasör "${r.klasor || OC().KOK_KLASOR}" · köprü sürümü ${r.surum || '?'}.`, 'tamam');
    } catch (e) {
      driveCiz(`Köprü denenemedi: ${e.message || e}`, 'hata');
    } finally {
      driveDeneniyor = false;
      $('drTest').disabled = !driveOku().tamam;
    }
  }

  function driveKaydet() {
    const c = OC();
    if (!c) return;
    const eski = driveOku();
    const urlGirdi = $('drUrl').value.trim();
    const sifreGirdi = $('drSifre').value.trim();
    // Boş bırakılan alan kayıtlı değeri korur (yalnız adres ya da yalnız şifre değiştirilebilir)
    const url = urlGirdi ? c.urlNormal(urlGirdi) : eski.url || '';
    const sifre = sifreGirdi ? c.sifreNormal(sifreGirdi) : eski.sifre || '';
    if (urlGirdi && !url) { driveCiz('Adres köprünün web uygulaması adresi olmalı: https://script.google.com/macros/s/…/exec', 'hata'); return; }
    if (sifreGirdi && !sifre) { driveCiz('Şifre boşluksuz en az 16 karakter olmalı (docxKurulum\'un günlüğe yazdığı DOCX şifresi).', 'hata'); return; }
    if (!url || !sifre) { driveCiz('Köprü adresi ve DOCX şifresi birlikte gerekli.', 'hata'); return; }
    localStorage.setItem(c.AYAR_ANAHTARI, JSON.stringify({ url, sifre, kayit: Date.now() }));
    $('drUrl').value = url;
    $('drSifre').value = '';
    driveCiz();
    driveTest();
    hesabaYaz();
  }

  function driveSil() {
    const c = OC();
    if (!c || !window.confirm('Drive bağlantısı bu tarayıcıdan silinsin mi? Belgeler onaylanamaz (Drive\'daki PDF\'ler ve onay kayıtları kalır).')) return;
    localStorage.removeItem(c.AYAR_ANAHTARI);
    $('drUrl').value = '';
    $('drSifre').value = '';
    driveCiz();
  }

  function driveKur() {
    if (!$('drDurum') || !OC()) return;
    $('drKaydet').addEventListener('click', driveKaydet);
    $('drTest').addEventListener('click', driveTest);
    $('drSil').addEventListener('click', driveSil);
    for (const id of ['drUrl', 'drSifre']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') driveKaydet(); });
    try {
      $('drUrl').value = driveOku().url || '';
      driveCiz();
    } catch (e) { driveCiz('Tarayıcı depolaması kapalı: Drive bağlantısı kullanılamaz.', 'hata'); }
  }

  function googleKur() {
    if (!window.DocxGoogle || !$('gDurum')) return;
    $('gGiris').addEventListener('click', () => window.DocxGoogle.giris());
    $('gCikis').addEventListener('click', hesaptanCik);
    window.DocxGoogle.kur({ ciz: hesapDegisti, indi: hesaptanIndi });
    // Başka pencerede anahtar değişti (girildi, hesaptan indi, çıkıldı): bu pencere de yenilenir
    window.addEventListener('storage', (e) => {
      if (e.key !== null && e.key !== ANAHTAR && !(OC() && e.key === OC().AYAR_ANAHTARI)) return;
      yenidenCiz();
      if (e.key === ANAHTAR) anahtarDegisti();
    });
  }

  function kur() {
    driveKur();
    if (!$('anDurum')) return;
    $('anKaydet').addEventListener('click', kaydet);
    $('anGiris').addEventListener('keydown', (e) => { if (e.key === 'Enter') kaydet(); });
    $('anSil').addEventListener('click', sil);
    if ($('anBitis')) $('anBitis').addEventListener('keydown', (e) => { if (e.key === 'Enter') kaydet(); });
    try {
      ciz();
      if ($('anBitis')) $('anBitis').value = kutuya(oku().bitis);
    } catch (e) { ciz('Tarayıcı depolaması kapalı: ortak anahtar kullanılamaz.', 'hata'); }
    googleKur();
  }

  kur();
})();
