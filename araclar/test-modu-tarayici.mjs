/* Test modunun gerçek tarayıcıda denemesi: node araclar/test-modu-tarayici.mjs
   Görünmez Chrome / Edge (geçici profil) geliştirici bağlantısıyla sürülür; örnek site ve örnek veri deposu geçici
   klasörde kurulur (gerçek veri kullanılmaz). Koruma (araclar/test-koruma.js) değişince çalıştırın; CI'da değildir.
   Denenenler: GitHub okuması test sunucusundan; her yazma yolu (fetch, Request, XHR, sendBeacon, başka site) reddedilir,
   çerçevedeki yazma üst penceredeki düğmede sayılır; klasörde oluşturma / silme reddedilir, yazma izni okuma iznine
   döner; kaydetme penceresi ve service worker kapalı; gerçek anahtar saklanmaz; canlı yenileme (stil yerinde, JS yalnız
   kullanan çerçeve, üst pencerenin dosyası üst pencere); sunucu yeniden başlayınca test verisi silinir, klasör tutamağı
   veritabanı kalır. */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { baslat } from './test-sunucu.mjs';

const TARAYICILAR = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];
const TARAYICI = TARAYICILAR.find((p) => fs.existsSync(p));
if (!TARAYICI) {
  console.log('Chrome / Edge bulunamadı: tarayıcı denemesi atlandı.');
  process.exit(0);
}

const GECICI = fs.mkdtempSync(path.join(os.tmpdir(), 'docx-test-modu-tarayici-'));
const UZAK = path.join(GECICI, 'uzak.git');
const VERI = path.join(GECICI, 'veri');
const SITE = path.join(GECICI, 'site');
const PROFIL = path.join(GECICI, 'profil');
const DEPO = 'ornek/veri';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let sorun = 0;
function kontrol(ok, ad, ayrinti) {
  console.log(`${ok ? '✔' : '✖'} ${ad}${!ok && ayrinti !== undefined ? `\n    ${typeof ayrinti === 'string' ? ayrinti : JSON.stringify(ayrinti)}` : ''}`);
  if (!ok) sorun += 1;
}
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim();
function yaz(kok, yol, icerik) {
  fs.mkdirSync(path.dirname(path.join(kok, yol)), { recursive: true });
  fs.writeFileSync(path.join(kok, yol), icerik);
}

/* ─── Örnek veri deposu ve site ── */
fs.mkdirSync(UZAK);
git(UZAK, 'init', '--bare', '-q', '--initial-branch=main');
const yazan = path.join(GECICI, 'yazan');
fs.mkdirSync(yazan);
git(yazan, 'init', '-q', '--initial-branch=main');
yaz(yazan, 'ornek/belge.json', '{"seri":"0000001"}\n');
git(yazan, 'add', '-A');
git(yazan, 'commit', '-q', '-m', 'ilk');
git(yazan, 'push', '-q', UZAK, 'main');
git(GECICI, 'clone', '-q', '--no-local', UZAK, VERI);

yaz(SITE, 'index.html', '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kabuk</title><link rel="stylesheet" href="kabuk.css"><script src="kabuk.js"></script></head>' +
  '<body><nav class="ray" style="position:fixed;left:0;top:0;bottom:0;width:60px"></nav><iframe id="c" src="apps/ornek/" style="margin-left:70px;width:600px;height:400px"></iframe></body></html>');
yaz(SITE, 'kabuk.css', 'body { margin: 0; }\n');
yaz(SITE, 'kabuk.js', 'window.kabukSurum = 1;\n');
yaz(SITE, 'apps/ornek/index.html', '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Örnek</title><link rel="stylesheet" href="stil.css"><script src="a.js"></script></head><body>örnek</body></html>');
yaz(SITE, 'apps/ornek/a.js', 'window.aSurum = 1;\n');
yaz(SITE, 'apps/ornek/stil.css', 'body { color: #111; }\n');
git(SITE, 'init', '-q');

let s = await baslat({ kok: SITE, veri: VERI, port: 0, sessiz: true, depo: DEPO });
const port = s.port;
const ADRES = s.adres;

/* ─── Tarayıcı ── */
const tarayici = spawn(TARAYICI, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${PROFIL}`, '--no-first-run',
  '--no-default-browser-check', '--window-size=1200,800', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsAdresi = await new Promise((resolve, reject) => {
  let metin = '';
  const sure = setTimeout(() => reject(new Error('tarayıcı açılmadı')), 30000);
  tarayici.stderr.on('data', (d) => {
    metin += d;
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(metin);
    if (m) { clearTimeout(sure); resolve(m[1]); }
  });
});
const cdpPort = new URL(wsAdresi).port;
let sayfa = null;
for (let i = 0; i < 50 && !sayfa; i += 1) {
  sayfa = (await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()).find((t) => t.type === 'page');
  if (!sayfa) await sleep(200);
}
const ws = new WebSocket(sayfa.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let sira = 0;
const bekleyen = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  const b = m.id && bekleyen.get(m.id);
  if (b) { bekleyen.delete(m.id); if (m.error) b.reject(new Error(m.error.message)); else b.resolve(m.result); }
};
const gonder = (method, params = {}) => new Promise((resolve, reject) => {
  sira += 1;
  bekleyen.set(sira, { resolve, reject });
  ws.send(JSON.stringify({ id: sira, method, params }));
});
async function calistir(ifade) {
  const r = await gonder('Runtime.evaluate', { expression: ifade, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}
await gonder('Page.enable');
await gonder('Runtime.enable');

async function bitir() {
  try { ws.close(); } catch { /* yok */ }
  tarayici.kill();
  await sleep(500);
  if (s) await s.kapat();
  await fs.promises.rm(GECICI, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }).catch(() => {});
  if (s) await fs.promises.rm(s.kaynak.nesneDizini, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }).catch(() => {});
}

try {
  await gonder('Page.navigate', { url: ADRES });
  await sleep(3000); // ilk açılış: test oturumu kurulur, sayfa bir kez yenilenir

  const temel = await calistir(`({
    acik: !!(window.__docxTest && window.__docxTest.acik && !window.__docxTest.hazirlaniyor),
    baslik: document.title, guvenli: window.isSecureContext, klasor: typeof showDirectoryPicker,
    kaydet: typeof window.showSaveFilePicker, hap: !!document.querySelector('docx-test-modu'),
    anahtar: JSON.parse(localStorage.getItem('docx_github') || '{}').token,
    cerceve: !!(document.getElementById('c').contentWindow.__docxTest)
  })`);
  kontrol(temel.acik && temel.hap && temel.cerceve, 'koruma üst pencerede ve çerçevede çalışıyor', temel);
  kontrol(temel.baslik === 'TEST · Kabuk', 'sekme başlığı TEST ile başlar', temel.baslik);
  kontrol(temel.guvenli && temel.klasor === 'function', `${new URL(ADRES).hostname} güvenli bağlam (klasör erişimi var)`, temel);
  kontrol(temel.kaydet === 'undefined', 'kaydetme penceresi kapalı (uygulamalar indirmeye düşer)');
  kontrol(temel.anahtar === 'docx-test-modu', 'ortak anahtar sahte');

  const k = await calistir(`(async () => {
    const o = {};
    const A = 'https://api.github.com/repos/${DEPO}';
    const r = await fetch(A + '/branches/main');
    o.okuma = r.status;
    o.bas = (await r.json()).commit.sha;
    o.put = (await fetch(A + '/contents/x.json', { method: 'PUT', headers: { Authorization: 'Bearer ghp_${'x'.repeat(36)}' }, body: '{}' })).status;
    o.istek = (await fetch(new Request(A + '/git/refs/heads/main', { method: 'PATCH', body: '{}' }))).status;
    o.disari = (await fetch('https://example.com/kayit', { method: 'POST', body: 'x' })).status;
    o.xhr = await new Promise((res) => { const x = new XMLHttpRequest(); x.open('DELETE', A + '/contents/x.json'); x.onload = () => res(x.status); x.onerror = () => res('hata'); x.send('{}'); });
    o.beacon = navigator.sendBeacon('https://example.com/b', 'x');
    try { await navigator.serviceWorker.register('/sw.js'); o.sw = 'kaydedildi'; } catch (e) { o.sw = e.name; }
    const kok = await navigator.storage.getDirectory();
    for (const [ad, is] of [['olustur', () => kok.getFileHandle('yeni.txt', { create: true })], ['klasor', () => kok.getDirectoryHandle('k', { create: true })], ['sil', () => kok.removeEntry('x')]]) {
      try { await is(); o[ad] = 'oldu'; } catch (e) { o[ad] = e.name; }
    }
    o.izin = await kok.queryPermission({ mode: 'readwrite' });
    localStorage.setItem('deneme', JSON.stringify({ token: 'github_pat_${'A1'.repeat(30)}' }));
    o.saklanan = JSON.parse(localStorage.getItem('deneme')).token;
    localStorage.removeItem('docx_github');
    o.anahtarKaldi = JSON.parse(localStorage.getItem('docx_github') || '{}').token;
    const c = document.getElementById('c').contentWindow;
    o.cerceve = (await c.fetch(A + '/contents/y.json', { method: 'PUT', body: '{}' })).status;
    o.sayac = Number(document.querySelector('docx-test-modu').shadowRoot.querySelector('.sayi').textContent);
    return o;
  })()`);
  kontrol(k.okuma === 200 && k.bas === git(VERI, 'rev-parse', 'origin/main'), 'GitHub okuması test sunucusundan, depodaki hâl', k);
  kontrol(k.put === 403 && k.istek === 403 && k.xhr === 403 && k.cerceve === 403, 'GitHub\'a yazma reddedilir (fetch, Request, XHR, çerçeve)', k);
  kontrol(k.disari === 403 && k.beacon === false, 'başka siteye yazma (POST, sendBeacon) reddedilir', k);
  kontrol(k.sw === 'NotSupportedError', 'service worker kaydedilmez', k.sw);
  kontrol(k.olustur === 'NotAllowedError' && k.klasor === 'NotAllowedError' && k.sil === 'NotAllowedError', 'klasörde oluşturma / silme reddedilir', k);
  kontrol(k.izin === 'granted', 'yazma izni sorusu okuma iznine döner (uygulama açılır)', k.izin);
  kontrol(k.saklanan === 'docx-test-modu' && k.anahtarKaldi === 'docx-test-modu', 'gerçek anahtar saklanmaz, sahte anahtar silinmez', k);
  kontrol(k.sayac >= 9, 'engellenenler (çerçevedekiler dahil) düğmede sayılır', k.sayac);

  /* Canlı yenileme */
  await calistir('window.__isaret = 1; document.getElementById("c").contentWindow.__isaret = 1; 1');
  yaz(SITE, 'apps/ornek/stil.css', 'body { color: #222; }\n');
  await sleep(2000);
  const stil = await calistir(`(() => {
    const c = document.getElementById('c').contentWindow;
    const l = [...c.document.querySelectorAll('link[rel=stylesheet]')];
    return { cerceve: c.__isaret, ust: window.__isaret, adres: l.map((x) => x.href) };
  })()`);
  kontrol(stil.cerceve === 1 && stil.ust === 1 && stil.adres.length === 1 && /stil\.css\?__test=/.test(stil.adres[0]), 'stil değişince yerinde yenilenir, sayfa yenilenmez', stil);
  yaz(SITE, 'apps/ornek/a.js', 'window.aSurum = 2;\n');
  await sleep(2500);
  const js = await calistir(`(() => { const c = document.getElementById('c').contentWindow; return { cerceve: c.__isaret, surum: c.aSurum, ust: window.__isaret }; })()`);
  kontrol(js.cerceve === undefined && js.surum === 2 && js.ust === 1, 'JS değişince yalnız onu kullanan çerçeve yenilenir', js);
  yaz(SITE, 'kabuk.js', 'window.kabukSurum = 2;\n');
  await sleep(3000);
  const ust = await calistir('({ isaret: window.__isaret, surum: window.kabukSurum, acik: !!(window.__docxTest && window.__docxTest.acik) })');
  kontrol(ust.isaret === undefined && ust.surum === 2 && ust.acik, 'üst pencerenin dosyası değişince üst pencere yenilenir', ust);
  const ayni = await calistir('window.__isaret = 1; 1');
  fs.writeFileSync(path.join(SITE, 'kabuk.js'), 'window.kabukSurum = 2;\n'); // aynı içerik
  await sleep(1500);
  kontrol(ayni === 1 && (await calistir('window.__isaret')) === 1, 'aynı içerikle kaydedince yenilenmez');

  /* Test oturumu: sunucu yeniden başlayınca test verisi silinir, klasör tutamağı veritabanı kalır */
  await calistir(`(async () => {
    const ac = (ad) => new Promise((r) => { const q = indexedDB.open(ad, 1); q.onupgradeneeded = () => q.result.createObjectStore('s'); q.onsuccess = () => { q.result.close(); r(); }; });
    await ac('documentx'); await ac('ornek-veri');
    localStorage.setItem('kalinti', '1');
    return 1;
  })()`);
  const eskiOturum = s.oturum;
  await s.kapat();
  s = null;
  s = await baslat({ kok: SITE, veri: VERI, port, sessiz: true, depo: DEPO });
  await sleep(6000); // olay bağlantısı yeniden kurulur, yeni oturum görülür, temizlenip yenilenir
  const yeni = await calistir(`(async () => ({
    oturum: localStorage.getItem('docx_test_oturum'), kalinti: localStorage.getItem('kalinti'),
    vt: (await indexedDB.databases()).map((d) => d.name).sort(),
    acik: !!(window.__docxTest && window.__docxTest.acik && !window.__docxTest.hazirlaniyor)
  }))()`);
  kontrol(yeni.oturum === s.oturum && yeni.oturum !== eskiOturum && yeni.acik, 'sunucu yeniden başlayınca yeni test oturumu', yeni);
  kontrol(yeni.kalinti === null && !yeni.vt.includes('ornek-veri'), 'önceki denemeler silindi', yeni);
  kontrol(yeni.vt.includes('documentx'), 'klasör tutamağı veritabanı kaldı', yeni.vt);
} catch (e) {
  kontrol(false, 'deneme yarıda kaldı', e.stack || String(e));
} finally {
  await bitir();
}
console.log(sorun ? `\n✖ ${sorun} sorun` : '\n✔ tarayıcı denemesi tamam');
process.exitCode = sorun ? 1 : 0;
