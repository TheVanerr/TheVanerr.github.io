/* PDF motorunun uygulamalardaki karşılıkları (araclar/ortak-yaz.mjs). Kod aynıdır; fark yalnız aşağıdaki değerlerdir
   (alanların anlamı pdf-dom.js'in başında). Yeni uygulama: buraya satır, uygulamanın çevrimdışı listesine iki dosya. */

const yazi = (family, weight, file) => ({ family, weight, file, name: file.replace(/\.ttf$/, '') });
const SELAWIK = (family) => [
  { family, weight: 400, file: 'selawk.ttf', name: 'Selawik-Regular' },
  { family, weight: 600, file: 'selawksb.ttf', name: 'Selawik-Semibold' },
  { family, weight: 700, file: 'selawkb.ttf', name: 'Selawik-Bold' },
];
const CARLITO = (family) => [yazi(family, 400, 'Carlito-Regular.ttf'), yazi(family, 700, 'Carlito-Bold.ttf')];

// Belge Calibri / Segoe UI ister, aynı ölçüdeki Carlito / Selawik o adla yüklenir (yalnız PDF üretilirken)
const OFFICE = { yazilar: [...CARLITO('Calibri'), ...SELAWIK('Segoe UI')], yedek: ['Calibri', 'Segoe UI'] };
// Yazı tipleri sayfayla gelir (RA_FONTS, base64) ve kendi adlarıyla kalıcıdır: önizleme ile PDF aynı yazı tipiyle dizilir
const GOMULU = {
  yazilar: [...CARLITO('Carlito'), ...SELAWIK('Selawik'), yazi('RaSym', 400, 'RaSym-Regular.ttf'), yazi('RaSym', 700, 'RaSym-Bold.ttf')],
  yedek: ['Carlito', 'Selawik', 'RaSym'],
  takma: { calibri: 'Carlito', 'segoe ui': 'Selawik' },
  gomulu: 'RA_FONTS',
  foto: { dpi: 220, kalite: 0.86 },
};

const UYGULAMALAR = [
  { yer: 'apps/ppx/P-IDX/P&ID/codes/engine', ad: 'PidPdf', ayar: { uretici: 'P&IDX', ...OFFICE } },
  { yer: 'apps/ppx/PNOMATIKX/PNOMATIK/codes/engine', ad: 'PidPdf', ayar: { uretici: 'PNOMATIKX', ...OFFICE } },
  // Belge yalnız Segoe UI kullanır: Calibri (Carlito, 1,3 MB) yüklenmez
  { yer: 'apps/bomx/codes/pdf', ad: 'PidPdf', ayar: { uretici: 'BOMX', yazilar: SELAWIK('Segoe UI'), yedek: ['Segoe UI'] } },
  // Caladea ve Barlow (CE belgesi) bilgisayarda yüklü değildir: uygulama useOnScreen ile önizlemeye de ekler.
  // ELECTRICX'in pano listesi de bu kopyayı kullanır (apps/electricx/KUTU/kutu.js > MOTOR)
  { yer: 'apps/warrantyx/codes', ad: 'PidPdf', ayar: {
    uretici: 'WarrantyX',
    yazilar: [...OFFICE.yazilar, yazi('Caladea', 400, 'Caladea-Regular.ttf'),
      yazi('Barlow Semi Condensed', 300, 'BarlowSemiCondensed-Light.ttf'), yazi('Barlow Semi Condensed', 400, 'BarlowSemiCondensed-Regular.ttf')],
    yedek: OFFICE.yedek,
    foto: { enAz: 160000, kalite: 0.9 },
  } },
  { yer: 'apps/layoutx/belge/pdf', ad: 'LayoutPdf', ayar: { uretici: 'LayoutX', sayfa: 'lb-print', ...OFFICE, halka: true } },
  { yer: 'apps/rax/app/js', ad: 'RaPdf', etiket: 'RAX', ayar: { uretici: 'Risk Analizi', icIce: true, ...GOMULU } },
  { yer: 'apps/documentx/codes/web/pdf', ad: 'RaPdf', etiket: 'RAX', ayar: {
    uretici: 'DocumentX', sayfa: 'a4-page', ...GOMULU, egim: 0.2, kesikli: true, kagitlar: [[210, 297], [148, 210], [215.9, 279.4]],
  } },
];

const VARSAYILAN = { uretici: '', sayfa: 'print-sheet', icIce: false, yazilar: [], yedek: [], takma: {}, gomulu: null, foto: null, egim: 0, kesikli: false, halka: false, kagitlar: [] };

function ayarYaz(ayar, js) {
  for (const k of Object.keys(ayar)) if (!(k in VARSAYILAN)) throw new Error(`pdf-dom.js bilinmeyen ayar: ${k}`);
  const satir = Object.entries({ ...VARSAYILAN, ...ayar }).map(([k, v]) => (k === 'yazilar'
    ? `    yazilar: [\n${v.map((y) => `      ${js(y)}`).join(',\n')}\n    ]`
    : `    ${k}: ${js(v)}`));
  return `  const AYAR = {\n${satir.join(',\n')}\n  };`;
}

export default (oku, { blokYaz, baslik, js }) => UYGULAMALAR.flatMap((u) => {
  const adla = (t) => t.replace(/\bOrtakPdf(Dom)?\b/g, (tam, dom) => u.ad + (dom || ''));
  const yazici = `  const AYAR = ${js({ uretici: u.ayar.uretici, etiket: u.etiket || 'PID' })};`;
  return [
    { hedef: `${u.yer}/pdf.js`, metin: baslik('pdf/pdf.js') + adla(blokYaz(oku('pdf.js'), 'AYAR', yazici, 'pdf.js')) },
    { hedef: `${u.yer}/pdf-dom.js`, metin: baslik('pdf/pdf-dom.js') + adla(blokYaz(oku('pdf-dom.js'), 'AYAR', ayarYaz(u.ayar, js), 'pdf-dom.js')) },
  ];
});
