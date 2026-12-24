/* DOCX karşılaştırma ekranı (makine sayfası > tutarlılık denetimi > bulgu): bulgunun belgeleri yan yana açılır, çelişen
   satırlar işaretlenir ve görünür yere kaydırılır. Düzelt: doğru değer seçilir, öbür belgelerde değişecek yerler önizlenir
   (kabuk/duzelt-cekirdek.js hazırlar), onaylanınca yazılır (makine sayfası yazar: depoya bağlı uygulamada GitHub'a, klasörle
   çalışanda klasöre) ve makine yeniden denetlenir.
   Kısayollar: Ctrl+E odaktaki belgenin kaynağını düzenler (Ctrl+S kaydeder, Esc vazgeçer) · ← / → önceki / sonraki bulgu ·
   Esc kapatır. Belgeler kimlikleriyle tutulur; dosya okuma / yazma, belge adları ve açma makine sayfasından gelir (ortam). */
(function () {
  'use strict';

  const Z = window.DocxDuzeltCekirdek;
  const SEVIYE_ADI = { celiski: 'Çelişki', fark: 'Fark', eksik: 'Eksik' };
  const UZUN_SATIR = 600; // işaretsiz satır bundan uzunsa kısaltılır (pano paftasındaki gömülü fotoğraflar)
  const COK_SATIR = 4000; // bundan çok satırlı dosyada yalnız işaretli yerlerin çevresi çizilir
  const CEVRE = 150;

  let K = null; // açık ekranın durumu

  /* ─── Yardımcılar ──────────────────────────────────────── */

  function el(etiket, sinif, metin) {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin !== undefined && metin !== null) e.textContent = metin;
    return e;
  }
  const dugme = (metin, sinif, ipucu) => { const b = el('button', sinif || 'btn btn-sm', metin); b.type = 'button'; if (ipucu) b.title = ipucu; return b; };
  const anaBelge = (id) => String(id).split('::')[0];
  const anahtar = (id, dosya) => `${anaBelge(id)}|${dosya}`;
  const dosyaAdi = (yol) => String(yol || '').split('/').filter(Boolean).pop() || '';
  const jsonDosyasi = (yol) => /\.json$/i.test(yol || '');
  const kisa = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
  /** Gömülü veri (data:…base64) ekranda kısaltılır */
  const veriKisalt = (s) => s.replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]{80,}/g, (m) => `data:… (${Math.round(m.length / 1365)} KB)`);

  function simge(u, boyut) {
    const img = el('img');
    img.src = (u && u.simge) || '';
    img.alt = '';
    img.width = boyut;
    img.height = boyut;
    return img;
  }

  /* ─── Açma / kapama ─────────────────────────────────────── */

  /**
   * secenek: { bulgular, sira, odak (solda açılacak kaydın sırası), ortam }
   * ortam: oku(id, yol) · yaz(id, yol, metin, eski, mesaj) · yazmaIzni(idler) · yazimYeri(id) · belgeAdi(id) · uygulama(id)
   *        · belgeyiAc(id) · raxDuzenle(id, yol, satir) · yenidenDenetle() → Promise<bulgular> · seri
   */
  function ac(secenek) {
    if (!Z) return;
    if (!K) kur();
    Object.assign(K, { ortam: secenek.ortam, bulgular: secenek.bulgular, duzeldi: null });
    git(secenek.sira, secenek.odak);
    K.kok.hidden = !!document.getElementById('makine').hidden;
    const makine = document.getElementById('makine');
    makine.inert = true;
    K.oncekiOdak = document.activeElement;
    setTimeout(() => K && K.kok.focus(), 0);
  }

  function kapat(zorla) {
    if (!K) return true;
    if (!zorla && K.duzen && duzenDegisti() && !confirm('Kaynakta kaydedilmemiş değişiklik var. Kapatılsın mı?')) return false;
    const onceki = K.oncekiOdak;
    K.kok.remove();
    if (K.gozcu) K.gozcu.disconnect();
    window.removeEventListener('hashchange', K.adresDegisti);
    document.getElementById('makine').inert = false;
    K = null;
    if (onceki && onceki.isConnected) { try { onceki.focus(); } catch (e) { /* odak verilemedi */ } }
    return true;
  }

  function kur() {
    const kok = el('div', 'kr');
    kok.setAttribute('role', 'dialog');
    kok.setAttribute('aria-modal', 'true');
    kok.setAttribute('aria-labelledby', 'krBaslik');
    kok.tabIndex = -1;
    const bas = el('header', 'kr-bas');
    const govde = el('div', 'kr-govde');
    const alt = el('footer', 'kr-duzelt');
    kok.append(bas, govde, alt);
    document.getElementById('sahne').appendChild(kok);
    K = { kok, bas, govde, alt, metinler: new Map(), okuma: new Map(), sol: 0, sag: null, secim: null, oneriler: [], secili: new Set(),
      duzen: null, mesgul: false, durum: null };
    kok.addEventListener('keydown', tus);
    // Makine sayfası gizlenince (uygulamaya geçildi) ekran da gizlenir, dönünce yerinde durur
    const makine = document.getElementById('makine');
    K.gozcu = new MutationObserver(() => { if (K) K.kok.hidden = !!makine.hidden; });
    K.gozcu.observe(makine, { attributes: true, attributeFilter: ['hidden'] });
    // Başka makineye ya da listeye geçilince kapanır
    K.adresDegisti = () => {
      const [yer, seri] = decodeURIComponent(location.hash || '').split('/'); // #makine/<seri>[/<sekme>]
      if (yer === '#makine' && seri !== K.ortam.seri) kapat(true);
    };
    window.addEventListener('hashchange', K.adresDegisti);
  }

  /* ─── Bulgu seçimi ──────────────────────────────────────── */

  /** sira: bulgunun listedeki yeri; odak: solda gösterilecek kayıt */
  function git(sira, odak) {
    if (!K.bulgular.length) { K.bulgu = null; ciz(); return; }
    K.sira = Math.max(0, Math.min(K.bulgular.length - 1, sira || 0));
    K.bulgu = K.bulgular[K.sira];
    K.duzeldi = null;
    K.secim = null;
    K.oneriler = [];
    K.secili = new Set();
    K.duzen = null;
    K.durum = null;
    bolmeleriSec(odak);
    ciz();
    yukle().then(() => {
      if (!K) return;
      sahibiSec();
      ciz();
    });
  }

  /** Sol ve sağ bölmenin kayıtları: odak (verildiyse) solda; öbür tarafta uyuşmayan ya da başka belgenin kaydı */
  function bolmeleriSec(odak) {
    const k = K.bulgu.kayitlar;
    const ayni = (a, b) => anaBelge(k[a].belge) === anaBelge(k[b].belge) && (k[a].kaynak || {}).dosya === (k[b].kaynak || {}).dosya && (k[a].kaynak || {}).satir === (k[b].kaynak || {}).satir;
    let sol = Number.isInteger(odak) && k[odak] ? odak : k.findIndex((x) => x.ayrik);
    if (sol < 0) sol = 0;
    const adaylar = k.map((x, i) => i).filter((i) => i !== sol && !ayni(i, sol));
    const tercih = adaylar.find((i) => !!k[i].ayrik !== !!k[sol].ayrik && !k[i].belge.includes('::')) ?? adaylar.find((i) => anaBelge(k[i].belge) !== anaBelge(k[sol].belge)) ?? adaylar[0];
    K.sol = sol;
    K.sag = tercih === undefined ? null : tercih;
  }

  /** Bulgunun bütün kayıtlarının dosyaları (ve düzeltmenin ek yerleri) okunur */
  function yukle() {
    const isler = [];
    for (const k of K.bulgu.kayitlar) {
      const ky = k.kaynak || {};
      const dosyalar = [ky.dosya, ...(ky.ek || []).map((e) => e.dosya)].filter(Boolean);
      for (const d of dosyalar) isler.push(metinAl(k.belge, d));
    }
    return Promise.all(isler);
  }

  function metinAl(id, dosya) {
    const a = anahtar(id, dosya);
    if (K.metinler.has(a)) return Promise.resolve(K.metinler.get(a));
    if (!K.okuma.has(a)) {
      const ortam = K.ortam;
      const p = ortam.oku(id, dosya).catch(() => null).then((m) => { if (K && K.ortam === ortam) K.metinler.set(a, m == null ? null : String(m)); return m; });
      K.okuma.set(a, p);
    }
    return K.okuma.get(a);
  }
  const metinOku = (id, dosya) => (K.metinler.has(anahtar(id, dosya)) ? K.metinler.get(anahtar(id, dosya)) : null);
  const yuklendi = () => K.bulgu.kayitlar.every((k) => !(k.kaynak && k.kaynak.dosya) || K.metinler.has(anahtar(k.belge, k.kaynak.dosya)));

  /* ─── Çizim ─────────────────────────────────────────────── */

  function ciz() {
    if (!K) return;
    basCiz();
    govdeCiz();
    altCiz();
    odakKoru();
  }
  /** Yeniden çizimde odak ekrandan çıktıysa ekrana döner (klavye kısayolları çalışmaya devam eder) */
  function odakKoru() {
    if (K && !K.kok.hidden && !K.kok.contains(document.activeElement)) K.kok.focus({ preventScroll: true });
  }

  function basCiz() {
    const b = K.bas;
    b.replaceChildren();
    const sol = el('div', 'kr-bas-sol');
    if (K.duzeldi) {
      sol.appendChild(el('span', 'mk-seviye tamam', 'Düzeldi'));
      const h = el('h2', '', K.duzeldi.baslik);
      h.id = 'krBaslik';
      sol.appendChild(h);
      sol.appendChild(el('p', 'kr-acik', K.duzeldi.metin));
    } else if (K.bulgu) {
      sol.appendChild(el('span', `mk-seviye ${K.bulgu.seviye}`, SEVIYE_ADI[K.bulgu.seviye] || K.bulgu.seviye));
      const h = el('h2', '', K.bulgu.baslik);
      h.id = 'krBaslik';
      sol.appendChild(h);
      if (K.bulgu.aciklama) sol.appendChild(el('p', 'kr-acik', K.bulgu.aciklama));
    } else {
      const h = el('h2', '', 'Bulgu kalmadı');
      h.id = 'krBaslik';
      sol.appendChild(h);
    }
    const nav = el('nav', 'kr-gezinti');
    nav.setAttribute('aria-label', 'Bulgular');
    const n = K.bulgular.length;
    const onceki = dugme('‹', 'kr-dugme', 'Önceki bulgu (←)');
    // Düzelen bulgu listeden çıktı: aynı sıradaki bulgu artık bir sonrakidir
    const simdiki = K.duzeldi ? K.sira - 1 : K.sira;
    onceki.disabled = !n || simdiki <= 0 || K.mesgul;
    onceki.addEventListener('click', () => gez(-1));
    const sonraki = dugme('›', 'kr-dugme', 'Sonraki bulgu (→)');
    sonraki.disabled = !n || (K.duzeldi ? K.sira > n - 1 : K.sira >= n - 1) || K.mesgul;
    sonraki.addEventListener('click', () => gez(1));
    const sayac = el('span', 'kr-sayac', n ? (K.duzeldi ? `${n} bulgu kaldı` : `${K.sira + 1} / ${n}`) : '');
    const kapa = dugme('×', 'kr-dugme kr-kapat', 'Kapat (Esc)');
    kapa.setAttribute('aria-label', 'Kapat');
    kapa.addEventListener('click', () => kapat());
    nav.append(onceki, sayac, sonraki, kapa);
    b.append(sol, nav);
  }

  function gez(yon) {
    if (!K || K.mesgul) return;
    if (K.duzen && duzenDegisti() && !confirm('Kaynakta kaydedilmemiş değişiklik var. Bırakılsın mı?')) return;
    if (K.duzeldi) { git(yon > 0 ? K.sira : K.sira - 1); return; }
    const hedef = K.sira + yon;
    if (hedef < 0 || hedef >= K.bulgular.length) return;
    git(hedef);
  }

  function govdeCiz() {
    const g = K.govde;
    g.replaceChildren();
    if (!K.bulgu && !K.duzeldi) {
      g.appendChild(el('div', 'kr-bos', 'Bu makinede bulgu kalmadı.'));
      return;
    }
    const taraflar = K.sag === null ? ['sol'] : ['sol', 'sag'];
    g.classList.toggle('tek', taraflar.length === 1);
    for (const t of taraflar) g.appendChild(bolme(t));
  }

  /** Kaydın kısa tanımı (seçim listesinde) */
  function kayitAdi(k) {
    return `${K.ortam.belgeAdi(k.belge)} — ${k.yer || ''}`;
  }

  function bolme(taraf) {
    const kayitlar = K.duzeldi ? K.duzeldi.kayitlar : K.bulgu.kayitlar;
    const i = K[taraf];
    const k = kayitlar[i];
    const ky = (k && k.kaynak) || {};
    const s = el('section', 'kr-bolme');
    s.dataset.taraf = taraf;
    const bas = el('header', 'kr-bolme-bas');
    const belge = el('div', 'kr-belge');
    belge.appendChild(simge(K.ortam.uygulama(k.belge), 20));
    if (kayitlar.length > 2 && !K.duzeldi) {
      const sec = el('select', 'kr-kayit-sec');
      sec.setAttribute('aria-label', taraf === 'sol' ? 'Soldaki kayıt' : 'Sağdaki kayıt');
      kayitlar.forEach((x, j) => {
        const o = el('option', '', `${x.ayrik ? '● ' : ''}${kayitAdi(x)}`);
        o.value = String(j);
        o.selected = j === i;
        sec.appendChild(o);
      });
      sec.addEventListener('change', () => {
        if (K.duzen && duzenDegisti() && !confirm('Kaynakta kaydedilmemiş değişiklik var. Bırakılsın mı?')) { sec.value = String(i); return; }
        K[taraf] = Number(sec.value);
        K.duzen = null;
        govdeCiz();
        const yeni = K.govde.querySelector(`.kr-bolme[data-taraf="${taraf}"] .kr-kayit-sec`);
        if (yeni) yeni.focus();
      });
      belge.appendChild(sec);
    } else {
      belge.appendChild(el('strong', '', K.ortam.belgeAdi(k.belge)));
    }
    if (k.ayrik && !K.duzeldi) belge.appendChild(el('span', 'kr-ayrik', 'uyuşmuyor'));
    bas.appendChild(belge);
    const bilgi = el('div', 'kr-bilgi');
    // Seçim kutusunda yer zaten yazıyor
    if (k.yer && !belge.querySelector('select')) bilgi.appendChild(el('span', 'kr-yer', k.yer));
    const metin = ky.dosya ? metinOku(k.belge, ky.dosya) : null;
    const gs = metin != null ? Z.gosterim(K.duzeldi ? null : K.bulgu, k, metin) : { ana: ky.satir || null, satirlar: [], isaretler: [] };
    if (K.duzeldi) {
      const d = K.duzeldi.satirlar.get(anahtar(k.belge, ky.dosya)) || [];
      gs.satirlar = d.slice();
      gs.ana = d[0] || gs.ana;
      gs.isaretler = [];
    }
    if (ky.dosya) bilgi.appendChild(el('span', 'kr-dosya', `${dosyaAdi(ky.dosya)}${gs.ana ? ` · satır ${gs.ana}` : ''}`));
    else if (ky.pdf) bilgi.appendChild(el('span', 'kr-dosya', `${ky.pdf.split('/').pop()} · sayfa ${ky.sayfa}`));
    else if (ky.klasor) bilgi.appendChild(el('span', 'kr-dosya', `klasör adı: ${ky.klasor}`));
    bilgi.title = ky.dosya || '';
    bas.appendChild(bilgi);
    const araclar = el('div', 'kr-araclar');
    const duzenleniyor = K.duzen && K.duzen.taraf === taraf;
    if (ky.dosya && metin != null && !duzenleniyor && !K.duzeldi) {
      const d = dugme('Düzenle', 'btn btn-sm', 'Bu dosyanın kaynağını burada düzenle (Ctrl+E)');
      d.appendChild(el('kbd', '', 'Ctrl E'));
      d.addEventListener('click', () => duzenle(taraf));
      araclar.appendChild(d);
    }
    const u = K.ortam.uygulama(k.belge);
    if (u && u.id === 'rax' && ky.dosya) {
      const r = dugme('R&AX\'te düzenle', 'btn btn-sm', 'Raporu R&AX\'te aç, md düzenleyicisi bu satırda açılsın');
      r.addEventListener('click', () => K.ortam.raxDuzenle(k.belge, ky.dosya, gs.ana));
      araclar.appendChild(r);
    }
    if (u && u.id === 'docx') { // makine kaydı: uygulaması yok, makinenin Künye sekmesindedir
      const d = dugme('Künyede aç', 'btn btn-sm', 'Makinenin Künye sekmesinde aç');
      d.addEventListener('click', () => { const { ortam } = K; if (kapat()) ortam.belgeyiAc(k.belge); });
      araclar.appendChild(d);
    } else {
      const ac = dugme(u ? `${u.ad}'te aç` : 'Uygulamada aç', 'btn btn-sm', 'Belgeyi kendi uygulamasında aç');
      ac.addEventListener('click', () => K.ortam.belgeyiAc(k.belge));
      araclar.appendChild(ac);
    }
    bas.appendChild(araclar);
    s.appendChild(bas);

    if (duzenleniyor) {
      s.appendChild(duzenAlani());
      return s;
    }
    const kaynak = el('div', 'kr-kaynak');
    kaynak.tabIndex = 0;
    kaynak.setAttribute('aria-label', `${K.ortam.belgeAdi(k.belge)} kaynağı`);
    kaynak.addEventListener('focus', () => { K.odakTaraf = taraf; });
    if (!ky.dosya) {
      kaynak.appendChild(el('div', 'kr-bos', ky.pdf ? `Bu değer PDF'in ${ky.sayfa}. sayfasında yazıyor. Şema burada düzeltilemez; doğru hâli Şema programına yeniden yüklenir.` : ky.klasor ? 'Bu değer klasör adında yazıyor; dosyada değil. Klasörü uygulamada yeniden adlandırın.' : 'Bu kaydın belgedeki yeri bilinmiyor.'));
    } else if (!K.metinler.has(anahtar(k.belge, ky.dosya))) {
      kaynak.appendChild(el('div', 'kr-bos', 'Okunuyor…'));
    } else if (metin == null) {
      kaynak.appendChild(el('div', 'kr-bos', 'Dosya okunamadı.'));
    } else {
      satirlariCiz(kaynak, metin, gs);
      requestAnimationFrame(() => kaydir(kaynak, gs.ana));
    }
    s.appendChild(kaynak);
    return s;
  }

  /** Dosyanın satırları; işaretli satırlar vurgulanır, değerin kendisi işaretlenir */
  function satirlariCiz(kap, metin, gs) {
    const satirlar = metin.split('\n');
    const baslar = Z.satirBaslari(metin);
    const vurgu = new Set(gs.satirlar);
    const isaretler = new Map();
    for (const x of gs.isaretler) {
      const n = Z.satirNo(baslar, x.bas);
      const bas = baslar[n - 1];
      const son = Math.min(x.son, bas + satirlar[n - 1].length);
      if (!isaretler.has(n)) isaretler.set(n, []);
      isaretler.get(n).push({ bas: x.bas - bas, son: son - bas });
    }
    // Çok büyük dosyada yalnız işaretli satırların çevresi
    let gorunur = null;
    if (satirlar.length > COK_SATIR) {
      gorunur = new Set();
      const ekle = (a, b) => { for (let n = Math.max(1, a); n <= Math.min(satirlar.length, b); n += 1) gorunur.add(n); };
      ekle(1, 40);
      for (const n of [gs.ana, ...gs.satirlar].filter(Boolean)) ekle(n - CEVRE, n + CEVRE);
    }
    const parca = document.createDocumentFragment();
    let atlanan = 0;
    satirlar.forEach((ham, i) => {
      const n = i + 1;
      if (gorunur && !gorunur.has(n)) { atlanan += 1; return; }
      if (atlanan) { parca.appendChild(el('div', 'kr-atla', `⋯ ${atlanan} satır`)); atlanan = 0; }
      const satir = ham.replace(/\r$/, '');
      const r = el('div', `kr-satir${vurgu.has(n) ? ' vurgu' : ''}`);
      r.dataset.n = String(n);
      r.appendChild(el('span', 'kr-no', String(n)));
      const t = el('span', 'kr-metin');
      satirYaz(t, satir, (isaretler.get(n) || []).sort((a, b) => a.bas - b.bas));
      r.appendChild(t);
      parca.appendChild(r);
    });
    if (atlanan) parca.appendChild(el('div', 'kr-atla', `⋯ ${atlanan} satır`));
    kap.replaceChildren(parca);
  }

  function satirYaz(t, satir, isaretler) {
    if (!isaretler.length) {
      const s = veriKisalt(satir);
      t.textContent = s.length > UZUN_SATIR ? `${s.slice(0, UZUN_SATIR)} … (+${s.length - UZUN_SATIR} karakter)` : s;
      return;
    }
    let i = 0;
    for (const x of isaretler) {
      if (x.bas < i) continue;
      if (x.bas > i) t.appendChild(document.createTextNode(veriKisalt(satir.slice(i, x.bas))));
      t.appendChild(el('mark', '', satir.slice(x.bas, x.son)));
      i = x.son;
    }
    if (i < satir.length) t.appendChild(document.createTextNode(veriKisalt(satir.slice(i))));
  }

  function kaydir(kap, n) {
    if (!n || !kap.isConnected) return;
    const r = kap.querySelector(`.kr-satir[data-n="${n}"]`);
    if (r) kap.scrollTop = Math.max(0, r.offsetTop - kap.clientHeight / 3);
  }

  /* ─── Kaynağı düzenleme (Ctrl+E) ───────────────────────── */

  function duzenle(taraf) {
    if (!K || K.mesgul || K.duzeldi || K[taraf] === null || K[taraf] === undefined) return;
    if (K.duzen && K.duzen.taraf === taraf) { K.duzen.alan.focus(); return; }
    const k = K.bulgu.kayitlar[K[taraf]];
    const ky = (k && k.kaynak) || {};
    const metin = ky.dosya ? metinOku(k.belge, ky.dosya) : null;
    if (metin == null) return;
    if (K.duzen && K.duzen.taraf !== taraf && duzenDegisti() && !confirm('Öbür taraftaki düzenleme bırakılsın mı?')) return;
    const gs = Z.gosterim(K.bulgu, k, metin);
    const alan = el('textarea', 'kr-duzen');
    alan.value = metin;
    alan.spellcheck = false;
    alan.wrap = 'off';
    alan.setAttribute('aria-label', `${dosyaAdi(ky.dosya)} kaynağı`);
    // Tarayıcı satır sonlarını \n yapar: değişiklik bununla karşılaştırılır, kayıtta dosyanın satır sonu (CRLF) geri gelir
    K.duzen = { taraf, kayit: K[taraf], id: k.belge, dosya: ky.dosya, eski: metin, normal: alan.value, eol: metin.includes('\r\n') ? '\r\n' : '\n', alan, satir: gs.ana || 1 };
    govdeCiz();
    const baslar = Z.satirBaslari(alan.value);
    const konum = baslar[(K.duzen.satir || 1) - 1] || 0;
    alan.focus();
    alan.setSelectionRange(konum, konum);
    requestAnimationFrame(() => {
      const yukseklik = parseFloat(getComputedStyle(alan).lineHeight) || 18;
      alan.scrollTop = Math.max(0, (K.duzen.satir - 4) * yukseklik);
    });
  }

  function duzenAlani() {
    const d = K.duzen;
    const kap = el('div', 'kr-duzen-kap');
    kap.appendChild(d.alan);
    const cubuk = el('div', 'kr-duzen-cubuk');
    const bilgi = el('span', 'kr-duzen-bilgi', `${d.dosya} · ${yazimYeriMetni(d.id)}`);
    const vazgec = dugme('Vazgeç', 'btn btn-sm', 'Değişiklikleri bırak (Esc)');
    vazgec.addEventListener('click', () => duzenBitir());
    const kaydet = dugme('Kaydet', 'btn btn-sm btn-primary', 'Dosyayı kaydet (Ctrl+S)');
    kaydet.addEventListener('click', () => duzenKaydet());
    cubuk.append(bilgi, vazgec, kaydet);
    kap.appendChild(cubuk);
    d.alan.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        const a = d.alan;
        a.setRangeText('  ', a.selectionStart, a.selectionEnd, 'end');
      }
    });
    return kap;
  }

  /** Kaynakta kaydedilmemiş değişiklik var mı */
  const duzenDegisti = () => !!(K && K.duzen && K.duzen.alan.value !== K.duzen.normal);

  function duzenBitir() {
    if (!K || !K.duzen) return;
    if (duzenDegisti() && !confirm('Değişiklikler bırakılsın mı?')) return;
    K.duzen = null;
    govdeCiz();
  }

  async function duzenKaydet() {
    const d = K && K.duzen;
    if (!d || K.mesgul) return;
    if (!duzenDegisti()) { K.duzen = null; govdeCiz(); return; }
    const yeni = d.eol === '\r\n' ? d.alan.value.replace(/\r?\n/g, '\r\n') : d.alan.value;
    if (jsonDosyasi(d.dosya)) {
      try { JSON.parse(yeni.replace(/^﻿/, '')); } catch (e) { durumYaz(`JSON bozuk, kaydedilmedi: ${e.message}`, 'hata'); return; }
    }
    const satirlar = degisenSatirlar(d.eski, yeni);
    const ok = await kaydet([{ id: d.id, dosya: d.dosya, eski: d.eski, yeni, satirlar }], `kaynak düzenlendi (${dosyaAdi(d.dosya)})`);
    if (ok && K) K.duzen = null;
  }

  /** İki metnin farklı satırları (yeni metne göre; baştan ve sondan aynı kalanlar atılır) */
  function degisenSatirlar(a, b) {
    const x = a.split('\n');
    const y = b.split('\n');
    let bas = 0;
    while (bas < x.length && bas < y.length && x[bas] === y[bas]) bas += 1;
    let son = 0;
    while (son < x.length - bas && son < y.length - bas && x[x.length - 1 - son] === y[y.length - 1 - son]) son += 1;
    const out = [];
    for (let n = bas + 1; n <= y.length - son; n += 1) out.push(n);
    return out.length ? out : [Math.min(bas + 1, y.length)];
  }

  function yazimYeriMetni(id) {
    const y = K.ortam.yazimYeri(id);
    return y.yer === 'klasor' ? 'bilgisayardaki klasöre yazılır' : y.yer === 'depo' ? 'GitHub deposuna yazılır' : `yazılamaz: ${y.neden}`;
  }

  /* ─── Düzelt: doğru değer, öneriler ─────────────────────── */

  function altCiz() {
    const a = K.alt;
    a.replaceChildren();
    if (K.duzeldi) {
      const satir = el('div', 'kr-eylem');
      satir.appendChild(durumEl());
      const sonraki = dugme(K.bulgular.length > K.sira ? 'Sonraki bulgu ›' : 'Kapat', 'btn btn-primary');
      sonraki.addEventListener('click', () => (K.bulgular.length > K.sira ? git(K.sira) : kapat()));
      satir.appendChild(sonraki);
      a.appendChild(satir);
      return;
    }
    if (!K.bulgu) { a.appendChild(durumEl()); return; }
    const tur = Z.konuTuru(K.bulgu.konu);
    const bas = el('div', 'kr-duzelt-bas');
    bas.appendChild(el('strong', '', 'Düzelt'));
    a.appendChild(bas);
    if (!tur) {
      bas.appendChild(el('span', 'kr-ipucu', 'Bu bulgu için hazır düzeltme yok: kaynağı yukarıda Düzenle ile ya da belgenin uygulamasında düzeltin.'));
      a.appendChild(durumEl());
      return;
    }
    if (!yuklendi()) {
      bas.appendChild(el('span', 'kr-ipucu', 'Belgeler okunuyor…'));
      return;
    }
    const secenekler = Z.secenekler(K.bulgu, { seri: K.ortam.seri });
    bas.appendChild(el('span', 'kr-ipucu', tur === 'stok' ? 'Hangi listenin adetleri doğru? Öbür listedeki adetler ona göre yazılır.'
      : 'Doğru değeri seçin (ya da yazın); öbür belgelerde değişecek yerler aşağıda gösterilir, kaydetmeden önce düzeltilebilir.'));
    const liste = el('div', 'kr-secenekler');
    liste.setAttribute('role', 'radiogroup');
    liste.setAttribute('aria-label', 'Doğru değer');
    secenekler.forEach((s, i) => {
      const b = el('button', 'kr-secenek');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      const secili = K.secim && K.secim.i === i;
      b.setAttribute('aria-checked', secili ? 'true' : 'false');
      if (secili) b.classList.add('secili');
      b.appendChild(el('b', '', tur === 'stok' ? K.ortam.belgeAdi(K.bulgu.kayitlar[s.kayitlar[0]].belge) : s.yazi));
      const kimler = s.kayitlar.map((j) => K.ortam.belgeAdi(K.bulgu.kayitlar[j].belge));
      const alt = tur === 'stok' ? kisa(s.yazi, 120) : [...new Set(kimler)].join(', ') + (s.sahip ? ' · değerin sahibi' : '') + (s.cogunluk ? ' · çoğunluk' : '') + (s.oneri ? ' · öneri' : '');
      b.appendChild(el('small', '', alt));
      b.addEventListener('click', () => sec({ i, deger: s.deger }));
      liste.appendChild(b);
    });
    if (tur !== 'stok') {
      const ozel = el('label', `kr-ozel${K.secim && K.secim.ozel !== undefined ? ' secili' : ''}`);
      ozel.appendChild(el('span', '', 'Başka değer'));
      const g = el('input');
      g.type = 'text';
      g.placeholder = tur === 'sayi' ? 'ör. 400 V' : tur === 'tarih' ? 'gg.aa.yyyy' : 'doğru yazım';
      g.value = K.secim && K.secim.ozel !== undefined ? K.secim.ozel : '';
      g.spellcheck = false;
      let zaman = 0;
      g.addEventListener('input', () => {
        clearTimeout(zaman);
        zaman = setTimeout(() => { sec({ ozel: g.value, deger: Z.degerOku(K.bulgu.konu, g.value) }, true); }, 250);
      });
      ozel.appendChild(g);
      liste.appendChild(ozel);
    }
    a.appendChild(liste);
    if (K.secim) a.appendChild(onerileriCiz());
    const eylem = el('div', 'kr-eylem');
    eylem.appendChild(durumEl());
    const secilen = K.oneriler.filter((o) => o.durum === 'hazir' && K.secili.has(o.kayit));
    const dosyalar = new Set(secilen.flatMap((o) => o.degisiklikler.map((d) => anahtar(K.bulgu.kayitlar[o.kayit].belge, d.dosya))));
    const kaydetB = dugme(dosyalar.size ? `Seçilenleri kaydet (${dosyalar.size} dosya)` : 'Seçilenleri kaydet', 'btn btn-primary', 'Seçili değişiklikleri belgelerin dosyalarına yaz, makineyi yeniden denetle');
    kaydetB.disabled = !dosyalar.size || K.mesgul;
    kaydetB.addEventListener('click', () => onerileriKaydet());
    eylem.appendChild(kaydetB);
    a.appendChild(eylem);
  }

  /** Değerin sahibi olan belgenin değeri (kabuk/denetim-cekirdek.js > SAHIPLER; tek seçenekse) belgeler okununca seçili
      gelir. Yalnız önerilir: kayıt yine "Seçilenleri kaydet" ile, önce / sonra görülerek yapılır. */
  function sahibiSec() {
    if (!K || !K.bulgu || K.secim || !yuklendi()) return;
    const secenekler = Z.secenekler(K.bulgu, { seri: K.ortam.seri });
    const i = secenekler.findIndex((s) => s.sahip);
    if (i >= 0) sec({ i, deger: secenekler[i].deger }, false, true);
  }

  /** Seçilen değer: öneriler yeniden hesaplanır; başta seçili gelenler işaretlenir. sessiz: odak değişmez */
  function sec(secim, yazarken, sessiz) {
    K.secim = secim;
    K.oneriler = secim.deger ? Z.oneriler(K.bulgu, secim.deger, metinOku) : [];
    K.secili = new Set(K.oneriler.filter((o) => o.durum === 'hazir' && o.varsayilan && K.ortam.yazimYeri(K.bulgu.kayitlar[o.kayit].belge).yer).map((o) => o.kayit));
    K.durum = null;
    if (sessiz) {
      altCiz();
      return;
    }
    if (yazarken) {
      // Yazılan kutuda odak kalır: yalnız öneriler ve düğme yenilenir
      const odak = document.activeElement;
      const konum = odak && odak.selectionStart;
      altCiz();
      const g = K.alt.querySelector('.kr-ozel input');
      if (g && odak && odak.tagName === 'INPUT') { g.focus(); try { g.setSelectionRange(konum, konum); } catch (e) { /* yok */ } }
    } else {
      altCiz();
      const b = K.alt.querySelector('.kr-secenek.secili');
      if (b) b.focus({ preventScroll: true });
    }
    odakKoru();
  }

  function onerileriCiz() {
    const kap = el('div', 'kr-oneriler');
    if (!K.secim.deger) {
      kap.appendChild(el('p', 'kr-neden', 'Yazılan değer okunamadı.'));
      return kap;
    }
    const gosterilen = K.oneriler.filter((o) => o.durum !== 'ayni');
    if (!gosterilen.length) {
      kap.appendChild(el('p', 'kr-neden', 'Bütün belgeler zaten bu değeri yazıyor.'));
      return kap;
    }
    for (const o of gosterilen) kap.appendChild(oneriKarti(o));
    return kap;
  }

  function oneriKarti(o) {
    const k = K.bulgu.kayitlar[o.kayit];
    const yer = K.ortam.yazimYeri(k.belge);
    const hazir = o.durum === 'hazir' && !!yer.yer;
    const kart = el('div', `kr-oneri ${hazir ? 'hazir' : 'elle'}`);
    const bas = el('label', 'kr-oneri-bas');
    if (hazir) {
      const c = el('input');
      c.type = 'checkbox';
      c.checked = K.secili.has(o.kayit);
      c.addEventListener('change', () => { if (c.checked) K.secili.add(o.kayit); else K.secili.delete(o.kayit); altCiz(); });
      bas.appendChild(c);
    }
    bas.appendChild(simge(K.ortam.uygulama(k.belge), 16));
    bas.appendChild(el('b', '', K.ortam.belgeAdi(k.belge)));
    bas.appendChild(el('span', 'kr-oneri-yer', k.yer || ''));
    if (hazir) bas.appendChild(el('em', 'kr-nereye', yer.yer === 'klasor' ? 'klasöre yazılır' : 'GitHub\'a yazılır'));
    kart.appendChild(bas);
    if (!hazir) {
      const neden = o.durum === 'hazir' ? `Yazılamaz: ${yer.neden}.` : o.neden;
      const p = el('p', 'kr-neden', neden);
      kart.appendChild(p);
      if (k.kaynak && k.kaynak.dosya && metinOku(k.belge, k.kaynak.dosya) != null) {
        const d = dugme('Kaynağı düzenle', 'btn btn-sm');
        d.addEventListener('click', () => { kaynagaGit(o.kayit, true); });
        kart.appendChild(d);
      }
      return kart;
    }
    if (o.neden) kart.appendChild(el('p', 'kr-neden', o.neden));
    for (const d of o.degisiklikler) kart.appendChild(degisimSatiri(k, d));
    return kart;
  }

  /** Değişikliğin satırı: eski (silinen) ve yeni (düzenlenebilir) */
  function degisimSatiri(k, d) {
    const metin = metinOku(k.belge, d.dosya) || '';
    const baslar = Z.satirBaslari(metin);
    const a = Z.satirAraligi(metin, d.satir, baslar);
    const satir = a ? metin.slice(a.bas, a.son) : '';
    const ic = a ? d.bas - a.bas : 0;
    // JSON metin değeri: tırnaksız, yalnız değişen kısım gösterilir
    let once = satir.slice(0, ic);
    let sonra = satir.slice(ic + (d.son - d.bas));
    let eski = d.eski;
    let yeni = d.duzenlenen !== undefined ? d.duzenlenen : d.yeni;
    let kodla = (v) => v;
    if (d.jsonMetin) {
      const e = JSON.parse(d.eski);
      const y = JSON.parse(d.yeni);
      let p = 0;
      while (p < e.length && p < y.length && e[p] === y[p]) p += 1;
      let s = 0;
      while (s < e.length - p && s < y.length - p && e[e.length - 1 - s] === y[y.length - 1 - s]) s += 1;
      const onEk = y.slice(0, p);
      const sonEk = y.slice(y.length - s);
      once += `"${onEk}`;
      sonra = `${sonEk}"${sonra}`;
      eski = e.slice(p, e.length - s);
      yeni = d.duzenlenen !== undefined ? d.duzenlenen : y.slice(p, y.length - s);
      kodla = (v) => JSON.stringify(onEk + v + sonEk);
    }
    const kirp = (s, sondan) => { const v = veriKisalt(s); return v.length > 70 ? (sondan ? `…${v.slice(-70)}` : `${v.slice(0, 70)}…`) : v; };
    const r = el('div', 'kr-degisim');
    r.appendChild(el('span', 'kr-konum', `${dosyaAdi(d.dosya)} · satır ${d.satir}${d.ek ? ' · özet alanı' : ''}${d.kod ? ` · ${d.kod}` : ''}${d.yakin ? ' · en yakın değer' : ''}`));
    const eskiEl = el('code', 'kr-eski');
    eskiEl.append(document.createTextNode(kirp(once.trimStart(), true)), el('del', '', eski), document.createTextNode(kirp(sonra, false)));
    const yeniEl = el('code', 'kr-yeni');
    const g = el('input');
    g.type = 'text';
    g.value = yeni;
    g.spellcheck = false;
    g.size = Math.max(4, Math.min(48, String(yeni).length + 2));
    g.setAttribute('aria-label', `${dosyaAdi(d.dosya)} satır ${d.satir}: yeni değer`);
    g.addEventListener('input', () => {
      d.duzenlenen = g.value;
      d.yeniKod = kodla(g.value);
      g.size = Math.max(4, Math.min(48, g.value.length + 2));
    });
    yeniEl.append(document.createTextNode(kirp(once.trimStart(), true)), g, document.createTextNode(kirp(sonra, false)));
    r.append(eskiEl, yeniEl);
    return r;
  }

  /** Kaydın dosyasını bölmede gösterir (gerekirse sola alır); duzenle: kaynak düzenlemeye açılır */
  function kaynagaGit(kayit, duzenleAc) {
    if (K.sol !== kayit && K.sag !== kayit) {
      if (K.sag === null) K.sag = K.sol;
      K.sol = kayit;
    }
    const taraf = K.sol === kayit ? 'sol' : 'sag';
    K.duzen = null;
    govdeCiz();
    if (duzenleAc) duzenle(taraf);
  }

  /* ─── Kaydetme ──────────────────────────────────────────── */

  function durumYaz(metin, tur) {
    if (!K) return;
    K.durum = metin ? { metin, tur: tur || 'bilgi' } : null;
    const d = K.alt.querySelector('.kr-durum');
    if (d) { d.textContent = metin || ''; d.className = `kr-durum ${tur || ''}`; }
  }
  function durumEl() {
    const d = el('span', `kr-durum ${K.durum ? K.durum.tur : ''}`, K.durum ? K.durum.metin : '');
    d.setAttribute('role', 'status');
    return d;
  }

  function onerileriKaydet() {
    if (!K || K.mesgul) return;
    const gruplar = new Map();
    for (const o of K.oneriler) {
      if (o.durum !== 'hazir' || !K.secili.has(o.kayit)) continue;
      const k = K.bulgu.kayitlar[o.kayit];
      for (const d of o.degisiklikler) {
        const a = anahtar(k.belge, d.dosya);
        if (!gruplar.has(a)) gruplar.set(a, { id: k.belge, dosya: d.dosya, liste: [] });
        gruplar.get(a).liste.push(Object.assign({}, d, { yeni: d.yeniKod !== undefined ? d.yeniKod : d.yeni }));
      }
    }
    const isler = [];
    try {
      for (const [a, g] of gruplar) {
        const eski = K.metinler.get(a);
        if (eski == null) throw new Error(`${dosyaAdi(g.dosya)} okunamadı`);
        const yeni = Z.uygula(eski, g.liste, { json: jsonDosyasi(g.dosya) });
        const baslar = Z.satirBaslari(yeni);
        // Değişen satırlar (yeni metinde): sondan başa uygulandığı için kayma hesabı gerekir
        let kayma = 0;
        const satirlar = [];
        for (const d of g.liste.slice().sort((x, y) => x.bas - y.bas)) {
          satirlar.push(Z.satirNo(baslar, d.bas + kayma));
          kayma += d.yeni.length - (d.son - d.bas);
        }
        isler.push({ id: g.id, dosya: g.dosya, eski, yeni, satirlar });
      }
    } catch (e) {
      durumYaz(`Kaydedilmedi: ${e.message}`, 'hata');
      return;
    }
    const secilen = K.oneriler.filter((o) => o.durum === 'hazir' && K.secili.has(o.kayit));
    const deger = K.secim && K.secim.deger ? Z.degerYazisi(K.bulgu.konu, K.secim.deger) : '';
    kaydet(isler, deger ? `doğru değer: ${deger}` : '', secilen.length);
  }

  /**
   * Dosyaları yazar, makineyi yeniden denetler. isler: [{ id, dosya, eski, yeni, satirlar }]. Döner: başarılı mı
   * (yazma izni tıklamayla birlikte istenir: ilk iş)
   */
  async function kaydet(isler, aciklama) {
    if (!K || K.mesgul || !isler.length) return false;
    const ortam = K.ortam;
    const bulgu = K.bulgu;
    K.mesgul = true;
    ciz();
    durumYaz('Kaydediliyor…');
    const yazilan = [];
    try {
      await ortam.yazmaIzni(isler.map((x) => x.id));
      for (const is of isler) {
        durumYaz(`Kaydediliyor: ${dosyaAdi(is.dosya)}…`);
        const mesaj = `Düzeltme: ${is.dosya} — ${bulgu.baslik}${aciklama ? ` (${aciklama})` : ''} · DOCX tutarlılık denetimi`;
        await ortam.yaz(is.id, is.dosya, is.yeni, is.eski, mesaj);
        yazilan.push(is);
        if (K && K.ortam === ortam) K.metinler.set(anahtar(is.id, is.dosya), is.yeni);
      }
    } catch (e) {
      if (K && K.ortam === ortam) {
        K.mesgul = false;
        ciz();
        durumYaz(`${yazilan.length ? `${yazilan.length} dosya kaydedildi; ` : ''}${dosyaAdi((isler[yazilan.length] || {}).dosya)} kaydedilmedi: ${e.message || e}`, 'hata');
        if (yazilan.length) yeniden(bulgu, yazilan, ortam).catch(() => {});
      }
      return false;
    }
    if (!K || K.ortam !== ortam) return true;
    durumYaz(`${yazilan.length} dosya kaydedildi · makine yeniden denetleniyor…`, 'tamam');
    await yeniden(bulgu, yazilan, ortam);
    return true;
  }

  /** Kayıttan sonra: denetim yeniden yapılır; bulgu düzeldiyse "düzeldi" gösterilir, sürüyorsa güncel hâli */
  async function yeniden(eskiBulgu, yazilan, ortam) {
    let bulgular;
    try {
      bulgular = await ortam.yenidenDenetle();
    } catch (e) {
      if (K && K.ortam === ortam) { K.mesgul = false; ciz(); durumYaz(`Kaydedildi; denetim yenilenemedi: ${e.message || e}`, 'hata'); }
      return;
    }
    if (!K || K.ortam !== ortam) return;
    K.mesgul = false;
    // Okunan metinler atılır: belgeler yeniden okunur (yazılanlar elde)
    const yeni = new Map();
    for (const is of yazilan) yeni.set(anahtar(is.id, is.dosya), is.yeni);
    K.metinler = yeni;
    K.okuma = new Map();
    K.bulgular = bulgular;
    const belgeler = (g) => g.kayitlar.map((k) => anaBelge(k.belge)).sort().join(',');
    const ayni = bulgular.findIndex((g) => g.konu === eskiBulgu.konu && g.baslik === eskiBulgu.baslik && (!eskiBulgu.icBelge || belgeler(g) === belgeler(eskiBulgu)));
    const ozet = `${yazilan.length} dosya kaydedildi: ${yazilan.map((x) => dosyaAdi(x.dosya)).join(', ')}`;
    if (ayni >= 0) {
      const sol = K.bulgu && K.bulgu.kayitlar[K.sol];
      const odak = sol ? bulgular[ayni].kayitlar.findIndex((k) => k.belge === sol.belge && k.yer === sol.yer) : -1;
      git(ayni, odak >= 0 ? odak : undefined);
      durumYaz(`${ozet}. Bulgu sürüyor: kalan farklar yukarıda.`, 'uyari');
      return;
    }
    // Düzeldi: aynı belgelerde değişen satırlar gösterilir; aynı sıradaki bulgu artık bir sonrakidir
    const satirlar = new Map();
    for (const is of yazilan) satirlar.set(anahtar(is.id, is.dosya), is.satirlar || []);
    K.duzeldi = { baslik: eskiBulgu.baslik, metin: `${ozet}. Makine yeniden denetlendi, bu bulgu artık yok.`, kayitlar: eskiBulgu.kayitlar, satirlar };
    // Bölmelerde değişen dosyalar gösterilir
    const kayitlar = eskiBulgu.kayitlar;
    const degisen = kayitlar.map((k, i) => i).filter((i) => kayitlar[i].kaynak && satirlar.has(anahtar(kayitlar[i].belge, kayitlar[i].kaynak.dosya)));
    if (degisen.length) {
      K.sol = degisen[0];
      K.sag = degisen.find((i) => anahtar(kayitlar[i].belge, kayitlar[i].kaynak.dosya) !== anahtar(kayitlar[degisen[0]].belge, kayitlar[degisen[0]].kaynak.dosya)) ?? null;
    }
    K.sira = Math.min(K.sira, bulgular.length);
    K.secim = null;
    K.oneriler = [];
    K.duzen = null;
    K.durum = { metin: '', tur: 'tamam' };
    ciz();
    // Düzelen dosyalar yeniden okunur (yazılan metin elde; öbürleri gerekmez)
  }

  /* ─── Klavye ────────────────────────────────────────────── */

  function tus(e) {
    if (!K) return;
    const yazim = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT');
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && !e.altKey && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      const bolme = e.target.closest && e.target.closest('.kr-bolme');
      duzenle((bolme && bolme.dataset.taraf) || K.odakTaraf || 'sol');
      return;
    }
    if (ctrl && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (K.duzen) duzenKaydet();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (K.duzen) duzenBitir();
      else kapat();
      return;
    }
    if (yazim || ctrl || e.altKey) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); gez(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); gez(1); }
  }

  window.DocxKarsilastir = { ac, kapat: () => kapat(), acik: () => !!K };
})();
