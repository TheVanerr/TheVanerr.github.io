/* ── DOCX Toplu PDF kancası: window.DocxPdf ──
   DOCX makine sayfası bu sayfayı gizli bir çerçevede index.html?docx-pdf=1 ile açar ve makinenin
   kullanım kılavuzunu PDF baytı olarak alır (ortak sözleşme: surum 1).
   - Klasör: yalnız saklı DocumentX klasörüne sessiz bağlanılır (web/connect.js); izin yoksa uret
     anlaşılır Türkçe hata fırlatır. İzin istenmez, klasör seçtirilmez.
   - Belge: belge.ad (= projects/<ad>/, makine sayfasının "proje:<ad>" ile açtığı kılavuz); yoksa
     anahtar ya da dosyalar[].yol.
   - Diller: kılavuzun bütün dilleri (project.yaml > diller + dosyası olanlar), o sırayla tek PDF'te;
     her dilin kendi kapağı ve içindekileri (Toplu çıktı'nın çok dilli PDF'i: export.js > producePdf).
   - Klasöre (exports/) yazılmaz, indirilmez, yazdırılmaz; son kılavuz / görünüm / dil hatırlanmaz
     (state.js > prefSet bu modda bellekte tutar). */
(function () {
  if (window.DX_DOCX_PDF !== true) return;
  let busy = false;
  const hazir = Promise.race([appStarted.then(() => {}), DXConnect.failed.then(() => {})]);

  /* Belgenin DocumentX proje klasörü adı adayları (sırayla) */
  function adaylar(belge) {
    const b = belge || {};
    const out = [b.ad, b.anahtar];
    (Array.isArray(b.dosyalar) ? b.dosyalar : []).forEach((d) => {
      const m = /^projects\/([^/]+)\/?/.exec(String((d && d.yol) || ''));
      if (m) out.push(m[1]);
    });
    return [...new Set(out.map(s => String(s || '').replace(/^proje:/, '').replace(/[\\/]+$/, '').trim()).filter(Boolean))];
  }

  async function uret(belge) {
    await hazir;
    if (DXConnect.failure()) throw new Error(DXConnect.failure());
    if (busy || exportRunning) throw new Error('DocumentX: önceki PDF üretimi henüz bitmedi');
    if (belge && belge.uygulama && belge.uygulama !== 'documentx') throw new Error(`DocumentX bu belgeyi üretmez (${belge.uygulama})`);
    const adlar = adaylar(belge);
    if (!adlar.length) throw new Error('DocumentX: belgenin proje klasörü adı yok');
    busy = true;
    exportRunning = true;
    try {
      const guides = await window.dxApi.listGuides();
      const guide = adlar.map(a => guides.find(g => g.id === 'proje:' + a)).find(Boolean);
      if (!guide) throw new Error(`DocumentX klasöründe "${adlar[0]}" kılavuzu bulunamadı (projects/${adlar[0]}/)`);

      await onModelChange(guide.id, { forExport: true });
      if (currentGuideId !== guide.id || !document.querySelector('#pagesContainer > .a4-page')) {
        throw new Error(`"${adlar[0]}" kılavuzu çizilemedi (içerik bulunamadı)`);
      }
      const uyari = [];
      // project.yaml'da yazılı olup dosyası olmayan dil PDF'e girmez
      const dosyali = Array.isArray(guide.diller) && guide.diller.length ? guide.diller : currentDiller;
      const langs = currentDiller.filter(l => dosyali.includes(l));
      currentDiller.filter(l => !dosyali.includes(l)).forEach(l => uyari.push(`${l.toUpperCase()} çevirisi yok (dosya bulunamadı); PDF'e girmedi`));
      if (!langs.length) throw new Error(`"${adlar[0]}" kılavuzunda basılacak dil yok`);

      const out = await producePdf(langs, (opts) => {
        const eksik = [...new Set([...document.querySelectorAll('#pagesContainer img')]
          .filter(i => i.complete && !i.naturalWidth)
          .map(i => assetRelFromUrl(i.getAttribute('src') || '')))];
        if (eksik.length) uyari.push(`eksik görsel: ${eksik.join(', ')}`);
        return DXExport.pdfBytes(opts);
      });
      return { bayt: out.bytes, sayfa: out.pages, ad: out.name, uyari: uyari.concat(out.warnings || []) };
    } finally {
      exportProgress(null);
      exportRedraw = false;
      exportRunning = false;
      busy = false;
    }
  }

  window.DocxPdf = { surum: 1, hazir, uret };
})();
