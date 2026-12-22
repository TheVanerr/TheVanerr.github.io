/* GitHub deposu: ortak veri deposunda (docx-veri) ELECTRICX yalnız kendi klasörünü (electricx/) okur ve yazar.
   Çalıştırma (apps/electricx): node --test test/ex-github.test.js */

const test = require('node:test');
const assert = require('node:assert/strict');

const ExDb = require('../ortak/ex-db.js');
const ExGitHub = require('../ortak/ex-github.js');
const { createFakeGitHub, blobSha } = require('../../../ortak-kod/depo/sahte-github.js');

const text = (s) => new TextEncoder().encode(s);
const str = (b) => new TextDecoder().decode(b);
const lazy = (path) => /^ES\//.test(path) || /^SEMA\/projeler\/.+\.pdf$/i.test(path);

/** Aynı sahte depoya bağlı bir cihaz; klasor verilirse ortak depodaki klasörü */
function device(hub, klasor, fetchFn) {
  return ExDb.createDb({
    local: ExDb.memoryLocal(),
    remote: ExGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: fetchFn || hub.fetchFn, klasor }),
    now: () => { hub.clock.now += 1000; return hub.clock.now; },
    flushMs: 3600000,
    lazy
  });
}

test('klasörsüz depo eskisi gibi: dosyalar ve README kökte', async () => {
  const hub = createFakeGitHub({ name: 'electricx-veri' });
  const a = device(hub);
  await a.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
  const s = await a.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.deepEqual([...hub.files().keys()].sort(), ['KUTU/projeler/makine1/proje.json', 'README.md']);
  assert.match(str(hub.files().get('README.md')), /ELECTRICX veri deposu/);
});

test('ortak depo (docx-veri): program yalnız kendi klasörünü okur ve yazar, öbür programların dosyaları korunur', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const baska = device(hub, 'bomx');
  await baska.write('BOM/sablonlar/1.json', text('{"ad":"1"}'));
  assert.equal((await baska.sync()).state, 'ok');

  const a = device(hub, 'electricx');
  const b = device(hub, 'electricx');
  assert.equal(ExGitHub.createRemote({ repo: hub.id, token: hub.token, klasor: 'electricx' }).folder, 'electricx');
  await a.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
  await a.write('SEMA/projeler/makine1/ornek-a.pdf', text('%PDF-ornek'));
  const s = await a.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.deepEqual([...hub.files().keys()].sort(), [
    'bomx/BOM/sablonlar/1.json', 'bomx/README.md', 'electricx/KUTU/projeler/makine1/proje.json', 'electricx/SEMA/projeler/makine1/ornek-a.pdf'
  ]);
  assert.deepEqual((await a.list()).map((r) => r.path).sort(), ['KUTU/projeler/makine1/proje.json', 'SEMA/projeler/makine1/ornek-a.pdf'], 'öbür programın dosyası buraya inmez');

  await b.sync();
  assert.equal(str((await b.read('KUTU/projeler/makine1/proje.json')).bytes), '{"seri":"1"}', 'yollar klasörsüz okunur');
  assert.equal(await b.read('BOM/sablonlar/1.json'), null);
  // İnmeyen dosyanın boyutu da klasörsüz yoldan bulunur, açılınca iner
  const pdf = await b.meta('SEMA/projeler/makine1/ornek-a.pdf');
  assert.equal(pdf.lazy, true);
  assert.equal(pdf.size, 10);
  assert.equal(str((await b.read('SEMA/projeler/makine1/ornek-a.pdf')).bytes), '%PDF-ornek');

  // Öbür program yazınca bu programın klasörü değişmez: dosya yeniden indirilmez, hiçbir şey silinmez
  await baska.write('BOM/sablonlar/1.json', text('{"ad":"2"}'));
  await baska.sync();
  const once = hub.stats.blobGets;
  const s2 = await b.sync();
  assert.equal(s2.state, 'ok', s2.error);
  assert.deepEqual(s2.changed, []);
  assert.equal(hub.stats.blobGets, once);

  // Silme de klasörün içinde kalır
  await b.remove('KUTU/projeler/makine1/proje.json');
  await b.remove('SEMA/projeler/makine1/ornek-a.pdf');
  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual([...hub.files().keys()].sort(), ['bomx/BOM/sablonlar/1.json', 'bomx/README.md']);
});

/* ─── Hız: az istek, dosyalar birlikte iner ─────────────── */

/** Depoya giden istekler sırayla: "GET /branches/main" gibi; kimlikler # olur */
function logged(hub) {
  const log = [];
  const fetchFn = (url, init) => {
    log.push(`${init.method} ${url.replace(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+/, '').replace(/[0-9a-f]{40}/g, '#')}`);
    return hub.fetchFn(url, init);
  };
  return { fetchFn, take: () => log.splice(0) };
}

const KLASOR_AGACI = 'GET /git/trees/#:electricx?recursive=1';

test('ortak depodan alma: dal başı değişince iki okuma (dal ve klasörün ağacı), değişmeyince tek okuma', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const a = device(hub, 'electricx');
  await a.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
  await a.write('ES/ornek-a.pdf', text('%PDF-ornek'));
  assert.equal((await a.sync()).state, 'ok');

  const { fetchFn, take } = logged(hub);
  const b = device(hub, 'electricx', fetchFn);
  // Yeni cihaz: depo bilgisi, ref ve commit ayrıca sorulmaz, klasör kökten aranmaz; ES/ inmez
  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual(take(), ['GET /branches/main', KLASOR_AGACI, 'GET /git/blobs/#', 'GET /git/blobs/#'], 'README ve proje');
  assert.equal((await b.meta('ES/ornek-a.pdf')).size, 10, 'boyut klasörün ağacından');

  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual(take(), ['GET /branches/main'], 'değişiklik yokken yalnız dal başı');

  await a.write('KUTU/projeler/makine2/proje.json', text('{"seri":"2"}'));
  await a.sync();
  assert.equal((await b.sync()).state, 'ok');
  assert.deepEqual(take(), ['GET /branches/main', KLASOR_AGACI, 'GET /git/blobs/#'], 'yalnız yeni dosya iner');
  assert.equal(str((await b.read('KUTU/projeler/makine2/proje.json')).bytes), '{"seri":"2"}');

  // Öbür program yazınca klasör aynı kalır: ağaç okunur, dosya inmez
  const baska = device(hub, 'bomx');
  await baska.write('BOM/sablonlar/1.json', text('{"ad":"1"}'));
  await baska.sync();
  const s = await b.sync();
  assert.deepEqual(s.changed, []);
  assert.deepEqual(take(), ['GET /branches/main', KLASOR_AGACI]);
});

test('boş depoda ilk kayıt eskisi gibi: README ve dosya klasöre gider; varsayılan dal main değilse o kullanılır', async () => {
  const cases = {
    main: ['GET /branches/main', 'GET ', 'PUT /contents/electricx/README.md',
      'GET /branches/main', KLASOR_AGACI, 'GET /git/blobs/#', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main'],
    ana: ['GET /branches/main', 'GET ', 'GET /branches/ana', 'PUT /contents/electricx/README.md',
      'GET /branches/ana', KLASOR_AGACI, 'GET /git/blobs/#', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/ana']
  };
  for (const [branch, expected] of Object.entries(cases)) {
    const hub = createFakeGitHub({ name: 'docx-veri', branch });
    const { fetchFn, take } = logged(hub);
    const a = device(hub, 'electricx', fetchFn);
    await a.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
    const s = await a.sync();
    assert.equal(s.state, 'ok', s.error);
    assert.deepEqual(take(), expected, branch);
    assert.deepEqual([...hub.files().keys()].sort(), ['electricx/KUTU/projeler/makine1/proje.json', 'electricx/README.md'], branch);
    assert.equal((await a.sync()).state, 'ok');
    assert.deepEqual(take(), [`GET /branches/${branch}`], branch);
    const b = device(hub, 'electricx');
    assert.equal((await b.sync()).state, 'ok');
    assert.equal(str((await b.read('KUTU/projeler/makine1/proje.json')).bytes), '{"seri":"1"}', branch);
  }
});

test('yeni cihazda ilk eşitleme dosyaları birlikte indirir, sonuç aynı; tembel dosyalar (ES/, SEMA/projeler/ PDF dosyaları) inmez', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const writer = device(hub, 'electricx');
  for (let i = 0; i < 30; i += 1) await writer.write(`KUTU/projeler/makine${i}/proje.json`, text(`{"seri":"${i}"}`));
  await writer.write('KUTU/projeler/makine0/pafta.html', new Uint8Array(200000).fill(7));
  const lazyFiles = { 'ES/ornek-a.pdf': text('%PDF-ornek-a'), 'SEMA/projeler/makine2/ornek-b.pdf': text('%PDF-ornek-b') };
  for (const [p, bytes] of Object.entries(lazyFiles)) await writer.write(p, bytes);
  await writer.sync();
  let active = 0;
  let peak = 0;
  const blobUrls = [];
  const slowFetch = async (url, init) => {
    const isBlob = url.includes('/git/blobs/');
    if (isBlob) {
      blobUrls.push(url);
      active += 1;
      peak = Math.max(peak, active);
    }
    await new Promise((r) => setTimeout(r, 5));
    try {
      return await hub.fetchFn(url, init);
    } finally {
      if (isBlob) active -= 1;
    }
  };
  const fresh = device(hub, 'electricx', slowFetch);
  assert.equal((await fresh.sync()).state, 'ok');
  assert.ok(peak > 1, `aynı anda en çok ${peak} dosya indi`);
  assert.equal(blobUrls.length, 32, 'README, 30 proje ve pafta, her biri bir kez');
  for (const [p, bytes] of Object.entries(lazyFiles)) {
    assert.ok(!blobUrls.some((u) => u.endsWith(blobSha(Buffer.from(bytes)))), `${p} kendiliğinden inmez`);
    assert.equal((await fresh.meta(p)).lazy, true, p);
  }
  const contents = async (db) => {
    const out = new Map();
    for (const r of await db.list()) out.set(r.path, Buffer.from((await db.read(r.path)).bytes).toString('base64'));
    return out;
  };
  // Okununca tembel dosyalar da iner; içerik yazan cihazdakiyle aynı
  assert.deepEqual(await contents(fresh), await contents(writer));
});

test('ön indirmede hata eşitlemeyi değiştirmez: bir kez gelmeyen dosya yeniden istenir, hep gelmezse hata eskisi gibi', async () => {
  const hub = createFakeGitHub();
  const writer = device(hub);
  for (let i = 0; i < 10; i += 1) await writer.write(`KUTU/projeler/makine${i}/proje.json`, text(`{"seri":"${i}"}`));
  await writer.sync();
  const down = { status: 502, json: { message: 'Bad gateway' }, headers: {} };
  let failures = 1;
  hub.hooks.fail = (method, p) => (p.startsWith('/git/blobs/') && failures-- > 0 ? down : null);
  const b = device(hub);
  const s = await b.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.equal((await b.list()).length, 11);

  hub.hooks.fail = (method, p) => (p.startsWith('/git/blobs/') ? down : null);
  const c = device(hub);
  const failed = await c.sync();
  assert.equal(failed.state, 'offline');
  assert.match(failed.error, /yanıt vermiyor/);
  hub.hooks.fail = null;
  assert.equal((await c.sync()).state, 'ok');
  assert.equal((await c.list()).length, 11);
});

test('gönderilirken silinen yeni dosya depodan da silinir, başka cihaz yazınca geri gelmez', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const a = device(hub, 'electricx');
  await a.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
  await a.sync();
  await a.write('KUTU/projeler/makine2/proje.json', text('{"seri":"2"}'));
  hub.hooks.beforeRefUpdate = async () => {
    hub.hooks.beforeRefUpdate = null;
    await a.remove('KUTU/projeler/makine2');
  };
  assert.equal((await a.sync()).pending, 1, 'silme sonraki turda gidecek');
  assert.equal(await a.read('KUTU/projeler/makine2/proje.json'), null);
  assert.equal((await a.sync()).pending, 0);
  assert.deepEqual([...hub.files().keys()].sort(), ['electricx/KUTU/projeler/makine1/proje.json', 'electricx/README.md']);
  const b = device(hub, 'electricx');
  await b.sync();
  await b.write('KUTU/projeler/makine3/proje.json', text('{"seri":"3"}'));
  await b.sync();
  await a.sync();
  assert.deepEqual((await a.list('KUTU/')).map((r) => r.path).sort(), ['KUTU/projeler/makine1/proje.json', 'KUTU/projeler/makine3/proje.json']);
});

test('önizleme (salt okunur): depodan alır, yerel değişikliği hiç göndermez, GET dışı istek atmaz', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const asil = device(hub, 'electricx');
  await asil.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
  assert.equal((await asil.sync()).state, 'ok');
  const once = new Map(hub.files());

  const yontemler = [];
  const izle = (url, init) => { yontemler.push((init && init.method) || 'GET'); return hub.fetchFn(url, init); };
  const remote = ExGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: izle, klasor: 'electricx', saltOkunur: true });
  assert.equal(remote.saltOkunur, true);
  const onizleme = ExDb.createDb({ local: ExDb.memoryLocal(), remote, now: () => { hub.clock.now += 1000; return hub.clock.now; }, flushMs: 3600000, lazy });

  const ilk = await onizleme.sync();
  assert.equal(ilk.state, 'ok', ilk.error);
  assert.equal(ilk.saltOkunur, true);
  assert.equal(str((await onizleme.read('KUTU/projeler/makine1/proje.json')).bytes), '{"seri":"1"}', 'depodaki veri okunur');

  // Önizlemede yazılan ve silinen bu cihazda kalır
  await onizleme.write('KUTU/projeler/makine1/proje.json', text('{"seri":"deneme"}'));
  await onizleme.write('KUTU/projeler/makine2/proje.json', text('{"seri":"2"}'));
  await onizleme.remove('KUTU/projeler/makine1');
  const s = await onizleme.sync();
  assert.equal(s.state, 'ok', s.error);
  assert.ok(s.pending > 0, 'değişiklikler bekler ama gönderilmez');
  assert.deepEqual(new Map(hub.files()), once, 'depo hiç değişmedi');
  assert.deepEqual([...new Set(yontemler)], ['GET'], 'yalnız okuma isteği');

  // Başka cihazın gönderdiği önizlemeye gelir
  await asil.write('KUTU/projeler/makine3/proje.json', text('{"seri":"3"}'));
  assert.equal((await asil.sync()).state, 'ok');
  await onizleme.sync();
  assert.equal(str((await onizleme.read('KUTU/projeler/makine3/proje.json')).bytes), '{"seri":"3"}');
  assert.deepEqual([...new Set(yontemler)], ['GET']);

  // Bağlantı katında da yazma reddedilir (eşitlemeyi atlayan bir çağrı olsa bile)
  await assert.rejects(() => remote.init(), /salt okunur/);
  await assert.rejects(() => remote.commit({ sha: 'x', treeSha: 'y' }, [], 'deneme'), /salt okunur/);
  assert.deepEqual([...new Set(yontemler)], ['GET']);
});

/* ─── Veri bağlantısı: yalnız DOCX'in ortak anahtarı ─────── */

/** localStorage yerine: getItem'ı olan basit depo */
function tarayici(kayitlar) {
  const m = new Map(Object.entries(kayitlar || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null) };
}
const SAHTE = 'sahte-ortak-anahtar';

test('ortak anahtar varsa eski ayar (yerel mod, kendi anahtarı, electricx-veri) yok sayılır: docx-veri/electricx, ortak anahtarla', () => {
  const eskiler = [
    { mode: 'yerel' },
    { mode: 'github', repo: 'TheVanerr/electricx-veri', token: 'eski-kendi-anahtari' },
    { mode: 'local' },
    {}
  ];
  for (const eski of eskiler) {
    const s = ExGitHub.veriAyari(tarayici({
      docx_github: JSON.stringify({ token: SAHTE, kullanici: 'ornek', bitis: 0, kayit: 0 }),
      electricx_ayarlar: JSON.stringify(eski),
      electricx_onizleme_ayarlar: JSON.stringify({ mode: 'github', repo: 'TheVanerr/electricx-veri', token: 'eski-onizleme-anahtari' })
    }));
    assert.deepEqual(s, { mode: 'github', repo: 'TheVanerr/docx-veri', klasor: 'electricx', token: SAHTE }, JSON.stringify(eski));
  }
  assert.equal(ExGitHub.ORTAK_ANAHTAR, 'docx_github');
  assert.deepEqual(ExGitHub.VERI_DEPOSU, { repo: 'TheVanerr/docx-veri', klasor: 'electricx' });
});

test('ortak anahtar yoksa yerel mod, hata atmaz; eski kendi anahtarı da kullanılmaz', () => {
  const durumlar = [
    tarayici(),
    tarayici({ electricx_ayarlar: JSON.stringify({ mode: 'github', repo: 'TheVanerr/docx-veri', klasor: 'electricx', token: 'eski-kendi-anahtari' }) }),
    tarayici({ docx_github: JSON.stringify({ token: '   ' }) }),
    tarayici({ docx_github: JSON.stringify({ kullanici: 'ornek' }) }),
    tarayici({ docx_github: 'null' }),
    tarayici({ docx_github: '{bozuk' }),
    null,
    { getItem: () => { throw new Error('depolama kapalı'); } }
  ];
  for (const [i, depo] of durumlar.entries()) assert.deepEqual(ExGitHub.veriAyari(depo), { mode: 'yerel' }, String(i));
});

test('anahtarsız yazılanlar bu tarayıcıda bekler, ortak anahtar gelince depoya gider', async () => {
  const hub = createFakeGitHub({ name: 'docx-veri' });
  const local = ExDb.memoryLocal();
  const yerel = ExDb.createDb({ local, now: () => { hub.clock.now += 1000; return hub.clock.now; }, flushMs: 3600000, lazy });
  assert.equal(yerel.status().mode, 'local');
  await yerel.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
  assert.equal((await yerel.sync()).mode, 'local', 'depo yokken eşitleme bir şey yapmaz, hata da vermez');
  assert.ok((await local.all()).every((r) => r.dirty), 'kayıt gönderilmek üzere işaretli');
  assert.equal(hub.files().size, 0);

  // Aynı veritabanı, bu kez ortak anahtarla
  const s = ExGitHub.veriAyari(tarayici({ docx_github: JSON.stringify({ token: hub.token }) }));
  const remote = ExGitHub.createRemote({ repo: hub.id, token: s.token, klasor: s.klasor, fetchFn: hub.fetchFn });
  const bagli = ExDb.createDb({ local, remote, now: () => { hub.clock.now += 1000; return hub.clock.now; }, flushMs: 3600000, lazy });
  await bagli.refreshPending();
  assert.equal(bagli.status().pending, 1);
  const sonuc = await bagli.sync();
  assert.equal(sonuc.state, 'ok', sonuc.error);
  assert.equal(sonuc.pending, 0);
  assert.equal(str(hub.files().get('electricx/KUTU/projeler/makine1/proje.json')), '{"seri":"1"}');
});

test('depo ortak anahtarı reddederse (401/403/404) durum auth taşır, yazı DOCX Veri bağlantısını gösterir', async () => {
  for (const status of [401, 403, 404]) {
    const hub = createFakeGitHub({ name: 'docx-veri' });
    hub.hooks.fail = () => ({ status, json: { message: 'Bad credentials' }, headers: {} });
    const a = device(hub, 'electricx');
    await a.write('KUTU/projeler/makine1/proje.json', text('{"seri":"1"}'));
    const s = await a.sync();
    assert.equal(s.state, 'error', String(status));
    assert.equal(s.auth, true, String(status));
    assert.match(s.error, /DOCX'teki ortak anahtar.*DOCX ana ekranı → Veri bağlantısı/, String(status));
    assert.equal(s.pending, 1, 'kayıt bu cihazda bekler');
    hub.hooks.fail = null;
    const tekrar = await a.sync();
    assert.equal(tekrar.state, 'ok', tekrar.error);
    assert.equal(tekrar.auth, false);
  }
});
