/* DOCX Makine sayfası (#makine): seri numarasına göre makine kartları; karta tıklayınca makinenin belgeleri (#makine/<seri>),
   belgeye tıklayınca uygulaması o belgede açılır. Ayrı kayıt tutulmaz, belgeler uygulamaların kendi verisinden toplanır:
   - BOMX, P&PX, ELECTRICX, LAYOUTX, WARRANTYX: bu tarayıcıdaki veritabanı (IndexedDB: uygulamanın bu cihazdaki kopyası,
     gönderilmemiş değişiklikler dahil) + uygulamanın bağlı olduğu GitHub deposu (uygulamanın kendi ayarındaki depo ve
     anahtarla, yalnız okuma: başka cihazda yapılan belgeler de görünür).
   - R&AX: GitHub deposu ya da bilgisayardaki klasör (uygulamanın seçtiği klasör; tarayıcı izin isteyebilir).
   - DocumentX: bilgisayardaki DocumentX klasörü (projects/ altındaki proje klasörleri; izin gerekebilir).
   Uygulamaların veritabanına yazılmaz; var olmayan veritabanı oluşturulmaz. Yol kuralları: kabuk/makine-cekirdek.js
   Belgenin zamanı depodaki son kaydıdır (commit; degisimleriOku), gönderilmemiş değişiklik varsa onun zamanı. Ana ekran
   (kabuk/masa.js) aynı makineleri buradan okur, kendi taraması yoktur.
   Makinenin sayfasında belgelerin altında tutarlılık denetimi: belgeler aynı kaynaklardan okunur, belgeler arası çelişkiler
   madde madde sıralanır (kabuk/denetim-cekirdek.js, kabuk/denetim-belgeler.js). Bulguya tıklayınca karşılaştırma ekranı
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
    { uygulama: 'documentx', klasor: { vt: 'documentx', depo: 'handles', anahtar: 'workspace' } }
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
  let taranmis = false;
  let tarama = null;
  let gorunen = null; // null: liste · '<seri>': makinenin belgeleri
  // grup: '' (bütün makineler) | 'firma' | 'model'; secili: açılan grubun anahtarı (null: grup kartları)
  const tercih = { sira: 'son', ara: '', grup: '', secili: null };
  try {
    tercih.sira = localStorage.getItem('docx_makine_sira') === 'seri' ? 'seri' : 'son';
    const g = localStorage.getItem('docx_makine_grup');
    tercih.grup = g === 'firma' || g === 'model' ? g : '';
  } catch (e) { /* varsayılan */ }
  const DC = () => window.DocxDenetimCekirdek; // model özü (aile + bölme + boyut) denetim çekirdeğinden
  const modelOzu = (m) => (DC() && DC().modelOzu ? DC().modelOzu(m) : null);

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

  /** bulunamazsaBos: 404'te hata yerine undefined (klasör henüz yok) */
  async function gh(url, token, bulunamazsaBos) {
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), ZAMAN_ASIMI_MS);
    let res;
    try {
      res = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
        signal: ctrl.signal
      });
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
      if (res.status === 401) throw new Error('Erişim anahtarı geçersiz ya da süresi dolmuş');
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
    for (const e of (agac && agac.tree) || []) {
      if (e.type !== 'blob') continue;
      if (C.gorunumMu(k.uygulama, e.path)) yollar.gorunumler.set(e.path, { sha: e.sha, boyut: e.size || 0 });
      if (C.eslestir(k.uygulama, e.path)) yollar.set(e.path, { sha: e.sha, boyut: e.size || 0 });
      else if (C.seriIcerikGerekir(k.uygulama, e.path)) {
        // Seri yalnız dosyanın içinde (adı seri numarasız layout): içerik bir kez indirilir, dosya kimliğiyle saklanır
        let icerik = depoIcerikleri.get(e.sha);
        if (icerik === undefined) {
          icerik = await depoBayt(d, e.sha).then((b) => jsonOku(b)).catch(() => null);
          depoIcerikleri.set(e.sha, icerik);
        }
        if (icerik && C.eslestir(k.uygulama, e.path, icerik)) yollar.set(e.path, { sha: e.sha, boyut: e.size || 0, icerik });
      }
    }
    return yollar;
  }
  const depoIcerikleri = new Map(); // dosya kimliği → JSON (seri dosyanın içindeyse)

  async function depoBayt(d, sha) {
    const v = await gh(`${depoKoku(d)}/git/blobs/${encodeURIComponent(sha)}`, d.token);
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
      const dep = depoAyari(k, meta);
      let uzak = dep && d.uzakDepo === depoKimligi(dep) ? d.uzak : null;
      let uzakZaman = uzak ? d.uzakZaman : 0;
      if (dep && (depoda || !uzak || Date.now() - uzakZaman > DEPO_ESKIME_MS)) {
        try {
          uzak = await depoOku(k, dep);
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
      kayitlar.push(...C.birlestir(k.uygulama, d.yerel, d.uzak));
    }
    makineler = C.topla(kayitlar);
    if (!MC) return;
    for (const m of makineler) {
      for (const b of m.belgeler) {
        const z = depodakiDegisim(b);
        b.klasorde = klasorFarki(b, z);
        b.degisim = MC.sonDegisim(b, z);
      }
      m.son = m.belgeler.reduce((n, b) => Math.max(n, b.degisim.zaman), 0);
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
    const belgeler = makineler.flatMap((m) => m.belgeler);
    if (belgeler.some((b) => b.uygulama === KILAVUZ) && (!kilavuzKlasorleri || Date.now() - kilavuzOkuma > DEPO_ESKIME_MS)) {
      const dep = belgeDeposu({ uygulama: KILAVUZ });
      const v = await gh(`${depoKoku(dep)}/git/trees/HEAD:${KILAVUZ}/projects`, dep.token, true);
      kilavuzKlasorleri = new Map(((v && v.tree) || []).filter((e) => e.type === 'tree').map((e) => [e.path, e.sha]));
      kilavuzOkuma = Date.now();
    }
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
      const var_ = new Set(makineler.flatMap((m) => m.belgeler.map((b) => b.id)));
      for (const id of Object.keys(zamanlar)) if (!var_.has(id)) delete zamanlar[id];
    }
    try { localStorage.setItem(ZAMAN_ANAHTARI, JSON.stringify(zamanlar)); } catch (e) { /* saklanamadı: yeniden sorulur */ }
    hesapla();
    ciz();
  }

  /** Zamanı bilinmeyen belgelerin son kaydı depodan okunur (arkada; bitince liste yenilenir) */
  function degisimleriOku() {
    if (!MC) return Promise.resolve();
    if (!degisimIsi) degisimIsi = degisimleriTara().catch(() => {}).then(() => { degisimIsi = null; });
    return degisimIsi;
  }

  /** depoda: depolar yeniden okunur (Yenile); değilse yalnız eskimişse */
  function tara(depoda) {
    if (tarama) return tarama;
    if (depoda) kilavuzOkuma = 0; // Yenile: az önce git ile gönderilen kılavuz da depodaki hâliyle karşılaştırılsın
    tarama = Promise.all(KAYNAKLAR.map((k) => kaynakTara(k, depoda).catch(() => {}))).then(() => {
      taranmis = true;
      tarama = null;
      ciz();
      // Açık makinenin denetimi belgeler bulunduktan sonra başlar (belgeleri değişmediyse önceki sonuç kalır)
      const m = gorunen && makineler.find((x) => x.seri === gorunen);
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
    const kap = $('mkKaynaklar');
    kap.replaceChildren();
    const sayilar = new Map();
    for (const m of makineler) for (const b of m.belgeler) sayilar.set(b.uygulama, (sayilar.get(b.uygulama) || 0) + 1);
    for (const k of KAYNAKLAR) {
      const d = durumlar.get(k.uygulama);
      const ad = uygulamaBilgisi(k.uygulama).ad;
      const kullanildi = !!(d.yerel || d.depo || d.klasor);
      const c = el(d.klasor === 'izin' ? 'button' : 'span', 'cip mk-kaynak');
      c.appendChild(simgeImg(k.uygulama, 14));
      let metin;
      const ipucu = [];
      if (d.depo) ipucu.push(`Depo: ${d.depo}`);
      if (d.yerel && k.vt) ipucu.push('Bu cihazdaki kopya');
      if (d.klasor === 'var') ipucu.push('Bilgisayardaki klasör');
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
        metin = `${ad} · ${sayilar.get(k.uygulama) || 0} belge`;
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
    const alt = el('div', 'mk-kart-alt', `${m.belgeler.length} belge`);
    if (m.bekleyen) alt.appendChild(el('span', 'mk-bekleyen', ` · ${m.bekleyen} gönderilmedi`));
    // Son denetimin sonucu (belgeler o zamandan beri değişmediyse)
    const oz = denetimOzeti(m);
    if (oz && (oz.celiski || oz.fark || oz.eksik)) {
      const s = el('span', `mk-kart-denetim ${oz.celiski ? 'hata' : 'uyari'}`, oz.celiski ? `${oz.celiski} çelişki` : `${oz.fark + oz.eksik} fark`);
      s.title = 'Son tutarlılık denetimi: ' + [oz.celiski && `${oz.celiski} çelişki`, oz.fark && `${oz.fark} küçük fark`, oz.eksik && `${oz.eksik} eksik`].filter(Boolean).join(' · ');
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
  }

  function listeyiCiz() {
    const kap = $('mkListe');
    kap.replaceChildren();
    grupDugmeleri();
    const bulunan = C.ara(makineler, tercih.ara);
    resimler = C.kartResimleri(makineler, (yol) => !!gorunumBilgisi(yol), modelOzu);
    const sayi = (n, ek) => (tercih.ara ? `${n} / ${makineler.length} makine` : `${n} makine`) + (ek || '');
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
          'Uygulamaların bu tarayıcıda veritabanına bağlı olması gerekir; durumları yukarıda.'));
      }
      kap.appendChild(bos);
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

  function belgeKarti(b) {
    const t = C.TUR.get(b.tur);
    const u = uygulamaBilgisi(b.uygulama);
    const k = el('button', 'mk-belge');
    k.type = 'button';
    k.dataset.belge = b.id;
    k.appendChild(simgeImg(b.uygulama, 34));
    const m = el('div', 'mk-belge-metin');
    m.appendChild(el('strong', '', t.ad));
    m.appendChild(el('span', 'mk-belge-yer', `${u.ad} · ${b.ad}`));
    const durum = el('div', 'mk-belge-durum');
    if (b.bekliyor) {
      const c = el('em', 'cip uyari', 'Depoya gönderilmedi');
      c.title = 'Bu cihazda değişti; uygulama açıkken kendiliğinden gönderilir.';
      durum.appendChild(c);
    } else if (b.uzak && !b.yerel && KAYNAK.get(b.uygulama).vt && durumlar.get(b.uygulama).yerel) {
      const c = el('em', 'cip', 'Bu cihaza inmedi');
      c.title = 'Depoda var; uygulama açılınca bu cihaza iner.';
      durum.appendChild(c);
    } else if (b.klasorde) {
      const yeni = b.klasorde === 'yeni';
      const c = el('em', yeni ? 'cip uyari' : 'cip', yeni ? 'Depoya gönderilmedi' : 'Bu bilgisayardaki kopya eski');
      c.title = yeni ? 'Kılavuzun değişikliği yalnız bu bilgisayardaki klasörde; docx-veri\'ye git ile gönderilir.'
        : 'docx-veri\'de kılavuzun daha yeni hâli var; guncelle.cmd bu bilgisayara indirir.';
      durum.appendChild(c);
    }
    const son = b.degisim || { zaman: b.zaman, mesaj: '' };
    if (son.zaman) {
      const z = el('span', 'mk-zaman', tarihYaz(son.zaman));
      z.title = `Son değişiklik${son.mesaj ? `: ${son.mesaj}` : ''}`;
      durum.appendChild(z);
    }
    if (b.ac.pdf) durum.appendChild(el('span', 'mk-ipucu', 'PDF yeni sekmede açılır'));
    if (durum.childNodes.length) m.appendChild(durum);
    k.appendChild(m);
    k.title = `${t.ad} · ${u.ad}\n${b.dosyalar.map((f) => f.yol).join('\n')}`;
    k.addEventListener('click', () => belgeyiAc(b));
    return k;
  }

  function detayiCiz(seri) {
    const kap = $('mkDetay');
    kap.replaceChildren();
    const m = makineler.find((x) => x.seri === seri);
    // Makinelere dönüş üst çubuktaki izden (Ana ekran › Makineler › seri)
    if (!m) {
      kap.appendChild(el('h1', 'mk-baslik', seri));
      kap.appendChild(el('div', 'panel mk-bos', !taranmis || tarama ? 'Belgeler okunuyor…' : 'Bu seri numarasıyla belge bulunamadı.'));
      return;
    }
    const bas = el('div', 'mk-detay-bas');
    bas.appendChild(el('h1', 'mk-baslik', m.seri));
    const alt = el('div', 'mk-detay-alt');
    alt.appendChild(el('strong', '', m.model || 'Model yazılmamış'));
    if (m.firma) alt.appendChild(el('span', '', m.firma));
    alt.appendChild(el('span', 'soluk', `${m.belgeler.length} belge`));
    // Toplu PDF: bütün belgeler yeniden üretilip "<seri>-<FİRMA>-<MODEL> TECHNICAL DOCUMENTS" klasörüne (kabuk/toplu-pdf.js)
    if (window.DocxTopluPdf && C.topluPlan(m).length) {
      const tp = el('button', 'btn btn-sm btn-primary mk-toplu', 'Toplu PDF');
      tp.type = 'button';
      tp.title = `Bütün belgeler PDF olarak: ${C.topluKlasorAdi(m)}`;
      tp.addEventListener('click', () => window.DocxTopluPdf.ac(m));
      alt.appendChild(tp);
    }
    // Toplu onay: PDF'i olan bütün belgeler sırayla Drive'a (kabuk/onay.js); tek belge kartının altındaki düğmeyle
    const to = window.DocxOnay && window.DocxOnay.topluDugme ? window.DocxOnay.topluDugme(m) : null;
    if (to) alt.appendChild(to);
    bas.appendChild(alt);
    kap.appendChild(bas);
    kap.appendChild(kunyeKutusu(m));
    for (const grup of C.GRUPLAR) {
      const belgeler = m.belgeler.filter((b) => C.TUR.get(b.tur).grup === grup);
      if (!belgeler.length) continue;
      kap.appendChild(el('h2', '', grup));
      const izgara = el('div', 'mk-belgeler');
      for (const b of belgeler) {
        // Kartın altında onay satırı (kabuk/onay.js: Onayla → Drive); kart düğme olduğu için satır yanında, aynı kapta
        const onay = window.DocxOnay ? window.DocxOnay.satir(m, b) : null;
        if (!onay) { izgara.appendChild(belgeKarti(b)); continue; }
        const kutu = el('div', 'mk-belge-kap');
        kutu.append(belgeKarti(b), onay);
        izgara.appendChild(kutu);
      }
      kap.appendChild(izgara);
    }
    const eksik = C.TURLER.filter((t) => !m.turler.includes(t.id));
    if (eksik.length) {
      const p = el('p', 'mk-eksik');
      p.appendChild(el('span', '', 'Bu makinede henüz yok: '));
      p.appendChild(document.createTextNode(eksik.map((t) => t.ad).join(' · ')));
      kap.appendChild(p);
    }
    kap.appendChild(teknikKutusu(m));
    kap.appendChild(denetimKutusu(m));
    kap.appendChild(kilavuzKutusu(m));
    denetimBaslat(m);
  }

  /* Liste ve belge kartları yalnız gösterilen şey değişince yeniden çizilir: yeniden okuma sürerken tıklanan kart
     elin altından gitmez. Kaynak durumları her seferinde çizilir. */
  let sonImza = '';
  function cizHemen() {
    kaynaklariCiz();
    $('mkYenile').disabled = !!tarama;
    $('mkListeAlani').hidden = gorunen !== null;
    $('mkDetay').hidden = gorunen === null;
    const m = gorunen === null ? null : makineler.find((x) => x.seri === gorunen);
    // Boş liste ve bulunamayan makinede mesaj okumanın bitip bitmediğine bağlı
    const bos = gorunen === null ? !makineler.length : !m;
    const lx = durumlar.get('layoutx');
    const gorunumImza = [lx.uzak && lx.uzak.gorunumler ? [...lx.uzak.gorunumler.values()].map((v) => v.sha) : [],
      lx.yerel && lx.yerel.gorunumler ? [...lx.yerel.gorunumler] : []];
    const imza = JSON.stringify([gorunen, tercih.ara, tercih.sira, tercih.grup, tercih.secili, gorunumImza, bos && taranmis && !tarama,
      durumlar.get('documentx').klasor,
      makineler.map((x) => [x.seri, x.model, x.firma, x.son, x.belgeler.map((b) => [b.id, b.bekliyor, b.yerel, b.uzak, b.klasorde, b.degisim || b.zaman])])]);
    if (imza !== sonImza) {
      sonImza = imza;
      if (gorunen === null) listeyiCiz();
      else detayiCiz(gorunen);
    }
    document.title = gorunen === null ? 'Makine · DOCX' : `${gorunen}${m && m.model ? ` · ${m.model}` : ''} · DOCX`;
    if (kabuk && kabuk.izGuncelle) kabuk.izGuncelle(); // üst çubuktaki izde makinenin modeli
  }

  /* ─── Tutarlılık denetimi ──────────────────────────────── */
  /* Makinenin belgeleri okunur (bu cihazdaki kopya → bilgisayardaki klasör → GitHub deposu), değerler karşılaştırılır.
     Sonuç belgelerin imzasıyla saklanır: belgeler değişmedikçe sayfaya dönüşte yeniden okunmaz. Uygulama verisine yazılmaz. */

  const DB = window.DocxDenetimBelgeler;
  const AYNI_ANDA = 6; // aynı anda en çok bu kadar GitHub isteği
  const BLOB_SINIRI = 12 * 1024 * 1024;
  const OZET_ANAHTARI = 'docx_denetim_ozet'; // makine kartlarındaki sayılar: { seri: { imza, celiski, fark, eksik } }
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
      const dep = d.ayar;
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
    async liste(b, klasor) {
      const d = durumlar.get(b.uygulama);
      if (d.kok) {
        try { return await klasordenListe(d.kok, klasor); } catch (e) { /* klasörde yok */ }
      }
      const dep = d.ayar;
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
    if (new TextDecoder().decode(simdi) !== eski) throw new Error(DEGISTI);
    const w = await fh.createWritable();
    await w.write(yeniBaytlar(metin, bomlu(simdi)));
    await w.close();
  }

  /** GitHub: dosyanın şimdiki hâli okunur, düzeltmenin dayandığı metinle aynıysa dosya kimliğiyle yazılır (arada değiştiyse
      GitHub da reddeder). Döner: { kimlik (yeni dosya kimliği), boyut, commit } */
  async function depoyaYaz(dep, yol, metin, eski, mesaj) {
    const url = `${depoKoku(dep)}/contents/${depoYolu(dep, yol)}`;
    const v = await sinirli(() => gh(url, dep.token, true));
    if (!v || !v.sha) throw new Error('Dosya depoda bulunamadı (silinmiş ya da taşınmış olabilir).');
    // İçerik API'si 1 MB'tan büyük dosyanın içeriğini vermez: dosya kimliğiyle okunur
    const simdi = v.content && v.encoding === 'base64' ? Uint8Array.from(atob(v.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)) : await depoBayt(dep, v.sha);
    if (new TextDecoder().decode(simdi) !== eski) throw new Error(DEGISTI);
    const bayt = yeniBaytlar(metin, bomlu(simdi));
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), ZAMAN_ASIMI_MS);
    let res;
    try {
      res = await fetch(url, {
        method: 'PUT',
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${dep.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: mesaj, content: base64(bayt), sha: v.sha }),
        signal: ctrl.signal
      });
    } catch (e) {
      throw new Error(ctrl.signal.aborted ? 'GitHub zamanında yanıt vermedi' : 'İnternet bağlantısı yok');
    } finally {
      clearTimeout(zaman);
    }
    if (res.status === 409 || res.status === 422) throw new Error(DEGISTI);
    if (res.status === 401) throw new Error('Erişim anahtarı geçersiz ya da süresi dolmuş');
    if (res.status === 403 || res.status === 404) throw new Error('Anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli)');
    if (!res.ok) throw new Error(`GitHub hatası ${res.status}`);
    const j = await res.json();
    return { kimlik: j.content && j.content.sha, boyut: bayt.length, commit: j.commit && j.commit.sha };
  }

  /**
   * Belgenin bir dosyasını yazar. eski: düzeltmenin dayandığı metin (dosya o arada değiştiyse yazılmaz).
   * Klasörle çalışan uygulamada klasöre; öbürlerinde GitHub deposuna (bu cihazda gönderilmemiş değişiklik varsa yazılmaz).
   */
  async function yaz(b, yol, metin, eski, mesaj) {
    const k = KAYNAK.get(b.uygulama);
    const d = durumlar.get(b.uygulama);
    const ad = uygulamaBilgisi(b.uygulama).ad;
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
    if (r.kimlik) {
      yazilanlar.set(`${b.uygulama}|${yol}`, { metin, kimlik: r.kimlik });
      blobOnbellek.set(r.kimlik, Promise.resolve(metin));
      // Depodaki liste: belgenin dosya kimliği yenilenir (makine kartı ve denetimin imzası)
      if (d.uzak && d.uzak.has(yol)) d.uzak.set(yol, { sha: r.kimlik, boyut: r.boyut });
    }
    return { yer: 'depo', commit: r.commit };
  }

  /* ─── Belge onayı (kabuk/onay.js: Onayla → Drive): makine sayfasının depo ve bu cihaz yardımcıları ── */

  const baytlar = (x) => (!x ? null : x instanceof Uint8Array ? x : new Uint8Array(x));
  async function klasorDizini(kok, klasor) {
    let h = kok;
    for (const p of klasor.split('/').filter(Boolean)) h = await h.getDirectoryHandle(p);
    return h;
  }
  if (window.DocxOnay) {
    window.DocxOnay.baglan({
      // Onay kaydı docx-veri'nin kökünde (docx/onaylar/): ortak anahtarla
      ortakDepo: () => {
        const token = ortakAnahtar();
        return token ? { repo: ORTAK_DEPO, token, klasor: '', api: apiAdresi({ uygulama: 'docx' }, null) } : null;
      },
      gh,
      depoKoku,
      depoBayt,
      base64,
      bildir: (metin) => bildir(metin),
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
      }
    });
  }

  const denetimImzasi = (m) => JSON.stringify(m.belgeler.map((b) => [b.id, b.zaman, b.bekliyor, b.dosyalar.map((f) => f.sha || '')]));

  function ozetler() {
    const v = ayarOku(OZET_ANAHTARI);
    return v && typeof v === 'object' ? v : {};
  }

  function ozetKaydet(seri, imza, r) {
    if (r.belgeler.some((x) => x.durum === 'okunamadi')) return; // okunamayan belgeyle çıkan sayı saklanmaz (eksik olabilir)
    try {
      const o = ozetler();
      const say = (s) => r.bulgular.filter((x) => x.seviye === s).length;
      o[seri] = { imza, celiski: say('celiski'), fark: say('fark'), eksik: say('eksik') };
      localStorage.setItem(OZET_ANAHTARI, JSON.stringify(o));
    } catch (e) { /* tarayıcı depolaması kapalı: kartta sayı görünmez */ }
  }

  /** Makinenin son denetiminin sayıları { celiski, fark, eksik }; belgeler o zamandan beri değiştiyse null */
  function denetimOzeti(m) {
    const o = DB && ozetler()[m.seri];
    return o && o.imza === denetimImzasi(m) ? o : null;
  }

  /** Ana ekran: özeti geçersiz makine arkada denetlenir, yalnız sayıları saklanır. Döner: özet (denetlenemediyse null) */
  async function ozetDenetle(m) {
    const o = denetimOzeti(m);
    if (o || !DB || tarama || !taranmis) return o;
    const imza = denetimImzasi(m);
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
    if (zorla) blobOnbellek.clear();
    const durum = { imza, klasor, durum: 'okunuyor', ilerleme: [0, 0], sonuc: null, hata: '', soz: null };
    denetimler.set(m.seri, durum);
    denetimCiz(m.seri);
    durum.soz = DB.denetle(m, okuyucu, { ilerleme: (a, t) => { durum.ilerleme = [a, t]; denetimCiz(m.seri); } })
      .then((r) => {
        durum.sonuc = r;
        durum.durum = 'bitti';
        ozetKaydet(m.seri, imza, r);
        kilavuzHazirla(m, durum);
        riskHazirla(m, durum);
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
    const b = m.belgeler.find((x) => x.id === DB.anaBelge(id));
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
      const b = m.belgeler.find((x) => x.id === DB.anaBelge(k.belge));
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

  function denetimDoldur(kutu, m) {
    kutu.replaceChildren();
    const durum = denetimler.get(m.seri);
    const bas = el('div', 'mk-denetim-bas');
    const h = el('h2', '', 'Tutarlılık denetimi');
    h.id = 'mkDenetimBaslik';
    bas.appendChild(h);
    const ozet = el('span', 'mk-denetim-ozet');
    bas.appendChild(ozet);
    const dugme = el('button', 'btn btn-sm', 'Yeniden denetle');
    dugme.type = 'button';
    dugme.title = 'Belgeleri yeniden okuyup karşılaştır';
    dugme.disabled = !DB || !!tarama || !durum || durum.durum === 'okunuyor';
    dugme.addEventListener('click', () => denetimBaslat(m, true));
    bas.appendChild(dugme);
    kutu.appendChild(bas);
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
    const okunan = r.belgeler.filter((x) => x.durum === 'okundu').length;
    const parcalar = [];
    if (say('celiski')) parcalar.push(`${say('celiski')} çelişki`);
    if (say('fark')) parcalar.push(`${say('fark')} küçük fark`);
    if (say('eksik')) parcalar.push(`${say('eksik')} eksik`);
    ozet.textContent = parcalar.length ? `${parcalar.join(' · ')} · ${okunan} belge karşılaştırıldı`
      : okunan >= 2 ? `${okunan} belge karşılaştırıldı, çelişki bulunmadı` : 'Karşılaştırmak için en az iki okunabilen belge gerekir';
    ozet.classList.add(say('celiski') ? 'hata' : parcalar.length ? 'uyari' : okunan >= 2 ? 'tamam' : 'soluk');
    if (r.bulgular.length) {
      const liste = el('ol', 'mk-bulgular');
      r.bulgular.forEach((g, i) => liste.appendChild(bulguOgesi(m, g, i)));
      kutu.appendChild(liste);
    }
    const okunamayan = r.belgeler.filter((x) => x.durum === 'okunamadi');
    const atlanan = r.belgeler.filter((x) => x.durum === 'atlandi');
    if (okunamayan.length) kutu.appendChild(el('p', 'mk-denetim-not uyari', `Okunamadı: ${okunamayan.map((x) => `${belgeAdi(m, x.belge)} (${x.neden})`).join(' · ')}`));
    if (atlanan.length) kutu.appendChild(el('p', 'mk-denetim-not', `Karşılaştırılmadı: ${atlanan.map((x) => `${belgeAdi(m, x.belge)} (${x.neden})`).join(' · ')}`));
    kutu.appendChild(el('p', 'mk-denetim-not', 'Karşılaştırılanlar: model, müşteri, seri ve rapor numaraları; besleme, güç, akım, ana şalter, IP, ' +
      'kumanda gerilimi, hava basıncı, tank, ısıtıcı, pompa, sıcaklık, ağırlık, ölçüler, gürültü; aynı görevdeki parçaların kodları, ' +
      'pano ile BOM stok adetleri, P&ID / pnömatik / makine kaydı kodları; belge durumu (taslak / yayın, kapaktaki revizyon, "kapandı" ' +
      'aksiyonun açık önlemi, yayınlanmış raporda açık iş ya da değeri girilmemiş test), kılavuzun orijinal dili, metinde geçen seri numaraları. ' +
      'Serbest metindeki anlam farkları bu denetime girmez.'));
  }

  function denetimKutusu(m) {
    const kutu = el('section', 'mk-denetim');
    kutu.id = 'mkDenetim';
    kutu.setAttribute('aria-labelledby', 'mkDenetimBaslik');
    denetimDoldur(kutu, m);
    return kutu;
  }

  /** Görünen makinenin denetim bölümü yeniden çizilir (sayfanın geri kalanı yerinde kalır) */
  function denetimCiz(seri) {
    if (gorunen !== seri) return;
    const kutu = $('mkDenetim');
    const m = makineler.find((x) => x.seri === seri);
    if (kutu && m) denetimDoldur(kutu, m);
    const kunyeKutu = $('mkKunye');
    if (kunyeKutu && m) kunyeDoldur(kunyeKutu, m);
    const tk = $('mkTeknik');
    if (tk && m) teknikDoldur(tk, m);
  }

  /* ─── Makine künyesi (kabuk/denetim-cekirdek.js > kunye) ───────
     Makinenin ana bilgileri tek yerde, değerin sahibi olan belgeden; kaç belgenin söylediği ve çelişki. Denetimin
     olgularından hesaplanır (belgeler yeniden okunmaz); çelişkiye tıklayınca karşılaştırma ekranı açılır. */

  const KUNYE_DURUM = { celiski: 'Çelişki', fark: 'Küçük fark', tamam: 'Belgeler tutuyor', tek: 'Yalnız bir belgede', yok: 'Belgelerde yok' };

  function kunyeDoldur(kutu, m) {
    kutu.replaceChildren();
    const bas = el('div', 'mk-denetim-bas');
    const h = el('h2', '', 'Makine künyesi');
    h.id = 'mkKunyeBaslik';
    bas.appendChild(h);
    const ozet = el('span', 'mk-denetim-ozet');
    bas.appendChild(ozet);
    kutu.appendChild(bas);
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
    ozet.textContent = `${satirlar.length - say('yok')} bilgi belgelerden${sorun ? ` · ${say('celiski') ? `${say('celiski')} çelişki` : ''}${say('celiski') && say('fark') ? ' · ' : ''}${say('fark') ? `${say('fark')} küçük fark` : ''}` : ''}`;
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
        dd.title = `${KUNYE_DURUM[s.durum]}${s.kaynak ? ` · ${kaynakAdi}${s.kaynak.sahip ? ' (değerin sahibi)' : ''} › ${s.kaynak.yer || ''}: ${s.kaynak.ham || ''}` : ''}`;
        dd.appendChild(el('span', 'mk-kunye-metin', s.deger));
        const alt = el('span', 'mk-kunye-kaynak', `${kaynakAdi}${s.belgeSayisi > 1 ? ` · ${s.belgeSayisi} belge` : ''}`);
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
    if (eksik.length) kutu.appendChild(el('p', 'mk-denetim-not', `Belgelerde yok: ${eksik.join(' · ')}`));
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
    f.appendChild(el('p', 'mk-denetim-not', `DATA farkıyla ayrıntılı paket: node araclar/kilavuz.mjs ${m.seri} --fark ${temel.seri}`));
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

  function kunyeKutusu(m) {
    const kutu = el('section', 'mk-kunye-kutu');
    kutu.id = 'mkKunye';
    kutu.setAttribute('aria-labelledby', 'mkKunyeBaslik');
    kunyeDoldur(kutu, m);
    return kutu;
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
      kayit.satirlar = KC.oneriler({ data: kayit.data, olgular: denetim.sonuc.olgular, belgeler: m.belgeler, layout, layoutBelge: lb && lb.id, layoutDosya: ld, bom, kutuphane });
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
      bildir(`${secilen.length} değer kılavuzun DATA dosyasına yazıldı; makine yeniden denetleniyor.`);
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
    if (r.oneri && ['doldur', 'farkli', 'zayif'].includes(r.durum)) {
      const c = el('input');
      c.type = 'checkbox';
      c.checked = kayit.secili.has(r.id);
      c.title = r.durum === 'doldur' ? 'Kılavuza yazılsın' : 'Kılavuzdaki değerin yerine yazılsın';
      c.setAttribute('aria-label', `${r.anahtar}: kılavuza yaz`);
      c.addEventListener('change', () => {
        if (c.checked) kayit.secili.add(r.id); else kayit.secili.delete(r.id);
        kilavuzCiz(m.seri);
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

  function kilavuzDoldur(kutu, m) {
    kutu.replaceChildren();
    const kayit = kilavuzlar.get(m.seri);
    const denetim = denetimler.get(m.seri);
    const bas = el('div', 'mk-denetim-bas');
    const h = el('h2', '', 'Kılavuz verisi');
    h.id = 'mkKilavuzBaslik';
    bas.appendChild(h);
    const ozet = el('span', 'mk-denetim-ozet');
    bas.appendChild(ozet);
    const secilenSayi = kayit && kayit.durum === 'bitti' ? kayit.satirlar.filter((r) => kayit.secili.has(r.id) && r.oneri).length : 0;
    const dugme = el('button', 'btn btn-sm btn-primary', kayit && kayit.yaziliyor ? 'Yazılıyor…' : `Seçilenleri kılavuza yaz${secilenSayi ? ` (${secilenSayi})` : ''}`);
    dugme.type = 'button';
    dugme.title = 'Seçilen değerler kılavuzun DATA dosyasına yazılır (DocumentX klasörü); sonra makine yeniden denetlenir';
    dugme.disabled = !secilenSayi || !!(kayit && kayit.yaziliyor) || !!tarama;
    dugme.addEventListener('click', () => kilavuzaYaz(m));
    bas.appendChild(dugme);
    kutu.appendChild(bas);
    if (!KC) {
      ozet.textContent = 'Kılavuz dosyaları yüklenemedi; sayfayı yenileyin.';
      return;
    }
    if (!m.belgeler.some((b) => b.tur === 'kilavuz')) {
      ozet.textContent = 'Bu makinenin kullanım kılavuzu yok';
      ozet.classList.add('soluk');
      kutu.appendChild(el('p', 'mk-denetim-not', 'DocumentX\'te bu makinenin projesi açılınca (model şablonundan) DATA\'daki boş değerler buradan, makinenin öbür belgelerinden doldurulur.'));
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
    ozet.classList.add(say('doldur') || say('farkli') || say('belirsiz') ? 'uyari' : 'tamam');
    if (kayit.mesaj) kutu.appendChild(el('p', 'mk-denetim-not uyari', `Yazılamadı: ${kayit.mesaj}`));
    const gosterilen = kayit.satirlar.filter((r) => KL_SIRA.includes(r.durum)).sort((a, b) => KL_SIRA.indexOf(a.durum) - KL_SIRA.indexOf(b.durum) || a.satir - b.satir);
    if (gosterilen.length) {
      const liste = el('ul', 'mk-kl-satirlar');
      for (const r of gosterilen) liste.appendChild(klSatiri(m, kayit, r));
      kutu.appendChild(liste);
    }
    const sessiz = kayit.satirlar.filter((r) => r.durum === 'ayni' || r.durum === 'yazim');
    if (sessiz.length) {
      const d = el('details', 'mk-kl-aynilar');
      d.appendChild(el('summary', '', `Belgelerle tutan: ${say('ayni')} aynı${say('yazim') ? ` · ${say('yazim')} yazımı farklı (değerler çelişmiyor)` : ''}`));
      const liste = el('ul', 'mk-kl-satirlar');
      for (const r of sessiz) liste.appendChild(klSatiri(m, kayit, r));
      d.appendChild(liste);
      kutu.appendChild(d);
    }
    if (kayit.kutuphane) {
      const k = kayit.kutuphane;
      kutu.appendChild(el('p', 'mk-denetim-not', `Bakım planı ve yedek parça (BOM parçalarının BOMX kütüphane kaydından): ${k.is} bakım işi · ${k.yedek} yedek parça; ` +
        `BOM'daki ${k.kalem} kalemden ${k.bagli} komponent kütüphaneye bağlı. Bakım işleri ve yedek parça sınıfı BOMX > Kütüphane > komponent formunda girilir; ` +
        'bakım işleri DATA\'nın "… bakım maddeleri" anahtarlarına buradan yazılır, [PARCA_LISTESI] satırları komut satırı paketindedir.'));
    }
    const rk = riskler.get(m.seri);
    if (rk && rk.r) {
      const r = rk.r;
      const standartDisi = r.isaretler.filter((x) => !KC.standartSembol(x.kod)).map((x) => x.kod);
      const kkd = r.bilgiler.filter((b) => b.kkd).length;
      const p = el('p', `mk-denetim-not${r.acik.length || standartDisi.length ? ' uyari' : ''}`,
        `Risk analizinden kılavuza: ${r.bilgiler.length} kullanım bilgisi ([B] önlem; ${kkd} tanesinde KKD) kılavuzda bulunmalı · ${r.isaretler.length} işaret` +
        `${standartDisi.length ? ` (standart makine sembollerinde olmayan: ${standartDisi.join(', ')})` : ''}` +
        `${r.acik.length ? ` · ${r.acik.length} açık önlem ([Ö]): kılavuz uygulanmış önleme göre yazılır` : ''}. Bölüm bölüm liste komut satırı paketinde.`);
      kutu.appendChild(p);
    }
    kutu.appendChild(el('p', 'mk-denetim-not', 'Değerin sahibi: elektrik → pano malzeme listesi (yoksa layout); ölçüler, tesisat → layout; basınçlı hava → pnömatik diyagram; ' +
      'parçalar → BOM (yoksa pano listesi); gürültü → risk analizi / LVD ölçümü; üretim yılı → CE beyanı. Kılavuz yalnız sahibinden doldurulur; ' +
      'boş olanlar başta seçilidir, farklı olanlar seçilirse kılavuzdaki değerin yerine yazılır. Komut satırında ayrıntılı paket: node araclar/kilavuz.mjs ' + m.seri));
  }

  function kilavuzKutusu(m) {
    const kutu = el('section', 'mk-denetim mk-kilavuz');
    kutu.id = 'mkKilavuz';
    kutu.setAttribute('aria-labelledby', 'mkKilavuzBaslik');
    kilavuzDoldur(kutu, m);
    return kutu;
  }

  function kilavuzCiz(seri) {
    if (gorunen !== seri) return;
    const kutu = $('mkKilavuz');
    const m = makineler.find((x) => x.seri === seri);
    if (kutu && m) kilavuzDoldur(kutu, m);
    const tk = $('mkTeknik');
    if (tk && m) teknikDoldur(tk, m);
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
    kutu.replaceChildren();
    const bas = el('div', 'mk-denetim-bas');
    const h = el('h2', '', 'Teknik dosya ve hazırlık');
    h.id = 'mkTeknikBaslik';
    bas.appendChild(h);
    const ozet = el('span', 'mk-denetim-ozet');
    bas.appendChild(ozet);
    kutu.appendChild(bas);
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
    const eksik = td.kalemler.filter((k) => k.durum !== 'var').length;
    const acik = td.hazirlik.filter((x) => x.durum === 'uyari').length;
    ozet.textContent = `${td.kalemler.length - eksik}/${td.kalemler.length} kalem belgeli${acik ? ` · ${acik} açık iş` : ''}`;
    ozet.classList.add(eksik ? 'hata' : acik ? 'uyari' : 'tamam');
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
    kutu.appendChild(el('p', 'mk-denetim-not', 'Kontrol listesidir, hukuki değerlendirme değildir. Belge türü makine sayfasında bulunan belgelere göre; ' +
      'standartlar risk analizinin Standartlar bölümünden, açık önlem ve aksiyonlar risk analizinden, eksikler kılavuzun DATA dosyasındaki [EKSİK] işaretlerinden. ' +
      'Teslim paketi gönderileni bilmez: klasörde olması gerekenleri ve durumlarını verir (kılavuzun [DOKUMANLAR] bloğu, orijinal dil, risk analizi ile LVD birlikte).'));
  }

  function teknikKutusu(m) {
    const kutu = el('section', 'mk-denetim mk-teknik-kutu');
    kutu.id = 'mkTeknik';
    kutu.setAttribute('aria-labelledby', 'mkTeknikBaslik');
    teknikDoldur(kutu, m);
    return kutu;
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
    const makine = () => makineler.find((x) => x.seri === seri) || null;
    const belge = (id) => { const m = makine(); return (m && m.belgeler.find((x) => x.id === DB.anaBelge(id))) || null; };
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
        if (klasordeMi(b)) return { yer: 'klasor', neden: '' };
        const d = durumlar.get(b.uygulama);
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
  function bildir(metin) {
    const b = $('mkBildirim');
    b.textContent = metin;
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
    if (b.ac.pdf) {
      pdfAc(b);
      return;
    }
    const bag = belgeBaglami(b) || baglam || null;
    if (window.DocxMasa) window.DocxMasa.acildi(b, bag);
    depoEskit(b.uygulama);
    // DocumentX açılışta son kılavuzu açar (codes/state.js > prefGet('lastGuide'))
    if (b.ac.dx) { try { localStorage.setItem('dx.lastGuide', JSON.stringify(b.ac.dx)); } catch (e) { /* yok */ } }
    if (kabuk) kabuk.belgeAc(b.uygulama, b.ac, bag);
  }

  /** Kabuğun üst çubuğundaki iz için: belge hangi makineden açıldı (Makineler › seri · model › belge türü) */
  function belgeBaglami(b) {
    // Kimlikle aranır: belgeler arkada yeniden okununca nesneler yenilenir, karttaki eski kalır
    const m = makineler.find((x) => x.belgeler.some((y) => y.id === b.id));
    if (!m) return null;
    const t = C.TUR.get(b.tur);
    return { seri: m.seri, model: m.model || '', tur: t ? t.ad : '' };
  }

  /* ─── Kabuğa açılan yüz ────────────────────────────────── */

  /** giris: sayfaya başka bir yerden gelindi (uygulamadan, ana ekrandan). Liste ile makine arasında gezinmek değil. */
  function goster(seri, giris) {
    const yeni = /^[0-9]{7}$/.test(seri || '') ? seri : null;
    if (yeni !== gorunen) $('makine').scrollTop = 0;
    gorunen = yeni;
    // Sayfaya her gelişte bu cihazdaki kopyalar yeniden okunur (hızlı: uygulamada az önce yapılan belge de görünür);
    // depolar yalnız eskimişse (DEPO_ESKIME_MS)
    if (!tarama && (giris || !taranmis)) tara(false);
    cizHemen();
  }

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
      try { localStorage.setItem('docx_makine_sira', tercih.sira); } catch (e) { /* yok */ }
      listeyiCiz();
    });
    $('mkYenile').addEventListener('click', () => yenile());
    for (const b of $('mkGrup').querySelectorAll('button')) {
      b.addEventListener('click', () => {
        const g = b.dataset.grup === 'firma' || b.dataset.grup === 'model' ? b.dataset.grup : '';
        if (g !== tercih.grup) tercih.secili = null;
        else if (g) tercih.secili = null; // aynı düğmeye yeniden basınca grup kartlarına döner
        tercih.grup = g;
        try { localStorage.setItem('docx_makine_grup', g); } catch (e) { /* yok */ }
        listeyiCiz();
      });
    }
    grupDugmeleri();
  }

  function yenile() {
    return tara(true);
  }

  window.DocxMakine = {
    kur,
    goster,
    yenile,
    /** Kabuğun izi için: makinenin seri, model ve firması (okunmadıysa null) */
    bilgi: (seri) => { const m = makineler.find((x) => x.seri === seri); return m ? { seri: m.seri, model: m.model || '', firma: m.firma || '' } : null; },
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
    // Testler için
    durum: () => ({ makineler, durumlar, taranmis, taraniyor: !!tarama }),
    denetim: (seri) => denetimler.get(seri) || null,
    bekle: () => tarama || Promise.resolve()
  };
})();
