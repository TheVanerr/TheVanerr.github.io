/* ÜRETİLİR, elle değiştirmeyin: kaynak ortak-kod/depo/github.js, yazmak için node araclar/ortak-yaz.mjs */
/* GitHub deposu veritabanı olarak. Sunucu kodu yoktur, tarayıcı doğrudan GitHub API'siyle konuşur.
   Okuma: dal başı → uygulamanın klasörünün ağacı (yol, dosya kimliği, boyut) → dosya içeriği (kimliğe göre).
   Yazma: ayrı dosya yazmak yerine Git'in kendi yapı taşları kullanılır (ağaç, commit, dal başı); değişen dosyalar tek
   commit olur. Dal başı "yalnız ileri" güncellenir; başka cihaz arada göndermişse GitHub reddeder, hiçbir şey ezilmez.
   Anahtar her zaman DOCX'in ortak anahtarıdır: program anahtar sormaz, hata metinleri düzeltilecek yeri söyler. */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RaGitHub = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Uygulamaya özgü değerler (tablo: ortak-kod/depo/uretim.mjs)
       klasor    uygulamanın ortak depodaki klasörü (veriAyari)
       ilk       boş depoya atılan ilk commit: { yol, mesaj, metin }; mesaj ve metin options.readme ile değişir
       metin     uygulamada başka yazılan hata metinleri (METIN'deki adlarla)
       boyutlu   tree() yol → { sha, size } döner (değilse yol → sha, boyutlar .sizes'ta)
       onbellek  dosya içeriği isteğinin tarayıcı önbelleği (kimliğe göre istenir, içerik değişmez) */
  /* AYAR ▼ */
  const AYAR = {
    klasor: 'rax',
    ilk: { yol: 'projects/.gitkeep', mesaj: 'Risk Analizi veri deposu', metin: '' },
    metin: { izin: 'DOCX\'teki ortak anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli).', yok: 'Depo bulunamadı ya da DOCX\'teki ortak anahtarın bu depoya erişimi yok ("Only select repositories" altında docx-veri seçili olmalı).', sinir: 'GitHub hız sınırına ulaşıldı; biraz sonra yeniden denenecek.', kapali: 'GitHub şu an yanıt vermiyor; biraz sonra yeniden deneyin.', gecikti: 'GitHub zamanında yanıt vermedi; biraz sonra yeniden deneyin.', baglanti: 'GitHub\'a ulaşılamadı. İnternet bağlantısını kontrol edin.' },
    boyutlu: true,
    onbellek: 'force-cache'
  };
  /* AYAR ▲ */

  const API = 'https://api.github.com';
  const INLINE_LIMIT = 100 * 1024;
  /** DOCX ana ekranında (Veri bağlantısı) bir kez girilen ortak anahtar: localStorage 'docx_github' = { token, kullanici, bitis, kayit } */
  const ORTAK_ANAHTAR = 'docx_github';
  const VERI_DEPOSU = { repo: 'TheVanerr/docx-veri', klasor: AYAR.klasor };
  const ANAHTAR_YERI = 'DOCX ana ekranı → Veri bağlantısı';
  const ANAHTAR_GECERSIZ = `DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: ${ANAHTAR_YERI}`;

  const METIN = Object.assign({
    anahtar: ANAHTAR_GECERSIZ,
    izin: `DOCX'teki ortak anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli): ${ANAHTAR_YERI}`,
    yok: `Depo bulunamadı ya da DOCX'teki ortak anahtarın bu depoya erişimi yok: ${ANAHTAR_YERI}`,
    sinir: 'GitHub hız sınırına ulaşıldı. Kayıtlar bu cihazda bekliyor, kendiliğinden gönderilecek.',
    kapali: 'GitHub şu an yanıt vermiyor. Kayıtlar bu cihazda bekliyor.',
    gecikti: 'GitHub zamanında yanıt vermedi. Kayıtlar bu cihazda bekliyor, yeniden denenecek.',
    baglanti: 'İnternet bağlantısı yok. Kayıtlar bu cihazda bekliyor.'
  }, AYAR.metin);

  /** Verinin yeri. storage: getItem'ı olan depo (tarayıcıda localStorage). Ortak anahtar varsa ortak depodaki klasör,
      yoksa yerel mod (veri yalnız bu tarayıcıda, anahtar girilince depoya gider). Hata atmaz. */
  function veriAyari(storage) {
    let token = '';
    try {
      token = String((JSON.parse(storage.getItem(ORTAK_ANAHTAR)) || {}).token || '').trim();
    } catch {
      token = '';
    }
    return token ? { mode: 'github', repo: VERI_DEPOSU.repo, klasor: VERI_DEPOSU.klasor, token } : { mode: 'yerel' };
  }

  function isText(bytes) {
    try {
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      return true;
    } catch {
      return false;
    }
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  function base64ToBytes(text) {
    const binary = atob(String(text).replace(/\s/g, ''));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }

  /** Git'in dosya kimliği: aynı içerik her yerde aynı değeri verir */
  async function gitBlobSha(bytes) {
    const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
    const all = new Uint8Array(header.length + bytes.length);
    all.set(header);
    all.set(bytes, header.length);
    const digest = await crypto.subtle.digest('SHA-1', all);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function failure(message, extra) {
    return Object.assign(new Error(message), extra);
  }

  /* İSTEK ▼ */
  const TIMEOUT_MS = 45000;
  /** Gönderirken en yavaş sayılan bağlantı: 20 KB/sn */
  const UPLOAD_BYTES_PER_MS = 20;

  /**
   * Süre sınırlı istek: takılan bağlantı eşitlemeyi (ve ilk açılışı) sonsuza dek bekletmez.
   * Sınır toplam süreye değil sessizliğe konur: gelen her parça süreyi yeniden başlatır, yavaş bağlantıda büyük dosya
   * da iner. Gönderirken ilerleme görünmediği için süre gövdenin boyuyla uzar.
   * @returns { status, ok, headers, bytes }. Ağ hatası atılır; süre dolduysa hatanın timedOut'u doğrudur.
   */
  async function request(fetchFn, url, init, quietMs) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    let expire = null;
    const deadline = new Promise((resolve, reject) => { expire = reject; });
    deadline.catch(() => { /* bekleyen yokken dolarsa uyarı vermesin */ });
    // Süre dolunca istek iptal edilir; iptali dinlemeyen bağlantıda da bekleme kesin biter
    const arm = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        expire(Object.assign(new Error('timeout'), { timedOut: true }));
        if (ctrl) ctrl.abort();
      }, ms);
    };
    const inTime = (promise) => Promise.race([promise, deadline]);
    try {
      arm(quietMs + (init.body ? init.body.length / UPLOAD_BYTES_PER_MS : 0));
      const res = await inTime(fetchFn(url, Object.assign({}, init, ctrl ? { signal: ctrl.signal } : {})));
      arm(quietMs);
      const parts = [];
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await inTime(reader.read());
          if (done) break;
          parts.push(value);
          arm(quietMs);
        }
      } else parts.push(new Uint8Array(await inTime(res.arrayBuffer())));
      const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        bytes.set(p, at);
        at += p.length;
      }
      return { status: res.status, ok: res.ok, headers: res.headers, bytes };
    } finally {
      clearTimeout(timer);
    }
  }
  /* İSTEK ▲ */

  const utf8 = (bytes) => new TextDecoder().decode(bytes);

  function json(res) {
    try {
      return res.bytes.length ? JSON.parse(utf8(res.bytes)) : null;
    } catch {
      throw failure(`GitHub yanıtı okunamadı (${res.status})`, { offline: true });
    }
  }

  /** Başarısız yanıt → kullanıcıya görünen hata. auth: anahtar sorunu (status 401, 403, 404; 404'te notFound da),
      offline: geçici, retryAfterMs: hız sınırı */
  function explain(res) {
    const { status } = res;
    let detail = '';
    try {
      detail = JSON.parse(utf8(res.bytes)).message || '';
    } catch { /* gövde JSON değilse durum kodu yeter */ }
    const retryAfter = Number(res.headers.get('retry-after')) || 0;
    const limited = retryAfter > 0 || res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detail);
    if (status === 401) return failure(METIN.anahtar, { auth: true, status });
    if ((status === 403 || status === 429) && limited) return failure(METIN.sinir, { retryAfterMs: (retryAfter || 60) * 1000 });
    if (status === 403) return failure(METIN.izin, { auth: true, status });
    if (status === 404) return failure(METIN.yok, { auth: true, notFound: true, status });
    if (status >= 500) return failure(METIN.kapali, { offline: true });
    return failure(`GitHub hatası ${status}: ${detail}`, { status });
  }

  /** İstek ve hata çevirisi. allow'daki durum kodları hata sayılmaz. */
  async function call(fetchFn, url, init, quietMs, allow) {
    let res;
    try {
      res = await request(fetchFn, url, init, quietMs);
    } catch (e) {
      throw failure(e && e.timedOut ? METIN.gecikti : METIN.baglanti, { offline: true });
    }
    if (!res.ok && !(allow && allow.includes(res.status))) throw explain(res);
    return res;
  }

  const headersFor = (token, accept) => Object.assign({ Accept: accept || 'application/vnd.github+json' }, token ? { Authorization: `Bearer ${token}` } : {});
  const browserFetch = (...args) => fetch(...args);

  /** "2027-11-10 12:00:00 UTC" → zaman damgası (ms); okunamazsa null */
  function parseExpiry(value) {
    const m = String(value || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
  }

  /** Anahtarın sahibi (GitHub kullanıcı adı) */
  async function whoAmI(token, fetchFn, options) {
    const { api = API, timeoutMs = TIMEOUT_MS } = options || {};
    const data = json(await call(fetchFn || browserFetch, `${api}/user`, { method: 'GET', cache: 'no-store', headers: headersFor(token) }, timeoutMs));
    return { login: data.login, name: data.name || '' };
  }

  /** options: { repo: "kullanici/depo", token, klasor: ortak depoda programın klasörü, readme: { message, text },
      saltOkunur: önizleme (depo yalnız okunur), timeoutMs, api: test sunucusu, fetchFn: testlerde sahte sunucu } */
  function createRemote(options) {
    const [owner, name, extra] = String(options.repo || '').trim().split('/');
    if (!owner || !name || extra !== undefined) throw new Error('Depo adı kullanici/depo biçiminde olmalı');
    const token = String(options.token || '').trim();
    // Önizlemede GET dışındaki her istek gönderilmeden reddedilir (eşitleme de göndermeye kalkmaz)
    const saltOkunur = !!options.saltOkunur;
    const fetchFn = options.fetchFn || browserFetch;
    const timeoutMs = options.timeoutMs || TIMEOUT_MS;
    const api = options.api || API;
    const base = `${api}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    let branch = null;
    let emptyBlob = null;

    async function send(method, path, body, allow) {
      if (saltOkunur && method !== 'GET') throw failure('Önizleme: depo salt okunur, yazma kapalı.', { saltOkunur: true });
      const res = await call(fetchFn, `${base}${path}`, {
        method,
        // GitHub yanıtları 60 saniye önbelleğe alınabilir; eski dal başı okunursa eşitleme yanılır
        cache: 'no-store',
        headers: Object.assign(headersFor(token), body ? { 'Content-Type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined
      }, timeoutMs, allow);
      return { status: res.status, data: res.ok ? json(res) : null, headers: res.headers };
    }

    async function info() {
      const { data, headers } = await send('GET', '');
      branch = data.default_branch || 'main';
      const fullName = data.full_name || `${owner}/${name}`;
      return {
        private: !!data.private,
        branch,
        name: fullName,
        fullName,
        url: data.html_url || `https://github.com/${owner}/${name}`,
        push: !data.permissions || !!data.permissions.push,
        // GitHub bu başlığı tarayıcıya her zaman açmaz; okunamazsa bilinmiyor sayılır
        tokenExpires: parseExpiry(headers.get('github-authentication-token-expiration'))
      };
    }

    async function ensureBranch() {
      if (!branch) await info();
      return branch;
    }

    // Son okunan dal başı: dal yanıtı commit'in ağacını ve tarihini de verir, commitInfo yeniden sormaz
    let lastHead = null;

    /** Dal başı commit'i { sha, treeSha, at } tek istekte; depo henüz boşsa (dal yok) null. Dal bilinmiyorsa önce main
        denenir. Yanıt yoksa depo bilgisine bakılır: anahtarın erişimi kalktıysa hata atar (depo boş sanılmaz), varsayılan
        dal başkaysa bir kez de o sorulur. */
    async function head() {
      let target = branch || 'main';
      let { data } = await send('GET', `/branches/${encodeURIComponent(target)}`, null, [404, 409]);
      if (!data) {
        await info();
        if (branch !== target) {
          target = branch;
          ({ data } = await send('GET', `/branches/${encodeURIComponent(target)}`, null, [404, 409]));
        }
      }
      if (!data) return null;
      branch = target;
      const c = data.commit;
      lastHead = { sha: c.sha, treeSha: c.commit.tree.sha, at: Date.parse(c.commit.committer.date) || Date.now() };
      return Object.assign({}, lastHead);
    }

    async function headSha() {
      const h = await head();
      return h ? h.sha : null;
    }

    async function commitInfo(sha) {
      if (lastHead && lastHead.sha === sha) return Object.assign({}, lastHead);
      const { data } = await send('GET', `/git/commits/${sha}`);
      return { sha, treeSha: data.tree.sha, at: Date.parse(data.committer.date) };
    }

    /** Ortak depoda (docx-veri) programın klasörü: okunan yollardan çıkarılır, yazılan yollara eklenir */
    const folder = String(options.klasor || '').trim().replace(/^\/+|\/+$/g, '');
    const full = (path) => (folder ? `${folder}/${path}` : path);
    let cached = null;

    /** Klasörün ağaç kimliği; klasör yoksa null */
    async function folderTree(sha) {
      for (const part of folder.split('/')) {
        const { data } = await send('GET', `/git/trees/${sha}`);
        const entry = data.tree.find((e) => e.path === part && e.type === 'tree');
        if (!entry) return null;
        sha = entry.sha;
      }
      return sha;
    }

    /** Dosya satırları → çağırana verilen liste (her çağrıda yeni; çağıran değiştirebilir) */
    function listing(rows) {
      if (AYAR.boyutlu) return new Map(rows.map((e) => [e.path, { sha: e.sha, size: e.size || 0 }]));
      return Object.assign(new Map(rows.map((e) => [e.path, e.sha])), {
        sizes: new Map(rows.filter((e) => e.size !== undefined).map((e) => [e.path, e.size]))
      });
    }

    function remember(data) {
      if (cached && cached.sha === data.sha) return listing(cached.rows);
      if (data.truncated) throw new Error('Depo bir seferde okunamayacak kadar büyük');
      cached = { sha: data.sha, rows: data.tree.filter((e) => e.type === 'blob') };
      return listing(cached.rows);
    }

    /** @returns yol → dosya kimliği (klasöre göre); .sizes yol → bayt (içeriği inmeyen dosyanın boyutu için).
        Klasörün ağacı tek istekle gelir (<kök ağaç>:<klasör>). 404 "klasör yok" da, "anahtarın erişimi kalktı" da olabilir:
        kökten yürümek ikisini ayırır, erişim yoksa hata atar. Boş liste yalnız klasör gerçekten yoksa döner; yoksa
        eşitleme her şeyin silindiğini sanırdı. */
    async function tree(sha) {
      if (folder) {
        const { data } = await send('GET', `/git/trees/${sha}:${folder.split('/').map(encodeURIComponent).join('/')}?recursive=1`, null, [404]);
        if (data) return remember(data);
        sha = await folderTree(sha);
      }
      if (!sha) return listing([]);
      if (cached && cached.sha === sha) return listing(cached.rows);
      const { data } = await send('GET', `/git/trees/${sha}?recursive=1`);
      return remember(data);
    }

    /** Dosya içeriği ham bayt olarak istenir (base64'e göre dörtte bir az veri, çözme yok; base64 yanıtı da anlaşılır).
        Kimlik içeriğin özetidir: yarım ya da bozuk gelen dosya kullanılmaz, yeniden denenir. */
    async function blob(sha) {
      const res = await call(fetchFn, `${base}/git/blobs/${sha}`, {
        method: 'GET', cache: AYAR.onbellek, headers: headersFor(token, 'application/vnd.github.raw+json')
      }, timeoutMs);
      const bytes = /^application\/json/i.test(res.headers.get('content-type') || '') ? base64ToBytes(json(res).content) : res.bytes;
      if (typeof crypto !== 'undefined' && crypto.subtle && (await gitBlobSha(bytes)) !== sha) {
        throw failure('Depodan gelen dosya bozuk, yeniden denenecek.', { offline: true });
      }
      return bytes;
    }

    /** Boş depoda ağaç ve commit oluşturulamaz; ilk commit dosya arayüzüyle atılır */
    async function init() {
      const { message = AYAR.ilk.mesaj, text = AYAR.ilk.metin } = options.readme || {};
      await send('PUT', `/contents/${full(AYAR.ilk.yol)}`, { message, content: bytesToBase64(new TextEncoder().encode(text)) });
    }

    const canInline = (bytes) => bytes.length > 0 && bytes.length <= INLINE_LIMIT && isText(bytes);

    async function postBlob(bytes) {
      const { data } = await send('POST', '/git/blobs', { content: bytesToBase64(bytes), encoding: 'base64' });
      return data.sha;
    }

    /** Küçük metin dosyaları ağaç isteğinin içinde gider: istek sayısı dosya sayısından bağımsız kalır */
    async function treeEntry(entry) {
      const row = { path: full(entry.path), mode: '100644', type: 'blob' };
      if (entry.remove) return Object.assign(row, { sha: null });
      if (entry.sha) return Object.assign(row, { sha: entry.sha });
      if (canInline(entry.bytes)) return Object.assign(row, { content: new TextDecoder('utf-8', { ignoreBOM: true }).decode(entry.bytes) });
      if (entry.bytes.length) return Object.assign(row, { sha: await postBlob(entry.bytes) });
      if (!emptyBlob) emptyBlob = await postBlob(entry.bytes);
      return Object.assign(row, { sha: emptyBlob });
    }

    /** entries: [{ path, bytes } | { path, sha } (depodaki dosyanın kopyası) | { path, remove: true }] → yeni baş;
        arada başka commit varsa conflict hatası (hiçbir şey yazılmaz) */
    async function commit(from, entries, message) {
      const rows = [];
      for (const entry of entries) rows.push(await treeEntry(entry));
      const newTree = (await send('POST', '/git/trees', { base_tree: from.treeSha, tree: rows })).data;
      const created = (await send('POST', '/git/commits', { message, tree: newTree.sha, parents: [from.sha] })).data;
      const moved = await send('PATCH', `/git/refs/heads/${await ensureBranch()}`, { sha: created.sha, force: false }, [409, 422]);
      if (!moved.data) throw failure('Depo arada değişti', { conflict: true });
      return { sha: created.sha, treeSha: newTree.sha, at: Date.parse(created.committer && created.committer.date) || Date.now() };
    }

    /** Anahtarın sahibi: geçmişte kimin değiştirdiği böyle yazılır. Anlaşılamazsa null, hata sayılmaz. */
    async function whoami() {
      try {
        const me = await whoAmI(token, fetchFn, { api, timeoutMs });
        return { login: me.login || null, name: me.name || me.login || null };
      } catch {
        return null;
      }
    }

    return {
      id: `${owner}/${name}`, owner, name, folder, saltOkunur,
      info, head, headSha, commitInfo, tree, blob, init, commit, canInline, whoami
    };
  }

  return { createRemote, whoAmI, parseExpiry, veriAyari, gitBlobSha, bytesToBase64, base64ToBytes, ORTAK_ANAHTAR, VERI_DEPOSU, ANAHTAR_GECERSIZ };
});
