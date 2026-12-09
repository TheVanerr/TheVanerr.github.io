// Projeler: her makinenin şeması kendi klasöründe (biçimi proje-kayit.js). Bırakılan PDF projesine kaynak olarak, son çeviri
// ayarıyla saklanır; Kaydet çıktıları projeye yazar, öncekiler sürümlere geçer. Aç kaynağı kayıtlı ayarlarıyla yeniden
// yüklemeden açar; Yeniden çevir güncel kütüphaneyle üretip kaydeder. Adres #p/<klasör> projeyi açar (DOCX makine sayfası).
(function () {
  "use strict";
  const { $, el, hal, olay } = U;
  const kok = $("projeler");
  const a = { liste: [], hazir: false, ara: "" };

  const ozet = el("div", { class: "ozetler" });
  const ara = el("input", { type: "search", placeholder: "Seri, firma, model veya dosya adı ara", autocomplete: "off", "aria-label": "Projelerde ara" });
  ara.addEventListener("input", () => { a.ara = ara.value; yaz(); });
  const liste = el("div", { class: "liste" });
  const bilgi = el("p", { class: "not" });
  kok.append(
    el("div", { class: "panel-ust" }, el("h2", { metin: "Projeler" }), ozet),
    el("div", { class: "filtre" }, ara),
    liste, bilgi);

  const depo = () => hal.projeler;
  const etkin = () => !!hal.projeler;
  const acik = () => etkin() && $("projeyeKaydet").checked;
  const kim = () => (hal.kullanici && hal.kullanici.id) || null;
  const hata = (e) => (e && (e.message || e.code)) || String(e);

  /** Şu anki çeviri ayarı (üst şerit, tasarım, kaydetme biçimi) */
  function suankiAyar(ad) {
    const diller = U.seciliDiller();
    return { ad: ad != null ? ad : $("ad").value, tarih: $("tarih").value, diller, tasarim: Tasarim.secimOku(), ayri: $("bicimAyri").checked && diller.length > 1 };
  }

  /**
   * Bırakılan PDF'i projesine koyar (Projeye kaydet açıksa; proje yoksa kurulur, aynı kaynak yeniden yazılmaz).
   * sec: {klasor?, ad?: kapak adı}. Dönüş: {klasor, ...} ya da null. Hata çeviriyi durdurmaz.
   */
  async function kaynakKoy(dosya, bayt, sec) {
    sec = sec || {};
    if (!dosya || !bayt || !acik()) return null;
    try {
      const r = await ProjeKayit.kaynakKoy({ depo: depo(), klasor: sec.klasor, ad: dosya.name, bayt, ayar: suankiAyar(sec.ad), kim: kim() });
      if (r.buyuk) U.durum(`${dosya.name} 20 MB'den büyük: projeye kaynak olarak saklanmadı.`, "uyari");
      return r;
    } catch (e) {
      console.warn("Kaynak projeye saklanamadı", e);
      return null;
    }
  }

  /** Önizlemede açık PDF'in projesi: bırakınca belirlenir, ayarı her üretimden sonra güncellenir */
  async function acikBelge(dosya, bayt, klasor) {
    hal.proje = klasor || null;
    projeYaz();
    const r = await kaynakKoy(dosya, bayt, { klasor });
    if (r && hal.dosya === dosya) { hal.proje = r.klasor; projeYaz(); }
  }
  let ayarZaman = null;
  olay.on("uretildi", () => {
    clearTimeout(ayarZaman);
    ayarZaman = setTimeout(() => {
      if (hal.proje && hal.dosya && acik()) kaynakKoy(hal.dosya, hal.kaynakBayt, { klasor: hal.proje });
    }, 1500);
  });

  /** Çıktıyı projesine yazar. sec: {kaynakDosya, kaynakBayt, ad, cikti, klasor?}. Dönüş: proje kaydı ya da null (kapalı) */
  async function ciktiKoy(sec) {
    if (!acik()) return null;
    clearTimeout(ayarZaman);
    return ProjeKayit.ciktiKoy({
      depo: depo(), klasor: sec.klasor, kaynakAdi: sec.kaynakDosya.name, kaynakBayt: sec.kaynakBayt,
      ad: sec.ad, tarih: $("tarih").value, tasarim: Tasarim.secimOku(), cikti: sec.cikti, kim: kim(),
    });
  }

  /** Üst şeritte açık projenin adı */
  function projeYaz() {
    const d = $("dosyaAdi");
    if (!hal.dosya) return;
    d.title = hal.proje ? `${hal.dosya.name}\nProje: ${hal.proje}` : hal.dosya.name;
    d.dataset.proje = hal.proje || "";
  }

  // ---------------------------------------------------------------- proje işlemleri
  const bul = (klasor) => a.liste.find((p) => p.klasor === klasor) || null;

  /** Kaynağı kayıtlı ayarlarıyla önizlemede açar. Dönüş: açıldı mı */
  async function ac(p) {
    if (!p.kaynak) { U.durum(`${p.klasor}: projede kaynak PDF yok (yalnız teslim edilen çıktılar).`, "uyari"); return false; }
    U.durum("Kaynak PDF açılıyor", "", { donen: true });
    try {
      const bayt = await ProjeKayit.kaynakOku(depo(), p);
      const f = new File([bayt], p.kaynak.ad, { type: "application/pdf" });
      const ay = p.ayar || {};
      if (ay.tasarim && Object.keys(ay.tasarim).length) { Tasarim.secimYaz(ay.tasarim); Ayarlar.tasarimYaz(Tasarim.secimOku()); }
      if (ay.ayri != null) $(ay.ayri ? "bicimAyri" : "bicimTek").checked = true;
      U.sekmeAc("onizleme");
      await U.belgeAc(f, { bayt, ad: ay.ad, tarih: ay.tarih, diller: ay.diller, proje: p.klasor });
      return hal.dosya === f;
    } catch (e) {
      U.durum("Kaynak açılamadı: " + hata(e), "hata");
      return false;
    }
  }

  /** Tek adımda: kaynağı kayıtlı ayarlarla açar, güncel kütüphaneyle üretir ve kaydeder (eksik terim varsa Kaydet gibi sorar). */
  async function yenidenCevir(p) {
    if (!(await ac(p))) return;
    if (!hal.uretilen) { U.durum("Yeniden çevirmek için dil seçin, sonra Kaydet.", "uyari"); return; }
    clearTimeout(ayarZaman); // ayarı Kaydet yazar
    await U.kaydet({ ayri: ProjeKayit.ayriMi(p) });
  }

  /** Dosyaları indirir: tek dosya olduğu gibi, birden çoğu zip. */
  async function dosyalariIndir(dosyalar, zipAdi) {
    if (!dosyalar.length) { U.durum("İndirilecek dosya yok.", "uyari"); return; }
    U.durum("İndiriliyor", "", { donen: true });
    try {
      const o = [];
      for (const d of dosyalar) o.push({ ad: d.ad, bayt: await ProjeKayit.dosyaOku(depo(), d.yol) });
      if (o.length === 1) await Bulut.kaydet(o[0].ad, o[0].bayt);
      else await Bulut.kaydet(zipAdi, Zip.olustur(o));
      U.durum("İndirildi.", "tamam");
    } catch (e) {
      if (e && e.code === "declined") U.durum("İndirme iptal edildi.");
      else U.durum("İndirilemedi: " + hata(e), "hata");
    }
  }

  async function indir(p) {
    const d = await ProjeKayit.dosyalar(depo(), p.klasor);
    if (!d.ciktilar.length) { U.durum(`${p.klasor}: kaydedilmiş çıktı yok. Aç ile açıp Kaydet'e basın.`, "uyari"); return; }
    await dosyalariIndir(d.ciktilar, `${p.klasor}.zip`);
  }

  /** Projenin bütün dosyaları: son çıktılar, kaynak, sürümler; her biri ayrı indirilir. */
  async function dosyalarPenceresi(p) {
    const d = await ProjeKayit.dosyalar(depo(), p.klasor);
    const satir = (x, not) => el("div", { class: "liste-satir" },
      el("div", { class: "ad" }, x.ad, not ? el("small", { metin: not }) : null),
      el("div", { style: { fontSize: "13px", color: "var(--soluk)" }, metin: U.boyutYaz(x.boyut) }),
      el("div", {}),
      el("div", { class: "islem" }, el("button", { class: "dugme kucuk", type: "button", metin: "İndir", onclick: () => dosyalariIndir([x]) })));
    const bolum = (baslik, dosyalar, not) => (dosyalar.length
      ? [el("h4", { metin: baslik, style: { margin: "14px 0 6px" } }), el("div", { class: "liste" }, dosyalar.map((x) => satir(x, not && not(x))))]
      : []);
    const ic = el("div", {},
      bolum("Son çıktılar", d.ciktilar),
      bolum("Kaynak PDF", d.kaynaklar),
      d.surumler.flatMap((s) => bolum(`Önceki: ${s.damga}`, s.dosyalar, (x) => (x.kaynak ? "kaynak" : ""))));
    if (!d.ciktilar.length && !d.kaynaklar.length && !d.surumler.length) ic.append(el("p", { metin: "Projede dosya yok." }));
    U.pencere({ baslik: p.klasor, alt: "Proje dosyaları", icerik: ic, genis: 720 });
  }

  async function sil(p) {
    const c = await U.soru({
      baslik: "Projeyi sil", metin: `${p.klasor} bütün dosyalarıyla (kaynak, çıktılar, sürümler) kalıcı olarak silinsin mi? Bu geri alınamaz.`,
      dugmeler: [{ yazi: "Vazgeç", deger: false }, { yazi: "Sil", deger: true, ana: true }],
    });
    if (!c) return;
    try {
      await ProjeKayit.sil(depo(), p.klasor);
      if (hal.proje === p.klasor) hal.proje = null;
      U.durum("Proje silindi.", "tamam");
    } catch (e) {
      U.durum("Silinemedi: " + hata(e), "hata");
    }
  }

  // ---------------------------------------------------------------- liste
  const aranan = (p) => [p.klasor, p.seri, p.firma, p.model, p.kaynak && p.kaynak.ad, p.ayar && p.ayar.ad, ...(p.ciktilar || []).map((c) => c.ad)].filter(Boolean).join(" ");
  const sonTarih = (p) => p.uretim || p.guncelleme || p.olusturma || "";

  let yazNo = 0;
  async function yaz() {
    sonlariYaz();
    if (hal.sekme !== "projeler") return;
    const no = ++yazNo;
    ozet.textContent = "";
    liste.textContent = "";
    if (!etkin()) {
      liste.hidden = true;
      bilgi.textContent = "Projeler ELECTRICX veritabanında saklanır; bu sürümde kullanılamaz.";
      return;
    }
    liste.hidden = false;
    bilgi.textContent = "Her makinenin şeması kendi klasöründe (SEMA/projeler/<seri>-<FİRMA>-<MODEL>/): kaynak PDF, son çeviri ayarı (kapak adı, tarih, diller, tasarım), Kaydet ile üretilen çıktılar ve önceki sürümleri. Aç kaynağı kayıtlı ayarlarla önizlemede açar; Yeniden çevir güncel kütüphaneyle üretip kaydeder.";
    const q = Hafiza.anahtar(a.ara || "");
    const gorunen = a.liste.filter((p) => !q || Hafiza.anahtar(aranan(p)).includes(q));
    ozet.append(el("span", {}, el("b", { metin: a.liste.length }), " proje"));
    if (!a.hazir) { liste.appendChild(el("div", { class: "bos-satir", metin: "Projeler yükleniyor…" })); return; }
    if (!gorunen.length) { liste.appendChild(el("div", { class: "bos-satir", metin: a.liste.length ? "Eşleşen proje yok." : "Henüz proje yok. Bıraktığınız her şema PDF'i kendi projesine saklanır." })); return; }
    const adlar = await Bulut.adlar([...new Set(gorunen.map((p) => p.kim).filter(Boolean))]);
    if (no !== yazNo) return; // bu arada daha yeni bir çizim başladı
    for (const p of gorunen) {
      const ay = p.ayar || {};
      const ciktiBoyut = (p.ciktilar || []).reduce((s, c) => s + (c.boyut || 0), 0);
      const dilYok = !(ay.diller && ay.diller.length);
      liste.appendChild(el("div", { class: "liste-satir" + (p.klasor === hal.proje ? " secili" : "") },
        el("div", { class: "ad" }, p.klasor,
          el("small", { metin: p.kaynak ? `Kaynak: ${p.kaynak.ad}` : "Kaynak PDF yok: yalnız teslim edilen çıktılar" })),
        el("div", { style: { fontSize: "13px" } }, sonTarih(p) ? U.tarihYaz(sonTarih(p)) : "",
          el("small", { metin: [p.kim ? adlar[p.kim] || "" : "", (ay.diller || []).join(", "), ay.ayri ? "her dil ayrı" : ""].filter(Boolean).join(" · ") })),
        el("div", { style: { fontSize: "13px", color: "var(--soluk)" },
          metin: (p.ciktilar || []).length ? `${p.ciktilar.length} çıktı${p.sayfa ? ` · ${p.sayfa} sayfa` : ""} · ${U.boyutYaz(ciktiBoyut)}` : "Çıktı kaydedilmedi" }),
        el("div", { class: "islem" },
          el("button", { class: "dugme kucuk", type: "button", disabled: !p.kaynak, metin: "Aç", onclick: () => ac(p), title: "Kaynağı kayıtlı ayarlarıyla önizlemede açar" }),
          el("button", { class: "dugme kucuk", type: "button", disabled: !p.kaynak || dilYok, metin: "Yeniden çevir", onclick: () => yenidenCevir(p),
            title: dilYok ? "Dil seçilmemiş: Aç ile açıp dil seçin" : "Kayıtlı ayarlarla güncel kütüphaneyle yeniden çevirir ve kaydeder" }),
          el("button", { class: "dugme kucuk", type: "button", disabled: !(p.ciktilar || []).length, metin: "İndir", onclick: () => indir(p) }),
          el("button", { class: "dugme kucuk", type: "button", metin: "Dosyalar", onclick: () => dosyalarPenceresi(p) }),
          el("button", { class: "dugme kucuk sade tehlike", type: "button", metin: "Sil", onclick: () => sil(p) }))));
    }
  }

  /** Önizlemenin boş ekranında son projeler: tıklanınca açılır */
  function sonlariYaz() {
    const k = $("sonProjeler");
    if (!k) return;
    k.textContent = "";
    const sonlar = a.liste.filter((p) => p.kaynak).slice(0, 6);
    k.hidden = !sonlar.length;
    if (!sonlar.length) return;
    k.append(el("h3", { metin: "Son projeler" }),
      el("div", { class: "son-liste" }, sonlar.map((p) => el("button", { class: "dugme", type: "button", title: p.kaynak.ad, onclick: () => ac(p) }, p.klasor))),
      el("button", { class: "dugme kucuk sade", type: "button", metin: `Bütün projeler (${a.liste.length})`, onclick: () => U.sekmeAc("projeler") }));
  }

  // Değişince liste yeniden okunur (bu cihazda ya da eşitlemeyle); arka arkaya gelen yazmalar bir kez
  let okuZaman = null, okuNo = 0;
  function yenile() {
    clearTimeout(okuZaman);
    okuZaman = setTimeout(async () => {
      const no = ++okuNo;
      try {
        const l = await ProjeKayit.listele(depo());
        if (no !== okuNo) return;
        a.liste = l;
      } catch (e) { console.warn("Projeler okunamadı", e); }
      a.hazir = true;
      yaz();
      adresAc();
    }, 150);
  }

  // ---------------------------------------------------------------- adres: #p/<klasör>
  let bekleyenAdres = null;
  function adresOku() {
    const m = location.hash.match(/^#p\/(.+)$/);
    if (!m) return;
    try { bekleyenAdres = decodeURIComponent(m[1]); } catch (e) { bekleyenAdres = m[1]; }
    adresAc();
  }
  function adresAc() {
    if (!bekleyenAdres || !a.hazir) return;
    const k = bekleyenAdres;
    bekleyenAdres = null;
    history.replaceState(null, "", location.pathname + location.search);
    const p = bul(k);
    if (!p) { U.sekmeAc("projeler"); a.ara = ara.value = k; yaz(); U.durum(`Proje bulunamadı: ${k}`, "uyari"); return; }
    if (p.kaynak) ac(p);
    else { U.sekmeAc("projeler"); a.ara = ara.value = p.klasor; yaz(); }
  }
  window.addEventListener("hashchange", adresOku);

  function secimiYansit() {
    const e = etkin();
    $("projeyeKaydet").disabled = !e;
    $("projeSecim").style.opacity = e ? "" : ".55";
    $("projeNot").textContent = e ? "Bırakılan PDF ayarlarıyla, kaydedilen çıktılar sürümleriyle projesinde saklanır" : "Projeler bu sürümde kullanılamaz";
  }

  let izleniyor = false;
  olay.on("sekme", (s) => { if (s === "projeler") yaz(); });
  olay.on("bulut", () => {
    secimiYansit();
    if (etkin() && !izleniyor) { izleniyor = true; depo().izle(yenile); }
    if (!etkin()) { a.hazir = true; yaz(); }
  });
  secimiYansit();
  adresOku();
  U.projeler = { etkin, acik, acikBelge, kaynakKoy, ciktiKoy, yaz };
})();
