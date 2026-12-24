/* Elektrik şeması (PDF) okuyucusu: sayfalardaki yazıları konumlarıyla alır, denetimin karşılaştıracağı değerleri çıkarır.
   Dosyaya erişmez. pdf.js uygulamanınkidir (apps/electricx/SEMA/uygulama/pdf.min.js); tarayıcıda kabuk/makine.js,
   Node'da araclar/yerel-veri.mjs yükleyip verir.
     sayfalar(pdfjs, bayt) → Promise<[{ no, yazilar: [{ s, x, y, o }] }]>   x: sol, o: orta, y: üstten (punto; pafta 1191 × 842)
     coz(sayfalar) → { seri, model, besleme, anaSalter, motorlar, parcalar, kodlar, yazi }   her değerde s: sayfa no
   Şemada etiket ile değer ayrı yazılardır; bağ konumdan kurulur (motorun gücü "-M1"in altında, adı onun altında).
   Emin olunamayan değer alınmaz: yanlış çelişki, eksik değerden kötüdür. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.DocxSemaCekirdek = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const bosluk = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  async function sayfalar(pdfjs, bayt) {
    // pdf.js verilen diziyi sahiplenir: kopyası verilir
    const gorev = pdfjs.getDocument({ data: new Uint8Array(bayt), isEvalSupported: false, verbosity: 0 });
    const belge = await gorev.promise;
    try {
      const out = [];
      for (let no = 1; no <= belge.numPages; no += 1) {
        const sayfa = await belge.getPage(no);
        const v = sayfa.getViewport({ scale: 1 }).transform;
        const icerik = await sayfa.getTextContent();
        const gorulen = new Set(); // aynı yazı üst üste iki kez basılabiliyor
        const yazilar = [];
        for (const it of icerik.items) {
          const s = bosluk(it.str);
          if (!s) continue;
          const [a, b, , , e, f] = it.transform;
          const nokta = (px, py) => [v[0] * px + v[2] * py + v[4], v[1] * px + v[3] * py + v[5]];
          const [x, y] = nokta(e, f);
          const boy = Math.hypot(a, b) || 1;
          const [ox] = nokta(e + (a / boy) * (it.width || 0) / 2, f + (b / boy) * (it.width || 0) / 2);
          const k = `${s}|${Math.round(x)}|${Math.round(y)}`;
          if (gorulen.has(k)) continue;
          gorulen.add(k);
          yazilar.push({ s, x, y, o: ox });
        }
        out.push({ no, yazilar });
        sayfa.cleanup();
      }
      return out;
    } finally {
      await gorev.destroy();
    }
  }

  /** Bazı şemalarda aralık çizgisi yazıya geçmiyor: "380415 V" → "380–415 V" */
  const gerilimDuzelt = (s) => s.replace(/\b([1-6]\d0|415|690)([1-6]\d0|415|690)(?=\s*V)/i, '$1–$2');

  /* Üretici kodunun ailesi → parçanın görevi (kabuk/denetim-cekirdek.js > GOREVLER). ad: karşılaştırılan yazım
     (güvenlik kontrolörünün uç adları "G9SP-2:SO5" parça kodu değildir) */
  const AILELER = [
    { k: /^YKL\d{3}/, g: 'ana-salter' },
    { k: /^A9R\d{5}$/, g: 'kacak-akim' },
    { k: /^MKS-?\d/, g: 'faz-rolesi' },
    { k: /^(LR2K|LRK2|LRD)\d/, g: 'termik' },
    { k: /^GV[23][A-Z]{1,2}\d/, g: 'termik' },
    { k: /^G9SP/, g: 'guvenlik-rolesi', ad: (s) => (s.match(/^G9SP-N\d{2}S/) || ['G9SP'])[0] },
    { k: /^G9SB-?\d{3}/, g: 'guvenlik-rolesi' },
    { k: /^(VFD\d{3}|3G3[A-Z]{1,2}-)/, g: 'surucu' },
    { k: /^CP[12][EL]-/, g: 'plc' },
    { k: /^(NB\d{1,2}W|KTP\d{3})/, g: 'hmi' },
    { k: /^MDR-?\d/, g: 'guc-kaynagi' },
    { k: /^OC ?990/, g: 'sicaklik-kontrol' },
    { k: /^D4N[LS]?\b/, g: 'kapak-salteri' }
  ];
  /** Pano malzeme listesinde de olması beklenen parçalar: sigorta, kaçak akım, termik, motor koruma, kontaktör, sürücü */
  const PANO_KODU = /^(A9[FRK]\d{5}|LR2K\d{4}|LRK\d{5}|GV[23][A-Z]{1,2}\d{2}|LC1[DK]\d{2,4}[A-Z]\d|VFD\d{3}[A-Z]{2}\d{2}[A-Z](-\d)?|YKL\d{3}[M0]\d{2}|MKS-?\d{2})$/;

  const KW = /^(\d{1,3}(?:[.,]\d{1,3})?) ?KW$/i;
  const AMPER = /^(\d{1,4}) ?A$/;

  function beslemeBul(sf) {
    for (const p of sf) {
      const l = p.yazilar.filter((w) => /^\d{3}\D{0,3}(\d{3})?\s?V(AC)?\s+\d{2}([-–/ ]+\d{2})?\s?HZ$/i.test(w.s));
      if (l.length) {
        const w = l.sort((a, b) => b.y - a.y || a.x - b.x)[0]; // şebeke ucu sayfanın en altında
        return { ham: gerilimDuzelt(w.s), s: p.no, x: w.x, y: w.y };
      }
    }
    return null;
  }

  /** Ana şalter: besleme ucunun hemen üstündeki (hattın ilk) cihazın akımı. Ayarlı kesicide ("TM 100 D", "70-100 A") anma akımı */
  function anaSalterBul(p, bes) {
    const yakin = p.yazilar.filter((w) => w.x > bes.x - 80 && w.x < bes.x + 60 && w.y < bes.y && w.y > bes.y - 320);
    const l = yakin.filter((w) => AMPER.test(w.s) || /^\d{2,4} ?[-–] ?\d{2,4} ?A$/.test(w.s)).sort((a, b) => b.y - a.y);
    if (!l.length) return null;
    const w = l[0];
    const tm = yakin.find((t) => /^TM ?\d{2,4} ?D?$/.test(t.s) && Math.abs(t.y - w.y) < 45);
    if (tm) return { a: Number(tm.s.match(/\d+/)[0]), ham: `${tm.s} (${w.s})`, s: p.no };
    const m = w.s.match(AMPER);
    return m ? { a: Number(m[1]), ham: w.s, s: p.no } : null;
  }

  /** Motorlar: "-M2", altında gücü, onun altında adı (tek ya da birkaç satır) */
  function motorlariBul(p) {
    const out = [];
    for (const m of p.yazilar) {
      if (!/^-?M\d{1,2}$/.test(m.s) || m.y < 500) continue;
      const guc = p.yazilar.find((w) => KW.test(w.s) && Math.abs(w.x - m.x) < 45 && w.y - m.y > 2 && w.y - m.y < 25);
      if (!guc) continue;
      const ad = p.yazilar.filter((w) => w.y - m.y > 28 && w.y - m.y < 90 && w.y < 795 && Math.abs(w.o - guc.o) < 75
        && /[A-ZÇĞİÖŞÜ]{3}/i.test(w.s) && !/^X\d/.test(w.s)).sort((a, b) => a.y - b.y).map((w) => w.s).join(' ');
      out.push({ no: m.s.replace(/^-/, ''), kw: Number(guc.s.match(KW)[1].replace(',', '.')), ham: guc.s, ad, s: p.no });
    }
    return out;
  }

  /** Antet: seri numarası ("SN 1234567") ve model. Boyu yazmayan genel ad ("LYM1") ya da boy listesi model sayılmaz */
  function antetBul(p) {
    const alt = p.yazilar.filter((w) => w.y > 800 && w.x > 270 && w.x < 540);
    const sn = alt.map((w) => w.s.match(/^SN[ :.]*(\d{7})$/)).find(Boolean);
    const model = alt.find((w) => /^[A-Z]{3}\b.*\b(M?\d{3,4})\b/.test(w.s) && !/\d\s?\/\s?\d/.test(w.s));
    return { seri: sn ? sn[1] : '', model: model ? model.s : '' };
  }

  function coz(sf) {
    const r = { seri: null, model: null, besleme: null, anaSalter: null, motorlar: [], parcalar: [], kodlar: new Map(), yazi: 0 };
    const parcalar = new Map(); // görev → Map(kod → sayfa)
    const motor = new Set();
    for (const p of sf) {
      r.yazi += p.yazilar.length;
      const a = antetBul(p);
      if (a.seri && !r.seri) r.seri = { ham: a.seri, s: p.no };
      if (a.model && !r.model) r.model = { ham: a.model, s: p.no };
      for (const m of motorlariBul(p)) {
        if (motor.has(m.no)) continue; // aynı sayfa öbür dillerde yinelenir
        motor.add(m.no);
        r.motorlar.push(m);
      }
      for (const w of p.yazilar) {
        const s = w.s.toUpperCase();
        if (PANO_KODU.test(s) && !r.kodlar.has(s)) r.kodlar.set(s, p.no);
        const f = AILELER.find((x) => x.k.test(s));
        if (!f) continue;
        const kod = f.ad ? f.ad(s) : s;
        if (!parcalar.has(f.g)) parcalar.set(f.g, new Map());
        if (!parcalar.get(f.g).has(kod)) parcalar.get(f.g).set(kod, p.no);
      }
    }
    r.parcalar = [...parcalar].map(([gorev, k]) => ({ gorev, kodlar: [...k.keys()], s: [...k.values()][0] }));
    r.besleme = beslemeBul(sf);
    if (r.besleme) r.anaSalter = anaSalterBul(sf.find((p) => p.no === r.besleme.s), r.besleme);
    return r;
  }

  /** Okunacak PDF: müşteriye giden çıktı (diller ayrı dosyaysa Türkçesi, yoksa İngilizcesi); çıktı yoksa yüklenen kaynak.
      Eski sürümler (surumler/) okunmaz */
  function dosyaSec(yollar) {
    const l = yollar.filter((y) => /\.pdf$/i.test(y) && !/\/surumler\//.test(y));
    const cikti = l.filter((y) => !/\/kaynak\//.test(y));
    const dil = (d) => cikti.find((y) => new RegExp(`[ (]${d}\\)?\\.pdf$`).test(y));
    return dil('TR') || dil('EN') || cikti[0] || l[0] || null;
  }

  return { sayfalar, coz, dosyaSec };
});
