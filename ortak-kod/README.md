# Ortak kod

Birden çok uygulamanın kullandığı kodun tek kaynağı. Uygulamalardaki karşılıkları buradan üretilir:

```
node araclar/ortak-yaz.mjs             # kaynaktan bütün uygulamalara yazar
node araclar/ortak-yaz.mjs --denetle   # yalnız denetler (yayın testinde de çalışır)
```

Üretilen dosya (ya da `▼ … ▲` işaretleri arası) elle değiştirilmez: bir sonraki yazımda kaybolur ve yayın testi durdurur.
Uygulamaya özgü fark, kaynakta ayar olarak durur (`<konu>/uretim.mjs`). Bu klasör siteye girmez.

## Konular

| Klasör | İçerik | Yazıldığı yerler |
|---|---|---|
| `pdf/` | Vektörel PDF motoru: `pdf.js` PDF'i yazar, `pdf-dom.js` ekrandaki sayfayı ölçüp çizer | P&PX (P&ID, pnömatik), BOMX, WARRANTYX (ELECTRICX'in pano listesi de onu yükler), LAYOUTX, R&AX, DocumentX |
| `depo/github.js` | GitHub deposu: okuma, tek commit'te yazma, ortak anahtar, süre sınırlı istek (`İSTEK` bloğu) | BOMX, P&PX, ELECTRICX, WARRANTYX, R&AX; yalnız istek bloğu: LAYOUTX `app/web.js`, P&PX `pwa/ppx-kabuk.js` |
| `depo/db.js` | Cihazdaki veritabanı ve eşitleme: gönderilmemiş kayıt ezilmez, iki sürüm de saklanır | BOMX, P&PX, WARRANTYX |
| `depo/sahte-github.js` | Testlerin sahte GitHub'ı | hiçbir uygulamaya yazılmaz, testler buradan okur |

## Değiştirirken

1. Kaynağı değiştir. Bir uygulamada başka olması gereken şey koda uygulama adıyla değil, ayar olarak girer: kaynağın
   başındaki `AYAR` bloğu (alanların anlamı orada), uygulamanın değeri `uretim.mjs`'te.
2. `node araclar/ortak-yaz.mjs` yazar ve değişen dosyaları sayar.
3. `node araclar/ortak-test.mjs` ve yazılan uygulamaların kendi testleri.
4. PDF motorunda: birkaç makinenin PDF'i değişiklikten önce ve sonra alınıp karşılaştırılır; istenen fark dışında çıktı aynı
   kalmalı. Eşitlemede: test modunda (`test-modu.cmd`) her uygulamadan bir belge açılır.

## Bilerek ayrı duranlar

- ELECTRICX `ortak/ex-db.js`: dosya içeriklerini ayrı saklar, büyük dosyaları ilk açılışta indirir. `db.js`'e alınırsa
  cihazlardaki kayıtlı veritabanının biçimi değişir.
- LAYOUTX `app/web.js` ve P&PX `pwa/ppx-kabuk.js`: depo okumaları kendilerine özgüdür (biri çevrilen hata metinleri ve
  masaüstü sunucusuyla aynı yanıtlar bekler, öbürü programı indirir); ortak olan yalnız istektir.
