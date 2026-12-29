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
  assert.deepEqual(Templates.GROUPS.map((g) => g.id), ['mst', 'lym', 'kbn']);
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

/* ─── MST LVB ───────────────────────────────────────────── */

test('MST LVB: tek pompa, süzgeç ve metal filtre, kodlu tank ekipmanı; düzen temiz', () => {
  const { sheet } = draw({}, 'tr', 'mst-lvb');
  assert.deepEqual(tagsOf(sheet), ['LS01', 'R01', 'TC01']);
  assert.equal(sheet.items.filter((it) => it.symbol === 'p.centrifugal').length, 1);
  for (const name of ['Fırça Pompası', 'Yıkama Fırçası', 'Süzgeç', 'Metal Filtre', 'Tahliye Vanası', 'Seviye Lambası', 'Acil Stop', 'Ayak Pedalı', 'Isıtıcı Seçici (0-1)']) {
    assert.equal(named(sheet, name).length, 1, name);
  }
  assert.ok(!sheet.items.some((it) => it.optional), 'opsiyon olmamalı');
  assert.ok(!sheet.items.some((it) => Model.isLine(it) && it.kind === 'air'), 'makinede basınçlı hava yok');
  assertLayout(sheet, 'MST LVB');
});

test('MST LVB bağlantı mantığı: acil stop ve alt seviye ısıtıcı ile pompayı durdurur; uyarı yok', () => {
  const { drawing } = draw({}, 'tr', 'mst-lvb');
  const data = Logic.analyze(drawing, { lang: 'tr', catalog });
  assert.deepEqual(data.hints, []);
  const texts = data.logic.map((r) => r.text);
  const has = (re) => assert.ok(texts.some((t) => re.test(t)), String(re));
  has(/^Acil stop basıldığında Fırça Pompası ve R01 .* durur\./);
  has(/su yokken R01 .* ve Fırça Pompası çalışmaz/);
  has(/^Ayak Pedalı ile Fırça Pompası çalıştırılır\.$/);
  has(/^Isıtıcı Seçici \(0-1\) ile R01 .* çalıştırılır\.$/);
  has(/Seviye Lambası üzerinde gösterilir/);
  assert.deepEqual(data.safety.map((r) => r.fnKey).sort(), ['dryRun', 'estop', 'overTemp']);
});

test('MST LVB belge diliyle: tekne ve tank yazısı İngilizce ve Almanca', () => {
  for (const [lang, sink] of [['en', 'WASH SINK'], ['de', 'WASCHBECKEN']]) {
    const { drawing, res } = draw({}, lang, 'mst-lvb');
    const svg = Sheet.sheetSvg({ dil: lang }, drawing, res.sheetIndex, { lang });
    assert.ok(svg.includes(sink), sink);
    assert.ok(!/YIKAMA|Fırça|Süzgeç/.test(svg), `${lang}: Türkçe yazı kaldı`);
  }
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

/* ─── Ana çizimli seriler: LYM ve KBN 1B ─────────────── */

const MASTER_IDS = ['lym', 'lym-1500', 'kbn-1b'];
const allOps = (id) => Object.fromEntries(Templates.find(id).machine.options.map((o) => [o.id, true]));

test('LYM iki çizim, KBN 1B tek çizim; standart ekipman', () => {
  const expect = {
    lym: ['GE01', 'LS01', 'PE02', 'R01', 'SW18', 'TC01'],
    'lym-1500': ['=CM1-GP1', '=CM1-GP2', 'GE01', 'LS01', 'R01', 'R02', 'SW11', 'SW18', 'TC01'],
    'kbn-1b': ['=CM1-GP1', '=CM1-GP2', '=HK1-NB1-BG6', 'GE01', 'LS01', 'PRS01', 'R01', 'R02', 'SS01', 'SW18', 'TC01']
  };
  assert.deepEqual(Templates.GROUPS.slice(1).flatMap((g) => g.machines.map((m) => m.id)), MASTER_IDS);
  for (const id of MASTER_IDS) {
    const { sheet } = draw({}, 'tr', id);
    assert.deepEqual(tagsOf(sheet), expect[id], id);
    assert.ok(!sheet.items.some((it) => it.optional), `${id}: standart çizimde opsiyon olmamalı`);
    assert.equal(Templates.find(id).machine.options.some((o) => o.id === 'interlock'), id !== 'kbn-1b', 'interlock yalnız LYM');
  }
});

test('ana çizim: her opsiyon tek başına ve hepsi birlikte; düzen temiz, uyarı yok, opsiyon kırmızı', () => {
  for (const id of MASTER_IDS) {
    const base = draw({}, 'tr', id).sheet.items.length;
    const sets = [{}, allOps(id), ...Templates.find(id).machine.options.map((o) => ({ [o.id]: true }))];
    for (const opts of sets) {
      const label = `${id} ${Object.keys(opts).join('+')}`;
      const { drawing, sheet, res } = draw(opts, 'tr', id);
      assertLayout(sheet, label);
      assert.deepEqual(res.skippedTags, [], label);
      assert.equal(sheet.items.length - sheet.items.filter((it) => it.optional).length, base, `${label}: standart kısım değişmez`);
      assert.equal(sheet.items.some((it) => it.optional), Object.keys(opts).length > 0, label);
      assert.deepEqual(Logic.analyze(drawing, { lang: 'tr', catalog: fullCatalog }).hints.map((h) => h.msg), [], label);
    }
  }
});

test('ana çizim: otomatik dolum türleri', () => {
  for (const id of MASTER_IDS) {
    const count = (sheet, symbol) => sheet.items.filter((it) => it.symbol === symbol).length;
    const s = draw({ dolumSolenoid: true }, 'tr', id).sheet;
    assert.deepEqual(['l.inlet', 'v.solenoidFill', 'v.ballPneumatic', 'n.valve32', 'n.frl'].map((x) => count(s, x)), [1, 1, 0, 0, 0], id);
    const p = draw({ dolumPnomatik: true }, 'tr', id);
    assert.deepEqual(['l.inlet', 'v.solenoidFill', 'v.ballPneumatic', 'n.valve32', 'n.frl'].map((x) => count(p.sheet, x)), [2, 0, 1, 1, 1], id);
    const text = Logic.analyze(p.drawing, { lang: 'tr', catalog: fullCatalog }).logic.map((r) => r.text);
    assert.ok(!text.some((t) => /basınçlı hava .*TANKI/.test(t)), 'aktüatör havası tanka akmaz');
    assert.ok(text.some((t) => /seviye üst sınıra ulaştığında V20 .*kapanır/.test(t)), id);
  }
});

test('ana çizim: zaman saati yoksa ısıtıcı seçici 1-0; yeniden çizince kodlar korunur', () => {
  assert.equal(named(draw({}, 'tr', 'lym').sheet, 'Isıtıcı Seçici (1-0)').length, 1);
  assert.equal(named(draw({ zamanSaati: true }, 'tr', 'lym').sheet, 'Isıtıcı Seçici (1-0-2)').length, 1);
  const { drawing } = draw(allOps('kbn-1b'), 'tr', 'kbn-1b');
  const res = Templates.apply(drawing, 'kbn-1b', { opts: { yagSiyirici: true }, sheetIndex: 0, mode: 'replace' });
  assert.deepEqual(res.skippedTags, []);
  assert.deepEqual(drawing.sheets[0].sablon, { id: 'kbn-1b', opsiyonlar: ['yagSiyirici'] });
  assert.ok(drawing.sheets[0].items.some((it) => it.tag === 'GE06') && !drawing.sheets[0].items.some((it) => it.tag === 'PE05'));
});
