-- ═══════════════════════════════════════════════════════════════════════════
-- Akdağ Elektronik — Güvenlik Sertleştirme SQL (Idempotent, Sıfır Veri Kaybı)
-- ---------------------------------------------------------------------------
-- 1. public.teklifler tablosundaki anonim (public/anon) okuma açığını kapatır.
--    (Canlı denetimde 137 teklif kaydının anon key ile okunabildiği tespit edildi.)
--    Not: /teklif/[id] müşteri teklif sayfası sunucu tarafında service_role
--    kullandığı için paylaşılan teklif linkleri %100 çalışmaya devam eder.
-- 2. public.site_admins tablosunda RLS'i garantiye alır (yalnızca oturum açmış
--    kullanıcı kendi satırını okuyabilir; istemciden ekleme/silme yapılamaz).
-- 3. urunler tablosuna ve Sescim'e KESİNLİKLE dokunmaz.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1) public.teklifler RLS sertleştirmesi ─────────────────────────────────
ALTER TABLE IF EXISTS public.teklifler ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teklifler'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.teklifler', pol.policyname);
  END LOOP;
END $$;

-- Bayiler yalnızca kendi bayi_id'sine ait teklifleri okuyabilir / yönetebilir
CREATE POLICY "Bayiler kendi tekliflerini gorebilir"
  ON public.teklifler
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bayiler
      WHERE bayiler.id = teklifler.bayi_id
        AND bayiler.user_id = auth.uid()
    )
  );

CREATE POLICY "Bayiler kendi tekliflerini olusturabilir"
  ON public.teklifler
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bayiler
      WHERE bayiler.id = teklifler.bayi_id
        AND bayiler.user_id = auth.uid()
    )
  );

CREATE POLICY "Bayiler kendi tekliflerini guncelleyebilir"
  ON public.teklifler
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bayiler
      WHERE bayiler.id = teklifler.bayi_id
        AND bayiler.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bayiler
      WHERE bayiler.id = teklifler.bayi_id
        AND bayiler.user_id = auth.uid()
    )
  );

CREATE POLICY "Bayiler kendi tekliflerini silebilir"
  ON public.teklifler
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bayiler
      WHERE bayiler.id = teklifler.bayi_id
        AND bayiler.user_id = auth.uid()
    )
  );

-- Yalnızca site_admins tüm teklifleri yönetebilir
CREATE POLICY "Site adminleri tum teklifleri yonetebilir"
  ON public.teklifler
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.site_admins
      WHERE site_admins.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.site_admins
      WHERE site_admins.user_id = auth.uid()
    )
  );

-- ── 2) public.site_admins RLS garantiye alma ───────────────────────────────
ALTER TABLE IF EXISTS public.site_admins ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'site_admins'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.site_admins', pol.policyname);
  END LOOP;
END $$;

-- Oturum açmış kullanıcı yalnızca kendi yönetici kaydını kontrol edebilir
CREATE POLICY "Users read own admin row"
  ON public.site_admins
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- İstemciden (anon/authenticated) hiçbir INSERT/UPDATE/DELETE izni verilmez.
-- Yönetici ekleme/çıkarma yalnızca service_role veya Supabase Dashboard üzerinden yapılır.
