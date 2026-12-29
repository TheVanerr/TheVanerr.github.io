/* Şema Çeviri, komut satırında («çevir koy»). Uygulamanın kendi kodu (SEMA/uygulama) Node'da çalışır: çeviri yalnız
   kütüphaneden (sozluk.js + docx-veri'deki kullanıcı hafızası SEMA/hafiza), dış çeviri yok. Çıktılar uygulamanın Kaydet'inin
   ürettiğiyle aynıdır (her dilde kapak, Safety Regulations, Cable Color Coding ve çevrilmiş şema). --koy ile makinenin proje
   klasörüne uygulamanın biçiminde yazılır (proje-kayit.js, yerel-yetenek.js): docx-veri/electricx/SEMA/projeler/<klasör>/
   (kaynak/, çıktılar, öncekiler surumler/'de). docx-veri gönderilince uygulamanın Projeler sekmesinde görünür; oradan açılır,
   indirilir ya da güncel kütüphaneyle yeniden çevrilir.

   node apps/electricx/SEMA/araclar/cevir.mjs <pdf> [seçenekler]
     --ad <kapak adı>      varsayılan: dosya adı (uygulamadaki gibi; sondaki ELECTRICAL SCHEMATIC kapakta yazılmaz)
     --tarih <YYYY-AA-GG>  kapak tarihi; varsayılan: bugün
     --dil EN,DE           diller; varsayılan EN,DE (TR, EN, DE ve uygulamanın Ayarlar'ında etkin ek diller)
     --tek                 bütün diller tek PDF'te (varsayılan: her dil ayrı PDF)
     --tasarim A,A,A       kapak, Safety, Cable tasarımı; varsayılan: veritabanındaki seçim
     --marka ENVA          ön sayfaların logosu ve rengi (uygulama/markalar.js); varsayılan: DOLFIN
     --koy                 projeye yaz; verilmezse yalnız denenir, hiçbir yere yazılmaz
     --proje <klasör>      proje klasörü; varsayılan: aynı kaynağı taşıyan proje ya da dosya adından (<seri>-<FİRMA KODU>-<MODEL>; yeni klasörde firma
                           en çok 6 harflik koda iner: ORNEKFIRMA → ORNEKF)
     --yine-de             eksik terim olsa da projeye yaz (eksikler kaynak dilde kalır)
     --cikis <klasör>      çıktı PDF'lerini bu klasöre de adlarıyla yaz
     --veri <klasör>       docx-veri; varsayılan: DOCX_VERI ya da docx'in yanındaki docx-veri
     --json                özet JSON olarak
   Çıkış kodu: 0 tamam; 2 eksik terim olduğu için projeye yazılmadı (--koy verilmişken); 1 hata.
   Araç yalnız SEMA/projeler altına yazar (projenin önceki çıktılarını surumler/'e taşır, en eskileri budar);
   hafızaya, ayarlara, git'e dokunmaz. Test: node --test test/sema-cevir.test.mjs (apps/electricx). */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SEMA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCX = path.resolve(SEMA, '..', '..', '..');
const KIM = 'claude'; // proje kaydında «kim»: Projeler sekmesinde kimin koyduğu

// Uygulamanın arayüz dışı kodu, SEMA/index.html'deki sırayla (önizleme, arayüz ve depo bağlantısı gerekmez)
const BETIKLER = ['pdf-lib.min.js', 'fontkit.umd.min.js', 'fontlar.js', 'font-sema.js', 'logo.js', 'markalar.js', 'icerik.js', 'cizim.js',
  'tasarimlar.js', 'ayarlar.js', 'sozluk.js', 'hafiza.js', 'ceviri.js', 'birlestir.js', 'proje-kayit.js', 'yerel-yetenek.js']
  .map((b) => `uygulama/${b}`);

const BILGI = `Kullanım: node apps/electricx/SEMA/araclar/cevir.mjs <pdf> [--ad <kapak adı>] [--tarih YYYY-AA-GG] [--dil EN,DE]
  [--tek] [--tasarim A,A,A] [--marka ENVA] [--koy] [--proje <klasör>] [--yine-de] [--cikis <klasör>] [--veri <docx-veri>] [--json]`;

export function argumanlar(argv) {
  const a = { dil: ['EN', 'DE'], tek: false, koy: false, yineDe: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const x = argv[i];
    const deger = () => {
      if (i + 1 >= argv.length) throw new Error(`${x} için değer yok`);
      return argv[++i];
    };
    if (x === '--ad') a.ad = deger();
    else if (x === '--tarih') a.tarih = deger();
    else if (x === '--dil') a.dil = deger().split(/[,\s]+/).filter(Boolean).map((d) => d.toUpperCase());
    else if (x === '--marka') a.marka = deger().toUpperCase();
    else if (x === '--tasarim') a.tasarim = deger().split(/[,/\s]+/).filter(Boolean).map((d) => d.toUpperCase());
    else if (x === '--cikis') a.cikis = deger();
    else if (x === '--proje') a.proje = deger();
    else if (x === '--veri') a.veri = deger();
    else if (x === '--tek') a.tek = true;
    else if (x === '--koy') a.koy = true;
    else if (x === '--yine-de') a.yineDe = true;
    else if (x === '--json') a.json = true;
    else if (x === '-h' || x === '--yardim' || x === '--help') a.yardim = true;
    else if (x.startsWith('--')) throw new Error(`bilinmeyen seçenek: ${x}`);
    else if (!a.pdf) a.pdf = x;
    else throw new Error(`fazla argüman: ${x}`);
  }
  return a;
}

const bugun = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ─── Veritabanı: bilgisayardaki docx-veri/electricx klasörü ───────────────
   Uygulamanın yerel-yetenek.js'i ExBoot.ready() ile ex-db.js veritabanını ister; burada o veritabanının yerel deposu klasördür
   (ExDb'nin get / bytes / put / remove / all / getMeta / setMeta arayüzü). Yalnız SEMA/ listelenir. Yazma ve silme yalnız yaz
   açıkken ve SEMA/projeler altında: başka her yazma (hafıza, ayar) hata verir. */
function klasorDeposu(kok, yaz) {
  const meta = new Map();
  const yazilan = [];
  const silinen = [];
  const tam = (p) => path.join(kok, ...p.split('/'));
  const izin = (p) => {
    if (!yaz) throw new Error(`yazma kapalı (--koy verilmedi): ${p}`);
    if (!/^SEMA\/projeler\/[^/]+\/.+$/.test(p) || p.split('/').some((x) => x === '..' || x === '.')) throw new Error(`araç bu yola yazmaz: ${p}`);
  };
  /** Dosyayı siler, boşalan klasörleri proje köküne kadar kaldırır */
  const sil = (p) => {
    izin(p);
    fs.rmSync(tam(p), { force: true });
    const i = yazilan.indexOf(p);
    if (i >= 0) yazilan.splice(i, 1);
    if (!silinen.includes(p)) silinen.push(p);
    let d = path.dirname(tam(p));
    const dur = tam('SEMA/projeler');
    while (d.length > dur.length && d.startsWith(dur)) {
      try { if (fs.readdirSync(d).length) break; fs.rmdirSync(d); } catch { break; }
      d = path.dirname(d);
    }
  };
  const oku = (p) => {
    try { return new Uint8Array(fs.readFileSync(tam(p))); } catch { return null; }
  };
  function liste(alt) {
    const out = [];
    (function gez(d, onek) {
      let girdiler = [];
      try { girdiler = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of girdiler) {
        if (e.name.startsWith('.')) continue;
        const yol = `${onek}/${e.name}`;
        if (e.isDirectory()) gez(path.join(d, e.name), yol);
        else out.push({ path: yol, kind: 'file', size: fs.statSync(path.join(d, e.name)).size });
      }
    })(tam(alt), alt);
    return out;
  }
  return {
    yazilan,
    silinen,
    get: async (p) => {
      const b = oku(p);
      return b && { path: p, kind: 'file', size: b.length, hash: await globalThis.ExDb.gitBlobSha(b) };
    },
    bytes: async (p) => oku(p),
    put: async (r, b) => {
      if (r.kind === 'deleted') { sil(r.path); return; }
      izin(r.path);
      if (!(b instanceof Uint8Array)) throw new Error(`araç yalnız dosya yazar: ${r.path}`);
      fs.mkdirSync(path.dirname(tam(r.path)), { recursive: true });
      fs.writeFileSync(tam(r.path), b);
      if (!yazilan.includes(r.path)) yazilan.push(r.path);
      const i = silinen.indexOf(r.path);
      if (i >= 0) silinen.splice(i, 1);
    },
    remove: async (p) => { sil(p); },
    all: async () => liste('SEMA'),
    getMeta: async (k) => (meta.has(k) ? meta.get(k) : null),
    setMeta: async (k, v) => { meta.set(k, v); }
  };
}

/* ─── Uygulamayı yükle ───────────────────────────────────────────── */
let yuklu = null;

/** Uygulamanın kodunu bu sürece yükler ve docx-veri'deki kütüphane ile ayarlara bağlar (süreç başına bir kez). */
async function uygulamayiYukle(electricx, yaz) {
  if (yuklu) return yuklu;
  if (!fs.existsSync(path.join(electricx, 'SEMA'))) throw new Error(`ELECTRICX verisi bulunamadı: ${path.join(electricx, 'SEMA')}`);
  const bellek = new Map();
  globalThis.window = globalThis;
  globalThis.localStorage = {
    getItem: (k) => (bellek.has(k) ? bellek.get(k) : null),
    setItem: (k, v) => { bellek.set(k, String(v)); },
    removeItem: (k) => { bellek.delete(k); }
  };
  const yukle = (b) => vm.runInThisContext(fs.readFileSync(path.join(SEMA, b), 'utf8'), { filename: path.join(SEMA, b) });
  yukle('../ortak/ex-db.js');
  const depo = klasorDeposu(electricx, yaz);
  const db = globalThis.ExDb.createDb({ local: depo, remote: null });
  globalThis.ExBoot = { ready: async () => db, onChanged: () => () => {}, settings: () => ({ mode: 'yerel' }) };
  for (const b of BETIKLER) yukle(b);
  const [vt, projeler] = await Promise.all([globalThis.claude.use('db'), globalThis.claude.use('projeler')]);
  await Promise.all([Hafiza.baglan(vt, null), Ayarlar.baglan(vt)]);
  yuklu = { db: vt, projeler, depo };
  return yuklu;
}

/** docx-veri'nin bilgisayardaki kopyası: dal başı ve GitHub'dan (son alınan hâle göre) geride mi. Yalnız okunur. */
function veriDurumu(kok) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const git = (...a) => execFileSync('git', ['-C', kok, ...a], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const d = { bas: git('rev-parse', '--short', 'HEAD'), tarih: git('log', '-1', '--format=%cd', '--date=format:%d.%m.%Y %H:%M') };
    try { d.geride = Number(git('rev-list', '--count', 'HEAD..@{upstream}')); } catch { /* izlenen dal yok */ }
    return d;
  } catch {
    return null;
  }
}

/* ─── Çeviri ─────────────────────────────────────────────────────── */

/**
 * PDF'i çevirir; koy açıksa projesine yazar. a: argumanlar() sonucu.
 * Dönüş: özet (JSON'a uygun) ve ciktilar (adı ve baytlarıyla).
 */
export async function cevir(a) {
  if (!a.pdf) throw new Error('PDF verilmedi');
  const pdf = path.resolve(a.pdf);
  if (!fs.existsSync(pdf)) throw new Error(`PDF bulunamadı: ${pdf}`);
  const veri = path.resolve(a.veri || process.env.DOCX_VERI || path.join(DOCX, '..', 'docx-veri'));
  const electricx = path.join(veri, 'electricx');
  const tarih = a.tarih || bugun();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tarih) || Number.isNaN(Date.parse(tarih))) throw new Error(`tarih YYYY-AA-GG olmalı: ${tarih}`);

  const { projeler, depo } = await uygulamayiYukle(electricx, !!a.koy);
  // --proje var olan klasörü (eski adlı da olsa) olduğu gibi seçer; yeni klasör adında firma koda iner (ProjeKayit.kodla)
  const projeKlasor = a.proje && !(await ProjeKayit.oku(projeler, a.proje)) ? ProjeKayit.kodla(a.proje) : a.proje;

  const secilebilir = Motor.TEMEL_DILLER.concat(Ayarlar.hazirDiller());
  const bilinmeyen = a.dil.filter((d) => !secilebilir.includes(d));
  if (bilinmeyen.length) throw new Error(`dil seçilemez: ${bilinmeyen.join(', ')} (seçilebilen: ${secilebilir.join(', ')})`);
  const diller = Motor.sirala(a.dil);
  if (!diller.length) throw new Error('en az bir dil verin');
  const cevrilen = diller.filter((d) => d !== Motor.KAYNAK_DIL);
  if (a.tasarim) {
    if (a.tasarim.length !== 3 || a.tasarim.some((k) => !Tasarim.KODLAR.includes(k))) throw new Error(`--tasarim kapak,safety,cable olmalı, her biri ${Tasarim.KODLAR.join('/')}`);
    Tasarim.secimYaz({ kapak: a.tasarim[0], guvenlik: a.tasarim[1], kablo: a.tasarim[2] });
  }
  if (a.marka && Tasarim.markaKodu(a.marka) !== a.marka) throw new Error(`marka tanınmıyor: ${a.marka} (uygulama/markalar.js)`);
  const tasarim = Tasarim.markaEkle(Tasarim.secimOku(), a.marka);
  const kaynakAdi = path.basename(pdf);
  const yedekAd = kaynakAdi.replace(/\.pdf$/i, '');
  const ad = a.ad != null ? a.ad : yedekAd;

  const kaynakBayt = new Uint8Array(fs.readFileSync(pdf));
  const kaynak = await Motor.kaynakAc(kaynakBayt.slice());
  await Ceviri.hazirla(kaynak);
  const etiket = kaynak.tarama.sayfalar.reduce((n, s) => n + s.etiketler.length, 0);
  const eksik = cevrilen.length ? Ceviri.eksikler(kaynak, cevrilen) : [];
  const onaysiz = cevrilen.length ? Ceviri.onaysizlar(kaynak, cevrilen) : [];
  // Dosya adı DOCX'in ortak biçiminde: "<proje klasörü> ELECTRICAL SCHEMATIC" (klasör Kaydet'teki gibi bulunur)
  let kok;
  try { kok = await ProjeKayit.bul(projeler, { klasor: projeKlasor, sha: await ProjeKayit.sha256(kaynakBayt), ad: kaynakAdi }); }
  catch { kok = ProjeKayit.klasorAdi(kaynakAdi, []); }
  const cikti = await Motor.ciktilar({ kaynak, diller, ad, yedekAd, tarih, tasarim, ayri: !a.tek, kok });

  const dilOzet = new Map();
  const uyari = new Set();
  for (const y of cikti.sonuclar) {
    y.uyari.forEach((u) => uyari.add(u));
    for (const c of y.ceviri) {
      dilOzet.set(c.dil, {
        dil: c.dil, etiket: c.say.etiket, cevrilen: c.say.cevrilen, eksik: c.say.eksik.size,
        kucuk: c.say.kucuk.map((k) => ({ metin: k.metin, sayfa: k.sayfa, pt: Math.round(k.pt * 10) / 10 })),
        fontYok: [...new Set(c.say.fontYok)]
      });
    }
  }

  const ozet = {
    kaynak: { dosya: pdf, ad: kaynakAdi, sayfa: kaynak.sayi, etiket, sha256: await ProjeKayit.sha256(kaynakBayt) },
    kutuphane: { terim: Hafiza.durum().sayi, eklenen: Hafiza.hepsi().filter((k) => k.kaynak !== 'sozluk').length, veri: electricx, git: veriDurumu(veri) },
    ayar: { ad, kapak: Tasarim.veri(diller[0], ad, tarih).baslik, tarih, diller, ayri: cikti.ayri, tasarim },
    diller: [...dilOzet.values()],
    eksikler: eksik.map((e) => ({ sablon: e.sablon, ornek: e.ornek, diller: e.diller, sayfalar: [...e.terim.sayfalar], adet: e.terim.adet })),
    onaysizlar: onaysiz.map((t) => ({ sablon: t.sablon, diller: (t.kayit.onaysiz || []).filter((d) => d === 'tur' || cevrilen.includes(d)) })),
    uyari: [...uyari],
    ciktilar: cikti.dosyalar.map((d, i) => ({ ad: d.ad, boyut: d.bayt.length, sayfa: cikti.ayri ? cikti.sonuclar[i].sayfa : cikti.sayfa })),
    proje: { yazildi: false, neden: a.koy ? '' : 'deneme (--koy verilmedi)' }
  };

  if (a.cikis) {
    const klasor = path.resolve(a.cikis);
    fs.mkdirSync(klasor, { recursive: true });
    ozet.ciktilar.forEach((c, i) => {
      c.yol = path.join(klasor, c.ad);
      fs.writeFileSync(c.yol, cikti.dosyalar[i].bayt);
    });
  }

  if (a.koy) {
    if (eksik.length && !a.yineDe) {
      ozet.proje.neden = `${eksik.length} terim kütüphanede yok (sözlüğe ekleyin ya da --yine-de)`;
    } else {
      const p = await ProjeKayit.ciktiKoy({ depo: projeler, klasor: projeKlasor, kaynakAdi, kaynakBayt, ad, tarih, tasarim, cikti, kim: KIM });
      const kok = `SEMA/projeler/${p.klasor}`;
      const yol = (q) => ({ yol: q, tam: path.join(electricx, ...q.split('/')) });
      ozet.proje = {
        yazildi: true, klasor: p.klasor, kayit: yol(`${kok}/proje.json`), ayni: p.ayni,
        ciktilar: p.ciktilar.map((c) => Object.assign({ ad: c.ad }, c.buyuk ? { buyuk: true } : yol(`${kok}/${c.ad}`))),
        kaynak: p.kaynak ? yol(`${kok}/kaynak/${p.kaynak.ad}`) : null,
        yazilan: depo.yazilan.slice(), silinen: depo.silinen.slice()
      };
    }
  }
  return { ozet, ciktilar: cikti.dosyalar };
}

/* ─── Komut satırı ───────────────────────────────────────────────── */

const kb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const trTarih = (t) => t.split('-').reverse().join('.');

function yazdir(o) {
  const s = [];
  const k = o.kutuphane;
  s.push(`Şema: ${o.kaynak.ad} · ${o.kaynak.sayfa} sayfa · ${o.kaynak.etiket} etiket`);
  const git = k.git ? `, docx-veri ${k.git.bas} ${k.git.tarih}${k.git.geride ? `, GitHub'dakinden ${k.git.geride} commit geride: önce docx-veri'yi güncelleyin` : ''}` : '';
  s.push(`Kütüphane: ${k.terim} terim (sozluk.js + ${k.eklenen} eklenen${git})`);
  s.push(`Kapak: ${o.ayar.kapak} · ${trTarih(o.ayar.tarih)} · ${o.ayar.diller.join(', ')}${o.ayar.ayri ? ' (her dil ayrı PDF)' : ''} · tasarım ${o.ayar.tasarim.kapak}/${o.ayar.tasarim.guvenlik}/${o.ayar.tasarim.kablo}${o.ayar.tasarim.marka ? ` · marka ${o.ayar.tasarim.marka}` : ''}`);
  for (const d of o.diller) {
    s.push(`${d.dil}: ${d.cevrilen} etiket çevrildi · ${d.eksik} eksik · ${d.kucuk.length} küçültüldü${d.fontYok.length ? ` · ${d.fontYok.length} fontta yok` : ''}`);
  }
  if (o.eksikler.length) {
    s.push(`Eksik terimler (${o.eksikler.length}), kütüphanede yok, kaynak dilde kalır:`);
    for (const e of o.eksikler) s.push(`  ${e.sablon}  [${e.diller.join(', ')}]  s. ${e.sayfalar.join(', ')}${e.ornek !== e.sablon ? `  örnek: ${e.ornek}` : ''}`);
  } else if (o.diller.length) s.push('Eksik terim yok.');
  if (o.onaysizlar.length) s.push(`Onay bekleyen (${o.onaysizlar.length}, öneri olarak basılır): ${o.onaysizlar.map((t) => t.sablon).join(' | ')}`);
  for (const d of o.diller) {
    if (d.kucuk.length) s.push(`${d.dil} küçültülen: ${d.kucuk.slice(0, 8).map((x) => `${x.metin} (s. ${x.sayfa}, ${x.pt} pt)`).join(' | ')}${d.kucuk.length > 8 ? ` … +${d.kucuk.length - 8}` : ''}`);
    if (d.fontYok.length) s.push(`${d.dil} fontta olmayan harf: ${d.fontYok.join(' | ')}`);
  }
  if (o.uyari.length) s.push(`Sığmayan ön sayfa metni: ${o.uyari.join(' | ')}`);
  s.push('Çıktılar:');
  for (const c of o.ciktilar) s.push(`  ${c.ad}  ${c.sayfa} sayfa  ${kb(c.boyut)}${c.yol ? `  → ${c.yol}` : ''}`);
  if (o.proje.yazildi) {
    s.push(`Projeye yazıldı: ${o.proje.klasor} (${k.veri})${o.proje.ayni ? ', çıktılar öncekiyle aynı, yeniden yazılmadı' : ''}:`);
    s.push(`  ${o.proje.kayit.yol}`);
    for (const c of o.proje.ciktilar) s.push(`  ${c.yol || '(20 MB üstü, saklanmadı)'}`);
    if (o.proje.kaynak) s.push(`  ${o.proje.kaynak.yol}  kaynak`);
    const surum = o.proje.yazilan.filter((y) => y.includes('/surumler/'));
    if (surum.length) s.push(`  önceki ${surum.length} dosya surumler/'e taşındı`);
    s.push('Uygulamada görmek için docx-veri gönderilir (commit + push); Şema Çeviri > Projeler sekmesinde görünür.');
  } else s.push(`Projeye yazılmadı: ${o.proje.neden}.`);
  return s.join('\n');
}

/** Dönüş: [çıkış kodu, standart çıktıya yazılacak metin] */
async function ana() {
  let a;
  try {
    a = argumanlar(process.argv.slice(2));
  } catch (e) {
    console.error(`${e.message}\n${BILGI}`);
    return [1, ''];
  }
  if (a.yardim || !a.pdf) return [a.yardim ? 0 : 1, BILGI];
  try {
    const { ozet } = await cevir(a);
    return [a.koy && !ozet.proje.yazildi ? 2 : 0, a.json ? JSON.stringify(ozet, null, 1) : yazdir(ozet)];
  } catch (e) {
    console.error(`Hata: ${e && e.stack ? e.stack : e}`);
    return [1, ''];
  }
}

const gercekYol = (p) => { try { return fs.realpathSync(p).toLowerCase(); } catch { return ''; } };
if (process.argv[1] && gercekYol(process.argv[1]) === gercekYol(fileURLToPath(import.meta.url))) {
  // Uygulamanın zamanlayıcıları (ayar bekleme) süreci açık tutmasın: çıktı yazılınca çıkılır
  ana().then(([kod, metin]) => {
    if (metin) process.stdout.write(`${metin}\n`, () => process.exit(kod));
    else process.exit(kod);
  });
}
