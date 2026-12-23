/* Test modunun denemesi (tarayıcısız): node araclar/test-modu-test.mjs
   Geçici bir "GitHub" (çıplak depo), ondan alınmış bir veri kopyası (docx-veri yerine) ve küçük bir site kökü kurulur.
   Denenenler: okuma uçları git'teki veriyle birebir; yazma istekleri 403; deneme yazması (standart paketin tanımlanması)
   yalnız geçici nesnelerde ve bellekte durur, GitHub ilerleyince biter; depoya yeni commit gelince dal başı ilerler;
   veri kopyasında (.git dahil) hiçbir dosya değişmez; koruma yalnız sayfa açılışına, ilk betik olarak eklenir;
   git'in yoksaydığı dosyalar, .git, kök dışı, başka Host ve başka site reddedilir; dosya değişince olay gelir
   (aynı içerikle kaydedince ve yoksayılan dosyada gelmez); sitenin ayrı adresleri (araclar/siteler.mjs: /KaliteX/ …)
   yayındaki gibi karşılanır, yayına girmeyen dosya sunulmaz; korumanın yardımcıları; sahte Drive köprüsü (/__test/drive:
   Onayla → Drive'ın yüklemesi Google'a gitmez, PDF atılır, aynı yol aynı sahte dosya kimliğini alır); KaliteX'in girişsiz
   okunamayan formları bilgisayardaki arşivden (/__test/arsiv/). */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const GECICI = fs.mkdtempSync(path.join(os.tmpdir(), 'docx-test-modu-'));
process.env.KX_TEST_ARSIV = path.join(GECICI, 'arsiv'); // sunucu yüklenmeden önce: gerçek arşiv okunmaz
const { baslat, korumaEkle, sahteKopru } = await import('./test-sunucu.mjs');

const require = createRequire(import.meta.url);
const koruma = require('./test-koruma.js');

const UZAK = path.join(GECICI, 'uzak.git');
const YAZAN = path.join(GECICI, 'yazan');
const VERI = path.join(GECICI, 'veri');
const SITE = path.join(GECICI, 'site');
const DEPO = 'ornek/veri';
const IKILI = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'core.autocrlf=false', ...args], {
    cwd, encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
  }).trim();
}
function yaz(kok, yol, icerik) {
  const p = path.join(kok, yol);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, icerik);
}
/** Klasördeki her dosyanın yolu, boyu ve değişme zamanı: önce / sonra karşılaştırılır */
function iz(dizin) {
  const liste = [];
  (function gez(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) gez(p);
      else {
        const st = fs.statSync(p);
        liste.push(`${path.relative(dizin, p)}|${st.size}|${st.mtimeMs}`);
      }
    }
  })(dizin);
  return liste.sort().join('\n');
}
const gitSha = (b) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b])).digest('hex');
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

let s = null;
let A = '';
let B = '';
let veriIzi = '';
let ilkBas = '';

/** Sunucunun olay akışı (canlı yenileme): gelen olaylar sırayla */
function olayDinle() {
  const olaylar = [];
  let uyar = null;
  const req = http.get(`${B}/__test/olaylar`, (res) => {
    let tampon = '';
    res.setEncoding('utf8');
    res.on('data', (d) => {
      tampon += d;
      let i;
      while ((i = tampon.indexOf('\n\n')) >= 0) {
        const blok = tampon.slice(0, i);
        tampon = tampon.slice(i + 2);
        const olay = /^event: (.+)$/m.exec(blok);
        const veri = /^data: (.+)$/m.exec(blok);
        if (!olay) continue;
        olaylar.push({ olay: olay[1], veri: veri ? JSON.parse(veri[1]) : null });
        if (uyar) uyar();
      }
    });
  });
  req.on('error', () => {});
  return {
    olaylar,
    async bekle(tur, sonra = 0, ms = 6000) {
      const bitis = Date.now() + ms;
      for (;;) {
        const o = olaylar.slice(sonra).find((x) => x.olay === tur);
        if (o) return o;
        if (Date.now() > bitis) throw new Error(`"${tur}" olayı gelmedi`);
        await new Promise((r) => { uyar = r; setTimeout(r, 100); });
      }
    },
    kapat() { req.destroy(); }
  };
}

before(async () => {
  // "GitHub": çıplak depo; içine başka bir bilgisayardan (yazan) gönderilir
  fs.mkdirSync(UZAK);
  git(UZAK, 'init', '--bare', '-q', '--initial-branch=main');
  fs.mkdirSync(YAZAN);
  git(YAZAN, 'init', '-q', '--initial-branch=main');
  yaz(YAZAN, 'README.md', '# veri\n');
  yaz(YAZAN, 'electricx/KUTU/projeler/makine1/proje.json', '{"seri":"0000001"}\n');
  yaz(YAZAN, 'ppx/P&ID/projects/ornek-a ş/cizim.json', '{"ad":"ornek-a"}\n');
  yaz(YAZAN, 'warrantyx/belgeler/0000001.json', '{"seriNo":"0000001"}\n');
  yaz(YAZAN, 'ikili.bin', IKILI);
  git(YAZAN, 'add', '-A');
  git(YAZAN, 'commit', '-q', '-m', 'ilk');
  git(YAZAN, 'push', '-q', UZAK, 'main');
  // Bilgisayardaki veri kopyası (docx-veri yerine)
  git(GECICI, 'clone', '-q', '--no-local', UZAK, VERI);
  ilkBas = git(VERI, 'rev-parse', 'HEAD');

  // Site kökü (docx yerine)
  yaz(SITE, 'index.html', '<!DOCTYPE html>\n<html lang="tr">\n<head>\n<meta charset="utf-8"><title>kök</title>\n</head><body>kök</body></html>\n');
  yaz(SITE, 'apps/ornek/index.html', '<!DOCTYPE html><html><head><link rel="stylesheet" href="stil.css"><script src="a.js"></script></head><body></body></html>');
  yaz(SITE, 'apps/ornek/a.js', 'console.log(1);\n');
  yaz(SITE, 'apps/ornek/stil.css', 'body { color: red; }\n');
  yaz(SITE, 'gizli/musteri.json', '{"gizli":true}\n');
  yaz(SITE, '.gitignore', 'gizli/\n');
  // Sitenin ayrı adresleri (araclar/siteler.mjs): /KaliteX/… → kalitex/kalite/…
  yaz(SITE, 'kalitex/kalite/index.html', '<!DOCTYPE html><html><head><title>kalite giriş</title></head><body></body></html>');
  yaz(SITE, 'kalitex/kalite/kalite.html', '<!DOCTYPE html><html><head><title>kalite</title></head><body>kalite</body></html>');
  yaz(SITE, 'kalitex/kalite/_test/sunucu.mjs', 'export {};\n');
  yaz(SITE, 'kalitex/kalite/TEST MODU.cmd', '@echo off\r\n');
  git(SITE, 'init', '-q');

  veriIzi = iz(VERI);
  s = await baslat({ kok: SITE, veri: VERI, port: 0, sessiz: true, depo: DEPO, yenilemeMs: 0 });
  B = s.yerelAdres.replace(/\/$/, ''); // docx-test.localhost'u tarayıcı çözer; Node her sistemde çözmez
  A = `${B}/__test/github/repos/${DEPO}`;
});

after(async () => {
  if (s) await s.kapat();
  // Eşzamansız: Windows'ta dosya izleyicinin klasör tutamağı olay döngüsünde bırakılır
  const sil = (d) => fs.promises.rm(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
  await sil(GECICI);
  if (s) await sil(s.kaynak.nesneDizini);
});

const json = async (adres, secenek) => {
  const r = await fetch(adres, secenek);
  return { durum: r.status, govde: await r.json() };
};

test('koruma sayfa açılışına ilk betik olarak eklenir; fetch ile okunan HTML değişmez', async () => {
  const etiket = '<script src="/__test/koruma.js"></script>';
  const sayfa = await fetch(`${B}/`, { headers: { 'sec-fetch-dest': 'document' } });
  assert.equal(sayfa.headers.get('cache-control'), 'no-store');
  assert.match(await sayfa.text(), new RegExp(`<head>${etiket.replace(/[/.]/g, '\\$&')}\\n<meta charset`));
  const cerceve = await (await fetch(`${B}/apps/ornek/`, { headers: { 'sec-fetch-dest': 'iframe' } })).text();
  assert.ok(cerceve.startsWith(`<!DOCTYPE html><html><head>${etiket}<link`), 'çerçevede de ilk betik');
  const sablon = await (await fetch(`${B}/apps/ornek/index.html`, { headers: { 'sec-fetch-dest': 'empty' } })).text();
  assert.ok(!sablon.includes(etiket), 'fetch ile okunan HTML olduğu gibi');

  // Yorumdaki ya da betik metnindeki <head> sayılmaz; belge türünden önceye konmaz
  assert.equal(korumaEkle('<!DOCTYPE html><!-- <head> --><html><head><title>t</title>'),
    `<!DOCTYPE html><!-- <head> --><html><head>${etiket}<title>t</title>`);
  assert.equal(korumaEkle('<!DOCTYPE html><html><body><script>w.document.write("<head>")</script>'),
    `<!DOCTYPE html><html>${etiket}<body><script>w.document.write("<head>")</script>`);
  assert.equal(korumaEkle('<!doctype html><p>x'), `<!doctype html>${etiket}<p>x`);
  assert.equal(korumaEkle('<p>x</p>'), `${etiket}<p>x</p>`);

  const r = await fetch(`${B}/apps/ornek`, { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/apps/ornek/');

  // 127.0.0.1 ile açılan sayfa test adına geçer (uygulamalar orada yayındaki web sürümü gibi çalışır)
  assert.equal(s.adres, `http://docx-test.localhost:${s.port}/`);
  // Node'un fetch'i sec-fetch-mode başlığını kendisi koyar: ham istekle
  const ac = (yol, host) => new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: s.port, path: yol, headers: { Host: host, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } }, (res) => {
      let govde = '';
      res.on('data', (d) => { govde += d; });
      res.on('end', () => resolve({ durum: res.statusCode, yer: res.headers.location, govde }));
    });
  });
  const y = await ac('/apps/ornek/?a=1', `127.0.0.1:${s.port}`);
  assert.equal(y.durum, 302);
  assert.equal(y.yer, `http://docx-test.localhost:${s.port}/apps/ornek/?a=1`);
  const adla = await ac('/', `docx-test.localhost:${s.port}`);
  assert.equal(adla.durum, 200);
  assert.ok(adla.govde.includes(etiket), 'test adıyla açılan sayfa korumalı');
});

test('yoksayılan dosya, .git ve kök dışı sunulmaz; başka Host ve başka site reddedilir; site yalnız okunur', async () => {
  assert.equal((await fetch(`${B}/gizli/musteri.json`)).status, 404, 'git yoksayıyor: müşteri verisi sunulmaz');
  assert.equal((await fetch(`${B}/.git/config`)).status, 404);
  assert.equal((await fetch(`${B}/..%2F..%2Fveri/README.md`)).status === 200, false);
  assert.equal((await fetch(`${B}/..%5C..%5Cveri%5CREADME.md`)).status === 200, false);
  assert.equal((await fetch(`${B}/index.html`, { method: 'POST', body: 'x' })).status, 405);
  assert.equal((await fetch(`${A}/branches/main`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  const host = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: s.port, path: '/', headers: { Host: 'kotu.example:80' } }, (res) => { res.resume(); resolve(res.statusCode); });
  });
  assert.equal(host, 403, 'başka adla gelen istek (DNS rebinding) reddedilir');
  const sw = await fetch(`${B}/sw.js`, { headers: { 'service-worker': 'script' } });
  assert.match(await sw.text(), /registration\.unregister\(\)/, 'service worker kendini siler');
  const k = await (await fetch(`${B}/__test/koruma.js`)).text();
  assert.ok(k.startsWith(`window.__DOCX_TEST_AYAR = {"oturum":"${s.oturum}"`), 'koruma oturumu taşır');
});

test('GitHub okuma uçları depodakiyle birebir', async () => {
  const bas = git(VERI, 'rev-parse', 'origin/main');
  assert.equal((await json(`${B}/__test/github/user`)).govde.login, 'test-modu');
  const depo = (await json(A)).govde;
  assert.equal(depo.private, true);
  assert.equal(depo.default_branch, 'main');
  assert.equal(depo.full_name, DEPO);
  assert.equal((await fetch(`${B}/__test/github/repos/baska/depo/branches/main`)).status, 404, 'yalnız veri deposu');

  const dal = (await json(`${A}/branches/main`)).govde;
  assert.equal(dal.name, 'main');
  assert.equal(dal.commit.sha, bas);
  assert.equal(dal.commit.commit.tree.sha, git(VERI, 'rev-parse', `${bas}^{tree}`));
  assert.match(dal.commit.commit.committer.date, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal((await fetch(`${A}/branches/test`)).status, 404);
  assert.equal((await json(`${A}/git/ref/heads/main`)).govde.object.sha, bas);
  const c = (await json(`${A}/git/commits/${bas}`)).govde;
  assert.equal(c.tree.sha, dal.commit.commit.tree.sha);
  assert.equal(c.message, 'ilk');
  assert.deepEqual(c.parents, []);
  assert.equal((await json(`${A}/commits/main`)).govde.sha, bas);
  // Yolun son kaydı (ana ekran: belgenin son değişikliği); adı & ve boşluk içeren yol da olur, olmayan yol boş liste
  const son = (yol) => json(`${A}/commits?path=${encodeURIComponent(yol)}&per_page=1`).then((x) => x.govde);
  const [k] = await son('ppx/P&ID/projects/ornek-a ş/cizim.json');
  assert.equal(k.sha, bas);
  assert.equal(k.commit.message, 'ilk');
  assert.match(k.commit.author.date, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal((await son('ppx/P&ID/projects')).length, 1, 'klasör de olur');
  assert.deepEqual(await son('ppx/yok*'), []);

  // Klasör ağacı tek istekte (<kimlik>:<klasör>), yollar klasöre göre
  const e = (await json(`${A}/git/trees/${bas}:electricx?recursive=1`)).govde;
  assert.equal(e.sha, git(VERI, 'rev-parse', `${bas}:electricx`));
  assert.equal(e.truncated, false);
  const dosya = e.tree.find((x) => x.path === 'KUTU/projeler/makine1/proje.json');
  assert.equal(dosya.type, 'blob');
  assert.equal(dosya.mode, '100644');
  assert.equal(dosya.size, Buffer.byteLength('{"seri":"0000001"}\n'));
  assert.equal(dosya.sha, git(VERI, 'rev-parse', `${bas}:electricx/KUTU/projeler/makine1/proje.json`));
  assert.deepEqual(e.tree.filter((x) => x.type === 'tree').map((x) => x.path), ['KUTU', 'KUTU/projeler', 'KUTU/projeler/makine1']);
  const p = (await json(`${A}/git/trees/HEAD:${['ppx', 'P&ID'].map(encodeURIComponent).join('/')}?recursive=1`)).govde;
  assert.ok(p.tree.some((x) => x.path === 'projects/ornek-a ş/cizim.json'), 'Türkçe harf, boşluk ve & içeren yol');
  const kok = (await json(`${A}/git/trees/main`)).govde;
  assert.deepEqual(kok.tree.map((x) => x.path).sort(), ['README.md', 'electricx', 'ikili.bin', 'ppx', 'warrantyx']);
  assert.equal((await json(`${A}/git/trees/${bas}`)).govde.sha, kok.sha, 'commit kimliği kök ağaca çözülür');
  assert.equal((await fetch(`${A}/git/trees/${bas}:yok`)).status, 404);
  assert.equal((await fetch(`${A}/git/trees/${bas}:README.md`)).status, 422, 'yol dosyaysa 422 (GitHub gibi)');

  // Dosya içeriği: JSON (base64) ve ham; ikili dosya bayt bayt
  const ikiliSha = kok.tree.find((x) => x.path === 'ikili.bin').sha;
  const blob = (await json(`${A}/git/blobs/${ikiliSha}`)).govde;
  assert.equal(blob.encoding, 'base64');
  assert.equal(blob.size, 256);
  const bayt = Buffer.from(blob.content, 'base64');
  assert.ok(bayt.equals(IKILI));
  assert.equal(gitSha(bayt), ikiliSha, 'içerik kimliği tutar (LAYOUTX bunu denetler)');
  const ham = Buffer.from(await (await fetch(`${A}/git/blobs/${ikiliSha}`, { headers: { accept: 'application/vnd.github.raw' } })).arrayBuffer());
  assert.ok(ham.equals(IKILI));
  assert.equal((await fetch(`${A}/git/blobs/${'0'.repeat(40)}`)).status, 404);

  const icerik = (await json(`${A}/contents/warrantyx/belgeler/0000001.json`)).govde;
  assert.equal(icerik.type, 'file');
  assert.equal(Buffer.from(icerik.content, 'base64').toString('utf8'), '{"seriNo":"0000001"}\n');
  const klasor = (await json(`${A}/contents/warrantyx/belgeler`)).govde;
  assert.deepEqual(klasor.map((x) => [x.type, x.path]), [['file', 'warrantyx/belgeler/0000001.json']]);
});

test('yazma 403 (sunucuda depoya yazan kod yok)', async () => {
  const istekler = [
    ['PUT', '/contents/warrantyx/belgeler/0000001.json', { message: 'x', content: 'eA==' }],
    ['DELETE', '/contents/warrantyx/belgeler/0000001.json', { message: 'x', sha: 'x' }],
    ['POST', '/git/blobs', { content: 'eA==', encoding: 'base64' }],
    ['POST', '/git/trees', { base_tree: 'x', tree: [] }],
    ['POST', '/git/commits', { message: 'x', tree: 'x', parents: [] }],
    ['PATCH', '/git/refs/heads/main', { sha: 'x', force: true }],
    ['POST', '/git/refs', { ref: 'refs/heads/x', sha: 'x' }],
    ['PUT', '', {}]
  ];
  for (const [yontem, yol, govde] of istekler) {
    const r = await json(`${A}${yol}`, { method: yontem, headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
    assert.equal(r.durum, 403, `${yontem} ${yol}`);
    assert.match(r.govde.message, /salt okunur/);
  }
  assert.equal((await fetch(`${B}/__test/engel`)).status, 403, 'korumanın XHR için kullandığı ret');
  assert.equal(git(VERI, 'rev-parse', 'HEAD'), ilkBas);
});

test('deneme yazması: blob, ağaç, commit ve dal yalnız test sunucusunda; veri kopyası değişmez', async () => {
  const deneme = (yontem, yol, govde) => json(`${A}${yol}`, { method: yontem, headers: koruma.DENEME, body: JSON.stringify(govde) });
  const dinle = olayDinle();
  try {
    await dinle.bekle('merhaba');
    const bas = (await json(`${A}/git/ref/heads/main`)).govde.object.sha;
    const blob = await deneme('POST', '/git/blobs', { content: IKILI.toString('base64'), encoding: 'base64' });
    assert.equal(blob.durum, 201);
    assert.equal(blob.govde.sha, gitSha(IKILI));
    const eski = (await json(`${A}/git/trees/HEAD:warrantyx/belgeler`)).govde.tree[0].sha;
    const agac = await deneme('POST', '/git/trees', { base_tree: bas, tree: [
      { path: 'docx/makineler/1234567.json', mode: '100644', type: 'blob', content: '{"model":"Ö 1"}\n' },
      { path: 'rax/lvd/1234567-ORNEK-Ö 1/olcum/PE 1.jpg', mode: '100644', type: 'blob', sha: blob.govde.sha },
      { path: 'warrantyx/belgeler/1234567.json', mode: '100644', type: 'blob', sha: eski }
    ] });
    assert.equal(agac.durum, 201);
    const kayit = await deneme('POST', '/git/commits', { message: 'docx: deneme', tree: agac.govde.sha, parents: [bas] });
    assert.equal(kayit.durum, 201);
    assert.deepEqual([kayit.govde.message, kayit.govde.tree.sha, kayit.govde.parents[0].sha], ['docx: deneme', agac.govde.sha, bas]);
    assert.equal((await json(`${A}/git/ref/heads/main`)).govde.object.sha, bas, 'dal ilerletilmeden görünmez');
    assert.equal((await deneme('PATCH', '/git/refs/heads/main', { sha: kayit.govde.sha, force: false })).durum, 200);
    const v = await dinle.bekle('veri');
    assert.deepEqual([v.veri.bas, v.veri.deneme], [kayit.govde.sha, true], 'açık sayfalar eşitlenir');

    const yeni = (await json(`${A}/git/trees/HEAD?recursive=1`)).govde.tree.filter((x) => x.type === 'blob').map((x) => x.path);
    assert.ok(yeni.includes('rax/lvd/1234567-ORNEK-Ö 1/olcum/PE 1.jpg') && yeni.includes('warrantyx/belgeler/0000001.json'), 'yeni dosyalar eklendi, eskiler yerinde');
    const icerik = (await json(`${A}/contents/docx/makineler/1234567.json`)).govde;
    assert.equal(Buffer.from(icerik.content, 'base64').toString('utf8'), '{"model":"Ö 1"}\n');
    assert.deepEqual((await json(`${A}/commits?path=${encodeURIComponent('docx/makineler/1234567.json')}`)).govde.map((c) => c.commit.message), ['docx: deneme']);

    // Eski başa dayanan ikinci kayıt reddedilir (GitHub gibi); klasör dışına çıkan yol, bilinmeyen blob ve başka uç da
    assert.equal((await deneme('PATCH', '/git/refs/heads/main', { sha: kayit.govde.sha, force: false })).durum, 422);
    for (const yol of ['../x', '.git/config', 'a//b', '/a']) {
      assert.equal((await deneme('POST', '/git/trees', { base_tree: bas, tree: [{ path: yol, content: 'x' }] })).durum, 422, yol);
    }
    assert.equal((await deneme('POST', '/git/trees', { base_tree: bas, tree: [{ path: 'a', sha: '1'.repeat(40) }] })).durum, 422);
    assert.equal((await deneme('PUT', '/contents/a.txt', { message: 'x', content: 'eA==' })).durum, 403);
    assert.equal((await deneme('PATCH', '/git/refs/heads/baska', { sha: kayit.govde.sha })).durum, 403);

    assert.equal(git(VERI, 'rev-parse', 'HEAD'), ilkBas);
    assert.equal(git(UZAK, 'rev-parse', 'main'), ilkBas, '"GitHub" değişmedi');
    assert.equal(iz(VERI), veriIzi, 'veri kopyasında (.git dahil) hiçbir dosya değişmedi');
  } finally {
    dinle.kapat();
  }
});

test('GitHub\'a yeni commit gelince dal başı ilerler (deneme biter); veri kopyasında hiçbir dosya değişmez', async () => {
  const dinle = olayDinle();
  try {
    await dinle.bekle('merhaba');
    yaz(YAZAN, 'warrantyx/belgeler/0000002.json', '{"seriNo":"0000002"}\n');
    git(YAZAN, 'add', '-A');
    git(YAZAN, 'commit', '-q', '-m', 'ikinci');
    git(YAZAN, 'push', '-q', UZAK, 'main');
    const yeni = git(YAZAN, 'rev-parse', 'HEAD');

    const dal = (await json(`${A}/branches/main`)).govde;
    assert.equal(dal.commit.sha, yeni, 'GitHub\'daki son hâl');
    const v = await dinle.bekle('veri');
    assert.equal(v.veri.bas, yeni, 'açık sayfalara bildirilir (uygulamalar eşitlenir)');
    assert.equal(v.veri.ilk, false, 'yeni veri (açılıştaki ilk denetim değil)');
    const agac = (await json(`${A}/git/trees/${yeni}:warrantyx?recursive=1`)).govde;
    const sha = agac.tree.find((x) => x.path === 'belgeler/0000002.json').sha;
    const b = (await json(`${A}/git/blobs/${sha}`)).govde;
    assert.equal(Buffer.from(b.content, 'base64').toString('utf8'), '{"seriNo":"0000002"}\n');
    const mesajlar = async (yol) => (await json(`${A}/commits?path=${encodeURIComponent(yol)}`)).govde.map((c) => c.commit.message);
    assert.deepEqual(await mesajlar('warrantyx/belgeler/0000002.json'), ['ikinci'], 'yolun kayıtları: yalnız o dosyayı değiştirenler');
    assert.deepEqual(await mesajlar('warrantyx/belgeler'), ['ikinci', 'ilk'], 'yenisi önce');

    // Yeni nesneler geçici klasöre indi: kopyanın dalı, uzak dal kaydı, FETCH_HEAD ve nesneleri olduğu gibi
    assert.equal(git(VERI, 'rev-parse', 'HEAD'), ilkBas);
    assert.equal(git(VERI, 'rev-parse', 'refs/remotes/origin/main'), ilkBas);
    assert.ok(!fs.existsSync(path.join(VERI, '.git', 'FETCH_HEAD')));
    assert.ok(fs.readdirSync(s.kaynak.nesneDizini).length > 0);
    assert.equal(iz(VERI), veriIzi, 'veri kopyasında (.git dahil) hiçbir dosya değişmedi');
  } finally {
    dinle.kapat();
  }
});

test('dosya değişince olay gelir; aynı içerikle kaydedince ve yoksayılan dosyada gelmez', async () => {
  const dinle = olayDinle();
  try {
    await dinle.bekle('merhaba');
    await fetch(`${B}/apps/ornek/a.js`).then((r) => r.text()); // sunulan dosyanın izi alınır
    await bekle(300);
    const once = dinle.olaylar.length;
    fs.writeFileSync(path.join(SITE, 'apps/ornek/a.js'), 'console.log(1);\n'); // aynı içerik
    yaz(SITE, 'gizli/musteri.json', '{"gizli":false}\n'); // git yoksayıyor
    await bekle(800);
    fs.writeFileSync(path.join(SITE, 'apps/ornek/a.js'), 'console.log(2);\n');
    const o = await dinle.bekle('degisti', once);
    assert.deepEqual(o.veri.yollar, ['apps/ornek/a.js']);
    assert.equal(o.veri.tamYenile, false);
  } finally {
    dinle.kapat();
  }
});

test('sitenin ayrı adresleri yayındaki gibi (/KaliteX/… → kalitex/kalite/…); yayına girmeyen sunulmaz', async () => {
  const kalite = await fetch(`${B}/KaliteX/kalite.html`, { headers: { 'sec-fetch-dest': 'empty' } });
  assert.equal(kalite.status, 200);
  assert.equal(await kalite.text(), fs.readFileSync(path.join(SITE, 'kalitex/kalite/kalite.html'), 'utf8'), 'Pano / Ekip kuralları buradan okur');
  const giris = await (await fetch(`${B}/KaliteX/`, { headers: { 'sec-fetch-dest': 'iframe' } })).text();
  assert.match(giris, /<title>kalite giriş<\/title>/);
  assert.ok(giris.includes('<script src="/__test/koruma.js"></script>'), 'adresinden açılan sayfa da korumalı');
  const r = await fetch(`${B}/KaliteX`, { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/KaliteX/');
  assert.equal((await fetch(`${B}/KaliteX/_test/sunucu.mjs`)).status, 404, 'alt çizgiyle başlayan klasör yayında yok');
  assert.equal((await fetch(`${B}/KaliteX/TEST%20MODU.cmd`)).status, 404, 'haric dosya yayında yok');
  assert.equal((await fetch(`${B}/kalitex/kalite/kalite.html`)).status, 200, 'depodaki yol da açılır (DOCX kabuğu oradan açar)');

  // Canlı yenileme: değişen dosyanın sitedeki adresi de bildirilir (o adresten okuyan Pano / Ekip de yenilenir)
  const dinle = olayDinle();
  try {
    await dinle.bekle('merhaba');
    const once = dinle.olaylar.length;
    fs.writeFileSync(path.join(SITE, 'kalitex/kalite/kalite.html'), '<!DOCTYPE html><html><head><title>kalite 2</title></head></html>');
    const o = await dinle.bekle('degisti', once);
    assert.deepEqual(o.veri.yollar, ['kalitex/kalite/kalite.html', 'KaliteX/kalite.html']);
  } finally {
    dinle.kapat();
  }
});

test('koruma yardımcıları', () => {
  assert.equal(koruma.githubYolu(new URL('https://api.github.com/repos/a/b/git/trees/x:y%20z?recursive=1')), '/__test/github/repos/a/b/git/trees/x:y%20z?recursive=1');
  assert.equal(koruma.githubYolu(new URL('https://example.com/repos/a/b')), null);
  assert.equal(koruma.okumaMi('get'), true);
  assert.equal(koruma.okumaMi(undefined), true);
  for (const y of ['PUT', 'post', 'PATCH', 'DELETE']) assert.equal(koruma.okumaMi(y), false, y);
  const pat = `github_pat_${'A1'.repeat(30)}`;
  const klasik = `ghp_${'b'.repeat(36)}`;
  assert.equal(koruma.anahtarVar(JSON.stringify({ token: pat })), true);
  assert.equal(koruma.anahtarTemizle(JSON.stringify({ token: pat, eski: klasik })), JSON.stringify({ token: 'docx-test-modu', eski: 'docx-test-modu' }));
  assert.equal(koruma.anahtarVar('{"token":"docx-test-modu"}'), false);
  assert.equal(koruma.depoYolu('/apps/x/'), 'apps/x/index.html');
  assert.equal(koruma.depoYolu('/'), 'index.html');
  assert.equal(koruma.depoYolu('/apps/ppx/P-IDX/P%26ID/codes/Host.js'), 'apps/ppx/p-idx/p&id/codes/host.js');
  assert.ok(koruma.KORU.includes('documentx'), 'klasör tutamakları test oturumu değişince kalır');
  assert.ok(!koruma.KORU.some((ad) => /-veri$/.test(ad)), 'eşitlenen veri veritabanları korunmaz (her oturumda taze)');
});

test('koruma: Drive köprüsü (Apps Script) sahte köprüye; Drive şifresi saklanmaz', () => {
  assert.equal(koruma.driveYolu(new URL('https://script.google.com/macros/s/AKfycbx_ornek0123456789/exec')), '/__test/drive');
  assert.equal(koruma.driveYolu(new URL('https://script.googleusercontent.com/macros/echo?user_content_key=x')), '/__test/drive');
  assert.equal(koruma.driveYolu(new URL('https://drive.google.com/file/d/x/view')), null);
  assert.equal(koruma.driveYolu(new URL('https://script.google.com.ornek.com/macros/s/x/exec')), null);
  const gercek = JSON.stringify({ url: 'https://script.google.com/macros/s/AKfycbx_ornek0123456789/exec', sifre: 'f'.repeat(64) });
  assert.deepEqual(JSON.parse(koruma.driveTemizle(gercek)), { url: 'https://script.google.com/macros/s/AKfycbx_ornek0123456789/exec', sifre: koruma.SAHTE_DRIVE.sifre });
  assert.equal(koruma.driveTemizle('{bozuk'), '{bozuk');
  const onay = createRequire(import.meta.url)('../kabuk/onay-cekirdek.js');
  assert.equal(onay.ayarCoz(JSON.stringify(koruma.SAHTE_DRIVE)).tamam, true, 'sahte bağlantı onayın ayar kuralına uyar');
});

test('KaliteX formları: Supabase girişsiz okumayı reddedince arşivden, aynı sorguyla', async () => {
  const SB = 'https://abcdefghij.supabase.co';
  assert.equal(koruma.arsivYolu(new URL(`${SB}/rest/v1/kf_forms?select=id&order=id.asc`)), '/__test/arsiv/kf_forms?select=id&order=id.asc');
  for (const x of [`${SB}/rest/v1/rpc/ekip_liste`, `${SB}/auth/v1/user`, 'https://ornek.com/rest/v1/kf_forms', 'https://abc.supabase.co.ornek.com/rest/v1/kf_forms']) {
    assert.equal(koruma.arsivYolu(new URL(x)), null, x);
  }
  for (const [id, zaman] of [['0000001-ORNEK-A', '2026-12-01T10:00:00Z'], ['0000002-ORNEK-B', '2026-12-02T10:00:00Z']]) {
    yaz(process.env.KX_TEST_ARSIV, `${id}.json`, JSON.stringify({ id, name: id, updated_at: zaman, data: { _v: 2, rows: [] } }));
  }
  const al = (yol, baslik) => fetch(`${B}/__test/arsiv/${yol}`, { headers: baslik || {} });
  assert.deepEqual(await (await al('kf_forms?select=id&order=updated_at.desc,id.asc')).json(), [{ id: '0000002-ORNEK-B' }, { id: '0000001-ORNEK-A' }]);
  assert.deepEqual(await (await al('kf_forms?select=id&order=id.asc', { Range: '1-1' })).json(), [{ id: '0000002-ORNEK-B' }]);
  assert.deepEqual(await (await al('projeler?select=*')).json(), []);
  assert.equal((await al('bilinmeyen')).status, 404);
  assert.equal((await al('kf_forms', { 'Sec-Fetch-Site': 'cross-site' })).status, 403, 'başka site okuyamaz');
});

test('sahte Drive köprüsü: Kod.gs gibi denetler, PDF\'i atar, aynı yol aynı kimlik', async () => {
  const pdf = Buffer.from('%PDF-1.7\n%sahte\n').toString('base64');
  const govde = (ek) => JSON.stringify(Object.assign({ sifre: 'x', islem: 'belgeYukle', firma: 'ORNEKF', makine: '1234567-ORNEKF-MAKINE 1', ad: '1234567-ORNEKF-MAKINE 1 BILL OF MATERIALS.pdf', veri: pdf }, ek));
  const gonder = async (metin) => {
    const r = await fetch(`${B}/__test/drive`, { method: 'POST', body: metin });
    assert.equal(r.status, 200);
    return r.json();
  };
  assert.deepEqual(await gonder(JSON.stringify({ sifre: 'x', islem: 'test' })), { ok: true, docx: true, test: true, hesap: 'test-modu (sahte köprü)', klasor: 'Machine Documents', surum: 'test' });
  const ilk = await gonder(govde());
  assert.equal(ilk.ok, true);
  assert.equal(ilk.yeni, true);
  assert.match(ilk.id, /^docx-test-[0-9a-f]{16}$/);
  assert.equal(ilk.boyut, 16);
  const ikinci = await gonder(govde());
  assert.deepEqual([ikinci.id, ikinci.yeni], [ilk.id, false], 'yeniden onay aynı dosyanın üstüne');
  for (const [ek, hata] of [
    [{ sifre: '' }, 'Yetkisiz istek'], [{ islem: 'oku' }, 'Bilinmeyen işlem'], [{ firma: 'A/B' }, 'Geçersiz klasör ya da dosya adı'],
    [{ ad: '1234567-ORNEKF-MAKINE 1 X.exe' }, 'Geçersiz PDF adı'], [{ ad: 'BASKA X.pdf' }, 'Geçersiz PDF adı'], [{ veri: Buffer.from('merhaba').toString('base64') }, 'PDF değil']
  ]) assert.deepEqual(await gonder(govde(ek)), { ok: false, hata }, hata);
  const ozet = await (await fetch(`${B}/__test/drive`)).json();
  assert.equal(ozet.yuklenenler.length, 2);
  assert.equal(ozet.yuklenenler[0].yol, 'Machine Documents/ORNEKF/1234567-ORNEKF-MAKINE 1/1234567-ORNEKF-MAKINE 1 BILL OF MATERIALS.pdf');
  assert.ok(!('veri' in ozet.yuklenenler[0]), 'PDF saklanmaz');
  assert.deepEqual(sahteKopru('{bozuk', []), { ok: false, hata: 'İstek okunamadı' });
});
