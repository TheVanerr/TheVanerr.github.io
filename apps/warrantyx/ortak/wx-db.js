/* ÜRETİLİR, elle değiştirmeyin: kaynak ortak-kod/depo/db.js, yazmak için node araclar/ortak-yaz.mjs */
/* Uygulamanın veritabanı: önce bu cihaza yazar, sonra Git deposuna gönderir.
   Her kayıt anında tarayıcı veritabanına (IndexedDB) girer, internet kesilse de çalışma kaybolmaz.
   Depo tarafı yalnız commit bilir: değişen dosyalar toplanır, tek commit olarak gönderilir.
   Eşitleme üç yönlü karşılaştırmadır: bu cihazdaki hâl, depodaki hâl, ikisinin son ortak hâli (base). İki taraf da
   değiştirmişse options.merge içeriği birleştirir; birleştiremezse yeni olan asıl dosya olur, eskisi yanında
   .catisma-<tarih> adıyla saklanır.
   Bu dosya tarayıcıya bağlı değildir; Node testleri aynı kodu çalıştırır. */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.WxDb = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Uygulamaya özgü değerler (tablo: ortak-kod/depo/uretim.mjs)
       ad     uygulamanın adı (hata metni)
       yedek  yedek dosyasının biçim adları: ilki yazılır, hepsi okunur */
  /* AYAR ▼ */
  const AYAR = { ad: 'WarrantyX', yedek: ['warrantyx-yedek', 'ppx-yedek'] };
  /* AYAR ▲ */

  const DEFAULT_FLUSH_MS = 60000;
  const RETRY_MS = 60000;
  const SYNC_ATTEMPTS = 4;
  // GitHub saatte en çok 500 içerik isteği kabul eder; büyük aktarmalar birkaç tura bölünür
  const MAX_BLOBS_PER_PUSH = 50;
  // Depodan alırken aynı anda indirilen dosya sayısı
  const PARALLEL_BLOBS = 8;

  /** Git'in dosya kimliği: aynı içerik her yerde aynı değeri verir, değişen dosya böyle anlaşılır */
  async function gitBlobSha(bytes) {
    const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
    const all = new Uint8Array(header.length + bytes.length);
    all.set(header);
    all.set(bytes, header.length);
    const digest = await crypto.subtle.digest('SHA-1', all);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function stamp(ms) {
    return new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }

  function base64ToBytes(text) {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }

  /* ─── Yerel depo: testler için bellekte, tarayıcıda IndexedDB ──
     swap(yol, bakılan kayıt, yeni kayıt | null): kayıt hâlâ bakılan hâlindeyse değiştirir (null: siler) ve true döner;
     arada başka yazma olduysa dokunmaz, false döner. Karşılaştırma ve yazma tek işlemdir, başka sekme de araya giremez. */

  /** Aynı kaydın aynı hâli mi (ikisi de yoksa evet) */
  function sameRecord(a, b) {
    if (!a || !b) return !a && !b;
    return ['kind', 'hash', 'at', 'dirty', 'base'].every((k) => Object.is(a[k], b[k]));
  }

  function memoryLocal() {
    const files = new Map();
    const meta = new Map();
    return {
      get: async (path) => files.get(path) || null,
      put: async (record) => { files.set(record.path, record); },
      swap: async (path, seen, next) => {
        if (!sameRecord(files.get(path), seen)) return false;
        if (next) files.set(path, next);
        else files.delete(path);
        return true;
      },
      all: async () => [...files.values()],
      getMeta: async (key) => (meta.has(key) ? meta.get(key) : null),
      setMeta: async (key, value) => { meta.set(key, value); }
    };
  }

  function indexedDbLocal(name) {
    let opening = null;
    const open = () => {
      if (!opening) {
        opening = new Promise((resolve, reject) => {
          const req = indexedDB.open(name, 1);
          req.onupgradeneeded = () => {
            req.result.createObjectStore('files', { keyPath: 'path' });
            req.result.createObjectStore('meta');
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }
      return opening;
    };
    /** action: işlemin içinde çalışır; dönen istek ya da işlev sonucu verir */
    const run = async (store, mode, action) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = action(tx.objectStore(store));
        tx.oncomplete = () => resolve(typeof req === 'function' ? req() : req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    };
    return {
      get: async (path) => (await run('files', 'readonly', (s) => s.get(path))) || null,
      put: (record) => run('files', 'readwrite', (s) => s.put(record)),
      swap: (path, seen, next) => run('files', 'readwrite', (s) => {
        let written = false;
        const req = s.get(path);
        req.onsuccess = () => {
          if (!sameRecord(req.result, seen)) return;
          if (next) s.put(next);
          else s.delete(path);
          written = true;
        };
        return () => written;
      }),
      all: () => run('files', 'readonly', (s) => s.getAll()),
      getMeta: async (key) => {
        const value = await run('meta', 'readonly', (s) => s.get(key));
        return value === undefined ? null : value;
      },
      setMeta: (key, value) => run('meta', 'readwrite', (s) => s.put(value, key))
    };
  }

  /* ─── Veritabanı ─────────────────────────────────────────── */

  /** Kayıt alanları: dirty = depoya gönderilecek, base = depoda bilinen son hâl (yoksa null).
      remote yoksa yerel modda çalışır; kayıtlar sonradan depoya bağlanınca gönderilmek üzere bekler.
      options: local, remote, now, lock (sekmeler arası eşitleme kilidi), flushMs,
        merge(yol, buradaki, depodaki) → birleşik baytlar ya da null (birleştirilemez),
        channel: yol listesi bellekte tutulur, başka sekmenin yazması bu adlı kanaldan duyulur (bkz. paths) */
  function createDb(options) {
    const { remote = null } = options;
    const now = options.now || Date.now;
    const lock = options.lock || ((fn) => fn());
    const flushMs = options.flushMs === undefined ? DEFAULT_FLUSH_MS : options.flushMs;
    const merge = options.merge || (() => null);
    const backupFormats = options.backupFormat ? [options.backupFormat] : AYAR.yedek;

    /* Klasör görünümü (P&PX) her soruda bütün kayıtları okursa yazı tipleriyle birlikte megabaytlar yüzlerce kez okunur.
       Kanal verilirse yollar bellekte tutulur: bu sekmede her yazmada, başka sekme yazınca (BroadcastChannel) yeniden okunur.
       Eşitleme ve içerik okuma her zaman tarayıcı veritabanının kendisinden yapılır. */
    let index = null;
    let version = 0;
    let announce = null;
    const channel = options.channel && typeof BroadcastChannel === 'function' ? new BroadcastChannel(options.channel) : null;
    if (channel) {
      channel.onmessage = () => {
        version += 1;
        index = null;
      };
      // Node testlerinde kanal süreci açık tutmasın
      if (channel.unref) channel.unref();
    }
    function touched() {
      version += 1;
      index = null;
      if (channel && !announce) {
        announce = setTimeout(() => {
          announce = null;
          channel.postMessage('degisti');
        }, 50);
      }
    }
    const local = Object.assign({}, options.local, {
      put: async (record) => {
        await options.local.put(record);
        touched();
      },
      swap: async (path, seen, next) => {
        const written = await options.local.swap(path, seen, next);
        if (written) touched();
        return written;
      }
    });

    const listeners = new Set();
    const status = {
      mode: remote ? 'cloud' : 'local',
      state: remote ? 'idle' : 'ok',
      pending: 0,
      lastSync: null,
      error: '',
      // Son eşitlemede anahtar reddedildi (geçersiz, süresi dolmuş ya da erişimsiz); code: HTTP durum kodu, yoksa 0
      auth: false,
      code: 0,
      changed: []
    };
    let timer = null;

    function emit(patch) {
      Object.assign(status, patch);
      for (const fn of listeners) fn(Object.assign({}, status));
    }

    /** Kayıtların yolu, türü ve gönderilecek mi bilgisi; içerik yok. Arada yazma olursa saklanmaz. */
    async function paths() {
      if (index) return index;
      const at = version;
      const rows = (await local.all()).map((r) => ({ path: r.path, kind: r.kind, dirty: !!r.dirty }));
      if (options.channel && at === version) index = rows;
      return rows;
    }

    /** changed yalnız onu getiren eşitlemenin son bildiriminde dolu olur; sonraki bildirimler aynı listeyi yinelemez */
    async function refreshPending() {
      if (!remote) return;
      emit({ pending: (await paths()).filter((r) => r.dirty).length, changed: [] });
    }

    /** Sürekli çalışırken de gönderim gecikmesin: bekleyen zamanlayıcı yeni yazmayla ertelenmez */
    function schedule(delay) {
      if (!remote) return;
      if (timer) {
        if (delay === undefined) return;
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        sync().catch(() => {});
      }, delay === undefined ? flushMs : delay);
      if (timer && timer.unref) timer.unref();
    }

    /** Kaydın "oku, karar ver, yaz" adımı. decide(kayıt) → yeni kayıt, null (sil) ya da undefined (dokunma).
        Kayıt arada değiştiyse karar yeni hâline göre yeniden verilir: eşitleme sürerken yapılan kayıt ezilmez,
        kayıt yapılırken biten eşitlemenin sonucu (base) da unutulmaz. */
    async function update(path, decide) {
      for (let i = 0; i < 20; i += 1) {
        const seen = await local.get(path);
        const next = await decide(seen);
        if (next === undefined || (await local.swap(path, seen, next))) return;
      }
      throw new Error(`${path} sürekli değişiyor, yeniden denenecek`);
    }

    async function write(path, bytes) {
      const hash = await gitBlobSha(bytes);
      let before = null;
      let written = false;
      await update(path, (current) => {
        before = current;
        // Aynı içerik yeniden yazılmaz: commit yalnız gerçek değişiklikten oluşur
        written = !(current && current.kind === 'file' && current.hash === hash);
        return written ? { path, kind: 'file', bytes, hash, at: now(), dirty: true, base: current ? current.base : null } : undefined;
      });
      if (!written) return false;
      if (!before || !before.dirty) await refreshPending();
      schedule();
      return true;
    }

    async function mkdir(path) {
      let made = false;
      await update(path, (current) => {
        made = !current || current.kind === 'deleted';
        return made ? { path, kind: 'dir', bytes: null, hash: 'dir', at: now(), dirty: true, base: current ? current.base : null } : undefined;
      });
      if (!made) return;
      await refreshPending();
      schedule();
    }

    /** Silindi işareti: base depodaki hâl, sonraki gönderimde depodan da silinir */
    const deleted = (record, base) => ({ path: record.path, kind: 'deleted', was: record.kind, bytes: null, hash: 'deleted', at: now(), dirty: true, base });

    /** Depoda olan kayıt silindi diye işaretlenir ki commit'e girsin; hiç gönderilmemişse doğrudan silinir */
    async function remove(path) {
      const prefix = `${path}/`;
      const targets = (await local.all()).filter((r) => (r.path === path || r.path.startsWith(prefix)) && r.kind !== 'deleted');
      for (const target of targets) {
        await update(target.path, (record) => {
          if (!record || record.kind === 'deleted') return undefined;
          return record.base === null ? null : deleted(record, record.base);
        });
      }
      await refreshPending();
      schedule();
      return targets.length;
    }

    async function read(path) {
      const record = await local.get(path);
      return record && record.kind !== 'deleted' ? record : null;
    }

    async function list() {
      return (await local.all()).filter((r) => r.kind !== 'deleted');
    }

    /** list() gibi, ama içeriksiz (kanal verildiyse bellekten): klasör görünümü ve sayımlar için */
    async function listPaths() {
      return (await paths()).filter((r) => r.kind !== 'deleted');
    }

    /* ── Depodan alma ── */

    /** Başka depoya bağlanılınca buradaki her şey o depoya gönderilmek üzere işaretlenir */
    async function adopt() {
      if ((await local.getMeta('repo')) === remote.id) return;
      for (const { path } of await local.all()) {
        await update(path, (record) => {
          if (!record) return undefined;
          return record.kind === 'deleted' ? null : Object.assign({}, record, { dirty: true, base: null });
        });
      }
      await local.setMeta('head', null);
      await local.setMeta('repo', remote.id);
    }

    /** Depo ağacı: boş klasörü tutan .gitkeep dosyası klasör kaydına çevrilir */
    function normalizeTree(tree) {
      const out = new Map();
      for (const [path, sha] of tree) {
        if (path === '.gitkeep') continue;
        if (path.endsWith('/.gitkeep')) out.set(path.slice(0, -'/.gitkeep'.length), 'dir');
        else out.set(path, sha);
      }
      return out;
    }

    // İnen dosyalar eşitleme bitene dek bellekte durur: yarıda kalırsa sonraki deneme kaldığı yerden sürer
    const downloaded = new Map();
    async function content(id) {
      if (!downloaded.has(id)) {
        const bytes = await remote.blob(id);
        if ((await gitBlobSha(bytes)) !== id) throw new Error('Depodan gelen dosya bozuk, yeniden denenecek');
        downloaded.set(id, bytes);
      }
      return downloaded.get(id);
    }

    /** Gelecek dosyalar önce birlikte indirilir: yeni cihazda ilk eşitleme dosya sayısı kadar sıralı istek beklemez.
        İnmeyen dosya bir kez daha istenir; yine inmezse hata buradan çıkar ve hiçbiri uygulanmaz: cihazda yarım veri
        kalmaz, belge eksik veriyle üretilmez. */
    async function download(ids) {
      const needed = [...new Set(ids)];
      const queue = needed.slice();
      let failures = 0;
      const next = async () => {
        while (queue.length) {
          try {
            await content(queue.shift());
          } catch {
            failures += 1;
            if (failures > 2) queue.length = 0;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL_BLOBS, queue.length) }, next));
      for (const id of needed) await content(id);
    }

    /** Kaydın depodaki kimlikle karşılaştırılan değeri: yoksa ya da silinmişse null */
    const valueOf = (record) => (!record || record.kind === 'deleted' ? null : record.hash);

    /** Depodaki hâl (id: dosya kimliği, 'dir', yoksa null) ile buradaki kayıt karşılaşınca ne olacağı.
        @returns undefined: kayıt olduğu gibi kalır; yoksa { next: yeni kayıt ya da null (silinir),
          told: açık ekrana bildirilir, copy: yanına saklanacak öbür sürüm } */
    async function settle(path, record, id, head) {
      const take = async () => (id === 'dir'
        ? { path, kind: 'dir', bytes: null, hash: id, at: head.at, dirty: false, base: id }
        : { path, kind: 'file', bytes: await content(id), hash: id, at: head.at, dirty: false, base: id });
      if (!record) return id === null ? undefined : { next: await take(), told: true };
      const value = valueOf(record);
      if (value === id) {
        if (id === null) return { next: null };
        return record.dirty || record.base !== id ? { next: Object.assign({}, record, { dirty: false, base: id }) } : undefined;
      }
      if (!record.dirty) return { next: id === null ? null : await take(), told: true };
      if (record.base === id) return undefined; // Yalnız burada değişmiş, gönderilecek

      // İki taraf da değiştirmiş. Silme ile düzenleme karşılaşırsa düzenleme kazanır, içerik kaybolmaz.
      if (id === null) return { next: Object.assign({}, record, { base: null }) };
      if (record.kind !== 'file' || id === 'dir') return { next: await take(), told: true };
      // Program dosyanın içeriğini biliyorsa iki sürüm kayıt kayıt birleşir, kopya oluşmaz
      const theirs = await content(id);
      let merged = null;
      try {
        merged = merge(path, record.bytes, theirs);
      } catch {
        merged = null;
      }
      if (merged) {
        const hash = await gitBlobSha(merged);
        return { next: Object.assign({}, record, { bytes: merged, hash, at: now(), dirty: hash !== id, base: id }), told: true };
      }
      // İki sürüm: yenisi asıl dosya olur, eskisi silinmeden yanına kopyalanır
      const theirsIsNewer = head.at > record.at;
      const loser = theirsIsNewer ? { bytes: record.bytes, hash: record.hash, at: record.at } : { bytes: theirs, hash: id, at: head.at };
      return {
        copy: Object.assign({ path: `${path}.catisma-${stamp(loser.at)}`, kind: 'file', dirty: true, base: null }, loser),
        next: theirsIsNewer ? await take() : Object.assign({}, record, { base: id }),
        told: theirsIsNewer
      };
    }

    /** @returns güncel commit; depo boşsa null */
    async function pull(changed) {
      const sha = await remote.headSha();
      if (!sha) return null;
      const known = await local.getMeta('head');
      if (known && known.sha === sha) return known;
      const head = await remote.commitInfo(sha);
      // Sunucu kısa süreliğine eski commit'i döndürebilir; eski hâl yeni çalışmanın üstüne yazılmaz
      if (known && head.at < known.at) return known;

      const theirs = normalizeTree(await remote.tree(head.treeSha));
      const mine = new Map((await local.all()).map((r) => [r.path, r]));
      // Depodakiyle aynı duran ya da yalnız burada değişmiş dosyada yapılacak iş yok; kalanlar tek tek karara bağlanır
      const same = (r, id) => !!r && r.base === id && (r.dirty ? r.hash !== id : r.hash === id);
      const open = [...new Set([...theirs.keys(), ...mine.keys()])]
        .map((path) => [path, theirs.has(path) ? theirs.get(path) : null])
        .filter(([path, id]) => !same(mine.get(path), id));
      await download(open.filter(([path, id]) => id !== null && id !== 'dir' && valueOf(mine.get(path)) !== id).map(([, id]) => id));

      for (const [path, id] of open) {
        let plan;
        await update(path, async (record) => {
          plan = await settle(path, record, id, head);
          // Önce öbür sürüm saklanır, asıl dosya sonra değişir
          if (plan && plan.copy) await local.put(plan.copy);
          return plan && plan.next;
        });
        if (plan && plan.copy) changed.push(plan.copy.path);
        if (plan && plan.told) changed.push(path);
      }
      downloaded.clear();
      await local.setMeta('head', head);
      return head;
    }

    /* ── Depoya gönderme ── */

    function toEntry(record) {
      if (record.kind === 'dir') return { path: `${record.path}/.gitkeep`, bytes: new Uint8Array(0) };
      if (record.kind === 'deleted') return { path: record.was === 'dir' ? `${record.path}/.gitkeep` : record.path, remove: true };
      return { path: record.path, bytes: record.bytes };
    }

    /** Değişenler tek commit olur; o sırada başka cihaz göndermişse depo reddeder (conflict), yeniden alınır */
    async function push(head) {
      const batch = [];
      let blobs = 0;
      const all = await local.all();
      const live = all.filter((r) => r.kind !== 'deleted').map((r) => r.path);
      for (const record of all.filter((r) => r.dirty)) {
        if (record.kind === 'deleted' && record.base === null) {
          await local.swap(record.path, record, null);
          continue;
        }
        // İçinde dosya olan klasör zaten depoda görünür; yalnız gerçekten boş klasör .gitkeep ister
        if (record.kind === 'dir' && record.base === null && live.some((p) => p.startsWith(`${record.path}/`))) {
          await local.swap(record.path, record, null);
          continue;
        }
        const needsBlob = record.kind === 'file' && !remote.canInline(record.bytes);
        if (needsBlob && blobs >= MAX_BLOBS_PER_PUSH) continue;
        if (needsBlob) blobs += 1;
        batch.push(record);
      }
      if (!batch.length) return;
      const first = batch[0].path.split('/').pop();
      const message = batch.length === 1 ? `Kayıt: ${first}` : `Kayıt: ${first} ve ${batch.length - 1} dosya`;
      const next = await remote.commit(head, batch.map(toEntry), message);
      await local.setMeta('head', next);
      for (const sent of batch) {
        const gone = sent.kind === 'deleted';
        await update(sent.path, (latest) => {
          // Yeni dosya gönderilirken silindi: depoya gitmiş olan sonraki turda oradan da silinir, geri gelmez
          if (!latest) return gone ? undefined : deleted(sent, sent.hash);
          // Gönderim sürerken yeniden değişti: yeni hâl sonraki turda gider
          if (latest.hash !== sent.hash) return Object.assign({}, latest, { base: gone ? null : sent.hash });
          return gone ? null : Object.assign({}, latest, { dirty: false, base: sent.hash });
        });
      }
    }

    async function exchange(changed) {
      await adopt();
      for (let attempt = 0; attempt < SYNC_ATTEMPTS; attempt += 1) {
        const head = await pull(changed);
        if (!head) {
          await remote.init();
          continue;
        }
        try {
          await push(head);
          return;
        } catch (e) {
          if (!e || !e.conflict) throw e;
        }
      }
      throw new Error('Depo o sırada değişiyordu, yeniden denenecek');
    }

    let syncing = null;
    function sync() {
      if (!remote) return Promise.resolve(Object.assign({}, status));
      if (syncing) return syncing;
      clearTimeout(timer);
      timer = null;
      syncing = (async () => {
        emit({ state: 'syncing', error: '', changed: [] });
        const changed = [];
        const count = async () => (await local.all()).filter((r) => r.dirty).length;
        try {
          await lock(() => exchange(changed));
          const pending = await count();
          emit({ state: 'ok', pending, lastSync: now(), error: '', auth: false, code: 0, changed });
          if (pending) schedule();
        } catch (e) {
          const err = e || {};
          // Gönderim başarısız olsa da önce çekilen değişiklikler bildirilir: açık ekran eski kalmasın
          emit({
            state: err.offline ? 'offline' : 'error',
            error: err.message || 'Eşitleme hatası',
            pending: await count(),
            auth: !!err.auth,
            code: err.status || 0,
            changed
          });
          schedule(Math.max(RETRY_MS, err.retryAfterMs || 0));
        }
        return Object.assign({}, status);
      })().finally(() => { syncing = null; });
      return syncing;
    }

    /* ── Yedek ── */

    async function exportBackup() {
      const files = (await list()).map((r) => ({
        path: r.path,
        kind: r.kind,
        at: r.at,
        b64: r.bytes ? bytesToBase64(r.bytes) : null
      }));
      return { format: backupFormats[0], version: 1, createdAt: new Date(now()).toISOString(), files };
    }

    /** Var olan dosyalar overwrite istenmedikçe korunur */
    async function importBackup(backup, opts) {
      if (!backup || !backupFormats.includes(backup.format) || !Array.isArray(backup.files)) throw new Error(`Bu dosya ${AYAR.ad} yedeği değil`);
      let written = 0;
      let kept = 0;
      for (const file of backup.files) {
        if (file.kind === 'dir') {
          await mkdir(file.path);
          continue;
        }
        if (!(opts && opts.overwrite) && (await read(file.path))) {
          kept += 1;
          continue;
        }
        if (await write(file.path, base64ToBytes(file.b64 || ''))) written += 1;
      }
      return { written, kept };
    }

    return {
      read,
      write,
      mkdir,
      remove,
      list,
      listPaths,
      sync,
      exportBackup,
      importBackup,
      flush: () => (remote ? sync() : Promise.resolve(Object.assign({}, status))),
      status: () => Object.assign({}, status),
      onStatus: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      refreshPending
    };
  }

  return { createDb, memoryLocal, indexedDbLocal, gitBlobSha, bytesToBase64, base64ToBytes };
});
