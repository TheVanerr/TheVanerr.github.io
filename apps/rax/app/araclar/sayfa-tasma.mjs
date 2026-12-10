// Sayfa taşma denetimi: risk analizlerini ve LVD raporlarını PDF'teki gibi (DOCX Toplu PDF yolu, index.html?docx-pdf=1)
// başsız Edge/Chrome'da dizer ve her sayfada içerik alanından (antet ile altbilgi arası, .page .body) taşan ya da
// overflow ile gizlenen metin / görsel olup olmadığını ölçer (ölçüm: tarayici.mjs > TASMA_OLC). Veriye yazmaz: kendi salt
// okunur sunucusunu açar (yazma, silme, klasör açma istekleri 403), PDF'i yalnız --pdf verilirse çıktı klasörüne yazar.
// Kullanım (veri kökünden, docx-veri/rax):
//   node <docx>/apps/rax/app/araclar/sayfa-tasma.mjs [belge yolu …] [--cikti <klasör>] [--pdf] [--goruntu "<belge yolu>@<sayfa>[,<dil>:<sayfa>…]"] [--dil tr]
// Belge yolu verilmezse bütün projects/*, models/**/raporlar/* ve lvd/* raporları denetlenir. Çıkış kodu: taşma varsa 1.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ROOT, APP_ROOT } from './yukle.mjs';
import { saltOkunurSunucu, tarayiciAc, TASMA_OLC } from './tarayici.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const bayrakli = new Set(['--cikti', '--goruntu', '--dil']);
const belgeArg = args.filter((a, i) => !a.startsWith('--') && !bayrakli.has(args[i - 1]));
const outDir = path.resolve(opt('cikti', path.join(os.tmpdir(), 'rax-sayfa-tasma')));
const pdfYaz = args.includes('--pdf');
const goruntu = opt('goruntu', '');
const dilSecim = (opt('dil', '') || '').split(',').filter(Boolean);
fs.mkdirSync(outDir, { recursive: true });

/* ─── Belgeler ─────────────────────────────────────────── */
const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');
const dirs = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)) : []);
const mdVar = (d) => fs.readdirSync(d).some((f) => f.toLowerCase().endsWith('.md') && !/^readme/i.test(f));
function raporlar(d, out = []) {
  for (const x of dirs(d)) {
    if (path.basename(x) === 'raporlar') dirs(x).filter((r) => fs.existsSync(path.join(r, 'rapor.md'))).forEach((r) => out.push(r));
    else if (!['_eski', 'cikti', 'kaynak', 'foto', 'olcum'].includes(path.basename(x))) raporlar(x, out);
  }
  return out;
}
function belgeler() {
  if (belgeArg.length) return belgeArg.map((b) => ({ tur: /^lvd\//.test(b) ? 'lvd' : 'risk', yol: b.replace(/\/+$/, '') }));
  return [
    ...dirs(path.join(ROOT, 'projects')).filter(mdVar).map((d) => ({ tur: 'risk', yol: rel(d) })),
    ...raporlar(path.join(ROOT, 'models')).map((d) => ({ tur: 'risk', yol: rel(d) })),
    ...dirs(path.join(ROOT, 'lvd')).filter((d) => fs.existsSync(path.join(d, 'lvd.md'))).map((d) => ({ tur: 'lvd', yol: rel(d) }))
  ];
}

const sunucu = await saltOkunurSunucu(APP_ROOT, ROOT);
const { reddedilen } = sunucu;
const tr = await tarayiciAc();
const { js, hatalar } = tr;

/* RaPdfDom.render sarılır: PDF'e yazılacak sayfalar (#printRoot) PDF düzenindeyken ölçülür (PDF yalnız --pdf ile yazılır) */
const OLCUM = String.raw`(() => {
  const olc = window.__tasmaOlc;
  window.__tasma = { olc, sonuc: null, pdf: false, goruntu: [] };
  const asil = RaPdfDom.render;
  RaPdfDom.render = async (rootEl, o) => {
    window.__tasma.sonuc = olc(rootEl);
    for (const g of window.__tasma.goruntu) {
      // "<sayfa>" ilk dilin, "<dil>:<sayfa>" o dilin sayfası
      const [dil, no] = String(g).includes(':') ? String(g).split(':') : ['', g];
      const kok = dil ? rootEl.querySelector(':scope > [lang="' + dil + '"]') : (rootEl.querySelector(':scope > [lang]') || rootEl);
      const pg = kok && kok.querySelectorAll('.page')[+no - 1];
      if (pg) { const k = pg.cloneNode(true); k.dataset.kopya = String(g); document.getElementById('__goruntu').appendChild(k); }
    }
    if (window.__tasma.pdf) return asil(rootEl, o);
    return { bytes: new Uint8Array(0), pages: window.__tasma.sonuc.sayfa, missing: [], failedImages: 0 };
  };
  const g = document.createElement('div');
  g.id = '__goruntu';
  g.className = 'report';
  g.style.cssText = 'position:absolute;left:0;top:0;z-index:99999;background:#888';
  document.body.appendChild(g);
  return true;
})()`;

const toplam = { belge: 0, tasan: 0, bulgu: 0 };
const satirlar = [];
try {
  await tr.ac(`http://127.0.0.1:${sunucu.port}/app/index.html?docx-pdf=1`, '!!(window.DocxPdf && window.RaPdfDom)');
  await js('DocxPdf.hazir');
  await js(TASMA_OLC);
  await js(OLCUM);
  const isGoruntu = new Map();
  if (goruntu) {
    const [b, s] = goruntu.split('@');
    isGoruntu.set(b.replace(/\/+$/, ''), (s || '1').split(','));
  }
  for (const b of belgeler()) {
    const ad = b.yol.split('/').pop();
    const sayfaG = isGoruntu.get(b.yol) || [];
    await js(`(() => { document.getElementById('__goruntu').replaceChildren(); window.__tasma.sonuc = null; window.__tasma.pdf = ${pdfYaz}; window.__tasma.goruntu = ${JSON.stringify(sayfaG)}; return 1; })()`);
    const belge = b.tur === 'lvd' ? { uygulama: 'rax', tur: 'lvd', ad } : (b.yol.startsWith('models/') ? { uygulama: 'rax', tur: 'risk', anahtar: b.yol } : { uygulama: 'rax', tur: 'risk', ad });
    const t0 = Date.now();
    let r;
    try {
      r = await js(`DocxPdf.uret(${JSON.stringify(belge)}).then((x) => ({ ad: x.ad, sayfa: x.sayfa, uyari: x.uyari, sonuc: window.__tasma.sonuc, pdf: ${pdfYaz} ? (() => { let s = ''; for (let i = 0; i < x.bayt.length; i += 0x8000) s += String.fromCharCode.apply(null, x.bayt.subarray(i, i + 0x8000)); return btoa(s); })() : null }))`);
    } catch (e) {
      console.log(`HATA  ${b.yol}: ${e.message.split('\n')[0]}`);
      satirlar.push({ belge: b.yol, hata: e.message.split('\n')[0] });
      continue;
    }
    toplam.belge += 1;
    const tasma = (r.sonuc ? r.sonuc.tasma : []).filter((t) => !dilSecim.length || dilSecim.includes(t.dil));
    const adet = tasma.reduce((s, t) => s + t.bulgu.length, 0);
    if (tasma.length) toplam.tasan += 1;
    toplam.bulgu += adet;
    satirlar.push({ belge: b.yol, sayfa: r.sonuc && r.sonuc.sayfa, tasanSayfa: tasma.length, bulgu: adet, tasma });
    console.log(`${tasma.length ? 'TAŞMA' : 'tamam'} ${b.yol}: ${r.sonuc ? r.sonuc.sayfa : '?'} sayfa, ${tasma.length} sayfada ${adet} bulgu (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    for (const t of tasma) {
      console.log(`   s.${t.sayfa} [${t.dil}]${t.kapak ? ' (kapak)' : ''}: ${t.bulgu.length} bulgu`);
      t.bulgu.slice(0, 4).forEach((x) => console.log(`      ${x.tur} alt ${x.alt} / sağ ${x.sag} px  ${x.yer}  «${x.metin}»`));
    }
    if (r.pdf) {
      const f = path.join(outDir, r.ad || `${ad}.pdf`);
      fs.writeFileSync(f, Buffer.from(r.pdf, 'base64'));
      console.log(`   PDF: ${f}`);
    }
    for (const no of sayfaG) {
      const kutu = await js(`(() => { const k = document.querySelector('#__goruntu [data-kopya="${no}"]'); if (!k) return null; window.scrollTo(0, 0); const b = k.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, width: b.width, height: b.height }; })()`);
      if (!kutu) { console.log(`   görüntü: sayfa ${no} yok`); continue; }
      const f = path.join(outDir, `${ad} sayfa-${String(no).replace(':', '-').padStart(2, '0')}.png`);
      await tr.goruntu(f, kutu);
      console.log(`   görüntü: ${f}`);
    }
  }
} finally {
  fs.writeFileSync(path.join(outDir, 'sayfa-tasma.json'), JSON.stringify({ toplam, satirlar, reddedilen, hatalar }, null, 1));
  tr.kapat();
  sunucu.kapat();
}
if (reddedilen.length) console.log(`Reddedilen yazma istekleri: ${reddedilen.length}\n  ${reddedilen.slice(0, 5).join('\n  ')}`);
if (hatalar.length) console.log(`Sayfa hataları: ${hatalar.length}\n  ${hatalar.slice(0, 5).join('\n  ')}`);
console.log(`\nToplam: ${toplam.belge} belge, ${toplam.tasan} belgede taşma, ${toplam.bulgu} bulgu · ayrıntı: ${path.join(outDir, 'sayfa-tasma.json')}`);
process.exit(toplam.bulgu || satirlar.some((s) => s.hata) ? 1 : 0);
