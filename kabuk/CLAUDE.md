# Kabuk — Claude çalışma notları

Kurallar ve dosya biçimleri `kabuk/NOTLAR.md`'de, konu konu. Bir dosyayı değiştirmeden önce yalnız onun bölümünü oku:
`awk '/^## Onay$/{f=1;print;next} /^## /{f=0} f' kabuk/NOTLAR.md` (başlığı değiştir).

| Dosya | Bölüm | Test (`node araclar/…`) |
|---|---|---|
| `index.html`, `kabuk.js`, `gezinti.js`, `simgeler.js` | Çubuk ve pencereler | `gezinti-test.js` |
| `masa.js`, `masa-cekirdek.js` | Ana ekran | `masa-test.js` |
| `makine.js`, `makine-cekirdek.js` | Makine sayfası | `makine-test.js` |
| `kayit.js`, `kayit-cekirdek.js` | Makine kaydı | `kayit-test.js` |
| `paket.js`, `paket-cekirdek.js` | Standart paket | `paket-test.js` |
| `toplu-pdf.js` | Toplu PDF, P&ID sırası | `makine-test.js` |
| `onay.js`, `onay-cekirdek.js` | Onay | `onay-test.js`, `toplu-onay-test.js` |
| `denetim-cekirdek.js`, `denetim-belgeler.js`, `sema-cekirdek.js` (elektrik şeması PDF'i) | Denetim, Künye, Belge durumu, Değer sahipliği | `denetim-test.js` |
| `kilavuz-cekirdek.js` | Kılavuz verisi, Teknik dosya | `kilavuz-test.js` |
| `karsilastir.js`, `duzelt-cekirdek.js` | Karşılaştırma ve düzeltme | `duzelt-test.js` |
| `anahtar.js`, `google.js` | Veri bağlantısı | `anahtar-test.js`, `google-test.js` |

Her yerde geçerli:

- Kabuk uygulamaların veritabanına (IndexedDB) yazmaz; belgeye yalnız kullanıcı onaylayınca, dosya kimliğiyle yazar.
- Kabuk çerçeveyi `location.replace` ile götürür (`f.src =` yazılmaz). Belge ekrana gelene kadar liste görünmez.
- Bilinmeyen tarih ya da okunamayan belge "yok" diye gösterilmez.
- Yeni ekran 390 piksel genişlikte de denenir; renk `ortak/tema.css` değişkenlerinden (`ortak-kod/CLAUDE.md`).
