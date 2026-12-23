/* DOCX test modu: program kodu bu bilgisayardan canlı, veri docx-veri'den YALNIZ OKUNUR.

   Kullanım:  node araclar/test-sunucu.mjs [--port 5757] [--veri <docx-veri klasörü>] [--ref <ref>] [--acma]
              Windows'ta kökteki test-modu.cmd'ye çift tık aynısını yapar. Tarayıcıda http://docx-test.localhost:5757/ açılır.

   - Program: depo kökü (docx) olduğu gibi sunulur; git'in yoksaydığı dosyalar (veri/, projects/ …) ve .git sunulmaz.
     Her HTML sayfasına ilk betik olarak koruma eklenir (araclar/test-koruma.js: salt okunur, canlı yenileme).
     Dosya değişince onu kullanan çerçeve kendiliğinden yenilenir, stil yerinde değişir. Service worker kapalıdır.
     Sitenin ayrı adresleri (araclar/siteler.mjs) de yayındaki gibi karşılanır: /KaliteX/x → kalitex/kalite/x,
     /kalitex-ekip/x → kalitex/ekip/x … (yayına girmeyen dosya bu adreslerden sunulmaz). DOCX kabuğu KaliteX'i depodaki
     yolundan açar; Pano, Ekip ve Görev KaliteX'in kurallarını /KaliteX/kalite.html'den okur.
   - Veri: uygulamaların GitHub API isteği (api.github.com) koruma tarafından buraya, /__test/github/ altına yönlenir ve
     bilgisayardaki docx-veri kopyasının git nesnelerinden karşılanır. Varsayılan: GitHub'daki depo (main), açılışta ve
     uygulamalar sordukça en çok dakikada bir denetlenir; yeni nesneler docx-veri'ye değil geçici klasöre iner
     (docx-veri'de hiçbir dosya, dal ya da ref değişmez). --ref verilirse yalnız bilgisayardaki o ref okunur.
   - Yazma: bu sunucuda docx-veri'ye ya da GitHub'a yazan kod yoktur. GitHub'a yazma isteği (PUT/POST/PATCH/DELETE) 403;
     sitenin dosyalarına yalnız GET/HEAD. Tarayıcıda gerçek anahtar da yoktur (koruma sahte ortak anahtar koyar).
   - Deneme: standart paketin tanımlanması (kabuk/paket.js, tek commit'te yüzlerce dosya) burada denenebilsin diye korumanın
     denemeYaz'ı (DENEME_BASLIGI) ile gelen blob / ağaç / commit isteği karşılanır: nesneler geçici klasöre, dal başı belleğe
     yazılır, uygulamalar belgeleri görür. docx-veri ve GitHub değişmez; sunucu kapanınca ya da GitHub'da dal ilerleyince
     deneme biter.
   - Tarayıcıdaki test verisi (bu adresin IndexedDB / localStorage'ı) sunucu her başlatılışta silinir: uygulamalar veriyi
     taze indirir, önceki denemeler kalmaz.
   - Drive köprüsü (makine sayfası > Onayla → Drive): koruma Apps Script isteklerini /__test/drive'a yönlendirir; burası
     sahte köprüdür: test / belgeYukle'yi Kod.gs gibi denetler, PDF'i okuyup atar, aynı yol için aynı sahte dosya kimliğini
     döner (yerinde değişme). Hiçbir şey Google'a gitmez, diske yazılmaz. GET /__test/drive: son yüklemelerin özeti.
   - KaliteX'in girişsiz okunamayan tabloları (formlar): koruma, Supabase 401 verince sorguyu /__test/arsiv/<tablo>'ya sorar;
     yanıt bilgisayardaki docx-veri/kalitex arşivindendir (kalitex/_test-ortak/arsiv.mjs; KaliteX'in kendi test modları da).
   - Yalnız bu bilgisayardan açılır (127.0.0.1'i dinler, Host denetimi; başka siteden gelen istek reddedilir).
   Test: node araclar/test-modu-test.mjs */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { SITELER, yayindaMi } from './siteler.mjs';
import { arsivTablosu, sorgula } from '../kalitex/_test-ortak/arsiv.mjs';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KORUMA = path.join(KOK, 'araclar', 'test-koruma.js');
export const VARSAYILAN_PORT = 5757;
/* Sayfalar bu adla açılır: Chrome / Edge *.localhost'u bu bilgisayara yönlendirir ve güvenli bağlam sayar (klasör erişimi
   çalışır). 127.0.0.1 / localhost değildir: uygulamalar kendini yayındaki web sürümü gibi çalıştırır (LAYOUTX o adlarda
   masaüstü sunucusunu arar). 127.0.0.1 ile açılan sayfa bu ada yönlenir. */
export const TEST_ADI = 'docx-test.localhost';
const ILK_BEKLEME = 15000; // açılışta GitHub en çok bu kadar beklenir; gecikirse bilgisayardaki kopya, sonra güncellenir
const BELLEKTEN = 2 * 1024 * 1024; // bu boyuta kadar dosya bellekten sunulur (aynı içerikle kaydedilince yenileme olmaz)

const TURLER = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', cjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8', xml: 'application/xml; charset=utf-8',
  txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', csv: 'text/csv; charset=utf-8',
  yml: 'text/yaml; charset=utf-8', yaml: 'text/yaml; charset=utf-8', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  ico: 'image/x-icon', bmp: 'image/bmp', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  pdf: 'application/pdf', wasm: 'application/wasm', zip: 'application/zip', mp4: 'video/mp4', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', glb: 'model/gltf-binary', gltf: 'model/gltf+json'
};

// İzlenmeyen değişiklikler: git iç dosyaları, paketler, editör / indirme geçici dosyaları
const YOKSAY = /(^|\/)(\.git|node_modules|_site|__pycache__|\.pytest_cache)(\/|$)|(^|\/)(~\$[^/]*|[^/]*\.(tmp|swp|swx|crdownload|log)|4913|Thumbs\.db|desktop\.ini|\.DS_Store)$/i;

const ONAY = createRequire(import.meta.url)('../kabuk/onay-cekirdek.js');
const GOVDE_EN = 60 * 1024 * 1024; // istek gövdesi en çok (Apps Script'in sınırına yakın)
const DENEME_BASLIGI = 'x-docx-deneme'; // araclar/test-koruma.js > denemeYaz

/** Sahte Drive köprüsü (Kod.gs > doPost'un DOCX şifreli yolu): isteğin metni → köprünün yanıtı. PDF atılır, yalnız özeti
    yuklenenler'e girer (aynı yol aynı sahte kimliği alır: yerinde değişme). */
export function sahteKopru(metin, yuklenenler) {
  let v = null;
  try { v = JSON.parse(metin); } catch { v = null; }
  if (!v || typeof v !== 'object') return { ok: false, hata: 'İstek okunamadı' };
  if (!v.sifre) return { ok: false, hata: 'Yetkisiz istek' };
  if (v.islem === 'test') return { ok: true, docx: true, test: true, hesap: 'test-modu (sahte köprü)', klasor: ONAY.KOK_KLASOR, surum: 'test' };
  if (v.islem !== 'belgeYukle') return { ok: false, hata: 'Bilinmeyen işlem' };
  const adlar = [v.firma, v.makine, v.ad];
  if (!adlar.every(ONAY.adGecerli)) return { ok: false, hata: 'Geçersiz klasör ya da dosya adı' };
  if (!/\.pdf$/i.test(v.ad) || !String(v.ad).startsWith(`${v.makine} `) || !/^[0-9]{7}-/.test(v.makine)) return { ok: false, hata: 'Geçersiz PDF adı' };
  const bayt = Buffer.from(String(v.veri || ''), 'base64');
  if (bayt.length < 5 || bayt.subarray(0, 4).toString('latin1') !== '%PDF') return { ok: false, hata: 'PDF değil' };
  const yol = [ONAY.KOK_KLASOR, ...adlar].join('/');
  const id = `docx-test-${crypto.createHash('sha1').update(yol).digest('hex').slice(0, 16)}`;
  const yeni = !yuklenenler.some((x) => x.yol === yol);
  yuklenenler.unshift({ zaman: Date.now(), yol, boyut: bayt.length, id });
  yuklenenler.length = Math.min(yuklenenler.length, 20);
  return { ok: true, test: true, id, url: `https://drive.google.com/file/d/${id}/view`, boyut: bayt.length, yeni };
}

const YAZMA_RED = {
  message: 'TEST MODU: salt okunur, depoya yazma kapalı. Resource not accessible by personal access token',
  documentation_url: 'https://docs.github.com/rest',
  status: '403'
};

// Bu adreste kalmış eski bir service worker kaydı varsa kendini siler (test modunda önbellek olmaz)
const SW_KAPAT = `/* DOCX test modu: service worker kapalı */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
})()));
`;

/* ─── git ──────────────────────────────────────────────── */

function gitOrtam(ek) {
  // GIT_OPTIONAL_LOCKS=0: git status bile index dosyasını yeniden yazmaz
  return { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_OPTIONAL_LOCKS: '0', ...(ek || {}) };
}
const GIT_AYAR = ['-c', 'core.quotepath=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false'];

function git(cwd, args, { zaman = 60000, ortam, girdi } = {}) {
  return new Promise((resolve, reject) => {
    let p;
    try {
      p = spawn('git', [...GIT_AYAR, ...args], { cwd, env: gitOrtam(ortam), windowsHide: true });
    } catch (e) {
      reject(e);
      return;
    }
    const cikti = [];
    const hata = [];
    const sure = setTimeout(() => { try { p.kill(); } catch { /* yok */ } }, zaman);
    p.stdout.on('data', (d) => cikti.push(d));
    p.stderr.on('data', (d) => hata.push(d));
    p.on('error', (e) => { clearTimeout(sure); reject(e); });
    p.on('close', (kod) => {
      clearTimeout(sure);
      if (kod === 0) resolve(Buffer.concat(cikti).toString('utf8'));
      else reject(Object.assign(new Error(Buffer.concat(hata).toString('utf8').trim() || `git ${args[0]}: çıkış ${kod}`), { kod }));
    });
    p.stdin.on('error', () => {});
    p.stdin.end(girdi);
  });
}

/** Sürekli açık `git cat-file --batch` (ya da --batch-check): her nesne için yeni süreç açılmaz */
class NesneOkuyucu {
  constructor(cwd, kip, ortam) {
    this.cwd = cwd;
    this.kip = kip;
    this.ortam = ortam;
    this.p = null;
    this.kuyruk = [];
    this.bas = Buffer.alloc(0);
    this.govde = null;
  }

  baslat() {
    const p = spawn('git', [...GIT_AYAR, 'cat-file', this.kip], { cwd: this.cwd, env: gitOrtam(this.ortam), windowsHide: true });
    this.p = p;
    this.bas = Buffer.alloc(0);
    this.govde = null;
    p.stdout.on('data', (d) => this.al(d));
    p.stderr.on('data', () => {});
    p.stdin.on('error', () => {});
    p.on('error', () => this.bitti(p));
    p.on('close', () => this.bitti(p));
  }

  bitti(p) {
    if (this.p !== p) return;
    this.p = null;
    for (const i of this.kuyruk.splice(0)) i.reject(new Error('git cat-file kapandı'));
  }

  /** ad: nesne kimliği ya da git ifadesi (<kimlik>:<yol>, <kimlik>^{tree}); yoksa null */
  oku(ad) {
    if (!ad || /[\r\n\0]/.test(ad)) return Promise.resolve(null);
    if (!this.p) this.baslat();
    return new Promise((resolve, reject) => {
      this.kuyruk.push({ resolve, reject });
      this.p.stdin.write(`${ad}\n`);
    });
  }

  al(parca) {
    while (parca.length) {
      if (this.govde) {
        const g = this.govde;
        const n = Math.min(g.kalan, parca.length);
        g.parcalar.push(parca.subarray(0, n));
        g.kalan -= n;
        parca = parca.subarray(n);
        if (g.kalan === 0) {
          this.govde = null;
          const icerik = Buffer.concat(g.parcalar).subarray(0, g.boy);
          const i = this.kuyruk.shift();
          if (i) i.resolve({ sha: g.sha, tur: g.tur, boy: g.boy, icerik });
        }
        continue;
      }
      const nl = parca.indexOf(10);
      if (nl < 0) {
        this.bas = Buffer.concat([this.bas, parca]);
        return;
      }
      const satir = Buffer.concat([this.bas, parca.subarray(0, nl)]).toString('utf8');
      this.bas = Buffer.alloc(0);
      parca = parca.subarray(nl + 1);
      const m = /^([0-9a-f]{40,64}) (\w+) (\d+)$/.exec(satir);
      if (!m) { // "<ad> missing" ya da "ambiguous"
        const i = this.kuyruk.shift();
        if (i) i.resolve(null);
        continue;
      }
      const boy = Number(m[3]);
      if (this.kip === '--batch-check') {
        const i = this.kuyruk.shift();
        if (i) i.resolve({ sha: m[1], tur: m[2], boy });
        continue;
      }
      this.govde = { sha: m[1], tur: m[2], boy, kalan: boy + 1, parcalar: [] }; // +1: içerikten sonraki satır sonu
    }
  }

  /** Süreç gerçekten bitince çözülür (Windows'ta açık süreç klasörü kilitler) */
  kapat() {
    const p = this.p;
    this.p = null;
    for (const i of this.kuyruk.splice(0)) i.reject(new Error('git cat-file kapandı'));
    if (!p || p.exitCode !== null || p.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      const sure = setTimeout(resolve, 3000);
      p.once('close', () => { clearTimeout(sure); resolve(); });
      try { p.stdin.end(); p.kill(); } catch { resolve(); }
    });
  }
}

function kisi(s) {
  const m = /^(.*) <(.*)> (\d+) ([+-]\d{4})$/.exec(String(s || ''));
  if (!m) return { name: String(s || ''), email: '', date: new Date(0).toISOString() };
  return { name: m[1], email: m[2], date: new Date(Number(m[3]) * 1000).toISOString().replace('.000Z', 'Z') };
}

/** Ham commit nesnesi → GitHub'ın git/commits yanıtı */
function commitOku(sha, metin) {
  const ayrim = metin.indexOf('\n\n');
  const baslik = ayrim < 0 ? metin : metin.slice(0, ayrim);
  const ileti = ayrim < 0 ? '' : metin.slice(ayrim + 2).replace(/\n$/, '');
  let agac = '';
  const ebeveyn = [];
  let yazar = null;
  let isleyen = null;
  for (const s of baslik.split('\n')) {
    if (s.startsWith('tree ')) agac = s.slice(5);
    else if (s.startsWith('parent ')) ebeveyn.push(s.slice(7));
    else if (s.startsWith('author ')) yazar = kisi(s.slice(7));
    else if (s.startsWith('committer ')) isleyen = kisi(s.slice(10));
  }
  return {
    sha, node_id: '', url: '', html_url: '',
    author: yazar || kisi(''), committer: isleyen || yazar || kisi(''),
    tree: { sha: agac, url: '' },
    message: ileti,
    parents: ebeveyn.map((p) => ({ sha: p, url: '', html_url: '' })),
    verification: { verified: false, reason: 'unsigned', signature: null, payload: null }
  };
}

const kisalt = (s) => String(s || '').split('\n')[0].slice(0, 200);
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/* ─── Veri: GitHub API'sinin okuma uçları, docx-veri'nin git nesnelerinden ── */

export async function veriKaynagi({ dizin, depo, ref, getir = true, yenilemeMs = 60000, olay = () => {}, gunluk = () => {} }) {
  dizin = path.resolve(dizin);
  const gitDizini = await git(dizin, ['rev-parse', '--git-dir']).then((s) => s.trim()).catch(() => '');
  if (!gitDizini) {
    throw new Error(`Veri deposu bulunamadı: ${dizin}\n  docx-veri'nin bilgisayardaki kopyası gerekir (docx klasörünün yanında). Başka yerdeyse: --veri <klasör>`);
  }
  const uzakAdres = await git(dizin, ['remote', 'get-url', 'origin']).then((s) => s.trim()).catch(() => '');
  if (!depo) {
    const m = /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(uzakAdres);
    depo = m ? `${m[1]}/${m[2]}` : 'yerel/veri';
  }
  let dal = 'main';
  const sembol = await git(dizin, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).then((s) => s.trim()).catch(() => '');
  if (sembol.startsWith('origin/')) dal = sembol.slice('origin/'.length);
  else if (!uzakAdres) dal = (await git(dizin, ['symbolic-ref', '--quiet', '--short', 'HEAD']).then((s) => s.trim()).catch(() => '')) || 'main';
  const sig = (await git(dizin, ['rev-parse', '--is-shallow-repository']).then((s) => s.trim()).catch(() => 'false')) === 'true';
  // Sığ kopyada uzaktan alma .git/shallow dosyasını değiştirirdi: o zaman yalnız bilgisayardaki ref okunur
  const uzaktan = !ref && !!uzakAdres && getir && !sig;
  const yerelRef = ref || (uzakAdres ? `refs/remotes/origin/${dal}` : 'HEAD');

  // Depodan gelen yeni nesneler docx-veri'ye değil buraya iner; docx-veri'nin nesneleri yalnız okunur
  const asilNesneler = path.resolve(dizin, (await git(dizin, ['rev-parse', '--git-path', 'objects'])).trim());
  const nesneDizini = path.join(os.tmpdir(), 'docx-test-modu', `nesneler-${crypto.createHash('sha1').update(dizin.toLowerCase()).digest('hex').slice(0, 10)}`);
  fs.mkdirSync(path.join(nesneDizini, 'pack'), { recursive: true });
  fs.mkdirSync(path.join(nesneDizini, 'info'), { recursive: true });
  const ortam = { GIT_OBJECT_DIRECTORY: nesneDizini, GIT_ALTERNATE_OBJECT_DIRECTORIES: asilNesneler };
  const nesne = new NesneOkuyucu(dizin, '--batch', ortam);
  const denet = new NesneOkuyucu(dizin, '--batch-check', ortam);

  let bas = null;
  let basTarih = '';
  let sonAlma = 0;
  let hata = sig ? 'docx-veri sığ kopya: GitHub\'dan alınmıyor' : '';
  let suruyor = null;
  let yerelNot = '';
  let deneme = null; // { ata: denemenin başladığı gerçek kayıt, bas: denemenin son kaydı }

  const commitler = new Map();
  async function commitBilgisi(sha) {
    if (commitler.has(sha)) return commitler.get(sha);
    const n = await nesne.oku(sha);
    if (!n || n.tur !== 'commit') return null;
    const c = commitOku(n.sha, n.icerik.toString('utf8'));
    commitler.set(sha, c);
    if (commitler.size > 200) commitler.delete(commitler.keys().next().value);
    return c;
  }

  async function uzaktanAl() {
    const satir = (await git(dizin, ['ls-remote', uzakAdres, `refs/heads/${dal}`], { zaman: 30000 })).trim();
    const sha = satir.split(/\s+/)[0] || '';
    if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error(`depoda ${dal} dalı bulunamadı`);
    if (!(await denet.oku(`${sha}^{commit}`))) {
      // Yalnız nesneler iner (geçici klasöre): FETCH_HEAD yazılmaz, hiçbir dal ya da ref güncellenmez
      await git(dizin, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', uzakAdres, `refs/heads/${dal}`], { zaman: 300000, ortam });
      if (!(await denet.oku(`${sha}^{commit}`))) throw new Error('depodan alınan veri okunamadı');
    }
    return sha;
  }

  /** Dal başını yeniden belirler (GitHub'dan ya da bilgisayardaki ref'ten); değiştiyse olay */
  function guncelle() {
    if (suruyor) return suruyor;
    suruyor = (async () => {
      let yeni = null;
      if (uzaktan) {
        try {
          yeni = await uzaktanAl();
          hata = '';
        } catch (e) {
          hata = kisalt(e.message);
          gunluk(`! depoya ulaşılamadı: ${hata}`);
        }
      }
      // Deneme, GitHub'daki dal yerinde durdukça sürer; dal ilerlediyse gerçek veri gösterilir
      if (deneme && yeni) {
        if (yeni === deneme.ata) yeni = deneme.bas;
        else deneme = null;
      }
      // GitHub'a ulaşılamazsa son alınan hâl kalır; hiç alınmadıysa bilgisayardaki kopyanın ref'i
      if (!yeni) yeni = bas || await git(dizin, ['rev-parse', '--verify', '--quiet', `${yerelRef}^{commit}`], { ortam }).then((s) => s.trim()).catch(() => null);
      sonAlma = Date.now();
      if (yeni && yeni !== bas) await basaGec(yeni);
      return bas;
    })().finally(() => { suruyor = null; });
    return suruyor;
  }

  async function basaGec(yeni) {
    const eski = bas;
    bas = yeni;
    basTarih = await commitBilgisi(yeni).then((c) => (c ? c.committer.date : '')).catch(() => '');
    olay({ ...ozet(), ilk: !eski }); // ilk: açılıştaki ilk hâl (yeni veri değil)
  }

  async function basSha() {
    if (yenilemeMs === 0) await guncelle();
    else if (!bas) {
      // GitHub gecikirse bilgisayardaki kopyayla başlanır; GitHub'ın hâli gelince olay (uygulamalar yeniden eşitlenir)
      const bitti = await Promise.race([guncelle().then(() => true), new Promise((r) => setTimeout(r, ILK_BEKLEME, false))]);
      if (!bitti && !bas) {
        bas = await git(dizin, ['rev-parse', '--verify', '--quiet', `${yerelRef}^{commit}`], { ortam }).then((s) => s.trim()).catch(() => null);
        if (bas) basTarih = await commitBilgisi(bas).then((c) => (c ? c.committer.date : '')).catch(() => '');
      }
    } else if (Date.now() - sonAlma >= yenilemeMs && !suruyor) guncelle().catch(() => {});
    if (!bas) throw new Error('Veri deposunda dal başı bulunamadı');
    return bas;
  }

  async function yerelDurum() {
    try {
      const s = await git(dizin, ['status', '--porcelain', '--untracked-files=normal'], { zaman: 20000 });
      const n = s.split('\n').filter(Boolean).length;
      yerelNot = n ? `Bilgisayardaki docx-veri kopyasında gönderilmemiş ${n} değişiklik var: test modu yalnız depodaki (commit edilmiş) hâli gösterir.` : '';
    } catch { /* bilinmiyor */ }
    return yerelNot;
  }

  const ozet = () => ({
    depo, dal, bas, kisa: bas ? bas.slice(0, 7) : '', tarih: basTarih, sonAlma, hata, deneme: !!deneme,
    kaynak: uzaktan ? 'GitHub\'daki depo, yalnız okunur' : `bilgisayardaki kopya (${yerelRef}), yalnız okunur`,
    yerel: yerelNot
  });

  const dalAdiMi = (r) => r === 'HEAD' || r === dal || r === `heads/${dal}` || r === `refs/heads/${dal}`;

  /** "<kimlik|dal>[:<yol>]" → ağaç kimliği; yoksa 404, yol dosyaysa 422 (GitHub gibi) */
  async function agacCoz(ifade) {
    const i = ifade.indexOf(':');
    const rev = i < 0 ? ifade : ifade.slice(0, i);
    const yol = i < 0 ? '' : ifade.slice(i + 1).replace(/^\/+|\/+$/g, '');
    let kok;
    if (/^[0-9a-f]{40,64}$/i.test(rev)) kok = rev.toLowerCase();
    else if (dalAdiMi(rev)) kok = await basSha();
    else return { durum: 404 };
    const n = await denet.oku(yol ? `${kok}:${yol}` : `${kok}^{tree}`);
    if (!n) return { durum: 404 };
    if (n.tur !== 'tree') return { durum: 422 };
    return { durum: 200, sha: n.sha };
  }

  /** Commit'e çözülen ref (kimlik ya da varsayılan dal); yoksa null */
  async function commitCoz(rev) {
    if (dalAdiMi(rev)) return basSha();
    if (!/^[0-9a-f]{40,64}$/i.test(rev)) return null;
    const n = await denet.oku(`${rev.toLowerCase()}^{commit}`);
    return n ? n.sha : null;
  }

  const agaclar = new Map();
  async function agacListesi(sha, ozyineli) {
    const anahtar = `${sha}${ozyineli ? '/r' : ''}`;
    if (agaclar.has(anahtar)) {
      const v = agaclar.get(anahtar);
      agaclar.delete(anahtar);
      agaclar.set(anahtar, v);
      return v;
    }
    const cikti = await git(dizin, ['ls-tree', '-l', '-z', ...(ozyineli ? ['-r', '-t'] : []), sha], { ortam, zaman: 120000 });
    const liste = [];
    for (const kayit of cikti.split('\0')) {
      const m = /^(\d+) (\w+) ([0-9a-f]{40,64}) +(-|\d+)\t([\s\S]+)$/.exec(kayit);
      if (!m) continue;
      const e = { path: m[5], mode: m[1], type: m[2], sha: m[3], url: '' };
      if (m[2] === 'blob') e.size = Number(m[4]);
      liste.push(e);
    }
    agaclar.set(anahtar, liste);
    while (agaclar.size > 40) agaclar.delete(agaclar.keys().next().value);
    return liste;
  }

  const tamam = (govde) => ({ durum: 200, govde });
  const yok = (ileti = 'Not Found') => ({ durum: 404, govde: { message: ileti, documentation_url: 'https://docs.github.com/rest' } });
  const ham = (accept) => /application\/vnd\.github(\.v3)?\.raw/i.test(accept || '');
  const tanimsiz = new Set();

  function depoBilgisi() {
    const [sahip, ad] = depo.split('/');
    return {
      id: 1, node_id: '', name: ad, full_name: depo, private: true, visibility: 'private',
      owner: { login: sahip, type: 'User' }, default_branch: dal, archived: false, disabled: false,
      // push: uygulamaların bağlanma denetimi (ör. LAYOUTX) geçsin diye; yazma isteği yine her zaman 403
      permissions: { admin: false, maintain: false, push: true, triage: true, pull: true }
    };
  }

  /** GitHub REST isteği (yöntem, https://api.github.com/... adresi, Accept) → { durum, govde, tur? } */
  async function yanitla(yontem, url, accept) {
    if (yontem !== 'GET' && yontem !== 'HEAD') return { durum: 403, govde: YAZMA_RED, yazma: true };
    const yol = url.pathname;
    if (yol === '/user') return tamam({ login: 'test-modu', id: 0, node_id: '', type: 'User', name: 'Test modu (salt okunur)' });
    if (yol === '/rate_limit') {
      const r = { limit: 5000, used: 0, remaining: 5000, reset: Math.floor(Date.now() / 1000) + 3600 };
      return tamam({ resources: { core: r }, rate: r });
    }
    const m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(yol);
    if (!m) return yok();
    if (`${dec(m[1])}/${dec(m[2])}`.toLowerCase() !== depo.toLowerCase()) return yok();
    const alt = (m[3] || '').replace(/\/+$/, '');
    let k;
    if (alt === '') return tamam(depoBilgisi());
    if ((k = /^\/branches\/(.+)$/.exec(alt))) {
      if (!dalAdiMi(dec(k[1])) || dec(k[1]) === 'HEAD') return yok('Branch not found');
      const sha = await basSha();
      const c = await commitBilgisi(sha);
      return tamam({
        name: dal,
        commit: { sha, node_id: '', url: '', html_url: '', parents: c.parents,
          commit: { author: c.author, committer: c.committer, message: c.message, tree: c.tree, url: '', comment_count: 0, verification: c.verification } },
        protected: false
      });
    }
    if ((k = /^\/git\/refs?\/heads\/(.+)$/.exec(alt))) {
      if (dec(k[1]) !== dal) return yok();
      const sha = await basSha();
      return tamam({ ref: `refs/heads/${dal}`, node_id: '', url: '', object: { sha, type: 'commit', url: '' } });
    }
    if ((k = /^\/git\/commits\/([0-9a-f]{40,64})$/i.exec(alt))) {
      const c = await commitBilgisi(k[1].toLowerCase());
      return c ? tamam(c) : yok();
    }
    const commitYaniti = (c) => ({ sha: c.sha, node_id: '', url: '', html_url: '', parents: c.parents,
      commit: { author: c.author, committer: c.committer, message: c.message, tree: c.tree, url: '', comment_count: 0, verification: c.verification } });
    if ((k = /^\/commits\/([^/]+)$/.exec(alt))) {
      const sha = await commitCoz(dec(k[1]));
      const c = sha ? await commitBilgisi(sha) : null;
      return c ? tamam(Object.assign(commitYaniti(c), { files: [] })) : yok();
    }
    // Bir yolun kayıtları, yenisi önce (ana ekran: belgenin son değişikliği); olmayan yolda GitHub da boş liste verir
    if (alt === '/commits') {
      const bastan = await commitCoz(url.searchParams.get('sha') || dal);
      if (!bastan) return yok();
      const adet = Math.min(100, Math.max(1, Number(url.searchParams.get('per_page')) || 30));
      const sayfa = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const yolu = (url.searchParams.get('path') || '').replace(/^\/+|\/+$/g, '');
      const cikti = await git(dizin, ['log', `--max-count=${adet}`, `--skip=${(sayfa - 1) * adet}`, '--format=%H', bastan,
        ...(yolu ? ['--', `:(literal)${yolu}`] : [])], { ortam, zaman: 60000 });
      const liste = [];
      for (const sha of cikti.split('\n').filter(Boolean)) {
        const c = await commitBilgisi(sha);
        if (c) liste.push(commitYaniti(c));
      }
      return tamam(liste);
    }
    if ((k = /^\/git\/trees\/(.+)$/.exec(alt))) {
      const c = await agacCoz(dec(k[1]));
      if (c.durum === 422) return { durum: 422, govde: { message: 'Invalid tree info', documentation_url: 'https://docs.github.com/rest' } };
      if (c.durum !== 200) return yok();
      // GitHub: recursive parametresi verildiyse (değeri ne olursa olsun) bütün alt klasörler
      const tree = await agacListesi(c.sha, url.searchParams.has('recursive'));
      return tamam({ sha: c.sha, url: '', tree, truncated: false });
    }
    if ((k = /^\/git\/blobs\/([0-9a-f]{40,64})$/i.exec(alt))) {
      const n = await nesne.oku(k[1].toLowerCase());
      if (!n || n.tur !== 'blob') return yok();
      if (ham(accept)) return { durum: 200, govde: n.icerik, tur: 'application/octet-stream' };
      return tamam({ sha: n.sha, node_id: '', size: n.boy, url: '', content: n.icerik.toString('base64'), encoding: 'base64' });
    }
    if ((k = /^\/contents(?:\/(.*))?$/.exec(alt))) {
      const yolu = dec(k[1] || '').replace(/^\/+|\/+$/g, '');
      const kokSha = await commitCoz(url.searchParams.get('ref') || dal);
      if (!kokSha) return yok();
      const n = await denet.oku(yolu ? `${kokSha}:${yolu}` : `${kokSha}^{tree}`);
      if (!n) return yok();
      if (n.tur === 'tree') {
        const liste = await agacListesi(n.sha, false);
        return tamam(liste.map((e) => ({
          type: e.type === 'tree' ? 'dir' : e.type === 'commit' ? 'submodule' : 'file', size: e.size || 0, name: e.path,
          path: yolu ? `${yolu}/${e.path}` : e.path, sha: e.sha, url: '', git_url: '', html_url: '', download_url: null
        })));
      }
      if (n.tur !== 'blob') return yok();
      const b = await nesne.oku(n.sha);
      if (ham(accept)) return { durum: 200, govde: b.icerik, tur: 'application/octet-stream' };
      return tamam({ type: 'file', encoding: 'base64', size: b.boy, name: yolu.split('/').pop(), path: yolu,
        content: b.icerik.toString('base64'), sha: b.sha, url: '', git_url: '', html_url: '', download_url: null });
    }
    const desen = alt.replace(/[0-9a-f]{40,64}/gi, '<kimlik>');
    if (!tanimsiz.has(desen)) {
      tanimsiz.add(desen);
      gunluk(`? test modunun tanımadığı GitHub isteği: ${yontem} ${alt} (gerekirse araclar/test-sunucu.mjs > yanitla)`);
    }
    return yok();
  }

  /* ─── Deneme yazması: yalnız geçici nesne klasörü ve bellekteki dal başı ── */

  /** git'in gevşek nesne dosyası (geçici klasöre); döner: nesnenin kimliği */
  async function nesneYaz(tur, bayt) {
    const ham = Buffer.concat([Buffer.from(`${tur} ${bayt.length}\0`, 'latin1'), bayt]);
    const sha = crypto.createHash('sha1').update(ham).digest('hex');
    const yol = path.join(nesneDizini, sha.slice(0, 2), sha.slice(2));
    if (!fs.existsSync(yol)) {
      await fsp.mkdir(path.dirname(yol), { recursive: true });
      await fsp.writeFile(yol, zlib.deflateSync(ham));
    }
    return sha;
  }
  const kimlikMi = (s) => /^[0-9a-f]{40}$/.test(String(s));
  const yolGecerli = (y) => !!y && !/[\0\n\\]/.test(y) && y.split('/').every((p) => p && p !== '.' && p !== '..' && p.toLowerCase() !== '.git');
  const gecersiz = (ileti) => ({ durum: 422, govde: { message: ileti, documentation_url: 'https://docs.github.com/rest', status: '422' } });

  /** Ağaç: temel ağaç + girdiler (sha ya da content; sha null: silinir), geçici bir index dosyasında kurulur */
  async function agacYaz(govde) {
    const temel = await agacCoz(String(govde.base_tree || 'HEAD'));
    if (temel.durum !== 200) return gecersiz('Invalid base_tree');
    const satirlar = [];
    for (const e of Array.isArray(govde.tree) ? govde.tree : []) {
      if (!yolGecerli(e.path)) return gecersiz(`Invalid path: ${e.path}`);
      if (e.sha === null) { satirlar.push(`0 ${'0'.repeat(40)}\t${e.path}`); continue; }
      const sha = typeof e.content === 'string' ? await nesneYaz('blob', Buffer.from(e.content, 'utf8')) : String(e.sha);
      if (!kimlikMi(sha) || !(await denet.oku(`${sha}^{blob}`))) return gecersiz(`Invalid blob: ${e.path}`);
      satirlar.push(`100644 ${sha}\t${e.path}`);
    }
    const gecici = path.join(nesneDizini, `deneme-${crypto.randomBytes(6).toString('hex')}.index`);
    const o = { ortam: { ...ortam, GIT_INDEX_FILE: gecici }, zaman: 120000 };
    try {
      await git(dizin, ['read-tree', temel.sha], o);
      await git(dizin, ['update-index', '-z', '--index-info'], { ...o, girdi: satirlar.map((s) => `${s}\0`).join('') });
      return { durum: 201, govde: { sha: (await git(dizin, ['write-tree'], o)).trim(), url: '', truncated: false } };
    } finally {
      await fsp.rm(gecici, { force: true });
    }
  }

  async function commitYaz(govde) {
    const agac = kimlikMi(govde.tree) ? await denet.oku(`${govde.tree}^{tree}`) : null;
    const ebeveyn = Array.isArray(govde.parents) ? govde.parents : [];
    if (!agac || !ebeveyn.every(kimlikMi)) return gecersiz('Invalid tree or parents');
    const an = `Test modu <test-modu@${TEST_ADI}> ${Math.floor(Date.now() / 1000)} +0000`;
    const metin = `tree ${agac.sha}\n${ebeveyn.map((p) => `parent ${p}\n`).join('')}author ${an}\ncommitter ${an}\n\n${String(govde.message || '')}\n`;
    return { durum: 201, govde: await commitBilgisi(await nesneYaz('commit', Buffer.from(metin, 'utf8'))) };
  }

  /** Deneme isteği (POST git/blobs, git/trees, git/commits · PATCH git/refs/heads/<dal>); başka yazma yine 403 */
  async function denemeYaz(yontem, url, govde) {
    const m = /^\/repos\/([^/]+\/[^/]+)\/git\/(blobs|trees|commits|refs\/heads\/(.+))$/.exec(url.pathname);
    const red = { durum: 403, govde: YAZMA_RED, yazma: true };
    if (!m || dec(m[1]).toLowerCase() !== depo.toLowerCase() || !govde || typeof govde !== 'object') return red;
    if (yontem === 'POST' && m[2] === 'blobs') {
      const bayt = Buffer.from(String(govde.content || ''), govde.encoding === 'base64' ? 'base64' : 'utf8');
      return { durum: 201, govde: { sha: await nesneYaz('blob', bayt), url: '' } };
    }
    if (yontem === 'POST' && m[2] === 'trees') return agacYaz(govde);
    if (yontem === 'POST' && m[2] === 'commits') return commitYaz(govde);
    if (yontem !== 'PATCH' || !m[3] || dec(m[3]) !== dal) return red;
    const simdi = await basSha();
    const c = kimlikMi(govde.sha) ? await commitBilgisi(govde.sha) : null;
    if (!c || !c.parents.some((p) => p.sha === simdi)) return gecersiz('Update is not a fast forward');
    deneme = { ata: deneme ? deneme.ata : simdi, bas: c.sha };
    await basaGec(c.sha);
    return { durum: 200, govde: { ref: `refs/heads/${dal}`, node_id: '', url: '', object: { sha: c.sha, type: 'commit', url: '' } } };
  }

  const kapat = () => Promise.all([nesne.kapat(), denet.kapat()]);

  return { depo, dal, uzaktan, nesneDizini, guncelle, basSha, ozet, yerelDurum, yanitla, denemeYaz, kapat };
}

/* ─── Sunucu ───────────────────────────────────────────── */

/** HTML sayfasına korumayı ilk betik olarak ekler (<head>'in hemen başı). Yorumdaki ya da bir betiğin metnindeki
    "<head>" sayılmaz: etiket sayfanın ilk betiğinden önce olmalı. Belge türünden (<!DOCTYPE>) önceye hiç konmaz. */
export function korumaEkle(html) {
  const etiket = '<script src="/__test/koruma.js"></script>';
  const maske = html.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length));
  const ilkBetik = maske.search(/<script[\s>]/i);
  const sinir = ilkBetik < 0 ? maske.length : ilkBetik;
  for (const desen of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = desen.exec(maske);
    if (m && m.index < sinir) return html.slice(0, m.index + m[0].length) + etiket + html.slice(m.index + m[0].length);
  }
  return etiket + html;
}

/** Sitenin ayrı adresi (araclar/siteler.mjs) depodaki yoluna: 'KaliteX/x' → 'kalitex/kalite/x'. Adres değilse null,
    yayına girmeyen dosyaysa ''. Büyük-küçük harf yayındaki gibi önemlidir ('kalitex/…' depodaki yoldur, dokunulmaz). */
export function siteYolu(goreli) {
  const site = SITELER.find((x) => goreli === x.yol || goreli.startsWith(`${x.yol}/`));
  if (!site) return null;
  const ic = goreli.slice(site.yol.length + 1);
  if (ic && !yayindaMi(site, ic)) return '';
  return `${site.kaynak}/${ic}`;
}

/** Depodaki dosyanın sitedeki ayrı adresleri (canlı yenileme: o adresten okuyan sayfa da yenilenir) */
export function siteAdresleri(yol) {
  return SITELER.filter((x) => yol.startsWith(`${x.kaynak}/`) && yayindaMi(x, yol.slice(x.kaynak.length + 1)))
    .map((x) => `${x.yol}/${yol.slice(x.kaynak.length + 1)}`);
}

/** Sayfa açılışı mı (çerçeve dahil); fetch ile okunan HTML'e (şablon) koruma eklenmez */
function gezinmeMi(req) {
  const hedef = req.headers['sec-fetch-dest'];
  if (hedef) return ['document', 'iframe', 'frame', 'embed', 'object'].includes(hedef);
  return /text\/html/i.test(req.headers.accept || '');
}

export async function baslat(secenek = {}) {
  const kok = path.resolve(secenek.kok || KOK);
  const veriDizini = path.resolve(secenek.veri || process.env.DOCX_VERI || path.join(kok, '..', 'docx-veri'));
  const gunluk = secenek.sessiz ? () => {} : (metin) => console.log(`[${new Date().toLocaleTimeString('tr-TR')}] ${metin}`);
  const oturum = `${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  const istemciler = new Set();
  const yayinla = (olay, veri) => {
    const s = `event: ${olay}\ndata: ${JSON.stringify(veri)}\n\n`;
    for (const r of istemciler) { try { r.write(s); } catch { /* kapandı */ } }
  };

  const kaynak = await veriKaynagi({
    dizin: veriDizini, depo: secenek.depo, ref: secenek.ref, getir: secenek.getir !== false,
    yenilemeMs: secenek.yenilemeMs ?? 60000, gunluk,
    olay: (v) => {
      yayinla('veri', v);
      if (!v.ilk) gunluk(v.deneme ? `✎ deneme kaydı ${v.kisa}: yalnız bu oturumda görünür, depoya yazılmadı` : `⇣ depoda yeni veri: ${v.depo} @ ${v.kisa}`);
    }
  });
  // GitHub denetimi ve yerel kopyanın durumu arka planda: sunucu beklemeden açılır
  const ilkAlma = kaynak.guncelle().catch(() => null);
  kaynak.yerelDurum();

  // git'in yoksaydığı dosyalar sunulmaz (veri, çıktı …): yayındaki site de yalnız izlenen dosyalardan oluşur
  let yoksayilan = { dosyalar: new Set(), dizinler: [] };
  let yoksayZamani = 0;
  async function yoksayilanlariOku() {
    yoksayZamani = Date.now();
    const cikti = await git(kok, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], { zaman: 60000 }).catch(() => null);
    if (cikti === null) return;
    const dosyalar = new Set();
    const dizinler = [];
    for (const y of cikti.split('\0')) {
      if (!y) continue;
      if (y.endsWith('/')) dizinler.push(y.toLowerCase());
      else dosyalar.add(y.toLowerCase());
    }
    yoksayilan = { dosyalar, dizinler };
  }
  await yoksayilanlariOku();
  const yasakMi = (yol) => {
    const y = yol.toLowerCase();
    return /(^|\/)\.git(\/|$)/.test(y) || yoksayilan.dosyalar.has(y) || yoksayilan.dizinler.some((d) => y.startsWith(d));
  };

  // Sunulan dosyaların izi: aynı içerikle yeniden kaydedilince (ya da OneDrive dokununca) sayfa yenilenmez
  const izler = new Map();
  const ozetle = (b) => crypto.createHash('sha1').update(b).digest('hex');
  async function degistiMi(yol) {
    let st;
    try {
      st = await fsp.stat(path.join(kok, yol));
    } catch {
      izler.delete(yol);
      return true; // silindi
    }
    if (!st.isFile()) return false;
    const eski = izler.get(yol);
    if (eski && eski.boy === st.size && eski.zaman === st.mtimeMs) return false;
    let ozet = null;
    if (st.size <= BELLEKTEN) { try { ozet = ozetle(await fsp.readFile(path.join(kok, yol))); } catch { /* yok */ } }
    izler.set(yol, { boy: st.size, zaman: st.mtimeMs, ozet });
    return !(eski && ozet && eski.ozet === ozet);
  }

  const durum = () => ({ oturum, kok, veri: kaynak.ozet() });
  const driveYuklenenler = []; // sahte Drive köprüsüne gelenlerin özeti (yalnız bellekte)
  const korumaGoreli = path.relative(kok, KORUMA).split(path.sep).join('/');

  function hata(res, kod, ileti) {
    const b = Buffer.from(String(ileti || http.STATUS_CODES[kod] || ''), 'utf8');
    res.writeHead(kod, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': b.length });
    res.end(b);
  }
  function json(res, kod, govde) {
    const b = Buffer.from(JSON.stringify(govde), 'utf8');
    res.writeHead(kod, {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': b.length,
      'X-RateLimit-Limit': '5000', 'X-RateLimit-Remaining': '5000'
    });
    res.end(b);
  }

  /** İsteğin gövdesi; çok büyükse bağlantı kesilir ve null döner */
  async function govdeOku(req) {
    const parcalar = [];
    let boy = 0;
    for await (const p of req) {
      boy += p.length;
      if (boy > GOVDE_EN) { req.destroy(); return null; }
      parcalar.push(p);
    }
    return Buffer.concat(parcalar).toString('utf8');
  }

  async function testUcu(req, res, url, yontem) {
    // Başka bir siteden (tarayıcıdaki başka sekme) gelen istek reddedilir: veri yalnız test sayfalarına
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return hata(res, 403, 'Başka siteden erişilemez.');
    const yol = url.pathname;
    if (yol === '/__test/koruma.js') {
      const ayar = { oturum, veri: kaynak.ozet() };
      const metin = `window.__DOCX_TEST_AYAR = ${JSON.stringify(ayar)};\n${await fsp.readFile(KORUMA, 'utf8')}`;
      const b = Buffer.from(metin, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': b.length });
      return res.end(b);
    }
    if (yol === '/__test/olaylar') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 1500\n\n');
      res.write(`event: merhaba\ndata: ${JSON.stringify({ oturum, veri: kaynak.ozet() })}\n\n`);
      istemciler.add(res);
      req.on('close', () => istemciler.delete(res));
      return undefined;
    }
    if (yol === '/__test/durum') return json(res, 200, durum());
    if (yol === '/__test/veri-yenile' && yontem === 'POST') {
      await kaynak.guncelle();
      return json(res, 200, durum());
    }
    if (yol === '/__test/engel') return json(res, 403, YAZMA_RED);
    if (yol === '/__test/drive') {
      if (yontem !== 'POST') return json(res, 200, { yuklenenler: driveYuklenenler.map((x) => ({ zaman: x.zaman, yol: x.yol, boyut: x.boyut, id: x.id })) });
      const metin = await govdeOku(req);
      if (metin === null) return undefined;
      const v = sahteKopru(metin, driveYuklenenler);
      gunluk(v.ok && v.id ? `☁ sahte Drive köprüsü: ${driveYuklenenler[0].yol} (${Math.round(v.boyut / 1024)} KB) alındı, atıldı` : `☁ sahte Drive köprüsü: ${v.ok ? 'test' : `ret: ${v.hata}`}`);
      return json(res, 200, v);
    }
    if (yol.startsWith('/__test/arsiv/')) {
      const satirlar = arsivTablosu(yol.slice('/__test/arsiv/'.length));
      return satirlar ? json(res, 200, sorgula(satirlar, url.searchParams, req.headers.range)) : hata(res, 404, 'Arşivde yok.');
    }
    if (yol.startsWith('/__test/github/')) {
      const api = new URL(`${yol.slice('/__test/github'.length)}${url.search}`, 'https://api.github.com');
      let y;
      if (yontem !== 'GET' && yontem !== 'HEAD' && req.headers[DENEME_BASLIGI] === '1') {
        const metin = await govdeOku(req);
        if (metin === null) return undefined;
        let govde = null;
        try { govde = JSON.parse(metin); } catch { /* gövde JSON değil: reddedilir */ }
        y = await kaynak.denemeYaz(yontem, api, govde);
      } else y = await kaynak.yanitla(yontem, api, String(req.headers.accept || ''));
      if (y.yazma) gunluk(`✋ depoya yazma engellendi: ${yontem} ${api.pathname}`);
      if (Buffer.isBuffer(y.govde)) {
        res.writeHead(y.durum, { 'Content-Type': y.tur || 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': y.govde.length });
        return res.end(y.govde);
      }
      return json(res, y.durum, y.govde);
    }
    return hata(res, 404);
  }

  async function dosyaSun(req, res, url, yontem) {
    let goreli = path.posix.normalize(dec(url.pathname)).replace(/^\/+/, '');
    if (goreli.includes('\0') || goreli === '..' || goreli.startsWith('../')) return hata(res, 403, 'Geçersiz yol');
    // Sitenin ayrı adresleri yayındaki gibi (/KaliteX/… → kalitex/kalite/…)
    const sitede = siteYolu(goreli);
    if (sitede === '') return hata(res, 404, 'Yayında yok (araclar/siteler.mjs).');
    if (sitede) goreli = sitede;
    let tam = path.join(kok, goreli);
    if (tam !== kok && !tam.startsWith(kok + path.sep)) return hata(res, 403, 'Geçersiz yol');
    if (goreli && yasakMi(goreli)) return hata(res, 404, 'Test modunda sunulmaz (git yoksayıyor).');
    // Uygulama service worker kaydetmeye kalkarsa (koruma zaten kapatır) kendini silen bir betik alır
    if (req.headers['service-worker'] === 'script') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(SW_KAPAT);
    }
    let st;
    try { st = await fsp.stat(tam); } catch { return hata(res, 404, 'Bulunamadı'); }
    if (st.isDirectory()) {
      if (!url.pathname.endsWith('/')) {
        res.writeHead(301, { Location: `${url.pathname}/${url.search}`, 'Cache-Control': 'no-store' });
        return res.end();
      }
      tam = path.join(tam, 'index.html');
      goreli = goreli ? `${goreli.replace(/\/$/, '')}/index.html` : 'index.html';
      try { st = await fsp.stat(tam); } catch { return hata(res, 404, 'Bulunamadı'); }
    }
    const uzanti = path.extname(tam).slice(1).toLowerCase();
    const basliklar = { 'Content-Type': TURLER[uzanti] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    const sayfa = (uzanti === 'html' || uzanti === 'htm') && gezinmeMi(req);
    if (sayfa || st.size <= BELLEKTEN) {
      let govde = await fsp.readFile(tam);
      izler.set(goreli, { boy: st.size, zaman: st.mtimeMs, ozet: ozetle(govde) });
      if (sayfa) govde = Buffer.from(korumaEkle(govde.toString('utf8')), 'utf8');
      basliklar['Content-Length'] = govde.length;
      res.writeHead(200, basliklar);
      return res.end(yontem === 'HEAD' ? undefined : govde);
    }
    izler.set(goreli, { boy: st.size, zaman: st.mtimeMs, ozet: null });
    basliklar['Content-Length'] = st.size;
    res.writeHead(200, basliklar);
    if (yontem === 'HEAD') return res.end();
    fs.createReadStream(tam).on('error', () => res.destroy()).pipe(res);
    return undefined;
  }

  let hostlar = new Set();
  let asilHost = '';
  async function istek(req, res) {
    const host = String(req.headers.host || '').toLowerCase();
    if (!hostlar.has(host)) return hata(res, 403, `Test modu yalnız bu bilgisayardan açılır (http://${asilHost}/).`);
    const url = new URL(req.url, 'http://127.0.0.1');
    const yontem = String(req.method || 'GET').toUpperCase();
    // Sayfa 127.0.0.1 / localhost ile açıldıysa test adına geçer (uygulamalar orada yayındaki gibi çalışır)
    if (host !== asilHost && req.headers['sec-fetch-mode'] === 'navigate' && yontem === 'GET') {
      res.writeHead(302, { Location: `http://${asilHost}${url.pathname}${url.search}`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (yontem !== 'GET' && yontem !== 'HEAD' && url.pathname !== '/__test/drive') req.resume(); // gövde okunmaz (sahte Drive köprüsü okur, atar)
    if (url.pathname.startsWith('/__test/')) return testUcu(req, res, url, yontem);
    if (yontem !== 'GET' && yontem !== 'HEAD') return hata(res, 405, 'Test modu: sunucu yalnız okur.');
    return dosyaSun(req, res, url, yontem);
  }

  const sunucu = http.createServer((req, res) => {
    istek(req, res).catch((e) => {
      gunluk(`! istek hatası ${req.method} ${req.url}: ${kisalt(e.message)}`);
      if (!res.headersSent) hata(res, 500, e.message);
      else res.destroy();
    });
  });
  try {
    await new Promise((resolve, reject) => {
      sunucu.once('error', reject);
      sunucu.listen(secenek.port ?? VARSAYILAN_PORT, '127.0.0.1', resolve);
    });
  } catch (e) {
    await kaynak.kapat();
    throw e;
  }
  const port = sunucu.address().port;
  asilHost = `${TEST_ADI}:${port}`;
  hostlar = new Set([asilHost, `127.0.0.1:${port}`, `localhost:${port}`]);
  const nabiz = setInterval(() => { for (const r of istemciler) { try { r.write(': canli\n\n'); } catch { /* yok */ } } }, 25000);

  /* Canlı yenileme: değişen dosyalar toplanır, gerçekten değişenler sayfalara bildirilir */
  const bekleyen = new Set();
  let zamanlayici = null;
  let sayac = 0;
  async function bosalt() {
    const yollar = [...bekleyen];
    bekleyen.clear();
    const degisen = [];
    for (const y of yollar) {
      if (yasakMi(y)) continue;
      if (await degistiMi(y)) degisen.push(y);
    }
    if (Date.now() - yoksayZamani > 3000) yoksayilanlariOku().catch(() => {});
    if (!degisen.length) return;
    if (degisen.some((y) => y === 'araclar/test-sunucu.mjs')) gunluk('! test-sunucu.mjs değişti: geçmesi için test modunu kapatıp yeniden açın');
    sayac += 1;
    yayinla('degisti', { id: sayac, yollar: [...degisen, ...degisen.flatMap(siteAdresleri)], tamYenile: degisen.includes(korumaGoreli) });
    gunluk(`↻ ${degisen.slice(0, 4).join(', ')}${degisen.length > 4 ? ` +${degisen.length - 4}` : ''}`);
  }
  let izleyici = null;
  try {
    izleyici = fs.watch(kok, { recursive: true }, (_tur, ad) => {
      if (!ad) return;
      const yol = String(ad).split(path.sep).join('/');
      if (YOKSAY.test(yol)) return;
      bekleyen.add(yol);
      clearTimeout(zamanlayici);
      zamanlayici = setTimeout(() => { bosalt().catch((e) => gunluk(`! izleme: ${kisalt(e.message)}`)); }, 150);
    });
    izleyici.on('error', (e) => gunluk(`! dosya izleme durdu (canlı yenileme kapalı): ${kisalt(e.message)}`));
  } catch (e) {
    gunluk(`! dosya izlenemiyor (canlı yenileme kapalı): ${kisalt(e.message)}`);
  }

  async function kapat() {
    clearInterval(nabiz);
    clearTimeout(zamanlayici);
    try { if (izleyici) izleyici.close(); } catch { /* yok */ }
    for (const r of istemciler) { try { r.end(); } catch { /* yok */ } }
    istemciler.clear();
    await kaynak.kapat();
    await new Promise((r) => {
      sunucu.close(() => r());
      if (sunucu.closeAllConnections) sunucu.closeAllConnections();
    });
  }

  return { port, adres: `http://${asilHost}/`, yerelAdres: `http://127.0.0.1:${port}/`, oturum, kok, veriDizini, kaynak, ilkAlma, kapat };
}

/* ─── Komut satırı ─────────────────────────────────────── */

const YARDIM = `DOCX test modu: program bu bilgisayardan canlı, veri docx-veri'den yalnız okunur.

  node araclar/test-sunucu.mjs [seçenekler]

  --port <n>     Adres portu (varsayılan ${VARSAYILAN_PORT}; tarayıcı verisi porta göre ayrıdır)
  --veri <yol>   docx-veri'nin bilgisayardaki kopyası (varsayılan: docx'in yanındaki docx-veri)
  --ref <ref>    GitHub yerine bilgisayardaki kopyanın bu ref'ini oku (ör. HEAD)
  --acma         Tarayıcıyı açma`;

function argumanlar(liste) {
  const a = { acma: false };
  for (let i = 0; i < liste.length; i += 1) {
    const x = liste[i];
    const sonraki = () => liste[++i];
    if (x === '--port') a.port = Number(sonraki());
    else if (x.startsWith('--port=')) a.port = Number(x.slice(7));
    else if (x === '--veri') a.veri = sonraki();
    else if (x.startsWith('--veri=')) a.veri = x.slice(7);
    else if (x === '--ref') a.ref = sonraki();
    else if (x.startsWith('--ref=')) a.ref = x.slice(6);
    else if (x === '--acma' || x === '--no-open') a.acma = true;
    else if (x === '-h' || x === '--help' || x === '--yardim') a.yardim = true;
    else a.bilinmeyen = x;
  }
  return a;
}

function tarayiciAc(adres) {
  try {
    const p = process.platform === 'win32'
      ? spawn('cmd', ['/c', 'start', '', adres], { detached: true, stdio: 'ignore', windowsHide: true })
      : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [adres], { detached: true, stdio: 'ignore' });
    p.on('error', () => {});
    p.unref();
  } catch { /* tarayıcı açılamadı: adres ekranda */ }
}

function bilgiYaz(s) {
  const v = s.kaynak.ozet();
  const tarih = v.tarih ? new Date(v.tarih).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const satirlar = [
    '',
    '  DOCX TEST MODU · salt okunur',
    `  Adres:   ${s.adres}`,
    `  Program: ${s.kok}`,
    '           (bir dosya değişince onu kullanan sayfa kendiliğinden yenilenir)',
    `  Veri:    ${v.depo} · ${v.dal} @ ${v.kisa}${tarih ? ` (${tarih})` : ''}`,
    `           ${v.kaynak}: depoya ve bilgisayardaki klasörlere yazılmaz`
  ];
  if (!v.sonAlma) satirlar.push('  Not:     GitHub hâlâ denetleniyor; yeni veri gelirse açık sayfalar kendiliğinden eşitlenir');
  if (v.hata) satirlar.push(`  Uyarı:   depoya ulaşılamadı (${v.hata}); bilgisayardaki kopyanın son hâli gösteriliyor`);
  if (v.yerel) satirlar.push(`  Not:     ${v.yerel}`);
  satirlar.push('  Tarayıcıdaki test verisi bu başlatmada sıfırlanır. Kapatmak için Ctrl+C ya da bu pencereyi kapatın.', '');
  console.log(satirlar.join('\n'));
}

async function ana() {
  const a = argumanlar(process.argv.slice(2));
  if (a.yardim || a.bilinmeyen) {
    if (a.bilinmeyen) console.error(`Bilinmeyen seçenek: ${a.bilinmeyen}\n`);
    console.log(YARDIM);
    if (a.bilinmeyen) process.exitCode = 1;
    return;
  }
  const port = Number.isInteger(a.port) && a.port >= 0 ? a.port : VARSAYILAN_PORT;
  let s;
  try {
    s = await baslat({ port, veri: a.veri, ref: a.ref });
  } catch (e) {
    if (e && e.code === 'EADDRINUSE') {
      const adres = `http://${TEST_ADI}:${port}/`;
      const acik = await fetch(`http://127.0.0.1:${port}/__test/durum`, { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (acik && acik.oturum) {
        console.log(`Test modu zaten açık: ${adres}`);
        if (!a.acma) tarayiciAc(adres);
        return;
      }
      console.error(`Port ${port} başka bir program tarafından kullanılıyor. Başka port: --port ${port + 1}`);
    } else {
      console.error(`Test modu başlatılamadı: ${e && e.message ? e.message : e}`);
    }
    process.exitCode = 1;
    return;
  }
  await Promise.race([s.ilkAlma, new Promise((r) => setTimeout(r, 10000))]);
  bilgiYaz(s);
  if (!a.acma) tarayiciAc(s.adres);
  let kapaniyor = false;
  const bitir = () => {
    if (kapaniyor) return;
    kapaniyor = true;
    console.log('\nTest modu kapatılıyor…');
    s.kapat().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', bitir);
  process.on('SIGTERM', bitir);
}

const dogrudan = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (dogrudan) ana();
