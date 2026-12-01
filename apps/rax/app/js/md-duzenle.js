/* md düzenleyici (Ctrl+E): açık raporun md dosyaları uygulamanın içinde düzenlenir; rapor solda görünür kalır.
   Risk analizinde belgenin md dosyaları (makine raporunda şablon dosyaları ayrı grupta), LVD raporunda lvd.md.
   Açılışta gidilen yer: rapordaki seçili metin, son tıklanan yer ya da ekrandaki bölümün md satırı.
   Ctrl+S kaydeder (deponun kendi yoluyla: GitHub'da commit, klasörde dosya) ve rapor hemen yenilenir. Dosya düzenlenirken
   başka yerden değiştiyse kaydetmeden önce sorulur. Satır sonları (CRLF / LF) korunur.
   Adresle açılış: ?ac=<belge>&duzenle=<md yolu>&satir=<n> (ya da ?lvd=<rapor>&duzenle=…); DOCX makine sayfasının
   karşılaştırma ekranı bu adresle açar. */
(function (root) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const store = root.RaStore;
  const TIK_SURESI = 120000; // son tıklanan yer bu kadar süre geçerli

  const E = { gorunum: null, dosyalar: [], yol: null, asil: '', normal: '', eol: '\n', kaydediliyor: false, sonTik: null, kok: null };

  /* ─── Görünüm ve dosyalar ──────────────────────────────── */

  /** Açık rapor: 'lvd' (LVD görüntüleyici) | 'ra' (risk analizi) | null */
  function gorunum() {
    const L = root.RaLvdApp;
    const lvd = $('lvd');
    if (L && lvd && !lvd.classList.contains('hidden') && L.state.view === 'view' && L.state.path && L.state.m) return 'lvd';
    const A = root.RaApp;
    if (A && A.state.doc && A.state.entry && !A.state.entry.empty && !$('app').classList.contains('hidden')) return 'ra';
    return null;
  }

  /** Görünümün md dosyaları: [{ yol, ad, grup, metin (son okunan), uyari }] */
  function dosyalar(g) {
    if (g === 'lvd') {
      const S = root.RaLvdApp.state;
      return [{ yol: `${S.path}/lvd.md`, ad: 'lvd.md', grup: 'LVD raporu', metin: null, uyari: S.m && S.m.meta && S.m.meta.status === 'final' ? 'yayin' : '' }];
    }
    const S = root.RaApp.state;
    const e = S.entry;
    const kaynaklar = S.doc.sources;
    const yayin = S.doc.p && S.doc.p.meta && S.doc.p.meta.status === 'final';
    const out = [];
    kaynaklar.forEach((s, i) => {
      const sablonu = e.kind === 'birim' && i === 0 && kaynaklar.length > 1;
      let grup = 'Proje';
      let uyari = yayin ? 'yayin' : '';
      if (e.kind === 'model') { grup = 'Model şablonu'; uyari = 'sablon'; }
      else if (sablonu) { grup = e.frozen ? 'Dondurulmuş şablon (bu rapor)' : 'Model şablonu'; uyari = e.frozen ? (yayin ? 'yayin' : '') : 'sablon'; }
      else if (e.kind === 'birim') grup = 'Bu makine raporu';
      for (const f of s.files) out.push({ yol: `${s.dir}/${f.name}`, ad: f.name, grup, metin: f.text, uyari });
    });
    return out;
  }

  const UYARILAR = {
    sablon: 'Model şablonu: buradaki değişiklik modelin bütün taslak makine raporlarına yansır (yayınlanmışlar değişmez). Şablon değişince ön bilgideki "sablon rev" bir artırılır.',
    yayin: 'Rapor yayınlanmış: içerik değişiyorsa üst çubuktan yeni rev açın (revizyon tablosuna satır eklenir).'
  };

  /* ─── Açılışta gidilecek yer ───────────────────────────── */

  /** Karşılaştırma için sade metin: biçim işaretleri, etiketler ve fazla boşluk atılır */
  const sade = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\\\|/g, '|').replace(/\*\*|__|[*`]/g, '')
    .replace(/[ \s]+/g, ' ').trim().toLocaleLowerCase('tr');

  /** Metin parçasının md'deki satırı: önce bütünü, sonra (tablo hücreleri arası seçimde) en uzun parçası aranır */
  function metinAra(liste, parca) {
    const adaylar = [];
    const tum = sade(parca);
    if (tum.length >= 3) adaylar.push(tum.slice(0, 80));
    String(parca).split(/[\n\t]+/).map(sade).filter((x) => x.length >= 4).sort((a, b) => b.length - a.length).forEach((x) => adaylar.push(x.slice(0, 80)));
    for (const n of adaylar) {
      for (const d of liste) {
        if (d.metin == null) continue;
        const satirlar = d.metin.split('\n');
        for (let i = 0; i < satirlar.length; i += 1) {
          if (!sade(satirlar[i]).includes(n)) continue;
          return { yol: d.yol, satir: i + 1 };
        }
      }
    }
    return null;
  }

  /** Bölüm başlığının (içindekiler) md'deki satırı */
  function baslikAra(liste, baslik) {
    const b = sade(baslik).replace(/^[\d.]+\s*/, '');
    if (b.length < 3) return null;
    for (const d of liste) {
      if (d.metin == null) continue;
      const satirlar = d.metin.split('\n');
      for (let i = 0; i < satirlar.length; i += 1) if (/^\s*#{1,4}\s/.test(satirlar[i]) && sade(satirlar[i]).includes(b)) return { yol: d.yol, satir: i + 1 };
    }
    return null;
  }

  // g: görünüm ('ra' | 'lvd'); verilmezse düzenleyicinin açık olduğu görünüm
  const raporAlani = (g = E.gorunum) => (g === 'lvd' ? $('lvdDoc') : $('doc'));
  const kaydirmaAlani = (g = E.gorunum) => (g === 'lvd' ? $('lvdWrap') : $('canvasWrap'));

  /** Rapor alanının genişliği değişince (düzenleyici açılıp kapanınca rapor yeniden sığar) ekrandaki yer korunur */
  function yeriKoru(fn) {
    const wrap = kaydirmaAlani();
    const d = raporAlani();
    let pg = null;
    let oran = 0;
    if (wrap && d) {
      const ust = wrap.getBoundingClientRect().top;
      for (const x of d.querySelectorAll('.page')) {
        const r = x.getBoundingClientRect();
        if (r.bottom > ust) { pg = x; oran = (ust - r.top) / (r.height || 1); break; }
      }
    }
    fn();
    if (pg && pg.isConnected) {
      const r = pg.getBoundingClientRect();
      wrap.scrollTop += r.top + oran * r.height - wrap.getBoundingClientRect().top;
    }
  }

  /* ─── Rapordaki öğenin kaynağı ──────────────────────────
     report.js ve lvd-report.js her öğeye md dosyasını ve satırını yazar (data-src, data-line; çevirinin satırı data-line-en /
     data-line-de). Raporda tıklanan öğe md'de tam o satırı açar; md'de imlecin satırı raporda o öğeyi gösterir. Uygulamanın
     kendi yazdığı metinde (bölüm açıklamaları) kaynak yoktur: aynı sayfada önündeki son kaynaklı öğe alınır. */

  const raporDili = (g = E.gorunum) => {
    const S = g === 'lvd' ? root.RaLvdApp && root.RaLvdApp.state : root.RaApp && root.RaApp.state;
    return (S && S.lang) || 'tr';
  };
  /** Öğenin satırı: rapor dilinin çeviri satırı varsa o (EN raporda "en:" satırı), yoksa TR satırı */
  const ogeSatiri = (o, dil) => Number((dil && dil !== 'tr' && o.getAttribute(`data-line-${dil}`)) || o.dataset.line);

  /** Öğenin kaynağı: { yol, satir, oge } — kendisi ya da en yakın kaynaklı atası; yoksa sayfada önündeki son kaynaklı öğe */
  function kaynakOf(el, g = E.gorunum) {
    const d = raporAlani(g);
    if (!el || !d || !d.contains(el)) return null;
    let o = el.closest('[data-src][data-line]');
    let yaklasik = false;
    if (!o) {
      const sayfa = el.closest('.page') || d;
      for (const x of sayfa.querySelectorAll('[data-src][data-line]')) {
        if (x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) o = x;
        else break;
      }
      yaklasik = true;
    }
    if (!o) return null;
    return { yol: o.dataset.src, satir: ogeSatiri(o, raporDili(g)), oge: o, yaklasik };
  }

  /** Öğe ekranda mı (raporun görünen kısmında) */
  function gorunur(el, g = E.gorunum) {
    const w = kaydirmaAlani(g);
    if (!el || !el.isConnected || !w) return false;
    const r = el.getBoundingClientRect();
    const a = w.getBoundingClientRect();
    return r.height > 0 && r.bottom > a.top && r.top < a.bottom;
  }

  const kacis = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** Metin düğümündeki konumun kelimesi (sayı ve kodlar bütün: "8,25", "LR2K0314") ve öğenin metninde kaçıncı geçişi */
  function kelimeAt(node, ofs, oge) {
    const s = node.textContent || '';
    const harf = (c) => /[\p{L}\p{N}]/u.test(c || '');
    const ic = (i) => harf(s[i]) || (/[.,/-]/.test(s[i] || '') && harf(s[i - 1]) && harf(s[i + 1]));
    let a = Math.min(ofs, s.length);
    let b = a;
    if (!ic(a) && ic(a - 1)) a -= 1;
    while (a > 0 && ic(a - 1)) a -= 1;
    b = Math.max(a, b);
    while (b < s.length && ic(b)) b += 1;
    const kelime = s.slice(a, b);
    if (!kelime) return null;
    let sira = 0;
    if (oge && oge.contains(node)) {
      try {
        const r = document.createRange();
        r.setStart(oge, 0);
        r.setEnd(node, a);
        sira = (r.toString().match(new RegExp(kacis(kelime), 'g')) || []).length;
      } catch (e) { sira = 0; }
    }
    return { kelime, sira };
  }
  /** Ekrandaki noktanın kelimesi */
  function noktadakiKelime(x, y, oge) {
    let node = null;
    let ofs = 0;
    if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      if (r) { node = r.startContainer; ofs = r.startOffset; }
    } else if (document.caretPositionFromPoint) {
      const c = document.caretPositionFromPoint(x, y);
      if (c) { node = c.offsetNode; ofs = c.offset; }
    }
    return node && node.nodeType === 3 ? kelimeAt(node, ofs, oge) : null;
  }

  /** Rapordaki seçim: { el, kelime, sira } (seçili kısa metin md satırında seçilir) */
  function rapordakiSecim() {
    const s = window.getSelection && window.getSelection();
    const d = raporAlani();
    if (!s || s.isCollapsed || !d || !d.contains(s.anchorNode)) return null;
    const el = s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
    const k = kaynakOf(el);
    const metin = s.toString().trim();
    let sira = 0;
    if (k && k.oge && metin && metin.length <= 80 && !/\n/.test(metin)) {
      try {
        const r = s.getRangeAt(0).cloneRange();
        r.setStart(k.oge, 0);
        r.setEnd(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset);
        sira = (r.toString().match(new RegExp(kacis(metin), 'g')) || []).length;
      } catch (e) { sira = 0; }
    }
    return { el, metin, kelime: metin && metin.length <= 80 && !/\n/.test(metin) ? metin : '', sira };
  }

  /** Rapordaki seçili metin */
  function seciliMetin() {
    const s = rapordakiSecim();
    return s ? s.metin : '';
  }

  /** Ekranın ortasındaki sayfanın bölümü (içindekilerden) */
  function gorunenBolum() {
    const wrap = kaydirmaAlani();
    const d = raporAlani();
    if (!wrap || !d) return '';
    const r = wrap.getBoundingClientRect();
    const orta = r.top + r.height / 3;
    let sayfa = 1;
    for (const pg of d.querySelectorAll('.page[data-page]')) { if (pg.getBoundingClientRect().top <= orta) sayfa = +pg.dataset.page; else break; }
    const toc = $(E.gorunum === 'lvd' ? 'lvdToc' : 'leftToc');
    let baslik = '';
    for (const t of toc ? toc.querySelectorAll('.toc-item[data-page]') : []) {
      if (+t.dataset.page > sayfa) break;
      if (t.classList.contains('cover')) continue;
      const ad = t.querySelector('span:nth-child(2)');
      baslik = ad ? ad.textContent : '';
    }
    return baslik;
  }

  /** Ekranın ortasına en yakın metin (tablo hücresi, madde, paragraf): raporun metninin çoğu md'den gelir, md'de aranır.
      Uygulamanın kendi yazdığı metinler (bölüm başlıkları, açıklamalar) md'de yoktur, atlanır. */
  function ekrandakiYer(liste) {
    const wrap = kaydirmaAlani();
    const d = raporAlani();
    if (!wrap || !d) return null;
    const r = wrap.getBoundingClientRect();
    const orta = r.top + r.height / 2;
    const adaylar = [...d.querySelectorAll('td, li, p, figcaption, h3, h4')]
      .map((e) => ({ e, b: e.getBoundingClientRect() }))
      .filter((x) => x.b.height > 0 && x.b.bottom > r.top && x.b.top < r.bottom)
      .sort((a, b) => Math.abs((a.b.top + a.b.bottom) / 2 - orta) - Math.abs((b.b.top + b.b.bottom) / 2 - orta));
    for (const x of adaylar.slice(0, 60)) {
      const t = (x.e.innerText || x.e.textContent || '').trim();
      if (t.length < 12) continue;
      const y = metinAra(liste, t);
      if (y) return y;
    }
    return null;
  }

  /** Kaynağı bilinen dosya listede mi (rapor başka belgenin dosyasını gösteremez) */
  const listede = (liste, yol) => liste.some((d) => d.yol === yol);

  /**
   * Ctrl+E'nin açacağı yer: { yol, satir, kelime, sira }. Önce rapordaki seçim, sonra son tıklanan yer, sonra ekranın ortası
   * (öğelerin md satırından: kesin); kaynak yazılmamış eski rapor görünümünde metin araması.
   */
  function baglamdanBul(liste) {
    const sec = rapordakiSecim();
    if (sec) {
      const k = kaynakOf(sec.el);
      if (k && listede(liste, k.yol)) return { yol: k.yol, satir: k.satir, kelime: k.yaklasik ? '' : sec.kelime, sira: sec.sira };
      const y = metinAra(liste, sec.metin);
      if (y) return y;
    }
    // Son tıklanan yer hâlâ ekrandaysa (kaydırılıp başka yere gidildiyse ekrandaki yer açılır)
    const t = E.sonTik;
    if (t && Date.now() - t.zaman < TIK_SURESI && t.gorunum === E.gorunum && (!t.oge || !t.oge.isConnected || gorunur(t.oge))) {
      if (t.oge && t.oge.isConnected) {
        const k = kaynakOf(t.oge);
        if (k && listede(liste, k.yol)) return { yol: k.yol, satir: k.satir, kelime: k.yaklasik ? '' : t.kelime, sira: t.sira };
      }
      if (t.metin) { const y = metinAra(liste, t.metin); if (y) return y; }
    }
    // Ekranın ortasındaki öğe
    const wrap = kaydirmaAlani();
    if (wrap) {
      const r = wrap.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const k = kaynakOf(el);
      if (k && listede(liste, k.yol)) return { yol: k.yol, satir: k.satir };
    }
    const ekranda = ekrandakiYer(liste);
    if (ekranda) return ekranda;
    const b = gorunenBolum();
    return b ? baslikAra(liste, b) : null;
  }

  /** Rapora tıklanan yer: öğe, kelime ve kelimenin öğedeki sırası (Ctrl+E md'de tam orayı açar) */
  function tikla(e, g) {
    const k = kaynakOf(e.target, g);
    const oge = k ? (k.oge || null) : null;
    const kel = noktadakiKelime(e.clientX, e.clientY, oge && !k.yaklasik ? oge : null);
    const t = e.target.closest('td, th, li, p, h1, h2, h3, h4, figcaption, .cap, span, div');
    E.sonTik = { oge: oge || e.target, kelime: kel ? kel.kelime : '', sira: kel ? kel.sira : 0, metin: t ? (t.innerText || t.textContent || '').trim().slice(0, 300) : '', zaman: Date.now(), gorunum: g };
  }

  /* ─── md'den rapora: imlecin satırı raporda gösterilir ─── */

  let gosterilen = null;
  let sonGosterilenSatir = 0;
  /** md'deki satırın rapordaki öğesi: aynı dosyada satırı en yakın önceki (ya da çeviri satırı tam bu olan) öğe; aynı satırdan
      birden çok öğe varsa en içteki, o da birden çoksa ekrana en yakın olanı */
  function satirinOgesi(satir) {
    const d = raporAlani();
    if (!d || !E.yol) return null;
    let en = -1;
    let secilen = [];
    for (const x of d.querySelectorAll('[data-src][data-line]')) {
      if (x.dataset.src !== E.yol) continue;
      const l = Number(x.dataset.line);
      const ceviri = [x.dataset.lineEn, x.dataset.lineDe].map(Number);
      const deger = ceviri.includes(satir) ? satir : l <= satir ? l : -1;
      if (deger < 0) continue;
      if (deger > en) { en = deger; secilen = [x]; } else if (deger === en) secilen.push(x);
    }
    if (!secilen.length) return null;
    const ic = secilen.filter((x) => !secilen.some((y) => y !== x && x.contains(y)));
    if (ic.length === 1) return ic[0];
    const wrap = kaydirmaAlani();
    const orta = wrap ? wrap.getBoundingClientRect().top + wrap.clientHeight / 2 : 0;
    const uzak = (x) => { const r = x.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - orta); };
    return ic.sort((a, b) => uzak(a) - uzak(b))[0];
  }
  function rapordaGoster(satir, kaydir) {
    const x = satirinOgesi(satir);
    if (gosterilen && gosterilen !== x) gosterilen.classList.remove('mde-hedef');
    gosterilen = x;
    sonGosterilenSatir = satir;
    if (!x) return;
    x.classList.add('mde-hedef');
    const wrap = kaydirmaAlani();
    if (!kaydir || !wrap) return;
    const r = x.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    if (r.top < w.top + 24 || r.bottom > w.bottom - 24) wrap.scrollTop += r.top - w.top - Math.min(w.height / 3, Math.max(24, (w.height - r.height) / 2));
  }
  function gosterimiBirak() {
    if (gosterilen) gosterilen.classList.remove('mde-hedef');
    gosterilen = null;
    sonGosterilenSatir = 0;
  }

  /* ─── Ekran ────────────────────────────────────────────── */

  function kur() {
    if (E.kok) return;
    const k = document.createElement('aside');
    k.className = 'mde hidden';
    k.id = 'mdEditor';
    k.setAttribute('role', 'dialog');
    k.setAttribute('aria-label', 'md düzenleyici');
    k.innerHTML = `
      <header class="mde-bas">
        <strong class="mde-ad">Kaynak</strong>
        <select class="mde-dosya" aria-label="md dosyası"></select>
        <span class="mde-durum" role="status"></span>
        <button type="button" class="icon-btn mde-kapat" title="Kapat (Esc)" aria-label="Kapat">×</button>
      </header>
      <div class="mde-uyari hidden"></div>
      <div class="mde-govde">
        <div class="mde-no" aria-hidden="true"></div>
        <textarea class="mde-alan" spellcheck="false" wrap="off" aria-label="md kaynağı"></textarea>
      </div>
      <footer class="mde-alt">
        <span class="mde-konum"></span>
        <span class="tb-spacer"></span>
        <button type="button" class="btn btn-sm mde-geri" title="Kaydetmeden kapat (Esc)">Vazgeç</button>
        <button type="button" class="btn btn-sm btn-primary mde-kaydet" title="Kaydet (Ctrl+S): dosya kaydedilir, rapor yenilenir">Kaydet <kbd>Ctrl S</kbd></button>
      </footer>`;
    document.body.appendChild(k);
    E.kok = k;
    E.alan = k.querySelector('.mde-alan');
    E.no = k.querySelector('.mde-no');
    E.sec = k.querySelector('.mde-dosya');
    k.querySelector('.mde-kapat').addEventListener('click', () => kapat());
    k.querySelector('.mde-geri').addEventListener('click', () => kapat());
    k.querySelector('.mde-kaydet').addEventListener('click', () => kaydet());
    E.sec.addEventListener('change', async () => {
      const yeni = E.sec.value;
      if (degisti() && !confirm('Bu dosyada kaydedilmemiş değişiklik var. Bırakılsın mı?')) { E.sec.value = E.yol; return; }
      await dosyaAc(yeni, 1);
    });
    E.alan.addEventListener('scroll', () => { E.no.scrollTop = E.alan.scrollTop; });
    // md'de imlecin satırı raporda gösterilir: tıklayınca ve satır değişince rapor oraya kayar; yazarken yalnız vurgulanır
    E.alan.addEventListener('input', () => {
      numaralar();
      durumYaz(degisti() ? 'değişti' : '');
      konumYaz();
      if (imlecSatiri() !== sonGosterilenSatir) rapordaGoster(imlecSatiri(), false);
    });
    E.alan.addEventListener('click', () => { konumYaz(); rapordaGoster(imlecSatiri(), true); });
    E.alan.addEventListener('keyup', (e) => {
      konumYaz();
      if (/^(Arrow|Page|Home|End)/.test(e.key) && imlecSatiri() !== sonGosterilenSatir) rapordaGoster(imlecSatiri(), true);
    });
    E.alan.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        E.alan.setRangeText('  ', E.alan.selectionStart, E.alan.selectionEnd, 'end');
        numaralar();
      }
    });
    k.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); kapat(); return; }
      if (ctrl && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); kaydet(); return; }
      if (ctrl && !e.altKey && e.key.toLowerCase() === 'e') { e.preventDefault(); e.stopPropagation(); kapat(); return; }
      // Kısayollar düzenleyicide yazarken rapora gitmez (Ctrl + / Ctrl − / Ctrl P)
      if (ctrl) e.stopPropagation();
    });
  }

  /** Düzenleyici üst çubuk (ve kapak bilgileri çubuğu) ile alt çubuk arasına yerleşir */
  function yerlestir() {
    if (!E.kok || E.kok.classList.contains('hidden')) return;
    const kap = E.gorunum === 'lvd' ? $('lvdView') : $('app');
    if (!kap) return;
    const ust = [...kap.querySelectorAll(':scope > .topbar, :scope > .metabar')].filter((x) => x.offsetHeight)
      .reduce((m, x) => Math.max(m, x.getBoundingClientRect().bottom), 0);
    const alt = kap.querySelector(':scope > .bottombar');
    E.kok.style.top = `${Math.round(ust)}px`;
    E.kok.style.bottom = alt && alt.offsetHeight ? `${Math.max(0, Math.round(window.innerHeight - alt.getBoundingClientRect().top))}px` : '0px';
  }

  const degisti = () => E.alan && E.alan.value !== E.normal;

  function numaralar() {
    const n = E.alan.value.split('\n').length;
    if (E.no.dataset.n === String(n)) return;
    E.no.dataset.n = String(n);
    let s = '';
    for (let i = 1; i <= n; i += 1) s += `${i}\n`;
    E.no.textContent = s;
    E.no.scrollTop = E.alan.scrollTop;
  }

  const imlecSatiri = () => E.alan.value.slice(0, E.alan.selectionStart).split('\n').length;

  function konumYaz() {
    const v = E.alan.value;
    const i = E.alan.selectionStart;
    const once = v.slice(0, i);
    const satir = once.split('\n').length;
    const sutun = i - once.lastIndexOf('\n');
    E.kok.querySelector('.mde-konum').textContent = `${E.yol || ''} · satır ${satir}, sütun ${sutun}`;
  }

  function durumYaz(metin, hata) {
    const d = E.kok.querySelector('.mde-durum');
    d.textContent = metin || '';
    d.classList.toggle('hata', !!hata);
  }

  function dosyaListesi() {
    const gruplar = new Map();
    for (const d of E.dosyalar) {
      if (!gruplar.has(d.grup)) gruplar.set(d.grup, []);
      gruplar.get(d.grup).push(d);
    }
    E.sec.replaceChildren();
    for (const [grup, liste] of gruplar) {
      const og = document.createElement('optgroup');
      og.label = grup;
      for (const d of liste) {
        const o = document.createElement('option');
        o.value = d.yol;
        o.textContent = d.ad;
        og.appendChild(o);
      }
      E.sec.appendChild(og);
    }
  }

  /** Dosyayı açar (her açılışta depodan güncel hâli okunur) ve satıra gider; secim: { kelime, sira } satırda seçilir */
  async function dosyaAc(yol, satir, secim) {
    const d = E.dosyalar.find((x) => x.yol === yol) || E.dosyalar[0];
    let metin;
    try {
      metin = await store.text(d.yol);
    } catch (e) {
      durumYaz(`Okunamadı: ${e.message}`, true);
      return;
    }
    E.yol = d.yol;
    E.asil = metin;
    E.eol = metin.includes('\r\n') ? '\r\n' : '\n';
    E.alan.value = metin;
    E.normal = E.alan.value; // tarayıcı satır sonlarını \n yapar; değişiklik bununla karşılaştırılır
    E.sec.value = d.yol;
    const u = E.kok.querySelector('.mde-uyari');
    u.textContent = UYARILAR[d.uyari] || '';
    u.classList.toggle('hidden', !UYARILAR[d.uyari]);
    durumYaz('');
    numaralar();
    git(satir || 1, secim);
    rapordaGoster(satir || 1, true);
  }

  /** Satıra gider: tıklanan kelime (aynı sıradaki geçişi) seçilir, bulunamazsa bütün satır; görünür yere kaydırılır */
  function git(satir, secim) {
    const v = E.alan.value;
    let bas = 0;
    for (let n = 1; n < satir; n += 1) {
      const i = v.indexOf('\n', bas);
      if (i < 0) break;
      bas = i + 1;
    }
    let son = v.indexOf('\n', bas);
    if (son < 0) son = v.length;
    let a = bas;
    let b = son;
    const kelime = secim && secim.kelime;
    if (kelime) {
      const s = v.slice(bas, son);
      let yerler = [];
      for (const bayrak of ['g', 'gi']) {
        const rx = new RegExp(kacis(kelime), bayrak);
        let m;
        while ((m = rx.exec(s))) { yerler.push(m.index); if (!m[0].length) rx.lastIndex += 1; }
        if (yerler.length) break;
      }
      // Tıklanan geçiş: satırda o kadar yoksa ilki
      if (yerler.length) {
        const i = yerler[Math.min(secim.sira || 0, yerler.length - 1)];
        a = bas + i;
        b = a + kelime.length;
      }
      yerler = null;
    }
    E.alan.focus();
    E.alan.setSelectionRange(a, b);
    const yukseklik = parseFloat(getComputedStyle(E.alan).lineHeight) || 18;
    E.alan.scrollTop = Math.max(0, (satir - 6) * yukseklik);
    // Uzun satırda seçilen kelime yatayda da görünür olur
    const genislik = E.alan.clientWidth;
    const sutun = a - bas;
    const karakter = 7.2;
    E.alan.scrollLeft = sutun * karakter > genislik - 60 ? Math.max(0, sutun * karakter - genislik / 3) : 0;
    E.no.scrollTop = E.alan.scrollTop;
    konumYaz();
  }

  /**
   * Düzenleyiciyi açar. hedef: { yol, satir } (verilmezse seçili metin / son tıklanan yer / ekrandaki bölüm).
   * Döner: açıldı mı (açık rapor yoksa false)
   */
  async function ac(hedef) {
    const g = gorunum();
    if (!g) return false;
    kur();
    if (!E.kok.classList.contains('hidden') && degisti()) { E.alan.focus(); return true; }
    E.gorunum = g;
    E.dosyalar = dosyalar(g);
    if (!E.dosyalar.length) return false;
    // LVD'nin metni ve şablon dışındaki dosyalar okunmamışsa arama için okunur
    await Promise.all(E.dosyalar.map(async (d) => { if (d.metin == null) { try { d.metin = await store.text(d.yol); } catch (e) { d.metin = null; } } }));
    let yer = null;
    if (hedef && hedef.yol) {
      const tam = E.dosyalar.find((d) => d.yol === hedef.yol) || E.dosyalar.find((d) => d.yol.endsWith(`/${String(hedef.yol).split('/').pop()}`));
      if (tam) yer = { yol: tam.yol, satir: hedef.satir || 1, kelime: hedef.kelime, sira: hedef.sira };
    }
    if (!yer) yer = baglamdanBul(E.dosyalar);
    dosyaListesi();
    yeriKoru(() => {
      document.body.classList.add('mde-acik');
      E.kok.classList.remove('hidden');
      yerlestir();
      window.dispatchEvent(new Event('resize')); // rapor yeni genişliğe sığar
    });
    await dosyaAc(yer ? yer.yol : E.dosyalar[0].yol, yer ? yer.satir : 1, yer);
    return true;
  }

  function kapat(zorla) {
    if (!E.kok || E.kok.classList.contains('hidden')) return true;
    if (!zorla && degisti() && !confirm('Kaydedilmemiş değişiklik var. Kapatılsın mı?')) return false;
    gosterimiBirak();
    yeriKoru(() => {
      E.kok.classList.add('hidden');
      document.body.classList.remove('mde-acik');
      window.dispatchEvent(new Event('resize'));
    });
    return true;
  }

  /** Kaydeder: dosya o arada değiştiyse sorulur; kayıttan sonra rapor yenilenir */
  async function kaydet() {
    if (E.kaydediliyor || !E.yol) return;
    if (!degisti()) { durumYaz('Değişiklik yok'); return; }
    const metin = E.eol === '\r\n' ? E.alan.value.replace(/\r?\n/g, '\r\n') : E.alan.value;
    E.kaydediliyor = true;
    durumYaz('Kaydediliyor…');
    try {
      try { await store.refresh(true); } catch (e) { /* bağlantı sorunu: yazma hatası söyler */ }
      let simdi = null;
      try { simdi = await store.text(E.yol); } catch (e) { simdi = null; }
      if (simdi != null && simdi !== E.asil && !confirm('Bu dosya siz düzenlerken başka yerden değişti (Claude ya da başka bir bilgisayar). Kaydederseniz o değişiklik kaybolur. Yine de kaydedilsin mi?')) {
        durumYaz('Kaydedilmedi: dosya başka yerden değişmiş. Vazgeçip yeniden açın.', true);
        return;
      }
      await store.write(E.yol, metin);
      E.asil = metin;
      E.normal = E.alan.value;
      const d = E.dosyalar.find((x) => x.yol === E.yol);
      if (d) d.metin = metin;
      durumYaz(`Kaydedildi ${new Date().toLocaleTimeString('tr-TR')}`);
      if (E.gorunum === 'lvd') await root.RaLvdApp.reload();
      else await root.RaApp.reload();
      // Rapor yeniden çizildi: imlecin satırı yeniden gösterilir
      gosterilen = null;
      rapordaGoster(imlecSatiri(), false);
    } catch (e) {
      durumYaz(`Kaydedilemedi: ${e.message}`, true);
    } finally {
      E.kaydediliyor = false;
      if (!E.kok.classList.contains('hidden')) E.alan.focus();
    }
  }

  /* ─── Kısayol, dosya listesi, adresle açılış ───────────── */

  function bagla() {
    // Ctrl+E: açık raporun md'si (yakalama aşamasında: tarayıcının adres çubuğu kısayolu yerine)
    window.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.key || '').toLowerCase() !== 'e') return;
      if (E.kok && !E.kok.classList.contains('hidden')) {
        // Düzenleyici açık: içindeyse kendi kısayolu (kapatır); dışındaysa düzenleyiciye dönülür
        if (!E.kok.contains(e.target)) { e.preventDefault(); e.stopPropagation(); E.alan.focus(); }
        return;
      }
      if (document.querySelector('.modal-overlay')) return;
      const studio = $('studio');
      const lvdStudio = $('lvdStudio');
      if ((studio && !studio.classList.contains('hidden')) || (lvdStudio && !lvdStudio.classList.contains('hidden'))) return;
      if (!gorunum()) return;
      e.preventDefault();
      e.stopPropagation();
      ac();
    }, true);
    // Rapora tıklanan yer (Ctrl+E o satırı açar)
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if ($('doc') && $('doc').contains(e.target)) tikla(e, 'ra');
      else if ($('lvdDoc') && $('lvdDoc').contains(e.target)) tikla(e, 'lvd');
    }, true);
    // Dosyalar sekmesindeki md satırı ve üst çubuktaki düğme
    document.addEventListener('click', (e) => {
      const d = e.target.closest('[data-md-duzenle]');
      if (d) { e.preventDefault(); ac({ yol: d.dataset.mdDuzenle, satir: 1 }); return; }
      if (e.target.closest('#btnSource, #lvdSource')) { e.preventDefault(); ac(); }
    });
    window.addEventListener('beforeunload', (e) => { if (E.kok && !E.kok.classList.contains('hidden') && degisti()) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('resize', yerlestir);
    // Rapor kapanınca (ana ekrana dönüş, LVD kapatma) düzenleyici de kapanır; kaydedilmemiş değişiklik varsa açık kalır
    setInterval(() => { if (E.kok && !E.kok.classList.contains('hidden') && gorunum() !== E.gorunum && !degisti()) kapat(true); }, 1000);
  }

  /** LVD üst çubuğuna düğme (LVD ekranı lvd-app.js'te kurulur) */
  function lvdDugmesi() {
    const yenile = $('lvdReload');
    if (!yenile || $('lvdSource')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm';
    b.id = 'lvdSource';
    b.title = 'lvd.md kaynağını düzenle (Ctrl+E)';
    b.textContent = 'md';
    yenile.parentNode.insertBefore(b, yenile);
  }

  /** ?duzenle=<md yolu>&satir=<n>: rapor açılınca düzenleyici o satırda açılır */
  function adresleAc() {
    const p = new URLSearchParams(location.search);
    const yol = p.get('duzenle');
    if (!yol) return;
    const satir = Math.max(1, parseInt(p.get('satir'), 10) || 1);
    let deneme = 0;
    const t = setInterval(() => {
      deneme += 1;
      const g = gorunum();
      const L = root.RaLvdApp;
      const bekle = p.get('lvd') ? g !== 'lvd' || (L && L.state.busy) : g !== 'ra';
      if (bekle && deneme < 400) return;
      clearInterval(t);
      // Adres yalnız bir kez işler: sayfa yenilenince rapor açılır, düzenleyici yeniden açılmaz
      try {
        p.delete('duzenle');
        p.delete('satir');
        const q = p.toString();
        history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
      } catch (e) { /* adres değiştirilemedi */ }
      if (!bekle) ac({ yol, satir });
    }, 250);
  }

  function init() {
    bagla();
    lvdDugmesi();
    adresleAc();
  }

  root.RaMdDuzenle = { ac, kapat: () => kapat(), acik: () => !!(E.kok && !E.kok.classList.contains('hidden')), metinAra, baslikAra };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof self !== 'undefined' ? self : this);
