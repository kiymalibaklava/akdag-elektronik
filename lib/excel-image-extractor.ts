/**
 * Fast client- & server-compatible OOXML (.xlsx) embedded image extractor.
 * Reads workbook XML relationships and drawing anchors directly via JSZip
 * without touching cell data or choking on complex distributor spreadsheets.
 */

export interface ExtractedImageRef {
  row: number // 0-based row index matching SheetJS rawRows
  col: number // 0-based column index
  mediaPath: string // normalized zip path, e.g. xl/media/image1.png
  mimeType: string
  ext: string
}

export interface WorkbookEmbeddedImages {
  bySheet: Record<string, Record<number, ExtractedImageRef[]>>
  mediaBytes: Map<string, Uint8Array>
  totalPlacements: number
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
}

function emptyResult(): WorkbookEmbeddedImages {
  return {
    bySheet: {},
    mediaBytes: new Map(),
    totalPlacements: 0,
  }
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
}

function parseAttributes(tagAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(tagAttrs)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? '')
  }
  return attrs
}

function parseRelationships(xml: string): Array<{ id: string; type: string; target: string }> {
  const rels: Array<{ id: string; type: string; target: string }> = []
  const re = /<(?:\w+:)?Relationship\b([^>]*?)\/?>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    const attrs = parseAttributes(m[1])
    if (attrs.Id && attrs.Target) {
      rels.push({
        id: attrs.Id,
        type: attrs.Type || '',
        target: attrs.Target,
      })
    }
  }
  return rels
}

function resolveZipPath(baseFilePath: string, target: string): string {
  const raw = target.replace(/\\/g, '/')
  if (raw.startsWith('/')) {
    return raw.replace(/^\/+/, '')
  }
  const baseDirParts = baseFilePath.split('/').slice(0, -1)
  const targetParts = raw.split('/')
  const stack = [...baseDirParts]
  for (const part of targetParts) {
    if (!part || part === '.') continue
    if (part === '..') {
      stack.pop()
    } else {
      stack.push(part)
    }
  }
  return stack.join('/')
}

function relsPathFor(xmlPath: string): string {
  const idx = xmlPath.lastIndexOf('/')
  if (idx === -1) return `_rels/${xmlPath}.rels`
  return `${xmlPath.slice(0, idx)}/_rels/${xmlPath.slice(idx + 1)}.rels`
}

function readAnchorCoords(block: string, tagName: 'from' | 'to'): {
  col: number
  colOff: number
  row: number
  rowOff: number
} | null {
  const re = new RegExp(`<(?:\\w+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${tagName}>`, 'i')
  const match = re.exec(block)
  if (!match) return null
  const inner = match[1]

  const getInt = (name: string): number => {
    const r = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>\\s*(-?\\d+)\\s*<\\/(?:\\w+:)?${name}>`, 'i')
    const mm = r.exec(inner)
    return mm ? parseInt(mm[1], 10) : 0
  }

  const rowMatch = /<(?:\w+:)?row\b[^>]*>\s*(-?\d+)\s*<\/(?:\w+:)?row>/i.exec(inner)
  if (!rowMatch) return null

  return {
    col: getInt('col'),
    colOff: getInt('colOff'),
    row: parseInt(rowMatch[1], 10),
    rowOff: getInt('rowOff'),
  }
}

function extractEmbedId(anchorBlock: string): string | null {
  const re = /<(?:\w+:)?blip\b([^>]*?)\/?>/i
  const m = re.exec(anchorBlock)
  if (!m) return null
  const attrs = parseAttributes(m[1])
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'r:embed' || k === 'embed' || k.endsWith(':embed')) {
      if (v) return v
    }
  }
  return null
}

function getFileExtension(path: string): string {
  const idx = path.lastIndexOf('.')
  if (idx === -1) return ''
  return path.slice(idx + 1).toLowerCase()
}

/**
 * Extracts embedded raster images from an OOXML (.xlsx) workbook buffer.
 * Returns an empty map safely for non-ZIP files (.xls, .csv) or corrupt drawing XML.
 */
export async function extractXlsxEmbeddedImages(
  buffer: ArrayBuffer
): Promise<WorkbookEmbeddedImages> {
  try {
    const bytes = new Uint8Array(buffer)
    // Quick ZIP magic-byte check ("PK")
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return emptyResult()
    }

    const JSZipModule = await import('jszip')
    const JSZip = (JSZipModule as any).default || JSZipModule
    const zip = await JSZip.loadAsync(buffer)

    const workbookFile = zip.file('xl/workbook.xml')
    const workbookRelsFile = zip.file('xl/_rels/workbook.xml.rels')
    if (!workbookFile || !workbookRelsFile) {
      return emptyResult()
    }

    const [workbookXml, workbookRelsXml] = await Promise.all([
      workbookFile.async('string'),
      workbookRelsFile.async('string'),
    ])

    const wbRels = parseRelationships(workbookRelsXml)
    const wbRelMap = new Map<string, string>()
    for (const rel of wbRels) {
      wbRelMap.set(rel.id, resolveZipPath('xl/workbook.xml', rel.target))
    }

    const sheets: Array<{ name: string; path: string }> = []
    const sheetTagRe = /<(?:\w+:)?sheet\b([^>]*?)\/?>/gi
    let sm: RegExpExecArray | null
    while ((sm = sheetTagRe.exec(workbookXml)) !== null) {
      const attrs = parseAttributes(sm[1])
      const sheetName = attrs.name
      const rId = attrs['r:id'] || attrs.id
      if (!sheetName || !rId) continue
      const targetPath = wbRelMap.get(rId)
      if (!targetPath) continue
      sheets.push({ name: sheetName, path: targetPath })
    }

    if (sheets.length === 0) return emptyResult()

    const bySheet: Record<string, Record<number, ExtractedImageRef[]>> = {}
    const mediaBytes = new Map<string, Uint8Array>()
    let totalPlacements = 0

    for (const sheet of sheets) {
      const sheetRelsPath = relsPathFor(sheet.path)
      const sheetRelsFile = zip.file(sheetRelsPath)
      if (!sheetRelsFile) continue

      const sheetRelsXml = await sheetRelsFile.async('string')
      const sheetRels = parseRelationships(sheetRelsXml)
      const drawingPaths = sheetRels
        .filter((rel) => rel.type.toLowerCase().endsWith('/drawing') || rel.target.toLowerCase().includes('drawings/'))
        .map((rel) => resolveZipPath(sheet.path, rel.target))

      if (drawingPaths.length === 0) continue

      const sheetRowMap: Record<number, ExtractedImageRef[]> = {}

      for (const drawingPath of drawingPaths) {
        const drawingFile = zip.file(drawingPath)
        const drawingRelsFile = zip.file(relsPathFor(drawingPath))
        if (!drawingFile || !drawingRelsFile) continue

        const [drawingXml, drawingRelsXml] = await Promise.all([
          drawingFile.async('string'),
          drawingRelsFile.async('string'),
        ])

        const drawingRels = parseRelationships(drawingRelsXml)
        const drawingRelMap = new Map<string, string>()
        for (const rel of drawingRels) {
          drawingRelMap.set(rel.id, resolveZipPath(drawingPath, rel.target))
        }

        const anchorRe = /<(?:\w+:)?(twoCellAnchor|oneCellAnchor)\b[^>]*>([\s\S]*?)<\/(?:\w+:)?\1>/gi
        let am: RegExpExecArray | null
        while ((am = anchorRe.exec(drawingXml)) !== null) {
          const anchorBody = am[2]
          const embedId = extractEmbedId(anchorBody)
          if (!embedId) continue

          const mediaPath = drawingRelMap.get(embedId)
          if (!mediaPath) continue

          const ext = getFileExtension(mediaPath)
          const mimeType = MIME_BY_EXT[ext]
          if (!mimeType) continue // skip .emf, .wmf, etc.

          const from = readAnchorCoords(anchorBody, 'from')
          if (!from || from.row < 0) continue
          const to = readAnchorCoords(anchorBody, 'to')

          let targetRow = from.row
          if (to && to.row === from.row + 1 && from.rowOff > 200000 && to.rowOff > 50000) {
            targetRow = to.row
          }

          if (!mediaBytes.has(mediaPath)) {
            const mediaFile = zip.file(mediaPath)
            if (!mediaFile) continue
            const content: Uint8Array = await mediaFile.async('uint8array')
            if (!content || content.length === 0) continue
            mediaBytes.set(mediaPath, content)
          }

          const ref: ExtractedImageRef = {
            row: targetRow,
            col: from.col,
            mediaPath,
            mimeType,
            ext,
          }
          if (!sheetRowMap[targetRow]) sheetRowMap[targetRow] = []
          sheetRowMap[targetRow].push(ref)
          totalPlacements += 1
        }
      }

      if (Object.keys(sheetRowMap).length > 0) {
        bySheet[sheet.name] = sheetRowMap
      }
    }

    return {
      bySheet,
      mediaBytes,
      totalPlacements,
    }
  } catch {
    return emptyResult()
  }
}

/**
 * Picks the best embedded image for a row, preferring the image anchored closest to preferredCol (e.g. GÖRSEL).
 */
export function pickRowImage(
  images: ExtractedImageRef[] | undefined,
  preferredCol: number | null
): ExtractedImageRef | null {
  if (!images || images.length === 0) return null
  if (images.length === 1 || preferredCol === null || preferredCol < 0) {
    return images[0]
  }
  let best = images[0]
  let bestDist = Math.abs(best.col - preferredCol)
  for (let i = 1; i < images.length; i++) {
    const d = Math.abs(images[i].col - preferredCol)
    if (d < bestDist) {
      best = images[i]
      bestDist = d
    }
  }
  return best
}
