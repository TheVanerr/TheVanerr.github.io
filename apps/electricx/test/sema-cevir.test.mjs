/* Şema çevir koy (SEMA/araclar/cevir.mjs): uygulamanın koduyla Node'da çeviri, eksik terim denetimi, arşive yazma.
   Genel örnek PDF (pdf-lib ile burada üretilir) ve geçici veri klasörüyle çalışır; docx-veri'ye dokunmaz.
   Çalıştırma (apps/electricx): node --test test/sema-cevir.test.mjs */

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { argumanlar } from '../SEMA/araclar/cevir.mjs';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARAC = path.join(KOK, 'SEMA', 'araclar', 'cevir.mjs');
const { PDFDocument, StandardFonts, rgb } = createRequire(import.meta.url)('../SEMA/uygulama/pdf-lib.min.js');

const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'sema-cevir-'));
after(() => fs.rmSync(gecici, { recursive: true, force: true }));

/** İki sayfalık örnek şema: kütüphanede olan iki etiket, birinci sayfada kütüphanede olmayan bir etiket */
async function ornekPdf(dosya) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 2; i += 1) {
    const s = d.addPage([842, 595]);
    s.drawLine({ start: { x: 40, y: 300 }, end: { x: 800, y: 300 }, thickness: 0.5, color: rgb(0, 0, 0) });
    s.drawText('ACIL STOP', { x: 100, y: 400, size: 8, font: f });
    s.drawText('DURULAMA POMPASI', { x: 300, y: 400, size: 8, font: f });
    s.drawText(i ? 'FAN' : 'ORNEK BILINMEYEN ETIKET', { x: 500, y: 400, size: 8, font: f });
    s.drawText(`-K${i + 1}`, { x: 100, y: 200, size: 8, font: f });
  }
  fs.writeFileSync(dosya, await d.save());
  return dosya;
}

/** Boş veri klasörü (docx-veri düzeni): electricx/SEMA */
function veriKlasoru(ad) {
  const v = path.join(gecici, ad);
  fs.mkdirSync(path.join(v, 'electricx', 'SEMA', 'hafiza'), { recursive: true });
  return v;
}

/** Klasördeki dosyalar: göreli yol → içeriğin SHA-256'sı */
function dosyalar(kok) {
  const o = {};
  (function gez(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const t = path.join(d, e.name);
      if (e.isDirectory()) gez(t);
      else o[path.relative(kok, t).split(path.sep).join('/')] = crypto.createHash('sha256').update(fs.readFileSync(t)).digest('hex');
    }
  })(kok);
  return o;
}

const yeniler = (once, sonra) => Object.keys(sonra).filter((k) => !(k in once)).sort();
const json = (v, yol) => JSON.parse(fs.readFileSync(path.join(v, 'electricx', ...yol.split('/')), 'utf8'));

/** Aracı ayrı süreçte çalıştırır (uygulama süreç başına bir veri klasörüne bağlanır). Dönüş: {kod, ozet, hata} */
function calistir(veri, ...arg) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && k !== 'DOCX_VERI'));
  return new Promise((tamam) => {
    execFile(process.execPath, [ARAC, ...arg, '--veri', veri, '--json'], { env, encoding: 'utf8', maxBuffer: 1 << 26 }, (h, cikti, hata) => {
      let ozet = null;
      try { ozet = JSON.parse(cikti); } catch { /* hata çıktısı */ }
      tamam({ kod: h ? h.code : 0, ozet, hata });
    });
  });
}

const PDF = await ornekPdf(path.join(gecici, 'ornek-a.pdf'));
const TARIH = '2026-01-02';

test('argümanlar: varsayılan EN, DE ayrı PDF; seçenekler; bilinmeyen seçenek hata', () => {
  assert.deepEqual(argumanlar(['a.pdf']), { dil: ['EN', 'DE'], tek: false, koy: false, yineDe: false, json: false, pdf: 'a.pdf' });
  const a = argumanlar(['--dil', 'en', '--tek', 'a.pdf', '--koy', '--yine-de', '--ad', 'makine1', '--tarih', TARIH, '--tasarim', 'b,a,c']);
  assert.deepEqual([a.dil, a.tek, a.koy, a.yineDe, a.ad, a.tarih, a.tasarim], [['EN'], true, true, true, 'makine1', TARIH, ['B', 'A', 'C']]);
  assert.throws(() => argumanlar(['--bilinmeyen']), /bilinmeyen seçenek/);
  assert.throws(() => argumanlar(['a.pdf', 'b.pdf']), /fazla argüman/);
  assert.throws(() => argumanlar(['a.pdf', '--tarih']), /değer yok/);
});

test('deneme (--koy yok): çevirir, eksik terimi listeler, veri klasörüne hiçbir şey yazmaz', async () => {
  const veri = veriKlasoru('deneme');
  const once = dosyalar(veri);
  const cikis = path.join(gecici, 'cikis');
  const r = await calistir(veri, PDF, '--tarih', TARIH, '--cikis', cikis);
  assert.equal(r.kod, 0, r.hata);
  const o = r.ozet;
  assert.equal(o.kaynak.sayfa, 2);
  assert.deepEqual(o.ayar.diller, ['EN', 'DE']);
  assert.equal(o.ayar.ayri, true);
  assert.equal(o.ayar.kapak, 'ornek-a ELECTRICAL SCHEMATIC');
  assert.deepEqual(o.eksikler.map((e) => [e.sablon, e.diller, e.sayfalar]), [['ORNEK BILINMEYEN ETIKET', ['EN', 'DE'], [1]]]);
  assert.deepEqual(o.diller.map((d) => [d.dil, d.eksik]), [['EN', 1], ['DE', 1]]);
  // Her dilde kapak, Safety Regulations, Cable Color Coding ve iki şema sayfası
  assert.deepEqual(o.ciktilar.map((c) => [c.ad, c.sayfa]), [['ornek-a ELECTRICAL SCHEMATIC (EN).pdf', 5], ['ornek-a ELECTRICAL SCHEMATIC (DE).pdf', 5]]);
  for (const c of o.ciktilar) {
    const d = await PDFDocument.load(fs.readFileSync(path.join(cikis, c.ad)));
    assert.equal(d.getPageCount(), 5);
  }
  assert.equal(o.arsiv.yazildi, false);
  assert.deepEqual(dosyalar(veri), once);
});

test('--koy, eksik terim varken: çıkış kodu 2, arşive yazılmaz', async () => {
  const veri = veriKlasoru('eksik');
  const once = dosyalar(veri);
  const r = await calistir(veri, PDF, '--tarih', TARIH, '--koy');
  assert.equal(r.kod, 2, r.hata);
  assert.equal(r.ozet.arsiv.yazildi, false);
  assert.match(r.ozet.arsiv.neden, /1 terim kütüphanede yok/);
  assert.deepEqual(dosyalar(veri), once);
});

test('--koy: eksik terim kullanıcı hafızasına eklenince arşive uygulamanın biçiminde yazar; aynı kaynak bir kez saklanır', async () => {
  const veri = veriKlasoru('koy');
  // Uygulamanın Eksik listesinden yazılmış gibi (SEMA/hafiza parçası)
  fs.writeFileSync(path.join(veri, 'electricx', 'SEMA', 'hafiza', 'q00.json'), `${JSON.stringify({
    terimler: { t0000000000000001: { sablon: 'ORNEK BILINMEYEN ETIKET', tur: 'cevir', kaynak: 'elle', tarih: '2026-01-01', EN: 'Sample label', DE: 'Beispieletikett' } }
  }, null, 1)}\n`);
  const once = dosyalar(veri);
  const r = await calistir(veri, PDF, '--tarih', TARIH, '--koy');
  assert.equal(r.kod, 0, r.hata);
  const o = r.ozet;
  assert.deepEqual(o.eksikler, []);
  assert.equal(o.kutuphane.eklenen, 1);
  assert.equal(o.arsiv.yazildi, true);

  const sonra = dosyalar(veri);
  const yeni = yeniler(once, sonra);
  for (const y of Object.keys(once)) assert.equal(sonra[y], once[y], `${y} değişmemeli`);
  assert.equal(yeni.length, 5, yeni.join(', '));
  assert.ok(yeni.every((y) => /^electricx\/SEMA\/(arsiv\/[a-z0-9]+\.json|kaynaklar\/[0-9a-f]{64}\.json|dosyalar\/[a-z0-9]+\.pdf)$/.test(y)), yeni.join(', '));
  assert.deepEqual(o.arsiv.yazilan.slice().sort(), yeni.map((y) => y.replace(/^electricx\//, '')));

  // Arşiv kaydı: Arşiv sekmesinin okuduğu alanlar
  const k = json(veri, o.arsiv.kayit.yol);
  assert.equal(k.kaynakAdi, 'ornek-a.pdf');
  assert.equal(k.kaynakSha, o.kaynak.sha256);
  assert.equal(k.ad, 'ornek-a');
  assert.equal(k.tarih, TARIH);
  assert.deepEqual(k.diller, ['EN', 'DE']);
  assert.equal(k.ayri, true);
  assert.equal(k.sayfa, 10);
  assert.equal(k.kim, 'claude');
  assert.deepEqual(Object.keys(k.tasarim).sort(), ['guvenlik', 'kablo', 'kapak']);
  assert.match(k.olusturma, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(k.ciktilar.map((c) => c.ad), ['ornek-a ELECTRICAL SCHEMATIC (EN).pdf', 'ornek-a ELECTRICAL SCHEMATIC (DE).pdf']);
  for (const c of k.ciktilar) {
    const b = fs.readFileSync(path.join(veri, 'electricx', 'SEMA', 'dosyalar', `${c.id}.pdf`));
    assert.equal(b.length, c.boyut);
    assert.equal((await PDFDocument.load(b)).getPageCount(), 5);
  }
  // Kaynak PDF baytı baytına ve son çeviri ayarı (Yeniden çevir bunu kullanır)
  const kaynakPdf = fs.readFileSync(path.join(veri, 'electricx', 'SEMA', 'dosyalar', `${k.kaynakId}.pdf`));
  assert.ok(kaynakPdf.equals(fs.readFileSync(PDF)));
  const kaynakYolu = `SEMA/kaynaklar/${k.kaynakSha}.json`;
  const ky = json(veri, kaynakYolu);
  assert.equal(ky.id, k.kaynakId);
  assert.equal(ky.ad, 'ornek-a.pdf');
  assert.equal(ky.boyut, kaynakPdf.length);
  assert.deepEqual(ky.ayar, { ad: 'ornek-a', tarih: TARIH, diller: ['EN', 'DE'], tasarim: k.tasarim, ayri: true });

  // İkinci kez: yeni arşiv kaydı ve iki çıktı; kaynak PDF yeniden yüklenmez, ayarı aynı olduğundan kaynak kaydı yazılmaz
  const r2 = await calistir(veri, PDF, '--tarih', TARIH, '--koy');
  assert.equal(r2.kod, 0, r2.hata);
  const son = dosyalar(veri);
  const yeni2 = yeniler(sonra, son);
  assert.equal(yeni2.filter((y) => y.includes('/arsiv/')).length, 1, yeni2.join(', '));
  assert.equal(yeni2.filter((y) => y.includes('/dosyalar/')).length, 2, yeni2.join(', '));
  assert.equal(yeni2.length, 3, yeni2.join(', '));
  assert.equal(son[`electricx/${kaynakYolu}`], sonra[`electricx/${kaynakYolu}`]);
  assert.equal(json(veri, r2.ozet.arsiv.kayit.yol).kaynakId, k.kaynakId);
});

test('--yine-de: eksik terim kaynak dilde kalır, arşive yazılır; --tek: bütün diller tek PDF', async () => {
  const veri = veriKlasoru('yine-de');
  const r = await calistir(veri, PDF, '--tarih', TARIH, '--koy', '--yine-de', '--tek', '--ad', 'makine1');
  assert.equal(r.kod, 0, r.hata);
  assert.equal(r.ozet.eksikler.length, 1);
  assert.deepEqual(r.ozet.ciktilar.map((c) => [c.ad, c.sayfa]), [['makine1 ELECTRICAL SCHEMATIC.pdf', 10]]);
  const k = json(veri, r.ozet.arsiv.kayit.yol);
  assert.equal(k.ayri, false);
  assert.equal(k.ad, 'makine1');
  assert.equal(k.ciktilar.length, 1);
  assert.equal(json(veri, `SEMA/kaynaklar/${k.kaynakSha}.json`).ayar.ayri, false);
});

test('hatalı seçenekler: bilinmeyen dil, bozuk tarih, olmayan PDF çıkış kodu 1', async () => {
  const veri = veriKlasoru('hata');
  const once = dosyalar(veri);
  for (const arg of [[PDF, '--dil', 'XX'], [PDF, '--tarih', '02.01.2026'], [path.join(gecici, 'yok.pdf')]]) {
    const r = await calistir(veri, ...arg, '--koy');
    assert.equal(r.kod, 1, arg.join(' '));
  }
  assert.deepEqual(dosyalar(veri), once);
});
