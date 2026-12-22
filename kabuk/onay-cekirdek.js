/* DOCX belge onayı (makine sayfası > belge > "Onayla → Drive") çekirdeği: Drive'daki yol ve ad, onay kaydı, "onaydan
   sonra değişti" kararı, Drive bağlantısı ayarı ve köprü yanıtı. Tarayıcıya bağlı değildir; test araclar/onay-test.js.
   Akış (kabuk/onay.js): belgenin PDF'i Toplu PDF'in motoruyla üretilir,
   Apps Script köprüsüyle (docx-veri/kalitex/drive-kopru/Kod.gs > belgeYukle) Drive'a yüklenir:
     Machine Documents/<FİRMA>/<seri>-<FİRMA>-<MODEL>/<seri>-<FİRMA>-<MODEL> <BELGE ADI>.pdf
   Aynı adlı dosya varsa yerinde değişir (dosya kimliği ve bağlantısı aynı kalır). Onay kaydı docx-veri'de
   docx/onaylar/<seri>.json: belge kimliği → zaman, PDF adı, Drive dosyası, onaydaki kaynak dosyaların yolları ve git
   dosya kimlikleri (blob SHA). Kaynaklardan biri sonra değişirse belge "Onaydan sonra değişti" görünür.
   Uyarı yalnız PDF'e giren dosyadan ve gerçek içerik farkından doğar: klasör belgesinde kılavuz dışı dosyalar sayılmaz
   (kaynakGirer), satır sonu farkı (Windows'taki git kopyası CRLF, depo LF) değişiklik değildir (lfHali). */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./makine-cekirdek.js'));
  else root.DocxOnayCekirdek = factory(root.DocxMakineCekirdek);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const KOK_KLASOR = 'Machine Documents'; // Drive'da köprünün yazdığı tek kök (Kod.gs > BELGE_KOK_AD)
  const KAYIT_KLASORU = 'docx/onaylar'; // docx-veri içinde
  const AYAR_ANAHTARI = 'docx_drive'; // localStorage: { url, sifre, kayit } (bu tarayıcıda; Google ile giriş yapıldıysa hesapta da durur; depoya girmez)
  const AD_EN = 150; // klasör ve dosya adı en çok (Kod.gs > AD_EN ile aynı)
  const PDF_EN = 20 * 1024 * 1024; // yüklenecek PDF en çok (base64'le ~27 MB; Apps Script isteği 50 MB'a kadar)
  const KAYIT_SURUM = 1;

  /** Drive'daki klasör ya da dosya adı geçerli mi (Kod.gs > adDenetle ile aynı kural) */
  function adGecerli(s) {
    const a = String(s == null ? '' : s);
    return a.length > 0 && a.length <= AD_EN && a === a.trim() && !/[\\/\u0000-\u001f]/.test(a) && !/^\.+$/.test(a) && !a.startsWith('.');
  }

  /**
   * Belgenin onay planı (Toplu PDF'in planından: aynı PDF adı). m: makine (makine-cekirdek > topla), b: belge.
   * @returns { belge, tur, dosya, klasorler: [FİRMA, makine adı], uret: { sayfa }, toplu } ya da { belge, tur, yok }
   */
  function plan(m, b) {
    const t = C.TUR.get(b.tur);
    if (!t || !t.pdf) return { belge: b, tur: t || null, yok: 'Bu belgenin PDF\'i yok' };
    const makine = C.makineAdi(m);
    const firma = C.firmaKodu ? C.firmaKodu(m.firma) : String(m.firma || '');
    if (!firma) return { belge: b, tur: t, yok: 'Makinenin firma kodu belli değil (proje klasör adı "<seri>-<FİRMA>-<MODEL>" olmalı)' };
    if (!m.model) return { belge: b, tur: t, yok: 'Makinenin modeli belli değil (proje klasör adı "<seri>-<FİRMA>-<MODEL>" olmalı)' };
    const klasorler = [firma, makine];
    const p = C.topluPlan(m).find((x) => x.belge === b || (x.belge && x.belge.id === b.id));
    if (!p) return { belge: b, tur: t, yok: 'Bu belgenin PDF\'i yok' };
    if (p.yok) return { belge: b, tur: t, yok: p.yok };
    if (![...klasorler, p.dosya].every(adGecerli)) return { belge: b, tur: t, yok: 'Makine ya da PDF adı Drive için uygun değil' };
    // Toplu PDF'in motoru plandaki satırı bekler (belge, tur, sayfa, dosya)
    return { belge: b, tur: t, dosya: p.dosya, klasorler, uret: { sayfa: p.sayfa }, toplu: p };
  }

  /* ─── Onay kaydı: docx/onaylar/<seri>.json ─────────────── */

  const kayitYolu = (seri) => `${KAYIT_KLASORU}/${String(seri)}.json`;

  /* Klasör belgesinde (DocumentX projesi) PDF'e yalnız kılavuzun kendisi girer: bölüm klasörleri (01-…), assets, DATA ve
     yaml dosyaları (DocumentX'in kendi kuralı: apps/documentx/codes/web/backend.js > copyTemplateTree, findProjectYaml).
     Aynı klasörde duran STEP modeli, başka belgelerin PDF'leri, çalışma notları ve ham fotoğraflar onayın kaynağı değildir. */
  const KAYNAK_DESENI = { kilavuz: /^projects\/[^/]+\/(?:(?:assets|\d{2}-[^/]+)\/.+|(?:[^/]*\s)?DATA|[^/]+\.ya?ml)$/i };
  /** tur: belge türü (makine-cekirdek > TURLER); deseni olmayan türde bütün dosyalar girer */
  function kaynakGirer(tur, yol) {
    const d = KAYNAK_DESENI[tur];
    return !d || d.test(String(yol || ''));
  }

  const kimlikNormal = (s) => (typeof s === 'string' && /^[0-9a-f]{40,64}$/i.test(s) ? s.toLowerCase() : null);

  /** Kaynak listesi: yola göre sıralı, tekrarsız [{ yol, sha[, ham] }] (sha bilinmiyorsa null).
      sha: depodaki kimlik (metin dosyasında LF hâlinin) · ham: dosyanın bu bilgisayardaki baytlarının kimliği (farklıysa) */
  function kaynakNormal(liste) {
    const harita = new Map();
    for (const k of liste || []) {
      if (!k || typeof k.yol !== 'string' || !k.yol) continue;
      const o = { yol: k.yol, sha: kimlikNormal(k.sha) };
      const ham = kimlikNormal(k.ham);
      if (ham && ham !== o.sha) o.ham = ham;
      harita.set(k.yol, o);
    }
    return [...harita.values()].sort((a, b) => (a.yol < b.yol ? -1 : a.yol > b.yol ? 1 : 0));
  }

  /** Dosyanın metni → kayıt (bozuk ya da başka makinenin kaydıysa boş kayıt) */
  function kayitCoz(metin, seri) {
    const bos = { surum: KAYIT_SURUM, seri: String(seri), belgeler: {} };
    let v = null;
    try { v = typeof metin === 'string' ? JSON.parse(metin) : metin; } catch (e) { return bos; }
    if (!v || typeof v !== 'object' || (v.seri && String(v.seri) !== String(seri))) return bos;
    const belgeler = {};
    const kaynak = v.belgeler && typeof v.belgeler === 'object' ? v.belgeler : {};
    for (const id of Object.keys(kaynak)) {
      const g = kaynak[id];
      if (!g || typeof g !== 'object' || !g.zaman) continue;
      belgeler[id] = Object.assign({}, g, { kaynak: kaynakNormal(g.kaynak) });
    }
    return { surum: KAYIT_SURUM, seri: String(seri), belgeler };
  }

  /** Bir belgenin onayı kayda yazılır (öbür belgeler olduğu gibi kalır); yeni kayıt döner */
  function kayitBirlestir(kayit, seri, belgeId, giris) {
    const k = kayitCoz(kayit || null, seri);
    const g = {
      zaman: giris.zaman || new Date().toISOString(),
      tur: giris.tur || '',
      pdf: giris.pdf || '',
      boyut: Number(giris.boyut) || 0,
      drive: { id: String((giris.drive && giris.drive.id) || ''), url: String((giris.drive && giris.drive.url) || '') },
      // Kayda yalnız depodaki kimlik girer: bilgisayara özgü bayt kimliği (ham) başka cihazda anlamsızdır
      kaynak: kaynakNormal(giris.kaynak).map((k) => ({ yol: k.yol, sha: k.sha }))
    };
    const belgeler = Object.assign({}, k.belgeler, { [belgeId]: g });
    // Kimliğe göre sıralı: kaydın farkı commit'te okunur kalsın
    const sirali = {};
    for (const id of Object.keys(belgeler).sort()) sirali[id] = belgeler[id];
    return { surum: KAYIT_SURUM, seri: String(seri), belgeler: sirali };
  }

  const kayitMetni = (k) => `${JSON.stringify(k, null, 2)}\n`;

  /**
   * Onay durumu: giris (kayıttaki onay ya da yok), guncel (belgenin kaynaklarının şimdiki [{ yol, sha }]).
   * @returns { durum: 'yok' | 'onayli' | 'degisti' | 'bilinmiyor', degisen: [yol], eklenen: [yol], silinen: [yol] }
   *   bilinmiyor: kaynakların şimdiki kimliği okunamadı (değişmiş olabilir)
   * PDF'e girmeyen dosyalar iki yanda da sayılmaz (22.12.2026'dan önceki kayıtlarda STEP, not ve fotoğraflar da yazılıdır).
   * O kayıtlarda metin dosyasının kimliği bilgisayardaki baytların (CRLF) olabilir: ikisinden biri tutuyorsa aynıdır.
   */
  function onayDurumu(giris, guncel) {
    const out = { durum: 'yok', degisen: [], eklenen: [], silinen: [] };
    if (!giris || !giris.zaman) return out;
    const girer = (k) => kaynakGirer(giris.tur, k.yol);
    const once = new Map(kaynakNormal(giris.kaynak).filter(girer).map((k) => [k.yol, k.sha]));
    const simdi = kaynakNormal(guncel).filter(girer);
    let bilinmeyen = false;
    for (const k of simdi) {
      if (!once.has(k.yol)) out.eklenen.push(k.yol);
      else if (!k.sha || !once.get(k.yol)) bilinmeyen = true;
      else if (once.get(k.yol) !== k.sha && once.get(k.yol) !== k.ham) out.degisen.push(k.yol);
    }
    const simdiYollar = new Set(simdi.map((k) => k.yol));
    for (const y of once.keys()) if (!simdiYollar.has(y)) out.silinen.push(y);
    if (out.degisen.length || out.eklenen.length || out.silinen.length) out.durum = 'degisti';
    else out.durum = bilinmeyen || !simdi.length ? 'bilinmiyor' : 'onayli';
    return out;
  }

  /* Yan dosya (P&ID ve pnömatiğin anteti, proje.json; makine-cekirdek.js > KURALLAR > yan) 22.12.2026'dan beri izlenir:
     önceki onayların kaydında yoktur. Başka fark yoksa belge değişmiş sayılmaz, karar depodaki son kaydın zamanınadır. */
  const yanEksik = (b, d) => d.durum === 'degisti' && !d.degisen.length && !d.silinen.length && d.eklenen.every((y) => C.yanMi(b.uygulama, y));
  /** d: onayDurumu'nun sonucu (yanEksik) · son: belgenin depodaki son kaydı (ms; bilinmiyorsa 0). Onaydan önceyse yan dosya da
      onaylanan hâlindedir */
  function yanKarari(giris, d, son) {
    const durum = !son ? 'bilinmiyor' : son <= Date.parse(giris.zaman) ? 'onayli' : 'degisti';
    return { durum, degisen: durum === 'degisti' ? d.eklenen : [], eklenen: [], silinen: [] };
  }

  /** git'in dosya kimliği için başlık: "blob <boyut>\0" (SHA-1(başlık + içerik) = blob SHA) */
  function gitBlobBasligi(n) {
    const s = `blob ${Number(n) || 0}\u0000`;
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
    return out;
  }

  /** Metin dosyasının satır sonları LF olan hâli; içinde CRLF yoksa ya da dosya ikiliyse null. Karar git'inkidir
      (core.autocrlf; convert.c: NUL, tek başına CR ya da çok sayıda basılamayan karakter varsa ikilidir): depodaki
      kimlik bu hâlinkidir, bilgisayardaki kopya CRLF'li olsa da. */
  function lfHali(bayt) {
    const n = bayt.length;
    let crlf = 0;
    let basilan = 0;
    let basilmayan = 0;
    for (let i = 0; i < n; i += 1) {
      const c = bayt[i];
      if (c === 0) return null;
      if (c === 13) {
        if (bayt[i + 1] !== 10) return null;
        crlf += 1;
      } else if (c === 127 || (c < 32 && c !== 8 && c !== 9 && c !== 10 && c !== 12 && c !== 27)) basilmayan += 1;
      else if (c !== 10) basilan += 1;
    }
    if (n && bayt[n - 1] === 26) basilmayan -= 1; // sondaki EOF işareti sayılmaz
    if (!crlf || basilan >> 7 < basilmayan) return null;
    const out = new Uint8Array(n - crlf);
    let j = 0;
    for (let i = 0; i < n; i += 1) if (bayt[i] !== 13) { out[j] = bayt[i]; j += 1; }
    return out;
  }

  /** Tersi: satır sonları CRLF olan hâli (Windows'taki kopya); içinde LF yoksa, CR ya da NUL varsa null */
  function crlfHali(bayt) {
    let lf = 0;
    for (let i = 0; i < bayt.length; i += 1) {
      if (bayt[i] === 0 || bayt[i] === 13) return null;
      if (bayt[i] === 10) lf += 1;
    }
    if (!lf) return null;
    const out = new Uint8Array(bayt.length + lf);
    let j = 0;
    for (let i = 0; i < bayt.length; i += 1) {
      if (bayt[i] === 10) { out[j] = 13; j += 1; }
      out[j] = bayt[i];
      j += 1;
    }
    return out;
  }

  /* ─── Drive bağlantısı (ana ekran > Veri bağlantısı > Drive bağlantısı) ── */

  /** Apps Script web uygulaması adresi: https://script.google.com/macros/s/<kimlik>/exec (Workspace: /a/<alan>/macros/…) */
  const URL_DESEN = /^https:\/\/script\.google\.com\/(?:a\/[A-Za-z0-9.-]+\/)?macros\/s\/[A-Za-z0-9_-]{10,}\/exec$/;

  function urlNormal(s) {
    const u = String(s == null ? '' : s).trim().replace(/[?#].*$/, '').replace(/\/(dev|exec)?\/?$/, '/exec');
    return URL_DESEN.test(u) ? u : '';
  }

  /** Şifre: Kod.gs > docxKurulum'un ürettiği (UUID'lerden 64 onaltılık); boşluksuz 16-200 karakter */
  const sifreNormal = (s) => {
    const v = String(s == null ? '' : s).trim();
    return /^[^\s]{16,200}$/.test(v) ? v : '';
  };

  /** localStorage metni → { url, sifre, kayit, tamam } (tamam: ikisi de geçerli) */
  function ayarCoz(metin) {
    let v = null;
    try { v = typeof metin === 'string' ? JSON.parse(metin) : metin; } catch (e) { v = null; }
    const url = urlNormal(v && v.url);
    const sifre = sifreNormal(v && v.sifre);
    return { url, sifre, kayit: Number(v && v.kayit) || 0, tamam: !!(url && sifre) };
  }

  /** Köprünün yanıtı (metin) → { ok, hata, id, url, boyut, ... }; JSON değilse (oturum açma sayfası vb.) anlaşılır hata */
  function yanitCoz(metin, durum) {
    let v = null;
    try { v = JSON.parse(String(metin || '')); } catch (e) { v = null; }
    if (!v || typeof v !== 'object') {
      const html = /^\s*</.test(String(metin || ''));
      return { ok: false, hata: html
        ? 'Köprü JSON yerine sayfa döndürdü: dağıtımın erişimi "Herkes" (Anyone) olmalı ve adres /exec ile bitmeli'
        : `Köprünün yanıtı okunamadı${durum ? ` (HTTP ${durum})` : ''}` };
    }
    if (!v.ok) return { ok: false, hata: String(v.hata || 'Köprü hata döndürdü') };
    return v;
  }

  return {
    KOK_KLASOR, KAYIT_KLASORU, AYAR_ANAHTARI, AD_EN, PDF_EN,
    adGecerli, plan, kayitYolu, kaynakGirer, kaynakNormal, kayitCoz, kayitBirlestir, kayitMetni, onayDurumu, yanEksik, yanKarari, gitBlobBasligi, lfHali, crlfHali,
    urlNormal, sifreNormal, ayarCoz, yanitCoz
  };
});
