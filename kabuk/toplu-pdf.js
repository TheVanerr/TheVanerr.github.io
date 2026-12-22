/* DOCX Toplu PDF (makine kartında "Toplu PDF"): makinenin bütün belgelerini uygulamaların kendi PDF motoruyla yeniden
   üretir ve seçilen klasörün (Masaüstü) içinde "<seri>-<FİRMA>-<MODEL> TECHNICAL DOCUMENTS" klasörüne yazar.
   Her belge "<seri>-<FİRMA>-<MODEL> <BELGE ADI>.pdf", hazırlandığı bütün diller tek PDF'te (plan: makine-cekirdek.js >
   topluPlan, belge adları ve sayfalar TURLER > pdf, pdfSayfa).
   Üretim: uygulamanın sayfası gizli bir çerçevede "?docx-pdf=1" ile açılır, sayfanın window.DocxPdf kancası çağrılır:
     DocxPdf = { surum: 1, hazir: Promise, uret(belge) → { bayt: Uint8Array, sayfa, ad, uyari: [] } }
   Kanca indirmez, yazdırma / kaydet penceresi açmaz, uygulamanın verisine çıktı yazmaz. Aynı sayfanın belgeleri aynı
   çerçevede sırayla üretilir.
   Klasör: ilk seferde seçilir (pencere Masaüstü'nde açılır), tutamak bu tarayıcıda saklanır (IndexedDB docx-kabuk).
   Klasöre yazılamazsa (klasör erişimi olmayan tarayıcı, test modu) bütün PDF'ler aynı adlı tek zip olarak iner.
   pdfUret(planSatırı): tek belgenin PDF'i aynı motorla (makine sayfasındaki "Onayla → Drive", kabuk/onay.js). */
(function () {
  'use strict';

  const C = window.DocxMakineCekirdek;
  const ZIP = 'apps/electricx/SEMA/uygulama/zip.js';
  const ACILIS_SURE = 120000;   // uygulama sayfasının açılıp kancanın hazır olması
  const URETIM_SURE = 600000;   // tek belgenin üretimi (büyük kılavuz)

  /* ─── Yardımcılar ─────────────────────────────────────────── */

  function el(etiket, sinif, metin) {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin != null) e.textContent = metin;
    return e;
  }
  const boyut = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  const hataYazi = (e) => (e && (e.message || e.name)) || String(e);

  function sureli(is, ms, mesaj) {
    let z;
    return Promise.race([is, new Promise((_, hata) => { z = setTimeout(() => hata(new Error(mesaj)), ms); })])
      .finally(() => clearTimeout(z));
  }

  function betikYukle(src) {
    return new Promise((ok, hata) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => hata(new Error(`${src} yüklenemedi`));
      document.head.appendChild(s);
    });
  }

  /* ─── Hedef klasör (tutamak bu tarayıcıda saklanır) ─────────── */

  const VT = 'docx-kabuk';
  const DEPO = 'tutamak';
  const ANAHTAR = 'toplu-pdf-hedef';

  function vtAc() {
    return new Promise((ok, hata) => {
      const r = indexedDB.open(VT, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(DEPO);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => hata(r.error);
    });
  }
  async function vtIs(kip, fn) {
    const db = await vtAc();
    try {
      return await new Promise((ok, hata) => {
        const t = db.transaction(DEPO, kip);
        const r = fn(t.objectStore(DEPO));
        t.oncomplete = () => ok(r && r.result);
        t.onerror = () => hata(t.error);
      });
    } finally { db.close(); }
  }
  const hedefOku = () => vtIs('readonly', (s) => s.get(ANAHTAR)).catch(() => null);
  const hedefYaz = (h) => vtIs('readwrite', (s) => s.put(h, ANAHTAR)).catch(() => null);

  // Test modunda (araclar/test-koruma.js) bilgisayara yazma kapalı: seçici hiç açılmaz, PDF'ler zip olarak iner
  const testModu = () => !!window.__DOCX_TEST_AYAR;
  const klasorVar = () => typeof window.showDirectoryPicker === 'function' && !testModu();

  /** Kayıtlı hedef (izin isteyerek) ya da yeni seçim. Kullanıcı tıklamasının içinde çağrılır. Vazgeçilirse null. */
  async function hedefAl(yeniden) {
    let h = yeniden ? null : await hedefOku();
    if (h) {
      try {
        let izin = await h.queryPermission({ mode: 'readwrite' });
        if (izin !== 'granted') izin = await h.requestPermission({ mode: 'readwrite' });
        if (izin === 'granted') return h;
      } catch { /* tutamak geçersiz: yeniden seçilir */ }
    }
    try {
      h = await window.showDirectoryPicker({ id: 'docx-toplu-pdf', startIn: 'desktop', mode: 'readwrite' });
    } catch (e) {
      if (e && e.name === 'AbortError') return null;
      throw e;
    }
    await hedefYaz(h);
    return h;
  }

  async function dosyaYaz(dizin, ad, bayt) {
    const fh = await dizin.getFileHandle(ad, { create: true });
    const w = await fh.createWritable();
    await w.write(bayt);
    await w.close();
  }

  function indir(ad, bayt, tur) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bayt], { type: tur }));
    a.download = ad;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
  }

  /* ─── Uygulama sayfası gizli çerçevede ──────────────────────── */

  function cerceveAc(sayfa) {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    // display:none değil: uygulamalar sayfayı dizip ölçerek PDF'e çevirir
    f.style.cssText = 'position:fixed;left:-20000px;top:0;width:1400px;height:1000px;border:0;';
    const hash = sayfa.indexOf('#');
    const yol = hash < 0 ? sayfa : sayfa.slice(0, hash);
    f.src = `${yol}${yol.includes('?') ? '&' : '?'}docx-pdf=1${hash < 0 ? '' : sayfa.slice(hash)}`;
    document.body.appendChild(f);
    return f;
  }

  async function kancaAl(f) {
    const son = Date.now() + ACILIS_SURE;
    let k = null;
    while (Date.now() < son) {
      try { k = f.contentWindow && f.contentWindow.DocxPdf; } catch { k = null; }
      if (k && typeof k.uret === 'function') break;
      k = null;
      await bekle(250);
    }
    if (!k) throw new Error('Uygulama açılamadı ya da Toplu PDF\'i desteklemiyor');
    await sureli(Promise.resolve(k.hazir), Math.max(5000, son - Date.now()), 'Uygulama verisi zamanında hazır olmadı');
    return k;
  }

  const belgeKopya = (b) => ({
    id: b.id, uygulama: b.uygulama, tur: b.tur, ad: b.ad, anahtar: b.anahtar, seri: b.seri,
    model: b.model || '', firma: b.firma || '', dosyalar: (b.dosyalar || []).map((d) => ({ yol: d.yol }))
  });

  /** Hazır kancayla tek belge: { bayt (PDF), sayfa, uyari: [] }; PDF dönmezse hata */
  async function kancaylaUret(kanca, belge) {
    const r = await sureli(Promise.resolve(kanca.uret(belgeKopya(belge))), URETIM_SURE, 'Üretim zamanında bitmedi');
    const bayt = r && r.bayt instanceof Uint8Array ? r.bayt : r && r.bayt ? new Uint8Array(r.bayt) : null;
    if (!bayt || bayt.length < 5 || String.fromCharCode(...bayt.subarray(0, 4)) !== '%PDF') throw new Error('Uygulama PDF döndürmedi');
    return { bayt, sayfa: r.sayfa || 0, uyari: (r.uyari || []).filter(Boolean) };
  }

  /** Planın tek satırı (topluPlan: { belge, sayfa }) için PDF, kendi gizli çerçevesinde (makine sayfası > Onayla → Drive) */
  async function pdfUret(p) {
    if (!p || !p.sayfa) throw new Error('Bu belgenin PDF\'i burada üretilemez');
    const f = cerceveAc(p.sayfa);
    try {
      return await kancaylaUret(await kancaAl(f), p.belge);
    } finally {
      f.remove();
    }
  }

  /* ─── Pencere ─────────────────────────────────────────────── */

  let pen = null;
  let calisan = null;

  function satirCiz(liste, plan) {
    liste.replaceChildren();
    for (const p of plan) {
      const s = el('li', 'tp-satir');
      const sol = el('div', 'tp-sol');
      sol.appendChild(el('strong', '', p.tur.ad));
      sol.appendChild(el('span', 'tp-dosya', p.dosya || p.belge.ad));
      s.appendChild(sol);
      p.durumEl = el('span', `tp-durum${p.yok ? ' yok' : ''}`, p.yok ? 'Üretilemez' : 'Bekliyor');
      if (p.yok) p.durumEl.title = p.yok;
      s.appendChild(p.durumEl);
      p.notEl = el('div', 'tp-not', p.yok || '');
      s.appendChild(p.notEl);
      liste.appendChild(s);
    }
  }

  function durum(p, sinif, metin, not) {
    p.durumEl.className = `tp-durum ${sinif}`;
    p.durumEl.textContent = metin;
    if (not != null) p.notEl.textContent = not;
  }

  async function hedefYazisi(yaz) {
    if (!klasorVar()) { yaz(testModu() ? 'Test modu: klasöre yazma kapalı, PDF\'ler tek zip olarak inecek.' : 'Bu tarayıcı klasöre yazamıyor: PDF\'ler tek zip olarak inecek.'); return; }
    const h = await hedefOku();
    yaz(h ? `Hedef: ${h.name}` : 'Hedef: ilk seferde seçilecek (pencere Masaüstü\'nde açılır; Masaüstü\'nü seçin)');
  }

  function ac(m) {
    if (pen) pen.remove();
    // Bu tarayıcıda üretilemeyen belge (klasörü seçilmemiş kılavuz) baştan söylenir
    const plan = C.topluPlan(m).map((p) => Object.assign(p, p.yok ? {} : { yok: window.DocxMakine.uretilemez(p.belge) }));
    const klasor = C.topluKlasorAdi(m);
    pen = el('dialog', 'tp-pencere');
    const bas = el('div', 'tp-bas');
    bas.appendChild(el('h2', '', 'Toplu PDF'));
    bas.appendChild(el('div', 'tp-klasor', klasor));
    pen.appendChild(bas);
    const hedef = el('p', 'tp-hedef', '');
    pen.appendChild(hedef);
    hedefYazisi((t) => { hedef.textContent = t; });
    const uretilen = plan.filter((p) => !p.yok).length;
    pen.appendChild(el('p', 'tp-aciklama', uretilen
      ? `${uretilen} belge uygulamaların kendi motoruyla şimdi yeniden üretilir; her belge bütün dilleriyle tek PDF. Birkaç dakika sürebilir, bu pencere açık kalsın.`
      : 'Bu makinede Toplu PDF\'in üretebileceği belge yok.'));
    const liste = el('ol', 'tp-liste');
    satirCiz(liste, plan);
    pen.appendChild(liste);
    const ozet = el('p', 'tp-ozet', '');
    pen.appendChild(ozet);
    const alt = el('div', 'tp-alt');
    const degistir = el('button', 'btn btn-sm', 'Klasörü değiştir');
    degistir.type = 'button';
    degistir.hidden = !klasorVar();
    const kapat = el('button', 'btn btn-sm', 'Kapat');
    kapat.type = 'button';
    const basla = el('button', 'btn btn-sm btn-primary', 'Başlat');
    basla.type = 'button';
    basla.disabled = !uretilen;
    alt.append(degistir, el('span', 'tp-bosluk'), kapat, basla);
    pen.appendChild(alt);
    document.body.appendChild(pen);
    const bu = pen;
    bu.addEventListener('cancel', (e) => { if (calisan) e.preventDefault(); });
    // Esc'e ikinci kez basılınca tarayıcı sormadan kapatır: üretim sürerken pencere geri gelir (durumu ve Durdur görünsün)
    bu.addEventListener('close', () => { if (calisan && pen === bu) bu.showModal(); });
    kapat.addEventListener('click', () => {
      if (calisan) { calisan.dur = true; kapat.textContent = 'Durduruluyor…'; kapat.disabled = true; return; }
      pen.close();
      pen.remove();
      pen = null;
    });
    degistir.addEventListener('click', async () => {
      try {
        const h = await hedefAl(true);
        if (h) hedef.textContent = `Hedef: ${h.name}`;
      } catch (e) { hedef.textContent = `Klasör seçilemedi: ${hataYazi(e)}`; }
    });
    basla.addEventListener('click', () => calistir({ m, plan, klasor, hedef, ozet, basla, kapat, degistir, liste }));
    pen.showModal();
  }

  async function calistir(o) {
    if (calisan) return;
    const is = { dur: false };
    // Hedef klasör tıklamanın içinde alınır (tarayıcı izni kullanıcı hareketi ister)
    let dizin = null;
    let zip = !klasorVar();
    if (!zip) {
      try {
        const h = await hedefAl(false);
        if (!h) { o.ozet.textContent = 'Klasör seçilmedi.'; return; }
        o.hedef.textContent = `Hedef: ${h.name}`;
        dizin = await h.getDirectoryHandle(o.klasor, { create: true });
      } catch (e) {
        if (e && e.name === 'NotAllowedError') {
          zip = true;
          o.hedef.textContent = 'Klasöre yazılamıyor (test modunda yazma kapalı): PDF\'ler tek zip olarak inecek.';
        } else {
          o.ozet.textContent = `Klasör açılamadı: ${hataYazi(e)}`;
          return;
        }
      }
    }
    calisan = is;
    o.basla.disabled = true;
    o.degistir.disabled = true;
    o.kapat.textContent = 'Durdur';
    satirCiz(o.liste, o.plan);
    const uretilecek = o.plan.filter((p) => !p.yok);
    const zipDosyalar = [];
    let tamam = 0;
    let hata = 0;
    // Aynı sayfanın belgeleri aynı çerçevede: sayfaya göre gruplanır (ilk görünüş sırasıyla)
    const gruplar = new Map();
    for (const p of uretilecek) {
      if (!gruplar.has(p.sayfa)) gruplar.set(p.sayfa, []);
      gruplar.get(p.sayfa).push(p);
    }
    try {
      for (const [sayfa, grup] of gruplar) {
        if (is.dur) break;
        grup.forEach((p) => durum(p, 'aciliyor', 'Açılıyor…'));
        const f = cerceveAc(sayfa);
        try {
          let kanca;
          try {
            kanca = await kancaAl(f);
          } catch (e) {
            for (const p of grup) { durum(p, 'hata', 'Hata', hataYazi(e)); hata += 1; }
            continue;
          }
          for (const p of grup) {
            if (is.dur) { durum(p, '', 'Durduruldu'); continue; }
            durum(p, 'uretiliyor', 'Üretiliyor…');
            try {
              const r = await kancaylaUret(kanca, p.belge);
              if (zip) zipDosyalar.push({ ad: p.dosya, bayt: r.bayt });
              else await dosyaYaz(dizin, p.dosya, r.bayt);
              durum(p, 'tamam', `${r.sayfa || '?'} sayfa · ${boyut(r.bayt.length)}`, r.uyari.join(' · '));
              tamam += 1;
            } catch (e) {
              durum(p, 'hata', 'Hata', hataYazi(e));
              hata += 1;
            }
          }
        } finally {
          f.remove();
        }
      }
      if (zip && zipDosyalar.length) {
        if (!window.Zip) await betikYukle(ZIP);
        indir(`${o.klasor}.zip`, window.Zip.olustur(zipDosyalar), 'application/zip');
      }
      const yok = o.plan.length - uretilecek.length;
      const parca = [`${tamam} PDF ${zip ? 'zip olarak indirildi' : `yazıldı: ${o.klasor}`}`];
      if (hata) parca.push(`${hata} belge üretilemedi`);
      if (yok) parca.push(`${yok} belge burada üretilemez`);
      if (is.dur) parca.push('durduruldu');
      o.ozet.textContent = parca.join(' · ') + '.';
    } catch (e) {
      o.ozet.textContent = `Toplu PDF tamamlanamadı: ${hataYazi(e)}`;
    } finally {
      calisan = null;
      o.basla.disabled = false;
      o.basla.textContent = 'Yeniden üret';
      o.degistir.disabled = false;
      o.kapat.textContent = 'Kapat';
      o.kapat.disabled = false;
    }
  }

  window.DocxTopluPdf = { ac, pdfUret };
})();
