# Uygulama içi PDF motoru (web/pdf)

DocumentX.vbs olmadan (DOCX kabuğu, test modu, tarayıcı) PDF'i doğrudan üretir; yazdırma penceresi açılmaz.
Çağıran: `web/exporters.js > printPdfInPage`. Dosyalar gerektiğinde `loadScript` ile yüklenir (açılışı yavaşlatmaz).

| Dosya | Kaynak | DocumentX ayarı (`ortak-kod/pdf/uretim.mjs`) |
|---|---|---|
| `pdf.js` | `ortak-kod/pdf/pdf.js` (üretilir) | üretici adı DocumentX |
| `pdf-dom.js` | `ortak-kod/pdf/pdf-dom.js` (üretilir) | sayfa `.a4-page`; italik eğilerek çizilir (`egim`); noktalı / kesikli kenarlık (`kesikli`); sayfa boyu standart kağıda (A4 / A5 / Letter) oturur (`kagitlar`); yazı tipleri `fonts.js`'ten (`gomulu`) |
| `fonts.js` | `apps/rax/app/assets/fonts/fonts.js` (`araclar/fontlari-gom.mjs` üretir) | yok |

Yazı tipleri: Carlito (Calibri ile aynı ölçüler) ve Selawik (Segoe UI) SIL Open Font License (`OFL-Carlito.txt`,
`OFL-Selawik.txt`); eksik simgeler RaSym, DejaVu'dan türetilmiştir (`LICENSE-DejaVu.txt`). İtalik kesim gömülü değildir.

Motor ekrandaki düğümleri çizer: liste işaretleri (`::marker`) ve `::before` kutuları DOM'da olmadığı için
`exporters.js` çizimden önce geçici gerçek öğeye çevirir. Motor bu klasörde değiştirilmez: `ortak-kod/pdf/` değişir,
`node araclar/ortak-yaz.mjs` bütün uygulamalara yazar. `fonts.js` elle kopyadır; R&AX'te yeniden üretilirse buraya da kopyalayın.
