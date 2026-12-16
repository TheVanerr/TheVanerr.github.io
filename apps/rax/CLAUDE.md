# CLAUDE.md — R&AX risk analizi deposu

Dolfin (CNK Elektronik Makine San. A.Ş.) endüstriyel parça yıkama makinelerinin risk değerlendirme raporları. Raporlar **md dosyalarında** durur; `app/` içindeki tarayıcı uygulaması onları okur, kurallarla değerlendirir, A4 rapor ve PDF üretir. Kullanıcı raporları uygulamada görür (DOCX içinde **R&AX**); md değişince açık rapor kendiliğinden yenilenir.

- md biçimi: [app/MD-SEMASI.md](app/MD-SEMASI.md) — yazmadan önce oku, birebir uy.
- Kurallar ve eşikler: [app/KURALLAR.md](app/KURALLAR.md).
- LVD test raporu (elektriksel güvenlik, EN 60204-1 Bölüm 18) biçimi: [app/LVD-SEMASI.md](app/LVD-SEMASI.md) — risk analizinden ayrı modül ve klasör (`lvd/`).
- PDF adı (DOCX ortak kuralı, `RaUtil.pdfBase` / `pdfName`): `<proje klasör adı> RISK ASSESSMENT REPORT.pdf`, `… LVD TEST REPORT.pdf` (LVD klasörünün `-01` eki atılır; makine raporu `<iş>-<FİRMA KODU>-<model klasörü>`); dil, rev, doküman no yok.
- Klasör adlarındaki firma kodu (`RaUtil.firmaKodu`, yeni klasör `RaUtil.klasorAdi`): büyük harf, Türkçe harf İngilizceye, yalnız A-Z 0-9, en çok 6 (ORNEKFIRMA → ORNEKF; asıl tanım DOCX `kabuk/makine-cekirdek.js` > `firmaKodu`). md'deki `musteri:` tam adı taşır; eski adlı klasörler olduğu gibi okunur. DOCX Toplu PDF kancası `window.DocxPdf` (`app/js/docx-pdf.js`, sayfa `app/index.html?docx-pdf=1`): düğmeyle aynı üretim (`RaApp.pdfFor`, `RaLvdApp.pdfFor`), belgenin bütün dilleri tek PDF'te, indirmez / yazmaz. PDF üretimi değişirse ikisi de denenir.
- Tam örnek proje: veri deposundaki `rax/CLAUDE.md`'de yazılı (açık depoya seri no ve müşteri adı yazılmaz) · tam örnek model şablonu: `models/KBN/KBN 1B/`.

## Depolar

| Depo | İçerik | Yerel |
|---|---|---|
| `TheVanerr/TheVanerr.github.io` (herkese açık; eski adı `docx`) | program: `apps/rax/` (uygulama `app/`, araçlar `app/araclar/`) — müşteri verisi eklenmez | DOCX deposunun kopyası |
| `TheVanerr/docx-veri` (gizli, ortak veri deposu) | **veritabanı**: `rax/projects/`, `rax/models/`, `rax/lvd/` (deponun öbür klasörleri başka uygulamaların; dokunma) | `docx`'in yanında `docx-veri` kopyası |

Eski `TheVanerr/riskanalizix-veri` (veri) 30.11.2026'da geçmişiyle `docx-veri/rax/`'a taşındı ve arşivde (salt okunur); eski `TheVanerr/R-AX` kod deposu da kullanılmıyor. **Tek anahtar:** uygulama yalnız DOCX kabuğunun ortak anahtarını (`localStorage` `docx_github`, DOCX ana ekranı → Veri bağlantısı) kullanır ve her zaman `docx-veri` + `rax/`'a bağlanır (`app/js/store.js` > `settings()`); kendi anahtar / depo girişi yoktur, eski ayardaki kendi anahtarı ve depo adı açılışta silinir. Kayıtlı ayar (`ra_ayarlar`) yalnız klasör modu seçimini tutar (`{ mode: 'klasor' }`; `api` yalnız sahte GitHub testi için). Anahtar yoksa bağlantı ekranı DOCX ana ekranına (`../../../index.html`) yönlendirir, `docx_github` gelince sayfa yeniden açılır. Test: `node --test test/github.test.js`.

**Komutların yeri:** veri yolları (`projects/…`, `models/…`, `lvd/…`) `docx-veri/rax` klasörüne göredir; komutları orada çalıştır, betikleri program klasöründen ver: `node <docx>/apps/rax/app/araclar/kontrol.mjs "projects/<klasör>"`. Araçlar veri kökünü kendisi bulur (`app/araclar/yukle.mjs` > `ROOT`: `RAX_VERI` ortam değişkeni, yoksa `docx`'in yanındaki `docx-veri/rax`). Aşağıda kısaca `node app/araclar/…` yazılanlar bu biçimde çalıştırılır.

Kullanıcı uygulamayı GitHub modunda kullanır: Ölçümler penceresi ve yeni rapor/proje doğrudan veri deposuna commit atar (aynı dala başka uygulamalar da yazar). Bu yüzden veri düzenlemeden **önce çek, bitince gönder** (komutlar `docx-veri` kökünden):

```
git pull --rebase --autostash                                  # önce: uygulamalardan gelen kayıtları al
git add -- rax ':!*Thumbs.db' ':!*desktop.ini' ':!*.tmp' ':!*~$*'
git commit -m "rax: …"                                         # sonra: değişikliği kaydet
git pull --rebase                                              # arada uygulamadan kayıt geldiyse üstüne taşı
git push origin main                                           # uygulama 15 sn içinde görür
```

Eklemeden önce `git add -n -- rax` (kuru çalıştırma) ile listeye bak; yalnız `rax/` altını ekle.

Kullanıcı uygulamadan proje / makine raporu / LVD raporu silebilir (ana ekran kartında veya üst çubukta **Sil**; onay: `<klasör adı> / Onaylıyorum` yazılır; commit "Silindi: <yol>"). Yanlışlıkla silineni geri getirmek için (`docx-veri` kökünden): `git pull --rebase`, sonra `git log --diff-filter=D --oneline -- "rax/<yol>"` ile silme commit'ini bul, `git checkout <commit>^ -- "rax/<yol>"` ile geri al, ekle / commit / gönder. Taşınmadan önceki silmeler de geçmiştedir (yollar `rax/` ile başlar).

Göndermeden önce deponun gizli olduğunu doğrula — oturumsuz istek **404** dönmeli (200 = herkese açık, müşteri verisi gönderilmez):
`curl -s -o /dev/null -w "%{http_code}" https://api.github.com/repos/TheVanerr/docx-veri`

## İş türleri

### A) Proje risk analizi yazmak (`projects/`)

Kullanıcı verir: LVD ölçümleri (R<sub>PE</sub>, yalıtım, gerilim dayanım — değer, saat, nokta), gürültü ölçümleri, termal ölçümler (testo `.bmt` veya değerler), fotoğraflar, elektrik şeması, makine bilgisi / kılavuz.

1. Klasör: `projects/<iş no>-<FİRMA KODU>-<MODEL>/` (ör. `1234567-ORNEKF-KBN 1B 1500`). Alt klasörler: `foto/` (genel, panel, detay), `kurulum/` (test kurulumu, Ek B), `olcum/` (ölçüm ekranları), `gurultu/`, `termal/` (`.bmt`), `kaynak/` (şema, kılavuz; rapora girmez), `cikti/`.
2. Ölçüm fotoğraflarını adlandırma kuralıyla koy: `PE 1.jpg` …, `L1-L2 ISO.jpg`, `L1-L2 FLASH.jpg`, `GURULTU 1.jpg`. Fotoğraflara bakarak ekrandaki değeri ve saati oku; kullanıcının verdiği değerle çelişirse sor.
   **Kalite raporundan alınanlar** (KaliteX formundaki RİSK ANALİZİ grubu; 16.12.2026'dan sonra açılan formlarda vardır). Kaynak, projenin `kaynak/` klasörüne konan kalite raporu PDF'idir (fotoğrafın üstünde madde kodu yazar):

   | Madde | Risk analizinde |
   |---|---|
   | K9019–K9022 GÜRÜLTÜ ÖLÇÜMÜ 1.–4. NOKTA (DBA) | `# Gürültü` tablosunun 1.–4. satırı, LpA = formdaki değer; fotoğrafı `gurultu/GURULTU 1.jpg` … `GURULTU 4.jpg` |
   | K9023–K9032 TERMAL KAMERA 1.–10. GÖRÜNTÜ | `termal/TERMAL 1.jpg` … (`# Fotoğraflar`'da tür `olcum`, Ek C). Kural motoru termal sonucu yalnız `.bmt`'den hesaplar: aynı görüntünün `.bmt` dosyası verilmediyse iste; JPG'den okunan sıcaklık `# Termografi`'de kaynağı belirtilerek yazılır, `## D-x` açılmaz |
   | K9033–K9042 RİSK ANALİZİ 1.–10. FOTOĞRAF | `foto/` (`genel-gorunum.jpg`, `kontrol-paneli.jpg`, `detay-NN.jpg`): fotoğrafa bakıp türünü (`kapak`, `panel`, `genel`, `detay`) ve üç dilde açıklamasını yaz; tehlike noktası fotoğrafı da bunlardan seçilir |

   KD ya da boş madde: ölçüm / fotoğraf yoktur, uydurulmaz. Formdaki nokta sırası konum bildirmez: maddenin DURUM notunda konum yoksa fotoğraftan anla, anlaşılmıyorsa sor. Bu gruptaki fotoğraflar ile LVD ölçümlerininkiler dışında kalite raporundan fotoğraf alınmaz (hata ve kontrol fotoğrafları hiçbir belgeye girmez); grup formda yoksa (eski form) fotoğraf kullanıcıdan istenir.
3. `.bmt` varsa `node app/araclar/termal-incele.mjs "<klasör>/termal" --cikti <scratchpad>` ile önizlemeleri üret, görüntülere bakıp işaretçileri (alan / nokta / çıplak sac / HS) piksel koordinatıyla yaz.
4. md dosyalarını yaz (`00-proje.md` … `07-sonuc.md`). En yakın model şablonundan veya tam örnek projeden başla; makineye göre her satırı yeniden değerlendir, kopyalayıp bırakma.
5. Kontrol et (aşağıda) ve kullanıcıya özetle: klasör, sayfa sayısı, risk dağılımı, PL sonuçları, ölçüm sonuçları, açık noktalar ve emin olmadığın veriler.

### B) Değişiklik isteği

İlgili md'yi düzenle; uygulama kendiliğinden yeniler. Taslak durumu yoktur: risk analizi ve LVD raporu her zaman yayın olarak basılır (`durum: yayın`; eski dosyalardaki "taslak" yok sayılır). Müşteriye ya da teknik dosyaya gitmiş raporda içerik değişiyorsa `rev` artır ve `# Revizyonlar` tablosuna satır ekle (gidip gitmediği belli değilse sor). Değişikliği üç dilde de yap.

Kullanıcı md'yi uygulamadaki düzenleyiciyle (Ctrl+E, `app/js/md-duzenle.js`) ve DOCX makine sayfasının karşılaştırma ekranından (tutarlılık düzeltmesi, commit "Düzeltme: …") da değiştirir; bu yüzden md düzenlemeden önce mutlaka çek.

Kullanıcı rapor no, rev, tarih, hazırlayan / kontrol eden / onaylayan (unvanlarıyla) uygulamanın üst çubuğundan değiştirir (durum seçicisi yoktur; rapor her zaman yayındır). Çubuk bunları ön bilgiye ve `# Revizyonlar` tablosuna yazar; bu yüzden düzenlemeden önce çek. Güncel revizyonun tablo satırı (tarih, hazırlayan, onaylayan) raporda ön bilgiden gelir; ikisini birlikte güncel tut. `<rol> unvan: -` unvanı gizler (MD-SEMASI).

### C) Model şablonu yazmak (`models/<AİLE>/<MODEL>/`)

Ön bilgi `tur: model` (iş no, müşteri, tarih yok). Ölçüme bağlı tehlikelerde (`ölçüm: elektrik | gürültü | termal`) **ölçülen değer yazma** ve `risk:` yazma; kurallar her makinenin ölçümünden yazar. Validasyon sonuçları boş; elektrik / gürültü tablolarında ölçüm noktası açıklamaları var, değerler boş; termografide yöntem, sınır, malzeme var, `## D-x` yok. İş numarası gereken yerde `{{no}}`. Her makinenin raporu `raporlar/<iş no>-<FİRMA KODU>/rapor.md` (uygulamanın Ölçümler penceresi yazar).

**Şablonu değiştirirken** (içerik, tehlike, SF, ölçüm noktası …) ön bilgideki `sablon rev`'i bir artır (`00` → `01`) ve değişikliği üç dilde yap. Dondurulmamış makine raporları (`sablon/` yok) değişikliği kendiliğinden alır. Dondurulmuş raporlar kendi `raporlar/<iş>/sablon/` kopyasını kullanır; bu kopyaya dokunma. Kullanıcı isterse uygulamada **Güncel şablonla yeni revizyon aç** der. Değişiklikten sonra kullanıcıya hangi dondurulmuş raporların eski şablonda kaldığını söyle (`ls -d models/<AİLE>/<MODEL>/raporlar/*/sablon`).

### D) Standart model makine raporu

Kullanıcı uygulamada yapar (**+ Yeni makine raporu** → Ölçümler → Yayınla). Değerleri Claude'a verirse `raporlar/<iş>/rapor.md` dosyasını Ölçümler penceresinin yazdığı biçimde yaz (`tur: birim`, `sablon rev: <modelin güncel değeri>`; `# Elektrik Testleri`, `# Gürültü`, `# Termografi`, `# Validasyon` yalnız değerlerle) ve fotoğrafları adlandırma kuralıyla alt klasörlere koy. Yayınlama (şablonu `sablon/` klasörüne dondurma) uygulamadan yapılır; elle `sablon/` oluşturma.

### E) LVD test raporu (`lvd/`)

Elektriksel güvenlik test raporu; EN 60204-1:2018 Bölüm 18 (§18.1 a–h: gözle kontrol, R<sub>PE</sub>, Test 2 / Z<sub>s</sub>, yalıtım direnci, gerilim testi, artık gerilim, koruma iletkeni akımı §8.2.6, fonksiyon testleri). Risk analizinden **ayrı**: `lvd/<iş no>-<FİRMA KODU>-<MODEL>/lvd.md` + `olcum/`, `foto/`, `kurulum/`, `cikti/`. LVD işinde risk analizi dosyalarına (`projects/`, `models/`) **yazılmaz**; gerekli veri `risk analizi:` bağlantısıyla okunur ve LVD klasörüne kopyalanır.

1. Kullanıcı raporu çoğunlukla uygulamada açar (ana ekran **LVD Testleri** ya da risk analizinde **LVD** düğmesi) ve fotoğrafları toplu bırakır. Claude'a değer okumayı bırakırsa: çek, `lvd.md`'yi [app/LVD-SEMASI.md](app/LVD-SEMASI.md) biçiminde düzenle.
2. Ölçüm fotoğraflarına bakarak ekrandaki değeri ve saati oku (`PE 1`, `VD 1`, `L1-PE ISO`, `L1-PE FLASH`, `KACAK 1`, `ARTIK 1`, `ZS 1`, `GUC 1`); kullanıcının verdiği değerle çelişirse sor. Test cihazının gösterdiği uygulanan test akımı / gerilimini de yaz (R<sub>PE</sub>: `I`, `U` sütunları; ISO ve HV: `U`) — tolerans dışıysa test uygun değil sayılır. Çalışma testi (aktif test) için güç analizörü değerleri: U, I, cos φ, P (kW), S (kVA), Q (kVAR) ve nominal gerilim. Etiket / pano fotoğraflarından makine ve besleme bilgilerini (gerilim, akım, kısa devre dayanımı, IP) oku.
3. Gözle kontrol (G-01 … G-25) ve fonksiyon testlerini (F-xx) **kanıtsız U yapma**: fotoğrafta görülen ya da kullanıcının söylediği kadarını işaretle, gerisini boş bırakıp sor. Yapılmayan test için `- durum:` (kurulum yerinde / uygulanamaz / yapılmadı) yaz.
4. Test cihazı seri no ve kalibrasyon geçerliliği eksikse sor (geçerlilik test tarihinden önce bitmişse hata).
5. Üç dil: `diller: tr, en, de` ise not, açıklama, nokta metinleri TR | EN | DE.
6. Rapor no `LVD-<makine seri no>-<test sırası>`: `00` fabrika testi; aynı makine yeniden test edilirse yeni LVD raporu `-01`, `-02` … (klasör adına da eklenir). Dokümandaki düzeltmede numara değişmez, `rev` artar ve `# Revizyonlar`'a "Doküman düzeltmesi — test tekrarlanmamıştır" satırı eklenir. Aynı numara iki raporda olamaz. Kullanıcı rapor no, rev, tarih, müşteri ve kişileri görüntüleyicinin üst çubuğundan değiştirir; düzenlemeden önce çek.
   Risk analiziyle bağlantı: ortak gövde iş no (= makine seri no), `RA-<no>` ↔ `LVD-<no>-00`. Risk analizi numarası `RA-<iş no>`: son ek yok, rev ayrı alan, numara revizyonla değişmez (eski `RA-<no>-01` biçimi 17.11.2026'da bırakıldı; kontrol uyarır). Bağlantıyı yalnız `lvd.md`'deki `risk analizi:` satırı kurar; risk analizi raporu bağlı LVD'yi kendisi bulur ve İlgili Dokümanlar, Bölüm 12, Bölüm 13'te numarasıyla atıf yapar. `risk analizi no:` rev'siz yazılır (ör. `RA-0399066`).
7. Kontrol: `node app/araclar/lvd-kontrol.mjs "lvd/<klasör>"` (hata 0 olmalı); özetle: genel sonuç, a–h durumları, açık noktalar.

## Kusursuz analiz için kontrol listesi

- **Tehlike tanımlama:** EN ISO 12100 Tablo B.1'in on grubunun her biri (mekanik, elektrik, termal, gürültü, titreşim, radyasyon, malzeme/madde, ergonomi, kullanım ortamı, kombinasyon) ya en az bir tehlikeyle ya da `## Uygulanamaz` altında gerekçeyle karşılanır. Yaşam döngüsü fazları: taşıma, kurulum, devreye alma, çalışma, temizlik, bakım, arıza giderme, devreden çıkarma. Öngörülebilir kötüye kullanım (koruyucuyu köprüleme, sıcak yüzeye temas, yanlış kimyasal) ayrıca değerlendirilir. Başlangıç noktası: `app/js/library.js` tehlikeleri.
- **Her tehlike:** tür, tehlikeli durum (kim, hangi parça, nasıl), faz, tehlike noktası, başlangıç ve artık O/Ş, önlemler. Önlem sırası üç adımlı yöntem: tasarım → koruyucu / güvenlik fonksiyonu → kullanım bilgisi. Artık risk hedefi R ≤ 8; 8–12 kalırsa ALARP gerekçesi yaz.
- **Kontrol sistemine dayanan her önlem bir SF'dir:** S/F/P gerekçeli; alt sistemler elektrik şemasından (cihaz tipi, klemens, röle, kontaktör, reset türü); B<sub>10D</sub> / MTTF<sub>D</sub> kaynağı (üretici verisi, EN ISO 13849-1 Ek C [K4]); DC; kategori. Şemayla çelişki varsa `## Notlar` altında `[uyarı]` ile yaz. PL < PL<sub>r</sub> ise bunu gizleme: [Ö] önlem + aksiyon + sonuç cümlesi.
- **CCF** ≥ 65 kanıtlarıyla; **validasyon** her SF için açma / arıza simülasyonu testleri.
- **LVD:** her R<sub>PE</sub> noktasının yeri (fotoğraf B-n), her iletken çiftinin ISO ve HV değeri; ölçütler `R_PE:`, `R_ISO:`, `HV:` alanlarında.
- **Gürültü:** konum, mesafe, yükseklik, çalışma durumu, cihaz, arka plan; operatör konumu satırları; > 80 dB(A) ise L<sub>WA</sub>.
- **Termal:** 304 paslanmaz sacda çıplak yüzey düşük gösterir; ölçüm naylon kaplı bölgelerde yapılır, çıplak sac işaretçisi `Çıplak: evet`. Ölçüt 65 °C (çıplak metal, 1 s).
- **Dil:** `diller: tr, en, de` ise her metin üç dilde (fotoğraf açıklamaları, tablo hücreleri dahil). Sayılar TR/DE virgül, EN nokta.
- **Anlatım (kullanıcı tercihi):** uyarı, etiket ve kılavuz maddeleri tamamlanmış ifadeyle yazılır — "uygulanmıştır", "belirtilmiştir", "beyan edilmiştir" (EN "has been applied / is stated", DE "wurde angebracht / ist angegeben"); geniş zaman ("belirtilir", "uygulanır") kullanılmaz.
- Kesin olmayan bilgiyi uydurma: `[doldurulacak]` bırak (raporda sarı görünür) ve kullanıcıya sor.

## Bittiğinde

```
node app/araclar/kontrol.mjs "projects/<klasör>"        # hata 0 olmalı; uyarıları tek tek değerlendir
node app/araclar/lvd-kontrol.mjs "lvd/<klasör>"         # LVD raporu için (hata 0 olmalı)
node app/araclar/sunucu.mjs                              # görsel kontrol için (arka planda)
node app/araclar/test-tarayici.mjs "projects/<klasör>" <scratchpad> --sayfa 1,11,25 --pdf tr
node app/araclar/sayfa-tasma.mjs ["projects/<klasör>" …] --cikti <scratchpad>   # PDF düzeninde taşan / kesilen metin (verilmezse bütün raporlar ve LVD'ler); 0 bulgu olmalı, --goruntu "<yol>@6,de:7" sayfa görüntüsü
```

Uygulama kodunu değiştirirsen: `node --test test/github.test.js` ve sayfa motoru (`app/js/layout.js`: sayfadan uzun tablo, satır, paragraf, liste sayfa sonunda bölünür, devamında başlık satırı tekrar eder) değiştiyse `node app/araclar/test-sayfalama.mjs` (program klasöründen), `node app/araclar/test-donusum.mjs "_eski/app-v1/ornek_KBN-1B-1500.riskproj.json" "projects/<tam örnek proje>"` (`_eski/` arşivdeki eski R-AX deposunda; 0 fark beklenir, örnek projenin md'si elle değiştiyse farklar normaldir) ve tarayıcı testi. `app/assets/fonts/fonts.js` ile `logos.js` elle düzenlenmez, `araclar/` betikleriyle üretilir. Commit yalnız kullanıcı isterse.
