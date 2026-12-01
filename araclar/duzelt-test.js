/* DOCX tutarlılık denetimi: düzeltme çekirdeğinin testi (kabuk/duzelt-cekirdek.js). Çalıştırma: node araclar/duzelt-test.js
   Örnek makine araclar/ornek-makine.js'te (genel adlar). Asıl sınama: doğru değer seçilir, öneriler uygulanır, makine yeniden
   denetlenir, bulgu kaybolur; öbür satırlar ve dosya biçimi (satır sonları, JSON) değişmez. */
'use strict';

const assert = require('assert');
const path = require('path');
const Z = require(path.join(__dirname, '..', 'kabuk', 'duzelt-cekirdek.js'));
const D = require(path.join(__dirname, '..', 'kabuk', 'denetim-belgeler.js'));
const O = require(path.join(__dirname, 'ornek-makine.js'));

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

/* ─── Metin ve JSON yerleri ─────────────────────────────── */

test('satır aralığı: CRLF ve son satır', () => {
  const t = 'a\r\nbc\r\n\r\nd';
  assert.deepStrictEqual(Z.satirAraligi(t, 1), { bas: 0, son: 1 });
  assert.deepStrictEqual(Z.satirAraligi(t, 2), { bas: 3, son: 5 });
  assert.deepStrictEqual(Z.satirAraligi(t, 3), { bas: 7, son: 7 });
  assert.deepStrictEqual(Z.satirAraligi(t, 4), { bas: 9, son: 10 });
  assert.strictEqual(Z.satirAraligi(t, 5), null);
  assert.strictEqual(Z.satirNo(Z.satirBaslari(t), 4), 2);
});

test('JSON: değerlerin metindeki yeri (iç içe, dizi, kaçışlı metin), bozuk JSON', () => {
  const t = '﻿{\n "a": { "b": [1, "x\\"y", { "c": -2.5e3 }] },\n "d": true\n}\n';
  const yer = (yol) => { const y = Z.jsonYeri(t, yol); return y && t.slice(y.bas, y.son); };
  assert.strictEqual(yer(['a', 'b', 1]), '"x\\"y"');
  assert.strictEqual(yer(['a', 'b', 2, 'c']), '-2.5e3');
  assert.strictEqual(yer(['d']), 'true');
  assert.strictEqual(yer(['a', 'b', 0]), '1');
  assert.strictEqual(yer(['yok']), null);
  assert.strictEqual(Z.jsonTara('{"a": }'), null);
  assert.strictEqual(Z.jsonTara('{"a": 1} x'), null);
});

test('değer bölgesi: md tablo etiketi, "anahtar: değer", HTML etiketleri örtülür; satırın dili', () => {
  const b = (s) => Z.degerBolgesi(s);
  assert.strictEqual(b('| Güç 2 | 25 kW |').trim(), '| 25 kW |');
  assert.strictEqual(b('| en: Power | en: 25 kW |').trim(), '|     25 kW |');
  assert.strictEqual(b('Toplam kurulu güç (kW): 23,55').trim(), '23,55');
  assert.strictEqual(b('- kurulu güç: 25 kW').trim(), '25 kW');
  assert.strictEqual(b('<td class="adet">2</td>').trim(), '2');
  assert.strictEqual(b('| x | y |').length, '| x | y |'.length, 'uzunluk korunur');
  assert.strictEqual(Z.satirDili('| en: Power | en: 25 kW |'), 'en');
  assert.strictEqual(Z.satirDili('@de Leistung (kW): 25'), 'de');
  assert.strictEqual(Z.satirDili('| Güç | 25 kW |'), 'tr');
});

test('yeni değerin yazımı: hedefin birimi, ondalık ayırıcısı, aralığı ve boşluğu korunur', () => {
  const k = (konu, degerler, ham) => ({ olgu: { konu, ham, degerler } });
  const yaz = (konu, satir, olgu, dogru) => {
    const y = Z.degerYerleri(konu, olgu, satir, { yalin: true });
    assert.strictEqual(y.length, 1, `${satir}: tek yer`);
    return Z.yeniYazim(konu, y[0], '', dogru, Z.satirDili(satir));
  };
  const bar = (v) => ({ tur: 'sayi', min: v, max: v });
  assert.strictEqual(yaz('hava', '- basınç: 0,5 MPa', k('hava', [bar(5)]), bar(6)), '0,6 MPa');
  assert.strictEqual(yaz('hava', '| en: Air | en: 0.5 MPa |', k('hava', [bar(5)]), bar(6.5)), '0.65 MPa', 'EN satırında nokta');
  assert.strictEqual(yaz('gerilim', 'Besleme: 380V 50Hz', k('gerilim', [bar(380)]), { tur: 'sayi', min: 380, max: 415 }), '380–415V');
  assert.strictEqual(yaz('gerilim', 'Besleme: 380 – 415 V', k('gerilim', [{ tur: 'sayi', min: 380, max: 415 }]), bar(400)), '400 V');
  assert.strictEqual(yaz('guc', 'Toplam kurulu güç (kW): 23,55', k('guc', [bar(23.55)]), bar(25)), '25', 'birimsiz (etikette birim)');
  assert.strictEqual(yaz('isitici', '"REZİSTANS 8250W"', k('isitici', [bar(8.25)]), bar(8)), '8000W', 'W birimi korunur');
});

/* ─── Örnek makinede düzeltme: uygula, yeniden denetle ──── */

const kopya = () => Object.assign({}, O.DOSYALAR);
async function denetle(dosyalar) {
  return D.denetle(O.ornekMakine(), O.okuyucuKur(dosyalar));
}
const metinOkuyucu = (dosyalar) => (belge, dosya) => {
  const uyg = String(belge).split('|')[0];
  const k = `${uyg}/${dosya}`;
  return Object.prototype.hasOwnProperty.call(dosyalar, k) ? dosyalar[k] : null;
};
/** Önerileri dosyalara uygular (yalnız seçili gelenler); değişen dosyaların anahtarları */
function uygulaHepsi(bulgu, on, dosyalar, hepsi) {
  const dosyaya = new Map();
  for (const o of on) {
    if (o.durum !== 'hazir' || (!hepsi && !o.varsayilan)) continue;
    const uyg = bulgu.kayitlar[o.kayit].belge.split('|')[0];
    for (const d of o.degisiklikler) {
      const k = `${uyg}/${d.dosya}`;
      if (!dosyaya.has(k)) dosyaya.set(k, []);
      dosyaya.get(k).push(d);
    }
  }
  for (const [k, liste] of dosyaya) dosyalar[k] = Z.uygula(dosyalar[k], liste, { json: /\.json$/i.test(k) });
  return [...dosyaya.keys()];
}
const bul = (r, konu) => r.bulgular.find((x) => x.konu === konu);

test('toplam güç: 25 kW seçilir → kılavuz (birimsiz DATA) ve pano satırı yazılır, bulgu kaybolur', async () => {
  const dosyalar = kopya();
  const r = await denetle(dosyalar);
  const g = bul(r, 'guc');
  const sec = Z.secenekler(g);
  const s25 = sec.find((s) => s.yazi === '25 kW');
  assert.ok(s25 && s25.cogunluk, '25 kW çoğunluk');
  const on = Z.oneriler(g, s25.deger, metinOkuyucu(dosyalar));
  const plaka = on.find((o) => g.kayitlar[o.kayit].belge.endsWith('::plaka'));
  assert.strictEqual(plaka.durum, 'ayni');
  const degisen = uygulaHepsi(g, on, dosyalar);
  assert.deepStrictEqual(degisen.sort(), [`documentx/projects/${O.DX}/${O.DX} DATA`, `electricx/KUTU/projeler/${O.AD}/1234567.html`].sort());
  assert.match(dosyalar[`documentx/projects/${O.DX}/${O.DX} DATA`], /\nToplam kurulu güç \(kW\): 25\n/);
  assert.match(dosyalar[`electricx/KUTU/projeler/${O.AD}/1234567.html`], /Tablo gücü 25 kW · Tablo akımı 39,7 A/);
  const r2 = await denetle(dosyalar);
  assert.strictEqual(bul(r2, 'guc'), undefined, 'güç çelişkisi kalmaz');
  assert.strictEqual(r2.bulgular.length, r.bulgular.length - 1, 'başka bulgu eklenmez ya da kaybolmaz');
});

test('seçenekler: değerin sahibinin değeri öne alınır ve işaretlenir (güçte pano listesi, parçada BOM)', async () => {
  const r = await denetle(kopya());
  const g = Z.secenekler(bul(r, 'guc'));
  assert.strictEqual(g[0].yazi, '22,74 kW', 'pano listesinin değeri ilk sırada (çoğunluk 25 kW olsa da)');
  assert.ok(g[0].sahip && g.filter((s) => s.sahip).length === 1);
  assert.ok(g.find((s) => s.yazi === '25 kW').cogunluk, 'çoğunluk işareti kalır');
  for (const b of r.bulgular.filter((x) => x.konu.startsWith('parca:'))) {
    const s = Z.secenekler(b);
    const sahip = s.filter((x) => x.sahip);
    if (!sahip.length) continue;
    assert.strictEqual(sahip.length, 1, `${b.konu}: tek sahip seçeneği`);
    assert.ok(sahip[0].kayitlar.some((i) => b.kayitlar[i].belge.split('|')[1] === 'bom'), `${b.konu}: sahibi BOM`);
  }
});

test('parça kodu: yazım hatası düzelir; aynı görevdeki başka parça başta seçili gelmez', async () => {
  const dosyalar = kopya();
  const r = await denetle(dosyalar);
  const g = bul(r, 'parca:termik');
  const s = Z.secenekler(g).find((x) => /LR2K0314/.test(x.yazi));
  const on = Z.oneriler(g, s.deger, metinOkuyucu(dosyalar));
  const risk = on.find((o) => g.kayitlar[o.kayit].belge.startsWith('rax|risk|'));
  assert.strictEqual(risk.durum, 'hazir');
  assert.ok(risk.varsayilan, 'tutmayan kayıt seçili gelir');
  assert.deepStrictEqual(risk.degisiklikler.map((d) => [d.eski, d.yeni]), [['LRK20314', 'LR2K0314']]);
  uygulaHepsi(g, on, dosyalar);
  assert.match(dosyalar[`rax/projects/${O.AD}/01-makine.md`], /\(Schneider LR2K0314\); motor gücü 2,2 kW \|/);
  const r2 = await denetle(dosyalar);
  assert.strictEqual(bul(r2, 'parca:termik'), undefined);
});

test('stok adetleri: BOM doğru seçilir → pano depo listesindeki adet hücresi yazılır', async () => {
  const dosyalar = kopya();
  const r = await denetle(dosyalar);
  const g = bul(r, 'stok');
  const sec = Z.secenekler(g);
  const bom = sec.find((s) => g.kayitlar[s.kayitlar[0]].belge.startsWith('bomx'));
  const on = Z.oneriler(g, bom.deger, metinOkuyucu(dosyalar));
  const pano = on.find((o) => g.kayitlar[o.kayit].belge.startsWith('electricx'));
  assert.strictEqual(pano.durum, 'hazir');
  assert.deepStrictEqual(pano.degisiklikler.map((d) => [d.eski, d.yeni, d.kod]), [['1', '2', '10 00003']]);
  uygulaHepsi(g, on, dosyalar);
  assert.match(dosyalar[`electricx/KUTU/projeler/${O.AD}/1234567.html`], /G9SPN20S<\/td><td class="adet">2<\/td>/);
  assert.strictEqual(bul(await denetle(dosyalar), 'stok'), undefined);
  // Öbür yön: pano doğru → BOM'daki miktar (JSON sayısı)
  const d2 = kopya();
  const g2 = bul(await denetle(d2), 'stok');
  const panoSec = Z.secenekler(g2).find((s) => g2.kayitlar[s.kayitlar[0]].belge.startsWith('electricx'));
  uygulaHepsi(g2, Z.oneriler(g2, panoSec.deger, metinOkuyucu(d2)), d2);
  assert.strictEqual(JSON.parse(d2[`bomx/BOM/projeler/${O.AD}/proje.json`]).kalemler[2].miktar, 1);
});

test('test tarihi, ağırlık, sıcaklık: madde ve DATA satırı; isim plakası ve ölçüm hedef olmaz', async () => {
  const dosyalar = kopya();
  const r = await denetle(dosyalar);
  const t = bul(r, 'test-tarihi');
  const t1 = Z.secenekler(t).find((s) => s.yazi === '04.11.2026');
  uygulaHepsi(t, Z.oneriler(t, t1.deger, metinOkuyucu(dosyalar)), dosyalar);
  assert.match(dosyalar[`rax/lvd/${O.AD}/lvd.md`], /\n- tarih: 04\.11\.2026\n/);
  const s = bul(r, 'sicaklik');
  const s70 = Z.secenekler(s).find((x) => x.yazi === '70 °C');
  const on = Z.oneriler(s, s70.deger, metinOkuyucu(dosyalar));
  const plaka = on.find((o) => s.kayitlar[o.kayit].belge.endsWith('::plaka'));
  assert.strictEqual(plaka.durum, 'elle');
  assert.match(plaka.neden, /plakası fotoğrafının/);
  const gu = bul(r, 'gurultu');
  const beyan = Z.secenekler(gu).find((x) => /72–78/.test(x.yazi));
  const olcum = Z.oneriler(gu, beyan.deger, metinOkuyucu(dosyalar)).find((o) => gu.kayitlar[o.kayit].olgu.olcum);
  assert.strictEqual(olcum.durum, 'elle', 'ölçüm sonucu değiştirilmez');
  const r2 = await denetle(dosyalar);
  assert.strictEqual(bul(r2, 'test-tarihi'), undefined);
});

test('kumanda: satırda iki gerilim varsa seçilen değere en yakın olan değişir; çeviri satırı da', async () => {
  const dosyalar = kopya();
  const k = `documentx/projects/${O.DX}/${O.DX} DATA`;
  dosyalar[k] = dosyalar[k].replace('Kumanda devresi gerilimi: 220 V AC ve 24 V DC', 'Kumanda devresi gerilimi: 220 V AC ve 24 V DC\n@en Control voltage: 220 V AC and 24 V DC');
  const r = await denetle(dosyalar);
  const g = bul(r, 'kumanda');
  const on = Z.oneriler(g, Z.secenekler(g)[0].deger, metinOkuyucu(dosyalar));
  const dx = on.find((o) => g.kayitlar[o.kayit].belge.startsWith('documentx'));
  assert.deepStrictEqual(dx.degisiklikler.map((d) => [d.eski, d.yeni, !!d.yakin]), [['220 V AC', '230 V AC', true], ['220 V AC', '230 V AC', true]]);
});

test('uygula: eski değer tutmazsa ya da JSON bozulursa hata; CRLF dosyada satır sonları korunur', async () => {
  assert.throws(() => Z.uygula('abc', [{ bas: 0, son: 1, eski: 'x', yeni: 'y' }]), /değişmiş/);
  assert.throws(() => Z.uygula('{"a": 1}', [{ bas: 6, son: 7, eski: '1', yeni: '1,5' }], { json: true }), /JSON/);
  assert.strictEqual(Z.uygula('{"a": 1}', [{ bas: 6, son: 7, eski: '1', yeni: '2' }], { json: true }), '{"a": 2}');
  const dosyalar = kopya();
  const k = `rax/projects/${O.AD}/01-makine.md`;
  dosyalar[k] = dosyalar[k].replace(/\n/g, '\r\n');
  const r = await denetle(dosyalar);
  const g = bul(r, 'pompa');
  const s3 = Z.secenekler(g).find((x) => x.yazi === '3 kW');
  uygulaHepsi(g, Z.oneriler(g, s3.deger, metinOkuyucu(dosyalar)), dosyalar);
  assert.ok(!/[^\r]\n/.test(dosyalar[k]), 'bütün satır sonları CRLF');
  assert.match(dosyalar[k], /motor gücü 3 kW \|\r\n/);
});

test('seçenekler: seri numarası bulgusunda makinenin numarası önerilir; elle yazılan değer okunur', () => {
  const g = { konu: 'seri', kayitlar: [{ belge: 'x', ham: '7654321', ayrik: true }] };
  Object.defineProperty(g.kayitlar[0], 'olgu', { value: { metin: '7654321' } });
  const s = Z.secenekler(g, { seri: '1234567' });
  assert.deepStrictEqual(s.map((x) => x.deger), [{ tur: 'metin', metin: '1234567' }]);
  // Başka makinenin rapor numarası: R&AX biçimi önerilir; 7 hane ayrı duruyorsa seri numarasıyla yazımı da
  const no = (konu, metin) => { const b = { konu, kayitlar: [{ belge: 'x', ham: metin, ayrik: true }] }; Object.defineProperty(b.kayitlar[0], 'olgu', { value: { metin } }); return Z.secenekler(b, { seri: '1234567' }).filter((x) => x.oneri).map((x) => x.deger.metin); };
  assert.deepStrictEqual(no('lvd-no', '62024041.001'), ['LVD-1234567-00'], 'WARRANTYX varsayılanı: 8 haneli numarada 7 hane değiştirilmez');
  assert.deepStrictEqual(no('ra-no', 'RA-7654321'), ['RA-1234567']);
  assert.deepStrictEqual(no('lvd-no', 'LVD-7654321-01'), ['LVD-1234567-00', 'LVD-1234567-01']);
  assert.deepStrictEqual(Z.degerOku('hava', '6 bar'), { tur: 'sayi', min: 6, max: 6 });
  assert.deepStrictEqual(Z.degerOku('gerilim', '400'), { tur: 'sayi', min: 400, max: 400 });
  assert.deepStrictEqual(Z.degerOku('olcu', '2300 × 2000 × 2520'), { tur: 'olcu', boyut: [2300, 2000, 2520] });
  assert.deepStrictEqual(Z.degerOku('test-tarihi', '4.11.2026'), { tur: 'tarih', tarih: '2026-11-04' });
});

test('gösterim: kaydın satırı ve değerin kendisi işaretlenir', async () => {
  const r = await denetle(kopya());
  const g = bul(r, 'guc');
  const k = g.kayitlar.find((x) => x.belge.startsWith('documentx'));
  const metin = O.DOSYALAR[`documentx/${k.kaynak.dosya}`];
  const gs = Z.gosterim(g, k, metin);
  assert.strictEqual(gs.ana, k.kaynak.satir);
  assert.deepStrictEqual(gs.isaretler.map((x) => metin.slice(x.bas, x.son)), ['23,55']);
  const ce = bul(r, 'ra-no').kayitlar[0];
  const cm = O.DOSYALAR[`warrantyx/${ce.kaynak.dosya}`];
  assert.deepStrictEqual(Z.gosterim(bul(r, 'ra-no'), ce, cm).isaretler.map((x) => cm.slice(x.bas, x.son)), ['"RA99999990001"']);
});

(async () => {
  let gecen = 0;
  for (const [ad, fn] of testler) {
    try {
      await fn();
      gecen += 1;
      console.log(`TAMAM  ${ad}`);
    } catch (e) {
      console.error(`HATA   ${ad}\n${e.stack}`);
      process.exitCode = 1;
    }
  }
  console.log(`${gecen}/${testler.length} test geçti`);
})();
