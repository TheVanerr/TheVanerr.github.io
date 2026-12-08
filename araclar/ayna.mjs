#!/usr/bin/env node
/* Yayın aynaları: docx tek kaynaktır; araclar/aynalar.json'daki klasörler kendi GitHub depolarına birebir kopyalanır.
   Böylece eski adresler (GitHub Pages: KaliteX, kalitex-ekip, kalitex-gorev, kalitex-pano, P-PX) ve telefonlara kurulu
   uygulamalar hiç değişmez. Aynalar elle düzenlenmez.

   Kural: kaynak klasörün git'te izlenen dosyaları − "haric" = aynanın bütün içeriği (fazlası aynadan silinir).
   İçerik git'in sakladığı hâliyle (blob) yazılır: satır sonu ve çalışma kopyası aynayı etkilemez. Ayna üstüne yeni
   commit eklenir (geçmiş silinmez, zorla gönderme yok).

   Koruma: aynaya son eşitlemeden sonra docx dışından içerik değişikliği gelmişse (eski klasörden gönderme, GitHub'da
   elle düzenleme) ayna YAZILMAZ, iş hata verir: o değişiklik önce docx'e taşınmalıdır. Son eşitleme = botun "docx@"
   commit'i ya da aynalar.json'daki "baslangic" commit'i (docx'e taşındığı andaki hâl). İçeriği değiştirmeyen commit'ler
   (KaliteX'in boş "keep-alive" commit'i gibi) sorun değildir. Bilerek ezmek için: Actions → Aynalar → Run workflow → zorla.

   node araclar/ayna.mjs --kuru [--ad <ayna>] [--hedef-kok <klasör>] [--calisma]
       Ne değişeceğini ve korumanın durumunu gösterir, hiçbir yere yazmaz. Ayna deposu geçici klasöre salt okunur
       klonlanır; --hedef-kok verilirse <klasör>/<depo adı> altındaki güncel klon kullanılır. --calisma: commit
       edilmemiş değişiklikler ve git'e eklenmemiş (.gitignore'da olmayan) dosyalar da sayılır ("şimdi gönderilse?").
   node araclar/ayna.mjs --gonder --ad <ayna> [--zorla]
       CI (.github/workflows/aynalar.yml): AYNA_ANAHTARI ortam değişkenindeki dağıtım anahtarıyla (SSH, yalnız o depoya
       yazabilir) klonlar, eşitler; değişiklik varsa "docx@<commit>: <konu>" mesajıyla commit + push (commit = aynaya
       giren dosyaları en son değiştiren docx commit'i). Değişiklik yoksa yalnız yazma iznini dener (push --dry-run).
       Anahtar tanımlı değilse uyarı verir ve atlar (hata vermez). AYNA_ZORLA=true, --zorla ile aynı. */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AYAR_DOSYASI = path.join(KOK, 'araclar', 'aynalar.json');
const BOT_ADI = 'github-actions[bot]';
const BOT_EPOSTA = '41898282+github-actions[bot]@users.noreply.github.com';
/** Aynanın son eşitlemesi en çok bu kadar commit geride aranır (araya yalnız boş keep-alive commit'leri girer) */
const DERINLIK = 50;

function git(cwd, args, { env, input, buffer } = {}) {
  return execFileSync('git', ['-c', 'core.quotepath=off', ...args], {
    cwd, env: env || process.env, input, maxBuffer: 1 << 30,
    encoding: buffer ? undefined : 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  });
}

export function ayarlar(dosya = AYAR_DOSYASI) {
  return JSON.parse(fs.readFileSync(dosya, 'utf8')).aynalar;
}

const kacis = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Yol (kaynak klasöre göre) "haric" listesine giriyor mu? "klasor/" önek, "*" tek parça içinde joker, diğeri tam yol */
export function haricMi(yol, desenler = []) {
  for (const d of desenler) {
    if (d.endsWith('/')) {
      if (yol.startsWith(d)) return true;
    } else if (d.includes('*')) {
      if (new RegExp('^' + d.split('*').map(kacis).join('[^/]*') + '$').test(yol)) return true;
    } else if (yol === d) {
      return true;
    }
  }
  return false;
}

/** Aynaya giren dosyaların git yol tanımı (pathspec): kaynak klasör, "haric" dışarıda (haricMi ile aynı anlam) */
export function yolTanimi(ayna) {
  return [`:(literal)${ayna.kaynak}/`, ...(ayna.haric || []).map((d) => (d.includes('*')
    ? `:(exclude,glob)${ayna.kaynak}/${d}`
    : `:(exclude,literal)${ayna.kaynak}/${d}`))];
}

/** `git ls-files -s -z` çıktısı → Map(yol → { mod, sha }); onek verilirse yoldan çıkarılır */
function lsFiles(cwd, args, onek = '') {
  const harita = new Map();
  for (const kayit of git(cwd, ['ls-files', '-s', '-z', ...args]).split('\0')) {
    if (!kayit) continue;
    const sekme = kayit.indexOf('\t');
    const [mod, sha, asama] = kayit.slice(0, sekme).split(' ');
    if (asama !== '0') throw new Error(`Çözülmemiş çakışma: ${kayit.slice(sekme + 1)}`);
    const yol = kayit.slice(sekme + 1);
    harita.set(onek ? yol.slice(onek.length + 1) : yol, { mod, sha });
  }
  return harita;
}

/** Kaynak klasörün dosyaları: Map(göreli yol → { mod, sha }). calisma: çalışma kopyasındaki hâl (git add gibi hesaplanır) */
export function kaynakDosyalari(kok, onek, { calisma = false } = {}) {
  const izlenen = lsFiles(kok, ['--', `:(literal)${onek}/`], onek);
  if (!calisma) return izlenen;
  const yollar = [...izlenen.keys()].filter((y) => fs.existsSync(path.join(kok, onek, y)));
  for (const yol of git(kok, ['ls-files', '-o', '--exclude-standard', '-z', '--', `:(literal)${onek}/`]).split('\0')) {
    if (yol) yollar.push(yol.slice(onek.length + 1));
  }
  if (!yollar.length) return new Map();
  // --stdin-paths: her dosya kendi yolunun kurallarıyla (.gitattributes, satır sonu) hesaplanır; depoya yazılmaz
  const shalar = git(kok, ['hash-object', '--stdin-paths'], { input: yollar.map((y) => `${onek}/${y}`).join('\n') + '\n' })
    .trim().split('\n');
  const mod = (y) => {
    if (process.platform === 'win32') return (izlenen.get(y) || {}).mod || '100644';
    return fs.statSync(path.join(kok, onek, y)).mode & 0o111 ? '100755' : '100644';
  };
  return new Map(yollar.map((y, i) => [y, { mod: mod(y), sha: shalar[i] }]));
}

/** Ayna klonunun dosyaları (index = son commit) */
export function hedefDosyalari(hedef) {
  return lsFiles(hedef, []);
}

export function plan(kaynak, hedef, haric = []) {
  const istenen = new Map([...kaynak].filter(([y]) => !haricMi(y, haric)));
  const eklenecek = [];
  const degisecek = [];
  const silinecek = [];
  for (const [y, k] of istenen) {
    const h = hedef.get(y);
    if (!h) eklenecek.push(y);
    else if (h.sha !== k.sha || h.mod !== k.mod) degisecek.push(y);
  }
  for (const y of hedef.keys()) if (!istenen.has(y)) silinecek.push(y);
  const sirala = (a) => a.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  return { istenen, eklenecek: sirala(eklenecek), degisecek: sirala(degisecek), silinecek: sirala(silinecek) };
}

export const degisiklikVar = (p) => p.eklenecek.length + p.degisecek.length + p.silinecek.length > 0;

/** Koruma: aynanın son eşitlemesi (referans) ve ondan sonra içeriğin değişip değişmediği (temiz).
    elle: son eşitlemeden sonraki commit'ler ("kısa-sha yazar: konu") */
export function aynaDurumu(hedef, baslangic) {
  const bas = git(hedef, ['rev-parse', 'HEAD^{tree}']).trim();
  const kayitlar = git(hedef, ['log', `-n${DERINLIK}`, '--format=%H%x00%T%x00%cn%x00%s']).split('\n').filter(Boolean)
    .map((k) => k.split('\0'));
  for (const [sha, agac, kisi, konu] of kayitlar) {
    if ((kisi === BOT_ADI && konu.startsWith('docx@')) || (baslangic && sha === baslangic)) {
      if (agac === bas) return { referans: sha, temiz: true, elle: [] };
      const elle = git(hedef, ['log', '--format=%h %an: %s', `${sha}..HEAD`]).split('\n').filter(Boolean);
      return { referans: sha, temiz: false, elle };
    }
  }
  return { referans: null, temiz: false, elle: kayitlar.slice(0, 5).map(([sha, , , konu]) => `${sha.slice(0, 7)} ${konu}`) };
}

/** Planı ayna klonunun index'ine uygular (commit / push çağıranın işi). Çalışma kopyasından geçmez: blob ve kip
    kaynaktakinin aynısı olur (işletim sistemi, satır sonu ayarı ve .gitattributes etkilemez). */
export function uygula(kok, hedef, p) {
  const kayitlar = p.silinecek.map((y) => `0 ${'0'.repeat(40)}\t${y}`);
  for (const y of [...p.eklenecek, ...p.degisecek]) {
    const { sha, mod } = p.istenen.get(y);
    if (mod !== '100644' && mod !== '100755') throw new Error(`Desteklenmeyen dosya türü (${mod}): ${y}`);
    const icerik = git(kok, ['cat-file', 'blob', sha], { buffer: true });
    const yazilan = git(hedef, ['hash-object', '-w', '--no-filters', '--stdin'], { input: icerik }).trim();
    if (yazilan !== sha) throw new Error(`İçerik kopyalanamadı: ${y}`);
    kayitlar.push(`${mod} ${sha}\t${y}`);
  }
  if (kayitlar.length) git(hedef, ['update-index', '-z', '--index-info'], { input: kayitlar.join('\0') + '\0' });
}

function korumaMetni(ayna, durum) {
  const nereden = durum.referans
    ? `son eşitlemeden (${durum.referans.slice(0, 7)}) sonra`
    : `son ${DERINLIK} commit'te eşitleme kaydı yok;`;
  return `${ayna.depo} deposunda ${nereden} docx dışından içerik değişikliği var:\n` +
    durum.elle.map((s) => `    ${s}`).join('\n') +
    `\n  Ayna yazılırsa bu değişiklik yayından kalkar. Önce docx'teki ${ayna.kaynak} klasörüne taşıyıp gönder;` +
    `\n  bilerek ezilecekse: Actions → Aynalar → Run workflow → zorla.`;
}

function ozet(ayna, p, durum) {
  const satirlar = [];
  if (!degisiklikVar(p)) {
    satirlar.push(`${ayna.ad} → ${ayna.depo}: değişiklik yok (${p.istenen.size} dosya birebir aynı)`);
  } else {
    satirlar.push(`${ayna.ad} → ${ayna.depo}: ${p.eklenecek.length} eklenecek, ${p.degisecek.length} değişecek, ${p.silinecek.length} silinecek`);
    for (const [isaret, liste] of [['+', p.eklenecek], ['~', p.degisecek], ['-', p.silinecek]]) {
      for (const y of liste) satirlar.push(`    ${isaret} ${y}`);
    }
  }
  if (durum && !durum.temiz) satirlar.push('  UYARI: ' + korumaMetni(ayna, durum));
  return satirlar.join('\n');
}

/** Aynaya giren dosyaları en son değiştiren docx commit'i (bulunamazsa HEAD): { sha, kisa, yazar, eposta, konu } */
export function kaynakCommiti(kok, ayna) {
  const bicim = ['log', '-1', '--format=%H%x00%an%x00%ae%x00%s'];
  const cikti = git(kok, [...bicim, 'HEAD', '--', ...yolTanimi(ayna)]).trim() || git(kok, bicim).trim();
  const [sha, yazar, eposta, konu] = cikti.split('\0');
  return { sha, kisa: sha.slice(0, 7), yazar, eposta, konu };
}

function commitEt(hedef, kaynak, mesaj, env, ekler = []) {
  git(hedef, ['-c', `user.name=${BOT_ADI}`, '-c', `user.email=${BOT_EPOSTA}`, 'commit', '-q', ...ekler,
    '--author', `${kaynak.yazar} <${kaynak.eposta}>`, '-m', mesaj,
    '-m', `Kaynak: ${process.env.GITHUB_REPOSITORY || 'docx'}@${kaynak.sha}`], { env });
}

/** Aynayı kaynakla eşitler: klonlar, korumayı denetler; değişiklik varsa commit + push.
    Döner: { plan, durum, gonderildi } — gonderildi: 'degisiklik' | 'esitleme-noktasi' | null */
export function esitle({ kok = KOK, ayna, adres, env = process.env, gecici, zorla = false, log = console.log }) {
  const dal = ayna.dal || 'main';
  const hedef = path.join(gecici, 'ayna');
  git(gecici, ['clone', '-q', `--depth=${DERINLIK}`, '--branch', dal, adres, hedef], { env });
  const p = plan(kaynakDosyalari(kok, ayna.kaynak), hedefDosyalari(hedef), ayna.haric);
  // yanlış ayar ya da henüz gönderilmemiş klasör yayındaki uygulamayı silmesin
  if (!p.istenen.size) throw new Error(`${ayna.kaynak} docx'te boş ya da git'te yok; ${ayna.depo} silinmesin diye durduruldu.`);
  const durum = aynaDurumu(hedef, ayna.baslangic);
  log(ozet(ayna, p, durum));
  const kaynak = kaynakCommiti(kok, ayna);

  if (!degisiklikVar(p)) {
    if (durum.temiz) {
      git(hedef, ['push', '--dry-run', '-q', 'origin', `HEAD:${dal}`], { env }); // yazma izni var mı
      return { plan: p, durum, gonderildi: null };
    }
    // içerik docx ile aynı ama son eşitlemeden sonra dışarıdan değişmiş (değişiklik iki yere de yazılmış):
    // içeriği değiştirmeyen bir commit'le yeni eşitleme noktası konur ki sonraki gönderimler durmasın
    commitEt(hedef, kaynak, `docx@${kaynak.kisa}: eşitleme noktası, içerik docx ile birebir aynı [skip ci]`, env, ['--allow-empty']);
    git(hedef, ['push', '-q', 'origin', `HEAD:${dal}`], { env });
    log(`${ayna.depo}: eşitleme noktası kondu (içerik değişmedi).`);
    return { plan: p, durum, gonderildi: 'esitleme-noktasi' };
  }

  if (!durum.temiz && !zorla) throw new Error(korumaMetni(ayna, durum));
  uygula(kok, hedef, p);
  commitEt(hedef, kaynak, `docx@${kaynak.kisa}: ${kaynak.konu}`, env);
  git(hedef, ['push', '-q', 'origin', `HEAD:${dal}`], { env });
  log(`${ayna.depo} güncellendi (docx@${kaynak.kisa}).`);
  return { plan: p, durum, gonderildi: 'degisiklik' };
}

function kuru(secilenler, { hedefKok, calisma }) {
  let degisen = 0;
  let uyari = 0;
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'ayna-kuru-'));
  try {
    for (const ayna of secilenler) {
      let hedef = hedefKok ? path.join(hedefKok, ayna.depo.split('/')[1]) : null;
      if (!hedef) {
        hedef = path.join(gecici, ayna.ad);
        git(gecici, ['clone', '-q', `--depth=${DERINLIK}`, '--branch', ayna.dal || 'main', `https://github.com/${ayna.depo}.git`, hedef]);
      }
      const p = plan(kaynakDosyalari(KOK, ayna.kaynak, { calisma }), hedefDosyalari(hedef), ayna.haric);
      const durum = aynaDurumu(hedef, ayna.baslangic);
      if (degisiklikVar(p)) degisen++;
      if (!durum.temiz) uyari++;
      console.log(ozet(ayna, p, durum));
    }
  } finally {
    fs.rmSync(gecici, { recursive: true, force: true });
  }
  console.log(`\nKuru çalışma: ${secilenler.length} ayna, ${degisen} aynada değişiklik olurdu` +
    (uyari ? `, ${uyari} aynada koruma uyarısı var` : ', koruma temiz') + '. Hiçbir yere yazılmadı.');
}

function gonder(ayna, { zorla }) {
  const anahtar = process.env.AYNA_ANAHTARI;
  if (!anahtar) {
    console.log(`::warning::${ayna.ad}: ${ayna.anahtar} gizli anahtarı tanımlı değil; ayna atlandı (${ayna.depo} değişmedi).`);
    return;
  }
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'ayna-'));
  const satirlar = [];
  try {
    const anahtarDosyasi = path.join(gecici, 'anahtar');
    fs.writeFileSync(anahtarDosyasi, anahtar.endsWith('\n') ? anahtar : anahtar + '\n', { mode: 0o600 });
    const env = {
      ...process.env,
      // GitHub'ın sunucu anahtarı çalıştırıcıda kayıtlı (/etc/ssh/ssh_known_hosts); yoksa ilk bağlantıda kaydedilir
      GIT_SSH_COMMAND: `ssh -i "${anahtarDosyasi}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`,
    };
    const log = (s) => { satirlar.push(s); console.log(s); };
    esitle({ ayna, adres: `git@github.com:${ayna.depo}.git`, env, gecici, zorla, log });
  } finally {
    fs.rmSync(gecici, { recursive: true, force: true });
    if (process.env.GITHUB_STEP_SUMMARY && satirlar.length) {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '```\n' + satirlar.join('\n') + '\n```\n');
    }
  }
}

function main(argv) {
  const deger = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const hepsi = ayarlar();
  const secilen = deger('--ad');
  const secilenler = secilen ? hepsi.filter((a) => a.ad === secilen) : hepsi;
  if (!secilenler.length) throw new Error(`Bilinmeyen ayna: ${secilen} (aynalar.json: ${hepsi.map((a) => a.ad).join(', ')})`);
  if (argv.includes('--gonder')) {
    if (!secilen) throw new Error('--gonder yalnız tek ayna için: --ad <ayna>');
    gonder(secilenler[0], { zorla: argv.includes('--zorla') || process.env.AYNA_ZORLA === 'true' });
  } else if (argv.includes('--kuru')) {
    kuru(secilenler, { hedefKok: deger('--hedef-kok'), calisma: argv.includes('--calisma') });
  } else {
    console.log('Kullanım: node araclar/ayna.mjs --kuru [--ad <ayna>] [--hedef-kok <klasör>] [--calisma]\n' +
      '          node araclar/ayna.mjs --gonder --ad <ayna> [--zorla]   (CI)');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    const ayrinti = (e.stderr ? String(e.stderr).trim() : '') || e.message;
    console.error('HATA: ' + ayrinti);
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${ayrinti.split('\n')[0]}`);
    process.exit(1);
  }
}
