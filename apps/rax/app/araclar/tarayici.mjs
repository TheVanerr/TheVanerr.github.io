// Başsız Edge / Chrome (DevTools protokolü) ve salt okunur sunucu: sayfa-tasma.mjs ve test-sayfalama.mjs ortak kullanır.
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.ttf': 'font/ttf', '.bmt': 'application/octet-stream' };

function safe(r, kok) {
  const abs = path.resolve(kok, decodeURIComponent(r || '').replace(/^\/+/, ''));
  if (abs !== kok && !abs.startsWith(kok + path.sep)) throw new Error('kök dışı yol');
  return abs;
}

/**
 * Salt okunur sunucu (app/araclar/sunucu.mjs'in okuma yolu): program (/, /app/…) appRoot'tan, veri dataRoot'tan;
 * __api/list ve __api/stat okunur, yazma / silme / klasör açma 403 alır (reddedilen listesine yazılır).
 * ek: { '/yol': () => içerik } — test sayfaları.
 */
export async function saltOkunurSunucu(appRoot, dataRoot, ek = {}) {
  const reddedilen = [];
  const programYolu = (p) => p === '/' || p === '/index.html' || p === '/app' || p.startsWith('/app/');
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      if (req.method !== 'GET' && req.method !== 'HEAD') { reddedilen.push(`${req.method} ${u.pathname}${u.search}`); res.writeHead(403); return res.end('salt okunur'); }
      if (ek[u.pathname]) { res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(ek[u.pathname]()); }
      if (u.pathname.startsWith('/__api/')) {
        const op = u.pathname.slice(7);
        const abs = safe(u.searchParams.get('path'), dataRoot);
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        if (op === 'list') {
          return res.end(JSON.stringify(fs.existsSync(abs) ? fs.readdirSync(abs, { withFileTypes: true }).map((e) => {
            if (e.isDirectory()) return { name: e.name, kind: 'dir' };
            const st = fs.statSync(path.join(abs, e.name));
            return { name: e.name, kind: 'file', size: st.size, mtime: st.mtimeMs };
          }) : []));
        }
        if (op === 'stat') return res.end(JSON.stringify({ exists: fs.existsSync(abs) }));
        return res.end('[]');
      }
      let abs = safe(u.pathname, programYolu(u.pathname) ? appRoot : dataRoot);
      if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) abs = path.join(abs, 'index.html');
      if (!fs.existsSync(abs)) { res.writeHead(404); return res.end('Bulunamadı'); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream', 'last-modified': fs.statSync(abs).mtime.toUTCString(), 'cache-control': 'no-store' });
      fs.createReadStream(abs).pipe(res);
    } catch (e) { res.writeHead(500); res.end(String(e.message)); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, reddedilen, kapat: () => server.close() };
}

/** Başsız tarayıcıyı açar. Dönüş: { cdp(method, params), js(ifade) → değer, hatalar, kapat() } */
export async function tarayiciAc({ genislik = 1400, yukseklik = 1200 } = {}) {
  const BROWSERS = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const exe = BROWSERS.find((b) => fs.existsSync(b));
  if (!exe) throw new Error('Edge ya da Chrome bulunamadı');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rax-tarayici-'));
  const dbgPort = 9300 + Math.floor(Math.random() * 500);
  const browser = spawn(exe, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, `--window-size=${genislik},${yukseklik}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  // Edge açılışta kendini yeniden başlatır ve spawn'ın süreci kapanır: asıl sürecin numarası tarayıcıdan sorulur
  let surec = 0;
  const surecSor = async () => {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${dbgPort}/json/version`)).json();
    const w = new WebSocket(webSocketDebuggerUrl);
    const yanit = await new Promise((r, x) => {
      w.addEventListener('open', () => w.send(JSON.stringify({ id: 1, method: 'SystemInfo.getProcessInfo' })), { once: true });
      w.addEventListener('message', (e) => r(JSON.parse(e.data)), { once: true });
      w.addEventListener('error', x, { once: true });
    });
    w.close();
    surec = ((yanit.result && yanit.result.processInfo) || []).filter((p) => p.type === 'browser').map((p) => p.id)[0] || 0;
  };
  // Kapanış: tarayıcı ve geçici profil klasörü (yaklaşık 450 MB) birlikte gider
  const bitir = () => {
    browser.kill();
    try { if (surec) process.kill(surec); } catch (e) { /* kapalı */ }
    for (let i = 0; i < 30; i += 1) {
      try { fs.rmSync(profile, { recursive: true, force: true }); return; } catch (e) { /* kapanan süreç dosyayı bırakmadı */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let hedef = null;
  for (let i = 0; i < 60 && !hedef; i += 1) {
    try { hedef = (await (await fetch(`http://127.0.0.1:${dbgPort}/json`)).json()).find((t) => t.type === 'page'); } catch (e) { /* başlıyor */ }
    if (!hedef) await sleep(200);
  }
  if (!hedef) { bitir(); throw new Error('Tarayıcıya bağlanılamadı'); }
  await surecSor().catch(() => {});
  const ws = new WebSocket(hedef.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let sayac = 0;
  const bekleyen = new Map();
  const hatalar = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && bekleyen.has(m.id)) { bekleyen.get(m.id)(m); bekleyen.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') hatalar.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text);
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++sayac;
    bekleyen.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const js = async (expr) => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: genislik, height: yukseklik, deviceScaleFactor: 1, mobile: false });
  /** Adresi açar, kosul (JS ifadesi) doğru olana kadar bekler */
  const ac = async (url, kosul) => {
    await cdp('Page.navigate', { url });
    for (let i = 0; i < 150; i += 1) {
      await sleep(200);
      try { if (await js(kosul)) return; } catch (e) { /* yükleniyor */ }
    }
    throw new Error(`Sayfa hazır olmadı: ${url}`);
  };
  /** Ekran görüntüsü (PNG) dosyaya: kutu { x, y, width, height } */
  const goruntu = async (dosya, kutu) => {
    const g = await cdp('Page.captureScreenshot', { format: 'png', clip: Object.assign({ scale: 1 }, kutu), captureBeyondViewport: true });
    fs.writeFileSync(dosya, Buffer.from(g.data, 'base64'));
  };
  const kapat = () => { try { ws.close(); } catch (e) { /* kapalı */ } bitir(); };
  return { cdp, js, ac, goruntu, hatalar, kapat };
}

/* Sayfa taşma ölçümü (tarayıcıda çalışır; window.__tasmaOlc(kök) → { sayfa, tasma: [{ sayfa, dil, kapak, bulgu }] }).
   Bulgu: (1) metin: içerik alanının (.page > .body: antet ile altbilgi arası) altından / sağından taşan metin satırı,
   görsel: taşan görsel / çizim; (2) gizli: overflow'u görünür olmayan bir kutuda (sayfa, hücre, altbilgi, SVG çizimi …)
   kutunun dışında kalan, yani kesilen ya da gizlenen metin. */
export const TASMA_OLC = String.raw`(() => {
  const TOL = 0.5;
  const kisa = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const yer = (el) => { const p = []; for (let e = el; e && !e.classList.contains('page'); e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '')); return p.slice(-4).join('>'); };
  function olc(rootEl) {
    const out = [];
    const sayfalar = [...rootEl.querySelectorAll('.page')];
    sayfalar.forEach((pg, i) => {
      const no = +(pg.dataset.page || i + 1);
      const dil = (pg.closest('[lang]') || {}).lang || '';
      const body = pg.querySelector(':scope > .body');
      const bulgu = [];
      if (body) {
        const b = body.getBoundingClientRect();
        const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        let n;
        while ((n = w.nextNode())) {
          if (!n.textContent.trim()) continue;
          r.selectNodeContents(n);
          const rects = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0);
          const tas = rects.filter((x) => x.bottom > b.bottom + TOL || x.right > b.right + TOL);
          if (tas.length) bulgu.push({ tur: 'metin', alt: Math.round(Math.max(...tas.map((x) => x.bottom)) - b.bottom), sag: Math.round(Math.max(...tas.map((x) => x.right)) - b.right), yer: yer(n.parentElement), metin: kisa(n.textContent) });
        }
        body.querySelectorAll('img, svg, canvas').forEach((im) => {
          const x = im.getBoundingClientRect();
          if (x.width && x.height && (x.bottom > b.bottom + TOL || x.right > b.right + TOL)) bulgu.push({ tur: 'görsel', alt: Math.round(x.bottom - b.bottom), sag: Math.round(x.right - b.right), yer: yer(im), metin: kisa(im.getAttribute('src') || im.tagName).slice(-60) });
        });
      }
      // Gizlenen metin: overflow'u görünür olmayan kutularda (sayfa, hücre, altbilgi, SVG çizimi …) kutunun dışında kalan
      // metin satırı. İçerik alanı (.body) yukarıda ölçüldü; bilerek kırpılan görseller (termal kesit) sayılmaz.
      [pg, ...pg.querySelectorAll('*')].forEach((el) => {
        if (el === body) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || (cs.overflowX === 'visible' && cs.overflowY === 'visible')) return;
        const k = el.getBoundingClientRect();
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        let n;
        while ((n = w.nextNode())) {
          if (!n.textContent.trim() || (body && el === pg && body.contains(n))) continue;
          r.selectNodeContents(n);
          // Satır kutusu (yazı tipinin üst / alt payı) harften geniştir: satır yönüne dik eksende 0,2 em pay verilir
          const ps = getComputedStyle(n.parentElement);
          const pay = 0.2 * parseFloat(ps.fontSize);
          const dikey = /^vertical/.test(ps.writingMode);
          const [pv, ph] = dikey ? [TOL, pay] : [pay, TOL];
          const tas = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0 && (x.bottom > k.bottom + pv || x.top < k.top - pv || x.right > k.right + ph || x.left < k.left - ph));
          if (tas.length) bulgu.push({ tur: 'gizli', alt: Math.round(Math.max(...tas.map((x) => x.bottom)) - k.bottom), sag: Math.round(Math.max(...tas.map((x) => x.right)) - k.right), yer: yer(n.parentElement), metin: kisa(n.textContent) });
        }
      });
      if (bulgu.length) out.push({ sayfa: no, dil, kapak: !body, bulgu });
    });
    return { sayfa: sayfalar.length, tasma: out };
  }
  window.__tasmaOlc = olc;
  return true;
})()`;
