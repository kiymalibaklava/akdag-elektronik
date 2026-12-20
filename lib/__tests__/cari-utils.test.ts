import { describe, it, expect } from 'vitest'
import {
  buildCariFaturaHtml,
  buildCariListCsv,
  buildCariMutabakatHtml,
  buildCariStatementHtml,
  buildCariWhatsAppMessage,
  computeAgingBuckets,
  computeCurrencySummaries,
  computeRunningBalances,
  computeRunningBalancesByYear,
  extractFaturaBlkodu,
  formatBakiyeStatus,
  formatCariCurrency,
  formatIban,
  isCreditLimitExceeded,
  mapWolvoxCekDurumu,
  mapWolvoxCekTuru,
  mapWolvoxFaturaTuru,
  mapWolvoxIslemTuru,
  normalizePhoneForWhatsApp,
  normalizeProposalItemsForTransfer,
  summarizePurchasedProducts,
  toIstanbulDayInfo,
  type CariFaturaKalemRow,
  type CariHesapRow,
} from '../cari-utils'

describe('cari-utils', () => {
  it('extracts invoice BLKODU from integration keys', () => {
    expect(extractFaturaBlkodu('FTO_3289')).toBe(3289)
    expect(extractFaturaBlkodu('FTK_2642')).toBe(2642)
    expect(extractFaturaBlkodu('CEKSEN')).toBeNull()
    expect(extractFaturaBlkodu(null)).toBeNull()
  })

  it('maps Wolvox movement and invoice types properly', () => {
    expect(mapWolvoxIslemTuru(1, null, 1000, 0)).toBe('Devir')
    expect(mapWolvoxIslemTuru(3, null, 0, 500)).toBe('Nakit Tahsilat')
    expect(mapWolvoxIslemTuru(4, null, 0, 500)).toBe('Banka / Havale Tahsilatı')
    expect(mapWolvoxIslemTuru(9, 'FTO_100', 1000, 0)).toBe('Satış Faturası')
    expect(mapWolvoxIslemTuru(9, 'FTO_101', 0, 1000)).toBe('Alış Faturası')
    expect(mapWolvoxIslemTuru(7, 'CEKSEN', 0, 15000)).toBe('Müşteri Çeki (Alınan)')
    expect(mapWolvoxIslemTuru(7, 'CEKSEN', 15000, 0)).toBe('Çek İade / Ödeme')
    expect(mapWolvoxIslemTuru(8, 'CEKSEN', 5000, 0)).toBe('Verilen Senet')
    expect(mapWolvoxIslemTuru(8, 'CEKSEN', 0, 5000)).toBe('Müşteri Senedi (Alınan)')
    expect(mapWolvoxFaturaTuru(1)).toBe('Satış Faturası')
    expect(mapWolvoxFaturaTuru(5)).toBe('Alış Faturası')
    expect(mapWolvoxCekTuru(1)).toEqual({ label: 'Müşteri Çeki', yon: 'alinan' })
    expect(mapWolvoxCekTuru(4)).toEqual({ label: 'Verilen Senet', yon: 'verilen' })
    expect(mapWolvoxCekDurumu(41, 49000, 0)).toEqual({ label: 'Açık (Ödenecek)', acik_mi: true })
    expect(mapWolvoxCekDurumu(42, 0, 70000)).toEqual({ label: 'Ödendi', acik_mi: false })
  })

  it('computes multi-year running balances independently per year to prevent devir double counting', () => {
    const rows = [
      { yil: 2025, tarih: '2025-01-01T00:00:00Z', borc: 1000, alacak: 0, devir_mi: true, kaynak_blkodu: 1 },
      { yil: 2025, tarih: '2025-05-01T00:00:00Z', borc: 500, alacak: 0, devir_mi: false, kaynak_blkodu: 2 },
      { yil: 2026, tarih: '2026-01-01T00:00:00Z', borc: 1500, alacak: 0, devir_mi: true, kaynak_blkodu: 1 },
      { yil: 2026, tarih: '2026-02-01T00:00:00Z', borc: 0, alacak: 300, devir_mi: false, kaynak_blkodu: 2 },
    ]
    const out = computeRunningBalancesByYear(rows)
    expect(out.filter((r) => r.yil === 2026).map((r) => r.bakiye)).toEqual([1200, 1500])
    expect(out.filter((r) => r.yil === 2025).map((r) => r.bakiye)).toEqual([1500, 1000])
  })

  it('computes FIFO aging buckets accurately across overdue windows', () => {
    const ref = new Date('2026-12-20T00:00:00Z')
    const movements = [
      { tarih: '2026-08-01T00:00:00Z', vade_tarihi: '2026-08-01T00:00:00Z', borc: 1000, alacak: 0, kaynak_blkodu: 1 }, // >90 gün (kısmi kapanacak)
      { tarih: '2026-10-05T00:00:00Z', vade_tarihi: '2026-10-05T00:00:00Z', borc: 500, alacak: 0, kaynak_blkodu: 2 },  // 76 gün (61-90)
      { tarih: '2026-11-05T00:00:00Z', vade_tarihi: '2026-11-05T00:00:00Z', borc: 400, alacak: 0, kaynak_blkodu: 3 },  // 45 gün (31-60)
      { tarih: '2026-12-05T00:00:00Z', vade_tarihi: '2026-12-05T00:00:00Z', borc: 300, alacak: 0, kaynak_blkodu: 4 },  // 15 gün (0-30)
      { tarih: '2026-12-18T00:00:00Z', vade_tarihi: '2027-01-10T00:00:00Z', borc: 200, alacak: 0, kaynak_blkodu: 5 },  // vadesi gelmemiş
      { tarih: '2026-09-01T00:00:00Z', vade_tarihi: '2026-09-01T00:00:00Z', borc: 0, alacak: 600, kaynak_blkodu: 6 },  // FIFO ödeme
    ]
    const aging = computeAgingBuckets(movements, ref)
    expect(aging.toplamAcik).toBe(1800)
    expect(aging.gun_90_plus).toBe(400)
    expect(aging.gun_61_90).toBe(500)
    expect(aging.gun_31_60).toBe(400)
    expect(aging.gun_0_30).toBe(300)
    expect(aging.vadesiGelmemis).toBe(200)
    expect(aging.vadesiGecmisToplam).toBe(1600)
    expect(aging.enEskiVade).toBe('2026-08-01')

    // Kapalı / alacaklı cari sıfır aging döner
    expect(
      computeAgingBuckets(
        [{ tarih: '2026-10-01T00:00:00Z', borc: 100, alacak: 500 }],
        ref
      ).toplamAcik
    ).toBe(0)
  })

  it('computes running balances chronologically with devir first', () => {
    const rows = [
      { tarih: '2026-01-10T10:00:00Z', borc: 500, alacak: 0, devir_mi: false, kaynak_blkodu: 3 },
      { tarih: '2026-01-01T00:00:00Z', borc: 0, alacak: 200, devir_mi: false, kaynak_blkodu: 2 },
      { tarih: '2026-01-01T00:00:00Z', borc: 1000, alacak: 0, devir_mi: true, kaynak_blkodu: 1 },
    ]
    const asc = computeRunningBalances(rows, 'asc')
    expect(asc.map((r) => r.bakiye)).toEqual([1000, 800, 1300])

    const desc = computeRunningBalances(rows, 'desc')
    expect(desc.map((r) => r.bakiye)).toEqual([1300, 800, 1000])
  })

  it('formats balance status accurately', () => {
    expect(formatBakiyeStatus(2500).type).toBe('alacak')
    expect(formatBakiyeStatus(-1200).type).toBe('borc')
    expect(formatBakiyeStatus(-1200).absValue).toBe(1200)
    expect(formatBakiyeStatus(0).type).toBe('kapali')
  })

  it('summarizes purchased products by code and name', () => {
    const lines: CariFaturaKalemRow[] = [
      {
        id: '1', sirket_kodu: '22', yil: 2026, kaynak_blkodu: 1, fatura_blkodu: 10, cari_kodu: 'C1',
        fatura_no: 'SF1', fatura_turu: 'Satış Faturası', tarih: '2026-02-01T00:00:00Z',
        stok_kodu: 'SPK-1', urun_adi: 'Hoparlör 12"', miktar: 2, birim: 'ADET',
        birim_fiyat_tl: 5000, toplam_tl: 10000, kdvli_toplam_tl: 12000,
        birim_fiyat_doviz: 0, toplam_doviz: 0, doviz_birimi: 'TRY', kdv_orani: 20, iskonto_orani: 0,
      },
      {
        id: '2', sirket_kodu: '22', yil: 2026, kaynak_blkodu: 2, fatura_blkodu: 11, cari_kodu: 'C1',
        fatura_no: 'SF2', fatura_turu: 'Satış Faturası', tarih: '2026-05-01T00:00:00Z',
        stok_kodu: 'SPK-1', urun_adi: 'Hoparlör 12"', miktar: 3, birim: 'ADET',
        birim_fiyat_tl: 6000, toplam_tl: 18000, kdvli_toplam_tl: 18000,
        birim_fiyat_doviz: 0, toplam_doviz: 0, doviz_birimi: 'TRY', kdv_orani: 0, iskonto_orani: 0,
      },
    ]
    const summary = summarizePurchasedProducts(lines)
    expect(summary).toHaveLength(1)
    expect(summary[0].toplam_miktar).toBe(5)
    expect(summary[0].toplam_tl).toBe(30000)
    expect(summary[0].ortalama_birim_tl).toBe(6000)
    expect(summary[0].belge_sayisi).toBe(2)
    expect(summary[0].son_tarih).toBe('2026-05-01T00:00:00Z')
  })

  it('normalizes Turkish WhatsApp phone numbers and builds messages', () => {
    expect(normalizePhoneForWhatsApp('0532 123 45 67')).toBe('905321234567')
    expect(normalizePhoneForWhatsApp('5321234567')).toBe('905321234567')
    const msg = buildCariWhatsAppMessage({
      unvan: 'Test Firma',
      bakiye: 1500,
      yil: 2026,
      toplamBorc: 5000,
      toplamAlacak: 3500,
    })
    expect(msg).toContain('Test Firma')
    expect(msg).toContain('1.500,00 ₺')
  })

  it('protects printable HTML and CSV against XSS / formula injection', () => {
    const cari: CariHesapRow = {
      id: '1', sirket_kodu: '22', sirket_adi: 'Akdağ Elektronik', cari_kodu: 'C1',
      unvan: '=cmd|test <script>alert(1)</script>', yetkili: null, grubu: null, ara_grubu: null,
      alt_grubu: null, ozel_kod: null, telefon1: null, telefon2: null, cep_telefonu: null,
      email: null, vergi_dairesi: null, vergi_no: null, tc_kimlik_no: null, il: null, ilce: null,
      adres: null, para_birimi: 'TRY', aktif: true, riskli: false, risk_notu: null, uyari_metni: null,
      aktif_yil: 2026, aktif_borc: 100, aktif_alacak: 0, aktif_bakiye: 100,
      toplam_satis_tl: 100, toplam_alis_tl: 0, fatura_sayisi: 1, hareket_sayisi: 1,
      son_islem_tarihi: null, son_fatura_tarihi: null, kayit_tarihi: null, senkron_tarihi: new Date().toISOString(),
    }
    const html = buildCariStatementHtml({ cari, yilLabel: '2026', hareketler: [], logoUrl: 'https://akdag.test/logo.png' })
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('https://akdag.test/logo.png')

    const mutabakatHtml = buildCariMutabakatHtml({ cari, donemTarihi: '20.12.2026', logoUrl: 'https://akdag.test/logo.png' })
    expect(mutabakatHtml).not.toContain('<script>alert(1)</script>')
    expect(mutabakatHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(mutabakatHtml).toContain('https://akdag.test/logo.png')
    expect(mutabakatHtml).toContain('MUTABIKIZ')

    const faturaHtml = buildCariFaturaHtml({
      cari,
      logoUrl: 'https://akdag.test/logo.png',
      fatura: {
        id: 'f1', sirket_kodu: '22', yil: 2026, kaynak_blkodu: 1, cari_kodu: 'C1',
        fatura_no: 'SF-100', tarih: '2026-12-20T00:00:00Z', vade_tarihi: null,
        fatura_durumu_kodu: 1, fatura_turu: 'Satış Faturası',
        ara_toplam: 1000, iskonto_toplam: 0, kdv_toplam: 200, genel_toplam: 1200,
        doviz_toplam: 0, doviz_birimi: 'TRY', aciklama: '<script>x()</script>',
        kalemler: [],
      },
    })
    expect(faturaHtml).toContain('https://akdag.test/logo.png')
    expect(faturaHtml).toContain('SF-100')
    expect(faturaHtml).not.toContain('<script>x()</script>')

    const csv = buildCariListCsv([cari])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain(`"'=cmd|test`)
    expect(csv).toContain('Vadesi Geçmiş (TL)')
    expect(csv).toContain('Açık Çek/Senet (TL)')
  })

  it('normalizes proposal items for cari transfer and separates catalog vs manual items', () => {
    const res = normalizeProposalItemsForTransfer({
      ara_toplam: 15000,
      kdv: 3000,
      genel_toplam: 18000,
      kur_usd: 50,
      kur_eur: 55,
      urunler: [
        {
          id: '21b92141-027a-4746-8628-b66d30374600',
          ad: 'Mikser',
          kod: 'MX-1',
          miktar: 2,
          fiyat_doviz: 100,
          para_birimi: 'USD',
          tutar_tl: 10000,
        },
        {
          id: 'manual-171000',
          ad: 'Montaj İşçiliği',
          kod: 'SERVİS',
          miktar: 1,
          fiyat_doviz: 5000,
          para_birimi: 'TRY',
          tutar_tl: 5000,
        },
      ],
    })
    expect(res.kdvOrani).toBe(20)
    expect(res.genelToplam).toBe(18000)
    expect(res.items[0].is_catalog).toBe(true)
    expect(res.items[0].urun_id).toBe('21b92141-027a-4746-8628-b66d30374600')
    expect(res.items[0].birim_fiyat_tl).toBe(5000)
    expect(res.items[0].kdvli_toplam_tl).toBe(12000)
    expect(res.items[1].is_catalog).toBe(false)
    expect(res.items[1].urun_id).toBeNull()
    expect(res.items[1].kdvli_toplam_tl).toBe(6000)
  })

  it('formats multi-currency amounts and computes EUR/USD summaries accurately', () => {
    expect(formatCariCurrency(1234.5, 'EUR')).toBe('€1.234,50')
    expect(formatCariCurrency(99.9, 'USD')).toBe('$99,90')
    expect(formatCariCurrency(500, 'TRY')).toBe('500,00 ₺')
    const cur = computeCurrencySummaries([
      { doviz_birimi: 'EUR', doviz_borc: 1000, doviz_alacak: 0 },
      { doviz_birimi: 'EUR', doviz_borc: 0, doviz_alacak: 350.25 },
      { doviz_birimi: 'USD', doviz_borc: 200, doviz_alacak: 0 },
      { doviz_birimi: 'TRY', doviz_borc: 5000, doviz_alacak: 0 },
    ])
    expect(cur.EUR).toEqual({ borc: 1000, alacak: 350.25, bakiye: 649.75 })
    expect(cur.USD).toEqual({ borc: 200, alacak: 0, bakiye: 200 })
    expect(cur.TRY).toBeUndefined()
  })

  it('normalizes Wolvox UTC 21:00 midnight dates to Europe/Istanbul (+3) day in aging', () => {
    // Wolvox saves 2026-11-23 00:00 TRT as 2026-11-22T21:00:00.000Z
    expect(toIstanbulDayInfo(new Date('2026-11-22T21:00:00.000Z')).isoDate).toBe('2026-11-23')
    // When reference time is 2026-11-23 12:00 TRT (09:00Z), a due date of 2026-11-22T21:00:00.000Z is DUE TODAY (not overdue!)
    const agingToday = computeAgingBuckets(
      [{ tarih: '2026-11-22T21:00:00.000Z', vade_tarihi: '2026-11-22T21:00:00.000Z', borc: 500, alacak: 0 }],
      new Date('2026-11-23T09:00:00.000Z')
    )
    expect(agingToday.enEskiVade).toBe('2026-11-23')
    expect(agingToday.vadesiGelmemis).toBe(500)
    expect(agingToday.vadesiGecmisToplam).toBe(0)
  })

  it('detects exceeded credit limits and formats Turkish IBAN cleanly', () => {
    expect(isCreditLimitExceeded({ aktif_bakiye: 50000, kredi_limiti: 0 })).toBe(false)
    expect(isCreditLimitExceeded({ aktif_bakiye: 40000, kredi_limiti: 50000 })).toBe(false)
    expect(isCreditLimitExceeded({ aktif_bakiye: 50001, kredi_limiti: 50000 })).toBe(true)
    expect(formatIban('tr120001000200030004000506')).toBe('TR12 0001 0002 0003 0004 0005 06')
    expect(formatIban('')).toBe('')
  })
})
