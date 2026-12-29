/* Standart paketin makineye tanımlanması: kurallar (ekranı ve depoya yazması kabuk/paket.js; paketin nasıl tanındığı
   kabuk/makine-cekirdek.js > PAKET). DOM'suz: node araclar/paket-test.js.
   - Eşleşme: makinenin modeli hangi pakete uyar (aile + bölme + boyut; seçenek kelimeleri pakettekilerden fazla olamaz).
   - Çeviri: paketin dosyalarındaki klasör adı, seri numarası yerinde duran model kodu ("KBN-1B-P-OTO-1350"), müşteri, model,
     tarih ve yıl makineninkilerle değişir; başka hiçbir şey değişmez. Çevrilmiş dosyada paketten iz kalırsa (yolKalintisi,
     kalinti) tanımlama yapılmaz.
   - Test sonuçları: LVD ölçümleri ve fonksiyon kontrolleri KaliteX kalite formundan; LVD raporuna ve risk analizinin ölçüm ile
     validasyon dosyalarına yazılır. Yalnız boş hücre dolar, kanıtı olmayan satır boş kalır.
   - CE uygunluk beyanı ve garanti belgesi sevk tarihinden (WarrantyX'in kendi kurallarıyla: apps/warrantyx/codes/kayit.js). */
(function (root, fabrika) {
  if (typeof module === 'object' && module.exports) {
    module.exports = fabrika(require('./makine-cekirdek.js'), require('./denetim-cekirdek.js'), require('../apps/warrantyx/codes/kayit.js'));
  } else root.DocxPaketCekirdek = fabrika(root.DocxMakineCekirdek, root.DocxDenetimCekirdek, root.WxKayit);
}(typeof self !== 'undefined' ? self : this, (C, D, W) => {
  'use strict';

  const bosluk = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const yerine = (metin, eski, yeni) => (eski ? metin.split(eski).join(yeni) : metin);

  /* ─── Belgelerin yeri ──────────────────────────────────── */

  /* Belge türü → uygulama ve proje klasörlerinin durduğu yer. Paketin vermediği tür burada yoktur (pano). Belge yalnız pakette
     varsa verilir: elektrik şeması yalnız şeması hep aynı olan makinenin paketindedir */
  const KLASORLER = {
    layout: { uygulama: 'layoutx', kok: 'projects/' },
    pid: { uygulama: 'ppx', kok: 'P&ID/projects/' },
    pnomatik: { uygulama: 'ppx', kok: 'PNOMATIK/projects/' },
    sema: { uygulama: 'electricx', kok: 'SEMA/projeler/' },
    bom: { uygulama: 'bomx', kok: 'BOM/projeler/' },
    risk: { uygulama: 'rax', kok: 'projects/' },
    lvd: { uygulama: 'rax', kok: 'lvd/' },
    kilavuz: { uygulama: 'documentx', kok: 'projects/' }
  };
  /** Sevk tarihinden oluşan belgeler: pakette dosyası yoktur */
  const TARIHTEN = ['garanti', 'ce'];

  /** Paketin vereceği belge türleri, belge sırasıyla */
  const paketTurleri = (p) => C.TURLER.map((t) => t.id).filter((id) => TARIHTEN.includes(id) || (KLASORLER[id] && p.belgeler.some((b) => b.tur === id)));
  /** Makinede olmayan türler: yalnız bunlar eklenir, var olan belgeye dokunulmaz */
  const eksikler = (m, p) => paketTurleri(p).filter((t) => !m.turler.includes(t));

  /* ─── Eşleşme: makinenin modeli ↔ paket ────────────────── */

  /** Bitişik yazımlar ayrılır: "LYM950" → "LYM 950", "KBN1B1350" → "KBN 1B 1350" */
  const modelAyir = (s) => D.katla(s).replace(/[^A-Z0-9]+/g, ' ').replace(/([A-Z]{2,})(?=\d)/g, '$1 ').replace(/(\d[A-Z])(?=\d{2})/g, '$1 ').replace(/\s+/g, ' ').trim();
  const ayni = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  function modelBol(s) {
    const metin = modelAyir(s);
    const o = D.modelOzu(metin);
    return { aile: o.aile, bolme: o.bolme, boyut: o.boyut, ek: metin.split(' ').filter((x) => x && x !== o.aile && !o.bolme.includes(x) && !o.boyut.includes(x)) };
  }

  /** Firma kodu markanın alıcılarından mı: kod paketteki kodla başlar (ad uzadıkça kod da uzar: ORNEK → ORNEKF) */
  const alicisi = (firma, kodlar) => { const f = C.firmaKodu(firma); return kodlar.some((k) => f === k || (k.length >= 4 && f.startsWith(k))); };

  /** Makineye uyan paket; yoksa null. Modelde paketin anlatmadığı bir seçenek kelimesi (E, DN, MULTI …) varsa uymaz.
      Aynı modelin markalı paketi (p.marka) yalnız o markanın makinesinedir ve markasız olandan önce gelir: markanın adı
      modelde yazar ya da müşterinin firma kodu paketin firmalarındadır */
  function paketBul(model, paketler, firma) {
    const x = modelBol(model);
    if (!x.aile || !x.boyut.length) return null;
    const uyanlar = paketler.filter((p) => {
      if (!p.paket) return false;
      const y = modelBol(p.paket.model);
      const { marka, firmalar, kabul } = p.paket;
      if (marka && !x.ek.includes(D.katla(marka)) && !alicisi(firma, firmalar)) return false;
      return x.aile === y.aile && ayni(x.bolme, y.bolme) && ayni(x.boyut, y.boyut) && x.ek.every((e) => y.ek.includes(e) || kabul.includes(e) || (marka && e === D.katla(marka)));
    });
    return uyanlar.find((p) => p.paket.marka) || uyanlar[0] || null;
  }
  /** Seri numarasının ilk iki rakamı → makinenin ailesi (paketi olan aileler) */
  const SERI_AILESI = { '02': 'LYM', '03': 'KBN', 20: 'MST' };
  /** Makinenin serisindeki paketler (uyan yoksa nedenini anlatmak için). Modeli yazılmamış makinede ailesi seri numarasından */
  function serininPaketleri(m, paketler) {
    const tanimli = paketler.filter((p) => p.paket);
    if (!bosluk(m.model)) return tanimli.filter((p) => modelBol(p.paket.model).aile === SERI_AILESI[m.seri.slice(0, 2)]);
    const x = modelBol(m.model);
    return x.aile ? tanimli.filter((p) => { const y = modelBol(p.paket.model); return y.aile === x.aile && ayni(x.bolme, y.bolme); }) : [];
  }

  /* ─── Kimlik ───────────────────────────────────────────── */

  const tarihTr = (iso) => String(iso || '').split('-').reverse().join('.');
  const klasorAdi = (k) => C.makineAdi({ seri: k.seri, firma: k.firma, model: k.model });
  /** LayoutX'in dosya adı kuralı (apps/layoutx/app/web.js > slug): Türkçe harf İngilizceye, harf ve rakam dışı her şey tire */
  const HARF = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U', â: 'a', î: 'i', û: 'u', Â: 'A', Î: 'I', Û: 'U' };
  const tireli = (s) => String(s).replace(/[çğıöşüÇĞİÖŞÜâîûÂÎÛ]/g, (c) => HARF[c]).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  /** Paketin belgelerinde yazan kimlik. seri: paketin adı (klasörleri) · kod: belgelerde seri numarasının yerinde duran */
  function kaynakKimlik(p) {
    return { seri: p.seri, kod: C.paketKodu(p.seri), musteri: C.PAKET_MUSTERI, model: p.paket.model, tarih: p.paket.tarih, yil: p.paket.yil };
  }

  /**
   * Makinenin belgelerine yazılacak kimlik. kimlik: C.kimlik (makine kaydı ya da belgeleri); müşterinin tam adı ve model gerekir.
   * Belgelerin tarihi bugündür; makine daha önce sevk edildiyse sevk tarihi (belge, CE beyanından sonraki tarihi taşımaz).
   */
  function hedefKimlik(kimlik, sevk, bugun) {
    const firma = C.firmaKodu(kimlik.firma || kimlik.musteri);
    return {
      seri: kimlik.seri,
      firma,
      musteri: bosluk(kimlik.musteri),
      model: bosluk(kimlik.model),
      yil: /^\d{4}$/.test(kimlik.yil || '') ? kimlik.yil : `20${kimlik.seri.slice(2, 4)}`,
      tarih: sevk < bugun ? sevk : bugun,
      sevk
    };
  }

  /* ─── Çeviri: paketin dosyası → makinenin dosyası ───────── */

  const uzanti = (yol) => (/\.([A-Za-z0-9]+)$/.exec(yol) || ['', ''])[1].toLowerCase();
  /** İçinde kimlik yazabilecek dosya (öbürleri resim, PDF: depodaki kimliğiyle aynen bağlanır). DATA'nın uzantısı yoktur */
  const metinMi = (yol) => !/^(png|jpe?g|webp|gif|bmp|ico|pdf|zip|ttf|otf|woff2?|step|stp|xlsx?|docx?|mp4)$/.test(uzanti(yol));

  /** Değerin dosya türüne göre yazılışı */
  function yazim(yol, deger) {
    const u = uzanti(yol);
    if (u === 'json') return JSON.stringify(String(deger)).slice(1, -1);
    if (u === 'svg' || u === 'html' || u === 'xml') return String(deger).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    return String(deger).replace(/\|/g, '/'); // markdown tablosunda | sütun ayırır
  }

  /* Paketin klasör adı makinenin modeliyle aynıdır; klasörün adı olduğu yerinden anlaşılır: belge adının başında
     ("<ad> ELECTRICAL SCHEMATIC"), "projects/<ad>" yolunda ve klasör adı yazan alanda. Öbür yerlerdeki modeldir */
  const kacir = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const BELGE_ADLARI = C.TURLER.map((t) => t.pdf).filter(Boolean).map(kacir).join('|');
  const klasorYerleri = (ad) => new RegExp(`((?:^|[^A-Za-z0-9_])projects/|^proje_adi:[ \\t]*['"]?|"(?:proje|pidProje|_yorum)"\\s*:\\s*")${kacir(ad)}(?![\\p{L}\\p{N}])|${kacir(ad)}(?= (?:${BELGE_ADLARI})(?![\\p{L}\\p{N}]))`, 'gmu');

  /** Klasör adının geçtiği yol: klasörün kendisi, içindeki "<ad> DATA" ve "<ad> <belge adı>…", LayoutX'in tireli küçük harfli
      dosya adı */
  function yolCevir(yol, K, H) {
    const a = klasorAdi(K);
    const b = klasorAdi(H);
    const kucuk = `${tireli(a).toLowerCase()}-layout`;
    const adli = new RegExp(`^${kacir(a)}(?=$| (?:DATA$|(?:${BELGE_ADLARI})(?![\\p{L}\\p{N}])))`, 'u');
    return yol.split('/').map((s) => (s.startsWith(kucuk) ? `${tireli(b).toLowerCase()}-layout${s.slice(kucuk.length)}` : s.replace(adli, () => b))).join('/');
  }

  /** BOMX projesi: makinenin adı parça adlarında da geçer ("… LYM 950 …" stok adıdır), o yüzden yalnız kimlik alanları değişir */
  function bomCevir(metin, K, H, simdi) {
    const j = JSON.parse(metin.replace(/^\ufeff/, ''));
    Object.assign(j, { id: klasorAdi(H), seriNo: H.seri, musteri: H.musteri, model: H.model, tarih: H.tarih });
    for (const r of j.revizyonlar || []) if (r.tarih === K.tarih) r.tarih = H.tarih;
    const girinti = (/^\{\r?\n( +)"/.exec(metin) || ['', ''])[1].length;
    const out = JSON.stringify(j, null, girinti || undefined);
    // Alanların yazılma anları: BOMX eşitlerken yeni yazılanı seçer, paketin eski anları kalırsa makinedeki düzeltme kaybolur
    return out.replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\b/g, simdi) + (/\n$/.test(metin) ? '\n' : '');
  }

  /** Elektrik şeması projesi: PDF'ler aynen bağlanır, o yüzden yalnız kimlik ve çıktı adları değişir; tarih kapakta basılı olandır */
  function semaCevir(metin, K, H) {
    const j = JSON.parse(metin.replace(/^\ufeff/, ''));
    Object.assign(j, { seri: H.seri, firma: H.firma, model: H.model });
    for (const c of j.ciktilar || []) c.ad = yolCevir(String(c.ad), K, H);
    return JSON.stringify(j, null, 1) + (/\n$/.test(metin) ? '\n' : '');
  }

  /**
   * Paketteki dosyanın makine için hâli. yol: uygulama klasörüne göre. simdi: ISO an (BOMX'in alan zamanları).
   * riskYolu: makinenin risk analizi zaten varsa klasörü ("projects/<ad>"): LVD raporu onu gösterir
   */
  function cevir(tur, yol, metin, K, H, simdi, riskYolu) {
    if (tur === 'bom' && /\/proje\.json$/.test(yol)) return bomCevir(metin, K, H, simdi);
    if (tur === 'sema' && /\/proje\.json$/.test(yol)) return semaCevir(metin, K, H);
    const y = (d) => yazim(yol, d);
    const b = klasorAdi(H);
    // Makinenin klasör adı, dosya adı ve seri numarası sona kadar yer tutucuyla durur: içlerinde paketin modeli geçebilir
    const TUTUCU = { '\u0001': y(b), '\u0002': y(tireli(b)), '\u0003': H.seri, '\u0004': riskYolu || '' };
    let s = metin;
    if (tur === 'lvd' && riskYolu) s = s.replace(/^(risk analizi:[ \t]*).*?(?=\r?$)/m, '$1\u0004');
    s = s.replace(klasorYerleri(y(klasorAdi(K))), (h, once) => `${once || ''}\u0001`);
    if (tur === 'layout') s = yerine(s, `"${tireli(klasorAdi(K))}-Layout"`, '"\u0002-Layout"').replace(/( verisi) — standart paket\./, '$1.');
    s = s.replace(kodYerleri(K), '\u0003');
    if (/tip-etiketi[^/]*\.svg$/.test(yol)) s = yerine(s, '>—<', '>\u0003<'); // paketin etiketinde seri numarası boştur
    s = yerine(s, y(K.musteri), y(H.musteri));
    s = s.replace(new RegExp(`${kacir(y(K.model))}(?!\\d)`, 'g'), () => y(H.model));
    s = yerine(yerine(s, tarihTr(K.tarih), tarihTr(H.tarih)), K.tarih, H.tarih);
    // Yıl yalnız kendi alanında: makine verisi, belge başlığı, tip etiketi resmi
    s = s.replace(/^(Üretim yılı:[ \t]*)\d{4}(?=[ \t]*\r?$)/m, (h, ad) => ad + H.yil);
    if (/\.md$/.test(yol)) s = s.replace(/^(yil:[ \t]*)\d{4}(?=[ \t]*\r?$)/m, (h, ad) => ad + H.yil);
    if (/tip-etiketi[^/]*\.svg$/.test(yol)) s = yerine(s, `>${K.yil}<`, `>${H.yil}<`);
    return s.replace(/[\u0001-\u0004]/g, (c) => TUTUCU[c]);
  }

  /** Belgelerde seri numarasının yerinde duran model kodu */
  const kodYerleri = (K) => new RegExp(`(?<![\\p{L}\\p{N}])${K.kod}(?![\\p{L}\\p{N}])`, 'gu');

  /** Çevrilmiş yolda kalan paket klasörü ya da dosya adı; yoksa '' */
  const yolKalintisi = (yol, K) => (yol.split('/').some((s) => s === K.seri || s.startsWith(`${K.seri} DATA`)) ? K.seri : '');

  /** Çevrilmiş metinde kalan paket izi; yoksa ''. Makinenin klasör adında paketin modeli geçebilir, o iz değildir. Parça
      listesinin (bom) kimlik alanları tek tek yazılır, parça adındaki model de iz sayılmaz */
  function kalinti(metin, K, H, tur) {
    const b = H ? klasorAdi(H) : '';
    const s = b ? yerine(yerine(metin, b, ''), tireli(b), '') : metin;
    const m = (tur === 'bom' ? null : kodYerleri(K).exec(s)) || new RegExp(`${C.PAKET_MUSTERI}|— standart paket\\.`).exec(s);
    if (m) return m[0];
    const k = klasorYerleri(K.seri).exec(s);
    return k ? k[0].trim() : '';
  }

  /* ─── Kalite formu (KaliteX) ───────────────────────────── */

  /* Formdaki ölçüm kodları → rapordaki satır. Tablo adı bölüm başlığındaki parantezdir: "… (R_PE)" */
  const CIFTLER = ['L1-PE', 'L2-PE', 'L3-PE', 'N-PE', 'L1-L2', 'L1-L3', 'L2-L3', 'L1-N', 'L2-N', 'L3-N'];
  const OLCUMLER = [
    ...['1', '2', '3', '4', '5'].map((s, i) => ({ kod: `K${3070 + i}`, tablo: 'R_PE', satir: s, dosya: `PE ${s}` })),
    ...CIFTLER.map((s, i) => ({ kod: `K${3075 + i}`, tablo: 'R_ISO', satir: s, dosya: `${s} ISO` })),
    ...CIFTLER.map((s, i) => ({ kod: `K${3085 + i}`, tablo: 'HV', satir: s, dosya: `${s} FLASH` }))
  ];
  /* Tek fazlı makinenin raporunda faz "L"dir; formda L1'in satırına yazılır */
  const TEK_FAZ = { 'L-PE': 'L1-PE', 'L-N': 'L1-N' };
  const formSatiri = (s) => TEK_FAZ[s] || s;
  const OLCUM_FOTOSU = 2; // her ölçümün iki fotoğrafı olur: ölçülen yer ve test cihazının ekranı
  const ISO_UST_SINIR = 599.9; // MΩ: test cihazının gösterdiği en yüksek değer, direnç bundan büyüktür
  const TERMOSTAT_KODU = 'K4011'; // değeri EVET değil, sınırlanan en yüksek sıcaklıktır
  const TERMOSTAT_SINIRI = 70; // °C; beklenen sonuçta başka sıcaklık yazıyorsa o esastır (sicaklikSiniri)

  /** Formun dosyası ya da kf_forms satırı → { id, ad, seri, guncel, deger: Map kod → metin, fotolar: Map kod → [{ at, path }] }.
      LVD bölümü olmayan eski biçim de okunur (değerleri boş çıkar) */
  function formCoz(ham) {
    const f = Array.isArray(ham) ? ham[0] : ham;
    if (!f || typeof f !== 'object') return null;
    const veri = Array.isArray(f.data) ? { rows: f.data } : f.data || {};
    const deger = new Map();
    for (const r of Array.isArray(veri.rows) ? veri.rows : []) if (Array.isArray(r)) deger.set(String(r[0]), bosluk(r[3]));
    const fotolar = new Map();
    for (const p of Array.isArray(veri.photos) ? veri.photos : []) {
      if (!p || !p.kod || !p.path) continue;
      if (!fotolar.has(p.kod)) fotolar.set(p.kod, []);
      fotolar.get(p.kod).push({ at: String(p.at || ''), path: String(p.path) });
    }
    for (const l of fotolar.values()) l.sort((a, b) => a.at.localeCompare(b.at));
    return { id: String(f.id || ''), ad: String(f.name || ''), seri: C.seriBul(f.name), guncel: String(f.updated_at || f.saved_at || ''), kaydedildi: String(f.saved_at || ''), deger, fotolar };
  }

  const sayi = (s) => (/^[<>]?\s*\d+(?:[.,]\d+)?$/.test(String(s)) ? Number(String(s).replace(/[<>\s]/g, '').replace(',', '.')) : NaN);

  /** Arşivin dizini (kalitex/durum/arsiv.json) → seri numarasının formları (silinenler hariç): [form kimliği] */
  function arsivdekiFormlar(arsiv, seri) {
    return Object.entries((arsiv && arsiv.formlar) || {}).filter(([, f]) => {
      const d = (f && f.dosyalar) || {};
      const x = d.pdf || d.json || d.xlsx || {};
      return C.seriBul(x.ad) === seri && !(Array.isArray(x.yol) && x.yol[0] === 'Silinen Formlar');
    }).map(([id]) => id);
  }
  /** Aynı makinenin birden çok formu varsa sonuncusu */
  const sonForm = (formlar) => formlar.filter(Boolean).sort((a, b) => b.guncel.localeCompare(a.guncel))[0] || null;

  /** Ölçümler rapora alınabilir mi: bütün değerler yazılmış ve her ölçümün iki fotoğrafı çekilmiş olmalı. istenen: raporun
      ölçümleri (raporOlcumleri). → { hazir, dolu, fotolu, toplam, metin } */
  function olcumDurumu(form, istenen = OLCUMLER) {
    const toplam = istenen.length;
    if (!form) return { hazir: false, dolu: 0, fotolu: 0, toplam, metin: 'Makinenin kalite formu bulunamadı' };
    const dolu = istenen.filter((o) => !Number.isNaN(sayi(form.deger.get(o.kod)))).length;
    const fotolu = istenen.filter((o) => (form.fotolar.get(o.kod) || []).length >= OLCUM_FOTOSU).length;
    const hazir = dolu === toplam && fotolu === toplam;
    const metin = hazir ? `Kalite formunda ${toplam} LVD ölçümünün hepsi hazır`
      : dolu < toplam ? `Kalite formunda LVD ölçümü eksik (${dolu} / ${toplam})` : `Kalite formunda ölçüm fotoğrafı eksik (${fotolu} / ${toplam} ölçümün ikişer fotoğrafı var)`;
    return { hazir, dolu, fotolu, toplam, metin };
  }

  const PARCALAR = { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  /** An → atölyedeki tarih ve saat; okunamazsa null */
  function atolyeSaati(an) {
    const t = Date.parse(an);
    if (Number.isNaN(t)) return null;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', PARCALAR).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return { iso: `${p.year}-${p.month}-${p.day}`, saat: `${p.hour}:${p.minute}` };
  }

  /** Ölçülen değerin rapordaki yazılışı: ondalık virgül; cihazın üst sınırındaki yalıtım direnci ">599,9" */
  function degerYaz(tablo, ham) {
    const n = sayi(ham);
    if (Number.isNaN(n)) return '';
    const s = String(ham).replace(/\s/g, '').replace('.', ',');
    return tablo === 'R_ISO' && n >= ISO_UST_SINIR && !s.startsWith('>') ? `>${s}` : s;
  }

  /** Resmin turuncu payı (0–1; rgba: ImageData.data). Ölçümün iki fotoğrafından test cihazının ekranı turuncu çerçevesiyle
      ayırt edilir: ekranı gösterende pay 0,02'nin üstünde, ölçülen yeri gösterende 0,012'nin altındadır */
  function ekranPayi(rgba) {
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      if (r > 150 && g > 50 && g < 150 && b < 90 && r - g > 60 && g - b > 10) n += 1;
    }
    return rgba.length ? (n * 4) / rgba.length : 0;
  }

  /**
   * Rapora yazılacak ölçümler; form hazır değilse null. secilen: Map kod → { at: çekildiği an, dosya } (rapora konacak ekran
   * fotoğrafları); fotoğraf alınamadıysa saat ölçümün son fotoğrafındandır (önce ölçülen yer, sonra ekran çekilir)
   * → { tarih (ISO), saat: '10:24 – 11:09', satirlar: Map "tablo|satır" → { deger, saat, foto } }
   */
  function olcumler(form, secilen = new Map(), istenen = OLCUMLER) {
    if (!olcumDurumu(form, istenen).hazir) return null;
    const satirlar = new Map();
    const anlar = [];
    for (const o of istenen) {
      const s = secilen.get(o.kod);
      const an = atolyeSaati(s ? s.at : form.fotolar.get(o.kod).slice(-1)[0].at);
      if (an) anlar.push(an);
      satirlar.set(`${o.tablo}|${o.satir}`, { deger: degerYaz(o.tablo, form.deger.get(o.kod)), saat: an ? an.saat : '', foto: s ? s.dosya : '' });
    }
    const son = anlar.reduce((a, b) => (a && a.iso >= b.iso ? a : b), null) || atolyeSaati(form.kaydedildi);
    // Ölçümler birkaç güne yayıldıysa raporun tarihi sonuncusudur, saat aralığı yalnız aynı gündeyse anlamlıdır
    const saatler = anlar.every((a) => a.iso === (son || {}).iso) ? anlar.map((a) => a.saat).sort() : [];
    const saat = !saatler.length ? '' : saatler[0] === saatler[saatler.length - 1] ? saatler[0] : `${saatler[0]} – ${saatler[saatler.length - 1]}`;
    return { tarih: son ? son.iso : '', saat, satirlar };
  }

  const KODLAR = /\bK\d{4}\b/g;
  /**
   * Rapordaki satırın dayandığı form kodlarının sonucu: 'U' en az biri EVET, öbürleri EVET ya da kapsam dışı · 'KD' hepsi
   * kapsam dışı (o donanım bu makinede yok) · '' yazılamaz: formda olmayan, boş ya da HAYIR olan kod var
   */
  function kontrolSonucu(kodlar, form, sinir = TERMOSTAT_SINIRI) {
    const l = kodlar.map((k) => {
      const d = String(form.deger.get(k) || '').toLocaleUpperCase('tr');
      if (k === TERMOSTAT_KODU && !Number.isNaN(sayi(d))) return sayi(d) <= sinir ? 'EVET' : '';
      return d === 'EVET' || d === 'KD' ? d : '';
    });
    if (!l.length || l.includes('')) return '';
    return l.includes('EVET') ? 'U' : 'KD';
  }

  /** Beklenen sonuçta yazan en yüksek sıcaklık: "Fark ≤ ±3 °C; ayar değeri 45 °C'yi aşamaz" → 45 */
  const sicaklikSiniri = (beklenen) => Math.max(0, ...[...String(beklenen || '').matchAll(/(\d+)\s*°C/g)].map((b) => Number(b[1]))) || TERMOSTAT_SINIRI;

  /* ─── Raporlara yazma: yalnız boş hücre ve boş alan ────── */

  /** Markdown tablo satırı → hücreler (baştaki ve sondaki boşluklarıyla); "\|" sütun ayırmaz */
  function hucreler(satir) {
    const out = [''];
    for (let i = 0; i < satir.length; i += 1) {
      if (satir[i] === '\\' && i + 1 < satir.length) { out[out.length - 1] += satir[i] + satir[i + 1]; i += 1; } else if (satir[i] === '|') out.push('');
      else out[out.length - 1] += satir[i];
    }
    return out;
  }

  /**
   * Belgenin satırlarını bölüm ve tablo başlığıyla gezer; is(durum) satırın yeni hâlini döner (undefined: değişmez).
   * durum: { satir, bolum: açık başlıkların en sonu, ana: '# ' başlığı, sutun: başlık satırındaki ad → sıra, h: hücreler }
   */
  function gez(metin, is) {
    const nl = /\r\n/.test(metin) ? '\r\n' : '\n';
    let ana = '';
    let bolum = '';
    let sutun = null;
    let yorum = false;
    return metin.split(/\r?\n/).map((satir) => {
      if (yorum || /^\s*<!--/.test(satir)) { yorum = !/-->/.test(satir); return satir; }
      const b = /^(#+)\s+(.*?)\s*$/.exec(satir);
      if (b) {
        bolum = b[2];
        if (b[1].length === 1) ana = b[2];
        sutun = null;
        return satir;
      }
      if (!satir.startsWith('|')) {
        if (!satir.trim()) sutun = null;
        const y = is({ satir, ana, bolum, sutun: null, h: null });
        return y === undefined ? satir : y;
      }
      const h = hucreler(satir);
      if (!sutun) { sutun = new Map(h.map((x, i) => [bosluk(x), i]).filter(([x]) => x)); return satir; }
      if (/^\|[\s:|-]+$/.test(satir)) return satir;
      const y = is({ satir, ana, bolum, sutun, h });
      return y === undefined ? satir : y;
    }).join(nl);
  }
  const hucreYaz = (d, ad, deger) => {
    const i = d.sutun.get(ad);
    if (i === undefined || !deger || bosluk(d.h[i])) return false;
    d.h[i] = ` ${deger} `;
    return true;
  };
  const satirAdi = (d) => bosluk(d.h[1]);
  const hucre = (d, ad) => (d.sutun.has(ad) ? d.h[d.sutun.get(ad)] : '');
  const OLCUM_TABLOSU = /\((R_PE|R_ISO|HV)\)$/;

  /** LVD raporunun ölçüm tablolarında satırı olan ölçümler: tek fazlı ya da gerilim testi yapılmayan makinede 25'ten azdır.
      Raporda ölçüm satırı yoksa hepsi */
  function raporOlcumleri(metin) {
    const bulunan = new Set();
    gez(metin || '', (d) => {
      const t = OLCUM_TABLOSU.exec(d.bolum);
      if (d.h && t) bulunan.add(`${t[1]}|${formSatiri(satirAdi(d))}`);
      return undefined;
    });
    const l = OLCUMLER.filter((o) => bulunan.has(`${o.tablo}|${o.satir}`));
    return l.length ? l : OLCUMLER;
  }

  /** LVD raporunun ve risk analizinin ölçüm tabloları (biçimleri aynı) + ölçümün tarihi ve saati */
  function olcumYaz(metin, o) {
    return gez(metin, (d) => {
      if (!d.h) {
        const a = /^- (tarih|saat):\s*$/.exec(d.satir);
        if (!a || d.bolum !== d.ana || !/^(Test Koşulları|Elektrik Testleri)$/.test(d.ana)) return undefined;
        const deger = a[1] === 'tarih' ? tarihTr(o.tarih) : o.saat;
        return deger ? `- ${a[1]}: ${deger}` : undefined;
      }
      const t = OLCUM_TABLOSU.exec(d.bolum);
      const x = t && o.satirlar.get(`${t[1]}|${formSatiri(satirAdi(d))}`);
      if (!x) return undefined;
      const yazildi = [hucreYaz(d, 'Saat', x.saat), hucreYaz(d, 'Değer', x.deger), hucreYaz(d, 'Fotoğraf', x.foto)];
      return yazildi.some(Boolean) ? d.h.join('|') : undefined;
    });
  }

  /** LVD raporu: gözle kontrol ve fonksiyon testleri. Sonucu boş satır, Not'undaki form kodlarından dolar */
  function kontrolYaz(metin, form, tarih) {
    return gez(metin, (d) => {
      if (!d.h || !/^(Gözle Kontrol|Fonksiyon Testleri)$/.test(d.ana) || !/^[GF]-\d+$/.test(satirAdi(d))) return undefined;
      const s = kontrolSonucu(hucre(d, 'Not').match(KODLAR) || [], form, sicaklikSiniri(hucre(d, 'Beklenen')));
      if (!s || !hucreYaz(d, 'Sonuç', s === 'KD' ? 'UY' : s)) return undefined;
      hucreYaz(d, 'Tarih', tarihTr(tarih));
      return d.h.join('|');
    });
  }

  /** Risk analizinin validasyon dosyası: "## V-01 · SF-01" bölümlerinin boş sonucu, notundaki form kodlarından */
  function validasyonYaz(metin, form, tarih) {
    return metin.split(/^(?=## V-)/m).map((x) => {
      const not = /^- not:[ \t]*(K\d{4}(?:,[ \t]*K\d{4})*)[ \t]*\r?$/m.exec(x);
      if (!not || !/^- sonuç:[ \t]*\r?$/m.test(x)) return x;
      const s = kontrolSonucu(not[1].match(KODLAR), form, sicaklikSiniri((/^- beklenen:.*/m.exec(x) || [])[0]));
      if (!s) return x;
      const sonuc = x.replace(/^- sonuç:[ \t]*(?=\r?$)/m, `- sonuç: ${s === 'KD' ? 'Açıklamaya bakınız' : s}`);
      if (s === 'KD') return sonuc.replace(/^(- not:[ \t]*).*?(?=\r?$)/m, (h, ad) => `${ad}${not[1]}: bu makinede uygulanamaz | ${not[1]}: not applicable to this machine | ${not[1]}: an dieser Maschine nicht anwendbar`);
      return sonuc.replace(/^- tarih:[ \t]*(?=\r?$)/m, `- tarih: ${tarihTr(tarih)}`);
    }).join('');
  }

  /** Belge ölçümden önceki tarihi taşıyamaz: başlıktaki tarih ve ilk yayın satırı ölçümün tarihine çekilir */
  function tarihIlerlet(metin, olcumTarihi) {
    const b = /^tarih:[ \t]*((\d\d)\.(\d\d)\.(\d{4}))/m.exec(metin);
    if (!b || !olcumTarihi || olcumTarihi <= `${b[4]}-${b[3]}-${b[2]}`) return metin;
    const eski = b[1];
    const yeni = tarihTr(olcumTarihi);
    return metin.replace(new RegExp(`^(tarih:[ \\t]*)${eski.replace(/\./g, '\\.')}(?=[ \\t]*\\r?$)`, 'm'), (h, ad) => ad + yeni)
      .replace(new RegExp(`^(\\| 00 \\| )${eski.replace(/\./g, '\\.')}(?= \\|)`, 'm'), (h, ad) => ad + yeni);
  }

  /** LVD raporunun ölçüm tablolarında boş kalan: { deger, foto } (hücresi boş ölçüm sayısı) */
  function bosOlcum(metin) {
    const say = { deger: 0, foto: 0 };
    gez(metin, (d) => {
      if (!d.h || !OLCUM_TABLOSU.test(d.bolum) || !satirAdi(d)) return undefined;
      for (const [ad, k] of [['Değer', 'deger'], ['Fotoğraf', 'foto']]) if (d.sutun.has(ad) && !bosluk(d.h[d.sutun.get(ad)])) say[k] += 1;
      return undefined;
    });
    return say;
  }

  /** Dosyaya test sonucu yazılır mı: LVD raporu; risk analizinin başlığı, validasyonu ve ölçümleri */
  const SONUC_DOSYASI = /(^|\/)(lvd|0[056]-[^/]*)\.md$/;

  /** Risk analizi ve LVD raporu dosyaları form sonuçlarıyla. dosyalar: Map yol → metin; yalnız değişenler döner */
  function sonuclariYaz(dosyalar, form, o) {
    const out = new Map();
    for (const [yol, metin] of dosyalar) {
      let s = metin;
      const ad = yol.split('/').pop();
      const lvd = ad === 'lvd.md';
      if (lvd || ad.startsWith('06-')) s = olcumYaz(s, o);
      if (lvd) s = kontrolYaz(s, form, o.tarih);
      if (ad.startsWith('05-')) s = validasyonYaz(s, form, o.tarih);
      if (lvd || ad.startsWith('00-')) s = tarihIlerlet(s, o.tarih);
      if (s !== metin) out.set(yol, s);
    }
    return out;
  }

  /* ─── CE uygunluk beyanı, garanti belgesi, makine kaydı ── */

  const cozJson = (x) => `${JSON.stringify(x, null, 2)}\n`;
  /** WarrantyX'in yeni CE belgesi: tarih sevk tarihi; belge numaraları makinenin raporları; marka paketinki (yoksa Dolfin®); imza rastgele, bir önceki CE'ninki değil */
  function ceBelgesi(H, paket, ceBelgeler, imzaAdlari, simdi, rnd) {
    return { yol: W.ceYolu(H.seri), metin: cozJson(W.ceNormalize({
      seriNo: H.seri, musteri: H.musteri, model: H.model, imalYili: H.yil, tarih: H.sevk,
      lvdRapor: `LVD-${H.seri}-00`, riskRapor: `RA-${H.seri}`, sapma: paket.sapma, marka: paket.marka || undefined,
      imza: W.yeniCeImzasi(ceBelgeler, imzaAdlari, rnd), olusturma: simdi, guncelleme: simdi
    })) };
  }
  function garantiBelgesi(H, simdi) {
    return { yol: W.belgeYolu(H.seri), metin: cozJson(W.belgeNormalize({ seriNo: H.seri, model: H.model, musteri: H.musteri, teslimTarihi: H.sevk, olusturma: simdi, guncelleme: simdi })) };
  }
  /** Makine kaydı: kimlik aynı kalır, sevk tarihi ve paketi yazılır */
  function makineKaydi(kimlik, H, paketSeri, simdi) {
    return { yol: C.kayitYolu(H.seri), metin: C.kayitMetni(Object.assign({}, kimlik, { seri: H.seri, musteri: H.musteri, firma: H.firma, model: H.model, yil: kimlik.yil || H.yil, teslim: H.sevk, paket: paketSeri, guncelleme: simdi })) };
  }

  /**
   * Sipariş sayfasından açılan makinenin doğrulanması: teslim tarihi ve garanti süresi kayda, garanti belgesine ve CE'ye yazılır.
   * v: { kayit, garanti, ce } dosyaların içi (olmayan null) · s: { teslim, garanti, imza: CE imzasızsa verilecek imza ya da '' }
   * Döner: Map yol (docx-veri köküne göre) → metin. İmal yılı eski teslim yılıysa yenisiyle değişir
   */
  function siparisDogrula(seri, v, s, simdi) {
    const out = new Map();
    const eskiYil = String(v.kayit.teslim || '').slice(0, 4);
    const yil = (y) => (!y || y === eskiYil ? s.teslim.slice(0, 4) : y);
    out.set(`docx/${C.kayitYolu(seri)}`, C.kayitMetni(Object.assign({}, v.kayit, { seri, teslim: s.teslim, yil: yil(v.kayit.yil), siparis: 'dogrulandi', guncelleme: simdi })));
    if (v.garanti) {
      out.set(`warrantyx/${W.belgeYolu(seri)}`, cozJson(W.belgeNormalize(Object.assign({}, v.garanti, { teslimTarihi: s.teslim, garantiSuresi: s.garanti, guncelleme: simdi }))));
    }
    if (v.ce) {
      out.set(`warrantyx/${W.ceYolu(seri)}`, cozJson(W.ceNormalize(Object.assign({}, v.ce, { tarih: s.teslim, imalYili: yil(v.ce.imalYili), imza: v.ce.imza || s.imza || '', guncelleme: simdi }))));
    }
    return out;
  }

  /** Tanımlamadan önce eksik bilgi: '' yoksa kaydın hangi alanı yazılmalı */
  function kimlikEksigi(kimlik) {
    if (!kimlik) return 'Makine bulunamadı.';
    const k = !bosluk(kimlik.musteri);
    const m = !bosluk(kimlik.model);
    return k && m ? 'Müşterinin tam adı ve model makine kaydında yok.' : k ? 'Müşterinin tam adı makine kaydında yok.' : m ? 'Model makine kaydında yok.' : '';
  }

  return {
    KLASORLER, TARIHTEN, OLCUMLER, OLCUM_FOTOSU,
    paketTurleri, eksikler, modelAyir, paketBul, serininPaketleri,
    klasorAdi, tarihTr, kaynakKimlik, hedefKimlik, kimlikEksigi, metinMi, yolCevir, cevir, yolKalintisi, kalinti,
    formCoz, arsivdekiFormlar, sonForm, olcumDurumu, raporOlcumleri, ekranPayi, olcumler, kontrolSonucu, atolyeSaati, degerYaz,
    olcumYaz, kontrolYaz, validasyonYaz, tarihIlerlet, bosOlcum, sonuclariYaz, SONUC_DOSYASI,
    ceBelgesi, garantiBelgesi, makineKaydi, siparisDogrula
  };
}));
