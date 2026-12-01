/* DOCX tutarlılık denetimi ve düzeltme testlerinin örnek makinesi: bütün belge türleri bellekte, bilinen çelişkilerle.
   Örnekler geneldir (depo herkese açık): seri 1234567, müşteri ORNEK. Kullanan: araclar/denetim-test.js, araclar/duzelt-test.js */
'use strict';

const assert = require('assert');
const path = require('path');
const M = require(path.join(__dirname, '..', 'kabuk', 'makine-cekirdek.js'));

const AD = '1234567-ORNEK-KBN 1B 1850';
const DX = '1234567-ORNEK-KBN 1B P DS OTO 1850';
const DOSYALAR = {
  [`bomx/BOM/projeler/${AD}/proje.json`]: JSON.stringify({
    seriNo: '1234567', musteri: 'ORNEK', model: 'KBN 1B 1850',
    kalemler: [
      { id: 'a', kod: '10 00001', ad: 'PAKO ŞALTER ABC301M63 3*63', kategori: 'Şalter', miktar: 1 },
      { id: 'b', kod: '10 00002', ad: 'TERMİK RÖLESİ LR2K0314 5,80-8,0A', kategori: 'Termik / MKŞ', miktar: 2 },
      { id: 'c', kod: '10 00003', ad: 'EMNİYET RÖLESİ G9SPN20S', kategori: 'Güvenlik', miktar: 2 },
      { id: 'd', kod: '10 00004', ad: 'REZİSTANS KOMPLESİ 8250W', kategori: 'Rezistans', miktar: 2 },
      { id: 'e', kod: '10 00005', ad: 'POMPA ORNEK XY 50-32/4T', kategori: 'Pompa', miktar: 2, aciklama: '4 HP (3 kW), 3~380 V' },
      { id: 'f', kod: '10 00006', ad: 'TERMOKUPUL TK30-5', kategori: 'Sıcaklık Sensörü', miktar: 1 },
      { id: 'g', kod: '10 00007', ad: 'BASINÇ ŞALTERİ 1-12 BAR DS1A3012', kategori: 'Basınç Sensörü', miktar: 1 }
    ]
  }),
  [`rax/projects/${AD}/00-proje.md`]: ['---', 'tur: proje', 'no: 1234567', 'musteri: ORNEK', 'model: KBN 1B 1850', 'yil: 2026', 'dokuman: RA-1234567', '---', '# Revizyonlar', ''].join('\n'),
  [`rax/projects/${AD}/01-makine.md`]: [
    '# Makine', '## Teknik veriler', '| Özellik | Değer |', '|---|---|',
    '| Tip / seri no | KBN 1B P DS OTO 1850 · SN 1234567 · üretim yılı 2026 |',
    '| Besleme | 3P/N/PE 380–415 V 50 Hz |',
    '| Toplam güç | 25 kW |',
    '| Isıtıcı gücü | 2 × 8,25 kW = 16,5 kW |',
    '| Yıkama pompaları | 2 adet pompa (M2, M3), termik ayar aralığı 5,5–8 A (Schneider LRK20314); motor gücü 2,2 kW |',
    '| Elektrik korumaları | ana şalter ABC301063 63 A · ENTES MKS-03 faz koruma rölesi |',
    '| Emniyet kontrolörü | 2 × Omron G9SP — 20 güvenlik girişi |',
    '| Pnömatik ünite | SMC IS10M basınç şalteri (0B1) |',
    '| Dış ölçüler · ağırlık | 2300 × 2000 × 2520 mm · 1200 kg |',
    '| Kapak tahriki | 2 silindir · basınçlı hava 6 bar |',
    '', '## Kontrol paneli', '| Etiket | Eleman | Güvenlik |', '|---|---|---|',
    '| NOT-AUS | Acil durdurma; bir kontak 230 V kumanda hattında | SF-04 |',
    '', '# Sınırlar', '- arayüzler: basınçlı hava (6 bar)', ''
  ].join('\n'),
  [`rax/projects/${AD}/02-fotograflar.md`]: ['# Fotoğraflar', '| Dosya | Tür | Açıklama |', '|---|---|---|',
    '| foto/etiket.jpg | detay | Makine kimlik etiketi — KBN 1B P DS OTO 1850, 380–415 V 50 Hz, 25 kW, maks. 85 °C, 2026, SN 1234567 |', ''].join('\n'),
  [`rax/projects/${AD}/04-guvenlik.md`]: ['# Güvenlik Fonksiyonları', '## SF-01 · Kapak', '### Mantık · Kat. 4',
    '- bileşen: Fan motor koruma kontağı ve sıcaklık sensörü (TK30-5 termokupl)', ''].join('\n'),
  [`rax/projects/${AD}/06-olcumler.md`]: [
    '# Elektrik Testleri', '- tarih: 04.11.2026', '- saat: 16:31 – 16:50', '', '## Koruma iletkeni sürekliliği (R_PE)',
    '| No | Saat | Değer | Nokta |', '|---|---|---|---|', '| 1 | 16:31:35 | 0,04 | Nokta 1 |', '',
    '# Gürültü', '- operatör konumu: 1, 2', '', '| No | Konum | Mesafe | LpA |', '|---|---|---|---|',
    '| 1 | Ön | 1 m | 71,0 |', '| 2 | Ön | 1 m | 72,9 |', '| 3 | Yan | 1 m | 74,0 |', ''
  ].join('\n'),
  [`rax/lvd/${AD}/lvd.md`]: [
    '---', 'tur: lvd', 'no: 1234567', 'musteri: ORNEK', 'model: KBN 1B 1850', 'makine seri no: 1234567', 'dokuman: LVD-1234567-00',
    'risk analizi no: RA-1234567', '---', '# Makine', '- besleme: 3P/N/PE 380–415 V 50 Hz', '- kurulu güç: 25 kW', '',
    '# Test Koşulları', '- tarih: 23.11.2026', '- saat: 16:31 – 16:50', '', '# Ölçümler', '## Koruyucu bağlama devresinin sürekliliği (R_PE)',
    '| No | Saat | Değer | Nokta |', '|---|---|---|---|', '| 1 | 16:31:35 | 0,04 | Nokta 1 |', ''
  ].join('\n'),
  [`documentx/projects/${DX}/project.yaml`]: `proje_adi: ${DX}\nkapak:\n  model_adi: KBN 1B P DS OTO 1850\n`,
  [`documentx/projects/${DX}/${DX} DATA`]: [
    '[PROJE]', 'Model: KBN 1B P DS OTO 1850', 'İş numarası: 1234567',
    '[MUSTERI]', 'Müşteri: ORNEK', 'Müşteri tarafı hat koruması: 63 A sigorta',
    '[TEKNIK]', 'Tank kapasitesi (L): 350', 'Isıtıcı gücü (kW): 16,5 (2 × 8,25)', 'Yıkama pompası motor gücü — her biri (kW): 3', 'Toplam kurulu güç (kW): 23,55',
    '[OLCULER]', 'Gövde genişliği (mm): 2000', 'Gövde boyu — taşıma arabası hariç (mm): 1950', 'Gövde yüksekliği (mm): 2213', 'Taşıma arabası boyu (mm): 1900',
    '[AGIRLIK]', 'Boş ağırlık — yaklaşık (kg): 1205',
    '[ELEKTRIK]', 'Besleme gerilimi (V): 380', 'Besleme frekansı (Hz): 50', 'Faz sayısı: 3',
    'Ana şalter tipi ve anma akımı: Opaş ABC301M63 kam şalter, 63 A', 'Faz koruma rölesi: ENTES MKS-03', 'Kumanda devresi gerilimi: 220 V AC ve 24 V DC',
    '[TESISAT]', 'Basınçlı hava basıncı (bar): 6',
    '[GENEL_TEKNIK]', 'Yıkama sıvısı sıcaklığı — maks. (°C): 70',
    '[ORTAM_KOSULLARI]', 'Çalışma sıcaklığı min / max (°C): -10 / +45', 'Ses basınç seviyesi — operatör konumu (dB(A)): 72 – 78',
    '[GUVENLIK_DONANIMLARI]', 'Güvenlik rölesi: Omron G9SP-N20S', 'Motor koruma (termik) rölesi: Schneider LR2K0314', 'Hava basınç şalteri: Pnomek DS1 A3 012',
    '[MOTOR_LISTESI]', '# Her satır: Bileşen | Şema kodu | Besleme | Güç (kW)', 'Yıkama pompası: M2 | 1~ 220 V | 3', ''
  ].join('\n'),
  [`electricx/KUTU/projeler/${AD}/proje.json`]: JSON.stringify({ seri: '1234567', firma: 'ORNEK', model: 'KBN 1B 1850', pafta: '1234567.html' }),
  [`electricx/KUTU/projeler/${AD}/1234567.html`]: [
    '<p class="supply">380 V · 50 Hz · Pano 710x710 mm · Tablo gücü 22,74 kW · Tablo akımı 39,7 A</p>',
    '<section class="row"><div class="src"><p class="v">1. Yıkama pompası</p><p class="s">3 kW · termik</p></div></section>',
    '<section class="row"><div class="src"><p class="v">2. Yıkama pompası</p><p class="s">3 kW · termik</p></div></section>',
    '<section class="row"><div class="src"><p class="v">1. Yıkama ısıtıcısı</p><p class="s">8 kW</p></div></section>',
    '<section class="row"><div class="src"><p class="v">2. Yıkama ısıtıcısı</p><p class="s">8 kW</p></div></section>',
    '<section class="pano-layout"><svg><text x="1">LR2K0316</text><text x="2">10 00009</text></svg></section>',
    '<section class="depot"><table><tbody>',
    '<tr><td>10 00002</td><td class="foto"></td><td>TERMIK RÖLESİ LR2K0314 5,80-8,0A</td><td class="adet">2</td></tr>',
    '<tr><td>10 00003</td><td class="foto"></td><td>EMNİYET RÖLESİ G9SPN20S</td><td class="adet">1</td></tr>',
    '</tbody></table></section>'
  ].join('\n'),
  'warrantyx/ce/1234567.json': JSON.stringify({ seriNo: '1234567', model: 'KBN 1B 1850', musteri: 'ORNEK', imalYili: '2026', lvdRapor: 'LVD-1234567-00', riskRapor: 'RA99999990001' }),
  'ppx/ML/kayitlar/1234567.json': JSON.stringify({ seriNo: '1234567', firma: 'ORNEK', model: 'KBN 1B 1650', kodlar: ['PE02', 'LS01', 'R01', 'V47'] }),
  [`ppx/P&ID/projects/${AD}/pid/cizim.json`]: JSON.stringify({ sheets: [{ items: [
    { type: 'symbol', tag: 'PE02' }, { type: 'symbol', tag: 'PE02' }, { type: 'symbol', tag: 'LS01' }, { type: 'symbol', tag: 'R01' }, { type: 'symbol', tag: 'R02' }, { type: 'symbol', tag: '' }
  ] }] }),
  [`ppx/PNOMATIK/projects/${AD}/pnomatik/cizim.json`]: JSON.stringify({ sheets: [{ items: [
    { type: 'symbol', symbol: 's.source', note: 'BASINÇLI HAVA 6 bar' },
    { type: 'symbol', tag: '0V2', coils: [{ tag: '0Y1', pid: 'V47' }] }, { type: 'symbol', tag: '1V1', coils: [{ tag: '1Y1', pid: 'V20' }] }
  ] }] })
};

function ornekMakine() {
  const kayitlar = [];
  for (const anahtar of Object.keys(DOSYALAR)) {
    const i = anahtar.indexOf('/');
    const uygulama = anahtar.slice(0, i);
    const yol = anahtar.slice(i + 1);
    if (uygulama === 'documentx') continue;
    if (M.eslestir(uygulama, yol)) kayitlar.push({ uygulama, yol, yerel: true });
  }
  kayitlar.push({ uygulama: 'documentx', yol: `projects/${DX}/`, yerel: true });
  const makineler = M.topla(kayitlar);
  assert.strictEqual(makineler.length, 1);
  return makineler[0];
}

/** Dosyalardan okuyucu (makine sayfasındaki okuyucunun yerine); dosyalar: { "<uygulama>/<yol>": metin } */
function okuyucuKur(dosyalar) {
  return {
    oku: async (b, yol) => (Object.prototype.hasOwnProperty.call(dosyalar, `${b.uygulama}/${yol}`) ? dosyalar[`${b.uygulama}/${yol}`] : null),
    liste: async (b, klasor) => {
      const onek = `${b.uygulama}/${klasor.replace(/\/$/, '')}/`;
      return Object.keys(dosyalar).filter((k) => k.startsWith(onek) && !k.slice(onek.length).includes('/')).map((k) => k.slice(onek.length));
    }
  };
}

module.exports = { AD, DX, DOSYALAR, ornekMakine, okuyucu: okuyucuKur(DOSYALAR), okuyucuKur };
