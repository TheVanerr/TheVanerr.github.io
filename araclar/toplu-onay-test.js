/* Toplu onay testi (kabuk/onay.js > topluDugme): makine sayfasındaki "Toplu onay → Drive" bütün belgeleri sırayla
   onaylar, engeli olanı atlar, tek belge düğmeleri yerinde kalır. Tarayıcısız: sayfa öğeleri, PDF motoru, Drive köprüsü
   ve GitHub sahte. Örnek adlar geneldir (depo herkese açık). Kullanım: node araclar/toplu-onay-test.js */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const KOD = fs.readFileSync(path.join(__dirname, '..', 'kabuk', 'onay.js'), 'utf8');
const C = require(path.join(__dirname, '..', 'kabuk', 'makine-cekirdek.js'));
const O = require(path.join(__dirname, '..', 'kabuk', 'onay-cekirdek.js'));

const SHA = (c) => c.repeat(40);
const kayit = (uygulama, yol, sha) => ({ uygulama, yol, uzak: true, sha: sha || null });
function makine() {
  const ms = C.topla([
    kayit('bomx', 'BOM/projeler/1234567-ORNEKF-MAKINE 1/proje.json', SHA('a')),
    kayit('rax', 'projects/1234567-ORNEKF-MAKINE 1/00-proje.md', SHA('b')),
    kayit('layoutx', 'projects/1234567-ORNEKF-MAKINE 1/1234567-ornekf-makine-1-layout-veri.json', SHA('d')),
    kayit('ppx', 'ML/kayitlar/1234567.json', SHA('e'))
  ]);
  return ms[0];
}

/** Tarayıcı öğesi gibi davranan sahte öğe (boş sınıf adı hata verir) */
function oge(etiket) {
  const siniflar = new Set();
  const nitelik = {};
  const dinleyici = {};
  const e = {
    etiket, textContent: '', title: '', disabled: false, type: '', href: '', target: '', rel: '', dataset: {},
    cocuklar: [], baglı: false,
    get isConnected() { return e.baglı; },
    set className(v) { siniflar.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => siniflar.add(c)); },
    get className() { return [...siniflar].join(' '); },
    classList: {
      add(...cs) { for (const c of cs) { if (!c || /\s/.test(c)) throw new Error('DOMTokenList: boş sınıf'); siniflar.add(c); } },
      remove(...cs) { cs.forEach((c) => siniflar.delete(c)); },
      contains: (c) => siniflar.has(c)
    },
    setAttribute(k, v) { nitelik[k] = String(v); },
    removeAttribute(k) { delete nitelik[k]; },
    getAttribute: (k) => (k in nitelik ? nitelik[k] : null),
    appendChild(c) { e.cocuklar.push(c); c.baglı = e.baglı; return c; },
    append(...cs) { cs.forEach((c) => e.appendChild(c)); },
    replaceChildren(...cs) { e.cocuklar = []; cs.forEach((c) => e.appendChild(c)); },
    addEventListener(t, f) { dinleyici[t] = f; },
    tikla: () => dinleyici.click({ stopPropagation() {} })
  };
  return e;
}

const KOPRU = 'https://script.google.com/macros/s/ORNEK_KOPRU/exec';

function sayfa({ onay = true, driveVar = true, pdfHata = null, baglam = {}, caches = null } = {}) {
  const depo = new Map();
  if (driveVar) depo.set(O.AYAR_ANAHTARI, JSON.stringify({ url: KOPRU, sifre: 'a'.repeat(64), kayit: 1 }));
  const kopruIstekleri = [];
  const pdfIstekleri = [];
  const bildirimler = [];
  const sorular = [];
  let onayKaydi = null; // docx/onaylar/<seri>.json (sahte depo)
  let kayitSha = null;
  const ortam = {
    console, setTimeout, clearTimeout, Date, JSON, Math, Error, String, Number, Promise, Map, Set, Array, Object, Uint8Array,
    TextEncoder, TextDecoder, AbortController, atob, btoa, crypto: globalThis.crypto, Response: globalThis.Response,
    document: { createElement: oge },
    localStorage: { getItem: (k) => (depo.has(k) ? depo.get(k) : null), setItem: (k, v) => depo.set(k, String(v)) },
    fetch: async (url, init = {}) => {
      if (url === KOPRU) {
        const g = JSON.parse(init.body);
        kopruIstekleri.push(g);
        const metin = JSON.stringify({ ok: true, id: `drive-${kopruIstekleri.length}`, url: `https://drive.google.com/file/d/${kopruIstekleri.length}/view`, yeni: true });
        return { status: 200, text: async () => metin };
      }
      if (init.method === 'PUT') {
        const g = JSON.parse(init.body);
        if ((g.sha || null) !== kayitSha) return { ok: false, status: 409, json: async () => ({}) };
        onayKaydi = Buffer.from(g.content, 'base64').toString('utf8');
        kayitSha = `sha${Date.now()}${Math.random()}`;
        return { ok: true, status: 201, json: async () => ({ content: { sha: kayitSha } }) };
      }
      throw new Error(`beklenmeyen istek ${url}`);
    }
  };
  ortam.window = {
    DocxOnayCekirdek: O,
    DocxMakineCekirdek: C,
    caches,
    confirm: (s) => { sorular.push(s); return onay; },
    DocxTopluPdf: {
      pdfUret: async (p) => {
        pdfIstekleri.push(p.dosya);
        if (pdfHata && p.dosya.includes(pdfHata)) throw new Error('PDF motoru hata verdi');
        return { bayt: new TextEncoder().encode(`%PDF-1.7 ${p.dosya}`) };
      }
    }
  };
  vm.createContext(ortam);
  vm.runInContext(KOD, ortam);
  const D = ortam.window.DocxOnay;
  D.baglan(Object.assign({
    ortakDepo: () => ({ repo: 'ornek/veri', token: 'x', klasor: '', api: 'https://api.github.com' }),
    gh: async () => (onayKaydi == null ? null : { sha: kayitSha, encoding: 'base64', content: Buffer.from(onayKaydi).toString('base64') }),
    depoKoku: () => 'https://api.github.com/repos/ornek/veri',
    depoBayt: async () => new Uint8Array(),
    base64: (b) => Buffer.from(b).toString('base64'),
    bildir: (m) => bildirimler.push(m),
    yerelBekliyor: () => false,
    yerelBayt: async () => null,
    klasorDosyalari: async () => null
  }, baglam));
  return { D, kopruIstekleri, pdfIstekleri, bildirimler, sorular, kayit: () => (onayKaydi ? JSON.parse(onayKaydi) : null) };
}

/** Makine sayfası gibi: toplu düğme + her belgenin satırı sayfaya bağlanır */
function ciz(s, m) {
  const toplu = s.D.topluDugme(m);
  if (toplu) toplu.baglı = true;
  const satirlar = m.belgeler.map((b) => s.D.satir(m, b)).filter(Boolean);
  satirlar.forEach((x) => { x.baglı = true; });
  return { toplu, satirlar };
}
const bekle = async (kosul, ad) => {
  for (let i = 0; i < 400; i += 1) {
    if (kosul()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`zaman aşımı: ${ad}`);
};
const dugmesi = (satir) => satir.cocuklar.find((c) => c.className.includes('mk-onay-dugme'));

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

test('düğme: sayfanın başında, yazısı ve hedef klasör ipucu', async () => {
  const s = sayfa();
  const m = makine();
  const { toplu } = ciz(s, m);
  assert.ok(toplu, 'PDF\'i olan belge varken düğme var');
  assert.equal(toplu.textContent, 'Toplu onay → Drive');
  assert.ok(toplu.className.includes('mk-toplu-onay'));
  assert.match(toplu.title, /Machine Documents\/ORNEKF\/1234567-ORNEKF-MAKINE 1\//);
  assert.equal(toplu.classList.contains('pasif'), false);
});

test('Drive bağlantısı yoksa pasif; tıklanınca nedeni yazılır, hiçbir şey yüklenmez', async () => {
  const s = sayfa({ driveVar: false });
  const m = makine();
  const { toplu } = ciz(s, m);
  assert.ok(toplu.classList.contains('pasif'));
  assert.match(toplu.title, /Drive bağlantısı kurulmamış/);
  toplu.tikla();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(s.kopruIstekleri.length, 0);
  assert.match(s.bildirimler.join('\n'), /Drive bağlantısı kurulmamış/);
});

test('vazgeçilirse hiçbir şey yüklenmez', async () => {
  const s = sayfa({ onay: false });
  const m = makine();
  const { toplu } = ciz(s, m);
  toplu.tikla();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(s.sorular.length, 1);
  assert.equal(s.kopruIstekleri.length, 0);
  assert.equal(toplu.textContent, 'Toplu onay → Drive');
});

test('bütün belgeler (LayoutX dahil) sırayla üretilip Drive\'a ve onay kaydına; özet yazılır', async () => {
  const s = sayfa();
  const m = makine();
  const { toplu, satirlar } = ciz(s, m);
  const pdfli = m.belgeler.filter((b) => C.TUR.get(b.tur).pdf);
  toplu.tikla();
  await bekle(() => s.bildirimler.some((b) => /^Toplu onay:/.test(b)), 'özet');
  const ozet = s.bildirimler.find((b) => /^Toplu onay:/.test(b));
  const uretilen = pdfli.filter((b) => O.plan(m, b).uret);
  assert.ok(uretilen.length >= 3, 'örnekte en az 3 üretilen belge (BOM, risk, layout)');
  const layout = uretilen.find((b) => b.tur === 'layout');
  assert.ok(layout, 'LayoutX belgesi de üretilir (atlanmaz)');
  assert.equal(O.plan(m, layout).uret.sayfa, 'apps/layoutx/index.html');
  assert.ok(s.pdfIstekleri.includes(O.plan(m, layout).dosya), 'LayoutX PDF\'i motordan istenir');
  assert.equal(s.kopruIstekleri.length, uretilen.length, 'her belge bir kez yüklenir');
  assert.deepEqual(s.kopruIstekleri.map((g) => g.ad), uretilen.map((b) => O.plan(m, b).dosya), 'sırayla, Toplu PDF adlarıyla');
  assert.ok(s.kopruIstekleri.every((g) => g.islem === 'belgeYukle' && g.firma === 'ORNEKF' && g.makine === '1234567-ORNEKF-MAKINE 1'));
  const k = s.kayit();
  for (const b of uretilen) assert.ok(k.belgeler[b.id] && k.belgeler[b.id].drive.url, `${b.id} onay kaydında`);
  // PDF'i olmayan kod kaydı toplu onaya girmez; atlanan yok
  assert.equal(ozet, `Toplu onay: ${uretilen.length}/${uretilen.length} belge Drive'da.`);
  // Tek belge bildirimleri yazılmaz (yalnız özet)
  assert.equal(s.bildirimler.filter((b) => / onaylandı: /.test(b)).length, 0);
  // Bitti: düğme eski hâline döner, tek belge düğmeleri yerinde ("Yeniden onayla")
  assert.equal(toplu.textContent, 'Toplu onay → Drive');
  assert.equal(toplu.disabled, false);
  await bekle(() => satirlar.every((x) => dugmesi(x)), 'satır düğmeleri');
  const yeniden = satirlar.filter((x) => uretilen.some((b) => b.id === x.dataset.belge)).map(dugmesi);
  assert.ok(yeniden.every((d) => d.textContent === 'Yeniden onayla' && !d.disabled), yeniden.map((d) => d.textContent).join(', '));
});

test('çalışırken: düğme "Onaylanıyor i/n…", tek belge düğmeleri beklemede, ikinci tıklama yeni iş başlatmaz', async () => {
  const s = sayfa();
  const m = makine();
  const { toplu, satirlar } = ciz(s, m);
  toplu.tikla();
  await bekle(() => /^Onaylanıyor \d+\/\d+…$/.test(toplu.textContent), 'ilerleme');
  assert.equal(toplu.disabled, true);
  const bekleyen = satirlar.map(dugmesi).filter((d) => d.disabled);
  assert.ok(bekleyen.length >= 1, 'satırlar beklemede');
  toplu.tikla(); // ikinci tıklama
  satirlar.map(dugmesi).forEach((d) => d.tikla()); // tek belge tıklamaları
  await bekle(() => s.bildirimler.some((b) => /^Toplu onay:/.test(b)), 'özet');
  assert.equal(s.sorular.length, 1, 'ikinci tıklama soru sormaz');
  const adlar = s.kopruIstekleri.map((g) => g.ad);
  assert.equal(new Set(adlar).size, adlar.length, 'hiçbir belge iki kez yüklenmez');
});

test('bir belge hata verirse öbürleri devam eder; hata belgenin satırında, özette adı', async () => {
  const s = sayfa({ pdfHata: 'BILL OF MATERIALS' });
  const m = makine();
  const { toplu, satirlar } = ciz(s, m);
  toplu.tikla();
  await bekle(() => s.bildirimler.some((b) => /^Toplu onay:/.test(b)), 'özet');
  const ozet = s.bildirimler.find((b) => /^Toplu onay:/.test(b));
  assert.ok(ozet.includes(`onaylanamadı: ${C.TUR.get('bom').ad}`), ozet);
  assert.ok(s.kopruIstekleri.some((g) => /RISK ASSESSMENT REPORT/.test(g.ad)), 'öbür belge yüklendi');
  assert.ok(!s.kopruIstekleri.some((g) => /BILL OF MATERIALS/.test(g.ad)));
  const bom = m.belgeler.find((b) => b.tur === 'bom');
  const satir = satirlar.find((x) => x.dataset.belge === bom.id);
  assert.ok(satir.cocuklar.some((c) => /Onaylanamadı: PDF motoru hata verdi/.test(c.textContent)));
});

test('tek belge düğmesi toplu onaydan sonra yalnız o belgeyi günceller', async () => {
  const s = sayfa();
  const m = makine();
  const { toplu, satirlar } = ciz(s, m);
  toplu.tikla();
  await bekle(() => s.bildirimler.some((b) => /^Toplu onay:/.test(b)), 'özet');
  const once = s.kopruIstekleri.length;
  const bom = m.belgeler.find((b) => b.tur === 'bom');
  const satir = satirlar.find((x) => x.dataset.belge === bom.id);
  dugmesi(satir).tikla();
  await bekle(() => s.bildirimler.some((b) => / onaylandı: .*BILL OF MATERIALS/.test(b)), 'tek onay');
  assert.equal(s.kopruIstekleri.length, once + 1);
  assert.match(s.kopruIstekleri[once].ad, /BILL OF MATERIALS\.pdf$/);
});

test('açık çelişkisi olan belge onaylanmadan önce sorulur; vazgeçilirse yüklenmez, çelişkisiz belge sorulmaz', async () => {
  const m = makine();
  const [bom, risk] = ['bom', 'risk'].map((t) => m.belgeler.find((b) => b.tur === t));
  const celiskiler = (mk, b) => (!b || b.id === risk.id ? ['Hava basıncı uyuşmuyor', 'Akım uyuşmuyor'] : []);
  const dene = async (onay, b) => {
    const s = sayfa({ onay, baglam: { celiskiler } });
    const { satirlar } = ciz(s, m);
    dugmesi(satirlar.find((x) => x.dataset.belge === b.id)).tikla();
    if (onay || b === bom) await bekle(() => s.bildirimler.some((x) => / onaylandı: /.test(x)), 'onay');
    else await new Promise((r) => setTimeout(r, 20));
    return s;
  };
  const vazgec = await dene(false, risk);
  assert.equal(vazgec.sorular.length, 1);
  assert.match(vazgec.sorular[0], /2 yerde çelişiyor:\n• Hava basıncı uyuşmuyor\n• Akım uyuşmuyor/);
  assert.equal(vazgec.kopruIstekleri.length, 0);
  assert.equal((await dene(true, risk)).kopruIstekleri.length, 1, 'kullanıcı isterse yine de onaylanır');
  assert.equal((await dene(false, bom)).sorular.length, 0, 'çelişkisi olmayan belge sorulmaz');
  // Toplu onayda aynı soru, çelişkiler başta
  const s = sayfa({ onay: false, baglam: { celiskiler } });
  ciz(s, m).toplu.tikla();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(s.sorular.length, 1);
  assert.match(s.sorular[0], /^DİKKAT: belgeler arasında 2 açık çelişki var:/);
});

test('onay durumu değişince makine sayfasına haber verilir (kalan işler yenilensin)', async () => {
  const haber = [];
  const s = sayfa({ baglam: { degisti: (seri) => haber.push(seri) } });
  const m = makine();
  const { satirlar } = ciz(s, m);
  await bekle(() => haber.length > 0, 'kayıt okununca');
  haber.length = 0;
  dugmesi(satirlar[0]).tikla();
  await bekle(() => s.bildirimler.some((x) => / onaylandı: /.test(x)), 'onay');
  assert.ok(haber.length > 0 && haber.every((x) => x === m.seri), 'onaydan sonra');
});

test('onaydan önce kaynak yeniden okunur: az önce kaydedilen belgenin yeni kimliği yazılır', async () => {
  const m = makine();
  const bom = m.belgeler.find((b) => b.tur === 'bom');
  const okunan = [];
  // Sayfadaki liste eski (a…); uygulama bu arada kaydetti, depodaki kimlik artık f…
  const s = sayfa({ baglam: { tazele: async (b) => { okunan.push(b.id); return Object.assign({}, b, { dosyalar: b.dosyalar.map((f) => ({ ...f, sha: SHA('f') })) }); } } });
  const { satirlar } = ciz(s, m);
  dugmesi(satirlar.find((x) => x.dataset.belge === bom.id)).tikla();
  await bekle(() => s.bildirimler.some((b) => / onaylandı: /.test(b)), 'onay');
  assert.deepEqual(okunan, [bom.id]);
  assert.deepEqual(s.kayit().belgeler[bom.id].kaynak.map((k) => k.sha), [SHA('f')]);
});

test('listeden çıkan belge ve açık olmayan klasör onaylanmaz, nedeni yazılır', async () => {
  const s = sayfa({ baglam: { tazele: async () => null } });
  const m = makine();
  const { satirlar } = ciz(s, m);
  dugmesi(satirlar[0]).tikla();
  await bekle(() => s.bildirimler.some((b) => /Onaylanamadı: belge artık listede yok/.test(b)), 'neden');
  assert.equal(s.kopruIstekleri.length, 0);
  assert.equal(s.kayit(), null);
});

test('kılavuz: klasörde yalnız PDF\'e giren dosyalar okunur, CRLF kopyanın kimliği depodaki gibi yazılır', async () => {
  const m = C.topla([{ uygulama: 'documentx', yol: 'projects/1234567-ORNEKF-MAKINE 1/', yerel: true }])[0];
  const K = 'projects/1234567-ORNEKF-MAKINE 1/';
  const okunan = [];
  const dosya = (yol, metin) => ({ yol, dosya: { size: metin.length, lastModified: 1, arrayBuffer: async () => { okunan.push(yol); return new TextEncoder().encode(metin).buffer; } } });
  const hepsi = [dosya(`${K}01-introduction/a.md`, 'bir\r\niki\r\n'), dosya(`${K}MAKINE.STEP`, 'x'), dosya(`${K}SORULAR.md`, 'y')];
  const s = sayfa({ baglam: { klasorDosyalari: async (b, klasor, girer) => hepsi.filter((f) => !girer || girer(f.yol)) } });
  const { satirlar } = ciz(s, m);
  dugmesi(satirlar[0]).tikla();
  await bekle(() => s.bildirimler.some((b) => / onaylandı: /.test(b)), 'onay');
  assert.deepEqual([...new Set(okunan)], [`${K}01-introduction/a.md`]);
  const lf = Buffer.from('bir\niki\n');
  const sha = require('node:crypto').createHash('sha1').update(`blob ${lf.length}\0`).update(lf).digest('hex');
  assert.deepEqual(s.kayit().belgeler[m.belgeler[0].id].kaynak, [{ yol: `${K}01-introduction/a.md`, sha }]);
});

/* ─── Ana ekran: bütün makinelerin onayı (durumlarAl) ── */

/** docx/onaylar/ klasörü sahte depoda: kayitlar = { seri: kayıt }; istekler sayılır */
function onayDeposu(kayitlar) {
  const istek = { liste: 0, kayit: 0 };
  const icerik = new Map();
  const koy = (seri, k) => { const sha = SHA((icerik.size % 10).toString()); icerik.set(sha, JSON.stringify(k)); kayitlar[seri] = sha; };
  for (const [seri, k] of Object.entries(kayitlar)) koy(seri, k);
  return {
    istek,
    koy,
    baglam: {
      gh: async (url) => {
        assert.match(url, /\/git\/trees\/HEAD:docx\/onaylar$/);
        istek.liste += 1;
        return { tree: Object.entries(kayitlar).map(([seri, sha]) => ({ path: `${seri}.json`, type: 'blob', sha })).concat({ path: 'not.txt', type: 'blob', sha: SHA('9') }) };
      },
      depoBayt: async (dep, sha) => { istek.kayit += 1; return new TextEncoder().encode(icerik.get(sha)); }
    }
  };
}
const giris = (tur, kaynak) => ({ zaman: '2026-01-02T03:04:05.000Z', tur, pdf: 'x.pdf', drive: { id: '1', url: '' }, kaynak });

test('ana ekran: kayıtlar tek listeden okunur, her belgenin durumu ayrı; liste eskimeden yeniden istenmez', async () => {
  const m = makine();
  const kodlar = C.topla([kayit('ppx', 'ML/kayitlar/7654321.json', SHA('e'))])[0];
  const [bom, risk, layout] = ['bom', 'risk', 'layout'].map((t) => m.belgeler.find((b) => b.tur === t));
  const d = onayDeposu({ 1234567: { seri: '1234567', belgeler: {
    [bom.id]: giris('bom', [{ yol: bom.dosyalar[0].yol, sha: SHA('a') }]),
    [risk.id]: giris('risk', [{ yol: risk.dosyalar[0].yol, sha: SHA('0') }])
  } } });
  const s = sayfa({ baglam: d.baglam });
  const r = await s.D.durumlarAl([m, kodlar]);
  assert.equal(r.get(bom.id).durum, 'onayli');
  assert.equal(r.get(risk.id).durum, 'degisti', 'kaynağı değişen belge');
  assert.equal(r.get(layout.id).durum, 'yok');
  assert.equal(r.get(kodlar.belgeler[0].id).durum, 'yok', 'kaydı olmayan makine');
  assert.deepEqual(d.istek, { liste: 1, kayit: 1 });
  await s.D.durumlarAl([m, kodlar]);
  assert.deepEqual(d.istek, { liste: 1, kayit: 1 }, 'iki dakika içinde yeniden okunmaz');
  await s.D.durumlarAl([m, kodlar], true);
  assert.deepEqual(d.istek, { liste: 2, kayit: 1 }, 'Yenile: liste yeniden, değişmeyen kayıt indirilmez');
  d.koy('1234567', { seri: '1234567', belgeler: {} });
  assert.equal((await s.D.durumlarAl([m], true)).get(bom.id).durum, 'yok');
  assert.deepEqual(d.istek, { liste: 3, kayit: 2 });
});

test('ana ekran: anahtar yoksa hata (durum uydurulmaz), hata saklanmaz', async () => {
  const d = onayDeposu({});
  let anahtar = false;
  const s = sayfa({ baglam: Object.assign({}, d.baglam, { ortakDepo: () => (anahtar ? { repo: 'ornek/veri', token: 'x', klasor: '', api: '' } : null) }) });
  await assert.rejects(s.D.durumlarAl([makine()]), /GitHub anahtarı yok/);
  anahtar = true;
  assert.equal((await s.D.durumlarAl([makine()])).size, makine().belgeler.length);
});

test('ana ekran: az önce verilen onay, GitHub listesi eski kaydı gösterse de kaybolmaz', async () => {
  const m = makine();
  const bom = m.belgeler.find((b) => b.tur === 'bom');
  let liste = [];
  const s = sayfa();
  const asil = s.D;
  const { satirlar } = ciz(s, m);
  dugmesi(satirlar.find((x) => x.dataset.belge === bom.id)).tikla();
  await bekle(() => s.bildirimler.some((b) => / onaylandı: /.test(b)), 'onay');
  asil.baglan({ ortakDepo: () => ({ repo: 'ornek/veri', token: 'x' }), depoKoku: () => 'https://api.github.com/repos/ornek/veri', gh: async () => ({ tree: liste }),
    depoBayt: async () => new TextEncoder().encode('{"seri":"1234567","belgeler":{}}'), yerelBekliyor: () => false, yerelBayt: async () => null, klasorDosyalari: async () => null });
  assert.equal((await asil.durumlarAl([m])).get(bom.id).durum, 'onayli', 'liste henüz boş');
  liste = [{ path: '1234567.json', type: 'blob', sha: SHA('1') }];
  assert.equal((await asil.durumlarAl([m], true)).get(bom.id).durum, 'onayli', 'listede eski kayıt');
});

test('P&ID: antet eski onayın kaydında yoksa zamana bakılır; yeni onay ikisini de yazar, antet değişince onay düşer', async () => {
  const PID = 'P&ID/projects/1234567-ORNEKF-MAKINE 1';
  const pid = (antet, bekliyor) => C.topla([kayit('ppx', `${PID}/pid/cizim.json`, SHA('a')),
    Object.assign(kayit('ppx', `${PID}/proje.json`, SHA(antet)), { bekliyor: !!bekliyor, yerel: true })])[0];
  const m = pid('b');
  const id = m.belgeler[0].id;
  const eski = { seri: '1234567', belgeler: { [id]: giris('pid', [{ yol: `${PID}/pid/cizim.json`, sha: SHA('a') }]) } };
  const durum = async (makine_, son, yerel) => {
    const s = sayfa({ baglam: Object.assign({}, onayDeposu({ 1234567: eski }).baglam, { sonKayit: async () => son, yerelBekliyor: (b, yol) => !!yerel && /proje\.json$/.test(yol), yerelBayt: async () => yerel || null }) });
    return (await s.D.durumlarAl([makine_])).get(id);
  };
  const onay = Date.parse(eski.belgeler[id].zaman);
  assert.equal((await durum(m, onay - 60000)).durum, 'onayli', 'antet onaydan önceki hâlinde');
  assert.equal((await durum(m, onay + 60000)).durum, 'degisti', 'depoda onaydan sonra kayıt var');
  assert.equal((await durum(m, 0)).durum, 'bilinmiyor', 'depodaki zaman okunamadı');
  assert.equal((await durum(pid('b', true), onay - 60000, new Uint8Array([1]))).durum, 'degisti', 'antet bu cihazda değişti, gönderilmedi');

  const s = sayfa();
  const { satirlar } = ciz(s, m);
  dugmesi(satirlar[0]).tikla();
  await bekle(() => s.bildirimler.some((b) => / onaylandı: /.test(b)), 'onay');
  assert.deepEqual(s.kayit().belgeler[id].kaynak, [{ yol: `${PID}/pid/cizim.json`, sha: SHA('a') }, { yol: `${PID}/proje.json`, sha: SHA('b') }]);
  assert.equal(O.onayDurumu(s.kayit().belgeler[id], pid('b').belgeler[0].dosyalar).durum, 'onayli');
  assert.deepEqual(O.onayDurumu(s.kayit().belgeler[id], pid('c').belgeler[0].dosyalar).degisen, [`${PID}/proje.json`]);
});

test('kılavuz: değişmeyen dosya yeni oturumda yeniden okunmaz, değişen okunur', async () => {
  const saklanan = new Map();
  const caches = { open: async () => ({ match: async (a) => (saklanan.has(a) ? new Response(saklanan.get(a)) : undefined), put: async (a, r) => { saklanan.set(a, await r.text()); } }) };
  const K = 'projects/1234567-ORNEKF-MAKINE 1/';
  const m = C.topla([{ uygulama: 'documentx', yol: K, yerel: true }])[0];
  const id = m.belgeler[0].id;
  const okunan = [];
  const dosya = (ad, metin, zaman) => ({ yol: `${K}${ad}`, dosya: { size: metin.length, lastModified: zaman, arrayBuffer: async () => { okunan.push(ad); return new TextEncoder().encode(metin).buffer; } } });
  const sha = (metin) => require('node:crypto').createHash('sha1').update(`blob ${metin.length}\0${metin}`).digest('hex');
  const d = onayDeposu({ 1234567: { seri: '1234567', belgeler: { [id]: giris('kilavuz', [{ yol: `${K}01-a/a.md`, sha: sha('bir') }, { yol: `${K}01-a/b.md`, sha: sha('iki') }]) } } });
  const oturum = async (dosyalar) => {
    okunan.length = 0;
    const s = sayfa({ caches, baglam: Object.assign({}, d.baglam, { klasorDosyalari: async (b, klasor, girer) => dosyalar.filter((f) => girer(f.yol)) }) });
    const r = (await s.D.durumlarAl([m])).get(id).durum;
    const once = [...saklanan.values()][0];
    if (okunan.length) await bekle(() => [...saklanan.values()][0] !== once, 'kimlikler arkada saklanır');
    return [r, okunan.slice()];
  };
  assert.deepEqual(await oturum([dosya('01-a/a.md', 'bir', 1), dosya('01-a/b.md', 'iki', 1)]), ['onayli', ['01-a/a.md', '01-a/b.md']]);
  assert.deepEqual(await oturum([dosya('01-a/a.md', 'bir', 1), dosya('01-a/b.md', 'iki', 1)]), ['onayli', []], 'yeni oturum: hiçbir dosya okunmaz');
  assert.deepEqual(await oturum([dosya('01-a/a.md', 'bir', 1), dosya('01-a/b.md', 'uc!', 2)]), ['degisti', ['01-a/b.md']], 'yalnız değişen okunur');
  assert.equal(JSON.parse([...saklanan.values()][0]).length, 2, 'dosyanın eski kimliği saklanmaz');
});

test('kılavuz klasörü olmayan cihaz (telefon): durum depodan; Windows satır sonlu eski kayıt değişiklik sayılmaz', async () => {
  const K = 'projects/1234567-ORNEKF-MAKINE 1/';
  const m = C.topla([{ uygulama: 'documentx', yol: K, uzak: true, sha: SHA('9') }])[0];
  const id = m.belgeler[0].id;
  const sha = (metin) => require('node:crypto').createHash('sha1').update(`blob ${metin.length}\0${metin}`).digest('hex');
  const A = `${K}01-a/a.md`;
  const B = `${K}01-a/b.md`;
  const onayda = giris('kilavuz', [{ yol: A, sha: sha('bir\r\niki\r\n') }, { yol: B, sha: sha('uc\n') }]);
  onayda.drive.url = 'https://drive.google.com/file/d/1/view';
  const onayZamani = Date.parse(onayda.zaman);
  const oturum = async (depoda, son) => {
    const d = onayDeposu({ 1234567: { seri: '1234567', belgeler: { [id]: onayda } } });
    const icerik = new Map(Object.values(depoda).map((x) => [sha(x), x]));
    const okunan = [];
    const s = sayfa({ baglam: Object.assign({}, d.baglam, {
      klasorDosyalari: async (b, klasor, girer) => Object.entries(depoda).map(([yol, x]) => ({ yol, sha: sha(x) })).filter((f) => girer(f.yol)),
      sonKayit: async () => son,
      depoBayt: async (dep, x) => { if (!icerik.has(x)) return d.baglam.depoBayt(dep, x); okunan.push(icerik.get(x)); return new TextEncoder().encode(icerik.get(x)); }
    }) });
    assert.equal(s.D.driveAdresi(id), '', 'kayıt okunmadan bilinmez');
    const r = (await s.D.durumlarAl([m])).get(id).durum;
    assert.equal(s.D.driveAdresi(id), 'https://drive.google.com/file/d/1/view');
    return [r, okunan];
  };
  const ayni = { [A]: 'bir\niki\n', [B]: 'uc\n' };
  assert.deepEqual(await oturum(ayni, onayZamani - 1), ['onayli', []], 'depoda onaydan sonra kayıt yok: içeriğe bakılmaz');
  assert.deepEqual(await oturum(ayni, onayZamani + 1), ['onayli', ['bir\niki\n']], 'yalnız farklı görünen dosyaya bakılır');
  assert.deepEqual(await oturum({ [A]: 'bir\nUC\n', [B]: 'uc\n' }, onayZamani + 1), ['degisti', ['bir\nUC\n']], 'gerçek değişiklik');
  const cok = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`${K}01-a/${i}.md`, `${i}\n`]));
  onayda.kaynak = Object.keys(cok).map((yol) => ({ yol, sha: SHA('0') }));
  assert.deepEqual(await oturum(cok, onayZamani + 1), ['degisti', []], 'çok dosya farklı: tek tek indirilmez');
  assert.deepEqual(await oturum(cok, 0), ['bilinmiyor', []], 'son kayıt okunamadı: uydurulmaz');
});

test('bu tarayıcıda üretilemeyen belge: düğmesi pasif, nedeni yazar; toplu onay atlar', async () => {
  const NEDEN = 'Kılavuzun klasörü bu tarayıcıda seçilmemiş';
  const m = makine();
  const bom = m.belgeler.find((b) => b.tur === 'bom');
  const s = sayfa({ baglam: { uretilemez: (b) => (b.id === bom.id ? NEDEN : '') } });
  const { toplu, satirlar } = ciz(s, m);
  const satir = satirlar.find((x) => x.dataset.belge === bom.id);
  await bekle(() => dugmesi(satir).textContent === 'Onayla → Drive', 'kayıt okundu');
  assert.ok(dugmesi(satir).classList.contains('pasif'));
  assert.equal(dugmesi(satir).title, NEDEN);
  dugmesi(satir).tikla();
  assert.deepEqual([s.bildirimler, s.pdfIstekleri], [[NEDEN], []]);
  toplu.tikla();
  await bekle(() => s.bildirimler.length > 1 && !toplu.disabled, 'toplu onay');
  assert.equal(s.pdfIstekleri.some((x) => /BILL OF MATERIALS/.test(x)), false);
  assert.ok(s.pdfIstekleri.length >= 2, 'öbürleri onaylandı');
  assert.ok(satir.cocuklar.some((c) => c.textContent === `Toplu onayda atlandı: ${NEDEN}`));
});

(async () => {
  let gecen = 0;
  for (const [ad, fn] of testler) {
    try {
      await fn();
      gecen += 1;
      console.log(`TAMAM  ${ad}`);
    } catch (e) {
      console.log(`HATA   ${ad}\n       ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e}`);
    }
  }
  console.log(`${gecen}/${testler.length} test geçti`);
  if (gecen !== testler.length) process.exit(1);
})();
