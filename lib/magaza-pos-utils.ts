/**
 * Akdağ Elektronik — Tablet Mağaza Asistanı & POS v2
 * Merkezi tipler, hesaplama motoru, parçalı ödeme, taksit, WhatsApp, CSV ve sesli geri bildirim yardımcıları.
 */

export type OdemeTipi = 'nakit' | 'kart_pos' | 'havale' | 'cari' | 'karma'
export type TekilOdemeTipi = 'nakit' | 'kart_pos' | 'havale' | 'cari'
export type FiyatProfili = 'liste' | 'bayi' | 'sescim'
export type TarihAraligiPreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom'

export interface OdemeParca {
  tip: TekilOdemeTipi
  tutar: number
}

export interface MagazaProduct {
  id: string
  ad: string
  marka: string | null
  kategori: string | null
  alt_kategori?: string | null
  aciklama?: string | null
  slug: string | null
  model_kodu: string | null
  barkod: string | null
  raf_kodu: string | null
  fotograflar?: string[] | null
  stok_adedi: number
  stok_durumu: string | null
  kritik_stok?: number | null
  fiyat: number | null
  bayi_fiyati: number | null
  para_birimi: string
  bayi_para_birimi?: string | null
  liste_fiyat_tl: number | null
  bayi_fiyat_tl: number | null
  bayi_ozel_fiyat_tl?: number | null
  price_warning?: string | null
  sescim?: {
    mode: 'ortak' | 'ozel'
    sescim_stok: number | null
    sescim_fiyat_tl?: number | null
  }
}

export interface MagazaBayi {
  id: string
  firma_adi: string
  yetkili_adi: string | null
  telefon: string | null
  sehir: string | null
  onaylandi?: boolean
}

export interface PosCartItem {
  key: string // katalog için product.id, özel kalem için custom-...
  isCustom: boolean
  product?: MagazaProduct
  ad: string
  marka?: string | null
  barkod?: string | null
  adet: number
  listeFiyatTl: number
  birimFiyatTl: number
  satirIndirimTip?: 'tl' | 'yuzde'
  satirIndirimDeger?: number
}

export interface ParkedCart {
  id: string
  etiket: string
  createdAt: string
  fiyatProfili: FiyatProfili
  selectedBayi: MagazaBayi | null
  musteriAdi: string
  musteriTelefon: string
  satisNotu: string
  indirimTl: string
  items: PosCartItem[]
}

export interface MagazaSatisKalem {
  urun_id: string | null
  is_custom?: boolean
  ad: string
  marka?: string | null
  barkod?: string | null
  adet: number
  liste_fiyat?: number
  birim_fiyat: number
  satir_iskonto?: number
  satir_toplam: number
}

export interface IadeKalemKaydi {
  urun_id: string | null
  is_custom?: boolean
  ad: string
  adet: number
  birim_fiyat: number
  tutar: number
  tarih: string
  neden?: string | null
}

export interface MagazaSatisRow {
  id: string
  satis_no: string
  musteri_adi: string | null
  musteri_telefon?: string | null
  bayi_id?: string | null
  fiyat_profili?: FiyatProfili | null
  odeme_tipi: OdemeTipi
  odeme_detay?: OdemeParca[] | null
  nakit_alinan?: number | null
  para_ustu?: number | null
  kalemler: MagazaSatisKalem[]
  iade_kalemler?: IadeKalemKaydi[] | null
  iade_toplam?: number | null
  ara_toplam: number
  iskonto: number
  toplam_tutar: number
  durum: 'tamamlandi' | 'kismi_iade' | 'iptal'
  notlar: string | null
  created_at: string
}

export interface ZReportSummary {
  count: number
  cancelledCount: number
  partialRefundCount: number
  grossTotal: number
  totalDiscount: number
  refundTotal: number
  netTotal: number
  nakit: number
  kart_pos: number
  havale: number
  cari: number
  topProducts: Array<{
    ad: string
    adet: number
    ciro: number
  }>
}

export interface StokHareketRow {
  id: string
  urun_id: string
  urun_ad: string
  urun_marka: string | null
  urun_barkod: string | null
  degisim: number
  eski_stok: number
  yeni_stok: number
  kaynak: string
  referans_no: string | null
  aciklama: string | null
  created_at: string
}

export interface LabelQueueItem {
  product: MagazaProduct
  copies: number
}

export const ODEME_LABELS: Record<OdemeTipi, string> = {
  nakit: 'Nakit',
  kart_pos: 'Kart (POS)',
  havale: 'Havale / EFT',
  cari: 'Cari Hesap',
  karma: 'Parçalı Ödeme',
}

export const FIYAT_PROFILI_LABELS: Record<FiyatProfili, string> = {
  liste: 'Liste Fiyatı',
  bayi: 'Bayi Fiyatı',
  sescim: 'Sescim Fiyatı',
}

export const KAYNAK_LABELS: Record<string, { label: string; color: string }> = {
  magaza_elden: { label: 'Mağaza Elden', color: 'bg-red-500/15 text-red-500 border-red-500/30' },
  mal_kabul: { label: 'Mal Kabul', color: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  sayim: { label: 'Raf Sayımı', color: 'bg-sky-500/15 text-sky-500 border-sky-500/30' },
  akdag_b2b: { label: 'Akdağ B2B', color: 'bg-purple-500/15 text-purple-500 border-purple-500/30' },
  sescim_online: { label: 'Sescim Online', color: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  iade_iptal: { label: 'İade / İptal', color: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30' },
  manuel_duzeltme: { label: 'Manuel', color: 'bg-white/5 text-white/70 border-white/15' },
}

export function formatTl(n: number | null | undefined): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(Math.round(n || 0)) + ' ₺'
}

export function formatTlExact(n: number | null | undefined): string {
  return (
    new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      Number(n || 0)
    ) + ' ₺'
  )
}

/**
 * Seçilen fiyat profiline göre ürünün TL birim fiyatını döndürür.
 */
export function resolveProductPriceForProfile(product: MagazaProduct, profil: FiyatProfili): number {
  if (profil === 'bayi') {
    const bayiPrice = product.bayi_ozel_fiyat_tl ?? product.bayi_fiyat_tl ?? product.liste_fiyat_tl ?? 0
    return Math.round(Math.max(0, Number(bayiPrice) || 0))
  }
  if (profil === 'sescim') {
    const sescimPrice = product.sescim?.sescim_fiyat_tl ?? product.liste_fiyat_tl ?? 0
    return Math.round(Math.max(0, Number(sescimPrice) || 0))
  }
  return Math.round(Math.max(0, Number(product.liste_fiyat_tl) || 0))
}

/**
 * Tek satırın efektif birim fiyatını, satır indirimini ve toplamını hesaplar.
 */
export function calculateCartLine(item: {
  adet: number
  birimFiyatTl: number
  satirIndirimTip?: 'tl' | 'yuzde'
  satirIndirimDeger?: number
}): {
  brutToplam: number
  satirIskonto: number
  netSatirToplam: number
  efektifBirimFiyat: number
} {
  const qty = Math.max(1, Math.trunc(Number(item.adet) || 1))
  const unit = Math.max(0, Number(item.birimFiyatTl) || 0)
  const brutToplam = Math.round(qty * unit)

  const rawDisc = Math.max(0, Number(item.satirIndirimDeger) || 0)
  let satirIskonto = 0
  if (rawDisc > 0) {
    if (item.satirIndirimTip === 'yuzde') {
      const clampedPct = Math.min(100, rawDisc)
      satirIskonto = Math.round((brutToplam * clampedPct) / 100)
    } else {
      satirIskonto = Math.min(brutToplam, Math.round(rawDisc))
    }
  }

  const netSatirToplam = Math.max(0, brutToplam - satirIskonto)
  const efektifBirimFiyat = qty > 0 ? Math.round((netSatirToplam / qty) * 100) / 100 : unit

  return { brutToplam, satirIskonto, netSatirToplam, efektifBirimFiyat }
}

/**
 * Tüm sepetin ara toplam, satır iskontoları, genel iskonto, KDV ve genel toplamını hesaplar.
 */
export function calculateCartTotals(
  items: Array<{
    adet: number
    birimFiyatTl: number
    satirIndirimTip?: 'tl' | 'yuzde'
    satirIndirimDeger?: number
  }>,
  globalDiscountTl: number,
  kdvOrani = 0.2
): {
  brutAraToplam: number
  satirIskontoToplam: number
  araToplam: number
  genelIskonto: number
  toplamIskonto: number
  genelToplam: number
  kdvHaric: number
  kdvTutari: number
} {
  let brutAraToplam = 0
  let satirIskontoToplam = 0
  let araToplam = 0

  for (const item of items) {
    const line = calculateCartLine(item)
    brutAraToplam += line.brutToplam
    satirIskontoToplam += line.satirIskonto
    araToplam += line.netSatirToplam
  }

  const genelIskonto = Math.min(araToplam, Math.max(0, Math.round(Number(globalDiscountTl) || 0)))
  const toplamIskonto = satirIskontoToplam + genelIskonto
  const genelToplam = Math.max(0, araToplam - genelIskonto)
  const kdvHaric = Math.round((genelToplam / (1 + kdvOrani)) * 100) / 100
  const kdvTutari = Math.round((genelToplam - kdvHaric) * 100) / 100

  return {
    brutAraToplam,
    satirIskontoToplam,
    araToplam,
    genelIskonto,
    toplamIskonto,
    genelToplam,
    kdvHaric,
    kdvTutari,
  }
}

/**
 * Parçalı ödeme satırlarını doğrular.
 */
export function validateSplitPayments(
  expectedTotal: number,
  parts: OdemeParca[]
): {
  valid: boolean
  paidTotal: number
  remaining: number
  cleanParts: OdemeParca[]
  error?: string
} {
  const cleanParts = (parts || [])
    .map((p) => ({
      tip: p.tip,
      tutar: Math.max(0, Math.round(Number(p.tutar) || 0)),
    }))
    .filter((p) => p.tutar > 0)

  const paidTotal = cleanParts.reduce((s, p) => s + p.tutar, 0)
  const target = Math.max(0, Math.round(expectedTotal))
  const remaining = target - paidTotal

  if (target > 0 && cleanParts.length === 0) {
    return {
      valid: false,
      paidTotal: 0,
      remaining: target,
      cleanParts: [],
      error: 'En az bir ödeme tutarı giriniz.',
    }
  }

  if (Math.abs(remaining) > 1) {
    return {
      valid: false,
      paidTotal,
      remaining,
      cleanParts,
      error:
        remaining > 0
          ? `Ödeme tutarı ${formatTl(remaining)} eksik.`
          : `Ödeme tutarı ${formatTl(Math.abs(remaining))} fazla.`,
    }
  }

  return { valid: true, paidTotal, remaining: 0, cleanParts }
}

/**
 * Nakit ödeme için para üstü hesaplar.
 */
export function calculateCashChange(dueAmount: number, receivedAmount: number): {
  valid: boolean
  change: number
  missing: number
} {
  const due = Math.max(0, Math.round(Number(dueAmount) || 0))
  const received = Math.max(0, Math.round(Number(receivedAmount) || 0))
  if (received === 0) return { valid: true, change: 0, missing: 0 }
  if (received < due) return { valid: false, change: 0, missing: due - received }
  return { valid: true, change: received - due, missing: 0 }
}

/**
 * Showroom & POS hızlı taksit tablosu (BDDK / mağaza standart 2-3-6 taksit).
 */
export function calculateInstallmentTable(
  totalTl: number
): Array<{ taksit: number; komisyonOrani: number; aylik: number; toplam: number }> {
  const base = Math.max(0, Math.round(Number(totalTl) || 0))
  if (base <= 0) return []

  const tiers = [
    { taksit: 1, komisyonOrani: 0 },
    { taksit: 2, komisyonOrani: 4.5 },
    { taksit: 3, komisyonOrani: 6.5 },
    { taksit: 6, komisyonOrani: 13.5 },
  ]

  return tiers.map(({ taksit, komisyonOrani }) => {
    const toplam = Math.ceil(base * (1 + komisyonOrani / 100))
    const aylik = Math.ceil(toplam / taksit)
    return { taksit, komisyonOrani, aylik, toplam }
  })
}

/**
 * Telefon numarasını Türkiye WhatsApp formatına (905XXXXXXXXX) çevirir.
 */
export function normalizeTurkeyWhatsAppPhone(phone?: string | null): string {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('90') && digits.length >= 12) return digits.slice(0, 12)
  if (digits.startsWith('0') && digits.length >= 11) return `9${digits.slice(0, 11)}`
  if (digits.length === 10 && digits.startsWith('5')) return `90${digits}`
  return digits
}

/**
 * Satış veya teklif için WhatsApp mesajı ve wa.me linki oluşturur.
 */
export function buildPosWhatsAppMessage(params: {
  tip: 'satis' | 'teklif'
  belgeNo: string
  musteriAdi?: string | null
  kalemler: Array<{ ad: string; adet: number; birim_fiyat: number; satir_toplam?: number }>
  toplamTutar: number
  iskonto?: number
  odemeTipi?: OdemeTipi
  odemeDetay?: OdemeParca[] | null
  teklifUrl?: string | null
}): string {
  const hitap = params.musteriAdi?.trim() ? `Sayın *${params.musteriAdi.trim()}*,` : 'Merhaba,'
  const lines = params.kalemler.map((k, idx) => {
    const lineTotal = k.satir_toplam ?? Math.round(k.adet * k.birim_fiyat)
    return `${idx + 1}. ${k.ad} (${k.adet} adet) — *${formatTl(lineTotal)}*`
  })

  if (params.tip === 'teklif') {
    return [
      hitap,
      '',
      `Akdağ Elektronik tarafından hazırlanan *${params.belgeNo}* numaralı fiyat teklifiniz aşağıdadır:`,
      '',
      ...lines,
      '',
      ...(params.iskonto && params.iskonto > 0 ? [`İndirim: -${formatTl(params.iskonto)}`] : []),
      `*Genel Toplam (KDV Dahil): ${formatTl(params.toplamTutar)}*`,
      ...(params.teklifUrl ? ['', `📄 Online Teklif & PDF: ${params.teklifUrl}`] : []),
      '',
      'Akdağ Elektronik — Ses & Işık Sistemleri | 0850 305 38 70',
    ].join('\n')
  }

  const odemeText =
    params.odemeTipi === 'karma' && params.odemeDetay && params.odemeDetay.length > 0
      ? params.odemeDetay.map((p) => `${ODEME_LABELS[p.tip]}: ${formatTl(p.tutar)}`).join(' + ')
      : params.odemeTipi
        ? ODEME_LABELS[params.odemeTipi]
        : 'Nakit'

  return [
    hitap,
    '',
    `Akdağ Elektronik mağaza alışverişiniz için teşekkür ederiz. Satış özetiniz:`,
    `🧾 *Fiş No:* ${params.belgeNo}`,
    '',
    ...lines,
    '',
    ...(params.iskonto && params.iskonto > 0 ? [`İndirim: -${formatTl(params.iskonto)}`] : []),
    `💰 *Ödenen Toplam:* ${formatTl(params.toplamTutar)} (${odemeText})`,
    '',
    'Ürünleriniz orijinal distribütör garantilidir. Destek için bu hattan bize dilediğiniz zaman ulaşabilirsiniz.',
    'Akdağ Elektronik — 0850 305 38 70',
  ].join('\n')
}

export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string {
  const cleanPhone = normalizeTurkeyWhatsAppPhone(phone)
  const encoded = encodeURIComponent(message)
  return cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`
}

/**
 * Satış listesini Excel uyumlu UTF-8 BOM CSV metnine çevirir (CSV formula injection korumalı).
 */
export function buildSalesCsv(sales: MagazaSatisRow[]): string {
  const escapeCell = (val: unknown): string => {
    let str = String(val ?? '')
    // Excel formül enjeksiyon koruması
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`
    }
    return `"${str.replace(/"/g, '""')}"`
  }

  const headers = [
    'Satış No',
    'Tarih',
    'Durum',
    'Müşteri',
    'Telefon',
    'Ödeme Tipi',
    'Ödeme Kırılımı',
    'Ürünler',
    'Ara Toplam (TL)',
    'İskonto (TL)',
    'İade (TL)',
    'Net Tutar (TL)',
    'Not',
  ]

  const rows = sales.map((s) => {
    const itemsText = (s.kalemler || []).map((k) => `${k.adet}x ${k.ad}`).join(' | ')
    const odemeKirim =
      s.odeme_detay && s.odeme_detay.length > 0
        ? s.odeme_detay.map((p) => `${ODEME_LABELS[p.tip]}:${p.tutar}`).join(' + ')
        : ODEME_LABELS[s.odeme_tipi] || s.odeme_tipi
    const iade = Number(s.iade_toplam || 0)
    const net = s.durum === 'iptal' ? 0 : Math.max(0, Number(s.toplam_tutar || 0) - iade)

    return [
      s.satis_no,
      new Date(s.created_at).toLocaleString('tr-TR'),
      s.durum === 'iptal' ? 'İptal' : s.durum === 'kismi_iade' ? 'Kısmi İade' : 'Tamamlandı',
      s.musteri_adi || 'Perakende Müşteri',
      s.musteri_telefon || '',
      ODEME_LABELS[s.odeme_tipi] || s.odeme_tipi,
      odemeKirim,
      itemsText,
      Math.round(Number(s.ara_toplam || 0)),
      Math.round(Number(s.iskonto || 0)),
      Math.round(iade),
      Math.round(net),
      s.notlar || '',
    ]
      .map(escapeCell)
      .join(';')
  })

  return '\uFEFF' + [headers.map(escapeCell).join(';'), ...rows].join('\r\n')
}

/**
 * Satış dizisinden kesin Z-Raporu özetini hesaplar (parçalı ödemeleri ve kısmi iadeleri doğru ayırır).
 */
export function computeZReportSummary(sales: MagazaSatisRow[]): ZReportSummary {
  const summary: ZReportSummary = {
    count: 0,
    cancelledCount: 0,
    partialRefundCount: 0,
    grossTotal: 0,
    totalDiscount: 0,
    refundTotal: 0,
    netTotal: 0,
    nakit: 0,
    kart_pos: 0,
    havale: 0,
    cari: 0,
    topProducts: [],
  }

  const productMap = new Map<string, { ad: string; adet: number; ciro: number }>()

  for (const s of sales || []) {
    if (s.durum === 'iptal') {
      summary.cancelledCount += 1
      summary.refundTotal += Number(s.toplam_tutar || 0)
      continue
    }

    const total = Number(s.toplam_tutar || 0)
    const iade = Number(s.iade_toplam || 0)
    const net = Math.max(0, total - iade)

    summary.count += 1
    if (s.durum === 'kismi_iade' || iade > 0) {
      summary.partialRefundCount += 1
    }
    summary.grossTotal += total
    summary.totalDiscount += Number(s.iskonto || 0)
    summary.refundTotal += iade
    summary.netTotal += net

    // Ödeme kırılımı (kısmi iade varsa oransal net düşülür)
    const ratio = total > 0 ? net / total : 1
    if (Array.isArray(s.odeme_detay) && s.odeme_detay.length > 0) {
      for (const p of s.odeme_detay) {
        const partNet = Math.round((Number(p.tutar) || 0) * ratio)
        if (p.tip === 'nakit') summary.nakit += partNet
        else if (p.tip === 'kart_pos') summary.kart_pos += partNet
        else if (p.tip === 'havale') summary.havale += partNet
        else if (p.tip === 'cari') summary.cari += partNet
      }
    } else {
      const roundedNet = Math.round(net)
      if (s.odeme_tipi === 'nakit') summary.nakit += roundedNet
      else if (s.odeme_tipi === 'kart_pos') summary.kart_pos += roundedNet
      else if (s.odeme_tipi === 'havale') summary.havale += roundedNet
      else if (s.odeme_tipi === 'cari') summary.cari += roundedNet
    }

    // Ürün bazlı satışlar (kısmi iade edilmiş adetleri düşerek)
    const refundedQtyByKey = new Map<string, number>()
    for (const r of s.iade_kalemler || []) {
      const k = r.urun_id || r.ad
      refundedQtyByKey.set(k, (refundedQtyByKey.get(k) || 0) + Number(r.adet || 0))
    }

    for (const item of s.kalemler || []) {
      const key = item.urun_id || item.ad
      const refundedQty = refundedQtyByKey.get(key) || 0
      const netQty = Math.max(0, Number(item.adet || 0) - refundedQty)
      if (netQty <= 0) continue

      const existing = productMap.get(item.ad) || { ad: item.ad, adet: 0, ciro: 0 }
      existing.adet += netQty
      existing.ciro += Math.round(netQty * Number(item.birim_fiyat || 0))
      productMap.set(item.ad, existing)
    }
  }

  summary.topProducts = Array.from(productMap.values())
    .sort((a, b) => b.ciro - a.ciro)
    .slice(0, 6)

  return summary
}

/**
 * Web Audio API ile sıfır bağımlılıklı POS bip sesi (barkod okuma / başarı / hata).
 */
export function playPosBeep(type: 'scan' | 'ok' | 'error' = 'scan'): void {
  if (typeof window === 'undefined') return
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)

    const now = ctx.currentTime
    if (type === 'error') {
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(220, now)
      osc.frequency.linearRampToValueAtTime(160, now + 0.18)
      gain.gain.setValueAtTime(0.12, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22)
      osc.start(now)
      osc.stop(now + 0.23)
    } else if (type === 'ok') {
      osc.type = 'sine'
      osc.frequency.setValueAtTime(880, now)
      osc.frequency.setValueAtTime(1174, now + 0.08)
      gain.gain.setValueAtTime(0.11, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2)
      osc.start(now)
      osc.stop(now + 0.21)
    } else {
      osc.type = 'sine'
      osc.frequency.setValueAtTime(1320, now)
      gain.gain.setValueAtTime(0.09, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09)
      osc.start(now)
      osc.stop(now + 0.1)
    }

    setTimeout(() => {
      ctx.close().catch(() => {})
    }, 350)
  } catch {
    // Ses izni yoksa sessizce geç
  }
}

/**
 * Kısmi iade için bir kalemin kalan iade edilebilir adedini döndürür.
 */
export function getRemainingRefundableQty(
  sale: MagazaSatisRow,
  kalem: MagazaSatisKalem
): number {
  const key = kalem.urun_id || kalem.ad
  const alreadyRefunded = (sale.iade_kalemler || [])
    .filter((r) => (r.urun_id || r.ad) === key)
    .reduce((sum, r) => sum + Number(r.adet || 0), 0)
  return Math.max(0, Number(kalem.adet || 0) - alreadyRefunded)
}

/**
 * HTML yazdırma pencereleri için XSS koruması.
 */
export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export interface SayimCatalogItem {
  id: string
  ad: string
  marka: string | null
  kategori: string | null
  alt_kategori?: string | null
  model_kodu: string | null
  barkod: string | null
  raf_kodu: string | null
  fotograflar?: string[] | null
  stok_adedi: number
  stok_durumu?: string | null
  kritik_stok?: number | null
  liste_fiyat_tl: number
}

export interface SayimSummary {
  toplamUrun: number
  sayilanUrun: number
  sayilmayanStokluUrun: number
  esitUrun: number
  fazlaUrun: number
  eksikUrun: number
  fazlaAdet: number
  eksikAdet: number
  netAdetFark: number
  fazlaDegerTl: number
  eksikDegerTl: number
  netDegerFarkTl: number
}

/**
 * Yıl sonu sayımında mevcut katalog ile sayılan adet haritasını karşılaştırarak
 * fazla, eksik/fire, eşit, sayılmayan stoklu ürünler ve TL değer etkisini hesaplar.
 */
export function computeSayimSummary(
  catalog: SayimCatalogItem[],
  countedMap: Record<string, number>
): SayimSummary {
  let sayilanUrun = 0
  let sayilmayanStokluUrun = 0
  let esitUrun = 0
  let fazlaUrun = 0
  let eksikUrun = 0
  let fazlaAdet = 0
  let eksikAdet = 0
  let fazlaDegerTl = 0
  let eksikDegerTl = 0

  for (const item of catalog) {
    const sysQty = Math.trunc(Number(item.stok_adedi ?? 0))
    const hasCount = Object.prototype.hasOwnProperty.call(countedMap, item.id)
    if (!hasCount) {
      if (sysQty > 0) sayilmayanStokluUrun += 1
      continue
    }

    const countedQty = Math.max(0, Math.trunc(Number(countedMap[item.id] ?? 0)))
    const diff = countedQty - sysQty
    const unitTl = Math.max(0, Number(item.liste_fiyat_tl || 0))
    sayilanUrun += 1

    if (diff === 0) {
      esitUrun += 1
    } else if (diff > 0) {
      fazlaUrun += 1
      fazlaAdet += diff
      fazlaDegerTl += diff * unitTl
    } else {
      eksikUrun += 1
      eksikAdet += Math.abs(diff)
      eksikDegerTl += Math.abs(diff) * unitTl
    }
  }

  fazlaDegerTl = Math.round(fazlaDegerTl)
  eksikDegerTl = Math.round(eksikDegerTl)

  return {
    toplamUrun: catalog.length,
    sayilanUrun,
    sayilmayanStokluUrun,
    esitUrun,
    fazlaUrun,
    eksikUrun,
    fazlaAdet,
    eksikAdet,
    netAdetFark: fazlaAdet - eksikAdet,
    fazlaDegerTl,
    eksikDegerTl,
    netDegerFarkTl: fazlaDegerTl - eksikDegerTl,
  }
}

/**
 * Yazdırılabilir / PDF kaydedilebilir /logo.png başlıklı A4 Yıl Sonu Stok Sayım Fark Tutanağı.
 */
export function buildSayimReportHtml(params: {
  title: string
  note?: string
  summary: SayimSummary
  diffRows: Array<{
    ad: string
    marka: string | null
    barkod: string | null
    raf_kodu: string | null
    sistem: number
    sayilan: number
    fark: number
    degerFarkTl: number
  }>
  uncountedStockRows: Array<{
    ad: string
    marka: string | null
    barkod: string | null
    sistem: number
  }>
  logoUrl?: string
}): string {
  const logoUrl = params.logoUrl || '/logo.png'
  const dateStr = new Date().toLocaleString('tr-TR')
  const printScript = `<script>(function(){var imgs=Array.prototype.slice.call(document.images);var done=false;function go(){if(done)return;done=true;setTimeout(function(){window.print();setTimeout(function(){window.close();},300);},120);}if(!imgs.length){window.onload=go;return;}var pending=0;imgs.forEach(function(img){if(img.complete)return;pending++;function dec(){pending--;if(pending<=0)go();}img.addEventListener('load',dec);img.addEventListener('error',dec);});if(pending===0){window.onload=go;}else{setTimeout(go,2000);}})();</script>`

  const diffHtml = params.diffRows
    .map(
      (r) => `<tr>
        <td><strong>${escapeHtml(r.ad)}</strong>${r.marka ? `<div style="font-size:7pt;color:#64748b;">${escapeHtml(r.marka)}</div>` : ''}</td>
        <td style="font-family:monospace;">${escapeHtml(r.barkod || '—')}</td>
        <td style="font-family:monospace;">${escapeHtml(r.raf_kodu || '—')}</td>
        <td class="num">${escapeHtml(r.sistem)}</td>
        <td class="num"><strong>${escapeHtml(r.sayilan)}</strong></td>
        <td class="num" style="font-weight:800;color:${r.fark > 0 ? '#047857' : '#b91c1c'};">${r.fark > 0 ? `+${escapeHtml(r.fark)}` : escapeHtml(r.fark)}</td>
        <td class="num">${escapeHtml(formatTl(r.degerFarkTl))}</td>
      </tr>`
    )
    .join('')

  const uncountedHtml = params.uncountedStockRows
    .slice(0, 120)
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.ad)}${r.marka ? ` (${escapeHtml(r.marka)})` : ''}</td>
        <td style="font-family:monospace;">${escapeHtml(r.barkod || '—')}</td>
        <td class="num"><strong>${escapeHtml(r.sistem)}</strong></td>
      </tr>`
    )
    .join('')

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(params.title)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; color: #0f172a; font-size: 8.5pt; line-height: 1.35; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #DA291C; padding-bottom: 10px; margin-bottom: 12px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi .lbl { font-size: 6.8pt; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .kpi .val { font-size: 12pt; font-weight: 900; margin-top: 2px; font-variant-numeric: tabular-nums; }
    h3 { margin: 12px 0 6px; font-size: 9pt; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 7.8pt; }
    th { background: #111827; color: #fff; text-align: left; padding: 5px 6px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 4px 6px; vertical-align: top; }
    tr:nth-child(even) td { background: #f8fafc; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 28px; }
    .sign { border-top: 1px solid #64748b; padding-top: 5px; font-size: 8pt; text-align: center; color: #475569; }
  </style>
</head>
<body>
  <div class="header">
    <div style="display:flex;align-items:center;gap:12px;">
      <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" style="height:44px;width:auto;object-fit:contain;" />
      <div>
        <div style="font-size:11pt;font-weight:900;">${escapeHtml(params.title)}</div>
        <div style="font-size:7.8pt;color:#64748b;">Tarih: ${escapeHtml(dateStr)}${params.note ? ` • Not: ${escapeHtml(params.note)}` : ''}</div>
      </div>
    </div>
    <div style="text-align:right;font-size:7.8pt;color:#64748b;">Akdağ Elektronik<br/>Stok &amp; Envanter Tutanağı</div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Sayılan / Toplam</div><div class="val">${params.summary.sayilanUrun} / ${params.summary.toplamUrun}</div></div>
    <div class="kpi"><div class="lbl">Fazla (+)</div><div class="val" style="color:#047857;">+${params.summary.fazlaAdet} ad. (${escapeHtml(formatTl(params.summary.fazlaDegerTl))})</div></div>
    <div class="kpi"><div class="lbl">Eksik / Fire (-)</div><div class="val" style="color:#b91c1c;">-${params.summary.eksikAdet} ad. (${escapeHtml(formatTl(params.summary.eksikDegerTl))})</div></div>
    <div class="kpi"><div class="lbl">Sayılmayan Stoklu</div><div class="val" style="color:#b45309;">${params.summary.sayilmayanStokluUrun} ürün</div></div>
  </div>
  <h3>Sayım Farkı Olan Ürünler (${params.diffRows.length} kalem)</h3>
  <table>
    <thead><tr><th>Ürün</th><th>Barkod</th><th>Raf</th><th class="num">Sistem</th><th class="num">Sayılan</th><th class="num">Fark</th><th class="num">Değer Farkı</th></tr></thead>
    <tbody>${diffHtml || '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:10px;">Sayılan ürünlerde stok farkı bulunmamaktadır.</td></tr>'}</tbody>
  </table>
  ${params.uncountedStockRows.length > 0 ? `<h3>Sayılmayan Ama Sistemde Stoğu Görünen Ürünler (${params.uncountedStockRows.length} ürün)</h3>
  <table><thead><tr><th>Ürün</th><th>Barkod</th><th class="num">Sistem Stoğu</th></tr></thead><tbody>${uncountedHtml}</tbody></table>
  ${params.uncountedStockRows.length > 120 ? `<div style="font-size:7pt;color:#64748b;margin-top:4px;">İlk 120 / ${params.uncountedStockRows.length} ürün listelendi; tam liste için Excel çıktısını kullanınız.</div>` : ''}` : ''}
  <div class="signs">
    <div class="sign">Sayımı Yapan (Ad Soyad / İmza)</div>
    <div class="sign">Onaylayan Yönetici (Kaşe / İmza)</div>
  </div>
  ${printScript}
</body>
</html>`
}

export const YEAR_END_SAYIM_DRAFT_KEY = 'akdag-magaza-yil-sonu-sayim-draft-v1'
