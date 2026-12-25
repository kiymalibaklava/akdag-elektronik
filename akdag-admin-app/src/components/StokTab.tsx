import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  Barcode,
  Camera,
  ClipboardList,
  Minus,
  Package,
  Plus,
  Save,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import type { CatalogStats, KurData, Product } from '../types'
import {
  formatCurrencySymbol,
  formatTl,
  generateAkdBarcode,
  playBeep,
  registerBackHandler,
  resolvePriceTl,
  toTl,
} from '../utils'
import BarcodeScannerSheet from './BarcodeScannerSheet'

interface Props {
  kur: KurData
  catalogVersion: number
  catalogStats: CatalogStats | null
  onStockChanged: () => void
  onToast: (type: 'ok' | 'err', msg: string) => void
}

export default function StokTab({
  kur,
  catalogVersion,
  catalogStats,
  onStockChanged,
  onToast,
}: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'stokta' | 'kritik' | 'tukendi' | 'barkodsuz'>('all')
  const [items, setItems] = useState<Product[]>([])
  const [scanningMode, setScanningMode] = useState<'search' | 'bind' | 'sayim' | null>(null)
  const [selected, setSelected] = useState<Product | null>(null)
  const [stockInput, setStockInput] = useState('0')
  const [barcodeInput, setBarcodeInput] = useState('')
  const [rafInput, setRafInput] = useState('')
  const [fiyatInput, setFiyatInput] = useState('')
  const [paraBirimi, setParaBirimi] = useState('TRY')
  const [bayiFiyatInput, setBayiFiyatInput] = useState('')
  const [bayiParaBirimi, setBayiParaBirimi] = useState('TRY')
  const [saving, setSaving] = useState(false)

  // Seri yıl sonu sayım modu
  const [sayimMode, setSayimMode] = useState(false)
  const [sayimCount, setSayimCount] = useState(0)
  const [sayimProduct, setSayimProduct] = useState<Product | null>(null)
  const [sayimQty, setSayimQty] = useState('0')

  const load = useCallback(async () => {
    try {
      const list = await invoke<Product[]>('search_catalog', {
        query,
        stokFilter: filter === 'all' ? '' : filter,
        limit: 80,
      })
      setItems(list)
    } catch {}
  }, [query, filter])

  useEffect(() => {
    const t = setTimeout(load, 80)
    return () => clearTimeout(t)
  }, [load, catalogVersion])

  // Android geri tuşu yönetimi
  useEffect(() => {
    return registerBackHandler(() => {
      if (scanningMode) {
        setScanningMode(null)
        return true
      }
      if (sayimProduct) {
        setSayimProduct(null)
        return true
      }
      if (selected) {
        setSelected(null)
        return true
      }
      if (sayimMode) {
        setSayimMode(false)
        return true
      }
      return false
    })
  }, [scanningMode, sayimProduct, selected, sayimMode])

  const openEditor = (p: Product) => {
    setSelected(p)
    setStockInput(String(p.stok_adedi ?? 0))
    setBarcodeInput(p.barkod || '')
    setRafInput(p.raf_kodu || '')
    setFiyatInput(p.fiyat != null && p.fiyat > 0 ? String(p.fiyat) : '')
    setParaBirimi((p.para_birimi || 'TRY').toUpperCase())
    setBayiFiyatInput(p.bayi_fiyati != null && p.bayi_fiyati > 0 ? String(p.bayi_fiyati) : '')
    setBayiParaBirimi((p.bayi_para_birimi || p.para_birimi || 'TRY').toUpperCase())
  }

  const openSayimCard = (p: Product) => {
    setSayimProduct(p)
    setSayimQty(String(p.stok_adedi ?? 0))
  }

  const handleScan = async (code: string) => {
    const mode = scanningMode
    setScanningMode(null)
    if (mode === 'bind') {
      setBarcodeInput(code)
      return
    }
    try {
      const found = await invoke<Product | null>('lookup_barcode', { code })
      if (found) {
        if (mode === 'sayim') {
          openSayimCard(found)
        } else {
          openEditor(found)
        }
      } else {
        playBeep(false)
        setQuery(code)
        onToast('err', `Barkod eşleşmedi: ${code}`)
      }
    } catch (e) {
      onToast('err', String(e))
    }
  }

  const saveAll = async () => {
    if (!selected) return
    setSaving(true)
    try {
      const targetQty = Math.max(0, Math.round(Number(stockInput) || 0))
      if (targetQty !== (selected.stok_adedi ?? 0)) {
        await invoke('update_product_stock', {
          urunId: selected.id,
          newStock: targetQty,
          aciklama: null,
        })
      }

      const nextFiyat = fiyatInput.trim() === '' ? null : Number(fiyatInput)
      const nextBayi = bayiFiyatInput.trim() === '' ? 0 : Number(bayiFiyatInput)
      const detailsChanged =
        (barcodeInput.trim() || '') !== (selected.barkod || '') ||
        (rafInput.trim() || '') !== (selected.raf_kodu || '') ||
        (nextFiyat !== null && nextFiyat !== (selected.fiyat ?? null)) ||
        paraBirimi !== (selected.para_birimi || 'TRY').toUpperCase() ||
        nextBayi !== (selected.bayi_fiyati ?? 0) ||
        bayiParaBirimi !== (selected.bayi_para_birimi || selected.para_birimi || 'TRY').toUpperCase()

      if (detailsChanged) {
        await invoke('update_product_details', {
          urunId: selected.id,
          barkod: barcodeInput.trim() || null,
          rafKodu: rafInput.trim() || null,
          fiyat: nextFiyat !== null && Number.isFinite(nextFiyat) ? nextFiyat : null,
          paraBirimi,
          bayiFiyati: Number.isFinite(nextBayi) ? nextBayi : null,
          bayiParaBirimi,
        })
      }

      playBeep(true)
      onStockChanged()
      onToast('ok', `${selected.ad} güncellendi`)
      setSelected(null)
      load()
    } catch (e) {
      playBeep(false)
      onToast('err', String(e))
    } finally {
      setSaving(false)
    }
  }

  const saveSayimAndNext = async (reopenScanner: boolean) => {
    if (!sayimProduct) return
    setSaving(true)
    try {
      const targetQty = Math.max(0, Math.round(Number(sayimQty) || 0))
      await invoke('update_product_stock', {
        urunId: sayimProduct.id,
        newStock: targetQty,
        aciklama: `Seri Yıl Sonu Sayım (${sayimProduct.stok_adedi ?? 0} → ${targetQty})`,
      })
      playBeep(true)
      setSayimCount((c) => c + 1)
      onStockChanged()
      onToast('ok', `${sayimProduct.ad}: ${targetQty} adet kaydedildi`)
      setSayimProduct(null)
      load()
      if (reopenScanner) {
        setTimeout(() => setScanningMode('sayim'), 150)
      }
    } catch (e) {
      playBeep(false)
      onToast('err', String(e))
    } finally {
      setSaving(false)
    }
  }

  const liveListeTl = toTl(Number(fiyatInput) || 0, paraBirimi, kur)
  const liveBayiTl = toTl(Number(bayiFiyatInput) || 0, bayiParaBirimi, kur)

  return (
    <div className="flex flex-col gap-3 pb-4">
      <div className="flex items-center gap-2">
        <button
          onClick={() => setScanningMode(sayimMode ? 'sayim' : 'search')}
          className="bg-brand-red text-white rounded-xl px-3.5 py-3 flex items-center gap-1.5 font-bold text-xs uppercase shrink-0"
        >
          <Camera size={17} />
          Okut
        </button>
        <button
          onClick={() => {
            if (!sayimMode) {
              setSayimMode(true)
              setSayimCount(0)
              setScanningMode('sayim')
            } else {
              setSayimMode(false)
            }
          }}
          className={`px-3 py-3 rounded-xl border flex items-center gap-1.5 font-bold text-xs uppercase shrink-0 ${
            sayimMode
              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
              : 'bg-[#141418] border-white/10 text-white/70'
          }`}
        >
          <ClipboardList size={16} />
          Sayım
        </button>
        <div className="relative flex-1 min-w-0">
          <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/35" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Stok, barkod, raf..."
            className="w-full bg-[#141418] border border-white/10 focus:border-brand-red rounded-xl pl-8 pr-2.5 py-3 text-sm outline-none"
          />
        </div>
      </div>

      {sayimMode && (
        <div className="bg-amber-500/15 border border-amber-500/35 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs">
          <span className="font-bold text-amber-200">
            Seri Sayım Açık • Sayılan: {sayimCount} ürün
          </span>
          <div className="flex gap-1.5">
            <button
              onClick={() => setScanningMode('sayim')}
              className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-black text-[10px] uppercase"
            >
              Tara
            </button>
            <button
              onClick={() => setSayimMode(false)}
              className="px-2 py-1 rounded-lg bg-white/10 text-white/80 font-bold text-[10px]"
            >
              Bitir
            </button>
          </div>
        </div>
      )}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'all', label: `Tümü${catalogStats ? ` (${catalogStats.count})` : ''}` },
          { id: 'stokta', label: `Stokta${catalogStats ? ` (${catalogStats.stokta_count})` : ''}` },
          { id: 'kritik', label: `Kritik${catalogStats ? ` (${catalogStats.kritik_count})` : ''}` },
          { id: 'tukendi', label: `Tükendi${catalogStats ? ` (${catalogStats.tukendi_count})` : ''}` },
          {
            id: 'barkodsuz',
            label: `Barkodsuz${catalogStats ? ` (${catalogStats.barkodsuz_count})` : ''}`,
          },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id as typeof filter)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase whitespace-nowrap border ${
              filter === f.id
                ? 'bg-brand-red border-brand-red text-white'
                : 'bg-[#141418] border-white/10 text-white/55'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {items.map((p) => {
          const qty = p.stok_adedi ?? 0
          const price = resolvePriceTl(p, 'liste', kur)
          const bayiPrice = p.bayi_fiyati && p.bayi_fiyati > 0 ? resolvePriceTl(p, 'bayi', kur) : 0
          return (
            <button
              key={p.id}
              onClick={() => (sayimMode ? openSayimCard(p) : openEditor(p))}
              className="w-full text-left bg-[#141418] border border-white/10 rounded-xl p-3 flex items-center gap-3 active:border-brand-red"
            >
              <div className="w-11 h-11 rounded-lg bg-white shrink-0 flex items-center justify-center overflow-hidden">
                {p.fotograflar?.[0] ? (
                  <img
                    src={p.fotograflar[0]}
                    alt=""
                    className="w-full h-full object-contain p-1"
                    loading="lazy"
                  />
                ) : (
                  <Package size={16} className="text-slate-300" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold truncate">{p.ad}</div>
                <div className="flex items-center flex-wrap gap-1.5 mt-1 text-[10px] text-white/45">
                  {p.barkod ? (
                    <span className="font-mono text-sky-400">{p.barkod}</span>
                  ) : (
                    <span className="text-amber-400">Barkodsuz</span>
                  )}
                  {p.raf_kodu && <span>• Raf: {p.raf_kodu}</span>}
                  {price > 0 && (
                    <span className="text-white/70 font-semibold">• L: {formatTl(price)}</span>
                  )}
                  {bayiPrice > 0 && (
                    <span className="text-emerald-400 font-semibold">
                      • B: {formatTl(bayiPrice)}
                    </span>
                  )}
                </div>
              </div>
              <div
                className={`px-2.5 py-1.5 rounded-lg text-xs font-black shrink-0 ${
                  qty > 2
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : qty > 0
                      ? 'bg-amber-500/15 text-amber-400'
                      : 'bg-red-500/15 text-red-400'
                }`}
              >
                {qty}
              </div>
            </button>
          )
        })}
      </div>

      {/* Hızlı Seri Sayım Kartı */}
      {sayimProduct && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-amber-500/40 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 safe-bottom">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] uppercase text-amber-400 font-bold">
                  Seri Sayım • Mevcut: {sayimProduct.stok_adedi ?? 0} adet
                </div>
                <h3 className="text-sm font-black leading-snug">{sayimProduct.ad}</h3>
              </div>
              <button onClick={() => setSayimProduct(null)} className="p-2 rounded-lg bg-white/10">
                <X size={16} />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setSayimQty(String(Math.max(0, (Number(sayimQty) || 0) - 1)))}
                className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center"
              >
                <Minus size={18} />
              </button>
              <input
                type="number"
                inputMode="numeric"
                autoFocus
                value={sayimQty}
                onChange={(e) => setSayimQty(e.target.value)}
                className="flex-1 text-center text-2xl font-black bg-[#0B0B0D] border border-amber-500/50 rounded-xl py-2.5 outline-none"
              />
              <button
                onClick={() => setSayimQty(String((Number(sayimQty) || 0) + 1))}
                className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center"
              >
                <Plus size={18} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[5, 10, 20].map((step) => (
                <button
                  key={step}
                  onClick={() => setSayimQty(String((Number(sayimQty) || 0) + step))}
                  className="py-2 rounded-xl bg-white/10 text-xs font-bold"
                >
                  +{step}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                disabled={saving}
                onClick={() => saveSayimAndNext(false)}
                className="bg-white/10 text-white py-3.5 rounded-xl font-bold text-xs uppercase disabled:opacity-50"
              >
                Kaydet
              </button>
              <button
                disabled={saving}
                onClick={() => saveSayimAndNext(true)}
                className="bg-amber-500 text-slate-950 py-3.5 rounded-xl font-black text-xs uppercase flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Camera size={15} />
                {saving ? '...' : 'Kaydet & Tara'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detaylı Ürün / Stok / Fiyat Düzenleyici */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 max-h-[92vh] overflow-y-auto safe-bottom">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] uppercase text-white/45 font-bold">
                  {selected.marka || 'Ürün'}
                </div>
                <h3 className="text-sm font-black leading-snug">{selected.ad}</h3>
              </div>
              <button onClick={() => setSelected(null)} className="p-2 rounded-lg bg-white/10">
                <X size={16} />
              </button>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase text-white/50 block mb-1.5">
                Stok Adedi
              </label>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setStockInput(String(Math.max(0, (Number(stockInput) || 0) - 1)))}
                  className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center"
                >
                  <Minus size={18} />
                </button>
                <input
                  type="number"
                  inputMode="numeric"
                  value={stockInput}
                  onChange={(e) => setStockInput(e.target.value)}
                  className="flex-1 text-center text-xl font-black bg-[#0B0B0D] border border-white/15 rounded-xl py-2.5 outline-none focus:border-brand-red"
                />
                <button
                  onClick={() => setStockInput(String((Number(stockInput) || 0) + 1))}
                  className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center"
                >
                  <Plus size={18} />
                </button>
              </div>
            </div>

            {/* Fiyat Düzenleme */}
            <div className="grid grid-cols-1 gap-2.5 bg-[#0B0B0D] border border-white/10 rounded-xl p-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold uppercase text-white/50">
                    Liste Fiyatı
                  </label>
                  {liveListeTl > 0 && (
                    <span className="text-[10px] font-bold text-sky-400">
                      ≈ {formatTl(liveListeTl)}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={fiyatInput}
                    onChange={(e) => setFiyatInput(e.target.value)}
                    placeholder="0"
                    className="flex-1 bg-[#141418] border border-white/15 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:border-brand-red"
                  />
                  <select
                    value={paraBirimi}
                    onChange={(e) => setParaBirimi(e.target.value)}
                    className="w-20 bg-[#141418] border border-white/15 rounded-lg px-2 py-2 text-xs font-bold outline-none"
                  >
                    <option value="TRY">₺ TRY</option>
                    <option value="USD">$ USD</option>
                    <option value="EUR">€ EUR</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold uppercase text-emerald-400/80">
                    Bayi Fiyatı
                  </label>
                  {liveBayiTl > 0 && (
                    <span className="text-[10px] font-bold text-emerald-400">
                      ≈ {formatTl(liveBayiTl)}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={bayiFiyatInput}
                    onChange={(e) => setBayiFiyatInput(e.target.value)}
                    placeholder={`Opsiyonel (${formatCurrencySymbol(bayiParaBirimi)})`}
                    className="flex-1 bg-[#141418] border border-white/15 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:border-emerald-500"
                  />
                  <select
                    value={bayiParaBirimi}
                    onChange={(e) => setBayiParaBirimi(e.target.value)}
                    className="w-20 bg-[#141418] border border-white/15 rounded-lg px-2 py-2 text-xs font-bold outline-none"
                  >
                    <option value="TRY">₺ TRY</option>
                    <option value="USD">$ USD</option>
                    <option value="EUR">€ EUR</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase text-white/50 block mb-1.5">
                Barkod
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Barkod numarası..."
                  className="flex-1 min-w-0 bg-[#0B0B0D] border border-white/15 rounded-xl px-3 py-3 text-sm font-mono outline-none focus:border-brand-red"
                />
                <button
                  onClick={() => setBarcodeInput(generateAkdBarcode())}
                  className="px-3 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1 shrink-0"
                  title="Otomatik AKD Barkodu Üret"
                >
                  <Sparkles size={14} /> Üret
                </button>
                <button
                  onClick={() => setScanningMode('bind')}
                  className="px-3 rounded-xl bg-sky-600/25 border border-sky-500/40 text-sky-300 shrink-0"
                  title="Kamerayla Barkod Bağla"
                >
                  <Barcode size={19} />
                </button>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase text-white/50 block mb-1.5">
                Raf Kodu
              </label>
              <input
                type="text"
                value={rafInput}
                onChange={(e) => setRafInput(e.target.value)}
                placeholder="Örn: A-12"
                className="w-full bg-[#0B0B0D] border border-white/15 rounded-xl px-3.5 py-3 text-sm outline-none focus:border-brand-red"
              />
            </div>

            <button
              onClick={saveAll}
              disabled={saving}
              className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black uppercase tracking-wider text-sm py-3.5 rounded-xl flex items-center justify-center gap-2"
            >
              <Save size={16} />
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </div>
      )}

      {scanningMode && (
        <BarcodeScannerSheet
          title={
            scanningMode === 'bind'
              ? 'Ürüne Barkod Bağla'
              : scanningMode === 'sayim'
                ? 'Seri Sayım Barkodu Okut'
                : 'Stok Barkodu Okut'
          }
          onScan={handleScan}
          onClose={() => setScanningMode(null)}
        />
      )}
    </div>
  )
}
