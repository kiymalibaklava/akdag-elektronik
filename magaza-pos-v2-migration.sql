-- ═══════════════════════════════════════════════════════════════════
-- Akdağ Elektronik — Tablet Mağaza POS v2 Veritabanı Güncellemesi
-- %100 Geriye Dönük Uyumlu: Hiçbir eski kayıt/tablo silinmez!
-- Supabase SQL Editor'de tek seferlik çalıştırınız.
-- ═══════════════════════════════════════════════════════════════════

-- 1. magaza_satislari tablosuna POS v2 kolonlarını güvenle ekle
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS musteri_telefon TEXT;
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS bayi_id UUID;
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS fiyat_profili TEXT DEFAULT 'liste'; -- 'liste' | 'bayi' | 'sescim'
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS odeme_detay JSONB DEFAULT '[]'::jsonb; -- [{"tip":"nakit","tutar":5000},{"tip":"kart_pos","tutar":7500}]
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS nakit_alinan NUMERIC;
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS para_ustu NUMERIC;
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS iade_kalemler JSONB DEFAULT '[]'::jsonb; -- [{"urun_id":"...","ad":"...","adet":1,"birim_fiyat":1200,"tutar":1200,"tarih":"..."}]
ALTER TABLE magaza_satislari ADD COLUMN IF NOT EXISTS iade_toplam NUMERIC DEFAULT 0;

-- 2. Hızlı sorgulama ve raporlama indeksleri
CREATE INDEX IF NOT EXISTS idx_magaza_satislari_bayi_id
  ON magaza_satislari (bayi_id)
  WHERE bayi_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_magaza_satislari_odeme_tipi
  ON magaza_satislari (odeme_tipi);

CREATE INDEX IF NOT EXISTS idx_magaza_satislari_satis_no
  ON magaza_satislari (satis_no);

CREATE INDEX IF NOT EXISTS idx_urunler_raf_kodu
  ON urunler (raf_kodu)
  WHERE raf_kodu IS NOT NULL AND raf_kodu <> '';
