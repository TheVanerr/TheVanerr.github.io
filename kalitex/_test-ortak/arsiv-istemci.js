/* KaliteX TEST MODU (dört uygulama): gerçek veriyi okuma. Test sunucusu bunu test-modu.js'ten önce sayfaya ekler.
   Önce Supabase'e girişsiz sorulur. Okuma kapalıysa (401: supabase-okuma-kapat.sql çalıştırılmış) ve taklit edilen
   kullanıcının yetkisi varsa aynı sorguyu test sunucusu bilgisayardaki arşiv kopyasından yanıtlar (arsiv.mjs). */
(function () {
  'use strict';
  const gercekFetch = window.fetch.bind(window);
  function uyar(metin) {
    if (document.getElementById('kxt-uyari')) return;
    const d = document.createElement('div');
    d.id = 'kxt-uyari';
    d.textContent = '🧪 ' + metin;
    d.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:2147483002;background:#fffbeb;color:#1f2937;border:2px solid #f59e0b;border-radius:8px;padding:8px 12px;font:13px/1.4 system-ui,sans-serif;cursor:pointer';
    d.onclick = () => d.remove();
    (document.body || document.documentElement).appendChild(d);
  }
  window.__kxTestOku = async function (adres, init, yetkili) {
    const r = await gercekFetch(adres, init);
    if (r.status !== 401 || !yetkili) return r;
    const u = new URL(adres), range = new Headers(init && init.headers).get('Range');
    const a = await gercekFetch('/__test/arsiv' + u.pathname.slice('/rest/v1'.length) + u.search, { headers: range ? { Range: range } : {}, cache: 'no-store' });
    if (a.ok) return a;
    const metin = await a.text();
    if (metin) uyar(metin);
    return r;
  };
})();
