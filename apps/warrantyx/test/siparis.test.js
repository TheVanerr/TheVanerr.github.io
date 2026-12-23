/* Sipariş kaydı kapısı: yetki, yalnız ekleme, dosya biçimlerinin uygulamalarla aynı kalması. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../codes/kayit.js');
const M = require('../../../kabuk/makine-cekirdek.js');

const modul = import('../siparis/sunucu/siparis-kayit.mjs');
const AN = '2026-01-02T03:04:05.000Z';
const ORTAM = { SUPABASE_URL: 'https://sb', SIPARIS_GITHUB: 'gizli-anahtar', SIPARIS_EPOSTALAR: 'Bir@ornek.com, iki@ornek.com' };
const SIPARIS = { seri: '1234567', musteri: 'Örnekçi A.Ş.', model: 'MAKINE 1', teslim: '2027-03-04', garanti: '2yil' };
const google = (email, ek) => ({ identities: [{ provider: 'google', identity_data: Object.assign({ email, email_verified: true }, ek) }] });

function dunya({ kullanici = google('bir@ornek.com'), depo = {}, cakisma = 0 } = {}) {
  const yazilan = [];
  const sorgular = [];
  const yanit = (d, status = 200) => new Response(typeof d === 'string' ? d : JSON.stringify(d), { status });
  const getir = async (url, s = {}) => {
    if (url.startsWith('https://sb/')) return kullanici ? yanit(kullanici) : yanit({}, 401);
    if (url.endsWith('/graphql')) {
      const q = JSON.parse(s.body).query;
      sorgular.push(q);
      const blob = (y) => (depo[y] ? { text: JSON.stringify(depo[y]) } : null);
      const r = {};
      for (const [, ad, y] of q.matchAll(/(\w+):object\(expression:"main:([^"]+)"\)/g)) r[ad] = blob(y);
      if ('kayitlar' in r) r.kayitlar = { entries: Object.keys(depo).filter((y) => y.startsWith('docx/makineler/')).map((y) => ({ name: y.split('/').pop(), object: blob(y) })) };
      return yanit({ data: { repository: r } });
    }
    const yol = url.replace('https://api.github.com/repos/TheVanerr/docx-veri', '');
    if ((s.method || 'GET') !== 'GET') yazilan.push({ yol, govde: JSON.parse(s.body), method: s.method });
    if (yol.startsWith('/contents/')) {
      const d = depo[yol.slice(10).split('?')[0]];
      return d ? yanit(d) : yanit({}, 404);
    }
    if (yol.startsWith('/git/ref/')) return yanit({ object: { sha: 'bas' } });
    if (yol === '/git/commits/bas') return yanit({ tree: { sha: 'agac' } });
    if (s.method === 'PATCH' && cakisma > 0) { cakisma -= 1; return yanit({}, 422); }
    return yanit({ sha: 'yeni' });
  };
  return { yazilan, sorgular, getir };
}
async function gonder(d, govde = SIPARIS, baslik = { authorization: 'Bearer x' }) {
  const { karsila } = await modul;
  const r = await karsila(new Request('https://f/', { method: 'POST', headers: baslik, body: JSON.stringify(govde) }), ORTAM, d.getir, AN);
  return { kod: r.status, ...(await r.json()) };
}
const agacYollari = (d) => d.yazilan.filter((y) => y.yol === '/git/trees').at(-1).govde.tree.map((t) => t.path);

test('dosyalar WarrantyX ve makine kaydı biçimiyle aynı, CE imzasız', async () => {
  const { dosyalar } = await modul;
  const [kayit, garanti, ce] = dosyalar(SIPARIS, AN, 'bir@ornek.com');
  assert.equal(`${JSON.stringify(kayit.veri, null, 2)}\n`, M.kayitMetni(kayit.veri));
  assert.equal(JSON.stringify(garanti.veri), JSON.stringify(W.belgeNormalize(garanti.veri)));
  assert.equal(JSON.stringify(ce.veri), JSON.stringify(W.ceNormalize(ce.veri)));
  assert.equal(kayit.yol, 'docx/makineler/1234567.json');
  assert.equal(garanti.yol, `warrantyx/${W.belgeYolu('1234567')}`);
  assert.equal(ce.yol, `warrantyx/${W.ceYolu('1234567')}`);
  assert.equal(ce.veri.imza, '');
});

test('yetkisiz hesap hiçbir şey yazamaz', async () => {
  const durumlar = [
    [google('baska@ornek.com'), 403], [null, 401],
    [google('bir@ornek.com', { email_verified: false }), 403],
    [{ email: 'bir@ornek.com', identities: [{ provider: 'email', identity_data: { email: 'bir@ornek.com', email_verified: true } }] }, 403]
  ];
  for (const [kullanici, kod] of durumlar) {
    const d = dunya({ kullanici });
    assert.equal((await gonder(d)).kod, kod);
    assert.equal((await gonder(d, { islem: 'liste' })).kod, kod);
    assert.equal(d.yazilan.length + d.sorgular.length, 0);
  }
  const d = dunya();
  assert.equal((await gonder(d, SIPARIS, {})).kod, 401);
  assert.equal(d.yazilan.length, 0);
});

test('üç dosya tek commitle eklenir; anahtar ve distribütörler yanıta girmez', async () => {
  const d = dunya({ depo: { 'warrantyx/ayarlar.json': { marka: 'X', distributorler: [{ kod: 'gizli-dist' }] } }, cakisma: 1 });
  const r = await gonder(d);
  assert.equal(r.kod, 200);
  assert.deepEqual(r.eklenen, ['kayit', 'garanti', 'ce']);
  assert.deepEqual(agacYollari(d), ['docx/makineler/1234567.json', 'warrantyx/belgeler/1234567.json', 'warrantyx/ce/1234567.json']);
  assert.ok(!/gizli/.test(JSON.stringify(r)));
  assert.ok(d.yazilan.filter((y) => y.method === 'PATCH').every((y) => y.govde.force === false));
});

test('var olanın üstüne yazılmaz, yalnız eksik eklenir; başka makinenin serisi reddedilir', async () => {
  const kayit = { 'docx/makineler/1234567.json': { model: 'makine 1', musteri: 'ÖRNEKÇİ' } };
  let d = dunya({ depo: kayit });
  assert.deepEqual((await gonder(d)).eklenen, ['garanti', 'ce']);
  assert.equal(agacYollari(d).length, 3);
  const isaretli = JSON.parse(d.yazilan.find((y) => y.yol === '/git/trees').govde.tree[0].content);
  assert.deepEqual(isaretli, { model: 'makine 1', musteri: 'ÖRNEKÇİ', siparis: 'bekliyor', siparisAcan: 'bir@ornek.com', siparisBelge: 'garanti ce', guncelleme: AN });
  for (const depo of [
    { 'warrantyx/ce/1234567.json': { model: 'BAŞKA', musteri: 'Örnekçi' } },
    { ...kayit, 'warrantyx/ce/1234567.json': { model: 'MAKINE 1' }, 'warrantyx/belgeler/1234567.json': { model: 'MAKINE 1' } }
  ]) {
    d = dunya({ depo });
    assert.equal((await gonder(d)).kod, 409);
    assert.equal(d.yazilan.length, 0);
  }
});

test('liste: yalnız hesabın kendi siparişleri ve kendi oluşturduğu belgeler; imza ve distribütör gönderilmez', async () => {
  const kayit = (ek) => ({ musteri: 'M', model: 'X', teslim: '2027-01-01', guncelleme: AN, siparis: 'bekliyor', siparisAcan: 'bir@ornek.com', siparisBelge: 'garanti ce', ...ek });
  const depo = {
    'warrantyx/ayarlar.json': { marka: 'X', distributorler: [{ kod: 'gizli-dist' }] },
    'docx/makineler/1234567.json': kayit(),
    'docx/makineler/2234567.json': kayit({ siparis: 'dogrulandi', guncelleme: '2026-02-01' }),
    'docx/makineler/3234567.json': kayit({ siparisBelge: 'ce', guncelleme: '2025-01-01' }),
    'docx/makineler/4234567.json': kayit({ siparisAcan: 'iki@ornek.com', musteri: 'gizli-baskasi' }),
    'docx/makineler/5234567.json': { musteri: 'gizli-eski', model: 'X' }
  };
  for (const s of ['1234567', '2234567', '3234567', '4234567', '5234567']) {
    depo[`warrantyx/belgeler/${s}.json`] = { seriNo: s, garantiSuresi: '2yil', kapak: s === '3234567' ? 'gizli-garanti' : '' };
    depo[`warrantyx/ce/${s}.json`] = { seriNo: s, imza: s === '2234567' ? 'gizli-imza' : '' };
  }
  const d = dunya({ depo });
  const r = await gonder(d, { islem: 'liste' });
  assert.equal(r.kod, 200);
  assert.deepEqual(r.siparisler.map((s) => [s.seri, s.durum, s.garanti, s.ceImzali, Object.keys(s.belgeler)]), [
    ['2234567', 'dogrulandi', '2yil', true, ['garanti']],
    ['1234567', 'bekliyor', '2yil', false, ['garanti', 'ce']],
    ['3234567', 'bekliyor', '', false, ['ce']]
  ]);
  assert.ok(!/gizli/.test(JSON.stringify(r)));
  assert.ok(!/4234567|5234567/.test(d.sorgular[1]), 'başkasının belgesi okunmaz bile');
  assert.equal(d.yazilan.length, 0);
});

test('PWA: sw.js sayfanın bütün dosyalarını saklar, dosyalar yerinde; manifest simgeleri var', () => {
  const kok = path.join(__dirname, '../siparis');
  const oku = (f) => fs.readFileSync(path.join(kok, f), 'utf8');
  const sayfa = [...oku('index.html').matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]).filter((x) => x !== '/siparis/');
  const liste = [...oku('sw.js').match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...liste].sort(), [...new Set(['./', ...sayfa])].sort());
  assert.match(oku('sw.js'), /cache\.put\(request\.mode === 'navigate' \? '\.\/' : request/, 'girişten dönen adres (anahtarlı) saklanmaz');
  const simgeler = JSON.parse(oku('manifest.webmanifest')).icons.map((i) => i.src);
  for (const f of [...liste, ...simgeler]) assert.ok(fs.existsSync(f.startsWith('/docx/') ? path.join(kok, '../../..', f.slice(6)) : path.join(kok, f)), f);
});

test('hatalı bilgi reddedilir', async () => {
  for (const ek of [{ seri: '../../x' }, { seri: '0200095' }, { model: 'a/b' }, { musteri: '' }, { teslim: '2027-02-30' }, { garanti: '5yil' }]) {
    const d = dunya();
    assert.equal((await gonder(d, { ...SIPARIS, ...ek })).kod, 400, JSON.stringify(ek));
    assert.equal(d.yazilan.length, 0);
  }
});
