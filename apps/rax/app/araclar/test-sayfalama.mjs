// Sayfa motoru testi (RaLayout.paginate): örnek bloklarla başsız tarayıcıda sayfalara böler ve denetler —
// hiçbir sayfada içerik alanından taşma ya da gizlenen metin yok (tarayici.mjs > TASMA_OLC), bölünen metin eksiksiz ve
// sırasıyla duruyor, kısa satırlar bölünmüyor, devam tablosunda başlık satırı ve uzun satırın başlığı tekrar ediyor.
// Veri kullanmaz. Kullanım (program klasöründen): node app/araclar/test-sayfalama.mjs [--cikti <klasör>] (sayfa görüntüleri)
import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from './yukle.mjs';
import { saltOkunurSunucu, tarayiciAc, TASMA_OLC } from './tarayici.mjs';

const args = process.argv.slice(2);
const ci = args.indexOf('--cikti');
const outDir = ci >= 0 ? path.resolve(args[ci + 1]) : null;
if (outDir) fs.mkdirSync(outDir, { recursive: true });

const SAYFA = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><link rel="stylesheet" href="/app/css/rapor.css"></head>
<body><div id="stage" class="report"></div>
<script src="/app/js/util.js"></script><script src="/app/js/layout.js"></script></body></html>`;

/* Örnek içerik (genel metin) */
const cumle = (k, i) => `Örnek parça ${k}-${i + 1} için koruma açıklaması, bağlantı ayrıntısı ve ayar değeri (${(i * 7) % 40} A)`;
const uzun = (k, n) => Array.from({ length: n }, (_, i) => cumle(k, i)).join(' · ');
const kisaSatir = (i) => `<tr><td>Özellik ${i + 1}</td><td data-test="kisa">Kısa değer ${i + 1}</td></tr>`;
const dolgu = (n) => `<p data-test="dolgu">${uzun('d', n)}</p>`;
const VAKALAR = [
  {
    ad: 'kv-uzun-satir',
    aciklama: 'bir sayfadan uzun hücreli iki sütunlu tablo (bölünmez tablo sınıfı)',
    html: `<h2 class="sec" data-keep><span class="ti">Makine</span></h2>${dolgu(6)}<table class="t kv"><tbody>${[0, 1, 2].map(kisaSatir).join('')}
      <tr><td>Elektrik korumaları</td><td data-test="uzun">${uzun('a', 160)}</td></tr>${[3, 4, 5].map(kisaSatir).join('')}</tbody></table>`,
    uzunSatir: true
  },
  {
    ad: 'bolunur-tablo',
    aciklama: 'başlıklı bölünür tablo: çok sayıda kısa satır ve bir sayfadan uzun bir satır',
    html: `<h3 data-keep>Tablo</h3><table class="t split"><thead><tr><th style="width:30mm">No</th><th>Açıklama</th></tr></thead><tbody>
      ${Array.from({ length: 40 }, (_, i) => `<tr><td>${i + 1}</td><td data-test="kisa">${cumle('s', i)}</td></tr>`).join('')}
      <tr><td class="id">H-99</td><td data-test="uzun">${uzun('b', 170)}</td></tr>
      ${Array.from({ length: 10 }, (_, i) => `<tr><td>${i + 50}</td><td data-test="kisa">${cumle('t', i)}</td></tr>`).join('')}</tbody></table>`,
    uzunSatir: true,
    baslik: true
  },
  {
    ad: 'uzun-paragraf',
    aciklama: 'sayfadan uzun tek paragraf (kalın ve alt simgeli metinle)',
    html: `<p>Giriş.</p><p data-test="uzun">${Array.from({ length: 120 }, (_, i) => `${cumle('p', i)} <b>R<sub>PE</sub> ${i}</b>`).join(' ')}</p><p>Son.</p>`
  },
  {
    ad: 'uzun-liste',
    aciklama: 'sayfalardan uzun madde listesi',
    html: `${dolgu(4)}<ul class="ul" data-test="uzun">${Array.from({ length: 140 }, (_, i) => `<li>${i % 9 ? cumle('l', i) : uzun('m', 4)}</li>`).join('')}</ul>`
  },
  {
    ad: 'izgara-tablo-gorsel',
    aciklama: 'yanında görsel olan, bir sayfadan uzun iki sütunlu tablo',
    html: `<p>Makine tanımı.</p><div class="grid2" style="grid-template-columns:1fr 60mm;gap:5mm;align-items:start"><table class="t kv"><tbody>
      ${Array.from({ length: 30 }, (_, i) => `<tr><td>Özellik ${i + 1}</td><td data-test="uzun">${uzun(`g${i}`, 3)}</td></tr>`).join('')}</tbody></table>
      <figure data-test="sekil"><div style="height:90mm;background:#ccd"></div><figcaption>Şekil 1. Örnek panel</figcaption></figure></div>`
  },
  {
    ad: 'kisa-tablo-tasinir',
    aciklama: 'sayfa sonunda sığmayan kısa tablo eskisi gibi bütün olarak sonraki sayfaya geçer',
    html: `<div data-test="dolgu" style="height:860px">Sayfayı dolduran blok</div><h3 data-keep>Kısa tablo</h3><table class="t kv"><tbody>${[0, 1, 2, 3, 4, 5].map(kisaSatir).join('')}</tbody></table>`,
    butun: true
  }
];

const sunucu = await saltOkunurSunucu(APP_ROOT, APP_ROOT, { '/__sayfalama.html': () => SAYFA });
const tr = await tarayiciAc();
let hata = 0;
const yaz = (ok, s) => { console.log(`${ok ? '  ✓' : '  ✗'} ${s}`); if (!ok) hata += 1; };
try {
  await tr.ac(`http://127.0.0.1:${sunucu.port}/__sayfalama.html`, '!!(window.RaLayout && document.fonts.status === "loaded")');
  await tr.js(TASMA_OLC);
  for (const v of VAKALAR) {
    console.log(`${v.ad}: ${v.aciklama}`);
    const r = await tr.js(`(() => {
      const html = ${JSON.stringify(v.html)};
      const norm = (s) => s.replace(/\\s+/g, ' ').trim();
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const once = {};
      tpl.content.querySelectorAll('[data-test]').forEach((n) => { (once[n.dataset.test] = once[n.dataset.test] || []).push(norm(n.textContent)); });
      const stage = document.getElementById('stage');
      stage.replaceChildren();
      const makePage = () => { const el = document.createElement('section'); el.className = 'page'; el.innerHTML = '<header class="lh"></header><div class="body"></div><footer class="lf"></footer>'; return { el, body: el.querySelector('.body') }; };
      const pages = RaLayout.paginate(stage, [{ html }], makePage);
      pages.forEach((p, i) => { p.el.dataset.page = String(i + 1); });
      const olcum = window.__tasmaOlc(stage);
      // Bölünen öğeler sırasıyla birleşince ilk metni vermeli (devam parçaları aynı data-test'i taşır)
      const sonra = {};
      stage.querySelectorAll('[data-test]').forEach((n) => { if (!n.parentElement.closest('[data-test="' + n.dataset.test + '"]')) (sonra[n.dataset.test] = sonra[n.dataset.test] || []).push(n.textContent); });
      const metin = Object.keys(once).map((k) => {
        const a = once[k].join(' ');
        const parcalar = sonra[k] || [];
        // Birden çok ayrı öğe (kısa satırlar): parça sayısı aynı olmalı; tek öğe bölündüyse parçalar birleşir
        const b = once[k].length > 1 ? parcalar.map(norm).join(' ') : norm(parcalar.join(''));
        return { k, ok: a === b, once: once[k].length, sonra: parcalar.length, fark: a === b ? '' : (a.slice(0, 80) + ' ≠ ' + b.slice(0, 80)) };
      });
      const sayfaBasina = pages.map((p) => ({
        devam: p.el.querySelectorAll('[data-cont]').length,
        kisaDevam: p.el.querySelectorAll('[data-cont][data-test="kisa"], tr[data-cont] [data-test="kisa"]').length,
        baslik: p.el.querySelectorAll('thead').length,
        tablo: p.el.querySelectorAll('table').length,
        etiket: [...p.el.querySelectorAll('tr[data-cont] > td:first-child')].map((td) => norm(td.textContent))
      }));
      return { sayfa: pages.length, tasma: olcum.tasma, metin, sayfaBasina, kimlik: [...stage.querySelectorAll('[id]')].map((n) => n.id) };
    })()`);
    yaz(r.tasma.length === 0, `${r.sayfa} sayfa, taşma / gizlenen metin yok${r.tasma.length ? `: ${JSON.stringify(r.tasma).slice(0, 300)}` : ''}`);
    r.metin.forEach((m) => yaz(m.ok, `"${m.k}" metni eksiksiz (${m.once} öğe → ${m.sonra} parça)${m.fark ? `: ${m.fark}` : ''}`));
    const devam = r.sayfaBasina.reduce((s, p) => s + p.devam, 0);
    if (v.butun) yaz(devam === 0 && r.sayfa === 2, `bölünmedi, bütün olarak 2. sayfada (devam öğesi ${devam})`);
    else yaz(devam > 0 && r.sayfa > 1, `sayfalara bölündü (${devam} devam öğesi)`);
    yaz(r.sayfaBasina.every((p) => p.kisaDevam === 0), 'kısa satırlar bölünmedi');
    if (v.baslik) yaz(r.sayfaBasina.every((p) => p.tablo === 0 || p.baslik === p.tablo), 'tablonun bulunduğu her sayfada başlık satırı var');
    if (v.uzunSatir) {
      const etiketler = r.sayfaBasina.flatMap((p) => p.etiket);
      yaz(etiketler.length > 0 && etiketler.every((e) => e && e === etiketler[0]), `uzun satırın başlığı devamında tekrar ediyor (${etiketler.length} kez: ${etiketler[0] || '—'})`);
    }
    yaz(new Set(r.kimlik).size === r.kimlik.length, 'yinelenen kimlik (id) yok');
    if (outDir) {
      await tr.js("(() => { const s = document.getElementById('stage'); s.style.cssText = 'position:absolute;left:0;top:0;display:flex;flex-direction:column;gap:10px;background:#888'; return 1; })()");
      for (let i = 1; i <= r.sayfa; i += 1) {
        const kutu = await tr.js(`(() => { const b = document.querySelectorAll('#stage > .page')[${i - 1}].getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, width: b.width, height: b.height }; })()`);
        await tr.goruntu(path.join(outDir, `${v.ad}-${i}.png`), kutu);
      }
      await tr.js("(() => { document.getElementById('stage').style.cssText = ''; return 1; })()");
    }
  }
  if (tr.hatalar.length) yaz(false, `sayfa hataları: ${tr.hatalar.join(' | ')}`);
  if (sunucu.reddedilen.length) yaz(false, `yazma isteği: ${sunucu.reddedilen.join(', ')}`);
} finally {
  tr.kapat();
  sunucu.kapat();
}
console.log(hata ? `\n${hata} denetim başarısız` : '\nBütün denetimler geçti');
process.exit(hata ? 1 : 0);
