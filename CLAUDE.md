# DOCX — Claude çalışma notları

Dolfin makine dokümantasyonu uygulamaları tek depoda (`apps/<uygulama>/`), KaliteX kalite kontrol uygulamaları `kalitex/`'te. Çalışma dili Türkçe.

- Yalnız kullanıcının adını verdiği uygulamanın klasöründe çalış; o klasörün CLAUDE.md dosyası kuralları verir. Başka uygulamaları "bağlam için" tarama.
- Bu depo HERKESE AÇIKTIR: müşteri verisi (proje klasörleri, seri numaralı belgeler, müşteri PDF'leri, fotoğraflar, müşteri ya da makine adları), erişim anahtarı ve büyük dosya (STEP vb.) asla eklenmez. Test ve örneklerde genel adlar kullan (`makine1`, `ornek-a`).
- Veri gizli `TheVanerr/docx-veri` deposunda (yerel kopya `docx`'in yanında), her uygulama kendi klasöründe; büyük CAD dosyaları orada Git LFS'le. Bu depo GitHub'da `TheVanerr/TheVanerr.github.io`. Kalite ve DOCX'le ilgili her şey bu iki depoda: yeni depo açılmaz, ayrı yayın deposu kurulmaz.
- Commit mesajı Türkçe, kısa: `<uygulama>: <ne değişti>` (ör. `bomx: arama düzeltildi`).
- Commit ve push yalnız kullanıcı isterse.

## Hangi konu nerede

O klasörde çalışınca kendiliğinden yüklenir; başka yerden çalışırken gerekirse elle oku.

| Konu | Dosya |
|---|---|
| Ana ekran, makine sayfası, kayıt, standart paket, Toplu PDF, onay, denetim, kılavuz verisi, veri bağlantısı | `kabuk/CLAUDE.md` (dizin) → `kabuk/NOTLAR.md` (ilgili bölüm) |
| Test modu, yayın sitesi, `sw.js`, `guncelle.cmd`, çalışma alanı | `araclar/CLAUDE.md` |
| PDF motoru, eşitleme, tema, dar ekran betiği | `ortak-kod/CLAUDE.md` |
| Uygulamanın kendisi | `apps/<uygulama>/CLAUDE.md`, `kalitex/CLAUDE.md` |

## Uygulama değiştirirken

- İlk satırı "ÜRETİLİR" olan dosyalar ve `▼ … ▲` / `ORTAK-…` blokları elle değiştirilmez: `ortak-kod/`'da değiştir → `node araclar/ortak-yaz.mjs` → `node araclar/ortak-test.mjs`. `<head>`'deki `belge-bekle` ve `dar-ekran` betikleri bütün sayfalarda aynıdır, birinde değişen hepsine yazılır.
- Kabuk uygulamanın verisini okur. Şunlardan biri değişirse kabuktaki karşılığı da güncellenir (`kabuk/NOTLAR.md`): veri yolu ya da doğrudan bağlantı (Makine sayfası), "Yeni…" penceresinin alan ve düğme kimlikleri (Makine kaydı), belge biçimi, DATA anahtarı, JSON alanı (Denetim, Kılavuz verisi), LVD / risk tablolarının başlıkları (Standart paket), PDF adı ya da `window.DocxPdf` kancası (Toplu PDF), KaliteX form satırı (Standart paket).
- PDF adı `<seri>-<FİRMA>-<MODEL> <İNGİLİZCE BELGE ADI>.pdf`. P&ID ve pnömatik PDF'inde önce şema, sonra açıklama sayfaları.
- Uygulamaya ayrı anahtar ya da depo girişi eklenmez; hepsi ortak `localStorage.docx_github`'ı kullanır. Gizli anahtar hiçbir dosyaya yazılmaz.
- Uygulamaya yeni bir GitHub uç noktası ya da yazma yolu eklenirse test sunucusu ve koruması da karşılamalıdır (`araclar/CLAUDE.md` > Test modu).
- DocumentX ve SoftwareX belgeleri bilgisayardaki klasörden okur (File System Access); belgeler depoya ve siteye girmez.
- Makinenin kılavuzu istenince önce `node araclar/kilavuz.mjs <seri>`; çelişki denetimi `node araclar/denetim.mjs <seri>`.
- Yeni DOCX uygulaması: `UYGULAMALAR` (`kabuk/kabuk.js`) + site üreticisi + `yayin.yml` test adımı + `kabuk/simgeler.js`.
- Değişiklikten sonra kullanıcıya test modunda (`test-modu.cmd`) bakabileceğini söyle.
