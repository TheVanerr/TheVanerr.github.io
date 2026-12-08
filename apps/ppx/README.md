# P&PX

P&ID ve pnömatik çizim programları, tek veritabanı. Veritabanı özel bir GitHub deposudur: ücretsizdir, sunucu ve kurulum gerektirmez, her kayıt geçmişte durur. Pnömatik, P&ID verisini klasör bağlamadan okur.

## Başlatma

`index.html` dosyasını **Chrome veya Edge** ile açın (çift tık). Sunucu ya da yayın adresi yoktur.

İlk açılışta ekrandaki üç adımı izleyin (yaklaşık 3 dakika):

1. Veriler DOCX'in ortak özel deposunda durur (`docx-veri`, `ppx/` klasörü; 30.11.2026 öncesi `ppx-veri`, arşivde). DOCX ana ekranındaki ortak anahtar varsa ayrıca anahtar sorulmaz.
2. Erişim anahtarı oluşturun. "Only select repositories" altında yalnız bu depoyu seçin.
3. Anahtarı ana ekrana yapıştırıp **Bağlan** deyin. Ardından **Klasörden aktar** ile P&PX klasörünü seçin.

Başka bir bilgisayarda: program klasörünü kopyalayın ya da git ile alın, `index.html` dosyasını açın, aynı depo ve anahtarla bağlanın. Veriler kendiliğinden gelir. Veri ve program ayrı durur.

GitHub'a bağlanmadan denemek için ekrandaki **Şimdilik yalnız bu bilgisayarda kullan** seçilir; sonradan bağlanınca yapılanlar depoya gönderilir.

Kurulum yapılmamış bir tarayıcıda programlar eskisi gibi klasör izniyle çalışır. Kurulum yapıldıktan sonra `P-IDX` ve `PNOMATIKX` klasörlerindeki veri dosyaları kullanılmaz, güncel veri depodadır.

Doğrudan bağlantı: giriş ekranı `#ac=pid` ya da `#ac=pnomatik` ile o programa geçer, `&proje=<proje klasörü>` eklenirse program o projeyi açar (program sayfası `?proje=` okur). Web sürümünde de çalışır: PWA giriş ekranı yalnız `ac` ve `proje` değerlerini programın giriş ekranına taşır (sorgu okunmaz). DOCX Makine sayfası belge kartlarında kullanır.

## Web uygulaması (PWA)

Program klasörü olmadan her bilgisayardan kullanmak için `https://thevanerr.github.io/P-PX/` adresini Chrome ya da Edge ile açın, veri deposunu (`TheVanerr/docx-veri`; program `ppx/` klasörünü kullanır) ve erişim anahtarını girin. Adres çubuğundaki **Yükle** simgesiyle ya da ana ekrandaki **Uygulama olarak yükle** ile masaüstü uygulaması olur. İnternet yokken de açılır; kayıtlar cihazda bekler, bağlantı gelince gider.

Sitede program yoktur, yalnız giriş ekranı vardır:

- Siteyi açan, anahtar olmadan yalnız depo ve anahtar soran boş bir ekran görür. Program, kod listesi ve veriler sitede bulunmaz.
- Anahtar girilince önce veri deposuna erişimi denetlenir, sonra program kod deposunun (`TheVanerr/TheVanerr.github.io`) `main` dalındaki `apps/ppx` klasöründen tarayıcıya iner ve orada saklanır. Projeler, makine kayıtları, testler, araçlar ve belgeler inmez. İlk açılış birkaç saniye sürer.
- Sonraki açılışlar ağı beklemez, program ve veri cihazdan açılır. Anahtar ve yeni sürüm her açılışta ve pencereye dönünce arka planda denetlenir. Yeni sürüm ana ekranda kendiliğinden açılır. Ana ekranda çalışan sürüm yazar (`Program sürümü: …`); **Güncellemeleri denetle** beklemeden bakar, denetim başarısız olursa nedeni orada görünür.
- Anahtar geçersizleşirse (süresi doldu, silindi, veri deposu erişimi kaldırıldı) bu anlaşılınca program cihazdan silinir, giriş ekranına dönülür. Gönderilmemiş kayıtlar silinmez; yeni anahtarla girince gider.
- Ana ekrandaki **Çıkış yap** önce depoyla eşitler, sonra bu cihazdaki programı, anahtarı ve veri kopyasını siler. Ortak bilgisayarda işiniz bitince kullanın.
- Kişiye özel erişim için her kişiye ayrı anahtar verin (GitHub'da birden çok anahtar açılabilir). Bir kişinin erişimini kaldırmak için yalnız onun anahtarını silin.
- **Program verilerini güncelle** klasör sormaz, indirilen programdaki kod listesini ve güvenlik kataloğunu kullanır.
- Dosyadan açılış (`index.html`'e çift tık) eskisi gibi çalışır.

### Yayınlama

`main`'e her push yayındır: `apps/ppx` değiştiyse açık uygulamada yalnız değişen dosyalar arkada iner (deponun başka yerindeki değişiklik programı yeniden indirtmez). Sayfa açıldığından beri hiçbir şeye tıklanmadıysa ya da yazılmadıysa sayfa kendiliğinden yenilenir; yani programın içindeyken de bir kez yenilemek yeni sürümü getirir. Çizime başlanmışsa sayfa yenilenmez, çizim yarıda kalmasın diye sağ altta **Programın yeni sürümü hazır · Yenile** görünür. Push'tan önce `npm test` çalıştırın.

Giriş ekranı (`pwa/` klasörü) sitenin `P-PX/` klasöründedir: deponun yayın iş akışı (kökteki `.github/workflows/yayin.yml`, liste `araclar/siteler.mjs`) her push'ta testlerden sonra yeniden yayınlar. Sitede P&PX'ten yalnız bu klasör durur. Tam yenilemede (Ctrl+Shift+R) program sayfası sitede bulunamaz; onu sitenin kökündeki `404.html` (`araclar/site-kok/`, `pwa/404.html` ile aynı kural) yeniden açar. Programın yeri giriş ekranındaki `ppx-program` bilgisindedir (`:apps/ppx`; biçim `kullanici/depo[@dal][:klasör]`, depo yazılmazsa sitenin kendi deposu). 08.12.2026'ya kadar giriş ekranı ve program ayrı `TheVanerr/P-PX` deposundaydı; o depodan kurulmuş cihazlar bir iki açılışta yeni yere kendiliğinden geçer (yeni giriş ekranı arkada iner; aynı program dosyaları yeniden inmez).

Deponun **Settings → Pages → Build and deployment → Source** ayarı **GitHub Actions**'tır. "Deploy from a branch" seçilmez; o seçenek deponun tamamını siteye koyar.

Kod deposu herkese açık olduğu için anahtarın ayrıca izni gerekmez. Depo özel yapılırsa GitHub Pages ücretli plan ister ve erişim anahtarına bu depo da eklenmelidir.

Gerçek tarayıcıda deneme (Edge ya da Chrome görünmez açılır, internete bir şey gitmez): `npm run test:tarayici`.

## Program güncellenince

Program klasörü güncellenince (git ile ya da kopyalayarak) çizim motoru ve program içindeki metinler hemen yenilenir. Kod listesi ve güvenlik kataloğu ise depodaki kopyadan okunur ve **Klasörden aktar** var olan dosyanın üzerine yazmaz. Bunları güncellemek için ana ekranda **Program verilerini güncelle** deyip P&PX klasörünü seçin:

- Yalnız `P&ID/data` altındaki kod listesi (`kod.csv`, `kod-en.csv`, `kod-de.csv`), güvenlik kataloğu (`guvenlik.csv`, `safety.csv`, `safety-de.csv`) ve katalog sürümü (`surum.json`) değişir. Projeler, makine kayıtları, ML kod listesi (`kodlar.json`), kod eşleştirme, ayarlar ve Açıklamalar sekmesinde düzenlenen metinler (`aciklamalar.json`) değişmez.
- Önce depoyla eşitlenir, sonra her dosya için değişecek, eklenecek ve silinecek kodlar gösterilir. Onaydan sonra yazılır; eski sürüm GitHub geçmişinde kalır. Yerel modda geçmiş olmadığından gerekirse önce **Yedek indir** kullanın.
- Depodaki katalog sürümü seçilen klasördekinden yeniyse (başka bilgisayar daha yeni programla güncellemiş) hiçbir şey yazılmaz. Önce o bilgisayardaki programı güncelleyin.
- **Klasörden aktar** da sonunda katalogları karşılaştırır, farklıysa aynı soruyu sorar.

Katalogları programın klasöründe düzenleyin; depoda elle yapılan değişiklik bir sonraki güncellemede programdakiyle değiştirilir. Bir katalog değişince `npm run veri-surumu` ile sürümü artırın; `npm test` unutulursa uyarır.

## Klasörler

| Yol | İçerik |
|---|---|
| `index.html` | Ana ekran: programlar, depo bağlantısı, aktarma, program verilerini güncelleme, yedek |
| `P-IDX/`, `PNOMATIKX/` | İki program |
| `ortak/` | Veritabanı (`ppx-db.js`), GitHub bağlantısı (`ppx-github.js`), klasör görünümü (`ppx-fs.js`), açılış (`ppx-boot.js`), IEC 81346 tanıtım kuralları (`iec81346.js`; `tools/iec-tablo.mjs` üretir, bkz. `P-IDX/README.md`) |
| `pwa/` | Web uygulamasının giriş ekranı (kabuk): sitede yalnız bu durur |
| `.github/workflows/pages.yml` | `pwa/` klasörünü GitHub Pages'e yayınlar |
| `test/` | Ortak katman ve web uygulaması testleri |
| `_yedek/` | Birleştirme öncesi PNOMATIKX yedeği |
| `FARKLAR.md` | İki programın farkları ve kalan işler |

## Kayıt nasıl çalışır

- Çizim her değişiklikte önce bu cihazın tarayıcı veritabanına yazılır, internet kesilse de kaybolmaz.
- Değişenler en geç 1 dakikada bir, sayfadan çıkarken ve sayfa açılırken tek commit olarak depoya gönderilir. Ana ekrandaki **Şimdi eşitle** beklemeden gönderir.
- Sayfa kapanırken gönderim yarım kalırsa kayıt cihazda bekler, sonraki açılışta gider. Hemen başka bilgisayara geçecekseniz önce eşitleyin.
- İki cihazda aynı dosya değişirse yeni olan asıl dosya olur, eskisi yanında `.catisma-<tarih>` adıyla saklanır. Silme ile düzenleme karşılaşırsa düzenleme kalır.
- Depoda dosyalar programdaki gibi durur (`P&ID/projects/...`, `ML/kayitlar/...`). Eski bir sürüm GitHub'daki geçmişten alınabilir. Ana ekrandaki **Yedek indir** de tüm veriyi tek dosyaya alır.
- Ortak veri deposu: ayarda `klasor` varsa (`ortak/ppx-boot.js` > `TASINMA`, ör. `docx-veri` içinde `ppx/`) program yalnız o klasörü okur ve yazar. DOCX kabuğundaki ortak anahtar (`docx_github`) varsa ayrıca anahtar sorulmaz.

## Depo sınırları

Veriler küçük olduğu için bu sınırlara yaklaşılmaz: istek hızı en çok dakikada 3 yazma isteğidir (GitHub sınırı dakikada 80, saatte 500), tek dosya sınırı 100 MB. Sınıra takılan kayıt cihazda bekler, sonra kendiliğinden gönderilir.

## Sınırlar

- **Girdi dosyaları:** Elektrik, Layout, PLC ve Katalog klasörlerindeki dosyalar aktarılır, ancak veritabanı modunda yeni dosya ekleme düğmesi henüz yok. STEP dosyaları ve 5 MB üstü dosyalar aktarılmaz, bilgisayarda kalır.
- **Çıktılar:** PDF, SVG ve Excel proje klasörüne değil, İndirilenler'e ya da seçilen yere kaydedilir.
- **Erişim anahtarı:** Yalnız bu tarayıcıda saklanır, ancak bilgisayarda açtığınız başka bir yerel HTML dosyası da onu okuyabilir. Bu yüzden anahtar yalnız `docx-veri` deposuna izinli olmalıdır; bilinmeyen HTML dosyalarını bu tarayıcıda açmayın. Süresi dolunca ana ekrandan yenilenir.
- **Web uygulamasında anahtar:** Aynı GitHub hesabının bütün Pages siteleri (`kullanici.github.io/...`) tarayıcıda tek site sayılır ve saklanan anahtarı okuyabilir. Bu hesapta başkasının kodunu ya da dış betik çalıştıran başka bir Pages sitesi açmayın.
- **Özel depo zorunlu:** Herkese açık depoya bağlanılmaz, çünkü müşteri verisi içerir.

## Test

```
npm test
```

Üç paketi de çalıştırır: ortak katman, P&ID, pnömatik.
