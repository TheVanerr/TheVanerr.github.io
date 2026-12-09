// Şema projeleri, arayüzsüz: Projeler sekmesi (arayuz/projeler.js), Önizleme, Toplu ve komut satırı aracı (araclar/cevir.mjs)
// aynı kodu kullanır. KUTU'daki gibi her makinenin şeması kendi klasöründe, ELECTRICX veritabanında SEMA/projeler/ altında:
//   <klasör>/proje.json              {seri, firma, model, kaynak, ayar, ciktilar, sayfa, uretim, olusturma, guncelleme, kim}
//                                    kaynak: {ad, sha, boyut, tarih}; ayar: son çeviri ayarı {ad (kapak adı), tarih, diller, tasarim, ayri}
//                                    ciktilar: [{ad, boyut, sha}] (20 MB'den büyük çıktı saklanmaz: {ad, boyut, buyuk: true})
//   <klasör>/kaynak/<dosya adı>.pdf  EPLAN'dan gelen Türkçe şema (Yeniden çevir bunu kullanır)
//   <klasör>/<çıktı adı>.pdf         son kaydedilen çıktılar (kapaklı, çevrilmiş)
//   <klasör>/surumler/<YYYY-AA-GG SS.DD.ss>/...  yerine yenisi gelen çıktılar ve kaynaklar (kaynak/ alt klasöründe); son SURUM_SAYISI kadarı kalır
// Klasör adı "<seri>-<FİRMA KODU>-<MODEL>" (dosya adından; sondaki ELECTRICAL SCHEMATIC, ELEKTRİK ŞEMASI, (FINAL) düşer; yeni
// klasörde firma koda iner: firmaKodu). Eski adlı klasörler olduğu gibi okunur ve seri ya da adla bulunur.
// depo: projeler kökünde dosya deposu {list(önek), read, write, readJson, writeJson, remove}; ELECTRICX'te yerel-yetenek.js'in
// "projeler" yeteneği, komut satırında aynı yetenek klasör üstünde.
(function () {
  "use strict";
  const AZAMI = 20 * 1024 * 1024;
  const SURUM_SAYISI = 5;
  const PROJE = "proje.json";
  const shaBellek = new WeakMap();

  async function sha256(bayt) {
    if (shaBellek.has(bayt)) return shaBellek.get(bayt);
    const h = await crypto.subtle.digest("SHA-256", bayt);
    const s = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
    shaBellek.set(bayt, s);
    return s;
  }

  // ---------------------------------------------------------------- adlar
  const bosluk = (s) => String(s || "").replace(/\s+/g, " ").trim();

  /** Addaki 7 haneli seri numarası (başka rakama bitişik olmayan); yoksa null */
  function seriBul(ad) {
    const m = String(ad || "").match(/(?:^|[^0-9])([0-9]{7})(?![0-9])/);
    return m ? m[1] : null;
  }

  /** Klasör adında kullanılamayan karakterler ve uzantı, sondaki belge türü ekleri temizlenir */
  function sade(ad) {
    let s = String(ad || "").replace(/\.pdf$/i, "");
    s = s.replace(/[\s_-]*\((?:FINAL|SON|REV[^)]*)\)\s*$/i, "");
    s = s.replace(/[\s_-]*(?:ELECTRICAL\s+SCHEMATICS?|ELEKTR[İI]K\s+(?:ŞEMASI|SEMASI|D[İI]YAGRAMI|D[İI]AGRAMI)|SCHALTPLAN)\s*$/iu, "");
    s = s.replace(/[\s_-]*\((?:FINAL|SON)\)\s*$/i, "");
    s = s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-");
    return bosluk(s).replace(/[. ]+$/, "") || "Adsız şema";
  }

  /**
   * Firma kodu: büyük harf, Türkçe harf İngilizce harfe, yalnız A-Z ve 0-9, en çok 6 karakter
   * ("ORNEKFIRMA GmbH" → "ORNEKF", "Örnekçi" → "ORNEKC"). Asıl tanım DOCX'te `kabuk/makine-cekirdek.js` > `firmaKodu`;
   * bu yerel kopya onunla (ve KUTU / ETIKET'in kullandığı ortak/ex-aktar.js'teki kopyayla) aynı kalmalı.
   */
  const FIRMA_HARF = { 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'Â': 'A', 'Î': 'I', 'Û': 'U' };
  const FIRMA_EN = 6;
  function firmaKodu(s) {
    return String(s == null ? '' : s).toLocaleUpperCase('tr-TR')
      .replace(/[ÇĞİÖŞÜÂÎÛ]/g, (c) => FIRMA_HARF[c]).replace(/[^A-Z0-9]/g, '').slice(0, FIRMA_EN);
  }

  /** Yeni klasör adı: "<seri>-<firma>-<model>" biçimindeyse firma koda iner, değilse ad olduğu gibi kalır */
  function kodla(ad) {
    const m = String(ad || "").match(/^\s*([0-9]{7})\s*-\s*([^-]+?)\s*-\s*(.+?)\s*$/);
    if (!m || !firmaKodu(m[2])) return ad;
    return `${m[1]}-${firmaKodu(m[2])}-${bosluk(m[3])}`;
  }

  /** "<seri>-<FİRMA>-<MODEL>" → {seri, firma, model}; biçim farklıysa yalnız seri (varsa) */
  function adCoz(klasor) {
    const m = String(klasor || "").match(/^\s*([0-9]{7})\s*-\s*([^-]+?)\s*-\s*(.+?)\s*$/);
    if (m) return { seri: m[1], firma: bosluk(m[2]), model: bosluk(m[3]) };
    return { seri: seriBul(klasor) || "", firma: "", model: "" };
  }

  /**
   * Dosya adından proje klasörü. mevcut: [{klasor, seri}] (listele sonucu).
   * Adda seri varsa ve o seride tek proje varsa o proje (eski adlı da olsa); aynı seride birden çok proje varsa adı
   * tutan (eski yazımı ya da firma kodlusu); yoksa sadeleştirilmiş ad, firması koda inmiş (kodla).
   */
  function klasorAdi(dosyaAdi, mevcut) {
    const s = sade(dosyaAdi);
    const k = kodla(s);
    const seri = seriBul(s);
    if (seri) {
      const ayni = (mevcut || []).filter((p) => (p.seri || seriBul(p.klasor)) === seri);
      if (ayni.length === 1) return ayni[0].klasor;
      const tam = ayni.find((p) => p.klasor === s) || ayni.find((p) => p.klasor === k);
      if (tam) return tam.klasor;
    }
    return k;
  }

  /** Sürüm klasörünün adı: yerel saatle "YYYY-AA-GG SS.DD.ss" */
  function damga(iso) {
    const d = iso ? new Date(iso) : new Date();
    const t = Number.isNaN(d.getTime()) ? new Date() : d;
    const iki = (n) => String(n).padStart(2, "0");
    return `${t.getFullYear()}-${iki(t.getMonth() + 1)}-${iki(t.getDate())} ${iki(t.getHours())}.${iki(t.getMinutes())}.${iki(t.getSeconds())}`;
  }

  /** Saklanan çeviri ayarı (alan sırası sabit: değişmeyen ayar yeniden yazılmaz). */
  function ayarYap(a) {
    a = a || {};
    const t = a.tasarim || {};
    return {
      ad: a.ad || "", tarih: a.tarih || "", diller: (a.diller || []).slice(),
      tasarim: Object.fromEntries(Object.keys(t).sort().map((k) => [k, t[k]])), ayri: !!a.ayri,
    };
  }

  // İki işlem aynı projeye aynı anda yazmasın (bırakma ile Kaydet, Toplu): işlemler sırayla
  let sira = Promise.resolve();
  function sirayla(is) {
    const bu = sira.catch(() => {}).then(is);
    sira = bu;
    return bu;
  }

  // ---------------------------------------------------------------- okuma
  const pdfMi = (ad) => /\.pdf$/i.test(ad);

  /** Klasördeki dosyalar (proje kökünden göreli): {ciktilar, kaynaklar, surumler: [{damga, dosyalar}]} */
  async function dosyalar(depo, klasor) {
    const onek = `${klasor}/`;
    const o = { ciktilar: [], kaynaklar: [], surumler: [] };
    const surum = new Map();
    for (const r of await depo.list(onek)) {
      const ic = r.path.slice(onek.length);
      const parca = ic.split("/");
      const d = { ad: parca[parca.length - 1], yol: r.path, boyut: r.size || 0 };
      if (parca.length === 1) { if (pdfMi(ic)) o.ciktilar.push(d); }
      else if (parca[0] === "kaynak" && parca.length === 2) o.kaynaklar.push(d);
      else if (parca[0] === "surumler" && parca.length >= 3) {
        if (!surum.has(parca[1])) surum.set(parca[1], []);
        surum.get(parca[1]).push(Object.assign(d, { kaynak: parca[2] === "kaynak" }));
      }
    }
    o.surumler = [...surum].sort((a, b) => b[0].localeCompare(a[0])).map(([damga, dosyalar]) => ({ damga, dosyalar }));
    return o;
  }

  /** Projenin kaydı; proje.json yoksa (elle konmuş klasör) dosyalarından kurulur. Klasör yoksa null. */
  async function oku(depo, klasor) {
    const p = await depo.readJson(`${klasor}/${PROJE}`);
    if (p) return Object.assign({ klasor }, adCoz(klasor), p, { klasor });
    const d = await dosyalar(depo, klasor);
    if (!d.ciktilar.length && !d.kaynaklar.length) return null;
    return Object.assign({ klasor }, adCoz(klasor), {
      kaynak: d.kaynaklar[0] ? { ad: d.kaynaklar[0].ad, sha: "", boyut: d.kaynaklar[0].boyut, tarih: "" } : null,
      ayar: null, ciktilar: d.ciktilar.map((c) => ({ ad: c.ad, boyut: c.boyut })), sayfa: 0, olusturma: "", guncelleme: "",
    });
  }

  /** Bütün projeler, son değişen önce. Her kayıtta surum: önceki sürüm sayısı. */
  async function listele(depo) {
    const klasorler = new Map();
    for (const r of await depo.list("")) {
      const parca = r.path.split("/");
      if (parca.length < 2) continue;
      if (!klasorler.has(parca[0])) klasorler.set(parca[0], new Set());
      if (parca[1] === "surumler" && parca.length >= 4) klasorler.get(parca[0]).add(parca[2]);
    }
    const hepsi = [];
    for (const [k, surumler] of klasorler) {
      const p = await oku(depo, k);
      if (p) hepsi.push(Object.assign(p, { surum: surumler.size }));
    }
    return hepsi.sort((a, b) => String(b.guncelleme || b.olusturma || "").localeCompare(String(a.guncelleme || a.olusturma || "")) || a.klasor.localeCompare(b.klasor));
  }

  /** PDF'in gideceği proje: verilen klasör, aynı kaynağı taşıyan proje ya da dosya adından. */
  async function bul(depo, sec) {
    if (sec.klasor) return sec.klasor;
    const hepsi = await listele(depo);
    if (sec.sha) {
      const ayni = hepsi.find((p) => p.kaynak && p.kaynak.sha === sec.sha);
      if (ayni) return ayni.klasor;
    }
    return klasorAdi(sec.ad, hepsi);
  }

  async function bytes(depo, yol) {
    const b = await depo.read(yol);
    if (!b) throw new Error(`dosya bulunamadı: ${yol}`);
    return b;
  }

  /** Dosyayı yeni yerine taşır (yaz + sil). */
  async function tasi(depo, yol, yeni) {
    const b = await depo.read(yol);
    if (b) await depo.write(yeni, b);
    await depo.remove(yol);
  }

  /** En eski sürümler silinir: son SURUM_SAYISI kalır. */
  async function surumBudar(depo, klasor) {
    const d = await dosyalar(depo, klasor);
    for (const s of d.surumler.slice(SURUM_SAYISI)) await depo.remove(`${klasor}/surumler/${s.damga}`);
  }

  // ---------------------------------------------------------------- yazma
  /** İç: kaynağı projeye koyar (sıra dışarıda). Dönüş: {klasor, proje, yeni, kaynakYeni} */
  async function kaynakYaz(depo, sec) {
    const sha = await sha256(sec.bayt);
    const klasor = await bul(depo, { klasor: sec.klasor, ad: sec.ad, sha });
    const simdi = new Date().toISOString();
    const eski = await depo.readJson(`${klasor}/${PROJE}`);
    const yeni = !eski;
    const p = eski ? Object.assign({}, eski) : Object.assign(adCoz(klasor), { kaynak: null, ayar: null, ciktilar: [], sayfa: 0, olusturma: simdi });
    let degisti = yeni;
    let kaynakYeni = false;
    if (sec.bayt.length <= AZAMI && !(p.kaynak && p.kaynak.sha === sha)) {
      // Yeni revizyon: eski kaynak sürümlere, ürettiği çıktılarla aynı klasöre (çıktısı yoksa kendi tarihiyle)
      if (p.kaynak && p.kaynak.ad) {
        const sd = damga([p.uretim, p.kaynak.tarih, p.guncelleme].filter(Boolean).sort().pop());
        await tasi(depo, `${klasor}/kaynak/${p.kaynak.ad}`, `${klasor}/surumler/${sd}/kaynak/${p.kaynak.ad}`);
      }
      const ad = String(sec.ad || "kaynak.pdf").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-");
      await depo.write(`${klasor}/kaynak/${ad}`, sec.bayt);
      p.kaynak = { ad, sha, boyut: sec.bayt.length, tarih: simdi };
      degisti = kaynakYeni = true;
    }
    if (sec.ayar) {
      const ayar = ayarYap(sec.ayar);
      if (JSON.stringify(ayar) !== JSON.stringify(p.ayar)) { p.ayar = ayar; degisti = true; }
    }
    if (degisti) {
      p.guncelleme = simdi;
      if (sec.kim) p.kim = sec.kim;
      await depo.writeJson(`${klasor}/${PROJE}`, p);
      if (kaynakYeni && !yeni) await surumBudar(depo, klasor);
    }
    return { klasor, proje: Object.assign({ klasor }, p), yeni, kaynakYeni, buyuk: sec.bayt.length > AZAMI };
  }

  /**
   * Kaynak PDF'i projesine koyar (proje yoksa kurulur) ve çeviri ayarını yazar; değişen yoksa hiçbir şey yazılmaz.
   * sec: {depo, klasor?, ad: dosya adı, bayt, ayar?, kim?}. Dönüş: {klasor, proje, yeni, kaynakYeni, buyuk}
   */
  function kaynakKoy(sec) {
    return sirayla(() => kaynakYaz(sec.depo, sec));
  }

  /**
   * Kaydedilen çıktıyı projesine yazar; öncekiler surumler/'e geçer. Kaynak PDF'i ve çeviri ayarını da saklar.
   * sec: {depo, klasor?, kaynakAdi, kaynakBayt, ad, tarih, tasarim, cikti: Motor.ciktilar sonucu, kim?}
   * Dönüş: proje kaydı (klasor ile) ve yazilan: [yol]
   */
  function ciktiKoy(sec) {
    return sirayla(async () => {
      const { depo, cikti } = sec;
      const k = await kaynakYaz(depo, {
        klasor: sec.klasor, ad: sec.kaynakAdi, bayt: sec.kaynakBayt, kim: sec.kim,
        ayar: { ad: sec.ad, tarih: sec.tarih, diller: cikti.diller, tasarim: sec.tasarim, ayri: cikti.ayri },
      });
      const klasor = k.klasor;
      const p = Object.assign({}, await depo.readJson(`${klasor}/${PROJE}`));
      const yeniler = [];
      for (const d of cikti.dosyalar) {
        yeniler.push(d.bayt.length > AZAMI ? { ad: d.ad, boyut: d.bayt.length, buyuk: true } : { ad: d.ad, boyut: d.bayt.length, sha: await sha256(d.bayt) });
      }
      const ayni = JSON.stringify(p.ciktilar || []) === JSON.stringify(yeniler);
      const yazilan = [];
      if (!ayni) {
        // Öncekiler sürümlere (aynı adla yenisi gelse de gelmese de: klasörde yalnız son kayıt durur)
        const d = await dosyalar(depo, klasor);
        const sd = damga(p.uretim || p.guncelleme);
        for (const c of d.ciktilar) await tasi(depo, c.yol, `${klasor}/surumler/${sd}/${c.ad}`);
        for (let i = 0; i < cikti.dosyalar.length; i += 1) {
          if (yeniler[i].buyuk) continue;
          const yol = `${klasor}/${cikti.dosyalar[i].ad}`;
          await depo.write(yol, cikti.dosyalar[i].bayt);
          yazilan.push(yol);
        }
        const simdi = new Date().toISOString();
        Object.assign(p, { ciktilar: yeniler, sayfa: cikti.sayfa, uretim: simdi, guncelleme: simdi });
        if (sec.kim) p.kim = sec.kim;
        await depo.writeJson(`${klasor}/${PROJE}`, p);
        if (d.ciktilar.length) await surumBudar(depo, klasor);
      }
      return Object.assign({ klasor, yazilan, ayni }, p);
    });
  }

  /** Projeyi bütün dosyalarıyla siler. */
  function sil(depo, klasor) {
    return sirayla(() => depo.remove(klasor));
  }

  /** Kaynak PDF'in baytları (projede yoksa hata). */
  const kaynakOku = (depo, p) => bytes(depo, `${p.klasor}/kaynak/${p.kaynak.ad}`);

  /** Eski kayıtlarda ayri alanı yok: birden çok çıktı dosyası her dil ayrı demektir. */
  const ayriMi = (p) => (p.ayar && p.ayar.ayri != null ? !!p.ayar.ayri : (p.ciktilar || []).length > 1);

  window.ProjeKayit = {
    AZAMI, SURUM_SAYISI, sha256, sade, seriBul, firmaKodu, kodla, adCoz, klasorAdi, damga, ayarYap,
    listele, oku, dosyalar, bul, kaynakKoy, ciktiKoy, sil, kaynakOku, dosyaOku: bytes, ayriMi,
  };
})();
