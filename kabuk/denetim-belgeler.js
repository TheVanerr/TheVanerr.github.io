/* DOCX tutarlılık denetimi: belge okuyucuları. Her belge türünden karşılaştırılabilir olgular çıkarır
   (kabuk/denetim-cekirdek.js karşılaştırır). Dosyaya erişmez: okuyucu verilir.
     okuyucu.oku(belge, yol) → Promise<metin | null>   yol: uygulamanın veri klasörüne göre (makine sayfasındaki yollar)
     okuyucu.pdf(belge, yol) → Promise<sayfalar | null>   PDF'in yazıları konumlarıyla (kabuk/sema-cekirdek.js > sayfalar)
     okuyucu.liste(belge, klasor) → Promise<[dosya adı] | null>   (DocumentX proje klasörü: DATA dosyasını bulmak için)
   Tarayıcıda kabuk/makine.js okuyucuyu bu cihazdaki kopyadan, klasörden ya da GitHub'dan kurar; Node'da
   araclar/denetim.mjs bilgisayardaki docx-veri klasöründen okur. Ayrıştırıcılar uygulamalarınkidir:
   R&AX md (apps/rax/app/js/md.js), DocumentX DATA (apps/documentx/codes/web/data-file.js). */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./denetim-cekirdek.js'), require('../apps/rax/app/js/md.js'), require('../apps/documentx/codes/web/data-file.js'), require('./makine-cekirdek.js'), require('./sema-cekirdek.js'));
  } else root.DocxDenetimBelgeler = factory(root.DocxDenetimCekirdek, root.RaMd, root.DXDataFile, root.DocxMakineCekirdek, root.DocxSemaCekirdek);
})(typeof self !== 'undefined' ? self : this, function (C, RaMd, DXDataFile, M, Sema) {
  'use strict';

  const { bosluk, htmlsiz, sade, sikistir, tr } = C;
  const STOK_RX = /^\d{2} \d{5}$/;
  const ML_KOD_RX = /^[A-Z]{1,4}\d{2}[A-Z]?$/;

  /* ─── Yardımcılar ───────────────────────────────────────── */

  /** Değeri parantez dışındaki " · ", " — ", "; " ve ", " yerlerinden böler (ondalık virgül ve "380 – 415" aralığı bölünmez) */
  function bolumle(metin) {
    const s = String(metin || '');
    const out = [];
    let derinlik = 0;
    let cur = '';
    for (let i = 0; i < s.length; i += 1) {
      const c = s[i];
      if (c === '(' || c === '[') derinlik += 1;
      if ((c === ')' || c === ']') && derinlik > 0) derinlik -= 1;
      if (!derinlik && (((c === '·' || c === '—') && s[i - 1] === ' ') || ((c === ';' || c === ',') && s[i + 1] === ' '))) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
        continue;
      }
      cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function jsonOku(metin) {
    if (metin == null) return null;
    try { return JSON.parse(String(metin).replace(/^﻿/, '')); } catch (e) { return null; }
  }

  /** Metindeki konumun satırı (1'den): satır başları bir kez bulunur, sonra ikili arama */
  function satirBulucu(metin) {
    const s = String(metin || '');
    const baslar = [0];
    for (let i = 0; i < s.length; i += 1) if (s.charCodeAt(i) === 10) baslar.push(i + 1);
    return (konum) => {
      let a = 0;
      let z = baslar.length - 1;
      while (a < z) {
        const o = (a + z + 1) >> 1;
        if (baslar[o] <= konum) a = o; else z = o - 1;
      }
      return a + 1;
    };
  }
  const satirlaraBol = (metin) => String(metin || '').split('\n').map((l) => l.replace(/\r$/, ''));

  /** Olgu toplayıcı: her olguya belge kimliği ve (konum() verildiyse) belgedeki yeri eklenir */
  function toplayici(b) {
    const olgular = [];
    const bulgular = [];
    let kaynak = null;
    const yerli = (o) => (kaynak && !o.kaynak ? Object.assign(o, { kaynak }) : o);
    const ekle = (o) => { if (o) olgular.push(yerli(Object.assign({ belge: b.id }, o))); };
    return {
      olgular,
      bulgular,
      ekle,
      /** Sonraki olguların belgedeki yeri: { dosya, satir?, satirlar?, json?, jsonlar?, klasor? }; null: yer yok */
      konum(k) { kaynak = k ? Object.freeze(Object.assign({}, k)) : null; return this; },
      etiket(etiket, deger, yer, baglam) { for (const o of C.etiketOlgulari(etiket, deger, { belge: b.id, yer }, baglam)) olgular.push(yerli(o)); },
      /** Değer etiketten konu vermiyorsa bölümleri tek tek denenir ("Kapak tahriki: … · basınçlı hava 6 bar") */
      satir(etiket, deger, yer) {
        const once = olgular.length;
        this.etiket(etiket, deger, yer);
        if (olgular.length === once) for (const parca of bolumle(htmlsiz(deger))) this.etiket(parca, parca, yer);
      },
      /** Parça olgusu yalnız üretici kodu varsa (kodsuz tanım karşılaştırılamaz). ek.kesin: görev etiketten / anahtardan
          (metinden tahmin değil) · ek.liste: parça listesinin kalemi (BOM, pano deposu). Döner: kod bulundu mu */
      parca(gorev, metin, yer, ek) {
        if (!gorev) return false;
        const ham = bosluk(htmlsiz(metin));
        const kodlar = ham ? C.parcaKodlari(ham) : [];
        if (!kodlar.length) return false;
        olgular.push(yerli(Object.assign({ belge: b.id, konu: `parca:${gorev}`, yer, ham, kodlar }, ek || {})));
        return true;
      },
      /** Değerin bölümlerini görevlerine göre parça olgusu yapar. Bölümde görev yoksa: devam = true ise önceki bölümün
          görevi ("kapak konum şalterleri; … şalterler: Emas L5K13MEP123"), değilse etiketin görevi (kesin) */
      parcalar(etiket, deger, yer, devam) {
        const etiketGorevi = C.gorevBul(etiket);
        let onceki = null;
        for (const parca of bolumle(htmlsiz(deger))) {
          const g = C.gorevBul(parca);
          if (g) this.parca(g, parca, yer);
          else if (devam && onceki) this.parca(onceki, parca, yer);
          else this.parca(etiketGorevi, parca, yer, { kesin: true });
          if (g) onceki = g;
        }
      },
      /** Parça listesi (BOM, pano deposu): kodların görevini serbest metinlerde düzeltmek için (çekirdek > gorevleriDuzelt) */
      liste(kalemler, yer) {
        if (kalemler.length) olgular.push(yerli({ belge: b.id, konu: 'parcalistesi', yer, ham: `${kalemler.length} kalem`, kalemler }));
      },
      kimlik(alan, deger, yer) {
        const v = bosluk(tr(deger));
        if (!v) return;
        olgular.push(yerli({ belge: b.id, konu: alan, yer, ham: v, metin: v }));
      }
    };
  }

  /** Klasör adındaki model ve müşteri; belgenin içinde yazandan sonra eklenir (karşılaştırmada içerideki esas alınır,
      klasör adı içerideki yazımla çelişirse belge içi bulgu olur). Klasör adı dosya değildir: düzeltmesi uygulamada yapılır. */
  function klasorKimligi(t, b) {
    t.konum({ klasor: b.ad });
    if (b.model) t.kimlik('model', b.model, 'Klasör adı');
    if (b.firma) t.kimlik('musteri', b.firma, 'Klasör adı');
    t.konum(null);
  }

  const ilkDosya = (b, rx) => (b.dosyalar.find((f) => rx.test(f.yol)) || b.dosyalar[0] || {}).yol;

  /* ─── BOMX: malzeme listesi ─────────────────────────────── */

  async function bomOku(b, ok) {
    const dosya = ilkDosya(b, /proje\.json$/);
    const j = jsonOku(await ok.oku(b, dosya));
    if (!j) throw new Error('proje.json okunamadı');
    const t = toplayici(b);
    t.konum({ dosya, json: ['seriNo'] }).kimlik('seri', j.seriNo, 'Proje bilgileri › Seri no');
    t.konum({ dosya, json: ['model'] }).kimlik('model', j.model, 'Proje bilgileri › Model');
    t.konum({ dosya, json: ['musteri'] }).kimlik('musteri', j.musteri, 'Proje bilgileri › Müşteri');
    klasorKimligi(t, b);
    const stoklar = new Map();
    const guc = { isitici: [], pompa: [] };
    const kalemler = [];
    const silinen = (j.silinen && j.silinen.kalem) || {};
    (Array.isArray(j.kalemler) ? j.kalemler : []).forEach((k, i) => {
      if (!k || silinen[k.id]) return;
      const ad = bosluk(k.ad);
      const adet = Number(k.miktar) || 0;
      const kod = bosluk(k.kod);
      const yer = `Kalem ${kod || ad}`;
      const ureticiKodu = bosluk(k.ureticiKodu);
      const tanim = ureticiKodu && !sikistir(ad).includes(sikistir(ureticiKodu)) ? `${ad} · ${ureticiKodu}` : ad;
      const gorev = C.gorevBul(`${k.kategori || ''} ${ad}`);
      t.konum({ dosya, json: ['kalemler', i] });
      t.parca(gorev, `${tanim} (${C.fmt(adet)} adet)`, yer, { liste: true });
      kalemler.push({ gorev, kodlar: C.parcaKodlari(tanim) });
      if (STOK_RX.test(kod)) {
        const s = stoklar.get(kod) || { adet: 0, ad, yerler: [] };
        s.adet += adet;
        s.yerler.push({ dosya, json: ['kalemler', i, 'miktar'], adet });
        stoklar.set(kod, s);
      }
      // Güç: ERP adında yoksa açıklamadan ("4 HP (3 kW)"); adetle çarpılmış toplam da değerdir
      const metin = sade(`${k.kategori || ''} ${ad}`);
      const tur = /rezistans|isitici|heater/.test(metin) && !/sensor|termostat|kontaktor|sigorta|termokupl/.test(metin) ? 'isitici'
        : /pompa|pump/.test(metin) && !/dozaj/.test(metin) ? 'pompa' : null;
      if (tur) {
        let v = C.olculer(ad).filter((d) => d.tur === 'kW');
        if (!v.length) v = C.olculer(k.aciklama || '').filter((d) => d.tur === 'kW');
        // "4 HP (3 kW)": kW yazımı esas, HP karşılığı da değer sayılır
        const ana = v.find((d) => /kw/i.test(d.ham)) || v[0];
        if (ana) guc[tur].push({ v, ana, adet: adet || 1, ham: `${ad}: ${ana.ham}${adet > 1 ? ` × ${C.fmt(adet)}` : ''}`, json: ['kalemler', i] });
      }
    });
    for (const tur of ['isitici', 'pompa']) {
      const l = guc[tur];
      if (!l.length) continue;
      const degerler = [];
      for (const x of l) {
        for (const d of x.v) degerler.push({ min: d.min, max: d.max });
        if (x.adet > 1) degerler.push({ min: x.ana.min * x.adet, max: x.ana.max * x.adet });
      }
      // Bütün kalemlerin toplamı (belgeler toplam gücü yazmış olabilir: "2 × 8,25 kW = 16,5 kW")
      if (l.length > 1) { const s = l.reduce((a, x) => a + x.ana.min * x.adet, 0); degerler.push({ min: s, max: s }); }
      t.konum(l.length === 1 ? { dosya, json: l[0].json } : { dosya, jsonlar: l.map((x) => x.json) });
      t.ekle({ konu: tur, yer: 'Kalemler', ham: l.map((x) => x.ham).join(' · '), degerler });
    }
    t.konum({ dosya });
    if (stoklar.size) t.ekle({ konu: 'stok', yer: 'Kalemler (stok kodları)', ham: `${stoklar.size} stok kodu`, stoklar });
    t.liste(kalemler, 'Kalemler');
    return t;
  }

  /* ─── P&PX: P&ID, pnömatik, makine kodları ─────────────── */

  /** Çizimdeki semboller ve JSON yolları: [{ s, json: ['sheets', i, 'items', k] }] */
  const semboller = (j) => (Array.isArray(j && j.sheets) ? j.sheets : []).flatMap((s, i) => (Array.isArray(s && s.items) ? s.items : [])
    .map((it, k) => ({ s: it, json: ['sheets', i, 'items', k] }))).filter((x) => x.s && x.s.type === 'symbol');
  const mlKodu = (v) => { const k = bosluk(v).toUpperCase(); return ML_KOD_RX.test(k) ? k : null; };

  async function projeBilgisi(b, ok, yol) {
    const j = jsonOku(await ok.oku(b, yol).catch(() => null));
    return j && typeof j === 'object' ? j : null;
  }

  /** P&PX proje bilgileri (çizimin yanındaki proje.json) */
  function ppxKimligi(t, p, dosya) {
    if (!p) return;
    t.konum({ dosya, json: ['seriNo'] }).kimlik('seri', p.seriNo, 'Proje bilgileri › Seri no');
    t.konum({ dosya, json: ['model'] }).kimlik('model', p.model, 'Proje bilgileri › Model');
    t.konum({ dosya, json: ['musteri'] }).kimlik('musteri', p.musteri, 'Proje bilgileri › Müşteri');
  }

  async function pidOku(b, ok) {
    const yol = ilkDosya(b, /cizim\.json$/);
    const j = jsonOku(await ok.oku(b, yol));
    if (!j) throw new Error('cizim.json okunamadı');
    const t = toplayici(b);
    const pYolu = yol.replace(/pid\/cizim\.json$/, 'proje.json');
    ppxKimligi(t, await projeBilgisi(b, ok, pYolu), pYolu);
    klasorKimligi(t, b);
    const kodlar = new Set(semboller(j).map((x) => mlKodu(x.s.tag)).filter(Boolean));
    t.konum({ dosya: yol });
    if (kodlar.size) t.ekle({ konu: 'mlkod', rol: 'pid', ad: 'P&ID', yer: 'Çizimdeki kodlu semboller', ham: [...kodlar].sort().join(', '), mlkodlar: kodlar });
    return t;
  }

  async function pnomatikOku(b, ok) {
    const yol = ilkDosya(b, /cizim\.json$/);
    const j = jsonOku(await ok.oku(b, yol));
    if (!j) throw new Error('cizim.json okunamadı');
    const t = toplayici(b);
    const pYolu = yol.replace(/pnomatik\/cizim\.json$/, 'proje.json');
    ppxKimligi(t, await projeBilgisi(b, ok, pYolu), pYolu);
    klasorKimligi(t, b);
    const kodlar = new Set();
    for (const { s, json } of semboller(j)) {
      [s.pid, ...(Array.isArray(s.coils) ? s.coils.map((c) => c && c.pid) : []), ...(Array.isArray(s.sensors) ? s.sensors.map((c) => c && c.pid) : [])]
        .map(mlKodu).filter(Boolean).forEach((k) => kodlar.add(k));
      if (s.symbol === 's.source' && s.note) t.konum({ dosya: yol, json: [...json, 'note'] }).etiket('Basınçlı hava', s.note, 'Hava kaynağı notu');
    }
    t.konum({ dosya: yol });
    if (kodlar.size) t.ekle({ konu: 'mlkod', rol: 'pnomatik', ad: 'Pnömatik diyagram', yer: 'Bobin, sensör ve eleman kodları', ham: [...kodlar].sort().join(', '), mlkodlar: kodlar });
    return t;
  }

  async function kodlarOku(b, ok) {
    const dosya = b.dosyalar[0].yol;
    const j = jsonOku(await ok.oku(b, dosya));
    if (!j) throw new Error('makine kaydı okunamadı');
    const t = toplayici(b);
    t.konum({ dosya, json: ['seriNo'] }).kimlik('seri', j.seriNo, 'Makine kaydı › Seri no');
    t.konum({ dosya, json: ['model'] }).kimlik('model', j.model, 'Makine kaydı › Model');
    t.konum({ dosya, json: ['firma'] }).kimlik('musteri', j.firma, 'Makine kaydı › Firma');
    const kodlar = new Set((Array.isArray(j.kodlar) ? j.kodlar : []).map(mlKodu).filter(Boolean));
    t.konum({ dosya, json: ['kodlar'] });
    t.ekle({ konu: 'mlkod', rol: 'kayit', ad: 'Makine kodları', yer: 'Makine kaydı › Kodlar', ham: [...kodlar].sort().join(', '), mlkodlar: kodlar });
    return t;
  }

  /* ─── R&AX: risk analizi ve LVD ─────────────────────────── */

  /** Ağaçtaki bütün düğümler (başlık yolu ile) */
  function dugumler(sections) {
    const out = [];
    const gez = (n, yol) => { for (const c of n.children || []) { const y = [...yol, c.title]; out.push({ n: c, yol: y }); gez(c, y); } };
    gez({ children: sections }, []);
    return out;
  }
  const bul = (liste, ...anahtarlar) => {
    const k = anahtarlar.map(RaMd.norm);
    return liste.find((d) => k.some((a) => d.n.key === a || d.n.key.startsWith(`${a} `)));
  };
  const alan = (n, ...adlar) => { const f = RaMd.field(n, ...adlar); return f ? bosluk(f.value.tr) : ''; };
  const TABLO_AYRACI = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

  /** R&AX md dosyalarında yerler: düğümün dosyası, ön bilgi alanlarının, tablo satırlarının ve maddelerin satırları
      (md.js düğüme ve maddeye satır yazar; tablo satırları md.js'in kuralıyla burada sayılır) */
  function mdYerleri() {
    const dosyalar = new Map(); // yol → satırlar
    const tablolar = new Map(); // tablo → [{ dosya, satir, satirlar: [çeviri satırları] }]
    const isaretle = (n, yol) => { n.dosya = yol; for (const c of n.children || []) isaretle(c, yol); };
    return {
      ekle(yol, metin, sections) {
        dosyalar.set(yol, satirlaraBol(metin));
        for (const n of sections) isaretle(n, yol);
      },
      /** Ön bilgide verilen anahtarlardan ilk bulunanın satırı */
      onBilgi(yol, ...anahtarlar) {
        const s = dosyalar.get(yol);
        if (!s) return null;
        const bulunan = new Map();
        if (s[0] && s[0].trim() === '---') {
          for (let i = 1; i < s.length && s[i].trim() !== '---'; i += 1) {
            const m = /^\s*([^:#][^:]*?)\s*:/.exec(s[i]);
            if (m && !bulunan.has(RaMd.norm(m[1]))) bulunan.set(RaMd.norm(m[1]), i + 1);
          }
        }
        for (const a of anahtarlar.map(RaMd.norm)) if (bulunan.has(a)) return { dosya: yol, satir: bulunan.get(a) };
        return { dosya: yol };
      },
      /** Tablo satırlarının yerleri: başlıktan sonraki "|" satırları; ayraç atlanır, "en:" / "de:" devam satırı öncekine bağlanır */
      satirlar(n, tb) {
        if (tablolar.has(tb)) return tablolar.get(tb);
        const s = dosyalar.get(n.dosya) || [];
        const out = [];
        for (let i = tb.line || s.length; i < s.length; i += 1) {
          const l = s[i];
          if (!/^\s*\|/.test(l)) break;
          if (TABLO_AYRACI.test(l)) continue;
          const hucreler = RaMd.splitRow(l);
          const diller = hucreler.map((h) => RaMd.langPrefix(h));
          const onceki = out[out.length - 1];
          if (onceki && diller.some(Boolean) && hucreler.every((h, k) => !h || diller[k])) { onceki.satirlar.push(i + 1); continue; }
          out.push({ dosya: n.dosya, satir: i + 1, satirlar: [] });
        }
        tablolar.set(tb, out);
        return out;
      },
      /** Maddenin ("- anahtar: değer") satırı */
      madde(n, it) { return it && it.line ? { dosya: n.dosya, satir: it.line } : { dosya: n.dosya }; }
    };
  }

  /** R_PE tablosundan ölçümün kimliği (saat = değer): iki raporda aynıysa ölçüm aynıdır */
  function olcumImzasi(n) {
    const ilk = dugumler(n.children || []).map((d) => d.n).concat([n]).find((x) => (x.tables || []).some((tb) => tb.keys.includes('saat')));
    if (!ilk) return '';
    const tb = ilk.tables.find((x) => x.keys.includes('saat'));
    const s = tb.keys.indexOf('saat');
    const d = tb.keys.findIndex((k) => /^deger/.test(k));
    if (d < 0) return '';
    return tb.rows.map((r) => `${(r[s] || {}).tr || ''}=${(r[d] || {}).tr || ''}`).join(';');
  }

  /* ─── Belge durumu (R&AX): yayın, revizyon, açık işler, yapılmamış testler ──────────────
     Değer çelişkisi değil, belgenin kendi durumu: kapakla revizyon tablosu, "kapandı" denen aksiyonun açık önlemi,
     raporda açık iş ya da değeri girilmemiş test. R&AX'te taslak yoktur (belgeler her zaman yayın olarak basılır).
     Kurallar R&AX'inkiyle aynı (app/js/doc.js > STATUS): PDF'te ne basılıyorsa denetim de onu görür. */

  /** Aksiyon durumu: kapandı / tamam / bitti … kapalı, uygulanmayacak … reddedildi, öbürü açık (R&AX STATUS; "kapalı" da kapalı) */
  const aksiyonDurumu = (s) => {
    const k = sade(s);
    if (/kapan|kapal|tamam|done|erledigt|closed|bitti|geschlossen/.test(k)) return 'kapali';
    if (/uygulanmayacak|\bred\b|rejected|nicht/.test(k)) return 'red';
    return 'acik';
  };
  const revNo = (r) => { const s = bosluk(r).replace(/^rev\.?\s*/i, ''); return /^\d+$/.test(s) ? String(Number(s)) : s; };

  /** Ön bilginin durumu: olgu (teknik dosya ve teslim paketi okur). R&AX'te taslak yoktur: risk analizi ve LVD raporu
      her zaman yayın olarak basılır (app/js/doc.js, lvd.js), bu yüzden durum ne yazarsa yazsın yayında sayılır. */
  function belgeDurumu(t, b, f, on) {
    const durum = bosluk(f.durum);
    const yayin = true;
    t.konum(on('durum')).ekle({ konu: 'belge-durumu', yer: 'Ön bilgi › durum', ham: durum || '(yazılmamış)', metin: durum, yayin,
      rev: bosluk(f.rev), tarih: bosluk(f.tarih), dokuman: bosluk(f.dokuman) });
    return yayin;
  }

  /** Risk analizi: kapaktaki revizyon ↔ revizyon tablosu, aksiyon ↔ açık önlem, yayında açık iş, sonuçsuz validasyon */
  function riskDurumlari(t, b, hepsi, md, f, on, yayin) {
    const ekle = (seviye, baslik, aciklama, kayitlar, ek) => t.bulgular.push(Object.assign({ seviye, konu: 'belge-durumu', icBelge: true, baslik, aciklama, kayitlar }, ek));
    // Revizyon: ön bilgideki Rev revizyon tablosunun son satırı olmalı
    const rv = bul(hepsi, 'revizyonlar');
    const tb = rv && (rv.n.tables || []).find((x) => x.keys.includes('rev'));
    if (tb && f.rev) {
      const yerler = md.satirlar(rv.n, tb);
      const ri = tb.keys.indexOf('rev');
      const ti = tb.keys.indexOf('tarih');
      const satirlar = tb.rows.map((r, i) => ({ rev: bosluk((r[ri] || {}).tr), tarih: ti >= 0 ? bosluk((r[ti] || {}).tr) : '', yer: yerler[i] })).filter((x) => x.rev);
      const son = satirlar[satirlar.length - 1];
      if (son && revNo(son.rev) !== revNo(f.rev)) {
        ekle('celiski', 'Risk analizi: kapaktaki revizyon revizyon tablosunda son değil',
          `Ön bilgide Rev ${bosluk(f.rev)}, revizyon tablosunun son satırı Rev ${son.rev}. Kapak ve antet ön bilgiden basılır.`,
          [{ belge: b.id, yer: 'Ön bilgi › rev', ham: `Rev ${bosluk(f.rev)}`, ayrik: true, kaynak: on('rev') },
            { belge: b.id, yer: 'Revizyonlar › son satır', ham: `Rev ${son.rev}${son.tarih ? ` · ${son.tarih}` : ''}`, kaynak: son.yer || { dosya: rv.n.dosya } }]);
      } else if (son && son.tarih && f.tarih && C.tarihBul(son.tarih) && C.tarihBul(son.tarih) !== C.tarihBul(f.tarih)) {
        ekle('fark', 'Risk analizi: kapaktaki tarih son revizyonun tarihi değil',
          `Ön bilgide ${bosluk(f.tarih)}, revizyon tablosunda Rev ${son.rev} ${son.tarih}.`,
          [{ belge: b.id, yer: 'Ön bilgi › tarih', ham: bosluk(f.tarih), ayrik: true, kaynak: on('tarih') },
            { belge: b.id, yer: 'Revizyonlar › son satır', ham: `Rev ${son.rev} · ${son.tarih}`, kaynak: son.yer || { dosya: rv.n.dosya } }]);
      }
    }
    // Açık önlemler ([Ö]) ve atıf yaptıkları aksiyonlar ("→ A-01")
    const acikOnlem = [];
    for (const d of hepsi) {
      if (!/^H-\d+/i.test(bosluk(d.n.title))) continue;
      const onlemler = RaMd.field(d.n, 'onlemler', 'önlemler');
      for (const it of onlemler ? onlemler.items : []) {
        if (!it.tag || !/^(ö|o)$/i.test(it.tag)) continue;
        acikOnlem.push({ tehlike: bosluk(d.n.title).split(/\s*·\s*/)[0], metin: bosluk(htmlsiz(it.full.tr)), aksiyonlar: (it.full.tr.match(/\bA-\d+\b/g) || []), yer: md.madde(d.n, it) });
      }
    }
    const ak = bul(hepsi, 'aksiyonlar');
    const atb = ak && (ak.n.tables || []).find((x) => x.keys.includes('no') && x.keys.includes('durum'));
    const aksiyonlar = [];
    if (atb) {
      const yerler = md.satirlar(ak.n, atb);
      const ni = atb.keys.indexOf('no');
      const di = atb.keys.indexOf('durum');
      atb.rows.forEach((r, i) => {
        const no = bosluk((r[ni] || {}).tr);
        if (no) aksiyonlar.push({ no, durum: bosluk((r[di] || {}).tr), hal: aksiyonDurumu((r[di] || {}).tr), yer: yerler[i] || { dosya: ak.n.dosya } });
      });
    }
    for (const a of aksiyonlar.filter((x) => x.hal === 'kapali')) {
      const onlem = acikOnlem.filter((o) => o.aksiyonlar.includes(a.no));
      if (!onlem.length) continue;
      ekle('celiski', `Risk analizi: ${a.no} kapandı ama önlemi hâlâ açık ([Ö])`,
        `Aksiyon tablosunda ${a.no} "${a.durum}"; ${onlem.map((o) => o.tehlike).join(', ')} tehlikesindeki önlem hâlâ [Ö] (önerilen, uygulanmamış). Önlem uygulandıysa [M] yapılmalı, değilse aksiyon açık kalmalı.`,
        [{ belge: b.id, yer: `Aksiyonlar › ${a.no}`, ham: `${a.no}: ${a.durum}`, ayrik: true, kaynak: a.yer },
          ...onlem.map((o) => ({ belge: b.id, yer: `${o.tehlike} › önlem [Ö]`, ham: o.metin, kaynak: o.yer }))]);
    }
    const acikAksiyon = aksiyonlar.filter((x) => x.hal === 'acik');
    if (yayin && acikAksiyon.length) {
      ekle('celiski', `Yayınlanmış risk analizinde açık aksiyon (${acikAksiyon.map((a) => a.no).join(', ')})`,
        'Aksiyon tablosunda kapanmamış aksiyon var; rapor her zaman yayın olarak basılır. Aksiyon kapandıysa durumu "kapandı" yazılmalı, kapanmadıysa önce kapatılmalı.',
        acikAksiyon.map((a) => ({ belge: b.id, yer: `Aksiyonlar › ${a.no}`, ham: `${a.no}: ${a.durum || 'açık'}`, ayrik: true, kaynak: a.yer })));
    }
    if (yayin && acikOnlem.length) {
      ekle('celiski', 'Yayınlanmış risk analizinde açık önlem ([Ö])',
        `${[...new Set(acikOnlem.map((o) => o.tehlike))].join(', ')} tehlikelerinde önerilen (uygulanmamış) önlem var; rapor her zaman yayın olarak basılır.`,
        acikOnlem.map((o) => ({ belge: b.id, yer: `${o.tehlike} › önlem [Ö]`, ham: o.metin, ayrik: true, kaynak: o.yer })));
    }
    // Validasyon testleri (V-xx): sonucu boş olan PDF'te "yapılmadı" basılır
    const sonucsuz = [];
    for (const d of hepsi) {
      if (!/^V-\d+/i.test(bosluk(d.n.title))) continue;
      const s = RaMd.field(d.n, 'sonuc', 'sonuç');
      if (!s || !bosluk(s.value.tr)) sonucsuz.push({ ad: bosluk(d.n.title).split(/\s*·\s*/)[0], yer: s ? md.madde(d.n, s) : { dosya: d.n.dosya, satir: d.n.line } });
    }
    if (sonucsuz.length) {
      ekle(yayin ? 'celiski' : 'eksik', `${yayin ? 'Yayınlanmış risk analizinde' : 'Risk analizinde'} sonucu girilmemiş validasyon testi`,
        `${sonucsuz.map((x) => x.ad).join(', ')}: sonuç yok (PDF'te "yapılmadı").`,
        sonucsuz.map((x) => ({ belge: b.id, yer: `Validasyon › ${x.ad}`, ham: 'sonuç yok', ayrik: true, kaynak: x.yer })), { sonucsuz: true });
    }
  }

  /* LVD testleri: EN 60204-1 maddesi (başlıktan) */
  const LVD_MADDE = [[/surekliligi|r pe\b/, '§18.2.2'], [/gerilim dusumu/, '§18.2.2'], [/hata dongusu/, '§18.2.3'], [/yalitim/, '§18.3'],
    [/gerilim testi|\bhv\b/, '§18.4'], [/artik gerilim/, '§18.5 · §6.2.4'], [/koruma iletkeni akimi|kacak akim/, '§8.2.6'], [/fonksiyon/, '§18.6']];
  const lvdMaddesi = (ad) => (LVD_MADDE.find(([rx]) => rx.test(sade(ad))) || [, ''])[1];
  const DEGER_DISI = /^(no|nokta|fotograf|cift|sure|kesit|sinir|ref|test|beklenen)$/;

  /** LVD: ölçüm bölümlerinden değeri girilmemiş olanlar ("- durum: kurulum yerinde / uygulanamaz" yazanlar yapılmış sayılır) */
  function lvdTestleri(t, b, hepsi, md, yayin) {
    const olcum = bul(hepsi, 'olcumler');
    const bos = [];
    for (const n of olcum ? olcum.n.children || [] : []) {
      const ad = bosluk(n.title);
      const durum = alan(n, 'durum');
      if (durum) {
        if (/yapilmadi|yapilmayacak|not performed/.test(sade(durum))) bos.push({ ad, not: durum, yer: { dosya: n.dosya, satir: n.line } });
        continue;
      }
      const tb = (n.tables || [])[0];
      const yapildi = !!tb && tb.rows.some((r) => tb.keys.some((k, i) => !DEGER_DISI.test(k) && bosluk(htmlsiz((r[i] || {}).tr || ''))));
      if (!yapildi) bos.push({ ad, yer: (tb && md.satirlar(n, tb)[0]) || { dosya: n.dosya, satir: n.line } });
    }
    t.ekle({ konu: 'test-durumu', yer: 'Ölçümler', ham: bos.length ? bos.map((x) => x.ad).join(' · ') : 'hepsi girilmiş', bos: bos.map((x) => ({ ad: x.ad, madde: lvdMaddesi(x.ad) })) });
    if (!bos.length) return;
    t.bulgular.push({ seviye: yayin ? 'celiski' : 'eksik', konu: 'test-durumu', icBelge: true, sonucsuz: true,
      baslik: `${yayin ? 'Yayınlanmış LVD raporunda' : 'LVD raporunda'} yapılmamış test`,
      aciklama: `${bos.map((x) => `${x.ad}${lvdMaddesi(x.ad) ? ` (EN 60204-1 ${lvdMaddesi(x.ad)})` : ''}`).join(' · ')}: değer girilmemiş; raporda "Bu revizyonda yapılmadı / Not performed" basılır. Test bu makinede uygulanamıyorsa bölüme "- durum: uygulanamaz" ve gerekçesi yazılmalı.`,
      kayitlar: bos.map((x) => ({ belge: b.id, yer: `Ölçümler › ${x.ad}`, ham: x.not || 'değer yok', ayrik: true, kaynak: x.yer })) });
  }

  async function riskOku(b, ok) {
    const yollar = b.dosyalar.map((f) => f.yol).filter((y) => /\.md$/i.test(y) && !/(^|\/)readme\.md$/i.test(y)).sort();
    const metinler = await Promise.all(yollar.map((y) => ok.oku(b, y)));
    if (!metinler.some((m) => m != null)) throw new Error('risk analizi dosyaları okunamadı');
    const t = toplayici(b);
    const md = mdYerleri();
    let front = null;
    let onDosya = null;
    const sections = [];
    metinler.forEach((m, i) => {
      if (m == null) return;
      const p = RaMd.parse(m);
      md.ekle(yollar[i], m, p.sections);
      if (!front && p.frontKeys.length) { front = p.front; onDosya = yollar[i]; }
      sections.push(...p.sections);
    });
    front = front || {};
    const on = (...anahtarlar) => md.onBilgi(onDosya, ...anahtarlar);
    // Seri numarası ön bilginin her alanından (kapak, antet ve rapor metni farklı alanı basabilir)
    for (const ad of ['no', 'is no', 'seri no']) if (front[ad]) t.konum(on(ad)).kimlik('seri', front[ad], `Ön bilgi › ${ad}`);
    t.konum(on('model')).kimlik('model', front.model, 'Ön bilgi › model');
    t.konum(on('musteri')).kimlik('musteri', front.musteri, 'Ön bilgi › müşteri');
    if (front.yil) t.konum(on('yil')).etiket('Üretim yılı', front.yil, 'Ön bilgi › yıl');
    if (front.dokuman) t.konum(on('dokuman')).ekle({ konu: 'ra-no', yer: 'Ön bilgi › doküman', ham: front.dokuman, metin: front.dokuman });
    const yayin = belgeDurumu(t, b, front, on);
    klasorKimligi(t, b);
    const hepsi = dugumler(sections);
    riskDurumlari(t, b, hepsi, md, front, on, yayin);

    const teknik = bul(hepsi, 'teknik veriler');
    for (const tb of teknik ? teknik.n.tables : []) {
      const yerler = md.satirlar(teknik.n, tb);
      tb.rows.forEach((r, ri) => {
        const etiket = bosluk(htmlsiz((r[0] || {}).tr));
        const deger = (r[1] || {}).tr || '';
        if (!etiket || !deger) return;
        const yer = `Teknik veriler › ${etiket}`;
        t.konum(yerler[ri] || { dosya: teknik.n.dosya });
        if (/^tip\b|tip \/ seri|seri no/.test(sade(etiket))) {
          const parcalar = bolumle(htmlsiz(deger));
          if (parcalar[0] && !/\bSN\b/.test(parcalar[0])) t.kimlik('model', parcalar[0], yer);
          const sn = htmlsiz(deger).match(/\bSN\s*:?\s*(\d{7})\b/);
          if (sn) t.kimlik('seri', sn[1], yer);
          for (const p of parcalar) t.etiket(p, p, yer);
          return;
        }
        t.satir(etiket, deger, yer);
        t.parcalar(etiket, deger, yer);
      });
    }
    const panel = bul(hepsi, 'kontrol paneli');
    for (const tb of panel ? panel.n.tables : []) {
      const yerler = md.satirlar(panel.n, tb);
      tb.rows.forEach((r, ri) => {
        const etiket = bosluk(htmlsiz((r[0] || {}).tr));
        const deger = htmlsiz((r[1] || {}).tr || '');
        const yer = `Kontrol paneli › ${etiket}`;
        t.konum(yerler[ri] || { dosya: panel.n.dosya });
        t.etiket(etiket, deger, yer);
        t.parcalar(etiket, deger, yer);
        kumandaAra(t, deger, yer);
      });
    }
    const sinir = bul(hepsi, 'sinirlar');
    if (sinir) {
      const ara = RaMd.field(sinir.n, 'arayuzler');
      t.konum(md.madde(sinir.n, ara));
      if (ara) for (const p of bolumle(htmlsiz(ara.value.tr))) t.etiket(p, p, 'Sınırlar › Arayüzler');
    }
    isimPlakasi(t, b, hepsi, md);
    // Güvenlik fonksiyonlarının bileşenleri (04-guvenlik: "- bileşen: …")
    for (const d of hepsi) {
      for (const it of d.n.list || []) {
        if (it.key !== 'bilesen') continue;
        t.konum(md.madde(d.n, it));
        t.parcalar('', it.value.tr, `${d.yol.slice(-2).join(' › ')} › bileşen`, true);
      }
    }
    // Öbür tablolar (fotoğraf açıklamaları, kaynak belgeler …): parça görevi geçen hücrelerdeki üretici kodları
    const islenen = new Set([teknik && teknik.n, panel && panel.n].filter(Boolean));
    for (const d of hepsi) {
      if (islenen.has(d.n)) continue;
      for (const tb of d.n.tables || []) {
        const yerler = md.satirlar(d.n, tb);
        tb.rows.forEach((r, ri) => {
          for (const h of r) {
            const v = htmlsiz((h && h.tr) || '');
            if (v.length > 400 || !C.gorevBul(v)) continue;
            t.konum(yerler[ri] || { dosya: d.n.dosya });
            t.parcalar('', v, `${d.yol[d.yol.length - 1]} › tablo`);
          }
        });
      }
    }
    const elektrik = bul(hepsi, 'elektrik testleri');
    if (elektrik) {
      const tarih = alan(elektrik.n, 'tarih');
      const saat = alan(elektrik.n, 'saat');
      const yer = md.madde(elektrik.n, RaMd.field(elektrik.n, 'tarih'));
      const saatYeri = md.madde(elektrik.n, RaMd.field(elektrik.n, 'saat'));
      t.konum(saatYeri.satir ? Object.assign({}, yer, { satirlar: [saatYeri.satir] }) : yer);
      if (tarih) t.ekle({ konu: 'test-tarihi', yer: 'Elektrik testleri', ham: `${tarih}${saat ? ` · ${saat}` : ''}`, tarih: C.tarihBul(tarih) || tarih, saat, imza: olcumImzasi(elektrik.n) });
    }
    const gurultu = bul(hepsi, 'gurultu');
    if (gurultu) gurultuOlcumu(t, gurultu.n, md);
    return t;
  }

  /** İsim plakasının fotoğraf açıklaması ("Makine kimlik etiketi — KBN 1B …, 380–415 V 50 Hz, 25 kW, maks. 85 °C, 2026, SN …"):
      plaka ayrı bir kaynaktır (belge kimliği "<risk analizi>::plaka"), değerleri belgelerle karşılaştırılır */
  function isimPlakasi(t, b, hepsi, md) {
    const foto = bul(hepsi, 'fotograflar');
    const p = toplayici(Object.assign({}, b, { id: `${b.id}::plaka` }));
    for (const tb of foto ? foto.n.tables : []) {
      const ai = tb.keys.findIndex((k) => /^aciklama/.test(k));
      const di = tb.keys.findIndex((k) => /^dosya/.test(k));
      if (ai < 0) continue;
      const yerler = md.satirlar(foto.n, tb);
      for (const [ri, r] of tb.rows.entries()) {
        const acik = htmlsiz((r[ai] || {}).tr || '');
        if (!/kimlik etiketi|isim plakas|tip etiketi|anma etiketi|nameplate|typenschild/.test(sade(acik))) continue;
        p.konum(yerler[ri] || { dosya: foto.n.dosya });
        const yer = `Fotoğraflar › ${bosluk(((r[di] || {}).tr || '').split('/').pop()) || 'isim plakası'}`;
        const govde = acik.split(/\s—\s/).slice(1).join(' — ') || acik;
        const parcalar = bolumle(govde);
        if (parcalar[0] && /[A-Za-z]{2,}/.test(parcalar[0]) && !C.olculer(parcalar[0]).length && !/\bSN\b/.test(parcalar[0])) p.kimlik('model', parcalar[0], yer);
        p.etiket('Besleme', govde, yer);
        for (const x of parcalar) {
          if (C.olculer(x).some((d) => d.tur === 'kW')) p.etiket('Toplam güç', x, yer);
          if (C.olculer(x).some((d) => d.tur === '°C')) p.etiket('Çalışma sıcaklığı', x, yer);
          if (/^(19|20)\d{2}$/.test(x.trim())) p.etiket('Üretim yılı', x, yer);
        }
        const sn = govde.match(/\bSN\s*:?\s*(\d{7})\b/);
        if (sn) p.kimlik('seri', sn[1], yer);
      }
    }
    t.olgular.push(...p.olgular);
  }

  /** Düz metindeki kumanda gerilimi: "230 V kumanda hattı", "kumanda devresi 24 V DC" */
  function kumandaAra(t, metin, yer) {
    const s = htmlsiz(metin);
    const rx = /(\d{2,3})\s?V(?:\s?(?:AC|DC))?\s+kumanda|kumanda (?:devresi|hatt[ıi]|gerilimi)\s*:?\s*(\d{2,3})\s?V/gi;
    let m;
    while ((m = rx.exec(s))) {
      const v = Number(m[1] || m[2]);
      t.ekle({ konu: 'kumanda', yer, ham: bosluk(m[0]), degerler: [{ min: v, max: v }] });
    }
  }

  /** Risk analizi gürültü ölçümü: operatör konumu satırlarının (yoksa bütün satırların) en yüksek LpA değeri */
  function gurultuOlcumu(t, n, md) {
    const tb = (n.tables || []).find((x) => x.keys.some((k) => /^lpa/.test(k)));
    if (!tb) return;
    const yerler = md.satirlar(n, tb);
    const i = tb.keys.findIndex((k) => /^lpa/.test(k));
    const no = tb.keys.indexOf('no');
    const op = alan(n, 'operator konumu');
    const secili = op ? new Set(op.split(/[^0-9]+/).filter(Boolean)) : null;
    const degerler = [];
    let enYer = null;
    tb.rows.forEach((r, ri) => {
      if (secili && no >= 0 && !secili.has(String((r[no] || {}).tr || '').trim())) return;
      const v = C.sayi(String((r[i] || {}).tr || '').replace(/[^\d.,]/g, ''));
      if (v == null || v <= 0) return;
      if (!degerler.length || v > Math.max(...degerler)) enYer = yerler[ri];
      degerler.push(v);
    });
    if (!degerler.length) return;
    const max = Math.max(...degerler);
    t.konum(enYer ? { dosya: enYer.dosya, satir: enYer.satir } : { dosya: n.dosya });
    t.ekle({ konu: 'gurultu', olcum: true, yer: 'Gürültü ölçümü', ham: `en yüksek ${C.fmt(max)} dB(A) (${secili ? 'operatör konumu' : 'bütün noktalar'}, ${degerler.length} ölçüm)`, degerler: [{ min: max, max }] });
  }

  async function lvdOku(b, ok) {
    const dosya = b.dosyalar[0].yol;
    const m = await ok.oku(b, dosya);
    if (m == null) throw new Error('lvd.md okunamadı');
    const p = RaMd.parse(m);
    const md = mdYerleri();
    md.ekle(dosya, m, p.sections);
    const on = (...anahtarlar) => md.onBilgi(dosya, ...anahtarlar);
    const f = p.front || {};
    const t = toplayici(b);
    // Kapakta "İş no" (no) ve "Makine seri no" ayrı satırlar: ikisi de okunur
    for (const ad of ['makine seri no', 'no']) if (f[ad]) t.konum(on(ad)).kimlik('seri', f[ad], `Ön bilgi › ${ad}`);
    t.konum(on('model')).kimlik('model', f.model, 'Ön bilgi › model');
    t.konum(on('musteri')).kimlik('musteri', f.musteri, 'Ön bilgi › müşteri');
    if (f.yil) t.konum(on('yil')).etiket('Üretim yılı', f.yil, 'Ön bilgi › yıl');
    if (f.dokuman) t.konum(on('dokuman')).ekle({ konu: 'lvd-no', yer: 'Ön bilgi › doküman', ham: f.dokuman, metin: f.dokuman });
    if (f['risk analizi no']) t.konum(on('risk analizi no')).ekle({ konu: 'ra-no', atif: true, yer: 'Ön bilgi › risk analizi no', ham: f['risk analizi no'], metin: f['risk analizi no'] });
    const yayin = belgeDurumu(t, b, f, on);
    klasorKimligi(t, b);
    const hepsi = dugumler(p.sections);
    lvdTestleri(t, b, hepsi, md, yayin);
    const makine = bul(hepsi, 'makine');
    for (const it of makine ? makine.n.list : []) {
      if (!it.keyRaw) continue;
      const deger = it.value.tr || '';
      t.konum(md.madde(makine.n, it));
      t.etiket(it.keyRaw, deger, `Makine › ${it.keyRaw}`);
      t.parca(C.gorevBul(it.keyRaw), deger, `Makine › ${it.keyRaw}`, { kesin: true });
    }
    const kosul = bul(hepsi, 'test kosullari');
    if (kosul) {
      const tarih = alan(kosul.n, 'tarih');
      const saat = alan(kosul.n, 'saat');
      const olcum = bul(hepsi, 'olcumler');
      const yer = md.madde(kosul.n, RaMd.field(kosul.n, 'tarih'));
      const saatYeri = md.madde(kosul.n, RaMd.field(kosul.n, 'saat'));
      t.konum(saatYeri.satir ? Object.assign({}, yer, { satirlar: [saatYeri.satir] }) : yer);
      if (tarih) t.ekle({ konu: 'test-tarihi', yer: 'Test koşulları', ham: `${tarih}${saat ? ` · ${saat}` : ''}`, tarih: C.tarihBul(tarih) || tarih, saat, imza: olcum ? olcumImzasi(olcum.n) : '' });
    }
    return t;
  }

  /* ─── DocumentX: kullanım kılavuzu (DATA dosyası) ───────── */

  async function kilavuzOku(b, ok) {
    const klasor = String(b.dosyalar[0].yol || `projects/${b.ad}/`).replace(/\/+$/, '');
    const adlar = (await ok.liste(b, klasor)) || [];
    const dataAdi = DXDataFile.pickDataFile(adlar);
    if (!dataAdi) throw new Error('DATA dosyası bulunamadı');
    const dosya = `${klasor}/${dataAdi}`;
    const veri = await ok.oku(b, dosya);
    if (veri == null) throw new Error('DATA dosyası okunamadı');
    const t = toplayici(b);
    const d = DXDataFile.parseData(veri);
    const olcu = {};
    for (const ad of d.order) {
      const blok = d.blocks[ad];
      const sutunlar = blok.columns || null;
      for (const e of blok.entries) {
        const anahtar = e.key;
        const yer = `DATA [${ad}] › ${anahtar}`;
        const sk = sade(anahtar);
        // Değerin satırı; çeviri satırları ("@en Etiket: değer") aynı değerin öbür yazımları
        const ceviri = Object.values(e.i18n || {}).map((x) => x.line).filter(Boolean);
        const kaynak = { dosya, satir: e.line, satirlar: ceviri };
        t.konum(kaynak);
        if (ad === 'PROJE' && sk === 'model') { t.kimlik('model', e.value, yer); continue; }
        if (/^(is numarasi|is no|makine seri numarasi|seri numarasi|seri no)$/.test(sk)) { t.kimlik('seri', e.value, yer); continue; }
        // Proje / sipariş no çoğunlukla seri numarasıdır: 7 haneli numara yazıyorsa karşılaştırılır
        if (/^(proje( \/ siparis)? no|siparis no|proje numarasi)$/.test(sk)) { if (/(^|\D)\d{7}(\D|$)/.test(String(e.value))) t.kimlik('seri', e.value, yer); continue; }
        metinSerileri(t, e, yer);
        if (/^musteri( adi| firmasi| firma| unvani)?$/.test(sk)) { t.kimlik('musteri', e.value, yer); continue; }
        if (e.cells && sutunlar) {
          // Çok sütunlu satır (motor / ısıtıcı listesi): bir bileşenin satırı; yalnız bileşen gücü ve marka / model alınır
          // (motorun beslemesi makinenin beslemesi değildir). İlk sütun anahtarsa hücreler bir kaydırılır.
          const kay = sutunlar.length === e.cells.length + 1 ? 1 : 0;
          let adet = 1;
          e.cells.forEach((h, i) => { if (/^adet\b/.test(sade(sutunlar[i + kay] || '')) && /^\d+$/.test(h.trim())) adet = Number(h); });
          e.cells.forEach((h, i) => {
            const sutun = sutunlar[i + kay] || '';
            const etiket = `${anahtar} — ${sutun}`;
            for (const o of C.etiketOlgulari(etiket, h, { belge: b.id, yer: `${yer} › ${sutun}`, kaynak }, ad)) {
              if (!['isitici', 'pompa'].includes(o.konu)) continue;
              if (adet > 1) o.degerler.push(...o.degerler.map((x) => ({ min: x.min * adet, max: x.max * adet })));
              t.olgular.push(o);
            }
            if (/marka|model/.test(sade(sutun))) t.parca(C.gorevBul(anahtar), h, `${yer} › ${sutun}`, { kesin: true });
          });
          continue;
        }
        t.etiket(anahtar, e.value, yer, ad);
        // Parçanın görevi anahtardan ("Hava basınç şalteri: …"); değerdeki kelimeler başka parçayı anlatıyor olabilir
        if (!/DOKUMAN/.test(ad)) t.parca(C.gorevBul(anahtar), e.value, yer, { kesin: true });
        if (/^(OLCULER|YERLESIM|TEKNIK)$/.test(ad) && C.etiketBirimi(anahtar) === 'mm') olcuTopla(olcu, sk, e.value, yer, e.line);
      }
    }
    // Ölçüler ayrı anahtarlarda: yerleri gösterilir, düzeltme tek satırda yapılamaz (ayri)
    for (const { satirlar, ...o } of olcuUclusu(olcu)) t.konum({ dosya, satir: satirlar[0], satirlar: satirlar.slice(1), ayri: true }).ekle(o);
    // project.yaml: kapaktaki model ve seri (DATA'da yoksa)
    const yaml = adlar.find((n) => /^project\.ya?ml$/i.test(n)) || adlar.find((n) => /\.ya?ml$/i.test(n));
    if (yaml) {
      const yYolu = `${klasor}/${yaml}`;
      const y = await ok.oku(b, yYolu).catch(() => null);
      const satirOf = y ? satirBulucu(y) : null;
      const m = y && y.match(/^\s*model_adi\s*:\s*['"]?([^'"\n#]+)/m);
      if (m) t.konum({ dosya: yYolu, satir: satirOf(m.index + m[0].length - 1) }).kimlik('model', m[1], `${yaml} › kapak.model_adi`);
      const s = y && y.match(/^\s*seri_no\s*:\s*['"]?([^'"\n#]+)/m);
      if (s) t.konum({ dosya: yYolu, satir: satirOf(s.index + s[0].length - 1) }).kimlik('seri', s[1], `${yaml} › kapak.seri_no`);
      if (y) kilavuzDilleri(t, b, y, yYolu);
    }
    klasorKimligi(t, b);
    return t;
  }

  /** Metnin içinde yazan seri numarası ("… (seri no 1234567)", "SN 1234567"): kopyalanan belgeden kalmış olabilir.
      Ölçüm cihazının seri numarası sayılmaz. */
  const SERI_METIN = /(?:seri\s*(?:no|numaras[ıi]|nr)|serial\s*(?:no|number)|serien\s*-?\s*nr|s\/n|\bsn)\.?\s*:?\s*(\d{7})(?!\d)/gi;
  function metinSerileri(t, e, yer) {
    if (/cihaz|olcer|kamera|kalibrasyon|sertifika/.test(sade(e.key))) return;
    const gorulen = new Set();
    for (const m of [e.value, ...Object.values(e.i18n || {}).map((x) => x.value)]) {
      for (const x of String(m || '').matchAll(SERI_METIN)) {
        if (gorulen.has(x[1])) continue;
        gorulen.add(x[1]);
        t.kimlik('seri', x[1], `${yer} (metinde)`);
      }
    }
  }

  /* Orijinal talimat dili: project.yaml > orijinal_dil (dil ya da liste); yazılmamışsa İngilizce (DocumentX kapağı da böyle
     basar: apps/documentx/codes/cover.js). 2006/42/AT Ek I 1.7.4.1: talimat AB resmî dillerinden birinde, "Orijinal
     talimatlar" üreticinin doğruladığı dil sürümünde, çeviriler orijinalle birlikte. */
  const AB_DILLERI = new Set(['bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'ga', 'hr', 'hu', 'it', 'lt', 'lv', 'mt', 'nl', 'pl', 'pt', 'ro', 'sk', 'sl', 'sv']);
  /** project.yaml'daki üst düzey anahtar: "diller: [tr, en]", "orijinal_dil: en" ya da alt satırlarda "- tr" */
  function yamlListe(y, anahtar) {
    const m = new RegExp(`^${anahtar}[ \\t]*:[ \\t]*(.*)$`, 'm').exec(y);
    if (!m) return null;
    const satir = y.slice(0, m.index).split('\n').length;
    const ic = m[1].replace(/#.*$/, '').trim();
    const liste = [];
    if (ic) liste.push(...ic.replace(/^\[|\]$/g, '').split(/[,\s]+/).map((x) => x.replace(/['"]/g, '').trim()).filter(Boolean));
    else {
      for (const l of y.slice(m.index + m[0].length).split('\n').slice(1)) {
        const x = /^\s+-\s*['"]?([A-Za-z-]+)/.exec(l);
        if (x) liste.push(x[1]);
        else if (l.trim() && !/^\s*#/.test(l)) break;
      }
    }
    return { liste: liste.map((x) => x.toLowerCase()), satir };
  }
  function kilavuzDilleri(t, b, y, yYolu) {
    const diller = yamlListe(y, 'diller');
    const varsayilan = yamlListe(y, 'varsayilan_dil');
    const orijinal = yamlListe(y, 'orijinal_dil');
    const dl = diller ? diller.liste : [];
    const acik = !!(orijinal && orijinal.liste.length);
    // Yazılmamışsa orijinal İngilizcedir (DocumentX kapağı da öyle basar: apps/documentx/codes/cover.js); TR, DE … çeviri
    const or = acik ? orijinal.liste : ['en'];
    const anahtar = acik ? 'orijinal_dil' : 'orijinal_dil (yazılmamış: EN)';
    const konum = { dosya: yYolu, satir: ((acik ? orijinal : varsayilan) || diller || {}).satir };
    const ceviri = dl.filter((d) => !or.includes(d));
    t.konum(konum).ekle({ konu: 'kilavuz-dil', yer: `project.yaml › ${anahtar}`, ham: `orijinal: ${or.join(', ')}${ceviri.length ? ` · çeviri: ${ceviri.join(', ')}` : ''}`, diller: dl, orijinal: or, ceviri, acik });
    // Yazılmamışsa (TR varsayılan) ve AB dillerine çeviri varsa: makine AB'ye gidiyor demektir. "orijinal_dil: tr" bilerek yazılmışsa sorulmaz.
    if (!acik && !or.some((d) => AB_DILLERI.has(d)) && ceviri.some((d) => AB_DILLERI.has(d))) {
      const B = (l) => l.map((x) => x.toUpperCase()).join(', ');
      t.bulgular.push({ seviye: 'eksik', konu: 'kilavuz-dil', icBelge: true, baslik: 'Kılavuz: orijinal talimat AB dilinde değil',
        aciklama: `Orijinal ${B(or)}; ${B(ceviri)} kapağa "Orijinal talimatların çevirisi / Translation of the original instructions" diye basılıyor. 2006/42/AT Ek I 1.7.4.1: talimat AB resmî dillerinden birinde hazırlanır, "Orijinal talimatlar" üreticinin doğruladığı dil sürümüne yazılır, çeviriler orijinalle birlikte verilir. Doğrulanan EN / DE sürümü project.yaml'da "orijinal_dil: en" (ya da [en, de]) ile orijinal yapılır; makine Türkiye'de kalacaksa "orijinal_dil: tr" yazın.`,
        kayitlar: [{ belge: b.id, yer: `project.yaml › ${anahtar}`, ham: B(or), ayrik: true, kaynak: konum }] });
    }
  }

  /** DATA'daki ayrı ölçü anahtarları (genişlik / boy / yükseklik) */
  function olcuTopla(olcu, sk, deger, yer, satir) {
    // Ölçülen şey anahtarın başında ("Taşıma arabası boyu" elenir, "Gövde boyu — taşıma arabası hariç" alınır)
    const konu = sk.split(/ — | - | \(/)[0];
    if (/kapak acik|acikken/.test(sk) || /ambalaj|kabin|sepet|araba|pano|agiz|yukleme|parca|nozul|cap|filtre|tank|kanal/.test(konu)) return;
    const v = C.sayi(String(deger).replace(/[^\d.,]/g, ''));
    if (!v) return;
    // Kökler ekleri de kapsar: genişlik / genişliği, yükseklik / yüksekliği
    const tur = /genisli/.test(konu) ? 'g' : /\bboy|derinli|uzunlu/.test(konu) ? 'd' : /yuksekli/.test(konu) ? 'y' : null;
    if (!tur) return;
    // Gövde ölçüsü ya da çıkıntılar dahil toplam ölçü ("Toplam genişlik — … dahil", "Buhar tahliye fanı dahil yükseklik")
    const cesit = /govde/.test(konu) ? 'govde' : /toplam|dahil|\bdis\b/.test(sk) ? 'dis' : 'diger';
    (olcu[tur] = olcu[tur] || []).push({ v, cesit, yer, ham: `${deger}`, satir });
  }
  /** Ölçü olgusu; satirlar: kullanılan anahtarların satırları (ayrı satırlarda: tek satırda düzeltilmez) */
  function olcuUclusu(olcu) {
    if (!olcu.g || !olcu.d || !olcu.y) return [];
    const sec = (l, ...cesitler) => cesitler.map((c) => l.find((x) => x.cesit === c)).find(Boolean) || null;
    const govde = [sec(olcu.g, 'govde', 'diger', 'dis'), sec(olcu.d, 'govde', 'diger', 'dis'), sec(olcu.y, 'govde', 'diger', 'dis')];
    const dis = [sec(olcu.g, 'dis', 'govde', 'diger'), sec(olcu.d, 'dis', 'govde', 'diger'), sec(olcu.y, 'dis', 'govde', 'diger')];
    const adaylar = [govde];
    if (dis.some((x, i) => x !== govde[i])) adaylar.push(dis);
    const yaz = (a) => `${a.map((x) => C.fmt(x.v)).join(' × ')} mm`;
    const satirlar = [...new Set(adaylar.flat().map((x) => x.satir).filter(Boolean))].sort((a, b) => a - b);
    return [{ konu: 'olcu', yer: 'DATA › ölçüler', ham: yaz(govde) + (adaylar[1] ? ` (çıkıntılar dahil: ${yaz(dis)})` : ''), boyutlar: adaylar.map((a) => a.map((x) => x.v)), satirlar }];
  }

  /* ─── ELECTRICX: pano malzeme listesi (KUTU) ─────────────── */

  const etiketsiz = (s) => bosluk(htmlsiz(s));
  function hucreler(satir) {
    const out = [];
    const rx = /<td([^>]*)>([\s\S]*?)<\/td>/g;
    let m;
    while ((m = rx.exec(satir))) out.push({ sinif: (m[1].match(/class="([^"]*)"/) || [])[1] || '', metin: etiketsiz(m[2]) });
    return out;
  }
  const nitelik = (etiket, ad) => { const m = etiket.match(new RegExp(`\\b${ad}="([^"]*)"`)); return m ? htmlsiz(m[1]) : null; };

  async function panoOku(b, ok) {
    const t = toplayici(b);
    const projeYolu = b.dosyalar.find((f) => /\/proje\.json$/.test(f.yol));
    const pj = projeYolu ? projeYolu.yol : null;
    const kok = String(b.dosyalar[0].yol).replace(/^(KUTU\/projeler\/[^/]+)\/.*$/, '$1');
    const p = pj ? jsonOku(await ok.oku(b, pj)) : null;
    if (p) {
      t.konum({ dosya: pj, json: ['seri'] }).kimlik('seri', p.seri, 'proje.json › seri');
      t.konum({ dosya: pj, json: ['model'] }).kimlik('model', p.model, 'proje.json › model');
      t.konum({ dosya: pj, json: ['firma'] }).kimlik('musteri', p.firma, 'proje.json › firma');
    }
    klasorKimligi(t, b);
    const pafta = (p && p.pafta && `${kok}/${p.pafta}`) || (b.dosyalar.find((f) => /\.html?$/i.test(f.yol) && !/\/surumler\//.test(f.yol)) || {}).yol;
    const h = pafta ? await ok.oku(b, pafta) : null;
    if (h == null) {
      if (!p) throw new Error('pafta okunamadı');
      t.konum({ dosya: pj, json: ['besleme'] });
      if (p.besleme) beslemeSatiri(t, p.besleme, 'proje.json › besleme');
      return t;
    }
    const satirOf = satirBulucu(h);
    const yerde = (i) => ({ dosya: pafta, satir: satirOf(i) });
    // Besleme satırı proje.json'da da yazar (besleme, güç, akım): düzeltmede ikisi birlikte değişir (ek)
    const sup = h.match(/<p class="supply"[^>]*>([\s\S]*?)<\/p>/);
    const ek = p && pj ? ['besleme', 'guc', 'akim'].filter((k) => typeof p[k] === 'string' && p[k]).map((k) => ({ dosya: pj, json: [k] })) : [];
    t.konum(sup ? Object.assign(yerde(sup.index), { ek }) : pj ? { dosya: pj, json: ['besleme'] } : { dosya: pafta });
    beslemeSatiri(t, sup ? etiketsiz(sup[1]) : (p && p.besleme) || '', 'Başlık › besleme satırı');
    // Başlık hücreleri (yeni şablon): Ana kesme, Makine anma akımı …
    let m;
    const dl = /<dt>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g;
    while ((m = dl.exec(h))) {
      const etiket = etiketsiz(m[1]);
      const deger = etiketsiz(m[2]);
      t.konum(yerde(m.index + m[0].lastIndexOf('<dd')));
      t.etiket(etiket, deger, `Başlık › ${etiket}`);
      t.parca(C.gorevBul(etiket), deger, `Başlık › ${etiket}`, { kesin: true });
    }
    // Yükler: "1. Yıkama pompası" · "3 kW · termik + kontaktör"
    const yukler = { isitici: [], pompa: [] };
    const yk = /<p class="v"[^>]*>([\s\S]*?)<\/p>\s*<p class="s"[^>]*>([\s\S]*?)<\/p>/g;
    while ((m = yk.exec(h))) {
      const ad = etiketsiz(m[1]);
      const deger = etiketsiz(m[2]);
      const satir = satirOf(m.index + m[0].lastIndexOf('<p class="s"'));
      for (const o of C.etiketOlgulari(ad, deger, {})) if (yukler[o.konu]) yukler[o.konu].push({ ad, ham: deger, d: o.degerler[0], satir });
    }
    for (const [konu, l] of Object.entries(yukler)) {
      if (!l.length) continue;
      const degerler = l.map((x) => ({ min: x.d.min, max: x.d.max }));
      if (l.length > 1) { const s = degerler.reduce((a, x) => a + x.min, 0); degerler.push({ min: s, max: s }); }
      t.konum({ dosya: pafta, satir: l[0].satir, satirlar: l.slice(1).map((x) => x.satir), ayri: l.length > 1 });
      t.ekle({ konu, yer: 'Yükler', ham: l.map((x) => `${x.ad}: ${C.olculer(x.ham).filter((d) => d.tur === 'kW').map((d) => d.ham)[0] || x.ham}`).join(' · '), degerler });
    }
    // Hesap tablosu toplamları: eşzamanlı çalışmada nominal akım ve makine anma akımı
    const sum = /<tr class="sum">([\s\S]*?)<\/tr>/g;
    while ((m = sum.exec(h))) {
      const hc = hucreler(m[1]);
      if (hc.length < 2) continue;
      const etiket = hc[0].metin;
      if (!/nominal akim|anma akimi/.test(sade(etiket))) continue;
      t.konum(yerde(m.index));
      t.etiket(etiket, hc[hc.length - 1].metin, `Hesap › ${etiket}`);
    }
    // Depo listesi
    const stoklar = new Map();
    const depoMetni = [];
    const kalemler = [];
    const depoyaEkle = (kod, ad, adet, satir, bicim) => {
      depoMetni.push(`${kod} ${ad}`);
      const gorev = C.gorevBul(ad);
      t.konum({ dosya: pafta, satir });
      t.parca(gorev, `${ad} (${C.fmt(adet)} adet)`, `Depo listesi › ${kod || ad}`, { liste: true });
      kalemler.push({ gorev, kodlar: C.parcaKodlari(ad) });
      if (STOK_RX.test(kod)) {
        const s = stoklar.get(kod) || { adet: 0, ad, yerler: [] };
        s.adet += adet;
        s.yerler.push({ dosya: pafta, satir, adet, html: bicim });
        stoklar.set(kod, s);
      }
    };
    const eski = h.match(/<section class="depot"[^>]*>([\s\S]*?)<\/section>/);
    if (eski) {
      const taban = eski.index + eski[0].indexOf(eski[1]);
      const sr = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
      while ((m = sr.exec(eski[1]))) {
        const hc = hucreler(m[1]);
        if (hc.length < 3) continue;
        const adetH = hc.find((x) => /\badet\b/.test(x.sinif));
        const adH = hc.filter((x) => !/foto|adet/.test(x.sinif))[1];
        const kod = (hc[0].metin.match(/^\d{2} \d{5}/) || [hc[0].metin.split(' ')[0]])[0];
        if (adH) depoyaEkle(kod, adH.metin, Number((adetH && adetH.metin.replace(',', '.')) || 1) || 1, satirOf(taban + m.index), adetH ? 'hucre' : null);
      }
    }
    const yeni = /<tr\b[^>]*\bdata-code="[^"]*"[^>]*>/g;
    while ((m = yeni.exec(h))) {
      const kod = bosluk(nitelik(m[0], 'data-code'));
      depoyaEkle(kod, bosluk(nitelik(m[0], 'data-name')), Number(String(nitelik(m[0], 'data-qty') || '1').replace(',', '.')) || 1, satirOf(m.index), 'nitelik');
    }
    t.konum({ dosya: pafta });
    if (stoklar.size) t.ekle({ konu: 'stok', yer: 'Depo listesi', ham: `${stoklar.size} stok kodu`, stoklar });
    t.liste(kalemler, 'Depo listesi');
    // Belge içi: yerleşim çiziminde ve satırlarda yazan parça kodu depo listesinde yoksa
    if (depoMetni.length) panoIcDenetim(t, b, h, depoMetni, pafta);
    return t;
  }

  /** "380 V · 50 Hz · Pano 710x710 mm · Tablo gücü 22,74 kW · Tablo akımı 39,7 A" */
  function beslemeSatiri(t, satir, yer) {
    if (!satir) return;
    const parcalar = bolumle(satir);
    const besleme = parcalar.filter((p) => /\d\s?(V|Hz|HZ)\b/.test(p) && !/tablo|pano/i.test(p)).join(' ');
    if (besleme) t.etiket('Besleme', besleme, yer);
    for (const p of parcalar) if (/^tablo g[üu]c[üu]/i.test(p)) t.etiket('Tablo gücü', p, yer);
  }

  function panoIcDenetim(t, b, h, depoMetni, pafta) {
    const depoKodlari = new Set(depoMetni.flatMap((s) => C.parcaKodlari(s)));
    const depoSikisik = sikistir(depoMetni.join(' '));
    const cizim = [];
    const tx = /<text\b[^>]*>([^<]*)<\/text>/g;
    let m;
    while ((m = tx.exec(h))) cizim.push(htmlsiz(m[1]));
    const yazim = [];
    const aranan = [];
    for (const kod of new Set(cizim.flatMap((s) => C.parcaKodlari(s)))) {
      if (depoSikisik.includes(kod)) continue;
      const yakin = [...depoKodlari].filter((d) => C.benzerKod(kod, d));
      if (yakin.length) { yazim.push(`${kod} ↔ ${yakin.join(', ')}`); aranan.push(kod, ...yakin); }
    }
    const stokYok = [...new Set(cizim.filter((s) => STOK_RX.test(bosluk(s))).map(bosluk))].filter((k) => !depoMetni.some((d) => d.startsWith(k)));
    // Kaydın yeri: dosya ve aranacak kodlar (karşılaştırma ekranı geçtikleri satırları işaretler)
    if (yazim.length) {
      t.bulgular.push({ seviye: 'fark', konu: 'pano-ic', baslik: 'Pano listesi: yerleşim çiziminde farklı parça kodu', icBelge: true,
        aciklama: `Pano yerleşim çizimindeki kod depo listesinde neredeyse aynı ama farklı yazılmış (${yazim.join('; ')}).`,
        kayitlar: [{ belge: b.id, yer: 'Pano yerleşimi ↔ depo listesi', ham: yazim.join('; '), ayrik: true, kaynak: { dosya: pafta, ara: aranan, kod: true } }] });
    }
    if (stokYok.length) {
      t.bulgular.push({ seviye: 'eksik', konu: 'pano-ic', baslik: 'Pano listesi: yerleşimdeki stok kodu depo listesinde yok', icBelge: true,
        aciklama: stokYok.join(', '), kayitlar: [{ belge: b.id, yer: 'Pano yerleşimi ↔ depo listesi', ham: stokYok.join(', '), ayrik: true, kaynak: { dosya: pafta, ara: stokYok } }] });
    }
  }

  /* ─── ELECTRICX: elektrik şeması (PDF) ─────────────────── */

  /** Yazılar konumlarından okunur (kabuk/sema-cekirdek.js). Olgunun yeri dosya satırı değil PDF sayfasıdır: { pdf, sayfa } */
  async function semaOku(b, ok) {
    const yol = Sema.dosyaSec(b.dosyalar.map((f) => f.yol));
    if (!yol) throw new Error('şemanın PDF dosyası yok');
    const sf = ok.pdf ? await ok.pdf(b, yol) : null;
    if (!sf) throw new Error('PDF okunamadı');
    const r = Sema.coz(sf);
    if (!r.yazi) throw new Error('PDF taranmış görüntü; içinde okunacak yazı yok');
    const t = toplayici(b);
    const yerde = (s) => t.konum({ pdf: yol, sayfa: s });
    if (r.seri) yerde(r.seri.s).kimlik('seri', r.seri.ham, `Antet (s. ${r.seri.s})`);
    if (r.model) yerde(r.model.s).kimlik('model', r.model.ham, `Antet (s. ${r.model.s})`);
    klasorKimligi(t, b);
    if (r.besleme) yerde(r.besleme.s).etiket('Besleme', r.besleme.ham, `Besleme ucu (s. ${r.besleme.s})`);
    if (r.anaSalter) {
      const { a, ham, s } = r.anaSalter;
      yerde(s).ekle({ konu: 'ana-salter', yer: `Ana şalter (s. ${s})`, ham, degerler: [{ min: a, max: a }] });
    }
    // Pompalar: pano listesinin yükleriyle aynı kural (birden çoksa toplamları da değer sayılır)
    const pompalar = r.motorlar.filter((m) => C.etiketKonulari(m.ad).includes('pompa'));
    if (pompalar.length) {
      const degerler = pompalar.map((m) => ({ min: m.kw, max: m.kw }));
      if (pompalar.length > 1) { const s = pompalar.reduce((a, m) => a + m.kw, 0); degerler.push({ min: s, max: s }); }
      yerde(pompalar[0].s).ekle({ konu: 'pompa', yer: `Motorlar (s. ${[...new Set(pompalar.map((m) => m.s))].join(', ')})`,
        ham: pompalar.map((m) => `${m.no} ${m.ad}: ${m.ham}`).join(' · '), degerler });
    }
    for (const p of r.parcalar) yerde(p.s).parca(p.gorev, p.kodlar.join(' · '), `Şema (s. ${p.s})`, { kesin: true });
    if (r.kodlar.size) {
      const ilk = [...r.kodlar.values()][0];
      yerde(ilk).ekle({ konu: 'semakod', yer: 'Şemadaki pano parçaları', ham: `${r.kodlar.size} parça kodu`, semakodlar: r.kodlar });
    }
    return t;
  }

  /* ─── LAYOUTX ───────────────────────────────────────────── */

  async function layoutOku(b, ok) {
    const dosya = ilkDosya(b, /-layout-veri\.json$/);
    const j = jsonOku(await ok.oku(b, dosya));
    if (!j) throw new Error('layout verisi okunamadı');
    const t = toplayici(b);
    const yerde = (...json) => t.konum({ dosya, json });
    const mk = j.makine || {};
    yerde('makine', 'seri_no').kimlik('seri', mk.seri_no, 'Makine › seri no');
    yerde('makine', 'model').kimlik('model', mk.model, 'Makine › model');
    yerde('makine', 'musteri').kimlik('musteri', mk.musteri, 'Makine › müşteri');
    klasorKimligi(t, b);
    const el = j.elektrik || {};
    if (el.gerilim_v != null && el.gerilim_v !== '') yerde('elektrik', 'gerilim_v').etiket('Besleme gerilimi (V)', String(el.gerilim_v), 'Elektrik › gerilim (V)');
    if (el.besleme) yerde('elektrik', 'besleme').etiket('Besleme', tr(el.besleme), 'Elektrik › besleme');
    if (el.toplam_guc_kw != null && el.toplam_guc_kw !== '') yerde('elektrik', 'toplam_guc_kw').etiket('Toplam güç (kW)', String(el.toplam_guc_kw), 'Elektrik › toplam güç (kW)');
    if (el.ana_salter_a != null && el.ana_salter_a !== '') yerde('elektrik', 'ana_salter_a').etiket('Ana şalter (A)', String(el.ana_salter_a), 'Elektrik › ana şalter (A)');
    if (el.kumanda) yerde('elektrik', 'kumanda').etiket('Kumanda devresi gerilimi', tr(el.kumanda), 'Elektrik › kumanda');
    const yukler = { isitici: [], pompa: [] };
    (Array.isArray(el.yukler) ? el.yukler : []).forEach((y, i) => {
      const ad = tr(y && y.ad);
      const kw = String(y == null || y.kw == null ? '' : y.kw);
      if (!ad || !/\d/.test(kw)) return;
      for (const o of C.etiketOlgulari(ad, /kw|w\b/i.test(kw) ? kw : `${kw} kW`, {})) if (yukler[o.konu]) yukler[o.konu].push({ ad, kw, d: o.degerler[0], json: ['elektrik', 'yukler', i, 'kw'] });
    });
    for (const [konu, l] of Object.entries(yukler)) {
      if (!l.length) continue;
      t.konum(l.length === 1 ? { dosya, json: l[0].json } : { dosya, jsonlar: l.map((x) => x.json) });
      t.ekle({ konu, yer: 'Elektrik › yükler', ham: l.map((x) => `${x.ad}: ${x.kw} kW`).join(' · '), degerler: l.map((x) => ({ min: x.d.min, max: x.d.max })) });
    }
    const pn = j.pnomatik || {};
    if (pn.basinc) yerde('pnomatik', 'basinc').etiket('Basınçlı hava basıncı', tr(pn.basinc), 'Pnömatik › basınç');
    const di = j.diger || {};
    if (di.sicaklik) yerde('diger', 'sicaklik').etiket('Çalışma sıcaklığı', tr(di.sicaklik), 'Diğer › sıcaklık');
    const g = j.geometri || {};
    const v = [g.boy, g.en, g.yukseklik].map((x) => C.sayi(String(x == null ? '' : x)));
    // Ölçüler ayrı alanlarda (boy, en, yükseklik): yerleri gösterilir, tek değerle düzeltilmez
    t.konum({ dosya, jsonlar: [['geometri', 'boy'], ['geometri', 'en'], ['geometri', 'yukseklik']], ayri: true });
    if (v.every((x) => x > 0)) t.ekle({ konu: 'olcu', yer: 'Geometri (boy × en × yükseklik)', ham: `${v.map(C.fmt).join(' × ')} mm`, boyutlar: [v] });
    (Array.isArray(j.olcu_satirlari) ? j.olcu_satirlari : []).forEach((s, i) => {
      const ad = tr(s && s.ad);
      if (ad) yerde('olcu_satirlari', i, 'deger').etiket(ad, tr(s.deger), `Ölçüler › ${ad}`);
    });
    return t;
  }

  /* ─── WARRANTYX: garanti ve CE ──────────────────────────── */

  async function garantiOku(b, ok) {
    const dosya = b.dosyalar[0].yol;
    const j = jsonOku(await ok.oku(b, dosya));
    if (!j) throw new Error('garanti belgesi okunamadı');
    const t = toplayici(b);
    t.konum({ dosya, json: ['seriNo'] }).kimlik('seri', j.seriNo, 'Seri no');
    t.konum({ dosya, json: ['model'] }).kimlik('model', j.model, 'Model');
    t.konum({ dosya, json: ['musteri'] }).kimlik('musteri', j.musteri, 'Müşteri');
    return t;
  }

  async function ceOku(b, ok) {
    const dosya = b.dosyalar[0].yol;
    const j = jsonOku(await ok.oku(b, dosya));
    if (!j) throw new Error('CE belgesi okunamadı');
    const t = toplayici(b);
    t.konum({ dosya, json: ['seriNo'] }).kimlik('seri', j.seriNo, 'Seri no');
    t.konum({ dosya, json: ['model'] }).kimlik('model', j.model, 'Model');
    t.konum({ dosya, json: ['musteri'] }).kimlik('musteri', j.musteri, 'Müşteri');
    if (j.imalYili) t.konum({ dosya, json: ['imalYili'] }).etiket('İmal yılı', String(j.imalYili), 'İmal yılı');
    if (j.lvdRapor) t.konum({ dosya, json: ['lvdRapor'] }).ekle({ konu: 'lvd-no', atif: true, yer: 'LVD rapor no', ham: String(j.lvdRapor), metin: String(j.lvdRapor) });
    if (j.riskRapor) t.konum({ dosya, json: ['riskRapor'] }).ekle({ konu: 'ra-no', atif: true, yer: 'Risk analizi rapor no', ham: String(j.riskRapor), metin: String(j.riskRapor) });
    return t;
  }

  /* ─── Makine kaydı: kimliğin sahibi (docx-veri/docx/makineler/<seri>.json) ── */

  async function kayitOku(b, ok) {
    const dosya = b.dosyalar[0].yol;
    const j = jsonOku(await ok.oku(b, dosya));
    if (!j) throw new Error('makine kaydı okunamadı');
    const t = toplayici(b);
    t.konum({ dosya, json: ['seri'] }).kimlik('seri', j.seri, 'Seri no');
    t.konum({ dosya, json: ['model'] }).kimlik('model', j.model, 'Model');
    t.konum({ dosya, json: ['musteri'] }).kimlik('musteri', j.musteri, 'Müşteri');
    if (j.yil) t.konum({ dosya, json: ['yil'] }).etiket('Üretim yılı', String(j.yil), 'Üretim yılı');
    return t;
  }

  /* ─── Makine ────────────────────────────────────────────── */

  const OKUYUCULAR = {
    kayit: kayitOku,
    bom: bomOku, pid: pidOku, pnomatik: pnomatikOku, kodlar: kodlarOku, risk: riskOku, lvd: lvdOku,
    kilavuz: kilavuzOku, pano: panoOku, sema: semaOku, layout: layoutOku, garanti: garantiOku, ce: ceOku
  };
  /** Olgunun belgesi: "<belge>::plaka" (risk analizindeki isim plakası fotoğrafı) asıl belgeye bağlıdır */
  const anaBelge = (id) => String(id).split('::')[0];
  const ALT_KAYNAK = { plaka: 'isim plakası fotoğrafı' };
  const altKaynak = (id) => ALT_KAYNAK[String(id).split('::')[1]] || '';

  /** Karşılaştırılmayan türler ve nedeni */
  const ATLANAN = { etiket: 'Buton / lamba yerleşim etiketi; teknik değer içermiyor' };

  /**
   * Makinenin belgelerini okur, karşılaştırır. Makine kaydı varsa karşılaştırmaya katılır (kimliğin sahibidir).
   * @param makine { seri, belgeler, kayitBelgesi } (makine sayfasının topla() çıktısı)
   * @param okuyucu { oku(belge, yol), pdf(belge, yol), liste(belge, klasor) }
   * @param secenek { ilerleme(okunan, toplam) }
   * @returns { bulgular, olgular, belgeler: [{ belge, durum: 'okundu' | 'okunamadi' | 'atlandi', neden, olgu }] }
   */
  async function denetle(makine, okuyucu, secenek) {
    const ilerleme = (secenek && secenek.ilerleme) || (() => {});
    const olgular = [];
    const icBulgular = [];
    const belgeler = [];
    const hepsi = makine.kayitBelgesi ? [makine.kayitBelgesi, ...makine.belgeler] : makine.belgeler;
    const okunacak = hepsi.filter((b) => OKUYUCULAR[b.tur]);
    let biten = 0;
    ilerleme(0, okunacak.length);
    for (const b of makine.belgeler) if (!OKUYUCULAR[b.tur]) belgeler.push({ belge: b.id, durum: 'atlandi', neden: ATLANAN[b.tur] || 'Bu belge türü karşılaştırılmıyor' });
    await Promise.all(okunacak.map(async (b) => {
      try {
        const t = await OKUYUCULAR[b.tur](b, okuyucu);
        olgular.push(...t.olgular);
        icBulgular.push(...t.bulgular);
        belgeler.push({ belge: b.id, durum: 'okundu', olgu: t.olgular.length });
      } catch (e) {
        belgeler.push({ belge: b.id, durum: 'okunamadi', neden: (e && e.message) || String(e) });
      } finally {
        biten += 1;
        ilerleme(biten, okunacak.length);
      }
    }));
    const sira = new Map(hepsi.map((b, i) => [b.id, i]));
    const s = (id) => sira.get(anaBelge(id)) * 2 + (id.includes('::') ? 1 : 0);
    belgeler.sort((a, b) => s(a.belge) - s(b.belge));
    olgular.sort((a, b) => s(a.belge) - s(b.belge));
    // Standart pakette test sonucu olmaz: makineye tanımlanırken kalite formundan yazılır (kabuk/paket.js)
    const ic = M.paketMi(makine) ? icBulgular.filter((x) => !x.sonucsuz) : icBulgular;
    const bulgular = C.karsilastir(olgular, { seri: M.paketMi(makine) ? C.sikistir(makine.seri) : makine.seri, bulgular: ic });
    return { bulgular, olgular, belgeler };
  }

  return { denetle, OKUYUCULAR, ATLANAN, bolumle, anaBelge, altKaynak };
});
