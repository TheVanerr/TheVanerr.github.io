// Yetenekler ELECTRICX içinde. Uygulama dosyadan açılır, window.claude yoktur; aynı arayüz burada kurulur:
//   db: hafıza ve ayarlar ELECTRICX veritabanında JSON dosyası olarak (SEMA/<koleksiyon>/<kimlik>.json)
//   projeler: şema projelerinin klasörleri (SEMA/projeler/<klasör>/, biçimi proje-kayit.js'te)
//   user: GitHub hesabı (çeviri geçmişinde kimin değiştirdiği)
// claude.ai'de açılırsa window.claude zaten vardır, bu dosya devreye girmez.
(function () {
  "use strict";
  if (window.claude || !window.ExBoot) return;

  const KOK = "SEMA/";
  const kopya = (o) => JSON.parse(JSON.stringify(o));
  const yolBelge = (yol) => `${KOK}${yol}.json`;
  const yolKoleksiyon = (kol) => `${KOK}${kol}/`;
  const hazir = () => ExBoot.ready();

  function rastgele(uzunluk) {
    const b = crypto.getRandomValues(new Uint8Array(Math.ceil(uzunluk / 2)));
    return [...b].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, uzunluk);
  }

  // ---------------------------------------------------------------- belge veritabanı
  const dinleyenler = new Set();

  const belgeSnap = (id, veri) => ({
    id,
    exists: veri != null,
    data: () => (veri == null ? undefined : kopya(veri)),
    metadata: { fromCache: false, hasPendingWrites: false },
  });

  /** Dinleyiciye güncel hâli verir; arada yeni okuma başladıysa eskisi atılır. */
  async function tetikle(d) {
    const no = ++d.no;
    try {
      const s = await d.al();
      if (no === d.no && dinleyenler.has(d)) d.f(s);
    } catch (e) {
      if (d.hata) d.hata(e);
    }
  }

  function dinle(d) {
    d.no = 0;
    dinleyenler.add(d);
    tetikle(d);
    return () => dinleyenler.delete(d);
  }

  // Hafıza bir kayıtta birkaç parça yazar: dinleyiciler topluca bir kez uyarılır
  let bekleyenYol = [], yayZaman = null;
  function yay(yollar) {
    bekleyenYol.push(...yollar);
    if (yayZaman) return;
    yayZaman = setTimeout(() => {
      const liste = bekleyenYol;
      bekleyenYol = [];
      yayZaman = null;
      for (const d of dinleyenler) if (liste.some(d.ilgili)) tetikle(d);
    }, 60);
  }

  function belge(yol) {
    const dosya = yolBelge(yol);
    const id = yol.split("/").pop();
    const oku = async () => belgeSnap(id, await (await hazir()).readJson(dosya));
    return {
      id,
      path: yol,
      get: oku,
      async set(v) {
        await (await hazir()).writeJson(dosya, kopya(v));
        yay([dosya]);
      },
      async update(v) {
        const d = await hazir();
        await d.writeJson(dosya, Object.assign({}, (await d.readJson(dosya)) || {}, kopya(v)));
        yay([dosya]);
      },
      async delete() {
        await (await hazir()).remove(dosya);
        yay([dosya]);
      },
      onSnapshot(f, hata) {
        return dinle({ al: oku, f, hata, ilgili: (p) => p === dosya || p === KOK });
      },
    };
  }

  function sorgu(kol, sec) {
    sec = sec || {};
    const onek = yolKoleksiyon(kol);
    const al = async () => {
      const d = await hazir();
      // Çakışma kopyaları (.catisma-...) belge sayılmaz
      const rows = (await d.list(onek)).filter((r) => r.kind === "file" && /^[^/]+\.json$/.test(r.path.slice(onek.length)));
      let docs = [];
      for (const r of rows) {
        const veri = await d.readJson(r.path);
        if (veri != null) docs.push(belgeSnap(r.path.slice(onek.length, -5), veri));
      }
      if (sec.alan) {
        const yon = sec.yon === "desc" ? -1 : 1;
        docs.sort((a, b) => {
          const x = a.data()[sec.alan], y = b.data()[sec.alan];
          return (x < y ? -1 : x > y ? 1 : 0) * yon;
        });
      }
      if (sec.sinir) docs = docs.slice(0, sec.sinir);
      return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false }, docChanges: () => [] };
    };
    return {
      orderBy: (alan, yon) => sorgu(kol, Object.assign({}, sec, { alan, yon })),
      limit: (sinir) => sorgu(kol, Object.assign({}, sec, { sinir })),
      get: al,
      onSnapshot(f, hata) {
        return dinle({ al, f, hata, ilgili: (p) => p.startsWith(onek) || p === KOK });
      },
      doc: (id) => belge(`${kol}/${id || rastgele(20)}`),
      async add(v) {
        const b = belge(`${kol}/${rastgele(20)}`);
        await b.set(v);
        return b;
      },
    };
  }

  const db = { doc: belge, collection: (kol) => sorgu(kol) };

  // Başka cihazdan gelen değişiklik, açık ekranlara yansır
  ExBoot.onChanged((yollar) => {
    const benim = yollar.filter((p) => p.startsWith(KOK));
    if (benim.length) yay(benim);
  });

  // ---------------------------------------------------------------- şema projeleri (proje-kayit.js)
  // SEMA/projeler/ altında klasörler ve dosyalar, yollar oradan göreli. PDF'ler başka cihaza açıldığında iner (ex-boot.js > lazy).
  const PROJE = `${KOK}projeler/`;
  const tamYol = (y) => {
    if (typeof y !== "string" || y.split("/").some((p) => p === ".." || p === ".")) throw new Error(`geçersiz yol: ${y}`);
    return PROJE + y;
  };

  const projeler = {
    async list(onek) {
      const d = await hazir();
      return (await d.list(tamYol(onek || ""))).filter((r) => r.kind === "file")
        .map((r) => ({ path: r.path.slice(PROJE.length), size: r.size || 0 }));
    },
    async read(yol) {
      const r = await (await hazir()).read(tamYol(yol));
      return r && r.kind === "file" ? r.bytes : null;
    },
    async readJson(yol) {
      return (await hazir()).readJson(tamYol(yol));
    },
    async write(yol, bayt) {
      const p = tamYol(yol);
      await (await hazir()).write(p, bayt);
      yay([p]);
    },
    async writeJson(yol, v) {
      const p = tamYol(yol);
      await (await hazir()).writeJson(p, kopya(v));
      yay([p]);
    },
    async remove(yol) {
      const p = tamYol(yol);
      const n = await (await hazir()).remove(p);
      yay([p]);
      return n;
    },
    /** Projelerde değişiklik olunca (bu cihazda ya da eşitlemeyle) f çağrılır; ilk çağrı hemen. Dönüş: bırakma işlevi */
    izle(f) {
      return dinle({ al: async () => null, f: () => f(), ilgili: (p) => p.startsWith(PROJE) || p === KOK });
    },
  };

  // ---------------------------------------------------------------- kullanıcı
  const KIM_ANAHTAR = "electricx_kim";

  async function kim() {
    const { mode, repo, token, klasor } = ExBoot.settings();
    if (mode !== "github") return null;
    try {
      const k = JSON.parse(localStorage.getItem(KIM_ANAHTAR));
      if (k && k.login) return k;
    } catch (e) { /* ilk açılış */ }
    // Açılış ağa takılmasın: GitHub geç cevap verirse kimlik sonraki açılışta öğrenilir
    const bulunan = await Promise.race([
      ExGitHub.createRemote({ repo, token, klasor }).whoami(),
      new Promise((r) => setTimeout(() => r(null), 2500)),
    ]);
    if (bulunan && bulunan.login) {
      try { localStorage.setItem(KIM_ANAHTAR, JSON.stringify(bulunan)); } catch (e) { /* depolama kapalı */ }
    }
    return bulunan;
  }

  const user = {
    async me() {
      const k = await kim();
      return { id: k ? k.login : null, name: k ? k.name : "", isOwner: true, canEdit: true };
    },
    async profiles(idler) {
      const o = {};
      // u_ ile başlayan kimlikler claude.ai'den taşınan kayıtlardır, adları burada bilinmez
      for (const id of [].concat(idler)) o[id] = { id, name: /^u_/.test(id) ? "" : id };
      return o;
    },
    async id() {
      const k = await kim();
      return k ? k.login : null;
    },
  };

  // ---------------------------------------------------------------- bulut.js'in beklediği arayüz
  const yetenekler = { db, projeler, user };
  window.claude = { use: async (ad) => yetenekler[ad] || null };
})();
