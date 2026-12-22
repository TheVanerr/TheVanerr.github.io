# KaliteX — Claude çalışma notları

Dört ayrı PWA (tek HTML dosyası + `sw.js` + `manifest.json`): `kalite/` (KaliteX), `ekip/`, `gorev/`, `pano/`. Kullanıcı
kitlesi ve ayrıntı: `README.md`. DOCX'le aynı siteden kendi adreslerinde açılırlar
(https://thevanerr.github.io/KaliteX/, …/kalitex-ekip/, …/kalitex-gorev/, …/kalitex-pano/); DOCX kabuğunda da çubuğun
**Kalite** grubunda, aynı adresten çerçevede açılırlar (`kabuk/kabuk.js` > `UYGULAMALAR`, `web`). Çerçevede çalışmayı
bozacak bir şey eklenmez (üst pencereye erişim, `window.top` / `parent` denetimi, çerçeveyi reddeden başlık). Google'ın
giriş sayfası çerçevede açılmaz: dördü de girişi `target="_top"` bağlantısıyla bütün pencerede açar, dönüş uygulamanın
kendi adresinedir. Kabuktaki simgeleri kabuğun simge ailesindendir (`kabuk/simgeler.js`; bütün DOCX uygulamaları aynı
çizgide): `icon.svg` değişince kabukta bir şey değişmez.

- **Yayın = push.** Bu depoya (GitHub'da `TheVanerr.github.io`) main'e push edilince `.github/workflows/yayin.yml` önce
  testleri (`node kalitex/kalitex-test.mjs` dahil) çalıştırır, sonra her klasörü sitedeki kendi adresine koyar
  (`araclar/siteler.mjs`: klasör olduğu gibi, `haric` ve nokta / alt çizgiyle başlayanlar hariç). Ayrı yayın deposu
  yoktur ve kurulmaz (08.12.2026'ya kadar `TheVanerr/KaliteX`, `kalitex-ekip`, `kalitex-gorev`, `kalitex-pano` vardı;
  adresler aynı kaldı). Adres telefonlara kurulu uygulamalarındır: `siteler.mjs`'teki `yol` değiştirilmez (büyük-küçük
  harf dahil). Eski yerel klasörler (`DolfinX/KaliteX`, `KaliteX-Ekip` …) silindi; her şey bu klasörde.
- **Sürüm:** her yayında `sw.js` > `CACHE` ve sayfadaki sabit (`kalite.html` > `KX_SURUM`, `ekip|gorev|pano/index.html` >
  `EKIP_SURUM` / `GOREV_SURUM` / `PANO_SURUM`) birlikte ve aynı değere artırılır. Commit mesajı: `kalitex: v38 — …`
  (ekip / görev / pano için `kalitex-ekip: …` vb.). `sw.js` yalnız kendi eski önbelleklerini siler (bütün uygulamalar aynı
  sitede, önbellekleri ortak yerde) ve Supabase yanıtlarını önbelleğe almaz.
- **Deneme:** her uygulamanın `TEST MODU.cmd` / `_test/sunucu.mjs`'i (gerçek veri yalnız okunur; Supabase ve Drive'a
  yazılmaz). Girişsiz okuma kapalıyken (aşağıda) dördü de formları bilgisayardaki arşiv kopyasından gösterir
  (`_test-ortak/` → `DolfinX/docx-veri/kalitex/veri/formlar`: en son alındığı günün formları; Proje Havuzu boş görünür);
  DOCX'in test modu da aynı arşivi okur.
  Formlarda kişi adı vardır: yanıt yalnız bu bilgisayara ve pencerede yazan `?test=…` adresiyle açılan telefona verilir.
  Pano ve Ekip, KaliteX'in kurallarını yayındaki gibi `/KaliteX/kalite.html`'den okur; test sunucusu bunu yan klasörden
  (`../kalite/kalite.html`) verir. `kalite.html`'de madde / kural yapısı değişirse Pano, Ekip ve Görev'i de dene.
  Göndermeden önce `node kalitex/kalitex-test.mjs` (yayın iş akışı da çalıştırır, geçmezse yayın olmaz): sürüm uyumu,
  `sw.js`'in önbelleğe aldığı dosyalar yayında, betik sözdizimi, gizli anahtar yok.
- **Yalnız depoda duran dosyalar** `araclar/siteler.mjs` > `haric`: `_test/`, `TEST MODU.cmd`, elle uygulanan bazı SQL
  betikleri, `kalite-kontrol-kriterleri.json`; nokta ya da alt çizgiyle başlayan dosya ve klasörler de yayına girmez.
  Yeni bir geliştirme dosyası ekleniyorsa ve yayına girmemeliyse oraya da yaz. `sw.js`'in önbelleğe aldığı dosya
  `haric`'e girmez (telefondaki uygulama güncellenemez; test yakalar).
- **Supabase:** adres ve `sb_publishable_…` anahtarı sayfalarda; herkese açık olması tasarım gereği (erişimi RLS kuralları
  belirler: `supabase-*.sql`). Gizli anahtar (`sb_secret_…`, service_role) hiçbir dosyaya yazılmaz. SQL betikleri
  kullanıcı tarafından Supabase SQL düzenleyicisinde elle çalıştırılır; şema değişikliği gerektiren işte betiği yaz,
  kullanıcıya hangi sırayla çalıştıracağını söyle. Proje boşta kalıp duraklatılmasın diye deponun kökündeki
  `.github/workflows/kalitex-keepalive.yml` 6 saatte bir küçük bir okuma isteği atar (`sync_lock`); adres, anahtar ya da
  o tablo değişirse onu da güncelle.
- **Kim neyi okur** (`kalite/supabase-okuma-kapat.sql`, 22.12.2026; sonunda denetim sorgusu var, geri dönüşü
  `supabase-okuma-ac.sql`): `kf_forms`, `kx_ayarlar`, `projeler`, `proje_atama`, `ekip_ayarlar` yalnız düzenleyici
  hesabıyla (`kx_is_editor()`) okunur. Bilerek girişsiz açık kalanlar: `kalite_parametreleri`, `model_atama` (kişi adı yok;
  Kalite girişsiz bunlarla açılır), `sync_lock` (keepalive). Uygulamalar (Kalite v38, Ekip v5) betik çalıştırılmadan önce
  de sonra da çalışır.
  - Kalite oturum jetonuyla okur (giriş yoksa herkese açık anahtarla: kapalı tabloda 401 alır, "Giriş yap" yazar); Pano,
    Görev ve Ekip yöneticisi jetonla; Ekip üyesi PIN oturumuyla iki işlevden (`ekip_veri`, `ekip_formlar`: yalnız kendi
    makineleri, yalnız HAYIR maddeleri; işlev yoksa eski yoldan); Görev üyesi yalnız `gorev_*` işlevlerinden; günlük arşiv
    gizli anahtarla.
  - Okuma yalnız RLS kuralıyla daraltılmaz, tablo yetkisi de geri alınır (`REVOKE … FROM anon`): kural tek başına hata
    değil BOŞ LİSTE döndürür, uygulama bunu "formlar silinmiş" sayıp cihazdaki kopyayı siler. Uygulama tarafında da okuma
    başarısızsa cihazdaki kayda dokunulmaz (`kfSunucuListesi`: boş liste ancak düzenleyici yetkisi doğrulanınca geçerli).
  - Kişisel veri tutan yeni tablo aynı biçimde kapatılır ve betiğin denetim listesine (`kapali`) yazılır.
    `supabase-guvenlik.sql`, `supabase-proje-schema.sql` ya da `supabase-ekip.sql` yeniden çalıştırılırsa bu betik de
    arkasından çalıştırılır.
  - Aynı betikteki `docx_ayarlar` DOCX'in anahtar tablosudur (her satır yazan hesabın; DOCX kabuğu kullanır): KaliteX
    okumaz, biçimi değiştirilmez.
- **Arşiv:** formların günlük arşivi ve Drive köprüsü gizli `docx-veri` deposunda (`kalitex/`; iş akışları kökte
  `kalitex-gunluk.yml`, `kalitex-baglanti-testi.yml`). `kalite.html`'deki personel listesi işaretleri arşiv işinin
  okuduğu yerdir; biçimini bozma.
- **Kişisel veri:** bu depo herkese açık. `kalite.html`'deki yönetici e-postası (`ALLOWED_EDITORS`), personel listeleri
  (`kaynakcilar`, `montajcilar`) ve SQL kurallarındaki e-posta yayındaki uygulamanın parçasıdır (zaten herkese açık);
  yenisi eklenmez. Personel listesi Kalite'de Ayarlar'dan bir kez kaydedilmeden (`kx_ayarlar` > `personel` satırı) koddan
  çıkarılmaz: satır yoksa uygulamalar koddaki listeyi kullanır. Ekip ve Görev'in PIN ekranındaki adlar `ekip_liste()`
  işlevinden girişsiz gelir (ekran bununla çalışır). Form verisi, fotoğraf, seri numaralı kayıt, müşteri adı, gerçek
  kişi adı test ve örneklere girmez (genel adlar: `Ornek Kisi`, `0000001-ORNEK-MODEL`). Eski tek seferlik betikler
  (`kalite/_test/araclar/`, yerel yollar ve gerçek veri içerir) yalnız kullanıcının bilgisayarında durur,
  `.gitignore`'dadır: depoya eklenmez, `.gitignore` satırı kaldırılmaz. Yeni tek seferlik betikler depoya değil geçici
  klasöre yazılır.
