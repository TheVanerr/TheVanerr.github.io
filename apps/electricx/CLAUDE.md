# ELECTRICX

Elektrik kutusu malzeme listesi (`KUTU/`), pano etiketi (`ETIKET/`) ve şema çevirisi (`SEMA/`) tek uygulamada. Kabuk `index.html`, ortak katman `ortak/`. Program verisi ortak özel GitHub deposu `docx-veri`'nin `electricx/` klasöründedir (eski `electricx-veri` arşivde); tanıtım ve yapı için [README.md](README.md).

Uygulama saf HTML'dir: sunucu, derleme, Node veya paket kurulumu yoktur, sayfalar dosyadan açılır. GitHub Pages'ten PWA olarak da kurulur (`manifest.webmanifest`, `sw.js`, ikonlar `ortak/varliklar/ikon*`). Projeye modül eklenmez. Veri GitHub deposunda durur.

## Depolar ve müşteri verisi

- `ELECTRICX` herkese açık depodur, yalnız program kodu taşır. `veri/`, `ES/` ve `SEMA/ornekler/` `.gitignore`'dadır: bilgisayarda kalır, ELECTRICX'e commit edilmez, `git add -f` ile de eklenmez.
- Müşteri verisi yalnız gizli `docx-veri` deposunun `electricx/` klasöründedir: `veri/` içeriği depo düzeninde (`KUTU/projeler/...`), `ES/` aynı adla. Programlar `ES/`'i okumaz; eşitlemede hiçbir cihaza kendiliğinden inmez (`ortak/ex-boot.js` → `lazy`).
- Veri bağlantısı yalnız DOCX kabuğundaki ortak anahtarla (`docx_github`, DOCX ana ekranı → Veri bağlantısı): `ortak/ex-github.js` > `veriAyari` anahtar varsa `docx-veri` deposunun `electricx/` klasörünü verir (program yalnız o klasörü okur ve yazar), yoksa yerel modu (aynı tarayıcı veritabanı, kayıtlar bekler, anahtar gelince gider). Programda kendi anahtar/depo girişi, «yalnız bu bilgisayarda» ya da «bağlantıyı kaldır» yoktur, geri eklenmez; eski `electricx_ayarlar` okunmaz, açılışta silinir. Anahtar DOCX'te girilince/değişince sayfa yenilenir (`ortak/ex-boot.js`, `storage` olayı). Anahtar reddedilirse (401/403/404) durum `auth` taşır, yazı DOCX Veri bağlantısını gösterir. Test (yalnız geliştirme, Node): `node --test test/ex-github.test.js`.
- Önizleme (salt okunur, `?onizleme` / `onizleme.html`): `ortak/ex-boot.js` başındaki açıklamada. Depoya giden her istek `ex-github.js` > `send()` içinden geçer, önizlemede yalnız GET; `ex-db.js` önizlemede yalnız alır. Depoya ya da bilgisayardaki klasöre yazan yeni bir yol eklenirse önizlemede de kapalı olmalı; `test/ex-github.test.js` önizleme testi bunu denetler.
- `sw.js` içindeki `CEKIRDEK` listesi program dosyalarıdır; program dosyası eklenir, taşınır ya da silinirse listeyi de güncelle.

## Elektrik panosu malzeme listesi

Kullanıcı «elektrik panosu malzeme listesi hazırla», «elektrik kutusu yap», «elektrik kutusu hazırlayalım» veya benzerini dediğinde ya da uygulamanın «Yeni proje» penceresinden kopyalanan isteği yapıştırdığında, önce [KUTU/kurallar/KURALLAR.md](KUTU/kurallar/KURALLAR.md) dosyasını baştan sona oku ve kuralların tamamına uy.

- Bölüm 1'deki soruları (makine modeli ve opsiyonlar, pano ölçüsü, TMŞ/Pako, IOF) cevap gelmeden geçme. İstekte verilen cevapları yeniden sorma.
- Malzeme yalnız KURALLAR.md'deki stoktan; ad + stok kodu birlikte. Kod uydurma.
- Çıktıda hangi kurala dayandığın tartışılırsa kural numarasıyla (R5.4 gibi) belirt.
- «Açık sorular» bölümündeki sorulardan biri işe dokunuyorsa kullanıcıya sor.
- Pafta tek HTML dosyasıdır (fotoğraflar gömülü, R10.3). En yeni örnek `veri/KUTU/projeler/<seri>-<FİRMA>-<MODEL>/<seri>.html` biçimindedir. Stok fotoğrafları `KUTU/photos/temiz/` altındadır.
- Pafta programda düzenlenir (`KUTU/duzenle.js`, **Düzenle**). Düzenleyici paftayı biçiminden tanır: depo tablosu başlıkları `Stok`/`Foto`/`Malzeme`/`Adet`, IO tablosunun ilk iki başlığı `Input…`/`Giriş…`, No sütunu `No`, yük satırı `.row` > `.src` (`.v`, `.s`) + `.out`, kart `.part` > `.n`/`.c`/`.q`. Pafta biçimini değiştirirsen düzenleyiciyi de uyarla.
- Çıktı `veri/KUTU/projeler/<seri>-<firma>-<model>/<seri>.html` yoluna yazılır. Kullanıcı uygulamada projeyi açıp **Pafta yükle** ile veritabanına alır; yeni klasörler ana ekrandaki **Klasörden aktar** ile de gelir. `veri/` klasörü silinmişse aynı yolu yeniden oluştur.

## Kuralları değiştirme

- Tek kaynak `KUTU/kurallar/KURALLAR.md`. `KUTU/.cursor/rules/elektrik-malzeme.mdc` eski kaynaktır, güncellenmez.
- Kural ekleyince/değiştirince numaralandırmayı koru (yeni kural bölümün sonuna, sıradaki numara).
- Her değişiklikten sonra ikisini de çalıştır: `python KUTU/kurallar/build_html.py` (→ `kurallar.html`, tüm kurallar) ve `python KUTU/kurallar/build_panolar.py` (→ `panolar.html` model sayfaları, `modeller.js` yeni proje penceresi).
- Model yapısı (etiket yerleşimi, olmazsa olmazlar, opsiyonlar, modele ait kural listesi) `KUTU/kurallar/build_panolar.py` içindeki `MODELS`'tadır. Bir kural modele özel bir şeyi değiştiriyorsa orayı da güncelle. Malzeme adları ve kural metinleri KURALLAR.md'den okunur; kodu/kuralı bulunamazsa betik hata verir.
- Karara bağlanan açık soru (Qn) ilgili kurala işlenir ve «Açık sorular» bölümünden silinir.

## Şema çeviri kütüphanesi

- Şema çevirisi yalnız kütüphaneden yapılır: `SEMA/uygulama/sozluk.js` (`"TR": ["EN", "DE"]`, çevrilmeyenler `sabit`). Claude/API ile çeviri yoktur, geri eklenmez.
- `ES/` geçmiş elektrik şemalarıdır (müşteri PDF'leri; bilgisayarda ve gizli `docx-veri/electricx/` klasöründe durur, ELECTRICX'e girmez). Kütüphane bunlardan ve teslim edilmiş EN/DE çıktılardan çıkarıldı. Yeni terim eklerken aynı terminolojiye uy (YIKAMA = Washing / Wasch-, TERMİK = Thermal relay / Thermorelais, ACİL STOP = Emergency stop / Not-Halt, ARIZA = fault / Störung), `{0}` yer tutucularını koru.
- Kullanıcının uygulamada **Eksik** listesinden yazdığı karşılıklar veritabanındadır (`SEMA/hafiza/`) ve sözlükteki karşılığın yerine geçer.
- Arşiv (biçimi `SEMA/uygulama/arsiv-kayit.js` başında): bırakılan her PDF çeviri ayarıyla (`SEMA/kaynaklar/<sha256>.json`, aynı içerik bir kez), Kaydet ile üretilen her çıktı kaynağıyla (`SEMA/arsiv/`) saklanır; PDF'ler `SEMA/dosyalar/`'da. Arşiv sekmesindeki **Yeniden çevir** kaynağı kayıtlı ayarla güncel kütüphaneyle üretip kaydeder. Komut satırı aracı (aşağıda) uygulamanın kodunu yükler: kayıt biçimi değişince ayrıca uyarlanmaz, ama `SEMA/index.html`'e arayüz dışı yeni betik eklenirse araçtaki `BETIKLER` listesine de ekle; ikisinde de testini çalıştır.

## Şema çevir koy (komut satırı)

Kullanıcı bir şema için «çevir koy», «çevirip arşive at» ya da benzerini dediğinde şema uygulamanın kendi koduyla komut satırında çevrilir ve Şema Çeviri arşivine konur: `SEMA/araclar/cevir.mjs` (Node yalnız bu araç ve testler içindir, uygulama saf HTML kalır). Çeviri yalnız kütüphaneden (sozluk.js + docx-veri'deki `SEMA/hafiza`); çıktılar Kaydet'inkiyle aynıdır (her dilde kapak, Safety Regulations, Cable Color Coding, çevrilmiş şema); kayıt uygulamanın biçimindedir, docx-veri gönderilince Arşiv sekmesinde görünür.

```
node apps/electricx/SEMA/araclar/cevir.mjs "<pdf>" --tarih <YYYY-AA-GG> [--ad <kapak adı>] [--dil EN,DE] [--tek] [--tasarim A,A,A] [--cikis <klasör>] [--koy] [--yine-de] [--json]
```

1. docx-veri güncel olmalı: kullanıcının eklediği terimler ve tasarım seçimi oradan okunur. Araç docx-veri GitHub'dakinden gerideyse söyler (son alınan hâle göre). Veri klasörü `--veri`, `DOCX_VERI` ya da docx'in yanındaki `docx-veri`.
2. Önce `--koy` olmadan dene: hiçbir yere yazılmaz; eksik terimler (sayfa, kaç yerde), küçültülen yazılar, fontta olmayan harfler ve çıktılar listelenir. PDF'lere bakmak için `--cikis <scratchpad klasörü>`.
3. Eksik terimleri `sozluk.js`'e yukarıdaki terminolojiyle ekle (kod, marka, kişi `sabit`'e). Karşılığından emin olmadığını ekleme, kullanıcıya listele (uygulamada Eksik listesinden yazar). sozluk.js herkese açık depodadır: müşteri adı ve seri no eklenmez.
4. `--koy` ile arşive yaz. Eksik terim kaldıysa yazılmaz (çıkış kodu 2); eksiklerin Türkçe kalmasını kullanıcı kabul ederse `--yine-de`.
5. Varsayılanlar: EN ve DE, her dil ayrı PDF (`--tek`: hepsi tek PDF); kapak adı dosya adı (uygulamadaki gibi; sondaki ELECTRICAL SCHEMATIC kapakta tekrar yazılmaz); tasarım veritabanındaki seçim. Tarih verilmezse bugündür: şema antetindeki son tarihi ver.
6. Araç yalnız `docx-veri/electricx/SEMA/` altında `dosyalar/`, `kaynaklar/`, `arsiv/`'e yeni dosya yazar (kayıtta `kim: "claude"`; kaynak daha önce saklandıysa PDF'i yeniden yazılmaz, yalnız `kaynaklar/<sha256>.json`'daki ayarı güncellenir); hafızaya, ayarlara ve git'e dokunmaz.
7. docx-veri yalnız kullanıcı isteyince gönderilir. Önce deponun gizli olduğunu doğrula, oturumsuz istek **404** dönmeli (200 = herkese açık, şema gönderilmez): `curl -s -o /dev/null -w "%{http_code}" https://api.github.com/repos/TheVanerr/docx-veri`. `git add -n -- electricx/SEMA` ile listeye bak, yalnız o dosyaları ekle; commit `electricx: <model> şemasının EN ve DE çevirisi arşive eklendi`, `git pull --rebase`, gönder. sozluk.js değiştiyse docx'e ayrı commit.
8. Rapor: kapak adı, tarih, diller, eksik sayısı, eklenen terimler (TR → EN / DE), arşive yazılan dosyalar.

Test: `node --test test/sema-cevir.test.mjs` (genel örnek PDF, geçici veri klasörü).
