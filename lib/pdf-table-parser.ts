import { detectHeaderRow } from './excel-parser'

export interface PdfTextItem {
  str: string
  x: number
  y: number
  width: number
  height: number
}

export interface PdfLineSegment {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface PdfOpsMap {
  save: number
  restore: number
  transform: number
  moveTo: number
  lineTo: number
  curveTo?: number
  curveTo2?: number
  curveTo3?: number
  closePath: number
  rectangle: number
  constructPath: number
}

export interface PdfExtractResult {
  rows: string[][]
  pageCount: number
  usedGridMode: boolean
  totalTextItems: number
}

type Matrix6 = [number, number, number, number, number, number]

function multiplyMatrix(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function isNumericSequence(v: unknown): v is ArrayLike<number> {
  return (
    Array.isArray(v) ||
    (ArrayBuffer.isView(v) && typeof (v as unknown as { length?: unknown }).length === 'number')
  )
}

function applyTransform(m: Matrix6, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/**
 * Repairs broken PDF hyphen/control glyphs and collapses whitespace cleanly.
 */
export function cleanPdfCellText(text: string): string {
  return String(text ?? '')
    .replace(/\u00AD/g, '')
    .replace(/([A-Za-zÇĞİÖŞÜçğıöşü])\uFFFD([A-Za-zÇĞİÖŞÜçğıöşü])/g, '$1-$2')
    .replace(/\uFFFD/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function pushRectSegments(
  out: PdfLineSegment[],
  ctm: Matrix6,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const [x1, y1] = applyTransform(ctm, x, y)
  const [x2, y2] = applyTransform(ctm, x + w, y + h)
  const minX = Math.min(x1, x2)
  const maxX = Math.max(x1, x2)
  const minY = Math.min(y1, y2)
  const maxY = Math.max(y1, y2)
  const rw = maxX - minX
  const rh = maxY - minY

  // Thin vertical border bar (common in Excel-to-PDF exports)
  if (rw <= 4.5 && rh >= 10) {
    const cx = (minX + maxX) / 2
    out.push({ x1: cx, y1: minY, x2: cx, y2: maxY })
    return
  }
  // Thin horizontal border bar
  if (rh <= 4.5 && rw >= 18) {
    const cy = (minY + maxY) / 2
    out.push({ x1: minX, y1: cy, x2: maxX, y2: cy })
    return
  }
  // Full cell rectangle
  if (rw > 10 && rh > 8) {
    out.push({ x1: minX, y1: minY, x2: maxX, y2: minY })
    out.push({ x1: minX, y1: maxY, x2: maxX, y2: maxY })
    out.push({ x1: minX, y1: minY, x2: minX, y2: maxY })
    out.push({ x1: maxX, y1: minY, x2: maxX, y2: maxY })
  }
}

function pushLineSegment(out: PdfLineSegment[], x1: number, y1: number, x2: number, y2: number) {
  const dx = Math.abs(x2 - x1)
  const dy = Math.abs(y2 - y1)
  if (dx <= 2.5 && dy >= 10) {
    const cx = (x1 + x2) / 2
    out.push({ x1: cx, y1: Math.min(y1, y2), x2: cx, y2: Math.max(y1, y2) })
  } else if (dy <= 2.5 && dx >= 18) {
    const cy = (y1 + y2) / 2
    out.push({ x1: Math.min(x1, x2), y1: cy, x2: Math.max(x1, x2), y2: cy })
  }
}

/**
 * Extracts horizontal & vertical table grid segments from a PDF.js operator list,
 * properly tracking the 2D CTM affine transform stack.
 */
export function extractSegmentsFromOperatorList(
  fnArray: number[],
  argsArray: any[],
  OPS: PdfOpsMap
): PdfLineSegment[] {
  const segments: PdfLineSegment[] = []
  let ctm: Matrix6 = [1, 0, 0, 1, 0, 0]
  const stack: Matrix6[] = []

  let curX = 0
  let curY = 0
  let startX = 0
  let startY = 0

  const curveToOp = OPS.curveTo ?? 15
  const curveTo2Op = OPS.curveTo2 ?? 16
  const curveTo3Op = OPS.curveTo3 ?? 17

  const processPathOp = (op: number, getNext: () => number) => {
    if (op === OPS.rectangle) {
      const x = getNext()
      const y = getNext()
      const w = getNext()
      const h = getNext()
      if ([x, y, w, h].every((v) => Number.isFinite(v))) {
        pushRectSegments(segments, ctm, x, y, w, h)
        const [tx, ty] = applyTransform(ctm, x, y)
        curX = tx
        curY = ty
        startX = tx
        startY = ty
      }
    } else if (op === OPS.moveTo) {
      const x = getNext()
      const y = getNext()
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const [tx, ty] = applyTransform(ctm, x, y)
        curX = tx
        curY = ty
        startX = tx
        startY = ty
      }
    } else if (op === OPS.lineTo) {
      const x = getNext()
      const y = getNext()
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const [tx, ty] = applyTransform(ctm, x, y)
        pushLineSegment(segments, curX, curY, tx, ty)
        curX = tx
        curY = ty
      }
    } else if (op === curveToOp) {
      getNext(); getNext(); getNext(); getNext()
      const x = getNext()
      const y = getNext()
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const [tx, ty] = applyTransform(ctm, x, y)
        curX = tx
        curY = ty
      }
    } else if (op === curveTo2Op || op === curveTo3Op) {
      getNext(); getNext()
      const x = getNext()
      const y = getNext()
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const [tx, ty] = applyTransform(ctm, x, y)
        curX = tx
        curY = ty
      }
    } else if (op === OPS.closePath) {
      pushLineSegment(segments, curX, curY, startX, startY)
      curX = startX
      curY = startY
    }
  }

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]
    const args = argsArray[i]

    if (fn === OPS.save) {
      stack.push([...ctm])
    } else if (fn === OPS.restore) {
      const prev = stack.pop()
      if (prev) ctm = prev
    } else if (fn === OPS.transform && isNumericSequence(args) && args.length >= 6) {
      const m: Matrix6 = [
        Number(args[0]) || 0,
        Number(args[1]) || 0,
        Number(args[2]) || 0,
        Number(args[3]) || 0,
        Number(args[4]) || 0,
        Number(args[5]) || 0,
      ]
      ctm = multiplyMatrix(ctm, m)
    } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
      const subOps = isNumericSequence(args[0]) ? args[0] : []
      const subArgs = isNumericSequence(args[1]) ? args[1] : []
      let j = 0
      const next = () => Number(subArgs[j++])
      for (let k = 0; k < subOps.length; k++) {
        processPathOp(Number(subOps[k]) | 0, next)
      }
    } else if (fn === OPS.rectangle && isNumericSequence(args) && args.length >= 4) {
      let j = 0
      processPathOp(OPS.rectangle, () => Number(args[j++]))
    } else if (fn === OPS.moveTo && isNumericSequence(args) && args.length >= 2) {
      let j = 0
      processPathOp(OPS.moveTo, () => Number(args[j++]))
    } else if (fn === OPS.lineTo && isNumericSequence(args) && args.length >= 2) {
      let j = 0
      processPathOp(OPS.lineTo, () => Number(args[j++]))
    } else if (fn === OPS.closePath) {
      processPathOp(OPS.closePath, () => NaN)
    }
  }

  return segments
}

interface AxisCluster {
  coord: number
  count: number
  intervals: Array<[number, number]>
}

function clusterAxis(
  entries: Array<{ coord: number; start: number; end: number }>,
  tol = 3.5
): Array<{ coord: number; span: number }> {
  if (entries.length === 0) return []
  const sorted = [...entries].sort((a, b) => a.coord - b.coord)
  const clusters: AxisCluster[] = []

  for (const e of sorted) {
    const last = clusters[clusters.length - 1]
    if (last && Math.abs(e.coord - last.coord) <= tol) {
      last.coord = (last.coord * last.count + e.coord) / (last.count + 1)
      last.count += 1
      last.intervals.push([e.start, e.end])
    } else {
      clusters.push({ coord: e.coord, count: 1, intervals: [[e.start, e.end]] })
    }
  }

  return clusters.map((c) => {
    const ivs = c.intervals.sort((a, b) => a[0] - b[0])
    let mergedSpan = 0
    let curStart = ivs[0][0]
    let curEnd = ivs[0][1]
    for (let i = 1; i < ivs.length; i++) {
      if (ivs[i][0] <= curEnd + 4) {
        curEnd = Math.max(curEnd, ivs[i][1])
      } else {
        mergedSpan += Math.max(0, curEnd - curStart)
        curStart = ivs[i][0]
        curEnd = ivs[i][1]
      }
    }
    mergedSpan += Math.max(0, curEnd - curStart)
    return { coord: c.coord, span: mergedSpan }
  })
}

function joinCellItems(items: PdfTextItem[]): string {
  if (items.length === 0) return ''
  // Sort top-to-bottom (PDF Y decreases downward)
  const sortedByY = [...items].sort((a, b) => b.y - a.y)
  const lines: PdfTextItem[][] = []

  for (const item of sortedByY) {
    const lastLine = lines[lines.length - 1]
    if (lastLine && Math.abs(item.y - lastLine[0].y) <= 3.2) {
      lastLine.push(item)
    } else {
      lines.push([item])
    }
  }

  const lineStrings: string[] = []
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x)
    let lineText = ''
    let prevEnd = 0
    for (let i = 0; i < line.length; i++) {
      const it = line[i]
      const s = it.str
      if (!s) continue
      if (i > 0 && lineText && !lineText.endsWith(' ') && !s.startsWith(' ')) {
        const gap = it.x - prevEnd
        if (gap > 1.5) lineText += ' '
      }
      lineText += s
      prevEnd = it.x + Math.max(it.width, 0)
    }
    const cleaned = lineText.trim()
    if (cleaned) lineStrings.push(cleaned)
  }

  return cleanPdfCellText(lineStrings.join(' '))
}

/**
 * Tier 1: Reconstructs a clean 2D table grid from PDF border lines and text coordinates.
 * Returns null if insufficient grid lines exist (caller falls back to buildTableFromTextOnly).
 */
export function buildTableFromGridAndText(
  items: PdfTextItem[],
  segments: PdfLineSegment[]
): string[][] | null {
  const nonEmptyItems = items.filter((it) => it.str && it.str.trim().length > 0)
  if (nonEmptyItems.length === 0 || segments.length === 0) return null

  const vEntries: Array<{ coord: number; start: number; end: number }> = []
  const hEntries: Array<{ coord: number; start: number; end: number }> = []

  for (const seg of segments) {
    const dx = Math.abs(seg.x2 - seg.x1)
    const dy = Math.abs(seg.y2 - seg.y1)
    if (dx <= 2.5 && dy >= 10) {
      vEntries.push({
        coord: (seg.x1 + seg.x2) / 2,
        start: Math.min(seg.y1, seg.y2),
        end: Math.max(seg.y1, seg.y2),
      })
    } else if (dy <= 2.5 && dx >= 18) {
      hEntries.push({
        coord: (seg.y1 + seg.y2) / 2,
        start: Math.min(seg.x1, seg.x2),
        end: Math.max(seg.x1, seg.x2),
      })
    }
  }

  const vClusters = clusterAxis(vEntries, 3.5)
  const hClusters = clusterAxis(hEntries, 3.5)
  if (vClusters.length < 3 || hClusters.length < 3) return null

  const maxVSpan = Math.max(...vClusters.map((c) => c.span))
  const maxHSpan = Math.max(...hClusters.map((c) => c.span))
  if (maxVSpan < 30 || maxHSpan < 80) return null

  const xBounds = vClusters
    .filter((c) => c.span >= maxVSpan * 0.2)
    .map((c) => c.coord)
    .sort((a, b) => a - b)

  const yBounds = hClusters
    .filter((c) => c.span >= maxHSpan * 0.3)
    .map((c) => c.coord)
    .sort((a, b) => b - a) // Top of page first (highest Y first)

  if (xBounds.length < 3 || yBounds.length < 3) return null

  const numCols = xBounds.length - 1
  const numRows = yBounds.length - 1

  const grid: PdfTextItem[][][] = Array.from({ length: numRows }, () =>
    Array.from({ length: numCols }, () => [])
  )

  for (const item of nonEmptyItems) {
    const cx = item.x + Math.max(item.width, 0) / 2
    const cy = item.height > 0 ? item.y + Math.min(item.height, 8) * 0.35 : item.y + 3

    let colIdx = -1
    for (let c = 0; c < numCols; c++) {
      if (cx >= xBounds[c] - 2 && cx <= xBounds[c + 1] + 2) {
        colIdx = c
        break
      }
    }
    if (colIdx === -1) continue

    let rowIdx = -1
    for (let r = 0; r < numRows; r++) {
      if (cy <= yBounds[r] + 2 && cy >= yBounds[r + 1] - 2) {
        rowIdx = r
        break
      }
    }
    if (rowIdx === -1) continue

    grid[rowIdx][colIdx].push(item)
  }

  const rows: string[][] = []
  for (let r = 0; r < numRows; r++) {
    const row = grid[r].map((cellItems) => joinCellItems(cellItems))
    if (row.some((c) => c.length > 0)) {
      rows.push(row)
    }
  }

  return rows.length >= 2 ? rows : null
}

function hasPriceOrBarcodeToken(lineText: string): boolean {
  if (/[\$€₺]|\b(USD|EUR|TRY|TL)\b/i.test(lineText)) return true
  if (/\b\d{8,14}\b/.test(lineText)) return true
  if (/\b\d{1,3}([.,]\d{3})+([.,]\d{1,2})?\b/.test(lineText)) return true
  return false
}

/**
 * Tier 2 fallback for borderless tabular PDFs: groups visual lines by Y coordinate,
 * splits columns by X gaps (> 12pt), and merges narrow continuation lines upward.
 */
export function buildTableFromTextOnly(items: PdfTextItem[]): string[][] {
  const nonEmpty = items.filter((it) => it.str && it.str.trim().length > 0)
  if (nonEmpty.length === 0) return []

  const sortedByY = [...nonEmpty].sort((a, b) => b.y - a.y)
  const visualLines: PdfTextItem[][] = []

  for (const item of sortedByY) {
    const last = visualLines[visualLines.length - 1]
    if (last && Math.abs(item.y - last[0].y) <= 4) {
      last.push(item)
    } else {
      visualLines.push([item])
    }
  }

  const rawLineRows: Array<{ cells: Array<{ x: number; text: string }> }> = []

  for (const line of visualLines) {
    line.sort((a, b) => a.x - b.x)
    const cells: Array<{ x: number; end: number; text: string }> = []
    for (const it of line) {
      const text = cleanPdfCellText(it.str)
      if (!text) continue
      const prev = cells[cells.length - 1]
      if (prev && it.x - prev.end <= 12) {
        prev.text = cleanPdfCellText(`${prev.text} ${text}`)
        prev.end = Math.max(prev.end, it.x + Math.max(it.width, 0))
      } else {
        cells.push({ x: it.x, end: it.x + Math.max(it.width, 0), text })
      }
    }
    if (cells.length > 0) {
      rawLineRows.push({ cells: cells.map((c) => ({ x: c.x, text: c.text })) })
    }
  }

  if (rawLineRows.length === 0) return []

  // Cluster column X anchors from lines with the highest cell counts
  const anchorEntries: Array<{ coord: number; start: number; end: number }> = []
  const maxCellsOnLine = Math.max(...rawLineRows.map((l) => l.cells.length))
  const anchorThreshold = Math.max(2, Math.floor(maxCellsOnLine * 0.6))
  for (const row of rawLineRows) {
    if (row.cells.length >= anchorThreshold) {
      row.cells.forEach((c) => anchorEntries.push({ coord: c.x, start: 0, end: 100 }))
    }
  }
  const colClusters = clusterAxis(anchorEntries, 18).sort((a, b) => a.coord - b.coord)
  const colCount = Math.max(1, colClusters.length || maxCellsOnLine)

  const assignCol = (x: number): number => {
    if (colClusters.length === 0) return 0
    let best = 0
    let bestDist = Math.abs(x - colClusters[0].coord)
    for (let i = 1; i < colClusters.length; i++) {
      const d = Math.abs(x - colClusters[i].coord)
      if (d < bestDist) {
        best = i
        bestDist = d
      }
    }
    return best
  }

  const rows: string[][] = []
  for (const line of rawLineRows) {
    const row = Array.from({ length: colCount }, () => '')
    for (const cell of line.cells) {
      const ci = assignCol(cell.x)
      row[ci] = row[ci] ? cleanPdfCellText(`${row[ci]} ${cell.text}`) : cell.text
    }

    const nonEmptyCount = row.filter(Boolean).length
    const joined = row.join(' ')
    const isContinuation =
      rows.length > 0 &&
      nonEmptyCount <= 2 &&
      colCount >= 3 &&
      !hasPriceOrBarcodeToken(joined) &&
      rows[rows.length - 1].filter(Boolean).length >= 3

    if (isContinuation) {
      const prevRow = rows[rows.length - 1]
      for (let c = 0; c < colCount; c++) {
        if (row[c]) {
          prevRow[c] = prevRow[c] ? cleanPdfCellText(`${prevRow[c]} ${row[c]}`) : row[c]
        }
      }
    } else {
      rows.push(row)
    }
  }

  return rows
}

function normalizeHeaderSignature(row: string[]): string {
  return row
    .map((c) => c.trim().toLocaleLowerCase('tr-TR'))
    .filter(Boolean)
    .join('|')
}

function trimEmptyEdgeCols(rows: string[][]): string[][] {
  if (rows.length === 0) return []
  const maxCols = Math.max(0, ...rows.map((r) => r.length))
  if (maxCols === 0) return []
  const padded = rows.map((r) => Array.from({ length: maxCols }, (_, i) => String(r[i] ?? '').trim()))
  let left = 0
  while (left < maxCols && padded.every((r) => !r[left])) left++
  let right = maxCols - 1
  while (right >= left && padded.every((r) => !r[right])) right--
  if (left > right) return []
  return padded.map((r) => r.slice(left, right + 1))
}

/**
 * Flattens multi-page PDF tables, trims empty margin columns per page BEFORE merging
 * (prevents misalignment when only some pages have a margin strip), drops repeated headers
 * on pages 2..N, and performs a final document-wide trim.
 */
export function deduplicateRepeatedHeaders(pagesRows: string[][][]): string[][] {
  if (pagesRows.length === 0) return []
  const trimmedPages = pagesRows
    .map((page) => trimEmptyEdgeCols(page))
    .filter((page) => page.length > 0)
  if (trimmedPages.length === 0) return []

  const maxCols = Math.max(
    0,
    ...trimmedPages.flatMap((page) => page.map((r) => r.length))
  )
  if (maxCols === 0) return []

  const normalizeRow = (r: string[]): string[] =>
    Array.from({ length: maxCols }, (_, i) => String(r[i] ?? '').trim())

  const firstPage = trimmedPages[0].map(normalizeRow)
  const headerIdx = detectHeaderRow(firstPage)
  const headerSig =
    firstPage[headerIdx] && firstPage[headerIdx].filter(Boolean).length >= 2
      ? normalizeHeaderSignature(firstPage[headerIdx])
      : ''

  const merged: string[][] = [...firstPage]

  for (let p = 1; p < trimmedPages.length; p++) {
    for (const rawRow of trimmedPages[p]) {
      const row = normalizeRow(rawRow)
      if (!row.some(Boolean)) continue
      if (headerSig && normalizeHeaderSignature(row) === headerSig) {
        continue
      }
      merged.push(row)
    }
  }

  return trimEmptyEdgeCols(merged)
}

/**
 * Browser entry point: extracts structured table rows from a text-based PDF entirely client-side.
 * Uses local same-origin `/pdf.worker.min.mjs` with zero external CDN requests and zero server CPU.
 */
export async function extractPdfTableRows(
  buffer: ArrayBuffer,
  onProgress?: (page: number, totalPages: number) => void
): Promise<PdfExtractResult> {
  const pdfjsLib: any = await import('pdfjs-dist/legacy/build/pdf.mjs')
  if (pdfjsLib?.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  }

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  })
  const doc = await loadingTask.promise

  try {
    const pageCount = doc.numPages || 0
    const pagesRows: string[][][] = []
    let gridPages = 0
    let totalTextItems = 0

    for (let p = 1; p <= pageCount; p++) {
      onProgress?.(p, pageCount)
      const page = await doc.getPage(p)
      const textContent = await page.getTextContent()

      const items: PdfTextItem[] = []
      for (const raw of textContent.items || []) {
        if (typeof raw?.str !== 'string' || !raw.str.trim()) continue
        const tx = Array.isArray(raw.transform) ? raw.transform : [1, 0, 0, 1, 0, 0]
        items.push({
          str: raw.str,
          x: Number(tx[4]) || 0,
          y: Number(tx[5]) || 0,
          width: Number(raw.width) || 0,
          height: Number(raw.height) || Math.abs(Number(tx[3]) || 0),
        })
      }

      totalTextItems += items.length
      if (items.length === 0) continue

      let pageRows: string[][] | null = null
      try {
        const opList = await page.getOperatorList()
        const segments = extractSegmentsFromOperatorList(
          opList.fnArray || [],
          opList.argsArray || [],
          pdfjsLib.OPS
        )
        pageRows = buildTableFromGridAndText(items, segments)
        if (pageRows) gridPages += 1
      } catch {
        pageRows = null
      }

      if (!pageRows) {
        pageRows = buildTableFromTextOnly(items)
      }

      if (pageRows.length > 0) {
        pagesRows.push(pageRows)
      }
      if (typeof page.cleanup === 'function') {
        page.cleanup()
      }
    }

    const rows = deduplicateRepeatedHeaders(pagesRows)
    return {
      rows,
      pageCount,
      usedGridMode: gridPages > 0,
      totalTextItems,
    }
  } finally {
    if (doc && typeof doc.destroy === 'function') {
      await doc.destroy()
    }
  }
}
