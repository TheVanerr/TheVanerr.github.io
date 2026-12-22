/*
 * KaliteX Görev — TEST MODU
 * Bu dosyayı yalnızca yerel test sunucusu (_test/sunucu.mjs) sayfaya ekler. Yayındaki uygulamada yoktur.
 *
 * Ne yapar:
 * - KaliteX'in gerçek formları Supabase'den yalnızca OKUNUR (yöneticinin makine önerileri ve "sık çıkan
 *   hatalar" için). Sahte giriş jetonu dışarı gönderilmez. Girişsiz okuma kapalıysa (supabase-okuma-kapat.sql) formlar
 *   bilgisayardaki arşiv kopyasından gelir (_test-ortak/arsiv.mjs).
 * - Görev tabloları ve işlevleri (supabase-gorev.sql) ile KaliteX Ekip'in PIN işlevleri (ekip_liste, ekip_giris,
 *   ekip_ben, ekip_cikis) bu tarayıcıda TAKLİT edilir: görevler, şablonlar ve PIN oturumları yalnızca bu
 *   tarayıcıda (IndexedDB) tutulur. Böylece SQL çalıştırılmadan uygulama baştan sona denenebilir.
 *   Kurallar SQL ile aynıdır: alan kısıtları, sunucu zamanları, satır güvenliği (anonim hiç erişemez,
 *   düzenleyici olmayan hesap hiçbir satırı göremez / değiştiremez), ekip işlevlerinin görünürlük ve durum
 *   kuralları, onaydan 30 gün sonra fotoğrafın silinmesi.
 * - Ekip üyeleri ilk açılışta KaliteX'teki personel listesinden oluşturulur; hepsinin test PIN'i 1234.
 * - Google girişi taklit edilir ("Yönetici girişi" Google'a gitmez; varsayılan: giriş yok). Paneldeki
 *   düğmelerle çıkış yapılabilir, düzenleyici yetkisi kaldırılabilir ya da yetkisiz hesapla giriş denenebilir.
 * - Supabase'e ya da başka bir adrese hiçbir yazma isteği gitmez; giden olursa durdurulur ve sayılır.
 * - Service Worker kaydedilmez. localhost ayrı bir site sayılır: yayındaki uygulamaların verisine dokunulmaz.
 */
(function () {
  'use strict';
  if (window.__KXG_TEST) return;
  const T = window.__KXG_TEST = { tutulan: [], engellenen: [], jetonsuz: [], okuma: 0, sayac: {}, surum: window.__KXG_TEST_SURUM ?? null, jetonEskit: 0 };
  const LS_YON = 'kxgtest_yonetici';          // '1' → yönetici (Google) girişi yapılmış gibi; varsayılan kapalı
  const LS_YETKI = 'kxgtest_yetki';           // '0' → hesabın düzenleyici yetkisi kaldırılmış gibi
  const LS_KURULUMSUZ = 'kxgtest_kurulumsuz'; // '1' → supabase-gorev.sql çalıştırılmamış gibi
  const JETON = 'kxg-test-jeton', YETKISIZ = 'kxg-test-yetkisiz', YENILEME = 'kxg-test-yenileme';
  const TEST_PIN = '1234';
  const gercekFetch = window.fetch.bind(window);

  // ── Yönetici (Google) girişi benzetimi ──
  let yonetici = localStorage.getItem(LS_YON) === '1';
  const yetki = () => localStorage.getItem(LS_YETKI) !== '0';
  const kurulumsuz = localStorage.getItem(LS_KURULUMSUZ) === '1';
  try {
    const h0 = location.hash || '';
    if (/access_token=/.test(h0)) {
      // Google dönüşü taklidi: oturumu uygulamanın kendisi kurar (girisDonusu)
      localStorage.removeItem('kxg_yonetici');
      yonetici = h0.indexOf('access_token=' + JETON + '&') >= 0;
      localStorage.setItem(LS_YON, yonetici ? '1' : '0');
    } else if (yonetici) {
      const o = JSON.parse(localStorage.getItem('kxg_yonetici') || 'null');
      if (!o || o.token !== JETON) {
        localStorage.setItem('kxg_yonetici', JSON.stringify({
          token: JETON, refresh_token: YENILEME, email: 'test@localhost',
          expires_at: Math.floor(Date.now() / 1000) + 7 * 86400, yetki: Date.now()
        }));
      }
    } else localStorage.removeItem('kxg_yonetici');
  } catch (e) { /* yoksay */ }

  // ── Service Worker kapalı ──
  if ('serviceWorker' in navigator) {
    try { navigator.serviceWorker.register = () => new Promise(() => {}); } catch (e) { /* yoksay */ }
    navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  }

  // ── Taklit sunucu verisi (IndexedDB 'kxg_test_sunucu') ──
  let DB = { uyeler: {}, oturumlar: {}, gorevler: [], sablonlar: [], sira: { gorev: 0, sablon: 0 }, tohum: false };
  let _idb = null;
  function idb() {
    return _idb || (_idb = new Promise((res, rej) => {
      const q = indexedDB.open('kxg_test_sunucu', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('durum');
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    }));
  }
  const yuklendi = idb().then(d => new Promise(res => {
    const q = d.transaction('durum').objectStore('durum').get('db');
    q.onsuccess = () => { if (q.result) DB = Object.assign(DB, q.result); res(); };
    q.onerror = () => res();
  })).catch(() => {});
  let _yazma = Promise.resolve();
  function kaydet() {
    const kopya = JSON.parse(JSON.stringify(DB));
    _yazma = _yazma.then(() => idb()).then(d => new Promise(res => {
      const tx = d.transaction('durum', 'readwrite');
      tx.objectStore('durum').put(kopya, 'db');
      tx.oncomplete = tx.onerror = tx.onabort = () => res();
    })).catch(() => {});
    return _yazma;
  }
  function tut(ne) {
    T.tutulan.push({ an: new Date(), ne });
    if (T.tutulan.length > 300) T.tutulan.shift();
    arayuzGuncelle();
  }

  // ── Yardımcılar ──
  const simdi = () => new Date().toISOString().replace('Z', '+00:00');   // PostgREST biçimi
  const zamanYaz = n => new Date(n).toISOString().replace('Z', '+00:00');
  const ms = t => { const n = Date.parse(t); return isNaN(n) ? NaN : n; };
  const UST = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLocaleUpperCase('tr-TR');
  const uzunluk = s => [...String(s)].length;                                   // PostgreSQL length(): karakter sayısı
  const btrim = s => String(s).replace(/^ +| +$/g, '');                          // PostgreSQL btrim(): yalnızca boşluk
  const kopya = x => JSON.parse(JSON.stringify(x));
  const FOTO_KALIP = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
  function ozet(pin) { // test verisi: PIN açık yazılmasın (gerçekte bcrypt)
    let h = 2166136261;
    for (const c of 'kxg-test:' + pin) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16);
  }
  function rastgele() { const b = new Uint8Array(24); crypto.getRandomValues(b); return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); }
  function json(status, veri, bas) {
    return new Response(veri === undefined ? null : JSON.stringify(veri), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, bas || {}) });
  }
  const pgHata = (status, code, message) => json(status, { code, message, details: null, hint: null });
  function basliklar(input, init) {
    const h = new Headers(input instanceof Request ? input.headers : undefined);
    if (init && init.headers) new Headers(init.headers).forEach((v, k) => h.set(k, v));
    return h;
  }
  function engelle(method, ne, status) {
    T.engellenen.push({ an: new Date(), method, ne });
    console.warn('[TEST MODU] durduruldu:', method, ne);
    arayuzGuncelle();
    return json(status || 400, { code: 'TEST', message: 'test modu: bu istek durduruldu' });
  }
  function jetonsuz(ne) {
    T.jetonsuz.push({ an: new Date(), ne });
    console.warn('[TEST MODU] düzenleyici jetonu olmadan KaliteX okuması:', ne);
    arayuzGuncelle();
  }
  const say = k => { T.sayac[k] = (T.sayac[k] || 0) + 1; };

  // ── Ekip üyeleri: ilk açılışta KaliteX'teki personel listesinden (KX_AYAR_DEF), hepsine test PIN'i ──
  async function uyeleriKur() {
    if (DB.tohum) return;
    let adlar = [];
    try {
      const html = await (await gercekFetch('/KaliteX/kalite.html', { cache: 'no-cache' })).text();
      const blok = (/const KX_AYAR_DEF\s*=\s*\{\s*personel:\s*\{([\s\S]*?)\}/.exec(html) || [])[1] || '';
      for (const k of ['montajcilar', 'kaynakcilar']) {
        const m = new RegExp(k + ':\\s*\\[([^\\]]*)\\]').exec(blok);
        if (m) for (const x of m[1].matchAll(/'([^']+)'/g)) adlar.push(x[1]);
      }
    } catch (e) { return; } // KaliteX okunamadı: sonraki açılışta yeniden denenir
    if (!adlar.length) adlar = ['Test Usta Bir', 'Test Usta İki', 'Test Usta Üç'];
    adlar.forEach(ad => {
      const a = UST(ad);
      if (a && a !== 'BİLİNMİYOR' && !DB.uyeler[a]) DB.uyeler[a] = { anahtar: a, ad: ad.replace(/\s+/g, ' ').trim(), pin: ozet(TEST_PIN), aktif: true, hatali: 0, kilit_bitis: null };
    });
    DB.tohum = true;
    await kaydet();
    tut('Ekip üyeleri oluşturuldu (' + Object.keys(DB.uyeler).length + ' kişi, PIN ' + TEST_PIN + ')');
  }
  const hazir = yuklendi.then(uyeleriKur).catch(() => {});

  function oturumKisi(jeton) { // supabase-ekip.sql ekip_oturum_kisi ile aynı
    if (typeof jeton !== 'string' || jeton.length < 20 || jeton.length > 200) return null;
    const o = DB.oturumlar[jeton]; if (!o) return null;
    const u = DB.uyeler[o.anahtar];
    if (!u || !u.aktif || Date.now() - ms(o.son) > 180 * 86400000) return null;
    return u;
  }

  // ── Tablolar: supabase-gorev.sql ile aynı sütunlar, kısıtlar, tetikleyiciler ve satır güvenliği ──
  const SEMA = {
    gorevler: {
      sutunlar: ['id', 'tur', 'makine', 'model_id', 'model_ad', 'metin', 'kod', 'kisiler', 'durum', 'acil', 'son_tarih', 'olusturan', 'olusturma',
        'guncelleme', 'yapan', 'yapan_ad', 'yapildi', 'yapan_not', 'foto', 'foto_var', 'onaylandi', 'geri_not', 'geri_tarih', 'sira'],
      uretilen: ['foto_var'],
      sayi: ['id', 'sira'], zaman: ['olusturma', 'guncelleme', 'yapildi', 'onaylandi', 'geri_tarih'], tarih: ['son_tarih'], mantik: ['acil', 'foto_var'], dizi: ['kisiler'],
      bosOlmaz: ['id', 'tur', 'metin', 'kisiler', 'durum', 'acil', 'olusturma', 'guncelleme', 'sira'],
      varsayilan: () => ({ tur: 'makine', kisiler: [], durum: 'acik', acil: false, sira: 0 }),
      sayac: 'gorev', liste: () => DB.gorevler
    },
    gorev_sablonlar: {
      sutunlar: ['id', 'ad', 'model_id', 'maddeler', 'sira', 'guncelleme'],
      uretilen: [], sayi: ['id', 'sira'], zaman: ['guncelleme'], tarih: [], mantik: [], dizi: ['maddeler'],
      bosOlmaz: ['id', 'ad', 'maddeler', 'sira', 'guncelleme'],
      varsayilan: () => ({ maddeler: [], sira: 0 }),
      sayac: 'sablon', liste: () => DB.sablonlar
    }
  };
  const disa = (tablo, r) => tablo === 'gorevler' ? Object.assign({}, r, { foto_var: r.foto != null }) : Object.assign({}, r);

  // Alan türleri (PostgreSQL'in kabul etmeyeceği değer → aynı hata kodu)
  function turDenetle(tablo, r) {
    const s = SEMA[tablo];
    for (const c of s.sutunlar) {
      const v = r[c];
      if (v == null) continue;
      if (s.sayi.includes(c)) { if (!Number.isInteger(typeof v === 'string' && /^-?\d+$/.test(v) ? +v : v)) return ['22P02', 'invalid input syntax for type integer: "' + v + '"']; r[c] = +v; }
      else if (s.zaman.includes(c)) { if (typeof v !== 'string' || isNaN(ms(v))) return ['22007', 'invalid input syntax for type timestamp with time zone']; r[c] = zamanYaz(ms(v)); }
      else if (s.tarih.includes(c)) {
        if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v) return ['22008', 'date/time field value out of range: "' + v + '"'];
      } else if (s.mantik.includes(c)) { if (typeof v !== 'boolean') return ['22P02', 'invalid input syntax for type boolean']; }
      else if (s.dizi.includes(c)) { if (!Array.isArray(v) || v.some(x => x !== null && typeof x !== 'string')) return ['22P02', 'malformed array literal']; }
      else if (typeof v !== 'string') r[c] = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
    return null;
  }
  // CHECK kısıtları ve NOT NULL — supabase-gorev.sql ile birebir
  function kisitDenetle(tablo, r) {
    const s = SEMA[tablo];
    for (const c of s.bosOlmaz) if (r[c] == null) return ['23502', `null value in column "${c}" of relation "${tablo}" violates not-null constraint`];
    const en = (v, n) => v == null || uzunluk(v) <= n;
    const kurallar = tablo === 'gorevler' ? [
      ['gorevler_tur_k', ['makine', 'genel'].includes(r.tur)],
      ['gorevler_durum_k', ['acik', 'yapildi', 'onaylandi'].includes(r.durum)],
      ['gorevler_metin_k', uzunluk(btrim(r.metin)) >= 1 && uzunluk(btrim(r.metin)) <= 300],
      ['gorevler_alan_k', en(r.makine, 120) && en(r.model_id, 80) && en(r.model_ad, 80) && en(r.olusturan, 200) && en(r.yapan, 80) && en(r.yapan_ad, 80)],
      ['gorevler_kod_k', r.kod == null || /^K[0-9]{4}$/.test(r.kod)],
      ['gorevler_kisiler_k', r.kisiler.length <= 100 && !r.kisiler.includes(null)],
      ['gorevler_not_k', en(r.yapan_not, 500) && en(r.geri_not, 500)],
      ['gorevler_foto_k', r.foto == null || (uzunluk(r.foto) <= 500000 && FOTO_KALIP.test(r.foto))]
    ] : [
      ['gorev_sablonlar_k', uzunluk(btrim(r.ad)) >= 1 && uzunluk(btrim(r.ad)) <= 80 && en(r.model_id, 80) && r.maddeler.length <= 100 && !r.maddeler.includes(null)]
    ];
    const k = kurallar.find(x => !x[1]);
    return k ? ['23514', `new row for relation "${tablo}" violates check constraint "${k[0]}"`] : null;
  }
  // Tetikleyiciler: gorev_zaman / gorev_sablon_zaman
  function tetikle(tablo, yeni, eski) {
    const t = simdi();
    yeni.guncelleme = t;
    if (tablo !== 'gorevler') return;
    if (!eski) {
      yeni.olusturma = t;
      yeni.onaylandi = yeni.durum === 'onaylandi' ? t : null;
      yeni.geri_tarih = yeni.geri_tarih != null ? t : null;
      return;
    }
    yeni.olusturma = eski.olusturma;
    if (yeni.durum === 'onaylandi') yeni.onaylandi = eski.durum === 'onaylandi' ? eski.onaylandi : t;
    else yeni.onaylandi = null;
    if (yeni.geri_tarih != null && ms(yeni.geri_tarih) !== ms(eski.geri_tarih)) yeni.geri_tarih = t;
  }
  function fotoTemizle() { // gorev_foto_temizle(): onaydan 30 gün sonra fotoğraf silinir
    const sinir = Date.now() - 30 * 86400000;
    let n = 0;
    DB.gorevler.forEach(g => { if (g.foto != null && g.durum === 'onaylandi' && ms(g.onaylandi) < sinir) { g.foto = null; n++; } });
    if (n) tut(n + ' eski fotoğraf silindi (30 gün)');
    return n;
  }

  // ── PostgREST benzeri okuma / süzme ──
  function degerKarsi(tablo, c, a, b) { // a: satır değeri, b: süzgeç değeri (metin)
    const s = SEMA[tablo];
    if (s.sayi.includes(c)) return Number(a) - Number(b);
    if (s.zaman.includes(c)) return ms(a) - ms(b);
    const x = String(a), y = String(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  function listeAyikla(v) { // "(a,b,\"c d\")" → ['a','b','c d']
    const ic = v.replace(/^\(/, '').replace(/\)$/, '');
    const out = []; let cur = '', tirnak = false;
    for (const ch of ic) {
      if (ch === '"') { tirnak = !tirnak; continue; }
      if (ch === ',' && !tirnak) { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    if (cur !== '' || ic !== '') out.push(cur);
    return out;
  }
  function kosul(tablo, c, ifade) { // "eq.5", "in.(1,2)", "is.null", "not.is.null", "gte.2026-…"
    const s = SEMA[tablo];
    if (!s.sutunlar.includes(c)) throw { kod: 400, code: '42703', message: `column ${tablo}.${c} does not exist` };
    let degil = false;
    if (ifade.startsWith('not.')) { degil = true; ifade = ifade.slice(4); }
    const i = ifade.indexOf('.');
    if (i < 0) throw { kod: 400, code: 'PGRST100', message: 'failed to parse filter (' + ifade + ')' };
    const op = ifade.slice(0, i), v = ifade.slice(i + 1);
    let f;
    switch (op) {
      case 'eq': f = r => r[c] != null && degerKarsi(tablo, c, r[c], v) === 0; break;
      case 'neq': f = r => r[c] != null && degerKarsi(tablo, c, r[c], v) !== 0; break;
      case 'gt': f = r => r[c] != null && degerKarsi(tablo, c, r[c], v) > 0; break;
      case 'gte': f = r => r[c] != null && degerKarsi(tablo, c, r[c], v) >= 0; break;
      case 'lt': f = r => r[c] != null && degerKarsi(tablo, c, r[c], v) < 0; break;
      case 'lte': f = r => r[c] != null && degerKarsi(tablo, c, r[c], v) <= 0; break;
      case 'in': { const l = listeAyikla(v); f = r => r[c] != null && l.some(x => degerKarsi(tablo, c, r[c], x) === 0); break; }
      case 'is': f = v === 'null' ? (r => r[c] == null) : v === 'true' ? (r => r[c] === true) : v === 'false' ? (r => r[c] === false) : null; break;
      default: f = null;
    }
    if (!f) throw { kod: 400, code: 'PGRST100', message: 'failed to parse filter (' + op + ')' };
    return degil ? (r => !f(r)) : f;
  }
  function veyaAyikla(tablo, v) { // "(durum.in.(acik,yapildi),onaylandi.gte.…)"
    const ic = v.replace(/^\(/, '').replace(/\)$/, '');
    const parcalar = []; let cur = '', d = 0;
    for (const ch of ic) {
      if (ch === '(') d++;
      if (ch === ')') d--;
      if (ch === ',' && d === 0) { parcalar.push(cur); cur = ''; continue; }
      cur += ch;
    }
    if (cur) parcalar.push(cur);
    const fs = parcalar.map(p => { const i = p.indexOf('.'); return kosul(tablo, p.slice(0, i), p.slice(i + 1)); });
    return r => fs.some(f => f(r));
  }
  function suzgecler(tablo, sp) {
    const fs = [];
    sp.forEach((v, k) => {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) return;
      fs.push(k === 'or' ? veyaAyikla(tablo, v) : kosul(tablo, k, v));
    });
    return r => fs.every(f => f(disa(tablo, r)));
  }
  function secimAyikla(tablo, sp) {
    const sec = (sp.get('select') || '*').split(',').map(x => x.trim()).filter(Boolean);
    for (const c of sec) if (c !== '*' && !SEMA[tablo].sutunlar.includes(c)) throw { kod: 400, code: '42703', message: `column ${tablo}.${c} does not exist` };
    return rows => sec.includes('*') ? rows.map(r => disa(tablo, r)) : rows.map(r => { const d = disa(tablo, r); return Object.fromEntries(sec.map(c => [c, d[c] === undefined ? null : d[c]])); });
  }
  function sirala(tablo, rows, order) {
    const sira = String(order || '').split(',').map(p => p.trim().split('.')).filter(p => p[0]);
    for (const [c] of sira) if (!SEMA[tablo].sutunlar.includes(c)) throw { kod: 400, code: '42703', message: `column ${tablo}.${c} does not exist` };
    if (!sira.length) return rows;
    return rows.slice().sort((a, b) => {
      for (const [c, yon] of sira) {
        const x = a[c], y = b[c], azalan = yon === 'desc';
        if (x == null && y == null) continue;
        if (x == null) return azalan ? -1 : 1; // PostgreSQL: artan sırada boşlar sonda, azalanda başta
        if (y == null) return azalan ? 1 : -1;
        const k = degerKarsi(tablo, c, x, y);
        if (k) return azalan ? -k : k;
      }
      return 0;
    });
  }

  // Kim? Düzenleyici (yetkili test jetonu) · girişli ama düzenleyici değil · anonim
  function rol(jeton) {
    if (jeton === JETON && yonetici) return yetki() ? 'duzenleyici' : 'girisli';
    if (jeton === YETKISIZ) return 'girisli';
    return 'anon';
  }
  function tabloIstegi(tablo, method, url, h, govdeMetni) {
    const auth = h.get('Authorization') || '';
    const jeton = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const r = rol(jeton);
    say(method + ' ' + tablo);
    if (jeton === JETON && T.jetonEskit > 0) { T.jetonEskit--; tut('Jeton süresi doldu (test)'); return pgHata(401, 'PGRST301', 'JWT expired'); }
    if (r === 'anon') return pgHata(401, '42501', 'permission denied for table ' + tablo);
    const s = SEMA[tablo], sp = url.searchParams;
    const temsil = /return=representation/.test(h.get('Prefer') || '');
    const duzenleyici = r === 'duzenleyici';
    try {
      const secim = secimAyikla(tablo, sp);
      if (method === 'GET' || method === 'HEAD') {
        const uy = suzgecler(tablo, sp);
        let rows = duzenleyici ? s.liste().filter(uy) : []; // satır güvenliği: düzenleyici değilse hiçbir satır görünmez
        rows = sirala(tablo, rows, sp.get('order'));
        const bas = +sp.get('offset') || 0, adet = sp.get('limit') != null ? +sp.get('limit') : Infinity;
        return json(200, secim(rows.slice(bas, bas + adet)));
      }
      let govde;
      try { govde = govdeMetni ? JSON.parse(govdeMetni) : undefined; } catch (e) { return pgHata(400, 'PGRST102', 'Empty or invalid json'); }
      if (method === 'POST') {
        const liste = Array.isArray(govde) ? govde : [govde];
        if (!liste.length || liste.some(x => !x || typeof x !== 'object' || Array.isArray(x))) return pgHata(400, 'PGRST102', 'Empty or invalid json');
        const anahtarlar = Object.keys(liste[0]).sort().join();
        if (liste.some(x => Object.keys(x).sort().join() !== anahtarlar)) return pgHata(400, 'PGRST102', 'All object keys must match');
        for (const k of Object.keys(liste[0])) {
          if (!s.sutunlar.includes(k)) return pgHata(400, 'PGRST204', `Could not find the '${k}' column of '${tablo}' in the schema cache`);
          if (s.uretilen.includes(k)) return pgHata(400, '428C9', `cannot insert a non-DEFAULT value into column "${k}"`);
        }
        if (!duzenleyici) return pgHata(403, '42501', `new row violates row-level security policy for table "${tablo}"`);
        const yeni = [];
        let sayacYedek = DB.sira[s.sayac];
        for (const x of liste) {
          const satir = Object.assign(s.varsayilan(), kopya(x));
          for (const c of s.sutunlar) if (satir[c] === undefined && !s.uretilen.includes(c)) satir[c] = null;
          delete satir.foto_var;
          if (!('id' in x)) satir.id = ++sayacYedek;
          const th = turDenetle(tablo, satir); if (th) return pgHata(400, th[0], th[1]);
          if (s.liste().some(y => y.id === satir.id) || yeni.some(y => y.id === satir.id)) return pgHata(409, '23505', `duplicate key value violates unique constraint "${tablo}_pkey"`);
          tetikle(tablo, satir, null);
          const kh = kisitDenetle(tablo, satir); if (kh) return pgHata(400, kh[0], kh[1]);
          yeni.push(satir);
        }
        // Hepsi geçerliyse birlikte eklenir (tek işlem)
        DB.sira[s.sayac] = Math.max(sayacYedek, ...yeni.map(y => y.id));
        s.liste().push(...yeni);
        kaydet();
        tut(tablo === 'gorevler' ? yeni.length + ' görev eklendi' : 'Şablon eklendi');
        return temsil ? json(201, secim(yeni)) : json(201, undefined);
      }
      if (method === 'PATCH' || method === 'DELETE') {
        const uy = suzgecler(tablo, sp);
        const hedef = duzenleyici ? s.liste().filter(uy) : []; // düzenleyici değilse hiçbir satır etkilenmez
        if (method === 'DELETE') {
          const ids = new Set(hedef.map(x => x.id));
          if (tablo === 'gorevler') DB.gorevler = DB.gorevler.filter(x => !ids.has(x.id)); else DB.sablonlar = DB.sablonlar.filter(x => !ids.has(x.id));
          if (ids.size) { kaydet(); tut(tablo === 'gorevler' ? ids.size + ' görev silindi' : 'Şablon silindi'); }
          return temsil ? json(200, secim(hedef)) : json(204, undefined);
        }
        if (!govde || typeof govde !== 'object' || Array.isArray(govde)) return pgHata(400, 'PGRST102', 'Empty or invalid json');
        for (const k of Object.keys(govde)) {
          if (!s.sutunlar.includes(k)) return pgHata(400, 'PGRST204', `Could not find the '${k}' column of '${tablo}' in the schema cache`);
          if (s.uretilen.includes(k)) return pgHata(400, '428C9', `column "${k}" can only be updated to DEFAULT`);
        }
        const sonuc = [];
        for (const eski of hedef) {
          const satir = Object.assign(kopya(eski), kopya(govde));
          const th = turDenetle(tablo, satir); if (th) return pgHata(400, th[0], th[1]);
          tetikle(tablo, satir, eski);
          const kh = kisitDenetle(tablo, satir); if (kh) return pgHata(400, kh[0], kh[1]);
          sonuc.push([eski, satir]);
        }
        sonuc.forEach(([eski, satir]) => Object.keys(satir).forEach(k => { eski[k] = satir[k]; }));
        if (sonuc.length) {
          kaydet();
          const d = govde.durum;
          tut(tablo === 'gorevler' ? sonuc.length + ' görev ' + (d === 'onaylandi' ? 'onaylandı' : d === 'acik' && 'geri_not' in govde ? 'geri gönderildi' : d === 'yapildi' ? '→ onay bekliyor' : 'güncellendi') : 'Şablon güncellendi');
        }
        return temsil ? json(200, secim(sonuc.map(x => x[0]))) : json(204, undefined);
      }
      return engelle(method, tablo);
    } catch (e) {
      if (e && e.code) return pgHata(e.kod || 400, e.code, e.message);
      throw e;
    }
  }

  // ── İşlevler (rpc): KaliteX Ekip'in PIN işlevleri + supabase-gorev.sql ekip işlevleri ──
  const IMZA = {
    ekip_liste: [], ekip_giris: ['p_anahtar', 'p_pin'], ekip_ben: ['p_jeton'], ekip_cikis: ['p_jeton'],
    gorev_listem: ['p_jeton'], gorev_yaptim: ['p_foto', 'p_id', 'p_jeton', 'p_not'], gorev_geri_al: ['p_id', 'p_jeton'], gorev_foto: ['p_id', 'p_jeton'],
    kx_is_editor: []
  };
  const gorur = (u, g) => !g.kisiler.length || g.kisiler.includes(u.anahtar);
  const tamsayi = v => (typeof v === 'number' && Number.isInteger(v)) || (typeof v === 'string' && /^-?\d+$/.test(v));
  const EKIP_SUTUN = ['id', 'tur', 'makine', 'model_id', 'model_ad', 'metin', 'kod', 'kisiler', 'durum', 'acil', 'son_tarih', 'olusturma', 'guncelleme',
    'yapan', 'yapan_ad', 'yapildi', 'yapan_not', 'foto_var', 'onaylandi', 'geri_not', 'geri_tarih', 'sira'];
  const ISLER = {
    ekip_liste: () => Object.values(DB.uyeler).filter(u => u.aktif && u.pin).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'))
      .map(u => ({ anahtar: u.anahtar, ad: u.ad })),
    ekip_giris: ({ p_anahtar, p_pin }) => {
      const u = DB.uyeler[p_anahtar];
      if (!u || !u.aktif || !u.pin) return { ok: false, hata: 'yok' };
      if (u.kilit_bitis && ms(u.kilit_bitis) > Date.now()) return { ok: false, hata: 'kilit', dakika: Math.ceil((ms(u.kilit_bitis) - Date.now()) / 60000) };
      if (!/^[0-9]{4}$/.test(p_pin || '') || ozet(p_pin) !== u.pin) {
        if (u.hatali + 1 >= 5) { u.hatali = 0; u.kilit_bitis = zamanYaz(Date.now() + 15 * 60000); kaydet(); tut('Yanlış PIN → 15 dk kilit'); return { ok: false, hata: 'kilit', dakika: 15 }; }
        u.hatali++; kaydet(); tut('Yanlış PIN'); return { ok: false, hata: 'pin', kalan: 5 - u.hatali };
      }
      const j = rastgele();
      DB.oturumlar[j] = { anahtar: u.anahtar, olusturma: simdi(), son: simdi() };
      u.hatali = 0; u.kilit_bitis = null; u.son_giris = simdi();
      kaydet(); tut('PIN ile giriş');
      return { ok: true, jeton: j, anahtar: u.anahtar, ad: u.ad };
    },
    ekip_ben: ({ p_jeton }) => { const u = oturumKisi(p_jeton); return u ? { anahtar: u.anahtar, ad: u.ad } : null; },
    ekip_cikis: ({ p_jeton }) => { if (DB.oturumlar[p_jeton]) { delete DB.oturumlar[p_jeton]; kaydet(); tut('Ekip çıkışı'); } return undefined; },
    gorev_listem: ({ p_jeton }) => {
      const u = oturumKisi(p_jeton);
      if (!u) return { ok: false, hata: 'oturum' };
      if (fotoTemizle()) kaydet();
      const sinir = Date.now() - 30 * 86400000;
      const gorevler = DB.gorevler.filter(g => gorur(u, g) && (g.durum === 'acik' || g.durum === 'yapildi' || (g.durum === 'onaylandi' && ms(g.onaylandi) > sinir)))
        .sort((a, b) => a.id - b.id).map(g => { const d = disa('gorevler', g); return Object.fromEntries(EKIP_SUTUN.map(c => [c, d[c] === undefined ? null : d[c]])); });
      return { ok: true, anahtar: u.anahtar, ad: u.ad, gorevler };
    },
    gorev_yaptim: ({ p_jeton, p_id, p_not, p_foto }) => {
      const u = oturumKisi(p_jeton);
      if (!u) return { ok: false, hata: 'oturum' };
      if (p_id == null || !tamsayi(p_id) || uzunluk(p_not == null ? '' : p_not) > 500 || (p_foto != null && (typeof p_foto !== 'string' || uzunluk(p_foto) > 500000 || !FOTO_KALIP.test(p_foto)))) {
        tut('Yaptım reddedildi (geçersiz)'); return { ok: false, hata: 'gecersiz' };
      }
      const g = DB.gorevler.find(x => x.id === +p_id);
      if (!g || !gorur(u, g)) return { ok: false, hata: 'yok' };
      if (g.durum !== 'acik') return { ok: false, hata: 'durum', durum: g.durum, yapan_ad: g.yapan_ad };
      const yeni = Object.assign(kopya(g), { durum: 'yapildi', yapan: u.anahtar, yapan_ad: u.ad, yapildi: simdi(), yapan_not: btrim(p_not == null ? '' : String(p_not)) || null, foto: p_foto == null ? null : p_foto });
      tetikle('gorevler', yeni, g);
      Object.assign(g, yeni);
      fotoTemizle();
      kaydet(); tut('Yaptım' + (p_foto ? ' (fotoğraflı)' : '') + (yeni.yapan_not ? ' (notlu)' : ''));
      return { ok: true };
    },
    gorev_geri_al: ({ p_jeton, p_id }) => {
      const u = oturumKisi(p_jeton);
      if (!u) return { ok: false, hata: 'oturum' };
      const g = DB.gorevler.find(x => x.id === +p_id);
      if (!g || g.durum !== 'yapildi' || g.yapan !== u.anahtar || !gorur(u, g)) return { ok: false };
      const yeni = Object.assign(kopya(g), { durum: 'acik', yapan: null, yapan_ad: null, yapildi: null, yapan_not: null, foto: null });
      tetikle('gorevler', yeni, g);
      Object.assign(g, yeni);
      kaydet(); tut('Yaptım geri alındı');
      return { ok: true };
    },
    gorev_foto: ({ p_jeton, p_id }) => {
      const u = oturumKisi(p_jeton);
      if (!u) return null;
      const g = DB.gorevler.find(x => x.id === +p_id);
      return g && g.yapan === u.anahtar && g.foto != null && gorur(u, g) ? g.foto : null;
    }
  };

  window.fetch = async function (input, init) {
    let url;
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href); }
    catch (e) { return gercekFetch(input, init); }
    const method = String((init && init.method) || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const okuma = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
    if (url.origin === location.origin) return okuma ? gercekFetch(input, init) : engelle(method, url.pathname);

    if (/\.supabase\.co$/i.test(url.hostname)) {
      // Çevrimdışı (tarayıcıda ya da testte ağ kapalı): taklit edilen uçlar da gerçek ağ gibi hata verir
      if (navigator.onLine === false) throw new TypeError('Failed to fetch');
      await hazir;
      const h = basliklar(input, init);
      const auth = h.get('Authorization') || '';
      const jeton = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const yol = url.pathname;
      const govdeMetni = init && typeof init.body === 'string' ? init.body : '';
      const govde = () => { try { return JSON.parse(govdeMetni || '{}') || {}; } catch (e) { return {}; } };

      // Oturum (auth) uçları: Google girişi taklidi
      if (yol.startsWith('/auth/v1/')) {
        if (yol === '/auth/v1/user' && okuma) {
          if (jeton === JETON) return json(200, { email: 'test@localhost', user_metadata: { name: 'Test modu' } });
          if (jeton === YETKISIZ) return json(200, { email: 'yetkisiz@localhost', user_metadata: { name: 'Yetkisiz test' } });
          return json(401, { code: 401, msg: 'invalid JWT' });
        }
        if (yol === '/auth/v1/token' && method === 'POST') {
          if (url.searchParams.get('grant_type') === 'refresh_token' && govde().refresh_token === YENILEME && yonetici) {
            tut('Oturum yenilendi');
            return json(200, { access_token: JETON, refresh_token: YENILEME, expires_in: 3600, token_type: 'bearer' });
          }
          tut('Oturum yenilenemedi');
          return json(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
        }
        if (yol === '/auth/v1/logout' && method === 'POST') { tut('Google oturumu kapatıldı (' + (jeton === YETKISIZ ? 'yetkisiz hesap' : 'çıkış') + ')'); return new Response(null, { status: 204 }); }
        return engelle(method, 'oturum ' + yol, 401);
      }
      // Uzak yordamlar (rpc)
      if (yol.startsWith('/rest/v1/rpc/')) {
        const ad = decodeURIComponent(yol.slice(13));
        say('rpc ' + ad);
        if (method !== 'POST' || !IMZA[ad]) return engelle(method, 'rpc/' + ad);
        if (kurulumsuz && ad.startsWith('gorev_')) return pgHata(404, 'PGRST202', 'Could not find the function public.' + ad + ' in the schema cache');
        const arg = govde();
        if (Object.keys(arg).sort().join() !== IMZA[ad].slice().sort().join()) return pgHata(404, 'PGRST202', 'Could not find the function public.' + ad + '(' + Object.keys(arg).sort().join(', ') + ') in the schema cache');
        if (ad === 'kx_is_editor') {
          const evet = jeton === JETON && yonetici && yetki();
          tut('Düzenleyici sorgusu → ' + (evet ? 'evet' : 'hayır'));
          return json(200, evet);
        }
        const sonuc = ISLER[ad](arg);
        return sonuc === undefined ? new Response(null, { status: 204 }) : json(200, sonuc);
      }
      // Görev tabloları: yalnızca taklit (gerçek sunucuya hiç gitmez)
      if (yol === '/rest/v1/gorevler' || yol === '/rest/v1/gorev_sablonlar') {
        const tablo = yol.slice(9);
        if (kurulumsuz) return pgHata(404, 'PGRST205', "Could not find the table 'public." + tablo + "' in the schema cache");
        if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(method)) return engelle(method, tablo);
        return tabloIstegi(tablo, method, url, h, govdeMetni);
      }
      // KaliteX verisi (kf_forms…): gerçek veriden yalnızca okunur; sahte jeton dışarı gitmez
      if (yol.startsWith('/rest/v1/') && okuma) {
        T.okuma++;
        if (jeton !== JETON) jetonsuz(decodeURIComponent(yol.slice(9)));
        h.delete('Authorization');
        return __kxTestOku(url.href, Object.assign({}, init, { headers: h }), jeton === JETON && yetki());
      }
      return engelle(method, yol);
    }
    if (okuma) return gercekFetch(input, init);
    return engelle(method, url.hostname + url.pathname);
  };

  // ── Testler ve deneme için yardımcılar (yalnızca bu tarayıcıdaki taklit veriye dokunur) ──
  // Görev ekle (yöneticinin eklemesi gibi; tetikleyici ve kısıtlar geçerli). ek: durum, yapan… gibi alanlar
  T.gorevEkle = async (satir) => {
    await hazir;
    const s = SEMA.gorevler;
    const r = Object.assign(s.varsayilan(), kopya(satir || {}));
    for (const c of s.sutunlar) if (r[c] === undefined) r[c] = null;
    delete r.foto_var;
    r.id = ++DB.sira.gorev;
    const th = turDenetle('gorevler', r); if (th) throw new Error(th[1]);
    tetikle('gorevler', r, null);
    const kh = kisitDenetle('gorevler', r); if (kh) throw new Error(kh[1]);
    DB.gorevler.push(r);
    await kaydet(); tut('Görev eklendi (test)');
    return disa('gorevler', r);
  };
  // Bir zaman alanını N gün geriye al (ör. onaydan 31 gün geçmiş gibi); son_tarih için gün kaydırır
  T.zamanKaydir = async (id, alan, gun) => {
    await hazir;
    const g = DB.gorevler.find(x => x.id === id); if (!g) throw new Error('görev yok');
    if (alan === 'son_tarih') { const d = new Date((g.son_tarih || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - gun); g.son_tarih = d.toISOString().slice(0, 10); }
    else if (g[alan] != null) g[alan] = zamanYaz(ms(g[alan]) - gun * 86400000);
    await kaydet();
    return disa('gorevler', g);
  };
  T.oturumlariKapat = async () => { await hazir; const n = Object.keys(DB.oturumlar).length; DB.oturumlar = {}; await kaydet(); tut('Ekip oturumları kapatıldı (' + n + ')'); return n; };
  // Ekip üyesi ekle (KaliteX Ekip'te PIN verilmiş gibi)
  T.uyeEkle = async (ad, pin) => {
    await hazir;
    const a = UST(ad);
    DB.uyeler[a] = { anahtar: a, ad: String(ad).replace(/\s+/g, ' ').trim(), pin: ozet(pin || TEST_PIN), aktif: true, hatali: 0, kilit_bitis: null };
    await kaydet(); tut('Ekip üyesi eklendi (test)');
    return a;
  };
  T.uyeAktif = async (anahtar, aktif) => { await hazir; const u = DB.uyeler[anahtar]; if (!u) return false; u.aktif = !!aktif; await kaydet(); tut('Ekip üyesi ' + (aktif ? 'açıldı' : 'kapatıldı')); return true; };
  T.uyeler = async () => { await hazir; return Object.values(DB.uyeler).map(u => ({ anahtar: u.anahtar, ad: u.ad, aktif: u.aktif })); };
  T.gorevler = async () => { await hazir; return DB.gorevler.map(g => disa('gorevler', g)); };
  T.sablonlar = async () => { await hazir; return kopya(DB.sablonlar); };
  T.hazir = hazir;
  // Panelden: elle denemek için birkaç örnek görev (biri acil, biri gecikmiş, biri genel)
  T.ornekEkle = async () => {
    await hazir;
    const uyeler = Object.values(DB.uyeler).filter(u => u.aktif);
    let model = null;
    try {
      const html = await (await gercekFetch('/KaliteX/kalite.html', { cache: 'no-cache' })).text();
      const m = /\{\s*id:\s*'([^']+)',\s*label:\s*'(LYM 1350)'/.exec(html);
      if (m) model = { id: m[1], ad: m[2] };
    } catch (e) { /* modelsiz */ }
    const dun = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const yarin = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const makine = { tur: 'makine', makine: 'TEST-001 - Örnek Müşteri - LYM 1350', model_id: model && model.id, model_ad: model && model.ad };
    const kime = uyeler.length ? [uyeler[0].anahtar] : [];
    const ekle = x => T.gorevEkle(Object.assign({ olusturan: 'test@localhost' }, x));
    await ekle(Object.assign({}, makine, { metin: 'Kapak menteşelerini kontrol et', kisiler: kime, acil: true, son_tarih: yarin, sira: 0 }));
    await ekle(Object.assign({}, makine, { metin: 'Kablo kanallarının kapaklarını tak', kisiler: [], son_tarih: dun, sira: 1 }));
    await ekle(Object.assign({}, makine, { metin: 'K1234 Örnek KaliteX maddesi — kaliteye gelmeden kontrol et', kod: 'K1234', kisiler: kime, sira: 2 }));
    await ekle({ tur: 'genel', metin: 'Atölyede hava hortumlarını topla', kisiler: [], sira: 0 });
    tut('Örnek görevler eklendi (4)');
  };

  // ── Görünüm ──
  let _pil = null, _panel = null;
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function arayuzGuncelle() {
    if (!_pil) return;
    const e = T.engellenen.length, j = T.jetonsuz.length;
    _pil.innerHTML = T.yeniSurum ? '🔄 Değişiklik var — yenile'
      : '🧪 TEST' + (yonetici ? (yetki() ? ' · yönetici' : ' · yetkisi kaldırıldı') : '') + (kurulumsuz ? ' · kurulumsuz' : '')
        + (T.tutulan.length ? ' · <b>' + T.tutulan.length + '</b>' : '') + (e ? ' · ⛔ ' + e : '') + (j ? ' · ⚠️ jetonsuz ' + j : '');
    _pil.classList.toggle('kxt-yeni', !!T.yeniSurum);
    if (_panel && _panel.style.display !== 'none') panelCiz();
  }
  function panelCiz() {
    const son = T.tutulan.slice(-20).reverse();
    const uye = Object.values(DB.uyeler);
    const sat = (ad, k, acik, evet, hayir) => '<div class="kxt-satir"><span>' + ad + '</span><button data-k="' + k + '" class="' + (acik ? 'kxt-acik' : '') + '">' + (acik ? evet : hayir) + '</button></div>';
    _panel.innerHTML =
      '<div class="kxt-bas"><b>🧪 KaliteX Görev — test modu</b><button data-k="kapat" aria-label="Kapat">✕</button></div>' +
      '<p>KaliteX formları gerçek veriden yalnızca <b>okunuyor</b>. Görevler, şablonlar, PIN girişi ve Google girişi yalnızca <b>bu tarayıcıda</b> taklit ediliyor; Supabase\'e hiçbir şey yazılmıyor. Ekip PIN\'i: <b>' + TEST_PIN + '</b></p>' +
      sat('Yönetici girişi (Google taklidi)', 'giris', yonetici, 'AÇIK', 'KAPALI') +
      sat('Düzenleyici yetkisi', 'yetki', yetki(), 'VAR', 'KALDIRILDI') +
      sat('SQL çalıştırılmamış gibi göster', 'kurulum', kurulumsuz, 'AÇIK', 'KAPALI') +
      '<button data-k="yetkisiz" class="kxt-genis">Yetkisiz bir hesapla yönetici girişini dene</button>' +
      '<button data-k="ornek" class="kxt-genis">Örnek görevler ekle (4)</button>' +
      '<button data-k="oturum" class="kxt-genis">Ekip oturumlarını kapat (PIN değişmiş gibi)</button>' +
      '<div class="kxt-alt">Bu tarayıcıdaki test verisi: <b>' + uye.length + '</b> kişi · <b>' + DB.gorevler.length + '</b> görev · <b>' + DB.sablonlar.length + '</b> şablon</div>' +
      '<div class="kxt-alt">Tutulan işlem: <b>' + T.tutulan.length + '</b> · KaliteX okuması: <b>' + T.okuma + '</b> · durdurulan dış yazma: <b>' + T.engellenen.length + '</b></div>' +
      (son.length ? '<ul>' + son.map(x => '<li><code>' + esc(x.an.toLocaleTimeString('tr-TR')) + '</code> ' + esc(x.ne) + '</li>').join('') + '</ul>' : '') +
      '<button data-k="sifirla" class="kxt-genis">Test verisini sıfırla (görevler, şablonlar, oturumlar silinir)</button>';
  }
  function arayuzKur() {
    const st = document.createElement('style');
    st.textContent = `
      .kxt-cerceve{position:fixed;inset:0;border:3px solid #f59e0b;pointer-events:none;z-index:2147483000}
      .kxt-pil{position:fixed;left:8px;bottom:8px;z-index:2147483001;background:#f59e0b;color:#1f2937;border:none;border-radius:999px;
        padding:4px 10px;font:600 11px/1.3 system-ui,sans-serif;box-shadow:0 2px 6px rgba(0,0,0,.25);cursor:pointer;opacity:.95}
      .kxt-pil.kxt-yeni{background:#2563eb;color:#fff;font-size:12px;padding:6px 12px}
      .kxt-panel{position:fixed;left:8px;bottom:40px;z-index:2147483002;width:min(360px,calc(100vw - 16px));max-height:70vh;overflow:auto;
        background:#fff;color:#1f2937;border:2px solid #f59e0b;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:12px;
        font:13px/1.45 system-ui,sans-serif}
      .kxt-panel p{margin:6px 0 10px}
      .kxt-panel ul{margin:6px 0 10px;padding-left:16px;max-height:160px;overflow:auto;font-size:12px}
      .kxt-panel code{color:#6b7280}
      .kxt-bas{display:flex;justify-content:space-between;align-items:center;font-size:14px}
      .kxt-bas button{border:none;background:none;font-size:16px;cursor:pointer;padding:2px 6px}
      .kxt-satir{display:flex;justify-content:space-between;align-items:center;margin:8px 0}
      .kxt-satir button{border:1px solid #d1d5db;background:#f3f4f6;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer}
      .kxt-satir button.kxt-acik{background:#16a34a;border-color:#16a34a;color:#fff}
      .kxt-genis{width:100%;margin:4px 0;border:1px solid #f59e0b;background:#fffbeb;border-radius:8px;padding:8px;font-weight:600;cursor:pointer}
      .kxt-alt{font-size:12px;color:#374151;margin:2px 0}`;
    document.head.appendChild(st);
    const c = document.createElement('div');
    c.className = 'kxt-cerceve';
    document.body.appendChild(c);
    _pil = document.createElement('button');
    _pil.className = 'kxt-pil';
    _pil.type = 'button';
    _pil.onclick = () => {
      if (T.yeniSurum) { location.reload(); return; }
      const ac = _panel.style.display === 'none';
      _panel.style.display = ac ? '' : 'none';
      if (ac) panelCiz();
    };
    document.body.appendChild(_pil);
    _panel = document.createElement('div');
    _panel.className = 'kxt-panel';
    _panel.style.display = 'none';
    _panel.onclick = async e => {
      const k = e.target.closest('button') && e.target.closest('button').dataset.k;
      if (k === 'kapat') _panel.style.display = 'none';
      else if (k === 'giris') {
        if (yonetici && typeof window.yoneticiCikis === 'function') { _panel.style.display = 'none'; window.yoneticiCikis(false); }
        else if (typeof window.yoneticiGiris === 'function') window.yoneticiGiris();
      } else if (k === 'yetki') { localStorage.setItem(LS_YETKI, yetki() ? '0' : '1'); arayuzGuncelle(); }
      else if (k === 'kurulum') { localStorage.setItem(LS_KURULUMSUZ, kurulumsuz ? '0' : '1'); location.replace(location.pathname); }
      else if (k === 'yetkisiz') {
        localStorage.setItem(LS_YON, '0');
        history.replaceState(null, '', location.pathname + '#access_token=' + YETKISIZ + '&refresh_token=' + YENILEME + '&expires_in=3600&token_type=bearer');
        location.reload();
      } else if (k === 'ornek') { await T.ornekEkle(); location.reload(); }
      else if (k === 'oturum') { await T.oturumlariKapat(); location.reload(); }
      else if (k === 'sifirla') {
        if (confirm('Bu tarayıcıdaki test verisi (görevler, şablonlar, PIN oturumları) silinecek. Gerçek veritabanı etkilenmez.')) location.href = '/__test/sifirla';
      }
    };
    document.body.appendChild(_panel);
    arayuzGuncelle();
    document.title = '🧪 ' + document.title;
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Gerçek Google girişi yerel adreste çalışmaz: giriş, Google dönüşünün taklidiyle yapılır (girisDonusu çalışır).
    if (typeof window.yoneticiGiris === 'function') {
      window.yoneticiGiris = () => {
        localStorage.setItem(LS_YON, '1');
        history.replaceState(null, '', location.pathname + '#access_token=' + JETON + '&refresh_token=' + YENILEME + '&expires_in=3600&token_type=bearer');
        location.reload();
      };
    }
    if (typeof window.yoneticiCikis === 'function') {
      const cikis = window.yoneticiCikis;
      window.yoneticiCikis = function () {
        localStorage.setItem(LS_YON, '0'); yonetici = false;
        const r = cikis.apply(this, arguments);
        arayuzGuncelle();
        return r;
      };
    }
    hazir.then(arayuzKur);
  });

  // index.html değişince "yenile" uyarısı
  async function surumBak() {
    if (document.hidden) return;
    try {
      const r = await gercekFetch('/__test/surum', { cache: 'no-store' });
      const j = await r.json();
      if (T.surum === null) T.surum = j.m;
      else if (j.m !== T.surum && !T.yeniSurum) { T.yeniSurum = true; arayuzGuncelle(); }
    } catch (e) { /* sunucu kapalı olabilir */ }
  }
  surumBak();
  setInterval(surumBak, 4000);
})();
