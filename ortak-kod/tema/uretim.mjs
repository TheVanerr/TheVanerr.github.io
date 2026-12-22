/* DOCX'in koyu teması: renkler ve ortak görünüm burada, uygulamaların stil dosyalarındaki işaretli bloklar buradan üretilir.
   ORTAK-RENK     :root içindeki renk değişkenleri (uygulamanın kendi adlarıyla)
   ORTAK-GORUNUM  dosyanın sonundaki ortak görünüm (düğme, kart, pencere, kaydırma çubuğu; gorunum.css)
   Belge kâğıdı arayüz renginden etkilenmez: belgelerin renkleri kendi stillerinde sabittir, buradaki değişkenleri kullanmaz.
   KaliteX'in kendi teması vardır, burada yoktur. */

/** Arayüz renkleri. Zemin siyaha yakın grafit; katman yükseldikçe açılır (zemin < panel < panel-2 < panel-3 < panel-4). */
export const RENK = {
  'bg-2': '#0a0c10',        // çerçeve: uygulama çubuğu, üst çubuk
  bg: '#0e1014',            // sayfa zemini
  panel: '#15181e',
  'panel-2': '#1b1f27',     // giriş alanı, iç kutu
  'panel-3': '#252a34',     // düğme
  'panel-4': '#313845',     // düğme üzerine gelince
  line: '#232934',
  'line-2': '#343c4a',
  'line-3': '#4c5668',      // üzerine gelince kenarlık
  text: '#eceff4',
  'text-2': '#c6ccd7',
  muted: '#9ba4b4',
  faint: '#838c9d',
  dolfin: '#f0323a',        // arayüz kırmızısı (çizgi, simge); belgelerdeki kırmızı #ff0000'dır
  'dolfin-deep': '#cc1f28', // dolu düğme
  'dolfin-text': '#ff8a90', // koyu zeminde kırmızı yazı
  'dolfin-soft': 'rgba(240, 50, 58, 0.13)',
  'dolfin-line': '#64292f',
  canvas: '#262a33',        // kâğıdın arkasındaki masa
  select: '#3b82f6',
  warn: '#f0b24a',
  'warn-text': '#f7cf83',
  'warn-soft': 'rgba(240, 178, 74, 0.13)',
  'warn-line': '#5f4a1e',
  info: '#6ea8ff',
  'info-soft': 'rgba(110, 168, 255, 0.14)',
  'info-line': '#2a4672',
  ok: '#4cc38a',
  'ok-text': '#8adfb3',
  'ok-soft': 'rgba(76, 195, 138, 0.14)',
  'ok-line': '#28573f',
  link: '#9cc2ff',
  radius: '8px',
  golge: '0 10px 30px rgba(0, 0, 0, 0.42)',
};

/** Uygulamanın kendi değişken adları: ad → RENK anahtarı */
const SEMA = {
  kirmizi: 'dolfin-deep', 'kirmizi-acik': 'dolfin', 'kirmizi-k': 'dolfin-text', 'kirmizi-zemin': 'dolfin-soft',
  metin: 'text', soluk: 'muted', cizgi: 'line', kenar: 'line-2', yuzey: 'panel', zemin: 'panel-2',
  masa: 'canvas', 'masa-metin': 'text', 'masa-soluk': 'muted', 'masa-yuzey': 'panel-2',
  tamam: 'ok', 'tamam-zemin': 'ok-soft', uyari: 'warn', 'uyari-zemin': 'warn-soft', bilgi: 'info', 'bilgi-zemin': 'info-soft', golge: 'golge',
};
const ETIKET = {
  bg: 'bg', panel: 'panel', panel2: 'panel-2', panel3: 'panel-3', hover: 'panel-4', line: 'line', line2: 'line-2', ink: 'text', muted: 'muted', faint: 'faint',
  accent: 'dolfin-deep', 'accent-d': 'dolfin', 'accent-t': 'dolfin-text', 'accent-soft': 'dolfin-soft', blue: 'link', 'blue-soft': 'info-soft',
  warn: 'warn', 'warn-soft': 'warn-soft', on: 'text', 'on-ink': 'bg', stage: 'canvas', r: 'radius',
};
const DOCUMENTX = {
  'bg-primary': 'bg', 'bg-secondary': 'panel', 'bg-tertiary': 'panel-2', 'bg-card': 'panel-3', accent: 'dolfin-deep', 'accent-hover': 'dolfin', 'accent-soft': 'dolfin-soft',
  'text-primary': 'text', 'text-secondary': 'muted', 'text-muted': 'faint', border: 'line', 'border-light': 'line-2', success: 'ok', shadow: 'golge',
};
const KISA = { bg: 'bg', card: 'panel', line: 'line', text: 'text', muted: 'muted', red: 'dolfin-deep' };

const satirlar = (adlar, girinti) => Object.entries(adlar || Object.fromEntries(Object.keys(RENK).map((k) => [k, k])))
  .map(([ad, k]) => { if (!(k in RENK)) throw new Error(`tema: ${k} rengi yok`); return `${girinti}--${ad}: ${RENK[k]};`; }).join('\n');

/** Renk bloğu: [dosya, kendi adları (yoksa ortak adlar), girinti] */
const RENKLER = [
  ['ortak/tema.css', null, '  '],
  ['apps/electricx/ortak/tema.css', null, '  '],
  ['apps/warrantyx/codes/tema.css', null, '  '],
  ['apps/layoutx/app/app.css', null, '  '],
  ['apps/bomx/codes/bomx.css', null, '  '],
  ['apps/rax/app/css/ui.css', null, '  '],
  ['apps/ppx/P-IDX/P&ID/codes/engine/engine.css', null, '  '],
  ['apps/ppx/PNOMATIKX/PNOMATIK/codes/engine/engine.css', null, '  '],
  ['apps/electricx/SEMA/index.html', { ...Object.fromEntries(Object.keys(RENK).filter((k) => k !== 'golge').map((k) => [k, k])), ...SEMA }, '    '],
  ['apps/electricx/ETIKET/index.html', { ...Object.fromEntries(Object.keys(RENK).filter((k) => !(k in ETIKET)).map((k) => [k, k])), ...ETIKET }, '  '],
  ['apps/documentx/codes/style.css', { ...Object.fromEntries(Object.keys(RENK).filter((k) => !(k in DOCUMENTX)).map((k) => [k, k])), ...DOCUMENTX }, '  '],
  ['apps/ppx/index.html', { ...Object.fromEntries(Object.keys(RENK).filter((k) => !(k in KISA)).map((k) => [k, k])), ...KISA }, '      '],
];

/** Ortak görünüm bloğu; "haric": bu sınıfları kendi anlamıyla kullanan uygulamada o bölümler yazılmaz */
const GORUNUM = [
  ['ortak/tema.css', []],
  ['apps/electricx/ortak/tema.css', []],
  ['apps/warrantyx/codes/tema.css', []],
  ['apps/layoutx/app/app.css', []],
  ['apps/bomx/codes/bomx.css', []],
  ['apps/rax/app/css/ui.css', []],
  ['apps/ppx/P-IDX/P&ID/codes/engine/engine.css', []],
  ['apps/ppx/PNOMATIKX/PNOMATIK/codes/engine/engine.css', []],
];

export default function uret(oku) {
  const gorunum = oku('gorunum.css');
  return [
    ...RENKLER.map(([hedef, adlar, girinti]) => ({ hedef, blok: 'ORTAK-RENK', metin: satirlar(adlar, girinti) })),
    ...GORUNUM.map(([hedef]) => ({ hedef, blok: 'ORTAK-GORUNUM', metin: gorunum })),
  ];
}
