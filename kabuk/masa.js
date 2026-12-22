/* DOCX ana ekranı: iş masası ve arama (kurallar kabuk/masa-cekirdek.js, test araclar/masa-test.js).
   Masa: son değişen makineler × belge türleri. Hücre belgenin durumunu gösterir (onaylı, onaydan sonra değişti, gönderilmedi,
   onaylanmadı), tıklayınca belge doğrudan açılır; makinenin adı makine sayfasını açar. Makineler makine sayfasının okuduğu
   makinelerdir (kabuk/makine.js > DocxMakine), onay durumu kabuk/onay.js'ten, çelişki sayısı denetimin saklı özetinden gelir;
   özeti geçersiz makine arkada denetlenir. Son çizilen tablo saklanır: açılışta hemen görünür, okuma bitince yenilenir.
   Bir kaynak okunamazsa (internet yok) o uygulamanın belgeleri tabloda son bilinen durumuyla kalır, üstte nedeni yazar.
   Arama (Ctrl+K, üst çubuktaki büyüteç, ana ekrandaki kutu): makine, belge ve uygulama. Uygulamanın içindeyken de açılır;
   uygulamanın kendi Ctrl+K'sı varsa (BOMX: kütüphane araması) onunki çalışır.
   Bu tarayıcıda saklananlar (localStorage): docx_masa (tablo), docx_son_belgeler (son açılanlar). Belgeye, depoya yazılmaz. */
(function () {
  'use strict';

  const M = window.DocxMasaCekirdek;
  const C = window.DocxMakineCekirdek;
  const $ = (id) => document.getElementById(id);
  const MASA_ANAHTARI = 'docx_masa';
  const SON_ANAHTARI = 'docx_son_belgeler';
  const ESKIME_MS = 2 * 60 * 1000; // pencereye dönüldüğünde bu süreden sonra yeniden okunur
  const SON_GORUNEN = 6; // ana ekranda ve boş aramada (Ctrl+K)

  let kabuk = { uygulamalar: [] }; // kabuk.js verir: UYGULAMALAR
  let model = null; // çizilen tablo (masa-cekirdek > masa)
  let sonOkuma = 0;
  let is = null; // süren okuma
  let yeniden = false; // okuma sürerken Yenile istendi

  function el(etiket, sinif, metin) {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin !== undefined && metin !== null) e.textContent = metin;
    return e;
  }
  function oku(anahtar) {
    try { return JSON.parse(localStorage.getItem(anahtar)); } catch (e) { return null; }
  }
  function yaz(anahtar, veri) {
    try { localStorage.setItem(anahtar, JSON.stringify(veri)); } catch (e) { /* saklanamadı: yalnız bu oturumda */ }
  }
  const simge = (id) => window.DocxSimgeler.svg(id);
  const turAdi = (tur) => (C.TUR.get(tur) || {}).ad || tur;
  const uygulamaAdi = (id) => (kabuk.uygulamalar.find((u) => u.id === id) || {}).ad || id;
  const tamTarih = (ms) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const gorunur = () => !$('ana').hidden;

  /* ─── Durum işaretleri: renk tek başına anlam taşımaz, her durumun biçimi de ayrı ── */

  const ISARET = {
    onayli: '<path d="M3.2 8.6l3.1 3.1 6.5-7.2"/>',
    belirsiz: '<path d="M3.2 8.6l3.1 3.1 6.5-7.2"/>',
    degisti: '<path d="M8 3v6.2"/><circle cx="8" cy="12.4" r=".6" fill="currentColor"/>',
    gonderilmedi: '<path d="M8 13V3.8M4.2 7.4 8 3.6l3.8 3.8"/>',
    onaysiz: '<path d="M4.3 2.8h4.9l2.5 2.6v7.8H4.3z"/>',
    var: '<circle cx="8" cy="8" r="3.4"/>'
  };
  function isaret(durum) {
    const t = document.createElement('template');
    t.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ISARET[durum] || ''}</svg>`;
    return t.content.firstElementChild;
  }

  /* ─── Tablo ────────────────────────────────────────────── */

  function hucreOgesi(s, h) {
    const t = C.TUR.get(h.tur);
    const yazi = `${t.ad}: ${h.n > 1 ? `${h.n} belge, ` : ''}${M.DURUM_ADI[h.durum]}${h.durum === 'var' && !t.pdf ? ' (onay gerekmez)' : ''}`;
    // Tek belge doğrudan açılır; aynı türden birkaç belge varsa seçim makine sayfasında
    const o = el(h.b ? 'button' : 'a', `ms-h ${h.durum}`);
    if (h.b) {
      o.type = 'button';
      o.addEventListener('click', () => window.DocxMakine.belgeAc(h.b, { seri: s.seri, model: s.model, tur: t.ad }));
    } else o.href = `#makine/${s.seri}`;
    o.dataset.k = `${s.seri}|${h.tur}`;
    o.title = `${yazi}\n${s.seri} · ${h.b ? h.b.ad : 'makine sayfasını aç'}`;
    o.setAttribute('aria-label', `${s.seri} ${yazi}`);
    o.appendChild(isaret(h.durum));
    o.appendChild(el('span', 'ms-h-ad', t.kisa));
    if (h.n > 1) o.appendChild(el('span', 'ms-h-n', h.n));
    return o;
  }

  function satirOgesi(s) {
    const tr = el('tr');
    const ad = el('th', 'ms-makine');
    ad.scope = 'row';
    const a = el('a');
    a.href = `#makine/${s.seri}`;
    a.dataset.k = s.seri;
    a.title = 'Makine sayfası: belgeler, onay, tutarlılık denetimi, künye';
    const ust = el('span', 'ms-seri');
    ust.append(el('b', '', s.seri), el('span', 'ms-firma', s.firma));
    a.append(ust, el('span', 'ms-model', s.model || 'Model yazılmamış'));
    ad.appendChild(a);
    tr.appendChild(ad);

    const isTd = el('td', 'ms-isler');
    for (const i of s.isler) {
      const c = el(i.tur === 'tamam' ? 'span' : 'a', `ms-is ${i.tur}`, i.metin);
      if (i.tur !== 'tamam') c.href = `#makine/${s.seri}${i.tur === 'celiski' ? '/denetim' : ''}`;
      c.title = i.ipucu;
      isTd.appendChild(c);
    }
    tr.appendChild(isTd);

    const hucreler = new Map(s.hucreler.map((h) => [h.tur, h]));
    let grup = '';
    for (const t of C.TURLER) {
      const h = hucreler.get(t.id);
      const td = el('td', `ms-hc${h ? '' : ' yok'}${t.grup !== grup ? ' ilk' : ''}`);
      grup = t.grup;
      if (h) td.appendChild(hucreOgesi(s, h));
      else td.title = `${t.ad}: yok`;
      tr.appendChild(td);
    }

    const son = el('td', 'ms-son');
    if (s.son.zaman) {
      son.append(el('span', '', M.tarihKisa(s.son.zaman)), el('small', '', (C.TUR.get(s.son.tur) || {}).kisa || ''));
      son.title = `${tamTarih(s.son.zaman)} · ${turAdi(s.son.tur)}${s.son.mesaj ? `\n${s.son.mesaj}` : ''}`;
    }
    tr.appendChild(son);
    return tr;
  }

  function lejant() {
    const p = el('p', 'ms-lejant');
    for (const [d, yazi] of [['onayli', 'onaylı'], ['degisti', 'onaydan sonra değişti'], ['gonderilmedi', 'gönderilmedi'], ['onaysiz', 'onaylanmadı'], ['var', 'belge var']]) {
      const s = el('span');
      const k = el('i', `ms-h ${d}`);
      k.appendChild(isaret(d));
      s.append(k, document.createTextNode(yazi));
      p.appendChild(s);
    }
    p.appendChild(el('span', 'ms-lejant-bos', 'Boş hücre: belge yok')); // kartlarda (dar ekran) boş hücre çizilmez
    return p;
  }

  /** Makine × belge tablosu ve işaretlerin açıklaması (ana ekran, makine listesi). gruplar: [{ ad, satirlar }]
      (ad: grubun başlık satırı; '' ise yazılmaz) */
  function tabloOgeleri(gruplar) {
    const tablo = el('table', 'ms-tablo');
    const thead = el('thead');
    const bas = el('tr');
    const baslik = (sinif, metin, ipucu) => { const th = el('th', sinif, metin); th.scope = 'col'; if (ipucu) th.title = ipucu; bas.appendChild(th); };
    baslik('ms-b-makine', 'Makine');
    baslik('ms-b-isler', 'Açık iş');
    let grup = '';
    for (const t of C.TURLER) {
      baslik(`ms-b-tur${t.grup !== grup ? ' ilk' : ''}`, t.kisa, t.ad);
      grup = t.grup;
    }
    baslik('ms-b-son', 'Son değişiklik');
    thead.appendChild(bas);
    const tbody = el('tbody');
    for (const g of gruplar) {
      if (g.ad) {
        const tr = el('tr', 'ms-grup');
        const th = el('th', '', g.ad);
        th.scope = 'colgroup';
        th.colSpan = C.TURLER.length + 3;
        th.appendChild(el('span', '', `${g.satirlar.length} makine`));
        tr.appendChild(th);
        tbody.appendChild(tr);
      }
      for (const s of g.satirlar) tbody.appendChild(satirOgesi(s));
    }
    tablo.append(thead, tbody);
    return [tablo, lejant()];
  }

  let tabloImzasi = '';
  function tabloyuCiz() {
    const kap = $('msTablo');
    $('msHepsi').textContent = model && model.toplam ? `Bütün makineler (${model.toplam})` : 'Bütün makineler';
    if (!model || !model.satirlar.length) {
      const okunuyor = !!is || !sonOkuma;
      tabloImzasi = '';
      const bos = el('div', 'panel mk-bos', okunuyor ? 'Belgeler okunuyor…' : '');
      if (!okunuyor) {
        bos.append(...(anahtar().var
          ? [el('strong', '', 'Henüz seri numaralı belge yok.'),
            el('p', '', 'Uygulamalarda seri numarasıyla başlayan bir proje açtığınızda (ör. "1234567-FİRMA-MODEL") makine burada kendiliğinden görünür.')]
          : [el('strong', '', 'Makineler veri bağlantısından okunur.'), el('p', '', 'Bağlantı kurulunca burada kendiliğinden görünürler.')]));
      }
      kap.replaceChildren(bos);
      return;
    }
    // Aynı tablo yeniden çizilmez: okuma sürerken tıklanan hücre elin altından gitmez
    const imza = JSON.stringify([model.satirlar, new Date().toDateString()]);
    if (imza === tabloImzasi) return;
    tabloImzasi = imza;
    const odak = kap.contains(document.activeElement) ? document.activeElement.dataset.k : '';
    kap.replaceChildren(...tabloOgeleri([{ ad: '', satirlar: model.satirlar }]));
    if (odak) {
      const o = [...kap.querySelectorAll('[data-k]')].find((x) => x.dataset.k === odak);
      if (o) o.focus();
    }
  }

  function durumYaz() {
    $('msDurum').textContent = is ? (model ? 'yenileniyor…' : '') : sonOkuma && model && model.satirlar.length ? `${new Date(sonOkuma).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} itibarıyla` : '';
  }

  /* ─── Uyarılar ─────────────────────────────────────────── */

  const anahtar = () => {
    const v = oku('docx_github') || {};
    return { var: !!v.token, bitis: Number(v.bitis) || null };
  };

  const uyariImzalari = new WeakMap(); // kap → çizilen uyarılar: aynı uyarı yeniden çizilmez (düğmesi elin altından gitmez)
  /** Uyarılar, yalnız iş varken: ana ekranda ve makine sayfasında. yenile(depoda): o sayfanın yeniden okuması */
  function uyarilariCiz(kap = $('msUyarilar'), yenile = guncelle) {
    const g = window.DocxGoogle ? window.DocxGoogle.durum() : null;
    const liste = M.uyarilar({ anahtar: anahtar(), kaynaklar: window.DocxMakine.kaynaklar(),
      google: !g || !g.kullanilabilir ? '' : g.mesgul ? 'bekle' : g.acik ? '' : 'giris' });
    const imza = JSON.stringify(liste);
    if (uyariImzalari.get(kap) === imza) return;
    uyariImzalari.set(kap, imza);
    kap.replaceChildren();
    for (const u of liste) {
      const d = el('div', `ms-uyari ${u.sinif}`);
      d.appendChild(el('span', '', u.metin));
      kap.appendChild(d);
      if (!u.dugme) continue;
      const b = el('button', 'btn btn-sm', u.dugme);
      b.type = 'button';
      b.addEventListener('click', () => {
        if (u.eylem === 'anahtar') veriAc();
        else if (u.eylem === 'google') window.DocxGoogle.giris();
        else if (u.eylem === 'izin') window.DocxMakine.izinIste(u.uygulama).then(() => { uyarilariCiz(kap, yenile); yenile(false); });
        else yenile(true);
      });
      d.appendChild(b);
    }
  }

  /** "Veri bağlantısı" bölümünü açar ve oraya gider (uygulamaların "DOCX ana ekranındaki Veri bağlantısı" dediği yer) */
  function veriAc() {
    if (location.hash && location.hash !== '#ana') location.hash = '#ana';
    const d = $('veriBaglantisi');
    d.open = true;
    requestAnimationFrame(() => {
      d.scrollIntoView({ block: 'start' });
      // Anahtar yoksa ve hesaptan alınabiliyorsa giriş düğmesi, yoksa elle giriş kutusu
      const google = !anahtar().var && !$('gGiris').hidden && !$('gGiris').disabled;
      if (!google) $('anElle').open = true;
      $(google ? 'gGiris' : 'anGiris').focus({ preventScroll: true });
    });
  }

  /* ─── Okuma ────────────────────────────────────────────── */

  /** Tablonun yeni hâli. onay: Map belge kimliği → { durum } ya da null (okunamadı: önceki tablodaki durum kalır) */
  function hesapla(onay) {
    const D = window.DocxMakine;
    const eksik = D.kaynaklar().filter((k) => k.hata).map((k) => k.uygulama);
    const onceki = onay || !anahtar().var ? null : M.oncekiOnay(model);
    return M.masa(D.durum().makineler, {
      onay: (b) => (onay ? onay.get(b.id) || null : onceki ? onceki.get(b.id) || null : null),
      son: (b) => b.degisim || { zaman: b.zaman || 0, mesaj: '' },
      denetim: D.denetimOzeti
    }, { onceki: model, eksik });
  }

  function yenile_(yeni) {
    model = yeni;
    yaz(MASA_ANAHTARI, Object.assign({ surum: M.SURUM }, model));
    if (gorunur()) tabloyuCiz();
  }

  async function okuVeCiz(depoda) {
    const D = window.DocxMakine;
    await D.tara(depoda);
    if (gorunur()) uyarilariCiz();
    if (!model) yenile_(hesapla(null)); // ilk açılış: onaylar okunurken belgeler görünsün
    const [onay] = await Promise.all([
      window.DocxOnay ? window.DocxOnay.durumlarAl(D.durum().makineler, depoda).catch(() => null) : null,
      D.degisimler()
    ]);
    yenile_(hesapla(onay));
    // Özeti geçersiz makineler birer birer arkada denetlenir (belgeleri okunur, yalnız sayılar saklanır)
    for (const s of model.satirlar) {
      const m = D.durum().makineler.find((x) => x.seri === s.seri);
      if (!m || C.denetlenenler(m).length < 2 || D.denetimOzeti(m) || document.hidden) continue;
      const o = await D.ozetDenetle(m).catch(() => null);
      if (o) yenile_(hesapla(onay));
    }
  }

  /** Belgeler yeniden okunur, tablo yenilenir. depoda: depolar da (Yenile); değilse yalnız eskimişse */
  function guncelle(depoda) {
    if (is) { yeniden = yeniden || !!depoda; return is; }
    is = okuVeCiz(!!depoda).catch((e) => { console.error('Ana ekran:', e); }).then(() => {
      is = null;
      sonOkuma = Date.now();
      durumYaz();
      if (gorunur()) tabloyuCiz();
      if (yeniden) { yeniden = false; return guncelle(true); }
      return undefined;
    });
    durumYaz();
    return is;
  }

  /* ─── Son açılan belgeler ──────────────────────────────── */

  /** Makine sayfası bir belge açınca haber verir (kabuk/makine.js > belgeyiAc) */
  function acildi(b, baglam) {
    if (!b || !baglam || !baglam.seri || !b.ac) return;
    yaz(SON_ANAHTARI, M.sonaEkle(oku(SON_ANAHTARI), { id: b.id, uygulama: b.uygulama, tur: b.tur, ad: b.ad, ac: b.ac, seri: baglam.seri, model: baglam.model || '' }));
  }

  /** Son açılanlar; belgeler okunduysa artık olmayanlar atılır */
  function sonlar() {
    const liste = (oku(SON_ANAHTARI) || []).filter((x) => x && x.id && x.ac && C.TUR.has(x.tur));
    const d = window.DocxMakine.durum();
    if (!d.taranmis || window.DocxMakine.kaynaklar().some((k) => k.hata)) return liste;
    const var_ = new Set(d.makineler.flatMap((m) => m.belgeler.map((b) => b.id)));
    return liste.filter((x) => var_.has(x.id));
  }
  const sonuAc = (x) => window.DocxMakine.belgeAc(x, { seri: x.seri, model: x.model, tur: turAdi(x.tur) });

  function sonlariCiz() {
    const kap = $('msSonlar');
    const liste = sonlar().slice(0, SON_GORUNEN);
    kap.hidden = !liste.length;
    kap.replaceChildren(el('span', 'ms-sonlar-ad', 'Son açtıklarınız'));
    for (const x of liste) {
      const b = el('button', 'ms-son-belge');
      b.type = 'button';
      b.title = `${turAdi(x.tur)} · ${x.seri}${x.model ? ` · ${x.model}` : ''} (${uygulamaAdi(x.uygulama)})`;
      b.append(simge(x.uygulama), el('b', '', x.seri), el('span', '', C.TUR.get(x.tur).kisa));
      b.addEventListener('click', () => sonuAc(x));
      kap.appendChild(b);
    }
  }

  /* ─── Arama penceresi ──────────────────────────────────── */

  let palet = null; // { d, giris, liste, ogeler, secili }

  function paletKur() {
    const d = el('dialog', 'ms-palet');
    d.setAttribute('aria-label', 'Ara');
    const ust = el('div', 'ms-palet-ust');
    const giris = el('input');
    giris.type = 'search';
    giris.placeholder = 'Makine, belge ya da uygulama… (ör. 0326 bom, risk, kbn 1b)';
    giris.autocomplete = 'off';
    giris.spellcheck = false;
    giris.setAttribute('role', 'combobox');
    giris.setAttribute('aria-expanded', 'true');
    giris.setAttribute('aria-controls', 'msPaletListe');
    giris.setAttribute('aria-label', 'Makine, belge ya da uygulama ara');
    ust.append($('msAra').querySelector('svg').cloneNode(true), giris);
    const liste = el('ul');
    liste.id = 'msPaletListe';
    liste.setAttribute('role', 'listbox');
    liste.setAttribute('aria-label', 'Sonuçlar');
    d.append(ust, liste, el('p', 'ms-palet-alt', '↑ ↓ seç · Enter aç · Esc kapat'));
    document.body.appendChild(d);
    palet = { d, giris, liste, ogeler: [], secili: 0 };
    giris.addEventListener('input', paletCiz);
    d.addEventListener('keydown', (e) => {
      const n = palet.ogeler.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (n) paletSec((palet.secili + (e.key === 'ArrowDown' ? 1 : n - 1)) % n, true);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (n) paletAc(palet.ogeler[palet.secili]);
      } else if (e.key === 'Escape') {
        // Arama kutusunda yazı varken tarayıcı Esc'i yalnız yazıyı silmek için kullanır: pencere tek basışta kapanmalı
        e.preventDefault();
        d.close();
      }
    });
    // Pencerenin dışına tıklayınca kapanır; sayfa değişince de (farenin geri tuşu) yeni sayfanın üstünde kalmaz
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    window.addEventListener('hashchange', () => { if (d.open) d.close(); });
  }

  function paletSec(i, kaydir) {
    palet.secili = i;
    [...palet.liste.querySelectorAll('[role="option"]')].forEach((o, j) => {
      o.setAttribute('aria-selected', String(j === i));
      if (j !== i) return;
      palet.giris.setAttribute('aria-activedescendant', o.id);
      if (kaydir) o.scrollIntoView({ block: 'nearest' });
    });
  }

  const yeniMakine = (seri) => window.DocxKayit.ac(seri);
  const sayfalar = () => [
    { ad: 'Yeni makine', kisa: 'makine kaydı ekle', aciklama: 'Seri no, müşteri ve model bir kez yazılır', simge: 'makine', git: () => yeniMakine() },
    { ad: 'Makineler', kisa: 'Makine listesi', aciklama: 'Bütün makineler', simge: 'makine', git: () => { location.hash = '#makine'; } },
    { ad: 'Veri bağlantısı', kisa: 'anahtar', aciklama: 'GitHub anahtarı ve Drive bağlantısı', simge: 'ev', git: veriAc }
  ];

  function paletAc(o) {
    if (!o) return;
    palet.d.close();
    if (o.tur === 'makine') location.hash = `#makine/${o.seri}`;
    else if (o.tur === 'belge') window.DocxMakine.belgeAc(o.b, { seri: o.seri, model: o.model, tur: turAdi(o.b.tur) });
    else if (o.tur === 'uygulama') location.hash = `#${o.id}`;
    else if (o.git) o.git();
  }

  function paletOgesi(o, i) {
    const li = el('li');
    li.id = `msPalet-${i}`;
    li.setAttribute('role', 'option');
    let bilgi;
    if (o.tur === 'makine') bilgi = ['makine', o.seri, [o.model, o.firma].filter(Boolean).join(' · '), o.belge ? `${o.belge} belge` : 'Makine'];
    else if (o.tur === 'belge') bilgi = [o.b.uygulama, turAdi(o.b.tur), [o.seri, o.model].filter(Boolean).join(' · '), uygulamaAdi(o.b.uygulama)];
    else if (o.tur === 'uygulama') bilgi = [o.id, o.ad, o.aciklama, 'Uygulama'];
    else bilgi = [o.simge, o.ad, o.aciklama, ''];
    const metin = el('span', 'ms-palet-metin');
    metin.append(el('b', '', bilgi[1]), el('span', '', bilgi[2]));
    li.append(simge(bilgi[0]), metin, el('span', 'ms-palet-tur', bilgi[3]));
    // Basınca değil tıklayınca açılır; basış giriş kutusunun odağını almaz
    li.addEventListener('mousedown', (e) => e.preventDefault());
    li.addEventListener('mousemove', () => { if (palet.secili !== i) paletSec(i, false); });
    li.addEventListener('click', () => paletAc(o));
    return li;
  }

  function paletCiz() {
    const D = window.DocxMakine;
    const { makineler, taranmis } = D.durum();
    const metin = palet.giris.value;
    const gruplar = [];
    if (metin.trim()) {
      const bulunan = M.bul(makineler, metin, { uygulamalar: kabuk.uygulamalar, sayfalar: sayfalar(), son: (b) => b.degisim || { zaman: b.zaman } });
      // Bilinmeyen bir seri numarası yazıldıysa kaydı buradan açılır
      const seri = (/^\s*(\d{7})\s*$/.exec(metin) || [])[1];
      if (seri && taranmis && !makineler.some((m) => m.seri === seri)) {
        bulunan.unshift({ tur: 'sayfa', ad: `Yeni makine: ${seri}`, aciklama: 'Bu seri numarasıyla belge yok; makine kaydını aç', simge: 'makine', git: () => yeniMakine(seri) });
      }
      gruplar.push(['', bulunan]);
    } else {
      gruplar.push(['Son açtıklarınız', sonlar().slice(0, SON_GORUNEN).map((x) => ({ tur: 'belge', b: x, seri: x.seri, model: x.model }))]);
      const son = model ? model.satirlar : [];
      gruplar.push(['Son değişen makineler', son.map((s) => ({ tur: 'makine', seri: s.seri, model: s.model, firma: s.firma, belge: s.hucreler.reduce((n, h) => n + h.n, 0) }))]);
    }
    palet.ogeler = [];
    palet.liste.replaceChildren();
    for (const [ad, liste] of gruplar) {
      if (!liste.length) continue;
      if (ad) {
        const b = el('li', 'ms-palet-grup', ad);
        b.setAttribute('role', 'presentation');
        palet.liste.appendChild(b);
      }
      for (const o of liste) {
        palet.liste.appendChild(paletOgesi(o, palet.ogeler.length));
        palet.ogeler.push(o);
      }
    }
    if (!palet.ogeler.length) {
      const b = el('li', 'ms-palet-bos', !taranmis ? 'Belgeler okunuyor…' : metin.trim() ? `"${metin.trim()}" ile eşleşen makine, belge ya da uygulama yok.` : 'Aramak için yazın.');
      b.setAttribute('role', 'presentation');
      palet.liste.appendChild(b);
      palet.giris.removeAttribute('aria-activedescendant');
      return;
    }
    palet.liste.scrollTop = 0;
    paletSec(0, false);
  }

  function ara() {
    if (!palet) paletKur();
    if (palet.d.open) { palet.d.close(); return; }
    if (document.querySelector('dialog[open]')) return; // başka pencere (Toplu PDF) açık
    palet.giris.value = '';
    palet.d.showModal();
    palet.giris.focus();
    paletCiz();
    const D = window.DocxMakine;
    // Ana ekran açılmadan (uygulamanın içinden) arandıysa belgeler şimdi okunur
    if (!D.durum().taranmis) D.tara(false).then(() => { if (palet.d.open) paletCiz(); });
  }

  /* ─── Ctrl+K: kabukta ve uygulamaların içinde ──────────── */

  function kisayol(e) {
    if (e.defaultPrevented || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || String(e.key).toLowerCase() !== 'k') return;
    e.preventDefault();
    ara();
  }

  /** Tuş basışı çerçevenin dışına çıkmaz: dinleyici uygulamanın penceresine de konur. İç çerçeve (ELECTRICX'in programları)
      ilk tıklandığında bağlanır: odak içeri geçince dıştaki pencere "blur" alır */
  function tusBagla(cerceve) {
    let w;
    try {
      w = cerceve.contentWindow;
      if (!w || w.__docxAra || !w.document) return;
      w.__docxAra = true;
    } catch (e) { return; } // başka köken (dosyadan açılış)
    w.addEventListener('keydown', kisayol);
    w.addEventListener('blur', icerideBagla);
    if (window.DocxKayit) window.DocxKayit.bagla(w); // "Yeni…" pencereleri makinenin bilgisiyle dolar
  }
  function icerideBagla() {
    setTimeout(() => {
      try {
        for (let o = document.activeElement; o && o.tagName === 'IFRAME'; o = o.contentDocument && o.contentDocument.activeElement) tusBagla(o);
      } catch (e) { /* başka köken */ }
    }, 0);
  }

  /* ─── Kabuğa açılan yüz ────────────────────────────────── */

  /** Ana ekran açıldı: saklı tablo hemen çizilir, belgeler arkada okunur (depolar yalnız eskimişse) */
  function goster() {
    sonlariCiz();
    tabloyuCiz();
    uyarilariCiz();
    guncelle(false);
  }

  function kur(secenek) {
    kabuk = secenek;
    const v = oku(MASA_ANAHTARI);
    if (v && v.surum === M.SURUM && Array.isArray(v.satirlar)) model = { toplam: v.toplam || v.satirlar.length, satirlar: v.satirlar };
    $('msAra').addEventListener('click', ara);
    $('araDugme').addEventListener('click', ara);
    $('msYeni').addEventListener('click', () => yeniMakine());
    $('mkYeni').addEventListener('click', () => yeniMakine());
    window.addEventListener('keydown', kisayol);
    window.addEventListener('blur', icerideBagla);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && gorunur() && Date.now() - sonOkuma > ESKIME_MS) guncelle(false);
    });
  }

  window.DocxMasa = {
    kur,
    goster,
    yenile: () => guncelle(true),
    ara,
    acildi,
    tusBagla,
    veriAc,
    // Makine sayfası (kabuk/makine.js) aynı tabloyu ve uyarıları gösterir
    tabloOgeleri,
    uyarilariCiz,
    /** Anahtar kaydedildi, silindi ya da hesaptan indi (kabuk/anahtar.js): uyarılar yenilenir, depolar yeni anahtarla okunur */
    anahtarDegisti: () => { uyarilariCiz(); guncelle(true); },
    /** Google girişinin durumu değişti (kabuk/anahtar.js): yalnız uyarılar */
    hesapDegisti: () => {
      if (gorunur()) uyarilariCiz();
      else if (!$('makine').hidden) uyarilariCiz($('mkUyarilar'), window.DocxMakine.tara);
    },
    // Testler için
    durum: () => ({ model, okunuyor: !!is, sonOkuma }),
    bekle: () => is || Promise.resolve()
  };
})();
