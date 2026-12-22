-- ═══════════════════════════════════════════════════════════════════════════
-- KaliteX — Girişsiz okumayı kapatma + DOCX anahtar tablosu (TEK SEFERLİK)
--
-- Nasıl çalıştırılır: Supabase → SQL Editor → New query → bu dosyanın TAMAMINI yapıştırın → Run.
-- En altta bir tablo çıkar: her satırın sonucu TAMAM olmalı. Tekrar çalıştırmak zararsızdır.
-- Ne zaman: KaliteX v38 ve KaliteX Ekip v5 yayınlandıktan sonra, istenen anda. Bu iki sürüm betikten önce de
-- sonra da çalışır. Sorun çıkarsa supabase-okuma-ac.sql okumayı eski hâline getirir.
-- supabase-guvenlik.sql, supabase-proje-schema.sql ya da supabase-ekip.sql sonradan yeniden çalıştırılırsa
-- bu dosya da arkasından yeniden çalıştırılır (onlar okumayı kısmen geri açar).
--
-- Neden: sayfalardaki sb_publishable_ anahtarı herkese açık; bugüne kadar bu anahtarla formlar (personel
-- adları dahil) giriş yapmadan okunabiliyordu.
--
-- Ne yapar (hepsi tek işlem: hata olursa hiçbir şey değişmez):
--   1) kf_forms, kx_ayarlar, projeler, proje_atama, ekip_ayarlar: girişsiz erişim kaldırılır, yalnızca
--      düzenleyici hesabı okur. Yetki tablodan geri alınır (REVOKE), yalnızca satır kuralı konmaz: girişsiz
--      istek BOŞ LİSTE değil HATA alır. Boş liste, uygulamaya "form kalmadı" gibi görünürdü ve cihazdaki
--      kopyalar silinirdi.
--   2) KaliteX Ekip: PIN'le giren kişi yalnızca kendi makinelerini, geçerli oturumuyla iki işlevden okur
--      (ekip_veri, ekip_formlar). Formdan yalnızca kaynakçı / montajcı satırı ve HAYIR çıkan maddeler döner.
--   3) docx_ayarlar: DOCX'in GitHub ve Drive anahtarları. Satır, yazan hesaba bağlıdır: her düzenleyici
--      yalnızca KENDİ anahtarını okur ve yazar, başka bir düzenleyici göremez.
--   4) sync_lock: canlı tutma isteği okumaya devam eder, girişsiz yazma kapatılır (hiçbir uygulama yazmıyor).
-- Bilerek açık kalanlar: kalite_parametreleri ve model_atama (kontrol maddeleri; kişi adı yok), sync_lock (boş).
-- Günlük arşiv gizli anahtarla okur, etkilenmez. Yazma kuralları değişmez.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.kx_is_editor()') IS NULL OR to_regclass('public.kx_ayarlar') IS NULL THEN
    RAISE EXCEPTION 'KaliteX güvenlik kurulumu bulunamadı. Önce supabase-guvenlik.sql çalıştırılmış olmalı.';
  END IF;
  IF to_regclass('public.kf_forms') IS NULL THEN
    RAISE EXCEPTION 'public.kf_forms tablosu bulunamadı.';
  END IF;
  IF to_regprocedure('public.ekip_oturum_kisi(text)') IS NULL OR to_regclass('public.ekip_ayarlar') IS NULL THEN
    RAISE EXCEPTION 'KaliteX Ekip kurulumu bulunamadı. Önce supabase-ekip.sql çalıştırılmış olmalı.';
  END IF;
END $$;

-- ── 1) Tablolar: girişsiz okuma kapalı, okuma yalnızca düzenleyiciye ───────
DO $$
DECLARE
  t text;
  r record;
BEGIN
  FOREACH t IN ARRAY ARRAY['kf_forms', 'kx_ayarlar', 'projeler', 'proje_atama', 'ekip_ayarlar'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'Tablo bulunamadı, atlandı: %', t;
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND cmd = 'SELECT' LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, t);
    END LOOP;
    EXECUTE format('CREATE POLICY kx_okuma ON public.%I FOR SELECT TO authenticated USING (public.kx_is_editor())', t);
    -- Yetki gerçekten kalkmadıysa vazgeç: kural değişip yetki kalsaydı girişsiz istek boş liste alırdı
    IF has_any_column_privilege('anon', format('public.%I', t), 'SELECT') THEN
      RAISE EXCEPTION '% tablosunda girişsiz okuma yetkisi kaldırılamadı. Hiçbir şey değiştirilmedi.', t;
    END IF;
  END LOOP;

  IF to_regclass('public.sync_lock') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.sync_lock FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- ── 2) KaliteX Ekip: PIN oturumuyla okuma ──────────────────────────────────
-- Ad karşılaştırması: büyük-küçük harf, Türkçe harf, boşluk ve noktalama yok sayılır. Bilerek geniştir;
-- kesin eşleşmeyi uygulama kendi kuralıyla (kisiAnahtar) yapar.
CREATE OR REPLACE FUNCTION public.ekip_ad_sade(s text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT regexp_replace(translate(coalesce(s, ''),
                                  'abcçdefgğhıijklmnoöpqrsştuüvwxyzÇĞİÖŞÜâîûÂÎÛ',
                                  'ABCCDEFGGHIIJKLMNOOPQRSSTUUVWXYZCGIOSUAIUAIU'), '[^A-Z0-9]', '', 'g')
$$;

-- Formun maddeleri: v2 kayıtta data.rows, eski kayıtta data dizisi (uygulamadaki formSatirlari ile aynı)
CREATE OR REPLACE FUNCTION public.ekip_form_satirlari(d jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN jsonb_typeof(d) = 'array' THEN d
    WHEN jsonb_typeof(d) = 'object' AND d ->> '_v' = '2' AND jsonb_typeof(d -> 'rows') = 'array' THEN d -> 'rows'
    ELSE '[]'::jsonb END
$$;

-- Kişi bu makinenin kaynakçısı (K9011) ya da montajcısı (K9012) mı
CREATE OR REPLACE FUNCTION public.ekip_form_onun(d jsonb, p_anahtar text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT public.ekip_ad_sade(p_anahtar) <> '' AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.ekip_form_satirlari(d)) r
     WHERE upper(btrim(r ->> 0)) IN ('K9011', 'K9012')
       AND public.ekip_ad_sade(r ->> 3) = public.ekip_ad_sade(p_anahtar))
$$;

-- Kişinin makinelerinin listesi + sayfanın kullandığı iki ayar.
-- → { ok, formlar: [{ id, updated_at }], sorumluluk, baslangic } · oturum geçersizse { ok:false, hata:'oturum' }
CREATE OR REPLACE FUNCTION public.ekip_veri(p_jeton text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  u public.ekip_uyeler;
  v_formlar jsonb;
BEGIN
  u := public.ekip_oturum_kisi(p_jeton);
  IF u.anahtar IS NULL THEN RETURN jsonb_build_object('ok', false, 'hata', 'oturum'); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'updated_at', f.updated_at) ORDER BY f.id), '[]'::jsonb)
    INTO v_formlar
    FROM public.kf_forms f
   WHERE public.ekip_form_onun(f.data::jsonb, u.anahtar);
  RETURN jsonb_build_object('ok', true, 'formlar', v_formlar,
    'sorumluluk', (SELECT a.deger FROM public.kx_ayarlar a WHERE a.anahtar = 'sorumluluk'),
    'baslangic',  (SELECT a.deger FROM public.ekip_ayarlar a WHERE a.anahtar = 'baslangic'));
END $$;

-- İstenen formlar (yalnızca kişinin kendi makineleri; bir istekte en çok 50). Satırlardan yalnızca kaynakçı /
-- montajcı ve HAYIR olan ya da geçmişinde HAYIR bulunan maddeler döner; ölçümler, form notları, fotoğraf
-- bilgileri ve kontrol eden dönmez. → { ok, formlar: [{ id, name, …, data: { _v: 2, rows } }] }
CREATE OR REPLACE FUNCTION public.ekip_formlar(p_jeton text, p_idler text[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  u public.ekip_uyeler;
  v_formlar jsonb;
BEGIN
  u := public.ekip_oturum_kisi(p_jeton);
  IF u.anahtar IS NULL THEN RETURN jsonb_build_object('ok', false, 'hata', 'oturum'); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id, 'name', f.name, 'model_id', f.model_id, 'model_label', f.model_label,
           'saved_at', f.saved_at, 'updated_at', f.updated_at,
           'data', jsonb_build_object('_v', 2, 'rows', (
             SELECT coalesce(jsonb_agg(s.r ORDER BY s.n), '[]'::jsonb)
               FROM jsonb_array_elements(public.ekip_form_satirlari(f.data::jsonb)) WITH ORDINALITY s(r, n)
              WHERE upper(btrim(s.r ->> 0)) IN ('K9011', 'K9012')
                 OR (upper(btrim(s.r ->> 7)) = 'T'
                     AND (public.ekip_ad_sade(s.r ->> 3) = 'HAYIR' OR public.ekip_ad_sade(s.r ->> 5) LIKE '%HAYIR%'))))
         ) ORDER BY f.id), '[]'::jsonb)
    INTO v_formlar
    FROM public.kf_forms f
   WHERE f.id::text = ANY (p_idler[1:50])
     AND public.ekip_form_onun(f.data::jsonb, u.anahtar);
  RETURN jsonb_build_object('ok', true, 'formlar', v_formlar);
END $$;

REVOKE ALL ON FUNCTION
  public.ekip_ad_sade(text), public.ekip_form_satirlari(jsonb), public.ekip_form_onun(jsonb, text)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ekip_veri(text), public.ekip_formlar(text, text[]) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.ekip_veri(text), public.ekip_formlar(text, text[]) TO anon;

-- ── 3) DOCX anahtar tablosu ────────────────────────────────────────────────
-- kx_is_editor() birden çok hesaba evet diyebilir; anahtarı yalnızca satırın sahibi görsün diye her satır
-- yazan hesabın kimliğini (sahip) taşır. Uygulama sahip göndermez, sunucu kendisi yazar.
CREATE TABLE IF NOT EXISTS public.docx_ayarlar (
  sahip      uuid NOT NULL DEFAULT auth.uid(),
  ad         text NOT NULL CHECK (ad IN ('github', 'drive')),
  deger      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sahip, ad)
);
ALTER TABLE public.docx_ayarlar ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.docx_ayarlar FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.docx_ayarlar TO authenticated;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'docx_ayarlar' LOOP
    EXECUTE format('DROP POLICY %I ON public.docx_ayarlar', r.policyname);
  END LOOP;
END $$;
CREATE POLICY docx_kendi_satiri ON public.docx_ayarlar FOR ALL TO authenticated
  USING      (sahip = (SELECT auth.uid()) AND (SELECT public.kx_is_editor()))
  WITH CHECK (sahip = (SELECT auth.uid()) AND (SELECT public.kx_is_editor()));

-- updated_at her yazmada sunucunun saati (istemcinin gönderdiği değer yok sayılır)
CREATE OR REPLACE FUNCTION public.docx_ayarlar_zaman()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.docx_ayarlar_zaman() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS docx_ayarlar_zaman ON public.docx_ayarlar;
CREATE TRIGGER docx_ayarlar_zaman BEFORE INSERT OR UPDATE ON public.docx_ayarlar
  FOR EACH ROW EXECUTE FUNCTION public.docx_ayarlar_zaman();

COMMIT;

-- Supabase'in API katmanı (PostgREST) yeni işlevleri ve tabloyu hemen görsün
NOTIFY pgrst, 'reload schema';

-- ── DENETİM: hiçbir şeyi değiştirmez; buradan sonrası tek başına da çalıştırılabilir ──
-- SORUN: düzeltilmeli · BAKIN: bu betiğin tanımadığı, girişsiz erişilebilen bir şey var · TAMAM: beklendiği gibi
WITH kapali (ad, ne, dogrudan) AS (VALUES -- dogrudan: düzenleyici tabloyu doğrudan okur (değilse yalnızca işlevler okur)
  ('kf_forms',          'kalite formları',               true),
  ('kx_ayarlar',        'personel listesi ve ayarlar',   true),
  ('projeler',          'proje adları',                  true),
  ('proje_atama',       'proje maddeleri',               true),
  ('ekip_ayarlar',      'Ekip ayarları',                 true),
  ('ekip_uyeler',       'Ekip üyeleri ve PIN özetleri',  false),
  ('ekip_oturumlar',    'Ekip oturumları',               false),
  ('ekip_duzeltmeler',  'eski düzeltme kayıtları',       false),
  ('kf_form_yedekleri', 'form yedekleri',                true),
  ('kf_form_izleri',    'silinen formların izi',         true),
  ('gorevler',          'görevler',                      true),
  ('gorev_sablonlar',   'görev şablonları',              true),
  ('docx_ayarlar',      'DOCX anahtarları',              true)
), acik (ad, ne, satir) AS (VALUES -- satir: satırların da görünmesi gerekir (canlı tutma isteğine boş yanıt yeter)
  ('kalite_parametreleri', 'kontrol maddeleri; kişi adı yok',         true),
  ('model_atama',          'hangi madde hangi modelde; kişi adı yok', true),
  ('sync_lock',            'canlı tutma isteği okur; boş tablo',      false)
), girissiz_islev (ad) AS (VALUES
  ('ekip_liste'), ('ekip_giris'), ('ekip_ben'), ('ekip_cikis'), ('ekip_veri'), ('ekip_formlar'),
  ('gorev_listem'), ('gorev_yaptim'), ('gorev_geri_al'), ('gorev_foto')
), kural AS (
  SELECT p.tablename::text AS ad, p.cmd,
         p.roles && ARRAY['anon', 'public']::name[] AS girissiz,
         p.roles && ARRAY['authenticated', 'public']::name[] AS girisli,
         coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') ~ 'kx_is_editor' AS duzenleyici
    FROM pg_policies p
   WHERE p.schemaname = 'public' AND p.permissive = 'PERMISSIVE'
), tablo AS (
  SELECT c.oid, c.relname::text AS ad, c.relrowsecurity AS rls,
         has_any_column_privilege('anon', c.oid, 'SELECT') AS yetki_oku,
         has_any_column_privilege('anon', c.oid, 'INSERT, UPDATE') OR has_table_privilege('anon', c.oid, 'DELETE') AS yetki_yaz,
         has_any_column_privilege('authenticated', c.oid, 'SELECT') AS girisli_yetki,
         c.relkind NOT IN ('r', 'p') OR NOT c.relrowsecurity
           OR EXISTS (SELECT 1 FROM kural k WHERE k.ad = c.relname AND k.girissiz AND NOT k.duzenleyici AND k.cmd IN ('SELECT', 'ALL')) AS kural_oku,
         c.relkind NOT IN ('r', 'p') OR NOT c.relrowsecurity
           OR EXISTS (SELECT 1 FROM kural k WHERE k.ad = c.relname AND k.girissiz AND NOT k.duzenleyici AND k.cmd <> 'SELECT') AS kural_yaz
    FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
), sonuc (sira, konu, sonuc, aciklama) AS (
  -- Kapalı olması gereken tablolar
  SELECT 1, 'Tablo ' || k.ad,
         CASE WHEN t.oid IS NULL THEN CASE WHEN k.ad IN ('kf_forms', 'kx_ayarlar', 'docx_ayarlar') THEN 'SORUN' ELSE 'TAMAM' END
              WHEN NOT t.rls OR t.yetki_oku OR t.yetki_yaz OR x.herkes OR (k.dogrudan AND NOT x.duzenleyici) THEN 'SORUN'
              ELSE 'TAMAM' END,
         CASE WHEN t.oid IS NULL THEN 'tablo yok (kurulu değil)'
              WHEN NOT t.rls THEN 'satır güvenliği (RLS) kapalı'
              WHEN t.yetki_oku THEN 'giriş yapmadan okunabiliyor'
              WHEN t.yetki_yaz THEN 'giriş yapmadan yazma yetkisi duruyor'
              WHEN x.herkes THEN 'giriş yapan herkes okuyabiliyor'
              WHEN k.dogrudan AND NOT x.duzenleyici THEN 'düzenleyici hesabı da okuyamıyor'
              ELSE k.ne || CASE WHEN k.dogrudan THEN ': yalnızca düzenleyici hesabı okur' ELSE ': doğrudan okunamaz' END END
    FROM kapali k
    LEFT JOIN tablo t ON t.ad = k.ad
    CROSS JOIN LATERAL (
      SELECT coalesce(t.girisli_yetki, false) AND coalesce(bool_or(NOT r.duzenleyici), false) AS herkes,
             coalesce(t.girisli_yetki, false) AND coalesce(bool_or(r.duzenleyici), false) AS duzenleyici
        FROM kural r WHERE r.ad = k.ad AND r.girisli AND r.cmd IN ('SELECT', 'ALL')) x
  UNION ALL
  -- Bilerek açık kalan tablolar
  SELECT 2, 'Tablo ' || a.ad,
         CASE WHEN t.oid IS NULL OR NOT (t.yetki_oku AND (t.kural_oku OR NOT a.satir)) OR (t.yetki_yaz AND t.kural_yaz) THEN 'SORUN' ELSE 'TAMAM' END,
         CASE WHEN t.oid IS NULL THEN 'tablo yok'
              WHEN NOT (t.yetki_oku AND (t.kural_oku OR NOT a.satir)) THEN 'girişsiz okunamıyor; açık kalması gerekiyordu (' || a.ne || ')'
              WHEN t.yetki_yaz AND t.kural_yaz THEN 'giriş yapmadan yazılabiliyor'
              ELSE 'bilerek açık, yalnızca okunur (' || a.ne || ')' END
    FROM acik a LEFT JOIN tablo t ON t.ad = a.ad
  UNION ALL
  -- İşlevler
  SELECT 3, 'İşlev ' || i.ad,
         CASE WHEN p.oid IS NULL OR NOT p.prosecdef OR NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                OR coalesce(array_to_string(p.proconfig, ' '), '') !~ 'search_path' OR i.yanit ->> 'ok' IS DISTINCT FROM 'false' OR i.yanit ? 'formlar'
              THEN 'SORUN' ELSE 'TAMAM' END,
         CASE WHEN p.oid IS NULL THEN 'işlev yok'
              WHEN i.yanit ->> 'ok' IS DISTINCT FROM 'false' OR i.yanit ? 'formlar' THEN 'geçersiz oturumla veri verdi'
              WHEN NOT has_function_privilege('anon', p.oid, 'EXECUTE') THEN 'Ekip uygulaması çağıramıyor'
              WHEN NOT p.prosecdef OR coalesce(array_to_string(p.proconfig, ' '), '') !~ 'search_path' THEN 'işlevin ayarları eksik'
              ELSE 'geçersiz oturumla denendi: veri vermedi' END
    FROM (VALUES ('ekip_veri', to_regprocedure('public.ekip_veri(text)'), public.ekip_veri('denetim-gecersiz-oturum-jetonu')),
                 ('ekip_formlar', to_regprocedure('public.ekip_formlar(text, text[])'), public.ekip_formlar('denetim-gecersiz-oturum-jetonu', ARRAY['x']))
         ) i (ad, imza, yanit)
    LEFT JOIN pg_proc p ON p.oid = i.imza
  UNION ALL
  SELECT 3, 'İşlev ' || p.proname,
         CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE') THEN 'SORUN' ELSE 'TAMAM' END,
         CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
              THEN 'dışarıdan çağrılabiliyor' ELSE 'iç işlev; dışarıdan çağrılamaz' END
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname IN ('ekip_oturum_kisi', 'ekip_ad_sade', 'ekip_form_satirlari', 'ekip_form_onun', 'docx_ayarlar_zaman')
  UNION ALL
  -- docx_ayarlar: biçim, satır sahibi kuralı ve saat tetikleyicisi
  SELECT 4, 'docx_ayarlar kuralları',
         CASE WHEN x.tamam THEN 'TAMAM' ELSE 'SORUN' END,
         CASE WHEN x.tamam THEN 'her düzenleyici yalnızca kendi anahtarını okur ve yazar; tarih sunucudan'
              ELSE 'tablo biçimi, kural, yetki ya da saat tetikleyicisi beklendiği gibi değil' END
    FROM (SELECT (SELECT count(*) = 1 AND bool_and(p.cmd = 'ALL' AND p.permissive = 'PERMISSIVE' AND p.roles = ARRAY['authenticated']::name[]
                                                   AND p.qual ~ 'sahip = .*uid\(\).* AND .*kx_is_editor' AND p.with_check = p.qual)
                    FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'docx_ayarlar')
                 AND EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.docx_ayarlar')
                                                             AND k.contype = 'p' AND pg_get_constraintdef(k.oid) = 'PRIMARY KEY (sahip, ad)')
                 AND EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = to_regclass('public.docx_ayarlar')
                                                          AND g.tgname = 'docx_ayarlar_zaman' AND g.tgenabled = 'O')
                 AND has_table_privilege('authenticated', 'public.docx_ayarlar', 'INSERT')
                 AND has_table_privilege('authenticated', 'public.docx_ayarlar', 'UPDATE')
                 AND has_table_privilege('authenticated', 'public.docx_ayarlar', 'DELETE') AS tamam) x
  UNION ALL
  -- Bu betiğin tanımadığı, girişsiz erişilebilen şeyler
  SELECT 5, 'Başka tablo ve görünümler', CASE WHEN count(*) = 0 THEN 'TAMAM' ELSE 'BAKIN' END,
         CASE WHEN count(*) = 0 THEN 'girişsiz erişilebilen başka tablo yok' ELSE 'girişsiz erişilebiliyor: ' || string_agg(t.ad, ', ' ORDER BY t.ad) END
    FROM tablo t
   WHERE t.ad NOT IN (SELECT ad FROM kapali UNION ALL SELECT ad FROM acik)
     AND ((t.yetki_oku AND t.kural_oku) OR (t.yetki_yaz AND t.kural_yaz))
  UNION ALL
  SELECT 5, 'Başka yetkili işlevler', CASE WHEN count(*) = 0 THEN 'TAMAM' ELSE 'BAKIN' END,
         CASE WHEN count(*) = 0 THEN 'girişsiz çağrılabilen başka yetkili işlev yok' ELSE 'girişsiz çağrılabiliyor: ' || string_agg(p.proname, ', ' ORDER BY p.proname) END
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
     AND has_function_privilege('anon', p.oid, 'EXECUTE')
     AND p.proname NOT IN (SELECT ad FROM girissiz_islev)
)
SELECT s.sonuc AS "Sonuç", s.konu AS "Ne", s.aciklama AS "Açıklama"
  FROM sonuc s
 ORDER BY array_position(ARRAY['SORUN', 'BAKIN', 'TAMAM'], s.sonuc), s.sira, s.konu;
