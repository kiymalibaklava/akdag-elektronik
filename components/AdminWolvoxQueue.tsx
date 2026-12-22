'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Search,
  Edit,
  RefreshCw,
  Package,
  ChevronLeft,
  ChevronRight,
  Calendar,
  CheckCircle2,
  ArrowRight,
  EyeOff,
  Clock,
  AlertTriangle,
} from 'lucide-react'
import AdminAddProduct from './AdminAddProduct'

interface MatchedProduct {
  id: string
  ad: string
  model_kodu: string | null
  barkod: string | null
  stok_adedi: number
  stok_durumu: string | null
}

interface WolvoxItem {
  id: string
  stok_kodu: string
  stok_adi: string
  aciklama?: string
  fiyat_doviz: number
  doviz_tipi: string
  stok_miktari: number
  yil?: number
  is_processed: boolean
  matched_product?: MatchedProduct | null
  stok_farki?: number | null
}

interface ApiResponse {
  data: WolvoxItem[]
  total: number
  page: number
  totalPages: number
  yillar: number[]
  counts?: {
    all: number
    stok_farki: number
    yeni_urun: number
  }
}

type QueueTip = 'all' | 'stok_farki' | 'yeni_urun'

// Wolvox'ta özellikler genellikle STOK_ADI'na virgülle sıkıştırılır.
// Bu fonksiyon adı ve açıklamayı akıllıca ayırır.
function splitStokAdi(stok_adi: string, mevcutAciklama?: string): { ad: string; aciklama: string } {
  if (mevcutAciklama && mevcutAciklama.trim().length > 5) {
    return { ad: stok_adi.trim(), aciklama: mevcutAciklama.trim() }
  }
  if (!stok_adi) return { ad: '', aciklama: '' }
  const commaIndex = stok_adi.indexOf(',')
  if (commaIndex > 5 && commaIndex < stok_adi.length - 3) {
    return {
      ad: stok_adi.substring(0, commaIndex).trim(),
      aciklama: stok_adi.substring(commaIndex + 1).trim(),
    }
  }
  if (stok_adi.length > 60) {
    const cutAt = stok_adi.lastIndexOf(' ', 60)
    const splitAt = cutAt > 15 ? cutAt : 60
    return {
      ad: stok_adi.substring(0, splitAt).trim(),
      aciklama: stok_adi.substring(splitAt).trim(),
    }
  }
  return { ad: stok_adi.trim(), aciklama: '' }
}

export default function AdminWolvoxQueue() {
  const [items, setItems] = useState<WolvoxItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [editingItem, setEditingItem] = useState<WolvoxItem | null>(null)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [yillar, setYillar] = useState<number[]>([])
  const [selectedYil, setSelectedYil] = useState<string>('')
  const [tip, setTip] = useState<QueueTip>('all')
  const [counts, setCounts] = useState({ all: 0, stok_farki: 0, yeni_urun: 0 })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text })
    setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 4500)
  }, [])

  const loadItems = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)

      const params = new URLSearchParams({
        page: page.toString(),
        tip,
      })
      if (selectedYil) params.set('yil', selectedYil)
      if (search) params.set('search', search)

      const res = await fetch(`/api/wolvox-taslak?${params}`)
      const json: ApiResponse = await res.json()

      if (!res.ok) {
        setError((json as { error?: string }).error || 'Bilinmeyen hata')
        return
      }

      setItems(json.data || [])
      setTotal(json.total || 0)
      setTotalPages(json.totalPages || 1)
      if (json.yillar?.length > 0) setYillar(json.yillar)
      if (json.counts) setCounts(json.counts)
      setSelectedIds(new Set())
    } catch (e) {
      setError('Sunucuya bağlanılamadı.')
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [page, selectedYil, search, tip])

  useEffect(() => {
    loadItems()
  }, [loadItems])

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput)
      setPage(1)
    }, 400)
    return () => clearTimeout(timer)
  }, [searchInput])

  const selectableStockItems = useMemo(
    () => items.filter((item) => !!item.matched_product),
    [items]
  )

  const allStockSelected =
    selectableStockItems.length > 0 &&
    selectableStockItems.every((i) => selectedIds.has(i.id))

  const toggleSelectAllStock = () => {
    if (allStockSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(selectableStockItems.map((i) => i.id)))
    }
  }

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleApproveStock = async (ids: string[]) => {
    if (ids.length === 0) return
    const isSingle = ids.length === 1
    if (
      !isSingle &&
      !confirm(
        `Seçilen ${ids.length} ürünün web stoğu Wolvox miktarıyla eşitlensin mi? (Sescim özel stoğu olan ürünlere dokunulmaz.)`
      )
    ) {
      return
    }

    try {
      if (isSingle) setBusyId(ids[0])
      else setBulkBusy(true)

      const res = await fetch('/api/wolvox-taslak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve_stock', ids }),
      })
      const json = await res.json()

      if (!res.ok) {
        showToast('error', json?.error || 'Stok eşitleme başarısız oldu.')
        return
      }

      const parts: string[] = []
      if (json.updatedCount > 0) parts.push(`${json.updatedCount} ürünün stoğu güncellendi`)
      if (json.unchangedCount > 0) parts.push(`${json.unchangedCount} ürün zaten eşitti`)
      if (json.skippedNoMatchCount > 0) parts.push(`${json.skippedNoMatchCount} yeni ürün atlandı`)
      if (json.errors?.length > 0) {
        showToast('error', `${parts.join(', ')} | ${json.errors.length} hata oluştu.`)
      } else {
        showToast('success', parts.join(' • ') || 'İşlem tamamlandı.')
      }

      await loadItems()
    } catch {
      showToast('error', 'Sunucuya bağlanılamadı.')
    } finally {
      setBusyId(null)
      setBulkBusy(false)
    }
  }

  const handleIgnore = async (id: string) => {
    if (!confirm('Bu kayıt yoksayılsın mı? (Wolvox stoğu değişmediği sürece gece tekrar kuyruğa düşmez.)')) return
    try {
      setBusyId(id)
      const res = await fetch('/api/wolvox-taslak', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        showToast('error', json?.error || 'Yoksayma işlemi başarısız.')
        return
      }
      showToast('success', 'Kayıt yoksayıldı.')
      await loadItems()
    } finally {
      setBusyId(null)
    }
  }

  const formatDoviz = (tipi: string) => {
    if (!tipi || tipi === 'TRY') return '₺'
    if (tipi === 'USD') return '$'
    if (tipi === 'EUR') return '€'
    return tipi
  }

  if (editingItem) {
    const { ad: splitAd, aciklama: splitAciklama } = splitStokAdi(
      editingItem.stok_adi,
      editingItem.aciklama
    )
    const initialData = {
      ad: splitAd,
      kod: editingItem.stok_kodu,
      fiyat: editingItem.fiyat_doviz?.toString() || '0',
      paraBirimi: editingItem.doviz_tipi || 'TRY',
      stokAdedi: editingItem.stok_miktari?.toString() || '0',
      taslakId: editingItem.id,
      aciklama: splitAciklama,
    }

    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center bg-[#141414] p-4 border border-white/10 rounded-sm">
          <div>
            <h2 className="text-white font-bold text-lg">Wolvox Ürününü Onayla</h2>
            <p className="text-white/40 text-xs">
              Aşağıdaki bilgileri düzenleyerek asıl sisteme aktarın.
            </p>
          </div>
          <button
            onClick={() => setEditingItem(null)}
            className="text-white/50 hover:text-white font-bold text-xs uppercase tracking-widest flex items-center gap-1"
          >
            <ChevronLeft size={14} /> Geri Dön
          </button>
        </div>

        <div className="bg-amber-500/5 border border-amber-500/20 rounded-sm p-3 flex items-start gap-3">
          <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-300/80 leading-relaxed">
            <strong>Stok Kodu: {editingItem.stok_kodu}</strong> — Bu ürün Wolvox&apos;tan geldi.
            Kaydettiğinizde sistemde aynı stok koduna sahip ürün varsa güncellenir, yoksa yeni ürün
            olarak eklenir.
          </div>
        </div>

        <AdminAddProduct
          initialData={initialData}
          onAdded={() => {
            setEditingItem(null)
            loadItems()
          }}
        />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap justify-between items-end gap-4">
        <div>
          <h2 className="text-xl font-bold text-white uppercase tracking-widest mb-1">
            Wolvox Onay Kuyruğu
          </h2>
          <p className="text-white/40 text-sm">
            {loading
              ? 'Yükleniyor...'
              : `Toplam ${total.toLocaleString('tr-TR')} kayıt — Sayfa ${page}/${totalPages}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {yillar.length > 0 && (
            <div className="flex items-center gap-2 bg-white/5 border border-white/10 px-3 py-2 rounded-sm">
              <Calendar size={14} className="text-white/40" />
              <select
                value={selectedYil}
                onChange={(e) => {
                  setSelectedYil(e.target.value)
                  setPage(1)
                }}
                className="bg-transparent text-white text-sm outline-none cursor-pointer"
              >
                <option value="">Tüm Yıllar</option>
                {yillar.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            onClick={() => loadItems()}
            disabled={loading}
            className="bg-white/5 hover:bg-white/10 border border-white/10 p-2.5 text-white rounded-sm transition-colors disabled:opacity-50"
            title="Yenile"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Gece 23:00 Otomasyon Bilgi Şeridi */}
      <div className="bg-sky-500/10 border border-sky-500/20 rounded-sm px-4 py-3 flex items-start gap-3">
        <Clock size={16} className="text-sky-400 shrink-0 mt-0.5" />
        <p className="text-xs text-sky-200/90 leading-relaxed">
          Her gece <strong>23:00&apos;te</strong> (iş yeri bilgisayarı kapalıysa açılır açılmaz)
          Wolvox&apos;tan gelen faturalar Cari&apos;ye, eşleşmeyen veya yeni stoklar ise onayınız
          için buraya aktarılır. <strong>Onaylamadığınız hiçbir stok canlı siteye yansımaz.</strong>
        </p>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`px-4 py-3 rounded-sm border text-xs font-medium flex items-center justify-between ${
            toast.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100 ml-4">
            Kapat
          </button>
        </div>
      )}

      {/* Filtre Sekmeleri & Toplu Onay */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setTip('all')
              setPage(1)
            }}
            className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wider rounded-sm border transition-colors ${
              tip === 'all'
                ? 'bg-brand-red text-white border-brand-red'
                : 'bg-white/5 text-white/60 border-white/10 hover:text-white'
            }`}
          >
            Tümü ({counts.all.toLocaleString('tr-TR')})
          </button>
          <button
            onClick={() => {
              setTip('stok_farki')
              setPage(1)
            }}
            className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wider rounded-sm border transition-colors ${
              tip === 'stok_farki'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-white/5 text-emerald-400 border-white/10 hover:border-emerald-500/40'
            }`}
          >
            Stok Farkı Olanlar ({counts.stok_farki.toLocaleString('tr-TR')})
          </button>
          <button
            onClick={() => {
              setTip('yeni_urun')
              setPage(1)
            }}
            className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wider rounded-sm border transition-colors ${
              tip === 'yeni_urun'
                ? 'bg-amber-600 text-white border-amber-500'
                : 'bg-white/5 text-amber-400 border-white/10 hover:border-amber-500/40'
            }`}
          >
            Yeni Ürünler ({counts.yeni_urun.toLocaleString('tr-TR')})
          </button>
        </div>

        {selectedIds.size > 0 && (
          <button
            onClick={() => handleApproveStock(Array.from(selectedIds))}
            disabled={bulkBusy}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-sm flex items-center gap-2 transition-colors"
          >
            <CheckCircle2 size={14} />
            {bulkBusy
              ? 'Eşitleniyor...'
              : `Seçilenlerin Stoğunu Eşitle (${selectedIds.size})`}
          </button>
        )}
      </div>

      <div className="bg-[#141414] border border-white/5 rounded-sm p-6">
        {/* Arama */}
        <div className="relative mb-6">
          <input
            type="text"
            placeholder="Stok adı veya kodunda ara..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full bg-white/5 border border-white/10 p-4 pl-12 text-white outline-none focus:border-brand-red transition-colors"
          />
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={20} />
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16 gap-3 text-white/40">
            <RefreshCw size={20} className="animate-spin" />
            <span>Yükleniyor...</span>
          </div>
        ) : error ? (
          <div className="text-center py-16 text-red-400 border border-dashed border-red-500/20 rounded-sm">
            <p className="font-bold mb-1">Hata</p>
            <p className="text-sm opacity-70">{error}</p>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-white/25 border border-dashed border-white/5 gap-3">
            <Package size={40} className="opacity-30" />
            <p className="font-display italic">
              {searchInput
                ? 'Aramanızla eşleşen ürün bulunamadı.'
                : 'Onay bekleyen Wolvox stok farkı veya yeni ürün bulunmuyor.'}
            </p>
            {!searchInput && (
              <p className="text-xs text-white/20">
                Gece 23:00 otomasyonu çalıştığında eşleşmeyen stoklar burada listelenir.
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/5 text-white text-xs uppercase font-bold tracking-wider">
                  <tr>
                    <th className="p-3 border-b border-white/10 w-10">
                      <input
                        type="checkbox"
                        checked={allStockSelected}
                        disabled={selectableStockItems.length === 0}
                        onChange={toggleSelectAllStock}
                        title="Bu sayfadaki stok farkı olan ürünleri seç"
                        className="accent-emerald-500 cursor-pointer disabled:opacity-30"
                      />
                    </th>
                    <th className="p-3 border-b border-white/10 w-28">Stok Kodu</th>
                    <th className="p-3 border-b border-white/10 w-60">Ürün Adı</th>
                    <th className="p-3 border-b border-white/10">Stok Durumu / Fark</th>
                    <th className="p-3 border-b border-white/10 w-28">Fiyat</th>
                    <th className="p-3 border-b border-white/10 w-16">Yıl</th>
                    <th className="p-3 border-b border-white/10 text-right w-52">İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const { ad, aciklama: splitAciklama } = splitStokAdi(
                      item.stok_adi,
                      item.aciklama
                    )
                    const matched = item.matched_product || null
                    const diff = typeof item.stok_farki === 'number' ? item.stok_farki : null
                    const isBusy = busyId === item.id || bulkBusy

                    return (
                      <tr
                        key={item.id}
                        className="border-b border-white/5 hover:bg-white/[0.02] align-top"
                      >
                        <td className="p-3 pt-4">
                          {matched ? (
                            <input
                              type="checkbox"
                              checked={selectedIds.has(item.id)}
                              onChange={() => toggleSelectOne(item.id)}
                              className="accent-emerald-500 cursor-pointer"
                            />
                          ) : (
                            <span className="text-white/10 text-xs">—</span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-white/50 pt-4">
                          {item.stok_kodu}
                        </td>
                        <td className="p-3">
                          <div className="text-white font-semibold text-sm leading-tight">
                            {ad}
                          </div>
                          {splitAciklama && (
                            <div className="text-white/40 text-xs leading-relaxed mt-1 line-clamp-2">
                              {splitAciklama}
                            </div>
                          )}
                          {matched && (
                            <div className="text-[11px] text-emerald-400/80 mt-1">
                              Web ürünü: {matched.ad}
                            </div>
                          )}
                        </td>
                        <td className="p-3 pt-3.5">
                          {matched && diff !== null ? (
                            <div className="inline-flex flex-wrap items-center gap-1.5 text-xs bg-white/5 border border-white/10 px-2.5 py-1.5 rounded-sm">
                              <span className="text-white/60">Web: {matched.stok_adedi}</span>
                              <ArrowRight size={12} className="text-white/30" />
                              <span className="text-white font-bold">
                                Wolvox: {Math.round(Number(item.stok_miktari))}
                              </span>
                              <span
                                className={`font-bold px-1.5 py-0.5 rounded-sm text-[11px] ${
                                  diff > 0
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : diff < 0
                                      ? 'bg-red-500/20 text-red-300'
                                      : 'bg-white/10 text-white/60'
                                }`}
                              >
                                {diff > 0 ? `+${diff}` : diff}
                              </span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-sm bg-amber-500/15 text-amber-300 border border-amber-500/25">
                                Yeni Ürün
                              </span>
                              <span className="text-xs text-white/70 font-semibold">
                                Wolvox: {Math.round(Number(item.stok_miktari))}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="p-3 pt-3.5">
                          <div className="font-black text-brand-red text-sm">
                            {formatDoviz(item.doviz_tipi)}
                            {Number(item.fiyat_doviz).toLocaleString('tr-TR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </div>
                          <div className="text-[10px] text-white/30 mt-0.5">
                            {item.doviz_tipi || 'TRY'}
                          </div>
                        </td>
                        <td className="p-3 pt-3.5">
                          {item.yil ? (
                            <span className="text-xs bg-white/5 text-white/50 px-2 py-1 rounded-sm border border-white/10">
                              {item.yil}
                            </span>
                          ) : (
                            <span className="text-white/20 text-xs">—</span>
                          )}
                        </td>
                        <td className="p-3 pt-3 text-right">
                          <div className="flex justify-end gap-1.5 flex-wrap">
                            {matched ? (
                              <button
                                onClick={() => handleApproveStock([item.id])}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white transition-colors rounded-sm flex items-center gap-1 text-xs font-bold uppercase disabled:opacity-40"
                                title="Web stoğunu Wolvox miktarına eşitle"
                              >
                                <CheckCircle2 size={12} /> Stoku Eşitle
                              </button>
                            ) : (
                              <button
                                onClick={() => setEditingItem(item)}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 bg-brand-red/10 text-brand-red border border-brand-red/20 hover:bg-brand-red hover:text-white transition-colors rounded-sm flex items-center gap-1 text-xs font-bold uppercase disabled:opacity-40"
                              >
                                <Edit size={12} /> Onayla
                              </button>
                            )}
                            {matched && (
                              <button
                                onClick={() => setEditingItem(item)}
                                disabled={isBusy}
                                className="p-1.5 bg-white/5 text-white/50 hover:text-white border border-white/10 transition-colors rounded-sm disabled:opacity-40"
                                title="Ürün kartını düzenleyerek aktar"
                              >
                                <Edit size={12} />
                              </button>
                            )}
                            <button
                              onClick={() => handleIgnore(item.id)}
                              disabled={isBusy}
                              className="p-1.5 bg-white/5 text-white/40 hover:text-amber-400 border border-white/5 transition-colors rounded-sm disabled:opacity-40"
                              title="Yoksay (stok değişmediği sürece tekrar düşmez)"
                            >
                              <EyeOff size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-6 pt-4 border-t border-white/5">
                <span className="text-white/30 text-xs">
                  Sayfa {page} / {totalPages} ({total.toLocaleString('tr-TR')} kayıt)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1 || loading}
                    className="p-2 bg-white/5 border border-white/10 text-white disabled:opacity-30 hover:bg-white/10 transition-colors rounded-sm"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    const startPage = Math.max(1, Math.min(page - 2, totalPages - 4))
                    const p = startPage + i
                    return (
                      <button
                        key={p}
                        onClick={() => setPage(p)}
                        className={`w-8 h-8 text-xs rounded-sm transition-colors ${
                          p === page
                            ? 'bg-brand-red text-white'
                            : 'bg-white/5 border border-white/10 text-white/50 hover:bg-white/10'
                        }`}
                      >
                        {p}
                      </button>
                    )
                  })}
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages || loading}
                    className="p-2 bg-white/5 border border-white/10 text-white disabled:opacity-30 hover:bg-white/10 transition-colors rounded-sm"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
