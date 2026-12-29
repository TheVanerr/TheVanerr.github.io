/* DOCX kılavuz verisi, komut satırı: makinenin öbür belgelerinden kullanım kılavuzunun (DocumentX) DATA dosyasına girecek
   değerleri ve kılavuz yazımı için kaynak paketini çıkarır. Makine sayfasındaki "Kılavuz verisi" ile aynı kod
   (kabuk/kilavuz-cekirdek.js; değer sahipliği orada). Kılavuz yazmaya başlamadan önce bu paket okunur.
   Kullanım:  node araclar/kilavuz.mjs <seri> [--yaz] [--json] [--fark <seri>] [--veri <klasör>]
     --yaz   DATA'daki boş anahtarlara sahibinden gelen değerler yazılır (yalnız bu makinenin DATA dosyası; dolu ve
             farklı değerlere dokunulmaz, ekrandaki listede kalır; commit yapılmaz).
     --fark  temel alınacak makine (aynı model; verilmezse kılavuzu olan aynı modeldeki en yeni makine): künye, BOM ve
             DATA farkı. Standart paket de olur: adı yazılır ("KBN 1B P OTO 1350"). Yeni makinenin kılavuzu temelin kılavuzundan yalnız farklar değiştirilerek yazılır.
     --json  sonuç JSON olarak. Belgeler yalnız okunur. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, veriKlasoru, makineleriBul, okuyucu as okuyucuKur } from './yerel-veri.mjs';

const require = createRequire(import.meta.url);
const M = require(path.join(ROOT, 'kabuk/makine-cekirdek.js'));
const D = require(path.join(ROOT, 'kabuk/denetim-belgeler.js'));
const K = require(path.join(ROOT, 'kabuk/kilavuz-cekirdek.js'));
const C = require(path.join(ROOT, 'kabuk/denetim-cekirdek.js'));
const DX = require(path.join(ROOT, 'apps/documentx/codes/web/data-file.js'));

const argv = process.argv.slice(2);
const YAZ = argv.includes('--yaz');
const JSONLA = argv.includes('--json');
const VERI = veriKlasoru(argv);
const seri = argv.find((a, i) => (/^\d{7}$/.test(a) || M.paketMi({ seri: a })) && argv[i - 1] !== '--veri' && argv[i - 1] !== '--fark');
const farkSeri = argv.includes('--fark') ? argv[argv.indexOf('--fark') + 1] : null;
if (!seri) {
  console.error('Kullanım: node araclar/kilavuz.mjs <seri> [--yaz] [--json] [--veri <klasör>]');
  process.exit(2);
}
if (!fs.existsSync(VERI)) {
  console.error(`Veri klasörü yok: ${VERI}\n--veri <klasör> ya da DOCX_VERI ile verin.`);
  process.exit(2);
}

const makineler = makineleriBul(VERI);
const makine = makineler.find((m) => m.seri === seri);
if (!makine) {
  console.error(`${seri}: bu seri numarasıyla belge bulunamadı (${VERI})`);
  process.exit(1);
}
const ok = okuyucuKur(VERI);
const denetim = await D.denetle(makine, ok);

/* ─── Kaynaklar ─────────────────────────────────────────── */

const jsonOku = (metin) => { try { return JSON.parse(String(metin || '').replace(/^﻿/, '')); } catch { return null; } };
const ilk = (tur) => makine.belgeler.find((b) => b.tur === tur) || null;
const dosyasi = (b, rx) => (b ? (b.dosyalar.find((f) => rx.test(f.yol)) || {}).yol || null : null);

const kilavuz = ilk('kilavuz');
let dataYolu = null;
let dataMetni = null;
if (kilavuz) {
  const klasor = kilavuz.dosyalar[0].yol.replace(/\/+$/, '');
  const ad = DX.pickDataFile((await ok.liste(kilavuz, klasor)) || []);
  if (ad) {
    dataYolu = `${klasor}/${ad}`;
    dataMetni = await ok.oku(kilavuz, dataYolu);
  }
}
const layoutBelge = ilk('layout');
const layoutDosya = dosyasi(layoutBelge, /-layout-veri\.json$/);
const layout = layoutDosya ? jsonOku(await ok.oku(layoutBelge, layoutDosya)) : null;
const bomBelge = ilk('bom');
const bom = bomBelge ? jsonOku(await ok.oku(bomBelge, dosyasi(bomBelge, /proje\.json$/))) : null;
// BOMX komponent kütüphanesi (bakım işleri, yedek parça sınıfı): BOM/kutuphane/k*.json
const kutuphane = K.kutuphaneDizini((() => {
  const klasor = path.join(VERI, 'bomx', 'BOM', 'kutuphane');
  try { return fs.readdirSync(klasor).filter((n) => /^k[0-9a-f]*\.json$/i.test(n)).map((n) => fs.readFileSync(path.join(klasor, n), 'utf8')); } catch { return []; }
})());

const satirlar = dataMetni == null ? [] : K.oneriler({
  data: dataMetni, olgular: denetim.olgular, belgeler: M.denetlenenler(makine),
  layout, layoutBelge: layoutBelge ? layoutBelge.id : null, layoutDosya, bom, kutuphane
});

// Makine kodlarının açıklaması (P&PX ML listesi)
const mlAciklama = new Map();
try {
  for (const s of fs.readFileSync(path.join(VERI, 'ppx', 'ML', 'KODListesi.csv'), 'utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1)) {
    const [kod, ...aciklama] = s.split(';');
    if (kod && kod.trim()) mlAciklama.set(kod.trim(), aciklama.join(';').trim());
  }
} catch { /* liste yok */ }
const kodlar = new Map(); // kod → [rol]
for (const o of denetim.olgular) {
  if (o.konu !== 'mlkod' || !o.mlkodlar) continue;
  for (const k of o.mlkodlar) kodlar.set(k, [...new Set([...(kodlar.get(k) || []), o.ad || o.rol])]);
}

// Risk analizinden kılavuza: [B] önlemleri (kullanım bilgileri), açık [Ö] önlemleri, işaretler (R&AX md okuyucusuyla)
const RaMd = require(path.join(ROOT, 'apps/rax/app/js/md.js'));
const riskBelge = ilk('risk');
const risk = riskBelge ? K.riskBilgileri(await Promise.all(riskBelge.dosyalar.map((f) => f.yol).filter((y) => /\.md$/i.test(y) && !/(^|\/)readme\.md$/i.test(y)).sort()
  .map(async (y) => { const t = await ok.oku(riskBelge, y); return t == null ? null : { dosya: y, md: RaMd.parse(t) }; })).then((l) => l.filter(Boolean)), RaMd) : null;

// Model + fark: aynı modeldeki makineler; temel (--fark ya da kılavuzu olan en yeni) ile künye, BOM ve DATA farkı
const kardesler = K.modelKardesleri(makine, makineler);
const temel = farkSeri ? makineler.find((m) => m.seri === farkSeri) || null : kardesler.find((m) => m.turler.includes('kilavuz')) || null;
if (farkSeri && !temel) {
  console.error(`${farkSeri}: bu seri numarasıyla belge bulunamadı`);
  process.exit(1);
}
let fark = null;
if (temel) {
  const tIlk = (tur) => temel.belgeler.find((b) => b.tur === tur) || null;
  const tDenetim = await D.denetle(temel, ok);
  const tBomBelge = tIlk('bom');
  const tBom = tBomBelge ? jsonOku(await ok.oku(tBomBelge, dosyasi(tBomBelge, /proje\.json$/))) : null;
  let tData = null;
  let tDataYolu = null;
  const tKilavuz = tIlk('kilavuz');
  if (tKilavuz) {
    const klasor = tKilavuz.dosyalar[0].yol.replace(/\/+$/, '');
    const ad = DX.pickDataFile((await ok.liste(tKilavuz, klasor)) || []);
    if (ad) {
      tDataYolu = `${klasor}/${ad}`;
      tData = await ok.oku(tKilavuz, tDataYolu);
    }
  }
  fark = {
    temel: { seri: temel.seri, model: temel.model, firma: temel.firma, kilavuz: !!tKilavuz, data: tDataYolu },
    ayniModel: K.ayniModel(makine.model, temel.model),
    kunye: K.kunyeFarki(C.kunye(tDenetim.olgular, tDenetim.bulgular, temel.belgeler, temel), C.kunye(denetim.olgular, denetim.bulgular, makine.belgeler, makine)),
    bom: tBom && bom ? K.bomFarki(tBom, bom) : null,
    data: tData != null && dataMetni != null ? K.dataFarki(tData, dataMetni) : null
  };
}

// Bakım planı ve yedek parça listesi: BOM'daki parçaların kütüphane kaydından
const baglar = K.bomKomponentleri(bom, kutuphane);
const bakimPlani = K.bakimPlani(bom, kutuphane);
const yedekler = K.yedekParcalar(bom, kutuphane, mlAciklama);

/* ─── Yazma ─────────────────────────────────────────────── */

let yazilan = 0;
if (YAZ) {
  if (dataMetni == null) {
    console.error(kilavuz ? `${seri}: kılavuzun DATA dosyası bulunamadı` : `${seri}: bu makinenin kullanım kılavuzu (DocumentX projesi) yok`);
    process.exit(1);
  }
  const secilen = satirlar.filter(K.yazilabilir);
  const r = K.uygula(dataMetni, secilen);
  if (r.yazilan) {
    fs.writeFileSync(path.join(VERI, 'documentx', dataYolu), r.metin, 'utf8');
    for (const s of secilen) s.yazildi = true;
  }
  yazilan = secilen.length;
}

/* ─── Çıktı ─────────────────────────────────────────────── */

function belgeAdi(id) {
  const b = M.belgeBul(makine, id);
  if (!b) return String(id || '');
  const t = M.TUR.get(b.tur).ad;
  return makine.belgeler.filter((x) => x.tur === b.tur).length > 1 ? `${t} (${b.ad})` : t;
}

if (JSONLA) {
  const jsonla = (v) => JSON.stringify(v, (k, x) => (x instanceof Map ? Object.fromEntries(x) : x instanceof Set ? [...x] : x), 2);
  console.log(jsonla({
    seri: makine.seri, model: makine.model, firma: makine.firma, data: dataYolu, yazilan,
    kunye: C.kunye(denetim.olgular, denetim.bulgular, makine.belgeler, makine).map((g) => ({ ad: g.ad,
      satirlar: g.satirlar.map((s) => Object.assign({}, s, { bulgu: s.bulgu ? s.bulgu.baslik : null })) })),
    belgeler: makine.belgeler.map((b) => ({ tur: b.tur, ad: b.ad, uygulama: b.uygulama, dosyalar: b.dosyalar.map((f) => f.yol) })),
    oneriler: satirlar, celiskiler: denetim.bulgular, kodlar: [...kodlar].map(([kod, roller]) => ({ kod, aciklama: mlAciklama.get(kod) || '', roller })),
    bakimPlani, yedekParcalar: yedekler, parcaListesi: yedekler.map(K.parcaListesiSatiri),
    risk: risk && Object.assign({}, risk, { isaretler: risk.isaretler.map((x) => Object.assign({ standart: K.standartSembol(x.kod) }, x)) }),
    ayniModel: kardesler.map((m) => ({ seri: m.seri, model: m.model, firma: m.firma, kilavuz: m.turler.includes('kilavuz') })), fark
  }));
  process.exit(0);
}

const tablo = (basliklar, satirlar_) => {
  const kac = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
  return [`| ${basliklar.join(' | ')} |`, `|${basliklar.map(() => '---').join('|')}|`, ...satirlar_.map((r) => `| ${r.map(kac).join(' | ')} |`)].join('\n');
};
const DURUM = { doldur: 'Boş: doldurulabilir', farkli: 'Farklı', belirsiz: 'Kaynaklar tutmuyor', zayif: 'Öneri (sahibi değil)', yok: 'Boş: kaynak yok', yazim: 'Yazımı farklı', ayni: 'Aynı' };
const SIRA = ['doldur', 'farkli', 'belirsiz', 'zayif', 'yok', 'yazim', 'ayni'];
const out = [];
out.push(`# ${makine.seri} · ${makine.model || 'model yok'} · ${makine.firma || ''} — kılavuz veri paketi`, '');
out.push(`Kaynak: ${VERI}. Belgeler yalnız okundu${YAZ ? `; DATA'ya ${yazilan} değer yazıldı` : ''}.`, '');

out.push('## Belgeler', '');
out.push(tablo(['Belge', 'Uygulama', 'Dosya'], makine.belgeler.map((b) => [M.TUR.get(b.tur).ad, b.uygulama, b.dosyalar.map((f) => f.yol).slice(0, 3).join(', ') + (b.dosyalar.length > 3 ? ` (+${b.dosyalar.length - 3})` : '')])), '');

out.push('## Makine künyesi (değer sahibinden; kaç belgede, çelişki)', '');
const KUNYE_DURUM = { celiski: 'ÇELİŞKİ', fark: 'küçük fark', tamam: 'tutuyor', tek: 'yalnız bir belgede', yok: '' };
out.push(tablo(['Bilgi', 'Değer', 'Kaynak', 'Durum'], C.kunye(denetim.olgular, denetim.bulgular, makine.belgeler, makine)
  .flatMap((g) => g.satirlar.filter((s) => s.durum !== 'yok').map((s) => [`${g.ad} › ${s.ad}`, s.deger,
    s.kaynak ? `${belgeAdi(s.kaynak.belge)}${s.kaynak.sahip ? ' (sahibi)' : ''}: ${s.kaynak.yer || ''}` : '—', `${KUNYE_DURUM[s.durum]}${s.belgeSayisi > 1 ? ` (${s.belgeSayisi} belge)` : ''}`]))), '');

{
  const td = K.teknikDosya({ turler: makine.turler, bulgular: denetim.bulgular, olgular: denetim.olgular, data: dataMetni, risk });
  const teslim = K.teslimPaketi({ turler: makine.turler, belgeler: makine.belgeler, olgular: denetim.olgular, data: dataMetni });
  const TD = { var: 'var', kismen: 'KISMEN', yok: 'YOK' };
  const HZ = { tamam: 'tamam', uyari: 'AÇIK', bekliyor: 'bekliyor' };
  const turAdi = (t) => M.TUR.get(t).ad;
  out.push('## Teknik dosya ve hazırlık (2006/42/AT Ek VII A · (AB) 2023/1230 Ek IV A; kontrol listesi)', '');
  out.push(tablo(['Kalem', 'Durum', 'Belgeler'], td.kalemler.map((k) => [k.ad, `${TD[k.durum]}${k.not ? ` (${k.not})` : ''}`,
    [k.var.map(turAdi).join(', '), k.durum !== 'var' && k.yok.length ? `yok: ${k.yok.map(turAdi).join(', ')}` : ''].filter(Boolean).join(' · ') || '—'])), '');
  out.push(tablo(['Hazırlık', 'Durum', 'Not'], td.hazirlik.map((h) => [h.ad, HZ[h.durum], h.not])), '');
  const TS = { var: 'var', yok: 'YOK', uyari: 'DİKKAT', elle: 'elle kontrol' };
  out.push('### Teslim paketi (müşteriye giden klasörde olması gerekenler)', '');
  out.push(tablo(['Belge', 'Durum', 'Not'], teslim.map((x) => [x.ad, TS[x.durum], x.not || ''])), '');
}

out.push('## Model + fark (aynı modeldeki makineler)', '');
if (!kardesler.length && !temel) out.push('Aynı modelde başka makine yok: kılavuz model şablonundan başlar.', '');
else {
  if (kardesler.length) out.push(`Aynı model: ${kardesler.map((m) => `${m.seri}${m.turler.includes('kilavuz') ? ' (kılavuzu var)' : ''}`).join(', ')}.`, '');
  if (!fark) out.push('Aynı modelde kılavuzu olan makine yok: temel için `--fark <seri>` verin.', '');
  else {
    const t = fark.temel;
    out.push(`Temel: **${t.seri}** · ${t.model || ''}${t.kilavuz ? ' (kılavuzu var)' : ' (kılavuzu yok)'}${fark.ayniModel ? '' : ' · DİKKAT: model aynı değil'}. ` +
      `${kilavuz ? 'Bu makinenin kılavuzundaki değerler temelinkiyle karşılaştırıldı.' : 'Bu makinenin kılavuzu yok: temelin DocumentX projesi kopyalanıp yalnız aşağıdaki farklar değiştirilerek başlanabilir.'}`, '');
    out.push('### Künye farkı (temel → bu makine)', '');
    out.push(fark.kunye.length ? tablo(['Bilgi', t.seri, makine.seri], fark.kunye.map((x) => [x.ad, x.a || '—', x.b || '—'])) : 'Künyede fark yok.', '');
    if (fark.bom) {
      const b = fark.bom;
      out.push(`### BOM farkı (stok koduyla): ${b.eklenen.length} eklenen · ${b.cikan.length} çıkan · ${b.adet.length} adedi değişen`, '');
      for (const [ad, l] of [['Eklenen', b.eklenen], ['Çıkan', b.cikan]]) if (l.length) out.push(`${ad}: ${l.map((x) => `${x.kod} ${x.ad} (${x.adet})`).join(' · ')}`, '');
      if (b.adet.length) out.push(`Adedi değişen: ${b.adet.map((x) => `${x.kod} ${x.ad}: ${x.a} → ${x.b}`).join(' · ')}`, '');
    }
    if (fark.data) {
      const d = fark.data;
      out.push(`### DATA farkı (temel → bu makine): ${d.farkli.length} farklı · ${d.yalnizA.length} yalnız temelde · ${d.yalnizB.length} yalnız bu makinede · ${d.tablo.length} tablo bloğunda satır farkı`, '');
      const kisa = (v) => String(v || '').slice(0, 110);
      if (d.farkli.length) {
        out.push(tablo(['[blok] › anahtar (satır)', t.seri, makine.seri], d.farkli.slice(0, 80).map((x) => [`[${x.blok}] › ${x.anahtar} (${x.satirB})`, kisa(x.a) || '(boş)', kisa(x.b) || '(boş)'])), '');
        if (d.farkli.length > 80) out.push(`… ve ${d.farkli.length - 80} anahtar daha (tamamı: --json > fark.data.farkli).`, '');
      }
      if (d.yalnizA.length) out.push(`Yalnız temelde (bu DATA'da anahtar yok): ${d.yalnizA.map((x) => `[${x.blok}] › ${x.anahtar}`).join(' · ')}`, '');
      if (d.yalnizB.length) out.push(`Yalnız bu makinede: ${d.yalnizB.map((x) => `[${x.blok}] › ${x.anahtar}`).join(' · ')}`, '');
      for (const x of d.tablo) out.push(`[${x.blok}] tablo: +${x.eklenen.length} / −${x.cikan.length} satır${x.eklenen.length ? ` · eklenen: ${x.eklenen.slice(0, 6).map(kisa).join(' ; ')}` : ''}`);
      if (d.tablo.length) out.push('');
    }
  }
}

out.push('## DATA önerileri', '');
if (!kilavuz) out.push('Bu makinenin kullanım kılavuzu yok. Yeni proje: `node apps/documentx/scripts/new-project.js "<proje>" <model şablonu> tr,en,de --projects …`; sonra bu komut yeniden çalıştırılır.', '');
else if (dataMetni == null) out.push(`Kılavuz var (${kilavuz.ad}) ama DATA dosyası bulunamadı.`, '');
else {
  const sayac = Object.fromEntries(SIRA.map((d) => [d, satirlar.filter((r) => r.durum === d).length]));
  out.push(`DATA: \`documentx/${dataYolu}\` · tanınan ${satirlar.length} anahtar: ${SIRA.filter((d) => sayac[d]).map((d) => `${DURUM[d].toLowerCase()} ${sayac[d]}`).join(', ')}.`);
  out.push('Değer sahipliği: elektrik → pano malzeme listesi, ölçü / tesisat → layout, basınçlı hava → pnömatik diyagram, ölçümler → risk analizi / LVD (kabuk/kilavuz-cekirdek.js > SAHIPLER).', '');
  const gosterilen = satirlar.filter((r) => r.durum !== 'ayni' && r.durum !== 'yazim').sort((a, b) => SIRA.indexOf(a.durum) - SIRA.indexOf(b.durum) || a.satir - b.satir);
  if (gosterilen.length) {
    out.push(tablo(['Durum', 'DATA [blok] › anahtar (satır)', 'Kılavuzda', 'Kaynak', 'Öneri'], gosterilen.map((r) => [
      `${DURUM[r.durum]}${r.yazildi ? ' · yazıldı' : ''}`,
      `[${r.blok}] › ${r.anahtar} (${r.satir})`,
      r.mevcut.tr || '—',
      r.kaynak ? `${belgeAdi(r.kaynak.belge) || r.kaynak.tur}: ${r.kaynak.yer} — ${String(r.kaynak.ham).slice(0, 140)}` : '—',
      r.oneri ? `${r.oneri.tr}${r.oneri.en ? ` · EN: ${r.oneri.en}` : ''}${r.oneri.de ? ` · DE: ${r.oneri.de}` : ''}${r.not ? ` (${r.not})` : ''}` : r.not || ''
    ])), '');
  }
  if (sayac.yazim) {
    out.push(`Yazımı farklı, içindeki değerler çelişmiyor (${sayac.yazim}; bilgi):`);
    for (const r of satirlar.filter((x) => x.durum === 'yazim')) out.push(`- [${r.blok}] › ${r.anahtar}: kılavuz «${String(r.mevcut.tr).slice(0, 120)}» · ${belgeAdi(r.kaynak.belge) || r.kaynak.tur} «${String(r.kaynak.ham).slice(0, 120)}»`);
    out.push('');
  }
  if (sayac.ayni) out.push(`Aynı olanlar (${sayac.ayni}): ${satirlar.filter((r) => r.durum === 'ayni').map((r) => r.anahtar).join(' · ')}`, '');
}

out.push('## Belgeler arası çelişkiler (tutarlılık denetimi)', '');
if (!denetim.bulgular.length) out.push('Çelişki yok.', '');
else {
  denetim.bulgular.forEach((g, i) => {
    out.push(`${i + 1}. **${g.baslik}** — ${g.aciklama}`);
    for (const k of g.kayitlar.slice(0, 8)) out.push(`   - ${belgeAdi(k.belge)} (${k.yer}): ${String(k.ham).slice(0, 180)}`);
  });
  out.push('');
}

if (risk) {
  out.push('## Risk analizinden kılavuza (R&AX)', '');
  out.push(`${risk.tehlikeSayisi} tehlike · ${risk.bilgiler.length} kullanım bilgisi ([B] önlem: kılavuzda bulunmalı) · ${risk.acik.length} açık önlem ([Ö]) · ${risk.isaretler.length} işaret. ` +
    'Bölüm, tehlikenin fazından önerilir; EN / DE metinleri risk analizindeki çevirilerdir.', '');
  if (risk.acik.length) {
    out.push('### Açık önlemler ([Ö]): kılavuz uygulanmış önleme göre yazılır; bunlar kapanmadan ilgili bölüm kesinleşmez', '');
    for (const a of risk.acik) out.push(`- ${a.tehlike} ${a.baslik}: ${a.metin.tr} (${a.dosya}:${a.satir})`);
    out.push('');
  }
  if (risk.bilgiler.length) {
    out.push('### Kullanım bilgileri ([B]), kılavuz bölümüne göre', '');
    const sira = (b) => Number(b.split(' ')[0]) || 99;
    const bolumler = [...new Set(risk.bilgiler.flatMap((b) => b.bolumler))].sort((a, b) => sira(a) - sira(b));
    for (const bolum of bolumler) {
      out.push(`**Bölüm ${bolum}**`, '');
      for (const b of risk.bilgiler.filter((x) => x.bolumler.includes(bolum))) {
        out.push(`- ${b.tehlike} ${b.baslik}${b.bolumler.length > 1 ? ` (faz: ${b.faz})` : ''}: ${b.metin.tr}${b.kkd ? ' **[KKD]**' : ''}`);
        if (b.metin.en) out.push(`  - EN: ${b.metin.en}`);
        if (b.metin.de) out.push(`  - DE: ${b.metin.de}`);
      }
      out.push('');
    }
    const kkd = risk.bilgiler.filter((b) => b.kkd);
    out.push(`KKD geçen kullanım bilgileri (${kkd.length}; KKD'nin tek yeri Bölüm 2): ${kkd.map((b) => b.tehlike).join(', ') || 'yok'}.`, '');
  }
  if (risk.isaretler.length) {
    out.push('### İşaretler (risk analizi) ↔ kılavuzun standart makine sembolleri (Bölüm 2.2)', '');
    out.push(tablo(['Kod', 'Anlam', 'Konum', 'Standart sembol'], risk.isaretler.map((x) => {
      const s = K.standartSembol(x.kod);
      return [x.kod, x.anlam.tr, x.konum.tr, s ? `${s.dosya} (${s.ad})` : 'YOK: standart 20 sembolde değil (makine ile kılavuz tutmuyor)'];
    })), '');
  }
}

if (layout && layout.elektrik && Array.isArray(layout.elektrik.yukler) && layout.elektrik.yukler.length) {
  const tr = (v) => (v && typeof v === 'object' ? v.tr || '' : v || '');
  out.push('## Elektrik yükleri (layout)', '');
  out.push(tablo(['Şema kodu', 'Yük', 'Güç (kW)', 'Sürücü / koruma', 'Şema sayfası'], layout.elektrik.yukler.map((y) => [y.ref, tr(y.ad), y.kw, tr(y.koruma), y.sayfa])), '');
}
if (layout) {
  const tr = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v.tr || '' : v == null ? '' : String(v));
  const alanlar = [];
  for (const [bolum, adlar] of [['elektrik', ['besleme', 'kumanda', 'kontrol', 'ust_koruma', 'rcd', 'kablo_oneri', 'kablo_giris', 'topraklama', 'faz_sirasi', 'notlar']],
    ['pnomatik', ['basinc', 'baglanti', 'hazirlik', 'tuketiciler']], ['diger', ['su', 'su_dolum', 'su_basinc', 'tahliye', 'tahliye_hat', 'egzoz', 'sicaklik']]]) {
    for (const a of adlar) {
      const v = layout[bolum] && layout[bolum][a];
      if (v != null && v !== '' && typeof v !== 'object') alanlar.push([`${bolum} › ${a}`, String(v)]);
      else if (v && typeof v === 'object' && !Array.isArray(v) && tr(v)) alanlar.push([`${bolum} › ${a}`, tr(v)]);
    }
  }
  if (alanlar.length) {
    out.push('## Tesisat ve bağlantılar (layout, TR; EN / DE layout dosyasında)', '');
    out.push(tablo(['Alan', 'Değer'], alanlar), '');
  }
}

if (kodlar.size) {
  // BOM kaleminin referansındaki kodlar (BOMX > Referanslar): kod → kalem
  const bomKalemi = new Map();
  for (const k of (bom && Array.isArray(bom.kalemler) ? bom.kalemler : [])) {
    for (const r of String(k.referans || '').split(/[\s,;]+/).filter(Boolean)) {
      const kod = r.toUpperCase();
      bomKalemi.set(kod, [...(bomKalemi.get(kod) || []), `${k.kod} ${[k.uretici, k.ureticiKodu].filter(Boolean).join(' ') || k.ad}`.trim()]);
    }
  }
  out.push('## Makine kodları (P&ID, pnömatik, makine kaydı)', '');
  if (!bomKalemi.size) out.push('BOM kalemlerinde kod (referans) yok: BOMX > Referanslar > P&ID kodlarını öner ile bağlanabilir.', '');
  out.push(tablo(['Kod', 'Açıklama (ML listesi)', 'BOM kalemi', 'Geçtiği belge'], [...kodlar].sort((a, b) => a[0].localeCompare(b[0], 'tr', { numeric: true }))
    .map(([kod, roller]) => [kod, mlAciklama.get(kod) || '(listede yok)', (bomKalemi.get(kod) || []).join(' · ') || '—', roller.join(', ')])), '');
}

if (bom && Array.isArray(bom.kalemler) && bom.kalemler.length) {
  // Kütüphane kapsamı: kaç kalem kütüphaneye bağlı, kaçında bakım / yedek parça bilgisi var
  const bakimli = baglar.bagli.filter((g) => String(g.komponent.bakim || '').trim()).length;
  const yedekli = baglar.bagli.filter((g) => K.YEDEK_SINIFLARI[g.komponent.yedekParca]).length;
  const kapsam = `BOM ${baglar.kalemSayisi} kalem: kütüphaneye bağlı ${baglar.bagli.length} komponent (bakım bilgisi ${bakimli}, yedek parça sınıfı ${yedekli})`
    + `${baglar.baglanamayan.length ? `, kütüphanede olmayan ${baglar.baglanamayan.length} kalem` : ''}. Bilgi BOMX > Kütüphane > komponent formunda ("Bakım", "Yedek parça sınıfı") ya da kütüphane Excel'inde girilir.`;

  out.push('## Bakım planı (BOM parçalarının kütüphane kaydından)', '', kapsam, '');
  if (bakimPlani.length) {
    out.push(tablo(['Periyot', 'İş (parça)', 'EN', 'DE'], bakimPlani.flatMap((g) => g.isler.map((x) => [g.periyot.ad.tr, x.tr, x.en || '—', x.de || '—']))), '');
    out.push('DATA [BAKIM_PERIYOT] anahtarlarına (Günlük / Haftalık / Aylık / 250-500-1000 saat / Yıllık bakım maddeleri) yukarıdaki "DATA önerileri" ile yazılır; makinenin kendi bakımı (tank, kabin, nozul …) ayrıca eklenir.', '');
  } else out.push('Bakım işi yok: bu makinedeki parçaların kütüphane kaydında bakım yazılmamış.', '');

  out.push('## Yedek parça listesi (kütüphanedeki yedek parça sınıfından)', '');
  if (yedekler.length) {
    out.push(tablo(['Stok kodu', 'Parça', 'Sınıf', 'Makinede', 'Konum / fonksiyon', 'Teslim'], yedekler.map((y) => [y.kod, [y.ad, [y.uretici, y.ureticiKodu].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
      y.sinifAdi.tr, `${y.adet || ''} ${y.birim || ''}`.trim(), y.konum || '—', y.teslimSuresi ? `${y.teslimSuresi} gün` : '—'])), '');
    out.push('DATA [PARCA_LISTESI] satırları (önerilen stok kullanıcıda):', '', '```', ...yedekler.map(K.parcaListesiSatiri), '```', '');
  } else out.push('Yedek parça sınıfı yazılmış parça yok.', '');

  out.push(`## Parça listesi (BOM, ${bom.kalemler.length} kalem)`, '');
  out.push(tablo(['Stok kodu', 'Parça', 'Kategori', 'Üretici / kod', 'Adet'], bom.kalemler.map((k) => [k.kod, k.ad, k.kategori, [k.uretici, k.ureticiKodu].filter(Boolean).join(' '), `${k.miktar || ''} ${k.birim || ''}`.trim()])), '');
}

console.log(out.join('\n'));
