/* DOCX tutarlılık denetimi, komut satırı: bilgisayardaki docx-veri klasöründen makinelerin belgelerini okur, belgeler
   arasındaki çelişkileri listeler. Makine sayfasındaki denetimle aynı kod çalışır (kabuk/denetim-cekirdek.js,
   kabuk/denetim-belgeler.js); belgeler yalnız okunur.
   Kullanım:  node araclar/denetim.mjs [seri ...] [--veri <klasör>] [--json] [--olgular]
     seri verilmezse bütün makinelerin özeti yazılır. Standart pakette seri yerine paketin adı: "KBN 1B P OTO 1350".
     Veri klasörü: --veri, DOCX_VERI ortam değişkeni ya da docx'in yanındaki docx-veri. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, veriKlasoru, makineleriBul, okuyucu as okuyucuKur } from './yerel-veri.mjs';

const require = createRequire(import.meta.url);
const M = require(path.join(ROOT, 'kabuk/makine-cekirdek.js'));
const D = require(path.join(ROOT, 'kabuk/denetim-belgeler.js'));

const argv = process.argv.slice(2);
const secenek = { json: argv.includes('--json'), olgular: argv.includes('--olgular') };
const VERI = veriKlasoru(argv);
const seriler = argv.filter((a, i) => (/^\d{7}$/.test(a) || M.paketMi({ seri: a })) && argv[i - 1] !== '--veri');

if (!fs.existsSync(VERI)) {
  console.error(`Veri klasörü yok: ${VERI}\n--veri <klasör> ya da DOCX_VERI ile verin.`);
  process.exit(2);
}

/* ─── Makineler (makine sayfasıyla aynı yol kuralları) ve okuyucu: araclar/yerel-veri.mjs ── */

const makineler = makineleriBul(VERI);
const okuyucu = okuyucuKur(VERI);

/* ─── Yazdırma ──────────────────────────────────────────── */

const SEVIYE = { celiski: 'ÇELİŞKİ', fark: 'FARK', eksik: 'EKSİK' };

function belgeAdi(m, id) {
  const b = M.belgeBul(m, id);
  if (!b) return id;
  const t = M.TUR.get(b.tur).ad;
  const ayni = m.belgeler.filter((x) => x.tur === b.tur).length > 1;
  const alt = D.altKaynak(id);
  return `${ayni ? `${t} (${b.ad})` : t}${alt ? ` · ${alt}` : ''}`;
}

function duzMetin(m, r) {
  const sayi = (s) => r.bulgular.filter((x) => x.seviye === s).length;
  const okunan = r.belgeler.filter((x) => x.durum === 'okundu' && !M.kayitMi(x.belge)).length;
  const satirlar = [`${m.seri} · ${m.model || 'model yok'} · ${m.firma || ''} — ${m.belgeler.length} belge, ${okunan} karşılaştırıldı · ` +
    `${sayi('celiski')} çelişki, ${sayi('fark')} fark, ${sayi('eksik')} eksik`];
  for (const x of r.belgeler) {
    if (x.durum !== 'okundu') satirlar.push(`  (${x.durum === 'atlandi' ? 'karşılaştırılmadı' : 'okunamadı'}: ${belgeAdi(m, x.belge)} — ${x.neden})`);
  }
  r.bulgular.forEach((g, i) => {
    satirlar.push(`  ${String(i + 1).padStart(2)}. ${SEVIYE[g.seviye].padEnd(7)} ${g.baslik} — ${g.aciklama}`);
    for (const k of g.kayitlar) satirlar.push(`        ${k.ayrik ? '!' : '·'} ${belgeAdi(m, k.belge)} (${k.yer}): ${String(k.ham).slice(0, 160)}`);
  });
  if (secenek.olgular) {
    satirlar.push('  Olgular:');
    for (const o of r.olgular) {
      const d = o.degerler ? o.degerler.map((x) => (x.min === x.max ? x.min : `${x.min}–${x.max}`)).join(', ') : o.boyutlar ? JSON.stringify(o.boyutlar)
        : o.kodlar ? o.kodlar.join(',') : o.metin || o.tarih || (o.mlkodlar ? `${o.mlkodlar.size} kod` : o.stoklar ? `${o.stoklar.size} stok` : '');
      satirlar.push(`    ${o.konu.padEnd(22)} ${belgeAdi(m, o.belge).padEnd(24)} ${String(d).padEnd(28)} ${o.yer}`);
    }
  }
  return satirlar.join('\n');
}

const jsonla = (v) => JSON.stringify(v, (k, x) => (x instanceof Map ? Object.fromEntries(x) : x instanceof Set ? [...x] : x), 2);

/* ─── Çalıştır ──────────────────────────────────────────── */

const secilen = seriler.length ? makineler.filter((m) => seriler.includes(m.seri)) : makineler;
if (seriler.length && secilen.length !== seriler.length) {
  const yok = seriler.filter((s) => !secilen.some((m) => m.seri === s));
  console.error(`Belgesi bulunamayan seri: ${yok.join(', ')}`);
}
const sonuclar = [];
for (const m of secilen) sonuclar.push({ m, r: await D.denetle(m, okuyucu) });

if (secenek.json) {
  console.log(jsonla(sonuclar.map(({ m, r }) => ({ seri: m.seri, model: m.model, firma: m.firma, ...r }))));
} else if (seriler.length) {
  console.log(sonuclar.map(({ m, r }) => duzMetin(m, r)).join('\n\n'));
} else {
  console.log(`Veri: ${VERI} · ${makineler.length} makine\n`);
  console.log('Seri     Belge  Çelişki  Fark  Eksik  Model');
  for (const { m, r } of sonuclar) {
    const s = (v) => String(r.bulgular.filter((x) => x.seviye === v).length).padStart(v === 'celiski' ? 7 : 5);
    console.log(`${m.seri}  ${String(m.belgeler.length).padStart(5)}  ${s('celiski')}  ${s('fark')}  ${s('eksik')}  ${m.model || ''}`);
  }
  console.log('\nAyrıntı için: node araclar/denetim.mjs <seri>');
}
