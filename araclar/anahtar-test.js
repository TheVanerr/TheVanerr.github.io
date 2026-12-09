/* kabuk/anahtar.js (ana ekran > Veri bağlantısı) testi. Tarayıcısız: sayfa öğeleri ve GitHub sahte.
   Sahte öğeler tarayıcı gibi davranır: boş sınıf adı DOMTokenList hatası verir (30.11.2026'daki hata).
   Kullanım: node araclar/anahtar-test.js */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const KOD = fs.readFileSync(path.join(__dirname, '..', 'kabuk', 'anahtar.js'), 'utf8');
const ONAY = require(path.join(__dirname, '..', 'kabuk', 'onay-cekirdek.js'));
const GUN = 86400000;

function oge() {
  const siniflar = new Set();
  const dinleyici = {};
  return {
    value: '', textContent: '', hidden: false, disabled: false,
    set className(v) { siniflar.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => siniflar.add(c)); },
    get className() { return [...siniflar].join(' '); },
    classList: {
      add(c) {
        if (c === '' || /\s/.test(c)) {
          const e = new Error("Failed to execute 'add' on 'DOMTokenList': The token provided must not be empty.");
          e.name = 'SyntaxError';
          throw e;
        }
        siniflar.add(c);
      },
      contains: (c) => siniflar.has(c)
    },
    addEventListener(t, f) { dinleyici[t] = f; },
    tetikle: (t, e) => dinleyici[t](e || {})
  };
}

/** Sayfayı kurar ve anahtar.js'i çalıştırır. github: yol → { status, body, headers } ya da 'ag' (bağlantı yok)
    drive: Drive bağlantısı bölümü de kurulur; kopru(ayar, govde) sahte köprü (kabuk/onay.js > kopru yerine) */
function sayfa({ github = {}, kayitli = null, onay = true, drive = null, driveKayitli = null } = {}) {
  const o = { anDurum: oge(), anSil: oge(), anKaydet: oge(), anGiris: oge(), anNot: oge(), anBitis: oge() };
  if (drive) Object.assign(o, { drUrl: oge(), drSifre: oge(), drKaydet: oge(), drTest: oge(), drSil: oge(), drDurum: oge() });
  const depo = new Map(kayitli ? [['docx_github', JSON.stringify(kayitli)]] : []);
  if (driveKayitli) depo.set('docx_drive', JSON.stringify(driveKayitli));
  const istekler = [];
  const hatalar = [];
  const ortam = {
    document: { getElementById: (id) => o[id] || null },
    localStorage: { getItem: (k) => (depo.has(k) ? depo.get(k) : null), setItem: (k, v) => depo.set(k, String(v)), removeItem: (k) => depo.delete(k) },
    window: drive ? { confirm: () => onay, DocxOnayCekirdek: ONAY, DocxOnay: { kopru: drive } } : { confirm: () => onay },
    AbortController, setTimeout, clearTimeout, Date, JSON, Math, Error, String, Number,
    fetch: async (url, init) => {
      istekler.push({ url, init });
      const yol = url.replace('https://api.github.com', '');
      const y = github[yol];
      if (y === 'ag') throw new TypeError('Failed to fetch');
      const v = y || { status: 404, body: { message: 'Not Found' } };
      const basliklar = Object.fromEntries(Object.entries(v.headers || {}).map(([k, d]) => [k.toLowerCase(), d]));
      return { ok: v.status >= 200 && v.status < 300, status: v.status, headers: { get: (k) => basliklar[k.toLowerCase()] ?? null }, json: async () => v.body };
    }
  };
  vm.createContext(ortam);
  vm.runInContext(KOD, ortam);
  const kaydet = async (token, bitis) => {
    o.anGiris.value = token;
    if (bitis !== undefined) o.anBitis.value = bitis;
    try { await o.anKaydet.tetikle('click'); } catch (e) { hatalar.push(e); }
    for (let i = 0; i < 20 && o.anKaydet.disabled; i += 1) await new Promise((r) => setTimeout(r, 5));
  };
  return { o, depo, istekler, hatalar, kaydet, kayit: () => (depo.has('docx_github') ? JSON.parse(depo.get('docx_github')) : null) };
}

const ben = (bitis) => ({ status: 200, body: { login: 'ornek' }, headers: bitis ? { 'github-authentication-token-expiration': bitis } : {} });
const veriDeposu = (body, status = 200) => ({ '/repos/TheVanerr/docx-veri': { status, body } });

const testler = [];
const test = (ad, fn) => testler.push([ad, fn]);

test('açılış: anahtar yoksa durum yazar, Sil gizli', async () => {
  const s = sayfa();
  assert.match(s.o.anDurum.textContent, /^Anahtar yok: uygulamalar veri deposuna bağlanamaz/);
  assert.equal(s.o.anSil.hidden, true);
});

test('geçerli anahtar: denenir, kaydedilir, düğme yeniden açılır, kullanıcı ve bitiş görünür', async () => {
  const s = sayfa({ github: { '/user': ben('2099-03-01 12:00:00 UTC'), ...veriDeposu({ private: true, permissions: { push: true } }) } });
  await s.kaydet('  github_pat_ornek  ');
  assert.deepEqual(s.hatalar, []);
  assert.equal(s.o.anKaydet.disabled, false);
  const k = s.kayit();
  assert.equal(k.token, 'github_pat_ornek', 'boşluklar atılır');
  assert.equal(k.kullanici, 'ornek');
  assert.equal(new Date(k.bitis).toISOString(), '2099-03-01T12:00:00.000Z');
  assert.match(s.o.anDurum.textContent, /Ortak anahtar kayıtlı \(ornek\)\. Bitiş: 01\.03\.2099/);
  assert.equal(s.o.anGiris.value, '', 'giriş kutusu boşaltılır');
  assert.equal(s.o.anSil.hidden, false);
  assert.match(s.o.anNot.textContent, /^Kaydedildi\./);
  assert.ok(s.istekler.every((i) => i.init.headers.Authorization === 'Bearer github_pat_ornek' && i.init.cache === 'no-store'));
});

test('"deneniyor" yazısı takılı kalmaz: deneme sırasında durum değişir, sonunda sonuç yazılır', async () => {
  const s = sayfa({ github: { '/user': ben(), ...veriDeposu({ private: true, permissions: { push: true } }) } });
  s.o.anGiris.value = 'x';
  const is = s.o.anKaydet.tetikle('click');
  assert.equal(s.o.anDurum.textContent, 'Anahtar deneniyor…');
  assert.equal(s.o.anKaydet.disabled, true);
  await is;
  assert.notEqual(s.o.anDurum.textContent, 'Anahtar deneniyor…');
  assert.equal(s.o.anKaydet.disabled, false);
});

test('geçersiz anahtar (401): kaydedilmez, hata yazılır', async () => {
  const s = sayfa({ github: { '/user': { status: 401, body: { message: 'Bad credentials' } } } });
  await s.kaydet('yanlis');
  assert.deepEqual(s.hatalar, []);
  assert.equal(s.kayit(), null);
  assert.match(s.o.anDurum.textContent, /geçersiz/);
  assert.ok(s.o.anDurum.classList.contains('hata'));
  assert.equal(s.o.anKaydet.disabled, false);
});

test('internet yok: kaydedilmez, hata yazılır, düğme açılır', async () => {
  const s = sayfa({ github: { '/user': 'ag' } });
  await s.kaydet('x');
  assert.equal(s.kayit(), null);
  assert.match(s.o.anDurum.textContent, /İnternet bağlantısı yok/);
  assert.equal(s.o.anKaydet.disabled, false);
});

test('anahtarın docx-veri erişimi yok: kaydedilir, not uyarır', async () => {
  const s = sayfa({ github: { '/user': ben() } });
  await s.kaydet('x');
  assert.ok(s.kayit());
  assert.match(s.o.anNot.textContent, /erişimi yok/);
});

test('yalnız okuma izni: kaydedilir, not yazma iznini ister', async () => {
  const s = sayfa({ github: { '/user': ben(), ...veriDeposu({ private: true, permissions: { push: false } }) } });
  await s.kaydet('x');
  assert.ok(s.kayit());
  assert.match(s.o.anNot.textContent, /Read and write/);
});

test('docx-veri herkese açıksa anahtar kaydedilmez', async () => {
  const s = sayfa({ github: { '/user': ben(), ...veriDeposu({ private: false }) } });
  await s.kaydet('x');
  assert.equal(s.kayit(), null);
  assert.match(s.o.anDurum.textContent, /herkese açık/);
  assert.ok(s.o.anDurum.classList.contains('hata'));
});

test('boş giriş: istek atılmaz', async () => {
  const s = sayfa();
  await s.kaydet('   ');
  assert.equal(s.istekler.length, 0);
});

test('GitHub bitiş başlığını tarayıcıya vermez: girilen tarih kaydedilir (günün sonu), kutu dolu kalır', async () => {
  const s = sayfa({ github: { '/user': ben(), ...veriDeposu({ private: true, permissions: { push: true } }) } });
  await s.kaydet('x', '2099-03-01');
  assert.equal(s.kayit().bitis, new Date(2099, 2, 1, 23, 59, 59).getTime());
  assert.match(s.o.anDurum.textContent, /Bitiş: 01\.03\.2099/);
  assert.equal(s.o.anBitis.value, '2099-03-01');
});

test('tarih girilmezse kaydedilir, durum tarihin girilmediğini söyler', async () => {
  const s = sayfa({ github: { '/user': ben(), ...veriDeposu({ private: true, permissions: { push: true } }) } });
  await s.kaydet('x', '');
  assert.equal(s.kayit().bitis, null);
  assert.match(s.o.anDurum.textContent, /Bitiş tarihi girilmedi/);
});

test('başlık okunabilirse (ileride) girilen tarihin önüne geçer', async () => {
  const s = sayfa({ github: { '/user': ben('2099-06-30 12:00:00 UTC'), ...veriDeposu({ private: true, permissions: { push: true } }) } });
  await s.kaydet('x', '2099-03-01');
  assert.equal(new Date(s.kayit().bitis).toISOString(), '2099-06-30T12:00:00.000Z');
});

test('yalnız bitiş tarihi güncellenir: anahtar yeniden denenmez, öbür alanlar kalır', async () => {
  const s = sayfa({ kayitli: { token: 'x', kullanici: 'ornek', bitis: null, kayit: 1 } });
  await s.kaydet('', '2099-12-31');
  assert.equal(s.istekler.length, 0);
  const k = s.kayit();
  assert.equal(k.token, 'x');
  assert.equal(k.kullanici, 'ornek');
  assert.equal(k.bitis, new Date(2099, 11, 31, 23, 59, 59).getTime());
  assert.match(s.o.anNot.textContent, /Bitiş tarihi kaydedildi/);
});

test('açılışta tarih kutusu kayıtlı tarihle dolar; geçersiz tarih yok sayılır', async () => {
  const s = sayfa({ kayitli: { token: 'x', bitis: new Date(2099, 2, 1, 23, 59, 59).getTime() } });
  assert.equal(s.o.anBitis.value, '2099-03-01');
  const y = sayfa({ kayitli: { token: 'x', kullanici: 'ornek' } });
  await y.kaydet('', '01.03.2099');
  assert.equal(y.kayit().bitis, undefined, 'biçimi yanlış tarih yazılmaz');
});

test('bitişe 14 gün kala uyarı, süresi dolunca hata', async () => {
  const yakin = sayfa({ kayitli: { token: 'x', kullanici: 'ornek', bitis: Date.now() + 5 * GUN } });
  assert.ok(yakin.o.anDurum.classList.contains('uyari'));
  assert.match(yakin.o.anDurum.textContent, /\(5 gün\)/);
  const dolmus = sayfa({ kayitli: { token: 'x', bitis: Date.now() - GUN } });
  assert.ok(dolmus.o.anDurum.classList.contains('hata'));
  assert.match(dolmus.o.anDurum.textContent, /doldu/);
  const uzak = sayfa({ kayitli: { token: 'x', bitis: Date.now() + 100 * GUN } });
  assert.ok(!uzak.o.anDurum.classList.contains('uyari') && !uzak.o.anDurum.classList.contains('hata'));
});

test('Sil: onaylanınca anahtar silinir, vazgeçilirse kalır', async () => {
  const vazgec = sayfa({ kayitli: { token: 'x' }, onay: false });
  vazgec.o.anSil.tetikle('click');
  assert.ok(vazgec.kayit());
  const sil = sayfa({ kayitli: { token: 'x' } });
  sil.o.anSil.tetikle('click');
  assert.equal(sil.kayit(), null);
  assert.match(sil.o.anDurum.textContent, /^Anahtar yok: uygulamalar veri deposuna bağlanamaz/);
  assert.equal(sil.o.anSil.hidden, true);
  assert.equal(sil.o.anBitis.value, '');
});

const DRIVE_URL = 'https://script.google.com/macros/s/AKfycbx_ornek0123456789/exec';
const DRIVE_SIFRE = '0123456789abcdef'.repeat(4);
const bekleBos = async (k) => { for (let i = 0; i < 20 && k.disabled; i += 1) await new Promise((r) => setTimeout(r, 5)); };

test('Drive bağlantısı: yoksa söyler, Test kapalı; GitHub bölümü olmadan da çalışır', async () => {
  const s = sayfa({ drive: async () => { throw new Error('çağrılmamalı'); } });
  assert.match(s.o.drDurum.textContent, /^Drive bağlantısı yok/);
  assert.equal(s.o.drTest.disabled, true);
  assert.equal(s.o.drSil.hidden, true);
  const yalniz = sayfa(); // Drive öğeleri yokken (eski sayfa) hata vermez
  assert.match(yalniz.o.anDurum.textContent, /^Anahtar yok/);
});

test('Drive bağlantısı: geçersiz adres / şifre kaydedilmez; geçerliyse kaydedilir ve köprü denenir', async () => {
  const cagri = [];
  const s = sayfa({ drive: async (a, govde) => { cagri.push([a, govde]); return { ok: true, docx: true, hesap: 'ornek', klasor: 'Machine Documents', surum: 2 }; } });
  s.o.drUrl.value = 'https://ornek.com/x';
  s.o.drSifre.value = DRIVE_SIFRE;
  s.o.drKaydet.tetikle('click');
  assert.equal(s.depo.has('docx_drive'), false);
  assert.match(s.o.drDurum.textContent, /script\.google\.com/);
  assert.ok(s.o.drDurum.classList.contains('hata'));
  s.o.drUrl.value = `${DRIVE_URL.replace('/exec', '/dev')}?x=1`;
  s.o.drSifre.value = 'kisa';
  s.o.drKaydet.tetikle('click');
  assert.equal(s.depo.has('docx_drive'), false);
  s.o.drSifre.value = ` ${DRIVE_SIFRE} `;
  s.o.drKaydet.tetikle('click');
  await bekleBos(s.o.drTest);
  const k = JSON.parse(s.depo.get('docx_drive'));
  assert.deepEqual([k.url, k.sifre], [DRIVE_URL, DRIVE_SIFRE], 'adres /exec\'e döner, şifre kırpılır');
  assert.equal(s.o.drSifre.value, '', 'şifre kutusu boşalır');
  assert.equal(JSON.stringify(cagri.map((c) => c[1])), '[{"islem":"test"}]');
  assert.match(s.o.drDurum.textContent, /^Bağlantı tamam: ornek · klasör "Machine Documents" · köprü sürümü 2/);
  assert.equal(s.depo.has('docx_github'), false, 'GitHub anahtarına dokunulmaz');
});

test('Drive bağlantısı: KaliteX şifresi (docx yok) ve köprü hatası anlaşılır yazılır; boş şifre kayıtlıyı korur', async () => {
  const s = sayfa({ driveKayitli: { url: DRIVE_URL, sifre: DRIVE_SIFRE, kayit: 1 }, drive: async () => ({ ok: true, hesap: 'ornek', surum: 1 }) });
  assert.match(s.o.drDurum.textContent, /^Drive bağlantısı kayıtlı/);
  assert.equal(s.o.drUrl.value, DRIVE_URL);
  s.o.drTest.tetikle('click');
  await bekleBos(s.o.drTest);
  assert.match(s.o.drDurum.textContent, /KaliteX şifresi mi/);
  const h = sayfa({ driveKayitli: { url: DRIVE_URL, sifre: DRIVE_SIFRE }, drive: async () => { throw new Error('Köprü şifreyi kabul etmedi'); } });
  h.o.drUrl.value = DRIVE_URL.replace('ornek', 'yeni_');
  h.o.drKaydet.tetikle('click');
  await bekleBos(h.o.drTest);
  assert.equal(JSON.parse(h.depo.get('docx_drive')).sifre, DRIVE_SIFRE, 'boş şifre kutusu kayıtlı şifreyi korur');
  assert.match(h.o.drDurum.textContent, /^Köprü denenemedi: Köprü şifreyi kabul etmedi/);
  assert.ok(h.o.drDurum.classList.contains('hata'));
  h.o.drSil.tetikle('click');
  assert.equal(h.depo.has('docx_drive'), false);
});

(async () => {
  let gecen = 0;
  for (const [ad, fn] of testler) {
    try {
      await fn();
      gecen += 1;
      console.log('TAMAM ', ad);
    } catch (e) {
      console.log('HATA  ', ad, '\n       ', e.message);
    }
  }
  console.log(`${gecen}/${testler.length} test geçti`);
  if (gecen !== testler.length) process.exit(1);
})();
