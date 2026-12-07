// Arşiv: bırakılan her PDF kaynağı ve çeviri ayarıyla, kaydedilen her çıktı kaynağıyla veritabanında saklanır
// (kayıt biçimi: arsiv-kayit.js). Kaynak PDF aynıysa bir kez saklanır (SHA-256). Dosyalar başka cihaza ilk açılışta iner.
// Yeniden çevir: kaynak kayıtlı ayarlarıyla açılır, güncel kütüphaneyle üretilir ve Kaydet'teki gibi kaydedilir.
(function () {
  "use strict";
  const { $, el, hal, olay } = U;
  const kok = $("arsiv");
  const a = { kayitlar: [], kaynaklar: [], hazir: false, kullanim: null, ara: "" };

  const ozet = el("div", { class: "ozetler" });
  const olcer = el("div", { class: "olcer", title: "Dosya deposu kullanımı" }, el("i", { style: { width: "0%" } }));
  const ara = el("input", { type: "search", placeholder: "Dosya veya kapak adı ara", autocomplete: "off", "aria-label": "Arşivde ara" });
  ara.addEventListener("input", () => { a.ara = ara.value; yaz(); });
  const liste = el("div", { class: "liste" });
  const bilgi = el("p", { class: "not" });
  kok.append(
    el("div", { class: "panel-ust" }, el("h2", { metin: "Arşiv" }), ozet, el("span", { class: "bosluk" }), olcer),
    el("div", { class: "filtre" }, ara),
    liste, bilgi);

  const etkin = () => !!(hal.db && hal.assets);
  const kim = () => (hal.kullanici && hal.kullanici.id) || null;

  /**
   * Çıktıyı arşive ekler. sec: {kaynakDosya: File, kaynakBayt, ad, cikti: U.ciktiUret sonucu}
   */
  async function ekle(sec) {
    if (!etkin()) return null;
    const kayit = await ArsivKayit.ekle({
      db: hal.db, assets: hal.assets, kaynakAdi: sec.kaynakDosya.name, kaynakBayt: sec.kaynakBayt,
      ad: sec.ad, tarih: $("tarih").value, tasarim: Tasarim.secimOku(), cikti: sec.cikti, kim: kim(),
    });
    kullanimYenile();
    return kayit;
  }

  /**
   * Bırakılan PDF'i ve şu anki çeviri ayarını saklar (Arşive ekle açıksa; aynı kaynak bir kez, ayar değişmediyse yazılmaz).
   * ad: kapak adı (verilmezse üst şeritteki). Hata çeviriyi durdurmaz.
   */
  function kaynakSakla(dosya, bayt, ad) {
    if (!dosya || !bayt || !etkin() || !$("arsiveEkle").checked) return Promise.resolve(null);
    const diller = U.seciliDiller();
    const ayar = { ad: ad != null ? ad : $("ad").value, tarih: $("tarih").value, diller, tasarim: Tasarim.secimOku(), ayri: $("bicimAyri").checked && diller.length > 1 };
    return ArsivKayit.kaynakSakla({ db: hal.db, assets: hal.assets, ad: dosya.name, bayt, ayar, kim: kim() })
      .then((r) => { if (r && r.yeni) kullanimYenile(); return r; })
      .catch((e) => { console.warn("Kaynak arşive saklanamadı", e); return null; });
  }
  // Önizlemede her üretimden sonra açık PDF'in ayarı güncellenir
  let saklaZaman = null;
  olay.on("uretildi", () => {
    clearTimeout(saklaZaman);
    saklaZaman = setTimeout(() => kaynakSakla(hal.dosya, hal.kaynakBayt), 1500);
  });

  async function indir(k) {
    const var_ = k.ciktilar.filter((c) => c.id);
    if (!var_.length) { U.durum("Bu kaydın çıktısı arşivde yok (20 MB'den büyüktü).", "uyari"); return; }
    U.durum("İndiriliyor", "", { donen: true });
    try {
      const dosyalar = [];
      for (const c of var_) {
        dosyalar.push({ ad: c.ad, bayt: await Bulut.dosyaAl(c.id) });
      }
      if (dosyalar.length === 1) await Bulut.kaydet(dosyalar[0].ad, dosyalar[0].bayt);
      else await Bulut.kaydet(dosyalar[0].ad.replace(/ \([A-Z]{2}\)\.pdf$/i, ".zip").replace(/\.pdf$/i, ".zip"), Zip.olustur(dosyalar));
      U.durum("İndirildi.", "tamam");
    } catch (e) {
      if (e && e.code === "declined") U.durum("İndirme iptal edildi.");
      else U.durum("İndirilemedi: " + ((e && e.message) || e), "hata");
    }
  }

  /** Kaynağı kayıtlı ayarlarıyla önizlemede açar. Dönüş: açıldı mı */
  async function kaynagiAc(k) {
    if (!k.kaynakId) { U.durum("Bu kaydın kaynak PDF'i arşivde yok.", "uyari"); return false; }
    U.durum("Kaynak PDF açılıyor", "", { donen: true });
    try {
      const bayt = await Bulut.dosyaAl(k.kaynakId);
      const f = new File([bayt], k.kaynakAdi, { type: "application/pdf" });
      if (k.tasarim) { Tasarim.secimYaz(k.tasarim); Ayarlar.tasarimYaz(Tasarim.secimOku()); }
      await U.belgeAc(f, { bayt, ad: k.ad, tarih: k.tarih, diller: k.diller });
      U.sekmeAc("onizleme");
      return hal.dosya === f;
    } catch (e) {
      U.durum("Kaynak açılamadı: " + ((e && e.message) || e), "hata");
      return false;
    }
  }

  /** Tek adımda: kaynağı kayıtlı ayarlarla açar, güncel kütüphaneyle üretir ve kaydeder (eksik terim varsa Kaydet gibi sorar). */
  async function yenidenCevir(k) {
    if (!(await kaynagiAc(k))) return;
    if (!hal.uretilen) { U.durum("Yeniden çevirmek için dil seçin, sonra Kaydet.", "uyari"); return; }
    clearTimeout(saklaZaman); // ayarı Kaydet yazar
    await U.kaydet({ ayri: ArsivKayit.ayriMi(k) });
  }

  async function sil(k) {
    const kaynak = k.tur === "kaynak";
    const ne = kaynak ? k.kaynakAdi : k.ciktilar.map((x) => x.ad).join(", ");
    const c = await U.soru({ baslik: kaynak ? "Kaynağı sil" : "Arşiv kaydını sil", metin: `${ne} arşivden kalıcı olarak silinsin mi? Bu geri alınamaz.`, dugmeler: [{ yazi: "Vazgeç", deger: false }, { yazi: "Sil", deger: true, ana: true }] });
    if (!c) return;
    try {
      if (!kaynak) {
        for (const x of k.ciktilar) if (x.id) await hal.assets.delete(x.id);
        await hal.db.doc(`arsiv/${k.belgeId}`).delete();
      }
      // Kaynağı başka kayıt kullanmıyorsa o da silinir
      if (k.kaynakSha && !a.kayitlar.some((y) => y.belgeId !== k.belgeId && y.kaynakSha === k.kaynakSha)) {
        if (k.kaynakId) await hal.assets.delete(k.kaynakId);
        await hal.db.doc(`kaynaklar/${k.kaynakSha}`).delete();
      }
      U.durum(kaynak ? "Kaynak silindi." : "Arşiv kaydı silindi.", "tamam");
      kullanimYenile();
    } catch (e) {
      U.durum("Silinemedi: " + ((e && e.message) || e.code || e), "hata");
    }
  }

  async function kullanimYenile() {
    if (!hal.assets) return;
    try {
      const r = await hal.assets.list();
      a.kullanim = r.usage;
      yaz();
    } catch (e) { /* ölçer boş kalır */ }
  }

  /** Çıktısı kaydedilmemiş kaynak, arşiv kaydıyla aynı biçimde (ayarları son çeviriden). */
  const kaynakSatiri = (k) => Object.assign({}, k.ayar, {
    tur: "kaynak", belgeId: k.sha, kaynakAdi: k.ad, kaynakSha: k.sha, kaynakId: k.id, boyut: k.boyut || 0,
    ciktilar: [], olusturma: k.guncelleme || k.olusturma || "", kim: k.kim,
  });

  let yazNo = 0;
  async function yaz() {
    if (hal.sekme !== "arsiv") return;
    const no = ++yazNo;
    ozet.textContent = "";
    liste.textContent = "";
    if (!etkin()) {
      olcer.hidden = true;
      liste.hidden = true;
      bilgi.textContent = "Arşiv için veritabanı bağlantısı gerekir: ana ekrandan bağlanın.";
      return;
    }
    liste.hidden = false;
    bilgi.textContent = "Bırakılan her PDF çeviri ayarlarıyla (kapak adı, tarih, diller, tasarım), Kaydet ile üretilen her çıktı kaynağıyla burada saklanır (dosya başına en çok 20 MB). Yeniden çevir, kaynağı kayıtlı ayarlarla güncel kütüphaneyle üretip kaydeder; Kaynağı aç önizlemede açar.";
    const u = a.kullanim;
    olcer.hidden = !u;
    if (u && u.maxBytes) {
      olcer.firstChild.style.width = Math.min(100, (u.bytes / u.maxBytes) * 100) + "%";
      olcer.title = `Dosya deposu: ${U.boyutYaz(u.bytes)} / ${U.boyutYaz(u.maxBytes)}, ${u.files} dosya`;
    }
    const kullanilan = new Set(a.kayitlar.map((k) => k.kaynakSha).filter(Boolean));
    const kaynaklar = a.kaynaklar.filter((k) => k.id && !kullanilan.has(k.sha)).map(kaynakSatiri);
    const hepsi = a.kayitlar.concat(kaynaklar).sort((x, y) => String(y.olusturma || "").localeCompare(String(x.olusturma || "")));
    const q = Hafiza.anahtar(a.ara || "");
    const gorunen = hepsi.filter((k) => !q || Hafiza.anahtar([k.kaynakAdi, k.ad, ...k.ciktilar.map((c) => c.ad)].join(" ")).includes(q));
    ozet.append(el("span", {}, el("b", { metin: a.kayitlar.length }), " kayıt"));
    if (kaynaklar.length) ozet.append(el("span", {}, el("b", { metin: kaynaklar.length }), " kaydedilmemiş kaynak"));
    if (u) ozet.append(el("span", { metin: `${U.boyutYaz(u.bytes)} kullanılıyor` }));
    if (!a.hazir) { liste.appendChild(el("div", { class: "bos-satir", metin: "Arşiv yükleniyor…" })); return; }
    if (!gorunen.length) { liste.appendChild(el("div", { class: "bos-satir", metin: hepsi.length ? "Eşleşen kayıt yok." : "Arşiv boş. Bıraktığınız PDF'ler ve Kaydet ile ürettiğiniz çıktılar burada birikir." })); return; }
    const adlar = await Bulut.adlar([...new Set(gorunen.map((k) => k.kim).filter(Boolean))]);
    if (no !== yazNo) return; // bu arada daha yeni bir çizim başladı
    for (const k of gorunen.slice(0, 300)) {
      const kaynak = k.tur === "kaynak";
      const boyut = kaynak ? k.boyut : k.ciktilar.reduce((s, c) => s + (c.boyut || 0), 0);
      const dilYok = !(k.diller && k.diller.length);
      liste.appendChild(el("div", { class: "liste-satir" },
        el("div", { class: "ad" },
          kaynak ? k.kaynakAdi : k.ciktilar.length === 1 ? k.ciktilar[0].ad : `${k.ciktilar.length} dosya: ${k.ciktilar.map((c) => c.ad).join(", ")}`,
          el("small", { metin: kaynak ? `Kaynak PDF, çıktısı kaydedilmedi${k.ad ? ` · Kapak adı: ${k.ad}` : ""}` : `Kaynak: ${k.kaynakAdi}` })),
        el("div", { style: { fontSize: "13px" } }, U.tarihYaz(k.olusturma), el("small", { metin: [k.kim ? adlar[k.kim] || "" : "", (k.diller || []).join(", ")].filter(Boolean).join(" · ") })),
        el("div", { style: { fontSize: "13px", color: "var(--soluk)" }, metin: kaynak ? U.boyutYaz(boyut) : `${k.sayfa || "?"} sayfa · ${U.boyutYaz(boyut)}` }),
        el("div", { class: "islem" },
          kaynak ? null : el("button", { class: "dugme kucuk", type: "button", metin: "İndir", onclick: () => indir(k) }),
          el("button", { class: "dugme kucuk", type: "button", disabled: !k.kaynakId || dilYok, metin: "Yeniden çevir", onclick: () => yenidenCevir(k),
            title: dilYok ? "Dil seçilmemiş: Kaynağı aç ile açıp dil seçin" : "Kayıtlı ayarlarla güncel kütüphaneyle yeniden çevirir ve kaydeder" }),
          el("button", { class: "dugme kucuk", type: "button", disabled: !k.kaynakId, metin: "Kaynağı aç", onclick: () => kaynagiAc(k) }),
          el("button", { class: "dugme kucuk sade tehlike", type: "button", metin: "Sil", onclick: () => sil(k) }))));
    }
  }

  /** Veritabanı hazır olunca arşiv ve kaynaklar dinlenir. */
  function baglan() {
    if (!hal.db) return;
    hal.db.collection("arsiv").orderBy("olusturma", "desc").limit(300).onSnapshot((s) => {
      a.kayitlar = s.docs.map((d) => Object.assign({ belgeId: d.id }, d.data()));
      if (!s.metadata.fromCache) a.hazir = true;
      yaz();
    }, () => { a.hazir = true; yaz(); });
    hal.db.collection("kaynaklar").onSnapshot((s) => {
      a.kaynaklar = s.docs.map((d) => Object.assign({ sha: d.id }, d.data()));
      yaz();
    }, () => {});
  }

  function secimiYansit() {
    const e = etkin();
    $("arsiveEkle").disabled = !e;
    $("arsivSecim").style.opacity = e ? "" : ".55";
    $("arsivNot").textContent = e ? "Bırakılan PDF ayarlarıyla, kaydedilen çıktı kaynağıyla saklanır; Arşiv sekmesinden yeniden çevrilir" : "Arşiv için veritabanı bağlantısı gerekir";
  }

  olay.on("sekme", (s) => { if (s === "arsiv") { yaz(); kullanimYenile(); } });
  olay.on("bulut", () => { secimiYansit(); baglan(); });
  secimiYansit();
  U.arsiv = { etkin, ekle, kaynakSakla, yaz };
})();
