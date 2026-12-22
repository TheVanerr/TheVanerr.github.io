# KaliteX

Dolfin kalite kontrol uygulamaları. DOCX'le aynı siteden, kendi adreslerinde açılır; DOCX'in içinde de, çubuğun
**Kalite** grubunda açılır (https://thevanerr.github.io/docx/#kalitex). Kaynak kodu burada durur.

| Klasör | Uygulama | Adres |
|---|---|---|
| `kalite/` | KaliteX: makine kalite kontrol formları (seri no `<seri>-<FİRMA>-<MODEL>`), fotoğraflar, form raporu | https://thevanerr.github.io/KaliteX/ |
| `ekip/` | KaliteX Ekip: HAYIR çıkan maddeler, makineyi yapanın sayfasında | https://thevanerr.github.io/kalitex-ekip/ |
| `gorev/` | KaliteX Görev: montaj ekibine görev verme | https://thevanerr.github.io/kalitex-gorev/ |
| `pano/` | KaliteX Pano: salt okunur kalite izleme panosu | https://thevanerr.github.io/kalitex-pano/ |

Telefona kurmak: Chrome'da adresi aç → ⋮ → **Ana ekrana ekle** (iPhone'da Safari → Paylaş → Ana Ekrana Ekle). Her biri
ayrı uygulama olarak açılır; DOCX'e geçmek gerekmez. Bilgisayarda aynı adres Chrome / Edge'de açılır (adres çubuğundaki
**Yükle** ile uygulama olarak da kurulur) ya da DOCX'te Kalite grubundan açılır.

Veri Supabase'te (adres ve herkese açık "publishable" anahtar sayfalarda; erişimi veritabanındaki güvenlik kuralları
belirler). Formlar, ayarlar ve projeler giriş yapmadan okunamaz (`kalite/supabase-okuma-kapat.sql` çalıştırıldıktan
sonra): Kalite, Pano ve yöneticiler Google hesabıyla, ekip üyeleri PIN'le girer; ekip üyesi yalnız kendi makinelerini
görür. Fotoğraflar Supabase ya da Google Drive'da; günlük arşiv ve Drive köprüsü gizli `docx-veri` deposunda (`kalitex/`).

## Değişiklik yapmak

1. Değişikliği bu klasörde yap (GitHub'da ayrı KaliteX deposu yok; eski yerel klasörler kaldırıldı).
2. Dene: uygulamanın klasöründeki **TEST MODU.cmd**'ye çift tıkla. Gerçek veri yalnız okunur, hiçbir şey yazılmaz;
   telefondan da açılır (aynı Wi-Fi; pencerede yazan adresi sonundaki `?test=…` ile birlikte aç). Formlar girişsiz
   okunamıyorsa bilgisayardaki arşiv kopyasından gelir (`docx-veri` klasörü `docx`'in yanında olmalı). Kalite 8899,
   Ekip 8898, Pano 8897, Görev 8896 numaralı kapıdan açılır.
3. Sürümü artır: `sw.js`'teki `CACHE` ile sayfadaki sürüm sabiti (`KX_SURUM`, `EKIP_SURUM`, `GOREV_SURUM`, `PANO_SURUM`)
   birlikte ve aynı değere. Telefonlardaki uygulama yeni sürümü buradan anlar.
4. Göndermeden önce: `node kalitex/kalitex-test.mjs` (sürüm uyumu, önbellekteki dosyalar, betiklerin sözdizimi,
   gizli anahtar).
5. Gönder (commit + push). **Yayın** iş akışı testleri çalıştırır, geçerse siteyi yeniler; bir iki dakikada yayında.
   Adresler ve telefonlara kurulu uygulamalar değişmez.

## Yalnız burada duran dosyalar

Yayına girmez: `_test/` ve `_test-ortak/` (test sunucusu), `TEST MODU.cmd`, Supabase'e elle uygulanan bazı SQL
betikleri (`supabase-form-tasima.sql`, `supabase-guvenlik-denetim.sql`, `supabase-okuma-kapat.sql`,
`supabase-okuma-ac.sql`, `supabase-ekip*.sql`, `supabase-gorev.sql`), `kalite-kontrol-kriterleri.json` ve nokta ya da alt
çizgiyle başlayan dosyalar. Liste: `../araclar/siteler.mjs` > `haric`.
SQL betikleri Supabase'in SQL düzenleyicisinde elle çalıştırılır; depo bunları kendiliğinden uygulamaz.

Supabase'in ücretsiz projesi boşta kalınca duraklatılır: deponun kökündeki `.github/workflows/kalitex-keepalive.yml`
6 saatte bir küçük bir istek atar.
