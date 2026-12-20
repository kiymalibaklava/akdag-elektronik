'use client'

import { Download, Printer, Receipt, TrendingUp, X } from 'lucide-react'
import {
  buildSalesCsv,
  escapeHtml,
  formatTl,
  type MagazaSatisRow,
  type ZReportSummary,
} from '@/lib/magaza-pos-utils'

interface Props {
  rangeLabel: string
  summary: ZReportSummary
  sales: MagazaSatisRow[]
  onClose: () => void
}

export default function MagazaZReportModal({ rangeLabel, summary, sales, onClose }: Props) {
  const handleDownloadCsv = () => {
    const csv = buildSalesCsv(sales)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `akdag-magaza-rapor-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const handlePrintZ = (mode: 'thermal' | 'a4') => {
    const isThermal = mode === 'thermal'
    const win = window.open('', '_blank', isThermal ? 'width=380,height=640' : 'width=840,height=900')
    if (!win) return

    const logoUrl = `${window.location.origin}/logo.png`
    const printScript = `<script>(function(){var imgs=Array.prototype.slice.call(document.images);var done=false;function go(){if(done)return;done=true;setTimeout(function(){window.print();setTimeout(function(){window.close();},300);},120);}if(!imgs.length){window.onload=go;return;}var pending=0;imgs.forEach(function(img){if(img.complete)return;pending++;function dec(){pending--;if(pending<=0)go();}img.addEventListener('load',dec);img.addEventListener('error',dec);});if(pending===0){window.onload=go;}else{setTimeout(go,2000);}})();</script>`

    const nowStr = new Date().toLocaleString('tr-TR')
    const topRows = (summary.topProducts || [])
      .map(
        (p) => `
          <div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px dashed #e2e8f0;font-size:${isThermal ? '8pt' : '10.5px'};">
            <span>${p.adet}x ${escapeHtml(p.ad)}</span>
            <strong style="font-family:monospace;">${escapeHtml(formatTl(p.ciro))}</strong>
          </div>`
      )
      .join('')

    win.document.write(`
      <!doctype html>
      <html lang="tr">
      <head>
        <meta charset="utf-8" />
        <title>Z-Raporu — ${escapeHtml(rangeLabel)}</title>
        <style>
          @page { size: ${isThermal ? '80mm auto' : 'A4'}; margin: ${isThermal ? '3mm' : '14mm'}; }
          * { box-sizing: border-box; font-family: Arial, sans-serif; }
          body { margin: 0; padding: ${isThermal ? '2mm' : '0'}; ${isThermal ? 'width:74mm;' : ''} color: #0f172a; background: #fff; font-size: ${isThermal ? '9pt' : '11px'}; }
          .sep { border-top: 1px dashed #0f172a; margin: 8px 0; }
          .row { display: flex; justify-content: space-between; padding: 3px 0; }
        </style>
      </head>
      <body>
        <div style="text-align:center;">
          <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" style="height:${isThermal ? '36px' : '54px'};width:auto;object-fit:contain;margin:0 auto 4px;display:block;" />
          <div style="font-size:${isThermal ? '8.5pt' : '12px'};font-weight:800;margin-top:2px;">MAĞAZA KASA / Z-RAPORU</div>
          <div style="font-size:${isThermal ? '7.5pt' : '10px'};color:#64748b;margin-top:2px;">Dönem: ${escapeHtml(rangeLabel)} • ${escapeHtml(nowStr)}</div>
        </div>
        <div class="sep"></div>
        <div class="row"><span>Tamamlanan Satış Adedi:</span><strong>${summary.count}</strong></div>
        <div class="row"><span>İptal Edilen Satış:</span><strong>${summary.cancelledCount}</strong></div>
        <div class="row"><span>Kısmi İadeli Satış:</span><strong>${summary.partialRefundCount}</strong></div>
        <div class="sep"></div>
        <div class="row"><span>Brüt Satış Toplamı:</span><span style="font-family:monospace;">${escapeHtml(formatTl(summary.grossTotal))}</span></div>
        <div class="row"><span>Toplam İskonto:</span><span style="font-family:monospace;">-${escapeHtml(formatTl(summary.totalDiscount))}</span></div>
        <div class="row"><span>İade / İptal Tutarı:</span><span style="font-family:monospace;">-${escapeHtml(formatTl(summary.refundTotal))}</span></div>
        <div class="row" style="font-size:${isThermal ? '11.5pt' : '16px'};font-weight:900;margin-top:4px;">
          <span>NET KASA CİROSU:</span><span style="font-family:monospace;">${escapeHtml(formatTl(summary.netTotal))}</span>
        </div>
        <div class="sep"></div>
        <div style="font-weight:800;margin-bottom:4px;text-transform:uppercase;font-size:${isThermal ? '8pt' : '10px'};">Ödeme Kırılımı (Net)</div>
        <div class="row"><span>Nakit Kasa:</span><strong style="font-family:monospace;">${escapeHtml(formatTl(summary.nakit))}</strong></div>
        <div class="row"><span>Kredi Kartı (POS):</span><strong style="font-family:monospace;">${escapeHtml(formatTl(summary.kart_pos))}</strong></div>
        <div class="row"><span>Havale / EFT:</span><strong style="font-family:monospace;">${escapeHtml(formatTl(summary.havale))}</strong></div>
        <div class="row"><span>Cari Hesap:</span><strong style="font-family:monospace;">${escapeHtml(formatTl(summary.cari))}</strong></div>
        ${topRows ? `<div class="sep"></div><div style="font-weight:800;margin-bottom:4px;text-transform:uppercase;font-size:${isThermal ? '8pt' : '10px'};">En Çok Satan Ürünler</div>${topRows}` : ''}
        <div class="sep"></div>
        <div style="text-align:center;font-size:7.5pt;color:#64748b;">Akdağ Elektronik Tablet POS — İç Yönetim Raporu</div>
        ${printScript}
      </body>
      </html>
    `)
    win.document.close()
  }

  return (
    <div className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="font-display font-black text-base uppercase tracking-wider text-white flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-brand-red" />
              Kasa &amp; Z-Raporu
            </h3>
            <p className="text-xs text-white/55 mt-0.5">Dönem: {rangeLabel}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-white/50 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-[#181818] border border-white/10 rounded-xl p-3 col-span-2">
              <div className="text-[10px] uppercase text-white/50 font-bold">Net Kasa Cirosu</div>
              <div className="font-display font-black text-2xl text-brand-red mt-0.5">
                {formatTl(summary.netTotal)}
              </div>
              <div className="text-[11px] text-white/55 mt-0.5">
                {summary.count} satış • {summary.cancelledCount} iptal
              </div>
            </div>
            <div className="bg-[#181818] border border-white/10 rounded-xl p-3">
              <div className="text-[10px] uppercase text-white/50 font-bold">İskonto</div>
              <div className="font-mono font-bold text-base text-emerald-500 mt-1">
                {formatTl(summary.totalDiscount)}
              </div>
            </div>
            <div className="bg-[#181818] border border-white/10 rounded-xl p-3">
              <div className="text-[10px] uppercase text-white/50 font-bold">İade / İptal</div>
              <div className="font-mono font-bold text-base text-red-500 mt-1">
                {formatTl(summary.refundTotal)}
              </div>
            </div>
          </div>

          <div className="bg-[#181818] border border-white/10 rounded-xl p-4 space-y-2 text-xs">
            <div className="text-[11px] font-display font-bold uppercase tracking-wider text-white/55 mb-1">
              Kasa Ödeme Kırılımı (Parçalı Ödemeler Dahil)
            </div>
            {[
              { label: 'Nakit Kasa', val: summary.nakit },
              { label: 'Kredi Kartı (POS)', val: summary.kart_pos },
              { label: 'Havale / EFT', val: summary.havale },
              { label: 'Cari Hesap', val: summary.cari },
            ].map((row) => (
              <div key={row.label} className="flex justify-between py-1 border-b border-white/5 last:border-0">
                <span className="text-white/75">{row.label}</span>
                <span className="font-mono font-bold text-white">{formatTl(row.val)}</span>
              </div>
            ))}
          </div>

          {summary.topProducts.length > 0 && (
            <div className="bg-[#181818] border border-white/10 rounded-xl p-4 space-y-2 text-xs">
              <div className="text-[11px] font-display font-bold uppercase tracking-wider text-white/55">
                Dönemin En Çok Satanları
              </div>
              {summary.topProducts.map((p, idx) => (
                <div key={idx} className="flex justify-between gap-3 py-1 border-b border-white/5 last:border-0">
                  <span className="text-white/80 truncate">
                    <strong className="text-brand-red mr-1">{p.adet}x</strong>
                    {p.ad}
                  </span>
                  <span className="font-mono font-bold text-white shrink-0">{formatTl(p.ciro)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-white/10 bg-[#0F0F0F] grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            Excel (CSV)
          </button>
          <button
            type="button"
            onClick={() => handlePrintZ('thermal')}
            className="py-3 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-1.5"
          >
            <Receipt className="w-4 h-4" />
            Termal Z
          </button>
          <button
            type="button"
            onClick={() => handlePrintZ('a4')}
            className="py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            A4 Yazdır
          </button>
        </div>
      </div>
    </div>
  )
}
