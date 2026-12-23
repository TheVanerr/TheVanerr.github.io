/* Sipariş kaydı kapısı: yetki, yalnız ekleme, dosya biçimlerinin uygulamalarla aynı kalması. */
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../codes/kayit.js');
const M = require('../../../kabuk/makine-cekirdek.js');

const modul = import('../siparis/sunucu/siparis-kayit.mjs');
const AN = '2026-01-02T03:04:05.000Z';
const ORTAM = { SUPABASE_URL: 'https://sb', SIPARIS_GITHUB: 'gizli-anahtar', SIPARIS_EPOSTALAR: 'Bir@ornek.com, iki@ornek.com' };
const SIPARIS = { seri: '1234567', musteri: 'Örnekçi A.Ş.', model: 'MAKINE 1', teslim: '2027-03-04', garanti: '2yil' };
const google = (email, ek) => ({ identities: [{ provider: 'google', identity_data: Object.assign({ email, email_verified: true }, ek) }] });

function dunya({ kullanici = google('bir@ornek.com'), depo = {}, cakisma = 0 } = {}) {
  const yazilan = [];
  const yanit = (d, status = 200) => new Response(typeof d === 'string' ? d : JSON.stringify(d), { status });
  const getir = async (url, s = {}) => {
    if (url.startsWith('https://sb/')) return kullanici ? yanit(kullanici) : yanit({}, 401);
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
  return { yazilan, getir };
}
async function gonder(d, govde = SIPARIS, baslik = { authorization: 'Bearer x' }) {
  const { karsila } = await modul;
  const r = await karsila(new Request('https://f/', { method: 'POST', headers: baslik, body: JSON.stringify(govde) }), ORTAM, d.getir, AN);
  return { kod: r.status, ...(await r.json()) };
}
const agacYollari = (d) => d.yazilan.filter((y) => y.yol === '/git/trees').at(-1).govde.tree.map((t) => t.path);

test('dosyalar WarrantyX ve makine kaydı biçimiyle aynı, CE imzasız', async () => {
  const { dosyalar } = await modul;
  const [kayit, garanti, ce] = dosyalar(SIPARIS, AN);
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
    assert.equal(d.yazilan.length, 0);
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
  const isaretli = JSON.parse(d.yazilan.find((y) => y.yol === '/git/trees').govde.tree[2].content);
  assert.deepEqual(isaretli, { model: 'makine 1', musteri: 'ÖRNEKÇİ', siparis: 'bekliyor', guncelleme: AN });
  for (const depo of [
    { 'warrantyx/ce/1234567.json': { model: 'BAŞKA', musteri: 'Örnekçi' } },
    { ...kayit, 'warrantyx/ce/1234567.json': { model: 'MAKINE 1' }, 'warrantyx/belgeler/1234567.json': { model: 'MAKINE 1' } }
  ]) {
    d = dunya({ depo });
    assert.equal((await gonder(d)).kod, 409);
    assert.equal(d.yazilan.length, 0);
  }
});

test('hatalı bilgi reddedilir', async () => {
  for (const ek of [{ seri: '../../x' }, { seri: '0200095' }, { model: 'a/b' }, { musteri: '' }, { teslim: '2027-02-30' }, { garanti: '5yil' }]) {
    const d = dunya();
    assert.equal((await gonder(d, { ...SIPARIS, ...ek })).kod, 400, JSON.stringify(ek));
    assert.equal(d.yazilan.length, 0);
  }
});
