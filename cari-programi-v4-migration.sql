-- ═══════════════════════════════════════════════════════════════════
-- Akdağ Elektronik — Cari Programı V4 Kolon Eklentisi (Idempotent)
-- Mevcut verileri, e-ticaret tablolarını ve Sescim'i kesinlikle etkilemez.
-- Çalıştırılmadan önce de tüm API ve ekranlar güvenli fallback ile çalışır.
-- ═══════════════════════════════════════════════════════════════════

ALTER TABLE public.cari_hesaplar
  ADD COLUMN IF NOT EXISTS kredi_limiti NUMERIC(15,2) NOT NULL DEFAULT 0;

ALTER TABLE public.cari_hesaplar
  ADD COLUMN IF NOT EXISTS vade_gun INT NOT NULL DEFAULT 0;

ALTER TABLE public.cari_hesaplar
  ADD COLUMN IF NOT EXISTS sabit_iskonto NUMERIC(6,2) NOT NULL DEFAULT 0;

ALTER TABLE public.cari_hesaplar
  ADD COLUMN IF NOT EXISTS banka_adi TEXT;

ALTER TABLE public.cari_hesaplar
  ADD COLUMN IF NOT EXISTS iban TEXT;

CREATE INDEX IF NOT EXISTS idx_cari_hesaplar_kredi_limit
  ON public.cari_hesaplar (sirket_kodu, kredi_limiti)
  WHERE kredi_limiti > 0;
