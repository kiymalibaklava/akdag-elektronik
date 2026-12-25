import { brandKey } from './brand-normalizer'

export type ProductMatchBy = 'model_kodu' | 'barkod' | 'ad_marka'

export interface CatalogProductStub {
  id: string
  ad: string
  marka: string | null
  model_kodu: string | null
  barkod: string | null
  fiyat: number | null
  para_birimi: string | null
  bayi_fiyati: number | null
  bayi_para_birimi: string | null
  fotograflar: string[] | null
  slug: string | null
}

export interface ProductMatchResult {
  product: CatalogProductStub
  matched_by: ProductMatchBy
}

export interface CatalogMatchIndex {
  byExactCode: Map<string, CatalogProductStub>
  byCompactCode: Map<string, CatalogProductStub>
  byBarcode: Map<string, CatalogProductStub>
  byBrandAndModel: Map<string, CatalogProductStub>
  byFullName: Map<string, CatalogProductStub>
}

export function normalizeCodeKey(code?: string | null): string {
  return String(code ?? '').trim().toLocaleUpperCase('tr-TR')
}

export function normalizeCompactCodeKey(code?: string | null): string {
  const key = normalizeCodeKey(code).replace(/[\s\-_./\\]+/g, '')
  return key.length >= 4 ? key : ''
}

export function normalizeBarcodeKey(barkod?: string | null): string {
  const key = String(barkod ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
  return key.length >= 6 ? key : ''
}

function normalizeTextTr(input?: string | null): string {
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
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeNameParts(
  brand?: string | null,
  name?: string | null
): {
  brandKey: string
  modelCompact: string
  fullCompact: string
} {
  const bKey = brandKey(brand || '')
  const normName = normalizeTextTr(name)
  const fullCompact = normName.replace(/\s+/g, '')

  let modelPart = normName
  if (bKey && normName.startsWith(`${bKey} `)) {
    modelPart = normName.slice(bKey.length + 1).trim()
  }
  const modelCompact = modelPart.replace(/\s+/g, '')

  return {
    brandKey: bKey,
    modelCompact,
    fullCompact,
  }
}

export function buildCatalogMatchIndex(products: CatalogProductStub[]): CatalogMatchIndex {
  const byExactCode = new Map<string, CatalogProductStub>()
  const byCompactCode = new Map<string, CatalogProductStub>()
  const byBarcode = new Map<string, CatalogProductStub>()
  const byBrandAndModel = new Map<string, CatalogProductStub>()
  const byFullName = new Map<string, CatalogProductStub>()

  for (const p of products) {
    const exactCode = normalizeCodeKey(p.model_kodu)
    if (exactCode && !byExactCode.has(exactCode)) {
      byExactCode.set(exactCode, p)
    }

    const compactCode = normalizeCompactCodeKey(p.model_kodu)
    if (compactCode && !byCompactCode.has(compactCode)) {
      byCompactCode.set(compactCode, p)
    }

    const bc = normalizeBarcodeKey(p.barkod)
    if (bc && !byBarcode.has(bc)) {
      byBarcode.set(bc, p)
    }

    const parts = normalizeNameParts(p.marka, p.ad)
    if (parts.brandKey && parts.modelCompact.length >= 2) {
      const bmKey = `${parts.brandKey}::${parts.modelCompact}`
      if (!byBrandAndModel.has(bmKey)) {
        byBrandAndModel.set(bmKey, p)
      }
    }

    if (parts.fullCompact.length >= 8 && !byFullName.has(parts.fullCompact)) {
      byFullName.set(parts.fullCompact, p)
    }
  }

  return {
    byExactCode,
    byCompactCode,
    byBarcode,
    byBrandAndModel,
    byFullName,
  }
}

/**
 * Matches a draft row against the live catalog in strict priority order:
 * 1) Exact or compact model_kodu
 * 2) Barcode (alphanumeric, len >= 6)
 * 3) Exact (normalized brand + model) or exact normalized full name (len >= 8)
 */
export function matchDraftToCatalog(
  draft: {
    urun_kodu?: string | null
    barkod?: string | null
    marka?: string | null
    urun_adi?: string | null
  },
  index: CatalogMatchIndex
): ProductMatchResult | null {
  // 1) Ürün Kodu
  const exactCode = normalizeCodeKey(draft.urun_kodu)
  if (exactCode) {
    const hit = index.byExactCode.get(exactCode)
    if (hit) return { product: hit, matched_by: 'model_kodu' }
  }
  const compactCode = normalizeCompactCodeKey(draft.urun_kodu)
  if (compactCode) {
    const hit = index.byCompactCode.get(compactCode)
    if (hit) return { product: hit, matched_by: 'model_kodu' }
  }

  // 2) Barkod
  const bc = normalizeBarcodeKey(draft.barkod)
  if (bc) {
    const hit = index.byBarcode.get(bc)
    if (hit) return { product: hit, matched_by: 'barkod' }
  }

  // 3) Marka + Model / Tam Normalize Ürün Adı
  const parts = normalizeNameParts(draft.marka, draft.urun_adi)
  if (parts.brandKey && parts.modelCompact.length >= 2) {
    const hit = index.byBrandAndModel.get(`${parts.brandKey}::${parts.modelCompact}`)
    if (hit) return { product: hit, matched_by: 'ad_marka' }
  }
  if (parts.fullCompact.length >= 8) {
    const hit = index.byFullName.get(parts.fullCompact)
    if (hit) return { product: hit, matched_by: 'ad_marka' }
  }

  return null
}

/**
 * Returns rounded 1-decimal percentage difference ((new - old) / old * 100)
 * only when currencies match and oldPrice > 0.
 */
export function computePriceDiffPct(
  oldPrice: number | null | undefined,
  oldCurrency: string | null | undefined,
  newPrice: number | null | undefined,
  newCurrency: string | null | undefined
): number | null {
  if (
    oldPrice === null ||
    oldPrice === undefined ||
    newPrice === null ||
    newPrice === undefined
  ) {
    return null
  }
  const o = Number(oldPrice)
  const n = Number(newPrice)
  if (!Number.isFinite(o) || !Number.isFinite(n) || o <= 0) return null

  const oc = String(oldCurrency || '').trim().toUpperCase()
  const nc = String(newCurrency || '').trim().toUpperCase()
  if (oc && nc && oc !== nc) return null

  return Math.round(((n - o) / o) * 1000) / 10
}
