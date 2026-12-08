-- ═══════════════════════════════════════════════════════════════════
-- Akdağ Elektronik — Barkod Sistemi, Tablet Mağaza POS & Ortak Stok
-- Supabase SQL Editor'de çalıştırınız.
-- ═══════════════════════════════════════════════════════════════════

-- 1. urunler tablosuna barkod ve raf_kodu alanlarını ekle
ALTER TABLE urunler ADD COLUMN IF NOT EXISTS barkod TEXT;
ALTER TABLE urunler ADD COLUMN IF NOT EXISTS raf_kodu TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_urunler_barkod_unique
  ON urunler (barkod)
  WHERE barkod IS NOT NULL AND barkod <> '';

CREATE INDEX IF NOT EXISTS idx_urunler_model_kodu
  ON urunler (model_kodu)
  WHERE model_kodu IS NOT NULL AND model_kodu <> '';

-- 2. Tüm kanalların (Mağaza Elden, Mal Kabul, Sayım, Akdağ B2B, Sescim Online) ortak stok hareket defteri
CREATE TABLE IF NOT EXISTS stok_hareketleri (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  urun_id UUID NOT NULL REFERENCES urunler(id) ON DELETE CASCADE,
  eski_stok INT,
  degisim INT NOT NULL,
  yeni_stok INT NOT NULL,
  kaynak TEXT NOT NULL, -- 'magaza_elden' | 'mal_kabul' | 'sayim' | 'akdag_b2b' | 'sescim_online' | 'iade_iptal'
  referans_no TEXT,
  aciklama TEXT,
  yapan_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stok_hareketleri_urun_id ON stok_hareketleri (urun_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stok_hareketleri_created_at ON stok_hareketleri (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stok_hareketleri_kaynak ON stok_hareketleri (kaynak);

-- 3. Mağaza Elden Satışlar (Tablet POS) tablosu
CREATE TABLE IF NOT EXISTS magaza_satislari (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  satis_no TEXT UNIQUE NOT NULL,
  kalemler JSONB NOT NULL,
  ara_toplam NUMERIC NOT NULL DEFAULT 0,
  iskonto NUMERIC NOT NULL DEFAULT 0,
  toplam_tutar NUMERIC NOT NULL DEFAULT 0,
  odeme_tipi TEXT NOT NULL DEFAULT 'nakit', -- 'nakit' | 'kart_pos' | 'havale' | 'cari'
  musteri_adi TEXT,
  notlar TEXT,
  durum TEXT NOT NULL DEFAULT 'tamamlandi', -- 'tamamlandi' | 'iptal'
  personel_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_magaza_satislari_created_at ON magaza_satislari (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_magaza_satislari_durum ON magaza_satislari (durum);

-- 4. RLS Politikaları (Yalnızca service_role veya site_admins erişebilir)
ALTER TABLE stok_hareketleri ENABLE ROW LEVEL SECURITY;
ALTER TABLE magaza_satislari ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage stok_hareketleri" ON stok_hareketleri;
CREATE POLICY "Admins manage stok_hareketleri" ON stok_hareketleri
  FOR ALL USING (
    EXISTS (SELECT 1 FROM site_admins WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Admins manage magaza_satislari" ON magaza_satislari;
CREATE POLICY "Admins manage magaza_satislari" ON magaza_satislari
  FOR ALL USING (
    EXISTS (SELECT 1 FROM site_admins WHERE user_id = auth.uid())
  );

-- 5. Atomik Stok Değişim Fonksiyonu (Yarış durumu korumalı — SELECT ... FOR UPDATE)
CREATE OR REPLACE FUNCTION apply_stock_change(
  p_urun_id UUID,
  p_delta INT,
  p_kaynak TEXT,
  p_referans_no TEXT DEFAULT NULL,
  p_aciklama TEXT DEFAULT NULL,
  p_user_id UUID DEFAULT NULL
)
RETURNS TABLE (
  eski_stok INT,
  yeni_stok INT,
  yeni_durum TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_eski INT;
  v_durum TEXT;
  v_yeni INT;
  v_yeni_durum TEXT;
BEGIN
  SELECT stok_adedi, stok_durumu
    INTO v_eski, v_durum
    FROM urunler
   WHERE id = p_urun_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ürün bulunamadı: %', p_urun_id;
  END IF;

  v_yeni := GREATEST(0, COALESCE(v_eski, 0) + p_delta);

  IF v_durum = 'siparise_gore' THEN
    v_yeni_durum := 'siparise_gore';
  ELSIF v_yeni <= 0 THEN
    v_yeni_durum := 'tukendi';
  ELSE
    v_yeni_durum := 'stokta';
  END IF;

  UPDATE urunler
     SET stok_adedi = v_yeni,
         stok_durumu = v_yeni_durum,
         updated_at = now()
   WHERE id = p_urun_id;

  INSERT INTO stok_hareketleri (
    urun_id, eski_stok, degisim, yeni_stok, kaynak, referans_no, aciklama, yapan_user_id
  ) VALUES (
    p_urun_id, COALESCE(v_eski, 0), p_delta, v_yeni, p_kaynak, p_referans_no, p_aciklama, p_user_id
  );

  RETURN QUERY SELECT COALESCE(v_eski, 0), v_yeni, v_yeni_durum;
END;
$$;
