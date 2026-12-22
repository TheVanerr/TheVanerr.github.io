/* Ortak kod: birden çok uygulamanın kullandığı kodun TEK kaynağı ortak-kod/ klasöründedir; uygulamalardaki dosyalar
   (ya da dosyadaki işaretli blok) buradan üretilir. Böylece bir hata bir kez düzeltilir.
     node araclar/ortak-yaz.mjs             kaynaktan bütün hedefleri yazar (yalnız değişen dosyaya dokunur)
     node araclar/ortak-yaz.mjs --denetle   yazmaz; hedefi kaynağından farklı olan dosyaları söyler (yayın testinde çalışır)
   Neden kopya: uygulamalar ayrı ayrı da açılır (P&PX kendi adresinden, LayoutX masaüstünden, DocumentX önizlemesi) ve kendi
   çevrimdışı listeleri vardır; ortak bir dosyaya bağlanmak bu yolların hepsini değiştirirdi. Üretilen dosya elle değiştirilmez.

   ortak-kod/<konu>/uretim.mjs  → export default (oku, { blokYaz, blokOku, baslik, js }) => [hedef…]
     oku(ad)                     konunun klasöründeki kaynak dosyanın metni (LF)
     blokYaz(metin, ad, yeni)    kaynaktaki işaretli bloğu (ör. AYAR) uygulamanın değerleriyle değiştirir
     blokOku(metin, ad)          işaretli bloğun içi (başka dosyaya yalnız o parça gidecekse)
     baslik(kaynak)              tamamı üretilen dosyanın ilk satırı (kaynağını söyler)
     js(değer)                   değerin JavaScript yazımı
     { hedef, metin }            dosyanın tamamı üretilir
     { hedef, blok, metin }      dosyada "<blok> ▼" ile "<blok> ▲" satırları arası üretilir (işaret satırları yerinde kalır) */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KAYNAK = path.join(KOK, 'ortak-kod');
const lf = (t) => t.replace(/\r\n/g, '\n');

/** "<ad> ▼" ve "<ad> ▲" işaretlerinin satırları: [satırlar, baş, son] */
function isaretler(metin, ad, dosya) {
  const satir = metin.split('\n');
  const bul = (ok) => satir.map((s, i) => (s.includes(`${ad} ${ok}`) ? i : -1)).filter((i) => i >= 0);
  const [bas, son] = [bul('▼'), bul('▲')];
  if (bas.length !== 1 || son.length !== 1 || son[0] < bas[0]) throw new Error(`${dosya}: "${ad} ▼ … ▲" işaretleri bir kez ve sırayla olmalı`);
  return [satir, bas[0], son[0]];
}

/** Dosyadaki "<ad> ▼" … "<ad> ▲" satırlarının arasını değiştirir (işaret satırları kalır) */
export function blokYaz(eski, ad, metin, dosya = '') {
  const [satir, bas, son] = isaretler(eski, ad, dosya);
  return [...satir.slice(0, bas + 1), ...metin.replace(/\n$/, '').split('\n'), ...satir.slice(son)].join('\n');
}

/** "<ad> ▼" … "<ad> ▲" satırlarının arası */
export function blokOku(metin, ad, dosya = '') {
  const [satir, bas, son] = isaretler(metin, ad, dosya);
  return satir.slice(bas + 1, son).join('\n');
}

/** Değer → JavaScript yazımı (kaynağın üslubuyla: tek tırnak, tırnaksız alan adı) */
export function js(v) {
  if (Array.isArray(v)) return `[${v.map(js).join(', ')}]`;
  if (v && typeof v === 'object') {
    const alan = Object.entries(v).map(([k, d]) => `${/^[a-z]\w*$/i.test(k) ? k : js(k)}: ${js(d)}`);
    return alan.length ? `{ ${alan.join(', ')} }` : '{}';
  }
  return typeof v === 'string' ? `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'` : String(v);
}

/** Tamamı üretilen dosyanın ilk satırı */
const baslik = (kaynak) => `/* ÜRETİLİR, elle değiştirmeyin: kaynak ortak-kod/${kaynak}, yazmak için node araclar/ortak-yaz.mjs */\n`;

/** Bütün konuların hedefleri: [{ konu, hedef, yer, eski, yeni, crlf }] (eski: dosya yoksa null) */
export async function hedefler() {
  const out = [];
  const gorulen = new Set();
  for (const konu of fs.readdirSync(KAYNAK, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    const uretim = path.join(KAYNAK, konu, 'uretim.mjs');
    if (!fs.existsSync(uretim)) continue;
    const oku = (ad) => lf(fs.readFileSync(path.join(KAYNAK, konu, ad), 'utf8'));
    for (const h of (await import(pathToFileURL(uretim).href)).default(oku, { blokYaz, blokOku, baslik, js })) {
      const yer = path.join(KOK, h.hedef);
      const kimlik = `${h.hedef}#${h.blok || ''}`;
      if (gorulen.has(kimlik)) throw new Error(`${kimlik}: iki kez üretiliyor`);
      gorulen.add(kimlik);
      const once = out.find((x) => x.hedef === h.hedef); // aynı dosyada birden çok blok olabilir
      if (once && (!h.blok || !once.bloklu)) throw new Error(`${h.hedef}: hem dosya hem blok olarak üretiliyor`);
      const ham = once || !fs.existsSync(yer) ? null : fs.readFileSync(yer, 'utf8');
      const eski = once ? once.yeni : ham === null ? null : lf(ham);
      if (h.blok && eski === null) throw new Error(`${h.hedef}: dosya yok (blok ${h.blok})`);
      const yeni = h.blok ? blokYaz(eski, h.blok, lf(h.metin), h.hedef) : lf(h.metin);
      if (once) once.yeni = yeni;
      else out.push({ konu, hedef: h.hedef, yer, eski, yeni, bloklu: !!h.blok, crlf: ham !== null && ham.includes('\r\n') });
    }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const liste = await hedefler();
  const farkli = liste.filter((h) => h.eski !== h.yeni);
  if (process.argv.includes('--denetle')) {
    if (farkli.length) {
      console.error(`Kaynağından farklı ortak kod (elle değiştirilmiş ya da üretilmemiş):\n${farkli.map((h) => `  ${h.hedef}  ← ortak-kod/${h.konu}/`).join('\n')}\nDeğişikliği ortak-kod/ içinde yapıp "node araclar/ortak-yaz.mjs" çalıştırın.`);
      process.exit(1);
    }
    console.log(`Ortak kod: ${liste.length} hedef kaynağıyla aynı.`);
  } else {
    for (const h of farkli) {
      fs.mkdirSync(path.dirname(h.yer), { recursive: true });
      fs.writeFileSync(h.yer, h.crlf ? h.yeni.replace(/\n/g, '\r\n') : h.yeni);
      console.log(`yazıldı  ${h.hedef}`);
    }
    console.log(`Ortak kod: ${liste.length} hedef, ${farkli.length} yazıldı.`);
  }
}
