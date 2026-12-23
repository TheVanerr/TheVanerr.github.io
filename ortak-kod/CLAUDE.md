# Ortak kod, tema, dar ekran

## Ortak kod

- Ortak kod: PDF motoru, eşitleme (GitHub katmanı, cihazdaki veritabanı) ve tema yalnız `ortak-kod/` içinde değiştirilir; uygulamalardaki karşılıkları üretilir. İlk satırı "ÜRETİLİR" olan dosyalar ve `▼ … ▲` blokları elle değiştirilmez (yayın testi durdurur). Uygulamaya özgü fark koda uygulama adıyla değil, `ortak-kod/<konu>/uretim.mjs`'te ayar olarak yazılır.
  Sıra: kaynağı değiştir → `node araclar/ortak-yaz.mjs` → `node araclar/ortak-test.mjs` + yazılan uygulamaların testleri. PDF motorunda birkaç makinenin çıktısı önce / sonra karşılaştırılır. Ayrıntı ve bilerek ayrı duranlar (ELECTRICX `ex-db.js`, LAYOUTX ve P&PX site kabuğunun depo okuması): `ortak-kod/README.md`.

## Tema

- Tema: koyu görünümün tek kaynağı `ortak-kod/tema/` (renkler `uretim.mjs` > `RENK`, ortak görünüm `gorunum.css`). Uygulamaların stil dosyalarındaki `ORTAK-RENK` ve `ORTAK-GORUNUM` blokları `node araclar/ortak-yaz.mjs` ile üretilir, elle değiştirilmez (`--denetle` yayın testinde çalışır). Yeni ekran sabit renk değil bu değişkenleri kullanır; kabuğun ve yeni ekranların stili `ortak/tema.css`'tir. Kırmızı dört yerde: asıl iş düğmesi (dolu), seçili olanın altındaki (listede solundaki) ince çizgi, klavye odağı, hata; seçili satır, sekme ve süzgeç nötr zeminle (`--panel-3`) öne çıkar. Belge kâğıdı ve PDF temadan etkilenmez (kendi sabit renkleri). Tek istisna `apps/electricx/KUTU/kurallar/`: iki sayfası betikle üretilir, renkleri `build_html.py` ve `build_panolar.py`'de elle yazılıdır. KaliteX'in teması ayrıdır.

## Dar ekran

- Dar ekran: üç sütunlu belge ekranı olan altı sayfanın (R&AX, BOMX, LAYOUTX, WARRANTYX, P&ID, pnömatik) `<head>`'inde, `belge-bekle`'den sonra ortak `dar-ekran` betiği vardır: 900 pikselden dar pencerede belge tek sütun, yan paneller alttaki üç düğmeyle açılır (adları betiğin `data-dar`'ı: sol|belge|sağ). Geniş ekranda ve Toplu PDF çerçevesinde hiçbir şey değiştirmez. Betik bütün sayfalarda aynıdır: birinde değiştirirsen hepsine yaz (test `node araclar/dar-ekran-test.js`). Üç sütunlu ekranı olan yeni sayfaya da eklenir; panel sınıfları (`.left-panel`, `.side-right` …) değişirse betiği güncelle. Kabuğun ekranları telefonda kendi stilleriyle (`kabuk/kabuk.css`) daralır; yeni ekranı 390 piksel genişlikte de dene. Kart ızgarasında sütun `minmax(min(100%, 340px), 1fr)` yazılır (çıplak `minmax(340px, 1fr)` telefonda taşar).
