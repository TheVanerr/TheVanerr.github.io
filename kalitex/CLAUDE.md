# KaliteX — Claude çalışma notları

Dört ayrı PWA (tek HTML dosyası + `sw.js` + `manifest.json`): `kalite/` (KaliteX), `ekip/`, `gorev/`, `pano/`. Kullanıcı
kitlesi ve ayrıntı: `README.md`. DOCX kabuğuna ve DOCX sitesine girmezler; her biri kendi GitHub Pages adresinde yayınlanır.

- **Yayın = docx'e push.** `.github/workflows/aynalar.yml` her klasörü kendi deposuna birebir kopyalar
  (`TheVanerr/KaliteX`, `kalitex-ekip`, `kalitex-gorev`, `kalitex-pano`; ayar `araclar/aynalar.json`, araç
  `araclar/ayna.mjs`). Ayna depolarını, eski yerel klasörleri (`DolfinX/KaliteX`, `KaliteX-Ekip`, `KaliteX-Gorev`,
  `KaliteX-Pano`) ve GitHub'daki dosyaları elle değiştirme; aynanın içeriği bu klasörden gelir. Aynada docx dışından
  değişiklik görülürse iş durur (koruma): önce o değişikliği buraya taşı, kullanıcı isterse "zorla" ile ezilir.
- **Sürüm:** her yayında `sw.js` > `CACHE` ve sayfadaki sabit (`kalite.html` > `KX_SURUM`, `ekip|gorev|pano/index.html` >
  `EKIP_SURUM` / `GOREV_SURUM` / `PANO_SURUM`) birlikte ve aynı değere artırılır. Commit mesajı: `kalitex: v37 — …`
  (ekip / görev / pano için `kalitex-ekip: …` vb.); aynadaki commit `docx@<commit>: <bu mesaj>` olur.
- **Deneme:** her uygulamanın `TEST MODU.cmd` / `_test/sunucu.mjs`'i (gerçek veri yalnız okunur; Supabase ve Drive'a
  yazılmaz). Pano ve Ekip, KaliteX'in kurallarını yayındaki gibi `/KaliteX/kalite.html`'den okur; test sunucusu bunu yan
  klasörden (`../kalite/kalite.html`) verir. `kalite.html`'de madde / kural yapısı değişirse Pano, Ekip ve Görev'i de dene.
  Göndermeden önce `node kalitex/kalitex-test.mjs` (aynalar iş akışı da çalıştırır): sürüm uyumu, `sw.js`'in önbelleğe
  aldığı dosyalar yayında, betik sözdizimi, gizli anahtar yok.
- **Yalnız docx'te duran dosyalar** `aynalar.json` > `haric`: `_test/`, `TEST MODU.cmd`, elle uygulanan bazı SQL
  betikleri, `kalite-kontrol-kriterleri.json`. Yeni bir geliştirme dosyası ekleniyorsa ve yayına girmemeliyse oraya da yaz.
  `sw.js`'in önbelleğe aldığı dosya `haric`'e girmez (telefondaki uygulama güncellenemez; test yakalar).
- **Supabase:** adres ve `sb_publishable_…` anahtarı sayfalarda; herkese açık olması tasarım gereği (erişimi RLS kuralları
  belirler: `supabase-*.sql`). Gizli anahtar (`sb_secret_…`, service_role) hiçbir dosyaya yazılmaz. SQL betikleri
  kullanıcı tarafından Supabase SQL düzenleyicisinde elle çalıştırılır; şema değişikliği gerektiren işte betiği yaz,
  kullanıcıya hangi sırayla çalıştıracağını söyle.
- **Kişisel veri:** docx herkese açık. `kalite.html`'deki yönetici e-postası (`ALLOWED_EDITORS`), personel listeleri
  (`kaynakcilar`, `montajcilar`) ve SQL kurallarındaki e-posta yayındaki uygulamanın parçasıdır (zaten herkese açık);
  yenisi eklenmez. Form verisi, fotoğraf, seri numaralı kayıt, müşteri adı, gerçek kişi adı test ve örneklere girmez
  (genel adlar: `Ornek Kisi`, `0000001-ORNEK-MODEL`). Eski `_test/araclar/` betikleri (yerel yollar ve gerçek veri
  içeriyordu) bilerek taşınmadı; tek seferlik betikler depoya değil geçici klasöre yazılır.
- `kalite/.github/workflows/supabase-keepalive.yml` KaliteX deposunda çalışır (6 saatte bir Supabase'e istek; depo 55
  günden eski ise boş commit). docx'te çalışmaz; aynanın korumasını etkilemez (içerik değiştirmez).
