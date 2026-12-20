-- ═══════════════════════════════════════════════════════════════════
-- Akdağ Elektronik — Özel Cari Programı Veritabanı Şeması (V3)
-- Tamamen izole 8 tablo: Mevcut urunler, bayiler, siparisler, sepet,
-- teklifler ve cari_hareketler şemalarına KESİNLİKLE dokunulmaz.
-- Güvenlik: RLS ile yalnızca site_admins tablosundaki yöneticiler erişir.
-- Hem sıfır kurulum hem mevcut kurulum için tamamen idempotent'tir.
-- ═══════════════════════════════════════════════════════════════════

-- 1) CARİ HESAPLAR (Firma & Kişi Kartları + Aktif Yıl Bakiyeleri)
CREATE TABLE IF NOT EXISTS public.cari_hesaplar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sirket_kodu TEXT NOT NULL,                    -- '22' (Akdağ Elektronik) | 'AKDAGR' (Akdağ Resmi)
  sirket_adi TEXT NOT NULL DEFAULT 'Akdağ Elektronik',
  cari_kodu TEXT NOT NULL,
  unvan TEXT NOT NULL,
  yetkili TEXT,
  grubu TEXT,
  ara_grubu TEXT,
  alt_grubu TEXT,
  ozel_kod TEXT,
  telefon1 TEXT,
  telefon2 TEXT,
  cep_telefonu TEXT,
  email TEXT,
  vergi_dairesi TEXT,
  vergi_no TEXT,
  tc_kimlik_no TEXT,
  il TEXT,
  ilce TEXT,
  adres TEXT,
  para_birimi TEXT NOT NULL DEFAULT 'TRY',
  aktif BOOLEAN NOT NULL DEFAULT true,
  riskli BOOLEAN NOT NULL DEFAULT false,
  risk_notu TEXT,
  uyari_metni TEXT,
  aktif_yil INT NOT NULL DEFAULT 2026,
  aktif_borc NUMERIC(15,2) NOT NULL DEFAULT 0,   -- Aktif yıl toplam borç (bize borçlandığı)
  aktif_alacak NUMERIC(15,2) NOT NULL DEFAULT 0, -- Aktif yıl toplam alacak (tahsilat / bize fatura)
  aktif_bakiye NUMERIC(15,2) NOT NULL DEFAULT 0, -- > 0 Alacağımız, < 0 Borcumuz
  vadesi_gecmis_tutar NUMERIC(15,2) NOT NULL DEFAULT 0, -- Aktif yıl FIFO vadesi geçmiş alacak
  en_eski_acik_vade DATE,                               -- En eski açık/gecikmiş borç vadesi
  acik_cek_senet_tutar NUMERIC(15,2) NOT NULL DEFAULT 0,-- Aktif yıl açık çek/senet toplamı
  acik_cek_senet_sayisi INT NOT NULL DEFAULT 0,
  toplam_satis_tl NUMERIC(15,2) NOT NULL DEFAULT 0,
  toplam_alis_tl NUMERIC(15,2) NOT NULL DEFAULT 0,
  fatura_sayisi INT NOT NULL DEFAULT 0,
  hareket_sayisi INT NOT NULL DEFAULT 0,
  son_islem_tarihi TIMESTAMPTZ,
  son_fatura_tarihi TIMESTAMPTZ,
  kayit_tarihi TIMESTAMPTZ,
  kaynak TEXT NOT NULL DEFAULT 'wolvox',        -- 'wolvox' | 'web'
  senkron_tarihi TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sirket_kodu, cari_kodu)
);

CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_sirket ON public.cari_hesaplar (sirket_kodu);
CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_bakiye ON public.cari_hesaplar (sirket_kodu, aktif_bakiye DESC);
CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_unvan ON public.cari_hesaplar (sirket_kodu, unvan);
CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_son_islem ON public.cari_hesaplar (sirket_kodu, son_islem_tarihi DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_il ON public.cari_hesaplar (sirket_kodu, il);
CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_grubu ON public.cari_hesaplar (sirket_kodu, grubu);
CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_vade ON public.cari_hesaplar (sirket_kodu, vadesi_gecmis_tutar DESC);

-- Mevcut kurulumlara V2 kolonlarını güvenle ekle
ALTER TABLE public.cari_hesaplar ADD COLUMN IF NOT EXISTS vadesi_gecmis_tutar NUMERIC(15,2) NOT NULL DEFAULT 0;
ALTER TABLE public.cari_hesaplar ADD COLUMN IF NOT EXISTS en_eski_acik_vade DATE;
ALTER TABLE public.cari_hesaplar ADD COLUMN IF NOT EXISTS acik_cek_senet_tutar NUMERIC(15,2) NOT NULL DEFAULT 0;
ALTER TABLE public.cari_hesaplar ADD COLUMN IF NOT EXISTS acik_cek_senet_sayisi INT NOT NULL DEFAULT 0;
ALTER TABLE public.cari_hesaplar ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'wolvox';

-- 2) CARİ EKSTRE HAREKETLERİ (Tüm Yıllar)
CREATE TABLE IF NOT EXISTS public.cari_ekstre_hareketleri (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sirket_kodu TEXT NOT NULL,
  yil INT NOT NULL,
  kaynak_blkodu INT NOT NULL,
  cari_kodu TEXT NOT NULL,
  tarih TIMESTAMPTZ NOT NULL,
  vade_tarihi TIMESTAMPTZ,
  evrak_no TEXT,
  islem_turu_kodu INT,
  islem_turu TEXT NOT NULL,
  aciklama TEXT,
  odeme_kanali TEXT,                            -- Kasa / Banka adı
  borc NUMERIC(15,2) NOT NULL DEFAULT 0,
  alacak NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_borc NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_alacak NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_birimi TEXT NOT NULL DEFAULT 'TRY',
  doviz_kuru NUMERIC(12,4),
  entegrasyon TEXT,
  fatura_blkodu INT,                            -- 'FTO_3289' -> 3289
  devir_mi BOOLEAN NOT NULL DEFAULT false,
  kaynak TEXT NOT NULL DEFAULT 'wolvox',        -- 'wolvox' | 'web_teklif' | 'web_manuel'
  teklif_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sirket_kodu, yil, kaynak_blkodu)
);

ALTER TABLE public.cari_ekstre_hareketleri ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'wolvox';
ALTER TABLE public.cari_ekstre_hareketleri ADD COLUMN IF NOT EXISTS teklif_id UUID;

CREATE INDEX IF NOT EXISTS idx_cari_ekstre_lookup ON public.cari_ekstre_hareketleri (sirket_kodu, cari_kodu, yil, tarih DESC);
CREATE INDEX IF NOT EXISTS idx_cari_ekstre_fatura ON public.cari_ekstre_hareketleri (sirket_kodu, yil, fatura_blkodu) WHERE fatura_blkodu IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cari_ekstre_tarih ON public.cari_ekstre_hareketleri (sirket_kodu, tarih DESC);

-- 3) CARİ FATURALAR (Alış / Satış / İade Belgeleri)
CREATE TABLE IF NOT EXISTS public.cari_faturalar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sirket_kodu TEXT NOT NULL,
  yil INT NOT NULL,
  kaynak_blkodu INT NOT NULL,
  cari_kodu TEXT NOT NULL,
  fatura_no TEXT,
  tarih TIMESTAMPTZ NOT NULL,
  vade_tarihi TIMESTAMPTZ,
  fatura_durumu_kodu INT,
  fatura_turu TEXT NOT NULL,                    -- 'Satış Faturası' | 'Alış Faturası' | 'Satış İade' | 'Alış İade' | ...
  ara_toplam NUMERIC(15,2) NOT NULL DEFAULT 0,
  iskonto_toplam NUMERIC(15,2) NOT NULL DEFAULT 0,
  kdv_toplam NUMERIC(15,2) NOT NULL DEFAULT 0,
  genel_toplam NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_toplam NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_birimi TEXT NOT NULL DEFAULT 'TRY',
  aciklama TEXT,
  kaynak TEXT NOT NULL DEFAULT 'wolvox',        -- 'wolvox' | 'web_teklif'
  teklif_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sirket_kodu, yil, kaynak_blkodu)
);

ALTER TABLE public.cari_faturalar ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'wolvox';
ALTER TABLE public.cari_faturalar ADD COLUMN IF NOT EXISTS teklif_id UUID;

CREATE INDEX IF NOT EXISTS idx_cari_faturalar_lookup ON public.cari_faturalar (sirket_kodu, cari_kodu, yil, tarih DESC);
CREATE INDEX IF NOT EXISTS idx_cari_faturalar_no ON public.cari_faturalar (sirket_kodu, fatura_no);

-- 4) CARİ FATURA KALEMLERİ (Aldığı / Sattığı Tüm Ürünler)
CREATE TABLE IF NOT EXISTS public.cari_fatura_kalemleri (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sirket_kodu TEXT NOT NULL,
  yil INT NOT NULL,
  kaynak_blkodu INT NOT NULL,
  fatura_blkodu INT NOT NULL,
  cari_kodu TEXT NOT NULL,
  fatura_no TEXT,
  fatura_turu TEXT NOT NULL,
  tarih TIMESTAMPTZ NOT NULL,
  stok_kodu TEXT,
  urun_adi TEXT NOT NULL,
  miktar NUMERIC(15,3) NOT NULL DEFAULT 0,
  birim TEXT,
  birim_fiyat_tl NUMERIC(15,2) NOT NULL DEFAULT 0,
  toplam_tl NUMERIC(15,2) NOT NULL DEFAULT 0,
  kdvli_toplam_tl NUMERIC(15,2) NOT NULL DEFAULT 0,
  birim_fiyat_doviz NUMERIC(15,2) NOT NULL DEFAULT 0,
  toplam_doviz NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_birimi TEXT NOT NULL DEFAULT 'TRY',
  kdv_orani NUMERIC(6,2) NOT NULL DEFAULT 0,
  iskonto_orani NUMERIC(6,2) NOT NULL DEFAULT 0,
  kaynak TEXT NOT NULL DEFAULT 'wolvox',        -- 'wolvox' | 'web_teklif'
  urun_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sirket_kodu, yil, kaynak_blkodu)
);

ALTER TABLE public.cari_fatura_kalemleri ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'wolvox';
ALTER TABLE public.cari_fatura_kalemleri ADD COLUMN IF NOT EXISTS urun_id UUID;

CREATE INDEX IF NOT EXISTS idx_cari_kalemler_cari ON public.cari_fatura_kalemleri (sirket_kodu, cari_kodu, yil, tarih DESC);
CREATE INDEX IF NOT EXISTS idx_cari_kalemler_fatura ON public.cari_fatura_kalemleri (sirket_kodu, yil, fatura_blkodu);
CREATE INDEX IF NOT EXISTS idx_cari_kalemler_urun ON public.cari_fatura_kalemleri (sirket_kodu, urun_adi);
CREATE INDEX IF NOT EXISTS idx_cari_kalemler_stok ON public.cari_fatura_kalemleri (sirket_kodu, stok_kodu);

-- 5) ADMİN TAKİP NOTLARI & ÖDEME SÖZÜ HATIRLATICILARI (Senkronizasyonda korunur)
CREATE TABLE IF NOT EXISTS public.cari_takip_notlari (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sirket_kodu TEXT NOT NULL,
  cari_kodu TEXT NOT NULL,
  cari_unvan TEXT,
  not_metni TEXT NOT NULL,
  hatirlatma_tarihi DATE,
  oncelik TEXT NOT NULL DEFAULT 'normal',       -- 'dusuk' | 'normal' | 'yuksek'
  tamamlandi BOOLEAN NOT NULL DEFAULT false,
  olusturan_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cari_notlar_cari ON public.cari_takip_notlari (sirket_kodu, cari_kodu, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cari_notlar_hatirlatma ON public.cari_takip_notlari (tamamlandi, hatirlatma_tarihi ASC NULLS LAST);

-- 6) CANLI SENKRONİZASYON DURUMU
CREATE TABLE IF NOT EXISTS public.cari_senkron_durumu (
  sirket_kodu TEXT PRIMARY KEY,
  sirket_adi TEXT NOT NULL,
  aktif_yil INT NOT NULL DEFAULT 2026,
  son_senkron_tarihi TIMESTAMPTZ,
  son_durum TEXT NOT NULL DEFAULT 'bekliyor',   -- 'basarili' | 'hata' | 'calisiyor' | 'bekliyor'
  son_mesaj TEXT,
  cari_sayisi INT NOT NULL DEFAULT 0,
  hareket_sayisi INT NOT NULL DEFAULT 0,
  fatura_sayisi INT NOT NULL DEFAULT 0,
  kalem_sayisi INT NOT NULL DEFAULT 0,
  cek_senet_sayisi INT NOT NULL DEFAULT 0,
  sure_ms INT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.cari_senkron_durumu ADD COLUMN IF NOT EXISTS cek_senet_sayisi INT NOT NULL DEFAULT 0;

-- 7) ÇEK & SENET TAKİBİ (Tüm Yıllar)
CREATE TABLE IF NOT EXISTS public.cari_cek_senet (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sirket_kodu TEXT NOT NULL,
  yil INT NOT NULL,
  kaynak_blkodu INT NOT NULL,
  cari_kodu TEXT NOT NULL,
  evrak_no TEXT,
  evrak_turu_kodu INT,
  evrak_turu TEXT NOT NULL,
  yon TEXT NOT NULL DEFAULT 'alinan',           -- 'alinan' | 'verilen'
  evrak_durumu_kodu INT,
  evrak_durumu TEXT NOT NULL,
  acik_mi BOOLEAN NOT NULL DEFAULT true,
  tarih TIMESTAMPTZ,
  vade_tarihi TIMESTAMPTZ,
  odeme_tarihi TIMESTAMPTZ,
  tutar NUMERIC(15,2) NOT NULL DEFAULT 0,
  odenen_tutar NUMERIC(15,2) NOT NULL DEFAULT 0,
  kalan_tutar NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_tutari NUMERIC(15,2) NOT NULL DEFAULT 0,
  doviz_birimi TEXT NOT NULL DEFAULT 'TRY',
  banka_adi TEXT,
  banka_subesi TEXT,
  kasa_adi TEXT,
  borclu_unvan TEXT,
  notlar TEXT,
  protesto_oldu BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sirket_kodu, yil, kaynak_blkodu)
);

CREATE INDEX IF NOT EXISTS idx_cari_cek_senet_vade ON public.cari_cek_senet (sirket_kodu, yil, vade_tarihi ASC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_cari_cek_senet_cari ON public.cari_cek_senet (sirket_kodu, cari_kodu, yil);
CREATE INDEX IF NOT EXISTS idx_cari_cek_senet_acik ON public.cari_cek_senet (sirket_kodu, yil, acik_mi);

-- 8) TEKLİF -> CARİ AKTARIM KAYIT DEFTERİ (Çift aktarım kilidi & stok iade)
CREATE TABLE IF NOT EXISTS public.cari_teklif_aktarimlari (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teklif_id UUID NOT NULL UNIQUE,
  teklif_no TEXT,
  sirket_kodu TEXT NOT NULL,
  yil INT NOT NULL,
  cari_kodu TEXT NOT NULL,
  cari_unvan TEXT,
  fatura_blkodu INT NOT NULL,
  hareket_blkodu INT NOT NULL,
  pesin_hareket_blkodu INT,
  toplam_tutar NUMERIC(15,2) NOT NULL DEFAULT 0,
  pesin_odeme_tutar NUMERIC(15,2) NOT NULL DEFAULT 0,
  stok_dusuldu BOOLEAN NOT NULL DEFAULT false,
  dusulen_stoklar JSONB NOT NULL DEFAULT '[]'::jsonb,
  olusturan_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cari_teklif_aktarim_cari ON public.cari_teklif_aktarimlari (sirket_kodu, cari_kodu);
CREATE INDEX IF NOT EXISTS idx_cari_teklif_aktarim_teklif ON public.cari_teklif_aktarimlari (teklif_id);

-- ═══════════════════════════════════════════════════════════════════
-- RLS (Satır Bazlı Güvenlik) — YALNIZCA SİTE YÖNETİCİLERİ ERİŞEBİLİR
-- ═══════════════════════════════════════════════════════════════════
ALTER TABLE public.cari_hesaplar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cari_ekstre_hareketleri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cari_faturalar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cari_fatura_kalemleri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cari_takip_notlari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cari_senkron_durumu ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cari_cek_senet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cari_teklif_aktarimlari ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage cari_hesaplar" ON public.cari_hesaplar;
CREATE POLICY "Admins manage cari_hesaplar" ON public.cari_hesaplar
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage cari_ekstre_hareketleri" ON public.cari_ekstre_hareketleri;
CREATE POLICY "Admins manage cari_ekstre_hareketleri" ON public.cari_ekstre_hareketleri
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage cari_faturalar" ON public.cari_faturalar;
CREATE POLICY "Admins manage cari_faturalar" ON public.cari_faturalar
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage cari_fatura_kalemleri" ON public.cari_fatura_kalemleri;
CREATE POLICY "Admins manage cari_fatura_kalemleri" ON public.cari_fatura_kalemleri
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage cari_takip_notlari" ON public.cari_takip_notlari;
CREATE POLICY "Admins manage cari_takip_notlari" ON public.cari_takip_notlari
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage cari_senkron_durumu" ON public.cari_senkron_durumu;
CREATE POLICY "Admins manage cari_senkron_durumu" ON public.cari_senkron_durumu
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage cari_cek_senet" ON public.cari_cek_senet;
CREATE POLICY "Admins manage cari_cek_senet" ON public.cari_cek_senet
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage cari_teklif_aktarimlari" ON public.cari_teklif_aktarimlari;
CREATE POLICY "Admins manage cari_teklif_aktarimlari" ON public.cari_teklif_aktarimlari
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.site_admins WHERE user_id = auth.uid()));
