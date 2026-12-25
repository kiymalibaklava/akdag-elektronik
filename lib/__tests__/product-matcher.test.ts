import { describe, expect, it } from 'vitest'
import {
  buildCatalogMatchIndex,
  computePriceDiffPct,
  matchDraftToCatalog,
  type CatalogProductStub,
} from '../product-matcher'

const SAMPLE_CATALOG: CatalogProductStub[] = [
  {
    id: 'p1',
    ad: 'AKG K52',
    marka: 'AKG',
    model_kodu: '3169H00010',
    barkod: '885038038771',
    fiyat: 60,
    para_birimi: 'USD',
    bayi_fiyati: 42,
    bayi_para_birimi: 'USD',
    fotograflar: ['https://example.com/k52.webp'],
    slug: 'akg-k52',
  },
  {
    id: 'p2',
    ad: 'JBL PRX915 15" Aktif Hoparlör',
    marka: 'JBL',
    model_kodu: 'PRX-915-EU',
    barkod: '691991038693',
    fiyat: 1200,
    para_birimi: 'USD',
    bayi_fiyati: 900,
    bayi_para_birimi: 'USD',
    fotograflar: [],
    slug: 'jbl-prx915',
  },
  {
    id: 'p3',
    ad: 'Şure SM58 Dinamik Mikrofon',
    marka: 'Şure',
    model_kodu: null,
    barkod: null,
    fiyat: 150,
    para_birimi: 'USD',
    bayi_fiyati: null,
    bayi_para_birimi: 'USD',
    fotograflar: [],
    slug: 'sure-sm58',
  },
]

describe('product-matcher', () => {
  const index = buildCatalogMatchIndex(SAMPLE_CATALOG)

  it('matches by exact and compact model_kodu with highest priority', () => {
    const exact = matchDraftToCatalog(
      { urun_kodu: '3169h00010', barkod: '691991038693', marka: 'JBL', urun_adi: 'Wrong Name' },
      index
    )
    expect(exact?.product.id).toBe('p1')
    expect(exact?.matched_by).toBe('model_kodu')

    const compact = matchDraftToCatalog({ urun_kodu: 'PRX915EU', urun_adi: 'PRX915' }, index)
    expect(compact?.product.id).toBe('p2')
    expect(compact?.matched_by).toBe('model_kodu')
  })

  it('matches by barcode when model_kodu differs across distributors', () => {
    const hit = matchDraftToCatalog(
      { urun_kodu: 'DIST-ALT-999', barkod: '885038038771', marka: 'AKG', urun_adi: 'K52 Studio' },
      index
    )
    expect(hit?.product.id).toBe('p1')
    expect(hit?.matched_by).toBe('barkod')
  })

  it('matches by normalized brand + model (stripping duplicate brand prefix and Turkish chars)', () => {
    const hit1 = matchDraftToCatalog(
      { urun_kodu: 'NEW-SKU', barkod: null, marka: 'akg', urun_adi: 'K52' },
      index
    )
    expect(hit1?.product.id).toBe('p1')
    expect(hit1?.matched_by).toBe('ad_marka')

    const hit2 = matchDraftToCatalog(
      { urun_kodu: '', barkod: '', marka: 'SURE', urun_adi: 'Sure SM58 Dinamik Mikrofon' },
      index
    )
    expect(hit2?.product.id).toBe('p3')
    expect(hit2?.matched_by).toBe('ad_marka')
  })

  it('does NOT produce false positives on prefix/substring lookalikes', () => {
    expect(matchDraftToCatalog({ marka: 'AKG', urun_adi: 'AKG K520' }, index)).toBeNull()
    expect(matchDraftToCatalog({ marka: 'AKG', urun_adi: 'AKG K52 PRO' }, index)).toBeNull()
    expect(matchDraftToCatalog({ urun_kodu: 'K52', barkod: '123', marka: 'AKG', urun_adi: 'K72' }, index)).toBeNull()
  })

  it('computes price diff percentage accurately only when currencies match', () => {
    expect(computePriceDiffPct(100, 'USD', 115, 'USD')).toBe(15)
    expect(computePriceDiffPct(100, 'USD', 87.5, 'USD')).toBe(-12.5)
    expect(computePriceDiffPct(100, 'USD', 100, 'USD')).toBe(0)
    expect(computePriceDiffPct(100, 'USD', 115, 'EUR')).toBeNull()
    expect(computePriceDiffPct(0, 'USD', 115, 'USD')).toBeNull()
    expect(computePriceDiffPct(null, 'USD', 115, 'USD')).toBeNull()
  })
})
