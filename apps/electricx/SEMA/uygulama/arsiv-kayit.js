// Arşiv kayıtları, arayüzsüz: Arşiv sekmesi (arayuz/arsiv.js) ve komut satırı aracı (araclar/cevir.mjs) aynı kodu kullanır.
// Veritabanında, SEMA/ altında:
//   dosyalar/<kimlik>.pdf    PDF baytları: kaynaklar ve çıktılar (dosya başına en çok 20 MB)
//   kaynaklar/<sha256>.json  kaynak PDF, aynı içerik bir kez: {id (dosya), ad (dosya adı), boyut, olusturma, guncelleme, ayar, kim}
//                            ayar: son çeviri ayarı {ad (kapak adı), tarih, diller, tasarim, ayri (her dil ayrı PDF)}
//   arsiv/<kimlik>.json      kaydedilen çıktı: {olusturma, kaynakAdi, kaynakSha, kaynakId, ad, tarih, diller, sayfa, ciktilar, tasarim, ayri, kim}
// db, assets: bulut.js'in yetenekleri (ELECTRICX'te yerel-yetenek.js, claude.ai'de oranınkiler).
(function () {
  "use strict";
  const AZAMI = 20 * 1024 * 1024;
  const PDF = { type: "application/pdf" };
  const shaBellek = new WeakMap();

  async function sha256(bayt) {
    if (shaBellek.has(bayt)) return shaBellek.get(bayt);
    const h = await crypto.subtle.digest("SHA-256", bayt);
    const s = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
    shaBellek.set(bayt, s);
    return s;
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

  // Aynı kaynak aynı anda iki kez yüklenmesin: kaynak başına işlemler sırayla
  const sira = new Map();
  function sirayla(anahtar, is) {
    const bu = (sira.get(anahtar) || Promise.resolve()).catch(() => {}).then(is);
    sira.set(anahtar, bu);
    const bitti = () => { if (sira.get(anahtar) === bu) sira.delete(anahtar); };
    bu.then(bitti, bitti);
    return bu;
  }

  /**
   * Kaynak PDF'i saklar (aynı içerik bir kez) ve çeviri ayarını yazar; ayar değişmediyse hiçbir şey yazılmaz.
   * sec: {db, assets, ad: dosya adı, bayt, ayar?, kim?}. Dönüş: {sha, id, yeni} (20 MB'den büyükse saklanmaz, id null)
   */
  async function kaynakSakla(sec) {
    const sha = await sha256(sec.bayt);
    if (sec.bayt.length > AZAMI) return { sha, id: null, yeni: false };
    return sirayla(sha, async () => {
      const belge = sec.db.doc(`kaynaklar/${sha}`);
      const s = await belge.get();
      const eski = s.exists ? s.data() : null;
      const k = Object.assign({}, eski);
      const simdi = new Date().toISOString();
      const yeni = !(eski && eski.id);
      let degisti = yeni;
      if (yeni) {
        const r = await sec.assets.upload(new Blob([sec.bayt], PDF), PDF);
        Object.assign(k, { id: r.id, ad: sec.ad, boyut: r.sizeBytes, olusturma: simdi });
      }
      if (sec.ayar) {
        const ayar = ayarYap(sec.ayar);
        if (JSON.stringify(ayar) !== JSON.stringify(k.ayar)) {
          k.ayar = ayar;
          k.guncelleme = simdi;
          degisti = true;
        }
      }
      if (degisti) {
        if (sec.kim) k.kim = sec.kim;
        await belge.set(k);
      }
      return { sha, id: k.id, yeni };
    });
  }

  /**
   * Kaydedilen çıktıyı arşive ekler; kaynak PDF'i ve çeviri ayarını da saklar.
   * sec: {db, assets, kaynakAdi, kaynakBayt, ad, tarih, tasarim, cikti: Motor.ciktilar sonucu, kim?}
   * Dönüş: arşiv kaydı (belgeId ile).
   */
  async function ekle(sec) {
    const { db, assets, cikti } = sec;
    const ciktilar = [];
    for (const d of cikti.dosyalar) {
      if (d.bayt.length > AZAMI) { ciktilar.push({ ad: d.ad, id: null, boyut: d.bayt.length, buyuk: true }); continue; }
      const r = await assets.upload(new Blob([d.bayt], PDF), PDF);
      ciktilar.push({ ad: d.ad, id: r.id, boyut: r.sizeBytes });
    }
    let kaynakSha = null, kaynakId = null;
    if (sec.kaynakBayt) {
      const k = await kaynakSakla({
        db, assets, ad: sec.kaynakAdi, bayt: sec.kaynakBayt, kim: sec.kim,
        ayar: { ad: sec.ad, tarih: sec.tarih, diller: cikti.diller, tasarim: sec.tasarim, ayri: cikti.ayri },
      });
      if (k.id) { kaynakSha = k.sha; kaynakId = k.id; }
    }
    const kayit = {
      olusturma: new Date().toISOString(), kaynakAdi: sec.kaynakAdi, kaynakSha, kaynakId, ad: sec.ad || "", tarih: sec.tarih,
      diller: cikti.diller, sayfa: cikti.sayfa, ciktilar, tasarim: sec.tasarim, ayri: !!cikti.ayri,
    };
    if (sec.kim) kayit.kim = sec.kim;
    const b = await db.collection("arsiv").add(kayit);
    return Object.assign({ belgeId: b.id }, kayit);
  }

  /** Eski kayıtlarda ayri alanı yok: birden çok çıktı dosyası her dil ayrı demektir. */
  const ayriMi = (k) => (k.ayri != null ? !!k.ayri : (k.ciktilar || []).length > 1);

  window.ArsivKayit = { AZAMI, sha256, kaynakSakla, ekle, ayriMi };
})();
