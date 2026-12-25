import { describe, expect, it } from 'vitest'
import {
  buildTableFromGridAndText,
  buildTableFromTextOnly,
  cleanPdfCellText,
  deduplicateRepeatedHeaders,
  extractSegmentsFromOperatorList,
  type PdfLineSegment,
  type PdfOpsMap,
  type PdfTextItem,
} from '../pdf-table-parser'
import {
  autoMapColumns,
  detectHeaderRow,
  isSectionDividerRow,
  parseExcelPrice,
} from '../excel-parser'

const TEST_OPS: PdfOpsMap = {
  save: 10,
  restore: 11,
  transform: 12,
  moveTo: 13,
  lineTo: 14,
  curveTo: 15,
  curveTo2: 16,
  curveTo3: 17,
  closePath: 18,
  rectangle: 19,
  constructPath: 91,
}

describe('pdf-table-parser', () => {
  it('cleans broken PDF hyphen glyphs, soft hyphens, and extra whitespace', () => {
    expect(cleanPdfCellText('mechano\uFFFDpneumatic\nshock   absorber')).toBe(
      'mechano-pneumatic shock absorber'
    )
    expect(cleanPdfCellText('semi\uFFFDopen\u00ADdesign')).toBe('semi-opendesign')
    expect(cleanPdfCellText('  K52   Studio  ')).toBe('K52 Studio')
  })

  it('extracts horizontal and vertical segments with CTM transforms', () => {
    const fnArray = [
      TEST_OPS.save,
      TEST_OPS.transform,
      TEST_OPS.constructPath,
      TEST_OPS.restore,
      TEST_OPS.constructPath,
    ]
    const argsArray = [
      [],
      [1, 0, 0, 1, 10, 20],
      // Full cell rectangle shifted by (+10, +20)
      [[TEST_OPS.rectangle], [0, 0, 100, 40]],
      [],
      // Thin vertical bar + thin horizontal bar
      [
        [TEST_OPS.rectangle, TEST_OPS.rectangle],
        [50, 0, 1.5, 120, 0, 80, 200, 1.5],
      ],
    ]

    const segments = extractSegmentsFromOperatorList(fnArray, argsArray, TEST_OPS)
    // 4 borders from rectangle + 1 thin vertical + 1 thin horizontal
    expect(segments.length).toBe(6)
    expect(segments).toContainEqual({ x1: 10, y1: 20, x2: 110, y2: 20 })
    expect(segments).toContainEqual({ x1: 50.75, y1: 0, x2: 50.75, y2: 120 })
    expect(segments).toContainEqual({ x1: 0, y1: 80.75, x2: 200, y2: 80.75 })
  })

  it('reconstructs AKG-style grid tables including wrapped MODEL, multi-line descriptions, empty SKU, dividers, and Turkish prices', () => {
    const xCols = [40, 110, 200, 260, 430, 490, 560, 600]
    const yRows = [740, 715, 690, 620, 560, 500] // 5 rows inside grid

    const segments: PdfLineSegment[] = []
    for (const x of xCols) {
      segments.push({ x1: x, y1: 500, x2: x, y2: 740 })
    }
    for (const y of yRows) {
      segments.push({ x1: 40, y1: y, x2: 600, y2: y })
    }

    const items: PdfTextItem[] = [
      // Header row (y: 715..740)
      { str: 'SKU', x: 55, y: 725, width: 22, height: 9 },
      { str: 'MODEL', x: 130, y: 725, width: 35, height: 9 },
      { str: 'GÖRSEL', x: 210, y: 725, width: 35, height: 9 },
      { str: 'AÇIKLAMA', x: 320, y: 725, width: 45, height: 9 },
      { str: 'FİYAT', x: 445, y: 725, width: 25, height: 9 },
      { str: 'BARKOD', x: 505, y: 725, width: 40, height: 9 },
      { str: 'KOLİ', x: 570, y: 730, width: 20, height: 8 },
      { str: 'ADEDİ', x: 568, y: 719, width: 24, height: 8 },

      // Section divider (y: 690..715)
      { str: 'MICROPHONES', x: 290, y: 700, width: 70, height: 9 },

      // Product 1: wrapped 3-line MODEL + 3-line description + 1.670 $ (y: 620..690)
      { str: '3416H00010', x: 48, y: 652, width: 50, height: 8 },
      { str: 'WMS420', x: 120, y: 668, width: 40, height: 8 },
      { str: 'VOCAL BAND', x: 120, y: 655, width: 55, height: 8 },
      { str: 'A', x: 120, y: 642, width: 10, height: 8 },
      { str: 'Professional wireless El Tipi', x: 270, y: 668, width: 130, height: 8 },
      { str: 'Mikrofon Sistemi, 530 - 559 MHz', x: 270, y: 655, width: 140, height: 8 },
      { str: 'mechano\uFFFDpneumatic mount', x: 270, y: 642, width: 120, height: 8 },
      { str: '1.670 $', x: 442, y: 652, width: 32, height: 9 },
      { str: '885038036616', x: 495, y: 652, width: 58, height: 8 },
      { str: '5', x: 578, y: 652, width: 6, height: 8 },

      // Product 2: empty SKU row like C104 (y: 560..620)
      { str: 'C104', x: 135, y: 588, width: 25, height: 8 },
      { str: 'Large Diaphragm Condenser Mic', x: 270, y: 588, width: 140, height: 8 },
      { str: '360 $', x: 448, y: 588, width: 24, height: 9 },
      { str: '885038037033', x: 495, y: 588, width: 58, height: 8 },
      { str: '8', x: 578, y: 588, width: 6, height: 8 },
    ]

    const rows = buildTableFromGridAndText(items, segments)
    expect(rows).not.toBeNull()
    expect(rows!.length).toBe(4)

    expect(detectHeaderRow(rows!)).toBe(0)
    const mapping = autoMapColumns(rows![0])
    expect(mapping.urun_kodu).toBe(0)
    expect(mapping.urun_adi).toBe(1)
    expect(mapping.aciklama).toBe(3)
    expect(mapping.liste_fiyati).toBe(4)
    expect(mapping.barkod).toBe(5)

    // Section divider detected accurately
    expect(
      isSectionDividerRow({
        urunAdi: rows![1][3],
        urunKodu: rows![1][0] || null,
        listeFiyati: parseExcelPrice(rows![1][4]).amount,
        bayiFiyati: null,
        barkod: rows![1][5] || null,
        aciklama: null,
        nonEmptyCellCount: rows![1].filter(Boolean).length,
      })
    ).toBe(true)

    // Wrapped MODEL and description joined cleanly + price parsed as 1670 USD
    expect(rows![2][0]).toBe('3416H00010')
    expect(rows![2][1]).toBe('WMS420 VOCAL BAND A')
    expect(rows![2][3]).toBe(
      'Professional wireless El Tipi Mikrofon Sistemi, 530 - 559 MHz mechano-pneumatic mount'
    )
    expect(parseExcelPrice(rows![2][4])).toEqual({ amount: 1670, detectedCurrency: 'USD' })

    // Empty SKU row preserved
    expect(rows![3][0]).toBe('')
    expect(rows![3][1]).toBe('C104')
    expect(parseExcelPrice(rows![3][4])).toEqual({ amount: 360, detectedCurrency: 'USD' })
  })

  it('deduplicates repeated page headers and keeps columns aligned when only one page has an empty margin column', () => {
    const page1 = [
      ['', 'SKU', 'MODEL', 'AÇIKLAMA', 'FİYAT', ''],
      ['', '3100H00140', 'P3 S', 'Dynamic mic', '145 $', ''],
    ]
    const page2 = [
      ['SKU', 'MODEL', 'AÇIKLAMA', 'FİYAT'],
      ['3100H00120', 'P5 S', 'Vocal mic', '165 $'],
    ]

    const combined = deduplicateRepeatedHeaders([page1, page2])
    expect(combined).toEqual([
      ['SKU', 'MODEL', 'AÇIKLAMA', 'FİYAT'],
      ['3100H00140', 'P3 S', 'Dynamic mic', '145 $'],
      ['3100H00120', 'P5 S', 'Vocal mic', '165 $'],
    ])
  })

  it('extracts a grid table end-to-end from a real binary PDF buffer via pdfjs-dist', async () => {
    const stream = [
      'q',
      '1 0 0 1 0 0 cm',
      '40 700 400 20 re S',
      '40 660 400 40 re S',
      '140 660 m 140 720 l S',
      '300 660 m 300 720 l S',
      'Q',
      'BT /F1 10 Tf 50 706 Td (SKU) Tj 100 0 Td (MODEL) Tj 160 0 Td (FIYAT) Tj ET',
      'BT /F1 10 Tf 50 676 Td (3100H00140) Tj 100 0 Td (P3 S) Tj 160 0 Td (145 $) Tj ET',
    ].join('\n')
    const objs = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    ]
    let pdf = '%PDF-1.4\n'
    const offsets = [0]
    for (const o of objs) {
      offsets.push(Buffer.byteLength(pdf, 'latin1'))
      pdf += o
    }
    const xrefPos = Buffer.byteLength(pdf, 'latin1')
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
    for (let i = 1; i < offsets.length; i++) {
      pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
    }
    pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`

    const pdfjsLib: any = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const doc = await pdfjsLib.getDocument({
      data: new Uint8Array(Buffer.from(pdf, 'latin1')),
      verbosity: 0,
    }).promise
    try {
      const page = await doc.getPage(1)
      const [textContent, opList] = await Promise.all([
        page.getTextContent(),
        page.getOperatorList(),
      ])
      const items: PdfTextItem[] = (textContent.items || [])
        .filter((raw: any) => typeof raw?.str === 'string' && raw.str.trim())
        .map((raw: any) => ({
          str: raw.str,
          x: Number(raw.transform?.[4]) || 0,
          y: Number(raw.transform?.[5]) || 0,
          width: Number(raw.width) || 0,
          height: Number(raw.height) || Math.abs(Number(raw.transform?.[3]) || 0),
        }))
      const segments = extractSegmentsFromOperatorList(
        opList.fnArray || [],
        opList.argsArray || [],
        pdfjsLib.OPS
      )
      const rows = buildTableFromGridAndText(items, segments)
      expect(rows).toEqual([
        ['SKU', 'MODEL', 'FIYAT'],
        ['3100H00140', 'P3 S', '145 $'],
      ])
    } finally {
      await doc.destroy()
    }
  })

  it('falls back cleanly to text-only table extraction for borderless PDFs', () => {
    const items: PdfTextItem[] = [
      // Header
      { str: 'KOD', x: 40, y: 700, width: 25, height: 9 },
      { str: 'ÜRÜN ADI', x: 140, y: 700, width: 55, height: 9 },
      { str: 'FİYAT', x: 350, y: 700, width: 30, height: 9 },
      // Row 1
      { str: 'K52', x: 40, y: 675, width: 22, height: 9 },
      { str: 'AKG K52 Kulaklık', x: 140, y: 675, width: 90, height: 9 },
      { str: '60 $', x: 350, y: 675, width: 25, height: 9 },
      // Continuation line for Row 1 (no price/code)
      { str: 'Kapalı tip stüdyo', x: 140, y: 662, width: 85, height: 8 },
      // Row 2
      { str: 'K72', x: 40, y: 640, width: 22, height: 9 },
      { str: 'AKG K72 Kulaklık', x: 140, y: 640, width: 90, height: 9 },
      { str: '76 $', x: 350, y: 640, width: 25, height: 9 },
    ]

    const rows = buildTableFromTextOnly(items)
    expect(rows.length).toBe(3)
    expect(rows[0]).toEqual(['KOD', 'ÜRÜN ADI', 'FİYAT'])
    expect(rows[1][0]).toBe('K52')
    expect(rows[1][1]).toBe('AKG K52 Kulaklık Kapalı tip stüdyo')
    expect(rows[1][2]).toBe('60 $')
    expect(rows[2]).toEqual(['K72', 'AKG K72 Kulaklık', '76 $'])
  })
})
