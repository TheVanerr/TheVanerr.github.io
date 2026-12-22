# ELECTRICX

Elektrik kutusu malzeme listesi, pano etiketi ve şema çevirisi tek uygulamada, tek veritabanında. Veritabanı özel bir GitHub deposudur: ücretsizdir, sunucu ve kurulum gerektirmez, her kayıt geçmişte durur.

## Başlatma

İki yol vardır, ikisi de aynı veritabanını kullanır:

- **Uygulama olarak (PWA):** <https://thevanerr.github.io/ELECTRICX/> adresini **Chrome veya Edge** ile açın, üstteki **Uygulamayı kur** düğmesine (ya da adres çubuğundaki kur simgesine) basın. ELECTRICX kendi penceresinde, kendi simgesiyle açılır; program dosyaları saklanır, internet yokken de açılır. Yeni sürüm internet varken kendiliğinden gelir.
- **Dosyadan:** `index.html` dosyasını Chrome veya Edge ile açın (çift tık). Sunucu, Node ya da kurulacak paket yoktur; her şey HTML dosyalarında çalışır.

Veri bağlantısı DOCX'in ortak anahtarıyla kurulur; ELECTRICX ayrıca anahtar ya da depo sormaz:

1. Veriler DOCX'in ortak özel deposu `docx-veri`'nin `electricx/` klasöründedir (30.11.2026 öncesi `electricx-veri`, arşivde).
2. GitHub anahtarı yalnız DOCX ana ekranındaki **Veri bağlantısı**na bir kez girilir (yalnız `docx-veri`'ye izinli, Contents: Read and write). Aynı sitedeki bütün uygulamalar onu kullanır; ELECTRICX açıkken girilirse sayfa kendiliğinden yeniden açılıp bağlanır. Depoda veri varsa kendiliğinden gelir.
3. Bilgisayardaki `veri/` klasöründe yeni paftalar varsa **Klasörden aktar** ile ELECTRICX klasörünü seçin; paftalar, etiket projeleri ve çeviri kütüphanesine eklenen terimler depoya gider.

Anahtar girilmemişse ELECTRICX yine açılır, ana ekranda ve durum yazısında «Veri bağlantısı yok» uyarısı (DOCX ana ekranına bağlantıyla) görünür; kayıtlar bu tarayıcının veritabanında bekler ve anahtar girilince depoya gönderilir. Anahtar geçersizse ya da süresi dolmuşsa durum yazısı DOCX ana ekranındaki Veri bağlantısını gösterir; kayıtlar yine bu cihazda bekler. Programın eski kendi ayarı (kendi anahtarı, «yalnız bu bilgisayarda» seçimi) artık okunmaz, ilk açılışta silinir.

Başka bir bilgisayarda: DOCX ana ekranındaki Veri bağlantısına anahtarı girin, ELECTRICX'i açın. Veriler kendiliğinden gelir. Veri ve program ayrı durur.

Adres: `#kutu`, `#etiket`, `#sema` programı açar; `#kutu/p/<proje klasörü>` malzeme listesinde, `#etiket/p/<proje adı>` pano etiketinde, `#sema/p/<proje klasörü>` şema çevirisinde o projeyi açar (DOCX Makine sayfası belge kartlarında kullanır).

## Önizleme (salt okunur)

Henüz gönderilmemiş program değişikliklerini gerçek veriyle denemek için: bilgisayardaki kopyada `onizleme.html` dosyasına çift tıklayın (ya da adrese `index.html?onizleme` yazın; yayındaki sitede de çalışır).

- Veriler depodan okunur, **hiçbir yere yazılmaz**: depoya yazma iki katta kapalıdır (bağlantı yalnız okuma isteği gönderir, eşitleme yalnız alır). Bilgisayardaki klasörlere yazma da kapalıdır.
- Önizlemede yapılan denemeler (pafta düzenleme, yeni proje …) ayrı bir tarayıcı veritabanında kalır; asıl veritabanına karışmaz, sonradan da gönderilmez. Önizleme sekmesi her açılışta depodan taze başlar, sayfa yenilenince denemeler durur.
- Önizleme yalnız o sekmeyi kapsar; sekme kapanınca biter. Başka sekmeler normal çalışır. Üstteki durum yazısı ve sekme başlığı «ÖNİZLEME» der.
- Anahtar: önizleme de DOCX'in ortak anahtarıyla okur, ayrı anahtar sorulmaz (yazma yine programda kapalıdır). Ortak anahtar yoksa önizleme yalnız kendi tarayıcı veritabanıyla açılır.

## Programlar

Üstteki sekmeler programlar arasında geçer. Programlar açık kalır: şemayı açıp etikete baksanız da PDF kapanmaz.

| Sekme | İş | Kayıt yeri |
|---|---|---|
| **Malzeme Listesi** | Elektrik kutusu paftaları, depo listesi, IO, pano iç dizilimi, kurallar, pano modelleri, kaynak dosyalar | `KUTU/projeler/`, `KUTU/kaynaklar/` |
| **Pano Etiketi** | Etiket tasarımı, ölçü, standart denetimi, gerçekçi görünüm, PDF ve SVG çıktısı | `ETIKET/projeler/` |
| **Şema Çeviri** | EPLAN şema PDF'ine kapak, Safety Regulations, Cable Color Coding ekler, etiketleri çevirir; terimler, toplu işlem, makine projeleri | `SEMA/` |

### Malzeme listesi hazırlama

**+ Yeni Proje** penceresi kuralların zorunlu sorularını sorar (model, pano ölçüsü, emniyet rölesi, opsiyonlar) ve projeyi açar. Pafta kurallara göre Claude ile hazırlanır: proje ekranındaki **İsteği kopyala** ile isteği Claude Code'a yapıştırın, Claude paftayı `veri/KUTU/projeler/<proje>/` altına yazar, **Pafta yükle** ile veritabanına alınır. Kurallar `KUTU/kurallar/KURALLAR.md` içindedir, Claude'un talimatı `CLAUDE.md`'dedir.

Proje ekranındaki **HTML indir** paftayı tek dosya olarak indirir (fotoğraflar gömülü). **PDF indir** paftanın yazdırma penceresini açar; hedef olarak «PDF olarak kaydet» seçilir, ekranda seçili dil (TR/EN/DE) PDF'e de geçer.

Hazır pafta program içinde düzenlenir: proje ekranındaki **Düzenle** ile yazılar (malzeme kartları, depo listesi, IO listesi, notlar, başlık) yerinde değişir. Bir satıra, IO maddesine ya da malzeme kartına tıklayınca yanında araç çubuğu çıkar:

- **Tablolar:** satır üstüne/altına eklenir ya da silinir; No sütunu kendiliğinden numaralanır. Tablonun altında **+ Satır ekle** vardır.
- **IO listesi:** giriş ve çıkış ayrı maddedir. **Araya ekle** sonraki maddeleri bir aşağı kaydırır (sondaki YEDEK düşer, YEDEK yoksa yeni adres açılır), **Maddeyi sil** sonrakileri yukarı çeker, sona YEDEK koyar. Adresler (0.0, 100.0, R1, SI0…) yerinde kalır.
- **Malzeme listesi:** yük satırına **+ Malzeme** ile stoktan kart eklenir; depo listesinde adet artar ya da sıralı yerine yeni satır açılır. Kart silinince depo adedi düşer. Depo listesine **+ Stoktan malzeme** ile de eklenir; stok kodu yazılınca ad ve fotoğraf gelir.
- **Geri al** (Ctrl+Z) son işlemleri geri alır, **Kaydet** (Ctrl+S) paftayı veritabanına yazar. İlk kayıtta önceki hâl `surumler/` altında `(duzenleme oncesi)` adıyla saklanır.

Düzenlerken paftanın dil düğmeleri ve çizimleri çalışmaz; yeni yazılan metinlerin EN/DE çevirisi yoktur. Paftaya gömülü hazır PDF varsa düzenleme ona yansımaz.

Pafta yenilenince önceki hâli proje dosyalarında `surumler/` altında kalır. Paftanın dil, PDF, depo işaretleri ve Excel'e kopyala düğmeleri paftanın içindedir.

### Pano etiketi

Program proje kartlarıyla açılır (kaydedilmemiş iş yoksa): her kartta etiketin küçük çizimi, etiket sayısı ve ölçüleri, diller, öğe sayısı ve son kayıt; açık proje işaretlidir. Karta tıklayınca proje açılır; üst çubuktaki **‹ Projeler** kartlara döner. Adres `#etiket/p/<proje adı>` projeyi doğrudan açar (DOCX Makine sayfası kullanır).

**Aç** ve **Kaydet** pencerelerinde iki yer vardır: **Veritabanı** ve **Bu bilgisayar** (seçilen klasör). İkisi kendiliğinden eşitlenmez; klasördeki projeler **Veritabanına aktar** ile kopyalanır. Üzerine yazılan her kaydın eski hâli **Yedekler**'de durur (proje başına son 20).

### Şema çeviri

Şema etiketleri programla gelen **kütüphaneden** çevrilir (geçmiş şemalardan çıkarılan TR → EN, DE karşılıklar); dış bir çeviri hizmeti ya da API anahtarı gerekmez. Kütüphanede karşılığı olmayan terimler önizlemenin sağındaki **Eksik** listesine düşer; tıklayıp karşılığını yazdığınız terim kütüphaneye (veritabanına) eklenir ve sonraki bütün şemalarda kullanılır. Her makinenin şeması KUTU'daki gibi kendi proje klasöründe (`SEMA/projeler/<seri>-<FİRMA>-<MODEL>/`) kaynağı, ayarı, çıktıları ve önceki sürümleriyle saklanır; **Projeler** sekmesinden yeniden yüklemeden açılır ya da güncel kütüphaneyle tek adımda yeniden çevrilir. Ayrıntılar: [SEMA/README.md](SEMA/README.md).

## Klasörler

| Yol | İçerik |
|---|---|
| `index.html` | Kabuk ve ana ekran: program sekmeleri, veri bağlantısı durumu, aktarma, yedek |
| `manifest.webmanifest`, `sw.js` | Uygulama olarak kurma (PWA): ad, simge, kısayollar; program dosyalarını saklayan service worker |
| `ortak/` | Veritabanı (`ex-db.js`), GitHub bağlantısı (`ex-github.js`, deponun kökündeki `ortak-kod/depo/`'dan üretilir), aktarma (`ex-aktar.js`), açılış (`ex-boot.js`), bilgisayar klasörü köprüsü (`ex-yerel.js`), tema (`tema.css`) |
| `KUTU/` | Malzeme Listesi programı, kurallar, pano modelleri, stok fotoğrafları |
| `ETIKET/` | Pano Etiketi programı |
| `SEMA/` | Şema Çeviri programı |
| `veri/` | Bilgisayardaki veri kopyası, depo düzeninde; Claude paftaları buraya yazar. Bu depoya girmez (`.gitignore`), güncel veri `docx-veri/electricx/`'tedir |
| `ES/` | Seri numarasız şablon şemalar (PDF). Bu depoya girmez; `docx-veri/electricx/ES/` altında durur, cihazlara kendiliğinden inmez. Makinelerin şemaları `SEMA/projeler/`'de |

## Kayıt nasıl çalışır

- Her kayıt önce bu cihazın tarayıcı veritabanına yazılır, internet kesilse de kaybolmaz.
- Değişenler en geç 1 dakikada bir, sayfadan çıkarken ve sayfa açılırken tek commit olarak depoya gönderilir. Ana ekrandaki **Şimdi eşitle** beklemeden gönderir. Programlar kabuğun içinde çalışır, depoyla yalnız kabuk konuşur; üstteki durum yazısı bekleyen dosyaları gösterir.
- Sayfa kapanırken gönderim yarım kalırsa kayıt cihazda bekler, sonraki açılışta gider. Hemen başka bilgisayara geçecekseniz önce eşitleyin.
- İki cihazda aynı dosya değişirse yeni olan asıl dosya olur, eskisi yanında `.catisma-<tarih>` adıyla saklanır. Silme ile düzenleme karşılaşırsa düzenleme kalır. Çeviri kütüphanesinde aynı parçaya eklenen farklı terimler birleşir.
- Başka cihazdan gelen değişiklik açık programa yansır; etikette kaydedilmemiş değişiklik varsa kaydederken sorulur.
- Şema projelerinin PDF'leri her cihaza inmez, ilk açıldıklarında iner; geri kalan her şey eşitlemede gelir.
- Depoda dosyalar programdaki gibi durur (`KUTU/projeler/...`, `ETIKET/projeler/...`, `SEMA/projeler/...`, `SEMA/hafiza/...`). Eski bir sürüm GitHub'daki geçmişten alınabilir. Ana ekrandaki **Yedek indir** de tüm veriyi tek dosyaya alır.

## Depo sınırları

İstek hızı en çok dakikada 3 yazma isteğidir (GitHub sınırı dakikada 80, saatte 500), ilk aktarmada ikili dosyalar turlara bölünür. Sınıra takılan kayıt cihazda bekler, sonra kendiliğinden gönderilir. Tek dosya sınırı 100 MB, aktarma 50 MB, şema projesinde dosya başına 20 MB. GitHub depo boyutu için 1 GB'ı önerir.

## Sınırlar

- **Şema çevirisi:** Kütüphanedeki karşılıklarla yapılır; kütüphanede olmayan terim yazılana kadar kaynak dilde (Türkçe) kalır.
- **Malzeme listesi:** Pafta program içinde hesaplanmaz, kurallara göre Claude hazırlar; program zorunlu soruları alır, isteği hazırlar, paftayı saklar ve gösterir.
- **Çıktılar:** PDF, SVG ve Excel İndirilenler'e kaydedilir.
- **Erişim anahtarı:** Tek anahtar DOCX ana ekranındaki Veri bağlantısındadır (ELECTRICX kendi anahtarını tutmaz). Bu tarayıcıda (DOCX'te Google ile giriş yapıldıysa hesapta da) saklanır, ancak bilgisayarda açtığınız başka bir yerel HTML dosyası da onları okuyabilir; kurulan uygulamada da aynı `thevanerr.github.io` adresindeki başka GitHub Pages sayfaları okuyabilir. Bu yüzden GitHub anahtarı yalnız `docx-veri` deposuna izinli olmalıdır; bilinmeyen HTML dosyalarını bu tarayıcıda açmayın. Süresi dolunca DOCX ana ekranındaki Veri bağlantısından yenilenir.
- **Özel depo zorunlu:** Veritabanı deposu (`docx-veri`) gizli olmalıdır; herkese açık depoya bağlanılmaz, çünkü müşteri verisi içerir. Program deposu (`ELECTRICX`) herkese açıktır ve müşteri verisi taşımaz.
