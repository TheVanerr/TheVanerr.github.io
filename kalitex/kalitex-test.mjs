/* KaliteX uygulamalarının yayın öncesi denemesi (tarayıcısız): node kalitex/kalitex-test.mjs
   Yayın iş akışı (.github/workflows/yayin.yml) siteyi kurmadan önce çalıştırır; yerelde de göndermeden önce
   çalıştırılır. Denenenler: sw.js'teki önbellek sürümü sayfadaki sürümle aynı (her yayında ikisi
   birlikte artırılır); sw.js'in önbelleğe aldığı ve manifest'teki yerel dosyalar var ve yayına giriyor (yoksa
   telefondaki uygulama güncellenemez); sayfa içi betikler ve sw.js sözdizimi hatasız; manifest.json geçerli;
   yayınlanan dosyalarda gizli Supabase anahtarı yok (sayfalardaki sb_publishable_ anahtarı herkese açıktır, RLS korur);
   DOCX kabuğundaki girdiler (Kalite grubu) uygulamanın sitedeki adresini ve depodaki sayfasını gösteriyor, simgeleri
   uygulamanın icon.svg'siyle aynı. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SITELER, yayindaMi } from '../araclar/siteler.mjs';

const KOK = path.dirname(fileURLToPath(import.meta.url));
const UYGULAMALAR = [
  { klasor: 'kalite', sayfa: 'kalite.html', surum: 'KX_SURUM', liste: 'LOCAL_ASSETS' },
  { klasor: 'ekip', sayfa: 'index.html', surum: 'EKIP_SURUM', liste: 'DOSYALAR' },
  { klasor: 'gorev', sayfa: 'index.html', surum: 'GOREV_SURUM', liste: 'DOSYALAR' },
  { klasor: 'pano', sayfa: 'index.html', surum: 'PANO_SURUM', liste: 'DOSYALAR' },
];
const METIN = /\.(html|js|mjs|json|webmanifest|css|yml|yaml|sql|md|py|txt|svg)$/i;

/** Uygulamanın yayına giren dosyaları: klasördeki dosyalar − siteler.mjs'teki "haric" − nokta / alt çizgiyle başlayanlar */
function yayinDosyalari(klasor) {
  const site = SITELER.find((a) => a.kaynak === `kalitex/${klasor}`);
  assert.ok(site, `araclar/siteler.mjs'te kalitex/${klasor} yok`);
  const kok = path.join(KOK, klasor);
  return fs.readdirSync(kok, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.relative(kok, path.join(d.parentPath ?? d.path, d.name)).split(path.sep).join('/'))
    .filter((y) => yayindaMi(site, y))
    .sort();
}

const oku = (klasor, dosya) => fs.readFileSync(path.join(KOK, klasor, dosya), 'utf8');

function sabit(metin, ad) {
  const m = new RegExp(`\\bconst\\s+${ad}\\s*=\\s*['"]([^'"]+)['"]`).exec(metin);
  return m && m[1];
}

/** sw.js'teki dizi sabitinin yerel girdileri ('./…') */
function yerelListe(metin, ad) {
  const m = new RegExp(`\\bconst\\s+${ad}\\s*=\\s*\\[([\\s\\S]*?)\\]`).exec(metin);
  assert.ok(m, `sw.js'te ${ad} listesi bulunamadı`);
  return [...m[1].matchAll(/['"](\.\/[^'"]*)['"]/g)].map((x) => x[1]);
}

/** JWT'nin yükündeki rol (çözülemezse null) */
function jwtRolu(jwt) {
  try {
    return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')).role || null;
  } catch {
    return null;
  }
}

for (const u of UYGULAMALAR) {
  test(`${u.klasor}: yayın öncesi denetim`, () => {
    const dosyalar = yayinDosyalari(u.klasor);
    const yayinda = new Set(dosyalar);
    const sw = oku(u.klasor, 'sw.js');
    const sayfa = oku(u.klasor, u.sayfa);

    // sürüm: sw.js CACHE = sayfadaki sürüm sabiti
    const onbellek = sabit(sw, 'CACHE');
    assert.ok(onbellek, 'sw.js: CACHE bulunamadı');
    assert.equal(sabit(sayfa, u.surum), onbellek, `${u.sayfa} ${u.surum} ile sw.js CACHE aynı olmalı (ikisi birlikte artırılır)`);

    // önbelleğe alınan ve manifest'teki yerel dosyalar yayında
    for (const g of yerelListe(sw, u.liste)) {
      const dosya = g === './' ? 'index.html' : g.slice(2).split(/[?#]/)[0];
      assert.ok(yayinda.has(dosya), `sw.js ${u.liste}: ${g} yayında yok`);
    }
    const manifest = JSON.parse(oku(u.klasor, 'manifest.json'));
    for (const s of (manifest.icons || []).map((i) => i.src)) {
      if (!/^[a-z]+:/i.test(s)) assert.ok(yayinda.has(s.replace(/^\.\//, '')), `manifest.json: ${s} yayında yok`);
    }
    assert.ok(yayinda.has('index.html'), 'index.html yayında yok');

    // sözdizimi: sw.js ve sayfa içi betikler (dış kaynaklı ve JS olmayan betikler hariç)
    new vm.Script(sw, { filename: `${u.klasor}/sw.js` });
    for (const html of dosyalar.filter((y) => y.endsWith('.html'))) {
      let i = 0;
      for (const [, nitelik = '', kod] of oku(u.klasor, html).matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi)) {
        i++;
        if (/\bsrc\s*=/i.test(nitelik)) continue;
        const tur = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(nitelik);
        if (tur && !/^(text|application)\/(javascript|ecmascript)$/i.test(tur[1])) continue;
        new vm.Script(kod, { filename: `${u.klasor}/${html} (betik ${i})` });
      }
    }

    // gizli anahtar yok: Supabase gizli anahtarı ya da service_role JWT'si
    for (const y of dosyalar.filter((d) => METIN.test(d))) {
      const metin = oku(u.klasor, y);
      assert.ok(!/sb_secret_/.test(metin), `${u.klasor}/${y}: Supabase gizli anahtarı (sb_secret_) yayına girmemeli`);
      for (const [jwt] of metin.matchAll(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g)) {
        assert.notEqual(jwtRolu(jwt), 'service_role', `${u.klasor}/${y}: service_role anahtarı yayına girmemeli`);
      }
    }
  });
}

// DOCX kabuğu KaliteX uygulamalarını da açar (Kalite grubu): yayında sitedeki adresinden (web), bilgisayarda depodaki
// sayfasından (yol). Simge kabuğun kendi klasöründe (kalitex/ sitede docx/ altına girmez): uygulamanın simgesinin kopyası.
test('DOCX kabuğundaki KaliteX girdileri', () => {
  const DEPO = path.join(KOK, '..');
  const kabuk = fs.readFileSync(path.join(DEPO, 'kabuk', 'kabuk.js'), 'utf8');
  const m = /const UYGULAMALAR = (\[[\s\S]*?\n {2}\]);/.exec(kabuk);
  assert.ok(m, 'kabuk/kabuk.js: UYGULAMALAR bulunamadı');
  const liste = vm.runInNewContext(m[1]);
  const satirlar = (s) => s.replace(/\r\n/g, '\n');
  for (const u of UYGULAMALAR) {
    const site = SITELER.find((a) => a.kaynak === `kalitex/${u.klasor}`);
    const g = liste.find((x) => x.yol === `kalitex/${u.klasor}/${u.sayfa}`);
    assert.ok(g, `kabuk/kabuk.js: kalitex/${u.klasor}/${u.sayfa} için girdi yok`);
    assert.equal(g.grup, 'Kalite', `kabuk.js ${g.id}: grup`);
    assert.equal(g.web, u.sayfa === 'index.html' ? `/${site.yol}/` : `/${site.yol}/${u.sayfa}`, `kabuk.js ${g.id}: web, sitedeki adres olmalı`);
    assert.ok(fs.existsSync(path.join(DEPO, g.simge)), `kabuk.js ${g.id}: ${g.simge} yok`);
    assert.equal(satirlar(fs.readFileSync(path.join(DEPO, g.simge), 'utf8')), satirlar(oku(u.klasor, 'icon.svg')),
      `${g.simge}, kalitex/${u.klasor}/icon.svg'nin kopyası olmalı (simge değişince kopyayı da güncelle)`);
  }
});
