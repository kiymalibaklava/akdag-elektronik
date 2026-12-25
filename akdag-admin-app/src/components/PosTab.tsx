import { useCallback, useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  CreditCard,
  Landmark,
  Layers,
  Minus,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Share2,
  ShoppingCart,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react'
import type {
  CariListResponse,
  CartItem,
  KurData,
  OdemeParca,
  PosSaleResult,
  Product,
  TodaySalesSummary,
} from '../types'
import {
  ODEME_LABELS,
  formatDateTimeTr,
  formatTl,
  openExternal,
  playBeep,
  registerBackHandler,
  resolvePriceTl,
} from '../utils'
import BarcodeScannerSheet from './BarcodeScannerSheet'

interface Props {
  kur: KurData
  catalogVersion: number
  onStockChanged: () => void
  onToast: (type: 'ok' | 'err', msg: string) => void
}

type PaymentMode = 'nakit' | 'kart_pos' | 'havale' | 'cari' | 'karma'

export default function PosTab({ kur, catalogVersion, onStockChanged, onToast }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Product[]>([])
  const [profile, setProfile] = useState<'liste' | 'bayi'>('liste')
  const [cart, setCart] = useState<CartItem[]>([])
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null)
  const [editingPriceVal, setEditingPriceVal] = useState('')
  const [iskonto, setIskonto] = useState('')
  const [scanning, setScanning] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [odemeTipi, setOdemeTipi] = useState<PaymentMode>('nakit')
  const [nakitAlinan, setNakitAlinan] = useState('')
  // Parçalı ödeme state
  const [splitNakit, setSplitNakit] = useState('')
  const [splitKart, setSplitKart] = useState('')
  const [splitHavale, setSplitHavale] = useState('')
  const [splitCari, setSplitCari] = useState('')
  const [musteriAdi, setMusteriAdi] = useState('')
  const [musteriTelefon, setMusteriTelefon] = useState('')
  const [cariSearch, setCariSearch] = useState('')
  const [cariOptions, setCariOptions] = useState<CariListResponse['items']>([])
  const [selectedCari, setSelectedCari] = useState<{
    cari_kodu: string
    ticari_unvan: string
    sirket_kodu: string
  } | null>(null)
  const [cariPesinat, setCariPesinat] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [receipt, setReceipt] = useState<{
    sale: PosSaleResult
    items: CartItem[]
    musteri?: string
  } | null>(null)
  const [zOpen, setZOpen] = useState(false)
  const [zData, setZData] = useState<TodaySalesSummary | null>(null)
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)

  const doSearch = useCallback(async (q: string) => {
    try {
      const list = await invoke<Product[]>('search_catalog', {
        query: q,
        stokFilter: '',
        limit: 24,
      })
      setResults(list)
    } catch {}
  }, [])

  useEffect(() => {
    const t = setTimeout(() => doSearch(query), 80)
    return () => clearTimeout(t)
  }, [query, catalogVersion, doSearch])

  const needCariPicker =
    payOpen && (odemeTipi === 'cari' || (odemeTipi === 'karma' && Number(splitCari) > 0))

  useEffect(() => {
    if (!needCariPicker) return
    const t = setTimeout(async () => {
      try {
        const res = await invoke<CariListResponse>('get_cari_list', {
          sirketKodu: '22',
          filter: 'hepsi',
          search: cariSearch,
        })
        setCariOptions(res.items.slice(0, 15))
      } catch {}
    }, 200)
    return () => clearTimeout(t)
  }, [needCariPicker, cariSearch])

  // Android geri tuşu yönetimi
  useEffect(() => {
    return registerBackHandler(() => {
      if (scanning) {
        setScanning(false)
        return true
      }
      if (receipt) {
        setReceipt(null)
        return true
      }
      if (payOpen) {
        setPayOpen(false)
        return true
      }
      if (zOpen) {
        setZOpen(false)
        setConfirmCancelId(null)
        return true
      }
      if (editingPriceId) {
        setEditingPriceId(null)
        return true
      }
      return false
    })
  }, [scanning, receipt, payOpen, zOpen, editingPriceId])

  const addToCart = useCallback(
    (product: Product) => {
      const price = resolvePriceTl(product, profile, kur)
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.product.id === product.id)
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = { ...next[idx], adet: next[idx].adet + 1 }
          return next
        }
        return [...prev, { product, adet: 1, birim_fiyat: price, ozel_fiyat: false }]
      })
      playBeep(true)
      onToast('ok', `${product.ad} sepete eklendi`)
    },
    [profile, kur, onToast]
  )

  const switchProfile = (next: 'liste' | 'bayi') => {
    setProfile(next)
    setCart((prev) =>
      prev.map((item) =>
        item.ozel_fiyat
          ? item
          : {
              ...item,
              birim_fiyat: resolvePriceTl(item.product, next, kur),
            }
      )
    )
  }

  const startPriceEdit = (item: CartItem) => {
    setEditingPriceId(item.product.id)
    setEditingPriceVal(String(Math.round(item.birim_fiyat)))
  }

  const commitPriceEdit = (item: CartItem) => {
    const val = Math.round(Number(editingPriceVal))
    if (!Number.isFinite(val) || val < 0) {
      onToast('err', 'Geçerli fiyat giriniz.')
      return
    }
    setCart((prev) =>
      prev.map((c) =>
        c.product.id === item.product.id ? { ...c, birim_fiyat: val, ozel_fiyat: true } : c
      )
    )
    setEditingPriceId(null)
  }

  const resetItemPrice = (item: CartItem) => {
    const base = resolvePriceTl(item.product, profile, kur)
    setCart((prev) =>
      prev.map((c) =>
        c.product.id === item.product.id ? { ...c, birim_fiyat: base, ozel_fiyat: false } : c
      )
    )
    setEditingPriceId(null)
  }

  const handleBarcode = useCallback(
    async (code: string) => {
      setScanning(false)
      try {
        const found = await invoke<Product | null>('lookup_barcode', { code })
        if (found) {
          addToCart(found)
        } else {
          playBeep(false)
          setQuery(code)
          onToast('err', `Barkod bulunamadı: ${code}`)
        }
      } catch (e) {
        onToast('err', String(e))
      }
    },
    [addToCart, onToast]
  )

  const araToplam = useMemo(
    () => cart.reduce((s, c) => s + Math.round(c.birim_fiyat * c.adet), 0),
    [cart]
  )
  const iskontoNum = Math.max(0, Math.min(araToplam, Number(iskonto) || 0))
  const toplam = Math.max(0, araToplam - iskontoNum)
  const nakitNum = Number(nakitAlinan) || 0

  const splitParts = useMemo<OdemeParca[]>(() => {
    const list: OdemeParca[] = []
    const n = Math.round(Number(splitNakit) || 0)
    const k = Math.round(Number(splitKart) || 0)
    const h = Math.round(Number(splitHavale) || 0)
    const c = Math.round(Number(splitCari) || 0)
    if (n > 0) list.push({ tip: 'nakit', tutar: n })
    if (k > 0) list.push({ tip: 'kart_pos', tutar: k })
    if (h > 0) list.push({ tip: 'havale', tutar: h })
    if (c > 0) list.push({ tip: 'cari', tutar: c })
    return list
  }, [splitNakit, splitKart, splitHavale, splitCari])

  const splitSum = useMemo(() => splitParts.reduce((s, p) => s + p.tutar, 0), [splitParts])
  const splitRemaining = toplam - splitSum

  const nakitDue = useMemo(() => {
    if (odemeTipi === 'nakit') return toplam
    if (odemeTipi === 'karma') return Math.round(Number(splitNakit) || 0)
    return 0
  }, [odemeTipi, toplam, splitNakit])
  const paraUstu = nakitDue > 0 && nakitNum > nakitDue ? nakitNum - nakitDue : 0

  const openPaymentModal = () => {
    setSplitNakit('')
    setSplitKart('')
    setSplitHavale('')
    setSplitCari('')
    setPayOpen(true)
  }

  const fillRemaining = (channel: 'nakit' | 'kart_pos' | 'havale' | 'cari') => {
    const cur =
      channel === 'nakit'
        ? Number(splitNakit) || 0
        : channel === 'kart_pos'
          ? Number(splitKart) || 0
          : channel === 'havale'
            ? Number(splitHavale) || 0
            : Number(splitCari) || 0
    const next = Math.max(0, cur + splitRemaining)
    const s = next > 0 ? String(next) : ''
    if (channel === 'nakit') setSplitNakit(s)
    if (channel === 'kart_pos') setSplitKart(s)
    if (channel === 'havale') setSplitHavale(s)
    if (channel === 'cari') setSplitCari(s)
  }

  const handleCompleteSale = async () => {
    if (cart.length === 0) return

    if (odemeTipi === 'karma') {
      if (splitParts.length < 2) {
        onToast('err', 'Parçalı ödeme için en az 2 kanal giriniz.')
        return
      }
      if (Math.abs(splitRemaining) > 1) {
        onToast('err', `Ödeme toplamı sepetle uyuşmuyor (Kalan: ${formatTl(splitRemaining)})`)
        return
      }
      const hasCari = splitParts.some((p) => p.tip === 'cari')
      if (hasCari && !selectedCari) {
        onToast('err', 'Cari parçası için cari hesap seçiniz.')
        return
      }
    }

    if (odemeTipi === 'cari' && !selectedCari) {
      onToast('err', 'Veresiye satış için cari hesap seçiniz.')
      return
    }

    setSubmitting(true)
    try {
      const itemsSnapshot = [...cart]
      const res = await invoke<PosSaleResult>('complete_pos_sale', {
        payload: {
          kalemler: cart.map((c) => ({
            urun_id: c.product.id,
            ad: c.product.ad,
            adet: c.adet,
            birim_fiyat: c.birim_fiyat,
            barkod: c.product.barkod || null,
            marka: c.product.marka || null,
          })),
          iskonto: iskontoNum,
          odeme_tipi: odemeTipi,
          odeme_detay: odemeTipi === 'karma' ? splitParts : null,
          nakit_alinan: nakitDue > 0 && nakitNum > 0 ? nakitNum : null,
          musteri_adi:
            selectedCari?.ticari_unvan || musteriAdi || null,
          musteri_telefon: musteriTelefon || null,
          fiyat_profili: profile,
          notlar: null,
          cari_sirket_kodu: selectedCari?.sirket_kodu || null,
          cari_kodu: selectedCari?.cari_kodu || null,
          cari_pesinat: odemeTipi === 'cari' && Number(cariPesinat) > 0 ? Number(cariPesinat) : null,
          cari_pesinat_kanali: 'nakit_tahsilat',
        },
      })

      setReceipt({
        sale: res,
        items: itemsSnapshot,
        musteri: selectedCari?.ticari_unvan || musteriAdi || undefined,
      })
      setCart([])
      setEditingPriceId(null)
      setIskonto('')
      setNakitAlinan('')
      setMusteriAdi('')
      setMusteriTelefon('')
      setSelectedCari(null)
      setCariPesinat('')
      setPayOpen(false)
      playBeep(true)
      onStockChanged()
      if (res.cari_warning) {
        onToast('err', `Satış kaydedildi fakat cari uyarısı: ${res.cari_warning}`)
      } else {
        onToast('ok', `Satış tamamlandı: ${res.satis_no}`)
      }
    } catch (e) {
      playBeep(false)
      onToast('err', typeof e === 'string' ? e : 'Satış tamamlanamadı.')
    } finally {
      setSubmitting(false)
    }
  }

  const refreshZReport = useCallback(async () => {
    try {
      const data = await invoke<TodaySalesSummary>('get_today_sales')
      setZData(data)
    } catch (e) {
      onToast('err', String(e))
    }
  }, [onToast])

  const openZReport = async () => {
    setZOpen(true)
    setConfirmCancelId(null)
    await refreshZReport()
  }

  const handleCancelSale = async (satisId: string) => {
    setCancellingId(satisId)
    try {
      const satisNo = await invoke<string>('cancel_pos_sale', { satisId })
      playBeep(true)
      setConfirmCancelId(null)
      onToast('ok', `${satisNo} iptal edildi, stoklar geri eklendi.`)
      onStockChanged()
      await refreshZReport()
    } catch (e) {
      playBeep(false)
      onToast('err', String(e))
    } finally {
      setCancellingId(null)
    }
  }

  const shareReceiptWa = () => {
    if (!receipt) return
    const odemeText =
      receipt.sale.odeme_detay && receipt.sale.odeme_detay.length > 1
        ? receipt.sale.odeme_detay
            .map((p) => `${ODEME_LABELS[p.tip] || p.tip}: ${formatTl(p.tutar)}`)
            .join(' + ')
        : ODEME_LABELS[receipt.sale.odeme_tipi] || receipt.sale.odeme_tipi

    const lines = [
      '*AKDAĞ ELEKTRONİK — SATIŞ FİŞİ*',
      `Fiş No: ${receipt.sale.satis_no}`,
      ...(receipt.musteri ? [`Müşteri: ${receipt.musteri}`] : []),
      '',
      ...receipt.items.map(
        (i, idx) =>
          `${idx + 1}. ${i.product.ad} (${i.adet}x) — ${formatTl(i.birim_fiyat * i.adet)}`
      ),
      '',
      ...(receipt.sale.iskonto > 0 ? [`İndirim: -${formatTl(receipt.sale.iskonto)}`] : []),
      `*TOPLAM: ${formatTl(receipt.sale.toplam_tutar)}*`,
      `Ödeme: ${odemeText}`,
      '',
      'Teşekkür ederiz! | 0352 231 69 15',
    ].join('\n')
    openExternal(`https://wa.me/?text=${encodeURIComponent(lines)}`)
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      {/* Üst Araç Çubuğu */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setScanning(true)}
          className="bg-brand-red hover:bg-brand-dark text-white rounded-xl px-4 py-3 flex items-center gap-2 font-bold text-xs uppercase tracking-wider shrink-0 active:scale-[0.98]"
        >
          <Camera size={18} />
          Okut
        </button>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ürün, marka, barkod ara..."
            className="w-full bg-[#141418] border border-white/10 focus:border-brand-red rounded-xl pl-9 pr-3 py-3 text-sm outline-none"
          />
        </div>
        <button
          onClick={openZReport}
          className="bg-[#141418] border border-white/10 text-white/80 rounded-xl p-3 shrink-0"
          title="Bugünkü Satışlar / Z-Raporu"
        >
          <Receipt size={18} />
        </button>
      </div>

      {/* Fiyat Profili */}
      <div className="flex items-center justify-between gap-2 bg-[#141418] border border-white/10 rounded-xl p-1.5">
        <button
          onClick={() => switchProfile('liste')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors ${
            profile === 'liste' ? 'bg-brand-red text-white' : 'text-white/50'
          }`}
        >
          Liste Fiyatı
        </button>
        <button
          onClick={() => switchProfile('bayi')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors ${
            profile === 'bayi' ? 'bg-emerald-600 text-white' : 'text-white/50'
          }`}
        >
          Bayi Fiyatı
        </button>
      </div>

      {/* Sepet Özeti */}
      {cart.length > 0 && (
        <div className="bg-[#16161C] border border-brand-red/35 rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-brand-red flex items-center gap-1.5">
              <ShoppingCart size={14} /> Sepet ({cart.reduce((s, c) => s + c.adet, 0)} ad.)
            </span>
            <button onClick={() => setCart([])} className="text-[11px] text-white/40 hover:text-red-400">
              Temizle
            </button>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {cart.map((item) => {
              const isEditing = editingPriceId === item.product.id
              return (
                <div key={item.product.id} className="bg-[#0B0B0D] rounded-xl p-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold truncate">{item.product.ad}</div>
                      <button
                        onClick={() => startPriceEdit(item)}
                        className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-emerald-400 font-bold hover:underline"
                        title="Özel fiyat (pazarlık) gir"
                      >
                        <span>
                          {formatTl(item.birim_fiyat)} × {item.adet} ={' '}
                          {formatTl(item.birim_fiyat * item.adet)}
                        </span>
                        <Pencil size={10} className={item.ozel_fiyat ? 'text-amber-400' : 'text-white/40'} />
                        {item.ozel_fiyat && (
                          <span className="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300">
                            Özel
                          </span>
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((c) =>
                                c.product.id === item.product.id ? { ...c, adet: c.adet - 1 } : c
                              )
                              .filter((c) => c.adet > 0)
                          )
                        }
                        className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="w-6 text-center text-xs font-bold">{item.adet}</span>
                      <button
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((c) =>
                              c.product.id === item.product.id ? { ...c, adet: c.adet + 1 } : c
                            )
                          )
                        }
                        className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center"
                      >
                        <Plus size={14} />
                      </button>
                      <button
                        onClick={() =>
                          setCart((prev) => prev.filter((c) => c.product.id !== item.product.id))
                        }
                        className="w-7 h-7 rounded-lg bg-red-500/15 text-red-400 flex items-center justify-center ml-0.5"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="flex items-center gap-1.5 pt-1.5 border-t border-white/10">
                      <input
                        type="number"
                        inputMode="numeric"
                        autoFocus
                        value={editingPriceVal}
                        onChange={(e) => setEditingPriceVal(e.target.value)}
                        placeholder="Birim fiyat (₺)"
                        className="flex-1 bg-[#141418] border border-brand-red/60 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none"
                      />
                      <button
                        onClick={() => commitPriceEdit(item)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"
                      >
                        <Check size={12} /> OK
                      </button>
                      {item.ozel_fiyat && (
                        <button
                          onClick={() => resetItemPrice(item)}
                          className="p-1.5 rounded-lg bg-white/10 text-white/70"
                          title="Liste/Bayi fiyatına dön"
                        >
                          <RotateCcw size={13} />
                        </button>
                      )}
                      <button
                        onClick={() => setEditingPriceId(null)}
                        className="p-1.5 rounded-lg bg-white/10 text-white/60"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="flex items-center gap-2 pt-2 border-t border-white/10">
            <input
              type="number"
              inputMode="numeric"
              value={iskonto}
              onChange={(e) => setIskonto(e.target.value)}
              placeholder="İskonto (₺)"
              className="w-28 bg-[#0B0B0D] border border-white/15 rounded-xl px-3 py-2.5 text-xs outline-none focus:border-brand-red"
            />
            <button
              onClick={openPaymentModal}
              className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl py-2.5 px-4 font-black text-sm flex items-center justify-between"
            >
              <span>TAHSİL ET</span>
              <span>{formatTl(toplam)}</span>
            </button>
          </div>
        </div>
      )}

      {/* Ürün Listesi (0 ms yerel Rust RAM önbelleği) */}
      <div className="grid grid-cols-1 gap-2">
        {results.map((p) => {
          const price = resolvePriceTl(p, profile, kur)
          const qty = p.stok_adedi ?? 0
          return (
            <button
              key={p.id}
              onClick={() => addToCart(p)}
              className="w-full text-left bg-[#141418] border border-white/10 active:border-brand-red rounded-xl p-3 flex items-center gap-3 transition-colors"
            >
              <div className="w-12 h-12 rounded-lg bg-white shrink-0 overflow-hidden flex items-center justify-center">
                {p.fotograflar?.[0] ? (
                  <img
                    src={p.fotograflar[0]}
                    alt=""
                    className="w-full h-full object-contain p-1"
                    loading="lazy"
                  />
                ) : (
                  <ShoppingCart size={18} className="text-slate-300" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold leading-snug line-clamp-2">{p.ad}</div>
                <div className="flex items-center gap-2 mt-1">
                  {p.marka && <span className="text-[10px] text-white/45 uppercase">{p.marka}</span>}
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      qty > 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
                    }`}
                  >
                    Stok: {qty}
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-black text-white">
                  {price > 0 ? formatTl(price) : 'Fiyat Yok'}
                </div>
                <div className="text-[10px] text-brand-red font-bold mt-0.5">+ Ekle</div>
              </div>
            </button>
          )
        })}
        {results.length === 0 && (
          <div className="text-center py-12 text-white/35 text-xs">
            Eşleşen ürün bulunamadı. Üstteki yenileme tuşuyla kataloğu güncelleyin.
          </div>
        )}
      </div>

      {scanning && (
        <BarcodeScannerSheet
          title="POS Barkod Okut"
          onScan={handleBarcode}
          onClose={() => setScanning(false)}
        />
      )}

      {/* Ödeme Modalı */}
      {payOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 max-h-[92vh] overflow-y-auto safe-bottom">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-white/50 uppercase font-bold">Ödeme Toplamı</div>
                <div className="text-2xl font-black text-emerald-400">{formatTl(toplam)}</div>
              </div>
              <button onClick={() => setPayOpen(false)} className="p-2 rounded-lg bg-white/10">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { key: 'nakit', label: 'Nakit', icon: Wallet },
                { key: 'kart_pos', label: 'Kart / POS', icon: CreditCard },
                { key: 'havale', label: 'Havale / EFT', icon: Landmark },
                { key: 'cari', label: 'Cari / Veresiye', icon: UserCheck },
              ].map((opt) => {
                const Icon = opt.icon
                const active = odemeTipi === opt.key
                return (
                  <button
                    key={opt.key}
                    onClick={() => setOdemeTipi(opt.key as PaymentMode)}
                    className={`py-3 px-3 rounded-xl border flex items-center gap-2 text-xs font-bold ${
                      active
                        ? 'bg-brand-red/20 border-brand-red text-white'
                        : 'bg-[#0B0B0D] border-white/10 text-white/60'
                    }`}
                  >
                    <Icon size={16} />
                    {opt.label}
                  </button>
                )
              })}
              <button
                onClick={() => setOdemeTipi('karma')}
                className={`col-span-2 py-2.5 px-3 rounded-xl border flex items-center justify-center gap-2 text-xs font-bold ${
                  odemeTipi === 'karma'
                    ? 'bg-purple-500/20 border-purple-500 text-purple-200'
                    : 'bg-[#0B0B0D] border-white/10 text-white/60'
                }`}
              >
                <Layers size={15} />
                Parçalı Ödeme (Nakit + Kart + Havale + Cari)
              </button>
            </div>

            {odemeTipi === 'karma' && (
              <div className="space-y-2 bg-[#0B0B0D] border border-white/10 rounded-xl p-3">
                {[
                  { key: 'nakit' as const, label: 'Nakit (₺)', val: splitNakit, set: setSplitNakit },
                  { key: 'kart_pos' as const, label: 'Kart / POS (₺)', val: splitKart, set: setSplitKart },
                  { key: 'havale' as const, label: 'Havale / EFT (₺)', val: splitHavale, set: setSplitHavale },
                  { key: 'cari' as const, label: 'Cari / Veresiye (₺)', val: splitCari, set: setSplitCari },
                ].map((ch) => (
                  <div key={ch.key} className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-white/60 w-28 shrink-0">
                      {ch.label}
                    </span>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={ch.val}
                      onChange={(e) => ch.set(e.target.value)}
                      placeholder="0"
                      className="flex-1 bg-[#141418] border border-white/15 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:border-purple-400"
                    />
                    <button
                      onClick={() => fillRemaining(ch.key)}
                      className="px-2 py-2 rounded-lg bg-white/10 text-[10px] font-bold text-white/80 shrink-0"
                    >
                      Kalan
                    </button>
                  </div>
                ))}
                <div
                  className={`text-xs font-bold pt-2 border-t border-white/10 flex justify-between ${
                    Math.abs(splitRemaining) <= 1 ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  <span>Girilen: {formatTl(splitSum)}</span>
                  <span>
                    {Math.abs(splitRemaining) <= 1
                      ? 'Tamam ✓'
                      : `Kalan: ${formatTl(splitRemaining)}`}
                  </span>
                </div>
              </div>
            )}

            {nakitDue > 0 && (
              <div className="space-y-2">
                <input
                  type="number"
                  inputMode="numeric"
                  value={nakitAlinan}
                  onChange={(e) => setNakitAlinan(e.target.value)}
                  placeholder={`Alınan Nakit (₺) — ${formatTl(nakitDue)}`}
                  className="w-full bg-[#0B0B0D] border border-white/15 rounded-xl px-4 py-3 text-sm outline-none focus:border-brand-red"
                />
                {paraUstu > 0 && (
                  <div className="text-xs text-emerald-400 font-bold bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
                    Para Üstü: {formatTl(paraUstu)}
                  </div>
                )}
              </div>
            )}

            {needCariPicker ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={cariSearch}
                  onChange={(e) => setCariSearch(e.target.value)}
                  placeholder="Firma veya kişi ara..."
                  className="w-full bg-[#0B0B0D] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-brand-red"
                />
                {selectedCari ? (
                  <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-2.5 flex items-center justify-between">
                    <div className="text-xs font-bold text-emerald-300 truncate">
                      {selectedCari.ticari_unvan}
                    </div>
                    <button onClick={() => setSelectedCari(null)} className="text-white/50 ml-2">
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1 border border-white/10 rounded-xl p-1.5">
                    {cariOptions.map((c) => (
                      <button
                        key={`${c.sirket_kodu}-${c.cari_kodu}`}
                        onClick={() =>
                          setSelectedCari({
                            cari_kodu: c.cari_kodu,
                            ticari_unvan: c.ticari_unvan,
                            sirket_kodu: c.sirket_kodu,
                          })
                        }
                        className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/10 text-xs flex items-center justify-between"
                      >
                        <span className="truncate font-semibold">{c.ticari_unvan}</span>
                        <span className="text-white/40 ml-2 shrink-0">{formatTl(c.bakiye)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {odemeTipi === 'cari' && (
                  <input
                    type="number"
                    inputMode="numeric"
                    value={cariPesinat}
                    onChange={(e) => setCariPesinat(e.target.value)}
                    placeholder="Peşinat alındıysa tutar (₺)"
                    className="w-full bg-[#0B0B0D] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm outline-none"
                  />
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={musteriAdi}
                  onChange={(e) => setMusteriAdi(e.target.value)}
                  placeholder="Müşteri adı (opsiyonel)"
                  className="bg-[#0B0B0D] border border-white/15 rounded-xl px-3 py-2.5 text-xs outline-none"
                />
                <input
                  type="tel"
                  value={musteriTelefon}
                  onChange={(e) => setMusteriTelefon(e.target.value)}
                  placeholder="Telefon (opsiyonel)"
                  className="bg-[#0B0B0D] border border-white/15 rounded-xl px-3 py-2.5 text-xs outline-none"
                />
              </div>
            )}

            <button
              onClick={handleCompleteSale}
              disabled={submitting}
              className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black uppercase tracking-wider text-sm py-3.5 rounded-xl flex items-center justify-center gap-2"
            >
              <CheckCircle2 size={18} />
              {submitting ? 'Kaydediliyor...' : 'Satışı Tamamla & Stoktan Düş'}
            </button>
          </div>
        </div>
      )}

      {/* Fiş Önizleme */}
      {receipt && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white text-slate-900 rounded-2xl p-5 space-y-3 shadow-2xl">
            <div className="flex flex-col items-center text-center border-b border-slate-200 pb-3">
              <img src="/logo.png" alt="Akdağ" className="h-10 object-contain mb-1" />
              <div className="text-xs font-bold text-slate-500">{receipt.sale.satis_no}</div>
              {receipt.musteri && (
                <div className="text-xs font-semibold text-slate-700 mt-0.5">{receipt.musteri}</div>
              )}
            </div>

            {receipt.sale.cari_warning && (
              <div className="bg-amber-50 border border-amber-300 text-amber-800 rounded-xl p-2.5 text-[11px] font-semibold flex items-start gap-2">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                <span>{receipt.sale.cari_warning}</span>
              </div>
            )}

            <div className="space-y-1.5 text-xs max-h-48 overflow-y-auto">
              {receipt.items.map((i) => (
                <div key={i.product.id} className="flex justify-between gap-2">
                  <span className="truncate">
                    {i.product.ad} ({i.adet}x)
                  </span>
                  <span className="font-bold shrink-0">{formatTl(i.birim_fiyat * i.adet)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-200 pt-2 flex justify-between font-black text-base">
              <span>TOPLAM</span>
              <span className="text-brand-red">{formatTl(receipt.sale.toplam_tutar)}</span>
            </div>
            <div className="text-[11px] text-slate-500 space-y-0.5">
              <div className="flex justify-between">
                <span>
                  Ödeme: {ODEME_LABELS[receipt.sale.odeme_tipi] || receipt.sale.odeme_tipi}
                </span>
                {receipt.sale.para_ustu ? (
                  <span>Para Üstü: {formatTl(receipt.sale.para_ustu)}</span>
                ) : null}
              </div>
              {receipt.sale.odeme_detay && receipt.sale.odeme_detay.length > 1 && (
                <div className="text-[10px] text-purple-700 font-semibold">
                  {receipt.sale.odeme_detay
                    .map((p) => `${ODEME_LABELS[p.tip] || p.tip}: ${formatTl(p.tutar)}`)
                    .join(' + ')}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={shareReceiptWa}
                className="bg-emerald-600 text-white py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Share2 size={14} /> WhatsApp
              </button>
              <button
                onClick={() => setReceipt(null)}
                className="bg-slate-900 text-white py-2.5 rounded-xl text-xs font-bold"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Z-Raporu Modalı */}
      {zOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-2xl p-5 space-y-3 max-h-[88vh] overflow-y-auto safe-bottom">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-sm uppercase tracking-wider">
                Bugünkü Satışlar (Z-Raporu)
              </h3>
              <button
                onClick={() => {
                  setZOpen(false)
                  setConfirmCancelId(null)
                }}
                className="p-2 rounded-lg bg-white/10"
              >
                <X size={16} />
              </button>
            </div>
            {zData ? (
              <>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[#0B0B0D] rounded-xl p-3">
                    <div className="text-white/45">Toplam ({zData.count} fiş)</div>
                    <div className="text-lg font-black text-white">{formatTl(zData.total)}</div>
                  </div>
                  <div className="bg-[#0B0B0D] rounded-xl p-3">
                    <div className="text-white/45">Nakit</div>
                    <div className="text-lg font-black text-emerald-400">
                      {formatTl(zData.nakit)}
                    </div>
                  </div>
                  <div className="bg-[#0B0B0D] rounded-xl p-3">
                    <div className="text-white/45">Kart / POS</div>
                    <div className="text-sm font-bold text-sky-400">{formatTl(zData.kart_pos)}</div>
                  </div>
                  <div className="bg-[#0B0B0D] rounded-xl p-3">
                    <div className="text-white/45">Havale / Cari</div>
                    <div className="text-sm font-bold text-amber-400">
                      {formatTl(zData.havale + zData.cari)}
                    </div>
                  </div>
                </div>
                <div className="space-y-2 pt-2">
                  {zData.rows.map((r) => {
                    const isCancelled = r.durum === 'iptal'
                    const isConfirming = confirmCancelId === r.id
                    return (
                      <div
                        key={r.id}
                        className={`bg-[#0B0B0D] border rounded-xl p-3 space-y-1.5 text-xs ${
                          isCancelled ? 'border-red-500/25 opacity-60' : 'border-white/5'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold">{r.satis_no}</span>
                              {isCancelled && (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 text-[9px] font-black uppercase">
                                  İPTAL
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-white/45">
                              {formatDateTimeTr(r.created_at)} •{' '}
                              {ODEME_LABELS[r.odeme_tipi] || r.odeme_tipi}
                              {r.musteri_adi ? ` • ${r.musteri_adi}` : ''}
                            </div>
                          </div>
                          <div
                            className={`font-black shrink-0 ${
                              isCancelled ? 'line-through text-red-400' : 'text-emerald-400'
                            }`}
                          >
                            {formatTl(r.toplam_tutar)}
                          </div>
                        </div>

                        {Array.isArray(r.odeme_detay) && r.odeme_detay.length > 1 && (
                          <div className="text-[10px] text-purple-300 font-semibold">
                            {r.odeme_detay
                              .map((p) => `${ODEME_LABELS[p.tip] || p.tip}: ${formatTl(p.tutar)}`)
                              .join(' + ')}
                          </div>
                        )}

                        {Array.isArray(r.kalemler) && r.kalemler.length > 0 && (
                          <div className="text-[10px] text-white/50 leading-snug">
                            {r.kalemler.map((k) => `${k.adet || 1}x ${k.ad || ''}`).join(' • ')}
                          </div>
                        )}

                        {!isCancelled && (
                          <div className="pt-1 flex justify-end gap-2">
                            {isConfirming ? (
                              <>
                                <button
                                  onClick={() => setConfirmCancelId(null)}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/10 text-[10px] font-bold text-white/70"
                                >
                                  Vazgeç
                                </button>
                                <button
                                  disabled={cancellingId === r.id}
                                  onClick={() => handleCancelSale(r.id)}
                                  className="px-3 py-1.5 rounded-lg bg-red-600 text-[10px] font-black text-white disabled:opacity-50"
                                >
                                  {cancellingId === r.id
                                    ? 'İptal Ediliyor...'
                                    : 'Onayla (Stok İade)'}
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => setConfirmCancelId(r.id)}
                                className="px-2.5 py-1 rounded-lg bg-red-500/15 border border-red-500/30 text-[10px] font-bold text-red-300"
                              >
                                İptal Et
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {zData.rows.length === 0 && (
                    <div className="text-center text-xs text-white/35 py-6">
                      Bugün henüz satış yok.
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="text-center text-xs text-white/40 py-8">Yükleniyor...</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
