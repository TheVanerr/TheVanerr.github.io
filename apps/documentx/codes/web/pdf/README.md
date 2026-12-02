# Uygulama içi PDF motoru (web/pdf)

DocumentX.vbs olmadan (DOCX kabuğu, test modu, tarayıcı) PDF'i doğrudan üretir; yazdırma penceresi açılmaz.
Çağıran: `web/exporters.js > printPdfInPage`. Dosyalar gerektiğinde `loadScript` ile yüklenir (açılışı yavaşlatmaz).

| Dosya | Kaynak | DocumentX farkı |
|---|---|---|
| `pdf.js` | `apps/rax/app/js/pdf.js` (P&PX motorundan) | `text()` eğme parametresi (italik); üretici adı DocumentX |
| `pdf-dom.js` | `apps/rax/app/js/pdf-dom.js` | sayfa `.a4-page`; italik eğilerek çizilir; noktalı / kesikli kenarlık; CSS `zoom` (A5 kapak) için yazı boyu ve kenarlık çarpanı; sayfa boyu standart kağıda (A4 / A5 / Letter) oturur; sayfa arası sıra `MessageChannel`, görsel `load` ile beklenir |
| `fonts.js` | `apps/rax/app/assets/fonts/fonts.js` (`araclar/fontlari-gom.mjs` üretir) | yok |

Yazı tipleri: Carlito (Calibri ile aynı ölçüler) ve Selawik (Segoe UI) SIL Open Font License (`OFL-Carlito.txt`,
`OFL-Selawik.txt`); eksik simgeler RaSym, DejaVu'dan türetilmiştir (`LICENSE-DejaVu.txt`). İtalik kesim gömülü değildir.

Motor ekrandaki düğümleri çizer: liste işaretleri (`::marker`) ve `::before` kutuları DOM'da olmadığı için
`exporters.js` çizimden önce geçici gerçek öğeye çevirir. R&AX'teki motor değişirse farkları buraya da taşıyın.
