/* DOCX Toplu PDF kancasının (window.DocxPdf, engine/app.js) gerçek tarayıcıda denenmesi: Edge ya da Chrome görünmez
   açılır, bu klasör GitHub Pages'teki gibi /docx/apps/ppx/ altında sunulur, GitHub API'si sahte depoyla karşılanır
   (tarayıcının geliştirici bağlantısıyla). Hiçbir şey internete gitmez. npm test'e dahil değildir: npm run test:docx-pdf
   Veri genel örnektir (1234567-FIRMA-MAKINE 1; çizimler programın örnek çizimleri).
   Denenenler: DOCX makine sayfası gibi aynı kökenli gizli çerçevede (ekran dışı, display:none değil) P&ID ve pnömatik
   sayfası ?docx-pdf=1 ile açılır; github.io adresindeki program kopyası çerçevede kilitlenmez, tek başına açılınca
   kilitli kalır; uret() %PDF baytı, sayfa sayısı ve DOCX'in ortak adını döner, art arda çağrılabilir; yanlış türde ve
   olmayan projede Türkçe hata; indirme, yazdırma ve depoya yazma yok. Ayrıca PDF düğmelerinin indirdiği dosyanın adı
   (tam belge, kapak, açıklama; iki dil seçilse de dil eki yok). */

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PpxDb = require('../ortak/ppx-db.js');
const PpxFs = require('../ortak/ppx-fs.js');
const PpxGitHub = require('../ortak/ppx-github.js');
const { createFakeGitHub } = require('./fake-github.js');

const ROOT = path.join(__dirname, '..');
const BASE_PATH = '/docx/apps/ppx/';
// github.io adı: sitedeki program kopyasının kilidi (ortak/ppx-boot.js > exposed) de denenir
const HOST = 'ben.github.io';
const PROJE = '1234567-FIRMA-MAKINE 1';
const VERI = process.env.PPX_VERI ? path.resolve(process.env.PPX_VERI) : null;
const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png',
  svg: 'image/svg+xml', ttf: 'font/ttf', json: 'application/json', csv: 'text/csv; charset=utf-8', txt: 'text/plain; charset=utf-8' };
// DOCX makine sayfasının yerine: aynı kökende boş bir sayfa
const PARENT = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>DOCX</title></head><body><p>makine sayfası</p></body></html>';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(ok, label, detail) {
  console.log(`${ok ? '✔' : '✖'} ${label}${!ok && detail ? `\n    ${detail}` : ''}`);
  if (!ok) failures += 1;
}

const toplam = (diller) => Object.values(diller || {}).reduce((a, b) => a + b, 0);
const enc = (obj) => new Uint8Array(Buffer.from(`${JSON.stringify(obj, null, 2)}\n`));

/** Programların klasörden aktardığı veriler ve genel adlı iki örnek proje (P&ID İngilizce, pnömatik ona bağlı) */
async function seedData(hub) {
  const db = PpxDb.createDb({ local: PpxDb.memoryLocal(), remote: PpxGitHub.createRemote({ repo: hub.id, token: hub.token, fetchFn: hub.fetchFn, klasor: 'ppx' }), flushMs: 3600000 });
  const walk = (dir, rel) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory()
    ? walk(path.join(dir, d.name), rel ? `${rel}/${d.name}` : d.name)
    : [{ file: path.join(dir, d.name), rel: rel ? `${rel}/${d.name}` : d.name }]));
  for (const source of ['P-IDX', 'PNOMATIKX']) {
    for (const { file, rel } of walk(path.join(ROOT, source), '')) {
      if (!PpxFs.IMPORT_RULES.some((r) => r.test(rel)) || /\/projects\//.test(rel) || rel.endsWith('.gitkeep') || fs.statSync(file).size > PpxFs.MAX_IMPORT_BYTES) continue;
      await db.write(rel, new Uint8Array(fs.readFileSync(file)));
    }
  }
  // Gerçek veriyle deneme (PPX_VERI=<docx-veri/ppx>): klasör yalnız okunur, projeler bellekteki sahte depoya girer
  if (VERI) {
    for (const { file, rel } of walk(VERI, '')) {
      if (!/^(P&ID|PNOMATIK)\/projects\//.test(rel) || rel.includes('.catisma-') || fs.statSync(file).size > PpxFs.MAX_IMPORT_BYTES) continue;
      await db.write(rel, new Uint8Array(fs.readFileSync(file)));
    }
  }
  const kimlik = { seriNo: '1234567', musteri: 'FIRMA', model: 'MAKINE 1', hazirlayan: 'Test', kontrol: 'Test', onay: 'Test' };
  const pid = require('../P-IDX/P&ID/codes/engine/samples/ornek.js').build();
  await db.write(`P&ID/projects/${PROJE}/proje.json`, enc(Object.assign({}, pid.meta, kimlik, { dil: 'en' })));
  await db.write(`P&ID/projects/${PROJE}/pid/cizim.json`, enc(pid.drawing));
  const pnx = require('../PNOMATIKX/PNOMATIK/codes/engine/samples/ornek.js').build();
  await db.write(`PNOMATIK/projects/${PROJE}/proje.json`, enc(Object.assign({}, pnx.meta, kimlik, { pidProje: PROJE })));
  await db.write(`PNOMATIK/projects/${PROJE}/pnomatik/cizim.json`, enc(pnx.drawing));
  for (let i = 0; i < 5 && (await db.sync()).pending; i += 1);
}

/* ─── GitHub Pages gibi sunucu: bu klasör /docx/apps/ppx/ altında, /docx/index.html makine sayfasının yerine ── */

function startSite() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/docx/index.html') {
      res.writeHead(200, { 'Content-Type': TYPES.html });
      res.end(PARENT);
      return;
    }
    const rel = url.pathname.startsWith(BASE_PATH) ? decodeURIComponent(url.pathname.slice(BASE_PATH.length)) : null;
    const file = rel && !rel.includes('..') ? path.join(ROOT, rel) : null;
    if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': TYPES[file.split('.').pop().toLowerCase()] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
      return;
    }
    res.writeHead(404, { 'Content-Type': TYPES.txt });
    res.end('yok');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

/* ─── Tarayıcı ve geliştirici bağlantısı ─────────────────── */

async function launchBrowser(sitePort) {
  const exe = BROWSERS.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('Edge ya da Chrome bulunamadı');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ppx-docx-pdf-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(exe, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    `--host-resolver-rules=MAP ${HOST} 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=http://${HOST}:${sitePort}`, 'about:blank'
  ], { stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) {
    try {
      const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      return { proc, profile, ws: info.webSocketDebuggerUrl };
    } catch {
      await sleep(100);
    }
  }
  throw new Error('Tarayıcı açılmadı');
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of listeners) fn(msg);
    }
  };
  const opened = new Promise((r) => { ws.onopen = r; });
  return {
    opened,
    send: (method, params, sessionId) => new Promise((resolve, reject) => {
      id += 1;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {}, sessionId }));
    }),
    on: (fn) => listeners.push(fn),
    close: () => ws.close()
  };
}

async function main() {
  const hub = createFakeGitHub({ owner: 'ben', name: 'docx-veri', token: 'gizli-anahtar' });
  await seedData(hub);
  const site = await startSite();
  const origin = `http://${HOST}:${site.port}`;
  const local = `http://127.0.0.1:${site.port}`;
  const browser = await launchBrowser(site.port);
  const client = cdp(browser.ws);
  await client.opened;
  const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppx-docx-pdf-indir-'));

  const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => client.send(method, params, sessionId);

  const errors = [];
  const downloads = [];
  const cors = [
    { name: 'Access-Control-Allow-Origin', value: '*' },
    { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, Accept' },
    { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, PUT, DELETE' },
    { name: 'Content-Type', value: 'application/json; charset=utf-8' }
  ];
  client.on(async (msg) => {
    if (msg.method === 'Browser.downloadWillBegin') downloads.push(msg.params.suggestedFilename);
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error' && !/404|Failed to load resource/.test(msg.params.entry.text)) errors.push(msg.params.entry.text);
    const quiet = (method, params) => send(method, params).catch(() => {});
    if (msg.method === 'Page.javascriptDialogOpening') quiet('Page.handleJavaScriptDialog', { accept: true });
    if (msg.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = msg.params;
    if (request.method === 'OPTIONS') {
      quiet('Fetch.fulfillRequest', { requestId, responseCode: 204, responseHeaders: cors });
      return;
    }
    const target = request.url.replace('https://api.github.com', '').replace(/^\/repos\/[^/]+\/docx-veri(?=[/?]|$)/i, `/repos/${hub.id}`);
    const res = await hub.handle(request.method, target, request.postData ? JSON.parse(request.postData) : null, request.headers);
    const headers = cors.concat(Object.entries(res.headers || {}).map(([name, value]) => ({ name, value: String(value) })));
    quiet('Fetch.fulfillRequest', { requestId, responseCode: res.status, responseHeaders: headers, body: Buffer.from(JSON.stringify(res.json)).toString('base64') });
  });
  await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.github.com/*', requestStage: 'Request' }] });

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const safeEval = (expression) => evaluate(expression).catch(() => undefined);
  async function waitFor(expression, label, timeout) {
    const end = Date.now() + (timeout || 30000);
    let last;
    while (Date.now() < end) {
      last = await safeEval(expression);
      if (last) return last;
      await sleep(150);
    }
    throw new Error(`Beklenen olmadı: ${label} (adres: ${await safeEval('location.href')})`);
  }
  const go = async (url) => {
    await send('Page.navigate', { url });
    await waitFor(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`, url);
  };
  const setKey = () => evaluate(`localStorage.setItem('docx_github', JSON.stringify({ token: 'gizli-anahtar', kullanici: 'ben', bitis: 0, kayit: Date.now() })), true`);
  const writes = () => hub.stats.post + hub.stats.patch + hub.stats.put;

  /** Makine sayfasının yapacağı gibi: gizli çerçeve, hazir, sonra uret; sonuç düz nesne olarak döner */
  const frameUrl = (tur) => `${origin}${BASE_PATH}${tur === 'pid' ? 'P-IDX/P%26ID' : 'PNOMATIKX/PNOMATIK'}/codes/cizim.html?docx-pdf=1`;
  const openFrame = (tur) => evaluate(`(async () => {
    const f = document.createElement('iframe');
    f.id = 'docxPdf-${tur}';
    f.style.cssText = 'position:fixed;left:-20000px;top:0;width:1400px;height:1000px;border:0';
    f.src = ${JSON.stringify(frameUrl(tur))};
    document.body.appendChild(f);
    await new Promise((r) => f.addEventListener('load', r, { once: true }));
    f.contentWindow.print = () => { window.__yazdirildi = (window.__yazdirildi || 0) + 1; };
    return true;
  })()`);
  const generate = (tur, belge) => evaluate(`(async () => {
    const w = document.getElementById('docxPdf-${tur}').contentWindow;
    if (!w.DocxPdf) return { hata: 'DocxPdf yok', adres: w.location.href };
    const t0 = performance.now();
    try {
      await w.DocxPdf.hazir;
      const r = await w.DocxPdf.uret(${JSON.stringify(belge)});
      const head = String.fromCharCode(...r.bayt.slice(0, 5));
      const text = new TextDecoder('latin1').decode(r.bayt);
      const count = Number((/\\/Type \\/Pages[^>]*\\/Count (\\d+)/.exec(text) || [])[1]);
      return { head, sayfa: r.sayfa, count, ad: r.ad, uyari: r.uyari, boyut: r.bayt.length, ms: Math.round(performance.now() - t0),
        uint8: r.bayt instanceof w.Uint8Array || r.bayt instanceof Uint8Array, pending: w.PpxBoot.db().status().pending, surum: w.DocxPdf.surum,
        // Her dilin tam belgesi (kapak + açıklama + çizim; açıklama tablosu dile göre uzayabilir); PDF TR, EN, DE'nin toplamı
        diller: w.eval("(() => { const ed = PidApp.editor; const asil = ed.project.dil; const out = {};"
          + " for (const l of ['tr', 'en', 'de']) { ed.project.dil = l; ed.ctx.lang = l; PidReport.invalidate();"
          + " out[l] = 1 + PidReport.pageCount(PidApp.state.pdfOptions) + ed.drawing.sheets.length; }"
          + " ed.project.dil = asil; ed.ctx.lang = asil; PidReport.invalidate(); return out; })()") };
    } catch (e) {
      return { hata: e.message };
    }
  })()`);
  const belge = (tur) => ({
    uygulama: 'ppx', tur, ad: PROJE, anahtar: PROJE, seri: '1234567',
    dosyalar: [{ yol: tur === 'pid' ? `P&ID/projects/${PROJE}/pid/cizim.json` : `PNOMATIK/projects/${PROJE}/pnomatik/cizim.json` }]
  });

  try {
    /* 1. github.io adresinde program kopyası tek başına açılınca kilitli kalır (yalnız DOCX çerçevesinde açılır) */
    await go(`${origin}/docx/index.html`);
    await setKey();
    await send('Page.navigate', { url: frameUrl('pid') });
    await waitFor(`!location.search.includes('docx-pdf') || (window.PpxBoot && PpxBoot.locked)`, 'tek başına kilit');
    const alone = await safeEval(`({ href: location.href, locked: !!(window.PpxBoot && PpxBoot.locked) })`);
    check(!alone || alone.locked || !/docx-pdf/.test(alone.href), 'github.io\'daki program sayfası çerçevesiz açılınca kilitli kalır', JSON.stringify(alone));
    // Kilit giriş ekranına yönlendirir; oradaki hatalar bu denemenin konusu değil
    errors.length = 0;

    /* 2. P&ID: aynı kökenli gizli çerçeve, hazir, uret */
    await go(`${origin}/docx/index.html`);
    const writesBefore = writes();
    await openFrame('pid');
    const pid = await generate('pid', belge('pid'));
    check(pid.head === '%PDF-' && pid.uint8, 'P&ID: uret %PDF baytı (Uint8Array) döner', JSON.stringify(pid).slice(0, 300));
    check(pid.sayfa === pid.count && pid.sayfa === toplam(pid.diller), 'P&ID: TR, EN, DE tam belgeleri tek PDF\'te (her dil kapak + açıklama + çizim)', `${pid.sayfa} / ${pid.count} / ${JSON.stringify(pid.diller)}`);
    check(pid.ad === `${PROJE} P&ID DIAGRAM.pdf`, 'P&ID: ad "<proje klasörü> P&ID DIAGRAM.pdf"', pid.ad);
    check(Array.isArray(pid.uyari), 'P&ID: uyari dizi', JSON.stringify(pid.uyari));
    console.log(`    P&ID: ${pid.sayfa} sayfa ${JSON.stringify(pid.diller)}, ${Math.round(pid.boyut / 1024)} KB, ${pid.ms} ms; uyarılar: ${JSON.stringify(pid.uyari)}`);
    const again = await generate('pid', belge('pid'));
    check(again.head === '%PDF-' && again.sayfa === pid.sayfa, 'P&ID: uret aynı çerçevede art arda çağrılabilir', JSON.stringify(again).slice(0, 200));
    const wrong = await generate('pid', belge('pnomatik'));
    check(/PNOMATIKX\/PNOMATIK\/codes\/cizim\.html\?docx-pdf=1/.test(wrong.hata || ''), 'P&ID sayfası pnömatik belgede doğru sayfayı söyleyen hata verir', JSON.stringify(wrong));
    const missing = await generate('pid', Object.assign(belge('pid'), { ad: 'makine1', anahtar: 'makine1', dosyalar: [{ yol: 'P&ID/projects/makine1/pid/cizim.json' }] }));
    check(/P&ID projesi açılamadı \(makine1\)/.test(missing.hata || ''), 'olmayan projede anlaşılır Türkçe hata', JSON.stringify(missing));

    /* 3. Pnömatik */
    await openFrame('pnomatik');
    const pnx = await generate('pnomatik', belge('pnomatik'));
    check(pnx.head === '%PDF-' && pnx.sayfa === pnx.count && pnx.sayfa === toplam(pnx.diller), 'Pnömatik: uret %PDF baytı döner, TR, EN, DE tek PDF\'te', JSON.stringify(pnx).slice(0, 300));
    check(pnx.ad === `${PROJE} PNEUMATIC DIAGRAM.pdf`, 'Pnömatik: ad "<proje klasörü> PNEUMATIC DIAGRAM.pdf"', pnx.ad);
    console.log(`    Pnömatik: ${pnx.sayfa} sayfa ${JSON.stringify(pnx.diller)}, ${Math.round(pnx.boyut / 1024)} KB, ${pnx.ms} ms; uyarılar: ${JSON.stringify(pnx.uyari)}`);
    const wrongPnx = await generate('pnomatik', belge('pid'));
    check(/P-IDX\/P&ID\/codes\/cizim\.html\?docx-pdf=1/.test(wrongPnx.hata || ''), 'pnömatik sayfası P&ID belgesinde doğru sayfayı söyleyen hata verir', JSON.stringify(wrongPnx));

    /* 3b. Gerçek veri (PPX_VERI verildiyse): her proje aynı çerçevelerde art arda */
    if (VERI) {
      for (const [tur, dir, file] of [['pid', 'P&ID', 'pid/cizim.json'], ['pnomatik', 'PNOMATIK', 'pnomatik/cizim.json']]) {
        const projects = fs.existsSync(path.join(VERI, dir, 'projects')) ? fs.readdirSync(path.join(VERI, dir, 'projects')) : [];
        for (const ad of projects.filter((p) => fs.existsSync(path.join(VERI, dir, 'projects', p, file)))) {
          const r = await generate(tur, { uygulama: 'ppx', tur, ad, anahtar: ad, seri: ad.split('-')[0], dosyalar: [{ yol: `${dir}/projects/${ad}/${file}` }] });
          check(r.head === '%PDF-' && r.sayfa === r.count && r.sayfa === toplam(r.diller) && r.ad === `${ad} ${tur === 'pid' ? 'P&ID' : 'PNEUMATIC'} DIAGRAM.pdf`,
            `gerçek veri ${tur}: ${r.ad || ad} · ${r.sayfa} sayfa ${JSON.stringify(r.diller)} · ${r.ms} ms${r.uyari && r.uyari.length ? ` · uyarı: ${r.uyari.join(' | ')}` : ''}`, r.hata);
        }
      }
    }

    /* 4. Yan etki yok */
    await sleep(1500);
    check(downloads.length === 0, 'kanca indirme başlatmaz', JSON.stringify(downloads));
    check(!(await evaluate('window.__yazdirildi || 0')), 'kanca yazdırma penceresi açmaz');
    check(writes() === writesBefore && pid.pending === 0 && pnx.pending === 0, 'depoya ve cihazdaki veritabanına yazılmaz', `yazma: ${writes() - writesBefore}, bekleyen: ${pid.pending}/${pnx.pending}`);
    check(pid.surum === 1, 'DocxPdf.surum 1');

    /* 5. PDF düğmelerinin indirdiği adlar (bilgisayardaki gibi açılış: 127.0.0.1, kilit yok) */
    await go(`${local}/docx/index.html`);
    await setKey();
    await go(`${local}${BASE_PATH}P-IDX/P%26ID/codes/cizim.html?proje=${encodeURIComponent(PROJE)}`);
    await waitFor(`typeof PidApp !== 'undefined' && PidApp.projectId === ${JSON.stringify(PROJE)} && !!PidReport.current()`, 'P&ID projesi açıldı');
    const nextDownload = async (action, label) => {
      const n = downloads.length;
      await evaluate(`(${action}), true`);
      await waitFor(`true`, label);
      const end = Date.now() + 60000;
      while (downloads.length === n && Date.now() < end) await sleep(150);
      return downloads[n];
    };
    const full = await nextDownload(`(PidApp.state.pdfOptions.langs = ['tr', 'en'], PidApp.openPdfDialog(), document.getElementById('pdfForm').requestSubmit())`, 'PDF İndir');
    check(full === `${PROJE} P&ID DIAGRAM.pdf`, 'P&ID "PDF İndir" (TR + EN): dil eki yok', full);
    const cover = await nextDownload('PidApp.exportCoverPdf()', 'kapak');
    check(cover === `${PROJE} P&ID DIAGRAM COVER.pdf`, 'P&ID kapak PDF\'i: "... P&ID DIAGRAM COVER.pdf"', cover);
    const report = await nextDownload('PidApp.exportReportPdf()', 'açıklama');
    check(report === `${PROJE} P&ID DIAGRAM DESCRIPTION.pdf`, 'P&ID açıklama PDF\'i: "... P&ID DIAGRAM DESCRIPTION.pdf"', report);
    await go(`${local}${BASE_PATH}PNOMATIKX/PNOMATIK/codes/cizim.html?proje=${encodeURIComponent(PROJE)}`);
    await waitFor(`typeof PidApp !== 'undefined' && PidApp.projectId === ${JSON.stringify(PROJE)} && !!PidReport.current()`, 'pnömatik projesi açıldı');
    const pnxFull = await nextDownload(`(PidApp.openPdfDialog(), document.getElementById('pdfForm').requestSubmit())`, 'pnömatik PDF İndir');
    check(pnxFull === `${PROJE} PNEUMATIC DIAGRAM.pdf`, 'Pnömatik "PDF İndir": "... PNEUMATIC DIAGRAM.pdf"', pnxFull);
    const pnxCover = await nextDownload('PidApp.exportCoverPdf()', 'pnömatik kapak');
    check(pnxCover === `${PROJE} PNEUMATIC DIAGRAM COVER.pdf`, 'Pnömatik kapak PDF\'i: "... PNEUMATIC DIAGRAM COVER.pdf"', pnxCover);
    const pnxReport = await nextDownload('PidApp.exportReportPdf()', 'pnömatik açıklama');
    check(pnxReport === `${PROJE} PNEUMATIC DIAGRAM DESCRIPTION.pdf`, 'Pnömatik açıklama PDF\'i: "... PNEUMATIC DIAGRAM DESCRIPTION.pdf"', pnxReport);

    check(errors.length === 0, 'sayfalarda betik hatası yok', errors.slice(0, 5).join('\n    '));
  } catch (e) {
    check(false, e.message);
    if (errors.length) console.log(`  Betik hataları:\n    ${errors.slice(0, 5).join('\n    ')}`);
  } finally {
    client.close();
    browser.proc.kill();
    site.server.close();
    await sleep(500);
    for (const dir of [browser.profile, downloadDir]) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* tarayıcı dosyaları bırakana kadar kalabilir */ }
    }
  }
  console.log(failures ? `\n${failures} denetim başarısız` : '\nTüm denetimler geçti');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
