/* DOCX ortak GitHub anahtarı (ana ekran > Veri bağlantısı).
   Anahtar bir kez burada girilir; aynı sitedeki bütün uygulamalar (BOMX, P&PX, R&AX, ELECTRICX, LAYOUTX, WARRANTYX) ve
   makine sayfası kendi anahtarları yerine bunu kullanır. localStorage 'docx_github' = { token, kullanici, bitis, kayit }.
   Anahtar yalnız bu tarayıcıda durur, hiçbir yere gönderilmez (yalnız GitHub API'sine).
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

  /** Bölüm başlığındaki özet: GitHub ve Drive bağlantısı var mı, anahtar kaç gün geçerli */
  function ozetCiz() {
    const o = $('anOzet');
    if (!o) return;
    const s = oku();
    const gun = s.bitis ? Math.ceil((s.bitis - Date.now()) / 86400000) : null;
    const bitti = gun !== null && gun <= 0;
    o.textContent = `${!s.token ? 'GitHub anahtarı yok' : bitti ? 'GitHub anahtarının süresi doldu' : `GitHub bağlı${gun === null ? '' : ` (${gun} gün)`}`} · ${driveOku().tamam ? 'Drive bağlı' : 'Drive bağlantısı yok'}`;
    if ((!s.token || bitti) && $('veriBaglantisi')) $('veriBaglantisi').open = true;
  }

  /** Ana ekran yeni anahtarla yeniden okur (kabuk/masa.js) */
  const anahtarDegisti = () => { if (window.DocxMasa) window.DocxMasa.anahtarDegisti(); };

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
      durum.textContent = 'Anahtar yok: uygulamalar veri deposuna bağlanamaz, kayıtlar yalnız bu tarayıcıda kalır. Anahtarı aşağıya girin.';
      $('anSil').hidden = true;
      return;
    }
    $('anSil').hidden = false;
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
      localStorage.setItem(ANAHTAR, JSON.stringify(Object.assign({}, s, { bitis })));
      ciz();
      $('anNot').textContent = 'Bitiş tarihi kaydedildi.';
      anahtarDegisti();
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
      $('anNot').textContent = `Kaydedildi. Açık uygulamaları yenileyin (üst çubuktaki ↻), yeni anahtarı açılışta okurlar.${ek}`;
      anahtarDegisti();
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
    $('anNot').textContent = 'Silindi. Açık uygulamaları yenileyin.';
    ciz();
    anahtarDegisti();
  }

  /* ─── Drive bağlantısı (makine sayfası > Onayla → Drive; kabuk/onay.js) ───
     localStorage 'docx_drive' = { url, sifre, kayit }: Apps Script köprüsünün adresi ve DOCX şifresi (Kod.gs > docxKurulum).
     Yalnız bu tarayıcıda durur; veri deposuna girmez (docx-veri .gitignore: şifre depoya girmez). */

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
    $('drSil').hidden = !s.url && !s.sifre;
    $('drTest').disabled = driveDeneniyor || !s.tamam;
    if (ileti) {
      durum.textContent = ileti;
      if (sinif) durum.classList.add(sinif);
      return;
    }
    if (!s.tamam) {
      durum.textContent = 'Drive bağlantısı yok: belgeler onaylanamaz. Köprü adresini ve DOCX şifresini girin.';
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
  }

  kur();
})();
