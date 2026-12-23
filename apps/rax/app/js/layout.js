/* Sayfa motoru: P&PX antetli A4 sayfa, bölümlerin sayfalara akıtılması, içindekiler ve sayfa numaraları.
   Sığmayan tablo satır satır, fotoğraf ızgarası öğe öğe bölünür; data-keep işaretli başlıklar sonraki blokla aynı sayfada kalır.
   Ölçüm, yakınlaştırmasız (zoom 1) görünmeyen bir sahnede yapılır; sayfalar sonra görüntüleyiciye taşınır. */

(function (root) {
  'use strict';

  const SAFE_PX = 6;
  const { esc } = root.RaUtil;

  function makePageFactory(p, lang) {
    const L = root.RA_T[lang];
    const m = p.meta;
    const brand = root.RA_LIB.brands[m.brand] || root.RA_LIB.brands.DOLFIN;
    const left = brand.text
      ? `<span class="lh-name">${esc(brand.name)}</span><span class="lh-sub">${esc(brand.sub || '')}</span>`
      : `<img class="lh-logo" src="${esc(root.RaApp ? root.RaApp.logo(brand.logo) : brand.logo)}" alt="">`;
    return () => {
      const el = document.createElement('section');
      el.className = 'page';
      el.style.setProperty('--brand', brand.accent);
      el.innerHTML = `
        <header class="lh"><div class="lh-brand">${left}</div><div class="lh-right"><div class="lh-model">${esc(String(m.model || '').toLocaleUpperCase(lang === 'tr' ? 'tr' : lang))}</div><div class="lh-doc">${esc(L.hdrTitle)} · ${esc(m.docNo)} · Rev. ${esc(m.rev)}</div></div></header>
        <div class="body"></div>
        <footer class="lf"><div class="lf-co">${esc(brand.footer || m.manufacturer)}</div><div class="lf-mid">${esc(L.jobPrefix)} ${esc(m.job)}</div><div class="lf-pg"><span class="pgno"></span></div></footer>`;
      return { el, body: el.querySelector('.body') };
    };
  }

  /* ─── Sayfadan uzun blokların bölünmesi ──────────────────────────────────────────────────────────
     Sayfaya hiç sığmayan blok (bir sayfadan uzun tablo, tablo satırı, paragraf, liste, ızgara) sayfa sonunda bölünür:
     cut(el, sınır) bloğun sınırın altında kalan kısmını ayrı bir "devam" öğesine taşır ve onu döndürür; el sayfada
     kalan ilk parça olur. Tablo satır sınırında bölünür (devamında başlık satırı tekrar eder); yalnız bir sayfadan uzun
     satır hücre içinde metin satırı sınırında bölünür (devam satırında satır başlığı tekrar eder, öbür hücreler boş).
     Paragraf ve liste metin satırı sınırında, yan yana kutular (ızgara satırı, tablo satırı) birlikte bölünür.
     Görsel, çizim ve başlık bölünmez. Kısa bloklar eskisi gibi bütün olarak sonraki sayfaya geçer. */
  const ALL = 'all';
  const NONE = 'none';
  const MIN_PART_PX = 40; // bölünen satırın sayfada kalan ilk parçası en az ≈ 3 metin satırı olmalı
  const NO_CUT = 'img, svg, canvas, video, figure, picture, h1, h2, h3, h4, h5, h6, thead, .pill, .mk, [data-nosplit]';
  const ATOMIC = new Set(['inline-block', 'inline-flex', 'inline-grid', 'inline-table']);
  const px = (v) => parseFloat(v) || 0;

  /** Devam öğesi: aynı etiket ve sınıflar, kimlik yok (kimlik ilk parçada kalır) */
  const shallow = (el) => { const c = el.cloneNode(false); c.removeAttribute('id'); c.setAttribute('data-cont', ''); return c; };
  const dropIds = (n) => { if (n.nodeType === 1) { n.removeAttribute('id'); n.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id')); } };
  /** Satır başlığı hücresi (bölünen satırın devamında tekrar eder) */
  const isRowHead = (cell) => cell.tagName === 'TH' || cell.classList.contains('id') || (cell.cellIndex === 0 && !!cell.closest('table.kv'));
  const contentRects = (n) => {
    const r = document.createRange();
    r.selectNodeContents(n);
    return [...r.getClientRects()].filter((x) => x.height > 0);
  };

  /** Satır içi akışı (metin, satır içi öğeler) sınırın üstündeki son tam satırdan böler */
  function cutInline(el, lim) {
    // Birimler: metnin her harfi ve bölünmez satır içi öğeler (görsel, etiket, inline-block); belge sırasıyla
    const units = [];
    const walk = (n) => {
      for (const c of [...n.childNodes]) {
        if (c.nodeType === 3) {
          const r = document.createRange();
          for (let i = 0; i < c.length; i += 1) {
            if (/\s/.test(c.data[i])) continue;
            r.setStart(c, i);
            r.setEnd(c, i + 1);
            const b = r.getBoundingClientRect();
            if (b.height > 0) units.push({ node: c, off: i, top: b.top, bottom: b.bottom });
          }
        } else if (c.nodeType === 1) {
          const cs = getComputedStyle(c);
          if (cs.display === 'none') continue;
          if (c.tagName === 'BR') continue;
          if (ATOMIC.has(cs.display) || c.matches(NO_CUT)) {
            const b = c.getBoundingClientRect();
            if (b.height > 0) units.push({ el: c, top: b.top, bottom: b.bottom });
          } else walk(c);
        }
      }
    };
    walk(el);
    const i = units.findIndex((u) => u.bottom > lim);
    if (i < 0) return ALL;
    // Taşan birimin satırının başı: aynı satırdaki (dikeyde örtüşen) önceki birimler de devama gider
    let s = i;
    while (s > 0 && units[s - 1].bottom > units[i].top + 1) s -= 1;
    if (s === 0) return NONE;
    const u = units[s];
    const range = document.createRange();
    if (u.node) range.setStart(u.node, u.off);
    else range.setStartBefore(u.el);
    range.setEnd(el, el.childNodes.length);
    const frag = range.extractContents();
    frag.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    const tail = shallow(el);
    tail.appendChild(frag);
    if (el.tagName === 'LI') tail.style.listStyleType = 'none';
    return tail;
  }

  /** Yan yana kutular (tablo satırının hücreleri, tek satırlık ızgara / flex): her biri aynı sınırda bölünür */
  function cutParallel(el, kids, lim, ctx) {
    if (kids.some((k) => k.rowSpan > 1)) return NONE;
    const res = kids.map((k) => cut(k, lim, ctx));
    if (res.every((r) => r === ALL)) return ALL;
    if (res.every((r) => r === NONE)) return NONE;
    const tail = shallow(el);
    kids.forEach((k, j) => {
      const r = res[j];
      if (r === ALL) {
        // Bu sayfada biten kutu: devamda boş yer tutucu (satır başlığı tekrar eder)
        const ph = el.tagName === 'TR' && isRowHead(k) ? k.cloneNode(true) : shallow(k);
        dropIds(ph);
        tail.appendChild(ph);
      } else if (r === NONE) {
        // Hiç sığmayan kutu bütün olarak devama geçer, ilk parçada boş yer tutucusu kalır
        k.replaceWith(shallow(k));
        tail.appendChild(k);
      } else tail.appendChild(r);
    });
    return tail;
  }

  /** Tablo: satır sınırında; devam tablosu sütun düzenini ve başlık satırını tekrarlar */
  function cutTable(table, lim, ctx) {
    const rows = [...table.tBodies].flatMap((b) => [...b.rows]);
    const i = rows.findIndex((r) => r.getBoundingClientRect().bottom > lim);
    if (i < 0) return ALL;
    const row = rows[i];
    const rb = row.getBoundingClientRect();
    const headH = table.tHead ? table.tHead.getBoundingClientRect().height : 0;
    let rowTail = null;
    // Yalnız bir sayfaya sığmayacak kadar uzun satır bölünür (kısa satır bütün olarak sonraki sayfaya geçer)
    if (rb.height > ctx.fullH - headH - 4 && lim - rb.top >= MIN_PART_PX) {
      const r = cut(row, lim, ctx);
      if (r === ALL) return ALL;
      if (r !== NONE) rowTail = r;
    }
    if (!rowTail && i === 0) return NONE;
    const t = shallow(table);
    const cg = table.querySelector(':scope > colgroup');
    if (cg) t.appendChild(cg.cloneNode(true));
    if (table.tHead) { const th = table.tHead.cloneNode(true); th.classList.add('cont'); dropIds(th); t.appendChild(th); }
    const body = shallow(row.parentElement);
    t.appendChild(body);
    if (rowTail) body.appendChild(rowTail);
    rows.slice(rowTail ? i + 1 : i).forEach((r) => body.appendChild(r));
    return t;
  }

  /** Alt alta bloklar: sınırı aşan ilk çocuk bölünür, sonrakiler devama geçer (başlık sonraki blokla kalır) */
  function cutBlock(el, lim, ctx, grid) {
    const kids = [...el.childNodes].filter((n) => (n.nodeType === 1 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).position !== 'absolute') || (n.nodeType === 3 && n.data.trim()));
    const box = (n) => (n.nodeType === 1 ? n.getBoundingClientRect() : (contentRects(n).pop() || { top: 0, bottom: 0 }));
    let i = kids.findIndex((n) => box(n).bottom > lim);
    if (i < 0) return ALL;
    let part = null;
    if (grid) {
      // Çok satırlı ızgara: taşan satırın tamamı devama geçer
      const top = box(kids[i]).top;
      while (i > 0 && Math.abs(box(kids[i - 1]).top - top) < 1) i -= 1;
    } else if (kids[i].nodeType === 1) {
      const r = cut(kids[i], lim, ctx);
      if (r === ALL) return ALL;
      if (r !== NONE) part = r;
    }
    if (!part) while (i > 0 && kids[i - 1].nodeType === 1 && kids[i - 1].matches('[data-keep], h2, h3, h4')) i -= 1;
    if (!part && i === 0) return NONE;
    const tail = shallow(el);
    if (part) tail.appendChild(part);
    const from = kids[part ? i + 1 : i];
    if (from) {
      let n = from;
      while (n) { const nx = n.nextSibling; tail.appendChild(n); n = nx; }
    }
    if (el.tagName === 'OL') {
      const done = [...el.children].filter((x) => x.tagName === 'LI').length - (part && part.tagName === 'LI' ? 1 : 0);
      tail.setAttribute('start', String((parseInt(el.getAttribute('start'), 10) || 1) + done));
    }
    return tail;
  }

  /** el'i, ilk parçası sınırda (lim, ekran koordinatı) bitecek biçimde böler: devam öğesi | ALL (sığıyor) | NONE (hiçbir kısmı sığmıyor) */
  function cut(el, lim, ctx) {
    const b = el.getBoundingClientRect();
    if (b.bottom <= lim) return ALL;
    if (b.top >= lim || el.matches(NO_CUT)) return NONE;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return ALL;
    const inner = lim - px(cs.paddingBottom) - px(cs.borderBottomWidth);
    if (el.tagName === 'TABLE') return cutTable(el, inner, ctx);
    if (el.tagName === 'TR') return cutParallel(el, [...el.cells], inner, ctx);
    if (el.tagName !== 'TD' && el.tagName !== 'TH' && cs.display.startsWith('table')) return NONE;
    const kids = [...el.children].filter((k) => getComputedStyle(k).display !== 'none');
    if (/grid|flex/.test(cs.display) && kids.length) {
      const top = kids[0].getBoundingClientRect().top;
      const oneRow = !/column/.test(cs.flexDirection) || cs.display.includes('grid');
      if (oneRow && kids.every((k) => Math.abs(k.getBoundingClientRect().top - top) < 1)) return cutParallel(el, kids, inner, ctx);
      return cutBlock(el, inner, ctx, true);
    }
    const blockKid = kids.some((k) => { const d = getComputedStyle(k).display; return !(d.startsWith('inline') || d === 'contents') && k.tagName !== 'BR'; });
    return blockKid ? cutBlock(el, inner, ctx, false) : cutInline(el, inner);
  }

  function paginate(stage, sections, makePage) {
    const pages = [];
    let page = null;
    const newPage = () => { page = makePage(); stage.appendChild(page.el); pages.push(page); };
    const bottom = () => {
      const l = page.body.lastElementChild;
      return l ? l.getBoundingClientRect().bottom - page.body.getBoundingClientRect().top : 0;
    };
    const fits = () => bottom() <= page.body.clientHeight - SAFE_PX;
    const limit = () => page.body.getBoundingClientRect().top + page.body.clientHeight - SAFE_PX;
    const ctx = () => ({ fullH: page.body.clientHeight - SAFE_PX });
    const moveToNewPage = (els) => {
      const keep = [];
      let l = page.body.lastElementChild;
      while (l && l.hasAttribute('data-keep')) { keep.unshift(l); l.remove(); l = page.body.lastElementChild; }
      if (page.body.children.length) newPage();
      keep.concat(els).forEach((e) => page.body.appendChild(e));
    };
    /** Sayfanın son öğesini sayfa sonunda böler; ölçüm sapması kalırsa öğeyi eski hâline getirip sınırı yukarı çekerek
        yeniden dener. Dönüş: { el, tail } — el: sayfadaki öğe (geri alındıysa kopyası), tail: devam öğesi (sayfaya
        eklenmemiş) ya da null: sığıyor (ok) veya bölünemedi (ok değil, el olduğu gibi kalır) */
    const cutAtPageEnd = (el) => {
      let lim = limit();
      for (let k = 0; k < 6; k += 1) {
        const backup = el.cloneNode(true);
        const tail = cut(el, lim, ctx());
        if (tail === ALL) return { el, tail: null, ok: true };
        if (tail === NONE) return { el, tail: null, ok: false };
        if (fits()) return { el, tail, ok: true };
        const over = bottom() - (page.body.clientHeight - SAFE_PX);
        el.replaceWith(backup);
        el = backup;
        lim -= Math.max(2, over + 1);
      }
      return { el, tail: null, ok: false };
    };
    /** Sığmayan bloğu sayfa sayfa böler; devam parçası yeni sayfaya geçer. Dönüş: sayfadaki son parça. */
    const flowAcross = (el) => {
      while (!fits()) {
        const room = limit() - el.getBoundingClientRect().top;
        const r = room >= MIN_PART_PX ? cutAtPageEnd(el) : { el, tail: null, ok: false };
        el = r.el;
        if (r.tail) {
          newPage();
          page.body.appendChild(r.tail);
          el = r.tail;
          continue;
        }
        if (r.ok) break;
        // Bu sayfada hiçbir kısmı kalamıyor: önünde içerik varsa bütün olarak sonraki sayfaya; tek başınaysa bölünemez
        const alone = [...page.body.children].every((c) => c === el || c.hasAttribute('data-keep'));
        if (alone) break;
        el.remove();
        moveToNewPage([el]);
      }
      return el;
    };
    const splitRows = (container, items, cloneShell) => {
      let cur = container;
      let placed = 0;
      const headH = () => { const t = cur.closest('table'); return t && t.tHead ? t.tHead.getBoundingClientRect().height : 0; };
      /** Sayfanın sonundaki öğe (satır) sığmıyor: sayfa sonunda bölünür, devamı kabuğun kopyasıyla sonraki sayfalara */
      const splitItem = (piece) => {
        for (;;) {
          const r = cutAtPageEnd(piece);
          if (!r.tail) return;
          const next = cloneShell();
          newPage();
          page.body.appendChild(next.shell);
          cur = next.body;
          cur.appendChild(r.tail);
          piece = r.tail;
          if (fits()) return;
        }
      };
      for (const it of items) {
        cur.appendChild(it);
        if (fits()) { placed += 1; continue; }
        // Bir sayfadan uzun öğe: bütün olarak taşımak işe yaramaz, bu sayfada bölünür
        const ib = it.getBoundingClientRect();
        if (ib.height > page.body.clientHeight - SAFE_PX - headH() - 4 && limit() - ib.top >= MIN_PART_PX) {
          splitItem(it);
          placed = 1;
          continue;
        }
        it.remove();
        // Grup başlığı satırı (tr.grp) sayfa sonunda tek başına kalmaz, ilk satırıyla sonraki sayfaya geçer
        const bas = [];
        while (cur.lastElementChild && cur.lastElementChild.matches('tr.grp')) { bas.unshift(cur.lastElementChild); cur.lastElementChild.remove(); }
        if (placed <= bas.length) {
          const shell = cur.closest('table') || cur;
          shell.remove();
          moveToNewPage([shell]);
        } else {
          const next = cloneShell();
          newPage();
          page.body.appendChild(next.shell);
          cur = next.body;
        }
        bas.concat(it).forEach((x) => cur.appendChild(x));
        placed = 1;
        if (!fits()) splitItem(it);
      }
    };
    for (const sec of sections) {
      if (sec.cover) {
        const box = document.createElement('div');
        box.innerHTML = sec.html;
        const c = box.firstElementChild;
        stage.appendChild(c);
        pages.push({ el: c, cover: true });
        page = null;
        continue;
      }
      if (!page || (sec.newPage && page.body.children.length)) newPage();
      const tpl = document.createElement('template');
      tpl.innerHTML = sec.html;
      for (const el of [...tpl.content.children]) {
        page.body.appendChild(el);
        if (fits()) continue;
        if (el.matches('table.split') && el.tBodies[0]) {
          const rows = [...el.tBodies[0].rows];
          rows.forEach((r) => r.remove());
          splitRows(el.tBodies[0], rows, () => {
            const t = el.cloneNode(false);
            t.removeAttribute('id');
            const cg = el.querySelector('colgroup');
            if (cg) t.appendChild(cg.cloneNode(true));
            if (el.tHead) { const th = el.tHead.cloneNode(true); th.classList.add('cont'); t.appendChild(th); }
            const b = document.createElement('tbody');
            t.appendChild(b);
            return { shell: t, body: b };
          });
        } else if (el.matches('.split-grid')) {
          const items = [...el.children];
          items.forEach((x) => x.remove());
          splitRows(el, items, () => { const g = el.cloneNode(false); g.removeAttribute('id'); return { shell: g, body: g }; });
        } else {
          // Sayfaya sığan blok bütün olarak sonraki sayfaya geçer; bir sayfadan uzun olan (ya da yeni sayfada da
          // sığmayan) blok sayfa sonunda bölünür
          const tall = el.getBoundingClientRect().height > page.body.clientHeight - SAFE_PX;
          if (!tall && page.body.children.length > 1) {
            el.remove();
            moveToNewPage([el]);
          }
          if (!fits()) flowAcross(el);
        }
      }
    }
    return pages;
  }

  /**
   * Bir dilde raporu sayfalara böler. stage: görünmeyen ölçüm alanı (zoom 1).
   * Dönüş: { pages: [element], stats, toc: [{id, num, title, sub, page}] }
   */
  function renderLang(p, ev, lang, ctx, stage) {
    const rep = root.RaReport.buildReport(p, ev, lang, ctx);
    // İçindekiler sayfalamadan önce yazılır (yer kaplasın; sığmazsa satır satır sonraki sayfaya geçer), sayfa numaraları sonra
    const tocLi = (t, i) => `<li class="${t.sub ? 'sub' : ''}" data-toc="${i}"><a href="#${t.id}"><span class="n">${t.num}</span><span class="ti">${t.title}</span><span class="p"></span></a></li>`;
    rep.sections.forEach((s) => { if (s.html && s.html.includes('<ol class="toc" id="toc"></ol>')) s.html = s.html.replace('<ol class="toc" id="toc"></ol>', `<ol class="toc split-grid${rep.toc.length > 17 ? ' sik' : ''}" id="toc">${rep.toc.map(tocLi).join('')}</ol>`); });
    stage.replaceChildren();
    const pages = paginate(stage, rep.sections, makePageFactory(p, lang));
    const total = pages.length;
    pages.forEach((pg, i) => {
      const c = pg.el.querySelector('.pgno');
      if (c) c.textContent = `${root.RA_T[lang].pageWord} ${i + 1} / ${total}`;
      pg.el.classList.add('print-sheet');
      pg.el.dataset.page = String(i + 1);
    });
    pages.forEach((pg) => pg.el.querySelectorAll('.cv-pages').forEach((n) => { n.textContent = String(total); }));
    const pageOf = (id) => {
      const n = stage.querySelector(`#${id}`);
      return n ? pages.findIndex((pg) => pg.el.contains(n)) + 1 : '';
    };
    const toc = rep.toc.map((t) => Object.assign({}, t, { page: pageOf(t.id) }));
    stage.querySelectorAll('ol.toc li[data-toc]').forEach((li) => { const t = toc[+li.dataset.toc]; if (t) li.querySelector('.p').textContent = String(t.page); });
    const els = pages.map((pg) => pg.el);
    stage.replaceChildren();
    return { pages: els, stats: rep.stats, toc };
  }

  /** Birden çok dil tek belgede: kimlikler ve iç bağlantılar dil önekiyle ayrılır */
  function prefixIds(rootEl, pre) {
    rootEl.querySelectorAll('[id]').forEach((n) => { n.id = pre + n.id; });
    rootEl.querySelectorAll("a[href^='#']").forEach((a) => a.setAttribute('href', `#${pre}${a.getAttribute('href').slice(1)}`));
  }

  root.RaLayout = { renderLang, prefixIds, paginate, makePageFactory };
})(typeof self !== 'undefined' ? self : this);
