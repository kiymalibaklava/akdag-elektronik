import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { brandKey, buildBrandIndex, resolveCanonicalBrand } from '../brand-normalizer'
import {
  autoMapColumns,
  calculateDiscountedDealerPrice,
  cleanBrandFromSheetName,
  composeProductName,
  detectHeaderRow,
  detectImageColumn,
  extractBrandFromName,
  generateProductSlug,
  isCoverSheetName,
  isSectionDividerRow,
  parseExcelPrice,
  resolveCurrency,
} from '../excel-parser'
import { extractXlsxEmbeddedImages, pickRowImage } from '../excel-image-extractor'

describe('brand-normalizer', () => {
  it('normalizes Turkish characters and punctuation consistently', () => {
    expect(brandKey('İBANEZ')).toBe('ibanez')
    expect(brandKey('ibanez')).toBe('ibanez')
    expect(brandKey('Ibanez')).toBe('ibanez')
    expect(brandKey('Audio-Technica')).toBe('audio technica')
    expect(brandKey('AUDIO  TECHNICA')).toBe('audio technica')
    expect(brandKey('Şen Elektronik')).toBe('sen elektronik')
  })

  it('matches existing DB brands regardless of casing and uses most frequent variant', () => {
    const idx = buildBrandIndex(['JBL', 'JBL', 'jbl', 'Yamaha', 'Audio-Technica', 'İbanez'])

    expect(resolveCanonicalBrand('jbl', idx)).toEqual({ canonical: 'JBL', matchedExisting: true })
    expect(resolveCanonicalBrand('Jbl', idx)).toEqual({ canonical: 'JBL', matchedExisting: true })
    expect(resolveCanonicalBrand('YAMAHA', idx)).toEqual({ canonical: 'Yamaha', matchedExisting: true })
    expect(resolveCanonicalBrand('audio technica', idx)).toEqual({
      canonical: 'Audio-Technica',
      matchedExisting: true,
    })
    expect(resolveCanonicalBrand('ibanez', idx)).toEqual({ canonical: 'İbanez', matchedExisting: true })
  })

  it('deduplicates new brands inside the same Excel batch', () => {
    const idx = buildBrandIndex([])
    const first = resolveCanonicalBrand('rcf', idx)
    const second = resolveCanonicalBrand('RCF', idx)
    const third = resolveCanonicalBrand('Rcf', idx)

    expect(first).toEqual({ canonical: 'RCF', matchedExisting: false })
    expect(second).toEqual({ canonical: 'RCF', matchedExisting: true })
    expect(third).toEqual({ canonical: 'RCF', matchedExisting: true })
  })

  it('returns null for empty or placeholder brand values', () => {
    const idx = buildBrandIndex(['JBL'])
    expect(resolveCanonicalBrand('', idx).canonical).toBeNull()
    expect(resolveCanonicalBrand('-', idx).canonical).toBeNull()
    expect(resolveCanonicalBrand('Belirtilmemiş', idx).canonical).toBeNull()
    expect(resolveCanonicalBrand(null, idx).canonical).toBeNull()
  })

  it('normalizes known Akdağ catalog brand aliases consistently', () => {
    const idx = buildBrandIndex([])
    expect(resolveCanonicalBrand('LD System', idx).canonical).toBe('LD SYSTEMS')
    expect(resolveCanonicalBrand('Allen & Heath', idx).canonical).toBe('ALLEN&HEATH')
    expect(resolveCanonicalBrand('allen and heath', idx).canonical).toBe('ALLEN&HEATH')
    expect(resolveCanonicalBrand('Allen&Health', idx).canonical).toBe('ALLEN&HEATH')
    expect(resolveCanonicalBrand('machtig', idx).canonical).toBe('MACHTİG')
    expect(resolveCanonicalBrand('macktig', idx).canonical).toBe('MACHTİG')
  })
})

describe('excel-parser', () => {
  it('parses Turkish, US, Euro, and plain numeric prices accurately', () => {
    expect(parseExcelPrice(450)).toEqual({ amount: 450, detectedCurrency: null })
    expect(parseExcelPrice('1.250,50 ₺')).toEqual({ amount: 1250.5, detectedCurrency: 'TRY' })
    expect(parseExcelPrice('$1,250.50')).toEqual({ amount: 1250.5, detectedCurrency: 'USD' })
    expect(parseExcelPrice('€ 320,00')).toEqual({ amount: 320, detectedCurrency: 'EUR' })
    expect(parseExcelPrice('450 TL')).toEqual({ amount: 450, detectedCurrency: 'TRY' })
    expect(parseExcelPrice('12.500')).toEqual({ amount: 12500, detectedCurrency: null })
    expect(parseExcelPrice('1.250,00 USD')).toEqual({ amount: 1250, detectedCurrency: 'USD' })
    expect(parseExcelPrice('')).toEqual({ amount: null, detectedCurrency: null })
    expect(parseExcelPrice('-')).toEqual({ amount: null, detectedCurrency: null })
  })

  it('parses Turkish words, glued suffixes, and Excel-formatted currency prices', () => {
    expect(parseExcelPrice('450 Dolar')).toEqual({ amount: 450, detectedCurrency: 'USD' })
    expect(parseExcelPrice('450dolar')).toEqual({ amount: 450, detectedCurrency: 'USD' })
    expect(parseExcelPrice('450USD')).toEqual({ amount: 450, detectedCurrency: 'USD' })
    expect(parseExcelPrice('450,50 USD + KDV')).toEqual({ amount: 450.5, detectedCurrency: 'USD' })
    expect(parseExcelPrice('320EUR')).toEqual({ amount: 320, detectedCurrency: 'EUR' })
    expect(parseExcelPrice('320 Euro')).toEqual({ amount: 320, detectedCurrency: 'EUR' })
    expect(parseExcelPrice('320 Avro')).toEqual({ amount: 320, detectedCurrency: 'EUR' })
    expect(parseExcelPrice('1250TL')).toEqual({ amount: 1250, detectedCurrency: 'TRY' })
    expect(parseExcelPrice('$1,000')).toEqual({ amount: 1000, detectedCurrency: 'USD' })
    expect(parseExcelPrice('1,000')).toEqual({ amount: 1000, detectedCurrency: null })
    expect(parseExcelPrice('1.000')).toEqual({ amount: 1000, detectedCurrency: null })
    expect(resolveCurrency('Dolar', null, 'TRY')).toBe('USD')
    expect(resolveCurrency('Euro', null, 'TRY')).toBe('EUR')
    expect(resolveCurrency('Avro', null, 'TRY')).toBe('EUR')
    expect(resolveCurrency('', 'EUR', 'USD')).toBe('EUR')
  })

  it('detects the header row even after title/empty rows', () => {
    const rows = [
      ['FİRMA FİYAT LİSTESİ 2026'],
      [],
      ['Güncelleme: 25.12.2026'],
      ['Ürün Kodu', 'Marka', 'Ürün Adı', 'Ürün Açıklaması', 'Liste Fiyatı', 'Bayi Fiyatı'],
      ['PRX915', 'JBL', 'JBL PRX915', '15 inch aktif', 1200, 950],
    ]
    expect(detectHeaderRow(rows)).toBe(3)
  })

  it('auto-maps all 6 required supplier columns accurately', () => {
    const headers = [
      'Ürün Kodu',
      'Marka İsmi',
      'Ürün Adı',
      'Ürün Açıklaması',
      'Liste Fiyatı',
      'Bayi Fiyatı',
      'Para Birimi',
      'Stok Adedi',
      'Barkod',
    ]
    expect(autoMapColumns(headers)).toEqual({
      urun_kodu: 0,
      marka: 1,
      urun_adi: 2,
      aciklama: 3,
      liste_fiyati: 4,
      bayi_fiyati: 5,
      para_birimi: 6,
      stok_adedi: 7,
      barkod: 8,
    })
  })

  it('generates clean Turkish-safe SEO slugs', () => {
    expect(generateProductSlug('JBL PRX915 Aktif Hoparlör Şöleni!')).toBe(
      'jbl-prx915-aktif-hoparlor-soleni'
    )
    expect(generateProductSlug('Işık Sistemi & DMX Kontrol Ünitesi')).toBe(
      'isik-sistemi-dmx-kontrol-unitesi'
    )
  })

  it('handles Harman/AKG SKU + MODEL + GÖRSEL layout and detects image column', () => {
    const rows = [
      ['AKG RETAIL FİYAT LİSTESİ'],
      ['İskonto oranları markalara göre değişiklik gösterebilir.'],
      ['SKU', 'MODEL', 'GÖRSEL', 'AÇIKLAMA', 'FİYAT', 'BARKOD', 'KOLİ ADEDİ'],
      ['HEADPHONES'],
      ['3169H00010', 'K52', '', 'Professional studio headphones', '60 $', '885038038771', '10'],
    ]
    const headerIdx = detectHeaderRow(rows)
    expect(headerIdx).toBe(2)

    const headers = rows[headerIdx]
    expect(autoMapColumns(headers)).toEqual({
      urun_kodu: 0,
      marka: null,
      urun_adi: 1,
      aciklama: 3,
      liste_fiyati: 4,
      bayi_fiyati: null,
      para_birimi: null,
      stok_adedi: null,
      barkod: 5,
    })
    expect(detectImageColumn(headers)).toBe(2)
  })

  it('does not regress standard Turkish lists that contain both Model and Ürün Adı', () => {
    const headers = ['Model', 'Marka', 'Ürün Adı', 'Liste Fiyatı', 'Bayi Fiyatı']
    expect(autoMapColumns(headers)).toEqual({
      urun_kodu: 0,
      marka: 1,
      urun_adi: 2,
      aciklama: null,
      liste_fiyati: 3,
      bayi_fiyati: 4,
      para_birimi: null,
      stok_adedi: null,
      barkod: null,
    })
  })

  it('identifies cover sheets and cleans distributor brand names from sheet tabs', () => {
    expect(isCoverSheetName('ANASAYFA')).toBe(true)
    expect(isCoverSheetName('Kapak')).toBe(true)
    expect(isCoverSheetName('İçindekiler')).toBe(true)
    expect(isCoverSheetName('AKG RETAIL')).toBe(false)

    expect(cleanBrandFromSheetName('ANASAYFA')).toBeNull()
    expect(cleanBrandFromSheetName('Sheet1')).toBeNull()
    expect(cleanBrandFromSheetName('Sayfa 2')).toBeNull()
    expect(cleanBrandFromSheetName('Ürün Listesi')).toBeNull()
    expect(cleanBrandFromSheetName('AKG RETAIL')).toBe('AKG')
    expect(cleanBrandFromSheetName('JBL TOUR')).toBe('JBL')
    expect(cleanBrandFromSheetName('MARTIN LIGHTING 2026')).toBe('MARTIN')
    expect(cleanBrandFromSheetName('CROWN PRO AUDIO USD')).toBe('CROWN')
    expect(cleanBrandFromSheetName('SOUNDCRAFT FİYAT LİSTESİ')).toBe('SOUNDCRAFT')
    expect(cleanBrandFromSheetName('DBX')).toBe('DBX')
  })

  it('extracts clean brands from distributor PDF/Excel filenames with dates and parent names', () => {
    expect(extractBrandFromName('Harman AKG 20260910')).toBe('AKG')
    expect(extractBrandFromName('Harman_JBL_TOUR_20260910')).toBe('JBL')
    expect(extractBrandFromName('Ertekin_YeniMarka_20260910_Fiyat_Listesi')).toBe('YeniMarka')
    expect(extractBrandFromName('SF_Soundcraft_10.09.2026_Katalog')).toBe('SOUNDCRAFT')
    expect(extractBrandFromName('SF_Soundcraft_10.09.2026_Katalog', ['AKG', 'Soundcraft'])).toBe(
      'Soundcraft'
    )
    expect(extractBrandFromName('Fiyat_Listesi_20260910')).toBeNull()
  })

  it('prepends brand to product name without duplicating existing brand prefix', () => {
    expect(composeProductName('AKG', 'K52', true)).toBe('AKG K52')
    expect(composeProductName('AKG', 'AKG K52', true)).toBe('AKG K52')
    expect(composeProductName('AKG', 'akg k72', true)).toBe('akg k72')
    expect(composeProductName('AKG', 'K52', false)).toBe('K52')
    expect(composeProductName(null, 'K52', true)).toBe('K52')
  })

  it('skips only section divider rows and preserves real products', () => {
    expect(
      isSectionDividerRow({
        urunAdi: 'HEADPHONES',
        urunKodu: null,
        listeFiyati: null,
        bayiFiyati: null,
        barkod: null,
        aciklama: null,
        nonEmptyCellCount: 1,
      })
    ).toBe(true)

    expect(
      isSectionDividerRow({
        urunAdi: 'K52',
        urunKodu: '3169H00010',
        listeFiyati: 60,
        bayiFiyati: null,
        barkod: '885038038771',
        aciklama: 'Studio headphones',
        nonEmptyCellCount: 6,
      })
    ).toBe(false)

    // Has a product code -> never skip
    expect(
      isSectionDividerRow({
        urunAdi: 'Special Item',
        urunKodu: 'SPC-1',
        listeFiyati: null,
        bayiFiyati: null,
        barkod: null,
        aciklama: null,
        nonEmptyCellCount: 2,
      })
    ).toBe(false)
  })

  it('calculates discounted dealer price only when explicit dealer price is absent', () => {
    expect(calculateDiscountedDealerPrice(100, 75, 20)).toBe(75)
    expect(calculateDiscountedDealerPrice(100, null, 20)).toBe(80)
    expect(calculateDiscountedDealerPrice(60, null, 15)).toBe(51)
    expect(calculateDiscountedDealerPrice(60, null, null)).toBeNull()
    expect(calculateDiscountedDealerPrice(60, null, 0)).toBeNull()
    expect(calculateDiscountedDealerPrice(60, null, 100)).toBeNull()
  })
})

describe('excel-image-extractor', () => {
  it('returns empty result safely for non-ZIP buffers', async () => {
    const buf = new TextEncoder().encode('SKU,MODEL,PRICE\n1,K52,60').buffer
    const res = await extractXlsxEmbeddedImages(buf)
    expect(res.totalPlacements).toBe(0)
    expect(res.mediaBytes.size).toBe(0)
    expect(Object.keys(res.bySheet)).toEqual([])
  })

  it('extracts embedded raster images mapped to sheet names and 0-based rows', async () => {
    const zip = new JSZip()
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    zip.file(
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
       <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
         <sheets>
           <sheet name="ANASAYFA" sheetId="1" r:id="rId1"/>
           <sheet name="AKG &amp; CO" sheetId="2" r:id="rId2"/>
         </sheets>
       </workbook>`
    )
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
       <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
         <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
         <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
       </Relationships>`
    )
    zip.file('xl/worksheets/sheet1.xml', '<worksheet/>')
    zip.file('xl/worksheets/sheet2.xml', '<worksheet/>')
    zip.file(
      'xl/worksheets/_rels/sheet2.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
       <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
         <Relationship Id="rIdD1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
       </Relationships>`
    )
    zip.file(
      'xl/drawings/drawing1.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
       <xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
                 xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
         <xdr:twoCellAnchor>
           <xdr:from><xdr:col>2</xdr:col><xdr:colOff>1000</xdr:colOff><xdr:row>4</xdr:row><xdr:rowOff>5000</xdr:rowOff></xdr:from>
           <xdr:to><xdr:col>2</xdr:col><xdr:colOff>9000</xdr:colOff><xdr:row>4</xdr:row><xdr:rowOff>90000</xdr:rowOff></xdr:to>
           <xdr:pic><xdr:blipFill><a:blip r:embed="rIdImg1"/></xdr:blipFill></xdr:pic>
         </xdr:twoCellAnchor>
         <xdr:twoCellAnchor>
           <xdr:from><xdr:col>2</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>4</xdr:row><xdr:rowOff>350000</xdr:rowOff></xdr:from>
           <xdr:to><xdr:col>2</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>5</xdr:row><xdr:rowOff>120000</xdr:rowOff></xdr:to>
           <xdr:pic><xdr:blipFill><a:blip r:embed="rIdImg1"/></xdr:blipFill></xdr:pic>
         </xdr:twoCellAnchor>
         <xdr:oneCellAnchor>
           <xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>6</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
           <xdr:pic><xdr:blipFill><a:blip r:embed="rIdImgEmf"/></xdr:blipFill></xdr:pic>
         </xdr:oneCellAnchor>
       </xdr:wsDr>`
    )
    zip.file(
      'xl/drawings/_rels/drawing1.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
       <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
         <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
         <Relationship Id="rIdImgEmf" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image2.emf"/>
       </Relationships>`
    )
    zip.file('xl/media/image1.png', pngBytes)
    zip.file('xl/media/image2.emf', pngBytes)

    const arrayBuf = await zip.generateAsync({ type: 'arraybuffer' })
    const res = await extractXlsxEmbeddedImages(arrayBuf)

    expect(res.totalPlacements).toBe(2) // .emf skipped
    expect(res.mediaBytes.size).toBe(1) // deduplicated shared media
    expect(res.bySheet['AKG & CO']).toBeDefined()
    expect(res.bySheet['AKG & CO'][4]?.length).toBe(1)
    expect(res.bySheet['AKG & CO'][5]?.length).toBe(1) // slightly spilled anchor snapped to row 5
    expect(res.bySheet['AKG & CO'][6]).toBeUndefined()

    const picked = pickRowImage(res.bySheet['AKG & CO'][4], 2)
    expect(picked?.mediaPath).toBe('xl/media/image1.png')
    expect(picked?.mimeType).toBe('image/png')
    expect(picked?.ext).toBe('png')
  })
})
