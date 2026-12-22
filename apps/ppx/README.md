# P&PX

P&ID ve pnömatik çizim programları, tek veritabanı. Veritabanı özel bir GitHub deposudur: ücretsizdir, sunucu ve kurulum gerektirmez, her kayıt geçmişte durur. Pnömatik, P&ID verisini klasör bağlamadan okur.

## Başlatma

DOCX'in içinden açın ya da `index.html` dosyasını **Chrome veya Edge** ile açın (çift tık). Sunucu ya da yayın adresi yoktur.

P&PX kendi anahtarını sormaz: veri bağlantısı yalnız **DOCX'in ortak anahtarıyladır**. Anahtar bir kez DOCX ana ekranındaki **Veri bağlantısı**na girilir (tarayıcıda `docx_github`), bütün uygulamalar onu kullanır. Veriler DOCX'in ortak özel deposunda durur (`docx-veri`, `ppx/` klasörü; 30.11.2026 öncesi `ppx-veri`, arşivde). Eski sürümün kaydettiği ayar (kendi anahtarı, "yalnız bu bilgisayarda" seçimi, `ppx-veri` deposu) yok sayılır ve tarayıcıdan silinir.

- Ortak anahtar varsa program doğrudan `docx-veri/ppx` deposuna bağlanır. İlk kez **Klasörden aktar** ile P&PX klasörünü seçin.
- Ortak anahtar yoksa program bu tarayıcının veritabanıyla açılır, ana ekranda "Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin; o zamana kadar kayıtlar yalnız bu tarayıcıda." yazar (DOCX ana ekranına bağlantıyla). Bu arada yapılanlar gönderilecek diye bekler; DOCX'te anahtar girilince ana ekran kendiliğinden yeniden bağlanır ve hepsi depoya gider (açık çizim sayfası **Yenile** sorar).
- Ortak anahtar geçersizse ya da süresi dolmuşsa (GitHub 401/403/404) "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı" yazar; kayıtlar cihazda bekler.

Başka bir bilgisayarda: program klasörünü kopyalayın ya da git ile alın, DOCX'te ortak anahtarı girin, P&PX'i açın. Veriler kendiliğinden gelir. Veri ve program ayrı durur.

Programlar her zaman bu veritabanıyla açılır, klasör izni istemez: `P-IDX` ve `PNOMATIKX` klasörlerindeki veri dosyaları kullanılmaz, güncel veri depodadır.

Doğrudan bağlantı: giriş ekranı `#ac=pid` ya da `#ac=pnomatik` ile o programa geçer, `&proje=<proje klasörü>` eklenirse program o projeyi açar (program sayfası `?proje=` okur); `#ac=pid&makine=<ML/kayitlar dosya adı, uzantısız>` P&ID programında o makinenin kodlarını açar. Belge bu cihazın kopyasında yoksa program depoyla eşitlenmeyi bekler (`PpxBoot.belgeBekle`). Web sürümünde de çalışır: PWA giriş ekranı yalnız `ac`, `proje` ve `makine` değerlerini programın giriş ekranına taşır (sorgu okunmaz). DOCX Makine sayfası belge kartlarında kullanır.

DOCX Toplu PDF: makine sayfası program sayfasını gizli çerçevede `P-IDX/P%26ID/codes/cizim.html?docx-pdf=1` (P&ID) ya da `PNOMATIKX/PNOMATIK/codes/cizim.html?docx-pdf=1` (pnömatik) ile açar ve `window.DocxPdf.uret(belge)` ile PDF baytını alır (`engine/app.js` sonu). PDF, PDF İndir'in varsayılan bölümleriyle, penceredeki bütün dillerle (TR, EN, DE sırasıyla, her dil kapağıyla tam belge; tek dosya) ve aynı adla üretilir; bu kipte indirme, yazdırma ve kayıt yoktur, açılış depo eşitlemesini bekler. github.io'daki program kopyası (`/docx/apps/ppx/`) yalnız bu kipte ve aynı kökenli çerçevede kilitlenmez (`ortak/ppx-boot.js`). Gerçek tarayıcıda deneme: `npm run test:docx-pdf` (genel örnek veri; `PPX_VERI=<docx-veri/ppx>` ile gerçek projeler de yalnız okunarak denenir).

## Web uygulaması (PWA)

Program klasörü olmadan her bilgisayardan kullanmak için `https://thevanerr.github.io/P-PX/` adresini Chrome ya da Edge ile açın. Anahtar sorulmaz: aynı sitedeki DOCX'in (`https://thevanerr.github.io/docx/`) ortak anahtarı kullanılır, veri `TheVanerr/docx-veri` deposunun `ppx/` klasöründedir (sahip site adresinden anlaşılır, sitede depo adı yazmaz). Adres çubuğundaki **Yükle** simgesiyle ya da ana ekrandaki **Uygulama olarak yükle** ile masaüstü uygulaması olur. İnternet yokken de açılır; kayıtlar cihazda bekler, bağlantı gelince gider.

Sitede program yoktur, yalnız giriş ekranı vardır:

- Bu cihazda DOCX'e ortak anahtar girilmemişse giriş ekranı "P&PX, DOCX'in ortak anahtarıyla açılır: bu cihazda DOCX'i açıp ana ekrandaki Veri bağlantısına anahtarı girin, sonra buraya dönün." der; **DOCX'i aç** ve **Yeniden dene** düğmeleri vardır. DOCX'te anahtar girilince açık giriş ekranı beklemeden devam eder. Program, kod listesi ve veriler sitede bulunmaz.
- Ortak anahtarla önce veri deposuna erişimi denetlenir, sonra program kod deposunun (`TheVanerr/TheVanerr.github.io`) `main` dalındaki `apps/ppx` klasöründen tarayıcıya iner ve orada saklanır. Projeler, makine kayıtları, testler, araçlar ve belgeler inmez. İlk açılış birkaç saniye sürer.
- Sonraki açılışlar ağı beklemez, program ve veri cihazdan açılır. Anahtar ve yeni sürüm her açılışta ve pencereye dönünce arka planda denetlenir. Yeni sürüm ana ekranda kendiliğinden açılır. Ana ekranda çalışan sürüm yazar (`Program sürümü: …`); **Güncellemeleri denetle** beklemeden bakar, denetim başarısız olursa nedeni orada görünür.
- Ortak anahtar geçersizleşirse (süresi doldu, silindi, veri deposu erişimi kaldırıldı) bu anlaşılınca program cihazdan silinir, giriş ekranı "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı" der. Ortak anahtar burada silinmez; DOCX'te yenilenince giriş ekranı kendiliğinden (ya da **Yeniden dene** ile) yeniden açar. Gönderilmemiş kayıtlar silinmez; anahtar yenilenince gider.
- Ana ekrandaki **Çıkış yap** önce depoyla eşitler, sonra bu cihazdaki P&PX programını ve veri kopyasını siler. DOCX'in ortak anahtarı kalır (DOCX'indir; ortak bilgisayarda işiniz bitince DOCX'in Veri bağlantısından kaldırın).
- Kişiye özel erişim DOCX'in ortak anahtarıyla yönetilir: her kişinin cihazında kendi anahtarı DOCX'e girilir; bir kişinin erişimini kaldırmak için yalnız onun anahtarını GitHub'da silin.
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
- Önce depoyla eşitlenir, sonra her dosya için değişecek, eklenecek ve silinecek kodlar gösterilir. Onaydan sonra yazılır; eski sürüm GitHub geçmişinde kalır. Ortak anahtarsız çalışırken geçmiş olmadığından gerekirse önce **Yedek indir** kullanın.
- Depodaki katalog sürümü seçilen klasördekinden yeniyse (başka bilgisayar daha yeni programla güncellemiş) hiçbir şey yazılmaz. Önce o bilgisayardaki programı güncelleyin.
- **Klasörden aktar** da sonunda katalogları karşılaştırır, farklıysa aynı soruyu sorar.

Katalogları programın klasöründe düzenleyin; depoda elle yapılan değişiklik bir sonraki güncellemede programdakiyle değiştirilir. Bir katalog değişince `npm run veri-surumu` ile sürümü artırın; `npm test` unutulursa uyarır.

## Klasörler

| Yol | İçerik |
|---|---|
| `index.html` | Ana ekran: programlar, veri bağlantısının durumu (anahtar DOCX'te), aktarma, program verilerini güncelleme, yedek |
| `P-IDX/`, `PNOMATIKX/` | İki program |
| `ortak/` | Veritabanı (`ppx-db.js`) ve GitHub bağlantısı (`ppx-github.js`), ikisi de deponun kökündeki `ortak-kod/depo/`'dan üretilir; klasör görünümü (`ppx-fs.js`), açılış (`ppx-boot.js`), IEC 81346 tanıtım kuralları (`iec81346.js`; `tools/iec-tablo.mjs` üretir, bkz. `P-IDX/README.md`) |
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
- Proje (klasör) adı `<seri>-<FİRMA KODU>-<model>`: firma kodu müşteriden çıkar (büyük harf, Türkçe harf İngilizceye, yalnız A-Z 0-9, en çok 6: ORNEKFIRMA → ORNEKF; `host.js` > `firmaKodu` / `projectIdOf`, iki programda aynı, asıl tanım DOCX `kabuk/makine-cekirdek.js` > `firmaKodu`). Antette müşteri yazıldığı gibi kalır; eski adlı projeler açılır, makine kaydı firma koduyla eşleşir.
- Depoda dosyalar programdaki gibi durur (`P&ID/projects/...`, `ML/kayitlar/...`). Eski bir sürüm GitHub'daki geçmişten alınabilir. Ana ekrandaki **Yedek indir** de tüm veriyi tek dosyaya alır.
- Ortak veri deposu: program yalnız `docx-veri` içindeki `ppx/` klasörünü okur ve yazar (`ortak/ppx-boot.js` > `VERI`; giriş ekranında `pwa/ppx-kabuk.js` > `VERI`, sahip site adresinden). Anahtar her zaman DOCX kabuğundaki ortak anahtardır (`docx_github`).

## Depo sınırları

Veriler küçük olduğu için bu sınırlara yaklaşılmaz: istek hızı en çok dakikada 3 yazma isteğidir (GitHub sınırı dakikada 80, saatte 500), tek dosya sınırı 100 MB. Sınıra takılan kayıt cihazda bekler, sonra kendiliğinden gönderilir.

## Sınırlar

- **Girdi dosyaları:** Elektrik, Layout, PLC ve Katalog klasörlerindeki dosyalar aktarılır, ancak veritabanı modunda yeni dosya ekleme düğmesi henüz yok. STEP dosyaları ve 5 MB üstü dosyalar aktarılmaz, bilgisayarda kalır.
- **Çıktılar:** PDF, SVG ve Excel proje klasörüne değil, İndirilenler'e ya da seçilen yere kaydedilir.
- **Erişim anahtarı:** DOCX'in ortak anahtarıdır, bu tarayıcıda (DOCX'te Google ile giriş yapıldıysa hesapta da) saklanır, ancak bilgisayarda açtığınız başka bir yerel HTML dosyası da onu okuyabilir. Bu yüzden anahtar yalnız `docx-veri` deposuna izinli olmalıdır; bilinmeyen HTML dosyalarını bu tarayıcıda açmayın. Süresi dolunca DOCX ana ekranındaki **Veri bağlantısı**ndan yenilenir.
- **Web uygulamasında anahtar:** Aynı GitHub hesabının bütün Pages siteleri (`kullanici.github.io/...`) tarayıcıda tek site sayılır ve saklanan ortak anahtarı okuyabilir (P&PX de onu bu yüzden DOCX'ten okur). Bu hesapta başkasının kodunu ya da dış betik çalıştıran başka bir Pages sitesi açmayın.
- **Özel depo zorunlu:** Herkese açık depoya bağlanılmaz, çünkü müşteri verisi içerir.

## Test

```
npm test
```

Üç paketi de çalıştırır: ortak katman, P&ID, pnömatik.
