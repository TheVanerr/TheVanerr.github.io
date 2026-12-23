# Sipariş kaydı: kurulum (bir kez)

Sayfa: https://thevanerr.github.io/siparis/ · İşlev: Supabase > `siparis-kayit`

1. **GitHub anahtarı.** GitHub > Settings > Developer settings > Fine-grained tokens > Generate new token.
   Repository access: Only select repositories > `docx-veri`. Permissions: Contents > Read and write. Başka izin verilmez.
2. **İşlev.** KaliteX'in Supabase projesi > Edge Functions > Deploy a new function > Via Editor. Ad: `siparis-kayit` (adres sonradan değişmez).
   Hazır kodu sil, `sunucu/siparis-kayit.mjs` dosyasının tamamını yapıştır, Deploy.
   İşlevin ayarlarında **Verify JWT** kapatılır: girişi işlevin kendisi denetler.
3. **Secrets.** Edge Functions > Secrets:
   - `SIPARIS_GITHUB`: 1. adımdaki anahtar
   - `SIPARIS_EPOSTALAR`: yetki verilen Google hesabı (birden çoksa virgülle)
4. **Dönüş adresi.** Authentication > URL Configuration > Redirect URLs > `https://thevanerr.github.io/siparis/` ekle.
5. Google giriş ekranı "Testing" durumundaysa (Google Cloud > OAuth consent screen) kişiyi Test users'a da ekle.

Yetkiyi kaldırmak: adresi `SIPARIS_EPOSTALAR`'dan sil. GitHub anahtarının süresi dolunca yalnız `SIPARIS_GITHUB` yenilenir.
İşlevin kodu değişirse 2. adımdaki yapıştırma yinelenir; site yayını işlevi güncellemez.
