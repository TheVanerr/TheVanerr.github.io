# DOCX

Dolfin makine dokümantasyonu uygulamaları tek depoda ve tek pencerede. Solda uygulama çubuğu, sağda uygulamalar;
açık uygulamalar yerinde kalır, aralarında geçince durum kaybolmaz.

- Web: **https://thevanerr.github.io/docx/** (uygulama olarak kurulabilir). Her şey tek pencerede çalışır.
- Bilgisayarda: `index.html`'e çift tık. Tarayıcı, dosyadan açılan pencerede çerçevedeki programların klasör seçmesine
  izin vermez; bu yüzden klasörle çalışan DocumentX ve SoftwareX dosyadan açılışta ayrı pencerede açılır.

| Klasör | Uygulama |
|---|---|
| `apps/documentx` | Kullanım kılavuzu (kılavuzları yapay zekâ yazar, uygulama gösterir ve basar) |
| `apps/softwarex` | PLC/HMI yazılım dokümanları: teknik doküman, servis, kullanım bilgileri, denetim raporu (görüntüleyici) |
| `apps/rax` | Risk analizi ve LVD test raporu |
| `apps/electricx` | Pano malzeme listesi, pano etiketi, şema çeviri |
| `apps/ppx` | P&ID ve pnömatik (web sürümü ayrı adreste: https://thevanerr.github.io/P-PX/; kabuk orayı açar) |
| `apps/layoutx` | Layout (STEP'ten pafta) |
| `apps/bomx` | Malzeme listesi (BOM) |
| `apps/warrantyx` | Garanti belgesi ve CE uygunluk beyanı |

Her uygulama kendi klasöründe de tek başına çalışır (kendi README ve CLAUDE.md dosyası yanındadır).

KaliteX kalite kontrol uygulamaları (KaliteX, Ekip, Görev, Pano) da bu depoda, `kalitex/` altında. DOCX'te çubuğun
**Kalite** grubunda açılırlar (`#kalitex`, `#kalitex-ekip`, `#kalitex-gorev`, `#kalitex-pano`); aynı siteden kendi
adreslerinde de açılırlar ve telefona ya da bilgisayara ayrı uygulama olarak da kurulabilirler:
https://thevanerr.github.io/KaliteX/, …/kalitex-ekip/, …/kalitex-gorev/, …/kalitex-pano/. Ayrıntı `kalitex/README.md`.

## Ana ekran

Açılışta gelen ekran iş masasıdır: son çalışılan makineler, belge türleri ve açık işleriyle (gönderilmedi, onaydan sonra
değişti, çelişki, onaysız) bir tabloda. Üstte arama (her yerden **Ctrl+K**): seri numarası, model, firma, belge ya da
uygulama adı yazılır, Enter açar. Hemen altında son açılan belgeler, en altta uygulamalar ve **Veri bağlantısı** (GitHub
anahtarı, Drive bağlantısı) durur. Anahtarın süresi bitiyorsa, depo okunamıyorsa ya da klasör izni gerekiyorsa üstte yazar.

**Google ile giriş** (Veri bağlantısı): yeni bilgisayarda ya da telefonda anahtar aranmaz. Bir kez Google hesabıyla girilir,
GitHub anahtarı ve Drive bağlantısı hesaptan gelir; bir cihazda yenilenen anahtar öbürlerine kendiliğinden geçer. Giriş
yapılmazsa anahtar eskisi gibi elle yazılır ve yalnız o tarayıcıda durur.

## Makine sayfası

Çubuğun en üstündeki **Makine** (`#makine`): bütün makineler tek tabloda; satırda makine, açık işleri ve belgeleri
(onaylı, onaydan sonra değişti, gönderilmedi, onaylanmadı). İşarete tıklayınca o belge, makineye tıklayınca sayfası
(`#makine/<seri>`) açılır. Üstteki süzgeçler açık işe göre ayırır; **Kartlar** resimli görünümdür. Liste
uygulamaların kendi verisinden kendiliğinden oluşur. Makine = 7 haneli seri numarası: uygulamalar proje klasörünü
`<seri>-<FİRMA>-<MODEL>` diye adlandırır (garanti, CE ve makine kodlarında seri dosya adındadır).

**Yeni makine:** seri numarası, müşteri ve model bir kez yazılır (`docx-veri/docx/makineler/<seri>.json`). Sonra hangi
uygulamada yeni belge açılırsa açılsın seri numarası yazılınca öbür kutular kendiliğinden dolar. Makinenin sayfasındaki
"Bu makinede henüz yok" satırından başlatılan belgenin penceresi dolu gelir. Kaydı olmayan makinede bilgi belgelerinden
alınır; kayıt Künye sekmesinden düzenlenir.

Makinenin sayfasında üstte kalan işler (tıklayınca yerine götürür), altında beş sekme vardır: **Belgeler**, **Denetim**,
**Künye**, **Teknik dosya**, **Kılavuz verisi**. Belgeler sekmesinde her belgenin son değişikliği, onayı
(**Onayla → Drive**) ve sağdaki saat simgesinde geçmişi durur. **Görev kopyala** makinede kalan işleri yazı olarak
kopyalar; Claude'a yapıştırılır.

| Belge | Uygulama | Nereden |
|---|---|---|
| Layout paftası | LAYOUTX | `projects/<seri>-…/*-layout-veri.json` |
| P&ID diyagramı, Pnömatik diyagram, Makine kodları | P&PX | `P&ID/projects/<seri>-…/pid/cizim.json`, `PNOMATIK/projects/<seri>-…/pnomatik/cizim.json`, `ML/kayitlar/<seri>.json` |
| Malzeme listesi (BOM) | BOMX | `BOM/projeler/<seri>-…/proje.json` |
| Pano malzeme listesi, Pano etiketi, Elektrik şeması | ELECTRICX | `KUTU/projeler/<seri>-…/`, `ETIKET/projeler/*.json`, `ES/*.pdf` (seri adın içinde) |
| Risk analizi, LVD test raporu | R&AX | `projects/<seri>-…/`, `models/…/raporlar/<seri>-…/`, `lvd/<seri>-…/lvd.md` |
| Kullanım kılavuzu | DocumentX | bilgisayardaki DocumentX klasörü: `projects/<seri>-…/`; klasör seçilmemişse depodaki liste |
| Garanti belgesi, CE uygunluk beyanı | WARRANTYX | `belgeler/<seri>.json`, `ce/<seri>.json` |

- Kaynak: uygulamanın bu tarayıcıdaki kopyası (gönderilmemiş değişiklik dahil) + bağlı olduğu GitHub deposu (uygulamanın
  kendi ayarındaki depo ve anahtarla, yalnız okuma; başka cihazda yapılan belge de görünür). R&AX ve DocumentX
  klasörle çalışıyorsa klasör okunur; tarayıcı izin isterse sayfadaki düğmeyle verilir. Uygulamaların veritabanına
  yazılmaz; belge dosyasına yalnız karşılaştırma ekranında onayla yazılır (aşağıda).
- Bir uygulama bu tarayıcıda hiç bağlanmamışsa belgeleri görünmez (listenin altındaki kaynak satırı durumu yazar).
- **Telefonda ve yeni bilgisayarda:** DocumentX klasörü seçilmemişse kılavuzlar yine listelenir ve denetlenir; PDF'leri ve
  onayları klasörün olduğu bilgisayarda alınır. Telefonda kılavuza dokununca Drive'daki onaylı PDF'i açılır. Üç sütunlu
  belge ekranları (risk analizi, BOM, layout, P&ID, pnömatik, garanti) dar ekranda tek sütun olur; yan paneller alttaki
  üç düğmeyle açılır.
- **Tutarlılık denetimi:** Denetim sekmesinde, belgeler arası çelişkiler madde madde (besleme, güç,
  akım, basınç, tank, ısıtıcı, pompa, ölçüler, parça kodları, stok adetleri, makine kodları, rapor numaraları …); elektrik şeması
  PDF'inden okunur. Açık
  çelişkisi olan belge onaylanırken çelişkiler gösterilip sorulur.
- **Karşılaştırma ve düzeltme:** bulguya tıklayınca belgeler yan yana açılır, çelişen satırlar işaretlenir. Altta doğru
  değer seçilir (ya da yazılır); öbür belgelerde değişecek satırlar önce / sonra gösterilir, istenirse düzeltilir,
  **Seçilenleri kaydet** ile yazılır ve makine yeniden denetlenir. Değişiklik belgenin yazımına uyar (birim, ondalık
  ayırıcı, TR / EN / DE satırları). Yazım yeri: depoya bağlı uygulamada GitHub (commit "Düzeltme: …"; dosya arada
  değişmişse ya da uygulamada gönderilmemiş değişiklik varsa yazılmaz), DocumentX ve klasör modundaki R&AX'te klasör.
  Ctrl+E bölmedeki belgenin kaynağını düzenler (Ctrl+S kaydeder); R&AX belgesinde **R&AX'te düzenle** raporu md
  düzenleyicisi o satırda açık olarak açar. ← / → önceki / sonraki bulgu, Esc kapatır.
- **Belge durumu ve basit tutarsızlıklar** (tutarlılık denetiminde): taslak risk analizi / LVD raporu, yayınlanmış raporda
  açık önlem / aksiyon ya da değeri girilmemiş test (ör. artık gerilim), "kapandı" aksiyonun hâlâ açık önlemi, kapaktaki
  revizyon ile revizyon tablosu, kılavuzun orijinal dili (AB'ye giden makinede bir AB dili olmalı: DocumentX
  `project.yaml` > `orijinal_dil`). Seri numarası belgenin her alanından okunur (LVD kapağında iş no ve makine seri no,
  kılavuz kapağı, DATA metninde "seri no …" geçen yerler): kopyalanmış belgeden kalan numara bulunur.
- **Makine künyesi:** Künye sekmesinde. Ana bilgiler tek yerde (kimlik, elektrik, tesisat ve
  boyut, proses, ölçüm ve belge numaraları): her biri değerin sahibi olan belgeden, kaç belgenin söylediği ve çelişki.
  Çelişkiye tıklayınca karşılaştırma ekranı açılır. Denetimin okuduğu değerlerden çıkar; kimlik satırları makine kaydı varsa ondandır
  (`kabuk/denetim-cekirdek.js` > `kunye`; komut satırında kılavuz paketinin başında).
  Altında **aynı modeldeki makineler** (bağlantılı) ve **farkı göster**: temel makinenin (kılavuzu olan) belgeleri
  okunur, künye ve BOM farkı (eklenen / çıkan / adedi değişen parça) gösterilir. Yeni makinenin kılavuzu temelinkinden
  yalnız farklar değiştirilerek yazılır; DATA farkıyla ayrıntılı paket: `node araclar/kilavuz.mjs <seri> --fark <temel>`
  (temel verilmezse aynı modelde kılavuzu olan en yeni makine).
- **Teknik dosya ve hazırlık:** Teknik dosya sekmesinde. Teknik dosyanın kalemleri (2006/42/AT Ek VII A; 20.01.2027'den sonra
  (AB) 2023/1230 Ek IV A: genel tanım, genel çizim, kumanda şemaları, parça listesi, risk değerlendirmesi, standartlar, test
  raporları, kılavuz, AB uygunluk beyanı) makinedeki belgelerle eşlenir (var / kısmen / yok); hazırlık: belgeler arası
  çelişki, kılavuz DATA'sındaki [EKSİK] işaretleri, risk analizindeki açık önlemler ve kapanmamış aksiyonlar. Kontrol
  listesidir, hukuki değerlendirme değildir (`kabuk/kilavuz-cekirdek.js` > `teknikDosya`; kılavuz paketinde de).
  Hazırlıkta ayrıca: yayınlanmamış (taslak) belge, durum çelişkisi ("kapandı" denen aksiyonun önlemi hâlâ [Ö], yayınlanmış
  raporda açık iş, kapaktaki revizyon tablonun son satırı değil), yapılmamış test (LVD'de değeri girilmemiş ölçüm, sonuçsuz
  validasyon), kılavuzun orijinal dili. **Teslim paketi:** müşteriye giden klasörde olması gerekenler ve durumları: kılavuzun
  orijinali ve çevirileri (çeviriler orijinalle birlikte), kılavuzun `[DOKUMANLAR]` bloğunda "verilir" denen ekler (sistemde
  yoksa YOK), AB uygunluk beyanı, müşteriye verilirse risk analizi ve atıf yaptığı LVD raporu (birlikte, yayınlanmış).
- **Değer sahipliği:** her bilginin doğru kabul edilen belgesi vardır: elektrik değerleri pano malzeme listesi (yoksa
  layout), ölçüler ve tesisat layout, basınçlı hava pnömatik diyagram, parçalar BOM (yoksa pano listesi), gürültü risk
  analizi / LVD ölçümü, üretim yılı CE beyanı. Karşılaştırma ekranında sahibin değeri «değerin sahibi» diye öne çıkar ve
  seçili gelir (kayıt yine onayla). Tablo: `kabuk/denetim-cekirdek.js` > `SAHIPLER`.
- **Kılavuz verisi:** aynı adlı sekmede. Kullanım kılavuzunun (DocumentX) DATA dosyasındaki tanınan
  anahtarlar değerin sahibiyle karşılaştırılır: kılavuzda boş olan sahibinden doldurulabilir (TR / EN / DE satırlarıyla),
  farklı olan gösterilir. **Seçilenleri kılavuza yaz** DATA dosyasına yazar (DocumentX klasörü). Komut satırında kılavuz
  yazımı için ayrıntılı paket (öneriler, çelişkiler, elektrik yükleri, tesisat, makine kodları ve BOM karşılıkları, bakım
  planı, yedek parça listesi, parça listesi): `node araclar/kilavuz.mjs <seri>`; `--yaz` boş değerleri yazar. Bakım planı ve
  yedek parça listesi BOM'daki parçaların BOMX kütüphane kaydından gelir (komponentin **Bakım** ve **Yedek parça sınıfı**
  alanları): bakım işleri DATA'nın "… bakım maddeleri" anahtarlarına önerilir, `[PARCA_LISTESI]` satırları pakette hazır çıkar.
  Risk analizinin **[B]** önlemleri (kullanım bilgisiyle risk azaltma: "kullanım kılavuzunda belirtilmiştir") kılavuzda
  bulunması gereken maddelerdir: pakette tehlikenin fazından önerilen kılavuz bölümüne göre (EN / DE çevirileriyle), KKD
  geçenler işaretli; açık **[Ö]** önlemleri ve risk analizindeki işaretler (standart makine sembolleriyle eşleşmesi) ayrıca
  listelenir. Makine sayfasında sayıları görünür.
- **Standart paketi tanımla:** standart makinelerin (LYM 950 / 1150 / 1350 / 1500 ve KBN 1B P OTO serisi) belgeleri hazırdır.
  Makinenin kaydı açıldıktan sonra sayfasındaki düğmeye basılır, yalnız sevk tarihi yazılır: makinede olmayan belgeler
  (layout, P&ID, pnömatik, BOM, risk analizi, LVD raporu, kılavuz) makinenin adı ve seri numarasıyla eklenir, garanti belgesi
  ve CE beyanı sevk tarihiyle oluşur. Makinede olan belge değişmez; elektrik şeması ve pano listesi pakette yoktur. LVD
  ölçümleri KaliteX kalite formundan gelir; form tamam değilse rapor ölçümsüz eklenir, ölçümler sonra aynı sayfadan alınır
  (fotoğrafları için Google ile giriş gerekir). Paketlerin kendisi makine listesinin altındaki bağlantılardan açılır ve
  düzeltilir; değişiklik yalnız bundan sonra tanımlanan makinelere girer.
- Layout klasörü yalnız modelle adlandırılmışsa (`KBN 2B 1650`) makineye dosyadaki seri numarasıyla (`makine.seri_no`) bağlanır.
- Kurallar `kabuk/makine-cekirdek.js` (test: `node araclar/makine-test.js`), sayfa `kabuk/makine.js`. Uygulamalar
  doğrudan bağlantıyı kendisi karşılar: BOMX `?proje=`, P&PX `#ac=pid|pnomatik&proje=`, R&AX `?ac=` / `?lvd=`,
  LAYOUTX `?p=`, ELECTRICX `#kutu/p/<proje>`, WARRANTYX `#/belge/<seri>` / `#/ce/<seri>`, DocumentX son açılan kılavuz.

| Kök | İçerik |
|---|---|
| `index.html`, `kabuk/` | DOCX kabuğu: uygulama çubuğu, ana ekran, makine sayfası, uygulama çerçeveleri |
| `ortak/` | Ortak tema (`tema.css`) ve Dolfin logosu |
| `manifest.webmanifest`, `sw.js` | DOCX'in uygulama olarak kurulması, çevrimdışı açılış |
| `araclar/site-hazirla.mjs` | Yayın sitesi (aşağıda): DOCX `docx/` altında, ayrı adresli uygulamalar `araclar/siteler.mjs`, kök sayfalar `araclar/site-kok/` |
| `araclar/makine-test.js`, `araclar/kayit-test.js`, `araclar/paket-test.js` | Makine sayfası kurallarının, makine kaydının ve standart paketin testleri |
| `araclar/anahtar-test.js`, `araclar/google-test.js` | Veri bağlantısı ve Google ile giriş testleri |
| `araclar/masa-test.js` | Ana ekran, makine listesinin süzgeçleri, belge geçmişi ve görev metni testi |
| `araclar/dar-ekran-test.js`, `araclar/belge-bekle-test.js` | Belge sayfalarındaki ortak betiklerin testleri (dar ekran, belge doğrudan açılır) |
| `araclar/denetim-test.js`, `araclar/duzelt-test.js` | Tutarlılık denetimi ve düzeltme testleri (örnek makine: `araclar/ornek-makine.js`) |
| `araclar/denetim.mjs` | Denetim, komut satırından (bilgisayardaki docx-veri'den okur) |
| `kabuk/kilavuz-cekirdek.js`, `araclar/kilavuz.mjs` | Kılavuz verisi: DATA önerileri, kılavuz yazım paketi (test `araclar/kilavuz-test.js`) |
| `ortak-kod/`, `araclar/ortak-yaz.mjs` | Birden çok uygulamanın kullandığı kodun tek kaynağı (PDF motoru, eşitleme, koyu tema); uygulamalardaki karşılıkları buradan üretilir, orada değiştirilmez (test `araclar/ortak-test.mjs`, ayrıntı `ortak-kod/README.md`) |
| `araclar/yerel-veri.mjs` | Komut satırı araçlarının ortak okuyucusu (bilgisayardaki docx-veri, makine sayfasının kuralları) |
| `test-modu.cmd`, `araclar/test-sunucu.mjs`, `araclar/test-koruma.js` | Test modu: kod canlı, veri yalnız okunur (aşağıda); testler `araclar/test-modu-test.mjs`, `araclar/test-modu-tarayici.mjs` |
| `guncelle.cmd` | Bilgisayardaki iki depoyu tek seferde günceller: bu depo (DOCX, KaliteX, P&PX) ve yandaki `docx-veri` (yoksa indirir); yerel değişiklikler korunur, çakışma olursa durur ve söyler |
| `DolfinX.code-workspace` | Cursor / VS Code çalışma alanı: bu depo ve yandaki `docx-veri` tek pencerede; açılınca `guncelle.cmd` ikisini GitHub'dan çeker |
| `kalitex/` | KaliteX kalite kontrol uygulamaları (`kalite/`, `ekip/`, `gorev/`, `pano/`); yayın öncesi denetim `kalitex/kalitex-test.mjs` |
| `.github/workflows/kalitex-keepalive.yml` | KaliteX'in Supabase projesini canlı tutar (6 saatte bir küçük istek) |

**İki bilgisayarda (iş / ev):** yalnız iki depo var, bu depo (kod) ve yanındaki `docx-veri` (veri). Her bilgisayarda bir kez:
bu depo `DolfinX\docx` klasörüne indirilir (`git clone https://github.com/TheVanerr/TheVanerr.github.io.git docx`),
`guncelle.cmd`'ye çift tıklanır (docx-veri'yi yanına indirir), DOCX açılıp Veri bağlantısı'nda Google ile girilir. Sonra her gün: Cursor'da `DolfinX.code-workspace` açılır
(açılınca ikisi de GitHub'dan çekilir), iş bitince iki depodaki değişiklikler gönderilir (commit + push). Öbür bilgisayarda
çalışma alanını açmak yeter.

## DocumentX ve SoftwareX: yerel klasörle çalışan uygulamalar

Bu iki uygulamada belgeleri yapay zekâ (Cursor) yazar; uygulama gösterir. Belgeler müşteri verisidir: depoya ve yayına
girmez, bilgisayardaki klasörden okunur (Chrome / Edge, File System Access API). Klasör bir kez seçilir, sonra hatırlanır.

- **DocumentX:** kılavuzlar gizli `docx-veri` deposunun yerel kopyasında, `documentx/` klasöründe (`projects/`, `templates/`,
  `assets/`). Tarayıcıda deponun kökü seçilir (ör. `Masaüstü\docx-veri`; değişiklik çubukları kökteki `.git`'i okur). PDF çıktısı her açılışta
  alınır: DOCX kabuğunda ve tarayıcıda uygulamanın PDF motoruyla, `apps/documentx/DocumentX.vbs` ile açılınca tarayıcının
  sessiz baskısıyla (ayrı tarayıcı profili). Başlatıcı veri klasörünü
  `apps/documentx/veri-klasoru.txt` dosyasından okur; yoksa bir kez sorar. Deneme: `cscript //nologo DocumentX.vbs /kuru`.
- **SoftwareX:** belgeler gizli `docx-veri` deposunun yerel kopyasında, `softwarex/` klasöründe (`Yazılım Dokümantasyonu.html`, `Servis.html`,
  `KKOut.html`, `Rapor.html`). Ayrıntı: `apps/softwarex/README.md`.

## Test modu (canlı, salt okunur)

Bir uygulamaya eklenen özelliği göndermeden, gerçek veriyle ve hiçbir yere yazmadan denemek için kökteki
`test-modu.cmd`'ye çift tıklayın (ya da `node araclar/test-sunucu.mjs`). Tarayıcıda **http://docx-test.localhost:5757/**
açılır (Chrome / Edge). Kapatmak için açılan siyah pencereyi kapatın.

- **Canlı:** program bu bilgisayardaki dosyalardan gelir. Bir dosya kaydedilince onu kullanan uygulama kendiliğinden
  yenilenir (stil dosyası sayfa yenilenmeden değişir); kabuk ve öbür uygulamalar yerinde kalır.
- **Gerçek veri:** uygulamalar `docx-veri`'yi GitHub'daki son hâliyle görür (bilgisayardaki kopya üzerinden; yeni veri
  dakikada bir denetlenir, TEST düğmesindeki **Veriyi yenile** hemen alır). Kopyada gönderilmemiş değişiklikler görünmez.
- **Salt okunur:** depoya yazma isteği gönderilmez (403), bilgisayardaki klasörlere yazılmaz (klasör yalnız okuma izniyle
  açılır; kaydetmeye kalkınca hata verir), tarayıcıda gerçek anahtar yoktur. `docx-veri` klasöründe hiçbir dosya değişmez
  (GitHub'dan gelen yeni veri geçici klasöre iner). Engellenen her yazma sol alttaki **TEST** düğmesinde sayılır.
- **Standart paket denemesi:** "Standart paketi tanımla" burada da çalışır: belgeler yalnız o oturumda görünür (açılır, PDF'i
  alınır), depoya yazılmaz; siyah pencere kapanınca silinir.
- **KaliteX:** formlar girişsiz okunamadığı için test modunda günlük arşivdeki hâlleriyle görünür (`docx-veri/kalitex/veri`).
- **Denemeler:** uygulamada yapılan değişiklikler yalnız bu test adresinde kalır; test modu her açılışta tarayıcıdaki
  test verisini siler, veri yeniden iner. DocumentX / SoftwareX klasörü ilk kullanımda bir kez seçilir.
- Pencerenin turuncu çerçevesi ve sekmedeki «TEST ·» test modunu gösterir. Yayındaki site ve bilgisayardaki kopya
  etkilenmez: test modunun tarayıcı verisi ayrıdır.

## Yayın

`main`'e her gönderimde `.github/workflows/yayin.yml` bütün testleri (KaliteX'in yayın öncesi denetimi dahil) çalıştırır;
hepsi geçerse site `araclar/site-hazirla.mjs` ile hazırlanıp GitHub Pages'e çıkar. Deponun adı `TheVanerr.github.io`
olduğu için site alan adının kökündedir (https://thevanerr.github.io/). Yerelde denemek için: `node araclar/site-hazirla.mjs _site`.

- `docx/`: DOCX. Deponun düzenindedir: kabuk `…/docx/`, uygulamalar `…/docx/apps/<uygulama>/`.
- `KaliteX/`, `kalitex-ekip/`, `kalitex-gorev/`, `kalitex-pano/`, `P-PX/`, `siparis/`: ayrı adreste açılan uygulamalar
  (`araclar/siteler.mjs`: kaynak klasör, yalnız depoda kalan geliştirme dosyaları). 08.12.2026'ya kadar her biri ayrı bir
  yayın deposuydu; adresler aynı kaldı, telefonlara / bilgisayarlara kurulu uygulamalar değişmez. Adres (büyük-küçük harf
  dahil) değiştirilmez.
- Kök: `index.html` DOCX'e yönlendirir; `404.html` bütün sitenin bulunamadı sayfası (P&PX tam yenilemede program
  sayfasını buradan yeniden açar). İkisi `araclar/site-kok/`'tan gelir.
- `apps/*/.github` klasörleri eski depolardan kaldı; GitHub yalnız kökteki iş akışlarını çalıştırır (BOMX testi kendi
  `pages.yml` dosyasını okuduğu için silinmedi).

## Depolar

Kalite ve DOCX'le ilgili her şey iki depoda:

- `TheVanerr/TheVanerr.github.io` (bu depo, herkese açık; 08.12.2026'ya kadar adı `docx`'ti, eski adres GitHub'da
  yönlendirilir): bütün program kodu (DOCX, KaliteX, P&PX) ve sitesi https://thevanerr.github.io/.
- `TheVanerr/docx-veri` (gizli): **bütün uygulamaların verisi**, her biri kendi klasöründe: `documentx/`, `softwarex/`, `rax/`,
  `bomx/`, `ppx/`, `electricx/`, `layoutx/`, `warrantyx/`. Web uygulamaları kendi klasörünü GitHub API'siyle okur / yazar
  (`ortak/*-github.js` > `klasor`; eski depo ayarı `TASINMA` ile kendiliğinden çevrilir); DocumentX ve SoftwareX bilgisayardaki
  kopyadan okur. Erişim: DOCX ana ekranındaki ortak anahtar (`docx_github`, `kabuk/anahtar.js`; Google ile giriş `kabuk/google.js`). KaliteX formlarının günlük
  arşivi ve Drive köprüsü de burada (`kalitex/`). Büyük dosyalar (STEP, kaynak paketleri) ve eski depoların tam yedekleri
  (`eski-depolar-2026-12`: git bundle) Release olarak durur.
- Eski depolar (ayrı veri depoları, `DocumentX`, `docx-arsiv`, `docx-eski-gecmis`, yayın depoları `P-PX`, `KaliteX`,
  `kalitex-ekip`, `kalitex-gorev`, `kalitex-pano`, `kalitex-arsiv`) 30.11–08.12.2026'da bu iki depoya taşındı. Bu depo
  01.12.2026'da geçmişsiz yeniden başlatıldı (eski geçmişte müşteri verisi vardı); eski geçmiş docx-veri'de
  (`eski-depolar-2026-12` > `docx-eski-gecmis.bundle`).

Müşteri verisi, erişim anahtarı ve büyük dosya bu depoya eklenmez.
