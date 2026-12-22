// KaliteX — yerel TEST sunucusu (bağımlılık yok, yalnızca Node.js)
//
// Çalıştırma: kalitex/kalite klasöründeki "TEST MODU.cmd" dosyasına çift tıkla
//             (ya da komut satırında: node _test/sunucu.mjs)
//
// Bu klasördeki kalite.html'i, yayınlamadan önce denemek için açar. Sayfaya
// _test/test-modu.js eklenir: gerçek veriler yalnızca okunur, hiçbir yazma
// Supabase'e ya da Drive'a gitmez. Sunucu dosyaları yalnızca okur, hiçbir şey yazmaz.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arsivIstegi, ANAHTAR } from '../../_test-ortak/arsiv.mjs'; // formlar girişsiz okunamıyorsa arşiv kopyasından

const TEST = path.dirname(fileURLToPath(import.meta.url));
const KOK = path.resolve(TEST, '..');
const ILK_PORT = Number(process.env.KX_TEST_PORT) || 8899;
const TURLER = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};

const surum = () => Math.round(fs.statSync(path.join(KOK, 'kalite.html')).mtimeMs);

// Test betiği uygulamanın her betiğinden ÖNCE çalışmalı (fetch'i sarmalar).
function enjekte(html) {
  const ek = `\n<script>window.__KX_TEST_SURUM=${surum()};</script>\n<script src="/__test/arsiv.js"></script>\n<script src="/__test/test-modu.js"></script>\n`;
  const m = /<meta\s+charset=[^>]*>/i.exec(html) || /<head[^>]*>/i.exec(html);
  if (!m) return null;
  const i = m.index + m[0].length;
  return html.slice(0, i) + ek + html.slice(i);
}

const SIFIRLA = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Test verisi sıfırlanıyor</title><body style="font-family:system-ui,sans-serif;padding:24px">Test verisi sıfırlanıyor…
<script>
(async () => {
  const duz = localStorage.getItem('kx_test_duzenleyici');
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
  if (duz !== null) localStorage.setItem('kx_test_duzenleyici', duz);
  try {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name: 'kalitex' }, { name: 'kx_test_yerel' }];
    await Promise.all(dbs.map(d => new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); })));
  } catch (e) {}
  try { if ('caches' in window) { const k = await caches.keys(); await Promise.all(k.map(x => caches.delete(x))); } } catch (e) {}
  try { if (navigator.serviceWorker) { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); } } catch (e) {}
  location.replace('/kalite.html');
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
    if (yol === '/' || yol === '/index.html') return gonder(res, 302, METIN, '', { Location: '/kalite.html' + u.search });
    if (yol === '/__test/test-modu.js') return gonder(res, 200, TURLER['.js'], fs.readFileSync(path.join(TEST, 'test-modu.js')));
    if (yol === '/__test/surum') return gonder(res, 200, TURLER['.json'], JSON.stringify({ m: surum() }));
    if (yol === '/__test/sifirla') return gonder(res, 200, TURLER['.html'], SIFIRLA);

    // Yalnızca uygulama dosyaları: klasör dışı, gizli (.) ve araç (_) dosyaları verilmez.
    const dosya = path.resolve(KOK, '.' + yol);
    const goreli = path.relative(KOK, dosya);
    const tur = TURLER[path.extname(dosya).toLowerCase()];
    const izinli = goreli && !goreli.startsWith('..') && !path.isAbsolute(goreli)
      && !goreli.split(path.sep).some(p => p.startsWith('.') || p.startsWith('_')) && tur;
    if (!izinli || !fs.existsSync(dosya) || !fs.statSync(dosya).isFile()) return gonder(res, 404, METIN, 'Bulunamadı');

    let govde = fs.readFileSync(dosya);
    if (goreli === 'kalite.html') {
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
    const url = `http://localhost:${port}/kalite.html`;
    console.log('');
    console.log('  KaliteX TEST MODU çalışıyor');
    console.log('  Gerçek veriler yalnızca okunur; Supabase\'e ve Drive\'a hiçbir şey yazılmaz.');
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
