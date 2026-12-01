/* IEC 81346 tablosu: kod listesinin "Kural (program)" sütunundan ortak/iec81346.js içindeki TABLO'yu yazar.
   Kod listesi gizli veri deposundadır (docx-veri/ppx/ML/IEC81346-oneri/kod-listesi.csv; ML kodu, depo / banyo tanıtımı,
   n sütunları, kural). Kural biçimi: pompa:<tank no>:<ek> · tank:<tank no>:<ek> · banyo:<tank no>:<ek> · yer:<ek> ·
   sira:<GL|HQ>:<yuva>:<ek> · termik:<tank no> · sabit:<tanıtım> · yok (yer tutucu: ML kodu yazılır).
   Kullanım: node tools/iec-tablo.mjs <kod-listesi.csv> */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kaynak = process.argv[2];
if (!kaynak) {
  console.error('Kullanım: node tools/iec-tablo.mjs <kod-listesi.csv>');
  process.exit(2);
}
const satirlar = fs.readFileSync(kaynak, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
const baslik = satirlar[0].split(';');
const iKod = baslik.indexOf('ML kodu');
const iKural = baslik.findIndex((b) => /^Kural/.test(b));
if (iKod < 0 || iKural < 0) {
  console.error('Kod listesinde "ML kodu" ya da "Kural (program)" sütunu yok');
  process.exit(1);
}
const tablo = {};
const sayac = {};
for (const s of satirlar.slice(1)) {
  const h = s.split(';');
  const kod = String(h[iKod] || '').trim().toUpperCase();
  const k = String(h[iKural] || '').trim();
  if (!kod || !k || k === 'yok' || tablo[kod]) continue;
  const [tur, ...p] = k.split(':');
  let deger;
  if (tur === 'pompa' || tur === 'tank' || tur === 'banyo') deger = [tur, Number(p[0]), p.slice(1).join(':')];
  else if (tur === 'yer') deger = [tur, p.join(':')];
  else if (tur === 'sira') deger = [tur, p[0], Number(p[1]), p.slice(2).join(':')];
  else if (tur === 'termik') deger = [tur, Number(p[0])];
  else if (tur === 'sabit') deger = [tur, p.join(':')];
  else throw new Error(`${kod}: tanınmayan kural ${k}`);
  if (deger.some((x) => typeof x === 'number' && !Number.isFinite(x))) throw new Error(`${kod}: kuralda sayı yok: ${k}`);
  tablo[kod] = deger;
  sayac[tur] = (sayac[tur] || 0) + 1;
}
const satir = Object.keys(tablo).sort((a, b) => a.localeCompare(b, 'tr', { numeric: true })).map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(tablo[k])}`);
const dosya = path.join(KOK, 'ortak', 'iec81346.js');
const metin = fs.readFileSync(dosya, 'utf8');
const bas = metin.indexOf('  const TABLO = ');
const son = metin.indexOf('  /* TABLO SONU */');
if (bas < 0 || son < 0) throw new Error('ortak/iec81346.js içinde TABLO yeri bulunamadı');
fs.writeFileSync(dosya, `${metin.slice(0, bas)}  const TABLO = {\n${satir.join(',\n')}\n  };\n${metin.slice(son)}`);
console.log(`ortak/iec81346.js: ${Object.keys(tablo).length} kod (${Object.entries(sayac).map(([t, n]) => `${t} ${n}`).join(', ')})`);
