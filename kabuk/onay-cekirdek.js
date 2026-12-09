/* DOCX belge onayı (makine sayfası > belge > "Onayla → Drive") çekirdeği: Drive'daki yol ve ad, onay kaydı, "onaydan
   sonra değişti" kararı, Drive bağlantısı ayarı ve köprü yanıtı. Tarayıcıya bağlı değildir; test araclar/onay-test.js.
   Akış (kabuk/onay.js): belgenin PDF'i Toplu PDF'in motoruyla üretilir (LayoutX'te depodaki son çıktı PDF'i alınır),
   Apps Script köprüsüyle (docx-veri/kalitex/drive-kopru/Kod.gs > belgeYukle) Drive'a yüklenir:
     Machine Documents/<FİRMA>/<seri>-<FİRMA>-<MODEL>/<seri>-<FİRMA>-<MODEL> <BELGE ADI>.pdf
   Aynı adlı dosya varsa yerinde değişir (dosya kimliği ve bağlantısı aynı kalır). Onay kaydı docx-veri'de
   docx/onaylar/<seri>.json: belge kimliği → zaman, PDF adı, Drive dosyası, onaydaki kaynak dosyaların yolları ve git
   dosya kimlikleri (blob SHA). Kaynaklardan biri sonra değişirse belge "Onaydan sonra değişti" görünür. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./makine-cekirdek.js'));
  else root.DocxOnayCekirdek = factory(root.DocxMakineCekirdek);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const KOK_KLASOR = 'Machine Documents'; // Drive'da köprünün yazdığı tek kök (Kod.gs > BELGE_KOK_AD)
  const KAYIT_KLASORU = 'docx/onaylar'; // docx-veri içinde
  const AYAR_ANAHTARI = 'docx_drive'; // localStorage: { url, sifre, kayit } (yalnız bu tarayıcıda; depoya girmez)
  const AD_EN = 150; // klasör ve dosya adı en çok (Kod.gs > AD_EN ile aynı)
  const PDF_EN = 20 * 1024 * 1024; // yüklenecek PDF en çok (base64'le ~27 MB; Apps Script isteği 50 MB'a kadar)
  const KAYIT_SURUM = 1;

  /* LayoutX PDF'i DOCX'te üretilmez (TURLER > pdfYok): depodaki proje klasöründe son çıktı varsa o yüklenir.
     Çıktı adları LayoutX'in OUTPUT_RE'siyle (apps/layoutx/app/web.js): "<klasör> INSTALLATION LAYOUT.pdf" (yeni),
     "<dosya_adi>-Layout[-TR-EN].pdf" (eski). Bölüm seçimiyle alınan "-secim" çıktısı eksik olduğu için alınmaz. */
  const DEPO_PDF = {
    layout: { klasor: (b) => `projects/${b.ad}`, desen: /(-Layout(-[A-Z]{2})*| INSTALLATION LAYOUT)\.pdf$/i }
  };

  /** Drive'daki klasör ya da dosya adı geçerli mi (Kod.gs > adDenetle ile aynı kural) */
  function adGecerli(s) {
    const a = String(s == null ? '' : s);
    return a.length > 0 && a.length <= AD_EN && a === a.trim() && !/[\\/\u0000-\u001f]/.test(a) && !/^\.+$/.test(a) && !a.startsWith('.');
  }

  /**
   * Belgenin onay planı (Toplu PDF'in planından: aynı PDF adı). m: makine (makine-cekirdek > topla), b: belge.
   * @returns { belge, tur, dosya, klasorler: [FİRMA, makine adı], uret: { sayfa } | depo: { klasor, desen } } ya da { belge, tur, yok }
   */
  function plan(m, b) {
    const t = C.TUR.get(b.tur);
    if (!t || !t.pdf) return { belge: b, tur: t || null, yok: 'Bu belgenin PDF\'i yok' };
    const makine = C.makineAdi(m);
    const firma = C.firmaKodu ? C.firmaKodu(m.firma) : String(m.firma || '');
    if (!firma) return { belge: b, tur: t, yok: 'Makinenin firma kodu belli değil (proje klasör adı "<seri>-<FİRMA>-<MODEL>" olmalı)' };
    if (!m.model) return { belge: b, tur: t, yok: 'Makinenin modeli belli değil (proje klasör adı "<seri>-<FİRMA>-<MODEL>" olmalı)' };
    const klasorler = [firma, makine];
    let p = C.topluPlan(m).find((x) => x.belge === b || (x.belge && x.belge.id === b.id));
    if (!p) return { belge: b, tur: t, yok: 'Bu belgenin PDF\'i yok' };
    const depo = DEPO_PDF[b.tur];
    if (p.yok && depo) p = { belge: b, tur: t, dosya: `${C.dosyaTemizle(`${makine} ${t.pdf}`)}.pdf`, depo: { klasor: depo.klasor(b), desen: depo.desen } };
    if (p.yok) return { belge: b, tur: t, yok: p.yok };
    if (![...klasorler, p.dosya].every(adGecerli)) return { belge: b, tur: t, yok: 'Makine ya da PDF adı Drive için uygun değil' };
    const out = { belge: b, tur: t, dosya: p.dosya, klasorler };
    if (p.depo) out.depo = p.depo;
    else out.uret = { sayfa: p.sayfa };
    // Toplu PDF'in motoru plandaki satırı bekler (belge, tur, sayfa, dosya)
    out.toplu = p.depo ? null : p;
    return out;
  }

  /** LayoutX: proje klasöründeki dosya adları → yüklenecek çıktı PDF'i (yeni ad önce, sonra en çok dilli eski ad); yoksa null */
  function depoPdfSec(adlar, desen) {
    const uyan = (adlar || []).filter((a) => typeof a === 'string' && desen.test(a) && !/-secim\.pdf$/i.test(a));
    if (!uyan.length) return null;
    const puan = (a) => (/ INSTALLATION LAYOUT\.pdf$/i.test(a) ? 1000 : 0) + (a.match(/-[A-Z]{2}(?=-|\.pdf$)/gi) || []).length;
    return uyan.slice().sort((x, y) => puan(y) - puan(x) || x.localeCompare(y))[0];
  }

  /* ─── Onay kaydı: docx/onaylar/<seri>.json ─────────────── */

  const kayitYolu = (seri) => `${KAYIT_KLASORU}/${String(seri)}.json`;

  /** Kaynak listesi: yola göre sıralı, tekrarsız [{ yol, sha }] (sha bilinmiyorsa null) */
  function kaynakNormal(liste) {
    const harita = new Map();
    for (const k of liste || []) {
      if (!k || typeof k.yol !== 'string' || !k.yol) continue;
      harita.set(k.yol, { yol: k.yol, sha: typeof k.sha === 'string' && /^[0-9a-f]{40,64}$/i.test(k.sha) ? k.sha.toLowerCase() : null });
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
      kaynak: kaynakNormal(giris.kaynak)
    };
    if (giris.depoPdf) g.depoPdf = kaynakNormal([giris.depoPdf])[0] || null;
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
   */
  function onayDurumu(giris, guncel) {
    const out = { durum: 'yok', degisen: [], eklenen: [], silinen: [] };
    if (!giris || !giris.zaman) return out;
    const once = new Map(kaynakNormal(giris.kaynak).map((k) => [k.yol, k.sha]));
    const simdi = kaynakNormal(guncel);
    let bilinmeyen = false;
    for (const k of simdi) {
      if (!once.has(k.yol)) out.eklenen.push(k.yol);
      else if (!k.sha || !once.get(k.yol)) bilinmeyen = true;
      else if (k.sha !== once.get(k.yol)) out.degisen.push(k.yol);
    }
    const simdiYollar = new Set(simdi.map((k) => k.yol));
    for (const y of once.keys()) if (!simdiYollar.has(y)) out.silinen.push(y);
    if (out.degisen.length || out.eklenen.length || out.silinen.length) out.durum = 'degisti';
    else out.durum = bilinmeyen || !simdi.length ? 'bilinmiyor' : 'onayli';
    return out;
  }

  /** git'in dosya kimliği için başlık: "blob <boyut>\0" (SHA-1(başlık + içerik) = blob SHA) */
  function gitBlobBasligi(n) {
    const s = `blob ${Number(n) || 0}\u0000`;
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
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
    KOK_KLASOR, KAYIT_KLASORU, AYAR_ANAHTARI, AD_EN, PDF_EN, DEPO_PDF,
    adGecerli, plan, depoPdfSec, kayitYolu, kaynakNormal, kayitCoz, kayitBirlestir, kayitMetni, onayDurumu, gitBlobBasligi,
    urlNormal, sifreNormal, ayarCoz, yanitCoz
  };
});
