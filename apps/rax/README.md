# R&AX — Risk Analizi

Makine risk değerlendirme raporları (EN ISO 12100, EN ISO 13849-1/-2, EN 60204-1, gürültü, termografi). Raporlar md dosyalarında durur; uygulama onları okur, kurallarla değerlendirir, A4 rapor olarak gösterir ve doğrudan PDF üretir.

## Açmak

DOCX içinde **R&AX**'i açın (<https://thevanerr.github.io/docx/#rax>). Program `TheVanerr/TheVanerr.github.io` deposunda (`apps/rax/`; DOCX'in kod deposu); bilgisayardan açmak için `app\index.html` dosyasını Chrome / Edge ile açın.

## Veritabanı: ortak veri deposu `docx-veri`, `rax/` klasörü

Projeler, modeller ve LVD raporları DOCX uygulamalarının ortak özel (Private) GitHub deposu **TheVanerr/docx-veri** içinde, `rax/` klasöründe durur (30.11.2026'ya kadar `riskanalizix-veri`; o depo geçmişiyle buraya taşındı ve arşivde). Uygulama depoya doğrudan bağlanır ve yalnız `rax/` klasörünü okur / yazar; her bilgisayardan erişilir, her kayıt bir commit olarak geçmişte kalır.

- **Bağlantı:** uygulama yalnız DOCX ana ekranındaki **Veri bağlantısı**na girilen ortak GitHub anahtarını kullanır; kendi anahtarını sormaz, depo seçtirmez (her zaman `TheVanerr/docx-veri`, `rax/` klasörü). Eski sürümün sakladığı kendi anahtarı ve depo adı açılışta tarayıcıdan silinir.
- **Anahtar yoksa** bağlantı ekranı "Veri bağlantısı yok: DOCX ana ekranındaki Veri bağlantısına GitHub anahtarını girin." der ve DOCX ana ekranına bağlantı verir; anahtar girilince sayfa kendiliğinden yeniden açılıp bağlanır. **Anahtar geçersizse / süresi dolduysa** "DOCX'teki ortak anahtar geçersiz ya da süresi dolmuş: DOCX ana ekranı → Veri bağlantısı" yazar; anahtar DOCX'te yenilenir.
- **Depo gizli olmalı.** Herkese açık depoya uygulama bağlanmaz, Claude da veri göndermez.

Ana ekrandaki bağlantı düğmesi (sağ üstte `GitHub: …`) bağlantı ekranını açar. Alternatif olarak **Bu bilgisayardaki klasörü kullan** ile `docx-veri\rax` klasörü seçilebilir (anahtarsız, çevrimdışı çalışma); bu modda yapılan değişiklikleri depoya Claude gönderir. Klasör modundan depoya dönmek için aynı ekranda **DOCX ortak anahtarıyla depoya bağlan** (giriş yok).

Uygulama depodaki değişiklikleri 15 saniyede bir denetler (yalnız `rax/` klasörü değişince yeniden okur): Claude'un gönderdiği düzeltme açık rapora kendiliğinden gelir. Ölçümler penceresinde kaydedilenler doğrudan depoya commit olarak gider.

**Bilgisayardaki araçlar** (`app/araclar/`: kontrol, LVD kontrol, yerel sunucu, termal inceleme) veri kökünü kendisi bulur: `RAX_VERI` ortam değişkeni, yoksa `docx` klasörünün yanındaki `docx-veri\rax`. Komutlar o klasörde çalıştırılır: `node <docx>\apps\rax\app\araclar\kontrol.mjs "projects/<klasör>"`.

## Kullanmak

1. **Model / proje seçin.** Üstteki kutuya yazın (`KBN`, `0399066`, `LYM` …) veya listeden seçin. Kartlara tıklayarak da açılır.
2. **Raporu inceleyin.** Solda içindekiler, ortada A4 sayfalar, sağda özet (riskler, PL, ölçümler) ve **Kontrol** listesi. TR / EN / DE düğmeleri rapor dilini değiştirir.
3. **PDF İndir.** Diller seçilir; PDF doğrudan İndirilenler'e iner ve belgenin `cikti/` klasörüne de kaydedilir. Yazdırma penceresi açılmaz, sayfalar vektördür, metin aranabilir. Dosya adı `<proje klasör adı> RISK ASSESSMENT REPORT.pdf` (LVD: `… LVD TEST REPORT.pdf`, klasörün `-01` eki atılır; makine raporunda `<iş>-<MÜŞTERİ>-<model>`); dil, rev ve doküman no adda yoktur.
4. **Kapak** düğmesiyle üç tasarımdan biri seçilir (Kırmızı Bant, Üst Bant, Köşe Blok).

md dosyaları değiştiğinde açık rapor birkaç saniye içinde kendiliğinden yenilenir.

**md'yi uygulamada düzenlemek (Ctrl+E):** rapor açıkken **Ctrl+E** (ya da üst çubukta **md**) raporun md kaynağını sağda açar; rapor solda görünür kalır. Açılan yer: raporda seçili metin varsa onun md satırı, yoksa son tıklanan yer, o da yoksa ekranın ortasındaki tablo / paragraf. Üstteki listeden raporun öbür md dosyalarına geçilir (makine raporunda model şablonunun dosyaları ayrı grupta, uyarıyla). **Ctrl+S** kaydeder (GitHub modunda commit olarak gider) ve rapor hemen yenilenir; dosya siz düzenlerken başka yerden değiştiyse kaydetmeden önce sorulur. **Esc** kapatır. LVD raporunda da aynı (lvd.md). Dosyalar sekmesindeki md satırına tıklamak da o dosyayı açar. DOCX makine sayfasının karşılaştırma ekranındaki **R&AX'te düzenle** raporu düzenleyici ilgili satırda açık olarak açar (`?ac=<rapor>&duzenle=<md yolu>&satir=<n>`).

## Projeler ve modeller

| Klasör | İçerik | Kim yazar |
|---|---|---|
| `projects/<no>-<MÜŞTERİ>-<MODEL>/` | Projeye özel makinenin tam risk analizi (ör. 0399066) | Claude, verdiğiniz verilerle |
| `models/<AİLE>/<MODEL>/` | Standart modelin şablonu (ör. KBN 1B, LYM 1) | Claude, bir kez |
| `models/<AİLE>/<MODEL>/raporlar/<no>-<MÜŞTERİ>/` | Standart modelden üretilen her makinenin raporu | Uygulama (Ölçümler penceresi) |

**Projede:** Claude'a LVD ölçümlerini (R<sub>PE</sub>, yalıtım, gerilim dayanım), gürültü ve termal ölçümleri, fotoğrafları, elektrik şemasını ve makine bilgisini verin; md dosyalarını Claude yazar, rapor uygulamada hazır olur. Değişiklik için Claude'a söylemeniz yeterli.

**Standart modelde:** model şablonunu bir kez Claude yazar; her makine için ayrı bir makine raporu açılır.

1. Modeli açın → **+ Yeni makine raporu** (iş no, müşteri).
2. **Ölçümler** penceresinde LVD, gürültü ve termal değerlerini girin. Her satırın **Foto** kutusuna tıklayıp o ölçümün fotoğrafını seçin; dosya doğru adla kaydedilir (`PE 1.jpg`, `L1-L2 ISO.jpg` …) ve büyük fotoğraflar 1600 piksele küçültülür. Termografide **+ testo .bmt dosyası ekle**.
3. **Kaydet**. Rapor kurallarla kendiliğinden oluşur: ölçüm sonuçları ilgili tehlikelere yazılır, uygunsuzluklara aksiyon ve işaret eklenir.
4. Rapor bitince üst şeritteki **Yayınla**. Rapor o günkü şablonla dondurulur.

Şablon sonradan değişirse (Claude'a söyleyip güncelletirsiniz, şablon revizyonu artar) taslak makine raporları kendiliğinden güncellenir; yayınlanmış raporlar değişmez. Yayınlanmış bir raporu güncel şablona taşımak için **Güncel şablonla yeni revizyon aç**.

LVD (EN 60204-1 §18) ve termal ölçümler her makinede yapılır. Gürültü beyanı aynı tipteki temsilî makinenin ölçümüne dayanabilir (2006/42/AT Ek I 1.7.4.2 u); yine de her raporda değer girilir. Şablonu henüz yazılmamış modeller (LYM, VDL, ULT …) için model bilgilerini Claude'a verin.

Ölçüm fotoğrafı adları: `PE 1.jpg` … (R<sub>PE</sub>), `L1-L2 ISO.jpg` (yalıtım), `L1-L2 FLASH.jpg` (gerilim dayanım), `GURULTU 1.jpg` (gürültü), testo `*.bmt` (termal). Diğer fotoğraflar test kurulumu (Ek B) sayılır.

**Yakınlaştırma:** rapor alanının sağ alt köşesindeki çubuk: − / oran / + (oran düğmesinde %50–400 hazır oranlar), genişliğe sığdır, sayfaya sığdır. **Ctrl + fare tekerleği** (dokunmatik yüzeyde iki parmak) imlecin altındaki yere doğru yaklaştırır; **Ctrl +**, **Ctrl −**, **Ctrl 0** (genişliğe sığdır) da çalışır. Aralık %25–400; büyütülen sayfa yatay kaydırılır.

**Rapor silme (risk analizi ve LVD):** ana ekrandaki kartın sağ üstündeki **Sil** ya da rapor açıkken üst çubuktaki **Sil** düğmesi (ayrıca **Dosyalar** sekmesindeki **Tehlikeli bölge** ve model sayfasındaki makine raporu listesi). Açılan pencerede silinecek dosyalar listelenir; **Bu raporu sil** düğmesi ancak `<raporun tam adı> / Onaylıyorum` yazılınca açılır (ör. `0399069-FIRMA-KBN 1B 1850 / Onaylıyorum`; boşluk ve büyük / küçük harf farkı önemsenmez). Proje, makine raporu ve LVD raporu silinebilir; model şablonu uygulamadan silinmez, LVD silinince bağlı risk analizi etkilenmez. GitHub modunda silme bir commit olarak gider ("Silindi: <yol>"), dosyalar depo geçmişinde kalır (gerekirse Claude geri getirir).

**Kapak bilgileri:** raporun üstündeki çubukta rapor no, rev, tarih, hazırlayan, kontrol eden, onaylayan ve (projede) durum değiştirilir. Yazarken kapak ve her sayfanın anteti hemen değişir. Alandan çıkınca (Enter / Tab) kayıt yapılır, Esc yazılanı geri alır.

- **Yeni rev:** değişiklik açıklaması sorulur, Doküman kontrol sayfasındaki revizyon tablosuna satır eklenir.
- **Yeni kişi:** daha önce hiçbir raporda geçmeyen bir kişi için kapakta adın altına yazılacak unvan sorulur.
- **Yayınlanmış rapor:** rev artırmadan yapılan değişiklik önce onay ister. Yayınlanmış makine raporunda yeni rev, "güncel şablonla yeni revizyon" olarak açılır.

## Belgeler

- [app/MD-SEMASI.md](app/MD-SEMASI.md) — md dosya yapısı
- [app/KURALLAR.md](app/KURALLAR.md) — ölçüm kuralları ve sınır değerler
- [app/README.md](app/README.md) — uygulamanın yapısı ve araçlar
- `_eski/` — önceki uygulama (`Risk_Analizi_Uygulamasi.html`) ve eski model şablonları
