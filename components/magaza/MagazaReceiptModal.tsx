'use client'

import { useState } from 'react'
import { Check, Copy, MessageCircle, Printer, Receipt, FileText, X } from 'lucide-react'
import {
  ODEME_LABELS,
  buildPosWhatsAppMessage,
  buildWhatsAppUrl,
  escapeHtml,
  formatTl,
  formatTlExact,
  type MagazaSatisRow,
} from '@/lib/magaza-pos-utils'

interface Props {
  sale: MagazaSatisRow
  sescimOrtakSayisi?: number
  onClose: () => void
}

export default function MagazaReceiptModal({ sale, sescimOrtakSayisi = 0, onClose }: Props) {
  const [paperFormat, setPaperFormat] = useState<'thermal' | 'a4'>('thermal')
  const [waPhone, setWaPhone] = useState(sale.musteri_telefon || '')
  const [copied, setCopied] = useState(false)

  const toplam = Number(sale.toplam_tutar || 0)
  const iadeToplam = Number(sale.iade_toplam || 0)
  const netToplam = Math.max(0, toplam - iadeToplam)
  const kdvHaric = netToplam / 1.2
  const kdvTutari = netToplam - kdvHaric

  const waMessage = buildPosWhatsAppMessage({
    tip: 'satis',
    belgeNo: sale.satis_no,
    musteriAdi: sale.musteri_adi,
    kalemler: sale.kalemler || [],
    toplamTutar: netToplam,
    iskonto: Number(sale.iskonto || 0),
    odemeTipi: sale.odeme_tipi,
    odemeDetay: sale.odeme_detay,
  })

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(waMessage)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  const handlePrint = () => {
    const isThermal = paperFormat === 'thermal'
    const printWin = window.open('', '_blank', isThermal ? 'width=380,height=680' : 'width=840,height=920')
    if (!printWin) return

    const logoUrl = `${window.location.origin}/logo.png`
    const printScript = `<script>(function(){var imgs=Array.prototype.slice.call(document.images);var done=false;function go(){if(done)return;done=true;setTimeout(function(){window.print();setTimeout(function(){window.close();},300);},120);}if(!imgs.length){window.onload=go;return;}var pending=0;imgs.forEach(function(img){if(img.complete)return;pending++;function dec(){pending--;if(pending<=0)go();}img.addEventListener('load',dec);img.addEventListener('error',dec);});if(pending===0){window.onload=go;}else{setTimeout(go,2000);}})();</script>`

    const dateStr = new Date(sale.created_at).toLocaleString('tr-TR')
    const paymentLines =
      Array.isArray(sale.odeme_detay) && sale.odeme_detay.length > 0
        ? sale.odeme_detay
            .map((p) => `${escapeHtml(ODEME_LABELS[p.tip] || p.tip)}: <strong>${escapeHtml(formatTl(p.tutar))}</strong>`)
            .join('<br/>')
        : escapeHtml(ODEME_LABELS[sale.odeme_tipi] || sale.odeme_tipi)

    const itemsRowsHtml = (sale.kalemler || [])
      .map((k) => {
        if (isThermal) {
          return `
            <tr>
              <td colspan="2" style="padding-top:4px;font-weight:600;">${escapeHtml(k.ad)}</td>
            </tr>
            <tr style="border-bottom:1px dashed #ccc;">
              <td style="padding-bottom:4px;color:#444;">${k.adet} x ${escapeHtml(formatTl(k.birim_fiyat))}${k.satir_iskonto ? ` (-${escapeHtml(formatTl(k.satir_iskonto))})` : ''}</td>
              <td style="padding-bottom:4px;text-align:right;font-weight:700;">${escapeHtml(formatTl(k.satir_toplam))}</td>
            </tr>
          `
        }
        return `
          <tr>
            <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb;">
              <div style="font-weight:700;">${escapeHtml(k.ad)}</div>
              ${k.barkod ? `<div style="font-size:10px;color:#64748b;font-family:monospace;">Barkod: ${escapeHtml(k.barkod)}</div>` : ''}
            </td>
            <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb;text-align:center;">${k.adet}</td>
            <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace;">${escapeHtml(formatTlExact(k.birim_fiyat))}</td>
            <td style="padding:8px 6px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:700;font-family:monospace;">${escapeHtml(formatTlExact(k.satir_toplam))}</td>
          </tr>
        `
      })
      .join('')

    const html = isThermal
      ? `<!doctype html><html lang="tr"><head><meta charset="utf-8" /><title>Fiş ${escapeHtml(sale.satis_no)}</title>
        <style>
          @page { size: 80mm auto; margin: 3mm; }
          * { box-sizing: border-box; font-family: Arial, sans-serif; }
          body { margin: 0; padding: 2mm; width: 74mm; font-size: 9pt; color: #000; background: #fff; }
          .center { text-align: center; }
          .sep { border-top: 1px dashed #000; margin: 6px 0; }
          table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
          .row { display: flex; justify-content: space-between; margin: 2px 0; }
          .total { font-size: 11.5pt; font-weight: 800; }
        </style></head><body>
        <div class="center">
          <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" style="height:40px;width:auto;object-fit:contain;margin:0 auto 4px;display:block;" />
          <div style="font-size:7.5pt;font-weight:700;">Profesyonel Ses, Işık &amp; Görüntü Sistemleri</div>
          <div style="font-size:7pt;color:#444;margin-top:2px;">Cumhuriyet Mh. Sur Cd. No:17/A Melikgazi / KAYSERİ</div>
          <div style="font-size:7.5pt;font-weight:700;">Tel: 0850 305 38 70</div>
        </div>
        <div class="sep"></div>
        <div class="row"><span>Fiş No:</span><strong style="font-family:monospace;">${escapeHtml(sale.satis_no)}</strong></div>
        <div class="row"><span>Tarih:</span><span>${escapeHtml(dateStr)}</span></div>
        ${sale.musteri_adi ? `<div class="row"><span>Müşteri:</span><strong>${escapeHtml(sale.musteri_adi)}</strong></div>` : ''}
        ${sale.musteri_telefon ? `<div class="row"><span>Telefon:</span><span>${escapeHtml(sale.musteri_telefon)}</span></div>` : ''}
        <div class="sep"></div>
        <table>${itemsRowsHtml}</table>
        <div class="sep"></div>
        <div class="row"><span>Ara Toplam:</span><span>${escapeHtml(formatTl(sale.ara_toplam))}</span></div>
        ${Number(sale.iskonto) > 0 ? `<div class="row"><span>İndirim:</span><span>-${escapeHtml(formatTl(sale.iskonto))}</span></div>` : ''}
        ${iadeToplam > 0 ? `<div class="row"><span>Kısmi İade:</span><span>-${escapeHtml(formatTl(iadeToplam))}</span></div>` : ''}
        <div class="row total" style="margin-top:4px;"><span>TOPLAM:</span><span>${escapeHtml(formatTl(netToplam))}</span></div>
        <div class="row" style="font-size:7.5pt;color:#444;"><span>KDV (%20 Dahil):</span><span>${escapeHtml(formatTlExact(kdvTutari))}</span></div>
        <div class="sep"></div>
        <div style="font-size:8pt;">Ödeme:<br/>${paymentLines}</div>
        ${sale.nakit_alinan && sale.nakit_alinan > 0 ? `<div class="row" style="font-size:8pt;margin-top:3px;"><span>Nakit Alınan:</span><span>${escapeHtml(formatTl(sale.nakit_alinan))}</span></div>` : ''}
        ${sale.para_ustu && sale.para_ustu > 0 ? `<div class="row" style="font-size:8.5pt;font-weight:700;"><span>Para Üstü:</span><span>${escapeHtml(formatTl(sale.para_ustu))}</span></div>` : ''}
        ${sale.notlar ? `<div class="sep"></div><div style="font-size:7.5pt;">Not: ${escapeHtml(sale.notlar)}</div>` : ''}
        <div class="sep"></div>
        <div class="center" style="font-size:7.5pt;line-height:1.4;">
          <strong>Mali Değeri Yoktur — Satış Bilgi Fişidir.</strong><br/>
          Orijinal Distribütör Garantili Ürünler.<br/>
          Bizi tercih ettiğiniz için teşekkürler!
        </div>
        ${printScript}
        </body></html>`
      : `<!doctype html><html lang="tr"><head><meta charset="utf-8" /><title>Satış Bilgi Fişi ${escapeHtml(sale.satis_no)}</title>
        <style>
          @page { size: A4; margin: 14mm; }
          * { box-sizing: border-box; font-family: Arial, sans-serif; }
          body { margin: 0; color: #0f172a; background: #fff; font-size: 11px; }
          .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #DA291C; padding-bottom: 14px; margin-bottom: 18px; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; }
          th { background: #f1f5f9; text-align: left; padding: 8px 6px; font-size: 10px; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; }
          .totals { width: 280px; margin-left: auto; margin-top: 16px; }
          .trow { display: flex; justify-content: space-between; padding: 4px 0; }
        </style></head><body>
        <div class="header">
          <div style="display:flex;align-items:center;gap:14px;">
            <img src="${escapeHtml(logoUrl)}" alt="Akdağ Elektronik" style="height:56px;width:auto;object-fit:contain;display:block;" />
            <div>
              <div style="font-size:10.5px;color:#334155;font-weight:700;">Profesyonel Ses, Işık &amp; Görüntü Sistemleri</div>
              <div style="font-size:9.5px;color:#64748b;margin-top:2px;">Cumhuriyet Mah. Sur Cad. No:17/A Melikgazi / KAYSERİ</div>
              <div style="font-size:9.5px;color:#475569;font-weight:700;">Tel: 0850 305 38 70 • akdagelektronik.com</div>
            </div>
          </div>
          <div style="text-align:right;">
            <div style="background:#0f172a;color:#fff;padding:4px 10px;font-weight:800;font-size:10px;display:inline-block;border-radius:4px;">MAĞAZA SATIŞ BİLGİ FİŞİ</div>
            <div style="font-size:15px;font-weight:900;color:#DA291C;font-family:monospace;margin-top:6px;">#${escapeHtml(sale.satis_no)}</div>
            <div style="font-size:10px;color:#64748b;margin-top:2px;">${escapeHtml(dateStr)}</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;background:#f8fafc;border:1px solid #e2e8f0;padding:12px;border-radius:6px;margin-bottom:14px;">
          <div>
            <div style="font-size:9px;font-weight:700;color:#64748b;text-transform:uppercase;">Müşteri</div>
            <div style="font-size:13px;font-weight:800;margin-top:2px;">${escapeHtml(sale.musteri_adi || 'Perakende Müşteri')}</div>
            ${sale.musteri_telefon ? `<div style="font-size:11px;color:#475569;">Tel: ${escapeHtml(sale.musteri_telefon)}</div>` : ''}
          </div>
          <div style="text-align:right;">
            <div style="font-size:9px;font-weight:700;color:#64748b;text-transform:uppercase;">Ödeme Bilgisi</div>
            <div style="font-size:11px;margin-top:2px;">${paymentLines}</div>
          </div>
        </div>
        <table>
          <thead><tr><th>Ürün / Hizmet</th><th style="text-align:center;">Adet</th><th style="text-align:right;">Birim Fiyat</th><th style="text-align:right;">Tutar</th></tr></thead>
          <tbody>${itemsRowsHtml}</tbody>
        </table>
        <div class="totals">
          <div class="trow"><span>Ara Toplam</span><span style="font-family:monospace;">${escapeHtml(formatTlExact(sale.ara_toplam))}</span></div>
          ${Number(sale.iskonto) > 0 ? `<div class="trow" style="color:#059669;"><span>İskonto</span><span style="font-family:monospace;">-${escapeHtml(formatTlExact(sale.iskonto))}</span></div>` : ''}
          ${iadeToplam > 0 ? `<div class="trow" style="color:#dc2626;"><span>Kısmi İade</span><span style="font-family:monospace;">-${escapeHtml(formatTlExact(iadeToplam))}</span></div>` : ''}
          <div class="trow" style="color:#64748b;font-size:10px;"><span>KDV Hariç</span><span style="font-family:monospace;">${escapeHtml(formatTlExact(kdvHaric))}</span></div>
          <div class="trow" style="color:#64748b;font-size:10px;"><span>KDV (%20)</span><span style="font-family:monospace;">${escapeHtml(formatTlExact(kdvTutari))}</span></div>
          <div class="trow" style="border-top:2px solid #0f172a;padding-top:8px;margin-top:6px;font-size:15px;font-weight:900;">
            <span>GENEL TOPLAM</span><span style="color:#DA291C;font-family:monospace;">${escapeHtml(formatTlExact(netToplam))}</span>
          </div>
        </div>
        ${sale.notlar ? `<div style="margin-top:16px;padding:10px;background:#f8fafc;border-left:3px solid #DA291C;font-size:10.5px;"><strong>Not:</strong> ${escapeHtml(sale.notlar)}</div>` : ''}
        <div style="margin-top:28px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:9.5px;color:#64748b;text-align:center;">
          Bu belge satış bilgi ve teslim fişidir, mali fatura yerine geçmez. Tüm ürünler orijinal distribütör garantilidir. • akdagelektronik.com
        </div>
        ${printScript}
        </body></html>`

    printWin.document.write(html)
    printWin.document.close()
  }

  return (
    <div className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-500">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-black text-base uppercase tracking-wider text-white">
                Satış Fişi &amp; Paylaşım
              </h3>
              <p className="font-mono text-xs text-emerald-500 font-semibold">{sale.satis_no}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-white/50 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {sescimOrtakSayisi > 0 && (
            <div className="text-xs bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 font-medium rounded-lg px-3 py-2">
              ✓ Ortak stoklu {sescimOrtakSayisi} ürün Sescim.com ile anlık senkronlandı.
            </div>
          )}

          {/* Kağıt Formatı Seçimi */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPaperFormat('thermal')}
              className={`py-2.5 px-3 rounded-lg text-xs font-display font-bold uppercase tracking-wider border flex items-center justify-center gap-2 ${
                paperFormat === 'thermal'
                  ? 'bg-brand-red border-brand-red text-white'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white'
              }`}
            >
              <Receipt className="w-4 h-4" />
              80mm Termal Fiş
            </button>
            <button
              type="button"
              onClick={() => setPaperFormat('a4')}
              className={`py-2.5 px-3 rounded-lg text-xs font-display font-bold uppercase tracking-wider border flex items-center justify-center gap-2 ${
                paperFormat === 'a4'
                  ? 'bg-brand-red border-brand-red text-white'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4" />
              A4 Bilgi Fişi
            </button>
          </div>

          {/* Fiş Önizleme */}
          <div className="bg-[#181818] border border-white/10 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-white/60 border-b border-white/10 pb-2">
              <span>{sale.musteri_adi || 'Perakende Müşteri'}</span>
              <span className="font-mono">{new Date(sale.created_at).toLocaleString('tr-TR')}</span>
            </div>

            <div className="space-y-1.5">
              {(sale.kalemler || []).map((k, idx) => (
                <div key={idx} className="flex justify-between gap-2 text-white/85">
                  <span className="truncate">
                    <strong>{k.adet}x</strong> {k.ad}
                  </span>
                  <span className="font-mono shrink-0">{formatTl(k.satir_toplam)}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-white/10 pt-2 space-y-1">
              {Number(sale.iskonto) > 0 && (
                <div className="flex justify-between text-emerald-500">
                  <span>İskonto</span>
                  <span className="font-mono">-{formatTl(sale.iskonto)}</span>
                </div>
              )}
              {iadeToplam > 0 && (
                <div className="flex justify-between text-red-500">
                  <span>Kısmi İade</span>
                  <span className="font-mono">-{formatTl(iadeToplam)}</span>
                </div>
              )}
              <div className="flex justify-between font-display font-black text-base text-white pt-1">
                <span>TOPLAM</span>
                <span className="text-brand-red">{formatTl(netToplam)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-white/50">
                <span>Ödeme</span>
                <span>
                  {Array.isArray(sale.odeme_detay) && sale.odeme_detay.length > 0
                    ? sale.odeme_detay.map((p) => `${ODEME_LABELS[p.tip]}: ${formatTl(p.tutar)}`).join(' + ')
                    : ODEME_LABELS[sale.odeme_tipi] || sale.odeme_tipi}
                </span>
              </div>
              {sale.para_ustu && sale.para_ustu > 0 ? (
                <div className="flex justify-between text-[11px] text-emerald-500 font-bold">
                  <span>Para Üstü</span>
                  <span className="font-mono">{formatTl(sale.para_ustu)}</span>
                </div>
              ) : null}
            </div>
          </div>

          {/* WhatsApp Hızlı Gönderim */}
          <div className="bg-[#181818] border border-white/10 rounded-xl p-3.5 space-y-2.5">
            <label className="text-[11px] font-display font-bold uppercase tracking-wider text-white/60 block">
              Müşteriye WhatsApp&apos;tan Fiş Özeti Gönder
            </label>
            <div className="flex gap-2">
              <input
                type="tel"
                data-hid-ignore="1"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                placeholder="05XX XXX XX XX (opsiyonel)"
                className="input-dark rounded-lg flex-1 px-3 py-2 text-xs font-mono"
              />
              <a
                href={buildWhatsAppUrl(waPhone, waMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                Gönder
              </a>
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-white/10 grid grid-cols-2 gap-2.5 bg-[#0F0F0F]">
          <button
            type="button"
            onClick={handleCopyText}
            className="py-3 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Kopyalandı' : 'Özeti Kopyala'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" />
            {paperFormat === 'thermal' ? 'Termal Yazdır' : 'A4 Yazdır'}
          </button>
        </div>
      </div>
    </div>
  )
}
