/* IEC 81346 tanıtımı (ortak/iec81346.js): depo tankı =CMn / banyo =HKn, tank sırası, yıkama yeri, konveyör sırası, ayar,
   geri çevirme ve çakışma. Örnekler geneldir. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../ortak/iec81346.js');

const b = (tip, kodlar, tanklar) => ({ tip, sira: I.sirala(kodlar, tanklar) });

test('depo tanklı 2 tank (Yıkama + Durulama): tanklar =CM1, =CM2; pompa, ısıtıcı, seviye, termik tankının altında', () => {
  const x = b('depo', ['PE02', 'PE04', 'LS04', 'LS10', 'R06', 'R16', 'T02', 'T04'], [2, 4]);
  assert.equal(I.tanitim('PE02', x), '=CM1-GP1');
  assert.equal(I.tanitim('PE04', x), '=CM2-GP1');
  assert.equal(I.tanitim('LS04', x), '=CM1-BL1');
  assert.equal(I.tanitim('LS10', x), '=CM2-BL1');
  assert.equal(I.tanitim('R16', x), '=CM2-EB1');
  assert.equal(I.tanitim('T04', x), '=CM2-FC1');
  assert.equal(I.tankTanitimi(4, x), '=CM2');
});

test('4 tank: katalog sırası korunur (Ön yıkama =CM1 … Durulama =CM4); tek tank =CM1', () => {
  const x = b('depo', ['PE01', 'PE02', 'PE03', 'PE04'], []);
  assert.deepEqual(['PE01', 'PE02', 'PE03', 'PE04'].map((k) => I.tanitim(k, x)), ['=CM1-GP1', '=CM2-GP1', '=CM3-GP1', '=CM4-GP1']);
  assert.equal(I.tanitim('PE02', b('depo', ['PE02'], [2])), '=CM1-GP1', 'tek tanklı makinede boşluk yok');
});

test('pompa görevinin tankına gider: tankının başka parçası yoksa standart düzendeki yerine bağlanır', () => {
  // Tek tanklı makine: "1. Proses Tankı" kodları + Yıkama pompası PE02 → hepsi =CM1, tek tank
  const tek = b('depo', ['PE02', 'LS01', 'R01', 'TC01', 'GE01'], []);
  assert.deepEqual(['PE02', 'LS01', 'R01', 'TC01'].map((k) => I.tanitim(k, tek)), ['=CM1-GP1', '=CM1-BL1', '=CM1-EB1', '=CM1-BT1']);
  assert.equal(tek.sira.tankSayisi, 1);
  assert.equal(I.tanitim('GE01', tek), '=HK1-MA1');
  // Durulama tankı sıra koduyla (3. tank), pompası görev koduyla (PE04): ikisi de =CM2
  const iki = b('depo', ['PE02', 'PE04', 'LS04', 'R06', 'LS07', 'R11', 'T04'], []);
  assert.deepEqual(['PE02', 'LS04', 'PE04', 'LS07', 'R11', 'T04'].map((k) => I.tanitim(k, iki)), ['=CM1-GP1', '=CM1-BL1', '=CM2-GP1', '=CM2-BL1', '=CM2-EB1', '=CM2-FC1']);
  assert.equal(iki.sira.tankSayisi, 2);
  // Hedef tankın kendi pompası varsa ya da görev düzende yoksa ayrı tank (eski davranış)
  const dolu = b('depo', ['PE01', 'PE02', 'R01'], []);
  assert.deepEqual(['PE01', 'PE02'].map((k) => I.tanitim(k, dolu)), ['=CM1-GP1', '=CM2-GP1']);
  assert.equal(I.tanitim('PE01', b('depo', ['PE01', 'LS04', 'LS10'], [2, 4])), '=CM1-GP1', 'Ön yıkama 2 tanklı düzende yok: yeni tank');
  // Yazılan tanıtımın geri çevrilmesinde çizimdeki kod önce gelir
  I.ayarla({ kodSistemi: 'iec81346', model: 'LYM 950' }, () => ({ kodlar: ['PE02', 'LS01', 'R01'], tanklar: [] }));
  assert.equal(I.goster('PE02'), '=CM1-GP1');
  assert.equal(I.mlKodu('=CM1-GP1'), 'PE02');
  assert.equal(I.ad('R01', '1. Proses Tankı 1. Rezistans'), '1. Proses Tankı 1. Rezistans');
  I.ayarla(null);
});

test('banyolu makine: tank kodları =HKn, ultrasonik set ve lift banyoda; kabin banyolardan sonra', () => {
  const x = b('banyo', ['TD01', 'TD02', 'R01', 'R06', 'PE01', 'PE02', 'SS03', 'PPS13'], []);
  assert.equal(I.tanitim('R06', x), '=HK2-EB1');
  assert.equal(I.tanitim('TD01', x), '=HK1-EV1');
  assert.equal(I.tanitim('PPS13', x), '=HK1-GM1-BG1');
  assert.equal(I.tanitim('SS03', x), '=HK3-BG7', 'yıkama yeri 2 banyodan sonra');
  assert.equal(I.tanitim('GE01', b('depo', [], [])), '=HK1-MA1', 'depo tanklı makinede kabin =HK1');
});

test('konveyör: yükleme önce, proses, taşıma sonda; makine düzeyi ve sabit kodlar; yer tutucu tanıtımsız', () => {
  const x = b('depo', ['GE05', 'GE08', 'INV04', 'PRS04'], []);
  assert.deepEqual(['GE08', 'GE05', 'PRS04', 'INV04'].map((k) => I.tanitim(k, x)), ['=GL1-MA1', '=GL2-MA1', '=GL3-BG1', '=GL4-TA1']);
  assert.equal(I.tanitim('F01', x), '-FC1');
  assert.equal(I.tanitim('FE02', x), '=HP1-GQ1');
  assert.equal(I.tanitim('PE15', x), null);
  assert.equal(I.tanitim('YOKBOYLE1', x), null);
});

test('proje ayarı ve açık proje bağlamı: ML projesinde kod olduğu gibi; IEC projesinde tanıtım, kutu ve geri çevirme', () => {
  assert.deepEqual(I.ayar({}), { iec: false, tip: 'depo' });
  assert.deepEqual(I.ayar({ kodSistemi: 'iec81346', model: 'RTS 346 2B' }), { iec: true, tip: 'banyo' }, 'modelden banyolu');
  assert.deepEqual(I.ayar({ kodSistemi: 'iec81346', model: 'RTS 346 2B', makineTipi: 'depo' }).tip, 'depo', 'elle seçilen kazanır');
  I.ayarla({ model: 'KBN 2B 1650' }, () => ({ kodlar: ['PE02'], tanklar: [2] }));
  assert.equal(I.goster('PE02'), 'PE02');
  assert.equal(I.kutu('e.tankWash', 2), '');
  let kodlar = ['PE02', 'PE04'];
  I.ayarla({ kodSistemi: 'iec81346', model: 'KBN 2B 1650' }, () => ({ kodlar, tanklar: [2, 4] }));
  assert.equal(I.goster('PE04'), '=CM2-GP1');
  assert.equal(I.goster('XYZ'), 'XYZ', 'karşılığı yok: kod olduğu gibi');
  assert.equal(I.kutu('e.tankRinse', 4), '=CM2');
  assert.equal(I.kutu('e.cabin'), '=HK1');
  assert.equal(I.kutu('e.dryCell'), '=HP1');
  assert.equal(I.kutu('e.vacCell'), '', 'karşılığı kesin olmayana tanıtım uydurulmaz');
  assert.equal(I.mlKodu('=cm2-gp1'), 'PE04');
  assert.equal(I.mlKodu('PE04'), null);
  // Çizim değişince numaralar güncellenir: Ön yıkama tankı eklenince Durulama =CM3 olur
  kodlar = ['PE01', 'PE02', 'PE04'];
  assert.equal(I.goster('PE04'), '=CM3-GP1');
  // Aynı tanıtıma düşen iki kod (aynı kapak için iki ayrı tasarımın bobini): Kontrol sekmesi bildirir
  kodlar = ['V43', 'V67'];
  assert.deepEqual(I.cakismalar(['V43', 'V67']), [{ tanitim: '=CM1-NB1-MB1', kodlar: ['V43', 'V67'] }]);
  I.ayarla(null);
  assert.equal(I.aktif(), false);
});

test('bileşen adı: IEC projesinde addaki tank numarası tanıtımdaki sırayla; ML projesinde ad aynen', () => {
  I.ayarla({ kodSistemi: 'iec81346', model: 'KBN 2B 1650' }, () => ({ kodlar: ['LS04', 'R16'], tanklar: [2, 4] }));
  assert.equal(I.ad('LS04', '2. Proses Tankı Alt Seviye Sensörü'), '1. Proses Tankı Alt Seviye Sensörü');
  assert.equal(I.ad('R16', '4. Proses Tankı 1. Rezistans'), '2. Proses Tankı 1. Rezistans', 'rezistans sırası değişmez');
  assert.equal(I.ad('TD02', '2.  Proses Tankı Ultrasonik Jeneratör Seti'), '1.  Proses Tankı Ultrasonik Jeneratör Seti', 'çift boşluk');
  assert.equal(I.ad('SWB28', '2. Tank Drain Actuator Valve Switch Box'), '1. Tank Drain Actuator Valve Switch Box');
  assert.equal(I.ad('LS04', 'Monitors liquid level for 2. Process Tank Low Level Sensor.'), 'Monitors liquid level for 1. Process Tank Low Level Sensor.', 'açıklamanın içinde');
  assert.equal(I.ad('R06', '2. Prozesstank 1. Heizwiderstand'), '1. Prozesstank 1. Heizwiderstand');
  assert.equal(I.ad('PE02', 'Yıkama Pompa Motoru'), 'Yıkama Pompa Motoru', 'numarasız ad');
  assert.equal(I.ad('GE01', 'Kabin Fanı'), 'Kabin Fanı', 'tank kuralı olmayan kod');
  assert.equal(I.tankNumarasi('12. Proses Tankı', 2, 1), '12. Proses Tankı', 'başka sayının parçasına dokunmaz');
  I.ayarla({ model: 'KBN 2B 1650' }, () => ({ kodlar: ['LS04'], tanklar: [2, 4] }));
  assert.equal(I.ad('LS04', '2. Proses Tankı Alt Seviye Sensörü'), '2. Proses Tankı Alt Seviye Sensörü', 'ML projesi');
  I.ayarla(null);
});
