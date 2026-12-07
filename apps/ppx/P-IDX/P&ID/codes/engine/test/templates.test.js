const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Model = require('../model.js');
const Sheet = require('../sheet.js');
const Logic = require('../logic.js');
const Templates = require('../templates.js');

/* Kod listesinden şablonun kullandığı satırlar (gerçek katalogdaki adlarla) */
const catalog = new Map([
  ['R01', { name: '1. Proses Tankı 1. Rezistans' }],
  ['TC01', { name: '1. Proses Tankı Isı Ölçer' }],
  ['LS01', { name: '1. Proses Tankı Alt Seviye Sensörü' }],
  ['L02', { name: 'Hücre İçi Aydınlatma Lambası' }]
]);
/* LYM için uygulamanın kod listesinin tamamı */
const fullCatalog = new Map(fs.readFileSync(path.join(__dirname, '../../../data/kod.csv'), 'utf8')
  .replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean)
  .map((row) => row.split(';')).map(([code, name]) => [code, { name }]));

const draw = (opts, lang, id = 'mst-eco-02') => {
  const drawing = Model.createDrawing();
  const res = Templates.apply(drawing, id, { opts, lang });
  return { drawing, res, sheet: drawing.sheets[res.sheetIndex] };
};
const named = (sheet, tr) => sheet.items.filter((it) => Model.isSymbol(it) && it.ad && it.ad.tr === tr);
const tagsOf = (sheet) => sheet.items.filter((it) => Model.isSymbol(it) && it.tag).map((it) => it.tag).sort();
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const segmentHits = (p, q, box) => {
  const s = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
  return s[0] <= box[2] && box[0] <= s[2] && s[1] <= box[3] && box[1] <= s[3];
};

/** Çizim düzeni: dik hatlar, boşta uç yok, sayfa içinde; antete ve lejanta bir şey binmez */
function assertLayout(sheet, label) {
  const g = Model.geometry(sheet);
  const ids = new Set(sheet.items.map((it) => it.id));
  const title = [g.title.x, g.title.y - 12, g.title.x + g.title.w, g.title.y + g.title.h];
  const legends = sheet.items.filter((it) => it.type === 'legend');
  assert.equal(legends.length, 1, `${label}: tek lejant`);
  const legend = Model.boxOf(legends[0]);
  assert.ok(legend[0] >= g.inner.x0 && legend[2] <= g.inner.x1 && legend[1] >= g.inner.y0 && legend[3] <= g.inner.y1, `${label}: lejant sayfa dışı`);
  assert.ok(!overlaps(legend, title), `${label}: lejant antete biniyor`);
  for (const line of sheet.items.filter(Model.isLine)) {
    assert.ok(ids.has(line.from.node) && ids.has(line.to.node), `${label}: boşta uç`);
    line.path.forEach((p, i) => {
      assert.ok(p[0] > g.inner.x0 && p[0] < g.inner.x1 && p[1] > g.inner.y0 && p[1] < g.inner.y1, `${label}: sayfa dışı`);
      if (!i) return;
      const q = line.path[i - 1];
      assert.ok(Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6, `${label}: eğik hat ${JSON.stringify(line.path)}`);
      assert.ok(!segmentHits(p, q, legend), `${label}: hat lejantın üstünden geçiyor`);
    });
  }
  for (const it of sheet.items.filter(Model.isSymbol)) {
    const b = Model.boxOf(it);
    assert.ok(b[2] < title[0] || b[3] + 8 < title[1], `${label}: ${it.symbol} antete yakın`);
    assert.ok(!overlaps(b, legend), `${label}: ${it.symbol} lejantın altında`);
  }
}

test('şablon tanımları eksiksiz: ad, standart liste, opsiyonlar, çizim', () => {
  const ids = new Set();
  for (const group of Templates.GROUPS) {
    assert.ok(group.id && group.name && group.machines.length, group.id);
    for (const m of group.machines) {
      assert.ok(!ids.has(m.id), `${m.id} iki kez`);
      ids.add(m.id);
      assert.ok(m.name && m.summary && m.standard.length && typeof m.draw === 'function', m.id);
      const optIds = new Set();
      for (const op of m.options) {
        assert.ok(op.id && op.name && !optIds.has(op.id), `${m.id} opsiyon`);
        optIds.add(op.id);
        // Tek seçimlik grupta en az iki opsiyon olur
        if (op.tek) assert.ok(m.options.filter((x) => x.tek === op.tek).length >= 2, `${m.id} ${op.tek}`);
      }
      assert.equal(Templates.find(m.id).machine, m);
    }
  }
  assert.deepEqual(Templates.GROUPS.map((g) => g.id), ['mst', 'lym']);
  assert.equal(Templates.find('yok'), null);
  assert.throws(() => Templates.apply(Model.createDrawing(), 'yok', {}));
});

/* ─── MST ECO 02 ─────────────────────────────────────── */

test('MST ECO 02 boş ilk sayfaya, dolu çizimde yeni sayfaya çizilir', () => {
  const { drawing, res } = draw({}, 'tr');
  assert.equal(res.sheetIndex, 0);
  assert.equal(drawing.sheets[0].size, 'A3');
  assert.deepEqual(drawing.sheets[0].sablon, { id: 'mst-eco-02', opsiyonlar: [] });
  const again = Templates.apply(drawing, 'mst-eco-02', { opts: { zamanSaati: true } });
  assert.equal(again.sheetIndex, 1);
  assert.equal(drawing.sheets[1].title, 'MST ECO 02');
  assert.deepEqual(drawing.sheets[1].sablon.opsiyonlar, ['zamanSaati']);
  // İlk sayfadaki kodlar ikinci kez konmaz
  assert.deepEqual(again.skippedTags.sort(), ['L02', 'LS01', 'R01', 'TC01']);
  assert.ok(!drawing.sheets[1].items.some((it) => it.tag));
});

test('MST ECO 02 standart: üç pompa, fırça, tabanca, hava hattı, kodlu tank ekipmanı; opsiyon yok', () => {
  const { sheet } = draw({}, 'tr');
  assert.deepEqual(tagsOf(sheet), ['L02', 'LS01', 'R01', 'TC01']);
  for (const name of ['Fırça Pompası', 'Besleme Pompası', 'Yüksek Basınç Pompası']) {
    assert.equal(named(sheet, name).length, 1, name);
    assert.equal(named(sheet, name)[0].symbol, 'p.centrifugal');
  }
  assert.equal(sheet.items.filter((it) => it.symbol === 'n.valve32').length, 1);
  assert.equal(sheet.items.filter((it) => it.symbol === 'e.gun').length, 2);
  assert.ok(!sheet.items.some((it) => it.optional), 'standart çizimde opsiyon olmamalı');
  assert.ok(!sheet.items.some((it) => it.symbol === 'i.timer'));
  assert.equal(named(sheet, 'Isıtıcı Seçici (1-0)').length, 1);
});

test('MST ECO 02: şema ve lejant; açıklama yazısı yok; düzen temiz', () => {
  for (const opts of [{}, { zamanSaati: true }]) {
    const { sheet } = draw(opts, 'tr');
    assert.ok(!sheet.items.some((it) => it.type === 'text'), 'şablon açıklama yazısı koymaz');
    assertLayout(sheet, `MST ${JSON.stringify(opts)}`);
    // Lejant sol altta
    const legend = Model.boxOf(sheet.items.find((it) => it.type === 'legend'));
    const g = Model.geometry(sheet);
    assert.ok(legend[0] < g.inner.x0 + 2 && legend[3] > g.inner.y1 - 2);
  }
});

test('MST ECO 02 bağlantı mantığı: seçici konumları, pedal, seviye ve sıcaklık korumaları; uyarı yok', () => {
  const { drawing } = draw({ zamanSaati: true }, 'tr');
  const data = Logic.analyze(drawing, { lang: 'tr', catalog });
  assert.deepEqual(data.hints, []);
  const texts = data.logic.map((r) => r.text);
  const has = (re) => assert.ok(texts.some((t) => re.test(t)), String(re));
  has(/^Yıkama Seçici \(1-0-2\) 1 konumundayken Fırça Pompası devrededir\.$/);
  has(/^Yıkama Seçici \(1-0-2\) 2 konumundayken Besleme Pompası ve Yüksek Basınç Pompası devrededir\.$/);
  has(/^Yıkama Seçici \(1-0-2\) 1 \/ 2 konumundayken 3\/2 Bobinli Valf devrededir\.$/);
  has(/^Ayak Pedalı ile .*Fırça Pompası.* çalıştırılır\.$/);
  has(/^Aydınlatma Seçici \(1-0\) ile L02 \(Hücre İçi Aydınlatma Lambası\) çalıştırılır\.$/);
  has(/^Zaman Saati \(Theben SELEKTA 173\) programına göre R01 .* açılıp kapanır\.$/);
  has(/su yokken R01 .*Yüksek Basınç Pompası, Besleme Pompası ve Fırça Pompası çalışmaz/);
  has(/YIKAMA TANKI → Besleme Pompası → Filtre → Yüksek Basınç Pompası → Yüksek Basınçlı Yıkama Tabancası|Besleme Pompası ve Yüksek Basınç Pompası çalışınca/);
  assert.ok(data.logic.some((r) => r.optional && /Zaman Saati/.test(r.text)), 'zaman saati satırı opsiyon olmalı');
  assert.deepEqual(data.safety.map((r) => r.fnKey).sort(), ['dryRun', 'overTemp']);
  // Kodsuz bileşenler adlarıyla ayrı satırlar; özel görev yazısı kullanılır
  const row = (name) => data.components.find((c) => c.name === name);
  for (const name of ['Fırça Pompası', 'Besleme Pompası', 'Yüksek Basınç Pompası', 'Hava Tabancası', 'Yıkama Fırçası']) assert.equal(row(name).qty, 1, name);
  assert.match(row('Cam Kurutma Hava Bıçakları').purpose, /camdaki su damlalarını/);
  assert.match(row('Ayak Pedalı').purpose, /ayağıyla/);
});

test('MST ECO 02 belge diliyle: adlar ve lejant İngilizce', () => {
  const { drawing, res } = draw({ zamanSaati: true }, 'en');
  const svg = Sheet.sheetSvg({ dil: 'en' }, drawing, res.sheetIndex, { lang: 'en' });
  for (const text of ['High-Pressure Pump', 'Foot Switch', 'LEGEND', 'MANUAL WASHING CABIN', 'Time Switch (Theben SELEKTA 173)', 'Red: Optional']) {
    assert.ok(svg.includes(text), text);
  }
  const data = Logic.analyze(drawing, { lang: 'en', catalog });
  assert.ok(data.logic.some((r) => r.text === 'Wash Selector (1-0-2) in position 1 enables Brush Pump.'));
  assert.ok(data.components.some((c) => c.name === 'Feed Pump'));
});

test('bileşen adı: kod listesinde olan kodda katalog adı geçerli kalır', () => {
  const drawing = Model.createDrawing();
  const s = drawing.sheets[0];
  Model.addSymbol(s, 'p.centrifugal', 100, 100, { tag: 'R01', ad: { tr: 'Başka Ad' } });
  Model.addSymbol(s, 'p.centrifugal', 150, 100, { ad: 'Özel Pompa' });
  const data = Logic.analyze(drawing, { lang: 'tr', catalog });
  assert.ok(data.components.some((c) => c.tag === 'R01' && c.name === '1. Proses Tankı 1. Rezistans'));
  assert.ok(data.components.some((c) => !c.tag && c.name === 'Özel Pompa'));
  const svg = Sheet.renderSheetBody({ dil: 'tr' }, drawing, 0, { lang: 'tr' });
  assert.ok(svg.includes('Özel Pompa'));
});

/* ─── LYM ────────────────────────────────────────────── */

const LYM_IDS = ['lym-950', 'lym-1150', 'lym-1350', 'lym-1500'];
/** Bir makinenin opsiyon birleşimleri: hiçbiri, her biri tek başına, tek seçimlik grupların her türüyle hepsi */
function optionSets(machine) {
  const sets = [{}];
  for (const op of machine.options) sets.push({ [op.id]: true });
  const groups = [...new Set(machine.options.filter((op) => op.tek).map((op) => op.tek))];
  const variants = Math.max(...groups.map((g) => machine.options.filter((op) => op.tek === g).length));
  for (let v = 0; v < variants; v += 1) {
    const all = {};
    for (const op of machine.options) {
      if (!op.tek) all[op.id] = true;
      else {
        const same = machine.options.filter((x) => x.tek === op.tek);
        if (same[v % same.length] === op) all[op.id] = true;
      }
    }
    sets.push(all);
  }
  return sets;
}

test('LYM grubu: dört model, standart ekipman modele göre', () => {
  const expect = {
    'lym-950': ['GE01', 'LS01', 'PE02', 'R01', 'SW18', 'TC01'],
    'lym-1150': ['GE01', 'LS01', 'PE02', 'R01', 'SW18', 'TC01'],
    'lym-1350': ['GE01', 'LS01', 'PE02', 'R01', 'SW11', 'SW18', 'TC01'],
    'lym-1500': ['GE01', 'LS01', 'PE02A', 'PE02B', 'R01', 'R02', 'SW11', 'SW18', 'TC01']
  };
  assert.deepEqual(Templates.find('lym-950').group.machines.map((m) => m.id), LYM_IDS);
  for (const id of LYM_IDS) {
    const { sheet } = draw({}, 'tr', id);
    assert.deepEqual(tagsOf(sheet), expect[id], id);
    assert.ok(!sheet.items.some((it) => it.optional), `${id}: standart çizimde opsiyon olmamalı`);
    // Tek kol yalnız 950'de; çift kolda pompa çıkışı T ile ayrılır
    assert.equal(sheet.items.filter((it) => it.symbol === 'e.spray').length, id === 'lym-950' ? 1 : 2, id);
    for (const symbol of ['e.cabin', 'e.tank', 'e.basket', 'd.gearmotor', 'i.button', 'i.selector', 'v.ball', 'l.drain']) {
      assert.equal(sheet.items.filter((it) => it.symbol === symbol).length, 1, `${id} ${symbol}`);
    }
    assert.equal(named(sheet, 'Isıtıcı Seçici (1-0)').length, 1);
  }
  // Sepet konum sensörü 950 / 1150'de opsiyon, 1350 / 1500'de standart
  for (const id of LYM_IDS) {
    const has = Templates.find(id).machine.options.some((op) => op.id === 'sepetKonum');
    assert.equal(has, id === 'lym-950' || id === 'lym-1150', id);
  }
  const sw11 = draw({ sepetKonum: true }, 'tr', 'lym-950').sheet.items.find((it) => it.tag === 'SW11');
  assert.ok(sw11 && sw11.optional, '950 sepet konum sensörü opsiyon (kırmızı)');
});

test('LYM opsiyonları: kodlar, kırmızı çizim, kurulu güç bilgisi', () => {
  const { sheet } = draw({ yagSiyirici: true, hassasFiltre: true, interlock: true, buharFani: true, kurutmaBlower: true, drenajPompasi: true, otomatikDolum: true, zamanSaati: true }, 'tr', 'lym-1150');
  for (const tag of ['GE06', 'SS02', 'FE01', 'FE04', 'R21', 'PE05', 'SWB46', 'LS03']) {
    const it = sheet.items.find((x) => x.tag === tag);
    assert.ok(it && it.optional, tag);
  }
  assert.ok(named(sheet, 'Hassas Filtre')[0].optional);
  assert.ok(sheet.items.some((it) => it.symbol === 'i.timer' && it.optional));
  assert.equal(named(sheet, 'Isıtıcı Seçici (1-0-2)').length, 1);
  assert.ok(sheet.items.some((it) => it.symbol === 'l.drain' && it.drainType === 'oil' && it.optional));
  // Menüdeki opsiyon açıklamasında ek güç yazılı
  const detail = (id) => Templates.find('lym-950').machine.options.find((op) => op.id === id).detail;
  assert.match(detail('kurutmaFan'), /0,37 \+ 6 kW/);
  assert.match(detail('kurutmaBlower'), /4 \+ 6 kW/);
  assert.match(detail('drenajPompasi'), /1,5 kW/);
  assert.match(detail('yagSiyirici'), /0,09 kW/);
});

test('LYM tek seçimlik opsiyonlar: buhar fanı ve kurutma ünitesi türlerinden yalnız biri çizilir', () => {
  const machine = Templates.find('lym-1350').machine;
  assert.deepEqual(Templates.chosenOptions(machine, { buharFani: true, buharFaniYog: true, kurutmaBlower: true }), { buharFani: true, kurutmaBlower: true });
  const { sheet } = draw({ buharFani: true, buharFaniYog: true, kurutmaFan: true, kurutmaBlower: true }, 'tr', 'lym-1350');
  assert.deepEqual(sheet.sablon.opsiyonlar, ['buharFani', 'kurutmaFan']);
  assert.equal(sheet.items.filter((it) => it.tag === 'FE01').length, 1);
  assert.ok(!sheet.items.some((it) => it.symbol === 'e.hx'), 'yoğuşturucu çizilmez');
  assert.ok(!sheet.items.some((it) => it.tag === 'FE04'), 'blower çizilmez');
  // Yoğuşturmalı tipte dış tahliye yok, yoğuşan su hücreye döner
  const cond = draw({ buharFaniYog: true }, 'tr', 'lym-1350').sheet;
  assert.ok(cond.items.some((it) => it.symbol === 'e.hx' && it.optional));
  assert.ok(!cond.items.some((it) => it.symbol === 'l.outlet'));
});

test('LYM her model ve opsiyon birleşiminde düzen temiz, bağlantı mantığında uyarı yok', () => {
  for (const id of LYM_IDS) {
    const machine = Templates.find(id).machine;
    for (const opts of optionSets(machine)) {
      const label = `${id} ${JSON.stringify(opts)}`;
      const { drawing, sheet } = draw(opts, 'tr', id);
      assert.ok(!sheet.items.some((it) => it.type === 'text'), `${label}: açıklama yazısı yok`);
      assertLayout(sheet, label);
      const data = Logic.analyze(drawing, { lang: 'tr', catalog: fullCatalog });
      assert.deepEqual(data.hints.map((h) => h.msg), [], label);
    }
  }
});

test('LYM bağlantı mantığı: kapak, seviye, sıcaklık korumaları; Start, ısıtıcı seçici ve opsiyonlar', () => {
  const { drawing } = draw({ interlock: true, drenajPompasi: true, zamanSaati: true, yagSiyirici: true, kurutmaFan: true }, 'tr', 'lym-1500');
  const data = Logic.analyze(drawing, { lang: 'tr', catalog: fullCatalog });
  const rows = data.logic;
  const find = (re) => {
    const row = rows.find((r) => re.test(r.text));
    assert.ok(row, String(re));
    return row;
  };
  const door = find(/^YIKAMA HÜCRESİ kapağı açıkken GE01 .*PE02A .*PE02B .*çalışmaz\./);
  assert.ok(!door.optional);
  // Standart koruma, opsiyon drenaj pompası aynı sensöre bağlı olsa da opsiyon sayılmaz
  const dry = find(/su yokken PE02B .*PE02A .*R02 .*R01 .*çalışmaz/);
  assert.ok(!dry.optional, 'standart kuru çalışma koruması');
  assert.ok(find(/su yokken PE05 .*çalışmaz/).optional);
  assert.ok(!find(/sıcaklığı ayar değerine ulaştığında R0[12] .*R0[12] .*durur/).optional);
  assert.ok(!find(/^Start \/ Stop Butonu ile GE01 .*PE02A .*PE02B .*çalıştırılır\.$/).optional);
  find(/^Isıtıcı Seçici \(1-0-2\) 1 konumundayken R01 .*R02 .*devrededir\.$/);
  assert.ok(find(/^Zaman Saati \(Theben SELEKTA 174\) programına göre R01 .*R02 .* açılıp kapanır\.$/).optional);
  assert.ok(find(/^Interlock YIKAMA HÜCRESİ kapağının kapalı ve kilitli olduğunu bildirmeden GE01 /).optional);
  assert.ok(find(/^Drenaj Butonu ile PE05 .*çalıştırılır\.$/).optional);
  assert.ok(find(/^Yağ Sıyırıcı Seçici \(1-0\) ile GE06 .*çalıştırılır\.$/).optional);
  // Fanlar panodaki zaman rölesiyle ayarlanan süre çalışır
  assert.ok(find(/^Fan Zaman Rölesi ile FE02 .*panoda ayarlanan süre boyunca çalıştırılır\.$/).optional);
  find(/^Yağ GE06 → YAĞ TAHLİYESİ yönünde akar\.$/);
  find(/^SW11 .*GE01 .*konumunu bildirir\.$/);
  find(/^GE01 .*Yıkama Sepeti tahrikini sağlar\.$/);
  find(/FE02 .*çalışınca hava FE02 → YIKAMA HÜCRESİ yönünde akar\. R21 .*ısıtır\./);
  // Güvenlik tablosu: standart satırlar opsiyon değil, kilit satırı opsiyon
  const safety = (fn) => data.safety.find((r) => r.fnKey === fn);
  assert.deepEqual(data.safety.map((r) => r.fnKey).sort(), ['doorGuard', 'dryRun', 'lock', 'overTemp']);
  assert.ok(!safety('doorGuard').optional && !safety('dryRun').optional && !safety('overTemp').optional);
  assert.ok(safety('lock').optional);
  assert.ok(safety('dryRun').affected.some((a) => /^PE05/.test(a)));
});

test('LYM belge diliyle: İngilizce adlar ve lejant, lejant sol altta', () => {
  const { drawing, res, sheet } = draw({ zamanSaati: true, kurutmaFan: true }, 'en', 'lym-1150');
  const svg = Sheet.sheetSvg({ dil: 'en' }, drawing, res.sheetIndex, { lang: 'en' });
  for (const text of ['WASHING CELL', 'WASH TANK', 'WASHING BASKET', 'Start / Stop Button', 'Heater Selector (1-0-2)', 'Upper Spray Arm', 'LEGEND']) {
    assert.ok(svg.includes(text), text);
  }
  const data = Logic.analyze(drawing, { lang: 'en', catalog: fullCatalog });
  assert.ok(data.logic.some((r) => /^Start \/ Stop Button/.test(r.text)));
  assert.ok(data.logic.some((r) => /^Fan Time Relay runs FE02 .*for the time set in the control panel\.$/.test(r.text)));
  const legend = Model.boxOf(sheet.items.find((it) => it.type === 'legend'));
  const g = Model.geometry(sheet);
  assert.ok(legend[0] < g.inner.x0 + 2 && legend[3] > g.inner.y1 - 2);
});

test('LYM sembolleri %90 boyutta; tank, hücre ve sepet ölçüsüyle; MST %100', () => {
  const { sheet } = draw({ kurutmaFan: true, interlock: true }, 'tr', 'lym-1150');
  for (const it of sheet.items.filter(Model.isSymbol)) {
    if (['e.cabin', 'e.tank', 'e.basket', 'l.junction'].includes(it.symbol)) assert.ok(!it.scale, it.symbol);
    else assert.equal(it.scale, 0.9, `${it.symbol} ${it.tag || ''}`);
  }
  assert.ok(!draw({}, 'tr').sheet.items.some((it) => it.scale && it.scale !== 1), 'MST ölçeksiz');
});

test('LYM Start interlock (I/L) üzerinden; fan zaman rölesi (KY) yalnız fan opsiyonuyla, pano içi', () => {
  for (const id of LYM_IDS) {
    const { sheet } = draw({}, 'tr', id);
    assert.equal(sheet.items.filter((it) => it.symbol === 'i.interlock').length, 1, id);
    assert.ok(!sheet.items.some((it) => it.symbol === 'i.timeRelay'), `${id}: fan yokken röle yok`);
  }
  for (const opts of [{ buharFani: true }, { buharFaniYog: true }, { kurutmaFan: true }, { kurutmaBlower: true }, { buharFani: true, kurutmaFan: true }]) {
    const { sheet } = draw(opts, 'tr', 'lym-1350');
    const relay = sheet.items.filter((it) => it.symbol === 'i.timeRelay');
    assert.equal(relay.length, 1, JSON.stringify(opts));
    assert.ok(relay[0].optional);
    assert.equal(relay[0].ad.tr, 'Fan Zaman Rölesi');
  }
  // Menüde fan opsiyonlarının açıklamasında röle yazılı
  const machine = Templates.find('lym-950').machine;
  for (const id of ['buharFani', 'buharFaniYog', 'kurutmaFan', 'kurutmaBlower']) {
    assert.match(machine.options.find((op) => op.id === id).detail, /zaman rölesi/, id);
  }
});

test('yeniden çizim: şablonla çizilmiş sayfa yerinde yeniden çizilir, kodlar korunur', () => {
  const drawing = Model.createDrawing();
  drawing.sheets.push(Model.createSheet('Başka sayfa', 'A3'));
  drawing.sheets[1].items.push({ id: 'x1', type: 'symbol', symbol: 'p.centrifugal', x: 50, y: 50, tag: 'PE09' });
  const all = { yagSiyirici: true, hassasFiltre: true, interlock: true, buharFani: true, kurutmaBlower: true, drenajPompasi: true, zamanSaati: true, sepetKonum: true };
  const first = Templates.apply(drawing, 'lym-1150', { opts: all, lang: 'tr', sheetIndex: 0 });
  assert.equal(first.sheetIndex, 0, 'açık boş sayfaya çizer');
  const before = tagsOf(drawing.sheets[0]);
  assert.ok(before.includes('PE05') && before.includes('PE02'));
  // Opsiyonlar kaldırılıp aynı sayfa yeniden çizilir: yeni sayfa açılmaz, standart kodlar boş kalmaz
  const again = Templates.apply(drawing, 'lym-1150', { opts: {}, lang: 'tr', sheetIndex: 0, mode: 'replace' });
  assert.equal(again.sheetIndex, 0);
  assert.ok(again.replaced);
  assert.equal(drawing.sheets.length, 2);
  assert.deepEqual(again.skippedTags, []);
  assert.deepEqual(tagsOf(drawing.sheets[0]), ['GE01', 'LS01', 'PE02', 'R01', 'SW18', 'TC01']);
  assert.deepEqual(drawing.sheets[0].sablon, { id: 'lym-1150', opsiyonlar: [] });
  assert.equal(drawing.sheets[1].items.length, 1, 'öbür sayfaya dokunulmaz');
  // Başka modelle yeniden çizimde makine adı olan sayfa adı değişir, elle verilen ad kalır
  drawing.sheets[0].title = 'LYM 1150';
  Templates.apply(drawing, 'lym-1350', { opts: {}, sheetIndex: 0, mode: 'replace' });
  assert.equal(drawing.sheets[0].title, 'LYM 1350');
  drawing.sheets[0].title = 'Hat 2';
  Templates.apply(drawing, 'lym-1500', { opts: {}, sheetIndex: 0, mode: 'replace' });
  assert.equal(drawing.sheets[0].title, 'Hat 2');
  // Yeni sayfaya çizimde kodlar ilk sayfada olduğu için boş kalır
  const copy = Templates.apply(drawing, 'lym-1500', { opts: {}, sheetIndex: 0, mode: 'new' });
  assert.equal(copy.sheetIndex, 2);
  assert.ok(copy.skippedTags.includes('PE02A'));
});

test('LYM otomatik dolum: havasız solenoid vana (SWB46) ve üst seviye sensörü (LS03); seviyede vana kapanır', () => {
  for (const id of LYM_IDS) {
    assert.ok(Templates.find(id).machine.options.some((op) => op.id === 'otomatikDolum'), id);
    assert.ok(!draw({}, 'tr', id).sheet.items.some((it) => it.tag === 'SWB46' || it.tag === 'LS03'), `${id}: standartta yok`);
  }
  const { drawing, sheet } = draw({ otomatikDolum: true }, 'tr', 'lym-1350');
  const valve = sheet.items.find((it) => it.tag === 'SWB46');
  assert.equal(valve.symbol, 'v.solenoidFill');
  assert.equal(sheet.items.find((it) => it.tag === 'LS03').symbol, 'i.lsh');
  // Hava yok: aktüatörlü vana (V20), pnömatik valf ya da basınçlı hava girişi çizilmez
  assert.ok(!sheet.items.some((it) => it.tag === 'V20' || /^n\./.test(it.symbol || '') || it.symbol === 'v.pneumatic' || it.note === 'BASINÇLI HAVA'));
  assert.ok(sheet.items.some((it) => it.symbol === 'l.inlet' && it.note === 'ŞEBEKE SUYU' && it.optional));
  const data = Logic.analyze(drawing, { lang: 'tr', catalog: fullCatalog });
  const row = data.logic.find((r) => /^YIKAMA TANKI içinde seviye üst sınıra ulaştığında SWB46 .*kapanır\./.test(r.text));
  assert.ok(row && row.optional);
  assert.ok(data.logic.some((r) => /^SWB46 .*açıkken su ŞEBEKE SUYU → YIKAMA TANKI yönünde akar\.$/.test(r.text)));
  const overflow = data.safety.find((r) => r.fnKey === 'overflow');
  assert.ok(overflow && overflow.optional);
  // Dolum hücre ile tankın arasında: hücreye ya da tanka binmez
  const cabin = Model.boxOf(sheet.items.find((it) => it.symbol === 'e.cabin'));
  const tank = Model.boxOf(sheet.items.find((it) => it.symbol === 'e.tank'));
  for (const it of sheet.items.filter((x) => ['SWB46', 'LS03'].includes(x.tag) || x.symbol === 'l.inlet')) {
    const b = Model.boxOf(it);
    assert.ok(b[1] > cabin[3] && b[3] < tank[1], it.symbol);
  }
  const en = Sheet.sheetSvg({ dil: 'en' }, draw({ otomatikDolum: true }, 'en', 'lym-950').drawing, 0, { lang: 'en' });
  assert.ok(en.includes('MAINS WATER'));
});

test('LYM 1500: her pompa bir kolu besler (1. pompa alt kola, 2. pompa üst kola); hassas filtre her hatta', () => {
  for (const opts of [{}, { hassasFiltre: true }]) {
    const { drawing, sheet } = draw(opts, 'tr', 'lym-1500');
    const rows = Logic.analyze(drawing, { lang: 'tr', catalog: fullCatalog }).logic.map((r) => r.text);
    const flows = (pump) => rows.filter((t) => t.startsWith(`${pump} `) && /Püskürtme Kolu yönünde akar/.test(t));
    assert.equal(flows('PE02A (1. Yıkama Pompası)').length, 1, JSON.stringify(opts));
    assert.match(flows('PE02A (1. Yıkama Pompası)')[0], /→ Alt Püskürtme Kolu/);
    assert.equal(flows('PE02B (2. Yıkama Pompası)').length, 1);
    assert.match(flows('PE02B (2. Yıkama Pompası)')[0], /→ Üst Püskürtme Kolu/);
    assert.equal(named(sheet, 'Hassas Filtre').length, opts.hassasFiltre ? 2 : 0);
  }
  // Tek pompalı çift kolda çıkış T ile ikiye ayrılır, filtre tek
  const { sheet } = draw({ hassasFiltre: true }, 'tr', 'lym-1350');
  assert.equal(named(sheet, 'Hassas Filtre').length, 1);
  assert.match(Templates.find('lym-1500').machine.standard.join(' '), /her pompa bir kolu besler/);
});

test('LYM lejantı sütunda en çok 12 satır: opsiyonlar çoğalınca üç sütuna geçer, ısıtıcı hattına çıkmaz', () => {
  const all = { yagSiyirici: true, hassasFiltre: true, interlock: true, buharFani: true, kurutmaBlower: true, drenajPompasi: true, otomatikDolum: true, zamanSaati: true, sepetKonum: true };
  const { sheet } = draw(all, 'tr', 'lym-1150');
  const legend = sheet.items.find((it) => it.type === 'legend');
  assert.equal(legend.maxRows, 12);
  assert.ok(legend.w > 150, 'üç sütun');
  const tank = Model.boxOf(sheet.items.find((it) => it.symbol === 'e.tank'));
  assert.ok(Model.boxOf(legend)[1] > tank[3] + 15, 'lejant tankın epey altında');
  // MST lejantı eskisi gibi (sütunda 17 satır)
  assert.ok(!draw({}, 'tr').sheet.items.find((it) => it.type === 'legend').maxRows);
});
