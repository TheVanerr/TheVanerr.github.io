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
    module.exports = factory(require('./symbols.js'), require('./model.js'), () => require('./sheet.js'), require('./masters.js'));
  } else {
    root.PidTemplates = factory(root.PidSymbols, root.PidModel, () => root.PidSheet, root.PidMasters);
  }
})(typeof self !== 'undefined' ? self : this, function (Sym, Model, getSheet, Masters) {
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

  /* MST LVB: bütün boylar aynı akış; boy farkı yalnız teknenin ve tankın ölçüsüdür */
  const MST_LVB = {
    id: 'mst-lvb',
    name: 'MST LVB (bütün boylar)',
    summary: 'Tekneli elle yıkama makinesi: tek pompa, fırça, ısıtıcı',
    size: 'A3',
    standard: [
      'Yıkama teknesi ve altında yıkama tankı (tekneden süzgeç ve metal filtreyle tanka dönüş)',
      'Tank: 1 ısıtıcı (R01), 1 termokupl (TC01), 1 alt seviye sensörü (LS01)',
      'Fırça pompası → yıkama fırçası (basınçsız sıvı)',
      'Ayak pedalı: pompa yalnız pedala basılıyken çalışır',
      'Isıtıcı seçici 0-1',
      'Acil stop: ısıtıcıyı ve pompayı keser',
      'Alt seviyede ısıtıcı ve pompa durur, seviye lambası yanar',
      'El ile tahliye vanası'
    ],
    options: [],
    draw(d) {
      /* Tekne ve altındaki tank; dönüş süzgeçten ve metal filtreden geçer */
      const sink = d.sym('e.cabin', 230, 64, { w: 170, h: 48, note: 'YIKAMA TEKNESİ' });
      const tank = d.sym('e.tank', 230, 164, { w: 170, h: 48, note: 'YIKAMA TANKI' });
      const strainer = d.sym('e.strainer', 230, 99, { rot: 90, ad: L3('Süzgeç', 'Strainer', 'Ablaufsieb') });
      const filter = d.sym('e.filter', 230, 121, { ad: L3('Metal Filtre', 'Metal Filter', 'Metallfilter'), tagOffset: [15, -11] });
      d.line(d.side(sink, 'B', 0.5), d.port(strainer, 'L'), { kind: 'process' });
      d.line(d.port(strainer, 'R'), d.port(filter, 'U'), { kind: 'process' });
      d.line(d.port(filter, 'D'), d.side(tank, 'T', 0.5), { kind: 'process' });

      /* Tank: ısıtıcı tabanda; alt seviye sensörü ve termokupl sağ duvarda */
      const heater = d.sym('h.resistance', 262, 174, { tag: 'R01' });
      const level = d.sym('i.lsl', 336, 148, { tag: 'LS01' });
      const temp = d.sym('i.temp', 336, 165, { tag: 'TC01' });
      d.line(d.port(level, 'L'), d.at(tank, 'R', 148), { kind: 'signal' });
      d.line(d.port(temp, 'L'), d.at(tank, 'R', 165), { kind: 'signal' });
      // Termokupl ayar sıcaklığında ısıtıcıyı durdurur
      d.line(d.port(temp, 'D'), d.port(heater, 'R'), { kind: 'signal', via: [[336, 182], [284, 182], [284, 174]] });

      /* Pompa tankın altında: tank → pompa → teknedeki fırça */
      const pumpY = 214;
      const brush = d.sym('e.brush', 178, 68, { ad: L3('Yıkama Fırçası', 'Washing Brush', 'Waschbürste') });
      const pump = d.sym('p.centrifugal', 168, pumpY, { flip: true, ad: L3('Fırça Pompası', 'Brush Pump', 'Bürstenpumpe') });
      d.line(d.at(tank, 'B', 190), d.port(pump, 'L'), { kind: 'process', via: [[190, pumpY]] });
      d.line(d.port(pump, 'R'), d.port(brush, 'L'), { kind: 'process', via: [[118, pumpY], [118, 69]] });

      /* Tahliye: tank tabanından el vanasıyla */
      const drainY = 206;
      const drainValve = d.sym('v.ball', 316, drainY, { ad: L3('Tahliye Vanası', 'Drain Valve', 'Ablassventil') });
      const drain = d.sym('l.drain', 340, 213.5, {});
      d.line(d.at(tank, 'B', 300), d.port(drainValve, 'L'), { kind: 'process', via: [[300, drainY]] });
      d.line(d.port(drainValve, 'R'), d.port(drain, 'U'), { kind: 'process', via: [[340, drainY]] });

      /* Alt seviye: sıvı yokken ısıtıcı ve pompa çalışmaz, seviye lambası yanar */
      const lamp = d.sym('i.lamp', 384, 148, { ad: L3('Seviye Lambası', 'Level Lamp', 'Füllstandsleuchte') });
      const jLevel = d.junction(358, 148);
      d.line(d.port(level, 'U'), d.port(heater, 'U'), { kind: 'signal', via: [[336, 134], [276, 134], [276, 164], [262, 164]] });
      d.line(d.port(level, 'R'), d.port(jLevel, 'C'), { kind: 'signal' });
      d.line(d.port(jLevel, 'C'), d.port(lamp, 'L'), { kind: 'signal' });
      d.line(d.port(jLevel, 'C'), d.at(pump, 'T', 172), { kind: 'signal', via: [[358, 200], [172, 200]] });

      /* Komutlar solda: ısıtıcı seçici, acil stop, ayak pedalı */
      const x = 52;
      const heatSel = d.sym('i.selector', x, 72, { ad: L3('Isıtıcı Seçici (0-1)', 'Heater Selector (0-1)', 'Wahlschalter Heizung (0-1)') });
      d.line(d.port(heatSel, 'R'), d.port(heater, 'L'), { kind: 'signal', via: [[102, 72], [102, 174]] });
      const estop = d.sym('s.estop', x, 112, { ad: L3('Acil Stop', 'Emergency Stop', 'Not-Halt') });
      const jStop = d.junction(168, 195);
      d.line(d.port(estop, 'R'), d.port(jStop, 'C'), { kind: 'signal', via: [[91, 112], [91, 195]] });
      d.line(d.port(jStop, 'C'), d.at(pump, 'T', 168), { kind: 'signal' });
      d.line(d.port(jStop, 'C'), d.at(heater, 'B', 270), { kind: 'signal', via: [[270, 195]] });
      const pedal = d.sym('i.pedal', x, 150, { ad: L3('Ayak Pedalı', 'Foot Switch', 'Fußschalter') });
      d.line(d.port(pedal, 'R'), d.at(pump, 'T', 164), { kind: 'signal', via: [[80, 150], [80, 202], [164, 202]] });

      d.legend('bottom-left');
    }
  };

  /* ─── Ana çizimli seriler: LYM ve KBN 1B ───────────────
     Serinin tek P&ID'si masters.js'tedir ve bütün opsiyonları taşır; burada seçilmeyen opsiyonlar süzülür.
     LYM 950 / 1150 / 1350 tek çizimdir (sepet konum sensörü ve alt püskürtme kolu modele göre seçilir); LYM 1500'de iki
     pompa ve iki ısıtıcı olduğu için ayrı çizimdir. KBN 1B'nin bütün boyları tek çizimdir. */

  const op = (id, name, detail) => ({ id, name, detail });
  const OPS = {
    altKol: op('altKol', 'Alt püskürtme kolu', 'LYM 1150 ve 1350\'de işaretleyin; 950 tek kolludur.'),
    sepetKonum: op('sepetKonum', 'Sepet konum sensörü (SW11)', 'Sepetin konumunu sepet redüktörüne bildirir.'),
    drenajPompasi: op('drenajPompasi', 'Drenaj pompası (PE05)', 'Tankı boşaltır; drenaj butonuyla çalışır.'),
    yagSiyirici: op('yagSiyirici', 'Yağ sıyırıcı (GE06)', 'Tank yüzeyindeki yağı sıyırıp yağ tahliyesine verir; panoda seçicisi.'),
    interlock: op('interlock', 'İnterlock kapak kilidi (SS02)', 'Kilit doğrulanmadan sepet ve pompa çalışmaz.'),
    hassasFiltre: op('hassasFiltre', 'Hassas filtre (torbalı)', 'Her pompanın çıkışında bir filtre.'),
    dolumSolenoid: op('dolumSolenoid', 'Otomatik dolum, solenoid vanalı (SWB46)', 'Su girişi, solenoid vana ve üst seviye sensörü LS03.'),
    dolumPnomatik: op('dolumPnomatik', 'Otomatik dolum, pnömatik vanalı (V20)', 'Su girişi, aktüatörlü vana, 3/2 valf, hava girişi, hava giriş regülatörü ve üst seviye sensörü LS03.'),
    kurutmaFan: op('kurutmaFan', 'Kurutma, fanlı (FE02 + R21)', 'Fan havayı kurutma rezistansından geçirip hücreye üfler.'),
    kurutmaBlower: op('kurutmaBlower', 'Kurutma, blowerlı (FE04 + R21)', 'Blower havayı kurutma rezistansından geçirip hücreye üfler.'),
    yogusturucu: op('yogusturucu', 'Yoğuşturucu', 'Fanın çektiği buharı yoğuşturur, su hücreye döner.'),
    egzozFani: op('egzozFani', 'Egzoz fanı (FE01)', 'Hücredeki buharı dışarı atar.'),
    zamanSaati: op('zamanSaati', 'Haftalık zaman saati', 'Isıtıcı zaman saatinin programına göre açılıp kapanır.'),
    isikPerdesi: op('isikPerdesi', 'Işık perdesi (SS03)', 'Kapak hareketini korur.')
  };
  const ORTAK = ['drenajPompasi', 'yagSiyirici', 'hassasFiltre', 'dolumSolenoid', 'dolumPnomatik', 'kurutmaFan', 'kurutmaBlower', 'yogusturucu', 'egzozFani', 'zamanSaati'];

  /** Ana çizimi seçilen opsiyonlarla sayfaya koyar */
  function drawMaster(d, key, opts) {
    const master = Masters[key];
    const isLine = (it) => it.type === 'line';
    let items = master.items.filter((it) => !it.ops || it.ops.some((o) => opts[o]));
    const nodes = new Set(items.filter((it) => !isLine(it)).map((it) => it.id));
    items = items.filter((it) => !isLine(it) || (nodes.has(it.from.node) && nodes.has(it.to.node)));
    // Hattı kalmayan bağlantı noktası çizilmez
    const linked = new Set(items.filter(isLine).flatMap((it) => [it.from.node, it.to.node]));
    items = items.filter((it) => it.symbol !== 'l.junction' || linked.has(it.id));
    const ids = new Map();
    for (const src of items) {
      const it = Object.assign({ optional: false }, JSON.parse(JSON.stringify(src)));
      delete it.id;
      delete it.ops;
      if (isLine(src)) {
        const from = Object.assign(it.from, { node: ids.get(src.from.node) });
        const to = Object.assign(it.to, { node: ids.get(src.to.node) });
        // Zaman saati yoksa ısıtıcı seçici 1-0'dır, konum etiketi yazılmaz
        if (!opts.zamanSaati) delete it.label;
        d.line(from, to, Object.assign(it, { via: src.path.slice(1, -1) }));
      } else {
        if (it.ad && !opts.zamanSaati) for (const lang of Object.keys(it.ad)) it.ad[lang] = it.ad[lang].replace('(1-0-2)', '(1-0)');
        const { symbol, x, y } = it;
        delete it.symbol;
        delete it.x;
        delete it.y;
        delete it.type;
        ids.set(src.id, d.sym(symbol, x, y, it).id);
      }
    }
    d.legend('bottom-left', { maxRows: master.maxRows });
  }

  const masterMachine = (id, name, summary, standard, ops) => ({
    id, name, summary, size: 'A3', standard, options: ops.map((o) => OPS[o]), draw: (d, opts) => drawMaster(d, id, opts)
  });

  const LYM_STANDART = [
    'Yıkama hücresi, döner sepet, sepet redüktörü GE01',
    'Kapak switchi SW18, interlock, Start / Stop, acil stop',
    'Termokupl TC01, emniyet termostatı, alt seviye sensörü LS01',
    'Ön filtreler, emiş filtresi, el ile tahliye vanası'
  ];
  const LYM = masterMachine('lym', 'LYM 950 / 1150 / 1350', '1 pompa, 1 ısıtıcı',
    ['Yıkama pompası PE02, ısıtıcı R01', ...LYM_STANDART], ['altKol', 'sepetKonum', 'interlock', ...ORTAK]);
  const LYM_1500 = masterMachine('lym-1500', 'LYM 1500', '2 pompa, 2 ısıtıcı; her pompa bir kolu besler',
    ['2 yıkama pompası: her pompa bir püskürtme kolunu besler', '2 ısıtıcı R01 + R02', 'Sepet konum sensörü SW11', ...LYM_STANDART], ['interlock', ...ORTAK]);
  const KBN_1B = masterMachine('kbn-1b', 'KBN 1B (bütün boylar)', '2 pompa, 2 ısıtıcı, pnömatik kapak', [
    '2 yıkama pompası: her pompa bir püskürtme kolunu besler', '2 ısıtıcı R01 + R02', 'Sepet redüktörü GE01, sepet pozisyon sensörü PRS01',
    'Kapak silindirleri, 2 kapak switchi, el koruma sensörü SS01', 'Termokupl TC01, alt seviye sensörü LS01', 'Ön filtreler, emiş filtreleri ve vanaları, el ile tahliye vanası'
  ], [...ORTAK, 'isikPerdesi']);

  const GROUPS = [
    { id: 'mst', name: 'MST', detail: 'Elle yıkama kabinleri', machines: [MST_ECO_02, MST_LVB] },
    { id: 'lym', name: 'LYM', detail: 'Döner sepetli parça yıkama', machines: [LYM, LYM_1500] },
    { id: 'kbn', name: 'KBN 1B', detail: 'Pnömatik kapaklı, döner sepetli yıkama kabini', machines: [KBN_1B] }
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
