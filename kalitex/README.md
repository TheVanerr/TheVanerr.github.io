# KaliteX

Dolfin kalite kontrol uygulamaları. DOCX'ten ayrı çalışır ve ayrı adreslerde yayınlanır; kaynak kodu burada durur.

| Klasör | Uygulama | Adres |
|---|---|---|
| `kalite/` | KaliteX: makine kalite kontrol formları (seri no `<seri>-<FİRMA>-<MODEL>`), fotoğraflar, form raporu | https://thevanerr.github.io/KaliteX/ |
| `ekip/` | KaliteX Ekip: HAYIR çıkan maddeler, makineyi yapanın sayfasında | https://thevanerr.github.io/kalitex-ekip/ |
| `gorev/` | KaliteX Görev: montaj ekibine görev verme | https://thevanerr.github.io/kalitex-gorev/ |
| `pano/` | KaliteX Pano: salt okunur kalite izleme panosu | https://thevanerr.github.io/kalitex-pano/ |

Veri Supabase'te (adres ve herkese açık "publishable" anahtar sayfalarda; erişimi veritabanındaki güvenlik kuralları
belirler). Fotoğraflar Supabase ya da Google Drive'da; günlük arşiv ayrı bir işte (`kalitex-arsiv`).

## Değişiklik yapmak

1. Değişikliği bu klasörde yap (eski `KaliteX`, `KaliteX-Ekip`, `KaliteX-Gorev`, `KaliteX-Pano` klasörlerinde ya da
   GitHub'daki aynı adlı depolarda değil).
2. Dene: uygulamanın klasöründeki **TEST MODU.cmd**'ye çift tıkla. Gerçek veri yalnız okunur, hiçbir şey yazılmaz;
   telefondan da açılır (aynı Wi-Fi). Kalite 8899, Ekip 8898, Pano 8897, Görev 8896 numaralı kapıdan açılır.
3. Sürümü artır: `sw.js`'teki `CACHE` ile sayfadaki sürüm sabiti (`KX_SURUM`, `EKIP_SURUM`, `GOREV_SURUM`, `PANO_SURUM`)
   birlikte ve aynı değere. Telefonlardaki uygulama yeni sürümü buradan anlar.
4. Göndermeden önce: `node kalitex/kalitex-test.mjs` (sürüm uyumu, önbellekteki dosyalar, betiklerin sözdizimi,
   gizli anahtar).
5. docx'i gönder (commit + push). **Aynalar** iş akışı değişen uygulamayı kendi deposuna (`TheVanerr/KaliteX`,
   `kalitex-ekip`, `kalitex-gorev`, `kalitex-pano`) kopyalar; GitHub Pages bir iki dakikada yayınlar. Adresler ve
   telefonlara kurulu uygulamalar değişmez.

Bu depolar artık yalnız yayın aynasıdır: elle değiştirilmez. Biri doğrudan değiştirilirse aynalar o depoyu ezmez,
durup uyarır (Actions → Aynalar); değişiklik önce buraya taşınır.

## Yalnız burada duran dosyalar

Aynaya (yayına) girmez: `_test/` (test sunucusu), `TEST MODU.cmd`, Supabase'e elle uygulanan bazı SQL betikleri
(`supabase-form-tasima.sql`, `supabase-guvenlik-denetim.sql`, `supabase-ekip*.sql`, `supabase-gorev.sql`) ve
`kalite-kontrol-kriterleri.json`. Liste: `../araclar/aynalar.json` > `haric`. SQL betikleri Supabase'in SQL
düzenleyicisinde elle çalıştırılır; depo bunları kendiliğinden uygulamaz.

`kalite/.github/workflows/supabase-keepalive.yml` KaliteX deposunda çalışır (Supabase'i uyanık tutar); docx'te çalışmaz.
