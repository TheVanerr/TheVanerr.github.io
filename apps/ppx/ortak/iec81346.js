/* IEC 81346 referans tanıtımı (P&ID ve pnömatik). Karar 01.12.2026: docx-veri/ppx/ML/IEC81346-oneri/pid-standart.md.

   ML kodu programın içinde bileşen türü anahtarı olarak kalır: sembol, açıklama, bağlantı mantığı, güvenlik kataloğu, makine
   kaydı ve öbür DOCX uygulamaları (BOMX referans, tutarlılık denetimi) ona bağlıdır. Projenin kodSistemi "iec81346" ise çizimde,
   listelerde, cümlelerde, PDF'te ve etikette tanıtım gösterilir; alanı olmayan (eski) projeler ML koduyla kalır.

   Tanıtım makineye göre hesaplanır:
   - depo tanklı makinede (kabin, konveyör: suyu yalnız çekilen tank) tank =CMn, banyolu makinede (ultrasonik, daldırma:
     içinde yıkama yapılan tank) =HKn; ultrasonik set ve sepet lifti her zaman banyonundur;
   - n tankın sırası: çizimdeki tankların katalog numaraları (1 Ön yıkama, 2 Yıkama, 3 Ön durulama, 4 Durulama, 5… ek tank)
     küçükten büyüğe dizilip 1'den numaralanır (Yıkama + Durulama: =CM1, =CM2);
   - yıkama yeri (kabin) =HK1; banyolu makinede banyolardan sonra gelir;
   - konveyör (=GLn: yükleme konveyörü önce, taşıma sonda) ve ayırma ünitesi (=HQn) makinedeki sırasıyla.
   Kurallar TABLO'da: tools/iec-tablo.mjs kod listesinden (Kural sütunu) yazar. DOM'a bağlı değildir; Node testleri aynı kodu
   çalıştırır (test/iec81346.test.js). */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PpxIec = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* TABLO BAŞI: tools/iec-tablo.mjs yazar, elle düzenlenmez.
     [pompa|tank|banyo, katalog tank no, ek] · [yer, ek] · [sira, GL|HQ, yuva, ek] · [termik, tank no] · [sabit, tanıtım] */
  const TABLO = {
    "B01": ["sabit","-SJ1"],
    "B02": ["sabit","-SJ2"],
    "B03": ["sabit","-SJ3"],
    "B04": ["sabit","-SG1"],
    "B05": ["sabit","-SG2"],
    "B06": ["sabit","-SJ4"],
    "B07": ["sabit","-SJ5"],
    "B08": ["sabit","-SJ6"],
    "B09": ["sabit","-SJ7"],
    "B10": ["sabit","-SJ8"],
    "BR01": ["tank",1,"-EM1"],
    "BR02": ["tank",2,"-EM1"],
    "BR03": ["tank",3,"-EM1"],
    "BR04": ["tank",4,"-EM1"],
    "BR05": ["sabit","=HP1-EM1"],
    "CS01": ["tank",1,"-BB1"],
    "CS02": ["tank",2,"-BB1"],
    "CS03": ["tank",3,"-BB1"],
    "CS04": ["tank",4,"-BB1"],
    "ENC01": ["yer","-BG1"],
    "F01": ["sabit","-FC1"],
    "F02": ["sabit","-FC2"],
    "F03": ["sabit","-FC3"],
    "F04": ["sabit","-FC4"],
    "F05": ["sabit","-FC5"],
    "F06": ["sabit","-FC6"],
    "FC01": ["sabit","-FB1"],
    "FC02": ["sabit","-FB2"],
    "FC03": ["sabit","-FB3"],
    "FC04": ["sabit","-FB4"],
    "FC05": ["sabit","-FB5"],
    "FC06": ["sabit","-FB6"],
    "FC07": ["sabit","-FC7"],
    "FC08": ["sabit","-FC8"],
    "FC09": ["sabit","-FC9"],
    "FC10": ["sabit","-FC10"],
    "FE01": ["yer","-GQ1"],
    "FE02": ["sabit","=HP1-GQ1"],
    "FE03": ["sabit","=HP2-GQ1"],
    "FE04": ["sabit","=HP1-GQ2"],
    "FE05": ["sabit","=HP2-GQ2"],
    "FE06": ["sabit","=HP3-GQ2"],
    "FE07": ["sabit","=HP4-GQ2"],
    "GE01": ["yer","-MA1"],
    "GE02": ["yer","-MA2"],
    "GE03": ["sabit","=GM1-MA1"],
    "GE04": ["yer","-NB1-MA1"],
    "GE05": ["sira","GL",1,"-MA1"],
    "GE06": ["sira","HQ",1,"-MA1"],
    "GE07": ["sira","HQ",2,"-MA1"],
    "GE08": ["sira","GL",4,"-MA1"],
    "GE09": ["sira","GL",5,"-MA1"],
    "INV01": ["yer","-TA1"],
    "INV02": ["yer","-TA2"],
    "INV03": ["sira","GL",1,"-TA1"],
    "INV04": ["sira","GL",6,"-TA1"],
    "L01": ["sabit","-PF1"],
    "L02": ["yer","-EA1"],
    "L03": ["sabit","-EA1"],
    "LS01": ["tank",1,"-BL1"],
    "LS02": ["tank",1,"-BL2"],
    "LS03": ["tank",1,"-BL3"],
    "LS04": ["tank",2,"-BL1"],
    "LS05": ["tank",2,"-BL2"],
    "LS06": ["tank",2,"-BL3"],
    "LS07": ["tank",3,"-BL1"],
    "LS08": ["tank",3,"-BL2"],
    "LS09": ["tank",3,"-BL3"],
    "LS10": ["tank",4,"-BL1"],
    "LS11": ["tank",4,"-BL2"],
    "LS12": ["tank",4,"-BL3"],
    "LS13": ["yer","-BL1"],
    "LS14": ["yer","-BL2"],
    "LS15": ["yer","-BL3"],
    "LS16": ["yer","-BL4"],
    "LS17": ["sabit","=CL1-BL1"],
    "LS18": ["sabit","=CL1-BL2"],
    "LS19": ["sabit","=CL1-BL3"],
    "LS20": ["sabit","=CL1-BL4"],
    "LS21": ["sabit","=GQ2-BL3"],
    "LS22": ["sabit","=GQ2-BL1"],
    "LS23": ["sabit","=CN1-BL1"],
    "LS24": ["sabit","=CN2-BL1"],
    "LS25": ["sabit","=CN3-BL1"],
    "LS26": ["sabit","=XK1-BL1"],
    "PE01": ["pompa",1,"-GP1"],
    "PE02": ["pompa",2,"-GP1"],
    "PE03": ["pompa",3,"-GP1"],
    "PE04": ["pompa",4,"-GP1"],
    "PE05": ["sabit","=CL1-GP1"],
    "PE06": ["sabit","=GQ2-GQ1"],
    "PE07": ["yer","-GP1"],
    "PE08": ["sira","HQ",4,"-GP1"],
    "PE09": ["sira","HQ",4,"-GP2"],
    "PE10": ["sabit","=CN1-GP1"],
    "PE11": ["sabit","=CN2-GP1"],
    "PE12": ["sabit","=CN3-GP1"],
    "PE13": ["sira","HQ",3,"-GP1"],
    "PE14": ["sabit","=HM1-GP1"],
    "PHS01": ["tank",1,"-BQ1"],
    "PHS02": ["tank",2,"-BQ1"],
    "PHS03": ["tank",3,"-BQ1"],
    "PHS04": ["tank",4,"-BQ1"],
    "PHS05": ["yer","-BQ1"],
    "PPS01": ["yer","-NB1-BG1"],
    "PPS02": ["yer","-NB1-BG2"],
    "PPS03": ["tank",1,"-QM11-BG1"],
    "PPS04": ["tank",1,"-QM11-BG2"],
    "PPS05": ["tank",1,"-QM12-BG1"],
    "PPS06": ["tank",1,"-QM12-BG2"],
    "PPS07": ["tank",2,"-QM11-BG1"],
    "PPS08": ["tank",2,"-QM11-BG2"],
    "PPS09": ["tank",2,"-QM12-BG1"],
    "PPS10": ["tank",2,"-QM12-BG2"],
    "PPS11": ["yer","-QM3-BG1"],
    "PPS12": ["yer","-QM3-BG2"],
    "PPS13": ["banyo",1,"-GM1-BG1"],
    "PPS14": ["banyo",1,"-GM1-BG3"],
    "PPS15": ["banyo",1,"-GM1-BG2"],
    "PPS16": ["banyo",2,"-GM1-BG1"],
    "PPS17": ["banyo",2,"-GM1-BG3"],
    "PPS18": ["banyo",2,"-GM1-BG2"],
    "PPS19": ["banyo",3,"-GM1-BG1"],
    "PPS20": ["banyo",3,"-GM1-BG3"],
    "PPS21": ["banyo",3,"-GM1-BG2"],
    "PPS22": ["banyo",4,"-GM1-BG1"],
    "PPS23": ["banyo",4,"-GM1-BG3"],
    "PPS24": ["banyo",4,"-GM1-BG2"],
    "PPS25": ["tank",3,"-QM11-BG1"],
    "PPS26": ["tank",3,"-QM11-BG2"],
    "PPS27": ["tank",3,"-QM12-BG1"],
    "PPS28": ["tank",3,"-QM12-BG2"],
    "PPS29": ["tank",4,"-QM11-BG1"],
    "PPS30": ["tank",4,"-QM11-BG2"],
    "PPS31": ["tank",1,"-NB1-BG1"],
    "PPS32": ["tank",1,"-NB1-BG2"],
    "PPS33": ["tank",2,"-NB1-BG1"],
    "PPS34": ["tank",2,"-NB1-BG2"],
    "PPS35": ["tank",3,"-NB1-BG1"],
    "PPS36": ["tank",3,"-NB1-BG2"],
    "PRS01": ["yer","-BG2"],
    "PRS02": ["yer","-BG3"],
    "PRS03": ["sira","GL",1,"-BG1"],
    "PRS04": ["sira","GL",2,"-BG1"],
    "PRS05": ["sira","GL",3,"-BG1"],
    "PRS06": ["sira","GL",1,"-BG2"],
    "PRS07": ["sira","GL",2,"-BG2"],
    "PRS08": ["sira","GL",3,"-BG2"],
    "PS01": ["tank",1,"-BP1"],
    "PS02": ["tank",2,"-BP1"],
    "PS03": ["tank",3,"-BP1"],
    "PS04": ["tank",4,"-BP1"],
    "PS05": ["sabit","=GQ2-BP1"],
    "PS06": ["sabit","=WP1-BP1"],
    "PS07": ["sabit","=GQ1-BP1"],
    "PS08": ["sabit","=GQ1-BP2"],
    "PS09": ["sabit","=GQ1-BP3"],
    "R01": ["tank",1,"-EB1"],
    "R02": ["tank",1,"-EB2"],
    "R03": ["tank",1,"-EB3"],
    "R04": ["tank",1,"-EB4"],
    "R05": ["tank",1,"-EB5"],
    "R06": ["tank",2,"-EB1"],
    "R07": ["tank",2,"-EB2"],
    "R08": ["tank",2,"-EB3"],
    "R09": ["tank",2,"-EB4"],
    "R10": ["tank",2,"-EB5"],
    "R11": ["tank",3,"-EB1"],
    "R12": ["tank",3,"-EB2"],
    "R13": ["tank",3,"-EB3"],
    "R14": ["tank",3,"-EB4"],
    "R15": ["tank",3,"-EB5"],
    "R16": ["tank",4,"-EB1"],
    "R17": ["tank",4,"-EB2"],
    "R18": ["tank",4,"-EB3"],
    "R19": ["tank",4,"-EB4"],
    "R20": ["tank",4,"-EB5"],
    "R21": ["sabit","=HP1-EB1"],
    "R22": ["sabit","=HP2-EB1"],
    "R23": ["sabit","=HP3-EB1"],
    "R24": ["sabit","=HP4-EB1"],
    "R25": ["sabit","=HP5-EB1"],
    "R26": ["sabit","=HP6-EB1"],
    "SS01": ["yer","-BG6"],
    "SS02": ["yer","-NB1-QS1"],
    "SS03": ["yer","-BG7"],
    "SS04": ["yer","-NB1-BG7"],
    "SS05": ["tank",1,"-NB1-BG5"],
    "SS06": ["tank",2,"-NB1-BG5"],
    "SS07": ["tank",3,"-NB1-BG5"],
    "SS08": ["tank",4,"-NB1-BG5"],
    "SS09": ["tank",5,"-NB1-BG5"],
    "SS10": ["tank",6,"-NB1-BG5"],
    "SS11": ["tank",7,"-NB1-BG5"],
    "SW01": ["yer","-NB1-BG3"],
    "SW02": ["yer","-NB1-BG4"],
    "SW03": ["tank",1,"-NB1-BG3"],
    "SW04": ["tank",1,"-NB1-BG4"],
    "SW05": ["tank",2,"-NB1-BG3"],
    "SW06": ["tank",2,"-NB1-BG4"],
    "SW07": ["tank",3,"-NB1-BG3"],
    "SW08": ["tank",3,"-NB1-BG4"],
    "SW09": ["tank",4,"-NB1-BG3"],
    "SW10": ["tank",4,"-NB1-BG4"],
    "SW11": ["yer","-BG4"],
    "SW12": ["yer","-BG5"],
    "SW13": ["yer","-BF1"],
    "SW14": ["yer","-BF2"],
    "SW15": ["yer","-BF3"],
    "SW16": ["yer","-BF4"],
    "SW18": ["yer","-NB1-BG5"],
    "SWB01": ["tank",1,"-QM4-BG1"],
    "SWB02": ["tank",2,"-QM4-BG1"],
    "SWB03": ["tank",3,"-QM4-BG1"],
    "SWB04": ["tank",4,"-QM4-BG1"],
    "SWB05": ["yer","-QM9-BG1"],
    "SWB06": ["yer","-QM10-BG1"],
    "SWB07": ["sabit","=HP1-QM1-BG1"],
    "SWB08": ["sabit","=HP2-QM1-BG1"],
    "SWB09": ["yer","-QM1-BG1"],
    "SWB10": ["yer","-QM2-BG1"],
    "SWB11": ["yer","-QM8-BG1"],
    "SWB12": ["yer","-QM7-BG1"],
    "SWB13": ["yer","-QM6-BG1"],
    "SWB14": ["yer","-QM4-BG1"],
    "SWB15": ["yer","-QM5-BG1"],
    "SWB16": ["tank",1,"-QM7-BG1"],
    "SWB17": ["tank",2,"-QM7-BG1"],
    "SWB18": ["tank",3,"-QM7-BG1"],
    "SWB19": ["tank",4,"-QM7-BG1"],
    "SWB20": ["tank",1,"-QM1-BG1"],
    "SWB21": ["tank",2,"-QM1-BG1"],
    "SWB22": ["tank",3,"-QM1-BG1"],
    "SWB23": ["tank",4,"-QM1-BG1"],
    "SWB24": ["tank",1,"-QM3-BG1"],
    "SWB25": ["tank",2,"-QM3-BG1"],
    "SWB26": ["tank",3,"-QM3-BG1"],
    "SWB27": ["tank",1,"-QM2-BG1"],
    "SWB28": ["tank",2,"-QM2-BG1"],
    "SWB29": ["tank",3,"-QM2-BG1"],
    "SWB30": ["sira","HQ",4,"-QM1-BG1"],
    "SWB31": ["tank",1,"-QM10-BG1"],
    "SWB32": ["tank",1,"-QM8-BG1"],
    "SWB33": ["tank",2,"-QM8-BG1"],
    "SWB34": ["tank",3,"-QM8-BG1"],
    "SWB35": ["sabit","=WP1-QM1-BG1"],
    "SWB36": ["sabit","=GM1-QM1-BG1"],
    "SWB37": ["sabit","=GM1-QM2-BG1"],
    "SWB38": ["tank",1,"-QM6-BG1"],
    "SWB39": ["tank",2,"-QM6-BG1"],
    "SWB40": ["tank",1,"-QM5-BG1"],
    "SWB41": ["tank",2,"-QM5-BG1"],
    "SWB42": ["tank",1,"-QM9-BG1"],
    "SWB43": ["tank",2,"-QM9-BG1"],
    "SWB44": ["yer","-QM7-BG1"],
    "SWB45": ["yer","-QM11-BG1"],
    "SWB46": ["tank",1,"-QM1"],
    "SWB47": ["tank",2,"-QM1"],
    "T01": ["termik",1],
    "T02": ["termik",2],
    "T03": ["termik",3],
    "T04": ["termik",4],
    "TC01": ["tank",1,"-BT1"],
    "TC02": ["tank",2,"-BT1"],
    "TC03": ["tank",3,"-BT1"],
    "TC04": ["tank",4,"-BT1"],
    "TC05": ["sabit","=HP1-BT1"],
    "TC06": ["sabit","=HP2-BT1"],
    "TC07": ["yer","-BT1"],
    "TD01": ["banyo",1,"-EV1"],
    "TD02": ["banyo",2,"-EV1"],
    "TD03": ["banyo",3,"-EV1"],
    "TD04": ["banyo",4,"-EV1"],
    "TD05": ["banyo",5,"-EV1"],
    "TD06": ["banyo",6,"-EV1"],
    "TD07": ["banyo",7,"-EV1"],
    "TD08": ["banyo",8,"-EV1"],
    "TD09": ["banyo",9,"-EV1"],
    "TD10": ["banyo",10,"-EV1"],
    "V01": ["tank",1,"-QM4-MB1"],
    "V02": ["tank",2,"-QM4-MB1"],
    "V03": ["tank",3,"-QM4-MB1"],
    "V04": ["tank",4,"-QM4-MB1"],
    "V05": ["yer","-QM9-MB1"],
    "V06": ["yer","-QM10-MB1"],
    "V07": ["sabit","=HP1-QM1-MB1"],
    "V08": ["sabit","=HP2-QM1-MB1"],
    "V09": ["yer","-QM1-MB1"],
    "V10": ["yer","-QM2-MB1"],
    "V11": ["yer","-QM8-MB1"],
    "V12": ["yer","-QM7-MB1"],
    "V13": ["yer","-QM6-MB1"],
    "V14": ["yer","-QM4-MB1"],
    "V15": ["yer","-QM5-MB1"],
    "V16": ["tank",1,"-QM7-MB1"],
    "V17": ["tank",2,"-QM7-MB1"],
    "V18": ["tank",3,"-QM7-MB1"],
    "V19": ["tank",4,"-QM7-MB1"],
    "V20": ["tank",1,"-QM1-MB1"],
    "V21": ["tank",2,"-QM1-MB1"],
    "V22": ["tank",3,"-QM1-MB1"],
    "V23": ["tank",4,"-QM1-MB1"],
    "V24": ["tank",1,"-QM3-MB1"],
    "V25": ["tank",2,"-QM3-MB1"],
    "V26": ["tank",3,"-QM3-MB1"],
    "V27": ["tank",1,"-QM2-MB1"],
    "V28": ["tank",2,"-QM2-MB1"],
    "V29": ["tank",3,"-QM2-MB1"],
    "V30": ["sira","HQ",4,"-QM1-MB1"],
    "V31": ["tank",1,"-QM11-MB1"],
    "V32": ["tank",1,"-QM11-MB2"],
    "V33": ["tank",2,"-QM11-MB1"],
    "V34": ["tank",2,"-QM11-MB2"],
    "V35": ["tank",3,"-QM11-MB1"],
    "V36": ["tank",3,"-QM11-MB2"],
    "V37": ["tank",4,"-QM11-MB1"],
    "V38": ["tank",4,"-QM11-MB2"],
    "V39": ["yer","-QM3-MB1"],
    "V40": ["yer","-QM3-MB2"],
    "V41": ["sabit","=GM1-QM1-MB1"],
    "V42": ["sabit","=GM1-QM2-MB1"],
    "V43": ["tank",1,"-NB1-MB1"],
    "V44": ["tank",2,"-NB1-MB1"],
    "V45": ["tank",3,"-NB1-MB1"],
    "V46": ["tank",4,"-NB1-MB1"],
    "V47": ["sabit","=GQ1-QM1-MB1"],
    "V48": ["yer","-NB1-MB1"],
    "V49": ["yer","-NB1-MB2"],
    "V50": ["tank",1,"-QM6-MB1"],
    "V51": ["tank",2,"-QM6-MB1"],
    "V52": ["tank",3,"-QM6-MB1"],
    "V53": ["tank",4,"-QM6-MB1"],
    "V54": ["tank",1,"-QM5-MB1"],
    "V55": ["tank",2,"-QM5-MB1"],
    "V56": ["tank",3,"-QM5-MB1"],
    "V57": ["tank",4,"-QM5-MB1"],
    "V58": ["yer","-QM11-MB1"],
    "V59": ["tank",1,"-QM9-MB1"],
    "V60": ["tank",2,"-QM9-MB1"],
    "V61": ["banyo",1,"-GM1-MB1"],
    "V62": ["banyo",1,"-GM1-MB2"],
    "V63": ["banyo",2,"-GM1-MB1"],
    "V64": ["banyo",2,"-GM1-MB2"],
    "V65": ["banyo",3,"-GM1-MB1"],
    "V66": ["banyo",3,"-GM1-MB2"],
    "V67": ["tank",1,"-NB1-MB1"],
    "V68": ["tank",1,"-NB1-MB2"],
    "V69": ["tank",2,"-NB1-MB1"],
    "V70": ["tank",2,"-NB1-MB2"],
    "V71": ["tank",3,"-NB1-MB1"],
    "V72": ["tank",3,"-NB1-MB2"],
    "VE01": ["yer","-MA3"],
    "VE02": ["yer","-MA4"],
    "VE03": ["yer","-MA5"],
    "VE04": ["yer","-MA6"],
    "VE05": ["yer","-MA7"]
  };
  /* TABLO SONU */

  /* Yuvaların makinedeki sırası: konveyörde yükleme (4, 5) önce, proses (1–3), taşıma (6) sonda; ayırmada sıyırıcılar önce */
  const SIRA = { GL: [4, 5, 1, 2, 3, 6], HQ: [1, 2, 3, 4] };
  const BANYOLU_MODEL = /\b(ULT|RTS)\b/i;
  const TANK_KURALI = new Set(['pompa', 'tank', 'banyo', 'termik']);
  /* Pompa ve termiği göreve göre numaralıdır (PE01 Ön yıkama, PE02 Yıkama, PE03 Ön durulama, PE04 Durulama); standart tank
     düzenleri (karar 3.3): tank sayısı → tankların görevleri sırayla */
  const POMPA_KURALI = new Set(['pompa', 'termik']);
  const DUZEN = { 1: [2], 2: [2, 4], 3: [1, 2, 4], 4: [1, 2, 3, 4] };
  const buyuk = (k) => String(k == null ? '' : k).trim().toUpperCase();
  const kurali = (kod) => TABLO[buyuk(kod)] || null;

  /** Projenin ayarı (proje.json): { iec, tip: 'depo' | 'banyo' }; tip yazılmamışsa modelden (ULT, RTS banyolu) */
  function ayar(meta) {
    const m = meta || {};
    const tip = m.makineTipi === 'banyo' || m.makineTipi === 'depo' ? m.makineTipi : BANYOLU_MODEL.test(String(m.model || '')) ? 'banyo' : 'depo';
    return { iec: m.kodSistemi === 'iec81346', tip };
  }

  /**
   * Çizimdeki kodlardan ve tank sembollerinden sıralar.
   * @param kodlar ML kodları · tanklar çizimdeki tank sembollerinin katalog numaraları
   */
  function sirala(kodlar, tanklar) {
    const tank = new Set((tanklar || []).filter((x) => Number.isFinite(x)));
    const pompa = new Set();
    const yuva = { GL: new Set(), HQ: new Set() };
    for (const k of kodlar || []) {
      const r = kurali(k);
      if (!r) continue;
      if (POMPA_KURALI.has(r[0])) pompa.add(r[1]);
      else if (TANK_KURALI.has(r[0])) tank.add(r[1]);
      else if (r[0] === 'sira') yuva[r[1]].add(r[2]);
    }
    // Pompa görevinin tankına gider (karar 3.3, 7.1). Pompanın katalog tankından çizimde başka parça yoksa (ör. tek tanklı
    // makinede "1. Proses Tankı" kodlarıyla Yıkama pompası PE02) tank sayısının standart düzeninde görevinin yerindeki tanka
    // bağlanır. O tankın kendi pompası varsa ya da görev düzende yoksa pompa ayrı tank sayılır.
    const gorevTanki = new Map();
    if (tank.size) {
      const sirali = [...tank].sort((a, b) => a - b);
      const duzen = DUZEN[sirali.length] || [];
      const dolu = new Set([...pompa].filter((p) => tank.has(p)));
      for (const p of [...pompa].filter((x) => !tank.has(x)).sort((a, b) => a - b)) {
        const hedef = sirali[duzen.indexOf(p)];
        if (hedef === undefined || dolu.has(hedef)) continue;
        gorevTanki.set(p, hedef);
        dolu.add(hedef);
      }
    }
    for (const p of pompa) if (!gorevTanki.has(p)) tank.add(p);
    const tankSira = new Map([...tank].sort((a, b) => a - b).map((k, i) => [k, i + 1]));
    const yuvaSira = {};
    for (const a of Object.keys(SIRA)) yuvaSira[a] = new Map(SIRA[a].filter((s) => yuva[a].has(s)).map((s, i) => [s, i + 1]));
    return { tankSira, yuvaSira, tankSayisi: tankSira.size, gorevTanki };
  }

  /** Katalog tank numarasının tanıtımı ("=CM1"): b = { tip, sira } */
  function tankTanitimi(tankNo, b) {
    const n = b.sira.tankSira.get(tankNo) || tankNo;
    return `=${b.tip === 'banyo' ? 'HK' : 'CM'}${n}`;
  }

  /** Pompanın (ve termiğinin) bağlandığı katalog tankı: görev eşlemesi varsa o, yoksa kendi numarası */
  const pompaTanki = (no, b) => (b.sira.gorevTanki && b.sira.gorevTanki.get(no)) || no;

  /** Yıkama yerinin (kabin) tanıtımı: depo tanklı makinede =HK1, banyolu makinede banyolardan sonra */
  const yerTanitimi = (b) => `=HK${b.tip === 'banyo' ? b.sira.tankSayisi + 1 : 1}`;

  /** ML kodunun tanıtımı; kuralı yoksa ya da yer tutucuysa null. b = { tip, sira: sirala(...) } */
  function tanitim(kod, b) {
    const r = kurali(kod);
    if (!r) return null;
    switch (r[0]) {
      case 'pompa': return `${tankTanitimi(pompaTanki(r[1], b), b)}${r[2]}`;
      case 'tank': return `${tankTanitimi(r[1], b)}${r[2]}`;
      case 'banyo': return `=HK${b.sira.tankSira.get(r[1]) || r[1]}${r[2]}`;
      case 'termik': return `${tankTanitimi(pompaTanki(r[1], b), b)}-FC1`;
      case 'yer': return `${yerTanitimi(b)}${r[1]}`;
      case 'sira': return `=${r[1]}${b.sira.yuvaSira[r[1]].get(r[2]) || r[2]}${r[3]}`;
      case 'sabit': return r[1];
      default: return null;
    }
  }

  /* ─── Açık projenin bağlamı: ekrandaki ve belgedeki bütün yazılar buradan ─────────────────
     ayarla(meta, kaynak): kaynak() → { kodlar: [ML kodu], tanklar: [katalog tank no] } (her çağrıda güncel çizimden).
     IEC projesi değilse bağlam yoktur, goster() kodu olduğu gibi verir. */
  let etkin = null;
  let onbellek = null;
  function ayarla(meta, kaynak) {
    const a = ayar(meta);
    etkin = a.iec ? { tip: a.tip, kaynak } : null;
    onbellek = null;
  }
  function baglam() {
    if (!etkin) return null;
    const v = (typeof etkin.kaynak === 'function' ? etkin.kaynak() : etkin.kaynak) || {};
    const kodlar = [...new Set((v.kodlar || []).map(buyuk).filter(Boolean))].sort();
    const tanklar = [...new Set(v.tanklar || [])].sort((a, b) => a - b);
    const imza = `${etkin.tip}|${kodlar.join(',')}|${tanklar.join(',')}`;
    if (!onbellek || onbellek.imza !== imza) onbellek = { imza, kodlar, b: { tip: etkin.tip, sira: sirala(kodlar, tanklar) } };
    return onbellek.b;
  }
  /** Ekrana ve belgeye yazılacak kod: IEC projesinde tanıtım (kuralı yoksa ML kodu), değilse ML kodu */
  function goster(kod) {
    const k = String(kod == null ? '' : kod).trim();
    if (!k) return k;
    const b = baglam();
    return (b && tanitim(k, b)) || k;
  }
  /** Tank sembolünün tanıtımı (IEC projesinde), değilse '' */
  function tank(tankNo) {
    const b = baglam();
    return b && Number.isFinite(tankNo) ? tankTanitimi(tankNo, b) : '';
  }
  /** Yıkama yeri (kabin) sembolünün tanıtımı (IEC projesinde), değilse '' */
  function yer() {
    const b = baglam();
    return b ? yerTanitimi(b) : '';
  }
  /** Kodsuz kutu sembolünün tanıtımı (IEC projesinde): su tankı (katalog numarasıyla), yıkama hücresi / tünel, kurutma hücresi.
      Başka sembolde '' (vakum hücresi gibi karşılığı kesin olmayanlara tanıtım uydurulmaz). */
  function kutu(sembol, tankNo) {
    if (!baglam()) return '';
    if (Number.isFinite(tankNo)) return tank(tankNo);
    if (sembol === 'e.cabin' || sembol === 'e.tunnel') return yer();
    if (sembol === 'e.dryCell') return '=HP1';
    return '';
  }
  /** Metindeki katalog tank numarasını sıra numarasına çevirir: "2. Proses Tankı", "2. Process Tank", "2. Prozesstank", "2. Tank" */
  function tankNumarasi(metin, tankNo, yeni) {
    if (!metin || !Number.isFinite(tankNo) || !Number.isFinite(yeni) || tankNo === yeni) return metin;
    return String(metin).replace(new RegExp(`(^|[^\\d.])${tankNo}\\.(\\s+)(?=Proses Tank|Process Tank|Prozesstank|Tank)`, 'gi'), `$1${yeni}.$2`);
  }
  /** Bileşen adı ve açıklaması: IEC projesinde kodun kendi tankı tanıtımdaki sırayla anılır. Yıkama + Durulama makinesinde
      LS04 "2. Proses Tankı Alt Seviye Sensörü" =CM1-BL1 olur, adı da "1. Proses Tankı Alt Seviye Sensörü". ML projesinde,
      tank kuralı olmayan kodda ya da tank çizimde yoksa metin aynen kalır. */
  function ad(kod, metin) {
    const b = metin ? baglam() : null;
    const r = b ? kurali(kod) : null;
    if (!r || !TANK_KURALI.has(r[0])) return metin;
    const no = POMPA_KURALI.has(r[0]) ? pompaTanki(r[1], b) : r[1];
    return tankNumarasi(metin, r[1], b.sira.tankSira.get(no));
  }
  /** Yazılan tanıtım ("=CM1-BL1") → bu projede ona karşılık gelen ML kodu; yoksa null. Aynı tanıtıma düşen kodlardan
      çizimde olan önce gelir (tek tanklı makinede =CM1-GP1 çizimdeki PE02'dir, PE01 değil). */
  function mlKodu(yazilan) {
    const b = baglam();
    const t = buyuk(yazilan).replace(/\s+/g, '');
    if (!b || !t.startsWith('=') && !t.startsWith('-')) return null;
    for (const kod of [...onbellek.kodlar, ...Object.keys(TABLO)]) if (kurali(kod) && tanitim(kod, b) === t) return kod;
    return null;
  }
  /** Bu projede aynı tanıtıma düşen farklı ML kodları: [{ tanitim, kodlar }] */
  function cakismalar(kodlar) {
    const b = baglam();
    if (!b) return [];
    const m = new Map();
    for (const k of new Set((kodlar || []).map(buyuk).filter(Boolean))) {
      const t = tanitim(k, b);
      if (!t) continue;
      if (!m.has(t)) m.set(t, []);
      m.get(t).push(k);
    }
    return [...m].filter(([, l]) => l.length > 1).map(([t, l]) => ({ tanitim: t, kodlar: l }));
  }

  return { TABLO, SIRA, ayar, sirala, tanitim, tankTanitimi, tankNumarasi, ayarla, baglam, goster, ad, tank, yer, kutu, mlKodu, cakismalar, aktif: () => !!etkin };
});
