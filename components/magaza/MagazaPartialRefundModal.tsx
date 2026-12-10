'use client'

import { useState } from 'react'
import { Minus, Plus, RotateCcw, X } from 'lucide-react'
import {
  formatTl,
  getRemainingRefundableQty,
  type MagazaSatisRow,
} from '@/lib/magaza-pos-utils'

interface Props {
  sale: MagazaSatisRow
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onSuccess: (message: string) => void
}

export default function MagazaPartialRefundModal({ sale, authFetch, onClose, onSuccess }: Props) {
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({})
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const refundableLines = (sale.kalemler || [])
    .map((k, idx) => {
      const key = k.urun_id || `${k.ad}-${idx}`
      const maxQty = getRemainingRefundableQty(sale, k)
      const netUnit = k.adet > 0 ? Math.round(Number(k.satir_toplam) / Number(k.adet)) : Number(k.birim_fiyat || 0)
      return { key, kalem: k, maxQty, netUnit }
    })
    .filter((l) => l.maxQty > 0)

  const selectedLines = refundableLines
    .map((l) => ({ ...l, refundQty: qtyMap[l.key] || 0 }))
    .filter((l) => l.refundQty > 0)

  const totalRefundAmount = selectedLines.reduce((s, l) => s + l.refundQty * l.netUnit, 0)

  const handleSubmit = async () => {
    if (selectedLines.length === 0) return
    setSubmitting(true)
    setError('')
    try {
      const res = await authFetch('/api/admin/magaza/satis', {
        method: 'PATCH',
        body: JSON.stringify({
          id: sale.id,
          action: 'kismi_iade',
          neden: reason.trim() || undefined,
          kalemler: selectedLines.map((l) => ({
            urun_id: l.kalem.urun_id,
            ad: l.kalem.ad,
            adet: l.refundQty,
          })),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Kısmi iade işlenemedi.')
        return
      }
      onSuccess(`${sale.satis_no} için ${formatTl(totalRefundAmount)} kısmi iade alındı ve ürünler stoğa eklendi.`)
    } catch {
      setError('Sunucuya bağlanılamadı.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="font-display font-black text-base uppercase tracking-wider text-white flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-amber-500" />
              Kısmi Ürün İadesi
            </h3>
            <p className="font-mono text-xs text-white/55 mt-0.5">{sale.satis_no}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-white/50 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/35 text-red-500 text-xs font-medium">
              {error}
            </div>
          )}

          {refundableLines.length === 0 ? (
            <div className="py-8 text-center text-white/55 text-sm">
              Bu satıştaki tüm ürünler daha önce iade edilmiş.
            </div>
          ) : (
            <div className="space-y-2">
              {refundableLines.map((l) => {
                const current = qtyMap[l.key] || 0
                return (
                  <div
                    key={l.key}
                    className={`bg-[#181818] border rounded-xl p-3 flex items-center justify-between gap-3 ${
                      current > 0 ? 'border-amber-500/50' : 'border-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{l.kalem.ad}</div>
                      <div className="text-[11px] font-mono text-white/55 mt-0.5">
                        İade edilebilir: {l.maxQty} adet • Birim: {formatTl(l.netUnit)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setQtyMap((prev) => ({ ...prev, [l.key]: Math.max(0, (prev[l.key] || 0) - 1) }))
                        }
                        className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-amber-500 flex items-center justify-center text-white"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center font-mono font-bold text-sm text-white">
                        {current}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setQtyMap((prev) => ({
                            ...prev,
                            [l.key]: Math.min(l.maxQty, (prev[l.key] || 0) + 1),
                          }))
                        }
                        className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-amber-500 flex items-center justify-center text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <input
            type="text"
            data-hid-ignore="1"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="İade nedeni (opsiyonel — örn: farklı model ile değiştirildi)"
            className="input-dark rounded-lg px-3 py-2.5 text-xs"
          />

          <div className="bg-[#181818] border border-white/10 rounded-xl px-4 py-3 flex items-center justify-between">
            <span className="text-xs text-white/60 uppercase font-display font-bold">
              İade Edilecek Tutar
            </span>
            <span className="font-display font-black text-xl text-amber-500">
              {formatTl(totalRefundAmount)}
            </span>
          </div>
        </div>

        <div className="p-4 border-t border-white/10 bg-[#0F0F0F] flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-3 rounded-lg bg-[#181818] border border-white/15 text-white/75 text-xs font-display font-bold uppercase"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={selectedLines.length === 0 || submitting}
            onClick={handleSubmit}
            className="flex-1 py-3 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-display font-black uppercase tracking-wider"
          >
            {submitting ? 'İşleniyor...' : 'Kısmi İadeyi Onayla & Stoğa Ekle'}
          </button>
        </div>
      </div>
    </div>
  )
}
