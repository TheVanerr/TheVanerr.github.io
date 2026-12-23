/* Sipariş kaydı kapısı: Supabase Edge Function "siparis-kayit". Dışarıdan bir hesaba yalnız şu yetkiyi verir:
   yeni sipariş için makine kaydı, garanti belgesi ve CE belgesi oluşturmak; kendi açtığı siparişleri görmek. Değiştirme, silme yoktur.
   GitHub anahtarı yalnız burada (Secrets) durur; sayfaya ve yanıta girmez. Kurulum: ../KURULUM.md
   - Kişi: Google ile girmiş ve e-postası SIPARIS_EPOSTALAR'da olan hesap. Liste Secrets'tadır, depoya yazılmaz.
   - Var olan dosyanın üstüne yazılmaz: yalnız eksik olan eklenir (var olan kayda yalnız doğrulama işareti konur). Seri numarası başka model ya da müşteriyle kayıtlıysa durur.
   - CE belgesi İMZASIZ oluşur: LVD testi ve risk analizi sipariş anında daha yoktur. İmza makine sayfasındaki Doğrula penceresinde verilir.
   - Liste (islem: 'liste'): yalnız kaydında bu hesabın adresi olan (siparisAcan) makineler ve yalnız onun oluşturduğu belgeler
     (siparisBelge). İmza ve distribütör bilgisi gönderilmez; imzalanmış CE'nin yalnız durumu görünür.
   - Belgeler hep TR, EN, DE basılır. Kayda "siparis: bekliyor" yazılır: makine sayfasında Doğrula düğmesi çıkar.
   Dosya biçimleri: kabuk/makine-cekirdek.js > kayitMetni, apps/warrantyx/codes/kayit.js > belgeNormalize, ceNormalize
   (aynı kaldıkları denetlenir: apps/warrantyx/test/siparis.test.js). Bu dosya Supabase'e olduğu gibi yapıştırılır. */

const DEPO = 'https://api.github.com/repos/TheVanerr/docx-veri';
const DAL = 'main';
const EN_COK = 200; // listede son kaç sipariş
const SITE = 'https://thevanerr.github.io';
const SURELER = ['13ay', '2yil'];
const FIRMA_HARF = { 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'Â': 'A', 'Î': 'I', 'Û': 'U' };

class Hata extends Error {
  constructor(kod, ileti) { super(ileti); this.kod = kod; }
}

const temiz = (s) => (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim();
const sade = (s) => temiz(s).toLocaleUpperCase('tr-TR').replace(/[ÇĞİÖŞÜÂÎÛ]/g, (c) => FIRMA_HARF[c]).replace(/[^A-Z0-9]/g, '');
const firmaKodu = (s) => sade(s).slice(0, 6);
const metin = (o) => `${JSON.stringify(o, null, 2)}\n`;

function tarihMi(s) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** İstekten yalnız bu alanlar alınır; gerisi yok sayılır */
export function siparisOku(g) {
  const v = g && typeof g === 'object' ? g : {};
  const s = { seri: temiz(v.seri), musteri: temiz(v.musteri), model: temiz(v.model), teslim: temiz(v.teslim), garanti: temiz(v.garanti) };
  if (!/^[0-9]{7}$/.test(s.seri)) throw new Hata(400, 'Seri numarası 7 rakamdır.');
  if (/^[0-9]{2}00/.test(s.seri)) throw new Hata(400, 'Bu seri numarası standart paketlere ayrılmıştır.');
  if (!s.musteri || s.musteri.length > 120 || !firmaKodu(s.musteri)) throw new Hata(400, 'Müşteri adını yazın (en çok 120 karakter).');
  if (!s.model || s.model.length > 60) throw new Hata(400, 'Makine modelini yazın (en çok 60 karakter).');
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(s.model)) throw new Hata(400, 'Modelde \\ / : * ? " < > | kullanılamaz.');
  if (!tarihMi(s.teslim)) throw new Hata(400, 'Teslim tarihi okunamadı.');
  if (!SURELER.includes(s.garanti)) throw new Hata(400, 'Garanti süresini seçin.');
  return s;
}

/** Siparişin üç dosyası (docx-veri'deki yolları ve içerikleri) */
export function dosyalar(s, simdi, eposta = '') {
  const yil = s.teslim.slice(0, 4);
  const an = { olusturma: simdi, guncelleme: simdi };
  return [
    { tur: 'kayit', yol: `docx/makineler/${s.seri}.json`, veri: {
      surum: 1, seri: s.seri, musteri: s.musteri, firma: firmaKodu(s.musteri), model: s.model, tamAd: '', yil, teslim: s.teslim, siparis: 'bekliyor',
      ...(eposta && { siparisAcan: eposta, siparisBelge: 'garanti ce' }), guncelleme: simdi } },
    { tur: 'garanti', yol: `warrantyx/belgeler/${s.seri}.json`, veri: {
      surum: 1, seriNo: s.seri, model: s.model, musteri: s.musteri, teslimTarihi: s.teslim, garantiSuresi: s.garanti, dil: 'tr', kapak: '',
      satici: { ayni: true, unvan: '', adres: '', telefon: '', faks: '', eposta: '', web: '' },
      bolumler: { kapak: true, sartlar: true, belge: true }, ...an } },
    { tur: 'ce', yol: `warrantyx/ce/${s.seri}.json`, veri: {
      surum: 1, seriNo: s.seri, musteri: s.musteri, model: s.model, imalYili: yil, tarih: s.teslim, marka: 'Dolfin®',
      lvdRapor: `LVD-${s.seri}-00`, riskRapor: `RA-${s.seri}`, sapma: '', dil: 'tr', imza: '', distributor: '', ...an } }
  ];
}

/** Jeton Supabase'e sorulur. Yalnız Google'ın doğruladığı adres geçer: şifreyle açılan hesap aynı adresi yazsa da giremez */
async function kisi(istek, ortam, getir) {
  const jeton = /^Bearer (\S+)$/.exec(istek.headers.get('authorization') || '');
  if (!jeton) throw new Hata(401, 'Google ile giriş yapın.');
  const r = await getir(`${ortam.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: istek.headers.get('apikey') || '', Authorization: `Bearer ${jeton[1]}` } });
  if (r.status >= 500) throw new Hata(502, 'Giriş doğrulanamadı, biraz sonra yeniden deneyin.');
  if (!r.ok) throw new Hata(401, 'Oturumun süresi doldu, yeniden giriş yapın.');
  const u = await r.json();
  const google = (u.identities || []).filter((i) => i.provider === 'google' && i.identity_data && i.identity_data.email_verified === true)
    .map((i) => String(i.identity_data.email || '').toLowerCase());
  const izinli = String(ortam.SIPARIS_EPOSTALAR || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const eposta = google.find((e) => izinli.includes(e));
  if (!eposta) throw new Hata(403, 'Bu Google hesabının sipariş kaydı yetkisi yok.');
  return eposta;
}

const github = (adres, ortam, getir, secenek = {}) => getir(adres, { method: secenek.method || 'GET', body: secenek.govde && JSON.stringify(secenek.govde), headers: {
  Authorization: `Bearer ${ortam.SIPARIS_GITHUB}`, Accept: secenek.kabul || 'application/vnd.github+json',
  'User-Agent': 'siparis-kayit', 'X-GitHub-Api-Version': '2022-11-28' } });

/** Belgeye basılan firma bilgisi; distribütörler gönderilmez */
const gerekli = ({ distributorler, ...a } = {}) => a;

/** Sayfadaki kart: siparişin bilgisi ve bu hesabın oluşturduğu belgeler */
function kart(kayit, belge) {
  const acik = String(kayit.siparisBelge || '').split(' ');
  const belgeler = {};
  if (acik.includes('garanti') && belge.garanti) belgeler.garanti = belge.garanti;
  // İmzalanmış ya da distribütörlü CE'nin buradan eksik bir kopyası indirilmesin
  const kapali = acik.includes('ce') && !!belge.ce && !!(belge.ce.imza || belge.ce.distributor);
  if (acik.includes('ce') && belge.ce && !kapali) belgeler.ce = belge.ce;
  return { seri: kayit.seri, musteri: kayit.musteri, model: kayit.model, teslim: kayit.teslim, garanti: belgeler.garanti ? belgeler.garanti.garantiSuresi : '',
    durum: kayit.siparis === 'dogrulandi' ? 'dogrulandi' : 'bekliyor', guncelleme: kayit.guncelleme, ceImzali: kapali, belgeler };
}

/** Hesabın kendi siparişleri, yenisi önce. Kayıtlar tek sorguda okunur; başkasınınki burada elenir, yanıta girmez */
async function listele(eposta, ortam, getir) {
  const sor = async (alanlar) => {
    const r = await github('https://api.github.com/graphql', ortam, getir, { method: 'POST', govde: { query: `{repository(owner:"TheVanerr",name:"docx-veri"){${alanlar}}}` } });
    const d = r.ok ? await r.json() : {};
    if (!d.data || !d.data.repository) throw new Hata(502, `Siparişler okunamadı (${r.status}).`);
    return d.data.repository;
  };
  const dosya = (ad, yol) => `${ad}:object(expression:"${DAL}:${yol}"){...on Blob{text}}`;
  const coz = (b) => { try { return JSON.parse(b.text.replace(/^\uFEFF/, '')); } catch { return null; } };
  const ilk = await sor(`kayitlar:object(expression:"${DAL}:docx/makineler"){...on Tree{entries{name object{...on Blob{text}}}}}${dosya('ayarlar', 'warrantyx/ayarlar.json')}`);
  const kayitlar = ((ilk.kayitlar && ilk.kayitlar.entries) || []).filter((e) => /^[0-9]{7}\.json$/.test(e.name))
    .map((e) => ({ ...coz(e.object), seri: e.name.slice(0, 7) }))
    .filter((k) => k.siparis && k.siparisAcan === eposta)
    .sort((a, b) => String(b.guncelleme).localeCompare(String(a.guncelleme))).slice(0, EN_COK);
  const belge = kayitlar.length ? await sor(kayitlar.map((k) => dosya(`g${k.seri}`, `warrantyx/belgeler/${k.seri}.json`) + dosya(`c${k.seri}`, `warrantyx/ce/${k.seri}.json`)).join('')) : {};
  return { eposta, siparisler: kayitlar.map((k) => kart(k, { garanti: coz(belge[`g${k.seri}`]), ce: coz(belge[`c${k.seri}`]) })), ayarlar: gerekli(coz(ilk.ayarlar) || {}) };
}

async function kaydet(s, eposta, ortam, getir, simdi) {
  const git = (yol, secenek) => github(DEPO + yol, ortam, getir, secenek);
  const json = async (yol, secenek) => {
    const r = await git(yol, secenek);
    if (!r.ok) throw new Hata(502, `Veri deposuna ulaşılamadı (${r.status}).`);
    return r.json();
  };
  const oku = async (yol, ref) => {
    const r = await git(`/contents/${yol}?ref=${ref}`, { kabul: 'application/vnd.github.raw+json' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Hata(502, `Veri deposu okunamadı (${r.status}).`);
    return JSON.parse((await r.text()).replace(/^\uFEFF/, ''));
  };
  const hepsi = dosyalar(s, simdi, eposta);
  for (let deneme = 0; deneme < 4; deneme += 1) {
    const bas = (await json(`/git/ref/heads/${DAL}`)).object.sha;
    const [ayarlar, ...eski] = await Promise.all([oku('warrantyx/ayarlar.json', bas), ...hepsi.map((d) => oku(d.yol, bas))]);
    for (const e of eski.filter(Boolean)) {
      const ayni = (!e.model || sade(e.model) === sade(s.model)) // büyük-küçük harf, boşluk ve tire farkı sayılmaz
        && (!e.musteri || firmaKodu(e.musteri) === firmaKodu(s.musteri));
      if (!ayni) throw new Hata(409, 'Bu seri numarası başka bir model ya da müşteriyle kayıtlı. Seri numarasını denetleyin.');
    }
    const yeni = hepsi.filter((d, i) => !eski[i]);
    if (!yeni.length) throw new Hata(409, 'Bu makinenin kaydı ve belgeleri zaten var.');
    // Kaydı önceden olan makine: bilgisine dokunulmaz, yalnız sipariş işareti eklenir. siparisBelge: bu sayfadan oluşan belgeler
    const { guncelleme, ...onceki } = eski[0] || hepsi[0].veri;
    const acilan = [eski[0] && eski[0].siparisBelge, ...yeni.filter((d) => d.tur !== 'kayit').map((d) => d.tur)].filter(Boolean).join(' ');
    const kayit = { ...onceki, siparis: 'bekliyor', siparisAcan: onceki.siparisAcan || eposta, siparisBelge: acilan, guncelleme: simdi };
    const yazilacak = [{ yol: hepsi[0].yol, veri: kayit }, ...yeni.filter((d) => d.tur !== 'kayit')];
    const agac = (await json(`/git/commits/${bas}`)).tree.sha;
    const tree = await json('/git/trees', { method: 'POST', govde: { base_tree: agac,
      tree: yazilacak.map((d) => ({ path: d.yol, mode: '100644', type: 'blob', content: metin(d.veri) })) } });
    const commit = await json('/git/commits', { method: 'POST', govde: { message: `Sipariş kaydı: ${s.seri} (${eposta})`, tree: tree.sha, parents: [bas] } });
    const r = await git(`/git/refs/heads/${DAL}`, { method: 'PATCH', govde: { sha: commit.sha, force: false } });
    if (r.ok) {
      const belge = Object.fromEntries(yeni.map((d) => [d.tur, d.veri]));
      return { eklenen: yeni.map((d) => d.tur), siparis: kart({ ...kayit, seri: s.seri }, belge), ayarlar: gerekli(ayarlar || {}) };
    }
    if (r.status !== 409 && r.status !== 422) throw new Hata(502, `Kaydedilemedi (${r.status}).`);
    // Arada başka kayıt girdi: yeni hâl üzerinden baştan
  }
  throw new Hata(503, 'Depo şu an meşgul, yeniden deneyin.');
}

export async function karsila(istek, ortam, getir = fetch, simdi = new Date().toISOString()) {
  const baslik = { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (istek.method === 'OPTIONS') return new Response(null, { status: 204, headers: baslik });
  try {
    if (istek.method !== 'POST') throw new Hata(405, 'Desteklenmeyen istek.');
    if (!ortam.SIPARIS_GITHUB || !ortam.SIPARIS_EPOSTALAR) throw new Hata(500, 'Kurulum eksik: Secrets girilmemiş.');
    const eposta = await kisi(istek, ortam, getir);
    const govde = await istek.text();
    if (govde.length > 4000) throw new Hata(413, 'İstek çok büyük.');
    let g;
    try { g = JSON.parse(govde); } catch { throw new Hata(400, 'İstek okunamadı.'); }
    const sonuc = g && g.islem === 'liste' ? await listele(eposta, ortam, getir) : await kaydet(siparisOku(g), eposta, ortam, getir, simdi);
    return new Response(JSON.stringify({ tamam: true, ...sonuc }), { headers: baslik });
  } catch (e) {
    if (!(e instanceof Hata)) console.error(e);
    return new Response(JSON.stringify({ tamam: false, hata: e instanceof Hata ? e.message : 'Beklenmeyen hata oluştu.' }), { status: e instanceof Hata ? e.kod : 500, headers: baslik });
  }
}

if (typeof Deno !== 'undefined') Deno.serve((istek) => karsila(istek, Deno.env.toObject()));
