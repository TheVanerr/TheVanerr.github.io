-- KaliteX — Yazma güvenliği denetimi
-- SALT OKUNUR: hiçbir şeyi değiştirmez. Supabase Dashboard → SQL Editor'de istediğiniz zaman çalıştırabilirsiniz.
--
-- Neye bakar:
--   1) KaliteX tablolarında kurallar (RLS) açık mı
--   2) Bu tablolarda ve fotoğraf alanında (kf-photos) yazma kuralları yalnızca düzenleyiciye mi izin veriyor
--   3) KaliteX tablolarına yazan, kuralları atlayan (SECURITY DEFINER) bir işlev var mı
--
-- Sonuç: en üstte "DİKKAT" satırı yoksa KaliteX verisine düzenleyici hesabından başkası yazamaz.
-- Okumayı (girişsiz kim ne görebilir) supabase-okuma-kapat.sql'in sonundaki denetim sorgusu gösterir.
-- Beklenen: 6 "TAMAM: kurallar açık", 18 + 3 "TAMAM: yalnızca sen", 6 + 1 "okuma" satırı.

select * from (
  select c.relname::text as tablo, 'RLS'::text as kural, '-'::text as islem,
         case when c.relrowsecurity then 'TAMAM: kurallar açık' else 'DİKKAT: kurallar kapalı' end as sonuc
    from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and c.relname in ('kf_forms', 'kalite_parametreleri', 'model_atama', 'projeler', 'proje_atama', 'kx_ayarlar')

  union all

  select p.schemaname || '.' || p.tablename, p.policyname::text, p.cmd,
         case when p.cmd = 'SELECT' then 'okuma'
              when coalesce(p.qual, '') || coalesce(p.with_check, '') ~ '(kx_is_editor|email)' then 'TAMAM: yalnızca sen'
              else 'DİKKAT: başkası da yazabilir' end
    from pg_policies p
   where (p.schemaname = 'public'
          and p.tablename in ('kf_forms', 'kalite_parametreleri', 'model_atama', 'projeler', 'proje_atama', 'kx_ayarlar'))
      or (p.schemaname = 'storage' and p.tablename = 'objects'
          and (coalesce(p.qual, '') || coalesce(p.with_check, '') ~ 'kf-photos'
               or coalesce(p.qual, '') || coalesce(p.with_check, '') !~ 'bucket_id'))

  union all

  select 'işlev ' || p.proname, 'SECURITY DEFINER', '-', 'DİKKAT: KaliteX tablosuna yazan işlev'
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+(public\.)?(kf_forms|kalite_parametreleri|model_atama|projeler|proje_atama|kx_ayarlar)\M'
) x
order by (sonuc like 'DİKKAT%') desc, tablo, islem;
