/**
 * Akdağ Cari — Merkezi tipler, hesaplama motoru, WhatsApp, PDF ekstre ve CSV yardımcıları.
 */

export interface CariHesapRow {
  id: string
  sirket_kodu: string
  sirket_adi: string
  cari_kodu: string
  unvan: string
  yetkili: string | null
  grubu: string | null
  ara_grubu: string | null
  alt_grubu: string | null
  ozel_kod: string | null
  telefon1: string | null
  telefon2: string | null
  cep_telefonu: string | null
  email: string | null
  vergi_dairesi: string | null
  vergi_no: string | null
  tc_kimlik_no: string | null
  il: string | null
  ilce: string | null
  adres: string | null
  para_birimi: string
  aktif: boolean
  riskli: boolean
  risk_notu: string | null
  uyari_metni: string | null
  aktif_yil: number
  aktif_borc: number
  aktif_alacak: number
  aktif_bakiye: number
  vadesi_gecmis_tutar?: number
  en_eski_acik_vade?: string | null
  acik_cek_senet_tutar?: number
  acik_cek_senet_sayisi?: number
  toplam_satis_tl: number
  toplam_alis_tl: number
  fatura_sayisi: number
  hareket_sayisi: number
  son_islem_tarihi: string | null
  son_fatura_tarihi: string | null
  kayit_tarihi: string | null
  kaynak?: 'wolvox' | 'web'
  senkron_tarihi: string
  doviz_bakiyeler?: Record<string, { borc: number; alacak: number; bakiye: number }>
  kredi_limiti?: number
  vade_gun?: number
  sabit_iskonto?: number
  banka_adi?: string | null
  iban?: string | null
}

export interface CariHareketRow {
  id: string
  sirket_kodu: string
  yil: number
  kaynak_blkodu: number
  cari_kodu: string
  tarih: string
  vade_tarihi: string | null
  evrak_no: string | null
  islem_turu_kodu: number | null
  islem_turu: string
  aciklama: string | null
  odeme_kanali: string | null
  borc: number
  alacak: number
  doviz_borc: number
  doviz_alacak: number
  doviz_birimi: string
  doviz_kuru: number | null
  entegrasyon: string | null
  fatura_blkodu: number | null
  devir_mi: boolean
  kaynak?: 'wolvox' | 'web_teklif' | 'web_manuel' | 'web_virman' | 'web_fatura' | 'web_ceksenet' | 'web_magaza'
  teklif_id?: string | null
  bakiye?: number
}

export interface CariFaturaKalemRow {
  id: string
  sirket_kodu: string
  yil: number
  kaynak_blkodu: number
  fatura_blkodu: number
  cari_kodu: string
  fatura_no: string | null
  fatura_turu: string
  tarih: string
  stok_kodu: string | null
  urun_adi: string
  miktar: number
  birim: string | null
  birim_fiyat_tl: number
  toplam_tl: number
  kdvli_toplam_tl: number
  birim_fiyat_doviz: number
  toplam_doviz: number
  doviz_birimi: string
  kdv_orani: number
  iskonto_orani: number
}

export interface CariFaturaRow {
  id: string
  sirket_kodu: string
  yil: number
  kaynak_blkodu: number
  cari_kodu: string
  fatura_no: string | null
  tarih: string
  vade_tarihi: string | null
  fatura_durumu_kodu: number | null
  fatura_turu: string
  ara_toplam: number
  iskonto_toplam: number
  kdv_toplam: number
  genel_toplam: number
  doviz_toplam: number
  doviz_birimi: string
  aciklama: string | null
  kaynak?: string
  teklif_id?: string | null
  kalemler?: CariFaturaKalemRow[]
}

export interface CariTeklifAktarimRow {
  id: string
  teklif_id: string
  teklif_no: string | null
  sirket_kodu: string
  yil: number
  cari_kodu: string
  cari_unvan: string | null
  fatura_blkodu: number
  hareket_blkodu: number
  pesin_hareket_blkodu: number | null
  toplam_tutar: number
  pesin_odeme_tutar: number
  stok_dusuldu: boolean
  dusulen_stoklar: Array<{ urun_id: string; ad: string; miktar: number }>
  olusturan_email: string | null
  created_at: string
}

export interface NormalizedProposalItem {
  urun_id: string | null
  is_catalog: boolean
  ad: string
  stok_kodu: string | null
  marka: string | null
  miktar: number
  para_birimi: 'TRY' | 'USD' | 'EUR'
  birim_fiyat_doviz: number
  birim_fiyat_tl: number
  toplam_tl: number
  kdv_orani: number
  kdvli_toplam_tl: number
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(val: unknown): boolean {
  return typeof val === 'string' && UUID_REGEX.test(val.trim())
}

/**
 * Admin teklifler JSONB'sindeki farklı formatları (miktar/adet, fiyat_doviz/birim_fiyat,
 * tutar_tl, para_birimi) KDV tutarlılığıyla cari fatura kalemlerine normalize eder.
 */
export function normalizeProposalItemsForTransfer(teklif: {
  urunler?: unknown[] | null
  ara_toplam?: number | null
  kdv?: number | null
  genel_toplam?: number | null
  kur_usd?: number | null
  kur_eur?: number | null
}): {
  items: NormalizedProposalItem[]
  araToplam: number
  kdvToplam: number
  genelToplam: number
  kdvOrani: number
} {
  const kurUsd = Number(teklif.kur_usd || 34) || 34
  const kurEur = Number(teklif.kur_eur || 37) || 37
  const rawAra = Number(teklif.ara_toplam || 0)
  const rawKdv = Number(teklif.kdv || 0)
  const inferredKdvRate =
    rawAra > 0 && rawKdv > 0
      ? Math.round((rawKdv / rawAra) * 100)
      : rawAra > 0 && rawKdv === 0
        ? 0
        : 20

  const list = Array.isArray(teklif.urunler) ? teklif.urunler : []
  let computedAra = 0

  const items: NormalizedProposalItem[] = list.map((raw) => {
    const u = (raw || {}) as Record<string, unknown>
    const rawId = typeof u.id === 'string' ? u.id : typeof u.urun_id === 'string' ? u.urun_id : null
    const catalog = isUuid(rawId)
    const qty = Math.max(0.001, Number(u.miktar ?? u.adet ?? 1) || 1)
    const pbRaw = String(u.para_birimi || 'TRY').toUpperCase()
    const paraBirimi: 'TRY' | 'USD' | 'EUR' =
      pbRaw === 'USD' || pbRaw === '$' ? 'USD' : pbRaw === 'EUR' || pbRaw === '€' ? 'EUR' : 'TRY'
    const fxRate = paraBirimi === 'USD' ? kurUsd : paraBirimi === 'EUR' ? kurEur : 1
    const unitDoviz = Math.max(0, Number(u.fiyat_doviz ?? u.birim_fiyat ?? 0) || 0)
    const rawLineTl = Number(u.tutar_tl ?? 0)
    const lineTl =
      rawLineTl > 0
        ? Math.round(rawLineTl * 100) / 100
        : Math.round(unitDoviz * qty * fxRate * 100) / 100
    const unitTl = qty > 0 ? Math.round((lineTl / qty) * 100) / 100 : 0
    const kdvliLineTl = Math.round(lineTl * (1 + inferredKdvRate / 100) * 100) / 100

    computedAra += lineTl

    return {
      urun_id: catalog ? rawId!.trim() : null,
      is_catalog: catalog,
      ad: String(u.ad || 'Ürün / Hizmet').trim(),
      stok_kodu: u.kod ? String(u.kod).trim() : u.model_kodu ? String(u.model_kodu).trim() : null,
      marka: u.marka ? String(u.marka).trim() : null,
      miktar: Math.round(qty * 1000) / 1000,
      para_birimi: paraBirimi,
      birim_fiyat_doviz: Math.round(unitDoviz * 100) / 100,
      birim_fiyat_tl: unitTl,
      toplam_tl: lineTl,
      kdv_orani: inferredKdvRate,
      kdvli_toplam_tl: kdvliLineTl,
    }
  })

  const araToplam = rawAra > 0 ? Math.round(rawAra * 100) / 100 : Math.round(computedAra * 100) / 100
  const kdvToplam =
    rawKdv >= 0 && rawAra > 0
      ? Math.round(rawKdv * 100) / 100
      : Math.round(araToplam * (inferredKdvRate / 100) * 100) / 100
  const genelToplam =
    Number(teklif.genel_toplam || 0) > 0
      ? Math.round(Number(teklif.genel_toplam) * 100) / 100
      : Math.round((araToplam + kdvToplam) * 100) / 100

  return {
    items,
    araToplam,
    kdvToplam,
    genelToplam,
    kdvOrani: inferredKdvRate,
  }
}

export interface CariNotRow {
  id: string
  sirket_kodu: string
  cari_kodu: string
  cari_unvan: string | null
  not_metni: string
  hatirlatma_tarihi: string | null
  oncelik: 'dusuk' | 'normal' | 'yuksek'
  tamamlandi: boolean
  olusturan_email: string | null
  created_at: string
  updated_at: string
}

export interface CariSenkronDurumu {
  sirket_kodu: string
  sirket_adi: string
  aktif_yil: number
  son_senkron_tarihi: string | null
  son_durum: 'basarili' | 'hata' | 'calisiyor' | 'bekliyor'
  son_mesaj: string | null
  cari_sayisi: number
  hareket_sayisi: number
  fatura_sayisi: number
  kalem_sayisi: number
  cek_senet_sayisi?: number
  sure_ms: number | null
}

export interface CariCekSenetRow {
  id: string
  sirket_kodu: string
  yil: number
  kaynak_blkodu: number
  cari_kodu: string
  evrak_no: string | null
  evrak_turu_kodu: number | null
  evrak_turu: string
  yon: 'alinan' | 'verilen'
  evrak_durumu_kodu: number | null
  evrak_durumu: string
  acik_mi: boolean
  tarih: string | null
  vade_tarihi: string | null
  odeme_tarihi: string | null
  tutar: number
  odenen_tutar: number
  kalan_tutar: number
  doviz_tutari: number
  doviz_birimi: string
  banka_adi: string | null
  banka_subesi: string | null
  kasa_adi: string | null
  borclu_unvan: string | null
  notlar: string | null
  protesto_oldu: boolean
  cari_unvan?: string
  cari_telefon?: string | null
  cari_il?: string | null
}

export interface CariAgingSummary {
  toplamAcik: number
  vadesiGelmemis: number
  gun_0_30: number
  gun_31_60: number
  gun_61_90: number
  gun_90_plus: number
  vadesiGecmisToplam: number
  enEskiVade: string | null
}

export interface CariUrunOzeti {
  key: string
  stok_kodu: string | null
  urun_adi: string
  birim: string | null
  toplam_miktar: number
  toplam_tl: number
  ortalama_birim_tl: number
  belge_sayisi: number
  son_tarih: string
  fatura_turu: string
}

export interface CariKpiSummary {
  toplamAlacak: number
  toplamBorc: number
  netDurum: number
  acikCariSayisi: number
  alacakliSayisi: number
  borcluSayisi: number
  toplamCariSayisi: number
  riskliSayisi: number
  toplamSatisTl: number
  toplamAlisTl: number
  vadesiGecmisToplam: number
  vadesiGecmisCariSayisi: number
  acikCekSenetToplam: number
  acikCekSenetSayisi: number
  yaklasanCekSayisi: number
  vadesiGecmisCekSayisi: number
  dovizToplamlar?: Record<string, { alacak: number; borc: number; net: number }>
}

export function extractFaturaBlkodu(entegrasyon?: string | null): number | null {
  if (!entegrasyon) return null
  const m = String(entegrasyon).trim().match(/^(?:FTO|FTK|FTI|FT)_(\d+)$/i)
  if (!m) return null
  const n = Number(m[1])
  return Number.isInteger(n) && n > 0 ? n : null
}

export function mapWolvoxFaturaTuru(faturaDurumu?: number | null): string {
  switch (Number(faturaDurumu)) {
    case 1:
      return 'Satış Faturası'
    case 2:
      return 'Satış İade Faturası'
    case 3:
      return 'Alış İade Faturası'
    case 5:
      return 'Alış Faturası'
    case 6:
      return 'Satış İade / İptal'
    case 7:
      return 'Fiyat Farkı'
    case 8:
      return 'Mühtahsil Makbuzu'
    default:
      return 'Fatura'
  }
}

export function mapWolvoxIslemTuru(
  kod?: number | null,
  entegrasyon?: string | null,
  borc = 0,
  alacak = 0
): string {
  const ent = String(entegrasyon || '').trim().toUpperCase()
  switch (Number(kod)) {
    case 1:
      return 'Devir'
    case 3:
      if (ent.startsWith('FTK')) return 'Nakit Fatura Tahsilatı'
      return alacak >= borc ? 'Nakit Tahsilat' : 'Nakit Ödeme'
    case 4:
      if (ent.startsWith('FTK')) return 'Banka Fatura Tahsilatı'
      return alacak >= borc ? 'Banka / Havale Tahsilatı' : 'Banka / Havale Ödeme'
    case 6:
      return 'Kredi Kartı / POS'
    case 7:
      return alacak >= borc ? 'Müşteri Çeki (Alınan)' : 'Çek İade / Ödeme'
    case 8:
      return alacak >= borc ? 'Müşteri Senedi (Alınan)' : 'Verilen Senet'
    case 9:
      return borc >= alacak ? 'Satış Faturası' : 'Alış Faturası'
    case 12:
      return 'Virman / Mahsup'
    case 13:
      return borc >= alacak ? 'Borç Dekontu' : 'Alacak Dekontu'
    default:
      return borc > alacak ? 'Borç Hareketi' : alacak > borc ? 'Alacak Hareketi' : 'Cari Hareket'
  }
}

export function mapWolvoxCekTuru(kod?: number | null): {
  label: string
  yon: 'alinan' | 'verilen'
} {
  switch (Number(kod)) {
    case 1:
      return { label: 'Müşteri Çeki', yon: 'alinan' }
    case 2:
      return { label: 'Kendi Çekimiz', yon: 'verilen' }
    case 3:
      return { label: 'Müşteri Senedi', yon: 'alinan' }
    case 4:
      return { label: 'Verilen Senet', yon: 'verilen' }
    default:
      return { label: 'Çek / Senet', yon: 'alinan' }
  }
}

export function mapWolvoxCekDurumu(
  durumKodu?: number | null,
  kalanTutar = 0,
  odenenTutar = 0
): { label: string; acik_mi: boolean } {
  const code = Number(durumKodu)
  let label = 'Bilinmiyor'
  switch (code) {
    case 11:
      label = 'Portföyde (Açık)'
      break
    case 12:
      label = 'Ciro Edildi'
      break
    case 13:
      label = 'Tahsil Edildi'
      break
    case 14:
      label = 'Bankaya / Ciroya Verildi'
      break
    case 15:
      label = 'İade / İptal'
      break
    case 21:
      label = 'Açık (Ödenecek)'
      break
    case 22:
      label = 'Ödendi'
      break
    case 23:
      label = 'İade / Kapandı'
      break
    case 31:
      label = 'Portföyde (Açık)'
      break
    case 32:
      label = 'Tahsil Edildi'
      break
    case 33:
      label = 'Ciro Edildi'
      break
    case 41:
      label = 'Açık (Ödenecek)'
      break
    case 42:
      label = 'Ödendi'
      break
    case 43:
      label = 'Kapandı / İade'
      break
    case 44:
      label = 'İptal / Değiştirildi'
      break
    default:
      label = Number(kalanTutar) > 0.01 ? 'Açık' : 'Kapandı'
      break
  }

  const acik_mi =
    Number(kalanTutar || 0) > 0.01 ||
    ([11, 21, 31, 41].includes(code) && Number(odenenTutar || 0) < 0.01)

  return { label, acik_mi }
}

export function isCreditLimitExceeded(cari: {
  aktif_bakiye?: number | null
  kredi_limiti?: number | null
}): boolean {
  const limit = Number(cari.kredi_limiti || 0)
  const bakiye = Number(cari.aktif_bakiye || 0)
  return limit > 0 && bakiye > limit + 0.01
}

export function formatIban(raw?: string | null): string {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/\s+/g, '')
  if (!cleaned) return ''
  return cleaned.replace(/(.{4})/g, '$1 ').trim()
}

export function formatCariTl(amount: number | null | undefined, showDecimals = true): string {
  const val = Number(amount || 0)
  return (
    new Intl.NumberFormat('tr-TR', {
      minimumFractionDigits: showDecimals ? 2 : 0,
      maximumFractionDigits: showDecimals ? 2 : 0,
    }).format(val) + ' ₺'
  )
}

export function normalizeCariCurrency(code?: string | null): 'TRY' | 'EUR' | 'USD' {
  const c = String(code || 'TRY').trim().toUpperCase()
  if (c === 'EUR' || c === '€' || c === 'EURO') return 'EUR'
  if (c === 'USD' || c === '$' || c === 'US$' || c === 'DOLAR') return 'USD'
  return 'TRY'
}

export function formatCariCurrency(
  amount: number | null | undefined,
  currency: string | null | undefined = 'TRY',
  showDecimals = true
): string {
  const val = Number(amount || 0)
  const cur = normalizeCariCurrency(currency)
  const formatted = new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(val)
  if (cur === 'EUR') return `€${formatted}`
  if (cur === 'USD') return `$${formatted}`
  return `${formatted} ₺`
}

/**
 * Verilen tarih nesnesini sabit Türkiye saatine (UTC+3) çevirip
 * gün başlangıcı timestamp ve ISO YYYY-MM-DD anahtarını döner.
 * Wolvox'un gece yarısı (00:00 TRT -> 21:00Z önceki gün) kayıtlarının 1 gün kaymasını önler.
 */
export function toIstanbulDayInfo(date: Date): { dayMs: number; isoDate: string } {
  const IST_OFFSET_MS = 3 * 60 * 60 * 1000
  const shifted = new Date(date.getTime() + IST_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = shifted.getUTCMonth()
  const d = shifted.getUTCDate()
  const dayMs = Date.UTC(y, m, d)
  const isoDate = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return { dayMs, isoDate }
}

/**
 * Hareket listesinde EUR / USD bazlı borç, alacak ve net bakiyeleri hesaplar.
 * TRY ve sıfır dövizli hareketleri hariç tutar.
 */
export function computeCurrencySummaries(
  movements: Array<{
    doviz_birimi?: string | null
    doviz_borc?: number | null
    doviz_alacak?: number | null
  }>
): Record<string, { borc: number; alacak: number; bakiye: number }> {
  const map: Record<string, { borc: number; alacak: number; bakiye: number }> = {}
  for (const m of movements) {
    const cur = normalizeCariCurrency(m.doviz_birimi)
    if (cur === 'TRY') continue
    const db = Number(m.doviz_borc || 0)
    const da = Number(m.doviz_alacak || 0)
    if (Math.abs(db) < 0.005 && Math.abs(da) < 0.005) continue
    if (!map[cur]) map[cur] = { borc: 0, alacak: 0, bakiye: 0 }
    map[cur].borc = Math.round((map[cur].borc + db) * 100) / 100
    map[cur].alacak = Math.round((map[cur].alacak + da) * 100) / 100
  }
  for (const cur of Object.keys(map)) {
    map[cur].bakiye = Math.round((map[cur].borc - map[cur].alacak) * 100) / 100
  }
  return map
}

export function formatBakiyeStatus(bakiye: number): {
  label: string
  shortLabel: string
  type: 'alacak' | 'borc' | 'kapali'
  absValue: number
} {
  const val = Math.round((Number(bakiye) || 0) * 100) / 100
  if (val > 0.01) {
    return {
      label: 'Alacağımız (Müşteri Borçlu)',
      shortLabel: 'Alacağımız',
      type: 'alacak',
      absValue: val,
    }
  }
  if (val < -0.01) {
    return {
      label: 'Borcumuz (Alacaklı)',
      shortLabel: 'Borcumuz',
      type: 'borc',
      absValue: Math.abs(val),
    }
  }
  return {
    label: 'Hesap Kapalı',
    shortLabel: 'Kapalı',
    type: 'kapali',
    absValue: 0,
  }
}

/**
 * Hareket listesini kronolojik sıraya (devir önce) göre yürüyen bakiye ile zenginleştirir.
 */
export function computeRunningBalances<
  T extends {
    tarih: string
    borc: number
    alacak: number
    devir_mi?: boolean
    kaynak_blkodu?: number
  },
>(movements: T[], order: 'asc' | 'desc' = 'desc'): Array<T & { bakiye: number }> {
  const sortedAsc = [...movements].sort((a, b) => {
    const da = new Date(a.tarih).getTime()
    const db = new Date(b.tarih).getTime()
    if (da !== db) return da - db
    if (Boolean(a.devir_mi) !== Boolean(b.devir_mi)) return a.devir_mi ? -1 : 1
    return (a.kaynak_blkodu || 0) - (b.kaynak_blkodu || 0)
  })

  let running = 0
  const withBalance = sortedAsc.map((m) => {
    const borc = Number(m.borc) || 0
    const alacak = Number(m.alacak) || 0
    running = Math.round((running + borc - alacak) * 100) / 100
    return { ...m, bakiye: running }
  })

  return order === 'desc' ? withBalance.reverse() : withBalance
}

/**
 * Çok yıllık hareketlerde her yıl kendi devir bakiyesiyle sıfırdan yürür;
 * devir kayıtlarının üst üste toplanıp yürüyen bakiyeyi bozmasını önler.
 */
export function computeRunningBalancesByYear<
  T extends {
    yil: number
    tarih: string
    borc: number
    alacak: number
    devir_mi?: boolean
    kaynak_blkodu?: number
  },
>(movements: T[]): Array<T & { bakiye: number }> {
  const byYear = new Map<number, T[]>()
  for (const m of movements) {
    const y = Number(m.yil || 0)
    const list = byYear.get(y) || []
    list.push(m)
    byYear.set(y, list)
  }

  const yearsDesc = Array.from(byYear.keys()).sort((a, b) => b - a)
  const result: Array<T & { bakiye: number }> = []
  for (const y of yearsDesc) {
    const computed = computeRunningBalances(byYear.get(y) || [], 'desc')
    result.push(...computed)
  }
  return result
}

/**
 * Aktif yıl hareketlerinden FIFO mantığıyla vade / yaşlandırma kovalarını hesaplar.
 * Net açık alacak <= 0.01 ise sıfır yaşlandırma döner.
 */
export function computeAgingBuckets(
  movements: Array<{
    tarih: string
    vade_tarihi?: string | null
    borc: number
    alacak: number
    devir_mi?: boolean
    kaynak_blkodu?: number
  }>,
  referenceDate: Date = new Date()
): CariAgingSummary {
  const empty: CariAgingSummary = {
    toplamAcik: 0,
    vadesiGelmemis: 0,
    gun_0_30: 0,
    gun_31_60: 0,
    gun_61_90: 0,
    gun_90_plus: 0,
    vadesiGecmisToplam: 0,
    enEskiVade: null,
  }

  let totalBorc = 0
  let totalAlacak = 0
  for (const m of movements) {
    totalBorc += Number(m.borc) || 0
    totalAlacak += Number(m.alacak) || 0
  }

  const netOpen = Math.round((totalBorc - totalAlacak) * 100) / 100
  if (netOpen <= 0.01) return empty

  const debitsAsc = movements
    .filter((m) => (Number(m.borc) || 0) > 0.005)
    .sort((a, b) => {
      const da = new Date(a.vade_tarihi || a.tarih).getTime()
      const db = new Date(b.vade_tarihi || b.tarih).getTime()
      if (da !== db) return da - db
      if (Boolean(a.devir_mi) !== Boolean(b.devir_mi)) return a.devir_mi ? -1 : 1
      return (a.kaynak_blkodu || 0) - (b.kaynak_blkodu || 0)
    })

  const refDayMs = toIstanbulDayInfo(referenceDate).dayMs
  const MS_PER_DAY = 86400000

  let creditPool = Math.round(totalAlacak * 100) / 100
  let vadesiGelmemis = 0
  let gun_0_30 = 0
  let gun_31_60 = 0
  let gun_61_90 = 0
  let gun_90_plus = 0
  let enEskiVade: string | null = null

  for (const d of debitsAsc) {
    let amt = Math.round((Number(d.borc) || 0) * 100) / 100
    if (creditPool > 0) {
      const offset = Math.min(amt, creditPool)
      amt = Math.round((amt - offset) * 100) / 100
      creditPool = Math.round((creditPool - offset) * 100) / 100
    }
    if (amt <= 0.005) continue

    const rawDue = d.vade_tarihi || d.tarih
    const dueObj = new Date(rawDue)
    if (Number.isNaN(dueObj.getTime())) {
      vadesiGelmemis += amt
      continue
    }

    const { dayMs: dueDayMs, isoDate: dueIsoDate } = toIstanbulDayInfo(dueObj)
    if (!enEskiVade || dueIsoDate < enEskiVade) {
      enEskiVade = dueIsoDate
    }

    const daysOverdue = Math.floor((refDayMs - dueDayMs) / MS_PER_DAY)

    if (daysOverdue <= 0) {
      vadesiGelmemis += amt
    } else if (daysOverdue <= 30) {
      gun_0_30 += amt
    } else if (daysOverdue <= 60) {
      gun_31_60 += amt
    } else if (daysOverdue <= 90) {
      gun_61_90 += amt
    } else {
      gun_90_plus += amt
    }
  }

  vadesiGelmemis = Math.round(vadesiGelmemis * 100) / 100
  gun_0_30 = Math.round(gun_0_30 * 100) / 100
  gun_31_60 = Math.round(gun_31_60 * 100) / 100
  gun_61_90 = Math.round(gun_61_90 * 100) / 100
  gun_90_plus = Math.round(gun_90_plus * 100) / 100
  const vadesiGecmisToplam = Math.round((gun_0_30 + gun_31_60 + gun_61_90 + gun_90_plus) * 100) / 100

  return {
    toplamAcik: netOpen,
    vadesiGelmemis,
    gun_0_30,
    gun_31_60,
    gun_61_90,
    gun_90_plus,
    vadesiGecmisToplam,
    enEskiVade,
  }
}

/**
 * Bir carinin aldığı/sattığı fatura kalemlerini ürün bazında özetler.
 */
export function summarizePurchasedProducts(kalemler: CariFaturaKalemRow[]): CariUrunOzeti[] {
  const map = new Map<
    string,
    {
      stok_kodu: string | null
      urun_adi: string
      birim: string | null
      toplam_miktar: number
      toplam_tl: number
      belgeler: Set<string>
      son_tarih: string
      fatura_turu: string
    }
  >()

  for (const k of kalemler) {
    const key = `${(k.stok_kodu || '').trim().toUpperCase()}||${k.urun_adi.trim().toUpperCase()}||${k.fatura_turu}`
    const lineTl = Number(k.kdvli_toplam_tl || k.toplam_tl || 0)
    const qty = Number(k.miktar) || 0
    const existing = map.get(key)
    const belgeKey = `${k.yil}-${k.fatura_blkodu}`

    if (existing) {
      existing.toplam_miktar = Math.round((existing.toplam_miktar + qty) * 1000) / 1000
      existing.toplam_tl = Math.round((existing.toplam_tl + lineTl) * 100) / 100
      existing.belgeler.add(belgeKey)
      if (new Date(k.tarih).getTime() > new Date(existing.son_tarih).getTime()) {
        existing.son_tarih = k.tarih
      }
    } else {
      map.set(key, {
        stok_kodu: k.stok_kodu,
        urun_adi: k.urun_adi,
        birim: k.birim,
        toplam_miktar: qty,
        toplam_tl: Math.round(lineTl * 100) / 100,
        belgeler: new Set([belgeKey]),
        son_tarih: k.tarih,
        fatura_turu: k.fatura_turu,
      })
    }
  }

  return Array.from(map.entries())
    .map(([key, item]) => ({
      key,
      stok_kodu: item.stok_kodu,
      urun_adi: item.urun_adi,
      birim: item.birim,
      toplam_miktar: item.toplam_miktar,
      toplam_tl: item.toplam_tl,
      ortalama_birim_tl:
        item.toplam_miktar > 0
          ? Math.round((item.toplam_tl / item.toplam_miktar) * 100) / 100
          : 0,
      belge_sayisi: item.belgeler.size,
      son_tarih: item.son_tarih,
      fatura_turu: item.fatura_turu,
    }))
    .sort((a, b) => b.toplam_tl - a.toplam_tl)
}

export function normalizePhoneForWhatsApp(phone?: string | null): string {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('90') && digits.length >= 12) return digits.slice(0, 12)
  if (digits.startsWith('0') && digits.length >= 11) return `9${digits.slice(0, 11)}`
  if (digits.length === 10 && digits.startsWith('5')) return `90${digits}`
  return digits
}

export function buildCariWhatsAppMessage(params: {
  unvan: string
  bakiye: number
  yil: number | string
  toplamBorc: number
  toplamAlacak: number
}): string {
  const status = formatBakiyeStatus(params.bakiye)
  const tarihStr = new Date().toLocaleDateString('tr-TR')
  const bakiyeSatiri =
    status.type === 'alacak'
      ? `Güncel Bakiye (Borç): *${formatCariTl(status.absValue)}*`
      : status.type === 'borc'
        ? `Güncel Bakiye (Alacak): *${formatCariTl(status.absValue)}*`
        : `Güncel Bakiye: *0,00 ₺ (Kapalı)*`

  return [
    `Sayın *${params.unvan}*,`,
    '',
    `Akdağ Elektronik ${params.yil} yılı cari hesap mutabakat özetiniz (${tarihStr}):`,
    `• Toplam Borç: ${formatCariTl(params.toplamBorc)}`,
    `• Toplam Alacak / Tahsilat: ${formatCariTl(params.toplamAlacak)}`,
    `• ${bakiyeSatiri}`,
    '',
    'Kayıtlarınızda farklılık varsa lütfen bu mesaj üzerinden bizimle iletişime geçiniz.',
    'Akdağ Elektronik — 0850 305 38 70',
  ].join('\n')
}

export function buildCariWhatsAppUrl(phone: string | null | undefined, message: string): string {
  const cleanPhone = normalizePhoneForWhatsApp(phone)
  const encoded = encodeURIComponent(message)
  return cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`
}

function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

const PRINT_AFTER_IMAGES_SCRIPT = `<script>(function(){var imgs=Array.prototype.slice.call(document.images);if(!imgs.length){window.onload=function(){window.print();};return;}var done=false;function go(){if(done)return;done=true;setTimeout(function(){window.print();},120);}var pending=0;imgs.forEach(function(img){if(img.complete)return;pending++;function dec(){pending--;if(pending<=0)go();}img.addEventListener('load',dec);img.addEventListener('error',dec);});if(pending===0){window.onload=go;}else{setTimeout(go,2000);}})();</script>`

/**
 * Antetli, A4 yazdırılabilir Akdağ Elektronik Cari Hesap Ekstresi & Mutabakat HTML üretir.
 */
export function buildCariStatementHtml(params: {
  cari: CariHesapRow
  yilLabel: string
  hareketler: Array<CariHareketRow & { bakiye: number }>
  kalemler?: CariFaturaKalemRow[]
  includeProducts?: boolean
  logoUrl?: string
}): string {
  const { cari, yilLabel, hareketler, kalemler = [], includeProducts = false, logoUrl = '/logo.png' } = params
  const totalBorc = hareketler.reduce((s, m) => s + (Number(m.borc) || 0), 0)
  const totalAlacak = hareketler.reduce((s, m) => s + (Number(m.alacak) || 0), 0)
  const net = Math.round((totalBorc - totalAlacak) * 100) / 100
  const status = formatBakiyeStatus(net)
  const nowStr = new Date().toLocaleString('tr-TR')

  const movementRowsHtml = hareketler
    .map(
      (m) => `
      <tr>
        <td>${escapeHtml(new Date(m.tarih).toLocaleDateString('tr-TR'))}</td>
        <td class="mono">${escapeHtml(m.evrak_no || '-')}</td>
        <td>${escapeHtml(m.islem_turu)}</td>
        <td>${escapeHtml(m.aciklama || m.odeme_kanali || '-')}</td>
        <td class="num">${m.borc > 0 ? escapeHtml(formatCariTl(m.borc)) : '-'}</td>
        <td class="num">${m.alacak > 0 ? escapeHtml(formatCariTl(m.alacak)) : '-'}</td>
        <td class="num strong ${m.bakiye > 0 ? 'red' : m.bakiye < 0 ? 'green' : ''}">${escapeHtml(formatCariTl(Math.abs(m.bakiye)))} ${m.bakiye > 0.01 ? '(B)' : m.bakiye < -0.01 ? '(A)' : ''}</td>
      </tr>`
    )
    .join('')

  const productSectionHtml =
    includeProducts && kalemler.length > 0
      ? `
      <div class="section-title">Alınan / Satılan Ürün Detayları (${kalemler.length} Satır)</div>
      <table>
        <thead>
          <tr>
            <th>Tarih</th>
            <th>Belge No</th>
            <th>Tür</th>
            <th>Ürün / Hizmet</th>
            <th class="num">Miktar</th>
            <th class="num">Birim Fiyat</th>
            <th class="num">Toplam (KDV D.)</th>
          </tr>
        </thead>
        <tbody>
          ${kalemler
            .map(
              (k) => `
            <tr>
              <td>${escapeHtml(new Date(k.tarih).toLocaleDateString('tr-TR'))}</td>
              <td class="mono">${escapeHtml(k.fatura_no || '-')}</td>
              <td>${escapeHtml(k.fatura_turu)}</td>
              <td>${escapeHtml(k.urun_adi)}${k.stok_kodu ? ` <span class="muted">(${escapeHtml(k.stok_kodu)})</span>` : ''}</td>
              <td class="num">${escapeHtml(k.miktar)} ${escapeHtml(k.birim || 'AD')}</td>
              <td class="num">${escapeHtml(formatCariTl(k.birim_fiyat_tl))}</td>
              <td class="num strong">${escapeHtml(formatCariTl(k.kdvli_toplam_tl || k.toplam_tl))}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`
      : ''

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Cari Ekstre - ${escapeHtml(cari.unvan)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; color: #111827; font-size: 9.5pt; line-height: 1.35; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #DA291C; padding-bottom: 12px; margin-bottom: 14px; }
    .brand-wrap { display: flex; align-items: center; gap: 12px; }
    .brand-logo { height: 48px; width: auto; object-fit: contain; display: block; }
    .brand-sub { font-size: 8.5pt; color: #4b5563; line-height: 1.4; }
    .meta { text-align: right; font-size: 8.5pt; color: #4b5563; }
    .info-grid { display: grid; grid-template-columns: 1.5fr 1fr; gap: 12px; margin-bottom: 14px; }
    .card { border: 1px solid #d1d5db; border-radius: 6px; padding: 10px 12px; background: #f9fafb; }
    .card h3 { margin: 0 0 6px; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.8px; color: #6b7280; }
    .unvan { font-size: 11.5pt; font-weight: 800; margin-bottom: 4px; }
    .summary-row { display: flex; justify-content: space-between; padding: 2px 0; font-size: 9pt; }
    .summary-row.total { border-top: 1px solid #d1d5db; margin-top: 4px; padding-top: 5px; font-weight: 900; font-size: 10.5pt; }
    .section-title { font-size: 9.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; margin: 14px 0 6px; padding-bottom: 4px; border-bottom: 1px solid #e5e7eb; }
    table { width: 100%; border-collapse: collapse; font-size: 8pt; }
    th { background: #111827; color: #fff; text-align: left; padding: 6px 5px; font-weight: 700; }
    td { border-bottom: 1px solid #e5e7eb; padding: 5px; vertical-align: top; }
    tr:nth-child(even) td { background: #f9fafb; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .mono { font-family: Consolas, monospace; font-size: 7.5pt; white-space: nowrap; }
    .strong { font-weight: 700; }
    .red { color: #b91c1c; }
    .green { color: #047857; }
    .muted { color: #6b7280; font-size: 7pt; }
    .footer { margin-top: 18px; padding-top: 8px; border-top: 1px solid #d1d5db; display: flex; justify-content: space-between; font-size: 8pt; color: #6b7280; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand-wrap">
      <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" class="brand-logo" />
      <div class="brand-sub">Profesyonel Ses, Işık &amp; Görüntü Sistemleri<br/><strong>Cari Hesap Ekstresi</strong></div>
    </div>
    <div class="meta">
      <div><strong>Dönem:</strong> ${escapeHtml(yilLabel)}</div>
      <div><strong>Tarih:</strong> ${escapeHtml(nowStr)}</div>
      <div><strong>Cari Kodu:</strong> ${escapeHtml(cari.cari_kodu)}</div>
    </div>
  </div>

  <div class="info-grid">
    <div class="card">
      <h3>Firma / Kişi Bilgileri</h3>
      <div class="unvan">${escapeHtml(cari.unvan)}</div>
      ${cari.yetkili ? `<div><strong>Yetkili:</strong> ${escapeHtml(cari.yetkili)}</div>` : ''}
      ${cari.vergi_dairesi || cari.vergi_no ? `<div><strong>Vergi:</strong> ${escapeHtml([cari.vergi_dairesi, cari.vergi_no].filter(Boolean).join(' / '))}</div>` : ''}
      ${cari.cep_telefonu || cari.telefon1 ? `<div><strong>Telefon:</strong> ${escapeHtml([cari.cep_telefonu, cari.telefon1].filter(Boolean).join(' • '))}</div>` : ''}
      ${cari.adres || cari.il ? `<div><strong>Adres:</strong> ${escapeHtml([cari.adres, cari.ilce, cari.il].filter(Boolean).join(' '))}</div>` : ''}
    </div>

    <div class="card">
      <h3>Dönem Mutabakat Özeti</h3>
      <div class="summary-row"><span>Toplam Borç</span><span class="num strong">${escapeHtml(formatCariTl(totalBorc))}</span></div>
      <div class="summary-row"><span>Toplam Alacak</span><span class="num strong">${escapeHtml(formatCariTl(totalAlacak))}</span></div>
      <div class="summary-row total">
        <span>${escapeHtml(status.shortLabel)}</span>
        <span class="num ${status.type === 'alacak' ? 'red' : status.type === 'borc' ? 'green' : ''}">${escapeHtml(formatCariTl(status.absValue))}</span>
      </div>
      <div style="font-size:7.5pt;color:#6b7280;margin-top:4px;">${escapeHtml(status.label)}</div>
    </div>
  </div>

  <div class="section-title">Hesap Hareketleri (${hareketler.length} Kayıt)</div>
  <table>
    <thead>
      <tr>
        <th>Tarih</th>
        <th>Evrak No</th>
        <th>İşlem Türü</th>
        <th>Açıklama / Kanal</th>
        <th class="num">Borç</th>
        <th class="num">Alacak</th>
        <th class="num">Bakiye</th>
      </tr>
    </thead>
    <tbody>
      ${movementRowsHtml || '<tr><td colspan="7" style="text-align:center;padding:12px;color:#6b7280;">Bu dönemde hareket kaydı bulunmamaktadır.</td></tr>'}
    </tbody>
  </table>

  ${productSectionHtml}

  <div class="footer">
    <div>Cumhuriyet Mah. Sur Cad. No:17/A, Melikgazi / Kayseri • 0850 305 38 70</div>
    <div>Bilgilendirme &amp; mutabakat amaçlıdır.</div>
  </div>
  ${PRINT_AFTER_IMAGES_SCRIPT}
</body>
</html>`
}

/**
 * Antetli, A4 yazdırılabilir resmi Akdağ Elektronik Cari Hesap Mutabakat Mektubu HTML üretir.
 */
export function buildCariMutabakatHtml(params: {
  cari: CariHesapRow
  donemTarihi?: string
  logoUrl?: string
}): string {
  const { cari, logoUrl = '/logo.png' } = params
  const status = formatBakiyeStatus(cari.aktif_bakiye)
  const tarihStr = params.donemTarihi || new Date().toLocaleDateString('tr-TR')
  const yonMetni =
    status.type === 'alacak'
      ? 'BORÇLU (Akdağ Elektronik alacaklı)'
      : status.type === 'borc'
        ? 'ALACAKLI (Akdağ Elektronik borçlu)'
        : 'SIFIR BAKİYE (Mutabakat kapalı)'

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Cari Mutabakat Mektubu - ${escapeHtml(cari.unvan)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; color: #111827; font-size: 10.5pt; line-height: 1.55; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #DA291C; padding-bottom: 12px; margin-bottom: 22px; }
    .brand-wrap { display: flex; align-items: center; gap: 14px; }
    .brand-logo { height: 54px; width: auto; object-fit: contain; display: block; }
    .meta { text-align: right; font-size: 9pt; color: #4b5563; }
    h1 { text-align: center; font-size: 14pt; text-transform: uppercase; letter-spacing: 1px; margin: 10px 0 22px; }
    .box { border: 1px solid #d1d5db; border-radius: 6px; padding: 14px 16px; background: #f9fafb; margin: 14px 0; }
    .row { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #e5e7eb; }
    .row:last-child { border-bottom: none; }
    .amount-box { border: 2px solid #111827; border-radius: 6px; padding: 16px; text-align: center; margin: 20px 0; background: #fff; }
    .amount { font-size: 20pt; font-weight: 900; margin: 6px 0; color: ${status.type === 'alacak' ? '#b91c1c' : status.type === 'borc' ? '#047857' : '#111827'}; }
    .checks { display: flex; gap: 36px; margin: 22px 0; font-weight: 700; }
    .check-item { display: flex; align-items: center; gap: 8px; }
    .square { width: 18px; height: 18px; border: 2px solid #111827; display: inline-block; }
    .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 34px; }
    .sign-card { border: 1px solid #d1d5db; border-radius: 6px; padding: 14px; min-height: 120px; }
    .sign-title { font-size: 9pt; font-weight: 800; text-transform: uppercase; color: #374151; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; margin-bottom: 8px; }
    .note { font-size: 8.5pt; color: #4b5563; margin-top: 22px; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand-wrap">
      <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" class="brand-logo" />
      <div style="font-size:8.5pt;color:#4b5563;line-height:1.45;">Cumhuriyet Mah. Sur Cad. No:17/A, Melikgazi / Kayseri<br/>Tel: 0850 305 38 70 • akdagelektronik.com</div>
    </div>
    <div class="meta">
      <div><strong>Tarih:</strong> ${escapeHtml(tarihStr)}</div>
      <div><strong>Cari Kodu:</strong> ${escapeHtml(cari.cari_kodu)}</div>
      <div><strong>Dönem:</strong> ${escapeHtml(cari.aktif_yil)}</div>
    </div>
  </div>

  <h1>Cari Hesap Mutabakat Mektubu</h1>

  <div class="box">
    <div class="row"><span><strong>Firma / Kişi Ünvanı</strong></span><span>${escapeHtml(cari.unvan)}</span></div>
    ${cari.yetkili ? `<div class="row"><span><strong>Yetkili</strong></span><span>${escapeHtml(cari.yetkili)}</span></div>` : ''}
    ${cari.vergi_dairesi || cari.vergi_no || cari.tc_kimlik_no ? `<div class="row"><span><strong>Vergi Dairesi / No</strong></span><span>${escapeHtml([cari.vergi_dairesi, cari.vergi_no || cari.tc_kimlik_no].filter(Boolean).join(' / '))}</span></div>` : ''}
    ${cari.il || cari.ilce || cari.adres ? `<div class="row"><span><strong>Adres</strong></span><span>${escapeHtml([cari.adres, cari.ilce, cari.il].filter(Boolean).join(' '))}</span></div>` : ''}
  </div>

  <p>Sayın Yetkili,</p>
  <p>
    Şirketimiz nezdindeki cari hesabınızın <strong>${escapeHtml(tarihStr)}</strong> tarihi ve
    <strong>${escapeHtml(cari.aktif_yil)}</strong> hesap dönemi itibarıyla bakiyesi aşağıda belirtilmiştir.
    Kayıtlarınızla karşılaştırarak mutabakat durumunuzu kaşe ve imzalı olarak tarafımıza iletmenizi rica ederiz.
  </p>

  <div class="amount-box">
    <div style="font-size:9pt;text-transform:uppercase;letter-spacing:1px;color:#4b5563;">Mutabakat Bakiyesi</div>
    <div class="amount">${escapeHtml(formatCariTl(status.absValue))}</div>
    <div style="font-size:10pt;font-weight:700;">${escapeHtml(yonMetni)}</div>
  </div>

  <div class="checks">
    <div class="check-item"><span class="square"></span> MUTABIKIZ</div>
    <div class="check-item"><span class="square"></span> MUTABIK DEĞİLİZ (Ekstre ilişiktedir)</div>
  </div>

  <div class="signs">
    <div class="sign-card">
      <div class="sign-title">Akdağ Elektronik</div>
      <div style="font-size:8.5pt;color:#6b7280;">Kaşe / Yetkili İmza</div>
    </div>
    <div class="sign-card">
      <div class="sign-title">${escapeHtml(cari.unvan)}</div>
      <div style="font-size:8.5pt;color:#6b7280;">Kaşe / Yetkili İmza / Tarih</div>
    </div>
  </div>

  <div class="note">
    Not: Bu mektubun tebliğinden itibaren 7 (yedi) iş günü içinde yazılı itirazda bulunulmadığı takdirde, Türk Ticaret Kanunu'nun ilgili hükümleri uyarınca yukarıdaki bakiye mutabık kabul edilmiş sayılır.
  </div>
  ${PRINT_AFTER_IMAGES_SCRIPT}
</body>
</html>`
}

/**
 * Antetli, A4 yazdırılabilir tekil Fatura / Satış Bilgi Fişi HTML üretir.
 */
export function buildCariFaturaHtml(params: {
  cari: CariHesapRow
  fatura: CariFaturaRow
  logoUrl?: string
}): string {
  const { cari, fatura, logoUrl = '/logo.png' } = params
  const lines = fatura.kalemler || []
  const belgeTarihi = fatura.tarih ? new Date(fatura.tarih).toLocaleDateString('tr-TR') : '-'
  const vadeTarihi = fatura.vade_tarihi ? new Date(fatura.vade_tarihi).toLocaleDateString('tr-TR') : null

  const rowsHtml = lines
    .map(
      (k, idx) => `
      <tr>
        <td style="text-align:center;color:#6b7280;">${idx + 1}</td>
        <td>
          <div style="font-weight:700;color:#111827;">${escapeHtml(k.urun_adi)}</div>
          ${k.stok_kodu ? `<div style="font-size:7.5pt;color:#6b7280;font-family:Consolas,monospace;">Kod: ${escapeHtml(k.stok_kodu)}</div>` : ''}
        </td>
        <td class="num">${escapeHtml(k.miktar)} ${escapeHtml(k.birim || 'AD')}</td>
        <td class="num">${escapeHtml(formatCariTl(k.birim_fiyat_tl))}</td>
        <td class="num">%${escapeHtml(k.kdv_orani || 0)}</td>
        <td class="num strong">${escapeHtml(formatCariTl(k.kdvli_toplam_tl || k.toplam_tl))}</td>
      </tr>`
    )
    .join('')

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(fatura.fatura_turu)} - ${escapeHtml(fatura.fatura_no || cari.unvan)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; color: #111827; font-size: 9.5pt; line-height: 1.4; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #DA291C; padding-bottom: 12px; margin-bottom: 16px; }
    .brand-wrap { display: flex; align-items: center; gap: 14px; }
    .brand-logo { height: 52px; width: auto; object-fit: contain; display: block; }
    .badge { background: #111827; color: #fff; padding: 4px 10px; font-size: 8pt; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase; border-radius: 4px; display: inline-block; }
    .doc-no { font-family: Consolas, monospace; font-size: 13pt; font-weight: 900; color: #DA291C; margin-top: 4px; }
    .info-box { border: 1px solid #d1d5db; border-radius: 6px; padding: 12px 14px; background: #f9fafb; margin-bottom: 14px; display: grid; grid-template-columns: 1.6fr 1fr; gap: 12px; }
    .label { font-size: 7.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #6b7280; margin-bottom: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
    th { background: #111827; color: #fff; text-align: left; padding: 7px 6px; font-size: 8pt; }
    td { border-bottom: 1px solid #e5e7eb; padding: 7px 6px; vertical-align: top; }
    tr:nth-child(even) td { background: #f9fafb; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .strong { font-weight: 700; }
    .totals { width: 290px; margin-left: auto; margin-top: 14px; border: 1px solid #d1d5db; border-radius: 6px; padding: 10px 12px; background: #f9fafb; }
    .trow { display: flex; justify-content: space-between; padding: 3px 0; font-size: 9pt; }
    .trow.grand { border-top: 2px solid #111827; margin-top: 6px; padding-top: 6px; font-size: 11.5pt; font-weight: 900; color: #DA291C; }
    .note { margin-top: 14px; padding: 9px 12px; border-left: 3px solid #DA291C; background: #f8fafc; font-size: 8.5pt; }
    .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 30px; }
    .sign { border-top: 1px solid #9ca3af; padding-top: 6px; font-size: 8pt; color: #4b5563; text-align: center; }
    .footer { margin-top: 22px; padding-top: 8px; border-top: 1px solid #e5e7eb; font-size: 7.5pt; color: #6b7280; text-align: center; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand-wrap">
      <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" class="brand-logo" />
      <div style="font-size:8pt;color:#4b5563;line-height:1.45;">
        Cumhuriyet Mah. Sur Cad. No:17/A<br/>Melikgazi / Kayseri • Tel: 0850 305 38 70
      </div>
    </div>
    <div style="text-align:right;">
      <div class="badge">${escapeHtml(fatura.fatura_turu)}</div>
      <div class="doc-no">#${escapeHtml(fatura.fatura_no || fatura.kaynak_blkodu)}</div>
      <div style="font-size:8pt;color:#6b7280;">Tarih: ${escapeHtml(belgeTarihi)}${vadeTarihi ? ` • Vade: ${escapeHtml(vadeTarihi)}` : ''}</div>
    </div>
  </div>

  <div class="info-box">
    <div>
      <div class="label">Firma / Kişi Bilgileri</div>
      <div style="font-size:11pt;font-weight:800;margin-bottom:3px;">${escapeHtml(cari.unvan)}</div>
      ${cari.yetkili ? `<div><strong>Yetkili:</strong> ${escapeHtml(cari.yetkili)}</div>` : ''}
      ${cari.cep_telefonu || cari.telefon1 ? `<div><strong>Tel:</strong> ${escapeHtml([cari.cep_telefonu, cari.telefon1].filter(Boolean).join(' • '))}</div>` : ''}
      ${cari.adres || cari.il ? `<div><strong>Adres:</strong> ${escapeHtml([cari.adres, cari.ilce, cari.il].filter(Boolean).join(' '))}</div>` : ''}
    </div>
    <div>
      <div class="label">Belge &amp; Vergi</div>
      <div><strong>Cari Kodu:</strong> ${escapeHtml(cari.cari_kodu)}</div>
      ${cari.vergi_dairesi || cari.vergi_no || cari.tc_kimlik_no ? `<div><strong>VD / No:</strong> ${escapeHtml([cari.vergi_dairesi, cari.vergi_no || cari.tc_kimlik_no].filter(Boolean).join(' / '))}</div>` : ''}
      <div><strong>Dönem:</strong> ${escapeHtml(fatura.yil)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:28px;text-align:center;">#</th>
        <th>Ürün / Hizmet Açıklaması</th>
        <th class="num">Miktar</th>
        <th class="num">Birim Fiyat</th>
        <th class="num">KDV</th>
        <th class="num">Toplam (KDV D.)</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="6" style="text-align:center;padding:12px;color:#6b7280;">Kalem detayı bulunmamaktadır.</td></tr>'}
    </tbody>
  </table>

  <div class="totals">
    <div class="trow"><span>Ara Toplam</span><span class="num">${escapeHtml(formatCariTl(fatura.ara_toplam))}</span></div>
    ${Number(fatura.iskonto_toplam) > 0 ? `<div class="trow"><span>İskonto</span><span class="num">-${escapeHtml(formatCariTl(fatura.iskonto_toplam))}</span></div>` : ''}
    <div class="trow"><span>KDV Toplamı</span><span class="num">${escapeHtml(formatCariTl(fatura.kdv_toplam))}</span></div>
    <div class="trow grand"><span>GENEL TOPLAM</span><span class="num">${escapeHtml(formatCariTl(fatura.genel_toplam))}</span></div>
  </div>

  ${fatura.aciklama ? `<div class="note"><strong>Açıklama:</strong> ${escapeHtml(fatura.aciklama)}</div>` : ''}

  <div class="signs">
    <div class="sign">Teslim Eden — Akdağ Elektronik<br/>(Kaşe / İmza)</div>
    <div class="sign">Teslim Alan — ${escapeHtml(cari.unvan)}<br/>(Ad Soyad / İmza)</div>
  </div>

  <div class="footer">
    Bu belge bilgi ve mutabakat amaçlıdır, mali e-fatura yerine geçmez. • akdagelektronik.com
  </div>
  ${PRINT_AFTER_IMAGES_SCRIPT}
</body>
</html>`
}

/**
 * Cari listesini Excel uyumlu UTF-8 BOM CSV metnine çevirir (formül enjeksiyon korumalı).
 */
export function buildCariListCsv(cariler: CariHesapRow[]): string {
  const escapeCell = (val: unknown): string => {
    let str = String(val ?? '')
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`
    }
    return `"${str.replace(/"/g, '""')}"`
  }

  const headers = [
    'Cari Kodu',
    'Ünvan / Ad Soyad',
    'Yetkili',
    'Grup',
    'Telefon',
    'İl',
    'İlçe',
    'Vergi Dairesi',
    'Vergi No',
    'Aktif Yıl Borç (TL)',
    'Aktif Yıl Alacak (TL)',
    'Güncel Bakiye (TL)',
    'Durum',
    'Vadesi Geçmiş (TL)',
    'Açık Çek/Senet (TL)',
    'Toplam Satış (TL)',
    'Toplam Alış (TL)',
    'Son İşlem Tarihi',
  ]

  const rows = cariler.map((c) => {
    const status = formatBakiyeStatus(c.aktif_bakiye)
    return [
      c.cari_kodu,
      c.unvan,
      c.yetkili || '',
      c.grubu || '',
      c.cep_telefonu || c.telefon1 || '',
      c.il || '',
      c.ilce || '',
      c.vergi_dairesi || '',
      c.vergi_no || c.tc_kimlik_no || '',
      Number(c.aktif_borc || 0).toFixed(2),
      Number(c.aktif_alacak || 0).toFixed(2),
      Number(c.aktif_bakiye || 0).toFixed(2),
      status.shortLabel,
      Number(c.vadesi_gecmis_tutar || 0).toFixed(2),
      Number(c.acik_cek_senet_tutar || 0).toFixed(2),
      Number(c.toplam_satis_tl || 0).toFixed(2),
      Number(c.toplam_alis_tl || 0).toFixed(2),
      c.son_islem_tarihi ? new Date(c.son_islem_tarihi).toLocaleDateString('tr-TR') : '',
    ]
      .map(escapeCell)
      .join(';')
  })

  return '\uFEFF' + [headers.map(escapeCell).join(';'), ...rows].join('\r\n')
}

export interface CariKasaReportRow {
  tarih: string
  kanal: string
  cari_kodu: string
  cari_unvan: string
  islem_turu: string
  evrak_no: string | null
  aciklama: string | null
  giris: number
  cikis: number
  doviz_birimi: string
  doviz_tutar: number
}

/**
 * Kasa, Banka & POS hareketlerini Excel uyumlu UTF-8 BOM CSV metnine çevirir.
 */
export function buildKasaCsv(rows: CariKasaReportRow[]): string {
  const escapeCell = (val: unknown): string => {
    let str = String(val ?? '')
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`
    }
    return `"${str.replace(/"/g, '""')}"`
  }

  const headers = [
    'Tarih',
    'Kasa / Banka / POS Kanalı',
    'Cari Kodu',
    'Firma / Kişi',
    'İşlem Türü',
    'Evrak No',
    'Açıklama',
    'Giriş / Tahsilat (TL)',
    'Çıkış / Ödeme (TL)',
    'Döviz Birimi',
    'Döviz Tutarı',
  ]

  const body = rows.map((r) =>
    [
      r.tarih ? new Date(r.tarih).toLocaleDateString('tr-TR') : '',
      r.kanal,
      r.cari_kodu,
      r.cari_unvan,
      r.islem_turu,
      r.evrak_no || '',
      r.aciklama || '',
      Number(r.giris || 0).toFixed(2),
      Number(r.cikis || 0).toFixed(2),
      r.doviz_birimi || 'TRY',
      Number(r.doviz_tutar || 0).toFixed(2),
    ]
      .map(escapeCell)
      .join(';')
  )

  return '\uFEFF' + [headers.map(escapeCell).join(';'), ...body].join('\r\n')
}

/**
 * Yazdırılabilir / PDF kaydedilebilir /logo.png başlıklı Kasa & Banka Nakit Akışı raporu.
 */
export function buildCariKasaReportHtml(opts: {
  sirketAdi: string
  donemLabel: string
  kanalLabel: string
  toplamGiris: number
  toplamCikis: number
  netAkis: number
  kanallar: Array<{ kanal: string; giris: number; cikis: number; net: number; islemSayisi: number }>
  rows: CariKasaReportRow[]
  logoUrl?: string
}): string {
  const logoUrl = opts.logoUrl || '/logo.png'
  const kanalHtml = opts.kanallar
    .map(
      (k) => `<tr>
        <td class="strong">${escapeHtml(k.kanal)}</td>
        <td class="num">${escapeHtml(k.islemSayisi)}</td>
        <td class="num" style="color:#047857;">+${escapeHtml(formatCariTl(k.giris))}</td>
        <td class="num" style="color:#b91c1c;">-${escapeHtml(formatCariTl(k.cikis))}</td>
        <td class="num strong">${escapeHtml(formatCariTl(k.net))}</td>
      </tr>`
    )
    .join('')

  const rowHtml = opts.rows
    .map((r) => {
      const tarih = r.tarih ? new Date(r.tarih).toLocaleDateString('tr-TR') : '-'
      const dvz =
        r.doviz_birimi && r.doviz_birimi !== 'TRY' && r.doviz_tutar > 0
          ? formatCariCurrency(r.doviz_tutar, r.doviz_birimi)
          : '-'
      return `<tr>
        <td>${escapeHtml(tarih)}</td>
        <td>${escapeHtml(r.kanal)}</td>
        <td class="strong">${escapeHtml(r.cari_unvan)}</td>
        <td>${escapeHtml(r.islem_turu)}</td>
        <td>${escapeHtml([r.evrak_no, r.aciklama].filter(Boolean).join(' · ') || '-')}</td>
        <td class="num" style="color:#047857;">${r.giris > 0 ? `+${escapeHtml(formatCariTl(r.giris))}` : '-'}</td>
        <td class="num" style="color:#b91c1c;">${r.cikis > 0 ? `-${escapeHtml(formatCariTl(r.cikis))}` : '-'}</td>
        <td class="num">${escapeHtml(dvz)}</td>
      </tr>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Kasa ve Banka Raporu - ${escapeHtml(opts.sirketAdi)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; color: #111827; font-size: 8.5pt; line-height: 1.35; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #DA291C; padding-bottom: 10px; margin-bottom: 12px; }
    .brand-wrap { display: flex; align-items: center; gap: 12px; }
    .brand-logo { height: 44px; width: auto; object-fit: contain; display: block; }
    .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
    .kpi { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px 12px; background: #f9fafb; }
    .kpi .lbl { font-size: 7pt; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px; }
    .kpi .val { font-size: 13pt; font-weight: 900; margin-top: 2px; font-variant-numeric: tabular-nums; }
    h3 { margin: 12px 0 6px; font-size: 9pt; text-transform: uppercase; letter-spacing: 0.5px; color: #111827; }
    table { width: 100%; border-collapse: collapse; font-size: 7.8pt; }
    th { background: #111827; color: #fff; text-align: left; padding: 5px 6px; font-size: 7.5pt; }
    td { border-bottom: 1px solid #e5e7eb; padding: 4px 6px; vertical-align: top; }
    tr:nth-child(even) td { background: #f9fafb; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .strong { font-weight: 700; }
    .footer { margin-top: 14px; padding-top: 6px; border-top: 1px solid #e5e7eb; font-size: 7pt; color: #6b7280; text-align: center; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand-wrap">
      <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" class="brand-logo" />
      <div style="font-size:8pt;color:#4b5563;">
        <strong>${escapeHtml(opts.sirketAdi)}</strong><br/>Kasa, Banka &amp; POS Nakit Akışı Raporu
      </div>
    </div>
    <div style="text-align:right;font-size:8pt;color:#4b5563;">
      <div><strong>Dönem:</strong> ${escapeHtml(opts.donemLabel)}</div>
      <div><strong>Kanal:</strong> ${escapeHtml(opts.kanalLabel)}</div>
      <div><strong>Tarih:</strong> ${escapeHtml(new Date().toLocaleDateString('tr-TR'))}</div>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Toplam Giriş (Tahsilat)</div><div class="val" style="color:#047857;">+${escapeHtml(formatCariTl(opts.toplamGiris))}</div></div>
    <div class="kpi"><div class="lbl">Toplam Çıkış (Ödeme)</div><div class="val" style="color:#b91c1c;">-${escapeHtml(formatCariTl(opts.toplamCikis))}</div></div>
    <div class="kpi"><div class="lbl">Net Nakit Akışı</div><div class="val">${escapeHtml(formatCariTl(opts.netAkis))}</div></div>
  </div>
  <h3>Kanal Bazlı Özet</h3>
  <table>
    <thead><tr><th>Kasa / Banka / POS</th><th class="num">İşlem</th><th class="num">Giriş</th><th class="num">Çıkış</th><th class="num">Net</th></tr></thead>
    <tbody>${kanalHtml || '<tr><td colspan="5" style="text-align:center;color:#6b7280;">Kayıt yok</td></tr>'}</tbody>
  </table>
  <h3>Hareket Detayları (${opts.rows.length} işlem)</h3>
  <table>
    <thead><tr><th>Tarih</th><th>Kanal</th><th>Firma / Kişi</th><th>İşlem</th><th>Evrak / Açıklama</th><th class="num">Giriş</th><th class="num">Çıkış</th><th class="num">Döviz</th></tr></thead>
    <tbody>${rowHtml || '<tr><td colspan="8" style="text-align:center;color:#6b7280;">Hareket bulunamadı</td></tr>'}</tbody>
  </table>
  <div class="footer">Akdağ Elektronik Cari Programı • Bilgi ve iç kontrol amaçlıdır.</div>
  ${PRINT_AFTER_IMAGES_SCRIPT}
</body>
</html>`
}

export const CARI_TOUR_STORAGE_KEY = 'akdag-cari-tour-dismissed-v1'
