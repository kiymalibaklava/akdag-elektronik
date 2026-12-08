import { z } from 'zod'

export const siparisUrunSchema = z.object({
  urun_id: z.string().uuid().optional(),
  ad: z.string().min(1).max(500),
  adet: z.number().int().min(1).max(999),
  fiyat: z.number().min(0).max(100_000_000),
  fotograf: z.string().max(2000).optional(),
})

export const siparisOlusturSchema = z.object({
  user_id: z.string().uuid().nullable().optional(),
  bayi_id: z.string().uuid().nullable().optional(),
  urunler: z.array(siparisUrunSchema).min(1).max(100),
  toplam_tutar: z.number().min(0).max(50_000_000),
  ad_soyad: z.string().max(200).optional().nullable(),
  email: z.string().email().max(320),
  telefon: z.string().max(50).optional().nullable(),
  notlar: z.string().max(2000).optional().nullable(),
  odeme_tipi: z.string().max(50).optional().nullable(),
  teslimat_tipi: z.enum(['kargo', 'depo']).optional().default('kargo'),
  bayi_adi: z.string().max(200).optional().nullable(),
  is_bayi: z.boolean().optional(),
  fatura_tipi: z.enum(['bireysel', 'kurumsal']).optional().default('bireysel'),
  firma_unvani: z.string().max(300).optional().nullable(),
  vergi_dairesi: z.string().max(100).optional().nullable(),
  vergi_no: z.string().max(50).optional().nullable(),
  teslimat_adresi: z.string().max(2000).optional().nullable(),
})

export const paytrTokenSchema = z.object({
  siparis_no: z.string().min(4).max(64),
  tutar: z.number().min(0.01).max(50_000_000),
  ad_soyad: z.string().min(1).max(200),
  email: z.string().email().max(320),
  telefon: z.string().max(50).optional().nullable(),
  urunler: z
    .array(
      z.object({
        ad: z.string().min(1).max(500),
        fiyat: z.number().min(0),
        adet: z.number().int().min(1).max(999),
      })
    )
    .min(1)
    .max(100),
})

export const bayiDavetSchema = z.object({
  email: z.string().email().max(320),
  firma_adi: z.string().min(1).max(200),
  yetkili_adi: z.string().min(1).max(200).optional().nullable(),
  sehir: z.string().max(100).optional().nullable(),
  telefon: z.string().max(50).optional().nullable(),
})

export const bayiBasvuruSchema = z.object({
  firma_adi: z.string().trim().min(2, 'Firma adı en az 2 karakter olmalıdır').max(200),
  yetkili_adi: z.string().trim().min(2, 'Yetkili adı en az 2 karakter olmalıdır').max(200),
  vergi_dairesi: z.string().trim().min(2, 'Vergi dairesi zorunludur').max(120),
  vergi_no: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => /^\d{10,11}$/.test(v), 'Vergi No 10 haneli (veya şahıs şirketi için TCKN 11 haneli) olmalıdır'),
  telefon: z.string().trim().min(10, 'Geçerli bir telefon numarası giriniz').max(30),
  email: z.string().trim().email('Geçerli bir e-posta adresi giriniz').max(320),
  sehir: z.string().trim().min(2, 'Şehir zorunludur').max(100),
  mesaj: z.string().trim().max(2000).optional().default(''),
})

export const sifreSifirlaSchema = z.object({
  email: z.string().email().max(320),
})

export const iletisimSchema = z.object({
  ad: z.string().min(1).max(120),
  soyad: z.string().max(120).optional().nullable(),
  telefon: z.string().max(50).optional().nullable(),
  email: z.string().email().max(320),
  konu: z.string().max(200).optional().nullable(),
  mesaj: z.string().min(1).max(8000),
})
