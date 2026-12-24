/* DOCX tutarlılık denetimi: çekirdek. Bir makinenin belgelerinden çıkarılan olguları (kabuk/denetim-belgeler.js)
   karşılaştırır, çelişkileri madde madde döndürür. Tarayıcıya bağlı değildir; Node testi ve komut satırı aynı kodu
   çalıştırır (araclar/denetim-test.js, araclar/denetim.mjs).

   Olgu: { konu, belge, yer, ham, ... }  belge: makine sayfasındaki belge kimliği · yer: belgede nerede · ham: belgede yazan
     sayısal konu: degerler [{ min, max }] (konunun temel biriminde) · olcu: boyutlar [[a, b, c]] (mm)
     model / musteri / ip / seri / rapor no: metin (rapor no atıfsa atif: true) · gurultu: olcum (ölçüm mü beyan mı)
     test-tarihi: tarih, saat · 'parca:<görev>': kodlar (üretici parça kodları, sıkıştırılmış)
     'stok': stoklar Map(stok kodu → { adet, ad }) · 'mlkod': mlkodlar Set, rol ('kayit' | 'pid' | 'pnomatik'), ad
     kaynak (olgunun belgedeki yeri; karşılaştırma ekranı ve düzeltme için): { dosya, satir?, satirlar?, json?, jsonlar?, klasor? }
       dosya: okunan dosyanın yolu · satir: 1'den başlayan satır · satirlar: aynı değerin öbür satırları (çeviriler)
       json: JSON dosyasında değerin yolu (["elektrik", "gerilim_v"]) · jsonlar: birden çok yer · klasor: klasör adından okundu
   Bulgu: { seviye: 'celiski' | 'fark' | 'eksik', konu, baslik, aciklama, kayitlar: [{ belge, ham, yer, kaynak?, ayrik? }] }
     ayrik: öbür belgelerle uyuşmayan kayıt (ekranda vurgulanır) · kaydın olgusu sayılmayan alanda: kayit.olgu */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.DocxDenetimCekirdek = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ─── Metin ─────────────────────────────────────────────── */

  const bosluk = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const htmlsiz = (s) => String(s == null ? '' : s).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  /** Büyük harf, Türkçe harfler ASCII (karşılaştırma için) */
  function katla(s) {
    return String(s == null ? '' : s).toLocaleUpperCase('tr').replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C').normalize('NFKD').replace(/[̀-ͯ]/g, '');
  }
  /** Yalnız harf ve rakam: "DS1 A3 012" = "DS1A3012" */
  const sikistir = (s) => katla(s).replace(/[^A-Z0-9]/g, '');
  /** Etiket eşleştirmesi için: küçük harf, Türkçe harfler ASCII, tek boşluk */
  const sade = (s) => bosluk(katla(htmlsiz(s))).toLowerCase();
  /** Çok dilli değer ({ tr, en, de } ya da metin) → Türkçe metin */
  const tr = (v) => (v && typeof v === 'object' ? String(v.tr || v.en || '') : String(v == null ? '' : v));

  /* ─── Sayılar ve birimler ───────────────────────────────── */

  const SAYI = String.raw`\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?`;
  /** "25,16" → 25.16 · "1.500" → 1500 · "0.85" → 0.85 */
  function sayi(s) {
    let t = String(s).replace(/\s/g, '').replace(/^\+/, '');
    if (t.includes(',')) t = t.replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
    else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }

  // Birim yazımı → { tur, carpan }: değerler türün temel birimine çevrilir (V, Hz, kW, A, kA, bar, °C, L, kg, dB(A))
  const BIRIMLER = [
    [/^kV$/, 'V', 1000], [/^V(AC|DC)?$/i, 'V', 1],
    [/^hz$/i, 'Hz', 1],
    [/^kw$/i, 'kW', 1], [/^W$/, 'kW', 0.001], [/^hp$/i, 'kW', 0.7457],
    [/^kA$/, 'kA', 1], [/^A$/, 'A', 1],
    [/^bar$/i, 'bar', 1], [/^MPa$/, 'bar', 10], [/^kPa$/, 'bar', 0.01], [/^mbar$/, 'bar', 0.001],
    [/^°C$/, '°C', 1],
    [/^(L|lt|LT|litre|Litre)$/, 'L', 1],
    [/^kg$/i, 'kg', 1],
    [/^(dB\(A\)|dBA)$/, 'dB(A)', 1]
  ];
  const BIRIM_YAZIMI = String.raw`kV|V\s?AC|V\s?DC|V|Hz|HZ|hz|kW|KW|kw|W|HP|hp|Hp|kA|A|mbar|bar|BAR|Bar|MPa|kPa|°\s?C|L|lt|LT|litre|Litre|kg|KG|Kg|dB\s?\(A\)|dBA`;
  const ARALIK = String.raw`\s*(?:–|—|-|…|\.{3}|ile|\/)\s*`;
  // Sayıdan önce harf, rakam ya da ondalık ayırıcı olmamalı ("EL21W-1" bir güç değil)
  const OLCU_RX = new RegExp(String.raw`(?<![A-Za-z0-9.,])([+-]?(?:${SAYI}))(?:${ARALIK}([+-]?(?:${SAYI})))?\s*(${BIRIM_YAZIMI})(?![A-Za-z0-9²³])`, 'g');
  const SAYI_RX = new RegExp(String.raw`(?<![A-Za-z0-9.,])([+-]?(?:${SAYI}))(?:${ARALIK}([+-]?(?:${SAYI})))?(?![A-Za-z0-9])`, 'g');

  function birimCoz(yazim) {
    const y = String(yazim || '').replace(/\s/g, '');
    for (const [rx, tur, carpan] of BIRIMLER) if (rx.test(y)) return { tur, carpan };
    return null;
  }

  /** Çarpanlar atılır: "2 × 8,25 kW" → "8,25 kW", "3×63 A" → "63 A" (adet × değer) */
  const carpansiz = (t) => t.replace(/(?<![\d.,])\d{1,2}\s*[×xX*]\s*(?=\d)/g, ' ');

  /**
   * Metindeki birimli değerler: [{ tur, min, max, ham }]. Aralık (380–415 V) tek değerdir: min ≠ max.
   * varsayilanBirim: metinde hiç birimli değer yoksa birimsiz sayılar bu birimle okunur (DATA'da "Besleme gerilimi (V): 380").
   */
  function olculer(metin, varsayilanBirim) {
    const t = carpansiz(htmlsiz(metin).replace(/[≈~≥≤><]/g, ' '));
    const out = [];
    let m;
    OLCU_RX.lastIndex = 0;
    while ((m = OLCU_RX.exec(t))) {
      const b = birimCoz(m[3]);
      const a = sayi(m[1]);
      const c = m[2] != null ? sayi(m[2]) : a;
      if (!b || a == null || c == null) continue;
      out.push({ tur: b.tur, min: Math.min(a, c) * b.carpan, max: Math.max(a, c) * b.carpan, ham: m[0].trim() });
    }
    if (!out.length && varsayilanBirim) {
      const b = birimCoz(varsayilanBirim);
      SAYI_RX.lastIndex = 0;
      while (b && (m = SAYI_RX.exec(t))) {
        const a = sayi(m[1]);
        const c = m[2] != null ? sayi(m[2]) : a;
        if (a == null || c == null) continue;
        out.push({ tur: b.tur, min: Math.min(a, c) * b.carpan, max: Math.max(a, c) * b.carpan, ham: m[0].trim() });
      }
    }
    return out;
  }

  /** "2300 × 2000 × 2520 mm" → [[2300, 2000, 2520]] (mm); birim yazılmamışsa varsayılan (DATA anahtarında "(mm)") */
  function boyutlar(metin, varsayilan) {
    const rx = new RegExp(String.raw`(${SAYI})\s*[×xX*]\s*(${SAYI})\s*[×xX*]\s*(${SAYI})(?:\s*(mm|cm|m)\b)?`, 'g');
    const out = [];
    let m;
    const t = htmlsiz(metin);
    while ((m = rx.exec(t))) {
      const birim = m[4] || varsayilan;
      if (!birim) continue;
      const k = birim === 'cm' ? 10 : birim === 'm' ? 1000 : 1;
      const v = [m[1], m[2], m[3]].map((x) => sayi(x) * k);
      if (v.every((x) => x > 0)) out.push(v);
    }
    return out;
  }

  /** Faz sayısı: "3P/N/PE", "3~", "3 faz", "tek faz" */
  function faz(metin) {
    const t = sade(metin);
    if (/\btek faz|(^|[^0-9])1 ?~|\bmonofaz|single[- ]phase|einphasig|(^|[^0-9])1p\+n/.test(t)) return 1;
    const m = t.match(/(?:^|[^0-9])([13])\s*(?:p\b|p\/|p\+|~|faz\b|fazli|phase|-?phas)/);
    return m ? Number(m[1]) : null;
  }
  const ipBul = (metin) => { const m = katla(metin).match(/\bIP\s?(\d{2})\b/); return m ? `IP${m[1]}` : null; };
  const yilBul = (metin) => { const m = String(metin || '').match(/(?:^|\D)(19[89]\d|20\d{2})(?!\d)/); return m ? Number(m[1]) : null; };
  /** gg.aa.yyyy ya da yyyy-aa-gg → yyyy-aa-gg */
  function tarihBul(metin) {
    const s = String(metin || '');
    let m = s.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  }

  /* ─── Konular ───────────────────────────────────────────── */

  /** tur: değerlerin nasıl karşılaştırılacağı · tek: belge başına tek değer beklenir (aralık olabilir) · tol: aynı sayılan göreli fark */
  const KONULAR = [
    { id: 'seri', ad: 'Seri numarası', tur: 'seri' },
    { id: 'model', ad: 'Makine modeli', tur: 'model' },
    { id: 'musteri', ad: 'Müşteri', tur: 'firma' },
    { id: 'yil', ad: 'Üretim yılı', tur: 'sayi', birim: 'yıl', tek: true, tol: 0 },
    { id: 'gerilim', ad: 'Besleme gerilimi', tur: 'sayi', birim: 'V', tek: true, tol: 0 },
    { id: 'frekans', ad: 'Besleme frekansı', tur: 'sayi', birim: 'Hz', tek: true, tol: 0 },
    { id: 'faz', ad: 'Faz sayısı', tur: 'sayi', birim: 'faz', tek: true, tol: 0 },
    { id: 'guc', ad: 'Toplam (kurulu) güç', tur: 'sayi', birim: 'kW', tek: true, tol: 0.005 },
    { id: 'akim-anma', ad: 'Makine anma akımı', tur: 'sayi', birim: 'A', tek: true, tol: 0.005 },
    { id: 'akim-nominal', ad: 'Nominal (toplam) akım', tur: 'sayi', birim: 'A', tek: true, tol: 0.005 },
    { id: 'ana-salter', ad: 'Ana şalter anma akımı', tur: 'sayi', birim: 'A', tek: true, tol: 0 },
    { id: 'ip', ad: 'Elektrik panosu koruma sınıfı', tur: 'metin' },
    { id: 'kisa-devre', ad: 'Kısa devre dayanımı', tur: 'sayi', birim: 'kA', tek: true, tol: 0 },
    { id: 'kumanda', ad: 'Kumanda devresi gerilimi', tur: 'sayi', birim: 'V', tek: false, tol: 0 },
    { id: 'hava', ad: 'Basınçlı hava basıncı', tur: 'sayi', birim: 'bar', tek: true, tol: 0.01 },
    { id: 'tank', ad: 'Tank hacmi', tur: 'sayi', birim: 'L', tek: false, tol: 0.005 },
    { id: 'isitici', ad: 'Isıtıcı (rezistans) gücü', tur: 'sayi', birim: 'kW', tek: false, tol: 0.005 },
    { id: 'pompa', ad: 'Pompa motor gücü', tur: 'sayi', birim: 'kW', tek: false, tol: 0.02 },
    { id: 'sicaklik', ad: 'En yüksek yıkama sıvısı sıcaklığı', tur: 'sayi', birim: '°C', tek: true, tol: 0 },
    { id: 'agirlik', ad: 'Makine ağırlığı (boş)', tur: 'sayi', birim: 'kg', tek: true, tol: 0 },
    { id: 'yuk', ad: 'En çok yükleme (sepet) ağırlığı', tur: 'sayi', birim: 'kg', tek: true, tol: 0 },
    { id: 'olcu', ad: 'Dış ölçüler', tur: 'olcu' },
    { id: 'gurultu', ad: 'Gürültü (A-ağırlıklı ses basınç seviyesi)', tur: 'gurultu' },
    { id: 'lvd-no', ad: 'LVD test raporu numarası', tur: 'kod' },
    { id: 'ra-no', ad: 'Risk analizi numarası', tur: 'kod' },
    { id: 'test-tarihi', ad: 'Elektrik güvenlik testlerinin tarihi', tur: 'test' }
  ];
  const KONU = new Map(KONULAR.map((k) => [k.id, k]));

  /* Değer sahipliği: her konuda doğru kabul edilen belge türü, öncelik sırasıyla. Elektrik değerleri pano malzeme
     listesinin, ölçüler layout'un, basınçlı hava pnömatik diyagramın, ölçümler risk analizi / LVD raporunun, parçalar
     parça listelerinin (BOM, pano listesi), kimlik (model, müşteri, yıl) varsa makine kaydının. Kullanan: kılavuz verisi (kabuk/kilavuz-cekirdek.js: kılavuz yalnız sahibinden
     doldurulur), düzeltme (kabuk/duzelt-cekirdek.js: sahibin değeri öne alınır, karşılaştırma ekranında seçili gelir). */
  const SAHIPLER = {
    model: ['kayit'],
    musteri: ['kayit'],
    gerilim: ['pano', 'layout'],
    frekans: ['pano', 'layout'],
    faz: ['pano', 'layout'],
    guc: ['pano', 'layout'],
    'akim-nominal': ['pano', 'layout'],
    'akim-anma': ['pano', 'layout'],
    'ana-salter': ['pano', 'layout'],
    ip: ['pano'],
    'kisa-devre': ['pano'],
    kumanda: ['pano', 'layout'],
    hava: ['pnomatik', 'layout'],
    olcu: ['layout'],
    agirlik: ['layout'],
    isitici: ['pano', 'bom'],
    pompa: ['pano', 'bom'],
    gurultu: ['risk', 'lvd'],
    yil: ['kayit', 'ce', 'garanti', 'risk'],
    'lvd-no': ['lvd'],
    'ra-no': ['risk'],
    'test-tarihi': ['lvd']
  };
  const PARCA_SAHIPLERI = ['bom', 'pano'];
  /** Konunun sahibi olan belge türleri (öncelik sırasıyla); yoksa [] */
  const sahipleri = (konu) => (String(konu || '').startsWith('parca:') ? PARCA_SAHIPLERI : SAHIPLER[konu] || []);

  /* Etiket → konu. Alan adı, tablo etiketi, DATA anahtarı bu kalıplarla eşlenir (sade() metni üzerinde).
     Değerler konunun birimindeki sayılardır: "Toplam güç / Akım | 11 kW / 25 A" iki konu verir (kW → güç, A → akım).
     d: bu kelimeler geçerse o konu sayılmaz. */
  const ETIKETLER = [
    { konu: 'besleme', k: /besleme|supply|sebeke gerilimi|^gerilim|voltaj|faz sayisi|besleme frekansi|^frekans$|netzspannung/,
      d: /kumanda|kontrol|kablo|sigorta|kesit|fis|priz|yeri|noktasi|hava|su\b|suyu|basinc|egzoz|tank|dolum|devre kesici|on koruma|surucu|invertor/ },
    { konu: 'guc', k: /toplam (kurulu )?guc|kurulu guc|installed power|total power|tablo gucu|anschlussleistung|^guc$/, d: /pompa|motor|isitici|fan/ },
    { konu: 'akim-anma', k: /anma akimi|rated current|bemessungsstrom|(^|\/ ?)akim$/, d: /salter|sigorta|termik|kisa devre|kacak|kontaktor|kesici/ },
    { konu: 'akim-nominal', k: /nominal akim|toplam akim|nennstrom/, d: /salter|sigorta/ },
    { konu: 'ana-salter', k: /ana salter|ana kesme|main switch|hauptschalter/, d: /konum|yeri|location|position/ },
    { konu: 'ip', k: /\bip\b|koruma sinifi|koruma derecesi|schutzart|protection (class|degree)/ },
    { konu: 'kisa-devre', k: /kisa devre|sccr|\bicc\b|short[- ]circuit/ },
    { konu: 'kumanda', k: /kumanda (devresi )?gerilim|control voltage|steuerspannung|^kumanda$/ },
    { konu: 'hava', k: /basincli hava|hava basinci|compressed air|druckluft|calisma basinci/,
      d: /salter|sensor|transmitter|baglanti|olcu|kalite|tuketim|hazirlama|filtre|giris|valf|aralig/ },
    { konu: 'tank', k: /tank (hacmi|kapasitesi)|^tank(lar)?$|tank volume|tankinhalt|tanki kapasitesi/, d: /tahliye|filtre|seviye|isitici|sayisi/ },
    { konu: 'isitici', k: /isitici|rezistans|heater|heizung|heizleistung|isitma gucu/, d: /sigorta|kontaktor|termostat|sensor|lamba|yontemi|sicaklik|ariza/ },
    { konu: 'pompa', k: /pompa|pump/, d: /dozaj|debi|basinc|sayisi|marka|filtre|emis|basma|sigorta|ariza|surucu|koruma/ },
    { konu: 'sicaklik', k: /yikama sivisi sicakligi|calisma sicakligi|sivi sicakligi|banyo|working temperature|betriebstemperatur|tank sicakligi/,
      d: /ortam|depolama|dis yuzey|kurutma|ayar araligi|fan|dolum/ },
    { konu: 'agirlik', k: /agirlik|weight|gewicht/, d: /sepet|araba|yukleme|\byuk|tasima|merkez|zemin|parca|dolu|kapak/ },
    { konu: 'yuk', k: /(maks|max|azami|en cok)\.? ?(sepet )?(yuku|yukleme)|yukleme agirligi|sepet yuku|load capacity|zuladung/ },
    { konu: 'olcu', k: /dis olcu|olculer|dimensions|abmessungen|^boyutlar/, d: /yukleme agzi|pano|ambalaj|sepet|tasima|kapak/ },
    { konu: 'gurultu', k: /gurultu|ses basinc|noise|schalldruck|ses seviyesi/, d: /olcum konumu|belirsizlik|olcum araligi|cihaz/ },
    { konu: 'yil', k: /uretim yili|imal yili|year of manufacture|baujahr/ }
  ];

  /** Etiketin konuları (birden çok olabilir). baglam: etiketin bulunduğu bölüm (DATA bloğu "ORTAM_KOSULLARI" gibi);
      yalnız dışlamada kullanılır ("Çalışma sıcaklığı" ortam koşulları bloğunda yıkama sıvısının sıcaklığı değildir) */
  function etiketKonulari(etiket, baglam) {
    const t = sade(etiket);
    if (!t) return [];
    const b = baglam ? sade(String(baglam).replace(/_/g, ' ')) : '';
    return ETIKETLER.filter((e) => e.k.test(t) && !(e.d && (e.d.test(t) || (b && e.d.test(b))))).map((e) => e.konu);
  }

  /** Etiketin sonundaki birim: "Besleme gerilimi (V)" → V · "(dB(A))" → dB(A) · "(mm)" → mm */
  function etiketBirimi(etiket) {
    const m = String(etiket || '').match(/\(\s*(dB\s?\(A\)|kV|VAC|VDC|V|Hz|kW|W|HP|kA|A|bar|MPa|kPa|°C|L|kg|mm|cm|m)\s*\)\s*$/);
    return m ? m[1].replace(/\s/g, '') : null;
  }

  const KONU_BIRIMI = { gerilim: 'V', frekans: 'Hz', guc: 'kW', 'akim-anma': 'A', 'akim-nominal': 'A', 'ana-salter': 'A', 'kisa-devre': 'kA',
    kumanda: 'V', hava: 'bar', tank: 'L', isitici: 'kW', pompa: 'kW', sicaklik: '°C', agirlik: 'kg', yuk: 'kg', gurultu: 'dB(A)' };

  /**
   * Etiket + değer → olgular. ortak: { belge, yer } (her olguya eklenir).
   * Konu etiketten, değer konunun birimindeki sayılardan okunur; değer bulunamayan konu için olgu üretilmez.
   * Tek değerli konularda ilk değer alınır ("≈ 1800 kg boş, tanklar dolu ≈ 2800 kg" → 1800).
   */
  function etiketOlgulari(etiket, deger, ortak, baglam) {
    const out = [];
    const ham = bosluk(htmlsiz(deger));
    if (!ham || /^\[?(eksik|missing|fehlt|doldurulacak)/i.test(ham)) return out;
    const birim = etiketBirimi(etiket);
    const ekle = (konu, alan) => out.push(Object.assign({ konu, ham }, ortak, alan));
    for (const konu of etiketKonulari(etiket, baglam)) {
      if (konu === 'besleme') {
        const v = olculer(ham, birim === 'V' ? 'V' : null).filter((d) => d.tur === 'V' && d.max >= 100);
        if (v.length) ekle('gerilim', { degerler: [v[0]] });
        const hz = olculer(ham, birim === 'Hz' ? 'Hz' : null).filter((d) => d.tur === 'Hz');
        if (hz.length) ekle('frekans', { degerler: [hz[0]] });
        let f = faz(ham);
        if (f == null && /faz sayisi|number of phases/.test(sade(etiket)) && /^[13]$/.test(ham)) f = Number(ham);
        if (f != null) ekle('faz', { degerler: [{ min: f, max: f }] });
        continue;
      }
      if (konu === 'ip') {
        const ip = ipBul(ham);
        if (ip) ekle('ip', { metin: ip });
        continue;
      }
      if (konu === 'yil') {
        const y = yilBul(ham);
        if (y) ekle('yil', { degerler: [{ min: y, max: y }] });
        continue;
      }
      if (konu === 'olcu') {
        // Birden çok üçlü (ör. kapak kapalı · kapak açık) hepsi adaydır; ilki gösterilir ve düzeltmede kullanılır
        const b = boyutlar(ham, ['mm', 'cm', 'm'].includes(birim) ? birim : null);
        if (b.length) ekle('olcu', { boyutlar: b });
        continue;
      }
      const temel = KONU_BIRIMI[konu];
      if (!temel) continue;
      const eb = birim && birimCoz(birim);
      let degerler = olculer(ham, eb && eb.tur === temel ? birim : null).filter((d) => d.tur === temel);
      if (!degerler.length) continue;
      const k = KONU.get(konu);
      // Gürültüde bütün değerler kalır: "71,8–74,8 dB(A); operatör konumunda 71,8 dB(A)" ölçümle 71,8 üzerinden uyuşur
      if (konu === 'sicaklik') degerler = [{ min: degerler[0].max, max: degerler[0].max }];
      else if (k && k.tek && konu !== 'gurultu') degerler = [degerler[0]];
      ekle(konu, { degerler });
    }
    return out;
  }

  /* ─── Parçalar: görev ve üretici kodu ───────────────────── */

  /** Görevler: etiket / parça adı bu kalıplara uyarsa o görevin parçası sayılır (sade() metni üzerinde; ilk uyan) */
  const GOREVLER = [
    { id: 'ana-salter', ad: 'Ana şalter', k: /ana ?salter|ana kesme|kam salter|main switch|hauptschalter|\bpako\b/ },
    { id: 'kacak-akim', ad: 'Kaçak akım koruma rölesi', k: /kacak akim|residual current|fi-schutz/ },
    { id: 'faz-rolesi', ad: 'Faz koruma rölesi', k: /faz (koruma|sirasi|kontrol)|phase (protection|monitor|sequence)|phasenuberw/ },
    { id: 'termik', ad: 'Termik (motor koruma) rölesi', k: /termik|motor koruma|overload relay|motorschutz/ },
    { id: 'guvenlik-rolesi', ad: 'Güvenlik rölesi / kontrolörü', k: /(guvenlik|emniyet) (rolesi|kontroloru|kontrol rolesi)|safety (relay|controller)|sicherheits(relais|steuerung)/ },
    { id: 'isik-perdesi', ad: 'Işık perdesi', k: /isik perdesi|isik bariyeri|light curtain|lichtvorhang/ },
    { id: 'kapak-salteri', ad: 'Kapak emniyet şalteri / kilidi',
      k: /kapak (emniyet|guvenlik|konum|pozisyon|kilit) ?(salteri|salterleri|kilidi|anahtari|sensoru)|kapak salteri|(rfid )?guvenlik (anahtari|salteri)|door (switch|interlock)|turschalter|zuhaltung/ },
    { id: 'basinc-salteri', ad: 'Hava basınç şalteri', k: /basinc(i)? (salteri|anahtari)|pressure switch|druckschalter/ },
    { id: 'seviye', ad: 'Tank seviye şalteri / sensörü', k: /seviye (salteri|sensoru|anahtari|switch)|level (switch|sensor)|niveauschalter|vegaswing/ },
    { id: 'plc', ad: 'PLC', k: /\bplc\b/ },
    { id: 'hmi', ad: 'Operatör paneli (HMI)', k: /\bhmi\b|operator paneli|dokunmatik (panel|ekran)/ },
    { id: 'surucu', ad: 'Frekans invertörü (sürücü)', k: /invertor|inverter|frekans (surucu|donusturucu|invertor)|motor(u)? surucusu|umrichter|\bvfd\b/ },
    { id: 'guc-kaynagi', ad: 'DC güç kaynağı', k: /guc kaynagi|power supply|netzteil|smps/ },
    { id: 'sicaklik-kontrol', ad: 'Sıcaklık kontrol cihazı', k: /sicaklik (kontrol|ayar) cihazi|dijital kontrol cihazi|temperature controller|temperaturregler/ },
    { id: 'filtre-regulator', ad: 'Hava filtre-regülatörü', k: /filtre[- ]?regulator|filter[- ]regulator|filterregler|sartlandirici/ },
    { id: 'kesme-vanasi', ad: 'Hava kesme-boşaltma vanası', k: /kesme[- ]?(ve )?(bosaltma|tahliye) vanasi|hava kesme|(hava|pnomatik).*(tahliye|bosaltma) vanasi|shut-?off (and|&) exhaust|absperr/ },
    { id: 'ana-valf', ad: 'Ana valf / yumuşak yolverme valfi', k: /yumusak yol ?verme|soft[- ]start|ana valf|main valve|sanftanlauf/ },
    { id: 'pompa', ad: 'Pompa', k: /^(?!.*(dozaj|ariza|kontaktor|role|termik|sigorta|filtre|sayisi|debisi|basinc|kilavuz|surucu|invertor)).*\b(pompa|pompasi|pompalari|pump)/ }
  ];
  const GOREV = new Map(GOREVLER.map((g) => [g.id, g]));
  function gorevBul(metin) {
    const t = sade(metin);
    for (const g of GOREVLER) if (g.k.test(t)) return g.id;
    return null;
  }

  // Parça kodu sayılmayanlar (sıkıştırılmış yazımda): şema etiketleri (K1, F3, M2), pnömatik ISO kodları (1V1, 0B1),
  // değer + birim (380V, 63A, 4P, 95CM), sigorta eğrisi / lamba kodu (C63, S14K), standart / rapor / seri no,
  // ISO 7010 işaretleri (W017), yönetmelikler (2006/42/AT)
  const KOD_DEGIL = [/^[A-Z]{1,2}\d{1,2}$/, /^\d[A-Z]\d{1,2}$/, /^IP\d{2}$/, /^DN\d+$/, /^[A-Z]\d{1,3}[A-Z]$/, /^\d+X\d+$/,
    /^\d+(V|A|W|KW|HZ|P|MM|CM|M|KG|BAR|MA|KA|VA|KVA|VAC|VDC|HP|L|LT|S|MS|H|DK|NM|RPM|DD|UM|MBAR|MPA|KPA|C|ADET|LU|LI|PIN|PINLI)$/,
    /^(RA|LVD|EN|ISO|IEC|SN|NO|DIN|TS|VDE|UL|CE)\d+[A-Z]?\d*$/, /^[WMPEF]\d{3}$/, /^\d{4,}[A-Z]{1,3}$/, /^OSSD\d*$/];
  // Kısaltma + rakam birleştirmesine girmeyen birim ve genel kelimeler ("BAR 1/4", "IP 55")
  const BIRIM_KELIME = new Set(['BAR', 'MPA', 'KPA', 'KW', 'HP', 'HZ', 'VAC', 'VDC', 'MM', 'CM', 'KG', 'LT', 'DN', 'IP', 'PN', 'NO', 'NC', 'NA', 'NK',
    'AC', 'DC', 'TIP', 'SN', 'REV', 'KAT', 'PL', 'SIL', 'EN', 'ISO', 'IEC', 'DIN', 'TS']);
  // ML (makine kodu) serileri: P&ID / pnömatik kodları üretici parça kodu değildir (PE02, SW18A, PPS07 …)
  const ML_RX = /^(PE|INV|SS|B|FE|BR|PRS|ENC|VE|TD|SWB|TC|GE|L|SW|PS|R|T|PPS|PHS|LS|F|FC|CS|V|HV|PR)\d{2}[A-Z]?$/;

  /** k: sıkıştırılmış aday · ham: belgedeki yazımı (tireli yazılan ML benzeri kod üretici kodudur: "MKS-03") */
  function kodMu(k, ham) {
    if (k.length < 4 || k.length > 26) return false;
    const harf = (k.match(/[A-Z]/g) || []).length;
    const rakam = (k.match(/\d/g) || []).length;
    if (harf < 2 || rakam < 1) return false;
    if (KOD_DEGIL.some((rx) => rx.test(k))) return false;
    if (ML_RX.test(k) && !/[-/.\s]/.test(String(ham || ''))) return false;
    // Bölü ile yazılmış şema etiketleri: "T1/T2", "K4/K5"
    const bolu = String(ham || '').split('/');
    if (bolu.length > 1 && bolu.every((x) => /^[A-Z]{1,2}\d{1,2}$/.test(sikistir(x)))) return false;
    return true;
  }

  /** Metindeki üretici parça kodları (sıkıştırılmış): en az 4 karakter, en az 2 harf ve 1 rakam.
      Boşlukla bölünmüş kod birleştirilir: "DS1 A3 012" → DS1A3012, "MDR 100/24" → MDR10024. */
  function parcaKodlari(metin) {
    const out = new Set();
    // Parçalar ayraçları ve aralıkları ("Si0…Si19", "5,5–8 A") aşmaz; birleştirme yalnız boşlukla ayrılmış komşularda yapılır
    for (const bolum of htmlsiz(metin).split(/[,;:·|()[\]{}"'’`=+…–—]|\.{3}|\s-\s/)) kodlariTopla(bolum.split(/\s+/).filter(Boolean), out);
    return [...out];
  }

  function kodlariTopla(p, out) {
    const kisa = (x) => { const k = sikistir(x); return k.length >= 1 && k.length <= 4 && /\d/.test(k); };
    for (let i = 0; i < p.length; i += 1) {
      const k = sikistir(p[i]);
      if (kodMu(k, p[i])) out.add(k);
      // Kısa, rakamlı parçaların dizisi ("DS1 A3 012"): ilk parça harfle başlar, en az birinde iki harf var
      if (kisa(p[i]) && /^[A-Za-z]/.test(p[i]) && i + 1 < p.length && kisa(p[i + 1])) {
        let j = i;
        const run = [];
        while (j < p.length && kisa(p[j]) && run.length < 4) { run.push(p[j]); j += 1; }
        if (run.some((x) => (sikistir(x).match(/[A-Z]/g) || []).length >= 2)) {
          const b = run.map(sikistir).join('');
          if (kodMu(b, run.join(' '))) out.add(b);
        }
      }
      // Büyük harfli kısa kısaltma + rakamla başlayan, tire / bölü içeren parça: "MDR 100/24", "CA 50-32/4T"
      if (/^[A-ZÇĞİÖŞÜ]{2,4}$/.test(p[i]) && !BIRIM_KELIME.has(sikistir(p[i])) && i + 1 < p.length && /^\d/.test(p[i + 1])
        && /[-/]/.test(p[i + 1]) && !/^\d\/\d{1,2}\W*$/.test(p[i + 1])) {
        const b = sikistir(p[i] + p[i + 1]);
        if (kodMu(b, `${p[i]} ${p[i + 1]}`)) out.add(b);
      }
    }
  }

  /** İki kod arasındaki düzenleme uzaklığı (Levenshtein; kısa kodlar için) */
  function uzaklik(a, b) {
    if (a === b) return 0;
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      let onceki = d[0];
      d[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const t = d[j];
        d[j] = Math.min(d[j] + 1, d[j - 1] + 1, onceki + (a[i - 1] === b[j - 1] ? 0 : 1));
        onceki = t;
      }
    }
    return d[b.length];
  }
  /** Olası yazım hatası: uzun, başı aynı, bir karakter farklı ya da iki karakter yer değiştirmiş
      ("YKL301M63" ↔ "YKL301063", "LR2K0314" ↔ "LRK20314") */
  function benzerKod(a, b) {
    if (a === b || Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
    if (a.slice(0, 2) !== b.slice(0, 2)) return false;
    const u = uzaklik(a, b);
    if (u === 1) return true;
    return u === 2 && a.length === b.length && a.length >= 7 && [...a].sort().join('') === [...b].sort().join('');
  }

  /* ─── Model ve müşteri ──────────────────────────────────── */

  // Aile: harfle başlayan ilk parça (KBN, KNV, LYM, ULT …); bölme: 1B 2B 3B; boyut: 2+ haneli sayılar ve M200 gibi.
  // Seçenek kelimeleri (P, DS, OTO …) ve sıraları önemsiz.
  const SECENEKLER = new Set(['P', 'DS', 'OTO', 'NS', 'L', 'E', 'DN', 'PS', 'PLC', 'MAN', 'MANUEL', 'AUTO']);
  function modelOzu(metin) {
    const parcalar = katla(metin).replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    const aile = parcalar.find((p) => /^[A-Z]{2,}$/.test(p) && !SECENEKLER.has(p)) || '';
    const bolme = parcalar.filter((p) => /^\d[A-Z]$/.test(p));
    const boyut = parcalar.filter((p) => /^\d{2,}$/.test(p) || /^[A-Z]\d{2,}$/.test(p));
    return { aile, bolme, boyut };
  }
  const altKume = (a, b) => a.every((x) => b.includes(x));
  /** İki model yazımı aynı makineyi mi anlatıyor */
  function modelUyumlu(a, b) {
    const x = modelOzu(a);
    const y = modelOzu(b);
    if (x.aile && y.aile && x.aile !== y.aile) return false;
    if (x.bolme.length && y.bolme.length && !altKume(x.bolme, y.bolme) && !altKume(y.bolme, x.bolme)) return false;
    if (x.boyut.length && y.boyut.length && !altKume(x.boyut, y.boyut) && !altKume(y.boyut, x.boyut)) return false;
    return true;
  }

  /** Müşteri adları: kısaltma ("ORNEKF"), tam ad ("ORNEKFIRMA GmbH"), parantezli yazım aynı sayılır:
      bir yazımın 3+ harfli kelimelerinden biri öbürünün bir kelimesinin başıysa */
  function firmaUyumlu(a, b) {
    const kel = (s) => katla(s).split(/[^A-Z]+/).filter((w) => w.length >= 3);
    const x = kel(a);
    const y = kel(b);
    if (!x.length || !y.length) return true;
    // Noktalı / boşluklu ad ("K.SYSTEMS GmbH") ile firma kodu ("KSYSTE"): harfler birleşik karşılaştırılır
    const tum = (s) => katla(s).replace(/[^A-Z]/g, '');
    const ta = tum(a);
    const tb = tum(b);
    if (ta.length >= 3 && tb.length >= 3 && (ta.startsWith(tb) || tb.startsWith(ta))) return true;
    return x.some((p) => y.some((q) => p.startsWith(q) || q.startsWith(p)));
  }

  /* ─── Karşılaştırma ─────────────────────────────────────── */

  const fmt = (n) => (Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : String(Math.round(n * 1000) / 1000).replace('.', ','));
  const yakin = (a, b, tol) => Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * tol + 1e-9;
  function birlesik(degerler) {
    return { min: Math.min(...degerler.map((d) => d.min)), max: Math.max(...degerler.map((d) => d.max)) };
  }
  function iliski(a, b, tol) {
    if (yakin(a.min, b.min, tol) && yakin(a.max, b.max, tol)) return 'ayni';
    const ortusur = a.min <= b.max * (1 + tol) + 1e-9 && b.min <= a.max * (1 + tol) + 1e-9;
    return ortusur ? 'ortusur' : 'ayrik';
  }
  /** Ayrık ama çok yakın (≤ %3): küçük fark (yuvarlama) */
  function kucukFark(a, b) {
    const x = (a.min + a.max) / 2;
    const y = (b.min + b.max) / 2;
    return Math.abs(x - y) <= Math.max(Math.abs(x), Math.abs(y)) * 0.03;
  }

  /** Olguları belgelere ayırır: [[belge, [olgu]]] (ilk görülme sırasıyla) */
  function belgeyeGore(olgular) {
    const m = new Map();
    for (const o of olgular) {
      if (!m.has(o.belge)) m.set(o.belge, []);
      m.get(o.belge).push(o);
    }
    return [...m];
  }
  /** Bulgunun kaydı; olgunun kendisi sayılmayan alanda (JSON çıktısına girmez, düzeltme değeri ondan okur) */
  const kayit = (o, ek) => {
    const k = Object.assign({ belge: o.belge, ham: o.ham, yer: o.yer }, o.kaynak ? { kaynak: o.kaynak } : null, ek || {});
    Object.defineProperty(k, 'olgu', { value: o, enumerable: false });
    return k;
  };
  const kayitlar = (liste) => liste.map((o) => kayit(o));

  function sayisalKonu(k, olgular) {
    const bulgular = [];
    const gruplar = belgeyeGore(olgular.filter((o) => o.degerler && o.degerler.length));
    if (k.tek) {
      // Belge içi: aynı belgede birbirini tutmayan iki değer
      for (const [, liste] of gruplar) {
        const ayrik = new Set();
        for (let i = 0; i < liste.length; i += 1) {
          for (let j = i + 1; j < liste.length; j += 1) {
            const a = birlesik(liste[i].degerler);
            const b = birlesik(liste[j].degerler);
            if (iliski(a, b, k.tol) === 'ayrik' && !kucukFark(a, b)) { ayrik.add(liste[i]); ayrik.add(liste[j]); }
          }
        }
        if (ayrik.size) {
          bulgular.push({ seviye: 'celiski', konu: k.id, baslik: `${k.ad}: aynı belgede iki farklı değer`,
            aciklama: 'Belge kendi içinde tutarsız.', kayitlar: kayitlar([...ayrik]), icBelge: true });
        }
      }
    }
    if (gruplar.length < 2) return bulgular;
    let ayrikVar = false;
    let hepsiKucuk = true;
    let ortusurVar = false;
    const sorunlu = new Set();
    for (let i = 0; i < gruplar.length; i += 1) {
      for (let j = i + 1; j < gruplar.length; j += 1) {
        const A = gruplar[i][1].flatMap((o) => o.degerler);
        const B = gruplar[j][1].flatMap((o) => o.degerler);
        let en = 'ayrik';
        let kucuk = false;
        if (k.tek) {
          // Belgede birden çok yerde yazıyorsa en çok örtüşen çift esas alınır
          for (const a of A) {
            for (const b of B) {
              const r = iliski(a, b, k.tol);
              if (r === 'ayni') en = 'ayni';
              else if (r === 'ortusur' && en !== 'ayni') en = 'ortusur';
              else if (r === 'ayrik' && kucukFark(a, b)) kucuk = true;
            }
          }
        } else {
          // Çok değerli (iki tank, iki pompa …): ortak bir değer yoksa çelişki
          const ortak = A.some((a) => B.some((b) => iliski(a, b, k.tol) !== 'ayrik'));
          en = ortak ? 'ayni' : 'ayrik';
          kucuk = A.some((a) => B.some((b) => kucukFark(a, b)));
        }
        if (en === 'ayrik') { ayrikVar = true; if (!kucuk) hepsiKucuk = false; sorunlu.add(i); sorunlu.add(j); }
        if (en === 'ortusur') ortusurVar = true;
      }
    }
    const hepsi = gruplar.flatMap(([, liste]) => liste);
    if (ayrikVar) {
      // Öbürlerinin çoğuyla uyuşmayan belge vurgulanır: çoğunluk değeri belli ise
      const ayrikBelgeler = new Set();
      if (gruplar.length >= 3) {
        gruplar.forEach(([b, liste], i) => {
          const A = liste.flatMap((o) => o.degerler);
          const uyan = gruplar.filter(([, l2], j) => j !== i && l2.flatMap((o) => o.degerler).some((y) => A.some((x) => iliski(x, y, k.tol) !== 'ayrik'))).length;
          if (!uyan) ayrikBelgeler.add(b);
        });
      }
      bulgular.push({
        seviye: hepsiKucuk ? 'fark' : 'celiski', konu: k.id, baslik: k.ad,
        aciklama: hepsiKucuk ? 'Değerler birbirine çok yakın ama aynı değil (yuvarlama ya da yazım farkı olabilir).' : 'Belgeler farklı değer veriyor.',
        kayitlar: hepsi.map((o) => kayit(o, ayrikBelgeler.has(o.belge) ? { ayrik: true } : null))
      });
    } else if (ortusurVar) {
      bulgular.push({ seviye: 'fark', konu: k.id, baslik: k.ad, aciklama: 'Değerler çelişmiyor ama aynı yazılmamış (biri aralık, öbürü tek değer).', kayitlar: kayitlar(hepsi) });
    }
    return bulgular;
  }

  function olcuKonusu(k, olgular) {
    const gruplar = belgeyeGore(olgular.filter((o) => o.boyutlar && o.boyutlar.length));
    if (gruplar.length < 2) return [];
    // Üç ölçünün kaçı öbür belgede de var (eksen sırası önemsiz, %1 tolerans)
    const eslesen = (a, b) => {
      const kalan = b.slice();
      let n = 0;
      for (const x of a) {
        const i = kalan.findIndex((y) => yakin(x, y, 0.01));
        if (i >= 0) { n += 1; kalan.splice(i, 1); }
      }
      return n;
    };
    let enKotu = 3;
    for (let i = 0; i < gruplar.length; i += 1) {
      for (let j = i + 1; j < gruplar.length; j += 1) {
        let iyi = 0;
        for (const a of gruplar[i][1].flatMap((o) => o.boyutlar)) for (const b of gruplar[j][1].flatMap((o) => o.boyutlar)) iyi = Math.max(iyi, eslesen(a, b));
        enKotu = Math.min(enKotu, iyi);
      }
    }
    if (enKotu === 3) return [];
    const seviye = enKotu === 2 ? 'fark' : 'celiski';
    return [{ seviye, konu: k.id, baslik: k.ad,
      aciklama: seviye === 'fark' ? 'Üç ölçünün biri farklı (çıkıntılar ya da kapak dahil edilmiş olabilir).' : 'Belgeler farklı dış ölçü veriyor.',
      kayitlar: kayitlar(gruplar.flatMap(([, l]) => l)) }];
  }

  function metinKonusu(k, olgular, esit, seviye) {
    const gruplar = belgeyeGore(olgular.filter((o) => o.metin));
    const out = [];
    // Belge içi: aynı belgede (ör. dosyanın içinde ve klasör adında) birbirini tutmayan yazımlar
    for (const [, l] of gruplar) {
      const ters = l.filter((o) => l.some((p) => p !== o && !esit(o.metin, p.metin)));
      if (ters.length) {
        out.push({ seviye: seviye || 'celiski', konu: k.id, baslik: `${k.ad}: aynı belgede iki farklı yazım`,
          aciklama: 'Belge kendi içinde tutarsız.', kayitlar: kayitlar(ters), icBelge: true });
      }
    }
    if (gruplar.length < 2) return out;
    return out.concat(metinKarsilastir(k, gruplar, esit, seviye));
  }

  function metinKarsilastir(k, gruplar, esit, seviye) {
    // Belgeler arası: her belgenin ilk (içeride yazan) değeri
    const tek = gruplar.map(([b, l]) => ({ b, metin: l[0].metin, olgu: l[0] }));
    let ters = false;
    for (let i = 0; i < tek.length; i += 1) for (let j = i + 1; j < tek.length; j += 1) if (!esit(tek[i].metin, tek[j].metin)) ters = true;
    if (!ters) return [];
    // Öbürlerinin hiçbiriyle uyuşmayan belgeler vurgulanır
    const uyumsuz = new Set(tek.filter((x) => !tek.some((y) => y !== x && esit(x.metin, y.metin))).map((x) => x.b));
    return [{ seviye: seviye || 'celiski', konu: k.id, baslik: k.ad, aciklama: 'Belgeler farklı bilgi veriyor.',
      kayitlar: tek.map((x) => kayit(x.olgu, uyumsuz.has(x.b) && uyumsuz.size < tek.length ? { ayrik: true } : null)) }];
  }

  /** Seri numarası: belgenin içinde yazan seri makinenin seri numarası olmalı */
  function seriKonusu(k, olgular, seri) {
    if (!seri) return [];
    const yanlis = olgular.filter((o) => o.metin && !sikistir(o.metin).includes(seri));
    if (!yanlis.length) return [];
    return [{ seviye: 'celiski', konu: k.id, baslik: 'Belgede başka seri numarası',
      aciklama: `Makinenin seri numarası ${seri}; bu belgelerin içinde farklı numara yazıyor (kopyalanan belgeden kalmış olabilir).`,
      kayitlar: yanlis.map((o) => kayit(o, { ayrik: true })) }];
  }

  /** Gürültü: beyan edilen değer (kılavuz, teknik veriler) ölçülen en yüksek değerden (risk analizi) düşük olmamalı, ondan farklı olmamalı */
  function gurultuKonusu(k, olgular) {
    const olcum = olgular.filter((o) => o.olcum && o.degerler && o.degerler.length);
    const beyan = olgular.filter((o) => !o.olcum && o.degerler && o.degerler.length);
    const out = [];
    if (olcum.length && beyan.length) {
      const enYuksek = Math.max(...olcum.flatMap((o) => o.degerler.map((d) => d.max)));
      const dusuk = beyan.filter((b) => birlesik(b.degerler).max + 0.05 < enYuksek);
      if (dusuk.length) {
        out.push({ seviye: 'celiski', konu: k.id, baslik: k.ad, aciklama: `Beyan edilen değer ölçülen en yüksek değerden (${fmt(enYuksek)} dB(A)) düşük.`,
          kayitlar: [...kayitlar(olcum), ...dusuk.map((o) => kayit(o, { ayrik: true }))] });
      }
      // Beyanda ölçülen değer (±1 dB) hiç geçmiyorsa fark: "72 – 78" ↔ ölçülen 72,9
      const farkli = beyan.filter((b) => !dusuk.includes(b) && !b.degerler.some((d) => Math.abs(d.max - enYuksek) <= 1));
      if (farkli.length) {
        out.push({ seviye: 'fark', konu: k.id, baslik: k.ad, aciklama: `Beyan edilen değer ölçülen en yüksek değerle (${fmt(enYuksek)} dB(A)) aynı değil.`,
          kayitlar: [...kayitlar(olcum), ...farkli.map((o) => kayit(o, { ayrik: true }))] });
      }
    } else if (beyan.length >= 2) {
      out.push(...sayisalKonu(Object.assign({}, k, { tek: true, tol: 0.005 }), beyan));
    }
    return out;
  }

  /** Rapor numaraları: atıflar (CE'deki LVD / risk analizi no, LVD'deki risk analizi no) raporun kendi numarasıyla aynı
      olmalı; numara makinenin seri numarasını taşımalı */
  function kodKonusu(k, olgular, seri) {
    const out = [];
    const no = (s) => sikistir(s).replace(/^(LVD|RA)/, '');
    const ayni = (a, b) => { const x = no(a); const y = no(b); return x === y || x.startsWith(y) || y.startsWith(x); };
    const kendi = olgular.filter((o) => o.metin && !o.atif);
    const atiflar = olgular.filter((o) => o.metin && o.atif);
    if (seri) {
      const yabanci = olgular.filter((o) => o.metin && !sikistir(o.metin).includes(seri));
      if (yabanci.length) {
        out.push({ seviye: 'celiski', konu: k.id, baslik: `${k.ad}: başka makineye ait`,
          aciklama: `Numara bu makinenin seri numarasını (${seri}) taşımıyor; programın varsayılan değeri ya da başka bir makinenin numarası kalmış olabilir.`,
          kayitlar: yabanci.map((o) => kayit(o, { ayrik: true })) });
      }
    }
    if (kendi.length) {
      const tutmayan = atiflar.filter((a) => !kendi.some((o) => ayni(a.metin, o.metin)) && (!seri || sikistir(a.metin).includes(seri)));
      if (tutmayan.length) {
        out.push({ seviye: 'celiski', konu: k.id, baslik: k.ad, aciklama: 'Atıf yapılan numara raporun kendi numarasıyla aynı değil.',
          kayitlar: [...kayitlar(kendi), ...tutmayan.map((o) => kayit(o, { ayrik: true }))] });
      }
    }
    return out;
  }

  /** Elektrik testleri: aynı ölçüm (aynı saatler) iki raporda farklı tarihle yazılmamalı */
  function testKonusu(k, olgular) {
    const liste = olgular.filter((o) => o.tarih);
    const out = [];
    for (let i = 0; i < liste.length; i += 1) {
      for (let j = i + 1; j < liste.length; j += 1) {
        const a = liste[i];
        const b = liste[j];
        if (a.belge === b.belge || a.tarih === b.tarih) continue;
        const ayniOlcum = (a.saat && b.saat && sikistir(a.saat) === sikistir(b.saat)) || (a.imza && b.imza && a.imza === b.imza);
        if (!ayniOlcum) continue;
        out.push({ seviye: 'celiski', konu: k.id, baslik: k.ad,
          aciklama: 'Ölçüm saatleri aynı, tarihleri farklı: ölçüm bir rapordan öbürüne aktarılmış ama tarih tutmuyor.', kayitlar: [kayit(a), kayit(b)] });
      }
    }
    return out;
  }

  /**
   * Parça görevlerini makinenin parça listelerinden (BOM, pano deposu: konu 'parcalistesi') düzeltir. Serbest metinde kodun
   * görevi tahmindir ("motor koruma kontağı ve sıcaklık sensörü (ETB30F06-5)"); kod listede varsa listedeki görev esas alınır.
   * Listede görevsiz bilinen parça (termokupl, röle …): görev etiketten geldiyse (kesin) korunur, metinden tahminse kod atılır.
   */
  function gorevleriDuzelt(olgular) {
    const kalemler = olgular.filter((o) => o.konu === 'parcalistesi').flatMap((o) => o.kalemler || []);
    if (!kalemler.length) return olgular;
    const bilinen = new Map();
    for (const k of kalemler) {
      for (const kod of k.kodlar || []) {
        if (!bilinen.has(kod)) bilinen.set(kod, new Set());
        bilinen.get(kod).add(k.gorev || '');
      }
    }
    const bul = (kod) => {
      if (bilinen.has(kod)) return bilinen.get(kod);
      if (kod.length < 5) return null;
      for (const [k, g] of bilinen) if (k.startsWith(kod) || kod.startsWith(k)) return g;
      return null;
    };
    const out = [];
    for (const o of olgular) {
      if (!o.konu.startsWith('parca:') || o.liste) { out.push(o); continue; }
      const kendi = o.konu.slice(6);
      const gruplar = new Map();
      for (const kod of o.kodlar || []) {
        const g = bul(kod);
        let hedef = kendi;
        if (g && !g.has(kendi)) {
          const dolu = [...g].filter(Boolean);
          hedef = dolu.length ? dolu[0] : o.kesin ? kendi : null;
        }
        if (!hedef) continue;
        if (!gruplar.has(hedef)) gruplar.set(hedef, []);
        gruplar.get(hedef).push(kod);
      }
      for (const [g, kodlar] of gruplar) out.push(Object.assign({}, o, { konu: `parca:${g}`, kodlar }));
    }
    return out;
  }

  /** Parçalar: bir belgenin bir görev için verdiği kodlar öbür belgelerin hiçbirinde yoksa (öbürleri de kod veriyorsa) çelişki.
      Kodu öbür belgenin metninde geçen ya da öbürünün kodu kendi metninde geçen belgeler uyuşur ("G9SP" ↔ "G9SP-N20S"). */
  function parcaKonulari(olgular) {
    const out = [];
    const gorevler = new Map();
    for (const o of olgular) {
      if (!o.konu.startsWith('parca:')) continue;
      const g = o.konu.slice(6);
      if (!gorevler.has(g)) gorevler.set(g, []);
      gorevler.get(g).push(o);
    }
    for (const [g, liste] of gorevler) {
      const belgeler = belgeyeGore(liste).map(([b, l]) => ({
        b, l, kodlar: [...new Set(l.flatMap((o) => o.kodlar || []))], metin: sikistir(l.map((o) => o.ham).join(' '))
      }));
      if (belgeler.length < 2) continue;
      const kodlu = belgeler.filter((x) => x.kodlar.length);
      const uyar = (x, y) => x.kodlar.some((k) => y.metin.includes(k)) || y.kodlar.some((k) => x.metin.includes(k));
      const ayrik = [];
      const benzer = [];
      for (const x of kodlu) {
        const kodluDiger = kodlu.filter((y) => y !== x);
        if (!kodluDiger.length) continue; // öbürleri kod vermiyor: karşılaştırılacak bir şey yok
        if (belgeler.some((y) => y !== x && uyar(x, y))) continue;
        for (const a of x.kodlar) for (const y of kodluDiger) for (const b of y.kodlar) if (benzerKod(a, b)) benzer.push(`${a} ↔ ${b}`);
        ayrik.push(x);
      }
      if (!ayrik.length) continue;
      const gorev = GOREV.get(g);
      const ad = gorev ? gorev.ad : g;
      const ayrikSet = new Set(ayrik.map((x) => x.b));
      const kayitlar2 = belgeler.flatMap((x) => x.l.map((o) => kayit(o, ayrikSet.has(x.b) && ayrikSet.size < belgeler.length ? { ayrik: true } : null)));
      // Tutmayan belgelerin hepsinin kodu bir başka belgede neredeyse aynı yazılmışsa yazım farkı
      const hepsiBenzer = ayrik.every((x) => x.kodlar.some((a) => kodlu.some((y) => y !== x && y.kodlar.some((b) => benzerKod(a, b)))));
      if (hepsiBenzer) {
        out.push({ seviye: 'fark', konu: `parca:${g}`, baslik: `${ad}: kod yazımı farklı`,
          aciklama: `Kodlar neredeyse aynı, bir iki karakter farklı (${[...new Set(benzer)].join(', ')}); yazım hatası olabilir.`, kayitlar: kayitlar2 });
      } else {
        out.push({ seviye: 'celiski', konu: `parca:${g}`, baslik: `${ad}: farklı parça`,
          aciklama: 'Aynı görev için belgeler farklı marka / model veriyor.', kayitlar: kayitlar2 });
      }
    }
    return out;
  }

  /** Stok kodu adetleri: aynı stok kodu iki listede (pano ↔ BOM) farklı adette */
  function stokKonusu(olgular) {
    const listeler = olgular.filter((o) => o.konu === 'stok' && o.stoklar && o.stoklar.size);
    const out = [];
    for (let i = 0; i < listeler.length; i += 1) {
      for (let j = i + 1; j < listeler.length; j += 1) {
        const A = listeler[i];
        const B = listeler[j];
        if (A.belge === B.belge) continue;
        const farklar = [];
        for (const [kod, a] of A.stoklar) {
          const b = B.stoklar.get(kod);
          if (b && a.adet !== b.adet) farklar.push({ kod, a, b });
        }
        if (!farklar.length) continue;
        out.push({
          seviye: 'celiski', konu: 'stok', baslik: 'Aynı stok kodu, farklı adet', aciklama: 'Aynı parça iki listede farklı sayıda.',
          kayitlar: [
            kayit(A, { ham: farklar.map((f) => `${f.kod} ${f.a.ad || f.b.ad || ''}: ${fmt(f.a.adet)} adet`).join(' · ') }),
            kayit(B, { ham: farklar.map((f) => `${f.kod} ${f.b.ad || f.a.ad || ''}: ${fmt(f.b.adet)} adet`).join(' · ') })
          ],
          ayrinti: farklar.map((f) => ({ kod: f.kod, ad: f.a.ad || f.b.ad || '', a: f.a.adet, b: f.b.adet }))
        });
      }
    }
    return out;
  }

  /** Makine kodları (ML): çizimlerdeki (P&ID, pnömatik) kodlar makine kaydında olmalı; kayıttaki kodlar en az bir çizimde */
  function mlKonusu(olgular) {
    const out = [];
    const kayitlar3 = olgular.filter((o) => o.konu === 'mlkod' && o.rol === 'kayit' && o.mlkodlar);
    const cizimler = olgular.filter((o) => o.konu === 'mlkod' && o.rol !== 'kayit' && o.mlkodlar && o.mlkodlar.size);
    if (!kayitlar3.length || !cizimler.length) return out;
    const kayitKodlari = new Set(kayitlar3.flatMap((o) => [...o.mlkodlar]));
    for (const c of cizimler) {
      const eksik = [...c.mlkodlar].filter((k) => !kayitKodlari.has(k)).sort();
      if (eksik.length) {
        out.push({ seviye: 'eksik', konu: 'mlkod', baslik: `${c.ad} kodları makine kaydında yok`, aciklama: eksik.join(', '),
          kayitlar: [kayit(c, { ham: eksik.join(', '), ayrik: true }), ...kayitlar3.map((o) => kayit(o))], kodlar: eksik });
      }
    }
    const cizimKodlari = new Set(cizimler.flatMap((o) => [...o.mlkodlar]));
    const cizilmemis = [...kayitKodlari].filter((k) => !cizimKodlari.has(k)).sort();
    if (cizilmemis.length) {
      out.push({ seviye: 'eksik', konu: 'mlkod', baslik: 'Makine kaydındaki kodlar çizimlerde yok', aciklama: cizilmemis.join(', '),
        kayitlar: [...kayitlar3.map((o) => kayit(o, { ham: cizilmemis.join(', '), ayrik: true })), ...cizimler.map((o) => kayit(o))], kodlar: cizilmemis });
    }
    return out;
  }

  /** Elektrik şemasındaki pano parçaları (sigorta, termik, kontaktör, sürücü) pano malzeme listesinde de olmalı.
      Listede bir karakter farklısı varsa yazım farkıdır. Ters yönü bakılmaz: şemada her parçanın kodu yazmaz. */
  function semaKonusu(olgular) {
    const out = [];
    const listeler = olgular.filter((o) => o.konu === 'parcalistesi' && /\|pano\|/.test(o.belge));
    const panoda = new Set(listeler.flatMap((o) => o.kalemler.flatMap((k) => k.kodlar || [])));
    if (!panoda.size) return out;
    for (const s of olgular.filter((o) => o.konu === 'semakod')) {
      const yazim = [];
      const yok = [];
      for (const [ham, sayfa] of s.semakodlar) {
        const kod = sikistir(ham);
        if ([...panoda].some((p) => p === kod || (Math.min(p.length, kod.length) >= 5 && (p.startsWith(kod) || kod.startsWith(p))))) continue;
        const yakin = [...panoda].filter((p) => benzerKod(kod, p));
        if (yakin.length) yazim.push(`${ham} (s. ${sayfa}) ↔ ${yakin.join(', ')}`); else yok.push(`${ham} (s. ${sayfa})`);
      }
      const ekle = (seviye, baslik, aciklama, l) => {
        if (l.length) out.push({ seviye, konu: 'semakod', baslik, aciklama, kayitlar: [kayit(s, { ham: l.join(' · '), ayrik: true }), ...listeler.map((o) => kayit(o))] });
      };
      ekle('fark', 'Şema ile pano listesinde benzer ama farklı parça kodu', 'Kodlar bir iki karakter farklı: yazım hatası ya da aynı ailenin başka parçası olabilir.', yazim);
      ekle('eksik', 'Şemadaki parça pano listesinde yok', 'Elektrik şemasında yazan parça kodu pano malzeme listesinde bulunamadı.', yok);
    }
    return out;
  }

  const SIRA = { celiski: 0, fark: 1, eksik: 2 };
  /**
   * Olgular → bulgular (önce çelişkiler). secenek.seri: makinenin seri numarası; secenek.bulgular: çıkarıcıların
   * belge içi bulguları (eklenir).
   */
  function karsilastir(olgular, secenek) {
    const seri = secenek && secenek.seri;
    const bulgular = [];
    for (const k of KONULAR) {
      const liste = olgular.filter((o) => o.konu === k.id);
      if (!liste.length) continue;
      if (k.tur === 'sayi') bulgular.push(...sayisalKonu(k, liste));
      else if (k.tur === 'olcu') bulgular.push(...olcuKonusu(k, liste));
      else if (k.tur === 'model') bulgular.push(...metinKonusu(k, liste, modelUyumlu));
      else if (k.tur === 'firma') bulgular.push(...metinKonusu(k, liste, firmaUyumlu));
      else if (k.tur === 'metin') bulgular.push(...metinKonusu(k, liste, (a, b) => sikistir(a) === sikistir(b)));
      else if (k.tur === 'seri') bulgular.push(...seriKonusu(k, liste, seri));
      else if (k.tur === 'gurultu') bulgular.push(...gurultuKonusu(k, liste));
      else if (k.tur === 'kod') bulgular.push(...kodKonusu(k, liste, seri));
      else if (k.tur === 'test') bulgular.push(...testKonusu(k, liste));
    }
    bulgular.push(...parcaKonulari(gorevleriDuzelt(olgular)), ...stokKonusu(olgular), ...mlKonusu(olgular), ...semaKonusu(olgular));
    if (secenek && secenek.bulgular) bulgular.push(...secenek.bulgular);
    return bulgular.map((b, i) => [b, i]).sort((x, y) => SIRA[x[0].seviye] - SIRA[y[0].seviye] || x[1] - y[1]).map(([b]) => b);
  }

  /* ─── Makine künyesi ──────────────────────────────────────
     Makinenin ana bilgileri tek yerde: her konuda değer sahibinden (SAHIPLER; sahibinde yoksa kılavuz dışındaki ilk
     belgeden), kaç belgenin söylediği ve çelişki / fark. Yeni değer üretmez: denetimin olgularından okunur.
     Kullanan: makine sayfası (künye), araclar/kilavuz.mjs. */
  const KUNYE = [
    { ad: 'Kimlik', konular: ['seri', 'model', 'musteri', 'yil'] },
    { ad: 'Elektrik', konular: ['gerilim', 'frekans', 'faz', 'guc', 'akim-anma', 'akim-nominal', 'ana-salter', 'kumanda', 'ip', 'kisa-devre'] },
    { ad: 'Tesisat ve boyut', konular: ['hava', 'olcu', 'agirlik', 'yuk'] },
    { ad: 'Proses', konular: ['tank', 'isitici', 'pompa', 'sicaklik'] },
    { ad: 'Ölçüm ve belgeler', konular: ['gurultu', 'test-tarihi', 'lvd-no', 'ra-no'] }
  ];
  const KUNYE_BIRIMI = { yıl: '', faz: ' faz', gurultu: ' dB(A)' };

  /** Olgunun künyedeki yazımı: tek değerli sayı birimiyle, ölçü L × W × H, tarih gg.aa.yyyy; öbürleri belgedeki gibi */
  function degerYazimi(k, o) {
    if (k.tur === 'olcu' && Array.isArray(o.boyutlar) && o.boyutlar.length) return `${o.boyutlar[0].map(fmt).join(' × ')} mm`;
    if (k.tur === 'test' && o.tarih) return `${o.tarih.split('-').reverse().join('.')}${o.saat ? ` · ${o.saat}` : ''}`;
    if ((k.tur === 'sayi' && k.tek) || k.tur === 'gurultu') {
      const d = Array.isArray(o.degerler) && o.degerler.length ? birlesik(o.degerler) : null;
      if (d) {
        const birim = k.tur === 'gurultu' ? KUNYE_BIRIMI.gurultu : k.birim in KUNYE_BIRIMI ? KUNYE_BIRIMI[k.birim] : ` ${k.birim}`;
        return `${d.min === d.max ? fmt(d.min) : `${fmt(d.min)} – ${fmt(d.max)}`}${birim}`;
      }
    }
    const ham = bosluk(o.metin || o.ham);
    if (k.tur === 'sayi' && k.birim) {
      // Birimi anahtarda kalan değer ("Tank kapasitesi (L): 350")
      if (/^[\d.,\s–-]+$/.test(ham)) return `${ham} ${k.birim}`;
      // Serbest metin paragrafı (risk analizindeki açıklama): yalnız değerler
      if (ham.length > 120 && Array.isArray(o.degerler) && o.degerler.length) {
        const yazim = [...new Set(o.degerler.map((d) => (d.min === d.max ? fmt(d.min) : `${fmt(d.min)} – ${fmt(d.max)}`)))];
        return `${yazim.join(' · ')} ${k.birim}`;
      }
    }
    return ham;
  }

  /**
   * @param olgular denetimin olguları · bulgular karsilastir() sonucu · belgeler makinenin belgeleri ({ id, tur })
   * @param makine { seri, model, firma, musteri, kayit, kayitBelgesi } (makine sayfasının makinesi; kimlikte önce bunlar)
   * @returns [{ ad, satirlar: [{ konu, ad, deger, kaynak: { belge, tur, yer, ham, sahip } | null, belgeSayisi, durum, bulgu }] }]
   *   belgeSayisi: değeri yazan belgeler (makine kaydı belge sayılmaz)
   *   durum: celiski | fark | tamam (en az iki belge, çelişki yok) | tek (yalnız bir belgede) | yok
   */
  function kunye(olgular, bulgular, belgeler, makine) {
    const ana = (id) => String(id).split('::')[0];
    const turler = new Map((belgeler || []).map((b) => [b.id, b.tur]));
    const kayitDosyasi = (makine && makine.kayitBelgesi) || null;
    if (kayitDosyasi) turler.set(kayitDosyasi.id, kayitDosyasi.tur);
    const turu = (o) => turler.get(ana(o.belge));
    const kimlik = { seri: makine && makine.seri, model: makine && makine.model, musteri: makine && (makine.musteri || makine.firma) };
    const gruplar = KUNYE.map((g) => ({
      ad: g.ad,
      satirlar: g.konular.map((id) => {
        const k = KONU.get(id);
        const liste = (olgular || []).filter((o) => o.konu === id && turu(o));
        const kaynakSayisi = new Set(liste.map((o) => ana(o.belge))).size;
        const belgeSayisi = kaynakSayisi - (kayitDosyasi && liste.some((o) => o.belge === kayitDosyasi.id) ? 1 : 0);
        const bulgu = (bulgular || []).find((b) => b.konu === id && b.seviye === 'celiski') || (bulgular || []).find((b) => b.konu === id && b.seviye === 'fark') || null;
        let secilen = null;
        let sahip = false;
        for (const t of sahipleri(id)) {
          secilen = liste.find((o) => turu(o) === t) || null;
          if (secilen) {
            sahip = true;
            break;
          }
        }
        if (!secilen) secilen = liste.find((o) => turu(o) !== 'kilavuz') || liste[0] || null;
        const deger = kimlik[id] || (secilen ? degerYazimi(k, secilen) : '');
        return {
          konu: id, ad: k.ad, deger,
          kaynak: secilen ? { belge: ana(secilen.belge), tur: turu(secilen), yer: secilen.yer, ham: secilen.ham, sahip } : null,
          belgeSayisi, bulgu,
          durum: bulgu ? bulgu.seviye : kaynakSayisi > 1 ? 'tamam' : kaynakSayisi === 1 ? 'tek' : 'yok'
        };
      })
    }));
    // Kaydın belgelerde karşılaştırılmayan alanları
    if (kayitDosyasi && makine.kayit) {
      const ek = (konu, ad, deger) => {
        if (deger) gruplar[0].satirlar.push({ konu, ad, deger, kaynak: { belge: kayitDosyasi.id, tur: kayitDosyasi.tur, yer: ad, ham: deger, sahip: true }, belgeSayisi: 0, bulgu: null, durum: 'tek' });
      };
      ek('tam-ad', 'Makine adı', makine.kayit.tamAd);
      ek('firma-kodu', 'Firma kodu', makine.kayit.firma);
      ek('teslim', 'Teslim tarihi', String(makine.kayit.teslim || '').split('-').reverse().join('.'));
    }
    return gruplar;
  }

  return {
    KUNYE, kunye, degerYazimi,
    bosluk, htmlsiz, katla, sikistir, sade, tr, sayi, olculer, boyutlar, faz, ipBul, yilBul, tarihBul, birimCoz,
    // Düzeltme (kabuk/duzelt-cekirdek.js) değerin satırdaki yerini aynı kalıplarla bulur
    KALIP: { SAYI, BIRIM_YAZIMI, ARALIK }, KONU_BIRIMI,
    KONULAR, KONU, SAHIPLER, sahipleri, ETIKETLER, etiketKonulari, etiketBirimi, etiketOlgulari,
    GOREVLER, GOREV, gorevBul, parcaKodlari, kodMu, uzaklik, benzerKod, modelOzu, modelUyumlu, firmaUyumlu,
    birlesik, gorevleriDuzelt, karsilastir, fmt
  };
});
