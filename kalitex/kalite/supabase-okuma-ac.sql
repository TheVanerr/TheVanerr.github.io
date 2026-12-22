-- ═══════════════════════════════════════════════════════════════════════════
-- KaliteX — Geri dönüş: supabase-okuma-kapat.sql'den önceki girişsiz okumayı geri açar
--
-- YALNIZCA SORUN ÇIKARSA çalıştırılır: formlar ve personel adları yeniden herkese açık olur.
-- Nasıl: Supabase → SQL Editor → New query → bu dosyanın TAMAMINI yapıştırın → Run. Tekrar çalıştırmak zararsızdır.
-- Kapatmak için supabase-okuma-kapat.sql yeniden çalıştırılır.
--
-- Dokunmadıkları: docx_ayarlar (DOCX anahtarları kapalı kalır), Ekip'in okuma işlevleri (Ekip v5 bunlarla çalışmaya
-- devam eder), yazma kuralları.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

DO $$
DECLARE
  t text;
  r record;
BEGIN
  FOREACH t IN ARRAY ARRAY['kf_forms', 'kx_ayarlar', 'projeler', 'proje_atama', 'ekip_ayarlar'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND cmd = 'SELECT' LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, t);
    END LOOP;
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (true)', CASE WHEN t = 'ekip_ayarlar' THEN 'ekip_okuma' ELSE 'kx_okuma' END, t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated', t);
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT CASE WHEN has_table_privilege('anon', c.oid, 'SELECT') THEN 'AÇIK' ELSE 'KAPALI' END AS "Girişsiz okuma", c.relname AS "Tablo"
  FROM pg_class c
 WHERE c.relnamespace = 'public'::regnamespace
   AND c.relname IN ('kf_forms', 'kx_ayarlar', 'projeler', 'proje_atama', 'ekip_ayarlar', 'docx_ayarlar')
 ORDER BY 1, 2;
