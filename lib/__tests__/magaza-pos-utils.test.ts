import { describe, it, expect } from 'vitest'
import {
  resolveProductPriceForProfile,
  calculateCartLine,
  calculateCartTotals,
  validateSplitPayments,
  calculateCashChange,
  calculateInstallmentTable,
  normalizeTurkeyWhatsAppPhone,
  buildPosWhatsAppMessage,
  buildWhatsAppUrl,
  buildSalesCsv,
  computeZReportSummary,
  getRemainingRefundableQty,
  escapeHtml,
  computeSayimSummary,
  buildSayimReportHtml,
  type MagazaProduct,
  type MagazaSatisRow,
  type SayimCatalogItem,
} from '../magaza-pos-utils'

const sampleProduct: MagazaProduct = {
  id: 'prod-1',
  ad: 'RCF ART 912-A Aktif Hoparlör',
  marka: 'RCF',
  kategori: 'Hoparlör',
  slug: 'rcf-art-912-a',
  model_kodu: 'ART912A',
  barkod: 'AKD-123456',
  raf_kodu: 'A-1',
  stok_adedi: 12,
  stok_durumu: 'Stokta',
  kritik_stok: 3,
  fiyat: 1000,
  bayi_fiyati: 800,
  para_birimi: 'EUR',
  liste_fiyat_tl: 40000,
  bayi_fiyat_tl: 32000,
  bayi_ozel_fiyat_tl: 29500,
  sescim: {
    mode: 'ortak',
    sescim_stok: 12,
    sescim_fiyat_tl: 38500,
  },
}

describe('magaza-pos-utils', () => {
  describe('resolveProductPriceForProfile', () => {
    it('returns liste price for liste profile', () => {
      expect(resolveProductPriceForProfile(sampleProduct, 'liste')).toBe(40000)
    })

    it('prefers bayi_ozel_fiyat_tl over bayi_fiyat_tl for bayi profile', () => {
      expect(resolveProductPriceForProfile(sampleProduct, 'bayi')).toBe(29500)
      const withoutCustom = { ...sampleProduct, bayi_ozel_fiyat_tl: null }
      expect(resolveProductPriceForProfile(withoutCustom, 'bayi')).toBe(32000)
      const withoutBayi = { ...sampleProduct, bayi_ozel_fiyat_tl: null, bayi_fiyat_tl: null }
      expect(resolveProductPriceForProfile(withoutBayi, 'bayi')).toBe(40000)
    })

    it('returns sescim price with fallback to liste price', () => {
      expect(resolveProductPriceForProfile(sampleProduct, 'sescim')).toBe(38500)
      const withoutSescim = { ...sampleProduct, sescim: undefined }
      expect(resolveProductPriceForProfile(withoutSescim, 'sescim')).toBe(40000)
    })
  })

  describe('calculateCartLine & calculateCartTotals', () => {
    it('calculates line discount in TL and clamps to gross total', () => {
      const line = calculateCartLine({
        adet: 2,
        birimFiyatTl: 1500,
        satirIndirimTip: 'tl',
        satirIndirimDeger: 400,
      })
      expect(line.brutToplam).toBe(3000)
      expect(line.satirIskonto).toBe(400)
      expect(line.netSatirToplam).toBe(2600)
      expect(line.efektifBirimFiyat).toBe(1300)

      const clamped = calculateCartLine({
        adet: 1,
        birimFiyatTl: 500,
        satirIndirimTip: 'tl',
        satirIndirimDeger: 9999,
      })
      expect(clamped.satirIskonto).toBe(500)
      expect(clamped.netSatirToplam).toBe(0)
    })

    it('calculates line discount in percent and clamps to 100%', () => {
      const line = calculateCartLine({
        adet: 3,
        birimFiyatTl: 1000,
        satirIndirimTip: 'yuzde',
        satirIndirimDeger: 10,
      })
      expect(line.brutToplam).toBe(3000)
      expect(line.satirIskonto).toBe(300)
      expect(line.netSatirToplam).toBe(2700)

      const over100 = calculateCartLine({
        adet: 2,
        birimFiyatTl: 1000,
        satirIndirimTip: 'yuzde',
        satirIndirimDeger: 150,
      })
      expect(over100.satirIskonto).toBe(2000)
      expect(over100.netSatirToplam).toBe(0)
    })

    it('computes cart totals, global discount clamping, and 20% KDV split', () => {
      const totals = calculateCartTotals(
        [
          { adet: 2, birimFiyatTl: 1000, satirIndirimTip: 'yuzde', satirIndirimDeger: 10 }, // net 1800
          { adet: 1, birimFiyatTl: 600 }, // net 600
        ],
        400
      )
      expect(totals.brutAraToplam).toBe(2600)
      expect(totals.satirIskontoToplam).toBe(200)
      expect(totals.araToplam).toBe(2400)
      expect(totals.genelIskonto).toBe(400)
      expect(totals.toplamIskonto).toBe(600)
      expect(totals.genelToplam).toBe(2000)
      expect(totals.kdvHaric).toBe(1666.67)
      expect(totals.kdvTutari).toBe(333.33)
    })
  })

  describe('validateSplitPayments', () => {
    it('validates matching split payments and strips zero rows', () => {
      const res = validateSplitPayments(5000, [
        { tip: 'nakit', tutar: 2000 },
        { tip: 'kart_pos', tutar: 3000 },
        { tip: 'havale', tutar: 0 },
      ])
      expect(res.valid).toBe(true)
      expect(res.paidTotal).toBe(5000)
      expect(res.remaining).toBe(0)
      expect(res.cleanParts).toHaveLength(2)
    })

    it('rejects missing or excess split totals', () => {
      const missing = validateSplitPayments(5000, [{ tip: 'nakit', tutar: 4200 }])
      expect(missing.valid).toBe(false)
      expect(missing.remaining).toBe(800)
      expect(missing.error).toContain('eksik')

      const excess = validateSplitPayments(5000, [
        { tip: 'nakit', tutar: 3000 },
        { tip: 'kart_pos', tutar: 2500 },
      ])
      expect(excess.valid).toBe(false)
      expect(excess.remaining).toBe(-500)
      expect(excess.error).toContain('fazla')
    })

    it('rejects empty parts when target > 0', () => {
      const empty = validateSplitPayments(1000, [])
      expect(empty.valid).toBe(false)
      expect(empty.error).toBeTruthy()
    })
  })

  describe('calculateCashChange', () => {
    it('computes exact, overpaid change, and underpaid missing amounts', () => {
      expect(calculateCashChange(1250, 0)).toEqual({ valid: true, change: 0, missing: 0 })
      expect(calculateCashChange(1250, 1250)).toEqual({ valid: true, change: 0, missing: 0 })
      expect(calculateCashChange(1250, 1500)).toEqual({ valid: true, change: 250, missing: 0 })
      expect(calculateCashChange(1250, 1000)).toEqual({ valid: false, change: 0, missing: 250 })
    })
  })

  describe('calculateInstallmentTable', () => {
    it('returns 1, 2, 3, 6 installment tiers with valid monthly & total values', () => {
      const rows = calculateInstallmentTable(10000)
      expect(rows.map((r) => r.taksit)).toEqual([1, 2, 3, 6])
      expect(rows[0]).toEqual({ taksit: 1, komisyonOrani: 0, aylik: 10000, toplam: 10000 })
      expect(rows[3].toplam).toBeGreaterThan(10000)
      expect(rows[3].aylik * 6).toBeGreaterThanOrEqual(rows[3].toplam)
      expect(calculateInstallmentTable(0)).toEqual([])
    })
  })

  describe('WhatsApp helpers', () => {
    it('normalizes Turkish phone numbers to 905XXXXXXXXX', () => {
      expect(normalizeTurkeyWhatsAppPhone('0532 123 45 67')).toBe('905321234567')
      expect(normalizeTurkeyWhatsAppPhone('5321234567')).toBe('905321234567')
      expect(normalizeTurkeyWhatsAppPhone('+90 (532) 123-45-67')).toBe('905321234567')
      expect(normalizeTurkeyWhatsAppPhone('')).toBe('')
    })

    it('builds satis and teklif WhatsApp messages and URLs', () => {
      const satisMsg = buildPosWhatsAppMessage({
        tip: 'satis',
        belgeNo: 'MGZ-20261210-1234',
        musteriAdi: 'Ahmet Bey',
        kalemler: [{ ad: 'Mikrofon', adet: 2, birim_fiyat: 1500, satir_toplam: 3000 }],
        toplamTutar: 2800,
        iskonto: 200,
        odemeTipi: 'karma',
        odemeDetay: [
          { tip: 'nakit', tutar: 1000 },
          { tip: 'kart_pos', tutar: 1800 },
        ],
      })
      expect(satisMsg).toContain('MGZ-20261210-1234')
      expect(satisMsg).toContain('Ahmet Bey')
      expect(satisMsg).toContain('Nakit:')
      expect(satisMsg).toContain('Kart (POS):')

      const teklifMsg = buildPosWhatsAppMessage({
        tip: 'teklif',
        belgeNo: 'TKL-2026-001',
        kalemler: [{ ad: 'Hoparlör', adet: 1, birim_fiyat: 10000 }],
        toplamTutar: 10000,
        teklifUrl: 'https://www.akdagelektronik.com/teklif/abc',
      })
      expect(teklifMsg).toContain('TKL-2026-001')
      expect(teklifMsg).toContain('https://www.akdagelektronik.com/teklif/abc')

      const url = buildWhatsAppUrl('0532 111 22 33', 'Merhaba')
      expect(url).toBe('https://wa.me/905321112233?text=Merhaba')
      expect(buildWhatsAppUrl(null, 'Test')).toBe('https://wa.me/?text=Test')
    })
  })

  describe('buildSalesCsv', () => {
    it('adds UTF-8 BOM and neutralizes CSV formula injection payloads', () => {
      const maliciousSale: MagazaSatisRow = {
        id: 's-1',
        satis_no: 'MGZ-1',
        musteri_adi: '=CMD("calc")',
        musteri_telefon: '+905321112233',
        odeme_tipi: 'nakit',
        kalemler: [{ urun_id: 'u1', ad: 'Mikrofon "Pro"', adet: 1, birim_fiyat: 500, satir_toplam: 500 }],
        ara_toplam: 500,
        iskonto: 0,
        toplam_tutar: 500,
        durum: 'tamamlandi',
        notlar: '@SUM(A1:A2)',
        created_at: '2026-12-10T10:00:00.000Z',
      }

      const csv = buildSalesCsv([maliciousSale])
      expect(csv.startsWith('\uFEFF')).toBe(true)
      expect(csv).toContain(`"'=CMD(""calc"")"`)
      expect(csv).toContain(`"'+905321112233"`)
      expect(csv).toContain(`"'@SUM(A1:A2)"`)
      expect(csv).toContain(`"1x Mikrofon ""Pro"""`)
    })
  })

  describe('computeZReportSummary & getRemainingRefundableQty', () => {
    const sales: MagazaSatisRow[] = [
      {
        id: '1',
        satis_no: 'MGZ-1',
        musteri_adi: 'Ali',
        odeme_tipi: 'karma',
        odeme_detay: [
          { tip: 'nakit', tutar: 2000 },
          { tip: 'kart_pos', tutar: 2000 },
        ],
        kalemler: [
          { urun_id: 'p1', ad: 'Kablo 10m', adet: 4, birim_fiyat: 1000, satir_toplam: 4000 },
        ],
        iade_kalemler: [
          {
            urun_id: 'p1',
            ad: 'Kablo 10m',
            adet: 1,
            birim_fiyat: 1000,
            tutar: 1000,
            tarih: '2026-12-10T12:00:00Z',
          },
        ],
        iade_toplam: 1000,
        ara_toplam: 4000,
        iskonto: 0,
        toplam_tutar: 4000,
        durum: 'kismi_iade',
        notlar: null,
        created_at: '2026-12-10T10:00:00Z',
      },
      {
        id: '2',
        satis_no: 'MGZ-2',
        musteri_adi: 'Veli',
        odeme_tipi: 'havale',
        kalemler: [
          { urun_id: 'p2', ad: 'Mikser', adet: 1, birim_fiyat: 5000, satir_toplam: 5000 },
        ],
        ara_toplam: 5500,
        iskonto: 500,
        toplam_tutar: 5000,
        durum: 'tamamlandi',
        notlar: null,
        created_at: '2026-12-10T11:00:00Z',
      },
      {
        id: '3',
        satis_no: 'MGZ-3',
        musteri_adi: 'İptal Müşteri',
        odeme_tipi: 'nakit',
        kalemler: [
          { urun_id: 'p3', ad: 'Stand', adet: 2, birim_fiyat: 500, satir_toplam: 1000 },
        ],
        ara_toplam: 1000,
        iskonto: 0,
        toplam_tutar: 1000,
        durum: 'iptal',
        notlar: null,
        created_at: '2026-12-10T12:00:00Z',
      },
    ]

    it('accurately aggregates net totals, proportional split payment refunds, cancellations, and top products', () => {
      const z = computeZReportSummary(sales)
      expect(z.count).toBe(2)
      expect(z.cancelledCount).toBe(1)
      expect(z.partialRefundCount).toBe(1)
      expect(z.grossTotal).toBe(9000)
      expect(z.totalDiscount).toBe(500)
      expect(z.refundTotal).toBe(2000) // 1000 partial + 1000 cancelled
      expect(z.netTotal).toBe(8000) // 3000 net + 5000 net
      // Proportional split on sale 1 (3000/4000 = 0.75): 1500 nakit + 1500 kart_pos
      expect(z.nakit).toBe(1500)
      expect(z.kart_pos).toBe(1500)
      expect(z.havale).toBe(5000)
      expect(z.cari).toBe(0)
      expect(z.topProducts[0]).toEqual({ ad: 'Mikser', adet: 1, ciro: 5000 })
      expect(z.topProducts[1]).toEqual({ ad: 'Kablo 10m', adet: 3, ciro: 3000 })
    })

    it('computes remaining refundable quantity accurately', () => {
      expect(getRemainingRefundableQty(sales[0], sales[0].kalemler[0])).toBe(3)
      expect(getRemainingRefundableQty(sales[1], sales[1].kalemler[0])).toBe(1)
    })
  })

  describe('escapeHtml', () => {
    it('escapes HTML special characters', () => {
      expect(escapeHtml(`<script>alert("x&y'z")</script>`)).toBe(
        '&lt;script&gt;alert(&quot;x&amp;y&#039;z&quot;)&lt;/script&gt;'
      )
    })
  })

  describe('year-end sayim helpers', () => {
    const catalog: SayimCatalogItem[] = [
      { id: '1', ad: 'Hoparlör A', marka: 'RCF', kategori: 'Ses', model_kodu: 'A', barkod: '111', raf_kodu: 'R1', stok_adedi: 5, liste_fiyat_tl: 1000 },
      { id: '2', ad: 'Mikser B', marka: 'Midas', kategori: 'Ses', model_kodu: 'B', barkod: null, raf_kodu: null, stok_adedi: 3, liste_fiyat_tl: 2000 },
      { id: '3', ad: 'Kablo C', marka: 'Klotz', kategori: 'Kablo', model_kodu: 'C', barkod: '333', raf_kodu: 'R2', stok_adedi: 4, liste_fiyat_tl: 500 },
      { id: '4', ad: 'Stand D', marka: null, kategori: 'Stand', model_kodu: null, barkod: null, raf_kodu: null, stok_adedi: 2, liste_fiyat_tl: 300 },
      { id: '5', ad: 'Stoksuz E', marka: null, kategori: 'Stand', model_kodu: null, barkod: null, raf_kodu: null, stok_adedi: 0, liste_fiyat_tl: 100 },
    ]

    it('computes excess, missing/fire, equal, uncounted in-stock items and TL value impact', () => {
      const s = computeSayimSummary(catalog, {
        '1': 7, // +2 * 1000 = +2000
        '2': 1, // -2 * 2000 = -4000
        '3': 4, // 0
      })
      expect(s.toplamUrun).toBe(5)
      expect(s.sayilanUrun).toBe(3)
      expect(s.esitUrun).toBe(1)
      expect(s.fazlaUrun).toBe(1)
      expect(s.eksikUrun).toBe(1)
      expect(s.fazlaAdet).toBe(2)
      expect(s.eksikAdet).toBe(2)
      expect(s.netAdetFark).toBe(0)
      expect(s.fazlaDegerTl).toBe(2000)
      expect(s.eksikDegerTl).toBe(4000)
      expect(s.netDegerFarkTl).toBe(-2000)
      // Item 4 has stock 2 and is uncounted; item 5 has stock 0 so excluded
      expect(s.sayilmayanStokluUrun).toBe(1)
    })

    it('builds XSS-safe printable sayim HTML with logo', () => {
      const s = computeSayimSummary(catalog, { '1': 7 })
      const html = buildSayimReportHtml({
        title: 'Yıl Sonu Sayım <script>x()</script>',
        summary: s,
        diffRows: [
          { ad: 'Hoparlör <b>A</b>', marka: 'RCF', barkod: '111', raf_kodu: 'R1', sistem: 5, sayilan: 7, fark: 2, degerFarkTl: 2000 },
        ],
        uncountedStockRows: [{ ad: 'Mikser B', marka: 'Midas', barkod: null, sistem: 3 }],
        logoUrl: 'https://akdag.test/logo.png',
      })
      expect(html).toContain('https://akdag.test/logo.png')
      expect(html).not.toContain('<script>x()</script>')
      expect(html).toContain('&lt;b&gt;A&lt;/b&gt;')
      expect(html).toContain('Sayım Farkı Olan Ürünler')
    })
  })
})
