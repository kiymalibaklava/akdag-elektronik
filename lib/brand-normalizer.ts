const EMPTY_BRAND_VALUES = new Set(['-', '--', 'yok', 'belirtilmemis', 'belirtilmedi', 'null', 'none', 'n/a', 'na'])

/**
 * Akdağ kataloğunda bilinen yazım varyantları (filtre ve SEO tutarlılığı için)
 */
const KNOWN_BRAND_ALIASES: Record<string, string> = {
  'ld system': 'LD SYSTEMS',
  'ld systems': 'LD SYSTEMS',
  'allen health': 'ALLEN&HEATH',
  'allen heath': 'ALLEN&HEATH',
  'allen and heath': 'ALLEN&HEATH',
  'allen&health': 'ALLEN&HEATH',
  'allen&heath': 'ALLEN&HEATH',
  'machtig': 'MACHTİG',
  'macktig': 'MACHTİG',
}

/**
 * Türkçe karakter ve noktalama duyarsız karşılaştırma anahtarı üretir.
 * Örn: "Audio-Technica", "AUDIO TECHNICA", "audio  technica" -> "audio technica"
 * Örn: "İBANEZ", "ibanez", "Ibanez" -> "ibanez"
 */
export function brandKey(raw: string): string {
  return raw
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
    .replace(/[._\-/\\,;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function toTurkishTitleWord(word: string): string {
  if (!word) return ''
  // Kısa kısaltma (RCF, JBL, QSC, AKG, DBX, EV, DAS) veya rakam içeren kodlar büyük harf kalır
  if (word.length <= 3 && /^[a-zA-ZçğıöşüÇĞİÖŞÜ]+$/.test(word)) {
    return word.toLocaleUpperCase('tr-TR')
  }
  const first = word.charAt(0).toLocaleUpperCase('tr-TR')
  const rest = word.slice(1).toLocaleLowerCase('tr-TR')
  return first + rest
}

/**
 * Veritabanında daha önce hiç bulunmayan yeni bir marka adını temiz ve tutarlı biçime sokar.
 */
export function formatNewBrandName(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  if (!collapsed) return ''

  // Tek kelimelik <=4 karakter alfanümerik kısaltmalar (jbl -> JBL, rcf -> RCF, shur değil)
  if (!collapsed.includes(' ') && !collapsed.includes('-') && collapsed.length <= 4 && /^[a-zA-Z0-9]+$/.test(collapsed)) {
    return collapsed.toUpperCase()
  }

  // Bilerek karışık harfle yazılmışsa (ör. Audio-Technica, dBTechnologies) dokunma
  const hasUpper = /[A-ZÇĞİÖŞÜ]/.test(collapsed)
  const hasLower = /[a-zçğıöşü]/.test(collapsed)
  if (hasUpper && hasLower) {
    return collapsed
  }

  // Tamamı büyük veya tamamı küçük yazılmışsa düzgün Title Case yap
  return collapsed
    .split(' ')
    .map((token) =>
      token
        .split('-')
        .map((part) => toTurkishTitleWord(part))
        .join('-')
    )
    .join(' ')
}

/**
 * Mevcut ürünlerdeki markalardan en sık kullanılan yazımı kanonik değer olarak seçer.
 */
export function buildBrandIndex(existingBrands: Array<string | null | undefined>): Map<string, string> {
  const freqByKey = new Map<string, Map<string, number>>()

  for (const raw of existingBrands) {
    const clean = (raw || '').replace(/\s+/g, ' ').trim()
    if (!clean) continue
    const key = brandKey(clean)
    if (!key || EMPTY_BRAND_VALUES.has(key)) continue

    let variantMap = freqByKey.get(key)
    if (!variantMap) {
      variantMap = new Map<string, number>()
      freqByKey.set(key, variantMap)
    }
    variantMap.set(clean, (variantMap.get(clean) || 0) + 1)
  }

  const index = new Map<string, string>()
  freqByKey.forEach((variantMap, key) => {
    let best = ''
    let bestCount = -1
    variantMap.forEach((count, label) => {
      if (count > bestCount || (count === bestCount && label.length > 0 && best === '')) {
        best = label
        bestCount = count
      }
    })
    if (best) index.set(key, best)
  })

  return index
}

/**
 * Marka adını mevcut veritabanı ve aynı parti içindeki daha önce görülen markalarla eşleştirerek
 * büyük/küçük harf farkıyla mükerrer marka oluşmasını kesin olarak engeller.
 */
export function resolveCanonicalBrand(
  raw: string | null | undefined,
  brandIndex: Map<string, string>
): { canonical: string | null; matchedExisting: boolean } {
  const clean = (raw || '').replace(/\s+/g, ' ').trim()
  if (!clean) {
    return { canonical: null, matchedExisting: false }
  }

  const key = brandKey(clean)
  if (!key || EMPTY_BRAND_VALUES.has(key)) {
    return { canonical: null, matchedExisting: false }
  }

  const aliasKey = key.replace(/\s*&\s*/g, ' ').replace(/\s+/g, ' ').trim()
  const knownAlias = KNOWN_BRAND_ALIASES[key] || KNOWN_BRAND_ALIASES[aliasKey]
  if (knownAlias) {
    const matchedExisting = brandIndex.has(brandKey(knownAlias)) || brandIndex.has(key)
    brandIndex.set(key, knownAlias)
    return { canonical: knownAlias, matchedExisting }
  }

  const existing = brandIndex.get(key)
  if (existing) {
    return { canonical: existing, matchedExisting: true }
  }

  const formatted = formatNewBrandName(clean)
  brandIndex.set(key, formatted)
  return { canonical: formatted, matchedExisting: false }
}
