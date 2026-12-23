/* Ayrı adreste açılan uygulamalar: DOCX'le aynı sitede (https://thevanerr.github.io/), kendi klasörlerinde.
   yol: sitedeki klasör = adres (https://thevanerr.github.io/<yol>/). Telefonlara ve bilgisayarlara kurulu uygulamaların
   adresidir: değiştirilmez (büyük-küçük harf dahil). 08.12.2026'ya kadar her biri ayrı bir yayın deposuydu (KaliteX,
   kalitex-ekip, kalitex-gorev, kalitex-pano, P-PX); artık bu deponun tek sitesinden çıkar.
   kaynak: depodaki klasör (yalnız git'te izlenen dosyalar). haric: yalnız depoda duran geliştirme dosyaları (klasör için
   sonda '/', dosya adı kalıbı için '*'). Nokta ya da alt çizgiyle başlayan dosya ve klasörler de yayına girmez (eski
   yayın depolarındaki GitHub Pages kuralı: .github, .gitignore, _test, _serve_https.py …).
   Kullananlar: araclar/site-hazirla.mjs (site), kalitex/kalitex-test.mjs (yayın öncesi denetim), araclar/test-sunucu.mjs
   (test modu aynı adresleri karşılar). DOCX kabuğu KaliteX'in dördünü bu adreslerden açar (kabuk/kabuk.js > web). */

export const SITELER = [
  { yol: 'KaliteX', kaynak: 'kalitex/kalite', haric: ['_test/', 'TEST MODU.cmd', 'kalite-kontrol-kriterleri.json', 'supabase-form-tasima.sql', 'supabase-guvenlik-denetim.sql', 'supabase-okuma-kapat.sql', 'supabase-okuma-ac.sql'] },
  { yol: 'kalitex-ekip', kaynak: 'kalitex/ekip', haric: ['_test/', 'TEST MODU.cmd', 'supabase-ekip.sql', 'supabase-ekip-v3.sql'] },
  { yol: 'kalitex-gorev', kaynak: 'kalitex/gorev', haric: ['_test/', 'TEST MODU.cmd', 'supabase-gorev.sql'] },
  { yol: 'kalitex-pano', kaynak: 'kalitex/pano', haric: ['_test/', 'TEST MODU.cmd'] },
  // P&PX giriş ekranı; program girişten sonra bu deponun apps/ppx klasöründen iner (apps/ppx/pwa/ppx-kabuk.js)
  { yol: 'P-PX', kaynak: 'apps/ppx/pwa', haric: [] },
  // Sipariş kaydı: dışarıdaki hesabın tek sayfası (kurulumu apps/warrantyx/siparis/KURULUM.md; işlevi Supabase'te çalışır)
  { yol: 'siparis', kaynak: 'apps/warrantyx/siparis', haric: ['sunucu/', 'KURULUM.md'] },
];

const kacis = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Geliştirme dosyası mı (haric kalıpları; yol sitenin klasörüne göre) */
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

/** Sitenin klasöründeki dosya yayına girer mi */
export function yayindaMi(site, yol) {
  return !haricMi(yol, site.haric) && !yol.split('/').some((p) => p.startsWith('.') || p.startsWith('_'));
}
