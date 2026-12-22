// KaliteX Görev — yerel TEST sunucusu (bağımlılık yok, yalnızca Node.js)
//
// Çalıştırma: kalitex/gorev klasöründeki "TEST MODU.cmd" dosyasına çift tıkla
//             (ya da komut satırında: node _test/sunucu.mjs)
//
// Uygulamayı yayındaki adres düzeniyle açar:
//   /kalitex-gorev/       → bu klasördeki index.html (+ test betiği)
//   /KaliteX/kalite.html  → yan klasördeki kalite/kalite.html (yalnızca okunur; bağlantı anahtarı ve
//                           model listesi buradan alınır)
// Sayfaya _test/test-modu.js eklenir: KaliteX'in gerçek formları yalnızca okunur; görevler, şablonlar, PIN
// girişi ve yönetici (Google) girişi yalnızca tarayıcıda taklit edilir. Supabase'e hiçbir şey yazılmaz.
// Sunucu dosyaları yalnızca okur, hiçbir şey yazmaz.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arsivIstegi, ANAHTAR } from '../../_test-ortak/arsiv.mjs'; // formlar girişsiz okunamıyorsa arşiv kopyasından

const TEST = path.dirname(fileURLToPath(import.meta.url));
const KOK = path.resolve(TEST, '..');
const KALITEX = path.resolve(KOK, '..', 'kalite', 'kalite.html');
const UYGULAMA = '/kalitex-gorev/';
const ILK_PORT = Number(process.env.KXG_TEST_PORT) || 8896;
const TURLER = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'
};

const surum = () => Math.round(fs.statSync(path.join(KOK, 'index.html')).mtimeMs);

// Test betiği uygulamanın betiğinden ÖNCE çalışmalı (fetch'i sarmalar).
function enjekte(html) {
  const ek = `\n<script>window.__KXG_TEST_SURUM=${surum()};</script>\n<script src="/__test/arsiv.js"></script>\n<script src="/__test/test-modu.js"></script>\n`;
  const m = /<meta\s+charset=[^>]*>/i.exec(html) || /<head[^>]*>/i.exec(html);
  if (!m) return null;
  const i = m.index + m[0].length;
  return html.slice(0, i) + ek + html.slice(i);
}

const SIFIRLA = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Test verisi sıfırlanıyor</title><body style="font-family:system-ui,sans-serif;padding:24px">Test verisi sıfırlanıyor…
<script>
(async () => {
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
  try {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name: 'kalitex-gorev' }, { name: 'kxg_test_sunucu' }];
    await Promise.all(dbs.map(d => new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); })));
  } catch (e) {}
  try { if ('caches' in window) { const k = await caches.keys(); await Promise.all(k.map(x => caches.delete(x))); } } catch (e) {}
  try { if (navigator.serviceWorker) { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); } } catch (e) {}
  location.replace('${UYGULAMA}');
})();
</script></body></html>`;

function gonder(res, kod, tur, govde, bas) {
  res.writeHead(kod, Object.assign({ 'Content-Type': tur, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, bas || {}));
  res.end(govde);
}
const METIN = 'text/plain; charset=utf-8';

const sunucu = http.createServer((req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return gonder(res, 405, METIN, 'Test sunucusu yalnızca okur.');
    const u = new URL(req.url, 'http://yerel');
    if (arsivIstegi(req, res, u)) return;
    const yol = decodeURIComponent(u.pathname);
    if (yol === '/' || yol === '/kalitex-gorev' || yol === '/index.html') return gonder(res, 302, METIN, '', { Location: UYGULAMA + u.search });
    if (yol === '/__test/test-modu.js') return gonder(res, 200, TURLER['.js'], fs.readFileSync(path.join(TEST, 'test-modu.js')));
    if (yol === '/__test/surum') return gonder(res, 200, TURLER['.json'], JSON.stringify({ m: surum() }));
    if (yol === '/__test/sifirla') return gonder(res, 200, TURLER['.html'], SIFIRLA);
    // KaliteX'ten yalnızca kalite.html okunur (bağlantı anahtarı ve modeller için) — olduğu gibi, değiştirilmeden
    if (yol === '/KaliteX/kalite.html') {
      if (!fs.existsSync(KALITEX)) return gonder(res, 404, METIN, 'KaliteX klasörü bulunamadı');
      return gonder(res, 200, TURLER['.html'], req.method === 'HEAD' ? undefined : fs.readFileSync(KALITEX));
    }
    if (!yol.startsWith(UYGULAMA)) return gonder(res, 404, METIN, 'Bulunamadı');

    // Yalnızca uygulama dosyaları: klasör dışı, gizli (.) ve araç (_) dosyaları verilmez.
    const ic = yol.slice(UYGULAMA.length) || 'index.html';
    const dosya = path.resolve(KOK, '.' + path.sep + ic);
    const goreli = path.relative(KOK, dosya);
    const tur = TURLER[path.extname(dosya).toLowerCase()];
    const izinli = goreli && !goreli.startsWith('..') && !path.isAbsolute(goreli)
      && !goreli.split(path.sep).some(p => p.startsWith('.') || p.startsWith('_')) && tur;
    if (!izinli || !fs.existsSync(dosya) || !fs.statSync(dosya).isFile()) return gonder(res, 404, METIN, 'Bulunamadı');

    let govde = fs.readFileSync(dosya);
    if (goreli === 'index.html') {
      const html = enjekte(govde.toString('utf8'));
      // Test betiği eklenemezse sayfa korumasız açılmasın
      if (!html) return gonder(res, 500, METIN, 'Test modu sayfaya eklenemedi; sayfa açılmadı.');
      govde = Buffer.from(html, 'utf8');
    }
    gonder(res, 200, tur, req.method === 'HEAD' ? undefined : govde);
  } catch (e) {
    gonder(res, 500, METIN, 'Hata: ' + e.message);
  }
});

function yerelAdresler() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

function baslat(port, deneme = 0) {
  sunucu.once('error', e => {
    if (e.code === 'EADDRINUSE' && deneme < 10) return baslat(port + 1, deneme + 1);
    console.error('Sunucu başlatılamadı:', e.message);
    process.exit(1);
  });
  sunucu.listen(port, '0.0.0.0', () => {
    const url = `http://localhost:${port}${UYGULAMA}`;
    console.log('');
    console.log('  KaliteX Görev TEST MODU çalışıyor');
    console.log('  KaliteX formları yalnızca okunur. Görevler, şablonlar, PIN ve yönetici girişi yalnızca');
    console.log('  bu tarayıcıda tutulur; Supabase\'e hiçbir şey yazılmaz. Test PIN\'i: 1234');
    console.log('');
    console.log('  Bu bilgisayarda:  ' + url);
    for (const ip of yerelAdresler()) console.log(`  Telefonda (aynı Wi-Fi):  http://${ip}:${port}/?test=${ANAHTAR}`);
    console.log('');
    console.log('  Windows güvenlik duvarı izin isterse "Özel ağlar"a izin ver (yalnızca telefon için gerekir).');
    console.log('  Kapatmak için bu pencereyi kapat ya da Ctrl+C.');
    console.log('');
    if (process.platform === 'win32' && !process.env.KX_TEST_TARAYICI_ACMA) exec(`start "" "${url}"`);
  });
}

baslat(ILK_PORT);
