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

function sayfa({ onay = true, driveVar = true, pdfHata = null } = {}) {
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
    TextEncoder, TextDecoder, AbortController, atob, btoa, crypto: globalThis.crypto,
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
  D.baglan({
    ortakDepo: () => ({ repo: 'ornek/veri', token: 'x', klasor: '', api: 'https://api.github.com' }),
    uygulamaDeposu: () => null, // LayoutX depoya bağlı değil: toplu onayda atlanır
    gh: async () => (onayKaydi == null ? null : { sha: kayitSha, encoding: 'base64', content: Buffer.from(onayKaydi).toString('base64') }),
    depoKoku: () => 'https://api.github.com/repos/ornek/veri',
    depoBayt: async () => new Uint8Array(),
    base64: (b) => Buffer.from(b).toString('base64'),
    bildir: (m) => bildirimler.push(m),
    yerelBekliyor: () => false,
    yerelBayt: async () => null,
    klasorDosyalari: async () => null
  });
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

test('bütün belgeler sırayla Drive\'a ve onay kaydına; LayoutX (depo PDF\'i yok) atlanır; özet yazılır', async () => {
  const s = sayfa();
  const m = makine();
  const { toplu, satirlar } = ciz(s, m);
  const pdfli = m.belgeler.filter((b) => C.TUR.get(b.tur).pdf);
  toplu.tikla();
  await bekle(() => s.bildirimler.some((b) => /^Toplu onay:/.test(b)), 'özet');
  const ozet = s.bildirimler.find((b) => /^Toplu onay:/.test(b));
  const layout = pdfli.filter((b) => O.plan(m, b).depo);
  const uretilen = pdfli.filter((b) => !O.plan(m, b).depo && !O.plan(m, b).yok);
  assert.ok(uretilen.length >= 2, 'örnekte en az 2 üretilen belge (BOM, risk)');
  assert.ok(layout.length === 1, 'örnekte LayoutX belgesi var');
  assert.equal(s.kopruIstekleri.length, uretilen.length, 'her belge bir kez yüklenir');
  assert.deepEqual(s.kopruIstekleri.map((g) => g.ad), uretilen.map((b) => O.plan(m, b).dosya), 'sırayla, Toplu PDF adlarıyla');
  assert.ok(s.kopruIstekleri.every((g) => g.islem === 'belgeYukle' && g.firma === 'ORNEKF' && g.makine === '1234567-ORNEKF-MAKINE 1'));
  const k = s.kayit();
  for (const b of uretilen) assert.ok(k.belgeler[b.id] && k.belgeler[b.id].drive.url, `${b.id} onay kaydında`);
  const toplam = uretilen.length + layout.length; // PDF'i olmayan kod kaydı toplu onaya girmez
  assert.ok(ozet.startsWith(`Toplu onay: ${uretilen.length}/${toplam} belge Drive'da · atlandı: ${C.TUR.get('layout').ad}`), ozet);
  // Tek belge bildirimleri yazılmaz (yalnız özet)
  assert.equal(s.bildirimler.filter((b) => / onaylandı: /.test(b)).length, 0);
  // Bitti: düğme eski hâline döner, tek belge düğmeleri yerinde ("Yeniden onayla")
  assert.equal(toplu.textContent, 'Toplu onay → Drive');
  assert.equal(toplu.disabled, false);
  await bekle(() => satirlar.every((x) => dugmesi(x)), 'satır düğmeleri');
  const yeniden = satirlar.filter((x) => uretilen.some((b) => b.id === x.dataset.belge)).map(dugmesi);
  assert.ok(yeniden.every((d) => d.textContent === 'Yeniden onayla → Drive' && !d.disabled), yeniden.map((d) => d.textContent).join(', '));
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

test('bir belge hata verirse öbürleri devam eder; hata kartın altında, özette adı', async () => {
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
