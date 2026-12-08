/* Yayın aynası aracının denemesi (ağsız): node araclar/ayna-test.mjs
   Geçici bir kaynak depo (docx yerine) ve çıplak bir ayna deposu (GitHub'daki ayna yerine) kurulur. Denenenler:
   "haric" kuralı ile git yol tanımı aynı dosyaları seçer; eşitlemeden sonra aynanın ağacı kaynak klasörün ("haric"
   dışında) ağacıyla blob ve kip düzeyinde birebir; ikinci eşitleme hiçbir şey yazmaz; commit mesajı ve yazar, aynaya
   giren dosyaları en son değiştiren commit'ten; koruma: aynaya elle gelen içerik değişikliği varsa yazılmaz, "zorla"
   ile yazılır, boş keep-alive commit'i engel olmaz, içerik aynıysa eşitleme noktası konur; kaynak boşsa ayna
   silinmez; çalışma kopyası kipi (commit edilmemiş, eklenmemiş, yoksayılan, CRLF); aynalar.json ile aynalar.yml tutarlı. */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ayarlar, esitle, haricMi, kaynakDosyalari, plan, yolTanimi } from './ayna.mjs';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GECICI = fs.mkdtempSync(path.join(os.tmpdir(), 'docx-ayna-'));
after(() => fs.rmSync(GECICI, { recursive: true, force: true }));

// Kullanıcının git ayarları (imza, satır sonu, dal adı) denemeyi etkilemesin
const AYAR = path.join(GECICI, 'gitconfig');
fs.writeFileSync(AYAR, '[user]\n\tname = Ornek Kisi\n\temail = ornek@example.com\n[init]\n\tdefaultBranch = main\n' +
  '[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n');
process.env.GIT_CONFIG_GLOBAL = AYAR;
process.env.GIT_CONFIG_NOSYSTEM = '1';

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

function yaz(kok, dosyalar) {
  for (const [y, icerik] of Object.entries(dosyalar)) {
    fs.mkdirSync(path.dirname(path.join(kok, y)), { recursive: true });
    fs.writeFileSync(path.join(kok, y), icerik);
  }
}

const KAYNAK = path.join(GECICI, 'kaynak');
const AYNA = path.join(GECICI, 'ayna.git');
const HARIC = ['_test/', 'TEST MODU.cmd', '*.sql'];
const IKILI = Buffer.from([0, 1, 2, 13, 10, 255, 13, 10, 0, 42]);

/** Kaynak depoda commit: dosyalar yazılır (null = silinir) */
function kaynakCommit(mesaj, dosyalar) {
  for (const [y, icerik] of Object.entries(dosyalar)) {
    if (icerik === null) fs.rmSync(path.join(KAYNAK, y));
    else yaz(KAYNAK, { [y]: icerik });
  }
  git(KAYNAK, 'add', '-A');
  git(KAYNAK, 'commit', '-q', '-m', mesaj);
  return git(KAYNAK, 'rev-parse', 'HEAD');
}

/** Aynaya docx dışından commit (eski klasörden gönderme ya da keep-alive gibi) */
function aynayaDisaridan(mesaj, dosyalar, { kisi = 'Elle Kisi', eposta = 'elle@example.com', bos = false } = {}) {
  const is = fs.mkdtempSync(path.join(GECICI, 'elle-'));
  git(GECICI, 'clone', '-q', AYNA, is);
  yaz(is, dosyalar);
  git(is, 'add', '-A');
  git(is, '-c', `user.name=${kisi}`, '-c', `user.email=${eposta}`, 'commit', '-q', ...(bos ? ['--allow-empty'] : []), '-m', mesaj);
  git(is, 'push', '-q', 'origin', 'HEAD:main');
  fs.rmSync(is, { recursive: true, force: true });
  return git(AYNA, 'rev-parse', 'main');
}

/** Aynanın main ağacı: Map(yol → "kip sha") */
function aynaAgaci() {
  const m = new Map();
  for (const satir of git(AYNA, 'ls-tree', '-r', '-z', 'main').split('\0')) {
    if (!satir) continue;
    const [bilgi, yol] = satir.split('\t');
    const [kip, , sha] = bilgi.split(' ');
    m.set(yol, `${kip} ${sha}`);
  }
  return m;
}

/** Kaynak klasörün son commit'teki ağacı, "haric" dışında: Map(yol → "kip sha") */
function beklenenAgac() {
  const m = new Map();
  for (const [y, { mod, sha }] of kaynakDosyalari(KAYNAK, 'uyg')) if (!haricMi(y, HARIC)) m.set(y, `${mod} ${sha}`);
  return m;
}

// Kaynak depo: uygulama klasörü uyg/, dışında baska/
fs.mkdirSync(KAYNAK);
git(KAYNAK, 'init', '-q', '-b', 'main');
yaz(KAYNAK, {
  '.gitattributes': '* text=auto eol=lf\n',
  '.gitignore': '*.log\n',
  'uyg/index.html': '<!doctype html><title>ornek</title>\n',
  'uyg/alt/veri.json': '{"a": 1}\n',
  'uyg/alt/derin/not.txt': 'not\n',
  'uyg/alt/ic.sql': '-- alt klasördeki sql aynaya girer (kalıp tek parça içinde)\n',
  'uyg/_test/sunucu.mjs': '// yalnız docx\n',
  'uyg/_testler.js': '// "_test/" klasörü değil, aynaya girer\n',
  'uyg/TEST MODU.cmd': '@echo off\r\n',
  'uyg/kurulum.sql': '-- yalnız docx\n',
  'uyg/a+b (1).txt': 'özel karakterli ad\n',
  'uyg/ikili.bin': IKILI,
  'baska/x.txt': 'aynaya girmez\n',
});
yaz(KAYNAK, { 'uyg/çalıştır.sh': '#!/bin/sh\necho tamam\n' });
fs.chmodSync(path.join(KAYNAK, 'uyg/çalıştır.sh'), 0o755);
git(KAYNAK, 'add', '-A');
git(KAYNAK, 'update-index', '--chmod=+x', 'uyg/çalıştır.sh');
git(KAYNAK, 'commit', '-q', '-m', 'ornek: ilk');
const ILK = git(KAYNAK, 'rev-parse', 'HEAD');
// aynaya girmeyen değişiklikler commit mesajına alınmaz
kaynakCommit('ornek: yalnız test sunucusu', { 'uyg/_test/sunucu.mjs': '// yalnız docx, değişti\n' });
kaynakCommit('baska: dış dosya', { 'baska/x.txt': 'değişti\n' });

// Ayna: eski geçmişi olan, içeriği kaynaktan farklı bir depo
git(GECICI, 'init', '-q', '--bare', '-b', 'main', AYNA);
const BASLANGIC = aynayaDisaridan('eski: son elle sürüm', {
  'index.html': 'eski sayfa\n',
  'alt/veri.json': '{"a": 1}\n',
  'eski.txt': 'artık yok\n',
  '_test/eski.mjs': 'aynada olmamalı\n',
  'ikili.bin': Buffer.from([9, 9, 9]),
}, { kisi: 'Eski Kisi', eposta: 'eski@example.com' });

const AYNA_AYARI = { ad: 'ornek', kaynak: 'uyg', depo: 'ornek/ayna', dal: 'main', anahtar: 'AYNA_ORNEK', baslangic: BASLANGIC, haric: HARIC };

function aynala(secenek = {}) {
  const gecici = fs.mkdtempSync(path.join(GECICI, 'is-'));
  const satirlar = [];
  try {
    const sonuc = esitle({ kok: KAYNAK, ayna: AYNA_AYARI, adres: pathToFileURL(AYNA).href, gecici, log: (s) => satirlar.push(s), ...secenek });
    return { ...sonuc, metin: satirlar.join('\n') };
  } finally {
    fs.rmSync(gecici, { recursive: true, force: true });
  }
}

const kisa = (sha) => sha.slice(0, 7);
const aynaBasi = (bicim) => git(AYNA, 'log', '-1', `--format=${bicim}`, 'main');

test('"haric" kuralı', () => {
  assert.ok(haricMi('_test/sunucu.mjs', ['_test/']));
  assert.ok(haricMi('_test/a/b.js', ['_test/']));
  assert.ok(!haricMi('x/_test/a.js', ['_test/']));
  assert.ok(!haricMi('_testler.js', ['_test/']));
  assert.ok(haricMi('TEST MODU.cmd', ['TEST MODU.cmd']));
  assert.ok(!haricMi('alt/TEST MODU.cmd', ['TEST MODU.cmd']));
  assert.ok(haricMi('a.sql', ['*.sql']));
  assert.ok(!haricMi('alt/a.sql', ['*.sql']));
  assert.ok(haricMi('alt/a.sql', ['alt/*.sql']));
  assert.ok(haricMi('a+b (1).txt', ['a+b (1).txt']));
  assert.ok(!haricMi('aab (1).txt', ['a+b (1).txt']));
  assert.ok(haricMi('a+b (9).txt', ['a+b (*).txt']));
  assert.ok(!haricMi('kalite.html', []));
});

test('git yol tanımı "haric" kuralıyla aynı dosyaları seçer', () => {
  const yollar = git(KAYNAK, 'ls-files', '-z', '--', ...yolTanimi(AYNA_AYARI)).split('\0').filter(Boolean)
    .map((y) => y.slice('uyg/'.length)).sort();
  const istenen = [...plan(kaynakDosyalari(KAYNAK, 'uyg'), new Map(), HARIC).istenen.keys()].sort();
  assert.deepEqual(yollar, istenen);
  assert.deepEqual(istenen, ['_testler.js', 'a+b (1).txt', 'alt/derin/not.txt', 'alt/ic.sql', 'alt/veri.json',
    'index.html', 'ikili.bin', 'çalıştır.sh'].sort());
});

test('eşitleme', async (t) => {
  await t.test('başlangıç commit\'i bilinmeyen, elle geçmişli ayna yazılmaz', () => {
    const once = git(AYNA, 'rev-parse', 'main');
    assert.throws(() => aynala({ ayna: { ...AYNA_AYARI, baslangic: undefined } }), /eşitleme kaydı yok[\s\S]*eski: son elle sürüm/);
    assert.equal(git(AYNA, 'rev-parse', 'main'), once);
  });

  await t.test('ilk eşitleme: ayna kaynak klasörün birebir aynısı olur', () => {
    const s = aynala();
    assert.equal(s.gonderildi, 'degisiklik');
    assert.ok(s.durum.temiz);
    assert.equal(s.durum.referans, BASLANGIC);
    assert.deepEqual(s.plan.silinecek, ['_test/eski.mjs', 'eski.txt']);
    assert.deepEqual(s.plan.degisecek, ['ikili.bin', 'index.html']);
    assert.deepEqual(aynaAgaci(), beklenenAgac());
    assert.equal(aynaAgaci().get('çalıştır.sh').split(' ')[0], '100755');
    assert.ok(Buffer.from(execFileSync('git', ['cat-file', 'blob', 'main:ikili.bin'], { cwd: AYNA })).equals(IKILI));
    // mesaj ve yazar: aynaya giren dosyaları en son değiştiren commit (yalnız test sunucusu / dış dosya değişenler değil)
    assert.equal(aynaBasi('%s'), `docx@${kisa(ILK)}: ornek: ilk`);
    assert.match(aynaBasi('%b'), new RegExp(`@${ILK}`));
    assert.equal(aynaBasi('%an <%ae>'), 'Ornek Kisi <ornek@example.com>');
    assert.equal(aynaBasi('%cn'), 'github-actions[bot]');
    assert.equal(git(AYNA, 'rev-parse', 'main~1'), BASLANGIC); // üstüne eklenir, geçmiş silinmez
  });

  await t.test('ikinci eşitleme hiçbir şey yazmaz', () => {
    const once = git(AYNA, 'rev-parse', 'main');
    const s = aynala();
    assert.equal(s.gonderildi, null);
    assert.match(s.metin, /değişiklik yok/);
    assert.equal(git(AYNA, 'rev-parse', 'main'), once);
  });

  await t.test('aynaya elle içerik değişikliği gelmişse yazılmaz; "zorla" ile yazılır', () => {
    const c = kaynakCommit('ornek: başlık değişti', { 'uyg/index.html': '<!doctype html><title>yeni</title>\n' });
    const elle = aynayaDisaridan('elle: başlık', { 'index.html': 'elle değişti\n' });
    assert.throws(() => aynala(), /docx dışından içerik değişikliği[\s\S]*Elle Kisi: elle: başlık[\s\S]*zorla/);
    assert.equal(git(AYNA, 'rev-parse', 'main'), elle);
    const s = aynala({ zorla: true });
    assert.equal(s.gonderildi, 'degisiklik');
    assert.deepEqual(aynaAgaci(), beklenenAgac());
    assert.equal(aynaBasi('%s'), `docx@${kisa(c)}: ornek: başlık değişti`);
  });

  await t.test('boş keep-alive commit\'i engel olmaz', () => {
    aynayaDisaridan('chore: keep-alive ping [skip ci]', {}, { kisi: 'github-actions[bot]', eposta: 'github-actions[bot]@users.noreply.github.com', bos: true });
    const c = kaynakCommit('ornek: veri', { 'uyg/alt/veri.json': '{"a": 2}\n' });
    const s = aynala();
    assert.ok(s.durum.temiz);
    assert.equal(s.gonderildi, 'degisiklik');
    assert.deepEqual(aynaAgaci(), beklenenAgac());
    assert.equal(aynaBasi('%s'), `docx@${kisa(c)}: ornek: veri`);
  });

  await t.test('değişiklik iki yere de yazılmışsa eşitleme noktası konur, sonra koruma temiz', () => {
    const c = kaynakCommit('ornek: not', { 'uyg/alt/derin/not.txt': 'ortak\n' });
    const elle = aynayaDisaridan('elle: not', { 'alt/derin/not.txt': 'ortak\n' });
    const s = aynala();
    assert.equal(s.gonderildi, 'esitleme-noktasi');
    assert.equal(git(AYNA, 'rev-parse', 'main~1'), elle);
    assert.equal(git(AYNA, 'rev-parse', 'main^{tree}'), git(AYNA, 'rev-parse', 'main~1^{tree}'));
    assert.match(aynaBasi('%s'), new RegExp(`^docx@${kisa(c)}: eşitleme noktası.*\\[skip ci\\]$`));
    const s2 = aynala();
    assert.ok(s2.durum.temiz);
    assert.equal(s2.gonderildi, null);
  });

  await t.test('kaynak klasör boşsa ya da yoksa ayna silinmez', () => {
    const once = git(AYNA, 'rev-parse', 'main');
    assert.throws(() => aynala({ ayna: { ...AYNA_AYARI, kaynak: 'yok' } }), /boş ya da git'te yok/);
    assert.equal(git(AYNA, 'rev-parse', 'main'), once);
  });
});

test('çalışma kopyası kipi: commit edilmemiş hâl, git add gibi hesaplanır', () => {
  yaz(KAYNAK, {
    'uyg/index.html': 'commit edilmedi\n',
    'uyg/yeni.txt': 'eklenmedi\n',
    'uyg/gunluk.log': 'yoksayılır\n',
    'uyg/crlf.txt': 'satır 1\r\nsatır 2\r\n',
  });
  fs.rmSync(path.join(KAYNAK, 'uyg/_testler.js'));
  const k = kaynakDosyalari(KAYNAK, 'uyg', { calisma: true });
  const sha = (icerik) => execFileSync('git', ['hash-object', '--stdin'], { cwd: KAYNAK, input: icerik, encoding: 'utf8' }).trim();
  assert.equal(k.get('index.html').sha, sha('commit edilmedi\n'));
  assert.equal(k.get('yeni.txt').sha, sha('eklenmedi\n'));
  assert.equal(k.get('crlf.txt').sha, sha('satır 1\nsatır 2\n')); // .gitattributes: text=auto eol=lf
  assert.ok(!k.has('gunluk.log'));
  assert.ok(!k.has('_testler.js'));
  assert.equal(k.get('ikili.bin').sha, kaynakDosyalari(KAYNAK, 'uyg').get('ikili.bin').sha);
  assert.ok(!kaynakDosyalari(KAYNAK, 'uyg').has('yeni.txt')); // kipsiz: yalnız commit'lenmiş hâl
});

test('aynalar.json ile aynalar.yml tutarlı', () => {
  const aynalar = ayarlar();
  const yml = fs.readFileSync(path.join(KOK, '.github', 'workflows', 'aynalar.yml'), 'utf8');
  const matris = [...yml.matchAll(/^\s*-\s*\{\s*ad:\s*([\w-]+),\s*anahtar:\s*(\w+)\s*\}\s*$/gm)].map((m) => `${m[1]}=${m[2]}`);
  assert.deepEqual(matris.sort(), aynalar.map((a) => `${a.ad}=${a.anahtar}`).sort());
  const yollar = [...yml.matchAll(/^\s*-\s*'([^']+)'\s*$/gm)].map((m) => m[1]);
  for (const benzersiz of ['ad', 'depo', 'anahtar', 'kaynak']) {
    assert.equal(new Set(aynalar.map((a) => a[benzersiz])).size, aynalar.length, `${benzersiz} tekrar ediyor`);
  }
  for (const a of aynalar) {
    assert.ok(yollar.some((d) => d.endsWith('/**') && `${a.kaynak}/`.startsWith(d.slice(0, -2))), `aynalar.yml paths: ${a.kaynak}/**`);
    assert.ok(fs.statSync(path.join(KOK, a.kaynak)).isDirectory(), `${a.kaynak} yok`);
    assert.match(a.depo, /^TheVanerr\/[\w.-]+$/);
    assert.equal(a.dal, 'main');
    assert.match(a.anahtar, /^AYNA_[A-Z0-9_]+$/);
    assert.equal(a.adres, `https://thevanerr.github.io/${a.depo.split('/')[1]}/`);
    assert.match(a.baslangic, /^[0-9a-f]{40}$/);
    for (const d of a.haric) assert.ok(d && !d.startsWith('/') && !d.split('/').includes('..'), `${a.ad}: haric ${d}`);
  }
});
