'use client'

import { useState } from 'react'
import { Minus, Plus, Printer, Trash2, X } from 'lucide-react'
import { buildBarcodeSvgMarkup } from '@/components/BarcodeSvg'
import { escapeHtml, formatTl, type LabelQueueItem } from '@/lib/magaza-pos-utils'

interface Props {
  queue: LabelQueueItem[]
  onUpdateCopies: (productId: string, copies: number) => void
  onRemove: (productId: string) => void
  onClear: () => void
  onClose: () => void
}

export default function MagazaBulkLabelModal({
  queue,
  onUpdateCopies,
  onRemove,
  onClear,
  onClose,
}: Props) {
  const [layout, setLayout] = useState<'thermal' | 'a4_grid'>('thermal')
  const [showPrice, setShowPrice] = useState(true)

  const totalLabels = queue.reduce((sum, item) => sum + Math.max(1, item.copies), 0)

  const handlePrintAll = () => {
    if (queue.length === 0) return

    const labelBlocks: string[] = []
    for (const item of queue) {
      const code = item.product.barkod?.trim()
      if (!code) continue
      const svg = buildBarcodeSvgMarkup(code, layout === 'thermal' ? 50 : 42)
      const safeName = escapeHtml(item.product.ad)
      const safeBrand = escapeHtml(item.product.marka || '')
      const safeShelf = escapeHtml(item.product.raf_kodu || '')
      const priceStr =
        showPrice && item.product.liste_fiyat_tl && item.product.liste_fiyat_tl > 0
          ? escapeHtml(formatTl(item.product.liste_fiyat_tl))
          : ''

      const cardHtml = `
        <div class="label">
          <div class="header">
            <span class="store">AKDAĞ ELEKTRONİK</span>
            ${safeShelf ? `<span class="shelf">RAF: ${safeShelf}</span>` : ''}
          </div>
          <div class="title">${safeBrand ? `<strong>${safeBrand}</strong> ` : ''}${safeName}</div>
          <div class="barcode">${svg}</div>
          <div class="footer">
            <span class="code">${escapeHtml(code)}</span>
            ${priceStr ? `<span class="price">${priceStr}</span>` : ''}
          </div>
        </div>
      `
      const qty = Math.min(50, Math.max(1, item.copies))
      for (let i = 0; i < qty; i++) {
        labelBlocks.push(cardHtml)
      }
    }

    if (labelBlocks.length === 0) return

    const printWin = window.open(
      '',
      '_blank',
      layout === 'thermal' ? 'width=460,height=640' : 'width=900,height=900'
    )
    if (!printWin) return

    const styles =
      layout === 'thermal'
        ? `
          @page { size: 60mm 40mm; margin: 2mm; }
          * { box-sizing: border-box; font-family: Arial, sans-serif; }
          body { margin: 0; padding: 0; background: #fff; color: #000; }
          .label {
            width: 56mm; min-height: 36mm; padding: 2mm;
            border: 1px dashed #ccc; display: flex; flex-direction: column;
            justify-content: space-between; page-break-after: always;
          }
          @media print { .label { border: none; } }
          .header { display: flex; justify-content: space-between; font-size: 6.5pt; font-weight: 700; border-bottom: 1px solid #000; padding-bottom: 1mm; margin-bottom: 1mm; }
          .title { font-size: 7.5pt; line-height: 1.2; max-height: 2.4em; overflow: hidden; margin-bottom: 1mm; }
          .barcode { width: 100%; }
          .footer { display: flex; justify-content: space-between; align-items: baseline; margin-top: 1mm; }
          .code { font-family: monospace; font-size: 8pt; font-weight: 700; }
          .price { font-size: 9.5pt; font-weight: 800; }
        `
        : `
          @page { size: A4; margin: 8mm; }
          * { box-sizing: border-box; font-family: Arial, sans-serif; }
          body { margin: 0; padding: 0; background: #fff; color: #000; }
          .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }
          .label {
            height: 37mm; padding: 2.5mm; border: 1px dashed #94a3b8;
            display: flex; flex-direction: column; justify-content: space-between;
            break-inside: avoid;
          }
          .header { display: flex; justify-content: space-between; font-size: 6.5pt; font-weight: 700; border-bottom: 1px solid #000; padding-bottom: 0.8mm; }
          .title { font-size: 7.5pt; line-height: 1.2; max-height: 2.4em; overflow: hidden; margin: 1mm 0; }
          .barcode { width: 100%; }
          .footer { display: flex; justify-content: space-between; align-items: baseline; }
          .code { font-family: monospace; font-size: 7.5pt; font-weight: 700; }
          .price { font-size: 9pt; font-weight: 800; }
        `

    printWin.document.write(`
      <!doctype html>
      <html lang="tr">
      <head>
        <meta charset="utf-8" />
        <title>Toplu Barkod Etiketleri (${labelBlocks.length} Adet)</title>
        <style>${styles}</style>
      </head>
      <body>
        ${layout === 'a4_grid' ? `<div class="grid">${labelBlocks.join('')}</div>` : labelBlocks.join('')}
        <script>window.onload = function(){ window.print(); setTimeout(function(){ window.close(); }, 350); };</script>
      </body>
      </html>
    `)
    printWin.document.close()
  }

  return (
    <div className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="font-display font-black text-base uppercase tracking-wider text-white flex items-center gap-2">
              <Printer className="w-5 h-5 text-brand-red" />
              Toplu Barkod Etiket Kuyruğu
            </h3>
            <p className="text-xs text-white/55 mt-0.5">
              {queue.length} ürün • Toplam <strong className="text-white">{totalLabels}</strong> etiket yazdırılacak
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-white/50 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setLayout('thermal')}
              className={`py-2.5 px-3 rounded-lg text-xs font-display font-bold uppercase tracking-wider border ${
                layout === 'thermal'
                  ? 'bg-brand-red border-brand-red text-white'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white'
              }`}
            >
              60x40mm Termal Rulo
            </button>
            <button
              type="button"
              onClick={() => setLayout('a4_grid')}
              className={`py-2.5 px-3 rounded-lg text-xs font-display font-bold uppercase tracking-wider border ${
                layout === 'a4_grid'
                  ? 'bg-brand-red border-brand-red text-white'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white'
              }`}
            >
              A4 Çoklu Etiket (3×7)
            </button>
          </div>

          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="w-4 h-4 accent-[#DA291C]"
              />
              Etiketlerde Liste Fiyatını Göster
            </label>
            {queue.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="text-xs text-red-500 hover:underline font-semibold"
              >
                Kuyruğu Temizle
              </button>
            )}
          </div>

          {queue.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-white/15 rounded-xl text-white/45 text-sm">
              Etiket kuyruğu boş. Barkod &amp; Sayım listesinden ürünlerin yanındaki &quot;+ Kuyruk&quot; butonuna basın.
            </div>
          ) : (
            <div className="space-y-2">
              {queue.map((item) => (
                <div
                  key={item.product.id}
                  className="bg-[#181818] border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{item.product.ad}</div>
                    <div className="text-[11px] font-mono text-white/55 flex gap-2 mt-0.5">
                      <span>{item.product.barkod}</span>
                      {item.product.raf_kodu && <span>• RAF: {item.product.raf_kodu}</span>}
                      {item.product.liste_fiyat_tl ? <span>• {formatTl(item.product.liste_fiyat_tl)}</span> : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateCopies(item.product.id, Math.max(1, item.copies - 1))}
                      className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center font-mono font-bold text-sm text-white">
                      {item.copies}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateCopies(item.product.id, Math.min(50, item.copies + 1))}
                      className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(item.product.id)}
                      className="p-1.5 text-white/40 hover:text-red-500 ml-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-white/10 bg-[#0F0F0F] flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-3 rounded-lg bg-[#181818] border border-white/15 text-white/75 text-xs font-display font-bold uppercase"
          >
            Kapat
          </button>
          <button
            type="button"
            disabled={totalLabels === 0}
            onClick={handlePrintAll}
            className="flex-1 py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-black uppercase tracking-wider flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" />
            Tüm Etiketleri Yazdır ({totalLabels} Adet)
          </button>
        </div>
      </div>
    </div>
  )
}
