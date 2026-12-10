# LayoutX – Layout Çizim Motoru

STEP modelinden makine yerleşim planı (layout) üreten program: kapak + antetli A3 yatay sayfalar, TR / EN / DE,
PDF ya da HTML çıktı. Arayüz P&PX (P&ID / pnömatik) programlarıyla aynıdır.

## Başlatma

1. İlk kez: `Kurulum.bat` (masaüstü simgesi + `layoutx://` başlatma bağlantısı; yönetici izni gerekmez).
2. Masaüstündeki **Layout Çizim Motoru** simgesi ya da `index.html` (çift tık; dosyadan açılınca başlatma sayfasına, `app/baslat.html`, geçer).
3. Ana ekranda **Veritabanı** sekmesinden ortak özel `docx-veri` deposuna bağlanın (program `layoutx/` klasörünü kullanır); projeler oradan gelir.
   Web sürümü anahtar sormaz: yalnız DOCX ana ekranındaki **Veri bağlantısı**na girilen ortak anahtarla kendiliğinden bağlanır.

Gereksinimler: Windows, Python 3.11 ya da 3.12 (numpy, OCP / OpenCASCADE, vtk, Pillow), Edge ya da Chrome.
Kurulum: `python -m pip install "cadquery-ocp<8" vtk pillow numpy` — OCP 8'de sınıf adları değişti (`TDF_LabelSequence` yok), STEP okuyucu 7.x ister.

## Web sürümü (PWA, GitHub Pages)

Adres: https://thevanerr.github.io/docx/apps/layoutx/ (DOCX sitesi) · telefona ya da bilgisayara **Uygulamayı yükle** ile kurulur
(manifest kimliği `layoutx-cizim-motoru-30b27058`). Eski adres (`thevanerr.github.io/LAYOUTX/`) 01.12.2026'da kapandı: oradan
kurulmuş uygulama kaldırılıp bu adresten yeniden kurulur. Veriler GitHub'daki `docx-veri/layoutx/`'tedir; DOCX ana ekranına ortak anahtar girilince yeni adreste gelir (eşitlenmemiş değişiklik varsa önce eski uygulamada eşitleyin).

- Kurulum (bir kez): depo **Settings → Pages → Build and deployment → Source: GitHub Actions** (önerilen:
  her `main` gönderiminde `.github/workflows/pages.yml` denetler, `tools/build_site.py` ile yalnız gereken dosyaları
  yayınlar). **Deploy from branch** (`main`, `/ (root)`) de çalışır: depo kökü sitenin kendisidir.
- Web sürümü sunucusuzdur: veriler tarayıcıda (IndexedDB) durur ve doğrudan GitHub API ile `docx-veri/layoutx/`
  deposuna eşitlenir. Anahtar yalnız DOCX'in ortak anahtarıdır (DOCX ana ekranı → **Veri bağlantısı**, localStorage
  `docx_github`); programa ayrı anahtar ya da depo girilmez, bağlantı programdan kaldırılmaz. Ortak anahtar yoksa ana ekran
  ve Veritabanı sekmesi DOCX ana ekranına yönlendirir; projeler o arada bu tarayıcıda kalır, anahtar girilince (sayfa
  yenilenmeden) eşitlenir. Anahtar geçersiz ya da süresi dolmuşsa (GitHub 401 / 403 / 404) uyarı yine DOCX ana ekranını
  gösterir. Eski sürümün kayıtlı bağlantısı (kendi anahtarı, `layoutx-veri`, "bağlantıyı kaldır") açılışta silinir.
  Anahtar yalnız o tarayıcıda saklanır; siteye ya da bu depoya hiçbir veri girmez.
  Test: `node --test test/web-anahtar.test.js` (sahte anahtar ve sahte GitHub; anahtar seçimi ve uyarılar).
- Kapak, metinler, önizleme, HTML indirme ve PDF (tarayıcının "PDF olarak kaydet"i) çalışır.
  STEP okuma ve görünüm üretme yalnız masaüstündedir; üretilen görünümler veritabanıyla web'e gelir.
- DOCX makine sayfası (Toplu PDF, Onayla → Drive, Toplu onay) yerleşim planının PDF'ini web sürümünden kendisi üretir:
  `index.html?docx-pdf=1` gizli çerçevede açılır, `app/docx-pdf.js` (`window.DocxPdf`) paftayı TR, EN ve DE kapaklarıyla
  baskı kipinde dizer, `belge/pdf/` motoru vektör PDF'e çizer (masaüstünde PDF basmak ya da depoya PDF koymak gerekmez).
  Bu kipte arayüz açılmaz, proje değişmez. Ayrıntı ve deneme: [belge/pdf/README.md](belge/pdf/README.md);
  test: `node --test test/docx-pdf.test.js`.
- Yerelde deneme: `python tools/build_site.py _site` → `_site` klasörünü herhangi bir statik sunucuyla açın
  (`?web=1` masaüstü sunucusunda da web kipini zorlar).

## Klasörler

| Yol | İçerik |
|---|---|
| `layout_app.py` | Yerel sunucu (http://127.0.0.1:8765) |
| `layout_db.py` | Veritabanı: GitHub deposuyla eşitleme |
| `app/` | Arayüz (`web.js`: web kipi depolama + eşitleme, `docx-pdf.js`: DOCX'in PDF kancası, `baslat.html`: masaüstü başlatma sayfası, `icons/`) |
| `.github/workflows/pages.yml` | GitHub Pages yayını |
| `index.html` · `manifest.webmanifest` · `sw.js` | Uygulama sayfası (masaüstü ve web aynı) · PWA |
| `belge/` | Belge üretimi ve çalışma zamanı (`kaynak.js`, `belge.js`, `belge.css`), PDF motoru (`pdf/`), logolar, yazı tipleri |
| `tools/` | STEP okuma, görünümler, şablon, çeviri sözlüğü, site üretimi, test |
| `projects/` | Projeler (programla gelmez; veritabanı deposundan eşitlenir) |

Proje klasörü `projects/<seri no>-<FİRMA KODU>-<MODEL>/`: firma kodu müşteriden (büyük harf, Türkçe harfsiz, yalnız A-Z 0-9, en çok 6: ORNEKFIRMA → ORNEKF; masaüstü `layout_app.firma_kodu`, web `belge/kaynak.js` > `firmaKodu`); belgede müşteri yazıldığı gibi kalır, eski adlı projeler açılır.

Ayrıntılar: [tools/README.md](tools/README.md) · pafta standardı: [LAYOUT-KURALLARI.md](LAYOUT-KURALLARI.md)

Test: `python tools/test_layout_db.py`
