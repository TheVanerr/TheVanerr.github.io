/* Hazır makine şablonları: standart bir makinenin P&ID'si tek tıkla çizilir.
   Makineler gruplara ayrılır (MST, LYM…); her makinede standart ekipman listesi, seçilebilen opsiyonlar
   ve çizim fonksiyonu vardır. Opsiyon ekipmanı kırmızı (opsiyon) çizilir. Şablon şemayı ve lejantı çizer;
   açıklama yazısı çizilmez.

   Yeni makine eklemek: bir tanım nesnesi yazıp GROUPS'taki grubuna (ya da yeni gruba) koyun.
     id, name, summary   kimlik, menüdeki ad, tek satır açıklama
     standard            menüde "Standart" altında listelenen ekipman (yalnız gösterim)
     options             [{ id, name, detail, tek }] menüdeki kutular; draw() seçilenleri opts[id] ile alır.
                         Aynı "tek" değerini taşıyan opsiyonlardan yalnız biri seçilebilir (ör. fan tipi / blower tipi).
     size                sayfa boyutu (A3, A2…)
     draw(d, opts, lang) çizer; d = drawer(sheet): sym, line, bus, text, junction, legend yardımcıları
   Kod listesinde karşılığı olan ekipmana ML kodu verilir (R01, TC01, LS01, PE02…); olmayana kod verilmez,
   bileşen adı (ad: {tr, en, de}) yazılır: çizimde ve açıklama sayfasında belge dilinde görünür.
   Sinyal hatları kaynağına göre ayrı çizilir: bağlantı mantığı hattı kaynaktan ekipmana izler, iki sensör
   aynı bağlantı noktasında birleşirse biri ötekinin ekipmanını da kilitliyor sayılır. */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./symbols.js'), require('./model.js'), () => require('./sheet.js'));
  } else {
    root.PidTemplates = factory(root.PidSymbols, root.PidModel, () => root.PidSheet);
  }
})(typeof self !== 'undefined' ? self : this, function (Sym, Model, getSheet) {
  'use strict';

  const L3 = (tr, en, de) => ({ tr, en, de });

  /** Sayfaya çizim yardımcıları; konan her şey items'a girer.
      used: çizimde zaten kullanılan kodlar; aynı kod ikinci kez konmaz, boş bırakılıp skipped'e yazılır.
      scale: sembol boyutu (0,9 = %90); tank, hücre ve sepet gibi boyutlananlar verilen ölçüyle çizilir. */
  function drawer(sheet, used, lang, scale) {
    const items = [];
    const skipped = [];
    const keep = (it) => {
      items.push(it);
      return it;
    };
    const point = (a) => Model.anchorPoint(sheet, a);
    const d = {
      sheet,
      items,
      skipped,
      sym: (id, x, y, props) => {
        const p = Object.assign({}, props);
        if (p.tag && used && used.has(String(p.tag).toUpperCase())) {
          skipped.push(p.tag);
          p.tag = '';
        }
        const def = Sym.get(id);
        if (scale && scale !== 1 && p.scale === undefined && def && !def.resizable) p.scale = scale;
        return keep(Model.addSymbol(sheet, id, x, y, p));
      },
      /** a, b: { node, port } ya da { node, side, t }; props.via: hattın köşeleri */
      line: (a, b, props) => {
        // Hat her zaman elle çizilmiş gibi verilen köşelerden geçer (köşe yoksa düz); kendiliğinden yönlendirilmez
        const p = Object.assign({}, props);
        const pa = point(a);
        const pb = point(b);
        p.path = [[pa.x, pa.y], ...(p.via || []), [pb.x, pb.y]];
        p.manual = true;
        delete p.via;
        return keep(Model.addLine(sheet, a, b, p));
      },
      /**
       * Bir kaynaktan birkaç ekipmana giden sinyal: kaynaktan yatay ya da dikey bir hatta (y = lane ya da x = lane) iner,
       * hat üzerinde her ekipman için bağlantı noktası konur, oradan ekipmana dik iner.
       * targets: [{ at: bağlantı ucu, x | y: hattaki yeri, via: inişten sonraki köşeler, optional }], kaynağa yakından uzağa.
       * Bir hat parçası yalnız opsiyon ekipmana gidiyorsa opsiyon çizilir.
       */
      bus: (from, path, lane, targets, props) => {
        const p = Object.assign({ kind: 'signal' }, props);
        const onLane = (t) => (lane.y !== undefined ? [t.x, lane.y] : [lane.x, t.y]);
        // Uçlarla ya da birbiriyle çakışan köşeler atılır
        const link = (a, b, via, optional) => {
          const pa = point(a);
          const pb = point(b);
          const same = (u, v) => Math.abs(u[0] - v[0]) < 1e-6 && Math.abs(u[1] - v[1]) < 1e-6;
          const pts = [];
          for (const v of via) if (!same(v, pts.length ? pts[pts.length - 1] : [pa.x, pa.y])) pts.push(v);
          while (pts.length && same(pts[pts.length - 1], [pb.x, pb.y])) pts.pop();
          return d.line(a, b, Object.assign({}, p, { via: pts, optional: p.optional || optional }));
        };
        const lines = [];
        let prev = null;
        targets.forEach((t, i) => {
          const corner = onLane(t);
          // Hat parçası yalnız opsiyon ekipmana gidiyorsa opsiyondur
          const rest = targets.slice(i).every((x) => x.optional);
          if (i === targets.length - 1) {
            lines.push(link(prev ? d.port(prev, 'C') : from, t.at, [...(prev ? [] : path), corner, ...(t.via || [])], rest));
            return;
          }
          const j = d.junction(corner[0], corner[1], rest || p.optional ? { optional: true } : null);
          lines.push(link(prev ? d.port(prev, 'C') : from, d.port(j, 'C'), prev ? [] : path, rest));
          lines.push(link(d.port(j, 'C'), t.at, t.via || [], !!t.optional));
          prev = j;
        });
        return lines;
      },
      junction: (x, y, props) => keep(Model.addSymbol(sheet, 'l.junction', x, y, props)),
      text: (x, y, text, props) => keep(Model.addText(sheet, x, y, text, props)),
      /** Lejant sayfanın bir köşesine; boyutu sayfadaki hat ve sembollere göre hemen hesaplanır */
      legend: (corner, props) => {
        const area = Model.geometry(sheet).inner;
        const right = /right/.test(corner);
        const bottom = /bottom/.test(corner);
        const item = keep(Model.addLegend(sheet, right ? area.x1 : area.x0 + 1, bottom ? area.y1 : area.y0 + 1));
        // maxRows: sütundaki en çok satır (az verilirse lejant alçalır, sütun sayısı artar)
        if (props && props.maxRows) item.maxRows = props.maxRows;
        const Sheet = getSheet();
        if (Sheet && Sheet.renderLegend) Sheet.renderLegend(item, sheet, { lang: lang || 'tr' });
        return item;
      },
      port: (node, id) => ({ node: node.id, port: id }),
      pt: point,
      /** Bağlantı ucunun sayfadaki yeri [x, y]: köşeler uçla aynı hizada verilsin diye */
      xy: (a) => {
        const p = point(a);
        return [p.x, p.y];
      },
      side: (node, side, t) => ({ node: node.id, side, t }),
      /** Kenarda verilen sayfa koordinatına düşen bağlantı ucu (T/B için x, L/R için y) */
      at: (node, side, v) => {
        const b = Model.boxOf(node);
        const t = side === 'T' || side === 'B' ? (v - b[0]) / (b[2] - b[0]) : (v - b[1]) / (b[3] - b[1]);
        return { node: node.id, side, t };
      }
    };
    return d;
  }

  /* ─── MST: elle yıkama kabinleri ─────────────────────── */

  const MST_ECO_02 = {
    id: 'mst-eco-02',
    name: 'MST ECO 02',
    summary: 'Elle yıkama kabini: fırça, yüksek basınçlı tabanca, cam hava bıçağı',
    size: 'A3',
    standard: [
      'Elle yıkama kabini ve altında yıkama tankı (kabinden tanka dönüş)',
      'Tank: 1 ısıtıcı (R01), 1 termokupl (TC01), 1 alt seviye sensörü (LS01)',
      'Fırça pompası → yıkama fırçası (basınçsız su)',
      'Besleme pompası → filtre → yüksek basınç pompası → yıkama tabancası',
      'Hava girişi → 3/2 valf → cam hava bıçakları ve hava tabancası',
      'Yıkama seçici 1-0-2 ve ayak pedalı (1: fırça, 2: tabanca, 1/2: hava)',
      'Isıtıcı seçici 1-0',
      'Hücre içi aydınlatma (L02) ve aydınlatma seçici 1-0'
    ],
    options: [
      {
        id: 'zamanSaati',
        name: 'Isıtıcı zaman saati (Theben SELEKTA 173)',
        detail: 'Isıtıcı seçici 1-0-2 olur: 2 konumunda ısıtıcı zaman saatinin programına göre açılıp kapanır.'
      }
    ],
    draw(d, opts) {
      const timer = !!opts.zamanSaati;

      /* Kabin ve altındaki tank; kabinin tabanından tanka dönüş */
      const cabin = d.sym('e.cabin', 230, 82, { w: 170, h: 72, note: 'ELDE YIKAMA KABİNİ' });
      const tank = d.sym('e.tank', 230, 160, { w: 170, h: 44, note: 'YIKAMA TANKI' });
      d.line(d.side(cabin, 'B', 0.5), d.side(tank, 'T', 0.5), { kind: 'process' });
      const tankTop = 138;
      const wall = (y) => d.side(tank, 'R', (y - tankTop) / 44);

      /* Tank: ısıtıcı tabanda; alt seviye sensörü ve termokupl sağ duvarda */
      const heater = d.sym('h.resistance', 250, 170, { tag: 'R01' });
      const level = d.sym('i.lsl', 330, 146, { tag: 'LS01' });
      const temp = d.sym('i.temp', 330, 162, { tag: 'TC01' });
      d.line(d.port(level, 'L'), wall(146), { kind: 'signal' });
      d.line(d.port(temp, 'L'), wall(162), { kind: 'signal' });
      // Termokupl ayar sıcaklığında ısıtıcıyı durdurur
      d.line(d.port(temp, 'D'), d.port(heater, 'R'), { kind: 'signal', via: [[330, 178], [270, 178], [270, 170]] });

      /* Kabin içi: fırça, yüksek basınçlı tabanca, cam hava bıçakları, hava tabancası, aydınlatma */
      const brush = d.sym('e.brush', 178, 96, { ad: L3('Yıkama Fırçası', 'Washing Brush', 'Waschbürste') });
      const gun = d.sym('e.gun', 240, 100, {
        ad: L3('Yüksek Basınçlı Yıkama Tabancası', 'High-Pressure Spray Gun', 'Hochdruck-Spritzpistole'),
        // Yazı tabancanın üstünde: besleme hattı alttan girer
        tagOffset: [0, -17]
      });
      const knife = d.sym('e.airKnife', 255, 64, {
        ad: L3('Cam Kurutma Hava Bıçakları', 'Window Drying Air Knives', 'Scheiben-Trocknungsluftmesser'),
        gorev: L3('Basınçlı havayı camın üzerine perde hâlinde üfler, camdaki su damlalarını sıyırır.',
          'Blows compressed air over the window as a curtain and strips the water drops off the glass.',
          'Bläst Druckluft als Luftvorhang über die Scheibe und streift die Wassertropfen ab.')
      });
      const airGun = d.sym('e.gun', 296, 92, { ad: L3('Hava Tabancası', 'Air Gun', 'Blaspistole') });
      const lamp = d.sym('i.lamp', 166, 58, { tag: 'L02' });

      /* Pompalar tankın altında: fırça pompası solda (akış sola), besleme → filtre → yüksek basınç sağa */
      const pumpY = 208;
      const brushPump = d.sym('p.centrifugal', 168, pumpY, { flip: true, ad: L3('Fırça Pompası', 'Brush Pump', 'Bürstenpumpe') });
      const feedPump = d.sym('p.centrifugal', 214, pumpY, { ad: L3('Besleme Pompası', 'Feed Pump', 'Zulaufpumpe') });
      const filter = d.sym('e.filter', 240, pumpY, {});
      const hpPump = d.sym('p.centrifugal', 266, pumpY, { ad: L3('Yüksek Basınç Pompası', 'High-Pressure Pump', 'Hochdruckpumpe') });
      const top = (pump, t) => d.side(pump, 'T', t);
      const bottom = (x) => d.side(tank, 'B', (x - 145) / 170);

      d.line(bottom(182), d.port(brushPump, 'L'), { kind: 'process', via: [[182, pumpY]] });
      d.line(d.port(brushPump, 'R'), d.port(brush, 'L'), { kind: 'process', via: [[118, pumpY], [118, 97]] });
      d.line(bottom(200), d.port(feedPump, 'L'), { kind: 'process', via: [[200, pumpY]] });
      d.line(d.port(feedPump, 'R'), d.port(filter, 'L'), { kind: 'process' });
      d.line(d.port(filter, 'R'), d.port(hpPump, 'L'), { kind: 'process' });
      d.line(d.port(hpPump, 'R'), d.port(gun, 'D'), { kind: 'process', via: [[345, pumpY], [345, 112], [235.9, 112]] });

      /* Basınçlı hava: giriş → 3/2 valf → cam hava bıçakları ve hava tabancası */
      const inlet = d.sym('l.inlet', 382, 66, { flip: true, note: 'BASINÇLI HAVA' });
      const valve = d.sym('n.valve32', 345, 56, {});
      d.line(d.port(inlet, 'R'), d.port(valve, 'P'), { kind: 'air', via: [[348.5, 66]] });
      const airSplit = d.junction(285, 36);
      d.line(d.port(valve, 'A'), d.port(airSplit, 'C'), { kind: 'air', via: [[348.5, 36]] });
      d.line(d.port(airSplit, 'C'), d.port(knife, 'U'), { kind: 'air', via: [[255, 36]] });
      d.line(d.port(airSplit, 'C'), d.port(airGun, 'L'), { kind: 'air', via: [[285, 89.5]] });

      /* Alt seviye: su yokken ısıtıcı ve üç pompa çalışmaz; hat tankın altından pompalara dallanır */
      d.line(d.port(level, 'U'), d.port(heater, 'U'), { kind: 'signal', via: [[330, 132], [262, 132], [262, 163], [250, 163]] });
      const busY = 196;
      const jHp = d.junction(270.2, busY);
      const jFeed = d.junction(218.2, busY);
      d.line(d.port(level, 'R'), d.port(jHp, 'C'), { kind: 'signal', via: [[340, 146], [340, busY]] });
      d.line(d.port(jHp, 'C'), top(hpPump, 0.85), { kind: 'signal' });
      d.line(d.port(jHp, 'C'), d.port(jFeed, 'C'), { kind: 'signal' });
      d.line(d.port(jFeed, 'C'), top(feedPump, 0.85), { kind: 'signal' });
      d.line(d.port(jFeed, 'C'), top(brushPump, 0.15), { kind: 'signal', via: [[163.8, busY]] });

      /* Komutlar solda: aydınlatma, yıkama seçici + ayak pedalı, ısıtıcı seçici (+ zaman saati) */
      const x = 52;
      const lightSel = d.sym('i.selector', x, 58, { ad: L3('Aydınlatma Seçici (1-0)', 'Lighting Selector (1-0)', 'Wahlschalter Beleuchtung (1-0)') });
      d.line(d.port(lightSel, 'R'), d.port(lamp, 'L'), { kind: 'signal' });

      const washSel = d.sym('i.selector', x, 96, { ad: L3('Yıkama Seçici (1-0-2)', 'Wash Selector (1-0-2)', 'Wahlschalter Waschen (1-0-2)') });
      const pedal = d.sym('i.pedal', x, 128, { ad: L3('Ayak Pedalı', 'Foot Switch', 'Fußschalter') });
      d.line(d.port(washSel, 'L'), d.port(pedal, 'L'), { kind: 'signal', via: [[36, 96], [36, 128]] });
      // Pedalın dalları; hattın etiketi yıkama seçicinin konumudur (1: fırça, 2: tabanca, 1 / 2: hava)
      const jPedal = d.junction(80, 128);
      d.line(d.port(pedal, 'R'), d.port(jPedal, 'C'), { kind: 'signal' });
      d.line(d.port(jPedal, 'C'), top(brushPump, 0.5), { kind: 'signal', label: '1', via: [[80, 192], [168, 192]] });
      const jTwo = d.junction(214, 188);
      d.line(d.port(jPedal, 'C'), d.port(jTwo, 'C'), { kind: 'signal', label: '2', via: [[86, 128], [86, 188]] });
      d.line(d.port(jTwo, 'C'), top(feedPump, 0.5), { kind: 'signal' });
      d.line(d.port(jTwo, 'C'), top(hpPump, 0.5), { kind: 'signal', via: [[266, 188]] });
      d.line(d.port(jPedal, 'C'), d.side(valve, 'L', 0.5), { kind: 'signal', label: '1 / 2', via: [[80, 28], [326, 28], [326, 56]] });

      const heatSel = d.sym('i.selector', x, 166, {
        ad: timer ? L3('Isıtıcı Seçici (1-0-2)', 'Heater Selector (1-0-2)', 'Wahlschalter Heizung (1-0-2)')
          : L3('Isıtıcı Seçici (1-0)', 'Heater Selector (1-0)', 'Wahlschalter Heizung (1-0)')
      });
      if (!timer) {
        d.line(d.port(heatSel, 'R'), d.port(heater, 'L'), { kind: 'signal', via: [[132, 166], [132, 170]] });
      } else {
        // Opsiyon: seçici 1'de doğrudan, 2'de zaman saatinin programıyla
        const jHeat = d.junction(132, 170);
        d.line(d.port(heatSel, 'R'), d.port(jHeat, 'C'), { kind: 'signal', label: '1', via: [[132, 166]] });
        d.line(d.port(jHeat, 'C'), d.port(heater, 'L'), { kind: 'signal' });
        const clock = d.sym('i.timer', x, 200, {
          optional: true,
          ad: L3('Zaman Saati (Theben SELEKTA 173)', 'Time Switch (Theben SELEKTA 173)', 'Zeitschaltuhr (Theben SELEKTA 173)')
        });
        d.line(d.port(heatSel, 'L'), d.port(clock, 'L'), { kind: 'signal', label: '2', optional: true, via: [[36, 166], [36, 200]] });
        d.line(d.port(clock, 'R'), d.port(jHeat, 'C'), { kind: 'signal', optional: true, via: [[132, 200]] });
      }

      d.legend('bottom-left');
    }
  };

  /* ─── LYM: döner sepetli parça yıkama ───────────────────
     Kapaklı yıkama hücresinde redüktörle dönen sepet; yıkama pompası tanktaki suyu püskürtme kollarına basar,
     su hücreden tanka döner. LYM 1 serisi: 950, 1150; LYM 2 serisi: 1350, 1500.
     Standart kumanda: Start / Stop (sepet redüktörü + pompa), ısıtıcı seçici 1-0. Start ve kapak switch'i
     (kilit opsiyonunda kapak kilidi de) interlocktan sepet redüktörüne ve pompalara gider: kapak açıkken çalışmazlar.
     Tankta su yokken pompa ve ısıtıcı çalışmaz; ısıtıcı ayar sıcaklığında durur. Buhar tahliye ve kurutma fanları
     panodaki zaman rölesiyle ayarlanan süre çalışır. Otomatik dolum (opsiyon) havasız solenoid vanayla: üst seviye
     sensörü suyu keser. LYM 1500'de her pompa bir kolu besler. Semboller %90 boyutta çizilir. */

  const LYM_SCALE = 0.9;
  const FAN_RELAY = ' Panodaki fan zaman rölesiyle ayarlanan süre çalışır.';

  const LYM_OPTIONS = {
    sepetKonum: {
      id: 'sepetKonum',
      name: 'Sepet konum sensörü (SW11)',
      detail: 'Endüktif sensör sepetin konumunu sepet redüktörüne bildirir.'
    },
    yagSiyirici: {
      id: 'yagSiyirici',
      name: 'Disk tipi yağ sıyırıcı (GE06)',
      detail: '+0,09 kW. Tank yüzeyindeki yağı sıyırıp yağ tahliyesine verir; panoda yağ sıyırıcı seçicisi.'
    },
    hassasFiltre: {
      id: 'hassasFiltre',
      name: 'Hassas filtre (bez torbalı)',
      detail: 'Pompa çıkışında; pompa çalışınca su kendiliğinden süzülür, elektrik bağlantısı yok.'
    },
    interlock: {
      id: 'interlock',
      name: 'İnterlock kapak kilidi (SS02)',
      detail: 'Yıkama başlayınca kapağı kilitler; kilit doğrulanmadan sepet ve pompa çalışmaz.'
    },
    buharFani: {
      id: 'buharFani',
      name: 'Buhar tahliye fanı (FE01)',
      detail: '+0,37 kW. Yıkama bitince hücredeki buharı dışarı atar.' + FAN_RELAY,
      tek: 'buhar'
    },
    buharFaniYog: {
      id: 'buharFaniYog',
      name: 'Buhar tahliye fanı, yoğuşturmalı (FE01)',
      detail: '+0,18 kW. Buharı yoğuşturup suyu hücre üzerinden tanka döndürür; dış tahliye yok.' + FAN_RELAY,
      tek: 'buhar'
    },
    kurutmaFan: {
      id: 'kurutmaFan',
      name: 'Kurutma ünitesi, fan tipi (FE02 + R21)',
      detail: '+0,37 + 6 kW. Fan havayı kurutma rezistansından geçirip hücreye üfler.' + FAN_RELAY,
      tek: 'kurutma'
    },
    kurutmaBlower: {
      id: 'kurutmaBlower',
      name: 'Kurutma ünitesi, blower tipi (FE04 + R21)',
      detail: '+4 + 6 kW. Blower havayı kurutma rezistansından geçirip hücreye üfler.' + FAN_RELAY,
      tek: 'kurutma'
    },
    drenajPompasi: {
      id: 'drenajPompasi',
      name: 'Drenaj pompası (PE05)',
      detail: '+1,5 kW. Tankı boşaltır; panoda basılı tutulan boşaltma butonu.'
    },
    otomatikDolum: {
      id: 'otomatikDolum',
      name: 'Otomatik dolum (SWB46 + LS03)',
      detail: 'Şebeke suyu solenoid vanayla tanka girer (hava ve aktüatör yok); su üst seviye sensörü LS03\'e gelince vana kapanır.'
    },
    zamanSaati: {
      id: 'zamanSaati',
      name: 'Isıtıcı zaman saati (Theben SELEKTA 174)',
      detail: 'Isıtıcı seçici 1-0-2 olur: 2 konumunda ısıtıcı zaman saatinin programına göre açılıp kapanır.'
    }
  };

  /** LYM modeli: pompa ve ısıtıcı sayısı, püskürtme kolu sayısı, sepet konum sensörü standart mı */
  function lymMachine(spec) {
    const pumps = spec.pumps === 2
      ? [{ tag: 'PE02A', ad: L3('1. Yıkama Pompası', '1st Wash Pump', '1. Waschpumpe') }, { tag: 'PE02B', ad: L3('2. Yıkama Pompası', '2nd Wash Pump', '2. Waschpumpe') }]
      : [{ tag: 'PE02' }];
    const heaters = spec.heaters === 2 ? ['R01', 'R02'] : ['R01'];
    const pumpText = spec.pumps === 2 ? `2 yıkama pompası PE02A + PE02B (2 × ${spec.pumpKw} kW)` : `Yıkama pompası PE02 (${spec.pumpKw} kW, ${spec.flow} lt/dk)`;
    const standard = [
      `Yıkama hücresi, döner yıkama sepeti, sepet redüktörü GE01 (${spec.reducerKw} kW)`,
      pumpText,
      spec.arms === 2 ? (spec.pumps === 2 ? 'Çift püskürtme kolu: her pompa bir kolu besler' : 'Çift püskürtme kolu (pompa çıkışı T ile ikiye ayrılır)') : 'Tek püskürtme kolu',
      `Tank: ${heaters.length === 2 ? '2 ısıtıcı R01 + R02' : 'ısıtıcı R01'} (8,25 kW), termokupl TC01, alt seviye sensörü LS01`,
      'Kapak switch\'i SW18: kapak açıkken sepet ve pompa çalışmaz (interlock)',
      ...(spec.basketSensor ? ['Sepet konum sensörü SW11'] : []),
      'Start / Stop butonu (sepet ve pompa), ısıtıcı seçici 1-0',
      'Su el ile doldurulur; tank vanalı drenajla boşaltılır',
      `Kurulu güç ${spec.powerKw} kW, 380 V 3P + N + PE`
    ];
    const options = [
      ...(spec.basketSensor ? [] : [LYM_OPTIONS.sepetKonum]),
      LYM_OPTIONS.yagSiyirici, LYM_OPTIONS.hassasFiltre, LYM_OPTIONS.interlock,
      LYM_OPTIONS.buharFani, LYM_OPTIONS.buharFaniYog, LYM_OPTIONS.kurutmaFan, LYM_OPTIONS.kurutmaBlower,
      LYM_OPTIONS.drenajPompasi, LYM_OPTIONS.otomatikDolum, LYM_OPTIONS.zamanSaati
    ];
    return {
      id: spec.id,
      name: spec.name,
      summary: spec.summary,
      size: 'A3',
      scale: LYM_SCALE,
      standard,
      options,
      draw: (d, opts) => drawLym(d, opts, { pumps, heaters, arms: spec.arms, basketSensor: spec.basketSensor })
    };
  }

  function drawLym(d, opts, spec) {
    const K = LYM_SCALE;
    const timer = !!opts.zamanSaati;
    const basketSensor = spec.basketSensor || !!opts.sepetKonum;
    const basketOptional = !spec.basketSensor;
    const twoPumps = spec.pumps.length === 2;
    const twoHeaters = spec.heaters.length === 2;
    const drainPump = !!opts.drenajPompasi;
    const sig = (extra) => Object.assign({ kind: 'signal' }, extra);
    const OPT = { optional: true };

    /* Yerleşim: ortada hücre, altında tank; aralarında dönüş hattı ve otomatik dolum. Sağda yıkama pompası (tankın yan
       duvarından emer), yükselen hat, sepet redüktörü, interlock ve Start; solda pano komutları ve termokupl; üstte kapak,
       fanlar; lejant sol altta. Hat köşeleri bağlantı uçlarının gerçek yerinden hesaplanır (semboller %90). */
    const CX = 200;
    const W = 156;
    const cabinTop = 50;
    const cabinBottom = 116;
    const tankTop = 140;
    const tankBottom = 182;
    const rowY = 84; // sepet ekseni: redüktör, interlock, Start
    const armLowY = 112; // alt püskürtme kolu
    const RX = 312; // pompa çıkışından püskürtme kollarına yükselen hat
    const RX1 = 306; // LYM 1500: 1. pompadan alt kola
    const RX2 = 322; // LYM 1500: 2. pompadan üst kola
    const PX = 40; // pano sütunu
    const heaterY = 167; // ısıtıcılar; alt seviye hattı sağdan, termokupl hattı soldan bu hizada girer
    const pumpY = 156; // pompa, alt seviye sensörünün üstünde
    const lowerY = 198; // LYM 1500'ün ikinci pompası ya da drenaj pompası
    const fanY = 36;

    const cabin = d.sym('e.cabin', CX, (cabinTop + cabinBottom) / 2, { w: W, h: cabinBottom - cabinTop, note: 'YIKAMA HÜCRESİ', tagOffset: [-48, 0] });
    const tank = d.sym('e.tank', CX, (tankTop + tankBottom) / 2, { w: W, h: tankBottom - tankTop, note: 'YIKAMA TANKI' });
    // Hücreden tanka dönüş solda; tankın üstünden geçen hat yok
    d.line(d.at(cabin, 'B', 158), d.at(tank, 'T', 158), { kind: 'process', arrow: 'end' });
    const basket = d.sym('e.basket', CX, rowY, { w: 38, h: 38 });

    /* Püskürtme kolları: üstte; çift kolda altta da (ters çevrili). Su sağdan girer. */
    const armTop = d.sym('e.spray', CX, 55, { ad: spec.arms === 2 ? L3('Üst Püskürtme Kolu', 'Upper Spray Arm', 'Oberer Sprüharm') : L3('Püskürtme Kolu', 'Spray Arm', 'Sprüharm'), tagOffset: [32, -6] });
    const armBottom = spec.arms === 2
      ? d.sym('e.spray', CX, armLowY, { rot: 180, ad: L3('Alt Püskürtme Kolu', 'Lower Spray Arm', 'Unterer Sprüharm'), tagOffset: [32, -6] })
      : null;

    /* Sağ: sepet redüktörü (mili sola, sepete), interlock, Start / Stop */
    const gear = d.sym('d.gearmotor', 336, rowY, { tag: 'GE01', flip: true, tagOffset: [0, -14.5] });
    d.line(d.port(gear, 'R'), d.at(basket, 'R', rowY), { kind: 'mech' });
    const il = d.sym('i.interlock', 360, rowY, {});
    d.line(d.port(il, 'L'), d.port(gear, 'L'), sig());
    const start = d.sym('i.button', 386, rowY, { ad: L3('Start / Stop Butonu', 'Start / Stop Button', 'Start / Stopp-Taster') });
    d.line(d.port(start, 'L'), d.port(il, 'R'), sig());

    /* Kapak switch'i (standart) ve kapak kilidi (opsiyon) hücrenin üstünde; ikisi de interlocka üstten girer */
    const lid = d.sym('i.lid', 250, 40, { tag: 'SW18' });
    d.line(d.port(lid, 'D'), d.at(cabin, 'T', 250), sig());
    const lidUp = d.xy(d.port(lid, 'U'));
    const lidPath = [[lidUp[0], 26], [il.x, 26]];
    if (opts.interlock) {
      const lock = d.sym('s.lock', 268, 42, { tag: 'SS02', optional: true, tagOffset: [0, -18.7] });
      d.line(d.side(lock, 'B', 0.5), d.at(cabin, 'T', 268), sig(OPT));
      const jLock = d.junction(il.x, d.xy(d.port(lock, 'R'))[1]);
      d.line(d.port(lid, 'U'), d.port(jLock, 'C'), sig({ via: lidPath }));
      d.line(d.port(jLock, 'C'), d.port(il, 'U'), sig());
      d.line(d.port(lock, 'R'), d.port(jLock, 'C'), sig(OPT));
    } else {
      d.line(d.port(lid, 'U'), d.port(il, 'U'), sig({ via: lidPath }));
    }

    /* Sepet konum sensörü sepetin yanında; konumu redüktöre bildirir */
    if (basketSensor) {
      const pos = d.sym('i.prox', 246, 98, { tag: 'SW11', optional: basketOptional });
      d.line(d.port(pos, 'R'), d.at(gear, 'B', gear.x), sig({ optional: basketOptional, via: [[gear.x, 98]] }));
    }

    /* Yıkama pompası tankın sağ duvarından emer; alt seviye sensörü hemen altında, pompayı ve ısıtıcıları kilitler */
    // Pompa kodu altından giren hatların yanında; LYM 1500'de adıyla birlikte yükselen hatların sağında
    const pumpLabel = twoPumps ? [46, -7] : [8, 0];
    const pumpA = d.sym('p.centrifugal', 294, pumpY, Object.assign({ tagOffset: pumpLabel }, spec.pumps[0]));
    d.line(d.at(tank, 'R', pumpY), d.port(pumpA, 'L'), { kind: 'process' });
    const level = d.sym('i.lsl', 294, 178, { tag: 'LS01' });
    d.line(d.port(level, 'L'), d.at(tank, 'R', 178), sig());
    const jLevel = d.junction(294, heaterY);
    d.line(d.port(level, 'U'), d.port(jLevel, 'C'), sig());
    d.line(d.port(jLevel, 'C'), d.side(pumpA, 'B', 0.5), sig());

    /* Pompa çıkışı → (hassas filtre) → alt kol için T → üst kol. LYM 1500'de her pompa bir kolu besler. */
    const fineFilter = (x, left) => d.sym('e.filter', x, 132, { optional: true, ad: L3('Hassas Filtre', 'Fine Filter', 'Feinfilter'), tagOffset: [left ? -17 : 17, -10] });
    // Hattı (varsa) hassas filtreden geçirip kolun girişine bağlar
    const feed = (from, via, x, arm, armPort, armY) => {
      let a = from;
      let path = via;
      if (opts.hassasFiltre) {
        const filter = fineFilter(x, x < RX);
        d.line(a, d.port(filter, 'D'), { kind: 'process', via: path });
        a = d.port(filter, 'U');
        path = [];
      }
      d.line(a, d.port(arm, armPort), { kind: 'process', via: [...path, [x, armY]] });
    };
    let pumpB = null;
    if (twoPumps) {
      // LYM 1500: ikinci pompa birincinin altında, tankın tabanından emer. 1. pompa alt kola (içteki hat),
      // 2. pompa üst kola (dıştaki hat): hatlar birbirini kesmez.
      pumpB = d.sym('p.centrifugal', 294, lowerY, Object.assign({ tagOffset: pumpLabel }, spec.pumps[1]));
      d.line(d.at(tank, 'B', 272), d.port(pumpB, 'L'), { kind: 'process', via: [[272, lowerY]] });
      feed(d.port(pumpA, 'R'), [[RX1, pumpY]], RX1, armBottom, 'L', armLowY);
      feed(d.port(pumpB, 'R'), [[RX2, lowerY]], RX2, armTop, 'R', 55);
    } else {
      let riser = { a: d.port(pumpA, 'R'), via: [[RX, pumpY]] };
      if (opts.hassasFiltre) {
        const filter = fineFilter(RX, false);
        d.line(riser.a, d.port(filter, 'D'), { kind: 'process', via: riser.via });
        riser = { a: d.port(filter, 'U'), via: [] };
      }
      if (armBottom) {
        const jArm = d.junction(RX, armLowY);
        d.line(riser.a, d.port(jArm, 'C'), { kind: 'process', via: riser.via });
        d.line(d.port(jArm, 'C'), d.port(armBottom, 'L'), { kind: 'process' });
        riser = { a: d.port(jArm, 'C'), via: [] };
      }
      d.line(riser.a, d.port(armTop, 'R'), { kind: 'process', via: [...riser.via, [RX, 55]] });
    }

    /* Otomatik dolum (opsiyon): hücre ile tank arasında; şebeke suyu havasız solenoid vanadan tankın üstüne girer,
       üst seviye sensörü tankın üstünde, vananın bobinine bağlı (seviye üst sınıra gelince vana kapanır) */
    if (opts.otomatikDolum) {
      const fillY = 122;
      const fillX = 256;
      const inlet = d.sym('l.inlet', 184, fillY, { note: 'ŞEBEKE SUYU', optional: true });
      const valve = d.sym('v.solenoidFill', fillX, 131, { tag: 'SWB46', rot: 270, optional: true });
      d.line(d.port(inlet, 'R'), d.port(valve, 'R'), { kind: 'utility', optional: true, via: [[fillX, fillY]] });
      d.line(d.port(valve, 'L'), d.at(tank, 'T', fillX), { kind: 'utility', optional: true });
      const high = d.sym('i.lsh', 234, 131, { tag: 'LS03', optional: true });
      d.line(d.port(high, 'D'), d.at(tank, 'T', 234), sig(OPT));
      d.line(d.port(high, 'R'), d.port(valve, 'A'), sig(OPT));
    }

    /* Interlocktan pompalara: birinci pompaya üstten (yükselen hattı keser), ikinciye alttan */
    const ilLane = 144;
    if (pumpB) {
      const jIl = d.junction(il.x, ilLane);
      d.line(d.port(il, 'D'), d.port(jIl, 'C'), sig());
      d.line(d.port(jIl, 'C'), d.port(pumpA, 'M'), sig({ via: [[pumpA.x, ilLane]] }));
      d.line(d.port(jIl, 'C'), d.side(pumpB, 'B', 0.5), sig({ via: [[il.x, 212], [pumpB.x, 212]] }));
    } else {
      d.line(d.port(il, 'D'), d.port(pumpA, 'M'), sig({ via: [[il.x, ilLane], [pumpA.x, ilLane]] }));
    }

    /* Tank: ısıtıcılar. Alt seviye hattı sağdan, termokupl hattı üstten, ısıtıcı seçici alttan girer; kod sağ altta. */
    const heaterX = twoHeaters ? [170, 206] : [186];
    const heaters = spec.heaters.map((tag, i) => d.sym('h.resistance', heaterX[i], heaterY, { tag, tagOffset: [13, 0] }));
    const hLast = heaters[heaters.length - 1];
    if (twoHeaters) {
      // Alt seviye: ikinci ısıtıcıya doğrudan, birinciye ikincinin üstünden
      const jx = d.xy(d.port(hLast, 'R'))[0] + 4;
      const jHeat = d.junction(jx, heaterY);
      d.line(d.port(jLevel, 'C'), d.port(jHeat, 'C'), sig());
      d.line(d.port(jHeat, 'C'), d.port(hLast, 'R'), sig());
      const r1 = d.xy(d.port(heaters[0], 'R'))[0] + 4;
      d.line(d.port(jHeat, 'C'), d.port(heaters[0], 'R'), sig({ via: [[jx, 152], [r1, 152], [r1, heaterY]] }));
    } else {
      d.line(d.port(jLevel, 'C'), d.port(hLast, 'R'), sig());
    }

    // Termokupl sol duvarda; ölçüm ucunun hizasından ısıtıcılara üstten iner
    const tempLane = 160;
    const temp = d.sym('i.temp', 106, tempLane - 12.4 * K, { tag: 'TC01' });
    d.line(d.port(temp, 'R'), d.at(tank, 'L', temp.y), sig());
    d.bus(d.port(temp, 'D'), [], { y: tempLane }, heaters.map((h) => ({ at: d.port(h, 'U'), x: h.x })));

    // Isıtıcı seçici: 1-0; zaman saati opsiyonunda 1-0-2 (2: zaman saatinin programı). Hattı tankın altından girer.
    const selY = 166;
    const heatLane = 188;
    const heatSel = d.sym('i.selector', PX, selY, {
      ad: timer ? L3('Isıtıcı Seçici (1-0-2)', 'Heater Selector (1-0-2)', 'Wahlschalter Heizung (1-0-2)')
        : L3('Isıtıcı Seçici (1-0)', 'Heater Selector (1-0)', 'Wahlschalter Heizung (1-0)')
    });
    const heaterBottoms = heaters.map((h) => ({ at: d.port(h, 'D'), x: h.x }));
    if (!timer) {
      d.bus(d.port(heatSel, 'R'), [[64, selY], [64, heatLane]], { y: heatLane }, heaterBottoms);
    } else {
      const jSel = d.junction(64, selY);
      d.line(d.port(heatSel, 'R'), d.port(jSel, 'C'), sig({ label: '1' }));
      d.bus(d.port(jSel, 'C'), [[64, heatLane]], { y: heatLane }, heaterBottoms);
      const clock = d.sym('i.timer', PX, 128, {
        optional: true,
        ad: L3('Zaman Saati (Theben SELEKTA 174)', 'Time Switch (Theben SELEKTA 174)', 'Zeitschaltuhr (Theben SELEKTA 174)')
      });
      d.line(d.port(heatSel, 'L'), d.port(clock, 'L'), sig({ label: '2', optional: true, via: [[20, selY], [20, 128]] }));
      d.line(d.port(clock, 'R'), d.port(jSel, 'C'), sig({ optional: true, via: [[64, 128]] }));
    }

    /* Drenaj: tank tabanından vanalı (standart); drenaj pompası (opsiyon) alt seviye sensörünün altında */
    const drainX = twoPumps && drainPump ? 224 : 232;
    const drainValve = d.sym('v.ball', drainX, 194, { rot: 90 });
    const drain = d.sym('l.drain', drainX, 210, { drainType: 'water' });
    d.line(d.at(tank, 'B', drainX), d.port(drainValve, 'L'), { kind: 'utility' });
    d.line(d.port(drainValve, 'R'), d.port(drain, 'U'), { kind: 'utility' });

    if (drainPump) {
      const pumpPos = twoPumps ? [256, 204] : [294, lowerY];
      const suction = twoPumps ? 246 : 272;
      const pe = d.sym('p.centrifugal', pumpPos[0], pumpPos[1], { tag: 'PE05', optional: true, tagOffset: twoPumps ? [10, -17] : [-10, 0] });
      d.line(d.at(tank, 'B', suction), d.port(pe, 'L'), { kind: 'utility', optional: true, via: [[suction, pe.y]] });
      const outX = pe.x + 10;
      // Antetin üstünde boşluk kalsın diye tahliye ve buton sayfanın altına inmez
      const out = d.sym('l.drain', outX, Math.min(pe.y + 12, 214), { drainType: 'water', optional: true });
      d.line(d.port(pe, 'R'), d.port(out, 'U'), { kind: 'utility', optional: true, via: [[outX, pe.y]] });
      const button = d.sym('i.button', pe.x - (twoPumps ? 16 : 24), 214, { optional: true, ad: L3('Drenaj Butonu', 'Drain Push Button', 'Entleerungstaster') });
      d.line(d.port(button, 'R'), d.side(pe, 'B', 0.5), sig({ optional: true, via: [[pe.x, 214]] }));
      if (pumpB) {
        // Alt seviye: ikinci pompaya doğrudan, drenaj pompasına aradan
        const jLow = d.junction(294, 189);
        d.line(d.port(level, 'D'), d.port(jLow, 'C'), sig());
        d.line(d.port(jLow, 'C'), d.side(pumpB, 'T', 0.5), sig());
        d.line(d.port(jLow, 'C'), d.side(pe, 'T', 0.5), sig({ optional: true, via: [[pe.x, 189]] }));
      } else {
        d.line(d.port(level, 'D'), d.side(pe, 'T', 0.5), sig(OPT));
      }
    } else if (pumpB) {
      d.line(d.port(level, 'D'), d.side(pumpB, 'T', 0.5), sig());
    }

    /* Yağ sıyırıcı: tankın üst kenarında, yağı sol duvarın üstünden tahliyeye verir; panoda 1-0 seçici */
    if (opts.yagSiyirici) {
      const skimmer = d.sym('e.skimmer', 140, 138, { tag: 'GE06', optional: true });
      const oil = d.sym('l.drain', 86, 148, { drainType: 'oil', optional: true });
      d.line(d.port(skimmer, 'L'), d.port(oil, 'U'), { kind: 'utility', optional: true, via: [[86, skimmer.y]] });
      const skimSel = d.sym('i.selector', PX, 96, { optional: true, ad: L3('Yağ Sıyırıcı Seçici (1-0)', 'Oil Skimmer Selector (1-0)', 'Wahlschalter Ölabscheider (1-0)') });
      d.line(d.port(skimSel, 'R'), d.side(skimmer, 'T', 0.5), sig({ optional: true, via: [[80, 96], [80, 130], [skimmer.x, 130]] }));
    }

    /* Hücrenin üstü: buhar tahliye fanı ve kurutma ünitesi (opsiyon); ikisi de fan zaman rölesiyle çalışır */
    const fans = [];
    if (opts.buharFani || opts.buharFaniYog) {
      const fan = d.sym('f.fan', 146, fanY, { tag: 'FE01', optional: true });
      d.line(d.at(cabin, 'T', 134), d.port(fan, 'L'), { kind: 'duct', optional: true, via: [[134, fanY]] });
      if (opts.buharFani) {
        const out = d.sym('l.outlet', 170, fanY, { note: 'EGZOZ', optional: true });
        d.line(d.port(fan, 'R'), d.port(out, 'L'), { kind: 'duct', optional: true });
      } else {
        // Yoğuşturucu: buhar suya döner, su hücreden tanka akar
        const cond = d.sym('e.hx', 166, fanY, { optional: true, ad: L3('Yoğuşturucu', 'Condenser', 'Kondensator'), tagOffset: [17, -8] });
        d.line(d.port(fan, 'R'), d.port(cond, 'L'), { kind: 'duct', optional: true });
        d.line(d.port(cond, 'D'), d.at(cabin, 'T', 166), { kind: 'utility', optional: true });
      }
      fans.push(fan);
    }
    if (opts.kurutmaFan || opts.kurutmaBlower) {
      const heater = d.sym('h.resistance', 222, fanY, { tag: 'R21', optional: true });
      let fan;
      if (opts.kurutmaFan) {
        fan = d.sym('f.fan', 200, fanY, { tag: 'FE02', optional: true });
        d.line(d.port(fan, 'R'), d.port(heater, 'L'), { kind: 'duct', optional: true });
      } else {
        fan = d.sym('f.blower', 200, fanY, { tag: 'FE04', optional: true });
        // Blower çıkışı gövdenin üst köşesinde
        const [bx, by] = d.xy(d.port(fan, 'R'));
        const mid = (bx + d.xy(d.port(heater, 'L'))[0]) / 2;
        d.line(d.port(fan, 'R'), d.port(heater, 'L'), { kind: 'duct', optional: true, via: [[mid, by], [mid, fanY]] });
      }
      d.line(d.port(heater, 'R'), d.at(cabin, 'T', 238), { kind: 'duct', optional: true, via: [[238, fanY]] });
      fans.push(fan);
    }
    if (fans.length) {
      // Fan zaman rölesi pano içinde: fanlara üstten
      const relay = d.sym('i.timeRelay', PX, 40, { optional: true, ad: L3('Fan Zaman Rölesi', 'Fan Time Relay', 'Lüfter-Zeitrelais') });
      d.bus(d.port(relay, 'R'), [[56, 40], [56, 27]], { y: 27 }, fans.map((f) => ({ at: d.at(f, 'T', f.x), x: f.x })), OPT);
    }

    // Opsiyonlar çoğalınca lejant yükselip ısıtıcı seçici hattına çıkmasın: en çok 12 satır, gerekirse üç sütun
    d.legend('bottom-left', { maxRows: 12 });
  }

  const LYM_950 = lymMachine({
    id: 'lym-950', name: 'LYM 950', summary: 'LYM 1 serisi: tek kol, 1 pompa (1,5 kW), 1 ısıtıcı',
    pumps: 1, pumpKw: '1,5', flow: 100, heaters: 1, arms: 1, reducerKw: '0,18', powerKw: 11, basketSensor: false
  });
  const LYM_1150 = lymMachine({
    id: 'lym-1150', name: 'LYM 1150', summary: 'LYM 1 serisi: çift kol, 1 pompa (2,2 kW), 1 ısıtıcı',
    pumps: 1, pumpKw: '2,2', flow: 350, heaters: 1, arms: 2, reducerKw: '0,18', powerKw: 11, basketSensor: false
  });
  const LYM_1350 = lymMachine({
    id: 'lym-1350', name: 'LYM 1350', summary: 'LYM 2 serisi: çift kol, 1 pompa (2,2 kW), 1 ısıtıcı, sepet konum sensörü',
    pumps: 1, pumpKw: '2,2', flow: 350, heaters: 1, arms: 2, reducerKw: '0,18', powerKw: 11, basketSensor: true
  });
  const LYM_1500 = lymMachine({
    id: 'lym-1500', name: 'LYM 1500', summary: 'LYM 2 serisi: çift kol, 2 pompa (2 × 2,2 kW), 2 ısıtıcı, sepet konum sensörü',
    pumps: 2, pumpKw: '2,2', flow: 350, heaters: 2, arms: 2, reducerKw: '0,37', powerKw: 22, basketSensor: true
  });

  const GROUPS = [
    { id: 'mst', name: 'MST', detail: 'Elle yıkama kabinleri', machines: [MST_ECO_02] },
    { id: 'lym', name: 'LYM', detail: 'Döner sepetli parça yıkama', machines: [LYM_950, LYM_1150, LYM_1350, LYM_1500] }
  ];

  function find(id) {
    for (const group of GROUPS) {
      const machine = group.machines.find((m) => m.id === id);
      if (machine) return { group, machine };
    }
    return null;
  }

  /** Seçilen opsiyonlar; aynı "tek" grubundan birden çoğu seçilmişse listede önce gelen kalır */
  function chosenOptions(machine, opts) {
    const taken = new Set();
    const out = {};
    for (const op of machine.options) {
      if (!opts[op.id]) continue;
      if (op.tek && taken.has(op.tek)) continue;
      if (op.tek) taken.add(op.tek);
      out[op.id] = true;
    }
    return out;
  }

  /**
   * Şablonu çizer.
   *   mode 'replace': sheetIndex'teki sayfa (şablonla çizilmiş sayfa) temizlenip yeniden çizilir; o sayfanın kodları serbest kalır.
   *   mode 'new': her zaman yeni sayfaya.
   *   kendiliğinden: açık sayfa (sheetIndex) boşsa oraya, değilse ilk sayfa boşsa oraya, değilse makine adıyla yeni sayfaya.
   * @param options { opts: {opsiyonId: true}, lang, sheetIndex, mode }
   * @returns { sheetIndex, size, items, replaced, skippedTags: çizimde zaten olduğu için boş bırakılan kodlar, optional: seçilen opsiyon adları }
   */
  function apply(drawing, id, options) {
    const found = find(id);
    if (!found) throw new Error('Bilinmeyen makine şablonu: ' + id);
    const { machine } = found;
    const o = options || {};
    const opts = chosenOptions(machine, Object.assign({}, o.opts));
    const lang = o.lang || 'tr';

    const current = Number.isInteger(o.sheetIndex) ? drawing.sheets[o.sheetIndex] : null;
    const first = drawing.sheets[0];
    let sheet;
    let replaced = false;
    if (o.mode === 'replace' && current) {
      // Önceki şablonun adı duruyorsa sayfa yeni makinenin adını alır; elle verilen ad kalır
      const previous = current.sablon && find(current.sablon.id);
      if (!current.title || (previous && current.title === previous.machine.name)) current.title = machine.name;
      current.items.length = 0;
      sheet = current;
      replaced = true;
    } else if (o.mode !== 'new' && current && !current.items.length) {
      sheet = current;
    } else if (o.mode !== 'new' && first && !first.items.length) {
      sheet = first;
    } else {
      sheet = Model.createSheet(machine.name, machine.size);
      drawing.sheets.push(sheet);
    }
    sheet.size = machine.size;
    // Değiştirilen sayfa temizlendikten sonra sayılır: kendi kodları yeniden kullanılır
    const used = Model.usedTags(drawing);
    const d = drawer(sheet, used, lang, machine.scale || 1);
    machine.draw(d, opts, lang);
    Model.updateJunctionDots(sheet);
    // Hangi şablon ve opsiyonlarla kurulduğu sayfada kalır
    const chosen = machine.options.filter((op) => opts[op.id]);
    sheet.sablon = { id: machine.id, opsiyonlar: chosen.map((op) => op.id) };
    return {
      sheetIndex: drawing.sheets.indexOf(sheet),
      size: sheet.size,
      items: d.items,
      replaced,
      skippedTags: d.skipped,
      optional: chosen.map((op) => op.name)
    };
  }

  return { GROUPS, find, apply, drawer, chosenOptions };
});
