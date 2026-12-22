-- ═══════════════════════════════════════════════════════════════════════════
-- KaliteX Ekip — Supabase kurulumu (TEK SEFERLİK)
--
-- Nasıl çalıştırılır: Supabase → SQL Editor → New query → bu dosyanın TAMAMINI yapıştırın → Run.
-- Tekrar çalıştırmak zararsızdır: var olan tablolar ve kayıtlar korunur, işlevler güncellenir.
--
-- KaliteX'E DOKUNMAZ: KaliteX'in tablolarında (kf_forms, kalite_parametreleri, model_atama, projeler,
-- proje_atama, kx_ayarlar) ve fotoğraf alanında hiçbir değişiklik yapmaz. Yalnızca adı "ekip_" ile başlayan
-- yeni tablolar ve işlevler ekler. KaliteX'ten yalnızca bir şey OKUNUR:
--   • kx_is_editor(): yönetici (düzenleyici) denetimi — KaliteX'teki Google girişinizle aynı hesap
--
-- v3: Ekip "Düzelttim" işaretlemez; madde, kalite KaliteX'te EVET'e çevirince giderilir. Bu dosya düzeltme
-- işlevlerini (ekip_duzelttim, ekip_geri_al, ekip_foto, ekip_reddet) artık oluşturmaz; önceki kurulumdan
-- kalanları supabase-ekip-v3.sql kaldırır.
--
-- Güvenlik:
--   • PIN'ler açık yazılmaz (bcrypt özeti). Oturum jetonunun da yalnızca SHA-256 özeti saklanır.
--   • Bir kişiye art arda 5 yanlış PIN → o kişi 15 dakika kilitlenir.
--   • Ekip üyeleri tablolara doğrudan yazamaz; yalnızca aşağıdaki işlevlerle ve yalnızca kendi adlarına yazar.
--   • PIN verme, kişiyi kapatma ve ayarlar yalnızca yönetici içindir.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.kx_is_editor()') IS NULL THEN
    RAISE EXCEPTION 'public.kx_is_editor() bulunamadı. Önce KaliteX''in supabase-guvenlik.sql dosyası çalıştırılmış olmalı.';
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ── Tablolar ────────────────────────────────────────────────────────────────
-- Ekip üyeleri. anahtar = KaliteX formundaki adın büyük harfli hali ("Ad Soyad" → "AD SOYAD").
CREATE TABLE IF NOT EXISTS public.ekip_uyeler (
  anahtar     text PRIMARY KEY,
  ad          text NOT NULL,
  pin_ozet    text,
  aktif       boolean NOT NULL DEFAULT true,
  hatali      integer NOT NULL DEFAULT 0,
  kilit_bitis timestamptz,
  son_giris   timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Telefonlardaki açık oturumlar (jetonun kendisi değil, özeti saklanır)
CREATE TABLE IF NOT EXISTS public.ekip_oturumlar (
  jeton_ozet text PRIMARY KEY,
  anahtar    text NOT NULL REFERENCES public.ekip_uyeler(anahtar) ON DELETE CASCADE,
  olusturma  timestamptz NOT NULL DEFAULT now(),
  son        timestamptz NOT NULL DEFAULT now()
);

-- v1/v2'nin "Düzelttim" kayıtları (bir formdaki bir madde için tek kayıt). v3'te kullanılmıyor; eski kayıtlar
-- silinmesin diye tablo duruyor.
CREATE TABLE IF NOT EXISTS public.ekip_duzeltmeler (
  form_id   text NOT NULL,
  kod       text NOT NULL,
  anahtar   text NOT NULL,
  ad        text NOT NULL,
  durum     text NOT NULL DEFAULT 'duzeltildi' CHECK (durum IN ('duzeltildi', 'reddedildi')),
  notu      text,
  foto      text,
  foto_var  boolean GENERATED ALWAYS AS (foto IS NOT NULL) STORED,
  tarih     timestamptz NOT NULL DEFAULT now(),
  red_notu  text,
  red_tarih timestamptz,
  PRIMARY KEY (form_id, kod)
);

-- Ekip uygulaması ayarları (ör. 'baslangic': ekip sayfalarına düşen formların başlangıç günü)
CREATE TABLE IF NOT EXISTS public.ekip_ayarlar (
  anahtar    text PRIMARY KEY,
  deger      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ekip_uyeler      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ekip_oturumlar   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ekip_duzeltmeler ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ekip_ayarlar     ENABLE ROW LEVEL SECURITY;

-- Doğrudan erişim: ayarlar (kişi adı yok) herkesçe okunur. Üyeler, oturumlar ve (v3'ten beri kullanılmayan)
-- düzeltmeler hiç okunamaz. Hiçbir tabloya doğrudan yazılamaz — yazma yalnızca aşağıdaki işlevlerle.
-- kalite/supabase-okuma-kapat.sql ayarları da kapatır: bu dosya yeniden çalıştırılırsa o da arkasından çalıştırılır.
REVOKE ALL ON TABLE public.ekip_uyeler, public.ekip_oturumlar, public.ekip_duzeltmeler, public.ekip_ayarlar FROM anon, authenticated;
GRANT SELECT ON TABLE public.ekip_ayarlar TO anon, authenticated;
DROP POLICY IF EXISTS ekip_okuma ON public.ekip_duzeltmeler;
CREATE POLICY ekip_okuma ON public.ekip_duzeltmeler FOR SELECT USING (true);
DROP POLICY IF EXISTS ekip_okuma ON public.ekip_ayarlar;
CREATE POLICY ekip_okuma ON public.ekip_ayarlar FOR SELECT USING (true);

-- ── İç yardımcı: oturum jetonundan kişi (geçersizse boş kayıt) ─────────────
CREATE OR REPLACE FUNCTION public.ekip_oturum_kisi(p_jeton text)
RETURNS public.ekip_uyeler
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  u public.ekip_uyeler;
  oz text;
BEGIN
  IF p_jeton IS NULL OR length(p_jeton) < 20 OR length(p_jeton) > 200 THEN RETURN u; END IF;
  oz := encode(digest(p_jeton, 'sha256'), 'hex');
  SELECT x.* INTO u
    FROM public.ekip_oturumlar o JOIN public.ekip_uyeler x ON x.anahtar = o.anahtar
   WHERE o.jeton_ozet = oz AND o.son > now() - interval '180 days' AND x.aktif;
  IF u.anahtar IS NOT NULL THEN
    UPDATE public.ekip_oturumlar SET son = now() WHERE jeton_ozet = oz AND son < now() - interval '1 hour';
  END IF;
  RETURN u;
END $$;

-- ── Ekip üyesi işlevleri (herkese açık; kimlik PIN oturumundan gelir) ──────
-- Giriş ekranı listesi: PIN'i verilmiş, açık kişiler (PIN özeti dönmez)
CREATE OR REPLACE FUNCTION public.ekip_liste()
RETURNS TABLE (anahtar text, ad text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
  SELECT u.anahtar, u.ad FROM public.ekip_uyeler u
   WHERE u.aktif AND u.pin_ozet IS NOT NULL
   ORDER BY u.ad;
$$;

-- PIN ile giriş → { ok, jeton, anahtar, ad } ya da { ok:false, hata:'pin'|'kilit'|'yok', kalan, dakika }
-- (Hata durumunda istisna atılmaz; atılırsa yanlış deneme sayacı geri alınırdı.)
CREATE OR REPLACE FUNCTION public.ekip_giris(p_anahtar text, p_pin text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  u public.ekip_uyeler;
  j text;
BEGIN
  SELECT * INTO u FROM public.ekip_uyeler WHERE anahtar = p_anahtar FOR UPDATE;
  IF u.anahtar IS NULL OR NOT u.aktif OR u.pin_ozet IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'hata', 'yok');
  END IF;
  IF u.kilit_bitis IS NOT NULL AND u.kilit_bitis > now() THEN
    RETURN jsonb_build_object('ok', false, 'hata', 'kilit', 'dakika', ceil(extract(epoch FROM u.kilit_bitis - now()) / 60));
  END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' OR crypt(p_pin, u.pin_ozet) <> u.pin_ozet THEN
    IF u.hatali + 1 >= 5 THEN
      UPDATE public.ekip_uyeler SET hatali = 0, kilit_bitis = now() + interval '15 minutes' WHERE anahtar = u.anahtar;
      RETURN jsonb_build_object('ok', false, 'hata', 'kilit', 'dakika', 15);
    END IF;
    UPDATE public.ekip_uyeler SET hatali = u.hatali + 1 WHERE anahtar = u.anahtar;
    RETURN jsonb_build_object('ok', false, 'hata', 'pin', 'kalan', 5 - (u.hatali + 1));
  END IF;
  j := encode(gen_random_bytes(24), 'hex');
  INSERT INTO public.ekip_oturumlar (jeton_ozet, anahtar) VALUES (encode(digest(j, 'sha256'), 'hex'), u.anahtar);
  UPDATE public.ekip_uyeler SET hatali = 0, kilit_bitis = NULL, son_giris = now() WHERE anahtar = u.anahtar;
  DELETE FROM public.ekip_oturumlar WHERE son < now() - interval '180 days';
  RETURN jsonb_build_object('ok', true, 'jeton', j, 'anahtar', u.anahtar, 'ad', u.ad);
END $$;

-- Oturum hâlâ geçerli mi → { anahtar, ad } ya da null
CREATE OR REPLACE FUNCTION public.ekip_ben(p_jeton text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE u public.ekip_uyeler;
BEGIN
  u := public.ekip_oturum_kisi(p_jeton);
  IF u.anahtar IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('anahtar', u.anahtar, 'ad', u.ad);
END $$;

CREATE OR REPLACE FUNCTION public.ekip_cikis(p_jeton text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
  DELETE FROM public.ekip_oturumlar WHERE jeton_ozet = encode(digest(coalesce(p_jeton, ''), 'sha256'), 'hex');
$$;

-- ── Yönetici işlevleri (KaliteX düzenleyici hesabı: kx_is_editor) ──────────
CREATE OR REPLACE FUNCTION public.ekip_yonetici_mi()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
  SELECT coalesce(public.kx_is_editor(), false);
$$;

CREATE OR REPLACE FUNCTION public.ekip_yonetici_uyeler()
RETURNS TABLE (anahtar text, ad text, pin_var boolean, aktif boolean, kilitli boolean, son_giris timestamptz, oturum integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
BEGIN
  IF NOT coalesce(public.kx_is_editor(), false) THEN RAISE EXCEPTION 'yetki yok' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT u.anahtar, u.ad, u.pin_ozet IS NOT NULL, u.aktif, coalesce(u.kilit_bitis > now(), false), u.son_giris,
           (SELECT count(*)::integer FROM public.ekip_oturumlar o WHERE o.anahtar = u.anahtar)
      FROM public.ekip_uyeler u ORDER BY u.ad;
END $$;

-- PIN ver / değiştir (kişi yoksa eklenir). Eski PIN'le açılmış oturumlar kapanır.
CREATE OR REPLACE FUNCTION public.ekip_pin_ata(p_anahtar text, p_ad text, p_pin text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
BEGIN
  IF NOT coalesce(public.kx_is_editor(), false) THEN RAISE EXCEPTION 'yetki yok' USING ERRCODE = '42501'; END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN RETURN jsonb_build_object('ok', false, 'hata', 'pin'); END IF;
  IF p_anahtar IS NULL OR length(btrim(p_anahtar)) NOT BETWEEN 2 AND 80 OR p_ad IS NULL OR length(btrim(p_ad)) NOT BETWEEN 2 AND 80 THEN
    RETURN jsonb_build_object('ok', false, 'hata', 'ad');
  END IF;
  INSERT INTO public.ekip_uyeler (anahtar, ad, pin_ozet, aktif, hatali, kilit_bitis, updated_at)
  VALUES (btrim(p_anahtar), btrim(p_ad), crypt(p_pin, gen_salt('bf', 8)), true, 0, NULL, now())
  ON CONFLICT (anahtar) DO UPDATE
    SET ad = excluded.ad, pin_ozet = excluded.pin_ozet, aktif = true, hatali = 0, kilit_bitis = NULL, updated_at = now();
  DELETE FROM public.ekip_oturumlar WHERE anahtar = btrim(p_anahtar);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Kişiyi kapat / aç. Kapatılan kişinin oturumları kapanır; açılınca kilidi de kalkar.
CREATE OR REPLACE FUNCTION public.ekip_uye_aktif(p_anahtar text, p_aktif boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
BEGIN
  IF NOT coalesce(public.kx_is_editor(), false) THEN RAISE EXCEPTION 'yetki yok' USING ERRCODE = '42501'; END IF;
  UPDATE public.ekip_uyeler
     SET aktif = coalesce(p_aktif, false), hatali = 0, kilit_bitis = NULL, updated_at = now()
   WHERE anahtar = p_anahtar;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'hata', 'yok'); END IF;
  IF NOT coalesce(p_aktif, false) THEN DELETE FROM public.ekip_oturumlar WHERE anahtar = p_anahtar; END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

-- Ayar yaz (yalnızca bilinen anahtarlar)
CREATE OR REPLACE FUNCTION public.ekip_ayar_yaz(p_anahtar text, p_deger jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
BEGIN
  IF NOT coalesce(public.kx_is_editor(), false) THEN RAISE EXCEPTION 'yetki yok' USING ERRCODE = '42501'; END IF;
  IF p_anahtar IS NULL OR p_anahtar NOT IN ('baslangic') THEN RETURN jsonb_build_object('ok', false, 'hata', 'anahtar'); END IF;
  INSERT INTO public.ekip_ayarlar (anahtar, deger, updated_at) VALUES (p_anahtar, coalesce(p_deger, '{}'::jsonb), now())
  ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger, updated_at = now();
  RETURN jsonb_build_object('ok', true);
END $$;

-- ── Yetkiler ────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.ekip_oturum_kisi(text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.ekip_liste(), public.ekip_giris(text, text), public.ekip_ben(text), public.ekip_cikis(text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.ekip_liste(), public.ekip_giris(text, text), public.ekip_ben(text), public.ekip_cikis(text)
TO anon, authenticated;

REVOKE ALL ON FUNCTION
  public.ekip_yonetici_mi(), public.ekip_yonetici_uyeler(), public.ekip_pin_ata(text, text, text),
  public.ekip_uye_aktif(text, boolean), public.ekip_ayar_yaz(text, jsonb)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.ekip_yonetici_mi(), public.ekip_yonetici_uyeler(), public.ekip_pin_ata(text, text, text),
  public.ekip_uye_aktif(text, boolean), public.ekip_ayar_yaz(text, jsonb)
TO authenticated;

COMMIT;

-- Uygulamanın yeni işlevleri hemen görmesi için
NOTIFY pgrst, 'reload schema';

SELECT 'KaliteX Ekip kurulumu tamam' AS sonuc,
       (SELECT count(*) FROM public.ekip_uyeler) AS ekip_uyesi,
       (SELECT count(*) FROM public.ekip_duzeltmeler) AS duzeltme;
