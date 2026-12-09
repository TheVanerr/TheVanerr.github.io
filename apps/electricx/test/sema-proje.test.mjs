/* Şema projeleri (SEMA/uygulama/proje-kayit.js): klasör adı, kaynak ve çıktı yazma, sürümler, budama.
   Bellekte dosya deposuyla (yerel-yetenek.js'in "projeler" yeteneğinin arayüzü). Genel adlar; docx-veri'ye dokunmaz.
   Çalıştırma (apps/electricx): node --test test/sema-proje.test.mjs */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(KOK, 'SEMA', 'uygulama', 'proje-kayit.js'), 'utf8'));
const P = globalThis.ProjeKayit;

/** Bellekte proje deposu: yol → bayt */
function bellekDepo() {
  const m = new Map();
  const enc = new TextEncoder();
  return {
    m,
    async list(onek) { return [...m].filter(([k]) => k.startsWith(onek || '')).map(([k, v]) => ({ path: k, size: v.length })); },
    async read(y) { return m.has(y) ? m.get(y) : null; },
    async readJson(y) { return m.has(y) ? JSON.parse(new TextDecoder().decode(m.get(y))) : null; },
    async write(y, b) { m.set(y, b); },
    async writeJson(y, v) { m.set(y, enc.encode(JSON.stringify(v))); },
    async remove(y) { let n = 0; for (const k of [...m.keys()]) if (k === y || k.startsWith(`${y}/`)) { m.delete(k); n += 1; } return n; }
  };
}

const bayt = (s) => new TextEncoder().encode(s);
const cikti = (s, diller = ['EN', 'DE']) => ({
  diller, ayri: diller.length > 1, sayfa: 10,
  dosyalar: diller.map((d) => ({ ad: `makine1 ELECTRICAL SCHEMATIC (${d}).pdf`, bayt: bayt(`%PDF ${s} ${d}`) }))
});
const TAS = { kapak: 'A', guvenlik: 'A', kablo: 'A' };

test('klasör adı: uzantı ve belge türü eki düşer, seri tek projeyle eşleşir, geçersiz karakter temizlenir', () => {
  assert.equal(P.sade('1234567-FIRMA-MAKINE 1 ELECTRICAL SCHEMATIC.pdf'), '1234567-FIRMA-MAKINE 1');
  assert.equal(P.sade('1234567-FIRMA-MAKINE 1 (FINAL).pdf'), '1234567-FIRMA-MAKINE 1');
  assert.equal(P.sade('ornek ELEKTRİK DİAGRAMI.pdf'), 'ornek');
  assert.equal(P.sade('a:b?c.pdf'), 'a-b-c');
  assert.equal(P.sade('.pdf'), 'Adsız şema');
  assert.deepEqual(P.adCoz('1234567-FIRMA-MAKINE 1'), { seri: '1234567', firma: 'FIRMA', model: 'MAKINE 1' });
  assert.deepEqual(P.adCoz('ornek-a'), { seri: '', firma: '', model: '' });
  const mevcut = [{ klasor: '1234567-FIRMA-MAKINE 1', seri: '1234567' }];
  assert.equal(P.klasorAdi('TASLAK MAKINE 1 FIRMA- 1234567.pdf', mevcut), '1234567-FIRMA-MAKINE 1');
  assert.equal(P.klasorAdi('7654321-FIRMA-MAKINE 2.pdf', mevcut), '7654321-FIRMA-MAKINE 2');
  // Aynı seride iki proje: eşleşme kendi adıyla
  const iki = mevcut.concat([{ klasor: '1234567-FIRMA-MAKINE 1B', seri: '1234567' }]);
  assert.equal(P.klasorAdi('1234567-FIRMA-MAKINE 1B.pdf', iki), '1234567-FIRMA-MAKINE 1B');
  assert.equal(P.klasorAdi('taslak 1234567.pdf', iki), 'taslak 1234567');
  assert.match(P.damga('2026-01-02T03:04:05Z'), /^2026-01-0[12] \d{2}\.04\.05$/);
});

test('firma kodu: yeni klasörde firma koda iner (büyük harf, Türkçe harfsiz, yalnız harf-rakam, en çok 6); eski adlar bulunur', async () => {
  assert.equal(P.firmaKodu('ORNEKFIRMA GmbH'), 'ORNEKF');
  assert.equal(P.firmaKodu('ORNEKF.GMBH'), 'ORNEKF');
  assert.equal(P.firmaKodu('Örnekçi'), 'ORNEKC');
  assert.equal(P.firmaKodu('çiğdem'), 'CIGDEM');
  assert.equal(P.firmaKodu('Öz Şahin'), 'OZSAHI');
  assert.equal(P.firmaKodu('ırmak'), 'IRMAK');
  assert.equal(P.firmaKodu(''), '');
  assert.equal(P.kodla('1234567 - Örnek Firma GmbH - MAKINE  1'), '1234567-ORNEKF-MAKINE 1');
  assert.equal(P.kodla('ornek-a'), 'ornek-a', 'başka biçimdeki ad olduğu gibi');
  assert.equal(P.klasorAdi('1234567-Örnek Firma-MAKINE 1 ELECTRICAL SCHEMATIC.pdf', []), '1234567-ORNEKF-MAKINE 1');
  // Eski adlı proje: seri tek projeyle eşleşir; aynı seride birden çok projede eski yazımı da kodlusu da bulunur
  const eski = [{ klasor: '1234567-ORNEKFIRMA-MAKINE 1', seri: '1234567' }];
  assert.equal(P.klasorAdi('1234567-ORNEKFIRMA-MAKINE 1.pdf', eski), '1234567-ORNEKFIRMA-MAKINE 1');
  const iki = eski.concat([{ klasor: '1234567-ORNEKF-MAKINE 2', seri: '1234567' }]);
  assert.equal(P.klasorAdi('1234567-ORNEKFIRMA-MAKINE 1.pdf', iki), '1234567-ORNEKFIRMA-MAKINE 1');
  assert.equal(P.klasorAdi('1234567-ORNEKFIRMA-MAKINE 2.pdf', iki), '1234567-ORNEKF-MAKINE 2');
  assert.equal(P.klasorAdi('1234567-ORNEKFIRMA-MAKINE 3.pdf', iki), '1234567-ORNEKF-MAKINE 3');
  // Kaynak bırakılınca kurulan proje kodlu adla, kayıttaki firma da kod
  const d = bellekDepo();
  const r = await P.kaynakKoy({ depo: d, ad: '7654321-Örnek Firma GmbH-MAKINE 2 ELECTRICAL SCHEMATIC.pdf', bayt: bayt('%PDF k'), ayar: { ad: 'makine2', tarih: '2026-01-02', diller: ['EN'], tasarim: TAS } });
  assert.equal(r.klasor, '7654321-ORNEKF-MAKINE 2');
  assert.equal((await d.readJson('7654321-ORNEKF-MAKINE 2/proje.json')).firma, 'ORNEKF');
});

test('firma kodu: ortak/ex-aktar.js (KUTU, ETIKET) ile SEMA kopyası aynı', () => {
  const A = createRequire(import.meta.url)('../ortak/ex-aktar.js');
  for (const s of ['ORNEKFIRMA GmbH', 'ORNEKF.GMBH', 'Örnekçi', 'Öz Şahin', 'ırmak', 'Âlîûs', '', 'A1 B2']) assert.equal(A.firmaKodu(s), P.firmaKodu(s), s);
  assert.equal(A.makineAdiKodla('1234567 - Örnek Firma GmbH - MAKINE  1'), '1234567-ORNEKF-MAKINE 1');
  assert.equal(A.makineAdiKodla('1234567-ORNEKF-MAKINE 1'), '1234567-ORNEKF-MAKINE 1');
  assert.equal(A.makineAdiKodla('Yeni proje'), 'Yeni proje');
  assert.equal(A.makineAdiKodla('1234567-&&-MAKINE'), '1234567-&&-MAKINE', 'koddan bir şey kalmazsa ad olduğu gibi');
  const kod = (src) => /const FIRMA_HARF[\s\S]*?\n {2}\}\n/.exec(src.replace(/\r\n/g, '\n'))[0].replace(/"/g, "'");
  assert.equal(kod(fs.readFileSync(path.join(KOK, 'ortak', 'ex-aktar.js'), 'utf8')), kod(fs.readFileSync(path.join(KOK, 'SEMA', 'uygulama', 'proje-kayit.js'), 'utf8')));
});

test('kaynak: proje kurulur, aynı kaynak ve ayar yeniden yazılmaz, aynı içerik başka adla aynı projeye gider', async () => {
  const d = bellekDepo();
  const r = await P.kaynakKoy({ depo: d, ad: '1234567-FIRMA-MAKINE 1 ELECTRICAL SCHEMATIC.pdf', bayt: bayt('%PDF v1'), ayar: { ad: 'makine1', tarih: '2026-01-02', diller: ['EN'], tasarim: TAS } });
  assert.equal(r.klasor, '1234567-FIRMA-MAKINE 1');
  assert.equal(r.yeni, true);
  assert.deepEqual([...d.m.keys()].sort(), ['1234567-FIRMA-MAKINE 1/kaynak/1234567-FIRMA-MAKINE 1 ELECTRICAL SCHEMATIC.pdf', '1234567-FIRMA-MAKINE 1/proje.json']);
  const p = await d.readJson('1234567-FIRMA-MAKINE 1/proje.json');
  assert.deepEqual([p.seri, p.firma, p.model], ['1234567', 'FIRMA', 'MAKINE 1']);
  assert.equal(p.kaynak.sha, await P.sha256(bayt('%PDF v1')));
  assert.deepEqual(p.ayar, { ad: 'makine1', tarih: '2026-01-02', diller: ['EN'], tasarim: TAS, ayri: false });
  const json = d.m.get('1234567-FIRMA-MAKINE 1/proje.json');
  const r2 = await P.kaynakKoy({ depo: d, ad: 'baska ad.pdf', bayt: bayt('%PDF v1'), ayar: { ad: 'makine1', tarih: '2026-01-02', diller: ['EN'], tasarim: TAS } });
  assert.equal(r2.klasor, '1234567-FIRMA-MAKINE 1');
  assert.equal(r2.kaynakYeni, false);
  assert.equal(d.m.get('1234567-FIRMA-MAKINE 1/proje.json'), json, 'değişen yok, yazılmadı');
  assert.equal(d.m.size, 2);
  const l = await P.listele(d);
  assert.deepEqual(l.map((x) => x.klasor), ['1234567-FIRMA-MAKINE 1']);
});

test('çıktı: projeye yazılır, aynısı yeniden yazılmaz, yenisi gelince öncekiler ve eski kaynak sürümlere; en eskiler budanır', async () => {
  const d = bellekDepo();
  const k = '1234567-FIRMA-MAKINE 1';
  const sec = (s, kaynak = 'v1') => ({ depo: d, kaynakAdi: `${k}.pdf`, kaynakBayt: bayt(`%PDF ${kaynak}`), ad: 'makine1', tarih: '2026-01-02', tasarim: TAS, cikti: cikti(s) });
  const p1 = await P.ciktiKoy(sec('a'));
  assert.equal(p1.klasor, k);
  assert.deepEqual(p1.yazilan.sort(), [`${k}/makine1 ELECTRICAL SCHEMATIC (DE).pdf`, `${k}/makine1 ELECTRICAL SCHEMATIC (EN).pdf`]);
  assert.deepEqual(p1.ciktilar.map((c) => c.ad), ['makine1 ELECTRICAL SCHEMATIC (EN).pdf', 'makine1 ELECTRICAL SCHEMATIC (DE).pdf']);
  assert.equal(p1.ayar.ayri, true);
  assert.equal(P.ayriMi(p1), true);
  const once = new Map(d.m);
  const p2 = await P.ciktiKoy(sec('a'));
  assert.equal(p2.ayni, true);
  assert.deepEqual([...d.m.keys()].sort(), [...once.keys()].sort());

  await new Promise((r) => setTimeout(r, 1100)); // sürüm damgası saniyelik
  const p3 = await P.ciktiKoy(sec('b', 'v2'));
  assert.equal(p3.ayni, false);
  const f = await P.dosyalar(d, k);
  assert.deepEqual(f.kaynaklar.map((x) => x.ad), [`${k}.pdf`]);
  assert.equal(new TextDecoder().decode(await P.kaynakOku(d, p3)), '%PDF v2');
  assert.equal(f.surumler.length, 1);
  assert.deepEqual(f.surumler[0].dosyalar.map((x) => [x.ad, x.kaynak]).sort(), [[`${k}.pdf`, true], ['makine1 ELECTRICAL SCHEMATIC (DE).pdf', false], ['makine1 ELECTRICAL SCHEMATIC (EN).pdf', false]]);
  assert.equal(new TextDecoder().decode(await d.read(f.ciktilar.find((x) => x.ad.includes('(EN)')).yol)), '%PDF b EN');

  // Her yeni çıktı bir sürüm bırakır; SURUM_SAYISI kadarı kalır
  for (let i = 0; i < P.SURUM_SAYISI + 1; i += 1) {
    await new Promise((r) => setTimeout(r, 1010));
    await P.ciktiKoy(sec(`c${i}`, 'v2'));
  }
  const g = await P.dosyalar(d, k);
  assert.equal(g.surumler.length, P.SURUM_SAYISI);
  assert.ok(!g.surumler.some((s) => s.dosyalar.some((x) => x.kaynak)), 'v1 kaynağını taşıyan en eski sürüm budandı');

  // Proje silinince bütün dosyaları gider
  await P.sil(d, k);
  assert.equal(d.m.size, 0);
  assert.deepEqual(await P.listele(d), []);
});

test('proje.json olmayan klasör (elle konmuş çıktılar) dosyalarından okunur', async () => {
  const d = bellekDepo();
  await d.write('1234567-FIRMA-MAKINE 1/makine1 (EN).pdf', bayt('%PDF'));
  const [p] = await P.listele(d);
  assert.equal(p.klasor, '1234567-FIRMA-MAKINE 1');
  assert.equal(p.kaynak, null);
  assert.deepEqual(p.ciktilar.map((c) => c.ad), ['makine1 (EN).pdf']);
});
