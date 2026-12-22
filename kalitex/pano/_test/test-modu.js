/*
 * KaliteX Pano — TEST MODU
 * Bu dosyayı yalnızca yerel test sunucusu (_test/sunucu.mjs) sayfaya ekler. Yayındaki uygulamada yoktur.
 *
 * Ne yapar:
 * - Google girişi taklit edilir: pano, KaliteX düzenleyicisi giriş yapmış gibi açılır. Paneldeki düğmelerle
 *   çıkış yapılabilir ya da yetkisiz bir hesapla giriş denenebilir.
 * - KaliteX'in gerçek formları ve ayarları Supabase'den yalnızca OKUNUR (sahte jeton dışarı gönderilmez). Girişsiz okuma
 *   kapalıysa (supabase-okuma-kapat.sql) formlar bilgisayardaki arşiv kopyasından gelir (_test-ortak/arsiv.mjs).
 * - Fotoğraflar özel depodadır ve gerçek giriş ister: test modunda yerlerine örnek resim gösterilir.
 * - Supabase'e ya da başka bir adrese hiçbir yazma isteği gitmez; giden olursa durdurulur ve sayılır.
 * - Panonun her Supabase okumasında düzenleyici jetonu var mı diye bakılır (jetonsuz okuma = hata, sayılır).
 * - Service Worker kaydedilmez. localhost ayrı bir site sayılır: yayındaki uygulamaların verisine dokunulmaz.
 */
(function () {
  'use strict';
  if (window.__KXP_TEST) return;
  const T = window.__KXP_TEST = { tutulan: [], engellenen: [], jetonsuz: [], okuma: 0, foto: 0, surum: window.__KXP_TEST_SURUM ?? null };
  const LS_GIRIS = 'kxptest_giris';  // '0' → çıkış yapılmış; yoksa ya da '1' → düzenleyici girişi
  const LS_YETKI = 'kxptest_yetki';  // '0' → hesabın düzenleyici yetkisi kaldırılmış gibi
  const JETON = 'kxp-test-jeton', YETKISIZ = 'kxp-test-yetkisiz', YENILEME = 'kxp-test-yenileme';
  const gercekFetch = window.fetch.bind(window);

  // ── Giriş benzetimi ──
  let giris = localStorage.getItem(LS_GIRIS) !== '0';
  const yetki = () => localStorage.getItem(LS_YETKI) !== '0';
  try {
    const h0 = location.hash || '';
    if (/access_token=/.test(h0)) {
      // Google dönüşü taklidi: oturumu panonun kendisi kurar (girisDonusu)
      localStorage.removeItem('kxp_oturum');
      giris = h0.indexOf('access_token=' + JETON) >= 0;
      localStorage.setItem(LS_GIRIS, giris ? '1' : '0');
    } else if (giris) {
      const o = JSON.parse(localStorage.getItem('kxp_oturum') || 'null');
      if (!o || o.token !== JETON) {
        localStorage.setItem('kxp_oturum', JSON.stringify({
          token: JETON, refresh_token: YENILEME, email: 'test@localhost',
          expires_at: Math.floor(Date.now() / 1000) + 7 * 86400, yetki: Date.now()
        }));
      }
    } else localStorage.removeItem('kxp_oturum');
  } catch (e) { /* yoksay */ }

  // ── Service Worker kapalı ──
  if ('serviceWorker' in navigator) {
    try { navigator.serviceWorker.register = () => new Promise(() => {}); } catch (e) { /* yoksay */ }
    navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  }

  // ── Yardımcılar ──
  function tut(ne) {
    T.tutulan.push({ an: new Date(), ne });
    if (T.tutulan.length > 300) T.tutulan.shift();
    arayuzGuncelle();
  }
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
  function jetonsuz(ne) {
    T.jetonsuz.push({ an: new Date(), ne });
    console.warn('[TEST MODU] düzenleyici jetonu olmadan okuma:', ne);
    arayuzGuncelle();
  }
  function ornekFoto(ad) {
    let h = 0;
    for (const c of String(ad)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const renk = ['#fecaca', '#fed7aa', '#bfdbfe', '#bbf7d0', '#e9d5ff', '#fde68a'][h % 6];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" fill="${renk}"/>` +
      `<circle cx="320" cy="190" r="54" fill="none" stroke="#374151" stroke-width="10"/><rect x="236" y="150" width="168" height="110" rx="14" fill="none" stroke="#374151" stroke-width="10"/>` +
      `<text x="320" y="330" font-family="system-ui,sans-serif" font-size="36" font-weight="700" text-anchor="middle" fill="#1f2937">TEST MODU</text>` +
      `<text x="320" y="372" font-family="system-ui,sans-serif" font-size="22" text-anchor="middle" fill="#374151">örnek fotoğraf (gerçeği yalnızca yayında görünür)</text></svg>`;
  }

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
      const h = basliklar(input, init);
      const auth = h.get('Authorization') || '';
      const jeton = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const yol = url.pathname;
      const govde = () => { try { return JSON.parse((init && init.body) || '{}') || {}; } catch (e) { return {}; } };

      // Oturum (auth) uçları: taklit
      if (yol.startsWith('/auth/v1/')) {
        if (yol === '/auth/v1/user' && okuma) {
          if (jeton === JETON) return json(200, { email: 'test@localhost', user_metadata: { name: 'Test modu' } });
          if (jeton === YETKISIZ) return json(200, { email: 'yetkisiz@localhost', user_metadata: { name: 'Yetkisiz test' } });
          return json(401, { code: 401, msg: 'invalid JWT' });
        }
        if (yol === '/auth/v1/token' && method === 'POST') {
          if (url.searchParams.get('grant_type') === 'refresh_token' && govde().refresh_token === YENILEME && giris) {
            tut('Oturum yenilendi');
            return json(200, { access_token: JETON, refresh_token: YENILEME, expires_in: 3600, token_type: 'bearer' });
          }
          tut('Oturum yenilenemedi');
          return json(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
        }
        if (yol === '/auth/v1/logout' && method === 'POST') { tut('Oturum kapatıldı (' + (jeton === YETKISIZ ? 'yetkisiz hesap' : 'çıkış') + ')'); return new Response(null, { status: 204 }); }
        return engelle(method, 'oturum ' + yol, 401);
      }
      // Düzenleyici mi?
      if (yol === '/rest/v1/rpc/kx_is_editor' && method === 'POST') {
        if (jeton !== JETON && jeton !== YETKISIZ) jetonsuz('rpc/kx_is_editor');
        const evet = jeton === JETON && yetki();
        tut('Düzenleyici sorgusu → ' + (evet ? 'evet' : 'hayır'));
        return json(200, evet);
      }
      // Fotoğraflar: özel depo — test modunda örnek resim
      if (yol.startsWith('/storage/v1/')) {
        if (!okuma) return engelle(method, yol);
        if (jeton !== JETON) { jetonsuz('fotoğraf'); return json(400, { statusCode: '403', error: 'Unauthorized', message: 'jeton yok' }); }
        T.foto++;
        arayuzGuncelle();
        return new Response(new Blob([ornekFoto(yol)], { type: 'image/svg+xml' }), { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });
      }
      // KaliteX verisi (kf_forms, kx_ayarlar): gerçek veriden yalnızca okunur; sahte jeton dışarı gitmez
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

  // ── Görünüm ──
  let _pil = null, _panel = null;
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function arayuzGuncelle() {
    if (!_pil) return;
    const e = T.engellenen.length, j = T.jetonsuz.length;
    _pil.innerHTML = T.yeniSurum ? '🔄 Değişiklik var — yenile'
      : '🧪 TEST · ' + (giris ? (yetki() ? 'düzenleyici' : 'yetkisi kaldırıldı') : 'çıkış yapılmış') + (e ? ' · ⛔ ' + e : '') + (j ? ' · ⚠️ jetonsuz ' + j : '');
    _pil.classList.toggle('kxt-yeni', !!T.yeniSurum);
    if (_panel && _panel.style.display !== 'none') panelCiz();
  }
  function panelCiz() {
    const son = T.tutulan.slice(-20).reverse();
    _panel.innerHTML =
      '<div class="kxt-bas"><b>🧪 KaliteX Pano — test modu</b><button data-k="kapat" aria-label="Kapat">✕</button></div>' +
      '<p>Google girişi <b>taklit ediliyor</b>. KaliteX formları gerçek veriden yalnızca <b>okunuyor</b>; fotoğrafların yerine örnek resim gösteriliyor. Supabase\'e hiçbir şey yazılmıyor.</p>' +
      '<div class="kxt-satir"><span>Düzenleyici girişi</span><button data-k="giris" class="' + (giris ? 'kxt-acik' : '') + '">' + (giris ? 'AÇIK' : 'KAPALI') + '</button></div>' +
      '<div class="kxt-satir"><span>Düzenleyici yetkisi</span><button data-k="yetki" class="' + (yetki() ? 'kxt-acik' : '') + '">' + (yetki() ? 'VAR' : 'KALDIRILDI') + '</button></div>' +
      '<button data-k="yetkisiz" class="kxt-genis">Yetkisiz bir hesapla girişi dene</button>' +
      '<div class="kxt-alt">Supabase okuması: <b>' + T.okuma + '</b> · düzenleyici jetonu olmayan: <b>' + T.jetonsuz.length + '</b></div>' +
      '<div class="kxt-alt">Örnek fotoğraf: <b>' + T.foto + '</b> · durdurulan dış yazma: <b>' + T.engellenen.length + '</b></div>' +
      (son.length ? '<ul>' + son.map(x => '<li><code>' + esc(x.an.toLocaleTimeString('tr-TR')) + '</code> ' + esc(x.ne) + '</li>').join('') + '</ul>' : '') +
      '<button data-k="sifirla" class="kxt-genis">Test verisini sıfırla (bu tarayıcıdaki pano verisi silinir)</button>';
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
      .kxt-genis{width:100%;margin:6px 0;border:1px solid #f59e0b;background:#fffbeb;border-radius:8px;padding:8px;font-weight:600;cursor:pointer}
      .kxt-alt{font-size:12px;color:#374151;margin:2px 0}
      @media print{.kxt-cerceve,.kxt-pil,.kxt-panel{display:none!important}}`;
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
      else if (k === 'giris') {
        if (giris && typeof window.cikisYap === 'function') { window.cikisYap(false); _panel.style.display = 'none'; }
        else if (typeof window.girisYap === 'function') window.girisYap();
      } else if (k === 'yetki') { localStorage.setItem(LS_YETKI, yetki() ? '0' : '1'); arayuzGuncelle(); }
      else if (k === 'yetkisiz') {
        localStorage.setItem(LS_GIRIS, '0');
        history.replaceState(null, '', location.pathname + '#access_token=' + YETKISIZ + '&refresh_token=' + YENILEME + '&expires_in=3600&token_type=bearer');
        location.reload();
      } else if (k === 'sifirla') {
        if (confirm('Bu tarayıcıdaki test verisi (pano önbelleği, giriş benzetimi) silinecek. Gerçek veritabanı etkilenmez.')) location.href = '/__test/sifirla';
      }
    };
    document.body.appendChild(_panel);
    arayuzGuncelle();
    document.title = '🧪 ' + document.title;
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Gerçek Google girişi yerel adreste çalışmaz: giriş, Google dönüşünün taklidiyle yapılır (girisDonusu çalışır).
    if (typeof window.girisYap === 'function') {
      window.girisYap = () => {
        localStorage.setItem(LS_GIRIS, '1');
        history.replaceState(null, '', location.pathname + '#access_token=' + JETON + '&refresh_token=' + YENILEME + '&expires_in=3600&token_type=bearer');
        location.reload();
      };
    }
    if (typeof window.cikisYap === 'function') {
      const cikis = window.cikisYap;
      window.cikisYap = function () {
        localStorage.setItem(LS_GIRIS, '0'); giris = false;
        const r = cikis.apply(this, arguments);
        arayuzGuncelle();
        return r;
      };
    }
    arayuzKur();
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
