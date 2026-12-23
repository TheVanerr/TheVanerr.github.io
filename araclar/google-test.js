/* kabuk/google.js (Google girişi: anahtarlar hesapta) ve kabuk/anahtar.js'in hesap bölümü testi. Tarayıcısız: Supabase,
   GitHub ve sayfa öğeleri sahtedir. Birkaç "cihaz" (ayrı localStorage) aynı sahte hesaba bağlanır.
   Kullanım: node araclar/google-test.js */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const KOK = path.join(__dirname, '..');
const oku = (...y) => fs.readFileSync(path.join(KOK, ...y), 'utf8');
const GOOGLE = oku('kabuk', 'google.js');
const ANAHTAR = oku('kabuk', 'anahtar.js');
const ONAY = require(path.join(KOK, 'kabuk', 'onay-cekirdek.js'));
const M = require(path.join(KOK, 'kabuk', 'masa-cekirdek.js'));

const JETON_A = 'github_pat_ornekA1234567890';
const JETON_B = 'github_pat_ornekB1234567890';
const KOPRU = 'https://script.google.com/macros/s/ORNEKKOPRUADRESI1/exec';
const SIFRE = 'ornek-docx-sifresi-0001';
const GUN = 86400000;

/* ─── Sahte Supabase: bir hesap tablosu, birkaç kullanıcı ── */

function supabase({ tablo = true, duzenleyici = true, email = 'ornek@ornek.com' } = {}) {
  const s = {
    tablo, duzenleyici, email, ag: true, satirlar: new Map(), gecerli: new Set(['JETON1']), yenileme: 'YENILE1', sayac: 1,
    istekler: [], bozuk: null, cikislar: 0, geciken: null
  };
  const yanit = (status, govde) => ({ ok: status >= 200 && status < 300, status, text: async () => (govde === undefined ? '' : JSON.stringify(govde)), json: async () => govde });
  s.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const yol = u.pathname;
    const h = init.headers || {};
    s.istekler.push({ yol, sorgu: u.search, method: init.method || 'GET', headers: h, govde: init.body ? JSON.parse(init.body) : undefined });
    if (!s.ag) throw new TypeError('Failed to fetch');
    if (s.bozuk) return yanit(s.bozuk, { message: 'gecici' });
    assert.match(h.apikey || '', /^sb_publishable_/, 'her istekte herkese açık anahtar');
    const jeton = String(h.Authorization || '').replace('Bearer ', '');
    if (yol === '/auth/v1/token') {
      if (JSON.parse(init.body).refresh_token !== s.yenileme) return yanit(400, { error_code: 'refresh_token_not_found' });
      s.sayac += 1;
      s.gecerli = new Set([`JETON${s.sayac}`]);
      s.yenileme = `YENILE${s.sayac}`;
      return yanit(200, { access_token: `JETON${s.sayac}`, refresh_token: s.yenileme, expires_in: 3600 });
    }
    if (yol === '/auth/v1/logout') { s.cikislar += 1; return yanit(204); }
    if (!s.gecerli.has(jeton)) return yanit(401, { code: 'PGRST301', message: 'JWT expired' });
    if (yol === '/auth/v1/user') return yanit(200, { email: s.email });
    if (yol === '/rest/v1/rpc/kx_is_editor') return yanit(200, s.duzenleyici);
    if (yol === '/rest/v1/docx_ayarlar') {
      if (!s.tablo) return yanit(404, { code: 'PGRST205', message: "Could not find the table 'public.docx_ayarlar' in the schema cache" });
      if ((init.method || 'GET') === 'GET') {
        const cevap = yanit(200, [...s.satirlar].map(([ad, deger]) => ({ ad, deger: JSON.parse(JSON.stringify(deger)) })));
        if (s.geciken) await s.geciken; // yanıt yolda bekletilir
        return cevap;
      }
      assert.equal(init.method, 'POST');
      assert.equal(u.search, '?on_conflict=sahip,ad');
      assert.match(h.Prefer, /resolution=merge-duplicates/);
      const g = JSON.parse(init.body);
      assert.deepEqual(Object.keys(g).sort(), ['ad', 'deger'], 'sahip ve zaman gönderilmez: sunucu yazar');
      s.satirlar.set(g.ad, g.deger);
      return yanit(201);
    }
    if (yol === '/rest/v1/kf_forms') return yanit(200, [{ id: 'form1' }]);
    return yanit(404, {});
  };
  return s;
}

/* ─── Sahte cihaz: tarayıcı deposu, adres, sayfa öğeleri ── */

function oge() {
  const siniflar = new Set();
  const dinleyici = {};
  return {
    value: '', textContent: '', hidden: false, disabled: false, open: false,
    set className(v) { siniflar.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => siniflar.add(c)); },
    get className() { return [...siniflar].join(' '); },
    classList: { add(c) { assert.ok(c && !/\s/.test(c), 'boş sınıf adı DOM hatası verir'); siniflar.add(c); }, contains: (c) => siniflar.has(c) },
    addEventListener(t, f) { dinleyici[t] = f; },
    tetikle: (t, e) => dinleyici[t](e || {})
  };
}

const KIMLIKLER = ['anDurum', 'anSil', 'anKaydet', 'anGiris', 'anNot', 'anBitis', 'anOzet', 'anElle', 'anElleAd', 'veriBaglantisi',
  'drUrl', 'drSifre', 'drKaydet', 'drTest', 'drSil', 'drDurum', 'drElle', 'drElleAd', 'gHesap', 'gDurum', 'gGiris', 'gCikis'];

/** depo: önceki açılıştan kalan localStorage (Map). panel: anahtar.js de çalışır */
function cihaz(sb, { depo = new Map(), adres = 'https://thevanerr.github.io/docx/', test = false, panel = false, onay = true, saat = null } = {}) {
  const u = new URL(adres);
  const c = { depo, gidilen: '', gecmis: [], o: Object.fromEntries(KIMLIKLER.map((k) => [k, oge()])), olaylar: {}, belgeOlaylari: {}, masa: 0, hesapCizim: 0, sorular: [], kilitler: [] };
  const konum = {
    protocol: u.protocol, origin: u.origin, pathname: u.pathname, hostname: u.hostname,
    get hash() { return u.hash; },
    get href() { return u.href; },
    set href(v) { c.gidilen = v; }
  };
  const S = saat ? class extends Date { constructor(...a) { super(...(a.length ? a : [saat.simdi])); } static now() { return saat.simdi; } } : Date;
  const pencere = {
    DocxOnayCekirdek: ONAY,
    DocxOnay: { kopru: async () => ({ docx: true, hesap: 'ornek', surum: 5 }) },
    DocxMasa: { anahtarDegisti() { c.masa += 1; }, hesapDegisti() { c.hesapCizim += 1; } },
    confirm: (m) => { c.sorular.push(m); return onay; },
    addEventListener(t, f) { (c.olaylar[t] = c.olaylar[t] || []).push(f); }
  };
  if (test) pencere.__DOCX_TEST_AYAR = {};
  const ortam = {
    window: pencere,
    document: { hidden: false, getElementById: (id) => (panel ? c.o[id] || null : null), addEventListener(t, f) { (c.belgeOlaylari[t] = c.belgeOlaylari[t] || []).push(f); } },
    location: konum,
    history: { replaceState(a, b, y) { c.gecmis.push(y); u.href = new URL(y, u).href; } },
    localStorage: { getItem: (k) => (depo.has(k) ? depo.get(k) : null), setItem: (k, v) => depo.set(k, String(v)), removeItem: (k) => depo.delete(k) },
    navigator: { locks: { request: async (ad, is) => { c.kilitler.push(ad); await null; return is(); } } },
    fetch: async (url, init) => {
      if (url.startsWith('https://api.github.com')) {
        const yol = url.replace('https://api.github.com', '');
        const govde = yol === '/user' ? { login: 'ornek' } : { private: true, permissions: { push: true } };
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => govde };
      }
      return sb.fetch(url, init);
    },
    URLSearchParams, URL, AbortController, setTimeout, clearTimeout, Promise, Date: S, JSON, Math, Error, Object, Map, Array, String, Number, encodeURIComponent, console
  };
  vm.createContext(ortam);
  vm.runInContext(GOOGLE, ortam);
  c.G = pencere.DocxGoogle;
  c.kayit = (k) => (depo.has(k) ? JSON.parse(depo.get(k)) : null);
  c.yaz = (k, v) => depo.set(k, JSON.stringify(v));
  c.inen = [];
  c.adres = () => u.href;
  if (panel) vm.runInContext(ANAHTAR, ortam);
  else c.hazir = c.G.kur({ ciz() { /* yok */ }, indi: (a) => c.inen.push(...a) });
  c.bekle = async () => { for (let i = 0; i < 40 && c.G.durum().mesgul; i += 1) await new Promise((r) => setTimeout(r, 2)); await new Promise((r) => setTimeout(r, 2)); };
  return c;
}

const DONUS = 'https://thevanerr.github.io/docx/#access_token=JETON1&expires_in=3600&refresh_token=YENILE1&token_type=bearer';
const girisBasladi = (depo = new Map(), once = 5000) => depo.set('docx_google_giris', String(Date.now() - once));
const acikOturum = (ek) => new Map([['docx_google', JSON.stringify(Object.assign({ token: 'JETON1', refresh_token: 'YENILE1', email: 'ornek@ornek.com', expires_at: Math.floor(Date.now() / 1000) + 3600 }, ek))]]);
const github = (token, kayit, bitis = null) => ({ token, kullanici: 'ornek', bitis, kayit });
const drive = (kayit, sifre = SIFRE) => ({ url: KOPRU, sifre, kayit });

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

test('adres ve herkese açık anahtar KaliteX\'tekinin aynısı; giriş düğmesi panelde, betik kabukta ilk', () => {
  const c = cihaz(supabase());
  const k = oku('kalitex', 'kalite', 'kalite.html');
  assert.equal(c.G.SB_URL, /const SB_URL\s*=\s*'([^']+)'/.exec(k)[1]);
  assert.equal(c.G.SB_KEY, /const SB_KEY\s*=\s*'([^']+)'/.exec(k)[1]);
  assert.ok(!/service_role|sb_secret_/.test(GOOGLE));
  const h = oku('index.html');
  const betikler = [...h.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(betikler[0], 'kabuk/google.js', 'jeton, başka bir betik adresi okumadan alınır');
  assert.equal(betikler[betikler.length - 1], 'kabuk/anahtar.js');
  for (const id of KIMLIKLER) assert.equal(h.split(`id="${id}"`).length, 2, id);
});

test('karar: yeni kaydedilen kazanır, aynıysa dokunulmaz, bitiş tarihini bilen kazanır', () => {
  const { karar, TURLER } = cihaz(supabase()).G;
  const t = TURLER.github;
  assert.equal(karar(t, null, null), '');
  assert.equal(karar(t, github(JETON_A, 1), null), 'gonder');
  assert.equal(karar(t, null, github(JETON_A, 1)), 'indir');
  assert.equal(karar(t, github(JETON_A, 1), github(JETON_A, 9)), '', 'aynı anahtar');
  assert.equal(karar(t, github(JETON_A, 5), github(JETON_B, 4)), 'gonder');
  assert.equal(karar(t, github(JETON_A, 4), github(JETON_B, 5)), 'indir');
  assert.equal(karar(t, github(JETON_A, 5), github(JETON_B, 5)), 'indir', 'eşitse hesaptaki');
  assert.equal(karar(t, github(JETON_A, 9), github(JETON_A, 1, 777)), 'indir', 'tarih kaybolmaz');
  assert.equal(karar(t, github(JETON_A, 1, 777), github(JETON_A, 9)), 'gonder');
  assert.equal(karar(t, github(JETON_A, 9, 888), github(JETON_A, 1, 777)), 'gonder', 'iki tarih: yenisi');
  const tarihli = (token, kayit, bitis, bitisKayit) => Object.assign(github(token, kayit, bitis), { bitisKayit });
  assert.equal(karar(t, tarihli(JETON_A, 1, 888, 20), github(JETON_A, 9, 777)), 'gonder', 'tarihi sonra yazılan');
  assert.equal(karar(t, github(JETON_A, 9, 777), tarihli(JETON_A, 1, 888, 20)), 'indir');
  assert.equal(karar(t, tarihli(JETON_A, 1, 888, 20), github(JETON_B, 9)), 'indir', 'eski anahtara yazılan tarih onu yeni yapmaz');
  assert.equal(t.coz(tarihli(JETON_A, 1, 888, 20)).bitisKayit, 20);
  assert.ok(!('bitisKayit' in t.coz(github(JETON_A, 1, 888))));
  // Bozuk değer hesaptan gelirse yok sayılır
  assert.equal(t.coz({ token: 'kısa' }), null);
  assert.equal(t.coz({ token: 'boşluklu anahtar olmaz' }), null);
  assert.equal(TURLER.drive.coz({ url: 'https://ornek.com/exec', sifre: SIFRE }), null, 'köprü adresi yalnız script.google.com');
});

test('giriş düğmesi: Google\'a gider, dönüş adresi index.html\'siz, başladığı an saklanır', () => {
  const c = cihaz(supabase(), { adres: 'https://thevanerr.github.io/docx/index.html#ana' });
  c.G.giris();
  const u = new URL(c.gidilen);
  assert.equal(u.origin + u.pathname, 'https://rhrhueocmcjtntkyyack.supabase.co/auth/v1/authorize');
  assert.equal(u.searchParams.get('provider'), 'google');
  assert.equal(u.searchParams.get('redirect_to'), 'https://thevanerr.github.io/docx/');
  assert.equal(u.searchParams.get('prompt'), null);
  assert.ok(Date.now() - c.kayit('docx_google_giris') < 1000);
});

test('ilk giriş (bu bilgisayar): jeton adresten hemen silinir, anahtarlar hesaba yazılır', async () => {
  const sb = supabase();
  const depo = girisBasladi();
  depo.set('docx_github', JSON.stringify(github(JETON_A, 100, 777)));
  depo.set('docx_drive', JSON.stringify(drive(50)));
  const c = cihaz(sb, { depo, adres: DONUS });
  assert.deepEqual(c.gecmis, ['/docx/#ana']);
  assert.ok(!c.adres().includes('JETON1'));
  await c.hazir;
  assert.equal(c.G.durum().acik, true);
  assert.equal(c.G.durum().email, 'ornek@ornek.com');
  assert.equal(c.kayit('docx_google_giris'), null, 'giriş izni tek kullanımlık');
  assert.deepEqual(sb.satirlar.get('github'), github(JETON_A, 100, 777));
  assert.deepEqual(sb.satirlar.get('drive'), drive(50));
  assert.deepEqual(c.inen, []);
  // Sonraki açılış: aynı anahtar yeniden yazılmaz
  sb.istekler.length = 0;
  const c2 = cihaz(sb, { depo });
  await c2.hazir;
  assert.deepEqual(sb.istekler.map((i) => i.method), ['GET']);
});

test('yeni bilgisayar: yalnız giriş yapılır, GitHub anahtarı ve Drive bağlantısı iner', async () => {
  const sb = supabase();
  sb.satirlar.set('github', github(JETON_A, 100, 777));
  sb.satirlar.set('drive', drive(50));
  const c = cihaz(sb, { depo: girisBasladi(), adres: DONUS });
  await c.hazir;
  assert.deepEqual(c.kayit('docx_github'), github(JETON_A, 100, 777));
  assert.deepEqual(c.kayit('docx_drive'), drive(50));
  assert.deepEqual(c.inen, ['github', 'drive']);
});

test('bir cihazda yenilenen anahtar öbürüne geçer; eski anahtar yenisini ezmez', async () => {
  const sb = supabase();
  const evDepo = acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 100)));
  const ev = cihaz(sb, { depo: evDepo });
  await ev.hazir;
  const is = cihaz(sb, { depo: acikOturum() });
  await is.hazir;
  assert.equal(is.kayit('docx_github').token, JETON_A);
  is.yaz('docx_github', github(JETON_B, 200)); // iş yerinde yeni anahtar girildi
  await is.G.degisti();
  assert.equal(sb.satirlar.get('github').token, JETON_B);
  await ev.G.esitle(true);
  assert.equal(ev.kayit('docx_github').token, JETON_B);
  assert.deepEqual(ev.inen, ['github']);
});

test('yabancı bağlantı: bu tarayıcıda başlatılmayan giriş kabul edilmez, anahtarlar gönderilmez', async () => {
  for (const depo of [new Map(), girisBasladi(new Map(), 16 * 60000)]) {
    const sb = supabase();
    depo.set('docx_github', JSON.stringify(github(JETON_A, 100)));
    const c = cihaz(sb, { depo, adres: DONUS });
    await c.hazir;
    assert.equal(c.G.durum().acik, false);
    assert.match(c.G.durum().hata, /başlatılmadı/);
    assert.equal(sb.istekler.length, 0, 'jetonla hiçbir istek atılmaz');
    assert.equal(sb.satirlar.size, 0);
  }
});

test('yetkisiz Google hesabı: oturum açılmaz, anahtar gönderilmez, sıradaki girişte hesap seçtirilir', async () => {
  const sb = supabase({ duzenleyici: false, email: 'baska@ornek.com' });
  const depo = girisBasladi();
  depo.set('docx_github', JSON.stringify(github(JETON_A, 100)));
  const c = cihaz(sb, { depo, adres: DONUS });
  await c.hazir;
  assert.equal(c.G.durum().acik, false);
  assert.match(c.G.durum().hata, /^baska@ornek\.com DOCX için yetkili değil/);
  assert.equal(sb.satirlar.size, 0);
  assert.equal(sb.cikislar, 1);
  c.G.giris();
  assert.equal(new URL(c.gidilen).searchParams.get('prompt'), 'select_account');
});

test('Google penceresinde vazgeçildi ya da ağ koptu: anlaşılır ileti, anahtarlar yerinde', async () => {
  const depo = girisBasladi().set('docx_github', JSON.stringify(github(JETON_A, 1)));
  const c = cihaz(supabase(), { depo, adres: 'https://thevanerr.github.io/docx/?error=access_denied&error_description=iptal#error=access_denied&error_description=iptal&sb=' });
  assert.deepEqual(c.gecmis, ['/docx/#ana'], 'adresteki hata da temizlenir');
  await c.hazir;
  assert.match(c.G.durum().hata, /vazgeçildi/);
  const sb = supabase();
  sb.ag = false;
  const d = cihaz(sb, { depo: girisBasladi().set('docx_github', JSON.stringify(github(JETON_A, 1))), adres: DONUS });
  await d.hazir;
  assert.match(d.G.durum().hata, /internet bağlantısını/);
  assert.equal(d.G.durum().acik, false);
  assert.equal(d.kayit('docx_github').token, JETON_A);
});

test('tablo kurulmamış (SQL çalıştırılmamış): oturum açık kalır, anahtar yerinde, sonra kendiliğinden yazılır', async () => {
  const sb = supabase({ tablo: false });
  const c = cihaz(sb, { depo: acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1))) });
  await c.hazir;
  assert.equal(c.G.durum().kurulmadi, true);
  assert.equal(c.G.durum().acik, true);
  assert.equal(c.G.durum().hata, '');
  sb.tablo = true;
  await c.G.esitle(true);
  assert.equal(c.G.durum().kurulmadi, false);
  assert.equal(sb.satirlar.get('github').token, JETON_A);
});

test('jeton: süresi dolunca kilitle bir kez yenilenir; reddedilirse yenilenip yeniden denenir', async () => {
  const sb = supabase();
  const c = cihaz(sb, { depo: acikOturum({ expires_at: Math.floor(Date.now() / 1000) - 10 }) });
  await c.hazir;
  assert.deepEqual(c.kilitler, ['docx_google_yenile']);
  assert.equal(c.kayit('docx_google').token, 'JETON2');
  assert.equal(c.kayit('docx_google').refresh_token, 'YENILE2');
  assert.equal(c.kayit('docx_google').email, 'ornek@ornek.com');
  sb.gecerli.clear(); // sunucu jetonu geçersiz saydı (saat farkı vb.)
  await c.G.esitle(true);
  assert.equal(c.kayit('docx_google').token, 'JETON3');
  assert.equal(c.G.durum().hata, '');
});

test('kilit beklenirken başka pencere yenilediyse onun jetonu kullanılır (yenileme jetonu bir kez geçerlidir)', async () => {
  const sb = supabase();
  const depo = acikOturum({ expires_at: Math.floor(Date.now() / 1000) - 10 });
  sb.gecerli = new Set(['BASKA']);
  const d = cihaz(sb, { depo });
  // kilit alınmadan hemen önce öbür pencere yazdı
  depo.set('docx_google', JSON.stringify({ token: 'BASKA', refresh_token: 'YENILE9', email: 'ornek@ornek.com', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  await d.hazir;
  assert.ok(!sb.istekler.some((i) => i.yol === '/auth/v1/token'), 'eski yenileme jetonu harcanmaz');
  assert.equal(d.kayit('docx_google').token, 'BASKA');
});

test('kalite formu aynı oturumla okunur (jeton yenilenerek); başka tablo ve yazma istenemez, oturumsuz ve test modunda kapalı', async () => {
  const sb = supabase();
  const c = cihaz(sb, { depo: acikOturum() });
  await c.hazir;
  sb.gecerli.clear();
  const r = await c.G.kaliteOku('/rest/v1/kf_forms?select=id');
  assert.deepEqual(await r.json(), [{ id: 'form1' }]);
  const son = sb.istekler[sb.istekler.length - 1];
  assert.deepEqual([son.yol, son.method, son.headers.Authorization], ['/rest/v1/kf_forms', 'GET', 'Bearer JETON2']);
  const once = sb.istekler.length;
  for (const yol of ['/rest/v1/docx_ayarlar?select=ad', '/rest/v1/kf_forms_yedek?select=id', '/storage/v1/object/kf-photos/a.jpg', '/auth/v1/user', 'https://ornek.com/rest/v1/kf_forms?']) {
    await assert.rejects(() => c.G.kaliteOku(yol), /okunamaz/, yol);
  }
  assert.equal(sb.istekler.length, once, 'istek de atılmaz');
  const oturumsuz = cihaz(supabase());
  await oturumsuz.hazir;
  await assert.rejects(() => oturumsuz.G.kaliteOku('/rest/v1/kf_forms?select=id'), /yeniden giriş yapın/);
  await assert.rejects(() => cihaz(supabase(), { test: true, depo: acikOturum() }).G.kaliteOku('/rest/v1/kf_forms?select=id'), /okunamaz/);
});

test('oturum bitti: yeniden giriş istenir, anahtarlar silinmez; sunucu hatasında ve ağ yokken oturum kalır', async () => {
  const sb = supabase();
  sb.yenileme = 'BASKASI';
  const c = cihaz(sb, { depo: acikOturum({ expires_at: 1 }).set('docx_github', JSON.stringify(github(JETON_A, 1))) });
  await c.hazir;
  assert.equal(c.G.durum().acik, false);
  assert.match(c.G.durum().hata, /süresi doldu/);
  assert.equal(c.kayit('docx_github').token, JETON_A);

  const bozuk = supabase();
  bozuk.bozuk = 503;
  const d = cihaz(bozuk, { depo: acikOturum({ expires_at: 1 }) });
  await d.hazir;
  assert.equal(d.G.durum().acik, true);
  assert.match(d.G.durum().hata, /yanıt vermiyor/);

  const agYok = supabase();
  agYok.ag = false;
  const e = cihaz(agYok, { depo: acikOturum() });
  await e.hazir;
  assert.equal(e.G.durum().acik, true);
  assert.match(e.G.durum().hata, /İnternet bağlantısı yok/);
  agYok.ag = true;
  await e.olaylar.online[0]();
  assert.equal(e.G.durum().hata, '');
});

test('pencereye dönünce 10 dakikada bir okunur; GitHub reddederse hemen, aynı anahtar için bir kez', async () => {
  const saat = { simdi: Date.now() };
  const sb = supabase();
  const c = cihaz(sb, { depo: acikOturum({ expires_at: Math.floor(Date.now() / 1000) + 90000 }).set('docx_github', JSON.stringify(github(JETON_A, 1))), saat });
  await c.hazir;
  const okuma = () => sb.istekler.filter((i) => i.method === 'GET').length;
  assert.equal(okuma(), 1);
  await c.olaylar.focus[0]();
  assert.equal(okuma(), 1, 'yeni okundu');
  saat.simdi += 11 * 60000;
  c.olaylar.focus[0]();
  await c.bekle();
  assert.equal(okuma(), 2);
  sb.satirlar.set('github', github(JETON_B, 2)); // başka cihazda yenilendi
  c.G.reddedildi(JETON_A);
  await c.bekle();
  assert.equal(c.kayit('docx_github').token, JETON_B);
  c.G.reddedildi(JETON_A);
  await c.bekle();
  assert.equal(okuma(), 3);
});

test('çıkış: oturum ve hesapta duran anahtarlar silinir; hesaba yazılamamış olan bırakılır', async () => {
  const sb = supabase();
  const c = cihaz(sb, { depo: acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1))).set('docx_drive', JSON.stringify(drive(1))) });
  await c.hazir;
  assert.deepEqual([...(await c.G.cikis())], []);
  assert.equal(c.kayit('docx_google'), null);
  assert.equal(c.kayit('docx_github'), null);
  assert.equal(c.kayit('docx_drive'), null);
  assert.equal(sb.satirlar.get('github').token, JETON_A, 'hesapta kalır');
  assert.equal(sb.cikislar, 1);

  const kapali = supabase();
  kapali.ag = false;
  const d = cihaz(kapali, { depo: acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1))) });
  await d.hazir;
  assert.deepEqual([...(await d.G.cikis())], ['github']);
  assert.equal(d.kayit('docx_google'), null);
  assert.equal(d.kayit('docx_github').token, JETON_A, 'tek kopya bu tarayıcıda: silinmez');
});

test('çıkış, süren eşitlemeyle çakışırsa: geç gelen yanıt silinen anahtarları geri getirmez', async () => {
  const sb = supabase();
  const depo = acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1))).set('docx_drive', JSON.stringify(drive(1)));
  const c = cihaz(sb, { depo });
  await c.hazir;
  let birak;
  sb.geciken = new Promise((r) => { birak = r; });
  const suren = c.G.esitle(true); // pencereye dönünce başlayan okuma, yanıtı yolda
  await new Promise((r) => setTimeout(r, 2));
  sb.geciken = null;
  assert.deepEqual([...(await c.G.cikis())], []);
  birak();
  assert.deepEqual([...(await suren)], []);
  assert.equal(c.kayit('docx_github'), null);
  assert.equal(c.kayit('docx_drive'), null);
  assert.equal(depo.has('docx_google_son'), false);
  assert.equal(c.G.durum().acik, false);
  assert.deepEqual(c.inen, []);
});

test('test modunda ve web adresi dışında kapalı: oturum da okunmaz, istek de atılmaz', async () => {
  for (const secenek of [{ test: true }, { adres: 'http://docx-test.localhost:5757/' }, { adres: 'file:///C:/ornek/index.html' }]) {
    const sb = supabase();
    sb.satirlar.set('github', github(JETON_A, 1));
    const c = cihaz(sb, Object.assign({ depo: acikOturum() }, secenek));
    await c.hazir;
    c.G.giris();
    assert.equal(c.gidilen, '');
    assert.equal(c.G.durum().kullanilabilir, false);
    assert.equal(c.G.durum().acik, false);
    assert.ok(c.G.durum().neden);
    assert.equal(sb.istekler.length, 0);
    assert.equal(c.kayit('docx_github'), null);
  }
});

/* ─── Ekran: kabuk/anahtar.js ─────────────────────────── */

test('panel, giriş yapılmamış: düğme açık, elle giriş kapalı bölümde; test modunda düğme kapalı, elle giriş açık', async () => {
  const c = cihaz(supabase(), { panel: true });
  await c.bekle();
  assert.equal(c.o.gGiris.hidden, false);
  assert.equal(c.o.gGiris.disabled, false);
  assert.equal(c.o.gCikis.hidden, true);
  assert.match(c.o.gDurum.textContent, /^Bir kez girin/);
  assert.match(c.o.anDurum.textContent, /Google ile girin ya da anahtarı elle girin/);
  assert.equal(c.o.anElle.open, false);
  assert.equal(c.o.veriBaglantisi.open, true, 'anahtar yok: bölüm açık gelir');
  c.o.gGiris.tetikle('click');
  assert.match(c.gidilen, /provider=google/);

  const t = cihaz(supabase(), { panel: true, test: true });
  await t.bekle();
  assert.equal(t.o.gGiris.disabled, true);
  assert.match(t.o.gDurum.textContent, /Test modunda/);
  assert.equal(t.o.anElle.open, true);
  assert.match(t.o.anDurum.textContent, /Anahtarı aşağıya girin/);
});

test('panel, yeni bilgisayar: anahtarlar inince ekran dolar, ana ekran yeniden okur, elle giriş kapalı kalır', async () => {
  const sb = supabase();
  sb.satirlar.set('github', github(JETON_A, 100, Date.now() + 40 * GUN));
  sb.satirlar.set('drive', drive(Date.now()));
  const c = cihaz(sb, { panel: true, depo: girisBasladi(), adres: DONUS });
  assert.equal(c.o.gGiris.disabled, true, 'giriş tamamlanırken yeniden basılmaz');
  await c.bekle();
  assert.match(c.o.gDurum.textContent, /^ornek@ornek\.com · anahtarlar hesabınızda saklı, son eşitleme \d\d:\d\d\./);
  assert.ok(c.o.gDurum.classList.contains('tamam'));
  assert.match(c.o.anDurum.textContent, /Ortak anahtar kayıtlı \(ornek\)/);
  assert.match(c.o.drDurum.textContent, /Drive bağlantısı kayıtlı/);
  assert.equal(c.o.drUrl.value, KOPRU);
  assert.match(c.o.anBitis.value, /^\d{4}-\d\d-\d\d$/);
  assert.match(c.o.anOzet.textContent, /^GitHub bağlı \(40 gün\) · Drive bağlı · Google hesabınızda saklı$/);
  assert.equal(c.o.anNot.textContent, 'GitHub anahtarı hesabınızdan alındı.');
  assert.equal(c.o.gGiris.hidden, true);
  assert.equal(c.o.gCikis.hidden, false);
  assert.equal(c.o.anSil.hidden, true, 'oturum açıkken tek yol Çıkış yap');
  assert.equal(c.o.drSil.hidden, true);
  assert.equal(c.o.anElle.open, false);
  assert.equal(c.o.anElleAd.textContent, 'Anahtarı değiştir');
  assert.equal(c.masa, 1);
});

test('panel: elle girilen anahtar ve yalnız bitiş tarihi değişikliği hesaba da yazılır', async () => {
  const sb = supabase();
  const c = cihaz(sb, { panel: true, depo: acikOturum() });
  await c.bekle();
  assert.equal(c.o.anElle.open, true, 'hesapta da anahtar yok: elle girilir');
  c.o.anGiris.value = JETON_A;
  await c.o.anKaydet.tetikle('click');
  await c.bekle();
  assert.equal(sb.satirlar.get('github').token, JETON_A);
  const once = sb.satirlar.get('github').kayit;
  await new Promise((r) => setTimeout(r, 3));
  c.o.anBitis.value = '2099-05-01';
  await c.o.anKaydet.tetikle('click');
  await c.bekle();
  assert.ok(sb.satirlar.get('github').bitis > 0);
  assert.ok(sb.satirlar.get('github').bitisKayit > once);
  assert.equal(sb.satirlar.get('github').kayit, once, 'anahtarın kendi zamanı değişmez');
  assert.match(c.o.anNot.textContent, /Bitiş tarihi kaydedildi/);
});

test('panel: eski anahtara bitiş tarihi yazmak, öbür cihazda yenilenen anahtarı ezmez', async () => {
  const sb = supabase();
  sb.satirlar.set('github', github(JETON_B, 50, 777));
  sb.ag = false; // açılışta bağlantı yok: yeni anahtar daha inmedi
  const c = cihaz(sb, { panel: true, depo: acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1))) });
  await c.bekle();
  assert.equal(c.kayit('docx_github').token, JETON_A);
  sb.ag = true;
  c.o.anBitis.value = '2099-05-01';
  await c.o.anKaydet.tetikle('click');
  await c.bekle();
  assert.deepEqual([sb.satirlar.get('github').token, sb.satirlar.get('github').bitis], [JETON_B, 777], 'hesaptaki yeni anahtar yerinde');
  assert.equal(c.kayit('docx_github').token, JETON_B, 'bu tarayıcı da yenisini aldı');
  assert.equal(c.o.anNot.textContent, 'GitHub anahtarı hesabınızdan alındı.');
});

test('panel: elle giriş açıkken pencereye dönülünce bölüm kapanmaz; kapatılan bölüm de kendiliğinden açılmaz', async () => {
  const c = cihaz(supabase(), { panel: true, depo: acikOturum() });
  await c.bekle();
  assert.equal(c.o.anElle.open, true);
  const okunuyor = c.G.esitle(true);
  assert.equal(c.G.durum().mesgul, true);
  assert.equal(c.o.anElle.open, true, 'hesap yeniden okunurken de açık: kullanıcı yazıyor olabilir');
  assert.equal(c.o.drElle.open, true);
  await okunuyor;
  c.o.anElle.open = false;
  await c.G.esitle(true);
  assert.equal(c.o.anElle.open, false);
});

test('panel: Drive kaydedilince köprünün deneme sonucu eşitlemeyle silinmez', async () => {
  const sb = supabase();
  const c = cihaz(sb, { panel: true, depo: acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1))) });
  await c.bekle();
  c.o.drUrl.value = KOPRU;
  c.o.drSifre.value = SIFRE;
  c.o.drKaydet.tetikle('click');
  await c.bekle();
  assert.match(c.o.drDurum.textContent, /^Bağlantı tamam/);
  assert.equal(sb.satirlar.get('drive').sifre, SIFRE);
  assert.equal(c.o.drElleAd.textContent, 'Bağlantıyı değiştir');
});

test('panel: çıkış sorulur; vazgeçilirse bir şey olmaz, onaylanırsa anahtar gider ve ana ekran yenilenir', async () => {
  const sb = supabase();
  const depo = acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1)));
  const v = cihaz(sb, { panel: true, depo, onay: false });
  await v.bekle();
  await v.o.gCikis.tetikle('click');
  assert.ok(v.kayit('docx_github'));
  assert.match(v.sorular[0], /hesabınızda kalır/);
  const c = cihaz(sb, { panel: true, depo });
  await c.bekle();
  const once = c.masa;
  await c.o.gCikis.tetikle('click');
  await c.bekle();
  assert.equal(c.kayit('docx_github'), null);
  assert.equal(c.o.anNot.textContent, 'Çıkış yapıldı.');
  assert.equal(c.o.gGiris.hidden, false);
  assert.equal(c.masa, once + 1);
});

test('panel: tablo yokken neden yazılır, özet "yalnız bu tarayıcıda" der; başka pencerede anahtar değişince ekran yenilenir', async () => {
  const c = cihaz(supabase({ tablo: false }), { panel: true, depo: acikOturum().set('docx_github', JSON.stringify(github(JETON_A, 1))) });
  await c.bekle();
  assert.match(c.o.gDurum.textContent, /henüz kurulmamış/);
  assert.ok(c.o.gDurum.classList.contains('uyari'));
  assert.match(c.o.anOzet.textContent, /yalnız bu tarayıcıda$/);
  c.depo.delete('docx_github');
  const once = c.masa;
  c.olaylar.storage.forEach((f) => f({ key: 'docx_github' }));
  assert.match(c.o.anDurum.textContent, /^Anahtar yok/);
  assert.equal(c.masa, once + 1);
  c.olaylar.storage.forEach((f) => f({ key: 'baska_uygulama' }));
  assert.equal(c.masa, once + 1);
});

test('ana ekran uyarısı: anahtar yokken Google\'a yönlendirir, hesap okunurken bekletir', () => {
  const u = (google, anahtar) => M.uyarilar({ anahtar: anahtar || { var: false }, kaynaklar: [], google });
  assert.deepEqual([u('giris')[0].dugme, u('giris')[0].eylem], ['Google ile giriş yap', 'google']);
  assert.deepEqual([u('')[0].dugme, u('')[0].eylem], ['Anahtarı gir', 'anahtar']);
  assert.deepEqual([u('bekle')[0].sinif, u('bekle')[0].dugme], ['bilgi', '']);
  assert.equal(u('giris', { var: true, bitis: null }).length, 0);
  assert.equal(u('bekle', { var: true, bitis: Date.now() - GUN })[0].eylem, 'anahtar', 'süresi dolan anahtar beklerken de söylenir');
});

(async () => {
  let hata = 0;
  for (const [ad, fn] of testler) {
    try { await fn(); console.log(`TAMAM  ${ad}`); } catch (e) { hata += 1; console.log(`HATA   ${ad}\n${e.stack}`); }
  }
  console.log(`${testler.length - hata}/${testler.length} test geçti`);
  process.exit(hata ? 1 : 0);
})();
