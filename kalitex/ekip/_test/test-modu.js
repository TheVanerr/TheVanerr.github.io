/*
 * KaliteX Ekip — TEST MODU
 * Bu dosyayı yalnızca yerel test sunucusu (_test/sunucu.mjs) sayfaya ekler. Yayındaki uygulamada yoktur.
 *
 * Ne yapar:
 * - KaliteX'in gerçek formları ve ayarları Supabase'den yalnızca OKUNUR. Girişsiz okuma kapalıysa formlar bilgisayardaki
 *   arşiv kopyasından gelir (_test-ortak/arsiv.mjs). Ekip üyesinin okuma işlevleri (ekip_veri, ekip_formlar:
 *   kalite/supabase-okuma-kapat.sql) bu formlardan aynı kurallarla taklit edilir.
 * - Ekip tabloları ve işlevleri (supabase-ekip.sql) bu tarayıcıda TAKLİT edilir: PIN verme, PIN'le giriş,
 *   kişiyi açma / kapatma ve ayarlar yalnızca bu tarayıcıda (IndexedDB) tutulur.
 *   Böylece supabase-ekip.sql çalıştırılmadan da uygulama baştan sona denenebilir.
 * - v3'te kaldırılan düzeltme işlevleri (ekip_duzelttim, ekip_geri_al, ekip_reddet, ekip_foto) ve
 *   ekip_duzeltmeler tablosu sunulmaz: uygulama bunlara istek gönderirse istek durdurulur ve sayılır
 *   (__KXE_TEST.kaldirilan) — testler bunu yakalar.
 * - Supabase'e ya da başka bir adrese hiçbir yazma isteği gitmez; giden olursa durdurulur ve sayılır.
 * - "Yönetici girişi" Google'a gitmez: test modunda yönetici benzetimini açar ("Yönetici çıkışı" kapatır).
 * - Service Worker kaydedilmez. localhost ayrı bir site sayılır: yayındaki uygulamaların verisine dokunulmaz.
 */
(function () {
  'use strict';
  if (window.__KXE_TEST) return;
  const T = window.__KXE_TEST = { tutulan: [], engellenen: [], kaldirilan: [], surum: window.__KXE_TEST_SURUM ?? null };
  const LS_YON = 'kxe_test_yonetici';
  const SAHTE_YONETICI = 'kxe-test-yonetici-jetonu';
  const SAHTE_YENILEME = 'kxe-test-yenileme';
  const gercekFetch = window.fetch.bind(window);

  // ── Yönetici benzetimi (varsayılan: kapalı — uygulama ekip üyesi gibi açılır) ──
  let yonetici = localStorage.getItem(LS_YON) === '1';
  // Gerçek sunucuda supabase-ekip.sql henüz çalıştırılmamış gibi (ekip işlevleri ve tabloları yok)
  const LS_KURULUMSUZ = 'kxe_test_kurulumsuz';
  const kurulumsuz = localStorage.getItem(LS_KURULUMSUZ) === '1';
  try {
    if (yonetici) {
      localStorage.setItem('kxe_yonetici', JSON.stringify({
        token: SAHTE_YONETICI, refresh_token: SAHTE_YENILEME, email: 'test@localhost',
        expires_at: Math.floor(Date.now() / 1000) + 7 * 86400
      }));
    } else localStorage.removeItem('kxe_yonetici');
  } catch (e) { /* yoksay */ }

  // ── Service Worker kapalı ──
  if ('serviceWorker' in navigator) {
    try { navigator.serviceWorker.register = () => new Promise(() => {}); } catch (e) { /* yoksay */ }
    navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  }

  // ── Taklit sunucu verisi (IndexedDB 'kxe_test_sunucu') ──
  // (v2 testlerinden kalan 'duzeltmeler' kayıtları olduğu gibi durur; hiçbir yerde okunmaz ya da sunulmaz.)
  let DB = { uyeler: {}, oturumlar: {}, ayarlar: {} };
  let _idb = null;
  function idb() {
    return _idb || (_idb = new Promise((res, rej) => {
      const q = indexedDB.open('kxe_test_sunucu', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('durum');
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    }));
  }
  const hazir = idb().then(d => new Promise(res => {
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
  const simdi = () => new Date().toISOString();
  function ozet(pin) { // test verisi: PIN açık yazılmasın (gerçekte bcrypt)
    let h = 2166136261;
    for (const c of 'kxe-test:' + pin) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16);
  }
  function rastgele() { const b = new Uint8Array(24); crypto.getRandomValues(b); return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); }
  const kirp = s => String(s == null ? '' : s).trim();
  function json(status, veri) {
    return new Response(JSON.stringify(veri), { status, headers: { 'Content-Type': 'application/json' } });
  }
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
  // v3'te kaldırılan düzeltme işlevleri ve tablosu: uygulama bunlara hiç gitmemeli. Giden olursa sayılır ve
  // supabase-ekip-v3.sql çalıştırıldıktan sonraki gerçek sunucunun yanıtı verilir (işlev yok / tabloya yetki yok).
  const KALDIRILAN = new Set(['ekip_duzelttim', 'ekip_geri_al', 'ekip_reddet', 'ekip_foto', 'ekip_duzeltmeler']);
  function kaldirildi(method, ad, rpcMi) {
    T.kaldirilan.push({ an: new Date(), method, ne: ad });
    console.warn('[TEST MODU] v3\'te kaldırılan işleve / tabloya istek:', method, ad);
    arayuzGuncelle();
    return rpcMi
      ? json(404, { code: 'PGRST202', message: 'Could not find the function public.' + ad + ' in the schema cache' })
      : json(401, { code: '42501', message: 'permission denied for table ' + ad });
  }
  function oturumKisi(jeton) {
    if (!jeton || jeton.length < 20 || jeton.length > 200) return null;
    const o = DB.oturumlar[jeton]; if (!o) return null;
    const u = DB.uyeler[o.anahtar];
    if (!u || !u.aktif || Date.now() - new Date(o.son) > 180 * 86400000) return null;
    return u;
  }

  // ── supabase-okuma-kapat.sql: ekip üyesi yalnızca kendi makinelerini ve kendisini ilgilendiren satırları okur ──
  const KUCUK = 'abcçdefgğhıijklmnoöpqrsştuüvwxyzÇĞİÖŞÜâîûÂÎÛ', BUYUK = 'ABCCDEFGGHIIJKLMNOOPQRSSTUUVWXYZCGIOSUAIUAIU';
  const sade = s => Array.from(String(s == null ? '' : s)).map(c => { const i = KUCUK.indexOf(c); return i < 0 ? c : BUYUK[i]; }).join('').replace(/[^A-Z0-9]/g, '');
  const satirlari = d => Array.isArray(d) ? d : d && String(d._v) === '2' && Array.isArray(d.rows) ? d.rows : [];
  const kisiSatiri = r => /^ *k901[12] *$/i.test(String((r || [])[0]));
  const hayirSatiri = r => String((r || [])[7]).trim().toUpperCase() === 'T' && (sade(r[3]) === 'HAYIR' || sade(r[5]).includes('HAYIR'));
  let _formlar = null; // { an, liste }: art arda gelen istekler formları bir kez okusun
  async function kendiFormlari(u, c) {
    if (!_formlar || Date.now() - _formlar.an > 15000) {
      const r = await __kxTestOku(c.url.origin + '/rest/v1/kf_forms?select=*&order=id.asc', { headers: { apikey: c.apikey } }, true);
      if (!r.ok) throw new TypeError('formlar okunamadı');
      _formlar = { an: Date.now(), liste: await r.json() };
    }
    return _formlar.liste.filter(f => satirlari(f.data).some(r => kisiSatiri(r) && sade(r[3]) === sade(u.anahtar)));
  }

  // ── supabase-ekip.sql işlevlerinin taklidi (aynı kurallar, aynı yanıtlar) ──
  const YONETICI_ISLER = new Set(['ekip_yonetici_mi', 'ekip_yonetici_uyeler', 'ekip_pin_ata', 'ekip_uye_aktif', 'ekip_ayar_yaz']);
  const ISLER = {
    ekip_liste: () => Object.values(DB.uyeler).filter(u => u.aktif && u.pin).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'))
      .map(u => ({ anahtar: u.anahtar, ad: u.ad })),
    ekip_giris: ({ p_anahtar, p_pin }) => {
      const u = DB.uyeler[p_anahtar];
      if (!u || !u.aktif || !u.pin) return { ok: false, hata: 'yok' };
      if (u.kilit_bitis && new Date(u.kilit_bitis) > new Date()) return { ok: false, hata: 'kilit', dakika: Math.ceil((new Date(u.kilit_bitis) - Date.now()) / 60000) };
      if (!/^[0-9]{4}$/.test(p_pin || '') || ozet(p_pin) !== u.pin) {
        if (u.hatali + 1 >= 5) { u.hatali = 0; u.kilit_bitis = new Date(Date.now() + 15 * 60000).toISOString(); kaydet(); tut('Yanlış PIN → 15 dk kilit'); return { ok: false, hata: 'kilit', dakika: 15 }; }
        u.hatali++; kaydet(); tut('Yanlış PIN'); return { ok: false, hata: 'pin', kalan: 5 - u.hatali };
      }
      const j = rastgele();
      DB.oturumlar[j] = { anahtar: u.anahtar, olusturma: simdi(), son: simdi() };
      u.hatali = 0; u.kilit_bitis = null; u.son_giris = simdi();
      kaydet(); tut('PIN ile giriş');
      return { ok: true, jeton: j, anahtar: u.anahtar, ad: u.ad };
    },
    ekip_veri: async ({ p_jeton }, c) => {
      const u = oturumKisi(p_jeton); if (!u) return { ok: false, hata: 'oturum' };
      const a = await __kxTestOku(c.url.origin + '/rest/v1/kx_ayarlar?select=deger&anahtar=eq.sorumluluk', { headers: { apikey: c.apikey } }, true);
      return { ok: true, formlar: (await kendiFormlari(u, c)).map(f => ({ id: f.id, updated_at: f.updated_at })),
        sorumluluk: a.ok ? ((await a.json())[0] || { deger: null }).deger : null, baslangic: DB.ayarlar.baslangic ? DB.ayarlar.baslangic.deger : null };
    },
    ekip_formlar: async ({ p_jeton, p_idler }, c) => {
      const u = oturumKisi(p_jeton); if (!u) return { ok: false, hata: 'oturum' };
      const idler = (p_idler || []).slice(0, 50).map(String);
      return { ok: true, formlar: (await kendiFormlari(u, c)).filter(f => idler.includes(String(f.id))).map(f => ({
        id: f.id, name: f.name, model_id: f.model_id, model_label: f.model_label, saved_at: f.saved_at, updated_at: f.updated_at,
        data: { _v: 2, rows: satirlari(f.data).filter(r => kisiSatiri(r) || hayirSatiri(r)) } })) };
    },
    ekip_ben: ({ p_jeton }) => { const u = oturumKisi(p_jeton); return u ? { anahtar: u.anahtar, ad: u.ad } : null; },
    ekip_cikis: ({ p_jeton }) => { if (DB.oturumlar[p_jeton]) { delete DB.oturumlar[p_jeton]; kaydet(); tut('Çıkış'); } return undefined; },
    ekip_yonetici_mi: () => true,
    ekip_yonetici_uyeler: () => Object.values(DB.uyeler).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')).map(u => ({
      anahtar: u.anahtar, ad: u.ad, pin_var: !!u.pin, aktif: u.aktif, kilitli: !!u.kilit_bitis && new Date(u.kilit_bitis) > new Date(),
      son_giris: u.son_giris || null, oturum: Object.values(DB.oturumlar).filter(o => o.anahtar === u.anahtar).length
    })),
    ekip_pin_ata: ({ p_anahtar, p_ad, p_pin }) => {
      if (!/^[0-9]{4}$/.test(p_pin || '')) return { ok: false, hata: 'pin' };
      const a = kirp(p_anahtar), ad = kirp(p_ad);
      if (a.length < 2 || a.length > 80 || ad.length < 2 || ad.length > 80) return { ok: false, hata: 'ad' };
      const eski = DB.uyeler[a] || {};
      DB.uyeler[a] = Object.assign(eski, { anahtar: a, ad, pin: ozet(p_pin), aktif: true, hatali: 0, kilit_bitis: null });
      Object.keys(DB.oturumlar).forEach(j => { if (DB.oturumlar[j].anahtar === a) delete DB.oturumlar[j]; });
      kaydet(); tut('PIN verildi');
      return { ok: true };
    },
    ekip_uye_aktif: ({ p_anahtar, p_aktif }) => {
      const u = DB.uyeler[p_anahtar];
      if (!u) return { ok: false, hata: 'yok' };
      Object.assign(u, { aktif: !!p_aktif, hatali: 0, kilit_bitis: null });
      if (!p_aktif) Object.keys(DB.oturumlar).forEach(j => { if (DB.oturumlar[j].anahtar === p_anahtar) delete DB.oturumlar[j]; });
      kaydet(); tut(p_aktif ? 'Kişi açıldı' : 'Kişi kapatıldı');
      return { ok: true };
    },
    ekip_ayar_yaz: ({ p_anahtar, p_deger }) => {
      if (p_anahtar !== 'baslangic') return { ok: false, hata: 'anahtar' };
      DB.ayarlar[p_anahtar] = { anahtar: p_anahtar, deger: p_deger || {}, updated_at: simdi() };
      kaydet(); tut('Ayar kaydedildi');
      return { ok: true };
    }
  };
  // ekip_ayarlar okuması (herkese açık tablo): select + eq süzgeçleri + order/limit/offset.
  function tabloOku(tablo, sp) {
    const sec = (sp.get('select') || '*').split(',').map(s => s.trim()).filter(Boolean);
    let satirlar = Object.values(DB.ayarlar);
    sp.forEach((v, k) => {
      if (['select', 'order', 'limit', 'offset'].includes(k)) return;
      const m = /^eq\.([\s\S]*)$/.exec(v);
      satirlar = m ? satirlar.filter(r => String(r[k]) === m[1]) : [];
    });
    const sira = (sp.get('order') || '').split(',').map(p => p.trim().split('.')).filter(p => p[0]);
    if (sira.length) satirlar.sort((a, b) => {
      for (const [c, yon] of sira) { const x = String(a[c] ?? ''), y = String(b[c] ?? ''); if (x !== y) return (x < y ? -1 : 1) * (yon === 'desc' ? -1 : 1); }
      return 0;
    });
    const bas = +sp.get('offset') || 0, adet = sp.get('limit') != null ? +sp.get('limit') : Infinity;
    satirlar = satirlar.slice(bas, bas + adet);
    if (!sec.includes('*')) satirlar = satirlar.map(r => Object.fromEntries(sec.map(c => [c, r[c] === undefined ? null : r[c]])));
    return json(200, satirlar);
  }

  window.fetch = async function (input, init) {
    let url;
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href); }
    catch (e) { return gercekFetch(input, init); }
    const method = String((init && init.method) || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const okuma = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
    if (url.origin === location.origin) return okuma ? gercekFetch(input, init) : engelle(method, url.pathname);

    if (/\.supabase\.co$/i.test(url.hostname)) {
      await hazir;
      const h = basliklar(input, init);
      const yon = yonetici && (h.get('Authorization') || '') === 'Bearer ' + SAHTE_YONETICI;
      const govde = () => { try { return JSON.parse((init && init.body) || '{}') || {}; } catch (e) { return {}; } };
      // v3'te kaldırılan düzeltme işlevleri / tablosu (kurulum olsun olmasın): sayılır
      if (url.pathname.startsWith('/rest/v1/')) {
        const ad = decodeURIComponent(url.pathname.split('/').pop());
        if (KALDIRILAN.has(ad)) return kaldirildi(method, ad, url.pathname.includes('/rpc/'));
      }
      // Kurulum yapılmamış: gerçek sunucunun bugünkü yanıtı (404 PGRST202 / PGRST205)
      if (kurulumsuz && /^\/rest\/v1\/(rpc\/)?ekip_/.test(url.pathname)) {
        const ad = url.pathname.split('/').pop();
        return url.pathname.includes('/rpc/')
          ? json(404, { code: 'PGRST202', message: 'Could not find the function public.' + ad + ' in the schema cache' })
          : json(404, { code: 'PGRST205', message: "Could not find the table 'public." + ad + "' in the schema cache" });
      }
      // Uzak yordamlar (rpc)
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        const ad = decodeURIComponent(url.pathname.slice(13));
        if (ad === 'kx_is_editor') return json(200, yon);
        const is = ISLER[ad];
        if (!is || method !== 'POST') return engelle(method, 'rpc/' + ad);
        if (YONETICI_ISLER.has(ad) && !yon) return json(401, { code: '42501', message: 'permission denied for function ' + ad });
        const sonuc = await is(govde(), { url, apikey: h.get('apikey') || '', yon });
        return sonuc === undefined ? new Response(null, { status: 204 }) : json(200, sonuc);
      }
      // Ekip tabloları: yalnızca taklit; okunabilen yalnızca ayarlar
      if (url.pathname.startsWith('/rest/v1/ekip_')) {
        const tablo = decodeURIComponent(url.pathname.slice(9));
        if (!okuma) return engelle(method, tablo);
        if (tablo === 'ekip_ayarlar') return tabloOku(tablo, url.searchParams);
        return json(401, { code: '42501', message: 'permission denied for table ' + tablo });
      }
      // Giriş (auth): yönetici benzetimi
      if (url.pathname.startsWith('/auth/v1/')) {
        if (url.pathname === '/auth/v1/user' && okuma && yon) return json(200, { email: 'test@localhost', user_metadata: { name: 'Test modu' } });
        if (url.pathname === '/auth/v1/token' && method === 'POST' && yonetici && govde().refresh_token === SAHTE_YENILEME)
          return json(200, { access_token: SAHTE_YONETICI, refresh_token: SAHTE_YENILEME, expires_in: 3600 });
        return engelle(method, 'oturum ' + url.pathname, 401);
      }
      // KaliteX verisi (kf_forms, kx_ayarlar…): yalnızca okunur; sahte jeton dışarı gitmez
      if (okuma) {
        if ((h.get('Authorization') || '').indexOf(SAHTE_YONETICI) >= 0) h.delete('Authorization');
        return __kxTestOku(url.href, Object.assign({}, init, { headers: h }), yon);
      }
      return engelle(method, url.pathname);
    }
    if (okuma) return gercekFetch(input, init);
    return engelle(method, url.hostname + url.pathname);
  };

  // ── Görünüm ──
  let _pil = null, _panel = null;
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function arayuzGuncelle() {
    if (!_pil) return;
    const n = T.tutulan.length, e = T.engellenen.length + T.kaldirilan.length;
    _pil.innerHTML = T.yeniSurum ? '🔄 Değişiklik var — yenile'
      : '🧪 TEST' + (yonetici ? ' · yönetici' : '') + (kurulumsuz ? ' · kurulumsuz' : '') + (n ? ' · <b>' + n + '</b>' : '') + (e ? ' · ⛔ ' + e : '');
    _pil.classList.toggle('kxt-yeni', !!T.yeniSurum);
    if (_panel && _panel.style.display !== 'none') panelCiz();
  }
  function panelCiz() {
    const son = T.tutulan.slice(-20).reverse();
    const uye = Object.values(DB.uyeler);
    _panel.innerHTML =
      '<div class="kxt-bas"><b>🧪 KaliteX Ekip — test modu</b><button data-k="kapat" aria-label="Kapat">✕</button></div>' +
      '<p>KaliteX formları gerçek veriden yalnızca <b>okunuyor</b>. PIN, giriş ve ayarlar yalnızca <b>bu tarayıcıda</b> tutuluyor; Supabase\'e hiçbir şey yazılmıyor.</p>' +
      '<div class="kxt-satir"><span>Yönetici gibi kullan</span><button data-k="yon" class="' + (yonetici ? 'kxt-acik' : '') + '">' + (yonetici ? 'AÇIK' : 'KAPALI') + '</button></div>' +
      '<div class="kxt-satir"><span>SQL çalıştırılmamış gibi göster</span><button data-k="kurulum" class="' + (kurulumsuz ? 'kxt-acik' : '') + '">' + (kurulumsuz ? 'AÇIK' : 'KAPALI') + '</button></div>' +
      '<div class="kxt-alt">Bu tarayıcıdaki ekip verisi: <b>' + uye.length + '</b> kişi (' + uye.filter(u => u.pin).length + ' PIN\'li)</div>' +
      '<div class="kxt-alt">Bu oturumda tutulan işlem: <b>' + T.tutulan.length + '</b> · durdurulan dış yazma: <b>' + T.engellenen.length + '</b></div>' +
      '<div class="kxt-alt">v3\'te kaldırılan düzeltme işlevlerine istek: <b>' + T.kaldirilan.length + '</b></div>' +
      (son.length ? '<ul>' + son.map(x => '<li><code>' + esc(x.an.toLocaleTimeString('tr-TR')) + '</code> ' + esc(x.ne) + '</li>').join('') + '</ul>' : '') +
      '<button data-k="sifirla" class="kxt-genis">Test verisini sıfırla (PIN\'ler ve ayarlar silinir)</button>';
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
      .kxt-genis{width:100%;margin-top:6px;border:1px solid #f59e0b;background:#fffbeb;border-radius:8px;padding:8px;font-weight:600;cursor:pointer}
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
    _panel.onclick = e => {
      const k = e.target.closest('button') && e.target.closest('button').dataset.k;
      if (k === 'kapat') _panel.style.display = 'none';
      else if (k === 'yon') { localStorage.setItem(LS_YON, yonetici ? '0' : '1'); location.replace(location.pathname); }
      else if (k === 'kurulum') { localStorage.setItem(LS_KURULUMSUZ, kurulumsuz ? '0' : '1'); location.replace(location.pathname); }
      else if (k === 'sifirla') {
        if (confirm('Bu tarayıcıdaki test verisi (PIN\'ler, ayarlar) silinecek. Gerçek veritabanı etkilenmez.')) location.href = '/__test/sifirla';
      }
    };
    document.body.appendChild(_panel);
    arayuzGuncelle();
    document.title = '🧪 ' + document.title;
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Gerçek Google girişi yerel adreste çalışmaz: yönetici girişi / çıkışı test modunda benzetimi açıp kapatır.
    if (typeof window.yoneticiGiris === 'function') {
      window.yoneticiGiris = () => { localStorage.setItem(LS_YON, '1'); location.replace(location.pathname); };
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
