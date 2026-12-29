/* Bilgisayardaki docx-veri klasöründen makineler ve okuyucu: makine sayfasıyla aynı kurallar (kabuk/makine-cekirdek.js).
   Kullanan: araclar/denetim.mjs, araclar/kilavuz.mjs. Dosyalar yalnız okunur.
   Veri klasörü: --veri <klasör>, DOCX_VERI ortam değişkeni ya da docx'in yanındaki docx-veri. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = require(path.join(ROOT, 'kabuk/makine-cekirdek.js'));

export function veriKlasoru(argv) {
  const i = argv.indexOf('--veri');
  return path.resolve(i >= 0 ? argv[i + 1] : process.env.DOCX_VERI || path.join(ROOT, '..', 'docx-veri'));
}

const UYGULAMALAR = ['bomx', 'ppx', 'rax', 'electricx', 'layoutx', 'warrantyx'];

function dosyalar(kok) {
  const out = [];
  (function gez(d, onek) {
    let girdiler = [];
    try { girdiler = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of girdiler) {
      if (e.name.startsWith('.')) continue;
      const yol = onek ? `${onek}/${e.name}` : e.name;
      if (e.isDirectory()) gez(path.join(d, e.name), yol);
      else out.push(yol);
    }
  })(kok, '');
  return out;
}

function jsonDosyasi(dosya) {
  try { return JSON.parse(fs.readFileSync(dosya, 'utf8').replace(/^﻿/, '')); } catch { return null; }
}

/** Bütün makineler (seri numarasına göre sıralı); belgeleri makine sayfasındakiyle aynı */
export function makineleriBul(VERI) {
  const kayitlar = [];
  for (const u of UYGULAMALAR) {
    for (const yol of dosyalar(path.join(VERI, u))) {
      if (!M.eslestir(u, yol) && !M.seriIcerikGerekir(u, yol)) continue;
      // Makine adı dosyanın içindeyse ya da seri yalnız içindeyse (adı seri numarasız layout) içerik okunur
      const icerik = M.icerikOkunur(u, yol) ? jsonDosyasi(path.join(VERI, u, yol)) : null;
      if (M.eslestir(u, yol, icerik)) kayitlar.push({ uygulama: u, yol, yerel: true, icerik });
    }
  }
  // DocumentX: projects/ altında .yaml dosyası olan klasörler (makine sayfasındaki kural)
  const dxProjeler = path.join(VERI, 'documentx', 'projects');
  if (fs.existsSync(dxProjeler)) {
    for (const e of fs.readdirSync(dxProjeler, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.toLowerCase() === 'backup') continue;
      const yol = `projects/${e.name}/`;
      const yaml = fs.readdirSync(path.join(dxProjeler, e.name)).some((n) => /\.ya?ml$/i.test(n));
      if (yaml && M.eslestir('documentx', yol)) kayitlar.push({ uygulama: 'documentx', yol, yerel: true });
    }
  }
  // Makine kayıtları: docx/makineler/<seri>.json (kimliğin sahibi; belge sayılmaz). Paketlerin tanımı: docx/paketler/<ad>.json
  const { uygulama } = M.KAYIT;
  for (const yol of dosyalar(path.join(VERI, uygulama))) {
    if (M.kayitSerisi(uygulama, yol) || M.paketTanimi(uygulama, yol)) kayitlar.push({ uygulama, yol, yerel: true, icerik: jsonDosyasi(path.join(VERI, uygulama, yol)) });
  }
  return M.topla(kayitlar).sort((a, b) => a.seri.localeCompare(b.seri));
}

/** PDF'in yazıları (elektrik şeması): ELECTRICX'in pdf.js'i Node'da da çalışır */
async function pdfOku(dosya) {
  const klasor = path.join(ROOT, 'apps/electricx/SEMA/uygulama');
  const pdfjs = require(path.join(klasor, 'pdf.min.js'));
  pdfjs.GlobalWorkerOptions.workerSrc = path.join(klasor, 'pdf.worker.min.js');
  return require(path.join(ROOT, 'kabuk/sema-cekirdek.js')).sayfalar(pdfjs, fs.readFileSync(dosya));
}

/** Belge okuyucu (kabuk/denetim-belgeler.js ile aynı arayüz) */
export function okuyucu(VERI) {
  return {
    async oku(b, yol) {
      try { return fs.readFileSync(path.join(VERI, b.uygulama, yol), 'utf8'); } catch { return null; }
    },
    async pdf(b, yol) {
      const dosya = path.join(VERI, b.uygulama, yol);
      return fs.existsSync(dosya) ? pdfOku(dosya) : null;
    },
    async liste(b, klasor) {
      try { return fs.readdirSync(path.join(VERI, b.uygulama, klasor), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name); } catch { return null; }
    }
  };
}
