-- ═══════════════════════════════════════════════════════════════════
-- Akdağ Elektronik — Excel Toplu Ürün Aktarım & Onay Stüdyosu Şeması
-- %100 idempotenttir. Mevcut urunler, bayiler, siparisler ve Sescim
-- tablolarına KESİNLİKLE dokunmaz.
-- Güvenlik: RLS ile yalnızca site_admins yöneticileri erişebilir.
-- Supabase SQL Editor'de tek seferlik çalıştırınız.
-- ═══════════════════════════════════════════════════════════════════

-- 1) İMPORT PARTİLERİ (Yüklenen her firma Excel listesi)
CREATE TABLE IF NOT EXISTS public.excel_import_partileri (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dosya_adi TEXT NOT NULL,
  tedarikci_adi TEXT,
  varsayilan_para_birimi TEXT NOT NULL DEFAULT 'USD',
  toplam_satir INT NOT NULL DEFAULT 0,
  olusturan_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_excel_partileri_created
  ON public.excel_import_partileri (created_at DESC);

-- 2) EXCEL ÜRÜN TASLAKLARI (Bekleyen / Yayınlanan / Yoksayılan)
CREATE TABLE IF NOT EXISTS public.excel_urun_taslaklari (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parti_id UUID REFERENCES public.excel_import_partileri(id) ON DELETE CASCADE,
  satir_no INT NOT NULL DEFAULT 0,
  urun_kodu TEXT,
  marka TEXT,
  urun_adi TEXT NOT NULL,
  aciklama TEXT,
  liste_fiyati NUMERIC(15,2),
  para_birimi TEXT NOT NULL DEFAULT 'USD',
  bayi_fiyati NUMERIC(15,2),
  bayi_para_birimi TEXT NOT NULL DEFAULT 'USD',
  stok_adedi INT NOT NULL DEFAULT 0,
  barkod TEXT,
  raf_kodu TEXT,
  kategori TEXT,
  alt_kategori TEXT,
  urun_tipi TEXT,
  fotograflar TEXT[] NOT NULL DEFAULT '{}',
  durum TEXT NOT NULL DEFAULT 'beklemede', -- 'beklemede' | 'yayinlandi' | 'yoksayildi'
  yayinlanan_urun_id UUID REFERENCES public.urunler(id) ON DELETE SET NULL,
  yayinlanma_tarihi TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_excel_taslak_durum
  ON public.excel_urun_taslaklari (durum, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_excel_taslak_parti
  ON public.excel_urun_taslaklari (parti_id, durum, satir_no);

CREATE INDEX IF NOT EXISTS idx_excel_taslak_kod
  ON public.excel_urun_taslaklari (urun_kodu)
  WHERE urun_kodu IS NOT NULL AND urun_kodu <> '';

CREATE INDEX IF NOT EXISTS idx_excel_taslak_marka
  ON public.excel_urun_taslaklari (marka)
  WHERE marka IS NOT NULL AND marka <> '';

-- ═══════════════════════════════════════════════════════════════════
-- RLS (Satır Bazlı Güvenlik) — YALNIZCA SİTE YÖNETİCİLERİ
-- ═══════════════════════════════════════════════════════════════════
ALTER TABLE public.excel_import_partileri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.excel_urun_taslaklari ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage excel_import_partileri" ON public.excel_import_partileri;
CREATE POLICY "Admins manage excel_import_partileri"
  ON public.excel_import_partileri
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage excel_urun_taslaklari" ON public.excel_urun_taslaklari;
CREATE POLICY "Admins manage excel_urun_taslaklari"
  ON public.excel_urun_taslaklari
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

-- ═══════════════════════════════════════════════════════════════════
-- 3) TEK SORGUDA ÖZET RPC (Sıfır N+1, Minimum Supabase Egress)
-- ═══════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.get_excel_import_summary(p_parti_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_counts JSONB;
  v_partiler JSONB;
  v_draft_brands JSONB;
  v_existing_brands JSONB;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Yetkisiz erisim';
  END IF;

  SELECT jsonb_build_object(
    'beklemede', COUNT(*) FILTER (WHERE durum = 'beklemede'),
    'yayinlandi', COUNT(*) FILTER (WHERE durum = 'yayinlandi'),
    'yoksayildi', COUNT(*) FILTER (WHERE durum = 'yoksayildi'),
    'hepsi', COUNT(*)
  )
  INTO v_counts
  FROM public.excel_urun_taslaklari
  WHERE p_parti_id IS NULL OR parti_id = p_parti_id;

  SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_partiler
  FROM (
    SELECT
      p.id,
      p.dosya_adi,
      p.tedarikci_adi,
      p.varsayilan_para_birimi,
      p.toplam_satir,
      p.created_at,
      COUNT(d.id) FILTER (WHERE d.durum = 'beklemede')::INT AS bekleyen_sayisi,
      COUNT(d.id) FILTER (WHERE d.durum = 'yayinlandi')::INT AS yayinlanan_sayisi
    FROM public.excel_import_partileri p
    LEFT JOIN public.excel_urun_taslaklari d ON d.parti_id = p.id
    GROUP BY p.id
    ORDER BY p.created_at DESC
    LIMIT 40
  ) t;

  SELECT COALESCE(jsonb_agg(m ORDER BY m), '[]'::jsonb)
  INTO v_draft_brands
  FROM (
    SELECT DISTINCT btrim(marka) AS m
    FROM public.excel_urun_taslaklari
    WHERE marka IS NOT NULL AND btrim(marka) <> ''
  ) s;

  SELECT COALESCE(jsonb_agg(m ORDER BY m), '[]'::jsonb)
  INTO v_existing_brands
  FROM (
    SELECT DISTINCT btrim(marka) AS m
    FROM public.urunler
    WHERE marka IS NOT NULL AND btrim(marka) <> ''
  ) u;

  RETURN jsonb_build_object(
    'counts', COALESCE(v_counts, '{"beklemede":0,"yayinlandi":0,"yoksayildi":0,"hepsi":0}'::jsonb),
    'partiler', v_partiler,
    'markalar', v_draft_brands,
    'existingBrands', v_existing_brands
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_excel_import_summary(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_excel_import_summary(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_excel_import_summary(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_excel_import_summary(UUID) TO service_role;
