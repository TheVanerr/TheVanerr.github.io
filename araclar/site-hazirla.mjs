/* GitHub Pages sitesi (https://thevanerr.github.io/). Deponun adı TheVanerr.github.io olduğu için site alan adının
   kökündedir; KaliteX ve P&PX de aynı siteden çıkar (eskiden her biri ayrı yayın deposuydu):
   - docx/       DOCX (https://thevanerr.github.io/docx/). Deponun düzenindedir: kabuk kökte (index.html), uygulamalar
                 apps/<uygulama>/ altında. Aynı göreli yollar hem bilgisayarda (index.html'e çift tık) hem web adresinde çalışır.
   - <yol>/      ayrı adreste açılan uygulamalar: KaliteX/, kalitex-ekip/, kalitex-gorev/, kalitex-pano/, P-PX/ (araclar/siteler.mjs)
   - index.html  docx/'e yönlendirir; 404.html sitenin bütün adresleri için (araclar/site-kok/)
   Kullanım:  node araclar/site-hazirla.mjs [_site]      (.github/workflows/yayin.yml her gönderimde çalıştırır)

   Yalnız git'te izlenen dosyalar yayına girer; bilgisayardaki veri (projects/, veri/, .veri.git …) girmez.
   DOCX'te uygulamaların kendi yayın kuralları korunur:
   - kabuk:     index.html, manifest, sw.js (dosya listesi ve sürüm burada yazılır), kabuk/, ortak/
   - bomx:      apps/bomx/.github/workflows/pages.yml içindeki dosya listesi
   - warrantyx: apps/warrantyx/tools/yayin-hazirla.js
   - rax:       app/ klasörü (araclar/, *.md, kisayol-olustur.* hariç), sw.js sürüm damgası
   - layoutx:   apps/layoutx/tools/build_site.py
   - electricx: program dosyaları (test/, .md, .py, .url ve nokta ile başlayanlar hariç)
   - ppx:       program dosyaları; kural P&PX kabuğunun kendi kuralıdır (apps/ppx/pwa/ppx-kabuk.js > isProgramFile).
                Web'de P&PX ayrı adreste açılır (P-PX/: giriş ekranı; program girişten sonra bu deponun apps/ppx klasöründen iner)
   - documentx: codes/ (testler ve belgeler hariç); kılavuzlar bilgisayardaki DocumentX klasöründen açılır
   - softwarex: görüntüleyici (testler ve belgeler hariç); belgeler bilgisayardaki SOFTWAREX klasöründen açılır */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITELER, yayindaMi } from './siteler.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '_site'));
const DOCX = path.join(OUT, 'docx'); // DOCX sitesi; aşağıdaki DOCX yolları buna göre
const PYTHON = process.env.PYTHON || 'python';
const SURUM = (process.env.GITHUB_SHA || git(['rev-parse', 'HEAD'])).trim().slice(0, 12);
const ppxProgramDosyasi = createRequire(import.meta.url)(path.join(ROOT, 'apps/ppx/pwa/ppx-kabuk.js')).isProgramFile;

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

/** Önekin altındaki izlenen dosyalar (önek çıkarılmış yollar); önek '' ise depo kökü */
function izlenen(onek) {
  return git(['-c', 'core.quotepath=false', 'ls-files', '-z', '--', onek || '.'])
    .split('\0').filter(Boolean).map((p) => (onek ? p.slice(onek.length + 1) : p));
}

/** Önekin altındaki izlenen dosyalardan alınanları kök/hedef altına kopyalar; kopyalanan yollar (hedef dahil) */
function aktar(onek, kok, hedef, alinsin) {
  const giden = [];
  for (const yol of izlenen(onek)) {
    if (!alinsin(yol)) continue;
    const to = path.join(kok, hedef, yol);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(ROOT, onek, yol), to);
    giden.push(path.posix.join(hedef, yol));
  }
  if (!giden.length) throw new Error(`${onek || 'kök'}: yayına giren dosya yok`);
  return giden;
}

const yayinda = []; // sw.js listesi için kopyalanan kabuk / DocumentX / SoftwareX dosyaları (DOCX'e göre)
const kopyala = (onek, hedef, alinsin) => yayinda.push(...aktar(onek, DOCX, hedef, alinsin));

const noktali = (yol) => yol.split('/').some((p) => p.startsWith('.'));
const belgeMi = (yol) => /\.md$/i.test(yol) || /(^|\/)package(-lock)?\.json$/.test(yol);

function calistir(komut, args, cwd) {
  execFileSync(komut, args, { cwd: path.join(ROOT, cwd), stdio: ['ignore', 'ignore', 'inherit'] });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(DOCX, { recursive: true });

// ══ DOCX (docx/) ══

// ── Kabuk ──
kopyala('', '', (y) => ['index.html', 'manifest.webmanifest'].includes(y) || y.startsWith('kabuk/') || y.startsWith('ortak/'));

// ── DocumentX: yalnız tarayıcı uygulaması (codes/) ──
kopyala('apps/documentx', 'apps/documentx', (y) => y.startsWith('codes/') && !y.startsWith('codes/test/') && !belgeMi(y));

// ── SoftwareX ──
kopyala('apps/softwarex', 'apps/softwarex', (y) => !y.startsWith('test/') && !belgeMi(y));

const kabukDosyalari = yayinda.slice(); // sw.js bunları çevrimdışı saklar

// ── BOMX: pages.yml'deki liste ──
const BOMX = ['index.html', 'manifest.webmanifest', 'sw.js'];
const BOMX_KLASOR = ['codes/', 'ortak/', 'assets/logos/', 'assets/simge/'];
kopyala('apps/bomx', 'apps/bomx', (y) => BOMX.includes(y) || BOMX_KLASOR.some((k) => y.startsWith(k)));

// ── WarrantyX: kendi yayın betiği ──
calistir('node', ['tools/yayin-hazirla.js', path.join(DOCX, 'apps/warrantyx')], 'apps/warrantyx');

// ── R&AX: app/ klasörü + sürüm damgası; kökteki index.html app/'e yönlendirir ──
kopyala('apps/rax', 'apps/rax', (y) => y === 'index.html');
kopyala('apps/rax/app', 'apps/rax/app', (y) => !y.startsWith('araclar/') && !y.endsWith('.md') && !/(^|\/)kisayol-olustur\./.test(y));
const raxSw = path.join(DOCX, 'apps/rax/app/sw.js');
fs.writeFileSync(raxSw, fs.readFileSync(raxSw, 'utf8').replaceAll('__SURUM__', SURUM));

// ── LayoutX: kendi site üreticisi ──
calistir(PYTHON, ['tools/build_site.py', path.join(DOCX, 'apps/layoutx'), `--version=${SURUM}`], 'apps/layoutx');

// ── ELECTRICX ──
kopyala('apps/electricx', 'apps/electricx', (y) => !noktali(y) && !y.startsWith('test/') && !/\.(md|py|url)$/i.test(y));

// ── P&PX: kabuğun program dosyası kuralı ──
kopyala('apps/ppx', 'apps/ppx', (y) => ppxProgramDosyasi(y));

// ── Kabuk sayfasının yüklediği dosyalar içerik özetiyle damgalanır (kabuk/anahtar.js?v=<özet>): GitHub Pages dosyaları
// 10 dakika önbelleğe aldırır; değişen dosyanın adresi de değiştiği için tarayıcı eski kopyayı çalıştıramaz.
// Kabuk, uygulamaların bazı dosyalarını da yükler (tutarlılık denetimi: R&AX md ayrıştırıcısı, DocumentX DATA okuyucusu);
// damga bütün uygulamalar kopyalandıktan sonra basılır.
const ozetOf = (yol) => createHash('sha1').update(fs.readFileSync(path.join(DOCX, yol))).digest('hex').slice(0, 12);
const anaSayfa = path.join(DOCX, 'index.html');
let damgali = 0;
fs.writeFileSync(anaSayfa, fs.readFileSync(anaSayfa, 'utf8').replace(/\b(src|href)="((?:kabuk|ortak|apps)\/[^"?#]+)"/g, (tam, nitelik, yol) => {
  if (!fs.existsSync(path.join(DOCX, yol))) throw new Error(`index.html: ${yol} yayında yok`);
  damgali += 1;
  // Kabuğun yüklediği uygulama dosyası da internet yokken açılsın (service worker listesi)
  if (yol.startsWith('apps/') && !kabukDosyalari.includes(yol)) kabukDosyalari.push(yol);
  return `${nitelik}="${yol}?v=${ozetOf(yol)}"`;
}));
if (!damgali) throw new Error('index.html: damgalanacak kabuk dosyası bulunamadı');

// ── Kabuğun service worker'ı: sürüm ve çevrimdışı dosya listesi ──
const swKaynak = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const swSurum = /^const SURUM = '[^']*';$/m;
const swListe = /^const DOSYALAR = \[[^\]]*\];$/m;
if (!swSurum.test(swKaynak) || !swListe.test(swKaynak)) throw new Error('sw.js: SURUM ya da DOSYALAR satırı bulunamadı');
fs.writeFileSync(path.join(DOCX, 'sw.js'), swKaynak
  .replace(swSurum, `const SURUM = '${SURUM}';`)
  .replace(swListe, `const DOSYALAR = ${JSON.stringify(kabukDosyalari)};`));

// ══ Ayrı adreste açılan uygulamalar (<yol>/): klasörün izlenen dosyaları, olduğu gibi ══
const yollar = new Set();
for (const site of SITELER) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(site.yol) || site.yol.toLowerCase() === 'docx' || yollar.has(site.yol.toLowerCase())) {
    throw new Error(`siteler.mjs: geçersiz ya da tekrarlanan yol: ${site.yol}`);
  }
  yollar.add(site.yol.toLowerCase());
  const giden = aktar(site.kaynak, OUT, site.yol, (y) => yayindaMi(site, y));
  if (!giden.includes(`${site.yol}/index.html`)) throw new Error(`${site.kaynak}: index.html yayında yok`);
}

// ══ Kök: docx/'e yönlendiren açılış ve bütün site için 404 ══
aktar('araclar/site-kok', OUT, '', (y) => ['index.html', '404.html'].includes(y));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

// ── Geçiş: depo henüz TheVanerr.github.io adını almadıysa site https://thevanerr.github.io/<depo>/ adresindedir; DOCX
// o adreste açılmaya devam etsin diye sitenin köküne de konur. Depo yeniden adlandırılınca bu blok silinir.
const DEPO = process.env.GITHUB_REPOSITORY || '';
if (DEPO && !/\.github\.io$/i.test(DEPO)) {
  fs.cpSync(DOCX, OUT, { recursive: true });
  console.log(`Geçiş: ${DEPO} henüz kullanıcı sitesi değil; DOCX sitenin köküne de kondu.`);
}

// ── Denetim: yayında veri ya da büyük dosya olmamalı ──
const hepsi = [];
(function gez(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) gez(p);
    else hepsi.push({ yol: path.relative(OUT, p).split(path.sep).join('/'), boyut: fs.statSync(p).size });
  }
})(OUT);
const sorun = hepsi.filter((f) => /(^|\/)(projects|projeler|models|veri|ES|kayitlar|lvd)\//.test(f.yol)
  || /\.(step|stp|brep|npy|xlsx|xlsm|pdf|zip|md|py|vbs|bat|cmd|ps1|lnk)$/i.test(f.yol) || f.boyut > 25 * 1024 * 1024);
if (sorun.length) {
  console.error('Yayına girmemesi gereken dosyalar:\n' + sorun.map((f) => '  ' + f.yol).join('\n'));
  process.exit(1);
}

const ozet = {};
for (const f of hepsi) {
  const p = f.yol.split('/');
  const k = p.length === 1 ? '(kök)' : p[0] !== 'docx' ? p[0] : p[1] === 'apps' && p.length > 3 ? `docx/apps/${p[2]}` : 'docx (kabuk)';
  ozet[k] = ozet[k] || { dosya: 0, mb: 0 };
  ozet[k].dosya += 1;
  ozet[k].mb += f.boyut / 1048576;
}
for (const [k, v] of Object.entries(ozet).sort()) console.log(`${k.padEnd(20)} ${String(v.dosya).padStart(4)} dosya  ${v.mb.toFixed(1).padStart(6)} MB`);
console.log(`Site hazır: ${OUT} (sürüm ${SURUM}, DOCX çevrimdışı listesi ${kabukDosyalari.length} dosya)`);
