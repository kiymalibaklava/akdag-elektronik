'use client'

import { Printer, X, Copy, Check } from 'lucide-react'
import { useState } from 'react'

// Code 128 Pattern Tablosu (B alt kümesi için)
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]

const START_B = 104
const STOP = 106

function encodeCode128B(text: string): string {
  const codes: number[] = [START_B]
  let checkSum = START_B

  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i)
    const val = charCode - 32
    if (val >= 0 && val <= 94) {
      codes.push(val)
      checkSum += val * (i + 1)
    }
  }

  const checkCode = checkSum % 103
  codes.push(checkCode)
  codes.push(STOP)

  let patternStr = ''
  for (const c of codes) {
    patternStr += CODE128_PATTERNS[c] || ''
  }

  return patternStr
}

export function buildBarcodeSvgMarkup(value: string, height = 56): string {
  const clean = value.trim()
  if (!clean) return ''

  const pattern = encodeCode128B(clean)
  const barWidth = 2
  const quietZone = 20
  let currentX = quietZone
  const rects: string[] = []

  for (let i = 0; i < pattern.length; i++) {
    const width = parseInt(pattern[i], 10) * barWidth
    const isBar = i % 2 === 0
    if (isBar) {
      rects.push(`<rect x="${currentX}" y="0" width="${width}" height="${height}" fill="#000000" />`)
    }
    currentX += width
  }

  const totalWidth = currentX + quietZone
  return `<svg viewBox="0 0 ${totalWidth} ${height}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" style="width:100%;height:auto;max-height:${height}px;display:block;"><rect width="${totalWidth}" height="${height}" fill="#ffffff" />${rects.join('')}</svg>`
}

interface BarcodeProps {
  value: string
  height?: number
  showText?: boolean
  className?: string
}

export default function BarcodeSvg({
  value,
  height = 50,
  showText = true,
  className = '',
}: BarcodeProps) {
  if (!value) return null

  const pattern = encodeCode128B(value)
  const barWidth = 2
  const quietZone = 20

  let currentX = quietZone
  const rects: { x: number; width: number }[] = []

  for (let i = 0; i < pattern.length; i++) {
    const width = parseInt(pattern[i], 10) * barWidth
    const isBar = i % 2 === 0
    if (isBar) {
      rects.push({ x: currentX, width })
    }
    currentX += width
  }

  const totalWidth = currentX + quietZone

  return (
    <div className={`flex flex-col items-center bg-white p-2 rounded ${className}`}>
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        className="w-full h-auto max-h-[64px]"
        xmlns="http://www.w3.org/2000/svg"
        shapeRendering="crispEdges"
      >
        <rect width={totalWidth} height={height} fill="#ffffff" />
        {rects.map((r, idx) => (
          <rect
            key={idx}
            x={r.x}
            y={0}
            width={r.width}
            height={height}
            fill="#000000"
          />
        ))}
      </svg>
      {showText && (
        <span className="font-mono text-xs tracking-widest font-bold text-black mt-1 uppercase">
          {value}
        </span>
      )}
    </div>
  )
}

interface BarcodeLabelModalProps {
  barcode: string
  productName: string
  brand?: string | null
  priceTl?: number | null
  shelfCode?: string | null
  onClose: () => void
}

export function BarcodeLabelModal({
  barcode,
  productName,
  brand,
  priceTl,
  shelfCode,
  onClose,
}: BarcodeLabelModalProps) {
  const [showPrice, setShowPrice] = useState(true)
  const [copies, setCopies] = useState(1)
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(barcode)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  const handlePrint = () => {
    const svgMarkup = buildBarcodeSvgMarkup(barcode, 54)
    const safeName = productName.replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const safeBrand = (brand || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const safeShelf = (shelfCode || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const formattedPrice =
      showPrice && priceTl && priceTl > 0
        ? new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(Math.round(priceTl)) + ' ₺'
        : ''

    const labelHtml = `
      <div class="label">
        <div class="header">
          <span class="store">AKDAĞ ELEKTRONİK</span>
          ${safeShelf ? `<span class="shelf">${safeShelf}</span>` : ''}
        </div>
        <div class="title">${safeBrand ? `<strong>${safeBrand}</strong> ` : ''}${safeName}</div>
        <div class="barcode">${svgMarkup}</div>
        <div class="footer">
          <span class="code">${barcode}</span>
          ${formattedPrice ? `<span class="price">${formattedPrice}</span>` : ''}
        </div>
      </div>
    `

    const count = Math.min(Math.max(1, copies), 50)
    const printWin = window.open('', '_blank', 'width=480,height=600')
    if (!printWin) return

    printWin.document.write(`
      <!doctype html>
      <html lang="tr">
      <head>
        <meta charset="utf-8" />
        <title>Barkod Etiketi - ${barcode}</title>
        <style>
          @page { size: 60mm 40mm; margin: 2mm; }
          * { box-sizing: border-box; font-family: Arial, sans-serif; }
          body { margin: 0; padding: 0; background: #fff; color: #000; }
          .label {
            width: 56mm;
            min-height: 36mm;
            padding: 2mm;
            border: 1px dashed #ccc;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            page-break-after: always;
          }
          @media print {
            .label { border: none; }
          }
          .header {
            display: flex;
            justify-content: space-between;
            font-size: 7pt;
            font-weight: 700;
            letter-spacing: 0.5px;
            border-bottom: 1px solid #000;
            padding-bottom: 1mm;
            margin-bottom: 1mm;
          }
          .title {
            font-size: 8pt;
            line-height: 1.2;
            max-height: 2.4em;
            overflow: hidden;
            margin-bottom: 1.5mm;
          }
          .barcode { width: 100%; }
          .footer {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            margin-top: 1mm;
          }
          .code {
            font-family: monospace;
            font-size: 8.5pt;
            font-weight: 700;
            letter-spacing: 1px;
          }
          .price {
            font-size: 10pt;
            font-weight: 800;
          }
        </style>
      </head>
      <body>
        ${Array.from({ length: count }).map(() => labelHtml).join('')}
        <script>window.onload = function(){ window.print(); setTimeout(function(){ window.close(); }, 300); };</script>
      </body>
      </html>
    `)
    printWin.document.close()
  }

  return (
    <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="font-display font-bold text-white uppercase tracking-wider text-base">
              Barkod Etiketi Yazdır
            </h3>
            <p className="text-xs text-white/40 mt-0.5">60x40mm termal etiket veya standart yazıcı</p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-white/40 hover:text-white transition-colors"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Etiket Önizleme */}
          <div className="bg-white text-black p-4 rounded border border-white/20 shadow-inner">
            <div className="flex items-center justify-between text-[10px] font-bold tracking-wider uppercase border-b border-black pb-1 mb-2">
              <span>AKDAĞ ELEKTRONİK</span>
              {shelfCode && <span>RAF: {shelfCode}</span>}
            </div>
            <p className="text-xs font-semibold leading-snug mb-2 line-clamp-2">
              {brand ? <span className="font-black mr-1">{brand}</span> : null}
              {productName}
            </p>
            <BarcodeSvg value={barcode} height={54} showText={false} className="p-0" />
            <div className="flex items-baseline justify-between mt-2">
              <span className="font-mono text-xs font-bold tracking-widest uppercase">{barcode}</span>
              {showPrice && priceTl && priceTl > 0 ? (
                <span className="text-sm font-black">
                  {new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(Math.round(priceTl))} ₺
                </span>
              ) : null}
            </div>
          </div>

          {/* Seçenekler */}
          <div className="flex items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-sm text-white/80 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="w-4 h-4 accent-[#DA291C]"
              />
              Etikette Fiyat Göster
            </label>

            <div className="flex items-center gap-2">
              <span className="text-xs text-white/50">Adet:</span>
              <input
                type="number"
                min={1}
                max={50}
                value={copies}
                onChange={(e) => setCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                className="w-16 input-dark rounded px-2.5 py-1.5 text-sm text-center font-mono"
              />
            </div>
          </div>

          {/* Aksiyonlar */}
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-3 bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-display font-bold uppercase tracking-wider transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Kopyalandı' : 'Kodu Kopyala'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider transition-colors"
            >
              <Printer className="w-4 h-4" />
              Etiketi Yazdır
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
