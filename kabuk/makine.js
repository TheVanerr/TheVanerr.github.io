/* DOCX Makine sayfası (#makine): seri numarasına göre makineler (tablo ya da kartlar, kalan işe göre süzgeç); makineye
   tıklayınca sayfası (#makine/<seri>[/<sekme>]: Belgeler, Denetim, Künye, Teknik dosya, Kılavuz verisi), belgeye tıklayınca
   uygulaması o belgede açılır. Belgeler uygulamaların kendi verisinden toplanır:
   - BOMX, P&PX, ELECTRICX, LAYOUTX, WARRANTYX: bu tarayıcıdaki veritabanı (IndexedDB: uygulamanın bu cihazdaki kopyası,
     gönderilmemiş değişiklikler dahil) + uygulamanın bağlı olduğu GitHub deposu (uygulamanın kendi ayarındaki depo ve
     anahtarla, yalnız okuma: başka cihazda yapılan belgeler de görünür).
   - R&AX: GitHub deposu ya da bilgisayardaki klasör (uygulamanın seçtiği klasör; tarayıcı izin isteyebilir).
   - DocumentX: bilgisayardaki DocumentX klasörü (projects/ altındaki proje klasörleri; izin gerekebilir).
   Uygulamaların veritabanına yazılmaz; var olmayan veritabanı oluşturulmaz. Yol kuralları: kabuk/makine-cekirdek.js
   Makine kaydı (docx-veri/docx/makineler/<seri>.json; ekranı kabuk/kayit.js): makinenin kimliği tek yerde. Belge değildir;
   varsa başlıktaki model ve firma ondan gelir, denetime kimliğin sahibi olarak girer. Belgesi olmayan makine de listededir.
   Standart paket (makine-cekirdek > PAKET; penceresi kabuk/paket.js): standart makinenin hazır belge seti. Listede ve sayılarda
   yoktur; listenin altından kendi sayfası açılır (Belgeler, Denetim).
   Belgenin zamanı depodaki son kaydıdır (commit; degisimleriOku), gönderilmemiş değişiklik varsa onun zamanı. Ana ekran
   (kabuk/masa.js) aynı makineleri buradan okur, kendi taraması yoktur.
   Denetim sekmesi: belgeler aynı kaynaklardan okunur, belgeler arası çelişkiler madde madde sıralanır
   (kabuk/denetim-cekirdek.js, kabuk/denetim-belgeler.js). Bulguya tıklayınca karşılaştırma ekranı
   açılır (kabuk/karsilastir.js); kullanıcı onaylarsa düzeltme belgenin dosyasına yazılır: depoya bağlı uygulamada GitHub'a
   (dosya kimliğiyle, arada değişmişse yazılmaz; uygulama bir sonraki eşitlemede alır), klasörle çalışanda klasöre. */
(function () {
  'use strict';

  const C = window.DocxMakineCekirdek;
  const MC = window.DocxMasaCekirdek || null; // son değişiklik kuralları (ana ekranla ortak)
  const $ = (id) => document.getElementById(id);
  const DEPO_ESKIME_MS = 2 * 60 * 1000; // sayfaya dönüldüğünde depo en çok bu sıklıkla yeniden okunur
  const ZAMAN_ASIMI_MS = 30000;
  const ICERIK_SINIRI = 512 * 1024;

  /* eskiDepo: uygulamanın kendi veri deposu. tasindi: true olunca veri ortak depoda (ORTAK_DEPO/<uygulama>/);
     eski depoyu gösteren ayar oraya çevrilir (uygulamaların TASINMA ayarıyla aynı). */
  const ORTAK_DEPO = 'TheVanerr/docx-veri';
  const KAYNAKLAR = [
    { uygulama: 'bomx', ayar: 'bomx_ayarlar', vt: 'bomx-veri', eskiDepo: 'TheVanerr/bomx-veri', tasindi: true },
    { uygulama: 'ppx', ayar: 'ppx_ayarlar', vt: 'ppx-veri', eskiDepo: 'TheVanerr/ppx-veri', tasindi: true },
    { uygulama: 'rax', ayar: 'ra_ayarlar', klasor: { vt: 'risk-analizi', depo: 'kv', anahtar: 'root-handle' }, eskiDepo: 'TheVanerr/riskanalizix-veri', tasindi: true },
    { uygulama: 'electricx', ayar: 'electricx_ayarlar', vt: 'electricx-veri', eskiDepo: 'TheVanerr/electricx-veri', tasindi: true },
    { uygulama: 'layoutx', vt: 'layoutx-veri', metaAyar: 'db', eskiDepo: 'TheVanerr/layoutx-veri', tasindi: true },
    { uygulama: 'warrantyx', ayar: 'wx_ayarlar', vt: 'warrantyx-veri', eskiDepo: 'TheVanerr/warrantyx-veri', tasindi: true },
    { uygulama: 'documentx', klasor: { vt: 'documentx', depo: 'handles', anahtar: 'workspace' } },
    { uygulama: C.KAYIT.uygulama, kayit: true } // makine kayıtları: kabuğun kendi verisi, uygulaması yoktur
  ];
  const KAYNAK = new Map(KAYNAKLAR.map((k) => [k.uygulama, k]));

  const durumlar = new Map(KAYNAKLAR.map((k) => [k.uygulama, {
    yerel: null, // Map yol → { silindi, bekliyor, tabanli, zaman, icerik, kimlik } (bu cihaz) · null: yok
    uzak: null, // Map yol → { sha, boyut } (depo) · null: okunmadı
    uzakDepo: '',
    uzakZaman: 0,
    depo: '', // bağlı depo (kullanici/depo)
    ayar: null, // depo bağlantısı (depoAyari): denetim dosyaları buradan okur
    klasor: '', // 'var' | 'izin' | ''
    tutamak: null, // izin bekleyen klasör
    kok: null, // okunabilen klasörün veri kökü (DocumentX: projects/'in bulunduğu klasör)
    secilen: null, // uygulamanın seçtiği klasör (yazma izni bunun için istenir)
    hata: '',
    taramaNo: 0, // kaçıncı okunuş
    okunuyor: false
  }]));

  let kabuk = null; // { uygulamalar: Map id → { ad, simge }, belgeAc(id, ac) } — kabuk.js verir
  let makineler = [];
  let paketler = []; // standart paketler: makineyle aynı biçimde, tanımı paket alanında
  let taranmis = false;
  let tarama = null;
  let okumaSayisi = 0; // biten okuma (tara)
  let gorunen = null; // null: liste · '<seri>': makinenin belgeleri
  // gorunum: 'tablo' (makine × belge) | 'kart' (resimli) · grup: '' (bütün makineler) | 'firma' | 'model'
  // secili: kartlarda açılan grubun anahtarı (null: grup kartları) · suz: tablodaki süzgeç (masa-cekirdek > SUZGECLER)
  const tercih = { sira: 'son', ara: '', gorunum: 'tablo', grup: '', secili: null, suz: '' };
  try {
    tercih.sira = localStorage.getItem('docx_makine_sira') === 'seri' ? 'seri' : 'son';
    tercih.gorunum = localStorage.getItem('docx_makine_gorunum') === 'kart' ? 'kart' : 'tablo';
    const g = localStorage.getItem('docx_makine_grup');
    tercih.grup = g === 'firma' || g === 'model' ? g : '';
  } catch (e) { /* varsayılan */ }
  const sakla = (anahtar, deger) => { try { localStorage.setItem(anahtar, deger); } catch (e) { /* yalnız bu oturumda */ } };
  const DC = () => window.DocxDenetimCekirdek; // model özü (aile + bölme + boyut) denetim çekirdeğinden
  const modelOzu = (m) => (DC() && DC().modelOzu ? DC().modelOzu(m) : null);
  const hepsi = () => makineler.concat(paketler);
  /** Makine ya da standart paket; bilinmiyorsa null */
  const makineBul = (seri) => hepsi().find((x) => x.seri === seri) || null;
  const paketAdi = (p) => (p.paket ? p.paket.ad : p.model || p.seri);
  /** İzde ve pencere adında serinin yanında yazan */
  const modelYazisi = (m) => (C.paketMi(m) ? `${paketAdi(m)} standart paketi` : m.model || '');

  /* ─── Yardımcılar ──────────────────────────────────────── */

  const istek = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

  function ayarOku(anahtar) {
    try { return JSON.parse(localStorage.getItem(anahtar)) || {}; } catch (e) { return {}; }
  }

  function el(etiket, sinif, metin) {
    const e = document.createElement(etiket);
    if (sinif) e.className = sinif;
    if (metin !== undefined && metin !== null) e.textContent = metin;
    return e;
  }

  function jsonOku(bytes) {
    try {
      if (!bytes || (bytes.byteLength || 0) > ICERIK_SINIRI) return null;
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
      return null;
    }
  }

  const tarihYaz = (ms) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  /* ─── Bu cihaz: IndexedDB ──────────────────────────────── */

  /** Uygulamanın veritabanı; yoksa null. Sürümsüz açılışta "upgradeneeded" yalnız veritabanı yoksa gelir:
      iptal edilir, uygulamanın daha sonra kuracağı veritabanı boş hâliyle oluşmaz. */
  function vtAc(ad) {
    return new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(ad); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = () => { try { req.transaction.abort(); } catch (e) { /* zaten iptal */ } };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close(); // uygulama sürüm yükseltirken bekletilmez
        resolve(db);
      };
      req.onerror = () => resolve(null);
    });
  }

  /** Belge yolları ve durumları; yalnız kurallara uyan kayıtlar okunur (fotoğraflar, kütüphane vb. okunmaz) */
  async function yerelOku(k) {
    const db = await vtAc(k.vt);
    if (!db) return { yerel: null, meta: null };
    try {
      if (!db.objectStoreNames.contains('files')) return { yerel: null, meta: null };
      const metaVar = !!k.metaAyar && db.objectStoreNames.contains('meta');
      const tx = db.transaction(metaVar ? ['files', 'meta'] : ['files'], 'readonly');
      const metaIstegi = metaVar ? istek(tx.objectStore('meta').get(k.metaAyar)) : Promise.resolve(null);
      const files = tx.objectStore('files');
      const anahtarlar = await istek(files.getAllKeys());
      const yollar = anahtarlar.filter((y) => typeof y === 'string' && (C.eslestir(k.uygulama, y) || C.seriIcerikGerekir(k.uygulama, y)));
      // LayoutX: makine kartının resmi (views/view_iso.png) bu cihazda var mı
      const gorunumler = new Set(anahtarlar.filter((y) => typeof y === 'string' && C.gorunumMu(k.uygulama, y)));
      const kayitlar = await Promise.all(yollar.map((y) => istek(files.get(y))));
      const meta = (await metaIstegi) || null;
      const yerel = new Map();
      // LAYOUTX: kayıtta durum alanı yok; eşitlenen hâller veritabanı ayarında (base: yol → dosya kimliği)
      const taban = meta && meta.base && typeof meta.base === 'object' ? meta.base : null;
      yollar.forEach((yol, i) => {
        const r = kayitlar[i];
        if (!r || r.kind === 'dir') return;
        const silindi = r.kind === 'deleted';
        const bilgi = {
          silindi,
          bekliyor: taban ? taban[yol] !== r.sha : !!r.dirty,
          tabanli: taban ? !!taban[yol] : !!r.base,
          zaman: Number(r.at || r.mtime) || 0,
          icerik: !silindi && C.icerikOkunur(k.uygulama, yol) ? jsonOku(r.bytes) : null,
          // Bu cihazdaki içeriğin dosya kimliği (git): depodaki kimlikten farklıysa ve bekleyen değişiklik yoksa kopya eskidir
          kimlik: String(r.hash || r.sha || '') || null
        };
        yerel.set(yol, bilgi);
      });
      if (taban) {
        // Bu cihazda silinip silmesi gönderilmemiş dosya: kaydı yok, eşitlenmiş hâli var
        for (const yol of Object.keys(taban)) if (!yerel.has(yol) && C.eslestir(k.uygulama, yol)) yerel.set(yol, { silindi: true });
      }
      yerel.gorunumler = gorunumler;
      return { yerel, meta };
    } catch (e) {
      return { yerel: null, meta: null, hata: e };
    } finally {
      db.close();
    }
  }

  async function yerelBayt(vtAdi, yol) {
    const db = await vtAc(vtAdi);
    if (!db) return null;
    try {
      const depo = db.objectStoreNames.contains('bytes') ? 'bytes' : 'files';
      const v = await istek(db.transaction(depo, 'readonly').objectStore(depo).get(yol));
      const b = depo === 'bytes' ? v : v && v.kind === 'file' ? v.bytes : null;
      return b && b.byteLength ? b : null;
    } catch (e) {
      return null;
    } finally {
      db.close();
    }
  }

  /* ─── Depo: GitHub (uygulamanın kendi bağlantı ayarıyla, yalnız okuma) ── */

  const yerelSunucu = (a) => (typeof a === 'string' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(a) ? a : '');

  /** API adresi: GitHub; yalnız bu bilgisayardaki test sunucusuna (127.0.0.1) yönlendirilebilir */
  function apiAdresi(k, s) {
    let test = '';
    try {
      test = yerelSunucu(localStorage.getItem('docx-github-api')) ||
        (k.uygulama === 'layoutx' ? yerelSunucu(localStorage.getItem('layoutx-github-api')) : '');
    } catch (e) { /* tarayıcı depolaması kapalı */ }
    return test || yerelSunucu(s && s.api) || 'https://api.github.com';
  }

  /** Kabuktaki ortak GitHub anahtarı (kabuk/anahtar.js yazar); bütün uygulamalar bunu kullanır */
  const ortakAnahtar = () => String(ayarOku('docx_github').token || '');

  function depoAyari(k, meta) {
    const ortak = ortakAnahtar();
    // Uygulamaların kendi anahtarı yok: yalnız DOCX'in ortak anahtarı (yoksa depo okunmaz)
    if (!ortak) return null;
    if (k.kayit) return { repo: ORTAK_DEPO, token: ortak, klasor: k.uygulama, api: apiAdresi(k, null) };
    let repo = '';
    let token = '';
    let klasor = '';
    let s = null;
    if (k.ayar) {
      s = ayarOku(k.ayar);
      // Uygulamanın eski ayarı (yerel mod, kendi anahtarı) yok sayılır: uygulama da ortak depoya bağlanır
      repo = s.repo || k.eskiDepo;
      token = ortak;
      klasor = s.klasor || '';
    } else if (k.metaAyar) {
      // Bağlantı uygulamanın kendi veritabanında (LAYOUTX); uygulama bu tarayıcıda hiç açılmadıysa ortak anahtarla
      // eski depo adından gidilir (taşındıysa ortak depoya çevrilir).
      if (meta && meta.repo) {
        repo = meta.repo;
        klasor = meta.klasor || '';
      } else repo = k.eskiDepo;
      token = ortak;
    } else return null;
    if (k.tasindi && (!repo || repo === k.eskiDepo)) {
      repo = ORTAK_DEPO;
      klasor = k.uygulama;
    }
    if (!repo || !token) return null;
    return { repo: String(repo), token: String(token), klasor: String(klasor), api: apiAdresi(k, s) };
  }
  const depoKimligi = (d) => (d ? `${d.repo}#${d.klasor}` : '');

  /** bulunamazsaBos: 404'te hata yerine undefined (klasör henüz yok) · degismez: kimlikle istenen içerik (git nesnesi)
      hiç değişmez, tarayıcının önbelleğindeki yeter */
  async function gh(url, token, bulunamazsaBos, degismez) {
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), ZAMAN_ASIMI_MS);
    const iste = (cache) => fetch(url, { cache, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` }, signal: ctrl.signal });
    let res;
    try {
      res = await iste(degismez ? 'force-cache' : 'no-store');
      if (degismez && !res.ok) res = await iste('reload'); // önbellekte kalmış hata yanıtı olabilir
    } catch (e) {
      throw new Error(ctrl.signal.aborted ? 'GitHub zamanında yanıt vermedi' : 'İnternet bağlantısı yok');
    } finally {
      clearTimeout(zaman);
    }
    if (res.status === 409) return null; // boş depo
    if (res.status === 404 && bulunamazsaBos) return undefined;
    if (!res.ok) {
      let ileti = '';
      try { ileti = (await res.json()).message || ''; } catch (e) { /* gövde JSON değil */ }
      if (res.status === 401) {
        if (window.DocxGoogle) window.DocxGoogle.reddedildi(token); // başka cihazda yenilenmişse hesaptan alınır
        throw new Error('Erişim anahtarı geçersiz ya da süresi dolmuş');
      }
      if ((res.status === 403 || res.status === 429) && /rate limit/i.test(ileti)) throw new Error('GitHub hız sınırı, biraz sonra yeniden deneyin');
      if (res.status === 403) throw new Error('Anahtarın bu depoyu okuma izni yok');
      if (res.status === 404) throw new Error('Depo bulunamadı ya da anahtarın erişimi yok');
      throw new Error(`GitHub hatası ${res.status}${ileti ? `: ${ileti}` : ''}`);
    }
    return res.json();
  }

  const depoKoku = (d) => {
    const [sahip, ad] = d.repo.split('/');
    return `${d.api}/repos/${encodeURIComponent(sahip || '')}/${encodeURIComponent(ad || '')}`;
  };

  /** Depodaki belge yolları (varsayılan dalın son hâli) */
  async function depoOku(k, d) {
    const kok = depoKoku(d);
    // Varsayılan dalın son hâli tek istekte: HEAD; ortak depoda yalnız uygulamanın klasörü (HEAD:<klasör>),
    // yollar klasöre göre (uygulamanın kendi yolları gibi)
    const hedef = d.klasor ? `HEAD:${d.klasor.split('/').map(encodeURIComponent).join('/')}` : 'HEAD';
    const agac = await gh(`${kok}/git/trees/${hedef}?recursive=1`, d.token, true);
    if (agac === undefined) {
      // 404: klasör henüz yok mu, depoya erişim mi yok? Yalnız bu durumda depo bilgisine bakılır (erişim yoksa hata verir)
      await gh(kok, d.token);
      return new Map();
    }
    const yollar = new Map();
    yollar.gorunumler = new Map(); // LayoutX: kart resimleri (views/view_iso.png) → { sha, boyut }
    const tanimMi = (yol) => !!(C.kayitSerisi(k.uygulama, yol) || C.paketSerisi(k.uygulama, yol));
    const icindenOkunan = []; // içeriği de gereken küçük dosyalar: makine kaydı, paketin tanımı, seri numarası yalnız içinde yazan layout
    for (const e of (agac && agac.tree) || []) {
      if (e.type !== 'blob') continue;
      if (C.gorunumMu(k.uygulama, e.path)) yollar.gorunumler.set(e.path, { sha: e.sha, boyut: e.size || 0 });
      if (C.eslestir(k.uygulama, e.path)) yollar.set(e.path, { sha: e.sha, boyut: e.size || 0 });
      else if (C.seriIcerikGerekir(k.uygulama, e.path) || tanimMi(e.path)) icindenOkunan.push(e);
    }
    await Promise.all(icindenOkunan.map(async (e) => {
      const icerik = await depoIcerigi(d, e.sha);
      if (tanimMi(e.path) || (icerik && C.eslestir(k.uygulama, e.path, icerik))) yollar.set(e.path, { sha: e.sha, boyut: e.size || 0, icerik });
    }));
    return yollar;
  }
  const depoIcerikleri = new Map(); // dosya kimliği → JSON (JSON değilse null)
  /** Küçük JSON dosyasının içeriği: bir kez indirilir, dosya kimliğiyle saklanır. İndirilemezse hata verir (dosya yok
      sayılmaz: kaynak "depo okunamadı" olur, önceki liste kalır) */
  async function depoIcerigi(d, sha) {
    if (!depoIcerikleri.has(sha)) depoIcerikleri.set(sha, jsonOku(await sinirli(() => depoBayt(d, sha))));
    return depoIcerikleri.get(sha);
  }

  async function depoBayt(d, sha) {
    const v = await gh(`${depoKoku(d)}/git/blobs/${encodeURIComponent(sha)}`, d.token, false, true);
    const ikili = atob(String((v && v.content) || '').replace(/\s/g, ''));
    const out = new Uint8Array(ikili.length);
    for (let i = 0; i < ikili.length; i += 1) out[i] = ikili.charCodeAt(i);
    return out;
  }

  /* ─── Bilgisayardaki klasör (DocumentX, klasörle çalışan R&AX) ── */

  async function tutamakOku(kl) {
    const db = await vtAc(kl.vt);
    if (!db) return null;
    try {
      if (!db.objectStoreNames.contains(kl.depo)) return null;
      const h = await istek(db.transaction(kl.depo, 'readonly').objectStore(kl.depo).get(kl.anahtar));
      return h && typeof h.queryPermission === 'function' && h.kind === 'directory' ? h : null;
    } catch (e) {
      return null;
    } finally {
      db.close();
    }
  }

  async function alt(h, ad) {
    try { return await h.getDirectoryHandle(ad); } catch (e) { return null; }
  }

  async function icindekiler(h, tur) {
    const out = [];
    for await (const [ad, c] of h.entries()) if (c.kind === tur && !ad.startsWith('.')) out.push([ad, c]);
    return out;
  }

  /** DocumentX: seçilen klasör veri klasörü değilse içindeki (web/connect.js > dataFolder ile aynı kural);
      proje = projects/ altında .yaml dosyası olan klasör (web/backend.js > scanProjects) */
  async function documentxTara(h) {
    let kok = h;
    if (!(await alt(kok, 'projects'))) {
      const adaylar = [];
      for (const [, c] of await icindekiler(h, 'directory')) if (await alt(c, 'projects')) adaylar.push(c);
      kok = adaylar.length === 1 ? adaylar[0] : adaylar.find((c) => /^documentx$/i.test(c.name)) || null;
    }
    const projects = kok && (await alt(kok, 'projects'));
    const yerel = new Map();
    if (!projects) return { yerel, kok: null };
    for (const [ad, c] of await icindekiler(projects, 'directory')) {
      const yol = `projects/${ad}/`;
      if (ad.toLowerCase() === 'backup' || !C.eslestir('documentx', yol)) continue;
      const dosyalar = await icindekiler(c, 'file');
      if (!dosyalar.some(([n]) => /\.ya?ml$/i.test(n))) continue;
      // Zamanı DATA dosyasınınki: denetim onu okur, değişince makine yeniden denetlenir (klasörün depo kimliği yoktur)
      const veri = dosyalar.find(([n]) => DATA_DOSYASI.test(n));
      const f = veri ? await veri[1].getFile().catch(() => null) : null;
      yerel.set(yol, { tabanli: false, zaman: f ? f.lastModified : 0, kimlik: f ? await kilavuzKimligi(`${yol}${veri[0]}`, f) : null });
    }
    kilavuzlariSakla(yerel);
    return { yerel, kok };
  }

  /* Tarayıcı klasör iznini yeniden isteyene kadar (ör. yeni oturum) kılavuzlar son okunan listeden gösterilir: makinenin
     kılavuzu yokmuş gibi görünmez. İçerik okunamaz; kılavuza tıklayınca DocumentX izni kendisi ister. */
  const DATA_DOSYASI = /(^|\s)DATA$/;
  const KILAVUZ_LISTESI = 'docx_kilavuz_listesi'; // [[yol, DATA'nın zamanı, DATA'nın kimliği], …]
  function kilavuzlariSakla(yerel) {
    try { localStorage.setItem(KILAVUZ_LISTESI, JSON.stringify([...yerel].map(([yol, y]) => [yol, y.zaman, y.kimlik]))); } catch (e) { /* saklanamadı */ }
  }
  function sakliKilavuzlar() {
    const v = ayarOku(KILAVUZ_LISTESI);
    return Array.isArray(v) ? new Map(v.map(([yol, zaman, kimlik]) => [yol, { tabanli: false, zaman: zaman || 0, kimlik: kimlik || null }])) : null;
  }
  /** DATA dosyasının depodaki kimliği gibi hesaplanan kimliği (satır sonları LF); hesaplanamazsa null */
  async function kilavuzKimligi(yol, dosya) {
    try { return (await window.DocxOnay.dosyaKimligi('documentx', yol, dosya)).sha; } catch (e) { return null; }
  }

  /* Klasör bu tarayıcıda seçilmemişse (telefon, başka bilgisayar) kılavuzlar depodan listelenir: makinenin kılavuzu
     yokmuş gibi görünmez. Kural aynı (.yaml dosyası olan klasör); klasörün içine kimliği değişmedikçe yeniden bakılmaz.
     Belgenin kimliği klasörün ağacıdır, dosyaları depodan okunur; PDF'i ve onayı klasörün olduğu bilgisayarda alınır. */
  const KILAVUZ_KLASORLERI = 'docx_kilavuz_klasorleri'; // { klasörün depodaki kimliği: 1 kılavuz · 0 değil }
  const klasorSecilmedi = () => !durumlar.get(KILAVUZ).klasor;
  async function kilavuzlariDepodanOku(dep) {
    const agac = await gh(`${depoKoku(dep)}/git/trees/HEAD:${KILAVUZ}/projects`, dep.token, true);
    if (agac === undefined) {
      await gh(depoKoku(dep), dep.token); // klasör henüz yok; depoya erişim yoksa hata verir
      return new Map();
    }
    kilavuzAgaciAl(agac);
    const bilinen = ayarOku(KILAVUZ_KLASORLERI);
    const simdi = {};
    await Promise.all([...kilavuzKlasorleri].map(async ([ad, sha]) => {
      if (!C.eslestir(KILAVUZ, `projects/${ad}/`)) return;
      if (sha in bilinen) { simdi[sha] = bilinen[sha]; return; }
      const v = await sinirli(() => gh(`${depoKoku(dep)}/git/trees/${sha}`, dep.token, false, true));
      simdi[sha] = ((v && v.tree) || []).some((e) => e.type === 'blob' && /\.ya?ml$/i.test(e.path)) ? 1 : 0;
    }));
    try { localStorage.setItem(KILAVUZ_KLASORLERI, JSON.stringify(simdi)); } catch (e) { /* saklanamadı: yeniden sorulur */ }
    return new Map([...kilavuzKlasorleri].filter(([, sha]) => simdi[sha]).map(([ad, sha]) => [`projects/${ad}/`, { sha, boyut: 0 }]));
  }

  /** R&AX klasörü: projects/<proje>, lvd/<rapor>, models/<aile>/(<model>/)raporlar/<rapor> (app/js/app.js > scan) */
  async function raxTara(h) {
    const yerel = new Map();
    const ekle = (yol) => { if (C.eslestir('rax', yol)) yerel.set(yol, { tabanli: false }); };
    const ilkMd = async (d) => {
      const md = (await icindekiler(d, 'file')).find(([n]) => /\.md$/i.test(n));
      return md ? md[0] : null;
    };
    const projects = await alt(h, 'projects');
    if (projects) {
      for (const [ad, c] of await icindekiler(projects, 'directory')) {
        const md = await ilkMd(c);
        if (md) ekle(`projects/${ad}/${md}`);
      }
    }
    const lvd = await alt(h, 'lvd');
    if (lvd) {
      for (const [ad, c] of await icindekiler(lvd, 'directory')) {
        try { await c.getFileHandle('lvd.md'); ekle(`lvd/${ad}/lvd.md`); } catch (e) { /* rapor yok */ }
      }
    }
    const models = await alt(h, 'models');
    if (models) {
      for (const [aile, a] of await icindekiler(models, 'directory')) {
        const raporlar = [];
        for (const [ad, s] of await icindekiler(a, 'directory')) {
          if (ad === 'raporlar') raporlar.push([`models/${aile}/raporlar`, s]);
          else {
            const r = await alt(s, 'raporlar');
            if (r) raporlar.push([`models/${aile}/${ad}/raporlar`, r]);
          }
        }
        for (const [onek, r] of raporlar) {
          for (const [ad, c] of await icindekiler(r, 'directory')) {
            const md = await ilkMd(c);
            if (md) ekle(`${onek}/${ad}/${md}`);
          }
        }
      }
    }
    return yerel;
  }

  /** @returns { yerel, klasor: 'var' | 'izin' | '', tutamak, kok, secilen, hata } */
  async function klasorTara(k, h) {
    const out = { yerel: null, klasor: '', tutamak: null, kok: null, secilen: null, hata: '' };
    if (!h) return out;
    let izin = 'prompt';
    try { izin = await h.queryPermission({ mode: 'read' }); } catch (e) { /* desteklenmiyor */ }
    if (izin !== 'granted') return Object.assign(out, { klasor: 'izin', tutamak: h, yerel: k.uygulama === 'documentx' ? sakliKilavuzlar() : null });
    try {
      if (k.uygulama === 'documentx') Object.assign(out, await documentxTara(h));
      else Object.assign(out, { yerel: await raxTara(h), kok: h });
      out.secilen = h;
      out.klasor = 'var';
    } catch (e) {
      out.hata = `Klasör okunamadı: ${e.message || e}`;
    }
    return out;
  }

  /* ─── Tarama ───────────────────────────────────────────── */

  /** Kaynağın yeni hâli önce ayrı toplanır, sonunda bir kerede yazılır: yeniden okurken belgeler ekrandan gidip gelmez */
  async function kaynakTara(k, depoda) {
    const d = durumlar.get(k.uygulama);
    d.okunuyor = true;
    ciz();
    try {
      const yeni = { yerel: null, klasor: '', tutamak: null, kok: null, secilen: null, hata: '', hataYeri: '' };
      let meta = null;
      if (k.vt) {
        const r = await yerelOku(k);
        yeni.yerel = r.yerel;
        meta = r.meta;
        if (r.hata) Object.assign(yeni, { hata: 'Bu cihazdaki veritabanı okunamadı', hataYeri: 'yerel' });
      }
      const ayar = k.ayar ? ayarOku(k.ayar) : {};
      // R&AX klasörle çalışıyorsa (ayar: klasor) depo yerine klasör okunur
      if (k.klasor && (!k.ayar || ayar.mode === 'klasor')) {
        const r = await klasorTara(k, await tutamakOku(k.klasor));
        Object.assign(yeni, { yerel: r.yerel || yeni.yerel, klasor: r.klasor, tutamak: r.tutamak, kok: r.kok, secilen: r.secilen });
        if (r.hata) Object.assign(yeni, { hata: r.hata, hataYeri: 'klasor' });
      }
      const dep = k.uygulama !== KILAVUZ ? depoAyari(k, meta) : yeni.klasor ? null : belgeDeposu({ uygulama: KILAVUZ });
      let uzak = dep && d.uzakDepo === depoKimligi(dep) ? d.uzak : null;
      let uzakZaman = uzak ? d.uzakZaman : 0;
      if (dep && (depoda || !uzak || Date.now() - uzakZaman > DEPO_ESKIME_MS)) {
        try {
          uzak = await (k.uygulama === KILAVUZ ? kilavuzlariDepodanOku(dep) : depoOku(k, dep));
          uzakZaman = Date.now();
        } catch (e) {
          Object.assign(yeni, { hata: e.message || String(e), hataYeri: 'depo' });
        }
      }
      Object.assign(d, yeni, { taramaNo: d.taramaNo + 1, depo: dep ? dep.repo + (dep.klasor ? `/${dep.klasor}` : '') : '', ayar: dep, uzak, uzakZaman, uzakDepo: depoKimligi(dep) });
    } finally {
      d.okunuyor = false;
      hesapla();
      ciz();
    }
  }

  function hesapla() {
    const kayitlar = [];
    for (const k of KAYNAKLAR) {
      const d = durumlar.get(k.uygulama);
      const uzak = k.kayit ? denemelerle(d.uzak) : d.uzak || (k.uygulama === KILAVUZ ? inmeyenKilavuzlar() : null);
      kayitlar.push(...C.birlestir(k.uygulama, d.yerel, uzak));
    }
    ({ makineler, paketler } = C.paketleriAyir(C.topla(kayitlar), kayitlar));
    if (!MC) return;
    // Bu tarayıcıda ilk açılış: depodaki kayıtlar okunana kadar bu cihazdaki kopyanın (indirme) zamanı tarih diye yazılmaz
    if (!zamanlar) {
      zamanlar = ayarOku(ZAMAN_ANAHTARI);
      zamanOkundu = Object.keys(zamanlar).length > 0 || !ortakAnahtar();
    }
    for (const m of hepsi()) {
      for (const b of m.belgeler) {
        const z = depodakiDegisim(b);
        b.klasorde = klasorFarki(b, z);
        b.degisim = !zamanOkundu && !z && !b.bekliyor ? { zaman: 0, mesaj: '' } : MC.sonDegisim(b, z);
      }
      m.son = m.belgeler.length ? m.belgeler.reduce((n, b) => Math.max(n, b.degisim.zaman), 0) : C.kayitZamani(m.kayit);
    }
  }

  /* ─── Belgenin son değişikliği ─────────────────────────── */
  /* Uygulamanın bu cihazdaki kopyası indirdiği dosyaya indirme anını yazar, R&AX'in hiç zamanı yoktur; gerçek zaman depodaki
     son kayıttır (commit). Belge başına bir istek; dosya kimlikleriyle saklanır, belge değişmedikçe yeniden sorulmaz.
     Kılavuz bilgisayardaki klasördedir (docx-veri'nin kopyası): imzası klasörün depodaki ağaç kimliğidir. DATA'sı
     depodakinden farklıysa kılavuz ya gönderilmemiştir ya da bu bilgisayardaki kopya eskidir. */
  const ZAMAN_ANAHTARI = 'docx_zamanlar'; // { belge kimliği: [imza, zaman, mesaj, kılavuz DATA'sının depodaki kimliği] }
  const KILAVUZ = 'documentx';
  let zamanlar = null;
  let kilavuzKlasorleri = null; // Map proje klasörü → depodaki ağaç kimliği (null: okunmadı)
  let kilavuzOkuma = 0;
  let degisimIsi = null;
  let zamanOkundu = false; // belgelerin depodaki zamanı biliniyor (saklıydı ya da bu oturumda soruldu)

  function kilavuzAgaciAl(agac) {
    kilavuzKlasorleri = new Map(((agac && agac.tree) || []).filter((e) => e.type === 'tree').map((e) => [e.path, e.sha]));
    kilavuzOkuma = Date.now();
  }

  /** Depodaki kılavuz klasörleri okunur (eskimişse yeniden); okunamazsa hata */
  async function kilavuzAgaciOku() {
    if (kilavuzKlasorleri && Date.now() - kilavuzOkuma <= DEPO_ESKIME_MS) return;
    const dep = belgeDeposu({ uygulama: KILAVUZ });
    kilavuzAgaciAl(await gh(`${depoKoku(dep)}/git/trees/HEAD:${KILAVUZ}/projects`, dep.token, true));
    hesapla(); // yalnız depoda duran kılavuz listeye girer (inmeyenKilavuzlar)
  }

  /** Standart paketlerin ve paketi tanımlanan makinelerin kılavuzu depoya yazılır, bilgisayardaki klasöre guncelle.cmd ile iner.
      O zamana kadar listede depodaki hâliyle durur: okuması depodan; açmak ve PDF'i için inmesi gerekir.
      Döner: Map yol → { sha, boyut } | null */
  function inmeyenKilavuzlar() {
    const { yerel } = durumlar.get(KILAVUZ);
    if (!yerel || !kilavuzKlasorleri) return null;
    const kayitlar = denemelerle(durumlar.get(C.KAYIT.uygulama).uzak) || new Map();
    const out = new Map();
    for (const [ad, sha] of kilavuzKlasorleri) {
      const yol = `projects/${ad}/`;
      const e = yerel.has(yol) ? null : C.eslestir(KILAVUZ, yol);
      if (!e) continue;
      const k = kayitlar.get(C.kayitYolu(e.seri));
      if ((k && k.icerik && k.icerik.paket) || C.paketMi({ seri: e.seri, firma: C.adCoz(ad).firma })) out.set(yol, { sha, boyut: 0 });
    }
    return out.size ? out : null;
  }
  const inmedi = (b) => b.uygulama === KILAVUZ && !b.yerel && b.uzak && !klasorSecilmedi();

  /** Belgenin depodaki yeri; kılavuzun uygulaması depoya bağlanmaz, klasörü ortak depodadır */
  function belgeDeposu(b) {
    if (b.uygulama !== KILAVUZ) return durumlar.get(b.uygulama).ayar;
    const token = ortakAnahtar();
    return token ? { repo: ORTAK_DEPO, token, klasor: KILAVUZ, api: apiAdresi(KAYNAK.get(KILAVUZ), null) } : null;
  }
  const degisimImzasi = (b) => (b.uygulama === KILAVUZ ? (kilavuzKlasorleri && kilavuzKlasorleri.get(b.ad)) || '' : MC.degisimImzasi(b));

  /** Belgenin depodaki son kaydı { zaman, mesaj, veri }; bilinmiyorsa null. Depo okunmadıysa son bilinen geçerlidir */
  function depodakiDegisim(b) {
    if (!zamanlar) zamanlar = ayarOku(ZAMAN_ANAHTARI);
    const k = zamanlar[b.id];
    if (!Array.isArray(k)) return null;
    const imza = degisimImzasi(b);
    return imza && k[0] !== imza ? null : { zaman: k[1] || 0, mesaj: k[2] || '', veri: k[3] || '' };
  }

  /** Kılavuz klasörü depodakiyle aynı mı: 'yeni' (yalnız bu bilgisayarda, gönderilmedi) · 'eski' (depoda daha yenisi var) · '' */
  function klasorFarki(b, z) {
    if (b.uygulama !== KILAVUZ || !kilavuzKlasorleri) return '';
    const yerel = durumlar.get(KILAVUZ).yerel;
    const y = yerel && yerel.get(b.dosyalar[0].yol);
    if (!y || !y.kimlik) return '';
    if (!kilavuzKlasorleri.has(b.ad)) return 'yeni';
    if (!z || !z.veri || z.veri === y.kimlik) return '';
    return y.zaman > z.zaman ? 'yeni' : 'eski';
  }

  async function degisimleriTara() {
    if (!ortakAnahtar()) return;
    if (hepsi().some((m) => C.paketMi(m) || (m.kayit && m.kayit.paket) || m.belgeler.some((b) => b.uygulama === KILAVUZ))) await kilavuzAgaciOku();
    const belgeler = hepsi().flatMap((m) => m.belgeler);
    await Promise.all(belgeler.map(async (b) => {
      const imza = degisimImzasi(b);
      const dep = belgeDeposu(b);
      if (!imza || !dep || depodakiDegisim(b)) return;
      try {
        const yol = b.uygulama === KILAVUZ ? `projects/${b.ad}` : MC.degisimYolu(b);
        const v = await sinirli(() => gh(`${depoKoku(dep)}/commits?path=${encodeURIComponent(`${dep.klasor ? `${dep.klasor}/` : ''}${yol}`)}&per_page=1`, dep.token));
        const c = Array.isArray(v) && v[0] ? v[0].commit : null;
        let veri = '';
        if (b.uygulama === KILAVUZ) {
          const a = await sinirli(() => gh(`${depoKoku(dep)}/git/trees/${imza}`, dep.token));
          const d = ((a && a.tree) || []).find((e) => e.type === 'blob' && DATA_DOSYASI.test(e.path));
          veri = d ? d.sha : '';
        }
        zamanlar[b.id] = [imza, c ? Date.parse((c.author || c.committer || {}).date) || 0 : 0, c ? MC.mesajTemizle(c.message, b.seri) : '', veri];
      } catch (e) { /* okunamadı: bir sonraki taramada yeniden denenir */ }
    }));
    // Artık olmayan belgelerin kaydı atılır (bir kaynak okunamadıysa belge yok sayılmaz)
    if (taranmis && [...durumlar.values()].every((d) => !d.hata)) {
      const var_ = new Set(hepsi().flatMap((m) => m.belgeler.map((b) => b.id)));
      for (const id of Object.keys(zamanlar)) if (!var_.has(id)) delete zamanlar[id];
    }
    try { localStorage.setItem(ZAMAN_ANAHTARI, JSON.stringify(zamanlar)); } catch (e) { /* saklanamadı: yeniden sorulur */ }
    hesapla();
    ciz();
  }

  /** Zamanı bilinmeyen belgelerin son kaydı depodan okunur (arkada; bitince liste yenilenir) */
  function degisimleriOku() {
    if (!MC) return Promise.resolve();
    if (!degisimIsi) {
      degisimIsi = degisimleriTara().catch(() => {}).then(() => {
        degisimIsi = null;
        if (zamanOkundu) return;
        zamanOkundu = true;
        hesapla(); // okunamadıysa da artık bilinen zaman yazılır
        ciz();
      });
    }
    return degisimIsi;
  }

  /** depoda: depolar yeniden okunur (Yenile); değilse yalnız eskimişse */
  function tara(depoda) {
    if (tarama) return tarama;
    if (depoda) kilavuzOkuma = 0; // Yenile: az önce git ile gönderilen kılavuz da depodaki hâliyle karşılaştırılsın
    tarama = Promise.all(KAYNAKLAR.map((k) => kaynakTara(k, depoda).catch(() => {}))).then(() => {
      taranmis = true;
      tarama = null;
      okumaSayisi += 1;
      ciz();
      // Açık makinenin denetimi belgeler bulunduktan sonra başlar (belgeleri değişmediyse önceki sonuç kalır)
      const m = gorunen && makineBul(gorunen);
      if (m) denetimBaslat(m);
      else if (gorunen) denetimCiz(gorunen);
      degisimleriOku();
    });
    ciz();
    return tarama;
  }

  /* ─── Çizim ────────────────────────────────────────────── */

  let cizimIstegi = 0;
  function ciz() {
    if (cizimIstegi) return;
    cizimIstegi = requestAnimationFrame(() => {
      cizimIstegi = 0;
      if (!$('makine').hidden) cizHemen();
    });
  }

  function uygulamaBilgisi(id) {
    return (kabuk && kabuk.uygulamalar.get(id)) || { ad: id, simge: '' };
  }

  function simgeImg(id, boyut) {
    const img = el('img');
    img.src = uygulamaBilgisi(id).simge;
    img.alt = '';
    img.width = boyut;
    img.height = boyut;
    img.decoding = 'async';
    return img;
  }

  function kaynaklariCiz() {
    if (window.DocxMasa) window.DocxMasa.uyarilariCiz($('mkUyarilar'), tara); // yalnız iş varken: anahtar, okunamayan depo, klasör izni
    const kap = $('mkKaynaklar');
    kap.replaceChildren(el('span', 'mk-kaynaklar-ad', 'Kaynaklar'));
    const sayilar = new Map();
    for (const m of makineler) for (const b of m.belgeler) sayilar.set(b.uygulama, (sayilar.get(b.uygulama) || 0) + 1);
    sayilar.set(C.KAYIT.uygulama, makineler.filter((m) => m.kayit || m.kayitBozuk).length);
    for (const k of KAYNAKLAR) {
      const d = durumlar.get(k.uygulama);
      if (k.kayit && !d.depo) continue; // anahtar yok: üstteki uyarı yeter
      const ad = uygulamaBilgisi(k.uygulama).ad;
      const kullanildi = !!(d.yerel || d.depo || d.klasor);
      const c = el(d.klasor === 'izin' ? 'button' : 'span', 'cip mk-kaynak');
      c.appendChild(simgeImg(k.uygulama, 14));
      let metin;
      const ipucu = [];
      if (d.depo) ipucu.push(`Depo: ${d.depo}`);
      if (d.yerel && k.vt) ipucu.push('Bu cihazdaki kopya');
      if (d.klasor === 'var') ipucu.push('Bilgisayardaki klasör');
      else if (d.depo && k.uygulama === KILAVUZ) ipucu.push('Klasörü bu tarayıcıda seçilmemiş: liste depodan. Kılavuzu açmak için DocumentX\'te klasörünü seçin.');
      // Yeniden okurken sayı yerinde kalır (çerçeve kesikli): sayfaya her gelişte yazılar yanıp sönmez
      if (d.okunuyor) c.classList.add('okunuyor');
      if (d.okunuyor && !taranmis) {
        metin = `${ad} · okunuyor…`;
      } else if (d.klasor === 'izin') {
        metin = `${ad} · klasöre izin verin`;
        c.type = 'button';
        c.classList.add('uyari');
        ipucu.unshift('Tarayıcı bu klasörü okumak için izin istiyor. Tıklayın.');
        c.addEventListener('click', () => izinIste(k));
      } else if (!kullanildi) {
        metin = `${ad} · bu tarayıcıda kullanılmamış`;
        c.classList.add('soluk');
        ipucu.push(k.klasor && !k.vt ? 'Uygulamayı açıp klasörünü seçin.' : 'Uygulamayı açıp veritabanına bağlayın.');
      } else {
        metin = `${ad} · ${sayilar.get(k.uygulama) || 0} ${k.kayit ? 'kayıt' : 'belge'}`;
        if (d.hata) {
          c.classList.add('uyari');
          metin += { depo: ' · depo okunamadı', klasor: ' · klasör okunamadı', yerel: ' · bu cihazdaki kopya okunamadı' }[d.hataYeri] || ' · okunamadı';
          ipucu.push(d.hata);
        }
      }
      if (d.hata && !kullanildi) ipucu.push(d.hata);
      c.appendChild(document.createTextNode(metin));
      c.title = ipucu.join('\n');
      kap.appendChild(c);
    }
  }

  /* ─── Kart resimleri ────────────────────────────────────── */
  /* LayoutX'in STEP'ten ürettiği izometrik görünüş (projects/<proje>/views/view_iso.png): bu cihazdaki kopyadan ya da
     depodan okunur, küçültülür (en çok KUCUK_EN piksel), tarayıcının önbelleğinde dosya kimliğiyle saklanır
     (görünüş değişmedikçe yeniden indirilmez). Görünüşü olmayan makinede aynı modeldeki makinenin görünüşü. */

  const KUCUK_EN = 440;
  const KUCUK_ONBELLEK = 'docx-makine-kucuk-v1';
  const kucukler = new Map(); // anahtar → Promise<url|null>
  let resimler = new Map(); // seri → { yol, ornek, kaynakSeri } (listeyi çizerken hesaplanır)

  function gorunumBilgisi(yol) {
    const d = durumlar.get('layoutx');
    const uzak = d.uzak && d.uzak.gorunumler ? d.uzak.gorunumler.get(yol) : null;
    const yerel = !!(d.yerel && d.yerel.gorunumler && d.yerel.gorunumler.has(yol));
    return uzak || yerel ? { uzak, yerel, ayar: d.ayar } : null;
  }

  async function kucult(bayt) {
    const bmp = await createImageBitmap(new Blob([bayt], { type: 'image/png' }));
    const o = Math.min(1, KUCUK_EN / bmp.width);
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * o));
    cv.height = Math.max(1, Math.round(bmp.height * o));
    const g = cv.getContext('2d');
    g.fillStyle = '#e9ecf0'; // görünüş saydam zeminli: kart zeminiyle aynı açık renk
    g.fillRect(0, 0, cv.width, cv.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    if (bmp.close) bmp.close();
    return new Promise((res) => cv.toBlob((b) => res(b), 'image/webp', 0.86));
  }

  /** Görünüşün küçük resmi (nesne adresi); okunamazsa null */
  function kucukResim(yol) {
    const b = gorunumBilgisi(yol);
    if (!b) return Promise.resolve(null);
    const anahtar = b.uzak ? `sha:${b.uzak.sha}` : `yerel:${yol}`;
    if (!kucukler.has(anahtar)) {
      const p = (async () => {
        const onbAdres = b.uzak ? `https://docx-kucuk.invalid/${b.uzak.sha}` : null;
        let cache = null;
        if (onbAdres && window.caches) {
          try {
            cache = await caches.open(KUCUK_ONBELLEK);
            const r = await cache.match(onbAdres);
            if (r) return URL.createObjectURL(await r.blob());
          } catch (e) { cache = null; }
        }
        let bayt = null;
        // Depodaki kimlik biliniyorsa önce depo (bu cihazdaki kopya eski olabilir); yoksa bu cihazdaki kopya
        if (b.uzak && b.ayar) bayt = await sinirli(() => depoBayt(b.ayar, b.uzak.sha)).catch(() => null);
        if (!bayt && b.yerel) bayt = await yerelBayt('layoutx-veri', yol);
        if (!bayt) return null;
        const blob = await kucult(bayt);
        if (!blob) return null;
        if (cache && onbAdres) cache.put(onbAdres, new Response(blob, { headers: { 'Content-Type': 'image/webp' } })).catch(() => {});
        return URL.createObjectURL(blob);
      })().catch(() => null);
      kucukler.set(anahtar, p);
      p.then((u) => { if (!u) kucukler.delete(anahtar); });
    }
    return kucukler.get(anahtar);
  }

  // Resimler kart ekrana girince yüklenir
  const resimGozcu = 'IntersectionObserver' in window ? new IntersectionObserver((girdiler) => {
    for (const g of girdiler) {
      if (!g.isIntersecting) continue;
      resimGozcu.unobserve(g.target);
      resmiYukle(g.target);
    }
  }, { rootMargin: '300px' }) : null;

  function resmiYukle(kap) {
    const yol = kap.dataset.yol;
    kucukResim(yol).then((url) => {
      if (!url || !kap.isConnected) {
        if (!url) kap.classList.add('yok');
        return;
      }
      const img = kap.querySelector('img');
      img.onload = () => img.classList.add('yuklendi');
      img.src = url;
    });
  }

  /** Kartın resim alanı; r: { yol, ornek, kaynakSeri, benzer } ya da null (görünüş yok) */
  function resimAlani(r, ipucu) {
    const kap = el('div', 'mk-resim');
    if (!r) {
      kap.classList.add('yok');
      kap.title = 'Bu makinenin LayoutX görünüşü yok (STEP modelinden üretilir)';
      return kap;
    }
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    kap.appendChild(img);
    if (r.ornek) {
      if (r.benzer === 'tahmin') {
        kap.appendChild(el('span', 'mk-resim-not', `${r.tahmin} (seri no): ${r.kaynakSeri}`));
        kap.title = `Bu makinenin görünüşü yok; seri numarasına göre ${r.tahmin} sayıldı, ${r.kaynakSeri} makinesinin görünüşü`;
      } else {
        const ad = { model: ['Aynı model', 'aynı modeldeki'], seri: ['Aynı seri', 'aynı serideki'], aile: ['Aynı aile', 'aynı ailedeki'] }[r.benzer || 'model'];
        kap.appendChild(el('span', 'mk-resim-not', `${ad[0]}: ${r.kaynakSeri}`));
        kap.title = `Bu makinenin görünüşü yok; ${ad[1]} ${r.kaynakSeri} makinesinin görünüşü`;
      }
    } else if (ipucu) kap.title = ipucu;
    kap.dataset.yol = r.yol;
    if (resimGozcu) resimGozcu.observe(kap);
    else resmiYukle(kap);
    return kap;
  }

  function makineKarti(m) {
    const a = el('a', 'mk-kart');
    a.href = `#makine/${m.seri}`;
    a.dataset.seri = m.seri;
    a.appendChild(resimAlani(resimler.get(m.seri) || null, 'LayoutX görünüşü (STEP modelinden)'));
    a.appendChild(el('div', 'mk-seri', m.seri));
    a.appendChild(el('div', 'mk-model', m.model || 'Model yazılmamış'));
    if (!m.model) a.lastChild.classList.add('soluk');
    a.appendChild(el('div', 'mk-firma', m.firma || ' '));
    const turler = el('div', 'mk-turler');
    for (const t of C.TURLER) {
      if (!m.turler.includes(t.id)) continue;
      const s = el('span', 'mk-tur', t.kisa);
      s.title = t.ad;
      turler.appendChild(s);
    }
    a.appendChild(turler);
    const alt = el('div', 'mk-kart-alt', m.belgeler.length ? `${m.belgeler.length} belge` : 'Belge yok');
    if (m.bekleyen) alt.appendChild(el('span', 'mk-bekleyen', ` · ${m.bekleyen} gönderilmedi`));
    // Son denetimin sonucu (belgeler o zamandan beri değişmediyse)
    const oz = denetimOzeti(m);
    if (oz && (oz.celiski || oz.fark || oz.eksik)) {
      const s = el('span', `mk-kart-denetim ${oz.celiski ? 'hata' : 'uyari'}`, oz.celiski ? `${oz.celiski} çelişki` : `${oz.fark + oz.eksik} fark`);
      s.title = 'Son tutarlılık denetimi: ' + [oz.celiski && `${oz.celiski} çelişki`, oz.fark && `${oz.fark} küçük fark`, oz.eksik && `${oz.eksik} eksik`].filter(Boolean).join(' · ');
      alt.appendChild(s);
    }
    if (m.kayit && m.kayit.siparis === 'bekliyor') {
      const s = el('span', 'mk-kart-denetim uyari', 'Doğrulama bekliyor');
      s.title = 'Sipariş sayfasından açıldı: makine sayfasında Doğrula ile teslim tarihini onaylayın';
      alt.appendChild(s);
    }
    if (m.son) alt.appendChild(el('span', 'mk-zaman', tarihYaz(m.son)));
    a.appendChild(alt);
    return a;
  }

  const GRUP_AD = {
    firma: { tekil: 'firma', bos: 'Firma yazılmamış', tumu: 'Bütün firmalar' },
    model: { tekil: 'model', bos: 'Model yazılmamış', tumu: 'Bütün modeller' }
  };

  function grupKarti(g) {
    const ad = GRUP_AD[tercih.grup];
    const k = el('button', 'mk-kart mk-grup-kart');
    k.type = 'button';
    k.dataset.grup = g.anahtar;
    // Grubun resmi: kendi görünüşü olan ilk makine (yoksa aynı modelden ödünç olan)
    const ilk = g.makineler.map((m) => resimler.get(m.seri)).filter(Boolean).sort((a, b) => a.ornek - b.ornek)[0] || null;
    k.appendChild(resimAlani(ilk && { yol: ilk.yol, ornek: false }, ilk ? `Görünüş: ${ilk.kaynakSeri}` : ''));
    k.appendChild(el('div', `mk-grup-ad${g.anahtar ? '' : ' soluk'}`, g.anahtar ? g.ad : ad.bos));
    if (tercih.grup === 'model' && g.yazimlar.length) {
      const y = el('div', 'mk-cesitler', g.yazimlar.slice(0, 3).join(' · ') + (g.yazimlar.length > 3 ? ` · +${g.yazimlar.length - 3}` : ''));
      y.title = g.yazimlar.join('\n');
      k.appendChild(y);
    }
    const c = g.cesitler;
    const cesit = el('div', 'mk-cesitler', c.length ? c.slice(0, 4).join(' · ') + (c.length > 4 ? ` · +${c.length - 4}` : '') : ' ');
    if (c.length) cesit.title = (tercih.grup === 'model' ? 'Firmalar:\n' : 'Modeller:\n') + c.join('\n');
    k.appendChild(cesit);
    const alt = el('div', 'mk-kart-alt', `${g.makineler.length} makine`);
    if (g.son) alt.appendChild(el('span', 'mk-zaman', tarihYaz(g.son)));
    k.appendChild(alt);
    k.addEventListener('click', () => {
      tercih.secili = g.anahtar;
      $('makine').scrollTop = 0;
      listeyiCiz();
    });
    return k;
  }

  function grupDugmeleri() {
    for (const b of $('mkGrup').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.grup === tercih.grup));
    for (const b of $('mkGorunum').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.gorunum === tercih.gorunum));
  }

  /** Tablonun süzgeçleri: kalan işe göre, sayılarıyla (makinesi olmayan süzgeç görünmez) */
  function suzgeciCiz(satirlar) {
    const kap = $('mkSuz');
    const odak = kap.contains(document.activeElement) ? document.activeElement.dataset.k : '';
    kap.replaceChildren();
    const sayilar = MC.suzgecSayilari(satirlar);
    if (tercih.suz && !sayilar[tercih.suz]) tercih.suz = '';
    for (const x of MC.SUZGECLER) {
      if (x.id && !sayilar[x.id]) continue;
      const b = el('button', `mk-suz-dugme ${x.id}`, x.ad);
      b.type = 'button';
      b.dataset.k = `z:${x.id}`;
      b.setAttribute('aria-pressed', String(tercih.suz === x.id));
      b.appendChild(el('span', '', x.id ? sayilar[x.id] : satirlar.length));
      b.addEventListener('click', () => { tercih.suz = tercih.suz === x.id ? '' : x.id; listeyiCiz(); });
      kap.appendChild(b);
    }
    if (odak) odakla(kap, odak);
  }

  /** Makine × belge tablosu (ana ekrandaki tablonun aynısı, bütün makineler); firma ya da model başlıklarıyla */
  function tabloyuCiz(kap, bulunan, sayi) {
    const satirlar = new Map(bulunan.map((m) => [m.seri, makineSatiri(m)]));
    suzgeciCiz([...satirlar.values()]);
    const secilen = C.sirala(bulunan, tercih.sira).filter((m) => MC.suz(satirlar.get(m.seri), tercih.suz));
    const ad = GRUP_AD[tercih.grup];
    const gruplar = tercih.grup
      ? C.grupla(secilen, tercih.grup, modelOzu).map((g) => ({ ad: g.anahtar ? g.ad : ad.bos, satirlar: C.sirala(g.makineler, tercih.sira).map((m) => satirlar.get(m.seri)) }))
      : [{ ad: '', satirlar: secilen.map((m) => satirlar.get(m.seri)) }];
    $('mkSayi').textContent = sayi(secilen.length, tercih.grup ? ` · ${gruplar.length} ${ad.tekil}` : '');
    kap.append(...window.DocxMasa.tabloOgeleri(gruplar));
  }

  function listeyiCiz() {
    const kap = $('mkListe');
    kap.replaceChildren();
    grupDugmeleri();
    const tablo = tercih.gorunum === 'tablo' && MC && window.DocxMasa;
    $('mkSuz').hidden = !tablo || !makineler.length;
    const bulunan = C.ara(makineler, tercih.ara);
    resimler = C.kartResimleri(makineler, (yol) => !!gorunumBilgisi(yol), modelOzu);
    const sayi = (n, ek) => (tercih.ara || (tablo && tercih.suz) ? `${n} / ${makineler.length} makine` : `${n} makine`) + (ek || '');
    if (!bulunan.length) {
      $('mkSayi').textContent = makineler.length ? sayi(0) : '';
      const bos = el('div', 'panel mk-bos');
      if (!taranmis || tarama) {
        bos.textContent = 'Belgeler okunuyor…';
      } else if (makineler.length) {
        bos.textContent = `"${tercih.ara}" ile eşleşen makine yok.`;
      } else {
        bos.appendChild(el('strong', '', 'Henüz seri numaralı belge yok.'));
        bos.appendChild(el('p', '', 'Uygulamalarda seri numarasıyla başlayan bir proje açtığınızda (ör. "1234567-FİRMA-MODEL") makine kartı burada kendiliğinden oluşur. ' +
          'Uygulamaların bu tarayıcıda veritabanına bağlı olması gerekir; durumları aşağıda.'));
      }
      kap.appendChild(bos);
      $('mkSuz').hidden = true;
      return;
    }
    if (tablo) {
      tabloyuCiz(kap, bulunan, sayi);
      return;
    }
    const izgara = el('div', 'mk-kartlar');
    if (!tercih.grup) {
      $('mkSayi').textContent = sayi(bulunan.length);
      for (const m of C.sirala(bulunan, tercih.sira)) izgara.appendChild(makineKarti(m));
      kap.appendChild(izgara);
      return;
    }
    const ad = GRUP_AD[tercih.grup];
    const gruplar = C.grupla(bulunan, tercih.grup, modelOzu);
    const g = tercih.secili === null ? null : gruplar.find((x) => x.anahtar === tercih.secili);
    if (tercih.secili === null || !g) {
      // Grup kartları (açık grup aramada kalmadıysa da buraya dönülür)
      $('mkSayi').textContent = sayi(bulunan.length, ` · ${gruplar.length} ${ad.tekil}`);
      if (tercih.secili !== null && tercih.ara) {
        const not = el('div', 'panel mk-bos', `Açık ${ad.tekil} grubunda "${tercih.ara}" ile eşleşen makine yok; eşleşen ${ad.tekil} grupları aşağıda.`);
        not.style.marginBottom = '12px';
        kap.appendChild(not);
      } else tercih.secili = null;
      for (const x of gruplar) izgara.appendChild(grupKarti(x));
      kap.appendChild(izgara);
      return;
    }
    $('mkSayi').textContent = sayi(g.makineler.length);
    const bas = el('div', 'mk-grup-bas');
    const geri = el('button', 'mk-geri', `← ${ad.tumu}`);
    geri.type = 'button';
    geri.addEventListener('click', () => {
      tercih.secili = null;
      listeyiCiz();
    });
    bas.appendChild(geri);
    bas.appendChild(el('h2', '', g.anahtar ? g.ad : ad.bos));
    if (g.cesitler.length) bas.appendChild(el('span', 'soluk', g.cesitler.join(' · ')));
    kap.appendChild(bas);
    for (const m of C.sirala(g.makineler, tercih.sira)) izgara.appendChild(makineKarti(m));
    kap.appendChild(izgara);
  }

  /** Listenin altında standart paketler: her biri kendi sayfasına bağlantı */
  function paketleriCiz() {
    const kap = $('mkPaketler');
    kap.hidden = !paketler.length;
    kap.replaceChildren(el('span', 'mk-kaynaklar-ad', 'Standart paketler'), ...paketler.map((p) => {
      const a = el('a', 'cip mk-kaynak', paketAdi(p));
      a.href = `#makine/${p.seri}`;
      a.title = 'Paketin belgelerini aç';
      return a;
    }));
  }

  /* ─── Makinenin sayfası ─────────────────────────────────
     Başlık (seri, model, firma, toplu işler), kalan işler, sonra sekmeler. Sekme adreste yazar (#makine/<seri>/<sekme>,
     kabuk/gezinti.js > SEKMELER) ama tarayıcı geçmişine kayıt eklemez: geri tuşu bir önceki sayfaya döner. */

  const SEKMELER = [
    { id: 'belgeler', ad: 'Belgeler', kap: 'mkBelgeler' },
    { id: 'denetim', ad: 'Denetim', kap: 'mkDenetim' },
    { id: 'kunye', ad: 'Künye', kap: 'mkKunye' },
    { id: 'teknik', ad: 'Teknik dosya', kisa: 'Teknik', kap: 'mkTeknik' },
    { id: 'kilavuz', ad: 'Kılavuz verisi', kisa: 'Kılavuz', kap: 'mkKilavuz' }
  ];
  const PAKET_SEKMELERI = ['belgeler', 'denetim']; // standart paketin sayfasında: kimliği, teslimi yoktur
  let sekme = SEKMELER[0].id;

  function sekmeSec(id, adresle) {
    sekme = SEKMELER.some((x) => x.id === id) ? id : SEKMELER[0].id;
    for (const x of SEKMELER) {
      const d = $(`mkSekme-${x.id}`);
      if (!d) continue;
      const acik = x.id === sekme;
      d.setAttribute('aria-selected', String(acik));
      d.tabIndex = acik ? 0 : -1;
      $(x.kap).hidden = !acik;
    }
    if (adresle) adresYaz();
  }

  /** Açık sekme adres çubuğuna yazılır (geçmişe kayıt eklenmeden): yenileyince ve geri gelince aynı sekme açılır */
  function adresYaz() {
    const a = window.DocxGezinti.adresi({ tur: 'makine', seri: gorunen, sekme });
    if (gorunen && location.hash !== a) history.replaceState(history.state, '', a);
  }

  function sekmeleriCiz(sekmeler) {
    const kap = el('div', 'mk-sekmeler');
    kap.setAttribute('role', 'tablist');
    kap.setAttribute('aria-label', 'Makinenin bölümleri');
    for (const x of sekmeler) {
      const d = el('button', 'mk-sekme');
      d.type = 'button';
      d.id = `mkSekme-${x.id}`;
      d.dataset.k = `s:${x.id}`;
      d.setAttribute('role', 'tab');
      d.setAttribute('aria-controls', x.kap);
      d.appendChild(el('span', x.kisa ? 'mk-sekme-ad uzun' : 'mk-sekme-ad', x.ad));
      if (x.kisa) d.appendChild(el('span', 'mk-sekme-ad kisa', x.kisa));
      d.appendChild(el('span', 'mk-sekme-n'));
      d.addEventListener('click', () => {
        sekmeSec(x.id, true);
        // Uzun bir bölümün altındayken: yeni bölüm başından görünür (sekmeler üstte sabit durur)
        const ust = $('mkDetay').querySelector('.mk-sekmeler').offsetTop;
        if ($('makine').scrollTop > ust) $('makine').scrollTop = ust;
      });
      kap.appendChild(d);
    }
    kap.addEventListener('keydown', (e) => {
      const yon = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!yon) return;
      e.preventDefault();
      const i = sekmeler.findIndex((x) => x.id === sekme);
      sekmeSec(sekmeler[(i + yon + sekmeler.length) % sekmeler.length].id, true);
      $(`mkSekme-${sekme}`).focus();
    });
    return kap;
  }

  /** Sekmedeki sayı: metin boşsa görünmez. sinif: 'hata' | 'uyari' | 'tamam' | '' */
  function sekmeSayisi(id, metin, sinif, ipucu) {
    const d = $(`mkSekme-${id}`);
    if (!d) return;
    const n = d.querySelector('.mk-sekme-n');
    n.textContent = metin;
    n.className = `mk-sekme-n ${sinif || ''}`;
    d.title = ipucu || '';
  }

  /* ─── Onay durumları (kabuk/onay.js) ve makinede kalan işler ── */

  const onaylar = new Map(); // belge kimliği → { durum: 'yok' | 'onayli' | 'degisti' | 'bilinmiyor', zaman }

  /** Makinelerin onay durumu okunur; kayıtlar okunamazsa (anahtar, bağlantı yok) son bilinen kalır */
  async function onaylariOku(liste, taze) {
    if (!window.DocxOnay || !window.DocxOnay.durumlarAl) return;
    try { for (const [id, d] of await window.DocxOnay.durumlarAl(liste, taze)) onaylar.set(id, d); } catch (e) { /* bilinmiyor */ }
  }

  /** Makinenin denetim sayıları { celiski, fark, eksik }: bu oturumdaki denetim, yoksa saklı özet; bilinmiyorsa null */
  function denetimSayilari(m) {
    const d = denetimler.get(m.seri);
    return d && d.durum === 'bitti' && d.imza === denetimImzasi(m) ? denetimSay(d.sonuc) : denetimOzeti(m);
  }

  /** Makinenin satırı: belgelerin durumu, kalan işler, son değişiklik (ana ekranın kuralları: masa-cekirdek > satir) */
  const makineSatiri = (m) => MC.satir(m, { onay: (b) => onaylar.get(b.id) || null, denetim: denetimSayilari, son: (b) => b.degisim || { zaman: b.zaman || 0, mesaj: '' } });

  /** Başlığın altındaki kalan işler ve sekmelerdeki sayılar; tıklayınca işin sekmesi açılır, belgeleri işaretlenir */
  function kalanCiz(m) {
    const kap = $('mkKalan');
    if (!kap || !MC || gorunen !== m.seri) return;
    if (!taranmis) { // ilk okuma sürüyor: belgelerin bir kısmı henüz gelmedi, sayı yanıltır
      sekmeSayisi('belgeler', '…', '', 'Belgeler okunuyor');
      return;
    }
    const s = makineSatiri(m);
    const odak = kap.contains(document.activeElement) ? document.activeElement.dataset.k : '';
    kap.replaceChildren();
    for (const i of C.paketMi(m) ? [] : s.isler) { // paket onaylanmaz, teslim edilmez
      const c = el(i.tur === 'tamam' ? 'span' : 'button', `ms-is ${i.tur}`, i.metin);
      c.title = i.ipucu;
      if (i.tur !== 'tamam') {
        c.type = 'button';
        c.dataset.k = `i:${i.tur}`;
        c.addEventListener('click', () => {
          sekmeSec(i.tur === 'celiski' ? 'denetim' : 'belgeler', true);
          for (const x of $('mkBelgeler').querySelectorAll('.mk-bs')) x.classList.toggle('vurgu', x.dataset.durum === i.tur);
        });
      }
      kap.appendChild(c);
    }
    if (odak) odakla(kap, odak);
    for (const x of $('mkBelgeler').querySelectorAll('.mk-bs')) {
      const b = m.belgeler.find((y) => y.id === x.dataset.belge);
      if (b) x.dataset.durum = MC.belgeDurumu(b, onaylar.get(b.id) || null);
    }
    sekmeSayisi('belgeler', String(m.belgeler.length), '', `${m.belgeler.length} belge`);
    const d = denetimSayilari(m);
    const okunuyor = (denetimler.get(m.seri) || {}).durum === 'okunuyor';
    if (C.denetlenenler(m).length < 2) sekmeSayisi('denetim', '', '', 'Karşılaştırmak için en az iki belge gerekir');
    else if (!d) sekmeSayisi('denetim', okunuyor ? '…' : '', '', okunuyor ? 'Belgeler karşılaştırılıyor' : '');
    else if (d.celiski) sekmeSayisi('denetim', String(d.celiski), 'hata', `${d.celiski} çelişki${d.fark + d.eksik ? `, ${d.fark + d.eksik} küçük fark ya da eksik` : ''}`);
    else if (d.fark + d.eksik) sekmeSayisi('denetim', String(d.fark + d.eksik), 'uyari', 'Çelişki yok; küçük farklar ya da eksikler var');
    else sekmeSayisi('denetim', '✓', 'tamam', 'Çelişki yok');
  }

  const odakla = (kap, k) => { const o = [...kap.querySelectorAll('[data-k]')].find((x) => x.dataset.k === k); if (o) o.focus({ preventScroll: true }); };

  /** Onay değişti ya da okundu (kabuk/onay.js haber verir): kalan işler yenilenir */
  let onayCizimi = 0;
  function onayDegisti(seri) {
    if (gorunen !== seri || onayCizimi) return;
    onayCizimi = requestAnimationFrame(async () => {
      onayCizimi = 0;
      const m = makineler.find((x) => x.seri === seri);
      if (!m) return;
      await onaylariOku([m]);
      kalanCiz(m);
    });
  }

  /** Kapalı duran açıklama; açık bırakılan, bölüm yeniden çizilince de açık kalır */
  const acikAciklamalar = new Set();
  function aciklama(id, baslik, metinler) {
    const d = el('details', 'mk-aciklama');
    d.open = acikAciklamalar.has(id);
    d.addEventListener('toggle', () => { if (d.open) acikAciklamalar.add(id); else acikAciklamalar.delete(id); });
    d.appendChild(el('summary', '', baslik));
    for (const x of metinler) if (x) d.appendChild(el('p', '', x));
    return d;
  }

  /** Belgenin satırı: solda belge (tıklayınca açılır) ve son değişikliği, sağda onayı (kabuk/onay.js) ve geçmişi */
  function belgeSatiri(m, b) {
    const t = C.TUR.get(b.tur);
    const u = uygulamaBilgisi(b.uygulama);
    const kap = el('div', 'mk-bs');
    kap.dataset.belge = b.id;
    const k = el('button', 'mk-belge');
    k.type = 'button';
    k.dataset.belge = b.id;
    k.dataset.k = `b:${b.id}`;
    k.appendChild(simgeImg(b.uygulama, 28));
    const ad = el('span', 'mk-belge-metin');
    ad.appendChild(el('strong', '', t.ad));
    // Proje klasörünün adı yalnız aynı türden birkaç belge varsa ayırt eder; tek belgede ipucunda yazar
    const birkac = m.belgeler.filter((x) => x.tur === b.tur).length > 1;
    ad.appendChild(el('span', 'mk-belge-yer', birkac ? `${u.ad} · ${b.ad}` : u.ad));
    k.appendChild(ad);
    const degisim = el('span', 'mk-belge-son');
    const cip = belgeCipi(b);
    if (cip) degisim.appendChild(cip);
    const son = b.degisim || { zaman: b.zaman, mesaj: '' };
    if (son.zaman) {
      const z = el('span', 'mk-zaman', MC ? MC.tarihKisa(son.zaman) : tarihYaz(son.zaman));
      z.title = `Son değişiklik: ${tarihYaz(son.zaman)}`;
      degisim.appendChild(z);
      if (son.mesaj) degisim.appendChild(el('span', 'mk-belge-mesaj', son.mesaj));
    }
    if (b.ac.pdf) degisim.appendChild(el('span', 'mk-belge-mesaj', 'PDF yeni sekmede açılır'));
    if (kilavuzPdfAcilir(b)) degisim.appendChild(el('span', 'mk-belge-mesaj', 'telefonda onaylı PDF\'i açılır'));
    k.appendChild(degisim);
    k.title = `${t.ad} · ${u.ad}\n${b.ad}${son.zaman ? `\nSon değişiklik: ${tarihYaz(son.zaman)}${son.mesaj ? ` · ${son.mesaj}` : ''}` : ''}`;
    k.addEventListener('click', () => belgeyiAc(b));
    kap.appendChild(k);
    const paket = C.paketMi(m);
    const onay = window.DocxOnay && !paket ? window.DocxOnay.satir(m, b) : null;
    kap.appendChild(onay || el('div', 'mk-onay bos', t.pdf || paket ? '' : 'Onay gerekmez'));
    kap.appendChild(gecmisDugmesi(b));
    if (acikGecmis.has(b.id)) {
      gecmisOku(b); // belge bu arada değiştiyse yeni kayıtlarıyla (değişmediyse yeniden okunmaz)
      kap.appendChild(gecmisKutusu(b));
    }
    return kap;
  }

  /** Belgenin bu cihazla depo arasındaki durumu (sorun yoksa null) */
  function belgeCipi(b) {
    const cip = (metin, sinif, ipucu) => { const c = el('em', `cip ${sinif}`, metin); c.title = ipucu; return c; };
    if (b.bekliyor) return cip('Depoya gönderilmedi', 'uyari', 'Bu cihazda değişti; uygulama açıkken kendiliğinden gönderilir.');
    if (b.uzak && !b.yerel && KAYNAK.get(b.uygulama).vt && durumlar.get(b.uygulama).yerel) return cip('Bu cihaza inmedi', '', 'Depoda var; uygulama açılınca bu cihaza iner.');
    if (inmedi(b)) return cip('Bu bilgisayara inmedi', '', 'docx-veri\'de var; guncelle.cmd bu bilgisayardaki klasöre indirir.');
    if (b.klasorde === 'yeni') return cip('Depoya gönderilmedi', 'uyari', 'Kılavuzun değişikliği yalnız bu bilgisayardaki klasörde; docx-veri\'ye git ile gönderilir.');
    if (b.klasorde) return cip('Bu bilgisayardaki kopya eski', '', 'docx-veri\'de kılavuzun daha yeni hâli var; guncelle.cmd bu bilgisayara indirir.');
    return null;
  }

  /* ─── Belgenin geçmişi: depodaki son kayıtları (yalnız okuma) ── */

  const EN_GECMIS = 15;
  const acikGecmis = new Set(); // belge kimliği
  const gecmisler = new Map(); // belge kimliği → { imza, durum: 'okunuyor' | 'bitti' | 'hata', liste: [{ zaman, mesaj, adres }], hata }

  function gecmisDugmesi(b) {
    const d = el('button', 'mk-gecmis-dugme');
    d.type = 'button';
    d.dataset.k = `g:${b.id}`;
    d.title = 'Değişiklik geçmişi';
    d.setAttribute('aria-label', `${C.TUR.get(b.tur).ad}: değişiklik geçmişi`);
    d.setAttribute('aria-expanded', String(acikGecmis.has(b.id)));
    d.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4.5v4.2h4.2M12 7.8V12l2.8 1.8"/></svg>';
    d.addEventListener('click', () => {
      if (acikGecmis.has(b.id)) acikGecmis.delete(b.id);
      else {
        acikGecmis.add(b.id);
        gecmisOku(b);
      }
      gecmisCiz(b);
    });
    return d;
  }

  function gecmisCiz(b) {
    const satir = [...document.querySelectorAll('#mkBelgeler .mk-bs')].find((x) => x.dataset.belge === b.id);
    if (!satir) return;
    const acik = acikGecmis.has(b.id);
    satir.querySelector('.mk-gecmis-dugme').setAttribute('aria-expanded', String(acik));
    const eski = satir.querySelector('.mk-gecmis');
    if (eski) eski.remove();
    if (acik) satir.appendChild(gecmisKutusu(b));
  }

  async function gecmisOku(b) {
    const imza = (MC && degisimImzasi(b)) || '';
    const eski = gecmisler.get(b.id);
    if (eski && eski.imza === imza && eski.durum !== 'hata') return;
    const kayit = { imza, durum: 'okunuyor', liste: [], hata: '' };
    gecmisler.set(b.id, kayit);
    try {
      const dep = belgeDeposu(b);
      if (!dep || !MC) throw new Error('GitHub anahtarı yok (ana ekran > Veri bağlantısı)');
      const yol = b.uygulama === KILAVUZ ? `projects/${b.ad}` : MC.degisimYolu(b);
      if (!yol) throw new Error('Belge henüz depoda değil');
      const v = await gh(`${depoKoku(dep)}/commits?path=${encodeURIComponent(`${dep.klasor ? `${dep.klasor}/` : ''}${yol}`)}&per_page=${EN_GECMIS}`, dep.token);
      kayit.liste = MC.gecmis(v, b.seri);
      kayit.durum = 'bitti';
    } catch (e) {
      kayit.durum = 'hata';
      kayit.hata = (e && e.message) || String(e);
    }
    gecmisCiz(b);
  }

  function gecmisKutusu(b) {
    const kap = el('div', 'mk-gecmis');
    const k = gecmisler.get(b.id);
    if (!k || k.durum === 'okunuyor') {
      kap.appendChild(el('p', 'soluk', 'Geçmiş okunuyor…'));
      return kap;
    }
    if (k.durum === 'hata' || !k.liste.length) {
      kap.appendChild(el('p', 'soluk', k.hata ? `Geçmiş okunamadı: ${k.hata}` : 'Depoda kaydı yok.'));
      return kap;
    }
    const ul = el('ol');
    for (const x of k.liste) {
      const li = el('li');
      const z = el('span', 'mk-zaman', MC.tarihKisa(x.zaman));
      z.title = tarihYaz(x.zaman);
      li.append(z, el('span', 'mk-gecmis-mesaj', x.mesaj || 'Uygulamadan kaydedildi'));
      if (x.adres) {
        const a = el('a', '', 'GitHub\'da gör');
        a.href = x.adres;
        a.target = '_blank';
        a.rel = 'noopener';
        a.title = 'Bu kayıtta nelerin değiştiği (GitHub oturumu gerekir)';
        li.appendChild(a);
      }
      ul.appendChild(li);
    }
    kap.appendChild(ul);
    if (k.liste.length === EN_GECMIS) kap.appendChild(el('p', 'soluk', `Son ${EN_GECMIS} kayıt gösteriliyor.`));
    return kap;
  }

  /* ─── Kalan işler yazı olarak: Claude'a verilecek görev ── */

  async function panoyaYaz(metin) {
    try {
      await navigator.clipboard.writeText(metin);
      return true;
    } catch (e) { /* izin yok ya da güvenli olmayan adres: eski yol */ }
    const t = el('textarea');
    t.value = metin;
    t.style.cssText = 'position:fixed;opacity:0;left:0;top:0';
    document.body.appendChild(t);
    t.select();
    let oldu = false;
    try { oldu = document.execCommand('copy'); } catch (e) { /* desteklenmiyor */ }
    t.remove();
    return oldu;
  }

  /** kapsam: 'hepsi' (makinede kalan bütün işler) | 'denetim' (yalnız çelişkiler) */
  async function gorevKopyala(m, kapsam) {
    const d = denetimler.get(m.seri);
    const kl = kilavuzlar.get(m.seri);
    const kl_ = kl && kl.durum === 'bitti' ? kl.satirlar : [];
    const say = (x) => kl_.filter((r) => r.durum === x).length;
    const klasor = (b) => (b ? `docx-veri/${b.uygulama}/` : '');
    const metin = MC.gorevMetni({
      seri: m.seri, model: m.model, firma: m.firma, kapsam,
      belgeler: m.belgeler.map((b) => ({ ad: C.TUR.get(b.tur).ad, durum: MC.belgeDurumu(b, onaylar.get(b.id) || null) })),
      bulgular: d && d.durum === 'bitti' ? d.sonuc.bulgular.map((g) => ({ seviye: g.seviye, baslik: g.baslik, aciklama: g.aciklama,
        kayitlar: g.kayitlar.map((k) => { const b = C.belgeBul(m, k.belge); const y = k.kaynak || {};
          return { belge: belgeAdi(m, k.belge), yer: k.yer || '', deger: k.ham || '', ayrik: !!k.ayrik, dosya: y.dosya ? klasor(b) + y.dosya : '', satir: y.satir || 0 }; }) })) : null,
      eksikTurler: C.TURLER.filter((t) => t.pdf && !m.turler.includes(t.id)).map((t) => t.ad),
      kilavuz: { doldur: say('doldur'), farkli: say('farkli'), belirsiz: say('belirsiz') }
    });
    const oldu = await panoyaYaz(metin);
    bildir(oldu ? 'Görev kopyalandı: VS Code\'da Claude\'a yapıştırın.' : 'Kopyalanamadı: tarayıcı panoya yazmaya izin vermedi.', oldu);
  }

  function gorevDugmesi(m, kapsam) {
    const d = el('button', 'btn btn-sm mk-gorev', 'Görev kopyala');
    d.type = 'button';
    d.title = kapsam === 'denetim' ? 'Çelişkileri belgesi, yeri ve değeriyle yazı olarak kopyalar; VS Code\'da Claude\'a yapıştırıp düzelttirin'
      : 'Bu makinede kalan işleri yazı olarak kopyalar; VS Code\'da Claude\'a yapıştırın';
    d.addEventListener('click', () => gorevKopyala(m, kapsam));
    return d;
  }

  /* ─── Sayfanın çizimi ──────────────────────────────────── */

  function basligiCiz(m) {
    const bas = el('div', 'mk-detay-bas');
    const paket = C.paketMi(m);
    resimler = C.kartResimleri(paket ? paketler : makineler, (yol) => !!gorunumBilgisi(yol), modelOzu);
    const r = resimler.get(m.seri);
    // Seri numarasından tahmin edilen modelin görünüşü başlıkta gösterilmez: burada makinenin kendisi beklenir
    if (r && r.benzer !== 'tahmin') bas.appendChild(resimAlani(r, 'LayoutX görünüşü (STEP modelinden)'));
    const ad = el('div', 'mk-bas-ad');
    ad.appendChild(el('h1', 'mk-baslik', paket ? paketAdi(m) : m.seri));
    const alt = el('div', 'mk-detay-alt');
    alt.appendChild(el('strong', '', paket ? 'Standart paket' : m.model || 'Model yazılmamış'));
    if (paket) alt.appendChild(el('span', '', m.paket ? m.paket.anlatir : 'Paketin tanımı okunamadı: makinelere tanımlanamaz'));
    else if (m.firma) alt.appendChild(el('span', '', m.firma));
    ad.appendChild(alt);
    bas.appendChild(ad);
    const dugmeler = el('div', 'mk-bas-dugmeler');
    // Standart paket: modeli bir pakete uyan makinede eksik belgeler tek seferde (kabuk/paket.js); belgeler okunmadan bilinmez
    const sp = window.DocxPaket && taranmis && !paket ? window.DocxPaket.tanimlaDugmesi(m, `btn btn-sm${m.belgeler.length ? '' : ' btn-primary'}`) : null;
    if (sp) dugmeler.appendChild(sp);
    // Toplu PDF: bütün belgeler yeniden üretilip "<seri>-<FİRMA>-<MODEL> TECHNICAL DOCUMENTS" klasörüne (kabuk/toplu-pdf.js)
    if (window.DocxTopluPdf && C.topluPlan(m).length) {
      const tp = el('button', 'btn btn-sm btn-primary mk-toplu', 'Toplu PDF');
      tp.type = 'button';
      tp.title = `Bütün belgeler PDF olarak: ${C.topluKlasorAdi(m)}`;
      tp.addEventListener('click', () => window.DocxTopluPdf.ac(m));
      dugmeler.appendChild(tp);
    }
    // Toplu onay: PDF'i olan bütün belgeler sırayla Drive'a (kabuk/onay.js); tek belge kendi satırındaki düğmeyle
    const to = window.DocxOnay && window.DocxOnay.topluDugme && !paket ? window.DocxOnay.topluDugme(m) : null;
    if (to) dugmeler.appendChild(to);
    if (MC && !paket) dugmeler.appendChild(gorevDugmesi(m, 'hepsi'));
    bas.appendChild(dugmeler);
    return bas;
  }

  function belgeleriCiz(m) {
    const kap = el('section');
    const paket = C.paketMi(m);
    const P = window.DocxPaket;
    const ust = paket ? el('p', 'mk-paket', 'Buradaki değişiklik yalnız bundan sonra tanımlanan makinelere girer; önceden tanımlananların belgeleri değişmez.') : P ? P.serit(m) : null;
    if (ust) kap.appendChild(ust);
    for (const grup of C.GRUPLAR) {
      const belgeler = m.belgeler.filter((b) => C.TUR.get(b.tur).grup === grup);
      if (!belgeler.length) continue;
      kap.appendChild(el('h2', '', grup));
      const liste = el('div', 'mk-belgeler');
      for (const b of belgeler) liste.appendChild(belgeSatiri(m, b));
      kap.appendChild(liste);
    }
    // İlk okuma bitmeden "yok" denmez: kaynaklar sırayla okunur, belge az sonra gelebilir
    if (!taranmis) kap.appendChild(el('p', 'mk-eksik', 'Belgeler okunuyor…'));
    const eksik = taranmis && !paket ? C.TURLER.filter((t) => !m.turler.includes(t.id)) : [];
    if (eksik.length) {
      const K = window.DocxKayit;
      const uymayan = P ? P.uymayan(m) : ''; // serisinin paketi var, makineye uyan yok
      if (!m.belgeler.length) {
        const bos = el('div', 'panel mk-bos');
        bos.append(el('strong', '', 'Bu makinenin henüz belgesi yok.'), el('p', '', P && P.uyan(m)
          ? 'Bu modelin standart paketi var: yukarıdaki "Standart paketi tanımla" paketin belgelerini bu makine için oluşturur. Aşağıdan tek tek de başlatılabilir.'
          : 'Aşağıdan bir belge başlatın: uygulaması yeni belge ekranında açılır, seri numarası, müşteri ve model kendiliğinden yazılır.'));
        kap.appendChild(bos);
      }
      if (uymayan) kap.appendChild(el('p', 'mk-eksik', uymayan));
      const p = el('div', 'mk-eksik');
      p.appendChild(el('span', 'mk-eksik-ad', m.belgeler.length ? 'Bu makinede henüz yok' : 'Yeni belge'));
      for (const t of eksik) {
        // Yeni belge ekranı bilinen tür makinenin bilgisiyle başlar (kabuk/kayit.js); öbürlerinde uygulama açılır
        const baslar = !!K && K.baslar(t.id);
        const a = el(baslar ? 'button' : 'a', 'mk-eksik-tur');
        a.dataset.k = `e:${t.id}`;
        if (baslar) {
          a.type = 'button';
          a.title = `${t.ad} başlat: ${uygulamaBilgisi(t.uygulama).ad} yeni belge ekranında açılır, makinenin bilgisi yazılır`;
          a.addEventListener('click', () => K.baslat(m.seri, t.id));
        } else {
          a.href = `#${t.uygulama}`;
          a.title = `${uygulamaBilgisi(t.uygulama).ad} uygulamasını aç`;
        }
        a.append(simgeImg(t.uygulama, 16), el('span', '', t.ad));
        p.appendChild(a);
      }
      kap.appendChild(p);
    }
    return kap;
  }

  function detayiCiz(seri) {
    const kap = $('mkDetay');
    // Belgeler arkada yeniden okununca sayfa yeniden çizilir: kaydırma ve odak yerinde kalır
    const kaydirma = $('makine').scrollTop;
    const odak = kap.contains(document.activeElement) ? document.activeElement.dataset.k || '' : '';
    kap.replaceChildren();
    const m = makineBul(seri);
    // Makinelere dönüş üst çubuktaki izden (Ana ekran › Makineler › seri)
    if (!m) {
      kap.appendChild(el('h1', 'mk-baslik', seri));
      const bos = el('div', 'panel mk-bos', !taranmis || tarama ? 'Belgeler okunuyor…' : '');
      if (taranmis && !tarama) {
        bos.appendChild(el('strong', '', 'Bu seri numarasıyla belge bulunamadı.'));
        if (window.DocxKayit) {
          bos.appendChild(el('p', '', 'Yeni bir makineyse kaydını açın: müşteri ve model bir kez yazılır, belgeleri buradan başlatılır.'));
          const d = el('button', 'btn btn-primary btn-sm', 'Makine kaydı aç');
          d.type = 'button';
          d.addEventListener('click', () => window.DocxKayit.ac(seri));
          bos.appendChild(d);
        }
      }
      kap.appendChild(bos);
      return;
    }
    const kalan = el('div', 'mk-kalan');
    kalan.id = 'mkKalan';
    const paket = C.paketMi(m);
    const sekmeler = paket ? SEKMELER.filter((x) => PAKET_SEKMELERI.includes(x.id)) : SEKMELER;
    kap.append(basligiCiz(m), kalan, sekmeleriCiz(sekmeler));
    const icerik = { belgeler: belgeleriCiz(m), denetim: el('section'), kunye: el('section'), teknik: el('section'), kilavuz: el('section') };
    for (const x of sekmeler) {
      const b = icerik[x.id];
      b.id = x.kap;
      b.className = 'mk-panel';
      b.setAttribute('role', 'tabpanel');
      b.setAttribute('aria-labelledby', `mkSekme-${x.id}`);
      kap.appendChild(b);
    }
    sekmeSec(sekmeler.some((x) => x.id === sekme) ? sekme : '');
    denetimDoldur($('mkDenetim'), m);
    if (!paket) {
      kunyeDoldur($('mkKunye'), m);
      teknikDoldur($('mkTeknik'), m);
      kilavuzDoldur($('mkKilavuz'), m);
    }
    kalanCiz(m);
    if (kaydirma) $('makine').scrollTop = kaydirma;
    if (odak) odakla(kap, odak);
    if (!paket) onaylariOku([m]).then(() => kalanCiz(m));
    denetimBaslat(m);
  }

  /* Liste ve belge kartları yalnız gösterilen şey değişince yeniden çizilir: yeniden okuma sürerken tıklanan kart
     elin altından gitmez. Kaynak durumları her seferinde çizilir. */
  let sonImza = '';
  function cizHemen() {
    kaynaklariCiz();
    $('mkDurum').textContent = tarama && taranmis ? 'yenileniyor…' : '';
    $('mkListeAlani').hidden = gorunen !== null;
    $('mkDetay').hidden = gorunen === null;
    const m = gorunen === null ? null : makineBul(gorunen);
    // Boş liste ve bulunamayan makinede mesaj okumanın bitip bitmediğine bağlı
    const bos = gorunen === null ? !makineler.length : !m;
    const lx = durumlar.get('layoutx');
    const gorunumImza = [lx.uzak && lx.uzak.gorunumler ? [...lx.uzak.gorunumler.values()].map((v) => v.sha) : [],
      lx.yerel && lx.yerel.gorunumler ? [...lx.yerel.gorunumler] : []];
    // Listede onay ve denetim sayıları da satırdadır; makinenin sayfasında yalnız başlığı değiştirirler (kalanCiz)
    const liste = gorunen === null ? [tercih, [...onaylar].map(([id, d]) => [id, d.durum]), ozetSayaci, new Date().toDateString()] : [];
    const imza = JSON.stringify([gorunen, liste, gorunumImza, taranmis, bos && taranmis && !tarama,
      durumlar.get('documentx').klasor,
      hepsi().map((x) => [x.seri, x.model, x.firma, x.son, x.kayitBelgesi ? x.kayitBelgesi.dosyalar[0].sha : x.kayitBozuk, x.paket || null,
        x.belgeler.map((b) => [b.id, b.bekliyor, b.yerel, b.uzak, b.klasorde, b.degisim || b.zaman])])]);
    if (imza !== sonImza) {
      sonImza = imza;
      if (gorunen === null) { listeyiCiz(); paketleriCiz(); }
      else detayiCiz(gorunen);
    }
    if (gorunen === null) listeyiTamamla();
    document.title = gorunen === null ? 'Makineler · DOCX' : `${gorunen}${m && modelYazisi(m) ? ` · ${modelYazisi(m)}` : ''} · DOCX`;
    if (kabuk && kabuk.izGuncelle) kabuk.izGuncelle(); // üst çubuktaki izde makinenin modeli
  }

  /** Listedeki satırların belgelerden çıkmayan kısmı: onay durumları okunur, sonra özeti geçersiz makineler birer birer arkada
      denetlenir. Liste görünürken çalışır; biten her makine satırına yansır */
  let tamamlama = null;
  let tamamlanan = 0; // hangi okumanın listesi tamamlandı (okumaSayisi)
  function listeyiTamamla() {
    const gorunur = () => gorunen === null && !$('makine').hidden && !document.hidden && !tarama;
    if (tamamlama || tamamlanan === okumaSayisi || !MC || !gorunur()) return;
    const okuma = okumaSayisi;
    tamamlama = (async () => {
      await onaylariOku(makineler);
      ciz();
      for (const m of C.sirala(makineler, 'son')) {
        if (!gorunur()) return; // sayfadan çıkıldı: dönüşte kaldığı yerden
        if (C.denetlenenler(m).length < 2 || denetimOzeti(m)) continue;
        if (await ozetDenetle(m).catch(() => null)) ciz();
      }
      tamamlanan = okuma;
    })().catch(() => {}).then(() => { tamamlama = null; });
  }

  /* ─── Tutarlılık denetimi ──────────────────────────────── */
  /* Makinenin belgeleri okunur (bu cihazdaki kopya → bilgisayardaki klasör → GitHub deposu), değerler karşılaştırılır.
     Sonuç belgelerin imzasıyla saklanır: belgeler değişmedikçe sayfaya dönüşte yeniden okunmaz. Uygulama verisine yazılmaz. */

  const DB = window.DocxDenetimBelgeler;
  const AYNI_ANDA = 6; // aynı anda en çok bu kadar GitHub isteği
  const BLOB_SINIRI = 12 * 1024 * 1024;
  const OZET_ANAHTARI = 'docx_denetim_ozet'; // makine kartlarındaki sayılar: { seri: { imza, celiski, fark, eksik } }
  let ozetSayaci = 0; // her kayıtta artar: liste yeni sayılarla yeniden çizilir
  const blobOnbellek = new Map(); // sha → Promise<metin> (içerik sha ile değişmez, oturum boyunca saklanır)
  const denetimler = new Map(); // seri → { imza, durum: 'okunuyor' | 'bitti' | 'hata', ilerleme: [okunan, toplam], sonuc, hata }
  let istekSayisi = 0;
  const istekSirasi = [];

  async function sinirli(fn) {
    if (istekSayisi >= AYNI_ANDA) await new Promise((r) => istekSirasi.push(r));
    istekSayisi += 1;
    try {
      return await fn();
    } finally {
      istekSayisi -= 1;
      const sonraki = istekSirasi.shift();
      if (sonraki) sonraki();
    }
  }

  const metne = (bayt) => (bayt ? new TextDecoder().decode(bayt) : null);
  const depoYolu = (d, yol) => `${d.klasor ? `${d.klasor}/` : ''}${yol}`.split('/').filter(Boolean).map(encodeURIComponent).join('/');

  /** Depodaki dosya (yolu ile; sha bilinmiyorsa): ham içerik, yoksa null */
  async function ghHam(url, token) {
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), ZAMAN_ASIMI_MS);
    try {
      const res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw+json', Authorization: `Bearer ${token}` }, signal: ctrl.signal });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`GitHub hatası ${res.status}`);
      return await res.text();
    } catch (e) {
      if (ctrl.signal.aborted) throw new Error('GitHub zamanında yanıt vermedi');
      throw e;
    } finally {
      clearTimeout(zaman);
    }
  }

  async function klasordenOku(kok, yol) {
    const parcalar = yol.split('/').filter(Boolean);
    let h = kok;
    for (const p of parcalar.slice(0, -1)) h = await h.getDirectoryHandle(p);
    return (await (await h.getFileHandle(parcalar[parcalar.length - 1])).getFile()).text();
  }

  /** pdf.js (ELECTRICX'inki) yalnız denetlenen makinede elektrik şeması varsa yüklenir */
  const PDFJS = 'apps/electricx/SEMA/uygulama/';
  let pdfjsSozu = null;
  function pdfjsYukle() {
    if (!pdfjsSozu) {
      pdfjsSozu = new Promise((coz, red) => {
        const s = document.createElement('script');
        s.src = `${PDFJS}pdf.min.js`;
        s.onload = () => {
          const p = window.pdfjsLib;
          if (!p) { red(new Error('PDF okuyucu yüklenemedi')); return; }
          p.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.js`;
          coz(p);
        };
        s.onerror = () => { s.remove(); red(new Error('PDF okuyucu yüklenemedi')); };
        document.head.appendChild(s);
      });
      pdfjsSozu.catch(() => { pdfjsSozu = null; });
    }
    return pdfjsSozu;
  }
  // PDF'ler sırayla okunur: ana ekran bütün makineleri arkada denetlerken bellekte tek büyük dosya durur
  let pdfSirasi = Promise.resolve();
  const pdfSayfalari = new Map(); // sha → Promise<sayfalar> (içerik sha ile değişmez)

  async function klasordenListe(kok, klasor) {
    let h = kok;
    for (const p of klasor.split('/').filter(Boolean)) h = await h.getDirectoryHandle(p);
    return (await icindekiler(h, 'file')).map(([ad]) => ad);
  }

  /* Bu oturumda düzeltmeyle depoya yazılan dosyalar: uygulama eşitleyene kadar bu cihazdaki kopya eskidir; okuma buradan.
     Depoda daha yeni sürüm görülürse (başka cihaz) kayıt atılır. */
  const yazilanlar = new Map(); // '<uygulama>|<yol>' → { metin, kimlik }

  /** Denetimin okuyucusu: yollar uygulamanın veri klasörüne göre (makine sayfasının yolları) */
  const okuyucu = {
    async oku(b, yol) {
      if (b.uygulama === C.KAYIT.uygulama && denemeler.has(yol)) return (denemeler.get(yol) || {}).metin || null;
      const k = KAYNAK.get(b.uygulama);
      const d = durumlar.get(b.uygulama);
      const uzakta = d.uzak && d.uzak.get(yol);
      const yazilan = yazilanlar.get(`${b.uygulama}|${yol}`);
      if (yazilan) {
        if (!uzakta || uzakta.sha === yazilan.kimlik) return yazilan.metin;
        yazilanlar.delete(`${b.uygulama}|${yol}`);
      }
      // Bu cihazdaki kopya: bekleyen değişiklik yoksa ve depodaki kimlik başkaysa eskidir (depodan okunur)
      const yerelde = d.yerel && d.yerel.get(yol);
      const eski = !!(yerelde && !yerelde.bekliyor && yerelde.kimlik && uzakta && uzakta.sha && yerelde.kimlik !== uzakta.sha);
      if (k.vt && !eski) {
        const bayt = await yerelBayt(k.vt, yol);
        if (bayt) return metne(bayt);
      }
      if (d.kok) {
        try { return await klasordenOku(d.kok, yol); } catch (e) { /* klasörde yok: depoya bakılır */ }
      }
      const dep = d.ayar || (inmedi(b) ? belgeDeposu(b) : null);
      if (!dep) return null;
      const dosya = b.dosyalar.find((f) => f.yol === yol && f.sha);
      if (!dosya) return sinirli(() => ghHam(`${depoKoku(dep)}/contents/${depoYolu(dep, yol)}`, dep.token));
      if (dosya.boyut > BLOB_SINIRI) throw new Error('dosya çok büyük');
      if (!blobOnbellek.has(dosya.sha)) {
        const p = sinirli(() => depoBayt(dep, dosya.sha)).then(metne);
        p.catch(() => blobOnbellek.delete(dosya.sha));
        blobOnbellek.set(dosya.sha, p);
      }
      return blobOnbellek.get(dosya.sha);
    },
    /** PDF'in yazıları (kabuk/sema-cekirdek.js > sayfalar). Bu cihazdaki kopya eskiyse depodan; hiçbir yerde yoksa null */
    async pdf(b, yol) {
      const k = KAYNAK.get(b.uygulama);
      const d = durumlar.get(b.uygulama);
      const uzakta = d.uzak && d.uzak.get(yol);
      const yerelde = d.yerel && d.yerel.get(yol);
      const eski = !!(yerelde && !yerelde.bekliyor && yerelde.kimlik && uzakta && uzakta.sha && yerelde.kimlik !== uzakta.sha);
      const dosya = b.dosyalar.find((f) => f.yol === yol);
      const oku = async () => {
        let bayt = k.vt && !eski ? await yerelBayt(k.vt, yol) : null;
        const sha = (uzakta && uzakta.sha) || (dosya && dosya.sha);
        if (!bayt && d.ayar && sha) {
          if (dosya && dosya.boyut > BLOB_SINIRI) throw new Error('dosya çok büyük');
          bayt = await sinirli(() => depoBayt(d.ayar, sha));
        }
        return bayt ? window.DocxSemaCekirdek.sayfalar(await pdfjsYukle(), bayt) : null;
      };
      const anahtar = yerelde && yerelde.bekliyor ? '' : (uzakta && uzakta.sha) || '';
      if (anahtar && pdfSayfalari.has(anahtar)) return pdfSayfalari.get(anahtar);
      const soz = pdfSirasi.then(oku);
      pdfSirasi = soz.catch(() => {});
      if (anahtar) {
        pdfSayfalari.set(anahtar, soz);
        soz.catch(() => pdfSayfalari.delete(anahtar));
      }
      return soz;
    },
    async liste(b, klasor) {
      const d = durumlar.get(b.uygulama);
      if (d.kok) {
        try { return await klasordenListe(d.kok, klasor); } catch (e) { /* klasörde yok */ }
      }
      const dep = d.ayar || (inmedi(b) ? belgeDeposu(b) : null);
      if (!dep) return null;
      const v = await sinirli(() => gh(`${depoKoku(dep)}/contents/${depoYolu(dep, klasor)}`, dep.token, true));
      return Array.isArray(v) ? v.filter((e) => e.type === 'file').map((e) => e.name) : null;
    }
  };

  /* ─── Düzeltme: belgenin dosyasına yazma (karşılaştırma ekranından, kullanıcı onayıyla) ── */

  const BOM = [0xef, 0xbb, 0xbf];
  const bomlu = (b) => b && b.length >= 3 && b[0] === BOM[0] && b[1] === BOM[1] && b[2] === BOM[2];
  /** Yeni metnin baytları: dosyanın başında BOM varsa korunur */
  function yeniBaytlar(metin, bomVar) {
    const g = new TextEncoder().encode(metin);
    if (!bomVar) return g;
    const out = new Uint8Array(g.length + 3);
    out.set(BOM);
    out.set(g, 3);
    return out;
  }
  function base64(bayt) {
    let ikili = '';
    for (let i = 0; i < bayt.length; i += 0x8000) ikili += String.fromCharCode.apply(null, bayt.subarray(i, i + 0x8000));
    return btoa(ikili);
  }
  const DEGISTI = 'Dosya bu arada değişmiş (başka yerden kaydedilmiş). Belgeleri yeniden okuyup tekrar deneyin.';
  /** Depodaki dosya beklenen hâlinde değil (başka yerden yazıldı, açıldı ya da silindi): yazılmadı. degisti: kabuk/kayit.js yeni hâli okur */
  const degistiHatasi = (ileti) => Object.assign(new Error(ileti || DEGISTI), { degisti: true });

  /** Uygulama belgeyi klasörde mi tutuyor (DocumentX; klasör modundaki R&AX) */
  function klasordeMi(b) {
    const k = KAYNAK.get(b.uygulama);
    if (!k.klasor) return false;
    return !k.ayar || ayarOku(k.ayar).mode === 'klasor';
  }

  /** Klasöre yazma izni (tıklamayla birlikte istenir; DocumentX uygulaması izin aldıysa sorulmaz) */
  async function yazmaIzni(belgeler) {
    const gorulen = new Set();
    for (const b of belgeler) {
      if (!b || !klasordeMi(b) || gorulen.has(b.uygulama)) continue;
      gorulen.add(b.uygulama);
      const d = durumlar.get(b.uygulama);
      const h = d.secilen || d.kok;
      if (!h) throw new Error(`${uygulamaBilgisi(b.uygulama).ad} klasörü bu tarayıcıda açık değil; uygulamayı açıp klasörü seçin.`);
      let izin = 'prompt';
      try { izin = await h.queryPermission({ mode: 'readwrite' }); } catch (e) { /* desteklenmiyor */ }
      if (izin !== 'granted') izin = await h.requestPermission({ mode: 'readwrite' });
      if (izin !== 'granted') throw new Error(`${uygulamaBilgisi(b.uygulama).ad} klasörüne yazma izni verilmedi.`);
    }
  }

  async function klasoreYaz(kok, yol, metin, eski) {
    const parcalar = yol.split('/').filter(Boolean);
    let h = kok;
    for (const p of parcalar.slice(0, -1)) h = await h.getDirectoryHandle(p);
    const fh = await h.getFileHandle(parcalar[parcalar.length - 1]);
    const simdi = new Uint8Array(await (await fh.getFile()).arrayBuffer());
    if (new TextDecoder().decode(simdi) !== eski) throw degistiHatasi();
    const w = await fh.createWritable();
    await w.write(yeniBaytlar(metin, bomlu(simdi)));
    await w.close();
  }

  const icerikAdresi = (dep, yol) => `${depoKoku(dep)}/contents/${depoYolu(dep, yol)}`;

  /** GitHub'a yazma isteği (PUT, DELETE, POST, PATCH). Döner: yanıtın gövdesi; hata anlaşılır yazıyla (test modunda hatanın
      testModu alanı true: sunucu yazmayı 403 ile çevirir, araclar/test-koruma.js). gonder: fetch'in yerine (test modunda paket
      tanımlamanın deneme ucu) */
  async function yazmaIstegi(dep, adres, yontem, govde, gonder) {
    const ctrl = new AbortController();
    const body = JSON.stringify(govde);
    const zaman = setTimeout(() => ctrl.abort(), ZAMAN_ASIMI_MS + body.length / 20); // büyük gövde yavaş bağlantıda (20 KB/sn) da gitsin
    let res;
    let j;
    try {
      res = await (gonder || fetch)(adres, {
        method: yontem,
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${dep.token}`, 'Content-Type': 'application/json' },
        body,
        signal: ctrl.signal
      });
      j = await res.json().catch(() => null);
    } catch (e) {
      throw new Error(ctrl.signal.aborted ? 'GitHub zamanında yanıt vermedi' : 'İnternet bağlantısı yok');
    } finally {
      clearTimeout(zaman);
    }
    if (res.ok) return j || {};
    // 422: dosya ya da dal beklenen hâlinde değil; git nesnesi yazarken (ağaç, commit, blob) isteğin kendisi geçersizdir
    if (res.status === 409 || (res.status === 422 && !/\/git\/(trees|commits|blobs)$/.test(adres))) throw degistiHatasi();
    if (res.status === 401) throw new Error('Erişim anahtarı geçersiz ya da süresi dolmuş');
    if (res.status === 403 && /^TEST MODU/.test((j && j.message) || '')) throw Object.assign(new Error('Test modu: depoya yazma kapalı'), { testModu: true });
    if (res.status === 403 || res.status === 404) throw new Error('Anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli)');
    throw new Error(`GitHub hatası ${res.status}`);
  }

  /** GitHub: dosyanın şimdiki hâli okunur, düzeltmenin dayandığı metinle (eski) aynıysa dosya kimliğiyle yazılır (arada
      değiştiyse GitHub da reddeder). eski null: yeni dosya (varsa yazılmaz). Döner: { kimlik (yeni dosya kimliği), boyut, commit } */
  async function depoyaYaz(dep, yol, metin, eski, mesaj) {
    const v = await sinirli(() => gh(icerikAdresi(dep, yol), dep.token, true));
    const varMi = !!(v && v.sha);
    if (varMi && eski === null) throw degistiHatasi('Bu dosya depoda zaten var (başka cihazda açılmış olabilir). Sayfayı yenileyip tekrar deneyin.');
    if (!varMi && eski !== null) throw degistiHatasi('Dosya depoda bulunamadı (silinmiş ya da taşınmış olabilir).');
    let simdi = null;
    if (varMi) {
      // İçerik API'si 1 MB'tan büyük dosyanın içeriğini vermez: dosya kimliğiyle okunur
      simdi = v.content && v.encoding === 'base64' ? Uint8Array.from(atob(v.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)) : await depoBayt(dep, v.sha);
      if (new TextDecoder().decode(simdi) !== eski) throw degistiHatasi();
    }
    const bayt = yeniBaytlar(metin, bomlu(simdi));
    const j = await yazmaIstegi(dep, icerikAdresi(dep, yol), 'PUT', Object.assign({ message: mesaj, content: base64(bayt) }, varMi ? { sha: v.sha } : {}));
    return { kimlik: j.content && j.content.sha, boyut: bayt.length, commit: j.commit && j.commit.sha };
  }

  /** Depoya yazılan dosya listeye ve okuyucuya girer: depo yeniden okunmadan yeni hâli görünür */
  function yazilaniAl(uygulama, yol, metin, r) {
    if (!r.kimlik) return;
    const d = durumlar.get(uygulama);
    yazilanlar.set(`${uygulama}|${yol}`, { metin, kimlik: r.kimlik });
    blobOnbellek.set(r.kimlik, Promise.resolve(metin));
    const kayit = !!C.kayitSerisi(uygulama, yol);
    const onceki = d.uzak ? d.uzak.get(yol) : null;
    if (!onceki && !kayit) return;
    const yeni = { sha: r.kimlik, boyut: r.boyut };
    // İçeriği de listede duran dosyalar (makine kaydı, seri numarası yalnız içinde yazan layout)
    if (kayit || onceki.icerik) {
      yeni.icerik = jsonMetni(metin);
      depoIcerikleri.set(r.kimlik, yeni.icerik);
    }
    if (!d.uzak) d.uzak = new Map();
    d.uzak.set(yol, yeni);
  }

  /**
   * Belgenin bir dosyasını yazar. eski: düzeltmenin dayandığı metin (dosya o arada değiştiyse yazılmaz).
   * Klasörle çalışan uygulamada klasöre; öbürlerinde GitHub deposuna (bu cihazda gönderilmemiş değişiklik varsa yazılmaz).
   */
  async function yaz(b, yol, metin, eski, mesaj) {
    const k = KAYNAK.get(b.uygulama);
    const d = durumlar.get(b.uygulama);
    const ad = uygulamaBilgisi(b.uygulama).ad;
    if (inmedi(b)) throw new Error(uretilemez(b));
    if (klasordeMi(b)) {
      if (!d.kok) throw new Error(`${ad} klasörü bu tarayıcıda açık değil; uygulamayı açıp klasörü seçin.`);
      await klasoreYaz(d.kok, yol, metin, eski);
      return { yer: 'klasor' };
    }
    const yerelde = d.yerel && d.yerel.get(yol);
    if (k.vt && yerelde && yerelde.bekliyor) {
      throw new Error(`${ad}: bu dosyada bu cihazda gönderilmemiş değişiklik var. Önce ${ad}'i açıp değişikliğin gönderilmesini bekleyin.`);
    }
    const dep = d.ayar;
    if (!dep) throw new Error(`${ad} bu tarayıcıda GitHub deposuna bağlı değil; düzeltmeyi uygulamada yapın.`);
    const r = await depoyaYaz(dep, yol, metin, eski, mesaj);
    yazilaniAl(b.uygulama, yol, metin, r); // dosya kimliği yenilenir (makine kartı ve denetimin imzası)
    return { yer: 'depo', commit: r.commit };
  }

  /* ─── Makine kaydı (penceresi kabuk/kayit.js) ──────────────── */

  // Test modunda depoya yazılamaz: açılan, düzeltilen ya da silinen kayıt yalnız bu pencerede, yenilenene kadar durur
  const denemeler = new Map(); // yol → { metin, icerik, sha, boyut } | null (silindi)
  function denemelerle(uzak) {
    if (!denemeler.size) return uzak;
    const out = new Map(uzak || []);
    for (const [yol, x] of denemeler) if (x) out.set(yol, x); else out.delete(yol);
    return out;
  }

  function kayitDeposu() {
    const dep = depoAyari(KAYNAK.get(C.KAYIT.uygulama), null);
    if (!dep) throw new Error('GitHub anahtarı yok (ana ekran > Veri bağlantısı)');
    return dep;
  }

  /** Kaydın depodaki şimdiki metni (pencere bununla dolar, yazarken bununla karşılaştırılır); kayıt yoksa null */
  async function kaydiOku(seri) {
    const yol = C.kayitYolu(seri);
    if (denemeler.has(yol)) return (denemeler.get(yol) || {}).metin || null;
    const dep = kayitDeposu();
    return sinirli(() => ghHam(icerikAdresi(dep, yol), dep.token));
  }

  /** Yazılan kayıt listeye girer; süren okuma eski listeyle bitebilir, o yüzden önce o beklenir */
  async function listeyeAl(is) {
    if (tarama) await tarama;
    is();
    hesapla();
    ciz();
  }

  /** eski: pencere açılırken okunan metin (kaydiOku; yeni kayıtta null). Döner: { deneme: test modunda true (depoya yazılmadı) } */
  async function kaydiYaz(kayit, eski) {
    const yol = C.kayitYolu(kayit.seri);
    const metin = C.kayitMetni(Object.assign({}, kayit, { guncelleme: new Date().toISOString() }));
    let deneme = denemeler.has(yol);
    let r = null;
    if (!deneme) {
      try {
        r = await depoyaYaz(kayitDeposu(), yol, metin, eski, `docx: ${kayit.seri} makine kaydı ${eski === null ? 'açıldı' : 'düzeltildi'}`);
      } catch (e) {
        if (!e.testModu) throw e;
        deneme = true;
      }
    }
    await listeyeAl(() => {
      if (deneme) denemeler.set(yol, { metin, icerik: JSON.parse(metin), sha: `deneme-${Date.now()}`, boyut: metin.length });
      else yazilaniAl(C.KAYIT.uygulama, yol, metin, r);
    });
    return { deneme };
  }

  /** Yalnız kayıt silinir, belgelere dokunulmaz (geçmişi depoda kalır) */
  async function kaydiSil(seri) {
    const yol = C.kayitYolu(seri);
    let deneme = denemeler.has(yol);
    if (!deneme) {
      const dep = kayitDeposu();
      const v = await sinirli(() => gh(icerikAdresi(dep, yol), dep.token, true));
      try {
        if (v && v.sha) await yazmaIstegi(dep, icerikAdresi(dep, yol), 'DELETE', { message: `docx: ${seri} makine kaydı silindi`, sha: v.sha });
      } catch (e) {
        if (!e.testModu) throw e;
        deneme = true;
      }
    }
    await listeyeAl(() => {
      if (deneme) { denemeler.set(yol, null); return; }
      const d = durumlar.get(C.KAYIT.uygulama);
      if (d.uzak) d.uzak.delete(yol);
      yazilanlar.delete(`${C.KAYIT.uygulama}|${yol}`);
    });
    return { deneme };
  }

  const KIMLIK_TURLERI = ['bom', 'layout', 'garanti', 'ce', 'risk']; // müşterinin tam adını ve üretim yılını yazan belgeler
  const kimlikler = new Map(); // seri → { imza, soz }
  /** Makinenin kimliği (C.kimlik): kaydı; yoksa belgelerinden (denetim bittiyse olgularından, bitmediyse kimlik yazan
      belgeleri okunur). Makine bilinmiyorsa null */
  function kimlikOku(seri) {
    const m = makineler.find((x) => x.seri === seri);
    if (!m) return Promise.resolve(null);
    if (m.kayit || !DB) return Promise.resolve(C.kimlik(m));
    const d = denetimler.get(seri);
    if (d && d.durum === 'bitti') return Promise.resolve(C.kimlik(m, d.sonuc.olgular));
    const imza = denetimImzasi(m);
    const eski = kimlikler.get(seri);
    if (eski && eski.imza === imza) return eski.soz;
    const okunan = KIMLIK_TURLERI.map((t) => m.belgeler.find((b) => b.tur === t)).filter(Boolean);
    const soz = Promise.all(okunan.map((b) => DB.OKUYUCULAR[b.tur](b, okuyucu).then((t) => t.olgular, () => []))).then((l) => C.kimlik(m, l.flat()));
    kimlikler.set(seri, { imza, soz });
    return soz;
  }

  /* ─── Belge onayı (kabuk/onay.js: Onayla → Drive): makine sayfasının depo ve bu cihaz yardımcıları ── */

  const baytlar = (x) => (!x ? null : x instanceof Uint8Array ? x : new Uint8Array(x));
  async function klasorDizini(kok, klasor) {
    let h = kok;
    for (const p of klasor.split('/').filter(Boolean)) h = await h.getDirectoryHandle(p);
    return h;
  }
  /** docx-veri'nin kökü ortak anahtarla (onay kayıtları, paket tanımlama); anahtar yoksa null */
  function ortakDepo() {
    const token = ortakAnahtar();
    return token ? { repo: ORTAK_DEPO, token, klasor: '', api: apiAdresi({ uygulama: 'docx' }, null) } : null;
  }
  if (window.DocxOnay) {
    window.DocxOnay.baglan({
      degisti: onayDegisti,
      /** Bitmiş denetimde belgenin geçtiği çelişkilerin başlıkları (b yoksa makinenin bütün çelişkileri): onaydan önce sorulur */
      celiskiler: (m, b) => {
        const d = denetimler.get(m.seri);
        if (!d || d.durum !== 'bitti') return [];
        return d.sonuc.bulgular.filter((g) => g.seviye === 'celiski' && (!b || g.kayitlar.some((k) => DB.anaBelge(k.belge) === b.id))).map((g) => g.baslik);
      },
      ortakDepo,
      gh,
      depoKoku,
      depoBayt,
      base64,
      bildir,
      yerelBekliyor: (b, yol) => {
        const d = durumlar.get(b.uygulama);
        const y = d && d.yerel && d.yerel.get(yol);
        return !!(y && y.bekliyor);
      },
      /** Bu cihazdaki kopya (uygulamanın veritabanı, sonra bilgisayardaki klasör); yoksa null */
      yerelBayt: async (b, yol) => {
        const k = KAYNAK.get(b.uygulama);
        const d = durumlar.get(b.uygulama);
        if (k.vt) {
          const x = baytlar(await yerelBayt(k.vt, yol));
          if (x) return x;
        }
        if (!d.kok) return null;
        const parcalar = yol.split('/').filter(Boolean);
        const h = await klasorDizini(d.kok, parcalar.slice(0, -1).join('/'));
        return new Uint8Array(await (await (await h.getFileHandle(parcalar[parcalar.length - 1])).getFile()).arrayBuffer());
      },
      /** Onaydan önce belgenin uygulaması yeniden okunur (bu cihazdaki kopya + depo). Döner: belgenin şimdiki hâli, listeden
          çıktıysa null */
      tazele: async (b) => {
        const k = KAYNAK.get(b.uygulama);
        if (k) await kaynakTara(k, true);
        for (const m of makineler) {
          const x = m.belgeler.find((y) => y.id === b.id);
          if (x) return x;
        }
        return null;
      },
      /** Kaynağın kaçıncı okunuşu: klasör belgelerinin değişip değişmediğine her okumada yeniden bakılır */
      taramaNo: (uygulama) => { const d = durumlar.get(uygulama); return d ? d.taramaNo : 0; },
      /** Klasör belgesinin (DocumentX projesi) dosyaları: [{ yol, dosya: File }]; klasör açık değilse null.
          girer(yol): yalnız bu dosyalar açılır (öbürleri okunmaz) */
      klasorDosyalari: async (b, klasor, girer) => {
        const d = durumlar.get(b.uygulama);
        if (d && d.ayar && klasorSecilmedi()) return depoKlasoru(d.ayar, b, klasor, girer);
        if (inmedi(b)) return depoKlasoru(belgeDeposu(b), b, klasor, girer);
        if (!d || !d.kok) return null;
        const out = [];
        const gez = async (h, onek) => {
          for (const [ad, c] of await icindekiler(h, 'file')) {
            if (!girer || girer(`${onek}${ad}`)) out.push({ yol: `${onek}${ad}`, dosya: await c.getFile() });
          }
          for (const [ad, c] of await icindekiler(h, 'directory')) await gez(c, `${onek}${ad}/`);
        };
        await gez(await klasorDizini(d.kok, klasor), klasor.endsWith('/') ? klasor : `${klasor}/`);
        return out;
      },
      uretilemez,
      /** Belgenin depodaki son kaydının zamanı (ms); tarihler okunuyorsa beklenir, okunamadıysa 0 */
      sonKayit: async (b) => {
        await degisimleriOku();
        const z = depodakiDegisim(b);
        return z ? z.zaman : 0;
      }
    });
  }

  /* ─── Standart paket (kabuk/paket.js): makine sayfasının depo yardımcıları ── */

  if (window.DocxPaket) {
    // Test modunda yazma test sunucusunun deneme ucuna gider: belgeler yalnız o oturumda görünür (araclar/test-koruma.js)
    const denemeYaz = window.__docxTest ? window.__docxTest.denemeYaz : null;
    window.DocxPaket.baglan({
      bul: (seri) => makineler.find((x) => x.seri === seri) || null,
      paketler: () => paketler,
      kilavuzlariOku: kilavuzAgaciOku,
      kimlik: kimlikOku,
      ortakDepo, depoKoku, gh, ghHam, depoBayt, sinirli, base64, bildir,
      yaz: (dep, adres, yontem, govde) => yazmaIstegi(dep, adres, yontem, govde, denemeYaz),
      denemeMi: () => !!denemeYaz,
      oku: (b, yol) => okuyucu.oku(b, yol),
      /** Okunamayan kaynaklar: makinede hangi belgelerin olduğu bilinmeden paket tanımlanmaz */
      okunamayan: () => KAYNAKLAR.filter((k) => durumlar.get(k.uygulama).hata).map((k) => uygulamaBilgisi(k.uygulama).ad),
      /** Belgeler tek commit'te depoya yazıldı: kaynaklar yeniden okunur, makine yeni belgeleriyle görünür */
      yazildi: async (seri) => {
        denemeler.delete(C.kayitYolu(seri)); // kayıt da bu commit'te
        if (tarama) await tarama;
        await tara(true);
        await degisimleriOku();
      }
    });
  }

  /** Klasör belgesinin depodaki dosyaları [{ yol, sha }]; klasörün kimliği bilinmiyorsa null */
  async function depoKlasoru(dep, b, klasor, girer) {
    const k = b.dosyalar.find((f) => f.yol === klasor);
    if (!k || !k.sha) return null;
    const v = await sinirli(() => gh(`${depoKoku(dep)}/git/trees/${k.sha}?recursive=1`, dep.token, false, true));
    return ((v && v.tree) || []).filter((e) => e.type === 'blob').map((e) => ({ yol: `${klasor}${e.path}`, sha: e.sha })).filter((f) => !girer || girer(f.yol));
  }

  /** Belgenin PDF'i bu tarayıcıda üretilemiyorsa nedeni ('' engel yok): kılavuzun kaynağı bilgisayardaki klasördür */
  function uretilemez(b) {
    if (inmedi(b)) return 'Kılavuz docx-veri\'de hazır, bu bilgisayara henüz inmedi: önce guncelle.cmd\'yi çalıştırın';
    return b.uygulama === KILAVUZ && klasorSecilmedi()
      ? 'Kılavuzun PDF\'i ve onayı, kılavuz klasörünün olduğu bilgisayarda alınır (bu tarayıcıda DocumentX klasörü seçilmemiş)' : '';
  }

  /** Telefonda / tablette kılavuz klasörü yoktur: kılavuza dokununca Drive'daki onaylı PDF'i açılır */
  const kilavuzPdfAcilir = (b) => b.uygulama === KILAVUZ && klasorSecilmedi() && !!window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;

  const DENETIM_SURUMU = 2; // denetimin kapsamı değişince artar: saklanan sayılar yeniden hesaplanır (2: elektrik şeması)
  const denetimImzasi = (m) => JSON.stringify([DENETIM_SURUMU, ...C.denetlenenler(m).map((b) => [b.id, b.zaman, b.bekliyor, b.dosyalar.map((f) => f.sha || '')])]);

  function ozetler() {
    const v = ayarOku(OZET_ANAHTARI);
    return v && typeof v === 'object' ? v : {};
  }

  function denetimSay(r) {
    const say = (s) => r.bulgular.filter((x) => x.seviye === s).length;
    return { celiski: say('celiski'), fark: say('fark'), eksik: say('eksik') };
  }

  function ozetKaydet(seri, imza, r) {
    if (r.belgeler.some((x) => x.durum === 'okunamadi')) return; // okunamayan belgeyle çıkan sayı saklanmaz (eksik olabilir)
    try {
      const o = ozetler();
      o[seri] = Object.assign({ imza }, denetimSay(r));
      ozetSayaci += 1;
      localStorage.setItem(OZET_ANAHTARI, JSON.stringify(o));
    } catch (e) { /* tarayıcı depolaması kapalı: kartta sayı görünmez */ }
  }

  /** Makinenin son denetiminin sayıları { celiski, fark, eksik }; belgeler o zamandan beri değiştiyse null */
  function denetimOzeti(m) {
    const o = DB && ozetler()[m.seri];
    return o && o.imza === denetimImzasi(m) ? o : null;
  }

  /** Ana ekran ve makine listesi: özeti geçersiz makine arkada denetlenir, yalnız sayıları saklanır. Döner: özet
      (denetlenemediyse null). Belgesi okunamadığı için sayısı saklanamayan makine aynı hâliyle yeniden denenmez. */
  const denenen = new Map(); // seri → denetlenen hâlin imzası
  async function ozetDenetle(m) {
    const o = denetimOzeti(m);
    if (o || !DB || tarama || !taranmis) return o;
    const imza = denetimImzasi(m);
    const hal = `${klasorAcik(m)}|${imza}`;
    if (denenen.get(m.seri) === hal) return null;
    denenen.set(m.seri, hal);
    ozetKaydet(m.seri, imza, await DB.denetle(m, okuyucu));
    return denetimOzeti(m);
  }

  // Kılavuz klasörü izin bekliyorken yapılan denetim, izin gelince geçersizdir (belgeler değişmese de)
  const klasorAcik = (m) => m.belgeler.some((b) => b.uygulama === 'documentx') && !!durumlar.get('documentx').kok;

  /** Belgeler bulunduktan sonra çağrılır; aynı belgeler için sonuç zaten varsa yeniden okunmaz (zorla: Yeniden denetle).
      Döner: denetimin bitişi (sonuç ya da hata; başlamadıysa null) */
  function denetimBaslat(m, zorla) {
    if (!DB || !m || tarama || !taranmis) return null;
    const imza = denetimImzasi(m);
    const eski = denetimler.get(m.seri);
    const klasor = klasorAcik(m);
    if (eski && eski.imza === imza && eski.klasor === klasor && (eski.durum === 'okunuyor' || (!zorla && eski.durum === 'bitti'))) return eski.soz || null;
    if (zorla) { blobOnbellek.clear(); pdfSayfalari.clear(); }
    const durum = { imza, klasor, durum: 'okunuyor', ilerleme: [0, 0], sonuc: null, hata: '', soz: null };
    denetimler.set(m.seri, durum);
    denetimCiz(m.seri);
    durum.soz = DB.denetle(m, okuyucu, { ilerleme: (a, t) => { durum.ilerleme = [a, t]; denetimCiz(m.seri); } })
      .then((r) => {
        durum.sonuc = r;
        durum.durum = 'bitti';
        ozetKaydet(m.seri, imza, r);
        if (!C.paketMi(m)) { // paketin sayfasında bu sekmeler yok
          kilavuzHazirla(m, durum);
          riskHazirla(m, durum);
        }
        return durum;
      })
      .catch((e) => {
        durum.durum = 'hata';
        durum.hata = (e && e.message) || String(e);
        return durum;
      })
      .finally(() => denetimCiz(m.seri));
    return durum.soz;
  }

  const SEVIYE_ADI = { celiski: 'Çelişki', fark: 'Fark', eksik: 'Eksik' };

  function belgeAdi(m, id) {
    const b = C.belgeBul(m, id);
    if (!b) return id;
    const t = C.TUR.get(b.tur).ad;
    const ayni = m.belgeler.filter((x) => x.tur === b.tur).length > 1;
    const alt = DB.altKaynak(id);
    return `${ayni ? `${t} (${b.ad})` : t}${alt ? ` · ${alt}` : ''}`;
  }

  /** Bulgu: tıklayınca karşılaştırma ekranı (belgeler yan yana, çelişen satırlar işaretli, düzeltme); kayıttaki belge adı o
      belgeyi solda açar */
  function bulguOgesi(m, g, sira) {
    const li = el('li', `mk-bulgu ${g.seviye}`);
    const karsilastir = window.DocxKarsilastir;
    if (karsilastir) {
      li.classList.add('acilir');
      li.tabIndex = 0;
      li.title = 'Belgeleri yan yana aç, çelişen yerleri gör ve düzelt';
      li.addEventListener('click', (e) => { if (!e.target.closest('button') && !window.getSelection().toString()) karsilastirAc(m, sira); });
      li.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === li) { e.preventDefault(); karsilastirAc(m, sira); } });
    }
    const bas = el('div', 'mk-bulgu-bas');
    bas.appendChild(el('span', `mk-seviye ${g.seviye}`, SEVIYE_ADI[g.seviye] || g.seviye));
    bas.appendChild(el('strong', '', g.baslik));
    if (karsilastir) {
      const ac = el('button', 'mk-bulgu-ac', 'Karşılaştır ve düzelt');
      ac.type = 'button';
      ac.addEventListener('click', () => karsilastirAc(m, sira));
      bas.appendChild(ac);
    }
    li.appendChild(bas);
    if (g.aciklama) li.appendChild(el('p', 'mk-bulgu-acik', g.aciklama));
    const ul = el('ul', 'mk-kayitlar');
    for (const [ki, k] of g.kayitlar.entries()) {
      const b = C.belgeBul(m, k.belge);
      const satir = el('li', k.ayrik ? 'ayrik' : '');
      if (k.ayrik) satir.title = 'Bu kayıt öbür belgelerle uyuşmuyor';
      const ad = belgeAdi(m, k.belge);
      const dugme = el('button', 'mk-kayit-belge');
      dugme.type = 'button';
      if (b) {
        dugme.appendChild(simgeImg(b.uygulama, 16));
        if (karsilastir) {
          dugme.title = `${ad}: karşılaştırmada solda aç`;
          dugme.addEventListener('click', () => karsilastirAc(m, sira, ki));
        } else {
          dugme.title = `${ad} · ${uygulamaBilgisi(b.uygulama).ad}: belgeyi aç`;
          dugme.addEventListener('click', () => belgeyiAc(b));
        }
      } else dugme.disabled = true;
      dugme.appendChild(el('span', '', ad));
      satir.appendChild(dugme);
      satir.appendChild(el('span', 'mk-kayit-yer', k.yer || ''));
      const deger = el('span', 'mk-kayit-deger', k.ham || '');
      deger.title = k.ham || '';
      satir.appendChild(deger);
      ul.appendChild(satir);
    }
    li.appendChild(ul);
    return li;
  }

  /** Bölümün ilk satırı: özet solda, düğmeler sağda. Döner: özetin yazılacağı öğe */
  function bolumBasi(kutu, ...dugmeler) {
    kutu.replaceChildren();
    const bas = el('div', 'mk-denetim-bas');
    const ozet = el('span', 'mk-denetim-ozet');
    ozet.setAttribute('role', 'status');
    bas.append(ozet, ...dugmeler.filter(Boolean));
    kutu.appendChild(bas);
    return ozet;
  }

  function denetimDoldur(kutu, m) {
    const durum = denetimler.get(m.seri);
    const bitti = !!durum && durum.durum === 'bitti';
    const dugme = el('button', 'btn btn-sm', 'Yeniden denetle');
    dugme.type = 'button';
    dugme.title = 'Belgeleri yeniden okuyup karşılaştır';
    dugme.disabled = !DB || !!tarama || !durum || durum.durum === 'okunuyor';
    dugme.addEventListener('click', () => denetimBaslat(m, true));
    const ozet = bolumBasi(kutu, bitti && durum.sonuc.bulgular.length && MC ? gorevDugmesi(m, 'denetim') : null, dugme);
    if (!DB) {
      ozet.textContent = 'Denetim dosyaları yüklenemedi; sayfayı yenileyin.';
      return;
    }
    if (!durum || durum.durum === 'okunuyor') {
      const [a, t] = durum ? durum.ilerleme : [0, 0];
      ozet.textContent = !durum ? 'Belgeler bulunuyor…' : t ? `Belgeler okunuyor… ${a} / ${t}` : 'Belgeler okunuyor…';
      ozet.classList.add('soluk');
      return;
    }
    if (durum.durum === 'hata') {
      ozet.textContent = `Denetlenemedi: ${durum.hata}`;
      ozet.classList.add('hata');
      return;
    }
    const r = durum.sonuc;
    const say = (s) => r.bulgular.filter((x) => x.seviye === s).length;
    const okunan = r.belgeler.filter((x) => x.durum === 'okundu' && !C.kayitMi(x.belge)).length;
    // Makine kaydı da karşılaştırmaya girer ama belge sayılmaz: tek belge kayıtla karşılaştırılır
    const kayitla = okunan === 1 && !!m.kayit;
    const yeter = okunan >= 2 || kayitla;
    const okunanYazi = kayitla ? '1 belge makine kaydıyla karşılaştırıldı' : `${okunan} belge karşılaştırıldı`;
    const parcalar = [];
    if (say('celiski')) parcalar.push(`${say('celiski')} çelişki`);
    if (say('fark')) parcalar.push(`${say('fark')} küçük fark`);
    if (say('eksik')) parcalar.push(`${say('eksik')} eksik`);
    ozet.textContent = parcalar.length ? `${parcalar.join(' · ')} · ${okunanYazi}`
      : yeter ? `${okunanYazi}, çelişki bulunmadı` : 'Karşılaştırmak için en az iki okunabilen belge gerekir';
    ozet.classList.add(say('celiski') ? 'hata' : parcalar.length ? 'uyari' : yeter ? 'tamam' : 'soluk');
    if (r.bulgular.length) {
      const liste = el('ol', 'mk-bulgular');
      r.bulgular.forEach((g, i) => liste.appendChild(bulguOgesi(m, g, i)));
      kutu.appendChild(liste);
    }
    const okunamayan = r.belgeler.filter((x) => x.durum === 'okunamadi');
    const atlanan = r.belgeler.filter((x) => x.durum === 'atlandi');
    if (okunamayan.length) kutu.appendChild(el('p', 'mk-denetim-not uyari', `Okunamadı: ${okunamayan.map((x) => `${belgeAdi(m, x.belge)} (${x.neden})`).join(' · ')}`));
    kutu.appendChild(aciklama('denetim', 'Neler karşılaştırılıyor?', [
      'Model, müşteri, seri ve rapor numaraları; besleme, güç, akım, ana şalter, IP, kumanda gerilimi, hava basıncı, tank, ısıtıcı, pompa, ' +
      'sıcaklık, ağırlık, ölçüler, gürültü; aynı görevdeki parçaların kodları, elektrik şemasındaki pano parçaları, pano ile BOM stok adetleri, P&ID / pnömatik / makine kaydı ' +
      'kodları; kapaktaki revizyon, "kapandı" aksiyonun açık önlemi, değeri girilmemiş test, kılavuzun orijinal dili, metinde geçen seri ' +
      'numaraları. Serbest metindeki anlam farkları bu denetime girmez.',
      atlanan.length ? `Karşılaştırılmayan: ${atlanan.map((x) => `${belgeAdi(m, x.belge)} (${x.neden})`).join(' · ')}` : ''
    ]));
  }

  /** Görünen makinenin denetimden çıkan bölümleri yeniden çizilir (sayfanın geri kalanı yerinde kalır) */
  function denetimCiz(seri) {
    const m = gorunen === seri && $('mkDenetim') ? makineBul(seri) : null;
    if (!m) return;
    denetimDoldur($('mkDenetim'), m);
    if (!C.paketMi(m)) {
      kunyeDoldur($('mkKunye'), m);
      teknikDoldur($('mkTeknik'), m);
    }
    kalanCiz(m);
  }

  /* ─── Makine künyesi (kabuk/denetim-cekirdek.js > kunye) ───────
     Makinenin ana bilgileri tek yerde, değerin sahibi olan belgeden; kaç belgenin söylediği ve çelişki. Denetimin
     olgularından hesaplanır (belgeler yeniden okunmaz); çelişkiye tıklayınca karşılaştırma ekranı açılır.
     Makine kaydı buradan açılır ve düzeltilir (kabuk/kayit.js). */

  const KUNYE_DURUM = { celiski: 'Çelişki', fark: 'Küçük fark', tamam: 'Belgeler tutuyor', tek: 'Yalnız bir belgede', yok: 'Belgelerde yok' };

  function kayitDugmesi(m) {
    if (!window.DocxKayit) return null;
    const acik = m.kayit || m.kayitBozuk;
    const d = el('button', 'btn btn-sm', acik ? 'Kaydı düzenle' : 'Makine kaydı aç');
    d.type = 'button';
    d.dataset.k = 'kayit';
    d.title = acik ? 'Müşteri, model, üretim yılı, teslim tarihi'
      : 'Makinenin kimliği tek yerde dursun: yeni belgelere kendiliğinden yazılır, çelişkide doğru değer sayılır';
    d.addEventListener('click', () => window.DocxKayit.ac(m.seri));
    return d;
  }

  function kunyeDoldur(kutu, m) {
    const ozet = bolumBasi(kutu, kayitDugmesi(m));
    if (m.kayitBozuk) kutu.appendChild(el('p', 'mk-denetim-not uyari', 'Makine kaydı okunamadı (dosya bozuk): bilgiler belgelerden. "Kaydı düzenle" ile yeniden yazın.'));
    const DC = window.DocxDenetimCekirdek;
    const durum = denetimler.get(m.seri);
    if (!DC || !DC.kunye || !durum || durum.durum !== 'bitti' || !durum.sonuc) {
      ozet.textContent = durum && durum.durum === 'hata' ? 'Belgeler okunamadığı için çıkarılamadı' : 'Belgeler okunuyor…';
      ozet.classList.add('soluk');
      return;
    }
    const r = durum.sonuc;
    const gruplar = DC.kunye(r.olgular, r.bulgular, m.belgeler, m);
    const satirlar = gruplar.flatMap((g) => g.satirlar);
    const say = (d) => satirlar.filter((s) => s.durum === d).length;
    const sorun = say('celiski') + say('fark');
    const kaynagi = !m.kayit ? 'belgelerden' : m.belgeler.length ? 'makine kaydı ve belgelerden' : 'makine kaydından';
    ozet.textContent = `${satirlar.length - say('yok')} bilgi ${kaynagi}${sorun ? ` · ${say('celiski') ? `${say('celiski')} çelişki` : ''}${say('celiski') && say('fark') ? ' · ' : ''}${say('fark') ? `${say('fark')} küçük fark` : ''}` : ''}`;
    ozet.classList.add(say('celiski') ? 'hata' : say('fark') ? 'uyari' : 'tamam');
    const izgara = el('div', 'mk-kunye');
    for (const g of gruplar) {
      const dolu = g.satirlar.filter((s) => s.durum !== 'yok');
      if (!dolu.length) continue;
      const grup = el('div', 'mk-kunye-grup');
      grup.appendChild(el('h3', '', g.ad));
      const dl = el('dl');
      for (const s of dolu) {
        dl.appendChild(el('dt', '', s.ad));
        const dd = el('dd', `mk-kunye-deger ${s.durum}`);
        const kaynakAdi = s.kaynak ? belgeAdi(m, s.kaynak.belge) : '';
        const kayittan = !!s.kaynak && C.kayitMi(s.kaynak.belge);
        dd.title = `${s.durum === 'tek' && kayittan ? 'Yalnız makine kaydında' : KUNYE_DURUM[s.durum]}${s.kaynak ? ` · ${kaynakAdi}${s.kaynak.sahip ? ' (değerin sahibi)' : ''} › ${s.kaynak.yer || ''}: ${s.kaynak.ham || ''}` : ''}`;
        dd.appendChild(el('span', 'mk-kunye-metin', s.deger));
        const alt = el('span', 'mk-kunye-kaynak', `${kaynakAdi}${s.belgeSayisi > (kayittan ? 0 : 1) ? ` · ${s.belgeSayisi} belge` : ''}`);
        dd.appendChild(alt);
        if (s.bulgu && window.DocxKarsilastir) {
          const sira = r.bulgular.indexOf(s.bulgu);
          const d = el('button', `mk-seviye ${s.durum}`, SEVIYE_ADI[s.durum] || s.durum);
          d.type = 'button';
          d.title = 'Belgeleri yan yana aç, çelişen yerleri gör ve düzelt';
          d.addEventListener('click', () => karsilastirAc(m, sira));
          dd.appendChild(d);
        }
        dl.appendChild(dd);
      }
      grup.appendChild(dl);
      izgara.appendChild(grup);
    }
    kutu.appendChild(izgara);
    const eksik = satirlar.filter((s) => s.durum === 'yok').map((s) => s.ad);
    if (eksik.length && m.belgeler.length) kutu.appendChild(el('p', 'mk-denetim-not', `Belgelerde yok: ${eksik.join(' · ')}`));
    kardesCiz(kutu, m);
  }

  /* ─── Model + fark: aynı modeldeki makineler; temel makineyle künye ve BOM farkı (istenince hesaplanır) ── */

  const farklar = new Map(); // "<seri>|<temel>" → { durum: 'hesaplaniyor' | 'bitti' | 'hata', kunye, bom, hata }

  function kardesCiz(kutu, m) {
    const KCx = window.DocxKilavuzCekirdek;
    if (!KCx || !KCx.modelKardesleri) return;
    const kardesler = KCx.modelKardesleri(m, makineler);
    if (!kardesler.length) return;
    const p = el('p', 'mk-denetim-not mk-kardes');
    p.appendChild(document.createTextNode('Aynı model: '));
    kardesler.forEach((x, i) => {
      if (i) p.appendChild(document.createTextNode(' · '));
      const a = el('a', '', `${x.seri}${x.turler.includes('kilavuz') ? ' (kılavuzu var)' : ''}`);
      a.href = `#makine/${encodeURIComponent(x.seri)}`;
      p.appendChild(a);
    });
    const temel = kardesler.find((x) => x.turler.includes('kilavuz')) || kardesler[0];
    const fk = farklar.get(`${m.seri}|${temel.seri}`);
    if (!fk || fk.durum === 'hata') {
      const d = el('button', 'btn btn-sm', `${temel.seri} ile farkı göster`);
      d.type = 'button';
      d.title = 'Temel makinenin belgeleri okunur; künye ve BOM farkı gösterilir (yeni kılavuz temelinkinden yalnız farklar değiştirilerek yazılır)';
      d.addEventListener('click', () => farkHesapla(m, temel));
      p.appendChild(document.createTextNode(' '));
      p.appendChild(d);
    }
    kutu.appendChild(p);
    if (!fk) return;
    if (fk.durum === 'hesaplaniyor') {
      kutu.appendChild(el('p', 'mk-denetim-not soluk', `${temel.seri} okunuyor, fark hesaplanıyor…`));
      return;
    }
    if (fk.durum === 'hata') {
      kutu.appendChild(el('p', 'mk-denetim-not uyari', `Fark hesaplanamadı: ${fk.hata}`));
      return;
    }
    const f = el('div', 'mk-fark');
    f.appendChild(el('h3', '', `Fark: temel ${temel.seri} → ${m.seri}`));
    if (fk.kunye.length) {
      const t = el('table', 'mk-fark-tablo');
      const bas = el('tr');
      for (const h of ['Bilgi', temel.seri, m.seri]) bas.appendChild(el('th', '', h));
      t.appendChild(bas);
      for (const x of fk.kunye) {
        const tr = el('tr');
        tr.appendChild(el('td', '', x.ad));
        tr.appendChild(el('td', '', x.a || '—'));
        tr.appendChild(el('td', '', x.b || '—'));
        t.appendChild(tr);
      }
      f.appendChild(t);
    } else f.appendChild(el('p', 'mk-denetim-not', 'Künyede fark yok.'));
    if (fk.bom) {
      const b = fk.bom;
      const liste = (l) => l.map((x) => `${x.kod} ${x.ad}`).join(' · ');
      f.appendChild(el('p', 'mk-denetim-not', `BOM: ${b.eklenen.length} eklenen · ${b.cikan.length} çıkan · ${b.adet.length} adedi değişen parça`
        + `${b.eklenen.length ? `. Eklenen: ${liste(b.eklenen.slice(0, 12))}${b.eklenen.length > 12 ? ' …' : ''}` : ''}`
        + `${b.cikan.length ? `. Çıkan: ${liste(b.cikan.slice(0, 12))}${b.cikan.length > 12 ? ' …' : ''}` : ''}`));
    }
    kutu.appendChild(f);
  }

  async function farkHesapla(m, temel) {
    const anahtar = `${m.seri}|${temel.seri}`;
    const kayit = { durum: 'hesaplaniyor', kunye: [], bom: null, hata: '' };
    farklar.set(anahtar, kayit);
    const ciz = () => { const k = $('mkKunye'); const g = makineler.find((x) => x.seri === m.seri); if (k && g && gorunen === m.seri) kunyeDoldur(k, g); };
    ciz();
    try {
      const DC = window.DocxDenetimCekirdek;
      const KCx = window.DocxKilavuzCekirdek;
      const bu = denetimler.get(m.seri);
      if (!bu || !bu.sonuc) throw new Error('bu makinenin denetimi bitmedi');
      const r = await DB.denetle(temel, okuyucu);
      kayit.kunye = KCx.kunyeFarki(DC.kunye(r.olgular, r.bulgular, temel.belgeler, temel), DC.kunye(bu.sonuc.olgular, bu.sonuc.bulgular, m.belgeler, m));
      const bomOku = async (x) => {
        const b = x.belgeler.find((y) => y.tur === 'bom');
        const yol = dosyaYolu(b, /proje\.json$/);
        return b && yol ? okuyucu.oku(b, yol).then(jsonMetni).catch(() => null) : null;
      };
      const [ba, bm] = await Promise.all([bomOku(temel), bomOku(m)]);
      kayit.bom = ba && bm ? KCx.bomFarki(ba, bm) : null;
      kayit.durum = 'bitti';
    } catch (e) {
      kayit.durum = 'hata';
      kayit.hata = (e && e.message) || String(e);
    }
    ciz();
  }


  /* ─── Kılavuz verisi (kabuk/kilavuz-cekirdek.js) ───────── */
  /* Kılavuzun (DocumentX) DATA dosyasındaki tanınan anahtarlar, değerin sahibi olan belgeyle karşılaştırılır: boş olan
     sahibinden doldurulabilir, farklı olan gösterilir. Denetimin olgularıyla hesaplanır (belgeler yeniden okunmaz).
     Yazma yalnız düğmeyle, kılavuz klasörüne; dosya arada değiştiyse yazılmaz. Komut satırı: node araclar/kilavuz.mjs <seri> */

  const KC = window.DocxKilavuzCekirdek;
  const kilavuzlar = new Map(); // seri → { imza, durum: 'hazirlaniyor' | 'bitti' | 'hata' | 'yok', satirlar, secili, belge, dataYolu, data, hata, yaziliyor, mesaj }
  const KL_DURUM = { doldur: 'Doldurulabilir', farkli: 'Farklı', belirsiz: 'Kaynaklar tutmuyor', zayif: 'Öneri', yok: 'Kaynak yok', yazim: 'Yazımı farklı', ayni: 'Aynı' };
  const KL_SIRA = ['doldur', 'farkli', 'belirsiz', 'zayif', 'yok'];
  const jsonMetni = (s) => { try { return s == null ? null : JSON.parse(String(s).replace(/^﻿/, '')); } catch (e) { return null; } };
  const dosyaYolu = (b, rx) => (b ? (b.dosyalar.find((f) => rx.test(f.yol)) || {}).yol || null : null);

  /** Denetim bitince: kılavuzun DATA'sı, layout ve BOM okunur, öneriler hesaplanır */
  async function kilavuzHazirla(m, denetim) {
    const kb = m.belgeler.find((b) => b.tur === 'kilavuz') || null;
    const kayit = { imza: denetim.imza, durum: 'hazirlaniyor', satirlar: [], secili: new Set(), belge: kb ? kb.id : null, dataYolu: null, data: null, hata: '', yaziliyor: false, mesaj: '' };
    kilavuzlar.set(m.seri, kayit);
    if (!KC || !kb) {
      kayit.durum = 'yok';
      kilavuzCiz(m.seri);
      return;
    }
    kilavuzCiz(m.seri);
    try {
      const okunamadi = denetim.sonuc.belgeler.find((x) => x.belge === kb.id && x.durum === 'okunamadi');
      if (okunamadi) throw new Error(okunamadi.neden);
      const klasor = kb.dosyalar[0].yol.replace(/\/+$/, '');
      const ad = window.DXDataFile.pickDataFile((await okuyucu.liste(kb, klasor)) || []);
      if (!ad) throw new Error('DATA dosyası bulunamadı (DocumentX klasörü bu tarayıcıda açık mı?)');
      kayit.dataYolu = `${klasor}/${ad}`;
      kayit.data = await okuyucu.oku(kb, kayit.dataYolu);
      if (kayit.data == null) throw new Error('DATA dosyası okunamadı');
      const lb = m.belgeler.find((b) => b.tur === 'layout') || null;
      const ld = dosyaYolu(lb, /-layout-veri\.json$/);
      const bb = m.belgeler.find((b) => b.tur === 'bom') || null;
      const bd = dosyaYolu(bb, /proje\.json$/);
      const [layout, bom] = await Promise.all([ld ? okuyucu.oku(lb, ld).then(jsonMetni).catch(() => null) : null, bd ? okuyucu.oku(bb, bd).then(jsonMetni).catch(() => null) : null]);
      // BOMX komponent kütüphanesi (bakım işleri, yedek parça sınıfı): parça dosyaları BOM/kutuphane/k0…kf.json
      const kutuphane = bom && bb ? KC.kutuphaneDizini((await Promise.all([...'0123456789abcdef'].map((h) => okuyucu.oku(bb, `BOM/kutuphane/k${h}.json`).catch(() => null)))).filter(Boolean)) : null;
      kayit.satirlar = KC.oneriler({ data: kayit.data, olgular: denetim.sonuc.olgular, belgeler: C.denetlenenler(m), layout, layoutBelge: lb && lb.id, layoutDosya: ld, bom, kutuphane });
      if (kutuphane) {
        const baglar = KC.bomKomponentleri(bom, kutuphane);
        kayit.kutuphane = { bagli: baglar.bagli.length, kalem: baglar.kalemSayisi, is: KC.bakimPlani(bom, kutuphane).reduce((n, g) => n + g.isler.length, 0), yedek: KC.yedekParcalar(bom, kutuphane).length };
      }
      kayit.secili = new Set(kayit.satirlar.filter(KC.yazilabilir).map((r) => r.id));
      kayit.durum = 'bitti';
    } catch (e) {
      kayit.durum = 'hata';
      kayit.hata = (e && e.message) || String(e);
    }
    kilavuzCiz(m.seri);
  }

  /** Seçilen öneriler kılavuzun DATA dosyasına yazılır; makine yeniden denetlenir */
  async function kilavuzaYaz(m) {
    const kayit = kilavuzlar.get(m.seri);
    const kb = kayit && m.belgeler.find((b) => b.id === kayit.belge);
    if (!kayit || !kb || kayit.yaziliyor) return;
    const secilen = kayit.satirlar.filter((r) => kayit.secili.has(r.id) && r.oneri);
    if (!secilen.length) return;
    kayit.yaziliyor = true;
    kayit.mesaj = '';
    kilavuzCiz(m.seri);
    try {
      await yazmaIzni([kb]);
      const eski = await okuyucu.oku(kb, kayit.dataYolu);
      if (eski !== kayit.data) throw new Error(DEGISTI);
      const { metin } = KC.uygula(eski, secilen);
      await yaz(kb, kayit.dataYolu, metin, eski, `Kılavuz verisi: ${secilen.length} değer`);
      bildir(`${secilen.length} değer kılavuzun DATA dosyasına yazıldı; makine yeniden denetleniyor.`, true);
      kayit.yaziliyor = false;
      denetimBaslat(m, true);
    } catch (e) {
      kayit.mesaj = (e && e.message) || String(e);
    } finally {
      kayit.yaziliyor = false;
      kilavuzCiz(m.seri);
    }
  }

  function klSatiri(m, kayit, r) {
    const li = el('li', `mk-kl-satir ${r.durum}`);
    const sec = el('span', 'mk-kl-sec');
    if (r.oneri && !klasorSecilmedi() && ['doldur', 'farkli', 'zayif'].includes(r.durum)) {
      const c = el('input');
      c.type = 'checkbox';
      c.checked = kayit.secili.has(r.id);
      c.title = r.durum === 'doldur' ? 'Kılavuza yazılsın' : 'Kılavuzdaki değerin yerine yazılsın';
      c.setAttribute('aria-label', `${r.anahtar}: kılavuza yaz`);
      c.addEventListener('change', () => {
        if (c.checked) kayit.secili.add(r.id); else kayit.secili.delete(r.id);
        yazDugmesi(m); // yalnız düğme: liste yeniden çizilmez, odak kutuda kalır
      });
      sec.appendChild(c);
    }
    li.appendChild(sec);
    const anahtar = el('div', 'mk-kl-anahtar');
    const ust = el('div', 'mk-kl-ust');
    ust.appendChild(el('span', `mk-kl-durum ${r.durum}`, KL_DURUM[r.durum] || r.durum));
    ust.appendChild(el('strong', '', r.anahtar));
    anahtar.appendChild(ust);
    anahtar.appendChild(el('span', 'mk-kl-yer', `[${r.blok}] · satır ${r.satir}`));
    anahtar.appendChild(el('span', 'mk-kl-mevcut', KC.bosMu(r.mevcut.tr) ? `Kılavuzda boş${r.mevcut.tr ? ` (${r.mevcut.tr})` : ''}` : `Kılavuzda: ${r.mevcut.tr}`));
    li.appendChild(anahtar);
    const kaynak = el('div', 'mk-kl-kaynak');
    if (r.kaynak) {
      const b = m.belgeler.find((x) => x.id === r.kaynak.belge);
      const ad = el('span', 'mk-kl-belge');
      if (b) ad.appendChild(simgeImg(b.uygulama, 16));
      ad.appendChild(el('span', '', `${b ? belgeAdi(m, b.id) : r.kaynak.tur}${r.kaynak.sahip ? '' : ' (sahibi değil)'}`));
      kaynak.appendChild(ad);
      kaynak.appendChild(el('span', 'mk-kl-yer', r.kaynak.yer || ''));
      const ham = el('span', 'mk-kl-ham', r.kaynak.ham || '');
      ham.title = r.kaynak.ham || '';
      kaynak.appendChild(ham);
    } else kaynak.appendChild(el('span', 'mk-kl-yer', 'Hiçbir belgede yok: kılavuzda elle doldurulur'));
    li.appendChild(kaynak);
    const oneri = el('div', 'mk-kl-oneri');
    if (r.oneri) {
      oneri.appendChild(el('span', 'mk-kl-deger', r.oneri.tr));
      for (const dil of ['en', 'de']) if (r.oneri[dil]) oneri.appendChild(el('span', 'mk-kl-ceviri', `${dil.toUpperCase()}: ${r.oneri[dil]}`));
    }
    if (r.not) oneri.appendChild(el('span', 'mk-kl-not', r.not));
    li.appendChild(oneri);
    return li;
  }

  /** "Seçilenleri kılavuza yaz (n)" düğmesinin yazısı ve durumu */
  function yazDugmesi(m, dugme) {
    const d = dugme || document.querySelector('#mkKilavuz .mk-kl-yaz');
    if (!d) return;
    const kayit = kilavuzlar.get(m.seri);
    const n = kayit && kayit.durum === 'bitti' ? kayit.satirlar.filter((r) => kayit.secili.has(r.id) && r.oneri).length : 0;
    d.textContent = kayit && kayit.yaziliyor ? 'Yazılıyor…' : `Seçilenleri kılavuza yaz${n ? ` (${n})` : ''}`;
    d.disabled = !n || !!(kayit && kayit.yaziliyor) || !!tarama;
  }

  function kilavuzDoldur(kutu, m) {
    const kayit = kilavuzlar.get(m.seri);
    const denetim = denetimler.get(m.seri);
    const kilavuzu = m.belgeler.some((b) => b.tur === 'kilavuz');
    let dugme = null;
    if (kilavuzu && KC && !klasorSecilmedi()) {
      dugme = el('button', 'btn btn-sm btn-primary mk-kl-yaz');
      dugme.type = 'button';
      dugme.title = 'Seçilen değerler kılavuzun DATA dosyasına yazılır (DocumentX klasörü); sonra makine yeniden denetlenir';
      dugme.addEventListener('click', () => kilavuzaYaz(m));
      yazDugmesi(m, dugme);
    }
    const ozet = bolumBasi(kutu, dugme);
    sekmeSayisi('kilavuz', '');
    if (!KC) {
      ozet.textContent = 'Kılavuz dosyaları yüklenemedi; sayfayı yenileyin.';
      return;
    }
    if (!kilavuzu && !taranmis) {
      ozet.textContent = 'Belgeler okunuyor…';
      ozet.classList.add('soluk');
      return;
    }
    if (!kilavuzu) {
      ozet.textContent = 'Bu makinenin kullanım kılavuzu yok';
      ozet.classList.add('soluk');
      kutu.appendChild(el('p', 'mk-denetim-not', 'DocumentX\'te bu makinenin projesi açılınca DATA\'daki boş değerler buradan, makinenin öbür belgelerinden doldurulur.'));
      return;
    }
    if (!kayit || kayit.imza !== (denetim && denetim.imza) || kayit.durum === 'hazirlaniyor') {
      ozet.textContent = denetim && denetim.durum === 'hata' ? 'Denetim tamamlanamadığı için hazırlanamadı' : 'Denetim bitince hazırlanır…';
      ozet.classList.add('soluk');
      return;
    }
    if (kayit.durum === 'hata' || kayit.durum === 'yok') {
      ozet.textContent = kayit.hata ? `Hazırlanamadı: ${kayit.hata}` : 'Hazırlanamadı';
      ozet.classList.add('hata');
      return;
    }
    const say = (d) => kayit.satirlar.filter((r) => r.durum === d).length;
    const parcalar = KL_SIRA.filter((d) => say(d)).map((d) => `${say(d)} ${KL_DURUM[d].toLowerCase()}`);
    ozet.textContent = kayit.satirlar.length ? `${parcalar.length ? `${parcalar.join(' · ')} · ` : ''}${say('ayni')} aynı · ${kayit.satirlar.length} anahtar tanındı`
      : 'DATA\'da tanınan anahtar yok';
    const bakilacak = say('doldur') + say('farkli') + say('belirsiz');
    ozet.classList.add(bakilacak ? 'uyari' : 'tamam');
    if (bakilacak) sekmeSayisi('kilavuz', String(bakilacak), 'uyari', `${parcalar.join(' · ')}`);
    else if (kayit.satirlar.length) sekmeSayisi('kilavuz', '✓', 'tamam', 'Kılavuzdaki değerler belgelerle tutuyor');
    if (kayit.mesaj) kutu.appendChild(el('p', 'mk-denetim-not uyari', `Yazılamadı: ${kayit.mesaj}`));
    const gosterilen = kayit.satirlar.filter((r) => KL_SIRA.includes(r.durum)).sort((a, b) => KL_SIRA.indexOf(a.durum) - KL_SIRA.indexOf(b.durum) || a.satir - b.satir);
    if (gosterilen.length) {
      const liste = el('ul', 'mk-kl-satirlar');
      for (const r of gosterilen) liste.appendChild(klSatiri(m, kayit, r));
      kutu.appendChild(liste);
      if (!dugme) kutu.appendChild(el('p', 'mk-denetim-not', 'Kılavuzun klasörü bu tarayıcıda açık değil: değerler burada yalnız gösterilir, klasörün olduğu bilgisayarda yazılır.'));
    }
    const sessiz = kayit.satirlar.filter((r) => r.durum === 'ayni' || r.durum === 'yazim');
    if (sessiz.length) {
      const d = aciklama('kilavuz-ayni', `Belgelerle tutan: ${say('ayni')} aynı${say('yazim') ? ` · ${say('yazim')} yazımı farklı (değerler çelişmiyor)` : ''}`, []);
      d.classList.add('mk-kl-aynilar');
      const liste = el('ul', 'mk-kl-satirlar');
      for (const r of sessiz) liste.appendChild(klSatiri(m, kayit, r));
      d.appendChild(liste);
      kutu.appendChild(d);
    }
    const k = kayit.kutuphane;
    if (k) kutu.appendChild(el('p', 'mk-denetim-not', `BOM'dan: ${k.is} bakım işi · ${k.yedek} yedek parça (${k.kalem} kalemden ${k.bagli} tanesi BOMX kütüphanesine bağlı)`));
    const rk = riskler.get(m.seri);
    if (rk && rk.r) {
      const r = rk.r;
      const standartDisi = r.isaretler.filter((x) => !KC.standartSembol(x.kod)).map((x) => x.kod);
      const kkd = r.bilgiler.filter((b) => b.kkd).length;
      const p = el('p', `mk-denetim-not${r.acik.length || standartDisi.length ? ' uyari' : ''}`,
        `Risk analizinden: ${r.bilgiler.length} kullanım bilgisi (${kkd} tanesinde KKD) · ${r.isaretler.length} işaret` +
        `${standartDisi.length ? ` (standart makine sembollerinde olmayan: ${standartDisi.join(', ')})` : ''}` +
        `${r.acik.length ? ` · ${r.acik.length} açık önlem: kılavuz uygulanmış önleme göre yazılır` : ''}`);
      kutu.appendChild(p);
    }
    kutu.appendChild(aciklama('kilavuz', 'Değerler nereden gelir?', [
      'Kılavuz yalnız değerin sahibi olan belgeden doldurulur: elektrik → pano malzeme listesi (yoksa layout); ölçüler, tesisat → layout; ' +
      'basınçlı hava → pnömatik diyagram; parçalar → BOM (yoksa pano listesi); gürültü → risk analizi / LVD ölçümü; üretim yılı → CE beyanı.',
      'Boş olanlar başta seçilidir; farklı olanlar seçilirse kılavuzdaki değerin yerine yazılır. Bakım işleri ve yedek parça sınıfı BOMX > ' +
      'Kütüphane > komponent formunda girilir.'
    ]));
  }

  function kilavuzCiz(seri) {
    const m = gorunen === seri && $('mkKilavuz') ? makineler.find((x) => x.seri === seri) : null;
    if (!m) return;
    kilavuzDoldur($('mkKilavuz'), m);
    teknikDoldur($('mkTeknik'), m);
  }

  /* ─── Risk analizi özeti (kabuk/kilavuz-cekirdek.js > riskBilgileri): kılavuz ve teknik dosya için ── */

  const riskler = new Map(); // seri → { imza, r: riskBilgileri() sonucu | null }

  async function riskHazirla(m, denetim) {
    const rb = m.belgeler.find((b) => b.tur === 'risk') || null;
    const kayit = { imza: denetim.imza, r: null };
    riskler.set(m.seri, kayit);
    if (!rb || !KC || !window.RaMd) return;
    try {
      // Dosyalar denetimde okundu (bu cihazdaki kopya ya da depo önbelleği)
      const yollar = rb.dosyalar.map((f) => f.yol).filter((y) => /\.md$/i.test(y) && !/(^|\/)readme\.md$/i.test(y)).sort();
      const metinler = await Promise.all(yollar.map((y) => okuyucu.oku(rb, y).catch(() => null)));
      kayit.r = KC.riskBilgileri(metinler.map((t, i) => (t == null ? null : { dosya: yollar[i], md: window.RaMd.parse(t) })).filter(Boolean), window.RaMd);
    } catch (e) { /* okunamadı: özet yok */ }
    kilavuzCiz(m.seri);
  }

  /* ─── Teknik dosya ve hazırlık (kabuk/kilavuz-cekirdek.js > teknikDosya) ───────── */

  const TD_DURUM = { var: 'Var', kismen: 'Kısmen', yok: 'Yok' };
  const HZ_DURUM = { tamam: 'Tamam', uyari: 'Açık', bekliyor: 'Bekliyor' };
  const TS_DURUM = { var: ['Var', 'var'], yok: ['Yok', 'yok'], uyari: ['Dikkat', 'uyari'], elle: ['Elle', 'bekliyor'] };

  function teknikDoldur(kutu, m) {
    const ozet = bolumBasi(kutu);
    if (!KC || !KC.teknikDosya) {
      ozet.textContent = 'Kılavuz dosyaları yüklenemedi; sayfayı yenileyin.';
      return;
    }
    const d = denetimler.get(m.seri);
    const kl = kilavuzlar.get(m.seri);
    const rk = riskler.get(m.seri);
    const bitti = d && d.durum === 'bitti' && d.sonuc;
    const td = KC.teknikDosya({ turler: m.turler, bulgular: bitti ? d.sonuc.bulgular : null, olgular: bitti ? d.sonuc.olgular : [],
      data: kl && kl.durum === 'bitti' ? kl.data : null, risk: rk && rk.r });
    const teslim = bitti ? KC.teslimPaketi({ turler: m.turler, belgeler: m.belgeler, olgular: d.sonuc.olgular, data: kl && kl.durum === 'bitti' ? kl.data : null }) : [];
    if (!taranmis) {
      ozet.textContent = 'Belgeler okunuyor…';
      ozet.classList.add('soluk');
      return;
    }
    const eksik = td.kalemler.filter((k) => k.durum !== 'var').length;
    const acik = td.hazirlik.filter((x) => x.durum === 'uyari').length;
    ozet.textContent = `${td.kalemler.length - eksik}/${td.kalemler.length} kalem belgeli${acik ? ` · ${acik} açık iş` : ''}`;
    ozet.classList.add(eksik ? 'hata' : acik ? 'uyari' : 'tamam');
    sekmeSayisi('teknik', `${td.kalemler.length - eksik}/${td.kalemler.length}`, eksik ? '' : 'tamam', ozet.textContent);
    const izgara = el('div', 'mk-teknik');
    const liste = (baslik, satirlar) => {
      const g = el('div', 'mk-kunye-grup');
      g.appendChild(el('h3', '', baslik));
      const ul = el('ul', 'mk-teknik-liste');
      for (const s of satirlar) {
        const li = el('li', `mk-teknik-satir ${s.durum}`);
        li.appendChild(el('span', `mk-teknik-durum ${s.durum}`, s.etiket));
        li.appendChild(el('span', 'mk-teknik-ad', s.ad));
        if (s.not) li.appendChild(el('span', 'mk-teknik-not', s.not));
        ul.appendChild(li);
      }
      g.appendChild(ul);
      izgara.appendChild(g);
    };
    const turAdi = (t) => C.TUR.get(t).kisa;
    liste('Teknik dosya (2006/42/AT Ek VII A · (AB) 2023/1230 Ek IV A)', td.kalemler.map((k) => ({ durum: k.durum, etiket: TD_DURUM[k.durum], ad: k.ad,
      not: [k.var.length ? k.var.map(turAdi).join(', ') : '', k.durum !== 'var' && k.yok.length ? `yok: ${k.yok.map(turAdi).join(', ')}` : '', k.not].filter(Boolean).join(' · ') })));
    liste('Hazırlık', td.hazirlik.map((x) => ({ durum: x.durum, etiket: HZ_DURUM[x.durum], ad: x.ad, not: x.not })));
    if (teslim.length) {
      liste('Teslim paketi (müşteriye giden klasör)', teslim.map((x) => ({ durum: TS_DURUM[x.durum][1], etiket: TS_DURUM[x.durum][0], ad: x.ad, not: x.not })));
    }
    kutu.appendChild(izgara);
    kutu.appendChild(aciklama('teknik', 'Bu liste nasıl çıkar?', [
      'Kontrol listesidir, hukuki değerlendirme değildir. Kalemler makinede bulunan belge türlerine göre; standartlar risk analizinin Standartlar ' +
      'bölümünden, açık önlem ve aksiyonlar risk analizinden, eksikler kılavuzun DATA dosyasındaki [EKSİK] işaretlerinden.',
      'Teslim paketi gönderileni bilmez: klasörde olması gerekenleri ve durumlarını verir (kılavuzun [DOKUMANLAR] bloğu, orijinal dil, risk analizi ile LVD birlikte).'
    ]));
  }

  /* ─── Karşılaştırma ekranı (kabuk/karsilastir.js) ─────── */

  function karsilastirAc(m, sira, odak) {
    const K = window.DocxKarsilastir;
    const durum = denetimler.get(m.seri);
    if (!K || !durum || durum.durum !== 'bitti') return;
    K.ac({ bulgular: durum.sonuc.bulgular, sira, odak, ortam: karsilastirOrtami(m.seri) });
  }

  /** Karşılaştırma ekranının makine sayfasından aldıkları: belgeler kimlikleriyle verilir (yeniden okumada nesneler yenilenir) */
  function karsilastirOrtami(seri) {
    const makine = () => makineBul(seri);
    const belge = (id) => C.belgeBul(makine(), id);
    const gerekli = (id) => { const b = belge(id); if (!b) throw new Error('Belge artık listede yok; sayfayı yenileyin.'); return b; };
    return {
      seri,
      oku: async (id, yol) => { const b = belge(id); return b ? okuyucu.oku(b, yol) : null; },
      yazmaIzni: (idler) => yazmaIzni(idler.map(belge).filter(Boolean)),
      yaz: (id, yol, metin, eski, mesaj) => yaz(gerekli(id), yol, metin, eski, mesaj),
      /** Düzeltme nereye yazılır: 'klasor' | 'depo' | '' (yazılamaz: neden) */
      yazimYeri(id) {
        const b = belge(id);
        if (!b) return { yer: '', neden: 'Belge bulunamadı' };
        const d = durumlar.get(b.uygulama);
        if (inmedi(b)) return { yer: '', neden: uretilemez(b) };
        if (klasordeMi(b)) return d.kok ? { yer: 'klasor', neden: '' } : { yer: '', neden: `${uygulamaBilgisi(b.uygulama).ad} klasörü bu tarayıcıda açık değil` };
        if (!d.ayar) return { yer: '', neden: `${uygulamaBilgisi(b.uygulama).ad} bu tarayıcıda GitHub deposuna bağlı değil` };
        return { yer: 'depo', neden: '' };
      },
      belgeAdi: (id) => belgeAdi(makine() || { belgeler: [] }, id),
      uygulama: (id) => { const b = belge(id); return b ? { id: b.uygulama, ad: uygulamaBilgisi(b.uygulama).ad, simge: uygulamaBilgisi(b.uygulama).simge } : null; },
      belgeyiAc: (id) => { const b = belge(id); if (b) belgeyiAc(b); },
      /** R&AX belgesi: rapor R&AX'te md düzenleyicisi o satırda açık olarak açılır (Ctrl+E); değilse false */
      raxDuzenle(id, yol, satir) {
        const b = belge(id);
        if (!b || b.uygulama !== 'rax' || !kabuk) return false;
        const ac = Object.assign({}, b.ac);
        ac.arama = `${ac.arama || '?'}&duzenle=${encodeURIComponent(yol)}${satir ? `&satir=${satir}` : ''}`;
        depoEskit('rax');
        kabuk.belgeAc('rax', ac, belgeBaglami(b));
        return true;
      },
      /** Düzeltmeden sonra: liste yeniden kurulur, makine yeniden denetlenir. Döner: yeni bulgular (denetlenemezse hata) */
      async yenidenDenetle() {
        if (tarama) await tarama;
        hesapla();
        ciz();
        const m = makine();
        if (!m) throw new Error('Makine listede yok');
        const soz = denetimBaslat(m, true);
        if (!soz) throw new Error('Denetim başlatılamadı');
        const durum = await soz;
        if (!durum || durum.durum !== 'bitti') throw new Error((durum && durum.hata) || 'Denetim tamamlanamadı');
        return durum.sonuc.bulgular;
      }
    };
  }

  /* ─── Eylemler ─────────────────────────────────────────── */

  let bildirimZamani = 0;
  /** Ekranın altında kısa bildirim. tamam: iş oldu (yoksa uyarı renginde) */
  function bildir(metin, tamam) {
    const b = $('mkBildirim');
    b.textContent = metin;
    b.classList.toggle('tamam', !!tamam);
    b.hidden = false;
    clearTimeout(bildirimZamani);
    bildirimZamani = setTimeout(() => { b.hidden = true; }, 6000);
  }

  async function izinIste(k) {
    const d = durumlar.get(k.uygulama);
    if (!d.tutamak) return;
    try {
      const izin = await d.tutamak.requestPermission({ mode: 'read' });
      if (izin !== 'granted') {
        bildir('İzin verilmedi: bu klasördeki belgeler listelenmez.');
        return;
      }
    } catch (e) {
      bildir(`İzin istenemedi: ${e.message || e}`);
      return;
    }
    await kaynakTara(k, false);
  }

  async function pdfAc(b) {
    // Pencere tıklama anında açılır (sonradan açılan pencereyi tarayıcı engeller); dosya inince içine yüklenir
    const w = window.open('', '_blank');
    try {
      const dosya = b.dosyalar[0];
      let bayt = await yerelBayt(KAYNAK.get(b.uygulama).vt, dosya.yol);
      if (!bayt) {
        const d = depoAyari(KAYNAK.get(b.uygulama), null);
        if (!d || !dosya.sha) throw new Error('Dosya bu cihazda yok ve depo okunamadı.');
        if (w) w.document.title = 'Dosya indiriliyor…';
        bayt = await depoBayt(d, dosya.sha);
      }
      const url = URL.createObjectURL(new Blob([bayt], { type: 'application/pdf' }));
      if (w && !w.closed) w.location.href = url;
      else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    } catch (e) {
      if (w) w.close();
      bildir(`PDF açılamadı: ${e.message || e}`);
    }
  }

  /** Belge uygulamasında açılınca o uygulamanın deposu sayfaya dönüşte yeniden okunur: uygulamada yapılan değişiklik
      (R&AX'in doğrudan depoya yazdığı kayıt gibi) denetime hemen girer */
  function depoEskit(uygulama) {
    const d = durumlar.get(uygulama);
    if (d) d.uzakZaman = 0;
  }

  /** b: listedeki belge ya da { id, uygulama, tur, ad, ac } (ana ekran, son açılanlar). baglam: listede henüz yoksa makinesi */
  function belgeyiAc(b, baglam) {
    if (b.tur === C.KAYIT.id) { // makine kaydının uygulaması yoktur: makinenin Künye sekmesinde
      location.hash = `#makine/${b.seri}/kunye`;
      return;
    }
    if (b.ac.pdf) {
      pdfAc(b);
      return;
    }
    if (inmedi(b)) { // uygulaması klasörden okur: henüz orada değil
      bildir(`${uretilemez(b)}.`);
      return;
    }
    const bag = belgeBaglami(b) || baglam || null;
    if (window.DocxMasa) window.DocxMasa.acildi(b, bag);
    if (kilavuzPdfAcilir(b)) {
      const adres = window.DocxOnay ? window.DocxOnay.driveAdresi(b.id) : '';
      if (adres) { window.open(adres, '_blank', 'noopener'); return; }
      if (bag) location.hash = `#makine/${bag.seri}`;
      bildir((onaylar.get(b.id) || {}).durum === 'yok' ? 'Bu kılavuz henüz onaylanmadı: telefonda yalnız onaylı PDF\'i açılır.'
        : 'Kılavuzun onaylı PDF\'i henüz okunamadı. Biraz sonra yeniden dokunun.');
      return;
    }
    depoEskit(b.uygulama);
    // DocumentX açılışta son kılavuzu açar (codes/state.js > prefGet('lastGuide'))
    if (b.ac.dx) { try { localStorage.setItem('dx.lastGuide', JSON.stringify(b.ac.dx)); } catch (e) { /* yok */ } }
    if (kabuk) kabuk.belgeAc(b.uygulama, b.ac, bag);
  }

  /** Kabuğun üst çubuğundaki iz için: belge hangi makineden açıldı (Makineler › seri · model › belge türü) */
  function belgeBaglami(b) {
    // Kimlikle aranır: belgeler arkada yeniden okununca nesneler yenilenir, karttaki eski kalır
    const m = hepsi().find((x) => x.belgeler.some((y) => y.id === b.id));
    if (!m) return null;
    const t = C.TUR.get(b.tur);
    return { seri: m.seri, model: modelYazisi(m), tur: t ? t.ad : '' };
  }

  /* ─── Kabuğa açılan yüz ────────────────────────────────── */

  /** giris: sayfaya başka bir yerden gelindi (uygulamadan, ana ekrandan). Liste ile makine arasında gezinmek değil.
      yer: { sekme: adreste yazan sekme ('' yok), donus: uygulamadan (belgeden) geri gelindi } */
  function goster(seri, giris, yer) {
    const yeni = /^[0-9]{7}$/.test(seri || '') ? seri : null;
    if (yeni !== gorunen && gorunen === null) listeYeri = $('makine').scrollTop;
    // Sekme adreste yazmıyorsa: belgeden aynı makineye dönüşte kalınan sekme, listeden ya da ana ekrandan gelince ilk sekme
    const y = yer || {};
    if (yeni) {
      sekmeSec(y.sekme || (y.donus && yeni === sonMakine ? sekme : ''));
      sonMakine = yeni;
    }
    const degisti = yeni !== gorunen;
    gorunen = yeni;
    if (yeni) adresYaz();
    // Sayfaya her gelişte bu cihazdaki kopyalar yeniden okunur (hızlı: uygulamada az önce yapılan belge de görünür);
    // depolar yalnız eskimişse (DEPO_ESKIME_MS)
    if (!tarama && (giris || !taranmis)) tara(false);
    cizHemen();
    if (degisti) $('makine').scrollTop = yeni ? 0 : listeYeri; // makineden dönünce liste kalınan yerde
  }
  let listeYeri = 0;
  let sonMakine = '';

  function kur(secenek) {
    kabuk = secenek;
    $('mkAra').value = tercih.ara;
    $('mkSira').value = tercih.sira;
    $('mkAra').addEventListener('input', () => {
      tercih.ara = $('mkAra').value;
      listeyiCiz();
    });
    $('mkSira').addEventListener('change', () => {
      tercih.sira = $('mkSira').value === 'seri' ? 'seri' : 'son';
      sakla('docx_makine_sira', tercih.sira);
      listeyiCiz();
    });
    for (const b of $('mkGorunum').querySelectorAll('button')) {
      b.addEventListener('click', () => {
        tercih.gorunum = b.dataset.gorunum === 'kart' ? 'kart' : 'tablo';
        sakla('docx_makine_gorunum', tercih.gorunum);
        listeyiCiz();
      });
    }
    for (const b of $('mkGrup').querySelectorAll('button')) {
      b.addEventListener('click', () => {
        const g = b.dataset.grup === 'firma' || b.dataset.grup === 'model' ? b.dataset.grup : '';
        if (g !== tercih.grup) tercih.secili = null;
        else if (g) tercih.secili = null; // aynı düğmeye yeniden basınca grup kartlarına döner
        tercih.grup = g;
        sakla('docx_makine_grup', g);
        listeyiCiz();
      });
    }
    grupDugmeleri();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) ciz(); }); // yarım kalan liste sürer
  }

  function yenile() {
    return tara(true);
  }

  window.DocxMakine = {
    kur,
    goster,
    yenile,
    /** Kabuğun izi için: makinenin seri, model ve firması (okunmadıysa null) */
    bilgi: (seri) => { const m = makineBul(seri); return m ? { seri: m.seri, model: modelYazisi(m), firma: m.firma || '' } : null; },
    // Ana ekran (kabuk/masa.js): makineler burada okunur, orada gösterilir
    tara: (depoda) => tara(!!depoda),
    degisimler: degisimleriOku,
    kaynaklar: () => KAYNAKLAR.map((k) => {
      const d = durumlar.get(k.uygulama);
      return { uygulama: k.uygulama, ad: uygulamaBilgisi(k.uygulama).ad, hata: d.hata, klasor: d.klasor };
    }),
    izinIste: (uygulama) => izinIste(KAYNAK.get(uygulama)),
    belgeAc: belgeyiAc,
    denetimOzeti,
    ozetDenetle,
    uretilemez,
    // Makine kaydı (kabuk/kayit.js)
    bul: (seri) => makineler.find((x) => x.seri === seri) || null,
    kimlik: kimlikOku,
    kaydiOku,
    kaydiYaz,
    kaydiSil,
    bildir,
    // Testler için
    durum: () => ({ makineler, paketler, durumlar, taranmis, taraniyor: !!tarama }),
    denetim: (seri) => denetimler.get(seri) || null,
    bekle: () => tarama || Promise.resolve()
  };
})();
