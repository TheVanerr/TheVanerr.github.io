/* DOCX belge onayı: makine sayfasında her belgenin satırında "Onayla → Drive", başlıkta "Toplu onay → Drive" (bütün
   belgeler sırayla, aşağıda topluOnayla); kurallar kabuk/onay-cekirdek.js.
   Tıklanınca belgenin PDF'i Toplu PDF'in motoruyla üretilir (kabuk/toplu-pdf.js > pdfUret: gizli çerçeve, ?docx-pdf=1,
   window.DocxPdf.uret, bütün diller tek PDF). PDF Apps Script köprüsüyle
   (docx-veri/kalitex/drive-kopru/Kod.gs > belgeYukle) Drive'a, "Machine Documents/<FİRMA>/<seri>-<FİRMA>-<MODEL>/"
   altına yüklenir; aynı adlı dosya yerinde değişir (bağlantısı aynı kalır). Sonra onay docx-veri'ye yazılır
   (docx/onaylar/<seri>.json, GitHub içerik API'siyle, ortak anahtarla).
   Köprü adresi ve DOCX şifresi bu tarayıcıda (localStorage 'docx_drive'; ana ekran > Veri bağlantısı > Drive bağlantısı,
   kabuk/anahtar.js) ve Google ile giriş yapıldıysa hesapta (kabuk/google.js) durur; depoya girmez. İstek özel başlıksız text/plain POST'tur (CORS ön isteği olmaz); Apps Script yanıtı
   googleusercontent'e yönlendirir, fetch yönlendirmeyi izler.
   Test modunda (araclar/test-koruma.js) köprü istekleri test sunucusunun sahte köprüsüne gider (PDF atılır), onay kaydı
   GitHub'a yazılamaz (403): akış uçtan uca denenir, hiçbir şey Google'a ya da depoya gitmez.
   Makine sayfası bağlamı verir (makine.js > window.DocxOnay.baglan): depo okuma / yazma yardımcıları, bu cihazdaki kopya. */
(function () {
  'use strict';

  const O = window.DocxOnayCekirdek;
  const KOPRU_SURE = 5 * 60 * 1000; // yükleme + Drive (büyük PDF)
  const KAYIT_ESKIME_MS = 2 * 60 * 1000;
  let B = null; // makine sayfasının bağlamı

  function el(etiket, sinif, metin) {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin != null) e.textContent = metin;
    return e;
  }
  const hataYazi = (e) => (e && (e.message || e.name)) || String(e);
  const tarihYaz = (s) => {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  /** Satırdaki kısa tarih ('dün 09:10', '17 Ara'); tam tarih ipucunda */
  const tarihKisa = (s) => {
    const M = window.DocxMasaCekirdek;
    const ms = new Date(s).getTime();
    return M && !Number.isNaN(ms) ? M.tarihKisa(ms) : tarihYaz(s);
  };
  const yolKodla = (yol) => String(yol).split('/').filter(Boolean).map(encodeURIComponent).join('/');

  /* ─── Drive bağlantısı ─────────────────────────────────── */

  function ayar() {
    let metin = null;
    try { metin = localStorage.getItem(O.AYAR_ANAHTARI); } catch (e) { /* depolama kapalı */ }
    return O.ayarCoz(metin);
  }

  /** Köprüye istek: özel başlık yok (basit istek, CORS ön isteği olmaz); yanıt JSON { ok, … } */
  async function kopru(a, govde) {
    if (!a || !a.tamam) throw new Error('Drive bağlantısı kurulmamış (ana ekran > Veri bağlantısı > Drive bağlantısı)');
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), KOPRU_SURE);
    let res;
    let metin = '';
    try {
      res = await fetch(a.url, { method: 'POST', body: JSON.stringify(Object.assign({}, govde, { sifre: a.sifre })), redirect: 'follow', cache: 'no-store', signal: ctrl.signal });
      metin = await res.text();
    } catch (e) {
      throw new Error(ctrl.signal.aborted ? 'Drive köprüsü zamanında yanıt vermedi' : 'Drive köprüsüne ulaşılamadı (internet bağlantısı ya da adres)');
    } finally {
      clearTimeout(zaman);
    }
    const v = O.yanitCoz(metin, res.status);
    if (!v.ok) throw new Error(v.hata === 'Yetkisiz istek' ? 'Köprü şifreyi kabul etmedi (Drive bağlantısındaki DOCX şifresi)' : v.hata);
    return v;
  }

  /* ─── Onay kaydı (docx-veri: docx/onaylar/<seri>.json) ────── */

  const kayitlar = new Map(); // seri → { zaman, soz: Promise<{ kayit, sha }>, sonuc, hata[, yazildi] }
  const YENI_KAYIT_MS = 60000; // az önce yazılan kayıt bu süre listeden gelen eski hâliyle değiştirilmez

  function base64Metin(b64) {
    const ikili = atob(String(b64 || '').replace(/\s/g, ''));
    const bayt = new Uint8Array(ikili.length);
    for (let i = 0; i < ikili.length; i += 1) bayt[i] = ikili.charCodeAt(i);
    return new TextDecoder().decode(bayt);
  }

  async function kayitOku(seri) {
    const dep = B.ortakDepo();
    if (!dep) throw new Error('GitHub anahtarı yok');
    const v = await B.gh(`${B.depoKoku(dep)}/contents/${yolKodla(O.kayitYolu(seri))}`, dep.token, true);
    if (!v || !v.sha) return { kayit: O.kayitCoz(null, seri), sha: null };
    const metin = v.content && v.encoding === 'base64' ? base64Metin(v.content) : new TextDecoder().decode(await B.depoBayt(dep, v.sha));
    return { kayit: O.kayitCoz(metin, seri), sha: v.sha };
  }

  /** Makinenin onay kaydı (önbellekten; taze: depodan yeniden) */
  function kayitAl(seri, taze) {
    let k = kayitlar.get(seri);
    // Hata da eskiyene kadar saklanır: satır her çizildiğinde yeniden istenmez
    if (!k || taze || Date.now() - k.zaman > KAYIT_ESKIME_MS) {
      k = { zaman: Date.now(), sonuc: null, hata: '' };
      k.soz = kayitOku(seri).then((r) => { k.sonuc = r; return r; }, (e) => { k.hata = hataYazi(e); throw e; });
      k.soz.catch(() => {}).then(() => yenidenCiz(seri));
      kayitlar.set(seri, k);
    }
    return k;
  }

  let kayitListesi = null; // { zaman, soz }
  /** Bütün onay kayıtları (ana ekran): klasör tek istekte listelenir, yalnız yeni ya da değişen kayıt indirilir.
      Döner: kaydı olan seriler. taze: liste yeniden istenir */
  function kayitlariOku(taze) {
    if (kayitListesi && !taze && Date.now() - kayitListesi.zaman < KAYIT_ESKIME_MS) return kayitListesi.soz;
    const is = { zaman: Date.now(), soz: null };
    is.soz = (async () => {
      const dep = B.ortakDepo();
      if (!dep) throw new Error('GitHub anahtarı yok');
      const agac = await B.gh(`${B.depoKoku(dep)}/git/trees/HEAD:${yolKodla(O.KAYIT_KLASORU)}`, dep.token, true);
      const seriler = new Map();
      for (const e of (agac && agac.tree) || []) {
        const k = /^([0-9]{7})\.json$/.exec(e.path);
        if (k && e.type === 'blob') seriler.set(k[1], e.sha);
      }
      await Promise.all([...seriler].map(async ([seri, sha]) => {
        const k = kayitlar.get(seri);
        if (k && k.sonuc && (k.sonuc.sha === sha || (k.yazildi && Date.now() - k.yazildi < YENI_KAYIT_MS))) { k.zaman = Date.now(); return; }
        const sonuc = { kayit: O.kayitCoz(new TextDecoder().decode(await B.depoBayt(dep, sha)), seri), sha };
        kayitlar.set(seri, { zaman: Date.now(), soz: Promise.resolve(sonuc), sonuc, hata: '' });
      }));
      return seriler;
    })();
    is.soz.catch(() => { if (kayitListesi === is) kayitListesi = null; }); // hata saklanmaz: bir sonraki istekte yeniden denenir
    kayitListesi = is;
    return is.soz;
  }

  /** Ana ekran: makinelerin belgelerinin onay durumu. Döner: Map belge kimliği → { durum: 'yok' | 'onayli' | 'degisti' |
      'bilinmiyor', zaman }. Kayıtlar okunamazsa (anahtar yok, bağlantı yok) hata fırlatır */
  async function durumlarAl(makineler, taze) {
    const seriler = await kayitlariOku(taze);
    const out = new Map();
    await Promise.all(makineler.flatMap((m) => {
      let k = kayitlar.get(m.seri);
      if (!seriler.has(m.seri) && !(k && k.yazildi && Date.now() - k.yazildi < YENI_KAYIT_MS)) {
        // Kaydı olmayan makine: makine sayfası da yeniden sormasın
        const sonuc = { kayit: O.kayitCoz(null, m.seri), sha: null };
        k = { zaman: Date.now(), soz: Promise.resolve(sonuc), sonuc, hata: '' };
        kayitlar.set(m.seri, k);
      }
      const belgeler = k && k.sonuc ? k.sonuc.kayit.belgeler : {};
      return m.belgeler.map(async (b) => {
        const giris = belgeler[b.id];
        if (!giris) { out.set(b.id, { durum: 'yok', zaman: '' }); return; }
        const d = onayDurumuHesapla({ m, b }, giris);
        await d.soz;
        out.set(b.id, { durum: d.sonuc ? d.sonuc.durum : 'bilinmiyor', zaman: giris.zaman });
      });
    }));
    return out;
  }

  /** Onay kayda yazılır: şimdiki hâli okunur, belge eklenir, dosya kimliğiyle yazılır (arada değiştiyse yeniden denenir) */
  async function kayitYaz(seri, belgeId, giris, mesaj) {
    const dep = B.ortakDepo();
    if (!dep) throw new Error('GitHub anahtarı yok');
    const url = `${B.depoKoku(dep)}/contents/${yolKodla(O.kayitYolu(seri))}`;
    for (let deneme = 0; deneme < 3; deneme += 1) {
      const simdi = await kayitOku(seri);
      const yeni = O.kayitBirlestir(simdi.kayit, seri, belgeId, giris);
      const govde = { message: mesaj, content: B.base64(new TextEncoder().encode(O.kayitMetni(yeni))) };
      if (simdi.sha) govde.sha = simdi.sha;
      let res;
      try {
        res = await fetch(url, {
          method: 'PUT',
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${dep.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(govde)
        });
      } catch (e) {
        throw new Error('GitHub\'a ulaşılamadı (internet bağlantısı)');
      }
      if (res.status === 409 || res.status === 422) continue; // başka bir onay araya girdi: yeniden okunup birleştirilir
      if (res.status === 401) throw new Error('Erişim anahtarı geçersiz ya da süresi dolmuş');
      if (res.status === 403 || res.status === 404) {
        let ileti = '';
        try { ileti = (await res.json()).message || ''; } catch (e) { /* gövde JSON değil */ }
        throw new Error(/TEST MODU/.test(ileti) ? 'test modu: depoya yazma kapalı' : 'Anahtarın docx-veri\'ye yazma izni yok (Contents: Read and write gerekli)');
      }
      if (!res.ok) throw new Error(`GitHub hatası ${res.status}`);
      const j = await res.json().catch(() => ({}));
      const sonuc = { kayit: yeni, sha: (j.content && j.content.sha) || null };
      kayitlar.set(seri, { zaman: Date.now(), soz: Promise.resolve(sonuc), sonuc, hata: '', yazildi: Date.now() });
      return sonuc;
    }
    throw new Error('Onay kaydı bu arada başka yerden değişti; yeniden deneyin');
  }

  /* ─── Kaynakların şimdiki kimlikleri (git blob SHA) ─────── */

  const shaOnbellek = new Map(); // '<uygulama>|<yol>|<boyut>|<zaman>' → { sha, ham } (klasördeki dosyalar)

  /* Klasördeki dosyaların kimlikleri oturumlar arasında da saklanır (Cache API): boyutu ve zamanı değişmeyen dosya yeniden
     okunmaz. Kılavuz klasörü OneDrive'da durabilir; okumak, buluttaki dosyayı indirtir. Saklanamazsa yalnız yeniden okunur. */
  const KIMLIK_ONBELLEK = 'docx-kimlik-v1';
  const KIMLIK_ADRES = 'https://docx-kimlik.invalid/klasor';
  let kimlikYukleme = null;
  let kimlikSaklama = 0;
  function kimlikleriYukle() {
    if (!kimlikYukleme) {
      kimlikYukleme = (async () => {
        try {
          if (!window.caches) return;
          const r = await (await window.caches.open(KIMLIK_ONBELLEK)).match(KIMLIK_ADRES);
          for (const [anahtar, sha, ham] of r ? await r.json() : []) if (!shaOnbellek.has(anahtar)) shaOnbellek.set(anahtar, { sha, ham: ham || sha });
        } catch (e) { /* saklanan kimlik okunamadı */ }
      })();
    }
    return kimlikYukleme;
  }
  async function kimlikleriSakla() {
    if (!window.caches) return;
    // Her dosyanın yalnız son kimliği (anahtarın sonundaki boyut ve zaman atılınca aynı kalan)
    const son = new Map();
    for (const [anahtar, k] of shaOnbellek) son.set(anahtar.replace(/\|[0-9.]+\|[0-9.]+$/, ''), k.ham && k.ham !== k.sha ? [anahtar, k.sha, k.ham] : [anahtar, k.sha]);
    try {
      await (await window.caches.open(KIMLIK_ONBELLEK)).put(KIMLIK_ADRES, new Response(JSON.stringify([...son.values()]), { headers: { 'Content-Type': 'application/json' } }));
    } catch (e) { /* saklanamadı: bir sonraki oturumda yeniden okunur */ }
  }

  async function shaHesapla(bayt) {
    const bas = O.gitBlobBasligi(bayt.length);
    const tum = new Uint8Array(bas.length + bayt.length);
    tum.set(bas);
    tum.set(bayt, bas.length);
    const h = new Uint8Array(await crypto.subtle.digest('SHA-1', tum));
    return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
  }

  /** Klasördeki dosyanın kimlikleri: sha depodaki (metinde LF hâlinin), ham bilgisayardaki baytların. Saklıysa okunmaz */
  async function dosyaKimligi(uygulama, yol, dosya) {
    await kimlikleriYukle();
    const anahtar = `${uygulama}|${yol}|${dosya.size}|${dosya.lastModified}`;
    let k = shaOnbellek.get(anahtar);
    if (!k) {
      const bayt = new Uint8Array(await dosya.arrayBuffer());
      const ham = await shaHesapla(bayt);
      const lf = O.lfHali(bayt);
      k = { sha: lf ? await shaHesapla(lf) : ham, ham };
      clearTimeout(kimlikSaklama);
      kimlikSaklama = setTimeout(kimlikleriSakla, 500);
    }
    shaOnbellek.delete(anahtar); // kullanılan sona geçer: saklanırken dosyanın son hâli kalır
    shaOnbellek.set(anahtar, k);
    return k;
  }

  /** Belgenin kaynak dosyaları ve şimdiki kimlikleri: depodaki kimlik (bu cihazda gönderilmemiş değişiklik yoksa), yoksa bu
      cihazdaki kopyadan hesaplanır; klasör belgesinde (DocumentX) klasörün PDF'e giren dosyaları (onay-cekirdek > kaynakGirer) */
  async function guncelKaynak(b) {
    const out = [];
    for (const d of b.dosyalar || []) {
      if (d.yol.endsWith('/')) {
        const liste = await B.klasorDosyalari(b, d.yol, (yol) => O.kaynakGirer(b.tur, yol));
        if (!liste) throw new Error('Belgenin klasörü bu tarayıcıda açık değil');
        // Klasör seçilmemişse dosyalar depodan gelir: kimlikleri hazırdır (depodanDurum)
        if (liste.some((f) => f.sha)) out.depodan = true;
        for (const f of liste) out.push(Object.assign({ yol: f.yol }, f.sha ? { sha: f.sha } : await dosyaKimligi(b.uygulama, f.yol, f.dosya)));
        continue;
      }
      if (d.sha && !B.yerelBekliyor(b, d.yol)) { out.push({ yol: d.yol, sha: d.sha }); continue; }
      const bayt = await B.yerelBayt(b, d.yol).catch(() => null);
      out.push({ yol: d.yol, sha: bayt ? await shaHesapla(bayt) : d.sha || null });
    }
    return out;
  }

  /** Kaynağı depodan okunan kılavuz (klasörü bu tarayıcıda seçilmemiş, ör. telefon): depoda onaydan sonra kayıt yoksa belge
      değişmemiştir. Varsa farklı görünen dosyaların içeriğine bakılır: 22.12.2026'dan önceki onaylar metin dosyasının
      Windows'taki (CRLF'li) kimliğini taşır, depodaki kimlik ona eşit çıkmaz. */
  const EN_ICERIK = 40;
  async function depodanDurum(b, giris, guncel) {
    const d = O.onayDurumu(giris, guncel);
    if (d.durum !== 'degisti') return d;
    const son = await B.sonKayit(b);
    if (son && son <= Date.parse(giris.zaman)) return { durum: 'onayli', degisen: [], eklenen: [], silinen: [] };
    if (d.degisen.length > EN_ICERIK) return son ? d : { durum: 'bilinmiyor', degisen: [], eklenen: [], silinen: [] };
    const dep = B.ortakDepo();
    await Promise.all(guncel.filter((k) => d.degisen.includes(k.yol)).map(async (k) => {
      const crlf = O.crlfHali(await B.depoBayt(dep, k.sha));
      if (crlf) k.ham = await shaHesapla(crlf);
    }));
    return O.onayDurumu(giris, guncel);
  }

  /** Belgenin şimdiki kaynakları onaydakilerle karşılaştırılır */
  async function durumOku(b, giris) {
    const guncel = await guncelKaynak(b);
    if (guncel.depodan) return depodanDurum(b, giris, guncel);
    const d = O.onayDurumu(giris, guncel);
    if (!O.yanEksik(b, d)) return d;
    return O.yanKarari(giris, d, b.bekliyor ? Infinity : await B.sonKayit(b)); // gönderilmemiş değişiklik onaydan yenidir
  }

  /* ─── Makine sayfasındaki satır ──────────────────────────── */

  const satirlar = new Map(); // seri → Set<satır>
  const calisan = new Map(); // belge kimliği → aşama yazısı
  const notlar = new Map(); // belge kimliği → { sinif, metin, url }
  const durumlar = new Map(); // belge kimliği → { imza, sonuc } (onay durumu hesabı)

  /** Düğmenin engeli (yoksa ''): sırayla belge, anahtar, PDF motoru, Drive bağlantısı */
  function engel(m, b, p) {
    if (p.yok) return p.yok;
    const uretilemez = B.uretilemez ? B.uretilemez(b) : '';
    if (uretilemez) return uretilemez;
    if (!B.ortakDepo()) return 'GitHub anahtarı yok: onay kaydı docx-veri\'ye yazılır (ana ekran > Veri bağlantısı)';
    if (!(window.DocxTopluPdf && window.DocxTopluPdf.pdfUret)) return 'PDF motoru yüklenmedi (kabuk/toplu-pdf.js)';
    if (!ayar().tamam) return 'Drive bağlantısı kurulmamış: önce ana ekran > Veri bağlantısı > Drive bağlantısı (köprü adresi ve DOCX şifresi)';
    return '';
  }

  function onayDurumuHesapla(s, giris) {
    const { b } = s;
    // Klasör belgesinin (kılavuz) dosyaları listede görünmez: klasör her yeniden tarandığında yeniden bakılır (değişmeyen
    // dosyanın özeti saklıdır); yeni sonuç gelene kadar eskisi gösterilir
    const klasorde = (b.dosyalar || []).some((f) => f.yol.endsWith('/'));
    const imza = JSON.stringify([giris && giris.zaman, (b.dosyalar || []).map((f) => [f.yol, f.sha]), b.bekliyor, b.zaman, klasorde && B.taramaNo ? B.taramaNo(b.uygulama) : 0]);
    const eski = durumlar.get(b.id);
    if (eski && eski.imza === imza) return eski;
    const d = { imza, sonuc: eski && eski.zaman === (giris && giris.zaman) ? eski.sonuc : null, zaman: giris && giris.zaman };
    durumlar.set(b.id, d);
    d.soz = durumOku(b, giris)
      .then((r) => { d.sonuc = r; }, () => { d.sonuc = { durum: 'bilinmiyor', degisen: [], eklenen: [], silinen: [] }; })
      .then(() => yenidenCiz(s.m.seri));
    return d;
  }

  const driveMi = (url) => /^https:\/\/(drive|docs)\.google\.com\//.test(String(url || ''));
  function driveBaglantisi(url) {
    if (!driveMi(url)) return null;
    const a = el('a', 'mk-onay-drive', 'Drive\'da aç');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }

  function satirCiz(s) {
    const { m, b, kap } = s;
    const p = O.plan(m, b);
    const k = kayitAl(m.seri);
    const giris = k.sonuc ? k.sonuc.kayit.belgeler[b.id] || null : null;
    kap.replaceChildren();
    let sonuc = null; // onaylı belgenin durumu
    const durum = el('span', 'mk-onay-durum');
    if (k.hata) {
      durum.textContent = 'Onay kaydı okunamadı';
      durum.classList.add('soluk');
      durum.title = k.hata;
    } else if (!k.sonuc) {
      durum.textContent = 'Onay okunuyor…';
      durum.classList.add('soluk');
    } else if (!giris) {
      durum.textContent = 'Onaylanmadı';
      durum.classList.add('soluk');
    } else {
      const d = onayDurumuHesapla(s, giris);
      const r = d.sonuc;
      sonuc = r;
      const ne = `${tarihYaz(giris.zaman)}${giris.pdf ? `\n${giris.pdf}` : ''}`;
      if (r && r.durum === 'degisti') {
        durum.textContent = 'Onaydan sonra değişti';
        durum.classList.add('cip', 'uyari');
        durum.title = `Onay: ${ne}\nDeğişen: ${[...r.degisen, ...r.eklenen.map((y) => `${y} (yeni)`), ...r.silinen.map((y) => `${y} (silindi)`)].join('\n')}`;
      } else {
        durum.textContent = `Onaylı · ${tarihKisa(giris.zaman)}`;
        durum.classList.add('cip', 'tamam');
        durum.title = `Onay: ${ne}${!r ? '\nKaynaklar denetleniyor…' : r.durum === 'bilinmiyor' ? '\nKaynakların şimdiki hâli okunamadı: değişip değişmediği bilinmiyor' : '\nKaynaklar onaydan beri değişmedi'}`;
      }
    }
    kap.appendChild(durum);
    if (giris) {
      const a = driveBaglantisi(giris.drive && giris.drive.url);
      if (a) kap.appendChild(a);
    }
    const not = notlar.get(b.id);
    if (not) {
      const n = el('span', `mk-onay-not ${not.sinif || ''}`, not.metin);
      n.title = not.metin;
      kap.appendChild(n);
      const a = !giris || (giris.drive && giris.drive.url) !== not.url ? driveBaglantisi(not.url) : null;
      if (a) kap.appendChild(a);
    }
    const dugme = el('button', 'btn btn-sm mk-onay-dugme', giris ? 'Yeniden onayla' : 'Onayla → Drive');
    dugme.type = 'button';
    dugme.dataset.k = `o:${b.id}`; // sayfa yeniden çizilince odak yerinde kalır (makine.js > detayiCiz)
    // Onaydan beri değişmeyen belgede düğme geri planda: iş isteyen satırlar öne çıkar
    if (giris && !(sonuc && sonuc.durum === 'degisti')) dugme.classList.add('sessiz');
    const asama = calisan.get(b.id) || (topluDurum.has(m.seri) ? 'Toplu onay sırasında' : '');
    const neden = asama ? '' : engel(m, b, p);
    if (asama) {
      dugme.textContent = asama;
      dugme.disabled = true;
    } else if (neden) {
      dugme.classList.add('pasif');
      dugme.setAttribute('aria-disabled', 'true');
      dugme.title = neden;
    } else {
      dugme.title = `PDF üretilip Drive'a yüklenir (varsa yerinde değişir):\n${O.KOK_KLASOR}/${p.klasorler.join('/')}/${p.dosya}`;
    }
    dugme.addEventListener('click', (e) => {
      e.stopPropagation();
      if (calisan.has(b.id) || topluDurum.has(m.seri)) return;
      const n = engel(m, b, O.plan(m, b));
      if (n) { B.bildir(n); return; }
      const acik = celiskiler(m, b);
      if (acik.length && !window.confirm(`Bu belge öbür belgelerle ${acik.length} yerde çelişiyor:\n${maddele(acik)}\n\nYine de onaylanıp Drive'a gönderilsin mi?`)) return;
      onayla(m, b);
    });
    kap.appendChild(dugme);
  }

  /** Bitmiş denetimin açık çelişkileri (başlıkları): belgenin, b yoksa makinenin. Denetim bitmediyse boş */
  const celiskiler = (m, b) => (B.celiskiler ? B.celiskiler(m, b) : []);
  const maddele = (liste) => `${liste.slice(0, 6).map((x) => `• ${x}`).join('\n')}${liste.length > 6 ? `\n• … ${liste.length - 6} çelişki daha` : ''}`;

  function yenidenCiz(seri) {
    for (const s of [...(satirlar.get(seri) || [])]) {
      if (!s.kap.isConnected) { satirlar.get(seri).delete(s); continue; }
      satirCiz(s);
    }
    if (B && B.degisti) B.degisti(seri); // makine sayfasının başındaki kalan işler
  }

  /** Belge satırının onay bölümü (PDF'i olmayan türde null) */
  function satir(m, b) {
    if (!B || !O) return null;
    const t = window.DocxMakineCekirdek.TUR.get(b.tur);
    if (!t || !t.pdf) return null;
    const s = { m, b, kap: el('div', 'mk-onay') };
    s.kap.dataset.belge = b.id;
    if (!satirlar.has(m.seri)) satirlar.set(m.seri, new Set());
    const kume = satirlar.get(m.seri);
    // Yalnız aynı belgenin eski satırı atılır: bu çizimin öbür satırları henüz sayfaya eklenmedi (bağlı değil);
    // sayfadan kalkan satırlar yenidenCiz'de atılır
    for (const x of [...kume]) if (x.b.id === b.id) kume.delete(x);
    kume.add(s);
    satirCiz(s);
    return s.kap;
  }

  /* ─── Onay ─────────────────────────────────────────────── */

  /** Tek belgenin onayı; döner: başarılı mı. toplu: tek tek bildirim yazılmaz (toplu onay sonunda özet yazar) */
  async function onayla(m, b, toplu) {
    const p = O.plan(m, b);
    let basarili = false;
    const a = ayar();
    const asama = (metin) => { calisan.set(b.id, metin); yenidenCiz(m.seri); };
    notlar.delete(b.id);
    asama('Kaynaklar okunuyor…');
    let yuklenen = null;
    try {
      // Onaylanan içerik: tıklama anındaki kaynaklar. Önce belgenin uygulaması yeniden okunur: az önce uygulamada kaydedilen
      // belge, sayfanın birkaç dakika önceki listesindeki eski kimlikle onaylanıp hemen "değişti" görünmesin
      const simdi = B.tazele ? await B.tazele(b) : b;
      if (!simdi) throw new Error('belge artık listede yok, sayfayı yenileyin');
      const kaynak = await guncelKaynak(simdi);
      asama('PDF üretiliyor…');
      const bayt = (await window.DocxTopluPdf.pdfUret(p.toplu)).bayt;
      if (bayt.length > O.PDF_EN) throw new Error(`PDF çok büyük (${Math.round(bayt.length / 1048576)} MB; en çok ${O.PDF_EN / 1048576} MB)`);
      asama('Drive\'a yükleniyor…');
      const y = await kopru(a, { islem: 'belgeYukle', firma: p.klasorler[0], makine: p.klasorler[1], ad: p.dosya, veri: B.base64(bayt) });
      yuklenen = y;
      asama('Onay kaydediliyor…');
      const tur = window.DocxMakineCekirdek.TUR.get(b.tur);
      await kayitYaz(m.seri, b.id, {
        tur: b.tur, pdf: p.dosya, boyut: bayt.length, drive: { id: y.id, url: y.url }, kaynak
      }, `docx: ${m.seri} ${tur.kisa || tur.ad} onaylandı (Drive)`);
      notlar.delete(b.id);
      durumlar.delete(b.id);
      basarili = true;
      if (!toplu) B.bildir(`${tur.ad} onaylandı: ${p.dosya} Drive'da${y.yeni ? '' : ' (eski PDF yerinde değişti)'}.`, true);
    } catch (e) {
      const metin = yuklenen
        ? `PDF Drive'a yüklendi ama onay kaydı yazılamadı: ${hataYazi(e)}`
        : `Onaylanamadı: ${hataYazi(e)}`;
      notlar.set(b.id, { sinif: yuklenen ? 'uyari' : 'hata', metin, url: yuklenen ? yuklenen.url : '' });
      if (!toplu) B.bildir(metin);
    } finally {
      calisan.delete(b.id);
      yenidenCiz(m.seri);
    }
    return basarili;
  }

  /* ─── Toplu onay: makinenin PDF'i olan bütün belgeleri sırayla (makine sayfasının başında, Toplu PDF'in yanında) ──
     Her belge tek onaydaki gibi işlenir (PDF → Drive → onay kaydı); engeli olan belge atlanır, notu satırında kalır.
     Sırayla çalışır: PDF motoru tek gizli çerçeve kullanır, onay kaydı aynı dosyaya yazılır. */

  const topluDurum = new Map(); // seri → { sira, toplam } (çalışırken)
  const topluDugmeler = new Map(); // seri → Set<düğme>

  function onaylanabilirler(m) {
    const T = window.DocxMakineCekirdek.TUR;
    // PDF'i hiç olmayan belge (ör. P&PX kod kaydı) toplu onaya girmez; adı eksik olan girer, atlanır (nedeni satırında)
    return m.belgeler.filter((b) => {
      const t = T.get(b.tur);
      if (!t || !t.pdf) return false;
      const p = O.plan(m, b);
      return !(p.yok && !p.klasorler && /PDF'i yok$/.test(p.yok));
    });
  }

  /** Drive'daki makine klasörü (ilk adı belli olan belgenin planından; yoksa '') */
  function hedefKlasor(m) {
    for (const b of onaylanabilirler(m)) {
      const p = O.plan(m, b);
      if (p.klasorler) return `${O.KOK_KLASOR}/${p.klasorler.join('/')}/`;
    }
    return '';
  }

  /** Bütün belgeler için ortak engel (yoksa '') */
  function genelEngel() {
    if (!B.ortakDepo()) return 'GitHub anahtarı yok: onay kaydı docx-veri\'ye yazılır (ana ekran > Veri bağlantısı)';
    if (!ayar().tamam) return 'Drive bağlantısı kurulmamış: önce ana ekran > Veri bağlantısı > Drive bağlantısı (köprü adresi ve DOCX şifresi)';
    return '';
  }

  function topluDugmeCiz(m, dugme) {
    const d = topluDurum.get(m.seri);
    dugme.classList.remove('pasif');
    dugme.removeAttribute('aria-disabled');
    dugme.disabled = false;
    if (d) {
      dugme.textContent = `Onaylanıyor ${d.sira}/${d.toplam}…`;
      dugme.disabled = true;
      dugme.title = 'Belgeler sırayla onaylanıyor; durum her belgenin satırında';
      return;
    }
    dugme.textContent = 'Toplu onay → Drive';
    const n = genelEngel();
    if (n) {
      dugme.classList.add('pasif');
      dugme.setAttribute('aria-disabled', 'true');
      dugme.title = n;
    } else {
      dugme.title = `Bütün belgelerin PDF'i üretilip Drive'a yüklenir (aynı adlı PDF yerinde değişir):\n${hedefKlasor(m)}\nTek belgeyi güncellemek için o belgenin satırındaki düğme`;
    }
  }

  function topluCiz(seri) {
    const kume = topluDugmeler.get(seri);
    if (!kume) return;
    for (const x of [...kume]) {
      if (!x.dugme.isConnected) { kume.delete(x); continue; }
      topluDugmeCiz(x.m, x.dugme);
    }
  }

  async function topluOnayla(m) {
    if (topluDurum.has(m.seri)) return;
    const n = genelEngel();
    if (n) { B.bildir(n); return; }
    const belgeler = onaylanabilirler(m).filter((b) => !calisan.has(b.id));
    if (!belgeler.length) return;
    const acik = celiskiler(m, null);
    const uyari = acik.length ? `DİKKAT: belgeler arasında ${acik.length} açık çelişki var:\n${maddele(acik)}\n\n` : '';
    if (!window.confirm(`${uyari}${belgeler.length} belgenin PDF'i üretilip Drive'a yüklenecek:\n${hedefKlasor(m)}\n\nDrive'da aynı adlı PDF'ler yerinde değişir. Birkaç dakika sürebilir; sayfadan ayrılmayın.\nDevam edilsin mi?`)) return;
    const T = window.DocxMakineCekirdek.TUR;
    const d = { sira: 0, toplam: belgeler.length };
    topluDurum.set(m.seri, d);
    const tamam = [];
    const atlanan = [];
    const hatali = [];
    yenidenCiz(m.seri);
    try {
      for (const b of belgeler) {
        d.sira += 1;
        topluCiz(m.seri);
        const tur = T.get(b.tur);
        const p = O.plan(m, b);
        const neden = engel(m, b, p);
        if (neden) {
          atlanan.push(tur.ad);
          notlar.set(b.id, { sinif: 'uyari', metin: `Toplu onayda atlandı: ${neden}`, url: '' });
          continue;
        }
        // Satır kendi aşamasını gösterir (calisan önce gelir); öbür satırlar "Toplu onay sırasında"
        (await onayla(m, b, true) ? tamam : hatali).push(tur.ad);
      }
    } finally {
      topluDurum.delete(m.seri);
      topluCiz(m.seri);
      yenidenCiz(m.seri);
    }
    const parca = [`Toplu onay: ${tamam.length}/${belgeler.length} belge Drive'da`];
    if (hatali.length) parca.push(`onaylanamadı: ${hatali.join(', ')}`);
    if (atlanan.length) parca.push(`atlandı: ${atlanan.join(', ')}`);
    const eksik = hatali.length + atlanan.length;
    B.bildir(`${parca.join(' · ')}${eksik ? ' (nedeni belgelerin satırında)' : '.'}`, !eksik);
  }

  /** Makine sayfasının başındaki "Toplu onay → Drive" düğmesi (PDF'i olan belge yoksa null) */
  function topluDugme(m) {
    if (!B || !O || !onaylanabilirler(m).length) return null;
    const dugme = el('button', 'btn btn-sm mk-toplu-onay');
    dugme.type = 'button';
    if (!topluDugmeler.has(m.seri)) topluDugmeler.set(m.seri, new Set());
    topluDugmeler.get(m.seri).add({ m, dugme });
    topluDugmeCiz(m, dugme);
    dugme.addEventListener('click', () => {
      const n = genelEngel();
      if (n) { B.bildir(n); return; }
      topluOnayla(m);
    });
    return dugme;
  }

  window.DocxOnay = {
    /** Makine sayfası bağlamı verir: { ortakDepo, gh, depoKoku, depoBayt, base64, yerelBekliyor, yerelBayt,
        klasorDosyalari, uretilemez, sonKayit, tazele, taramaNo, bildir, celiskiler, degisti } */
    baglan(baglam) { B = baglam; },
    satir,
    topluDugme,
    durumlarAl,
    /** Onaylı belgenin Drive'daki PDF'i; onaylı değilse ya da kaydı henüz okunmadıysa '' */
    driveAdresi(id) {
      for (const k of kayitlar.values()) {
        const g = k.sonuc && k.sonuc.kayit.belgeler[id];
        if (g) return g.drive && driveMi(g.drive.url) ? g.drive.url : '';
      }
      return '';
    },
    dosyaKimligi,
    kopru,
    ayar,
    // Testler için
    durum: (seri) => ({ kayit: kayitlar.get(seri) || null, calisan: [...calisan], toplu: topluDurum.get(seri) || null, notlar: [...notlar] })
  };
})();
