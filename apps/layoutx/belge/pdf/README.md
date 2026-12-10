# Uygulama içi PDF motoru (belge/pdf)

DOCX makine sayfası yerleşim planının PDF'ini istediğinde (Toplu PDF, Onayla → Drive, Toplu onay) sayfaları doğrudan
PDF'e çizer. Tarayıcının yazdırma penceresi ve masaüstü sunucusu gerekmez. Çağıran: `app/docx-pdf.js` (`window.DocxPdf`).
Dosyalar çağrılınca pafta çerçevesine yüklenir; uygulamanın açılışını yavaşlatmaz.

| Dosya | Kaynak | LayoutX farkı |
|---|---|---|
| `pdf.js` | `apps/ppx/P-IDX/P&ID/codes/engine/pdf.js` | genel ad `LayoutPdf`, üretici adı LayoutX |
| `pdf-dom.js` | `apps/ppx/P-IDX/P&ID/codes/engine/pdf-dom.js` | genel ad `LayoutPdfDom`; sayfa sınıfı `lb-print` (kapak `.pcv` ve paftalar `.lb-sheet`, `belge.js` > `printRoot`); köşesi yuvarlak, dört kenarı aynı kenarlık yuvarlak halka olarak çizilir (`roundRect`, renk örnekleri) |

Yazı tipleri `belge/fonts/` klasöründen gelir: Calibri yerine Carlito, Segoe UI yerine Selawik. Bu yüzden kapak başlığı
Windows'taki tarayıcı baskısından biraz dar dizilir (P&ID kapakları da aynı yazı tipiyle çıkar).

Motorun çizmediği özellikler, çizimden önce atılacak baskı kopyasında eşdeğerine çevrilir (`app/docx-pdf.js` > `hazirla`):

- SVG ok başları (`marker`) gerçek şekil olur: ölçü okları ve kablo okları.
- `vector-effect: non-scaling-stroke` kalınlıkları ve kesikli çizgi aralıkları çizim birimine çevrilir.
- Desenli SVG dolgusu (PE yeşil-sarı damar) ve CSS gradyanı (PE renk örneği) resme çevrilir.
- Liste işaretleri (`::marker`: numaralar, yuvarlak işaretler) gerçek yazı ya da kutu olur.

Belgeye yeni bir SVG ya da CSS özelliği eklenince PDF'te çıktığını denetle. Motor P&ID'de değişirse farkları buraya da taşı.

## Deneme

- Birim testi: `node --test test/docx-pdf.test.js` (apps/layoutx'te). Kancanın kurulmasını, belge kaydını, ret nedenlerini
  ve gradyan çevirisini dener.
- Gerçek tarayıcıda deneme: DOCX test modunda (`test-modu.cmd`) makine sayfası > belge > **Onayla → Drive**. Yerleşim
  planı sahte Drive köprüsüne yüklenir ve test sunucusunun günlüğünde görünür. Çıktıyı karşılaştırmak için aynı pafta
  HTML'i `#pdf-print=tr,en,de` ile açılıp tarayıcıda basılabilir (masaüstünün teslim PDF'i de böyle basılır); sayfa
  sayısı ve dizgi aynı olmalı.
