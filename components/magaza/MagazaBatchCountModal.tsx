'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, Minus, Package, Plus, ScanLine, Trash2, X } from 'lucide-react'
import BarcodeScannerModal from '@/components/BarcodeScannerModal'
import { playPosBeep, type MagazaProduct } from '@/lib/magaza-pos-utils'

interface ScannedRow {
  product: MagazaProduct
  count: number
}

interface Props {
  mode: 'mal_kabul' | 'sayim'
  soundEnabled: boolean
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onCompleted: (message: string) => void
}

export default function MagazaBatchCountModal({
  mode,
  soundEnabled,
  authFetch,
  onClose,
  onCompleted,
}: Props) {
  const [rows, setRows] = useState<ScannedRow[]>([])
  const [inputCode, setInputCode] = useState('')
  const [multiMatches, setMultiMatches] = useState<MagazaProduct[]>([])
  const [note, setNote] = useState('')
  const [searching, setSearching] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showCamera, setShowCamera] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const draftKey = `akdag-magaza-batch-draft-${mode}-v1`

  useEffect(() => {
    inputRef.current?.focus()
    try {
      const raw = localStorage.getItem(draftKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed?.rows) && parsed.rows.length > 0) setRows(parsed.rows)
        if (typeof parsed?.note === 'string') setNote(parsed.note)
      }
    } catch {}
  }, [draftKey])

  useEffect(() => {
    try {
      if (rows.length === 0 && !note.trim()) localStorage.removeItem(draftKey)
      else localStorage.setItem(draftKey, JSON.stringify({ rows, note }))
    } catch {}
  }, [rows, note, draftKey])

  const requestClose = useCallback(() => {
    if (rows.length > 0 && !window.confirm(`${rows.length} ürün taslak olarak kaydedildi. Pencereyi kapatmak istiyor musunuz?`)) {
      return
    }
    onClose()
  }, [rows.length, onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showCamera) requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showCamera, requestClose])

  const handleScanCode = useCallback(
    async (raw: string) => {
      const code = raw.trim()
      if (!code) return
      setSearching(true)
      setStatusMsg(null)
      try {
        const res = await authFetch(`/api/admin/magaza/ara?q=${encodeURIComponent(code)}&limit=10`)
        const data = await res.json()
        const items: MagazaProduct[] = data.items || []
        const exact = items.find((i) => i.barkod?.toLowerCase() === code.toLowerCase()) || (items.length === 1 ? items[0] : null)

        if (!exact) {
          if (items.length > 1) {
            setMultiMatches(items)
            setStatusMsg({
              type: 'ok',
              text: `"${code}" için ${items.length} ürün bulundu. Eklemek istediğinize tıklayın:`,
            })
          } else {
            setMultiMatches([])
            if (soundEnabled) playPosBeep('error')
            setStatusMsg({
              type: 'err',
              text: `"${code}" eşleşen ürün bulunamadı.`,
            })
          }
          return
        }

        setMultiMatches([])
        if (soundEnabled) playPosBeep('scan')
        setRows((prev) => {
          const existing = prev.find((r) => r.product.id === exact.id)
          if (existing) {
            return prev.map((r) =>
              r.product.id === exact.id ? { ...r, count: r.count + 1 } : r
            )
          }
          return [{ product: exact, count: 1 }, ...prev]
        })
        setStatusMsg({ type: 'ok', text: `+1 okutuldu: ${exact.ad}` })
        setInputCode('')
      } catch {
        if (soundEnabled) playPosBeep('error')
        setStatusMsg({ type: 'err', text: 'Bağlantı hatası oluştu.' })
      } finally {
        setSearching(false)
        setTimeout(() => inputRef.current?.focus(), 60)
      }
    },
    [authFetch, soundEnabled]
  )

  const handleCommit = async () => {
    if (rows.length === 0) return
    setSaving(true)
    try {
      const res = await authFetch('/api/admin/magaza/stok', {
        method: 'POST',
        body: JSON.stringify({
          action: 'batch',
          mode,
          aciklama: note.trim() || undefined,
          items: rows.map((r) => ({ urun_id: r.product.id, adet: r.count })),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (soundEnabled) playPosBeep('error')
        setStatusMsg({ type: 'err', text: data.error || 'Toplu stok güncellenemedi.' })
        return
      }
      try {
        localStorage.removeItem(draftKey)
      } catch {}
      if (soundEnabled) playPosBeep('ok')
      onCompleted(
        mode === 'sayim'
          ? `Seri sayım kaydedildi (${data.processedCount || rows.length} ürün güncellendi).`
          : `Seri mal kabul tamamlandı (${data.processedCount || rows.length} ürün stoğa eklendi).`
      )
    } catch {
      if (soundEnabled) playPosBeep('error')
      setStatusMsg({ type: 'err', text: 'Sunucu bağlantı hatası.' })
    } finally {
      setSaving(false)
    }
  }

  const totalUnits = rows.reduce((s, r) => s + r.count, 0)

  return (
    <div className="magaza-root fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="font-display font-black text-base sm:text-lg uppercase tracking-wider text-white flex items-center gap-2">
              <ScanLine className="w-5 h-5 text-brand-red" />
              {mode === 'sayim' ? 'Seri Raf Sayımı Modu' : 'Seri Mal Kabul Modu'}
            </h3>
            <p className="text-xs text-white/55 mt-0.5">
              {mode === 'sayim'
                ? 'Barkodları art arda okutun; beklenen stok ile farkı görün ve tek tıkla eşitleyin.'
                : 'Gelen kutuların barkodlarını art arda okutun; tümünü tek seferde stoğa ekleyin.'}
            </p>
          </div>
          <button type="button" onClick={requestClose} className="p-2 text-white/50 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Barkod Giriş & Kamera */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleScanCode(inputCode)
            }}
            className="flex gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              data-hid-ignore="1"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              placeholder="El okuyucuyla barkod okutun veya yazıp Enter'a basın..."
              className="input-dark rounded-lg flex-1 font-mono text-sm py-3 px-3.5"
            />
            <button
              type="submit"
              disabled={searching || !inputCode.trim()}
              className="px-4 py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider shrink-0"
            >
              {searching ? '...' : 'Ekle'}
            </button>
            <button
              type="button"
              onClick={() => setShowCamera(true)}
              className="px-3.5 py-3 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white flex items-center gap-1.5 text-xs font-display font-bold uppercase shrink-0"
              title="Kamera ile okut"
            >
              <Camera className="w-4 h-4 text-brand-red" />
              <span className="hidden sm:inline">Kamera</span>
            </button>
          </form>

          {statusMsg && (
            <div
              className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-500'
                  : 'bg-red-500/15 border-red-500/35 text-red-500'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {multiMatches.length > 0 && (
            <div className="bg-[#181818] border border-sky-500/35 rounded-xl p-2 space-y-1 max-h-44 overflow-y-auto">
              {multiMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    if (soundEnabled) playPosBeep('scan')
                    setRows((prev) => {
                      const ex = prev.find((r) => r.product.id === m.id)
                      if (ex) return prev.map((r) => (r.product.id === m.id ? { ...r, count: r.count + 1 } : r))
                      return [{ product: m, count: 1 }, ...prev]
                    })
                    setStatusMsg({ type: 'ok', text: `+1 eklendi: ${m.ad}` })
                    setMultiMatches([])
                    setInputCode('')
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between text-xs"
                >
                  <span className="font-semibold text-white truncate">{m.ad}</span>
                  <span className="text-[10px] font-mono text-emerald-500 shrink-0 ml-2">
                    Stok: {m.stok_adedi ?? 0} • +1
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Okutulan Liste */}
          {rows.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-white/15 rounded-xl text-white/45 text-sm">
              Henüz ürün okutulmadı. Barkod okuyucunuzu veya kamerayı kullanarak taramaya başlayın.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-white/55 px-1">
                <span>
                  <strong className="text-white">{rows.length}</strong> farklı ürün •{' '}
                  <strong className="text-white">{totalUnits}</strong> toplam adet
                </span>
                <button
                  type="button"
                  onClick={() => setRows([])}
                  className="text-red-500 hover:underline text-xs"
                >
                  Listeyi Temizle
                </button>
              </div>

              {rows.map((r) => {
                const diff = mode === 'sayim' ? r.count - (r.product.stok_adedi ?? 0) : r.count
                return (
                  <div
                    key={r.product.id}
                    className="bg-[#181818] border border-white/10 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-lg bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden">
                        {r.product.fotograflar?.[0] ? (
                          <img src={r.product.fotograflar[0]} alt="" className="w-full h-full object-contain" />
                        ) : (
                          <Package className="w-5 h-5 text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{r.product.ad}</div>
                        <div className="text-[11px] font-mono text-white/55 flex flex-wrap gap-2 mt-0.5">
                          <span>Mevcut: {r.product.stok_adedi ?? 0}</span>
                          {r.product.barkod && <span>• {r.product.barkod}</span>}
                          {mode === 'sayim' ? (
                            <span
                              className={`font-bold ${
                                diff === 0
                                  ? 'text-white/50'
                                  : diff > 0
                                    ? 'text-emerald-500'
                                    : 'text-red-500'
                              }`}
                            >
                              • Fark: {diff > 0 ? `+${diff}` : diff}
                            </span>
                          ) : (
                            <span className="text-emerald-500 font-bold">
                              → Yeni: {(r.product.stok_adedi ?? 0) + r.count}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setRows((prev) =>
                            prev.map((x) =>
                              x.product.id === r.product.id
                                ? { ...x, count: Math.max(mode === 'sayim' ? 0 : 1, x.count - 1) }
                                : x
                            )
                          )
                        }
                        className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min={mode === 'sayim' ? 0 : 1}
                        data-hid-ignore="1"
                        value={r.count}
                        onChange={(e) => {
                          const val = Math.max(mode === 'sayim' ? 0 : 1, Math.trunc(Number(e.target.value) || 0))
                          setRows((prev) =>
                            prev.map((x) => (x.product.id === r.product.id ? { ...x, count: val } : x))
                          )
                        }}
                        className="w-16 input-dark rounded py-1 text-center font-mono text-sm font-bold"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRows((prev) =>
                            prev.map((x) =>
                              x.product.id === r.product.id ? { ...x, count: x.count + 1 } : x
                            )
                          )
                        }
                        className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((x) => x.product.id !== r.product.id))}
                        className="p-2 text-white/40 hover:text-red-500 ml-1"
                      >
                        <Trash2 className="w-4 h-4" />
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
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={mode === 'sayim' ? 'Sayım açıklaması (örn: A koridoru sayımı)' : 'İrsaliye / Tedarikçi notu (opsiyonel)'}
            className="input-dark rounded-lg px-3 py-2.5 text-xs"
          />
        </div>

        <div className="p-4 border-t border-white/10 bg-[#0F0F0F] flex gap-2.5">
          <button
            type="button"
            onClick={requestClose}
            className="px-5 py-3 rounded-lg bg-[#181818] border border-white/15 text-white/75 text-xs font-display font-bold uppercase"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={rows.length === 0 || saving}
            onClick={handleCommit}
            className="flex-1 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-display font-black uppercase tracking-wider flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving
              ? 'Kaydediliyor...'
              : mode === 'sayim'
                ? `Tüm Sayımı Onayla (${rows.length} Ürün)`
                : `Tümünü Stoğa Ekle (+${totalUnits} Adet)`}
          </button>
        </div>
      </div>

      {showCamera && (
        <BarcodeScannerModal
          title={mode === 'sayim' ? 'Sayım İçin Barkod Okut' : 'Mal Kabul Barkodu Okut'}
          onScan={(code) => {
            setShowCamera(false)
            handleScanCode(code)
          }}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  )
}
