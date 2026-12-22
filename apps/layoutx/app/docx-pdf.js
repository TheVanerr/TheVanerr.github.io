/* DOCX Toplu PDF kancası (window.DocxPdf, sürüm 1); yalnız web sürümünde (DOCX sitesi).
   DOCX makine sayfası LayoutX'i gizli bir çerçevede index.html?docx-pdf=1 ile açar, hazir'ı bekler ve uret(belge) ile
   yerleşim planının PDF baytlarını alır (Toplu PDF, Onayla → Drive, Toplu onay; kabuk/toplu-pdf.js > pdfUret).
   - Veri: açılışta depo eşitlemesi beklenir (LayoutWeb.Sync); proje bu tarayıcıdaki kopyadan okunur (web.js > /api/project).
     Eşitlenemezse bu tarayıcıdaki kopya kullanılır, uyarı döner.
   - Belge: LayoutKaynak.build; uygulamanın önizlemesi ve HTML çıktısıyla aynı. Kapak tasarımı ayarlardan (tools/ayarlar.json).
   - Sayfalar: pafta HTML'i kendi gizli çerçevesinde baskı kipinde (#pdf-print=tr,en,de: belge.js > printRoot; her dil
     kapağıyla, TR → EN → DE, masaüstünün teslim PDF'iyle aynı sıra) dizilir; belge/pdf motoru (kaynak ortak-kod/pdf)
     sayfaları ölçüp vektör PDF'e çizer (A3 yatay, metin seçilebilir).
   - Motorun çizmediği SVG / CSS özellikleri çizimden önce, atılacak baskı kopyasında eşdeğerine çevrilir (hazirla):
     ok başları (marker) gerçek şekle, ekran pikselli çizgi kalınlığı (vector-effect: non-scaling-stroke) çizim birimine,
     desenli SVG dolgusu (PE yeşil-sarı damar) ve CSS gradyanı (PE renk örneği) resme, liste işaretleri (::marker) yazıya.
   - Kaydetme, indirme, yazdırma yok; bu kipte uygulama arayüzü açılmaz (app.js > init çalışmaz), proje değişmez. */
(function () {
  'use strict';

  const DOCX_PDF = new URLSearchParams(location.search).get('docx-pdf') === '1';
  window.LX_DOCX_PDF = DOCX_PDF;
  if (!DOCX_PDF) return;

  const DILLER = ['tr', 'en', 'de'];
  const DIZGI_SURE = 90000; // pafta çerçevesinin açılıp dizilmesi
  const SVGNS = 'http://www.w3.org/2000/svg';

  const domHazir = () => (document.readyState === 'loading'
    ? new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }))
    : Promise.resolve());
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  const hataYazi = (e) => (e && (e.message || e.name)) || String(e);

  /* Açılış: web kipi ve ilk eşitleme (sonucu uyarı için saklanır) */
  const hazir = (async () => {
    await domHazir();
    if (typeof LayoutWeb === 'undefined' || !LayoutWeb.active) throw new Error('LayoutX: PDF bu sayfada yalnız web sürümünde (DOCX sitesi) üretilir');
    try {
      return await LayoutWeb.Sync.sync();
    } catch (e) {
      return { connected: true, error: hataYazi(e) };
    }
  })();
  hazir.catch(() => { /* hata uret'te ve hazir'ı bekleyende görünür */ });

  /** Belgenin LayoutX proje klasörü: önce dosya yolundan (projects/<klasör>/<…>-layout-veri.json), yoksa ad / anahtar */
  function projeAdi(b) {
    for (const d of b.dosyalar || []) {
      const m = /^projects\/([^/]+)\/[^/]*-layout-veri\.json$/.exec(String((d && d.yol) || ''));
      if (m) return m[1];
    }
    return String(b.ad || b.anahtar || '').replace(/^projects\//, '').replace(/\/+$/, '').trim();
  }

  /* ─── Belge varlıkları (app.js > docAssets ile aynı dosyalar) ─── */

  async function getir(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r;
  }
  const dataUri = (blob) => new Promise((ok, hata) => {
    const fr = new FileReader();
    fr.onload = () => ok(fr.result);
    fr.onerror = () => hata(fr.error);
    fr.readAsDataURL(blob);
  });
  let varlikP = null;
  function varliklar() {
    if (!varlikP) {
      varlikP = (async () => {
        const [css, js] = await Promise.all(['belge/belge.css', 'belge/belge.js'].map(async (u) => (await getir(u)).text()));
        const fonts = {};
        await Promise.all([[400, 'selawk'], [600, 'selawksb'], [700, 'selawkb']]
          .map(async ([w, f]) => { fonts[w] = await dataUri(await (await getir(`belge/fonts/${f}.ttf`)).blob()); }));
        const logos = {};
        await Promise.all(Object.entries(LayoutKaynak.LOGO_FILES)
          .map(async ([k, f]) => { logos[k] = await dataUri(await (await getir(`belge/logos/${f}`)).blob()); }));
        return { css, js, fonts, logos };
      })().catch((e) => {
        varlikP = null;
        throw e;
      });
    }
    return varlikP;
  }
  /** Motorun gömdüğü yazı tipleri (belge/fonts): Calibri yerine Carlito, Segoe UI yerine Selawik */
  async function yaziTipi(file) {
    try {
      const r = await fetch(`belge/fonts/${file}`);
      return r.ok ? { ok: true, bytes: new Uint8Array(await r.arrayBuffer()) } : { ok: false };
    } catch (e) {
      return { ok: false };
    }
  }

  /* ─── Pafta çerçevesi ─────────────────────────────────────── */

  function betik(w, src) {
    return new Promise((ok, hata) => {
      const s = w.document.createElement('script');
      s.src = new URL(src, location.href).href;
      s.onload = ok;
      s.onerror = () => hata(new Error(`${src} yüklenemedi`));
      w.document.head.appendChild(s);
    });
  }

  /** Öğedeki bütün resimler yüklenene (ya da hata verene) kadar; img.decode() gizli çerçevede dönmeyebilir */
  const resimler = (el) => Promise.all([...el.querySelectorAll('img, image')].map((i) => {
    if (i.tagName.toLowerCase() === 'img' && i.complete) return null;
    if (i.tagName.toLowerCase() === 'image') return null; // SVG <image>: motor kendisi yükler
    return new Promise((r) => {
      i.addEventListener('load', r, { once: true });
      i.addEventListener('error', r, { once: true });
    });
  }));

  /** Pafta HTML'ini gizli çerçevede baskı kipinde açar; dizilince { f, w, kok } */
  async function diz(html) {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    // display:none değil: motor sayfaları ölçer. A3 sayfa 1587 px; çerçeve en az o genişlikte
    f.style.cssText = 'position:fixed;left:-30000px;top:0;width:1700px;height:1200px;border:0;';
    f.src = `${url}#pdf-print=${DILLER.join(',')}`;
    document.body.appendChild(f);
    try {
      const son = Date.now() + DIZGI_SURE;
      let w = null;
      while (Date.now() < son) {
        w = f.contentWindow;
        if (w && w.LB_READY && w.document.getElementById('print-root')) break;
        w = null;
        await bekle(200);
      }
      if (!w) throw new Error('Pafta zamanında dizilemedi');
      return { f, w, url, kok: w.document.getElementById('print-root') };
    } catch (e) {
      f.remove();
      URL.revokeObjectURL(url);
      throw e;
    }
  }

  /* ─── Hazırlık: motorun çizmediklerini baskı kopyasında eşdeğerine çevirir ─── */

  const idAl = (deger) => {
    const m = /#([^"')\s]+)/.exec(String(deger || ''));
    return m ? decodeURIComponent(m[1]) : '';
  };
  /** Öğenin en yakın SVG'lerinde (sonra belgede) kimlikle tanım: aynı kimlikler her sayfada yinelenir */
  function tanimBul(el, id) {
    const sec = `[id="${id.replace(/["\\]/g, '\\$&')}"]`;
    for (let s = el.ownerSVGElement || el.closest('svg'); s; s = s.parentElement && s.parentElement.closest('svg')) {
      const t = s.querySelector(sec);
      if (t) return t;
    }
    return el.ownerDocument.querySelector(sec);
  }
  const svgUri = (metin) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(metin)}`;
  const xmlKac = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /** Öğenin çizim biriminden sayfa pikseline ölçeği (baskı kopyası ölçeksiz dizilir) */
  function olcek(el) {
    const m = el.getScreenCTM();
    const s = m ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 1;
    return s > 0 ? s : 1;
  }

  /** vector-effect: non-scaling-stroke (görünüşlerin çizgileri): kalınlık ve kesik aralıkları ekran pikselinde verilir,
      motor çizim birimiyle çizer; değerler öğenin ölçeğine bölünüp satır içine yazılır */
  function ekranKalinliklari(kok, w) {
    let n = 0;
    for (const el of kok.querySelectorAll('svg *')) {
      if (el.closest('marker, defs, pattern')) continue;
      const cs = w.getComputedStyle(el);
      if (cs.vectorEffect !== 'non-scaling-stroke' || typeof el.getScreenCTM !== 'function') continue;
      const s = olcek(el);
      const kal = parseFloat(cs.strokeWidth);
      const kesik = cs.strokeDasharray && cs.strokeDasharray !== 'none'
        ? cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter((v) => v >= 0).map((v) => v / s).join(' ')
        : 'none';
      el.style.vectorEffect = 'none';
      if (kal >= 0) el.style.strokeWidth = `${kal / s}px`;
      el.style.strokeDasharray = kesik;
      n += 1;
    }
    return n;
  }

  /** Ok başları: marker-start / marker-end gerçek şekil olarak çizginin yanına (aynı dönüşümle) eklenir.
      Dönüşüm (SVG 1.1 > marker): uç + yön açısı + çizgi kalınlığı (markerUnits) + viewBox ölçeği, ref noktası uca gelir */
  function okBaslari(kok, w, uyari) {
    let n = 0;
    for (const el of kok.querySelectorAll('svg line, svg path, svg polyline, svg polygon')) {
      if (el.closest('marker, defs, pattern')) continue;
      const cs = w.getComputedStyle(el);
      const uclar = [['start', cs.markerStart], ['end', cs.markerEnd]].filter(([, v]) => v && v !== 'none');
      if (!uclar.length) continue;
      let L = 0;
      try { L = el.getTotalLength(); } catch (e) { L = 0; }
      if (!(L > 0)) continue;
      const d = Math.min(L, 0.25);
      const p0 = el.getPointAtLength(0);
      const p0b = el.getPointAtLength(d);
      const p1 = el.getPointAtLength(L);
      const p1b = el.getPointAtLength(L - d);
      // non-scaling-stroke: kalınlık (ve ok başı) ekran pikselinde; çizim birimine çevrilir
      const kalinlik = (parseFloat(cs.strokeWidth) || 1) / (cs.vectorEffect === 'non-scaling-stroke' ? olcek(el) : 1);
      for (const [uc, deger] of uclar) {
        const mk = tanimBul(el, idAl(deger));
        if (!mk || mk.tagName.toLowerCase() !== 'marker') { uyari.add('ok başı tanımı bulunamadı'); continue; }
        const P = uc === 'start' ? p0 : p1;
        const yon = uc === 'start' ? Math.atan2(p0b.y - p0.y, p0b.x - p0.x) : Math.atan2(p1.y - p1b.y, p1.x - p1b.x);
        const orient = (mk.getAttribute('orient') || '0').trim();
        let aci;
        if (orient === 'auto') aci = (yon * 180) / Math.PI;
        else if (orient === 'auto-start-reverse') aci = (yon * 180) / Math.PI + (uc === 'start' ? 180 : 0);
        else aci = parseFloat(orient) || 0;
        const birim = mk.getAttribute('markerUnits') === 'userSpaceOnUse' ? 1 : kalinlik;
        const mw = mk.markerWidth.baseVal.value || 3;
        const mh = mk.markerHeight.baseVal.value || 3;
        const vb = mk.viewBox && mk.viewBox.baseVal && mk.viewBox.baseVal.width > 0 ? mk.viewBox.baseVal : null;
        const s = vb ? Math.min(mw / vb.width, mh / vb.height) : 1;
        const rx = mk.refX.baseVal.value;
        const ry = mk.refY.baseVal.value;
        const g = w.document.createElementNS(SVGNS, 'g');
        g.setAttribute('transform', `translate(${P.x} ${P.y}) rotate(${aci}) scale(${birim * s}) translate(${-rx} ${-ry})`);
        const etr = el.getAttribute('transform');
        const dis = w.document.createElementNS(SVGNS, 'g');
        if (etr) dis.setAttribute('transform', etr);
        for (const c of mk.children) {
          const k = c.cloneNode(true);
          const ccs = w.getComputedStyle(c);
          // Tanımdaki stil (svg.view marker path { fill }) kopyada eşleşmez: hesaplanmış değerler satır içine
          k.removeAttribute('class');
          k.setAttribute('style', `fill:${ccs.fill};fill-opacity:${ccs.fillOpacity};stroke:${ccs.stroke};stroke-width:${ccs.strokeWidth};` +
            `stroke-opacity:${ccs.strokeOpacity};opacity:${ccs.opacity};marker-start:none;marker-end:none`);
          g.appendChild(k);
        }
        dis.appendChild(g);
        el.parentNode.insertBefore(dis, el.nextSibling);
        n += 1;
      }
      el.style.markerStart = 'none';
      el.style.markerEnd = 'none';
    }
    return n;
  }

  /** Desenli / gradyanlı SVG dolgusu (fill="url(#…)"): şekil, tanımıyla birlikte tek başına SVG resmine çevrilir */
  function desenliDolgular(kok, w, uyari) {
    let n = 0;
    for (const el of kok.querySelectorAll('svg rect, svg circle, svg ellipse, svg path, svg polygon, svg polyline')) {
      if (el.closest('marker, defs, pattern, linearGradient, radialGradient, clipPath, mask')) continue;
      const cs = w.getComputedStyle(el);
      if (!/url\(/.test(cs.fill) && !/url\(/.test(cs.stroke)) continue;
      const tanimlar = [cs.fill, cs.stroke].filter((v) => /url\(/.test(v)).map((v) => tanimBul(el, idAl(v)));
      if (tanimlar.some((t) => !t)) { uyari.add('desen tanımı bulunamadı'); continue; }
      const sw = cs.stroke && cs.stroke !== 'none' ? parseFloat(cs.strokeWidth) || 0 : 0;
      const bb = el.getBBox();
      const x = bb.x - sw;
      const y = bb.y - sw;
      const gw = bb.width + 2 * sw;
      const gh = bb.height + 2 * sw;
      if (!(gw > 0 && gh > 0)) continue;
      const k = el.cloneNode(true);
      k.removeAttribute('class');
      k.removeAttribute('transform');
      const fill = /url\(/.test(cs.fill) ? `url(#${idAl(cs.fill)})` : cs.fill;
      const stroke = /url\(/.test(cs.stroke) ? `url(#${idAl(cs.stroke)})` : cs.stroke;
      k.setAttribute('style', `fill:${fill};fill-opacity:${cs.fillOpacity};stroke:${stroke};stroke-width:${cs.strokeWidth};stroke-opacity:${cs.strokeOpacity}`);
      const ser = new w.XMLSerializer();
      const svg = `<svg xmlns="${SVGNS}" viewBox="${x} ${y} ${gw} ${gh}" width="${gw}" height="${gh}">` +
        `<defs>${tanimlar.map((t) => ser.serializeToString(t)).join('')}</defs>${ser.serializeToString(k)}</svg>`;
      const im = w.document.createElementNS(SVGNS, 'image');
      im.setAttribute('x', x);
      im.setAttribute('y', y);
      im.setAttribute('width', gw);
      im.setAttribute('height', gh);
      im.setAttribute('preserveAspectRatio', 'none');
      if (el.getAttribute('transform')) im.setAttribute('transform', el.getAttribute('transform'));
      if (cs.opacity !== '1') im.setAttribute('opacity', cs.opacity);
      im.setAttribute('href', svgUri(svg));
      el.parentNode.insertBefore(im, el);
      el.remove();
      n += 1;
    }
    return n;
  }

  /** CSS linear-gradient / repeating-linear-gradient (hesaplanmış biçim) → SVG linearGradient; anlaşılamazsa null */
  function gradyanSvg(deger, gw, gh, yaricap, em) {
    const m = /^(repeating-)?linear-gradient\((.*)\)$/.exec(String(deger).trim());
    if (!m) return null;
    const tekrar = !!m[1];
    const parca = [];
    let derin = 0;
    let bas = 0;
    const ic = m[2];
    for (let i = 0; i < ic.length; i += 1) {
      if (ic[i] === '(') derin += 1;
      else if (ic[i] === ')') derin -= 1;
      else if (ic[i] === ',' && !derin) { parca.push(ic.slice(bas, i).trim()); bas = i + 1; }
    }
    parca.push(ic.slice(bas).trim());
    let aci = 180; // varsayılan: aşağı doğru
    if (/^-?[\d.]+deg$/.test(parca[0])) aci = parseFloat(parca.shift());
    else if (/^to /.test(parca[0])) {
      const yon = parca.shift();
      const t = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270 };
      if (!(yon in t)) return null;
      aci = t[yon];
    }
    const r = (aci * Math.PI) / 180;
    const dx = Math.sin(r);
    const dy = -Math.cos(r);
    const L = Math.abs(gw * dx) + Math.abs(gh * dy);
    const sx = gw / 2 - (dx * L) / 2;
    const sy = gh / 2 - (dy * L) / 2;
    const duraklar = [];
    for (const p of parca) {
      const c = /^(rgba?\([^)]*\)|#[0-9a-f]+|[a-z]+)\s*(.*)$/i.exec(p);
      if (!c) return null;
      const konumlar = c[2] ? c[2].split(/\s+/) : [];
      const BIRIM = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16, em: em || 16 };
      const px = (v) => {
        if (/%$/.test(v)) return (parseFloat(v) / 100) * L;
        const b = /[a-z]+$/i.exec(v);
        return parseFloat(v) * (b ? BIRIM[b[0].toLowerCase()] || 1 : 1);
      };
      if (!konumlar.length) duraklar.push({ renk: c[1], konum: null });
      konumlar.forEach((v) => duraklar.push({ renk: c[1], konum: px(v) }));
    }
    if (duraklar.length < 2) return null;
    if (duraklar[0].konum == null) duraklar[0].konum = 0;
    if (duraklar[duraklar.length - 1].konum == null) duraklar[duraklar.length - 1].konum = tekrar ? duraklar[0].konum : L;
    for (let i = 1; i < duraklar.length - 1; i += 1) {
      if (duraklar[i].konum != null) continue;
      let j = i;
      while (duraklar[j].konum == null) j += 1;
      const a = duraklar[i - 1].konum;
      duraklar[i].konum = a + (duraklar[j].konum - a) / (j - i + 1);
    }
    const ilk = duraklar[0].konum;
    const son = Math.max(ilk + 1e-6, duraklar[duraklar.length - 1].konum);
    const [x1, y1, x2, y2] = tekrar
      ? [sx + dx * ilk, sy + dy * ilk, sx + dx * son, sy + dy * son]
      : [sx, sy, sx + dx * L, sy + dy * L];
    const of = (k) => (tekrar ? (k - ilk) / (son - ilk) : k / L);
    const stops = duraklar.map((d) => `<stop offset="${Math.min(1, Math.max(0, of(d.konum)))}" stop-color="${xmlKac(d.renk)}"/>`).join('');
    return `<svg xmlns="${SVGNS}" viewBox="0 0 ${gw} ${gh}" width="${gw}" height="${gh}"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse"` +
      ` x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${tekrar ? ' spreadMethod="repeat"' : ''}>${stops}</linearGradient></defs>` +
      `<rect width="${gw}" height="${gh}" rx="${yaricap}" ry="${yaricap}" fill="url(#g)"/></svg>`;
  }

  /** CSS gradyan arka planı (PE renk örneği): öğenin iç kutusunu kaplayan resim olarak eklenir */
  function gradyanlar(kok, w, uyari) {
    let n = 0;
    for (const el of kok.querySelectorAll('*')) {
      if (el instanceof w.SVGElement) continue;
      const cs = w.getComputedStyle(el);
      if (!/gradient\(/.test(cs.backgroundImage)) continue;
      const bl = parseFloat(cs.borderLeftWidth) || 0;
      const bt = parseFloat(cs.borderTopWidth) || 0;
      const gw = el.clientWidth || el.getBoundingClientRect().width - bl - (parseFloat(cs.borderRightWidth) || 0);
      const gh = el.clientHeight || el.getBoundingClientRect().height - bt - (parseFloat(cs.borderBottomWidth) || 0);
      if (!(gw > 0 && gh > 0)) continue;
      const svg = gradyanSvg(cs.backgroundImage, gw, gh, Math.max(0, (parseFloat(cs.borderTopLeftRadius) || 0) - bt), parseFloat(cs.fontSize));
      if (!svg) { uyari.add(`çizilemeyen arka plan: ${cs.backgroundImage.slice(0, 40)}`); continue; }
      if (cs.position === 'static') el.style.position = 'relative';
      const im = w.document.createElement('img');
      im.alt = '';
      im.style.cssText = `position:absolute;left:0;top:0;width:${gw}px;height:${gh}px;margin:0;border:0;display:block`;
      im.src = svgUri(svg);
      el.style.backgroundImage = 'none';
      el.insertBefore(im, el.firstChild);
      n += 1;
    }
    return n;
  }

  /** Sıralı liste işaretinin yazısı (Chrome'un ::marker metniyle aynı: "1. ", "b. ", "iv. ") */
  function isaretYazisi(tur, n) {
    const roma = (v) => {
      let s = '';
      [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
        .forEach(([d, h]) => { while (v >= d) { s += h; v -= d; } });
      return s;
    };
    const harf = (v) => { let s = ''; while (v > 0) { v -= 1; s = String.fromCharCode(97 + (v % 26)) + s; v = Math.floor(v / 26); } return s; };
    switch (tur) {
      case 'decimal-leading-zero': return `${String(n).padStart(2, '0')}. `;
      case 'lower-alpha': case 'lower-latin': return `${harf(n)}. `;
      case 'upper-alpha': case 'upper-latin': return `${harf(n).toUpperCase()}. `;
      case 'lower-roman': return `${roma(n)}. `;
      case 'upper-roman': return `${roma(n).toUpperCase()}. `;
      default: return `${n}. `;
    }
  }

  /** Liste işaretleri (::marker DOM'da yok, motor çizmez): satırın soluna gerçek yazı olarak, işaretin yazı tipi ve rengiyle */
  function listeIsaretleri(kok, w) {
    let n = 0;
    for (const liste of kok.querySelectorAll('ol, ul')) {
      let sira = liste.localName === 'ol' && liste.hasAttribute('start') ? liste.start : 1;
      for (const li of liste.children) {
        if (li.localName !== 'li') continue;
        if (li.hasAttribute('value')) sira = li.value;
        const cs = w.getComputedStyle(li);
        if (cs.display !== 'list-item') continue;
        const no = sira;
        sira += 1;
        if (cs.listStyleType === 'none' || cs.listStyleImage !== 'none') continue;
        const mcs = w.getComputedStyle(li, '::marker');
        const s = w.document.createElement('span');
        s.setAttribute('aria-hidden', 'true');
        const ic = cs.listStylePosition === 'inside';
        s.style.cssText = `${ic ? 'position:static' : 'position:absolute;right:100%;top:0'};white-space:pre;` +
          `font-family:${mcs.fontFamily};font-size:${mcs.fontSize};font-weight:${mcs.fontWeight};color:${mcs.color};line-height:${cs.lineHeight}`;
        if (['disc', 'circle', 'square'].includes(cs.listStyleType)) {
          // Chrome bunları şekil olarak çizer: 0,316 em kutu, ortası taban çizgisinin 0,316 em üstünde, metne 0,89 em
          // (ölçü: Chrome'un baskısı). Kutu satırın taban çizgisine oturur (span aynı yazı tipi ve satır yüksekliğinde)
          const d = w.document.createElement('span');
          d.style.cssText = 'display:inline-block;vertical-align:baseline;width:0.316em;height:0.316em;margin-bottom:0.158em;' +
            (cs.listStyleType === 'square' ? '' : 'border-radius:50%;') +
            (cs.listStyleType === 'circle' ? `border:0.06em solid ${mcs.color}` : `background:${mcs.color}`);
          s.appendChild(d);
          s.style.paddingRight = ic ? '0.5em' : '0.89em';
        } else {
          s.textContent = isaretYazisi(cs.listStyleType, no);
        }
        if (!ic && cs.position === 'static') li.style.position = 'relative';
        li.style.listStyleType = 'none';
        li.insertBefore(s, li.firstChild);
        n += 1;
      }
    }
    return n;
  }

  function hazirla(kok, w) {
    const uyari = new Set();
    // Sıra önemli: ok başı kalınlığı ekran kalınlığından hesaplanır; desen kopyası çevrilmiş kalınlığı alır
    const sayi = { ok: okBaslari(kok, w, uyari) };
    sayi.kalinlik = ekranKalinliklari(kok, w);
    sayi.desen = desenliDolgular(kok, w, uyari);
    sayi.gradyan = gradyanlar(kok, w, uyari);
    sayi.liste = listeIsaretleri(kok, w);
    return { sayi, uyari: [...uyari] };
  }

  /* ─── Üretim ─────────────────────────────────────────────── */

  let mesgul = false;

  /** Belge kaydından pafta HTML'i: { html, dosya (PDF adı), uyari: [] }; proje ya da görünümler yoksa hata */
  async function pafta(b) {
    const st = await hazir;
    if (b.uygulama && b.uygulama !== 'layoutx') throw new Error(`LayoutX bu belgeyi üretmez (${b.uygulama})`);
    if (b.tur && b.tur !== 'layout') throw new Error(`LayoutX yalnız yerleşim planı üretir (tür "${b.tur}")`);
    const ad = projeAdi(b);
    if (!ad) throw new Error('LayoutX: belgenin proje klasörü adı yok');
    const uyari = [];
    if (st && st.error) uyari.push(`LayoutX deposu eşitlenemedi (${st.error}); bu tarayıcıdaki kopya kullanıldı`);
    let d;
    try {
      d = await LayoutWeb.handle('GET', `api/project?name=${encodeURIComponent(ad)}`);
    } catch (e) {
      if (!st || !st.connected) throw new Error(`LayoutX verisi bu tarayıcıda yok ("${ad}"): DOCX ana ekranında Veri bağlantısı (ortak anahtar) gerekli`);
      throw new Error(st.error ? `"${ad}" bu tarayıcıda yok ve LayoutX deposundan alınamadı: ${st.error}`
        : `LayoutX'te "${ad}" projesi bulunamadı (layoutx/projects/${ad}/)`);
    }
    if (!d.views_meta || !Object.keys(d.views_meta).length) {
      throw new Error(`"${ad}" projesinin görünümleri üretilmemiş: STEP'ten görünümler LayoutX masaüstünde bir kez üretilip eşitlenir`);
    }
    let ayar = {};
    try { ayar = await LayoutWeb.handle('GET', 'api/settings'); } catch (e) { /* varsayılan kapak */ }
    const [assets, images] = await Promise.all([varliklar(), LayoutWeb.images(ad, d.views_meta)]);
    const eksik = [...new Set(Object.values(d.views_meta).map((v) => v && v.png).filter((p) => p && !images[p]))];
    if (eksik.length) uyari.push(`eksik görünüm resmi: ${eksik.join(', ')}`);
    const html = LayoutKaynak.build({
      data: d.data, views: d.views_meta, images, design: (ayar && ayar.kapakTasarimi) || 'bant', assets, export: null, embed: null
    });
    return { html, dosya: `${LayoutKaynak.fileName(d.data)}.pdf`, uyari };
  }

  /** @param belge makine sayfasının belge kaydı { uygulama: 'layoutx', tur: 'layout', ad, anahtar, dosyalar: [{ yol }] } */
  async function uret(belge) {
    const b = belge && typeof belge === 'object' ? belge : {};
    if (mesgul) throw new Error('LayoutX: önceki PDF üretimi henüz bitmedi');
    mesgul = true;
    let cer = null;
    try {
      const { html, dosya, uyari } = await pafta(b);
      cer = await diz(html);
      const { w, kok } = cer;
      if (!kok.children.length) throw new Error('Pafta boş: basılacak sayfa yok');
      await betik(w, 'belge/pdf/pdf.js');
      await betik(w, 'belge/pdf/pdf-dom.js');
      const E = w.LayoutPdfDom;
      await E.loadFonts(yaziTipi);
      E.begin();
      try {
        await w.document.fonts.ready;
        const h = hazirla(kok, w);
        h.uyari.forEach((u) => uyari.push(u));
        await resimler(kok);
        const out = await E.render(kok, { title: dosya.replace(/\.pdf$/, '') });
        if (out.missing.length) uyari.push(`Yazı tipinde olmayan karakterler PDF'e girmedi: ${out.missing.join(' ')}`);
        if (out.failedImages) uyari.push(`${out.failedImages} görsel PDF'e eklenemedi`);
        const bayt = out.bytes instanceof Uint8Array ? out.bytes : new Uint8Array(out.bytes);
        return { bayt, sayfa: out.pages, ad: dosya, uyari };
      } finally {
        E.end();
      }
    } finally {
      if (cer) {
        cer.f.remove();
        URL.revokeObjectURL(cer.url);
      }
      mesgul = false;
    }
  }

  window.DocxPdf = { surum: 1, hazir, uret };
  // Test (belge/pdf/README.md > Deneme): hazırlık ve gradyan çevirisi ayrıca denenir
  window.LxDocxPdfIc = { hazirla, gradyanSvg, projeAdi, pafta };
})();
