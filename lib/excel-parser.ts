import { normalizeParaBirimi, type ParaBirimiCode } from './kur'

export interface ColumnMapping {
  urun_kodu: number | null
  marka: number | null
  urun_adi: number | null
  aciklama: number | null
  liste_fiyati: number | null
  bayi_fiyati: number | null
  para_birimi: number | null
  stok_adedi: number | null
  barkod: number | null
}

function normalizeHeader(input: unknown): string {
  return String(input ?? '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ş/g, 's')
    .replace(/ş/g, 's')
    .replace(/Ğ/g, 'g')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/Ö/g, 'o')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'c')
    .replace(/ç/g, 'c')
    .toLowerCase()
    .replace(/[._\-/\\():;,"']+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const HEADER_RULES: Array<{ field: keyof ColumnMapping; exact: string[]; includes: string[] }> = [
  {
    field: 'urun_kodu',
    exact: ['urun kodu', 'stok kodu', 'model kodu', 'kod', 'sku', 'code', 'part no', 'parca kodu', 'item code'],
    includes: ['urun kodu', 'stok kodu', 'model kodu', 'parca kodu', 'sku', 'part no', 'item code', 'product code'],
  },
  {
    field: 'marka',
    exact: ['marka', 'markasi', 'brand', 'uretici', 'firma', 'manufacturer'],
    includes: ['marka', 'brand', 'uretici'],
  },
  {
    field: 'urun_adi',
    exact: ['urun adi', 'urun ad', 'stok adi', 'adi', 'ad', 'isim', 'baslik', 'urun', 'name', 'title', 'product name'],
    includes: ['urun adi', 'stok adi', 'product name', 'urun isim', 'item name'],
  },
  {
    field: 'aciklama',
    exact: ['aciklama', 'urun aciklamasi', 'detay', 'ozellikler', 'ozellik', 'teknik ozellik', 'not', 'notlar', 'description', 'details'],
    includes: ['aciklama', 'description', 'ozellik', 'detay'],
  },
  {
    field: 'bayi_fiyati',
    exact: ['bayi fiyati', 'bayi fiyat', 'bayi', 'toptan', 'toptan fiyat', 'toptan fiyati', 'alis fiyati', 'net fiyat', 'dealer price', 'wholesale'],
    includes: ['bayi', 'toptan', 'dealer', 'wholesale', 'net fiyat'],
  },
  {
    field: 'liste_fiyati',
    exact: ['liste fiyati', 'liste fiyat', 'satis fiyati', 'satis fiyat', 'perakende', 'perakende fiyat', 'fiyat', 'tutar', 'price', 'list price', 'msrp', 'rrp'],
    includes: ['liste fiyat', 'satis fiyat', 'perakende', 'list price', 'unit price', 'fiyat', 'price'],
  },
  {
    field: 'para_birimi',
    exact: ['para birimi', 'doviz', 'doviz tipi', 'doviz cinsi', 'birim', 'pb', 'currency', 'curr'],
    includes: ['para birimi', 'doviz', 'currency'],
  },
  {
    field: 'stok_adedi',
    exact: ['stok', 'stok adedi', 'stok miktari', 'adet', 'miktar', 'envanter', 'qty', 'quantity', 'stock'],
    includes: ['stok adet', 'stok aded', 'stok miktar', 'quantity', 'stock'],
  },
  {
    field: 'barkod',
    exact: ['barkod', 'barkodu', 'barcode', 'ean', 'ean13', 'ean 13', 'upc', 'gtin'],
    includes: ['barkod', 'barcode', 'ean', 'gtin'],
  },
]

const MODEL_FALLBACK_HEADERS = ['model', 'model adi', 'model name', 'model no', 'product', 'item', 'parca adi']

const IMAGE_HEADER_KEYWORDS = ['gorsel', 'resim', 'foto', 'fotograf', 'image', 'photo', 'pic', 'picture']

function isImageHeader(header: string): boolean {
  const norm = normalizeHeader(header)
  if (!norm) return false
  return IMAGE_HEADER_KEYWORDS.some((kw) => norm === kw || norm.includes(kw))
}

/**
 * Başlık satırından otomatik görsel/fotoğraf sütun indeksini tespit eder (yoksa null).
 */
export function detectImageColumn(headers: string[]): number | null {
  for (let i = 0; i < headers.length; i++) {
    if (isImageHeader(headers[i])) return i
  }
  return null
}

function matchField(header: string): keyof ColumnMapping | null {
  const norm = normalizeHeader(header)
  if (!norm) return null

  // Önce tam eşleşme
  for (const rule of HEADER_RULES) {
    if (rule.exact.includes(norm)) return rule.field
  }

  // Sonra içerme eşleşmesi (bayi_fiyati liste_fiyati'ndan önce kontrol edilir!)
  for (const rule of HEADER_RULES) {
    if (rule.includes.some((kw) => norm.includes(kw))) {
      // "barkod" kelimesinin "kod" gibi yakalanmaması zaten kurallarda güvenli
      // "stok kodu"nun "stok_adedi" olarak yakalanmaması
      if (rule.field === 'stok_adedi' && norm.includes('kod')) continue
      if (rule.field === 'liste_fiyati' && (norm.includes('bayi') || norm.includes('toptan') || norm.includes('alis') || norm.includes('kdv dahil'))) {
        // KDV hariç / liste önceliği korunur; bayi/toptan ayrı alana gider
        if (norm.includes('bayi') || norm.includes('toptan') || norm.includes('alis')) continue
      }
      return rule.field
    }
  }

  return null
}

/**
 * Excel sayfasındaki ilk 30 satırı tarar; en çok tanınan başlık sütunu içeren satır indeksini döner.
 * (Firmaların üstte logo / tarih / başlık bıraktığı listelerde otomatik doğru satırı bulur.)
 */
export function detectHeaderRow(rows: unknown[][]): number {
  let bestRow = 0
  let bestScore = 0
  const maxScan = Math.min(rows.length, 30)

  for (let i = 0; i < maxScan; i++) {
    const row = rows[i]
    if (!Array.isArray(row) || row.length === 0) continue

    const matchedFields = new Set<string>()
    let nonEmpty = 0
    for (const cell of row) {
      const text = String(cell ?? '').trim()
      if (!text) continue
      nonEmpty++
      const field = matchField(text)
      if (field) matchedFields.add(field)
      else if (MODEL_FALLBACK_HEADERS.includes(normalizeHeader(text))) matchedFields.add('__model__')
      else if (isImageHeader(text)) matchedFields.add('__image__')
    }

    const score = matchedFields.size * 10 + (nonEmpty >= 3 ? 1 : 0)
    if (matchedFields.size >= 2 && score > bestScore) {
      bestScore = score
      bestRow = i
    }
  }

  return bestRow
}

/**
 * Başlık satırından otomatik sütun eşleştirmesi üretir.
 */
export function autoMapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {
    urun_kodu: null,
    marka: null,
    urun_adi: null,
    aciklama: null,
    liste_fiyati: null,
    bayi_fiyati: null,
    para_birimi: null,
    stok_adedi: null,
    barkod: null,
  }

  // 1. tur: tam eşleşmeler
  headers.forEach((h, idx) => {
    const norm = normalizeHeader(h)
    if (!norm) return
    for (const rule of HEADER_RULES) {
      if (mapping[rule.field] === null && rule.exact.includes(norm)) {
        mapping[rule.field] = idx
        return
      }
    }
  })

  // 2. tur: kısmi eşleşmeler
  headers.forEach((h, idx) => {
    if (Object.values(mapping).includes(idx)) return
    const field = matchField(h)
    if (field && mapping[field] === null) {
      mapping[field] = idx
    }
  })

  // 3. tur: SKU + MODEL gibi listelerde kullanılmamış "Model" sütununu Ürün Adı'na (veya yoksa Ürün Kodu'na) ata
  headers.forEach((h, idx) => {
    if (Object.values(mapping).includes(idx)) return
    const norm = normalizeHeader(h)
    if (!MODEL_FALLBACK_HEADERS.includes(norm)) return
    if (mapping.urun_adi === null) {
      mapping.urun_adi = idx
    } else if (mapping.urun_kodu === null) {
      mapping.urun_kodu = idx
    }
  })

  return mapping
}

const COVER_SHEET_EXACT = new Set([
  'anasayfa',
  'ana sayfa',
  'kapak',
  'index',
  'indeks',
  'icindekiler',
  'ozet',
  'summary',
  'cover',
  'home',
  'readme',
  'bilgi',
  'info',
  'menu',
  'genel',
  'fiyat listesi',
])

/**
 * Excel sekmesinin kapak/içindekiler/bilgi sayfası olup olmadığını kontrol eder.
 */
export function isCoverSheetName(sheetName: string): boolean {
  const norm = normalizeHeader(sheetName)
  if (!norm) return true
  return COVER_SHEET_EXACT.has(norm)
}

const GENERIC_NON_BRAND_EXACT = new Set([
  'urunler',
  'urun listesi',
  'liste',
  'products',
  'data',
  'tumu',
  'tum urunler',
])

const DEFAULT_KNOWN_BRANDS = [
  'AKG',
  'JBL',
  'CROWN',
  'DBX',
  'BSS',
  'AMX',
  'MARTIN',
  'JEM',
  'SOUNDCRAFT',
  'SHURE',
  'SENNHEISER',
  'YAMAHA',
  'BEHRINGER',
  'RCF',
  'ALLEN&HEATH',
  'LD SYSTEMS',
  'ELECTRO-VOICE',
  'DYNACORD',
  'QSC',
  'MACKIE',
  'ALTO',
  'AUDAC',
  'BOSE',
  'MIDAS',
  'TURBOSOUND',
  'KLARK TEKNIK',
  'TANNOY',
  'LAB GRUPPEN',
  'CLAY PAKY',
  'ROBE',
  'CHAUVET',
  'AVOLITES',
  'NOVASTAR',
  'EPSON',
  'PANASONIC',
  'NEUTRIK',
  'KLOTZ',
  'SOMMER',
  'CORDIAL',
]

const FILENAME_NOISE_TOKENS = new Set([
  'fiyat',
  'listesi',
  'liste',
  'list',
  'price',
  'prices',
  'pricelist',
  'katalog',
  'catalog',
  'catalogue',
  'retail',
  'tour',
  'pro',
  'audio',
  'lighting',
  'commercial',
  'install',
  'studio',
  'live',
  'dj',
  'accessories',
  'aksesuar',
  'bayi',
  'perakende',
  'yeni',
  'guncel',
  'final',
  'usd',
  'eur',
  'try',
  'tl',
  'harman',
  'sf',
  'ertekin',
  'zuhal',
  'dore',
  'compel',
  'asimetrik',
  'elit',
  'akdag',
  'turkiye',
  'turkey',
  'tr',
  'eu',
  'kdv',
  'haric',
  'dahil',
  'urun',
  'urunler',
  'products',
  'data',
  'tumu',
  'tum',
])

/**
 * Dosya veya sekme adından marka adını akıllıca çıkarır:
 * - Önce bilinen markalar (DB + yaygın Pro Audio/Işık/Görüntü markaları) ile kelime sınırı eşleşmesi yapar.
 * - Eşleşme yoksa tarih, yıl, sürüm, distribütör adı ve fiyat listesi kelimelerini temizler.
 * Örn: "Harman AKG 20260910" -> "AKG"
 *      "Harman_JBL_TOUR_20260910" -> "JBL"
 *      "Ertekin_YeniMarka_20260910_Fiyat_Listesi" -> "YeniMarka"
 *      "Fiyat_Listesi_20260910" -> null
 */
export function extractBrandFromName(
  rawName: string,
  knownBrands: string[] = []
): string | null {
  const spaced = String(rawName ?? '')
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!spaced) return null
  if (isCoverSheetName(spaced)) return null

  const normFull = normalizeHeader(spaced)
  if (!normFull) return null
  if (/^sheet\s*\d*$/i.test(normFull) || /^sayfa\s*\d*$/i.test(normFull)) return null
  if (GENERIC_NON_BRAND_EXACT.has(normFull)) return null

  // Pass 1: Bilinen marka eşleşmesi (DB'deki markaların yazımı öncelikli, en uzun eşleşme kazanır)
  const candidateMap = new Map<string, string>()
  for (const b of DEFAULT_KNOWN_BRANDS) {
    const k = normalizeHeader(b)
    if (k && k.length >= 2 && !FILENAME_NOISE_TOKENS.has(k)) {
      candidateMap.set(k, b)
    }
  }
  for (const b of knownBrands) {
    const clean = String(b ?? '').trim()
    const k = normalizeHeader(clean)
    if (k && k.length >= 2 && !FILENAME_NOISE_TOKENS.has(k)) {
      candidateMap.set(k, clean) // DB yazımı öncelikli
    }
  }

  const paddedHaystack = ` ${normFull} `
  const sortedCandidates = Array.from(candidateMap.entries()).sort(
    (a, b) => b[0].length - a[0].length
  )
  for (const [normBrand, displayBrand] of sortedCandidates) {
    if (paddedHaystack.includes(` ${normBrand} `)) {
      return displayBrand
    }
  }

  // Pass 2: Yeni markalar için kural tabanlı temizleme (tarih, yıl, sürüm, gürültü kelimeler)
  const rawTokens = spaced
    .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ')
    .replace(/\b\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)

  const keptTokens: string[] = []
  for (const tok of rawTokens) {
    const cleanTok = tok.replace(/^[()[\],.;:]+|[()[\],.;:]+$/g, '').trim()
    if (!cleanTok) continue
    const normTok = normalizeHeader(cleanTok)
    if (!normTok) continue
    if (/^\d{6,8}$/.test(normTok)) continue // 20260910, 10092026
    if (/^20\d{2}$/.test(normTok)) continue // 2024, 2025, 2026
    if (/^\d+$/.test(normTok)) continue // salt sayılar
    if (/^(?:v|rev|r)\d+(?:\.\d+)?$/i.test(normTok)) continue // v2, rev1
    if (FILENAME_NOISE_TOKENS.has(normTok)) continue
    keptTokens.push(cleanTok)
  }

  if (keptTokens.length === 0) return null
  return keptTokens.join(' ').trim()
}

/**
 * Excel sekme adından marka adını temizler (örn: "AKG RETAIL" -> "AKG", "ANASAYFA" -> null).
 */
export function cleanBrandFromSheetName(sheetName: string): string | null {
  return extractBrandFromName(sheetName)
}

function normalizeAlnumTr(input: string): string {
  return String(input ?? '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ş/g, 's')
    .replace(/ş/g, 's')
    .replace(/Ğ/g, 'g')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/Ö/g, 'o')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'c')
    .replace(/ç/g, 'c')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

/**
 * İsteğe bağlı olarak markayı ürün adının başına ekler (zaten marka ile başlıyorsa tekrar eklemez).
 * Örn: composeProductName('AKG', 'K52', true) -> 'AKG K52'
 *      composeProductName('AKG', 'AKG K52', true) -> 'AKG K52'
 */
export function composeProductName(
  brand: string | null,
  rawName: string,
  prependBrand: boolean
): string {
  const cleanName = String(rawName ?? '').replace(/\s+/g, ' ').trim()
  if (!cleanName) return ''
  const cleanBrand = String(brand ?? '').replace(/\s+/g, ' ').trim()
  if (!prependBrand || !cleanBrand) return cleanName

  const normName = normalizeAlnumTr(cleanName)
  const normBrand = normalizeAlnumTr(cleanBrand)
  if (!normBrand || normName.startsWith(normBrand)) return cleanName

  return `${cleanBrand} ${cleanName}`
}

/**
 * Yalnızca fiyatı, ürün kodu ve barkodu aynı anda boş olan ara başlık/banner satırlarını (örn. "HEADPHONES") tespit eder.
 */
export function isSectionDividerRow(params: {
  urunAdi: string
  urunKodu: string | null
  listeFiyati: number | null
  bayiFiyati: number | null
  barkod: string | null
  aciklama: string | null
  nonEmptyCellCount: number
}): boolean {
  const { urunAdi, urunKodu, listeFiyati, bayiFiyati, barkod, aciklama, nonEmptyCellCount } = params
  if (listeFiyati !== null || bayiFiyati !== null) return false
  if (urunKodu && urunKodu.trim()) return false
  if (barkod && barkod.trim()) return false
  if (nonEmptyCellCount > 2) return false
  const cleanDesc = String(aciklama ?? '').trim()
  if (cleanDesc && cleanDesc !== String(urunAdi ?? '').trim()) return false
  return true
}

/**
 * Satırda açık Bayi Fiyatı yoksa isteğe bağlı iskonto oranından hesaplar; varsa dokunmadan döner.
 */
export function calculateDiscountedDealerPrice(
  listeFiyati: number | null,
  explicitBayiFiyati: number | null,
  discountPercent: number | null
): number | null {
  if (explicitBayiFiyati !== null) return explicitBayiFiyati
  if (
    listeFiyati !== null &&
    listeFiyati > 0 &&
    discountPercent !== null &&
    Number.isFinite(discountPercent) &&
    discountPercent > 0 &&
    discountPercent < 100
  ) {
    return Math.round(listeFiyati * (1 - discountPercent / 100) * 100) / 100
  }
  return null
}

function detectCurrencyToken(text: string): ParaBirimiCode | null {
  const upper = text.toLocaleUpperCase('tr-TR')
  if (text.includes('$') || /(^|[^A-ZÇĞİÖŞÜ])(USD|DOLAR|DOLLAR)([^A-ZÇĞİÖŞÜ]|$)/.test(upper)) {
    return 'USD'
  }
  if (text.includes('€') || /(^|[^A-ZÇĞİÖŞÜ])(EUR|EURO|AVRO)([^A-ZÇĞİÖŞÜ]|$)/.test(upper)) {
    return 'EUR'
  }
  if (text.includes('₺') || /(^|[^A-ZÇĞİÖŞÜ])(TL|TRY)([^A-ZÇĞİÖŞÜ]|$)/.test(upper)) {
    return 'TRY'
  }
  return null
}

/**
 * Türkçe ve İngilizce formatlı Excel fiyatlarını güvenle sayıya ve para birimine çevirir.
 * Örn:
 *  - 1250.5 -> { amount: 1250.5, detectedCurrency: null }
 *  - "1.250,50 ₺" -> { amount: 1250.5, detectedCurrency: 'TRY' }
 *  - "$1,250.50" -> { amount: 1250.5, detectedCurrency: 'USD' }
 *  - "450 Dolar" / "450USD" -> { amount: 450, detectedCurrency: 'USD' }
 *  - "€ 320,00" / "320 Euro" / "320EUR" -> { amount: 320, detectedCurrency: 'EUR' }
 */
export function parseExcelPrice(raw: unknown): {
  amount: number | null
  detectedCurrency: ParaBirimiCode | null
} {
  if (raw === null || raw === undefined || raw === '') {
    return { amount: null, detectedCurrency: null }
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return { amount: null, detectedCurrency: null }
    return { amount: Math.round(raw * 100) / 100, detectedCurrency: null }
  }

  const text = String(raw).trim()
  if (!text || text === '-' || text === '--') {
    return { amount: null, detectedCurrency: null }
  }

  const detectedCurrency = detectCurrencyToken(text)

  // Sadece rakam, nokta, virgül ve eksi işaretini bırak
  let cleaned = text.replace(/[^\d.,-]/g, '').trim()
  // Başta/sonda kalmış nokta/virgülleri temizle (ör. "450.- TL" -> "450")
  cleaned = cleaned.replace(/^[.,]+|[.,]+$/g, '')
  if (!cleaned || cleaned === '-') {
    return { amount: null, detectedCurrency }
  }

  const lastComma = cleaned.lastIndexOf(',')
  const lastDot = cleaned.lastIndexOf('.')

  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      // Türkçe format: 1.250,50
      cleaned = cleaned.replace(/\./g, '').replace(',', '.')
    } else {
      // ABD/İngilizce format: 1,250.50
      cleaned = cleaned.replace(/,/g, '')
    }
  } else if (lastComma > -1) {
    const commaCount = (cleaned.match(/,/g) || []).length
    if (commaCount > 1 || /^-?\d{1,3},\d{3}$/.test(cleaned)) {
      // 1,250,000 veya Excel #,##0 biçimi: 1,000 / 1,250 / 12,500
      cleaned = cleaned.replace(/,/g, '')
    } else {
      cleaned = cleaned.replace(',', '.')
    }
  } else if (lastDot > -1) {
    const dotCount = (cleaned.match(/\./g) || []).length
    if (dotCount > 1 || /^-?\d{1,3}\.\d{3}$/.test(cleaned)) {
      // 1.250.000 veya Türkçe binlik biçimi: 1.000 / 1.250 / 12.500
      cleaned = cleaned.replace(/\./g, '')
    }
  }

  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { amount: null, detectedCurrency }
  }
  return { amount: Math.round(parsed * 100) / 100, detectedCurrency }
}

/**
 * Hücre değerini güvenli para birimi koduna dönüştürür.
 */
export function resolveCurrency(
  explicitCell: unknown,
  detectedFromPrice: ParaBirimiCode | null,
  fallback: ParaBirimiCode
): ParaBirimiCode {
  const cellStr = String(explicitCell ?? '').trim()
  if (cellStr) {
    const wordDetected = detectCurrencyToken(cellStr)
    if (wordDetected) return wordDetected
    return normalizeParaBirimi(cellStr, detectedFromPrice || fallback)
  }
  return detectedFromPrice || fallback
}

/**
 * Türkçe karakter uyumlu SEO ürün slug üreticisi.
 */
export function generateProductSlug(text: string): string {
  const trMap: Record<string, string> = {
    ç: 'c',
    ğ: 'g',
    ı: 'i',
    ö: 'o',
    ş: 's',
    ü: 'u',
    Ç: 'c',
    Ğ: 'g',
    İ: 'i',
    I: 'i',
    Ö: 'o',
    Ş: 's',
    Ü: 'u',
  }
  return text
    .replace(/[çğıöşüÇĞİIÖŞÜ]/g, (match) => trMap[match] || match)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140)
}
