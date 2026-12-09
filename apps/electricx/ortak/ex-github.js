/* GitHub deposu veritabanı olarak. Sunucu kodu yoktur, tarayıcı doğrudan GitHub API'siyle konuşur.
   Ayrı dosya yazmak yerine Git'in kendi yapı taşları kullanılır: ağaç, commit, dal başı.
   Dal başı "yalnız ileri" güncellenir; başka cihaz arada göndermişse GitHub reddeder, hiçbir şey ezilmez. */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ExGitHub = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const API = 'https://api.github.com';
  const INLINE_LIMIT = 100 * 1024;

  /* Veri bağlantısı yalnız DOCX'in ortak anahtarıyla kurulur: anahtar DOCX ana ekranında (Veri bağlantısı) bir kez girilir,
     localStorage 'docx_github' = { token, kullanici, bitis, kayit }. Programın kendi anahtarı, deposu ya da yerel mod seçimi yoktur;
     eski ayar (electricx_ayarlar: yerel mod, kendi anahtarı, electricx-veri) okunmaz. */
  const ORTAK_ANAHTAR = 'docx_github';
  const VERI_DEPOSU = { repo: 'TheVanerr/docx-veri', klasor: 'electricx' };
  const ANAHTAR_YERI = 'DOCX ana ekranı → Veri bağlantısı';

  /** storage: getItem'ı olan depo (tarayıcıda localStorage). Ortak anahtar varsa ortak depodaki electricx/ klasörü,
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

  function failure(message, extra) {
    return Object.assign(new Error(message), extra);
  }

  async function explain(res) {
    let detail = '';
    try {
      detail = (await res.json()).message || '';
    } catch { /* gövde JSON değilse durum kodu yeter */ }
    const retryAfter = Number(res.headers.get('retry-after')) || 0;
    const limited = retryAfter > 0 || res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detail);
    // Anahtar yalnız DOCX ana ekranında girilir (ortak anahtar); bu program anahtar sormaz
    if (res.status === 401) return failure(`DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: ${ANAHTAR_YERI}`, { auth: true });
    if ((res.status === 403 || res.status === 429) && limited) {
      return failure('GitHub hız sınırına ulaşıldı. Kayıtlar bu cihazda bekliyor, kendiliğinden gönderilecek.', { retryAfterMs: (retryAfter || 60) * 1000 });
    }
    if (res.status === 403) return failure(`DOCX'teki ortak anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli): ${ANAHTAR_YERI}`, { auth: true });
    if (res.status === 404) return failure(`Depo bulunamadı ya da DOCX'teki ortak anahtarın bu depoya erişimi yok: ${ANAHTAR_YERI}`, { auth: true });
    if (res.status >= 500) return failure('GitHub şu an yanıt vermiyor. Kayıtlar bu cihazda bekliyor.', { offline: true });
    return failure(`GitHub hatası ${res.status}: ${detail}`, { status: res.status });
  }

  /** repo: "kullanici/depo". fetchFn testlerde sahte sunucuya bağlanır. */
  function createRemote(options) {
    const [owner, name] = String(options.repo || '').split('/');
    if (!owner || !name) throw new Error('Depo adı kullanici/depo biçiminde olmalı');
    const token = options.token || '';
    // Önizleme: depo yalnız okunur. GET dışındaki her istek gönderilmeden reddedilir (eşitleme de göndermeye kalkmaz)
    const saltOkunur = !!options.saltOkunur;
    const fetchFn = options.fetchFn || ((...args) => fetch(...args));
    const base = `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    let branch = null;
    let emptyBlob = null;

    async function send(method, path, body, allow) {
      if (saltOkunur && method !== 'GET') throw failure('Önizleme: depo salt okunur, yazma kapalı.', { saltOkunur: true });
      let res;
      try {
        res = await fetchFn(`${base}${path}`, {
          method,
          // GitHub yanıtları 60 saniye önbelleğe alınabilir; eski dal başı okunursa eşitleme yanılır
          cache: 'no-store',
          headers: Object.assign(
            { Accept: 'application/vnd.github+json' },
            token ? { Authorization: `Bearer ${token}` } : {},
            body ? { 'Content-Type': 'application/json' } : {}
          ),
          body: body ? JSON.stringify(body) : undefined
        });
      } catch {
        throw failure('İnternet bağlantısı yok. Kayıtlar bu cihazda bekliyor.', { offline: true });
      }
      if (allow && allow.includes(res.status)) return { status: res.status, data: null };
      if (!res.ok) throw await explain(res);
      return { status: res.status, data: await res.json() };
    }

    async function info() {
      const { data } = await send('GET', '');
      branch = data.default_branch;
      return { private: !!data.private, branch: data.default_branch };
    }

    async function ensureBranch() {
      if (!branch) await info();
      return branch;
    }

    // Son okunan dal başı: dal yanıtı commit'in ağacını ve tarihini de verir, commitInfo yeniden sormaz
    let lastHead = null;

    /** Dal başı; depo henüz boşsa (dal yok) null. Dal bilinmiyorsa önce main denenir,
        yoksa varsayılan dal depo bilgisinden öğrenilir (farklıysa bir kez daha sorulur). */
    async function headSha() {
      const guess = !branch;
      let name = branch || 'main';
      let { data } = await send('GET', `/branches/${name}`, null, [404, 409]);
      if (!data && guess) {
        await info();
        if (branch !== name) {
          name = branch;
          ({ data } = await send('GET', `/branches/${name}`, null, [404, 409]));
        }
      }
      if (!data) return null;
      branch = name;
      const c = data.commit;
      lastHead = { sha: c.sha, treeSha: c.commit.tree.sha, at: Date.parse(c.commit.committer.date) };
      return c.sha;
    }

    async function commitInfo(sha) {
      if (lastHead && lastHead.sha === sha) return Object.assign({}, lastHead);
      const { data } = await send('GET', `/git/commits/${sha}`);
      return { sha, treeSha: data.tree.sha, at: Date.parse(data.committer.date) };
    }

    /** Ortak depoda (docx-veri) programın klasörü: okunan yollardan çıkarılır, yazılan yollara eklenir */
    const folder = String(options.klasor || '').replace(/^\/+|\/+$/g, '');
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

    function copy(map) {
      const out = new Map(map);
      out.sizes = new Map(map.sizes);
      return out;
    }

    /** @returns yol → dosya kimliği (klasöre göre); .sizes yol → bayt (baytı inmeyen dosyanın boyutu için).
        Klasör değişmediyse yeniden işlenmez. Klasörün ağacı tek istekle gelir (<kök ağaç>:<klasör>);
        404'te klasör eski yoldan aranır, yoksa boş. */
    async function tree(sha) {
      if (folder) {
        const { data } = await send('GET', `/git/trees/${sha}:${folder.split('/').map(encodeURIComponent).join('/')}?recursive=1`, null, [404]);
        if (data) return listing(data.sha, data);
        sha = await folderTree(sha);
      }
      if (!sha) return Object.assign(new Map(), { sizes: new Map() });
      if (cached && cached.sha === sha) return copy(cached.map);
      const { data } = await send('GET', `/git/trees/${sha}?recursive=1`);
      return listing(sha, data);
    }

    function listing(sha, data) {
      if (cached && cached.sha === sha) return copy(cached.map);
      if (data.truncated) throw new Error('Depo bir seferde okunamayacak kadar büyük');
      const map = new Map();
      map.sizes = new Map();
      for (const e of data.tree) {
        if (e.type !== 'blob') continue;
        map.set(e.path, e.sha);
        if (e.size !== undefined) map.sizes.set(e.path, e.size);
      }
      cached = { sha, map };
      return copy(map);
    }

    async function blob(sha) {
      const { data } = await send('GET', `/git/blobs/${sha}`);
      return base64ToBytes(data.content);
    }

    /** Boş depoda ağaç ve commit oluşturulamaz; ilk commit dosya arayüzüyle atılır */
    async function init() {
      await send('PUT', `/contents/${full('README.md')}`, {
        message: 'ELECTRICX veri deposu',
        content: btoa('# ELECTRICX veri deposu\n\nBu depo ELECTRICX programi tarafindan yonetilir. Dosyalari elle degistirmeyin.\n')
      });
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
      if (canInline(entry.bytes)) return Object.assign(row, { content: new TextDecoder('utf-8', { ignoreBOM: true }).decode(entry.bytes) });
      if (entry.bytes.length) return Object.assign(row, { sha: await postBlob(entry.bytes) });
      if (!emptyBlob) emptyBlob = await postBlob(entry.bytes);
      return Object.assign(row, { sha: emptyBlob });
    }

    async function commit(head, entries, message) {
      const rows = [];
      for (const entry of entries) rows.push(await treeEntry(entry));
      const newTree = (await send('POST', '/git/trees', { base_tree: head.treeSha, tree: rows })).data;
      const created = (await send('POST', '/git/commits', { message, tree: newTree.sha, parents: [head.sha] })).data;
      const moved = await send('PATCH', `/git/refs/heads/${await ensureBranch()}`, { sha: created.sha, force: false }, [409, 422]);
      if (!moved.data) throw failure('Depo arada değişti', { conflict: true });
      return { sha: created.sha, treeSha: newTree.sha, at: Date.parse(created.committer.date) };
    }

    /** Anahtarın sahibi: çeviri geçmişinde kimin değiştirdiği böyle yazılır. Anlaşılamazsa null, hata sayılmaz. */
    async function whoami() {
      try {
        const res = await fetchFn(`${API}/user`, {
          method: 'GET',
          cache: 'no-store',
          headers: Object.assign({ Accept: 'application/vnd.github+json' }, token ? { Authorization: `Bearer ${token}` } : {})
        });
        if (!res.ok) return null;
        const data = await res.json();
        return { login: data.login || null, name: data.name || data.login || null };
      } catch {
        return null;
      }
    }

    return { id: `${owner}/${name}`, folder, saltOkunur, info, headSha, commitInfo, tree, blob, init, commit, canInline, whoami };
  }

  return { createRemote, veriAyari, ORTAK_ANAHTAR, VERI_DEPOSU };
});
