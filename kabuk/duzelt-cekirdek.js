/* DOCX tutarlılık denetimi: düzeltme çekirdeği. Bulgunun kayıtlarının belgedeki yerini bulur (karşılaştırma ekranında
   işaretlenir) ve seçilen doğru değere göre öbür belgelerdeki değişiklikleri hazırlar. Dosyaya erişmez: metin verilir,
   değişiklik (dosya, başlangıç, bitiş, eski, yeni) döner. Tarayıcıya bağlı değildir; Node testi aynı kodu çalıştırır
   (araclar/duzelt-test.js).

   Kaydın yeri (kayit.kaynak, kabuk/denetim-belgeler.js yazar): { dosya, satir?, satirlar?, json?, jsonlar?, ek?, ara?, klasor?, ayri? }
   Değer (seçenek): { tur: 'sayi', min, max } (konunun temel biriminde) · { tur: 'olcu', boyut: [a, b, c] } (mm)
     · { tur: 'metin', metin } · { tur: 'kod', kod } (üretici parça kodu, yazıldığı gibi) · { tur: 'tarih', tarih: 'yyyy-aa-gg' }
     · { tur: 'stok', belge } (stok adetlerinde doğru liste)
   Değişiklik metnin kendisinde yapılır (satır sonları, girinti, JSON biçimi korunur); JSON dosyası değişince yeniden okunarak
   denetlenir. Belgeye göre yazım: hedefin birimi ("0,5 MPa" → "0,6 MPa"), ondalık ayırıcısı (EN satırında nokta) korunur. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./denetim-cekirdek.js'));
  else root.DocxDuzeltCekirdek = factory(root.DocxDenetimCekirdek);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const { SAYI, BIRIM_YAZIMI, ARALIK } = C.KALIP;

  /* ─── Satırlar ──────────────────────────────────────────── */

  /** Satır başları (0'dan): satır n (1'den) → [baslar[n-1], satır sonu) */
  function satirBaslari(metin) {
    const s = String(metin || '');
    const out = [0];
    for (let i = 0; i < s.length; i += 1) if (s.charCodeAt(i) === 10) out.push(i + 1);
    return out;
  }

  /** Satırın metindeki aralığı (satır sonu karakterleri hariç); yoksa null */
  function satirAraligi(metin, n, baslar) {
    const b = baslar || satirBaslari(metin);
    if (!(n >= 1 && n <= b.length)) return null;
    const bas = b[n - 1];
    let son = n < b.length ? b[n] - 1 : metin.length;
    if (son > bas && metin.charCodeAt(son - 1) === 13) son -= 1;
    return { bas, son };
  }

  /** Konumun satırı (1'den) */
  function satirNo(baslar, konum) {
    let a = 0;
    let z = baslar.length - 1;
    while (a < z) {
      const o = (a + z + 1) >> 1;
      if (baslar[o] <= konum) a = o; else z = o - 1;
    }
    return a + 1;
  }

  /* ─── JSON: değerlerin metindeki yerleri ────────────────── */

  /**
   * JSON metnindeki bütün değerlerin yeri: [{ yol: [...], bas, son, tur: 'nesne' | 'dizi' | 'metin' | 'sayi' | 'sabit' }]
   * (yol kökten; dizi elemanı sayı). Bozuk JSON'da null.
   */
  function jsonTara(metin) {
    const s = String(metin || '');
    let i = s.charCodeAt(0) === 0xfeff ? 1 : 0;
    const out = [];
    const bosluk = () => { while (i < s.length && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i += 1; };
    const hata = () => { throw new Error('json'); };
    function metinOku() {
      const bas = i;
      i += 1;
      while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1;
      if (i >= s.length) hata();
      i += 1;
      return [bas, i];
    }
    function deger(yol) {
      bosluk();
      const bas = i;
      const c = s[i];
      if (c === '{') {
        i += 1;
        bosluk();
        if (s[i] === '}') i += 1;
        else {
          for (;;) {
            bosluk();
            if (s[i] !== '"') hata();
            const [kb, ks] = metinOku();
            const anahtar = JSON.parse(s.slice(kb, ks));
            bosluk();
            if (s[i] !== ':') hata();
            i += 1;
            deger([...yol, anahtar]);
            bosluk();
            if (s[i] === ',') { i += 1; continue; }
            if (s[i] === '}') { i += 1; break; }
            hata();
          }
        }
        out.push({ yol, bas, son: i, tur: 'nesne' });
        return;
      }
      if (c === '[') {
        i += 1;
        bosluk();
        let k = 0;
        if (s[i] === ']') i += 1;
        else {
          for (;;) {
            deger([...yol, k]);
            k += 1;
            bosluk();
            if (s[i] === ',') { i += 1; continue; }
            if (s[i] === ']') { i += 1; break; }
            hata();
          }
        }
        out.push({ yol, bas, son: i, tur: 'dizi' });
        return;
      }
      if (c === '"') {
        const [b, e] = metinOku();
        out.push({ yol, bas: b, son: e, tur: 'metin' });
        return;
      }
      while (i < s.length && !/[\s,\]}]/.test(s[i])) i += 1;
      if (i === bas) hata();
      out.push({ yol, bas, son: i, tur: /^[-0-9]/.test(s[bas]) ? 'sayi' : 'sabit' });
    }
    try {
      deger([]);
      bosluk();
      if (i < s.length) return null;
      return out;
    } catch (e) {
      return null;
    }
  }

  const ayniYol = (a, b) => a.length === b.length && a.every((x, i) => String(x) === String(b[i]));
  const yolAltinda = (yol, ust) => yol.length >= ust.length && ust.every((x, i) => String(x) === String(yol[i]));

  /** Yoldaki değerin yeri; yoksa null */
  function jsonYeri(metin, yol, tarama) {
    const t = tarama || jsonTara(metin);
    return (t && t.find((x) => ayniYol(x.yol, yol))) || null;
  }

  /* ─── Değer bölgesi: satırda değerin yazılabileceği kısım ── */

  /** Satırın dili: md çeviri satırı ("| en: …", "- de: …"), DATA çevirisi ("@en …") */
  function satirDili(satir) {
    const s = String(satir || '');
    let m = s.match(/^\s*@([a-z]{2})\s/i);
    if (m) return m[1].toLowerCase();
    m = s.match(/^\s*(?:\|\s*|[-*+]\s+)?(en|de|tr)\s*:/i);
    if (m && (/^\s*\|/.test(s) ? s.split('|').slice(1, -1).filter((h) => h.trim()).every((h) => /^\s*(en|de|tr)\s*:/i.test(h)) : true)) return m[1].toLowerCase();
    return 'tr';
  }

  /**
   * Değer aranacak kısım: aynı uzunlukta metin, değer dışı yerler boşlukla örtülür (konumlar aynı kalır).
   * md tablo satırında ilk hücre (etiket), "anahtar: değer" satırında anahtar, HTML'de etiketler (<…>) örtülür.
   */
  function degerBolgesi(satir) {
    const s = String(satir || '');
    const ort = (a, b) => ' '.repeat(Math.max(0, b - a));
    if (/^\s*\|/.test(s)) {
      const ilk = s.indexOf('|');
      let ikinci = ilk + 1;
      while (ikinci < s.length && !(s[ikinci] === '|' && s[ikinci - 1] !== '\\')) ikinci += 1;
      // Tek hücreli satır: hepsi değer
      if (ikinci >= s.length) return s;
      // Hücre içindeki çeviri öneki ("en: ") de örtülür
      let rest = s.slice(ikinci);
      rest = rest.replace(/\|(\s*)(en|de|tr)(\s*:\s?)/gi, (t) => `|${ort(1, t.length)}`);
      return ort(0, ikinci) + rest;
    }
    if (/</.test(s) && />/.test(s)) return s.replace(/<[^>]*>/g, (t) => ort(0, t.length));
    const kv = s.match(/^(\s*(?:@[a-z]{2}\s+|[-*+]\s+(?:\[[^\]]{1,8}\]\s+)?)?[^:|<>[\]]{1,80}?:\s?)/i);
    if (kv && !/^\s*(https?|file)\s*:/i.test(kv[1])) return ort(0, kv[1].length) + s.slice(kv[1].length);
    return s;
  }

  /* ─── Sayı yazımı ────────────────────────────────────────── */

  /** Sayının yazıldığı ondalık ayırıcı: "0,5" → ',' · "0.5" → '.' · "1.500" (binlik) → null */
  function ondalikOf(yazim) {
    const t = String(yazim || '');
    if (/\d,\d/.test(t)) return ',';
    if (/\d\.\d{1,2}(?!\d)/.test(t) || /\d\.\d{4,}/.test(t)) return '.';
    return null;
  }
  /** Sayıyı yazar: en çok 3 ondalık, sondaki sıfırlar atılır; ondalık ayırıcı verilir (binlik ayırıcı yok) */
  function sayiYaz(n, ondalik) {
    const r = Math.round(n * 1000) / 1000;
    const t = Number.isInteger(r) ? String(r) : String(r);
    return ondalik === '.' ? t : t.replace('.', ',');
  }

  /* ─── Değerin satırdaki yeri ─────────────────────────────── */

  const OLCU_RX = new RegExp(String.raw`(?<![A-Za-z0-9.,])([+-]?(?:${SAYI}))(?:(${ARALIK})([+-]?(?:${SAYI})))?(\s*)(${BIRIM_YAZIMI})(?![A-Za-z0-9²³])`, 'g');
  const YALIN_RX = new RegExp(String.raw`(?<![A-Za-z0-9.,])([+-]?(?:${SAYI}))(?:(${ARALIK})([+-]?(?:${SAYI})))?(?![A-Za-z0-9])`, 'g');
  const BOYUT_RX = new RegExp(String.raw`(?<![A-Za-z0-9.,])(${SAYI})(\s*[×xX*]\s*)(${SAYI})(\s*[×xX*]\s*)(${SAYI})(?:(\s*)(mm|cm|m)\b)?`, 'g');
  const TARIH_RX = /\b(\d{1,2})([./])(\d{1,2})\2(\d{4})\b|\b(\d{4})-(\d{2})-(\d{2})\b/g;

  /** Satırdaki birimli değerler: [{ bas, son, tur, carpan, min, max, aralik, ayrac, bosluk, birim, yazim }] */
  function olcuYerleri(bolge) {
    const out = [];
    const rx = new RegExp(OLCU_RX.source, 'g');
    let m;
    while ((m = rx.exec(bolge))) {
      const b = C.birimCoz(m[5]);
      const a = C.sayi(m[1]);
      const c = m[3] != null ? C.sayi(m[3]) : a;
      if (!b || a == null || c == null) continue;
      out.push({ bas: m.index, son: m.index + m[0].length, tur: b.tur, carpan: b.carpan, min: Math.min(a, c) * b.carpan, max: Math.max(a, c) * b.carpan,
        aralik: m[3] != null, ayrac: m[2] || '', bosluk: m[4] || '', birim: m[5], yazim: m[1] + (m[3] || '') });
    }
    return out;
  }

  /** Birimsiz sayılar (etikette birim yazan DATA satırı, JSON sayısı): [{ bas, son, min, max, aralik, ayrac, yazim }] */
  function yalinYerleri(bolge) {
    const out = [];
    const rx = new RegExp(YALIN_RX.source, 'g');
    let m;
    while ((m = rx.exec(bolge))) {
      const a = C.sayi(m[1]);
      const c = m[3] != null ? C.sayi(m[3]) : a;
      if (a == null || c == null) continue;
      out.push({ bas: m.index, son: m.index + m[0].length, min: Math.min(a, c), max: Math.max(a, c), aralik: m[3] != null, ayrac: m[2] || '', yazim: m[1] + (m[3] || '') });
    }
    return out;
  }

  const esitSayi = (a, b) => Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-6 + 1e-9;

  /** Konunun türü (bulgu.konu → 'sayi' | 'olcu' | 'metin' | 'seri' | 'kod' | 'tarih' | 'parca' | 'stok' | null) */
  function konuTuru(konu) {
    const k = String(konu || '');
    if (k.startsWith('parca:')) return 'parca';
    if (k === 'stok') return 'stok';
    const t = C.KONU.get(k);
    if (!t) return null;
    if (t.tur === 'sayi' || t.tur === 'gurultu') return 'sayi';
    if (t.tur === 'olcu') return 'olcu';
    if (t.tur === 'test') return 'tarih';
    if (t.tur === 'seri') return 'seri';
    if (t.tur === 'kod') return 'kod';
    return 'metin'; // model, firma, ip
  }

  /** Kaydın değeri (seçenek olarak): olgudan; belirsizse null (birden çok değer, birden çok kod) */
  function kayitDegeri(konu, kayit) {
    const o = kayit && kayit.olgu;
    if (!o) return null;
    const tur = konuTuru(konu);
    if (tur === 'sayi') {
      const d = o.degerler || [];
      if (o.olcum && d.length) { const max = Math.max(...d.map((x) => x.max)); return { tur: 'sayi', min: max, max }; }
      // Birden çok değer ("2 × 8,25 kW = 16,5 kW", iki tank): hangisinin esas olduğu belirsiz, seçenek olmaz
      const ilk = d[0];
      if (!ilk || d.some((x) => !esitSayi(x.min, ilk.min) || !esitSayi(x.max, ilk.max))) return null;
      return { tur: 'sayi', min: ilk.min, max: ilk.max };
    }
    if (tur === 'olcu') return o.boyutlar && o.boyutlar[0] ? { tur: 'olcu', boyut: o.boyutlar[0].slice() } : null;
    if (tur === 'tarih') return o.tarih ? { tur: 'tarih', tarih: o.tarih } : null;
    if (tur === 'parca') {
      if (!o.kodlar || o.kodlar.length !== 1) return null;
      const ham = String(o.ham || '');
      const y = kodYerleri(ham, o.kodlar[0])[0];
      return { tur: 'kod', kod: y ? ham.slice(y.bas, y.son) : o.kodlar[0], sikisik: o.kodlar[0] };
    }
    if (tur === 'metin' || tur === 'seri' || tur === 'kod') return o.metin ? { tur: 'metin', metin: String(o.metin) } : null;
    return null;
  }

  /** İki değer aynı mı (seçenekleri gruplamak için) */
  function ayniDeger(a, b) {
    if (!a || !b || a.tur !== b.tur) return false;
    if (a.tur === 'sayi') return esitSayi(a.min, b.min) && esitSayi(a.max, b.max);
    if (a.tur === 'olcu') return a.boyut.length === b.boyut.length && a.boyut.slice().sort((x, y) => x - y).every((x, i) => esitSayi(x, b.boyut.slice().sort((p, q) => p - q)[i]));
    if (a.tur === 'tarih') return a.tarih === b.tarih;
    if (a.tur === 'kod') return C.sikistir(a.kod) === C.sikistir(b.kod);
    if (a.tur === 'metin') return C.sikistir(a.metin) === C.sikistir(b.metin);
    return false;
  }

  /** Değerin ekranda yazımı: "380–415 V", "2300 × 2000 × 2520 mm", "04.11.2026" */
  function degerYazisi(konu, d) {
    if (!d) return '';
    if (d.tur === 'sayi') {
      const birim = konu === 'yil' ? '' : C.KONU_BIRIMI[konu] || (C.KONU.get(konu) || {}).birim || '';
      const n = esitSayi(d.min, d.max) ? C.fmt(d.min) : `${C.fmt(d.min)}–${C.fmt(d.max)}`;
      return birim && birim !== 'faz' ? `${n} ${birim}` : n;
    }
    if (d.tur === 'olcu') return `${d.boyut.map(C.fmt).join(' × ')} mm`;
    if (d.tur === 'tarih') { const [y, a, g] = d.tarih.split('-'); return `${g}.${a}.${y}`; }
    if (d.tur === 'kod') return d.kod;
    if (d.tur === 'metin') return d.metin;
    return '';
  }

  /** Elle yazılan değer → değer (konuya göre); okunamazsa null */
  function degerOku(konu, metin) {
    const t = String(metin || '').trim();
    if (!t) return null;
    const tur = konuTuru(konu);
    if (tur === 'sayi') {
      const temel = C.KONU_BIRIMI[konu];
      let v = temel ? C.olculer(t, temel).filter((x) => x.tur === temel) : [];
      if (!v.length) {
        const y = yalinYerleri(t);
        if (y.length === 1) v = [y[0]];
      }
      return v.length ? { tur: 'sayi', min: v[0].min, max: v[0].max } : null;
    }
    if (tur === 'olcu') { const b = C.boyutlar(t, 'mm'); return b.length ? { tur: 'olcu', boyut: b[0] } : null; }
    if (tur === 'tarih') { const d = C.tarihBul(t); return d ? { tur: 'tarih', tarih: d } : null; }
    if (tur === 'parca') return { tur: 'kod', kod: t, sikisik: C.sikistir(t) };
    return { tur: 'metin', metin: t };
  }

  const kacis = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** Sıkıştırılmış kodun ("DS1A3012") metindeki yazımları ("DS1 A3 012", "ds1-a3-012") */
  function kodYerleri(metin, kod) {
    const k = C.sikistir(kod);
    if (!k) return [];
    const rx = new RegExp(`(?<![A-Za-z0-9])${[...k].map(kacis).join('[\\s\\-./]?')}(?![A-Za-z0-9])`, 'gi');
    const out = [];
    let m;
    while ((m = rx.exec(metin))) out.push({ bas: m.index, son: m.index + m[0].length });
    return out;
  }

  /** Metin değerinin yazımları: önce birebir, sonra büyük / küçük harf ve boşluk farkıyla */
  function metinYerleri(metin, aranan) {
    const a = String(aranan || '').trim();
    if (!a) return [];
    const out = [];
    let i = metin.indexOf(a);
    while (i >= 0) { out.push({ bas: i, son: i + a.length }); i = metin.indexOf(a, i + a.length); }
    if (out.length) return out;
    const rx = new RegExp(a.split(/\s+/).map(kacis).join('\\s+'), 'gi');
    let m;
    while ((m = rx.exec(metin))) out.push({ bas: m.index, son: m.index + m[0].length });
    return out;
  }

  /**
   * Kaydın değerinin bir metin parçasındaki yerleri (o kaydın kendi değerine göre).
   * parca: satır ya da JSON metni (çözülmüş) · secenek.yalin: birimsiz sayılar da aranır (DATA etiketinde birim, JSON sayısı)
   * @returns [{ bas, son, olcu? }]
   */
  function degerYerleri(konu, kayit, parca, secenek) {
    const o = kayit && kayit.olgu;
    if (!o) return [];
    const tur = konuTuru(konu);
    const bolge = secenek && secenek.bolgesiz ? String(parca) : degerBolgesi(parca);
    if (tur === 'sayi') {
      if (konu === 'yil') {
        const out = [];
        const rx = /(?<!\d)(19[89]\d|20\d{2})(?!\d)/g;
        let m;
        while ((m = rx.exec(bolge))) if (o.degerler && o.degerler.some((d) => esitSayi(d.min, Number(m[1])))) out.push({ bas: m.index, son: m.index + 4 });
        return out;
      }
      if (konu === 'faz') return [];
      const temel = C.KONU_BIRIMI[konu];
      const degerler = o.degerler || [];
      const uyar = (x) => degerler.some((d) => esitSayi(d.min, x.min) && esitSayi(d.max, x.max));
      // tam: yalnız değeri birebir tutan yazım (parça kaleminin alanları, ek yerler); değilse tek aday kabul edilir
      const tam = !!(secenek && secenek.tam);
      let adaylar = olcuYerleri(bolge).filter((x) => x.tur === temel && (konu !== 'gerilim' || x.max >= 100));
      let uyan = adaylar.filter(uyar);
      if (!uyan.length && adaylar.length === 1 && !tam) uyan = adaylar;
      if (!uyan.length && !tam && (!adaylar.length || (secenek && secenek.yalin))) {
        adaylar = yalinYerleri(bolge).map((x) => Object.assign(x, { yalin: true }));
        uyan = adaylar.filter(uyar);
        if (!uyan.length && adaylar.length === 1 && secenek && secenek.yalin) uyan = adaylar;
      }
      return uyan.map((x) => ({ bas: x.bas, son: x.son, olcu: x }));
    }
    if (tur === 'olcu') {
      const out = [];
      const rx = new RegExp(BOYUT_RX.source, 'g');
      let m;
      while ((m = rx.exec(bolge))) {
        const k = m[7] === 'cm' ? 10 : m[7] === 'm' ? 1000 : 1;
        const v = [m[1], m[3], m[5]].map((x) => C.sayi(x) * k);
        const uyar = (o.boyutlar || []).some((b) => ayniDeger({ tur: 'olcu', boyut: b }, { tur: 'olcu', boyut: v }));
        if (uyar) out.push({ bas: m.index, son: m.index + m[0].length, boyut: { m, k } });
      }
      return out;
    }
    if (tur === 'tarih') {
      const out = [];
      const rx = new RegExp(TARIH_RX.source, 'g');
      let m;
      while ((m = rx.exec(bolge))) {
        const d = m[4] ? `${m[4]}-${m[3].padStart(2, '0')}-${m[1].padStart(2, '0')}` : `${m[5]}-${m[6]}-${m[7]}`;
        if (d === o.tarih) out.push({ bas: m.index, son: m.index + m[0].length, tarih: { iso: !m[4], ayrac: m[2] || '.', sifir: m[1] && m[1].length === 2 } });
      }
      return out;
    }
    if (tur === 'parca') return (o.kodlar || []).flatMap((k) => kodYerleri(bolge, k));
    if (tur === 'seri') {
      const seriler = String(o.metin || '').match(/\d{7}/g) || [];
      const out = [];
      const rx = /(?<!\d)\d{7}(?!\d)/g;
      let m;
      while ((m = rx.exec(bolge))) if (seriler.includes(m[0])) out.push({ bas: m.index, son: m.index + 7 });
      return out;
    }
    if (tur === 'metin' || tur === 'kod') {
      if (konu === 'ip') {
        const out = [];
        const rx = /\bIP\s?\d{2}\b/gi;
        let m;
        while ((m = rx.exec(bolge))) if (C.sikistir(m[0]) === C.sikistir(o.metin)) out.push({ bas: m.index, son: m.index + m[0].length });
        return out;
      }
      return metinYerleri(bolge, o.metin);
    }
    return [];
  }

  /* ─── Yeni değerin yazımı ───────────────────────────────── */

  /** Seçilen değerin hedefteki yazımı (hedefin birimi, aralık ayracı, ondalık ayırıcısı ve dili korunur); yazılamazsa null */
  function yeniYazim(konu, yer, eski, dogru, dil) {
    if (!dogru) return null;
    if (dogru.tur === 'sayi') {
      if (konu === 'yil') return esitSayi(dogru.min, dogru.max) ? String(Math.round(dogru.min)) : null;
      const x = yer.olcu;
      if (!x) return null;
      const ondalik = ondalikOf(x.yazim) || (dil === 'en' ? '.' : ',');
      const carpan = x.yalin ? 1 : x.carpan;
      const n = (v) => sayiYaz(v / carpan, ondalik);
      const aralik = !esitSayi(dogru.min, dogru.max);
      const ayrac = x.ayrac && !/ile/.test(x.ayrac) ? x.ayrac : '–';
      const sayilar = aralik ? `${n(dogru.min)}${ayrac}${n(dogru.max)}` : n(dogru.min);
      return x.yalin ? sayilar : `${sayilar}${x.bosluk}${x.birim}`;
    }
    if (dogru.tur === 'olcu') {
      const { m, k } = yer.boyut;
      const ondalik = ondalikOf(m[1] + m[3] + m[5]) || (dil === 'en' ? '.' : ',');
      const v = dogru.boyut.map((x) => sayiYaz(x / k, ondalik));
      return `${v[0]}${m[2]}${v[1]}${m[4]}${v[2]}${m[7] ? `${m[6]}${m[7]}` : ''}`;
    }
    if (dogru.tur === 'tarih') {
      const [y, a, g] = dogru.tarih.split('-');
      const t = yer.tarih || {};
      if (t.iso) return dogru.tarih;
      return `${t.sifir === false ? String(Number(g)) : g}${t.ayrac || '.'}${a}${t.ayrac || '.'}${y}`;
    }
    if (dogru.tur === 'kod') return dogru.kod;
    if (dogru.tur === 'metin') {
      // Seri numarası: yalnız 7 hane değişir ("SN 7654321" → "SN 1234567")
      if (konuTuru(konu) === 'seri') { const s = String(dogru.metin).match(/\d{7}/); return s ? s[0] : null; }
      return dogru.metin;
    }
    return null;
  }

  /* ─── Seçenekler ─────────────────────────────────────────── */

  /**
   * Bulgunun düzeltme seçenekleri: kayıtların farklı değerleri. [{ deger, yazi, kayitlar: [kayıt sırası], cogunluk }]
   * secenek.seri: makinenin seri numarası (seri ve rapor numarası bulgularında önerilen değer)
   */
  function secenekler(bulgu, secenek) {
    const out = [];
    if (!bulgu) return out;
    const tur = konuTuru(bulgu.konu);
    if (tur === 'stok') {
      return bulgu.kayitlar.map((k, i) => ({ deger: { tur: 'stok', belge: k.belge, sira: i }, yazi: k.ham, kayitlar: [i], cogunluk: false }));
    }
    bulgu.kayitlar.forEach((k, i) => {
      const d = kayitDegeri(bulgu.konu, k);
      if (!d) return;
      const s = out.find((x) => ayniDeger(x.deger, d));
      if (s) s.kayitlar.push(i);
      else out.push({ deger: d, yazi: degerYazisi(bulgu.konu, d), kayitlar: [i], cogunluk: false });
    });
    const seri = secenek && secenek.seri;
    // Seri numarası bulgusunda kayıtların hepsi yanlış: makinenin seri numarası önerilir
    if (tur === 'seri' && seri) { out.length = 0; out.push({ deger: { tur: 'metin', metin: seri }, yazi: `${seri} (makinenin seri numarası)`, kayitlar: [], cogunluk: false, oneri: true }); }
    // Rapor numarası başka makineye aitse: R&AX'in numara biçimi (LVD-<seri>-00, RA-<seri>) ve numarada ayrı duran 7 hane
    // varsa onun makinenin seri numarasıyla yazımı önerilir
    if (tur === 'kod' && seri && bulgu.kayitlar.every((k) => k.ayrik)) {
      const oner = (metin, aciklama) => {
        const d = { tur: 'metin', metin };
        if (!out.some((x) => ayniDeger(x.deger, d))) out.push({ deger: d, yazi: `${metin} (${aciklama})`, kayitlar: [], cogunluk: false, oneri: true });
      };
      if (bulgu.konu === 'lvd-no') oner(`LVD-${seri}-00`, 'R&AX biçimi, fabrika testi');
      if (bulgu.konu === 'ra-no') oner(`RA-${seri}`, 'R&AX biçimi');
      for (const k of bulgu.kayitlar) {
        const m = String((k.olgu && k.olgu.metin) || '').match(/^(.*?)(?<!\d)(\d{7})(?!\d)(.*)$/);
        if (m) oner(`${m[1]}${seri}${m[3]}`, 'seri numarasıyla');
      }
    }
    const enCok = Math.max(0, ...out.map((x) => x.kayitlar.length));
    if (enCok > 1 && out.filter((x) => x.kayitlar.length === enCok).length === 1) out.find((x) => x.kayitlar.length === enCok).cogunluk = true;
    // Değerin sahibi olan belge (C.SAHIPLER): kayıtlar arasındaki ilk sahibin seçeneği işaretlenir ve öne alınır.
    // Sahibin kendi kayıtları birbirini tutmuyorsa (iki seçenekte) işaret konur ama hiçbiri öne geçmez.
    const sahipTur = C.sahipleri(bulgu.konu).find((t) => bulgu.kayitlar.some((k) => belgeTuru(k) === t));
    if (sahipTur) {
      for (const s of out) s.sahip = s.kayitlar.some((i) => belgeTuru(bulgu.kayitlar[i]) === sahipTur);
      if (out.filter((s) => s.sahip).length === 1) out.sort((a, b) => Number(!!b.sahip) - Number(!!a.sahip));
      else for (const s of out) s.sahip = false;
    }
    return out;
  }

  /** Kaydın belge türü: belge kimliği "<uygulama>|<tür>|<anahtar>" (isim plakası "…::plaka" sahibi sayılmaz) */
  function belgeTuru(k) {
    const id = String((k && k.belge) || '');
    return id.includes('::') ? '' : id.split('|')[1] || '';
  }

  /* ─── Öneriler ───────────────────────────────────────────── */

  /** Kayıt hedef olamaz mı: neden (elle düzeltilir) ya da null */
  function hedefOlamaz(bulgu, k) {
    const ky = k.kaynak || {};
    const o = k.olgu || {};
    if (String(k.belge).includes('::plaka')) return 'İsim plakası fotoğrafının açıklaması plakada yazanı anlatır; plaka yanlışsa plaka değiştirilir, açıklama değil.';
    if (o.olcum) return 'Ölçüm sonucu değiştirilmez; beyan edilen değer ölçüme göre düzeltilir.';
    if (ky.pdf) return 'Değer elektrik şemasının PDF\'inde; şemanın doğru hâlini Şema programına yükleyin.';
    if (ky.klasor) return 'Değer klasör adında; klasörü uygulamada yeniden adlandırın.';
    if (!ky.dosya) return 'Belgedeki yeri bilinmiyor; uygulamada düzeltin.';
    if (ky.ayri || (ky.jsonlar && ky.jsonlar.length)) return 'Değer birden çok yere dağılmış; kaynağı elle düzenleyin.';
    if (konuTuru(bulgu.konu) === null) return 'Bu bulgu türü için otomatik düzeltme yok; kaynağı elle düzenleyin.';
    return null;
  }

  /** JSON değeri (metin) içinde değişiklik: çözülmüş metinde bulunur, değer yeniden yazılır */
  function jsonMetninde(metin, yer, bul) {
    const ham = metin.slice(yer.bas, yer.son);
    let cozulmus;
    try { cozulmus = JSON.parse(ham); } catch (e) { return null; }
    if (typeof cozulmus !== 'string') return null;
    const r = bul(cozulmus);
    if (!r) return null;
    const yeni = cozulmus.slice(0, r.bas) + r.yeni + cozulmus.slice(r.son);
    // jsonMetin: eski / yeni JSON metin değeridir (tırnaklı); ekranda çözülmüş hâli gösterilir, düzenlenir
    return { bas: yer.bas, son: yer.son, eski: ham, yeni: JSON.stringify(yeni), jsonMetin: true };
  }

  /**
   * Bir kaydın dosyasında yapılacak değişiklikler (seçilen doğru değere göre).
   * metin: kaydın dosyasının içeriği · ekMetin(dosya): ek yerlerin (kaynak.ek) dosyaları
   * @returns { durum: 'hazir' | 'elle' | 'ayni', neden, degisiklikler: [{ dosya, bas, son, eski, yeni, satir }] }
   */
  function kayitOnerisi(bulgu, k, dogru, metin, ekMetin) {
    const konu = bulgu.konu;
    const tur = konuTuru(konu);
    const kendi = kayitDegeri(konu, k);
    if (kendi && dogru && ayniDeger(kendi, dogru)) return { durum: 'ayni', neden: '', degisiklikler: [] };
    const engel = hedefOlamaz(bulgu, k);
    if (engel) return { durum: 'elle', neden: engel, degisiklikler: [] };
    if (metin == null) return { durum: 'elle', neden: 'Dosya okunamadı.', degisiklikler: [] };
    const ky = k.kaynak;
    const degisiklikler = [];
    const baslar = satirBaslari(metin);
    const ekle = (dosya, d, bas) => degisiklikler.push(Object.assign({ dosya }, d, { satir: satirNo(bas || baslar, d.bas) }));

    // Bir metin parçasında (satır ya da çözülmüş JSON değeri) değeri bul, yenisini yaz. Sayıda birden çok aday varsa
    // seçilen değere açıkça en yakın olan alınır ("220 V AC … ve 24 V DC" → 230 V için 220 V)
    const parcada = (parca, dil, secenek) => {
      let yerler = degerYerleri(konu, k, parca, secenek);
      let yakin = false;
      if (yerler.length > 1 && dogru && dogru.tur === 'sayi' && yerler.every((y) => y.olcu)) {
        const orta = (dogru.min + dogru.max) / 2;
        const fark = (y) => Math.abs((y.olcu.min + y.olcu.max) / 2 - orta) / Math.max(Math.abs(orta), 1e-9);
        const sirali = yerler.slice().sort((a, b) => fark(a) - fark(b));
        if (fark(sirali[0]) * 2 < fark(sirali[1]) && fark(sirali[0]) < 0.5) { yerler = [sirali[0]]; yakin = true; }
      }
      if (yerler.length !== 1) return yerler.length ? { cok: true } : null;
      const yer = yerler[0];
      const yeni = yeniYazim(konu, yer, parca.slice(yer.bas, yer.son), dogru, dil);
      if (yeni == null) return { yazilamaz: true };
      return { bas: yer.bas, son: yer.son, yeni, yakin };
    };

    let ana = null; // ana yerin sonucu
    if (ky.json) {
      const tarama = jsonTara(metin);
      if (!tarama) return { durum: 'elle', neden: 'JSON dosyası okunamadı.', degisiklikler: [] };
      const yer = jsonYeri(metin, ky.json, tarama);
      if (!yer) return { durum: 'elle', neden: 'Değer dosyada bulunamadı (belge değişmiş olabilir).', degisiklikler: [] };
      // Çok dilli değer ({ tr, en, de }): her dildeki yazım ayrı değişir. kesin: nesnenin alanlarından biri (parça kalemi);
      // yalnız değeri birebir tutan yazım değişir
      const yaprak = (y, dil, kesin) => {
        if (y.tur === 'metin') {
          let sonuc = null;
          const d = jsonMetninde(metin, y, (s) => {
            sonuc = parcada(s, dil, kesin ? { bolgesiz: true, tam: true } : { bolgesiz: true, yalin: true });
            return sonuc && sonuc.yeni != null ? sonuc : null;
          });
          if (d) { ekle(ky.dosya, Object.assign(d, sonuc && sonuc.yakin ? { yakin: true } : null)); return true; }
          return sonuc;
        }
        if (y.tur === 'sayi') {
          if (tur !== 'sayi' || !dogru || dogru.tur !== 'sayi') return null;
          const v = C.sayi(metin.slice(y.bas, y.son));
          if (v == null || !(k.olgu.degerler || []).some((d) => esitSayi(d.min, v) || esitSayi(d.max, v))) return null;
          if (!esitSayi(dogru.min, dogru.max)) return { yazilamaz: true, neden: 'Bu alan tek sayı alır; aralık yazılamaz.' };
          ekle(ky.dosya, { bas: y.bas, son: y.son, eski: metin.slice(y.bas, y.son), yeni: String(Math.round(dogru.min * 1000) / 1000) });
          return true;
        }
        return null;
      };
      if (yer.tur === 'nesne') {
        const diller = tarama.filter((x) => x.yol.length === ky.json.length + 1 && yolAltinda(x.yol, ky.json) && ['tr', 'en', 'de'].includes(String(x.yol[x.yol.length - 1])) && x.tur === 'metin');
        // Parça kalemi gibi nesneler: altındaki bütün metin değerlerinde aranır
        const yapraklar = diller.length ? diller : tarama.filter((x) => x.tur === 'metin' && yolAltinda(x.yol, ky.json) && x.yol.length > ky.json.length);
        let bulundu = false;
        let cok = false;
        for (const y of yapraklar) {
          const r = yaprak(y, String(y.yol[y.yol.length - 1]) === 'en' ? 'en' : 'tr', !diller.length);
          if (r === true) bulundu = true;
          else if (r && r.cok) cok = true;
        }
        ana = bulundu ? true : cok ? { cok: true } : null;
      } else {
        ana = yaprak(yer, 'tr');
      }
    } else if (ky.satir) {
      const satirlar = [ky.satir, ...(ky.satirlar || [])];
      satirlar.forEach((n, i) => {
        const a = satirAraligi(metin, n, baslar);
        if (!a) return;
        const s = metin.slice(a.bas, a.son);
        const r = parcada(s, satirDili(s), { yalin: true });
        if (i === 0) ana = r;
        if (r && r.yeni != null) ekle(ky.dosya, Object.assign({ bas: a.bas + r.bas, son: a.bas + r.son, eski: s.slice(r.bas, r.son), yeni: r.yeni }, r.yakin ? { yakin: true } : null));
      });
      if (ana && ana.yeni != null) ana = true;
    } else {
      return { durum: 'elle', neden: 'Belgedeki satırı bilinmiyor; kaynağı elle düzenleyin.', degisiklikler: [] };
    }
    if (ana !== true) {
      const neden = ana && ana.cok ? 'Değer satırda birden çok kez geçiyor; hangisinin değişeceği belirsiz.'
        : ana && ana.yazilamaz ? (ana.neden || 'Yeni değer bu yerin biçiminde yazılamıyor.')
          : 'Değer satırda bulunamadı (belge değişmiş olabilir).';
      return { durum: 'elle', neden, degisiklikler: [] };
    }
    // Aynı değerin yazıldığı öbür yerler (pano: proje.json'daki besleme özeti)
    for (const e of ky.ek || []) {
      const em = ekMetin ? ekMetin(e.dosya) : null;
      if (em == null || !e.json) continue;
      const y = jsonYeri(em, e.json);
      if (!y || y.tur !== 'metin') continue;
      let sonuc = null;
      const d = jsonMetninde(em, y, (s) => { sonuc = parcada(s, 'tr', { bolgesiz: true, tam: true }); return sonuc && sonuc.yeni != null ? sonuc : null; });
      if (d) degisiklikler.push(Object.assign({ dosya: e.dosya, ek: true }, d, { satir: satirNo(satirBaslari(em), d.bas) }));
    }
    // Yazımı zaten aynı olan yerler değişmez
    const gercek = degisiklikler.filter((d) => d.eski !== d.yeni);
    if (!gercek.length) return { durum: 'ayni', neden: '', degisiklikler: [] };
    return { durum: 'hazir', neden: '', degisiklikler: gercek };
  }

  /** Stok adetleri: doğru listenin adetleri öbür listeye yazılır (kod başına tek satır / kalemse) */
  function stokOnerisi(bulgu, k, dogruKayit, metin) {
    const engel = hedefOlamaz(bulgu, k);
    if (engel) return { durum: 'elle', neden: engel, degisiklikler: [] };
    if (metin == null) return { durum: 'elle', neden: 'Dosya okunamadı.', degisiklikler: [] };
    const hedef = k.olgu && k.olgu.stoklar;
    const kaynak = dogruKayit.olgu && dogruKayit.olgu.stoklar;
    if (!hedef || !kaynak) return { durum: 'elle', neden: 'Stok listesi okunamadı.', degisiklikler: [] };
    const baslar = satirBaslari(metin);
    const degisiklikler = [];
    const elle = [];
    let tarama = null;
    for (const f of bulgu.ayrinti || []) {
      const h = hedef.get(f.kod);
      const d = kaynak.get(f.kod);
      if (!h || !d || h.adet === d.adet) continue;
      if (!h.yerler || h.yerler.length !== 1) { elle.push(`${f.kod}: ${h.yerler ? h.yerler.length : 0} satırda`); continue; }
      const y = h.yerler[0];
      const yeni = sayiYaz(d.adet, ',');
      if (y.json) {
        tarama = tarama || jsonTara(metin);
        const j = tarama && jsonYeri(metin, y.json, tarama);
        if (!j || (j.tur !== 'sayi' && j.tur !== 'metin')) { elle.push(`${f.kod}: alan bulunamadı`); continue; }
        const deger = j.tur === 'sayi' ? String(d.adet) : JSON.stringify(String(d.adet));
        degisiklikler.push({ dosya: y.dosya, bas: j.bas, son: j.son, eski: metin.slice(j.bas, j.son), yeni: deger, satir: satirNo(baslar, j.bas), kod: f.kod });
        continue;
      }
      const a = satirAraligi(metin, y.satir, baslar);
      if (!a) { elle.push(`${f.kod}: satır bulunamadı`); continue; }
      const s = metin.slice(a.bas, a.son);
      const once = degisiklikler.length;
      const ekleRx = (rx) => {
        const m = rx.exec(s);
        if (!m) return;
        const bas = a.bas + m.index + m[1].length;
        degisiklikler.push({ dosya: y.dosya, bas, son: bas + m[2].length, eski: m[2], yeni, satir: y.satir, kod: f.kod });
      };
      ekleRx(/(<td\b[^>]*class="[^"]*\badet\b[^"]*"[^>]*>\s*)([^<]*?)(?=\s*<\/td>)/);
      ekleRx(/(\bdata-qty=")([^"]*)(?=")/);
      if (degisiklikler.length === once) elle.push(`${f.kod}: adet hücresi bulunamadı`);
    }
    if (!degisiklikler.length) return { durum: 'elle', neden: elle.length ? `Adetler otomatik yazılamadı (${elle.join('; ')}).` : 'Değişecek adet yok.', degisiklikler };
    return { durum: 'hazir', neden: elle.length ? `Bazı kodlar elle düzeltilmeli: ${elle.join('; ')}` : '', degisiklikler };
  }

  /**
   * Önerinin başta seçili gelip gelmeyeceği. Parça kodlarında aynı görevde başka parçalar da olabilir (iki motorun iki
   * termiği): yalnız öbür belgelerle uyuşmayan (ayrik) ya da kodu seçilene çok benzeyen (yazım hatası) kayıt seçili gelir.
   */
  function varsayilan(bulgu, k, dogru) {
    if (konuTuru(bulgu.konu) !== 'parca') return true;
    if (k.ayrik) return true;
    const hedef = (k.olgu && k.olgu.kodlar) || [];
    const secilen = dogru && dogru.tur === 'kod' ? C.sikistir(dogru.kod) : '';
    return !!secilen && hedef.some((x) => C.benzerKod(x, secilen));
  }

  /**
   * Seçilen değere göre bütün kayıtların önerileri.
   * dogru: değer (secenekler()[i].deger ya da degerOku ile elle yazılan) · metinOku(belge, dosya) → metin | null (eşzamanlı)
   * @returns [{ kayit (sıra), durum, neden, degisiklikler, varsayilan }]
   */
  function oneriler(bulgu, dogru, metinOku) {
    if (!bulgu || !dogru) return [];
    if (dogru.tur === 'stok') {
      const dk = bulgu.kayitlar[dogru.sira];
      return bulgu.kayitlar.map((k, i) => (i === dogru.sira ? { kayit: i, durum: 'ayni', neden: '', degisiklikler: [], varsayilan: false }
        : Object.assign({ kayit: i, varsayilan: true }, stokOnerisi(bulgu, k, dk, k.kaynak && k.kaynak.dosya ? metinOku(k.belge, k.kaynak.dosya) : null))));
    }
    return bulgu.kayitlar.map((k, i) => {
      const ky = k.kaynak || {};
      const metin = ky.dosya ? metinOku(k.belge, ky.dosya) : null;
      return Object.assign({ kayit: i, varsayilan: varsayilan(bulgu, k, dogru) }, kayitOnerisi(bulgu, k, dogru, metin, (dosya) => metinOku(k.belge, dosya)));
    });
  }

  /**
   * Değişiklikleri bir dosyanın metnine uygular (sondan başa; çakışan ya da aynı yer bir kez). Eski metin tutmazsa hata.
   * JSON dosyasında sonuç yeniden okunur; bozulursa hata.
   */
  function uygula(metin, degisiklikler, secenek) {
    const liste = degisiklikler.slice().sort((a, b) => b.bas - a.bas || b.son - a.son);
    let out = String(metin);
    let sinir = Infinity;
    const gorulen = new Set();
    for (const d of liste) {
      const anahtar = `${d.bas}:${d.son}`;
      if (gorulen.has(anahtar)) continue;
      gorulen.add(anahtar);
      if (d.son > sinir) throw new Error('Değişiklikler çakışıyor');
      if (out.slice(d.bas, d.son) !== d.eski) throw new Error('Dosya değişmiş: eski değer yerinde değil');
      out = out.slice(0, d.bas) + d.yeni + out.slice(d.son);
      sinir = d.bas;
    }
    if (secenek && secenek.json) {
      try { JSON.parse(out.replace(/^﻿/, '')); } catch (e) { throw new Error('Değişiklik JSON dosyasını bozuyor'); }
    }
    return out;
  }

  /* ─── Gösterim: kaydın işaretlenecek satırları ──────────── */

  /**
   * Kaydın dosyada işaretlenecek yerleri: { ana: satır, satirlar: [satır], isaretler: [{ bas, son }] }
   * (karşılaştırma ekranı: satırlar vurgulanır, değerin kendisi işaretlenir, ana satıra kaydırılır)
   */
  function gosterim(bulgu, k, metin) {
    const out = { ana: null, satirlar: [], isaretler: [] };
    const ky = (k && k.kaynak) || {};
    if (metin == null) return out;
    const baslar = satirBaslari(metin);
    const satirEkle = (n) => { if (n && !out.satirlar.includes(n)) out.satirlar.push(n); if (out.ana == null && n) out.ana = n; };
    const isaret = (bas, son) => { if (son > bas) out.isaretler.push({ bas, son }); };
    const konu = bulgu ? bulgu.konu : '';
    const jsonlar = ky.json ? [ky.json] : ky.jsonlar || [];
    if (jsonlar.length) {
      const tarama = jsonTara(metin);
      for (const j of jsonlar) {
        const y = tarama && jsonYeri(metin, j, tarama);
        if (!y) continue;
        const ilk = satirNo(baslar, y.bas);
        const son = satirNo(baslar, Math.max(y.bas, y.son - 1));
        for (let n = ilk; n <= Math.min(son, ilk + 40); n += 1) satirEkle(n);
        if (y.tur !== 'nesne' && y.tur !== 'dizi') isaret(y.bas, y.son);
        else {
          // Nesnede değerin geçtiği metinler işaretlenir (kalemdeki parça kodu)
          for (const x of tarama.filter((t) => t.tur === 'metin' && yolAltinda(t.yol, j) && t.yol.length > j.length)) {
            for (const d of degerYerleri(konu, k, metin.slice(x.bas, x.son), { bolgesiz: true, tam: true })) isaret(x.bas + d.bas, x.bas + d.son);
          }
        }
      }
    }
    if (ky.satir) {
      for (const n of [ky.satir, ...(ky.satirlar || [])]) {
        satirEkle(n);
        const a = satirAraligi(metin, n, baslar);
        if (!a) continue;
        for (const d of degerYerleri(konu, k, metin.slice(a.bas, a.son), { yalin: true })) isaret(a.bas + d.bas, a.bas + d.son);
      }
    }
    // Stok bulgusunda farklı kodların satırları
    if (bulgu && bulgu.konu === 'stok' && k.olgu && k.olgu.stoklar) {
      const tarama = /\.json$/i.test(ky.dosya || '') ? jsonTara(metin) : null;
      for (const f of bulgu.ayrinti || []) {
        const s = k.olgu.stoklar.get(f.kod);
        for (const y of (s && s.yerler) || []) {
          if (y.json && tarama) {
            const j = jsonYeri(metin, y.json, tarama);
            if (j) { satirEkle(satirNo(baslar, j.bas)); isaret(j.bas, j.son); }
          } else if (y.satir) satirEkle(y.satir);
        }
      }
    }
    // Aranacak kodlar (makine kodları, pano yerleşimi): geçtikleri satırlar (en çok 60)
    const aranan = (ky.ara || []).concat(bulgu && bulgu.konu === 'mlkod' && k.ayrik ? bulgu.kodlar || [] : []);
    for (const a of aranan) {
      const yerler = ky.kod ? kodYerleri(metin, a) : metinYerleri(metin, a);
      for (const y of yerler.slice(0, 60)) { satirEkle(satirNo(baslar, y.bas)); isaret(y.bas, y.son); }
    }
    out.satirlar.sort((a, b) => a - b);
    // Ekran ilk işaretli satıra kayar (çok satırda: stok kodları, çizimdeki kodlar)
    if (out.satirlar.length) out.ana = out.satirlar[0];
    return out;
  }

  return {
    satirBaslari, satirAraligi, satirNo, jsonTara, jsonYeri, satirDili, degerBolgesi, ondalikOf, sayiYaz,
    olcuYerleri, yalinYerleri, kodYerleri, metinYerleri, konuTuru, kayitDegeri, ayniDeger, degerYazisi, degerOku,
    degerYerleri, yeniYazim, secenekler, hedefOlamaz, kayitOnerisi, stokOnerisi, varsayilan, oneriler, uygula, gosterim
  };
});
