/* Eşitleme kodunun uygulamalardaki karşılıkları (araclar/ortak-yaz.mjs). Kod aynıdır; fark yalnız aşağıdaki değerlerdir
   (alanların anlamı github.js'in başında). */

const readme = (ad, ek = '') => ({
  yol: 'README.md',
  mesaj: `${ad} veri deposu`,
  metin: `# ${ad} veri deposu\n\nBu depo ${ad} programı tarafından yönetilir. Dosyaları elle değiştirmeyin.\n${ek}`,
});
const GECERSIZ = "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı";

const GITHUB = [
  { hedef: 'apps/bomx/ortak/bomx-github.js', ad: 'BomxGitHub', ayar: {
    klasor: 'bomx',
    ilk: readme('BOMX', '\n- `BOM/kutuphane/` komponent kütüphanesi\n- `BOM/projeler/` projeler ve malzeme listeleri\n- `BOM/sablonlar/` hazır setler\n- `BOM/ayarlar.json` ayarlar\n'),
  } },
  { hedef: 'apps/ppx/ortak/ppx-github.js', ad: 'PpxGitHub', ayar: { klasor: 'ppx', ilk: readme('P&PX') } },
  { hedef: 'apps/electricx/ortak/ex-github.js', ad: 'ExGitHub', ayar: { klasor: 'electricx', ilk: readme('ELECTRICX') } },
  // WarrantyX anahtar sorununu tek metinle gösterir
  { hedef: 'apps/warrantyx/ortak/wx-github.js', ad: 'WxGitHub', ayar: {
    klasor: 'warrantyx', ilk: readme('WarrantyX'), metin: { izin: GECERSIZ, yok: GECERSIZ },
  } },
  // R&AX kayıtları bekletmez, doğrudan yazar (metinler). Kökte dosya açmaz: yerel çalışma kopyası R&AX kökünü paylaşır,
  // kökteki README.md uygulamanındır
  { hedef: 'apps/rax/app/js/github.js', ad: 'RaGitHub', ayar: {
    klasor: 'rax',
    ilk: { yol: 'projects/.gitkeep', mesaj: 'Risk Analizi veri deposu', metin: '' },
    metin: {
      izin: "DOCX'teki ortak anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli).",
      yok: 'Depo bulunamadı ya da DOCX\'teki ortak anahtarın bu depoya erişimi yok ("Only select repositories" altında docx-veri seçili olmalı).',
      sinir: 'GitHub hız sınırına ulaşıldı; biraz sonra yeniden denenecek.',
      kapali: 'GitHub şu an yanıt vermiyor; biraz sonra yeniden deneyin.',
      gecikti: 'GitHub zamanında yanıt vermedi; biraz sonra yeniden deneyin.',
      baglanti: "GitHub'a ulaşılamadı. İnternet bağlantısını kontrol edin.",
    },
    boyutlu: true,
    onbellek: 'force-cache',
  } },
];

/* Yerel veritabanı (db.js). ELECTRICX'inki (ex-db.js) ayrıdır: baytları ayrı depoda tutar, büyük dosyaları ilk okumada
   indirir; saklama biçimi başka olduğu için buraya alınmaz (cihazlardaki kayıtlı veritabanının biçimi değişirdi). */
const DB = [
  { hedef: 'apps/ppx/ortak/ppx-db.js', ad: 'PpxDb', ayar: { ad: 'P&PX', yedek: ['ppx-yedek'] } },
  { hedef: 'apps/bomx/ortak/bomx-db.js', ad: 'BomxDb', ayar: { ad: 'BOMX', yedek: ['bomx-yedek'] } },
  // Önceki sürümün indirdiği yedekler (ppx-yedek) de yüklenir
  { hedef: 'apps/warrantyx/ortak/wx-db.js', ad: 'WxDb', ayar: { ad: 'WarrantyX', yedek: ['warrantyx-yedek', 'ppx-yedek'] } },
];

/** Depo kodu kendine özgü programlar (çağıranı başka biçim bekler): yalnız süre sınırlı istek, işaretli blok olarak */
const ISTEK = ['apps/layoutx/app/web.js', 'apps/ppx/pwa/ppx-kabuk.js'];

const VARSAYILAN = { klasor: '', ilk: {}, metin: {}, boyutlu: false, onbellek: 'no-store' };

function ayarYaz(ayar, js) {
  for (const k of Object.keys(ayar)) if (!(k in VARSAYILAN)) throw new Error(`github.js bilinmeyen ayar: ${k}`);
  return `  const AYAR = {\n${Object.entries({ ...VARSAYILAN, ...ayar }).map(([k, v]) => `    ${k}: ${js(v)}`).join(',\n')}\n  };`;
}

export default (oku, { blokYaz, blokOku, baslik, js }) => [
  ...GITHUB.map((u) => ({
    hedef: u.hedef,
    metin: baslik('depo/github.js') + blokYaz(oku('github.js'), 'AYAR', ayarYaz(u.ayar, js), 'github.js').replace(/\bOrtakGitHub\b/g, u.ad),
  })),
  ...DB.map((u) => ({
    hedef: u.hedef,
    metin: baslik('depo/db.js') + blokYaz(oku('db.js'), 'AYAR', `  const AYAR = ${js(u.ayar)};`, 'db.js').replace(/\bOrtakDb\b/g, u.ad),
  })),
  ...ISTEK.map((hedef) => ({ hedef, blok: 'İSTEK', metin: blokOku(oku('github.js'), 'İSTEK', 'github.js') })),
];
