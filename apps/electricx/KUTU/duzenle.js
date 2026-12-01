/* Malzeme Listesi: paftayı program içinde düzenleme (Düzenle düğmesi).
   Pafta, kendi betikleri kapalı olarak açılır: dil düğmeleri ve çizimler düzenlerken çalışmaz, kaydedilen dosyaya
   betiklerin ekranda yaptığı değişiklikler (çeviri, çizim) girmez. Kaydederken betikler aynen geri konur.
   - Yazılar yerinde düzenlenir (tablo hücreleri, başlıklar, malzeme kartları, notlar).
   - Tablo satırı eklenir/silinir; No sütunu 1, 2, 3… ise yeniden numaralanır.
   - IO tablolarında giriş ve çıkış ayrı maddedir: araya eklenen madde sonrakileri bir aşağı kaydırır,
     silinen maddenin yerine sonrakiler çıkar, sona YEDEK kalır. Adres (0.0, 100.0, R1, SI0…) yerinde durur.
   - Malzeme kartı eklenir/silinir; depo listesi adedi birlikte güncellenir (yoksa satır açılır, 0'a inerse silinir).
   - Depo listesine stok kodu yazılınca ad ve fotoğraf (başka paftalardan ya da photos/temiz) gelir (R10.3, R10.4).
   Düzenleyicinin eklediği her şey data-kutu-* ile işaretlidir ve kaydederken silinir. */

(() => {
  'use strict';

  const EK = 'data-kutu-ek';
  const CE = 'data-kutu-ce';
  const GECICI = 'data-kutu-gecici';
  const TUR = 'data-kutu-tur';
  const SABLON = 'data-kutu-sablon';
  const HEDEF = 'data-kutu-hedef';
  const TUR_YOK = '-';
  const GERI_SINIR = 30;

  const SATIRICI = new Set(['B', 'STRONG', 'I', 'EM', 'SMALL', 'BR', 'SUB', 'SUP', 'SPAN', 'U']);
  const ADAY = 'h1, h2, h3, h4, p, td, th, dt, dd, li, caption, figcaption, small, span, b, strong';
  const BOS_OLABILIR = new Set(['TD', 'DD', 'P', 'TH']);
  const GENEL_IKON = '<svg viewBox="0 0 52 44" aria-hidden="true"><rect x="12" y="6" width="28" height="32" rx="2" fill="#e6e6e6" stroke="#1a1a1a"/><path d="M18 16 H34 M18 22 H34 M18 28 H28" stroke="#1a1a1a"/></svg>';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const metin = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const kodSade = (s) => String(s || '').replace(/\s+/g, ' ').trim().toUpperCase();

  /** Metindeki stok kodu: "10 01421", "3P · 10 16119", "LV429338 · STOK KODU YOK" */
  function kodBul(s) {
    const t = String(s || '');
    const m = t.match(/\b10 ?\d{5}\b/);
    if (m) return m[0].replace(/^10 ?/, '10 ');
    const n = t.match(/\b[A-Z]{2,}\d{4,}[A-Z0-9]*\b/);
    return n ? n[0] : '';
  }

  /* ─── Betikleri kapatma / açma ──────────────────────────── */

  function betikKapat(html) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    for (const s of d.querySelectorAll('script')) {
      const t = s.getAttribute('type');
      if (t != null && t.trim() && !/(java|ecma)script|module/i.test(t)) continue;
      s.setAttribute(TUR, t == null ? TUR_YOK : t);
      s.setAttribute('type', 'text/x-kutu-kapali');
    }
    const doctype = /^\s*(<!--[\s\S]*?-->\s*)*<!doctype/i.test(html);
    return { srcdoc: `<!DOCTYPE html>\n${d.documentElement.outerHTML}`, doctype };
  }

  /* ─── Depo listesi ──────────────────────────────────────── */

  function sutunlar(tablo) {
    const basliklar = [...tablo.querySelectorAll('thead th')].map(metin);
    const bul = (rx) => basliklar.findIndex((b) => rx.test(b));
    return { kod: bul(/^stok/i), foto: bul(/^foto/i), ad: bul(/^malzeme/i), adet: bul(/^adet/i), sayi: basliklar.length };
  }

  function depoTablosu(doc) {
    for (const t of doc.querySelectorAll('table')) {
      const s = sutunlar(t);
      if (s.kod >= 0 && s.adet >= 0 && t.tBodies[0]) return { tablo: t, govde: t.tBodies[0], s };
    }
    return null;
  }

  /** Kod hücresinin kendi yazısı: içindeki <small>STOK KODU YOK</small> sayılmaz */
  function kodHucresi(td) {
    if (!td) return '';
    const duz = [...td.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ');
    return kodSade(duz.trim() ? duz : td.textContent);
  }

  function depoSatiri(tr, s) {
    const c = tr.cells;
    return {
      kod: kodHucresi(c[s.kod]),
      ad: s.ad >= 0 && c[s.ad] ? metin(c[s.ad]) : '',
      adet: s.adet >= 0 && c[s.adet] ? parseInt(metin(c[s.adet]), 10) || 0 : 0
    };
  }

  /** Paftalardan stok kataloğu: kod → { ad, foto } */
  function katalogCikar(doc, katalog) {
    const d = depoTablosu(doc);
    if (d) {
      for (const tr of d.govde.rows) {
        const r = depoSatiri(tr, d.s);
        if (!r.kod) continue;
        const img = d.s.foto >= 0 && tr.cells[d.s.foto] ? tr.cells[d.s.foto].querySelector('img[src^="data:"]') : null;
        const k = katalog.get(r.kod) || {};
        if (r.ad && !k.ad) k.ad = r.ad;
        if (img && !k.foto) k.foto = img.getAttribute('src');
        katalog.set(r.kod, k);
      }
    }
    for (const part of doc.querySelectorAll('.part')) {
      const kod = kodBul(metin(part.querySelector('.c')));
      const ad = metin(part.querySelector('.n'));
      if (!kod || !ad) continue;
      const k = katalog.get(kod) || {};
      if (!k.ad) k.ad = ad;
      katalog.set(kod, k);
    }
  }

  /** KURALLAR.md stok tabloları (Bölüm 6): "| AD | değer | 10 01421 |" */
  function kurallarCikar(md, katalog) {
    for (const satir of md.split(/\r?\n/)) {
      if (!satir.trim().startsWith('|')) continue;
      const h = satir.split('|').map((x) => x.replace(/`/g, '').trim()).filter(Boolean);
      const i = h.findIndex((x) => /^(10 \d{5}|[A-Z]{2}\d{6})$/.test(x));
      if (i <= 0 || /^-+$/.test(h[0])) continue;
      const k = katalog.get(h[i]) || {};
      if (!k.ad) k.ad = h[0].replace(/\*\*/g, '');
      katalog.set(h[i], k);
    }
  }

  /** photos/temiz/<kod>.png → 136 px WebP (R10.2, R10.4). Dosyadan açılışta tarayıcı izin vermez, boş döner. */
  async function fotoDosyadan(kod) {
    for (const yol of [`photos/temiz/${kod}.png`, `photos/${kod}.jpg`, `photos/${kod}.webp`]) {
      try {
        const r = await fetch(yol);
        if (!r.ok) continue;
        const bmp = await createImageBitmap(await r.blob());
        const o = Math.min(1, 136 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bmp.width * o));
        c.height = Math.max(1, Math.round(bmp.height * o));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        const webp = c.toDataURL('image/webp', 0.75);
        return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
      } catch { /* sıradaki yol */ }
    }
    return null;
  }

  /* ─── IO adresleri ──────────────────────────────────────── */

  /** Sütundaki bir sonraki adres: 0.11 → 1.0 (bit en çok 11), 100.7 → 101.0, R32 → R33, SI13 → SI14 */
  function sonrakiAdres(a, sutun) {
    a = String(a || '').trim();
    let m = a.match(/^(.*?)(\d+)\.(\d+)$/);
    if (m) {
      let enCok = 7;
      let genislik = 1;
      for (const v of [a, ...sutun]) {
        const k = String(v).trim().match(/^(.*?)(\d+)\.(\d+)$/);
        if (!k || k[1] !== m[1]) continue;
        enCok = Math.max(enCok, +k[3]);
        // Sıfırlı yazım (0.02, 1.05) korunur; 0.11 gibi yazımda doldurma yok
        if (/^0\d/.test(k[3])) genislik = Math.max(genislik, k[3].length);
      }
      const bit = (n) => String(n).padStart(genislik, '0');
      return +m[3] < enCok ? `${m[1]}${m[2]}.${bit(+m[3] + 1)}` : `${m[1]}${+m[2] + 1}.${bit(0)}`;
    }
    m = a.match(/^(.*?)(\d+)$/);
    if (m) return m[1] + String(+m[2] + 1).padStart(m[2].length, '0');
    return '';
  }

  function ioTablosuMu(tablo) {
    const b = [...tablo.querySelectorAll('thead th')].map(metin);
    return b.length >= 2 && /^(input|giriş)/i.test(b[0]) && /(input|giriş)/i.test(b[1]);
  }

  /** IO tablosunun yanları: 4+ sütunda giriş [0,1], çıkış [2..]; her yanın son sütunu yazı, öncekiler adres */
  function ioYanlari(tablo) {
    const n = tablo.querySelectorAll('thead th').length;
    const yanlar = n >= 4 ? [[0, 1], Array.from({ length: n - 2 }, (_, i) => i + 2)] : [Array.from({ length: n }, (_, i) => i)];
    return yanlar.map((s) => ({ adres: s.slice(0, -1), yazi: s[s.length - 1], hepsi: s }));
  }

  /* ─── Düzenleyici ───────────────────────────────────────── */

  function ac(o) {
    const { srcdoc, doctype } = betikKapat(o.html);
    const f = document.createElement('iframe');
    f.title = 'Pafta düzenleme';
    f.srcdoc = srcdoc;
    o.alan.appendChild(f);

    let doc = null;
    let kok = null;
    let kirli = false;
    const geri = [];
    let odakAnlik = false;
    let ic = null;
    let dis = null;
    let aracIc = null;
    let aracDis = null;
    let katalog = null;
    let katalogSoz = null;
    const plaintext = (() => {
      const d = document.createElement('div');
      try { d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only'; } catch { return false; }
    })();

    const bildir = (m, hata) => o.bildir && o.bildir(m, hata);
    const haber = () => o.degisti && o.degisti();
    function kirlet() {
      kirli = true;
      haber();
    }

    /* Geri al: düzenlenen alanın HTML'i saklanır (gömülü PDF'ler alanın dışında kalır) */
    function anlik() {
      geri.push(kok.innerHTML);
      if (geri.length > GERI_SINIR) geri.shift();
      haber();
    }
    function geriAl() {
      if (!geri.length) return;
      gizle();
      kok.innerHTML = geri.pop();
      kirli = true;
      haber();
    }

    function stilEkle() {
      const st = doc.createElement('style');
      st.setAttribute(EK, '');
      st.textContent = `
        @media screen { html, body { background: #30343c !important; } }
        [${CE}] { cursor: text; border-radius: 1px; }
        [${CE}]:hover { outline: 1px dashed #5b9dff; outline-offset: 1px; }
        [${CE}]:focus { outline: 2px solid #2f6fdf; outline-offset: 1px; background: #eef4ff; }
        td[${CE}]:empty::after, dd[${CE}]:empty::after, p[${CE}]:empty::after { content: '\\00a0'; }
        [${HEDEF}] { outline: 2px solid rgba(47, 111, 223, .55) !important; outline-offset: -1px; }
        [${EK}].kutu-arac { position: absolute; z-index: 2147483000; display: none; gap: 2px; padding: 2px;
          background: #1b1e25; border: 1px solid #2f343e; border-radius: 6px; box-shadow: 0 2px 8px rgba(0,0,0,.35);
          font: 12px/1 'Segoe UI', system-ui, sans-serif; white-space: nowrap; }
        [${EK}].kutu-arac.acik { display: flex; }
        [${EK}].kutu-arac button, [${EK}].kutu-alt button { border: 0; border-radius: 4px; padding: 5px 8px; background: #2b3039;
          color: #e8eaef; font: inherit; cursor: pointer; }
        [${EK}].kutu-arac button:hover, [${EK}].kutu-alt button:hover { background: #3a414d; }
        [${EK}].kutu-arac button.sil:hover { background: #7a1f1f; }
        [${EK}].kutu-alt { display: flex; gap: 6px; margin: 6px 0 2px; font: 12px/1 'Segoe UI', system-ui, sans-serif; }
        @media print { [${EK}] { display: none !important; } }`;
      doc.head.appendChild(st);
    }

    function aracYap() {
      const a = doc.createElement('div');
      a.setAttribute(EK, '');
      a.className = 'kutu-arac';
      doc.documentElement.appendChild(a);
      return a;
    }

    /* Yazılabilir alanlar */
    function yazilabilir(el) {
      if (el.hasAttribute(CE) || el.isContentEditable) return false;
      if (el.closest(`svg, script, style, button, select, textarea, .langs, .noprint, [${EK}]`)) return false;
      for (const c of el.children) if (!SATIRICI.has(c.tagName)) return false;
      if (!metin(el) && !BOS_OLABILIR.has(el.tagName)) return false;
      return true;
    }
    function yazilabilirYap(alan) {
      for (const el of alan.querySelectorAll(ADAY)) {
        if (!yazilabilir(el)) continue;
        el.setAttribute(CE, '');
        el.setAttribute('contenteditable', plaintext ? 'plaintext-only' : 'true');
        el.setAttribute('spellcheck', 'false');
      }
    }

    /* Tablolar: yapı değişebilir mi (birleşik hücre yok), şablon satır, alt düğmeler */
    const yapisal = (tablo) => !!tablo.tBodies[0] && !tablo.querySelector('tbody [rowspan]:not([rowspan="1"]), tbody [colspan]:not([colspan="1"])');

    function bosSatir(tr) {
      const y = tr.cloneNode(true);
      y.removeAttribute(HEDEF);
      for (const a of [...y.attributes]) if (/^data-(code|name|qty)$/.test(a.name)) y.setAttribute(a.name, '');
      y.classList.remove('el', 'sum');
      if (!y.classList.length) y.removeAttribute('class');
      for (const td of y.cells) {
        for (const a of [...td.attributes]) if (a.name.startsWith('data-') && a.name !== 'data-notr' && a.name !== CE) td.removeAttribute(a.name);
        td.removeAttribute(HEDEF);
        for (const img of td.querySelectorAll('img')) img.remove();
        const kutu = td.querySelector('input[type="checkbox"]');
        if (kutu) {
          kutu.removeAttribute('checked');
          continue;
        }
        if (![...td.children].some((c) => !SATIRICI.has(c.tagName))) td.textContent = '';
      }
      return y;
    }

    function tabloAltlari() {
      for (const t of kok.querySelectorAll('table')) {
        if (t.closest(`[${EK}]`) || !yapisal(t) || !t.tBodies[0].rows.length) continue;
        const sonra = t.parentElement && t.parentElement.classList.contains('tw') ? t.parentElement : t;
        if (sonra.nextElementSibling && sonra.nextElementSibling.hasAttribute(EK)) continue;
        const alt = doc.createElement('div');
        alt.setAttribute(EK, '');
        alt.className = 'kutu-alt';
        const sablon = bosSatir(t.tBodies[0].rows[0]);
        for (const el of sablon.querySelectorAll(`[${CE}]`)) {
          el.removeAttribute(CE);
          el.removeAttribute('contenteditable');
          el.removeAttribute('spellcheck');
        }
        alt.setAttribute(SABLON, sablon.outerHTML);
        const depo = sutunlar(t).kod >= 0 && sutunlar(t).adet >= 0;
        alt.innerHTML = `<button type="button" data-is="satir-son">+ Satır ekle</button>${depo ? '<button type="button" data-is="depo-malzeme">+ Stoktan malzeme</button>' : ''}`;
        sonra.after(alt);
      }
    }

    const tabloOf = (el) => el.closest('table');
    function tabloAlti(tablo) {
      const sonra = tablo.parentElement && tablo.parentElement.classList.contains('tw') ? tablo.parentElement : tablo;
      const a = sonra.nextElementSibling;
      return a && a.hasAttribute(EK) ? a : null;
    }
    function yeniSatir(tablo, ornek) {
      const alt = tabloAlti(tablo);
      let tr = null;
      if (alt && alt.getAttribute(SABLON)) {
        const g = doc.createElement('tbody');
        g.innerHTML = alt.getAttribute(SABLON);
        tr = g.firstElementChild;
      }
      if (!tr) tr = bosSatir(ornek || tablo.tBodies[0].rows[0]);
      return tr;
    }

    /* No sütunu 1, 2, 3… ise satır işinden sonra yeniden numaralanır */
    function numarali(govde) {
      const r = [...govde.rows];
      return r.length > 0 && r.every((tr, i) => tr.cells[0] && metin(tr.cells[0]) === String(i + 1));
    }
    function numarala(govde) {
      [...govde.rows].forEach((tr, i) => { if (tr.cells[0]) tr.cells[0].textContent = String(i + 1); });
    }

    /* ─── Depo eşitleme ───────────────────────────────────── */

    function depoSatirBul(d, kod) {
      const k = kodSade(kod);
      return [...d.govde.rows].find((tr) => depoSatiri(tr, d.s).kod === k) || null;
    }
    function depoNitelik(tr, d) {
      if (!tr.hasAttribute('data-code')) return;
      const r = depoSatiri(tr, d.s);
      tr.setAttribute('data-code', r.kod);
      tr.setAttribute('data-name', r.ad);
      tr.setAttribute('data-qty', String(r.adet));
      const kutu = tr.querySelector('input[type="checkbox"]');
      if (kutu) kutu.setAttribute('aria-label', `Toplandı ${r.kod}`);
    }
    const sirala = (kod) => [/^10 /.test(kod) ? 1 : 0, kod];
    function depoyaKoy(d, tr, kod) {
      const [a, b] = sirala(kod);
      const once = [...d.govde.rows].find((x) => {
        if (x === tr) return false;
        const [c, e] = sirala(depoSatiri(x, d.s).kod);
        return c > a || (c === a && e.localeCompare(b, 'tr', { numeric: true }) > 0);
      });
      d.govde.insertBefore(tr, once || null);
    }
    async function fotoKoy(td, kod) {
      if (!td || td.querySelector('img')) return;
      const src = await fotoBul(kod);
      if (!src || td.querySelector('img') || !td.isConnected) return;
      const img = doc.createElement('img');
      img.src = src;
      img.alt = kod;
      td.appendChild(img);
      for (const ph of kok.querySelectorAll('img[data-photo]')) {
        if (ph.getAttribute('data-photo') === kod && (!ph.getAttribute('src') || ph.hasAttribute(GECICI))) {
          ph.src = src;
          ph.setAttribute(GECICI, '');
        }
      }
    }
    /** Depoya ekler ya da adedini artırır; mesajı döner */
    function depoEkle(kod, ad, adet) {
      const d = depoTablosu(doc);
      if (!d || !kod || !adet) return '';
      let tr = depoSatirBul(d, kod);
      if (tr) {
        const td = tr.cells[d.s.adet];
        const eski = parseInt(metin(td), 10) || 0;
        td.textContent = String(eski + adet);
        depoNitelik(tr, d);
        return `Depo listesi: ${kod} ${eski} → ${eski + adet}`;
      }
      tr = yeniSatir(d.tablo);
      tr.cells[d.s.kod].textContent = kod;
      if (d.s.ad >= 0 && tr.cells[d.s.ad]) tr.cells[d.s.ad].textContent = ad || '';
      tr.cells[d.s.adet].textContent = String(adet);
      depoyaKoy(d, tr, kod);
      depoNitelik(tr, d);
      yazilabilirYap(tr);
      if (d.s.foto >= 0) fotoKoy(tr.cells[d.s.foto], kod);
      return `Depo listesine eklendi: ${kod} · ${adet}`;
    }
    function depoDus(kod, adet) {
      const d = depoTablosu(doc);
      if (!d || !kod || !adet) return '';
      const tr = depoSatirBul(d, kod);
      if (!tr) return '';
      const td = tr.cells[d.s.adet];
      const eski = parseInt(metin(td), 10) || 0;
      if (eski - adet <= 0) {
        tr.remove();
        return `Depo listesinden çıktı: ${kod}`;
      }
      td.textContent = String(eski - adet);
      depoNitelik(tr, d);
      return `Depo listesi: ${kod} ${eski} → ${eski - adet}`;
    }

    /* ─── Katalog ve fotoğraf ─────────────────────────────── */

    function katalogHazirla() {
      if (katalogSoz) return katalogSoz;
      katalogSoz = (async () => {
        const k = new Map();
        katalogCikar(doc, k);
        try {
          for (const html of await (o.digerPaftalar ? o.digerPaftalar() : [])) {
            try { katalogCikar(new DOMParser().parseFromString(html, 'text/html'), k); } catch { /* bozuk pafta atlanır */ }
          }
        } catch { /* veritabanı okunamazsa yalnız bu pafta */ }
        try {
          const r = await fetch('kurallar/KURALLAR.md');
          if (r.ok) kurallarCikar(await r.text(), k);
        } catch { /* dosyadan açılışta okunamaz */ }
        katalog = k;
        return k;
      })();
      return katalogSoz;
    }
    async function fotoBul(kod) {
      const yerel = [...kok.querySelectorAll('img[src^="data:"]')].find((i) => kodSade(i.getAttribute('alt')) === kodSade(kod));
      if (yerel) return yerel.getAttribute('src');
      const k = (await katalogHazirla()).get(kod);
      if (k && k.foto) return k.foto;
      const src = await fotoDosyadan(kod);
      if (src && k) k.foto = src;
      return src;
    }

    /* Yeni şablon kartlarının fotoğrafı betikle depodan gelir; düzenlerken geçici olarak gösterilir */
    function kartFotolari() {
      for (const ph of kok.querySelectorAll('img[data-photo]')) {
        if (ph.getAttribute('src')) continue;
        const kod = ph.getAttribute('data-photo');
        const kaynak = [...kok.querySelectorAll('img[src^="data:"]')].find((i) => i.getAttribute('alt') === kod);
        if (kaynak) {
          ph.src = kaynak.getAttribute('src');
          ph.setAttribute(GECICI, '');
        }
      }
    }

    /* ─── Malzeme penceresi ───────────────────────────────── */

    async function malzemeSor(baslik, kart) {
      const k = await katalogHazirla();
      const secenek = [...k.entries()].sort((a, b) => a[0].localeCompare(b[0], 'tr', { numeric: true }))
        .map(([kod, v]) => `<option value="${esc(kod)}">${esc(v.ad || '')}</option>`).join('');
      const depoVar = !!depoTablosu(doc);
      return new Promise((tamam) => {
        const w = o.pencere(`<h2>${esc(baslik)}</h2>
          <form class="yeni-grid" id="mForm">
            <div class="field"><label for="mKod">Stok kodu</label><input id="mKod" class="field-input" list="mListe" placeholder="10 01421" autocomplete="off" data-ilk></div>
            <div class="field"><label for="mAdet">Adet</label><input id="mAdet" class="field-input" type="number" min="1" value="1"></div>
            <div class="field tam"><label for="mAd">Malzeme</label><input id="mAd" class="field-input" autocomplete="off"></div>
            ${kart ? '<div class="field tam"><label for="mEk">Ek bilgi (kartta koddan önce/sonra, ör. "3P", "ayar 0,46 A")</label><input id="mEk" class="field-input" autocomplete="off"></div>' : ''}
            ${kart && depoVar ? '<label class="secenek tam"><input type="checkbox" id="mDepo" checked><span>Depo listesine de ekle<small>Aynı kod varsa adedi artar, yoksa sıralı yerine yeni satır açılır.</small></span><span></span></label>' : ''}
            <div class="field tam hata-yazi" id="mHata" role="alert" hidden></div>
            <datalist id="mListe">${secenek}</datalist>
            <div class="modal-actions tam"><button type="button" class="btn" id="mVazgec">Vazgeç</button><button type="submit" class="btn btn-primary">Ekle</button></div>
          </form>`, 'genis');
        const q = (id) => w.kok.querySelector(`#${id}`);
        let otomatik = '';
        q('mKod').addEventListener('input', () => {
          const v = k.get(kodSade(q('mKod').value));
          if (v && v.ad && (!q('mAd').value.trim() || q('mAd').value === otomatik)) {
            q('mAd').value = v.ad;
            otomatik = v.ad;
          }
        });
        q('mVazgec').addEventListener('click', () => { w.kapat(); tamam(null); });
        w.kok.addEventListener('keydown', (e) => { if (e.key === 'Escape') tamam(null); });
        w.kok.addEventListener('mousedown', (e) => { if (e.target === w.kok) tamam(null); });
        q('mForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const kod = kodBul(kodSade(q('mKod').value)) || kodSade(q('mKod').value);
          const ad = q('mAd').value.trim();
          const adet = parseInt(q('mAdet').value, 10);
          const hata = (m) => { q('mHata').textContent = m; q('mHata').hidden = false; };
          if (!kod) return hata('Stok kodu gerekli.');
          if (!ad) return hata('Malzeme adı gerekli.');
          if (!(adet > 0)) return hata('Adet 1 ya da daha fazla olmalı.');
          w.kapat();
          tamam({ kod, ad, adet, ek: kart ? q('mEk').value.trim() : '', depo: kart && depoVar ? q('mDepo').checked : false });
          return undefined;
        });
      });
    }

    /* ─── İşlemler ────────────────────────────────────────── */

    function islem(fn) {
      anlik();
      gizle();
      const sonuc = fn();
      yazilabilirYap(kok);
      tabloAltlari();
      kirlet();
      return sonuc;
    }
    function odakla(el) {
      if (!el) return;
      const ce = el.hasAttribute(CE) ? el : el.querySelector(`[${CE}]`);
      if (!ce) return;
      ce.focus();
      const r = doc.createRange();
      r.selectNodeContents(ce);
      r.collapse(false);
      const s = doc.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    }

    function satirEkle(tr, sonra) {
      const govde = tr.parentElement;
      const say = numarali(govde);
      const y = yeniSatir(tabloOf(tr), tr);
      islem(() => {
        govde.insertBefore(y, sonra ? tr.nextSibling : tr);
        if (say) numarala(govde);
      });
      odakla([...y.cells].find((c) => c.hasAttribute(CE) && !metin(c)) || y);
    }
    function satirSil(tr) {
      const govde = tr.parentElement;
      const say = numarali(govde);
      const d = depoTablosu(doc);
      islem(() => {
        tr.remove();
        if (say) numarala(govde);
      });
      if (d && d.govde === govde) bildir('Satır silindi. Malzeme kartları değişmedi.');
    }
    function sonaSatir(tablo) {
      const govde = tablo.tBodies[0];
      const say = numarali(govde);
      const son = govde.rows[govde.rows.length - 1];
      const y = yeniSatir(tablo, son);
      islem(() => {
        if (ioTablosuMu(tablo) && son) {
          for (const yan of ioYanlari(tablo)) {
            let adresVar = false;
            for (const ci of yan.adres) {
              const sutun = [...govde.rows].map((r) => metin(r.cells[ci]));
              const a = sonrakiAdres(metin(son.cells[ci]), sutun);
              if (a && y.cells[ci]) { y.cells[ci].textContent = a; adresVar = true; }
            }
            if (adresVar && y.cells[yan.yazi]) y.cells[yan.yazi].textContent = 'YEDEK';
          }
        }
        govde.appendChild(y);
        if (say) numarala(govde);
      });
      odakla([...y.cells].find((c) => c.hasAttribute(CE) && !metin(c)) || y);
    }

    /* IO maddesi: yanın dolu satırları sırayla yuvadır; yazılar kayar, adresler yerinde kalır */
    function ioYuvalari(govde, yan) {
      return [...govde.rows].filter((tr) => yan.hepsi.some((ci) => tr.cells[ci] && metin(tr.cells[ci])));
    }
    function ioYaz(yuvalar, yan, yazilar) {
      yuvalar.forEach((tr, i) => { if (tr.cells[yan.yazi]) tr.cells[yan.yazi].textContent = yazilar[i] == null ? '' : yazilar[i]; });
    }
    function ioEkle(tr, yan) {
      const tablo = tabloOf(tr);
      const govde = tablo.tBodies[0];
      let hedef = null;
      islem(() => {
        const yuvalar = ioYuvalari(govde, yan);
        const yazilar = yuvalar.map((r) => metin(r.cells[yan.yazi]));
        let k = yuvalar.indexOf(tr);
        if (k < 0) k = yazilar.length;
        const yeni = [...yazilar.slice(0, k), '', ...yazilar.slice(k)];
        if (yeni.length > yuvalar.length && /^(yedek|)$/i.test(yeni[yeni.length - 1].trim())) yeni.pop();
        while (yeni.length > yuvalar.length) {
          const onceki = yuvalar[yuvalar.length - 1];
          let sonraki = onceki ? onceki.nextElementSibling : govde.rows[0];
          if (!sonraki || yan.hepsi.some((ci) => sonraki.cells[ci] && metin(sonraki.cells[ci]))) {
            const y = yeniSatir(tablo, onceki || govde.rows[0]);
            govde.insertBefore(y, sonraki || null);
            sonraki = y;
          }
          for (const ci of yan.adres) {
            const sutun = [...govde.rows].map((r) => metin(r.cells[ci]));
            if (sonraki.cells[ci]) sonraki.cells[ci].textContent = onceki ? sonrakiAdres(metin(onceki.cells[ci]), sutun) : '';
          }
          yuvalar.push(sonraki);
        }
        ioYaz(yuvalar, yan, yeni);
        hedef = yuvalar[k] && yuvalar[k].cells[yan.yazi];
      });
      odakla(hedef);
    }
    function ioSil(tr, yan) {
      const govde = tabloOf(tr).tBodies[0];
      const yuvalar = ioYuvalari(govde, yan);
      const k = yuvalar.indexOf(tr);
      if (k < 0) return;
      islem(() => {
        const yazilar = yuvalar.map((r) => metin(r.cells[yan.yazi]));
        yazilar.splice(k, 1);
        yazilar.push(yan.adres.some((ci) => metin(yuvalar[yuvalar.length - 1].cells[ci])) ? 'YEDEK' : '');
        ioYaz(yuvalar, yan, yazilar);
      });
    }

    /* Malzeme kartı */
    const yeniBicim = () => !!kok.querySelector('.parts, img.ph');
    function kartKabi(satir) {
      const p = satir.querySelector('.parts');
      if (p) return p;
      const ilk = satir.querySelector('.part');
      if (ilk) return ilk.parentElement;
      let out = satir.querySelector('.out');
      if (!out) {
        out = doc.createElement('div');
        out.className = 'out';
        satir.appendChild(out);
      }
      if (!yeniBicim()) return out;
      const yeni = doc.createElement('div');
      yeni.className = 'parts';
      out.appendChild(yeni);
      return yeni;
    }
    async function kartEkle(satir, sonra) {
      const m = await malzemeSor('Malzeme kartı ekle', true);
      if (!m) return;
      let mesaj = '';
      let kart = null;
      islem(() => {
        const sablon = satir.querySelector('.part') || kok.querySelector('.part');
        if (sablon) {
          kart = sablon.cloneNode(true);
          kart.removeAttribute(HEDEF);
          for (const el of kart.querySelectorAll('[data-tr]')) el.removeAttribute('data-tr');
        } else {
          kart = doc.createElement('div');
          kart.className = 'part';
          kart.innerHTML = '<p class="n"></p><p class="c"></p><p class="q"></p>';
        }
        const svg = kart.querySelector(':scope > svg');
        if (svg) svg.outerHTML = GENEL_IKON;
        const img = kart.querySelector('img');
        if (img) {
          img.setAttribute('data-photo', m.kod);
          img.removeAttribute('src');
          img.removeAttribute(GECICI);
        }
        const yaz = (sec, t) => {
          let el = kart.querySelector(sec);
          if (!el) {
            el = doc.createElement('p');
            el.className = sec.slice(1);
            kart.appendChild(el);
          }
          el.textContent = t;
        };
        yaz('.n', m.ad);
        yaz('.c', m.ek ? (img ? `${m.kod} · ${m.ek}` : `${m.ek} · ${m.kod}`) : m.kod);
        yaz('.q', `${m.adet} adet`);
        const kap = kartKabi(satir);
        if (sonra && sonra.parentElement === kap) sonra.after(kart);
        else kap.appendChild(kart);
        if (m.depo) mesaj = depoEkle(m.kod, m.ad, m.adet);
      });
      const img = kart.querySelector('img[data-photo]');
      if (img) fotoBul(m.kod).then((src) => { if (src && !img.getAttribute('src')) { img.src = src; img.setAttribute(GECICI, ''); } });
      bildir(mesaj ? `Kart eklendi. ${mesaj}` : 'Kart eklendi.');
    }
    function kartBilgi(kart) {
      return { kod: kodBul(metin(kart.querySelector('.c'))), adet: parseInt(metin(kart.querySelector('.q')), 10) || 1 };
    }
    function kartSil(kart) {
      const { kod, adet } = kartBilgi(kart);
      let mesaj = '';
      islem(() => {
        kart.remove();
        mesaj = depoDus(kod, adet);
      });
      bildir(mesaj ? `Kart silindi. ${mesaj}` : 'Kart silindi.');
    }

    /* Yük satırı (Malzeme listesi satırı: solda yük, sağda kartlar) */
    function yukSatiriEkle(satir) {
      let y = null;
      islem(() => {
        y = satir.cloneNode(true);
        y.removeAttribute(HEDEF);
        for (const el of y.querySelectorAll(`[${HEDEF}]`)) el.removeAttribute(HEDEF);
        const v = y.querySelector('.src .v');
        const s = y.querySelector('.src .s');
        if (v) v.textContent = 'Yeni yük';
        if (s) s.textContent = '';
        const out = y.querySelector('.out');
        if (out) {
          out.textContent = '';
          if (yeniBicim()) {
            const p = doc.createElement('div');
            p.className = 'parts';
            out.appendChild(p);
          }
        }
        satir.after(y);
      });
      odakla(y.querySelector('.src .v'));
    }
    function yukSatiriSil(satir) {
      const mesajlar = [];
      islem(() => {
        for (const kart of satir.querySelectorAll('.part')) {
          const { kod, adet } = kartBilgi(kart);
          const m = depoDus(kod, adet);
          if (m) mesajlar.push(m.replace(/^Depo listesi(nden)?:? ?/, ''));
        }
        satir.remove();
      });
      bildir(mesajlar.length ? `Satır silindi. Depo listesi: ${mesajlar.join(', ')}` : 'Satır silindi.');
    }

    /* ─── Araç çubukları ──────────────────────────────────── */

    function gizle() {
      for (const a of [aracIc, aracDis]) if (a) a.classList.remove('acik');
      for (const el of doc.querySelectorAll(`[${HEDEF}]`)) el.removeAttribute(HEDEF);
      ic = null;
      dis = null;
    }
    function yerlestir(arac, el, dugmeler, solda) {
      arac.innerHTML = dugmeler;
      arac.classList.add('acik');
      const r = el.getBoundingClientRect();
      const g = doc.defaultView;
      const w = arac.offsetWidth;
      const x = Math.max(g.scrollX + 2, Math.min(g.scrollX + (solda ? r.left : r.right - w), g.scrollX + doc.documentElement.clientWidth - w - 2));
      arac.style.left = `${x}px`;
      arac.style.top = `${Math.max(g.scrollY + 2, g.scrollY + r.top - arac.offsetHeight + 2)}px`;
    }
    function isaretle(els) {
      for (const el of doc.querySelectorAll(`[${HEDEF}]`)) if (!els.includes(el)) el.removeAttribute(HEDEF);
      for (const el of els) el.setAttribute(HEDEF, '');
    }

    function hedefBul(t) {
      const yeniIc = (() => {
        const kart = t.closest('.part');
        if (kart && kok.contains(kart)) return { tur: 'kart', el: kart, isaret: [kart] };
        const td = t.closest('td');
        const tr = td && td.parentElement;
        if (!tr || !tr.parentElement || tr.parentElement.tagName !== 'TBODY') return null;
        const tablo = tabloOf(tr);
        if (!kok.contains(tablo) || !yapisal(tablo)) return null;
        if (ioTablosuMu(tablo)) {
          const yan = ioYanlari(tablo).find((y) => y.hepsi.includes(td.cellIndex));
          if (!yan) return null;
          return { tur: 'io', el: tr, yan, isaret: yan.hepsi.map((ci) => tr.cells[ci]).filter(Boolean), cerceve: tr.cells[yan.hepsi[yan.hepsi.length - 1]] };
        }
        return { tur: 'satir', el: tr, isaret: [tr] };
      })();
      const satir = t.closest('.row');
      const yeniDis = satir && kok.contains(satir) && satir.querySelector('.src') ? { tur: 'yuk', el: satir } : null;
      return { yeniIc, yeniDis };
    }

    /* Araç çubuğu tıklanan/odaklanan yere çıkar ve başka yere tıklanana kadar durur */
    function goster(t) {
      if (!t || !t.closest || t.closest('.kutu-arac')) return;
      const { yeniIc, yeniDis } = hedefBul(t);
      ic = yeniIc;
      dis = yeniDis;
      isaretle(ic ? ic.isaret : []);
      if (ic) {
        const d = {
          kart: '<button type="button" data-is="kart-sil" class="sil" title="Kartı sil; depo listesindeki adet de düşer">✕ Kartı sil</button>',
          satir: '<button type="button" data-is="satir-ust" title="Üstüne boş satır ekle">↑ Ekle</button><button type="button" data-is="satir-alt" title="Altına boş satır ekle">↓ Ekle</button><button type="button" data-is="satir-sil" class="sil" title="Satırı sil">✕ Sil</button>',
          io: '<button type="button" data-is="io-ekle" title="Bu yere yeni madde ekle; sonrakiler bir aşağı kayar">+ Araya ekle</button><button type="button" data-is="io-sil" class="sil" title="Maddeyi sil; sonrakiler bir yukarı kayar, sona YEDEK kalır">✕ Maddeyi sil</button><button type="button" data-is="satir-sil" class="sil" title="Bütün satırı (giriş ve çıkış) sil">Satırı kaldır</button>'
        }[ic.tur];
        yerlestir(aracIc, ic.cerceve || ic.el, d);
      } else aracIc.classList.remove('acik');
      if (dis) {
        yerlestir(aracDis, dis.el, '<button type="button" data-is="kart-ekle" title="Bu satıra malzeme kartı ekle">+ Malzeme</button><button type="button" data-is="yuk-ekle" title="Altına yeni yük satırı">↓ Yük satırı</button><button type="button" data-is="yuk-sil" class="sil" title="Satırı kartlarıyla sil; depo adetleri düşer">✕ Satırı sil</button>', true);
      } else aracDis.classList.remove('acik');
    }

    async function eylem(is, dugme) {
      const i = ic;
      const d = dis;
      if (is === 'satir-son' || is === 'depo-malzeme') {
        const alt = dugme.closest(`[${EK}]`);
        const onceki = alt.previousElementSibling;
        const tablo = onceki && (onceki.tagName === 'TABLE' ? onceki : onceki.querySelector('table'));
        if (!tablo) return;
        if (is === 'satir-son') sonaSatir(tablo);
        else {
          const m = await malzemeSor('Depo listesine malzeme ekle', false);
          if (!m) return;
          let mesaj = '';
          islem(() => { mesaj = depoEkle(m.kod, m.ad, m.adet); });
          bildir(mesaj);
        }
        return;
      }
      if (is === 'satir-ust' && i) satirEkle(i.el, false);
      else if (is === 'satir-alt' && i) satirEkle(i.el, true);
      else if (is === 'satir-sil' && i) satirSil(i.el);
      else if (is === 'io-ekle' && i) ioEkle(i.el, i.yan);
      else if (is === 'io-sil' && i) ioSil(i.el, i.yan);
      else if (is === 'kart-sil' && i) kartSil(i.el);
      else if (is === 'kart-ekle' && d) await kartEkle(d.el, i && i.tur === 'kart' ? i.el : null);
      else if (is === 'yuk-ekle' && d) yukSatiriEkle(d.el);
      else if (is === 'yuk-sil' && d) yukSatiriSil(d.el);
    }

    /* ─── Olaylar ─────────────────────────────────────────── */

    function baglan() {
      doc.defaultView.addEventListener('resize', () => gizle());
      doc.addEventListener('mousedown', (e) => {
        if (e.target.closest('[data-is]')) e.preventDefault();
      });
      doc.addEventListener('click', (e) => {
        if (!e.target.closest(`.kutu-arac, [${EK}]`)) goster(e.target);
        const b = e.target.closest('[data-is]');
        if (b) {
          e.preventDefault();
          eylem(b.dataset.is, b).catch((err) => bildir(`İşlem yapılamadı: ${err.message}`, true));
          return;
        }
        const a = e.target.closest('a[href]');
        if (a) {
          e.preventDefault();
          const h = a.getAttribute('href');
          if (h.startsWith('#')) {
            const t = doc.getElementById(decodeURIComponent(h.slice(1)));
            if (t) t.scrollIntoView();
          }
          return;
        }
        if (e.target.closest('button, input[type="checkbox"]')) e.preventDefault();
      });

      doc.addEventListener('focusin', (e) => {
        odakAnlik = false;
        if (e.target.closest && e.target.closest(`[${CE}]`)) goster(e.target);
      });
      doc.addEventListener('beforeinput', (e) => {
        if (!e.target.closest || !e.target.closest(`[${CE}]`)) return;
        if (!odakAnlik) {
          anlik();
          odakAnlik = true;
        }
      });
      doc.addEventListener('input', (e) => {
        const tr = e.target.closest && e.target.closest('tr');
        const d = tr && depoTablosu(doc);
        if (d && tr.parentElement === d.govde) depoNitelik(tr, d);
        kirlet();
      });
      if (!plaintext) {
        doc.addEventListener('paste', (e) => {
          if (!e.target.closest || !e.target.closest(`[${CE}]`)) return;
          e.preventDefault();
          doc.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s*\n\s*/g, ' '));
        });
      }
      /* Depo listesinde kod yazılınca ad ve fotoğraf */
      doc.addEventListener('focusout', (e) => {
        const td = e.target.closest && e.target.closest('td');
        const tr = td && td.parentElement;
        const d = tr && depoTablosu(doc);
        if (!d || tr.parentElement !== d.govde || td.cellIndex !== d.s.kod) return;
        const kod = kodHucresi(td);
        if (!kod) return;
        katalogHazirla().then((k) => {
          const v = k.get(kod);
          const adTd = d.s.ad >= 0 ? tr.cells[d.s.ad] : null;
          if (v && v.ad && adTd && !metin(adTd)) {
            adTd.textContent = v.ad;
            depoNitelik(tr, d);
          }
          if (d.s.foto >= 0) fotoKoy(tr.cells[d.s.foto], kod);
        });
      });
      doc.addEventListener('keydown', (e) => {
        const ce = e.target.closest && e.target.closest(`[${CE}]`);
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
          e.preventDefault();
          if (o.kaydet) o.kaydet();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !ce) {
          e.preventDefault();
          geriAl();
          return;
        }
        if (e.key === 'Escape' && ce) {
          ce.blur();
          return;
        }
        if (e.key !== 'Enter' || !ce) return;
        e.preventDefault();
        const td = ce.closest('td, th');
        const tr = td && td.parentElement;
        const alt = tr && tr.nextElementSibling;
        const hedef = alt && alt.cells[td.cellIndex];
        if (hedef && hedef.hasAttribute(CE)) odakla(hedef);
        else ce.blur();
      });
    }

    f.addEventListener('load', () => {
      doc = f.contentDocument;
      kok = doc.querySelector('.sheet') || doc.body;
      stilEkle();
      aracIc = aracYap();
      aracDis = aracYap();
      yazilabilirYap(kok);
      tabloAltlari();
      kartFotolari();
      baglan();
      haber();
    }, { once: true });

    /* ─── Kaydetme ────────────────────────────────────────── */

    function html() {
      const k = doc.documentElement.cloneNode(true);
      for (const el of k.querySelectorAll(`[${EK}]`)) el.remove();
      if (k.getAttribute && k.hasAttribute(EK)) k.removeAttribute(EK);
      for (const el of k.querySelectorAll(`[${CE}]`)) {
        el.removeAttribute('contenteditable');
        el.removeAttribute('spellcheck');
      }
      for (const el of k.querySelectorAll(`[${GECICI}]`)) el.removeAttribute('src');
      for (const s of k.querySelectorAll(`script[${TUR}]`)) {
        const t = s.getAttribute(TUR);
        if (t === TUR_YOK) s.removeAttribute('type');
        else s.setAttribute('type', t);
      }
      for (const el of [k, ...k.querySelectorAll('*')]) {
        for (const a of [...el.attributes]) if (a.name.startsWith('data-kutu-')) el.removeAttribute(a.name);
      }
      /* Yeni şablonda "0 / 38 toplandı" sayacı depo satırı sayısını taşır */
      const say = k.querySelector('#doneN');
      const d = depoTablosu(k);
      if (say && say.parentElement && d) {
        const n = d.govde.rows.length;
        for (const nd of say.parentElement.childNodes) {
          if (nd.nodeType === 3 && /\/\s*\d+/.test(nd.textContent)) nd.textContent = nd.textContent.replace(/\/\s*\d+/, `/ ${n}`);
        }
      }
      return `${doctype ? '<!DOCTYPE html>\n' : ''}${k.outerHTML}\n`;
    }

    return {
      kirli: () => kirli,
      geriAlVar: () => geri.length > 0,
      geriAl,
      html,
      /** Pafta yerleşik PDF taşıyor mu: düzenleme PDF'e yansımaz */
      pdfVar: () => !!(doc && doc.querySelector('script[id^="pdf-"]')),
      kaydedildi: () => {
        kirli = false;
        haber();
      },
      odak: () => f.focus()
    };
  }

  window.KutuDuzen = { ac, _test: { kodBul, sonrakiAdres, betikKapat, kurallarCikar } };
})();
