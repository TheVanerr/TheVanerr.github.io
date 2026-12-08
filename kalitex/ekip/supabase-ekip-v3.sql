-- ═══════════════════════════════════════════════════════════════════════════
-- KaliteX Ekip v3 — "Düzelttim" işlevlerini kaldırma (İSTEĞE BAĞLI, TEK SEFERLİK)
--
-- v3'te ekip maddeleri yalnızca GÖRÜR: "Düzelttim", "Geri al" ve "Kabul etmedim" kalktı. Madde, kalite
-- makineyi kontrol edip KaliteX'te HAYIR'ı EVET'e çevirince "Giderildi" olur. KaliteX Ekip v3 ve KaliteX
-- Pano v2 aşağıdaki işlevleri ve ekip_duzeltmeler tablosunu hiç kullanmaz: bu dosya çalıştırılmasa da
-- uygulamalar sorunsuz çalışır. Çalıştırılırsa eski düzeltme işlevleri kapanmış olur.
--
-- Ne yapar:
--   • ekip_duzelttim, ekip_geri_al, ekip_reddet ve ekip_foto işlevlerini siler (artık kimse çağıramaz)
--   • ekip_duzeltmeler tablosunun dışarıdan (anon, authenticated) okunma iznini kaldırır
--   • Tablo ve içindeki eski kayıtlar SİLİNMEZ; yalnızca dışarıdan okunamaz olur
-- KaliteX'in tablolarına ve diğer ekip_ tablo / işlevlerine (PIN, giriş, kişiler, ayarlar) DOKUNMAZ.
--
-- Ne zaman: KaliteX Ekip v3 ve KaliteX Pano v2 yayınlandıktan sonra (önce çalıştırılırsa eski sürümü açık
-- kalmış bir telefonda yalnızca "Düzelttim" kaydedilemez ve düzeltme bilgisi tazelenmez; veri bozulmaz).
-- Nasıl çalıştırılır: Supabase → SQL Editor → New query → bu dosyanın TAMAMINI yapıştırın → Run.
-- Tekrar çalıştırmak zararsızdır.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

DROP FUNCTION IF EXISTS public.ekip_duzelttim(text, text, text, text, text);
DROP FUNCTION IF EXISTS public.ekip_geri_al(text, text, text);
DROP FUNCTION IF EXISTS public.ekip_reddet(text, text, text);
DROP FUNCTION IF EXISTS public.ekip_foto(text, text, text);

-- Tablo eski kayıtlarıyla kalır; yalnızca dışarıdan okuma izni kalkar (kurulum hiç yapılmadıysa atlanır)
DO $$
BEGIN
  IF to_regclass('public.ekip_duzeltmeler') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.ekip_duzeltmeler FROM anon, authenticated;
  END IF;
END $$;

COMMIT;

-- Uygulamanın değişikliği hemen görmesi için
NOTIFY pgrst, 'reload schema';

SELECT 'KaliteX Ekip v3 temizliği tamam' AS sonuc,
       (to_regprocedure('public.ekip_duzelttim(text, text, text, text, text)') IS NULL
        AND to_regprocedure('public.ekip_geri_al(text, text, text)') IS NULL
        AND to_regprocedure('public.ekip_reddet(text, text, text)') IS NULL
        AND to_regprocedure('public.ekip_foto(text, text, text)') IS NULL) AS islevler_silindi,
       NOT coalesce(has_any_column_privilege('anon', to_regclass('public.ekip_duzeltmeler'), 'SELECT')
                    OR has_any_column_privilege('authenticated', to_regclass('public.ekip_duzeltmeler'), 'SELECT'), false) AS disaridan_okunamaz,
       to_regclass('public.ekip_duzeltmeler') IS NOT NULL AS tablo_ve_eski_kayitlar_duruyor;
