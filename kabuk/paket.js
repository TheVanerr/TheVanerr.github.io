/* Standart paketi makineye tanımlama: makine sayfasındaki "Standart paketi tanımla" düğmesi ve penceresi.
   Paket, docx-veri'de hazır duran belge setidir (kabuk/makine-cekirdek.js > PAKET); kurallar kabuk/paket-cekirdek.js.
   - ac(seri): tek soru sevk tarihidir. Makinede olmayan belgeler paketten makinenin kimliğiyle kopyalanır; LVD ölçümleri
     KaliteX kalite formundan, CE beyanı ve garanti belgesi sevk tarihinden yazılır. Makinede olan belgeye dokunulmaz.
   - sonuclariAl(m): LVD testi paketten sonra yapıldıysa ölçümler rapora ve risk analizine sonradan alınır.
   Hepsi tek commit'te yazılır (GitHub Git Data API: ağaç → commit → dal): yarım kalmış belge seti olmaz. Kılavuz da depoya
   yazılır; bilgisayardaki DocumentX klasörüne guncelle.cmd ile iner.
   Kalite formu: Google ile giriş yapıldıysa KaliteX'ten (ölçüm fotoğraflarıyla), yapılmadıysa docx-veri'deki günlük kopyasından.
   Depo, liste ve bildirim işleri kabuk/makine.js'in yardımcılarıyla (baglan). Test modunda yazma test sunucusunun deneme
   ucuna gider: belgeler yalnız o oturumda görünür. */
(() => {
  'use strict';

  const C = window.DocxMakineCekirdek;
  const P = window.DocxPaketCekirdek;
  const W = window.WxKayit;
  const RAX = P.KLASORLER.lvd.uygulama;
  const WX = 'warrantyx';
  const UYGULAMALAR = [...new Set([...Object.values(P.KLASORLER).map((k) => k.uygulama), WX])];
  let Y = null; // kabuk/makine.js > DocxPaket.baglan

  const el = (etiket, sinif, metin) => {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin !== undefined) e.textContent = metin;
    return e;
  };
  const dugme = (sinif, metin, is) => {
    const d = el('button', sinif, metin);
    d.type = 'button';
    d.addEventListener('click', is);
    return d;
  };
  const hataYazi = (e) => (e && (e.message || e.name)) || String(e);
  const kodla = (yol) => yol.split('/').map(encodeURIComponent).join('/');
  const jsonCoz = (metin) => { try { return JSON.parse(metin); } catch (e) { return null; } };
  const klasoru = (yol) => yol.replace(/\/[^/]+$/, '');

  /* ─── Depo: bir kayıttaki klasörler ve dosyalar ────────── */

  const PARCA = 80; // bir ağaç isteğindeki dosya: çok dosyalı istek GitHub'ın süre sınırına takılmasın
  const EN_DENEME = 4; // yazarken depoya başka kayıt gelirse yeniden

  function depo() {
    const d = Y.ortakDepo();
    if (!d) throw new Error('GitHub anahtarı yok (ana ekran > Veri bağlantısı)');
    return d;
  }

  /** Dalın son kaydı { dal, sha, agac } */
  async function sonKayit(dep) {
    const kok = Y.depoKoku(dep);
    if (!dep.dal) dep.dal = (await Y.gh(kok, dep.token)).default_branch || 'main';
    const r = await Y.gh(`${kok}/git/ref/heads/${encodeURIComponent(dep.dal)}`, dep.token);
    const c = await Y.gh(`${kok}/git/commits/${r.object.sha}`, dep.token, false, true);
    return { dal: dep.dal, sha: c.sha, agac: c.tree.sha };
  }

  /** Klasörün o kayıttaki içeriği: Map yol (klasöre göre) → kimlik; klasör yoksa boş. altlar: yalnız içindeki klasörler,
      yoksa alt klasörlerdekilerle birlikte bütün dosyalar */
  async function klasor(dep, kayit, yol, altlar) {
    const v = await Y.sinirli(() => Y.gh(`${Y.depoKoku(dep)}/git/trees/${kayit}:${kodla(yol)}${altlar ? '' : '?recursive=1'}`, dep.token, true));
    if (v && v.truncated) throw new Error(`${yol} klasörünün listesi eksik geldi`);
    return new Map(((v && v.tree) || []).filter((e) => e.type === (altlar ? 'tree' : 'blob')).map((e) => [e.path, e.sha]));
  }

  const metinler = new Map(); // dosya kimliği → Promise<metin>: pencere açıkken önden okunur
  function metinOku(dep, sha) {
    if (!metinler.has(sha)) {
      const p = Y.sinirli(() => Y.depoBayt(dep, sha)).then((b) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b));
      p.catch(() => metinler.delete(sha));
      metinler.set(sha, p);
    }
    return metinler.get(sha);
  }

  /** Depoda duran belgeler: { listeler: Map uygulama → klasor(), turler: Set makinenin belge türleri }. Kılavuz projesi
      klasörünün adıyla tanınır, dosyaları listelenmez */
  async function depodakiler(dep, kayit, seri) {
    const listeler = new Map();
    const turler = new Set();
    await Promise.all(UYGULAMALAR.map(async (u) => {
      const { kok } = P.KLASORLER.kilavuz;
      const kilavuz = u === P.KLASORLER.kilavuz.uygulama;
      const l = await klasor(dep, kayit, kilavuz ? `${u}/${kok.slice(0, -1)}` : u, kilavuz);
      listeler.set(u, l);
      for (const yol of l.keys()) {
        const e = C.eslestir(u, kilavuz ? `${kok}${yol}/` : yol);
        if (e && e.seri === seri) turler.add(e.tur);
      }
    }));
    return { listeler, turler };
  }

  /**
   * Tek commit. hazirla(kayıt) → { dosyalar: Map yol (depo köküne göre) → { metin } | { sha }, mesaj }; depo arada
   * değişirse o yeni kayda göre yeniden hazırlanır. Yol zaten varsa üzerine yazılır: engeli hazirla koyar.
   */
  async function kaydet(dep, hazirla) {
    const kok = Y.depoKoku(dep);
    for (let deneme = 1; ; deneme += 1) {
      const bas = await sonKayit(dep);
      const { dosyalar, mesaj } = await hazirla(bas.sha);
      const satirlar = [...dosyalar].map(([yol, d]) => Object.assign({ path: yol, mode: '100644', type: 'blob' }, d.sha ? { sha: d.sha } : { content: d.metin }));
      let agac = bas.agac;
      for (let i = 0; i < satirlar.length; i += PARCA) {
        agac = (await Y.yaz(dep, `${kok}/git/trees`, 'POST', { base_tree: agac, tree: satirlar.slice(i, i + PARCA) })).sha;
      }
      const c = await Y.yaz(dep, `${kok}/git/commits`, 'POST', { message: mesaj, tree: agac, parents: [bas.sha] });
      try {
        await Y.yaz(dep, `${kok}/git/refs/heads/${encodeURIComponent(bas.dal)}`, 'PATCH', { sha: c.sha, force: false });
        return;
      } catch (e) {
        if (!e.degisti || deneme === EN_DENEME) throw e;
      }
    }
  }

  /* ─── Paketin dosyaları ────────────────────────────────── */

  /** İstenen türlerin dosyaları: [{ tur, uygulama, yol (uygulama klasörüne göre), sha, metin (resimde yok) }] */
  async function paketOku(dep, kayit, p, turler, ilerle) {
    const out = [];
    await Promise.all(p.belgeler.filter((b) => turler.includes(b.tur) && P.KLASORLER[b.tur]).map(async (b) => {
      const { uygulama, kok } = P.KLASORLER[b.tur];
      const l = await klasor(dep, kayit, `${uygulama}/${kok}${b.ad}`);
      if (!l.size) throw new Error(`Paketin klasörü depoda yok: ${uygulama}/${kok}${b.ad}`);
      for (const [yol, sha] of l) out.push({ tur: b.tur, uygulama, yol: `${kok}${b.ad}/${yol}`, sha });
    }));
    const okunacak = out.filter((d) => P.metinMi(d.yol));
    let n = 0;
    await Promise.all(okunacak.map(async (d) => {
      d.metin = await metinOku(dep, d.sha);
      n += 1;
      if (ilerle) ilerle(n, okunacak.length);
    }));
    return out;
  }

  /* ─── Kalite formu (KaliteX) ───────────────────────────── */

  const googleAcik = () => !!window.DocxGoogle && window.DocxGoogle.durum().acik;

  /** Makinenin kalite formu; yoksa null */
  async function formOku(dep, seri) {
    if (googleAcik()) {
      try {
        const r = await window.DocxGoogle.kaliteOku(`/rest/v1/kf_forms?select=id,name,saved_at,updated_at,data&name=like.*${seri}*`);
        const f = P.sonForm((await r.json()).map(P.formCoz).filter((x) => x && x.seri === seri));
        if (f) return f;
      } catch (e) { console.warn('KaliteX formu hesaptan okunamadı, günlük kopyasına bakılıyor:', e); }
    }
    const oku = async (yol) => jsonCoz(await Y.sinirli(() => Y.ghHam(`${Y.depoKoku(dep)}/contents/kalitex/${kodla(yol)}`, dep.token)));
    const formlar = await Promise.all(P.arsivdekiFormlar(await oku('durum/arsiv.json'), seri).map((id) => oku(`veri/formlar/${id}.json`)));
    return P.sonForm(formlar.map(P.formCoz));
  }

  async function ekranPayi(resim) {
    const bmp = await createImageBitmap(resim);
    const cv = document.createElement('canvas');
    cv.width = 160;
    cv.height = Math.max(1, Math.round((bmp.height * 160) / bmp.width));
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    if (bmp.close) bmp.close();
    return P.ekranPayi(g.getImageData(0, 0, cv.width, cv.height).data);
  }

  /** Her ölçümün test cihazı ekranını gösteren fotoğrafı depoya konur: Map kod → { at, dosya, sha }. Google ile giriş
      yapılmadıysa boş; inmeyen fotoğraf atlanır (hücresi boş kalır, sonradan alınabilir) */
  async function fotograflar(dep, form, istenen, ilerle) {
    const out = new Map();
    if (!googleAcik()) return out;
    let n = 0;
    await Promise.all(istenen.map((o) => Y.sinirli(async () => {
      try {
        const l = await Promise.all(form.fotolar.get(o.kod).map(async (f) => {
          const resim = await (await window.DocxGoogle.kaliteOku(`/storage/v1/object/authenticated/kf-photos/${kodla(f.path)}`)).blob();
          return { at: f.at, resim, pay: await ekranPayi(resim) };
        }));
        const s = l.reduce((a, b) => (b.pay > a.pay ? b : a));
        const icerik = Y.base64(new Uint8Array(await s.resim.arrayBuffer()));
        const { sha } = await Y.yaz(dep, `${Y.depoKoku(dep)}/git/blobs`, 'POST', { content: icerik, encoding: 'base64' });
        out.set(o.kod, { at: s.at, dosya: `olcum/${o.dosya}.jpg`, sha });
      } catch (e) { console.warn(`${o.kod} fotoğrafı alınamadı:`, e); }
      n += 1;
      ilerle(`Ölçüm fotoğrafları alınıyor… ${n} / ${istenen.length}`);
    })));
    return out;
  }

  /** Formdan istenen ölçümler: LVD raporunda satırı olanlar (makinenin raporu, henüz yoksa paketinki) */
  async function istenenOlcumler(m, p) {
    const lvd = [...m.belgeler, ...(p ? p.belgeler : [])].find((b) => b.tur === 'lvd');
    return P.raporOlcumleri(lvd ? await Y.oku(lvd, lvd.dosyalar[0].yol) : '');
  }

  /** Rapora yazılacak sonuçlar { form, foto, olcum }; ölçümler formda tamam değilse null */
  async function sonucHazirla(dep, form, istenen, ilerle) {
    if (!P.olcumDurumu(form, istenen).hazir) return null;
    const foto = await fotograflar(dep, form, istenen, ilerle);
    return { form, foto, olcum: P.olcumler(form, foto, istenen) };
  }

  /** Sonuçlar raporlara yazılır, dosyalar'a eklenir; fotoğraf yalnız raporun şimdi gösterdiği klasöre konur.
      raporlar: Map yol (rax klasörüne göre) → metin */
  function sonuclariEkle(dosyalar, raporlar, s) {
    for (const [yol, metin] of P.sonuclariYaz(raporlar, s.form, s.olcum)) {
      dosyalar.set(`${RAX}/${yol}`, { metin });
      const eski = raporlar.get(yol);
      for (const f of s.foto.values()) if (metin.includes(f.dosya) && !eski.includes(f.dosya)) dosyalar.set(`${RAX}/${klasoru(yol)}/${f.dosya}`, { sha: f.sha });
    }
  }

  /* ─── Tanımlama ────────────────────────────────────────── */

  const turAdlari = (turler) => turler.map((t) => C.TUR.get(t).ad).join(', ');

  /** is: { m, p, turler, kimlik, sevk, form, istenen, ilerle } */
  async function tanimla(dep, is) {
    const { m, p, turler, sevk } = is;
    const sonuc = turler.includes('lvd') || turler.includes('risk') ? await sonucHazirla(dep, is.form, is.istenen, is.ilerle) : null;
    is.ilerle('Belgeler hazırlanıyor…');
    await kaydet(dep, async (kayit) => {
      const an = new Date().toISOString();
      // Liste eskiyse (başka cihaz bu arada belge eklediyse) depodakinin üzerine yazılmaz, ikinci belge açılmaz
      const { listeler, turler: depoda } = await depodakiler(dep, kayit, m.seri);
      const eklenmis = turler.filter((t) => depoda.has(t));
      if (eklenmis.length) throw new Error(`makineye bu arada belge eklenmiş (${turAdlari(eklenmis)}). Sayfayı yenileyip yeniden deneyin`);

      const kayitSha = (await klasor(dep, kayit, 'docx/makineler')).get(`${m.seri}.json`);
      const kimlik = (kayitSha && C.kayitCoz(jsonCoz(await metinOku(dep, kayitSha)), m.seri)) || is.kimlik;
      const K = P.kaynakKimlik(p);
      const H = P.hedefKimlik(kimlik, sevk, W.bugun());
      const risk = turler.includes('risk') ? null : m.belgeler.find((b) => b.tur === 'risk');

      const dosyalar = new Map();
      const raporlar = new Map();
      for (const d of await paketOku(dep, kayit, p, turler)) {
        const yol = P.yolCevir(d.yol, K, H);
        const metin = d.metin === undefined ? undefined : P.cevir(d.tur, d.yol, d.metin, K, H, an, risk ? klasoru(risk.dosyalar[0].yol) : '');
        const iz = P.yolKalintisi(yol, K) || (metin === undefined ? '' : P.kalinti(metin, K, H, d.tur));
        if (iz) throw new Error(`paketin "${d.yol}" dosyasında "${iz}" değiştirilemedi`);
        dosyalar.set(`${d.uygulama}/${yol}`, metin === undefined ? { sha: d.sha } : { metin });
        if (d.uygulama === RAX && P.SONUC_DOSYASI.test(yol)) raporlar.set(yol, metin);
      }
      if (sonuc) sonuclariEkle(dosyalar, raporlar, sonuc);

      const wx = listeler.get(WX);
      if (turler.includes('ce')) {
        const belgeler = await Promise.all([...wx].filter(([yol]) => W.ceYoluMu(yol)).map(async ([, sha]) => jsonCoz(await metinOku(dep, sha))));
        const b = P.ceBelgesi(H, p.paket, belgeler.filter(Boolean), [...wx.keys()].filter(W.imzaYoluMu).map(W.imzaAdi), an);
        dosyalar.set(`${WX}/${b.yol}`, { metin: b.metin });
      }
      if (turler.includes('garanti')) {
        const b = P.garantiBelgesi(H, an);
        dosyalar.set(`${WX}/${b.yol}`, { metin: b.metin });
      }
      const cakisan = [...listeler].flatMap(([u, l]) => [...l.keys()].map((yol) => `${u}/${yol}`)).find((yol) => dosyalar.has(yol));
      if (cakisan) throw new Error(`depoda bu dosya zaten var: ${cakisan}`);

      const b = P.makineKaydi(kimlik, H, p.seri, an);
      dosyalar.set(`docx/${b.yol}`, { metin: b.metin });
      is.ilerle('Depoya yazılıyor…');
      return { dosyalar, mesaj: `docx: ${m.seri} standart paket ${p.paket.ad} tanımlandı (${turler.length} belge)` };
    });
    is.ilerle('Makine sayfası yenileniyor…');
    await Y.yazildi(m.seri);
  }

  /* ─── Pencere ──────────────────────────────────────────── */

  let pen = null;

  async function ac(seri) {
    const okunamayan = Y.okunamayan();
    if (okunamayan.length) {
      Y.bildir(`${okunamayan.join(', ')} okunamadı: makinede hangi belgelerin olduğu bilinmiyor. Sayfayı yenileyip yeniden deneyin.`);
      return;
    }
    let dep;
    let kimlik;
    try {
      dep = depo();
      await Y.kilavuzlariOku(); // kılavuzlar bilgisayardaki klasörden listelenir, paketinki yalnız depoda olabilir
      kimlik = await Y.kimlik(seri);
    } catch (e) {
      Y.bildir(hataYazi(e));
      return;
    }
    // Belgelere müşterinin tam adı girer: yalnız kısa kodu biliniyorsa önce kaydı yazılır
    const eksik = P.kimlikEksigi(kimlik);
    if (eksik) {
      window.DocxKayit.ac(seri, () => ac(seri));
      Y.bildir(`${eksik} Yazıp kaydedin: paketin penceresi ardından açılır.`);
      return;
    }
    const m = Y.bul(seri);
    const p = m && uyan(m);
    if (pen || !p) return;

    const turler = P.eksikler(m, p);
    const bugun = W.bugun();
    let mesgul = false;
    let form = null; // Promise: [kalite formu, ondan istenen ölçümler]
    let testTarihi = ''; // formdaki LVD ölçümlerinin tarihi

    const bu = el('dialog', 'ky-pencere');
    pen = bu;
    const acik = () => pen === bu;
    bu.setAttribute('aria-labelledby', 'pkBaslik');
    const fr = el('form', 'ky-form');
    fr.noValidate = true;
    const bas = el('div', 'tp-bas');
    const baslik = el('h2', '', 'Standart paketi tanımla');
    baslik.id = 'pkBaslik';
    bas.append(baslik, el('p', 'tp-klasor', `${p.paket.ad} → ${P.klasorAdi(P.hedefKimlik(kimlik, bugun, bugun))}`));
    if (p.paket.anlatir) bas.appendChild(el('p', 'tp-aciklama', p.paket.anlatir));

    const alanlar = el('div', 'ky-alanlar');
    const alan = el('div', 'ky-alan');
    const etiket = el('label', '', 'Sevk tarihi');
    etiket.htmlFor = 'pkSevk';
    const sevk = el('input', 'ky-giris');
    sevk.id = 'pkSevk';
    sevk.type = 'date';
    sevk.value = kimlik.teslim || '';
    sevk.setAttribute('aria-describedby', 'pkSevkNot pkSevkHata');
    const not = el('p', 'ky-not');
    not.id = 'pkSevkNot';
    const hata = el('p', 'ky-hata');
    hata.id = 'pkSevkHata';
    hata.hidden = true;
    alan.append(etiket, sevk, not, hata);
    alanlar.appendChild(alan);
    const notYaz = () => {
      const erken = !!sevk.value && sevk.value < testTarihi;
      not.textContent = erken ? `LVD testi ${P.tarihTr(testTarihi)} tarihinde yapılmış; sevk tarihi ondan önce` : 'CE beyanı ve garanti belgesi bu tarihi taşır';
      not.classList.toggle('uyari', erken);
    };
    notYaz();

    const liste = el('ul', 'tp-liste');
    const olcumlu = ['lvd', 'risk'].find((t) => turler.includes(t));
    const olcumNotu = el('div', 'tp-not', 'Kalite formuna bakılıyor…');
    for (const t of P.paketTurleri(p)) {
      const eklenir = turler.includes(t);
      const li = el('li', 'tp-satir');
      const sol = el('div', 'tp-sol');
      sol.appendChild(el('strong', '', C.TUR.get(t).ad));
      li.append(sol, el('span', `tp-durum${eklenir ? '' : ' yok'}`, eklenir ? 'Eklenecek' : 'Makinede var, değişmez'));
      if (t === olcumlu) li.appendChild(olcumNotu);
      liste.appendChild(li);
    }

    const durum = el('p', 'ky-durum');
    durum.setAttribute('role', 'status');
    const durumYaz = (metin, sinif) => {
      durum.textContent = metin || '';
      durum.className = `ky-durum${sinif ? ` ${sinif}` : ''}`;
    };
    const alt = el('div', 'tp-alt');
    const birak = () => {
      bu.remove();
      if (acik()) pen = null;
    };
    const kapat = () => {
      if (acik()) bu.close();
      birak();
    };
    const vazgec = dugme('btn btn-sm', 'Vazgeç', kapat);
    const tamam = el('button', 'btn btn-sm btn-primary', 'Tanımla');
    tamam.type = 'submit';
    alt.append(el('span', 'tp-bosluk'), vazgec, tamam);
    fr.append(bas, alanlar, liste, durum, alt);
    bu.appendChild(fr);
    bu.addEventListener('close', birak);
    bu.addEventListener('cancel', (e) => { e.preventDefault(); if (!mesgul) kapat(); });
    const mesgulOl = (evet) => { mesgul = tamam.disabled = vazgec.disabled = sevk.disabled = evet; };

    const formuOku = () => {
      form = Promise.all(olcumlu ? [formOku(dep, seri), istenenOlcumler(m, p)] : [null, P.OLCUMLER]);
      form.then(([f, istenen]) => {
        const d = P.olcumDurumu(f, istenen);
        olcumNotu.textContent = !d.hazir ? `${d.metin}: rapor ölçümsüz eklenir, form tamamlanınca ölçümler bu sayfadan alınır`
          : `${d.metin}: rapora ve risk analizine yazılır${googleAcik() ? '' : ' (fotoğrafları için Google ile giriş gerekir)'}`;
        testTarihi = d.hazir ? P.olcumler(f, undefined, istenen).tarih : '';
        notYaz();
      }, (e) => { olcumNotu.textContent = `Kalite formu okunamadı: ${hataYazi(e)}`; });
    };

    sevk.addEventListener('input', () => { hata.hidden = true; sevk.removeAttribute('aria-invalid'); notYaz(); });
    fr.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (mesgul) return;
      if (!sevk.value) {
        hata.textContent = 'Sevk tarihini yazın.';
        hata.hidden = false;
        sevk.setAttribute('aria-invalid', 'true');
        sevk.focus();
        return;
      }
      mesgulOl(true);
      try {
        durumYaz('Kalite formuna bakılıyor…', 'soluk');
        const [f, istenen] = await form.catch(() => { formuOku(); return form; }); // ağ kesintisinde bir kez daha
        await tanimla(dep, { m, p, turler, kimlik, sevk: sevk.value, form: f, istenen, ilerle: (x) => durumYaz(x, 'soluk') });
        kapat();
        const olcumsuz = !!olcumlu && !P.olcumDurumu(f, istenen).hazir;
        Y.bildir(`${p.paket.ad} paketi tanımlandı: ${turler.length} belge eklendi.${olcumsuz ? ' LVD ölçümleri kalite formu tamamlanınca alınır.' : ''}`
          + `${Y.denemeMi() ? ' Test modu: belgeler yalnız bu oturumda görünür, depoya yazılmadı.' : ''}`, true);
      } catch (h) {
        mesgulOl(false);
        if (acik()) durumYaz(`Tanımlanamadı: ${hataYazi(h)}`, 'hata');
        else Y.bildir(`Paket tanımlanamadı: ${hataYazi(h)}`);
      }
    });

    document.body.appendChild(bu);
    bu.showModal();
    (sevk.value ? tamam : sevk).focus();
    formuOku();
    // Paketin dosyaları kullanıcı tarihi yazarken okunur: "Tanımla" beklemeden yazar (okunamazsa o zaman yeniden denenir)
    const onden = (metin, sinif) => { if (!mesgul && acik()) durumYaz(metin, sinif); };
    sonKayit(dep).then((k) => paketOku(dep, k.sha, p, turler, (n, t) => onden(n < t ? `Paket okunuyor… ${n} / ${t}` : '', 'soluk')))
      .catch((e) => onden(`Paket okunamadı: ${hataYazi(e)}`, 'hata'));
  }

  /* ─── Test sonuçlarının sonradan alınması ──────────────── */

  /** LVD raporunda ve risk analizinde boş kalan ölçümler, kontroller ve fotoğraflar formdan yazılır. Döner: bildirim metni */
  async function sonuclariAl(m, ilerle) {
    const dep = depo();
    ilerle('Kalite formuna bakılıyor…');
    const [form, istenen] = await Promise.all([formOku(dep, m.seri), istenenOlcumler(m)]);
    const s = await sonucHazirla(dep, form, istenen, ilerle);
    if (!s) throw new Error(P.olcumDurumu(form, istenen).metin);
    ilerle('Depoya yazılıyor…');
    await kaydet(dep, async (kayit) => {
      const dosyalar = new Map();
      const raporlar = new Map();
      await Promise.all(m.belgeler.filter((b) => b.tur === 'lvd' || b.tur === 'risk').map(async (b) => {
        const k = klasoru(b.dosyalar[0].yol);
        const l = [...await klasor(dep, kayit, `${RAX}/${k}`)].filter(([yol]) => !yol.includes('/') && P.SONUC_DOSYASI.test(yol));
        await Promise.all(l.map(async ([yol, sha]) => raporlar.set(`${k}/${yol}`, await metinOku(dep, sha))));
      }));
      sonuclariEkle(dosyalar, raporlar, s);
      if (!dosyalar.size) throw new Error('raporda formdan alınacak boş yer yok');
      return { dosyalar, mesaj: `rax: ${m.seri} LVD ölçümleri kalite formundan alındı` };
    });
    await Y.yazildi(m.seri);
    return `LVD ölçümleri kalite formundan alındı.${s.foto.size ? ` Ölçüm fotoğrafı: ${s.foto.size} / ${istenen.length}.` : ''}`;
  }

  /* ─── Makine sayfasındaki öğeler (kabuk/makine.js çizer) ── */

  /** Makineye uyan ve makinede olmayan belgesi bulunan paket; yoksa null */
  function uyan(m) {
    const p = P.paketBul(m.model, Y.paketler(), m.firma);
    return p && P.eksikler(m, p).length ? p : null;
  }

  /** "Standart paketi tanımla" düğmesi; makineye uyan paket yoksa null */
  function tanimlaDugmesi(m, sinif) {
    const p = uyan(m);
    if (!p) return null;
    const d = dugme(sinif, 'Standart paketi tanımla', () => ac(m.seri));
    d.dataset.k = 'paket';
    d.title = `${p.paket.ad} paketinden ${P.eksikler(m, p).length} belge eklenir; yalnız sevk tarihi sorulur`;
    return d;
  }

  /** Serisinin paketi var ama makineye uyan yoksa nedeni; yoksa '' */
  function uymayan(m) {
    const l = P.paketBul(m.model, Y.paketler(), m.firma) ? [] : P.serininPaketleri(m, Y.paketler());
    if (!l.length) return '';
    const adlar = l.map((p) => p.paket.ad).join(', ');
    return m.model ? `${m.model} için standart paket yok (olanlar: ${adlar}).`
      : `Modeli yazılmamış: makine kaydına yazılınca standart paketi tanımlanabilir (${adlar}).`;
  }

  const bosluklar = new Map(); // lvd.md'nin kimliği → { deger, foto }: rapor değişmedikçe yeniden okunmaz

  /** Paketi tanımlanmış makinede belgelerin üstündeki satır; LVD raporunda boş ölçüm ya da fotoğraf varsa alma düğmesiyle.
      Yoksa null */
  function serit(m) {
    if (!m.kayit || !m.kayit.paket) return null;
    const p = Y.paketler().find((x) => x.seri === m.kayit.paket);
    const kap = el('div', 'mk-paket');
    const yazi = `Standart paket: ${p && p.paket ? p.paket.ad : m.kayit.paket}${m.kayit.teslim ? ` · Sevk ${P.tarihTr(m.kayit.teslim)}` : ''}`;
    const metin = el('span', '', yazi);
    metin.setAttribute('role', 'status');
    kap.appendChild(metin);
    const lvd = m.belgeler.find((b) => b.tur === 'lvd');
    if (!lvd) return kap;
    const { yol, sha } = lvd.dosyalar[0];
    const goster = (bos) => {
      if (!bos.deger && !bos.foto) return;
      if (!bos.deger && !googleAcik()) {
        kap.appendChild(el('span', '', `Ölçüm fotoğrafı eksik (${bos.foto}): ana ekran > Veri bağlantısı'ndan Google ile giriş yapılınca buradan alınır`));
        return;
      }
      const d = dugme('btn btn-sm', bos.deger ? 'LVD ölçümlerini kalite formundan al' : 'Ölçüm fotoğraflarını kalite formundan al', async () => {
        d.disabled = true;
        try {
          Y.bildir(await sonuclariAl(m, (x) => { metin.textContent = x; }), true);
        } catch (e) {
          Y.bildir(`Alınamadı: ${hataYazi(e)}`);
        }
        metin.textContent = yazi;
        d.disabled = false;
      });
      d.dataset.k = 'olcum';
      kap.appendChild(d);
    };
    if (bosluklar.has(sha)) goster(bosluklar.get(sha));
    else {
      Y.oku(lvd, yol).then((x) => {
        const bos = P.bosOlcum(x || '');
        if (sha) bosluklar.set(sha, bos);
        goster(bos);
      }).catch(() => { /* rapor okunamadı: düğme görünmez */ });
    }
    return kap;
  }

  /* ─── Sipariş sayfasından açılan makine: doğrulama ve teslim tarihi ── */

  async function siparisAc(seri) {
    if (pen) return;
    let dep;
    let ilk;
    const yollar = { kayit: `docx/${C.kayitYolu(seri)}`, garanti: `${WX}/${W.belgeYolu(seri)}`, ce: `${WX}/${W.ceYolu(seri)}` };
    /** Dosyaların o kayıttaki hâli; bozuk dosyanın üstüne yazılmaz */
    const oku = async (kayit) => {
      const v = {};
      await Promise.all(Object.entries(yollar).map(async ([ad, yol]) => {
        const sha = (await klasor(dep, kayit, klasoru(yol))).get(yol.split('/').pop());
        v[ad] = sha ? jsonCoz(await metinOku(dep, sha)) : null;
        if (sha && !v[ad]) throw new Error(`dosya okunamadı: ${yol}`);
      }));
      if (!v.kayit) throw new Error('makine kaydı depoda yok');
      v.kayit = C.kayitCoz(v.kayit, seri);
      return v;
    };
    try {
      dep = depo();
      ilk = await oku((await sonKayit(dep)).sha);
    } catch (e) {
      Y.bildir(`Belgeler okunamadı: ${hataYazi(e)}`);
      return;
    }
    if (pen) return;
    const m = Y.bul(seri);
    const raporlu = !!m && ['lvd', 'risk'].every((t) => m.belgeler.some((b) => b.tur === t));
    let mesgul = false;

    const bu = el('dialog', 'ky-pencere');
    pen = bu;
    bu.setAttribute('aria-labelledby', 'spBaslik');
    const fr = el('form', 'ky-form');
    fr.noValidate = true;
    const bas = el('div', 'tp-bas');
    const baslik = el('h2', '', 'Siparişi doğrula');
    baslik.id = 'spBaslik';
    bas.append(baslik, el('p', 'tp-klasor', [seri, ilk.kayit.musteri, ilk.kayit.model].filter(Boolean).join(' · ')),
      el('p', 'tp-aciklama', 'Teslim tarihi makine kaydına, garanti belgesine ve CE belgesine yazılır.'));
    const alanlar = el('div', 'ky-alanlar');
    const alan = (ad, id, giris) => {
      const a = el('div', 'ky-alan');
      const e = el('label', '', ad);
      e.htmlFor = giris.id = id;
      a.append(e, giris);
      alanlar.appendChild(a);
      return giris;
    };
    const tarih = alan('Teslim tarihi', 'spTeslim', el('input', 'ky-giris'));
    tarih.type = 'date';
    tarih.value = (ilk.garanti && ilk.garanti.teslimTarihi) || ilk.kayit.teslim || '';
    const sure = alan('Garanti süresi', 'spGaranti', el('select', 'ky-giris'));
    for (const [deger, g] of Object.entries(W.GARANTI_SURELERI)) {
      const o = el('option', '', `${g.sayi} ${g.birim === 'ay' ? 'ay' : 'yıl'}`);
      o.value = deger;
      sure.appendChild(o);
    }
    sure.value = W.belgeNormalize(ilk.garanti).garantiSuresi;
    sure.disabled = !ilk.garanti;
    fr.append(bas, alanlar);
    let imzala = null;
    if (ilk.ce && !ilk.ce.imza) {
      const e = el('label', 'sp-imza');
      imzala = el('input');
      imzala.type = 'checkbox';
      imzala.checked = raporlu;
      e.append(imzala, el('span', '', `CE belgesini imzala${raporlu ? '' : ' (LVD raporu ya da risk analizi bu makinede henüz yok)'}`));
      fr.appendChild(e);
    }
    const durum = el('p', 'ky-durum');
    durum.setAttribute('role', 'status');
    const durumYaz = (x, sinif) => { durum.textContent = x; durum.className = `ky-durum ${sinif}`; };
    const kapat = () => { bu.close(); bu.remove(); if (pen === bu) pen = null; };
    const vazgec = dugme('btn btn-sm', 'Vazgeç', kapat);
    const tamam = el('button', 'btn btn-sm btn-primary', 'Doğrula ve kaydet');
    tamam.type = 'submit';
    const alt = el('div', 'tp-alt');
    alt.append(el('span', 'tp-bosluk'), vazgec, tamam);
    fr.append(durum, alt);
    bu.appendChild(fr);
    bu.addEventListener('cancel', (e) => { e.preventDefault(); if (!mesgul) kapat(); });
    fr.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (mesgul) return;
      if (!tarih.value) { durumYaz('Teslim tarihini yazın.', 'hata'); tarih.focus(); return; }
      mesgul = tamam.disabled = vazgec.disabled = true;
      durumYaz('Kaydediliyor…', 'soluk');
      try {
        await kaydet(dep, async (kayit) => {
          const v = await oku(kayit);
          let imza = '';
          if (imzala && imzala.checked && v.ce && !v.ce.imza) {
            const l = await klasor(dep, kayit, WX);
            const celer = await Promise.all([...l].filter(([yol]) => W.ceYoluMu(yol)).map(async ([, sha]) => jsonCoz(await metinOku(dep, sha))));
            imza = W.yeniCeImzasi(celer.filter((c) => c && c.imza), [...l.keys()].filter(W.imzaYoluMu).map(W.imzaAdi));
            if (!imza) throw new Error('depoda imza yok');
          }
          const garanti = v.garanti ? sure.value : '';
          const yeni = P.siparisDogrula(seri, v, { teslim: tarih.value, garanti, imza }, new Date().toISOString());
          return { dosyalar: new Map([...yeni].map(([yol, metin]) => [yol, { metin }])), mesaj: `docx: ${seri} siparişi doğrulandı, teslim ${P.tarihTr(tarih.value)}` };
        });
        await Y.yazildi(seri);
        kapat();
        Y.bildir(`Doğrulandı: teslim ${P.tarihTr(tarih.value)}, belgeler güncellendi.${Y.denemeMi() ? ' Test modu: depoya yazılmadı.' : ''}`, true);
      } catch (h) {
        mesgul = tamam.disabled = vazgec.disabled = false;
        durumYaz(`Kaydedilemedi: ${hataYazi(h)}`, 'hata');
      }
    });
    document.body.appendChild(bu);
    bu.showModal();
    tarih.focus();
  }

  /** Belgelerin üstündeki satır: sipariş sayfasından açılan makinede doğrulama düğmesi, standart paket bilgisi */
  function seritler(m) {
    const paketSatiri = serit(m);
    const durum = m.kayit && m.kayit.siparis;
    if (!durum) return paketSatiri;
    const kap = el('div', 'mk-paket');
    const bekliyor = durum === 'bekliyor';
    const d = dugme(`btn btn-sm${bekliyor ? ' btn-primary' : ''}`, bekliyor ? 'Doğrula' : 'Teslim tarihini değiştir', async () => {
      d.disabled = true;
      await siparisAc(m.seri);
      d.disabled = false;
    });
    d.dataset.k = 'siparis';
    kap.append(el('span', '', `Sipariş kaydı: ${bekliyor ? 'doğrulama bekliyor' : 'doğrulandı'}${m.kayit.teslim ? ` · Teslim ${P.tarihTr(m.kayit.teslim)}` : ''}`), d);
    if (paketSatiri) kap.appendChild(paketSatiri);
    return kap;
  }

  window.DocxPaket = { baglan: (y) => { Y = y; }, ac, uyan, tanimlaDugmesi, uymayan, serit: seritler };
})();
