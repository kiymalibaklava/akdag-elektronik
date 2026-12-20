'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Barcode,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Minus,
  Package,
  Plus,
  Printer,
  RotateCcw,
  ScanLine,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import BarcodeScannerModal from '@/components/BarcodeScannerModal'
import {
  YEAR_END_SAYIM_DRAFT_KEY,
  buildSayimReportHtml,
  computeSayimSummary,
  formatTl,
  playPosBeep,
  type SayimCatalogItem,
} from '@/lib/magaza-pos-utils'

export { YEAR_END_SAYIM_DRAFT_KEY }

type SubView = 'liste' | 'farklar' | 'sayilmayan'
type QuickFilter = 'hepsi' | 'stokta' | 'barkodsuz' | 'sayilmayan' | 'sayilan'

interface Props {
  soundEnabled: boolean
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onCompleted: (msg: string) => void
}

export default function MagazaYearEndCountModal({
  soundEnabled,
  authFetch,
  onClose,
  onCompleted,
}: Props) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<SayimCatalogItem[]>([])
  const [kategoriler, setKategoriler] = useState<string[]>([])
  const [markalar, setMarkalar] = useState<string[]>([])
  const [raflar, setRaflar] = useState<string[]>([])

  // Taslakta tutulan sayım değerleri (urun_id -> sayılan adet)
  const [countedMap, setCountedMap] = useState<Record<string, number>>({})
  const [note, setNote] = useState('')
  const [draftRestoredAt, setDraftRestoredAt] = useState<string | null>(null)

  // Görünüm & filtreler
  const [subView, setSubView] = useState<SubView>('liste')
  const [kategoriFilter, setKategoriFilter] = useState('')
  const [markaFilter, setMarkaFilter] = useState('')
  const [rafFilter, setRafFilter] = useState('')
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('hepsi')
  const [listSearch, setListSearch] = useState('')

  // Barkod okutma & barkodsuz ürün eşleştirme
  const [scanInput, setScanInput] = useState('')
  const [scanMatches, setScanMatches] = useState<SayimCatalogItem[]>([])
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null)
  const [bindSearch, setBindSearch] = useState('')
  const [bindingBarcode, setBindingBarcode] = useState(false)
  const [showCamera, setShowCamera] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null)

  // Kaydetme & kapatma onayı
  const [saving, setSaving] = useState(false)
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number } | null>(null)
  const [showCloseConfirm, setShowCloseConfirm] = useState(false)

  const scanRef = useRef<HTMLInputElement | null>(null)

  // 1. Taslağı localStorage'dan yükle
  useEffect(() => {
    try {
      const raw = localStorage.getItem(YEAR_END_SAYIM_DRAFT_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed.countedMap === 'object' && parsed.countedMap !== null) {
        setCountedMap(parsed.countedMap)
        if (typeof parsed.note === 'string') setNote(parsed.note)
        if (typeof parsed.updatedAt === 'string') setDraftRestoredAt(parsed.updatedAt)
      }
    } catch {}
  }, [])

  // 2. Her değişiklikte otomatik taslak kaydet
  useEffect(() => {
    const hasData = Object.keys(countedMap).length > 0 || note.trim().length > 0
    try {
      if (!hasData) {
        localStorage.removeItem(YEAR_END_SAYIM_DRAFT_KEY)
        return
      }
      localStorage.setItem(
        YEAR_END_SAYIM_DRAFT_KEY,
        JSON.stringify({
          countedMap,
          note,
          updatedAt: new Date().toISOString(),
        })
      )
    } catch {}
  }, [countedMap, note])

  // 3. Tüm kataloğu tek seferde yükle
  const loadCatalog = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await authFetch('/api/admin/magaza/sayim')
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Ürün kataloğu yüklenemedi.')
        return
      }
      setCatalog(json.items || [])
      setKategoriler(json.kategoriler || [])
      setMarkalar(json.markalar || [])
      setRaflar(json.raflar || [])
    } catch {
      setError('Sunucu bağlantı hatası.')
    } finally {
      setLoading(false)
      setTimeout(() => scanRef.current?.focus(), 100)
    }
  }, [authFetch])

  useEffect(() => {
    loadCatalog()
  }, [loadCatalog])

  const requestClose = useCallback(() => {
    if (saving) return
    if (Object.keys(countedMap).length > 0) {
      setShowCloseConfirm(true)
      return
    }
    onClose()
  }, [countedMap, saving, onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showCamera) {
        if (showCloseConfirm) setShowCloseConfirm(false)
        else requestClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showCamera, showCloseConfirm, requestClose])

  const summary = useMemo(() => computeSayimSummary(catalog, countedMap), [catalog, countedMap])

  const progressPct =
    summary.toplamUrun > 0 ? Math.round((summary.sayilanUrun / summary.toplamUrun) * 100) : 0

  const diffRows = useMemo(() => {
    const out: Array<{
      item: SayimCatalogItem
      sistem: number
      sayilan: number
      fark: number
      degerFarkTl: number
    }> = []
    for (const item of catalog) {
      if (!Object.prototype.hasOwnProperty.call(countedMap, item.id)) continue
      const sys = Math.trunc(Number(item.stok_adedi ?? 0))
      const cnt = Math.max(0, Math.trunc(Number(countedMap[item.id] ?? 0)))
      const diff = cnt - sys
      if (diff === 0) continue
      out.push({
        item,
        sistem: sys,
        sayilan: cnt,
        fark: diff,
        degerFarkTl: Math.round(diff * Number(item.liste_fiyat_tl || 0)),
      })
    }
    return out.sort((a, b) => Math.abs(b.degerFarkTl) - Math.abs(a.degerFarkTl))
  }, [catalog, countedMap])

  const uncountedStockRows = useMemo(() => {
    return catalog.filter(
      (item) =>
        Number(item.stok_adedi ?? 0) > 0 &&
        !Object.prototype.hasOwnProperty.call(countedMap, item.id)
    )
  }, [catalog, countedMap])

  const filteredList = useMemo(() => {
    const q = listSearch.trim().toLocaleLowerCase('tr-TR')
    return catalog.filter((item) => {
      if (kategoriFilter && item.kategori !== kategoriFilter) return false
      if (markaFilter && item.marka !== markaFilter) return false
      if (rafFilter && item.raf_kodu !== rafFilter) return false
      const isCounted = Object.prototype.hasOwnProperty.call(countedMap, item.id)
      if (quickFilter === 'stokta' && Number(item.stok_adedi ?? 0) <= 0) return false
      if (quickFilter === 'barkodsuz' && item.barkod) return false
      if (quickFilter === 'sayilmayan' && isCounted) return false
      if (quickFilter === 'sayilan' && !isCounted) return false
      if (q) {
        const hay = [item.ad, item.marka, item.model_kodu, item.barkod, item.raf_kodu, item.kategori]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('tr-TR')
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [catalog, kategoriFilter, markaFilter, rafFilter, quickFilter, listSearch, countedMap])

  const bindCandidates = useMemo(() => {
    const q = bindSearch.trim().toLocaleLowerCase('tr-TR')
    if (q.length < 2) return []
    return catalog
      .filter((i) => {
        const hay = [i.ad, i.marka, i.model_kodu].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR')
        return hay.includes(q)
      })
      .slice(0, 8)
  }, [catalog, bindSearch])

  const incrementCount = useCallback(
    (item: SayimCatalogItem, delta = 1) => {
      setCountedMap((prev) => {
        const cur = Object.prototype.hasOwnProperty.call(prev, item.id) ? prev[item.id] : 0
        const next = Math.max(0, cur + delta)
        return { ...prev, [item.id]: next }
      })
      setStatusMsg({ type: 'ok', text: `+${delta} sayıldı: ${item.ad}` })
    },
    []
  )

  const setExactCount = useCallback((id: string, val: number) => {
    setCountedMap((prev) => ({ ...prev, [id]: Math.max(0, Math.trunc(val)) }))
  }, [])

  const removeCount = useCallback((id: string) => {
    setCountedMap((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }, [])

  const handleScanSubmit = useCallback(
    (raw: string) => {
      const code = raw.trim()
      if (!code) return
      setUnknownBarcode(null)
      setScanMatches([])

      const lower = code.toLocaleLowerCase('tr-TR')
      // 1. Tam barkod eşleşmesi (0 ms lokal)
      const exactBarcode = catalog.find((i) => i.barkod?.toLowerCase() === lower)
      if (exactBarcode) {
        if (soundEnabled) playPosBeep('scan')
        incrementCount(exactBarcode, 1)
        setScanInput('')
        return
      }

      // 2. İsim / marka / model kodu araması (barkodsuz 519 ürün için)
      const matches = catalog.filter((i) => {
        const hay = [i.ad, i.marka, i.model_kodu, i.barkod, i.raf_kodu]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('tr-TR')
        return hay.includes(lower)
      })

      if (matches.length === 1) {
        if (soundEnabled) playPosBeep('scan')
        incrementCount(matches[0], 1)
        setScanInput('')
      } else if (matches.length > 1) {
        setScanMatches(matches.slice(0, 12))
        setStatusMsg({
          type: 'info',
          text: `"${code}" için ${matches.length} ürün bulundu. Aşağıdan dokunup ekleyin.`,
        })
      } else {
        if (soundEnabled) playPosBeep('error')
        setUnknownBarcode(code)
        setBindSearch('')
        setStatusMsg({
          type: 'err',
          text: `"${code}" katalogda bulunamadı. İsterseniz aşağıdan bir ürüne kalıcı barkod olarak bağlayabilirsiniz.`,
        })
      }
    },
    [catalog, soundEnabled, incrementCount]
  )

  const handleBindUnknownBarcode = async (target: SayimCatalogItem) => {
    if (!unknownBarcode) return
    setBindingBarcode(true)
    try {
      const res = await authFetch('/api/admin/magaza/barkod', {
        method: 'POST',
        body: JSON.stringify({ urun_id: target.id, barkod: unknownBarcode }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setStatusMsg({ type: 'err', text: json.error || 'Barkod atanamadı.' })
        return
      }
      const updatedItem: SayimCatalogItem = { ...target, barkod: unknownBarcode }
      setCatalog((prev) => prev.map((x) => (x.id === target.id ? updatedItem : x)))
      incrementCount(updatedItem, 1)
      if (soundEnabled) playPosBeep('ok')
      setStatusMsg({
        type: 'ok',
        text: `"${unknownBarcode}" barkodu "${target.ad}" ürününe bağlandı ve +1 sayıldı.`,
      })
      setUnknownBarcode(null)
      setScanInput('')
    } catch {
      setStatusMsg({ type: 'err', text: 'Bağlantı hatası.' })
    } finally {
      setBindingBarcode(false)
    }
  }

  const handleMarkAllUncountedZero = () => {
    if (uncountedStockRows.length === 0) return
    if (
      !window.confirm(
        `Sistemde stoğu olan ancak henüz sayılmayan ${uncountedStockRows.length} ürün "0 adet (Rafta Yok)" olarak işaretlenecek. Emin misiniz? (Henüz veritabanına yazılmaz; onaylamadan önce inceleyebilirsiniz.)`
      )
    ) {
      return
    }
    setCountedMap((prev) => {
      const next = { ...prev }
      for (const item of uncountedStockRows) next[item.id] = 0
      return next
    })
    setSubView('farklar')
    setStatusMsg({
      type: 'info',
      text: `${uncountedStockRows.length} sayılmayan stoklu ürün 0 olarak işaretlendi. Farklar sekmesinden kontrol edip onaylayın.`,
    })
  }

  const handlePrintReport = () => {
    const html = buildSayimReportHtml({
      title: 'Yıl Sonu Stok Sayım Fark Tutanağı',
      note: note.trim() || undefined,
      summary,
      diffRows: diffRows.map((d) => ({
        ad: d.item.ad,
        marka: d.item.marka,
        barkod: d.item.barkod,
        raf_kodu: d.item.raf_kodu,
        sistem: d.sistem,
        sayilan: d.sayilan,
        fark: d.fark,
        degerFarkTl: d.degerFarkTl,
      })),
      uncountedStockRows: uncountedStockRows.map((u) => ({
        ad: u.ad,
        marka: u.marka,
        barkod: u.barkod,
        sistem: u.stok_adedi,
      })),
      logoUrl: `${window.location.origin}/logo.png`,
    })
    const win = window.open('', '_blank', 'width=960,height=820')
    if (win) {
      win.document.write(html)
      win.document.close()
    }
  }

  const handleExportExcel = async () => {
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()

    const diffSheet = XLSX.utils.json_to_sheet(
      diffRows.map((d) => ({
        Ürün: d.item.ad,
        Marka: d.item.marka || '',
        Kategori: d.item.kategori || '',
        Barkod: d.item.barkod || '',
        Raf: d.item.raf_kodu || '',
        'Sistem Stoğu': d.sistem,
        'Sayılan Adet': d.sayilan,
        Fark: d.fark,
        'Birim Fiyat (TL)': d.item.liste_fiyat_tl,
        'Değer Farkı (TL)': d.degerFarkTl,
      }))
    )
    XLSX.utils.book_append_sheet(wb, diffSheet, 'Sayım Farkları')

    const countedSheet = XLSX.utils.json_to_sheet(
      catalog
        .filter((i) => Object.prototype.hasOwnProperty.call(countedMap, i.id))
        .map((i) => ({
          Ürün: i.ad,
          Marka: i.marka || '',
          Kategori: i.kategori || '',
          Barkod: i.barkod || '',
          Raf: i.raf_kodu || '',
          'Sistem Stoğu': i.stok_adedi,
          'Sayılan Adet': countedMap[i.id],
          Fark: countedMap[i.id] - i.stok_adedi,
        }))
    )
    XLSX.utils.book_append_sheet(wb, countedSheet, 'Tüm Sayılanlar')

    const uncountedSheet = XLSX.utils.json_to_sheet(
      uncountedStockRows.map((i) => ({
        Ürün: i.ad,
        Marka: i.marka || '',
        Kategori: i.kategori || '',
        Barkod: i.barkod || '',
        Raf: i.raf_kodu || '',
        'Sistem Stoğu': i.stok_adedi,
        'Stok Değeri (TL)': i.stok_adedi * i.liste_fiyat_tl,
      }))
    )
    XLSX.utils.book_append_sheet(wb, uncountedSheet, 'Sayılmayan Stoklular')

    XLSX.writeFile(wb, `Akdag_Yil_Sonu_Sayim_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const handleCommitAll = async () => {
    const entries = Object.entries(countedMap)
    if (entries.length === 0) return

    // Sadece gerçek farkı olan ürünleri veritabanına gönder
    const changedItems = entries
      .map(([urun_id, adet]) => ({ urun_id, adet: Math.max(0, Math.trunc(adet)) }))
      .filter(({ urun_id, adet }) => {
        const item = catalog.find((c) => c.id === urun_id)
        return item && item.stok_adedi !== adet
      })

    if (changedItems.length === 0) {
      if (
        !window.confirm(
          `Sayılan ${entries.length} ürünün tamamı zaten sistem stoğuyla aynı. Taslağı temizleyip kapatmak ister misiniz?`
        )
      ) {
        return
      }
      try {
        localStorage.removeItem(YEAR_END_SAYIM_DRAFT_KEY)
      } catch {}
      onCompleted(`Sayım doğrulandı (${entries.length} ürünün stoğu sistemle birebir eşit).`)
      return
    }

    if (
      !window.confirm(
        `Toplam ${changedItems.length} üründe stok farkı tespit edildi (Fazla: +${summary.fazlaAdet} ad., Eksik/Fire: -${summary.eksikAdet} ad.). Tüm stoklar veritabanında güncellensin mi?`
      )
    ) {
      return
    }

    setSaving(true)
    setSaveProgress({ done: 0, total: changedItems.length })
    let totalChanged = 0

    try {
      const CHUNK = 50
      for (let i = 0; i < changedItems.length; i += CHUNK) {
        const slice = changedItems.slice(i, i + CHUNK)
        const res = await authFetch('/api/admin/magaza/stok', {
          method: 'POST',
          body: JSON.stringify({
            action: 'batch',
            mode: 'sayim',
            aciklama: note.trim() || `Yıl Sonu Sayımı (${new Date().toLocaleDateString('tr-TR')})`,
            items: slice,
          }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(json.error || `Paket ${Math.floor(i / CHUNK) + 1} işlenemedi.`)
        }
        totalChanged += Number(json.changedCount ?? slice.length)
        setSaveProgress({ done: Math.min(changedItems.length, i + slice.length), total: changedItems.length })
      }

      try {
        localStorage.removeItem(YEAR_END_SAYIM_DRAFT_KEY)
      } catch {}
      if (soundEnabled) playPosBeep('ok')
      onCompleted(
        `Yıl sonu sayımı tamamlandı: ${entries.length} ürün kontrol edildi, ${totalChanged} ürünün stoğu güncellendi.`
      )
    } catch (e) {
      if (soundEnabled) playPosBeep('error')
      setStatusMsg({
        type: 'err',
        text: `Hata: ${(e as Error).message}. Kalan sayımınız taslak olarak güvende saklanıyor.`,
      })
    } finally {
      setSaving(false)
      setSaveProgress(null)
    }
  }

  return (
    <div className="magaza-root fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="bg-[#0F0F0F] border border-white/15 rounded-2xl w-full max-w-6xl h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Başlık */}
        <div className="px-5 py-3.5 bg-[#141414] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-red/15 border border-brand-red/30 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5 text-brand-red" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-black text-base sm:text-lg uppercase tracking-wider text-white flex items-center gap-2">
                Yıl Sonu Sayım Merkezi
                {draftRestoredAt && summary.sayilanUrun > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 font-mono">
                    Taslak Aktif
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-white/50 truncate">
                Barkodlu ve barkodsuz tüm {summary.toplamUrun} ürünü tek oturumda sayın • Otomatik taslak korumalı
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrintReport}
              disabled={summary.sayilanUrun === 0 && summary.sayilmayanStokluUrun === 0}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 text-brand-red" /> Tutanak
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={catalog.length === 0}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" /> Excel
            </button>
            <button
              type="button"
              onClick={requestClose}
              className="p-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/70 hover:text-white"
              aria-label="Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Özet Kartları + İlerleme */}
        <div className="px-5 py-3 bg-[#141414]/60 border-b border-white/10 space-y-2.5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="bg-[#181818] border border-white/10 rounded-xl px-3 py-2">
              <div className="text-[10px] uppercase text-white/50 font-semibold">Sayılan / Toplam</div>
              <div className="font-mono font-black text-base text-white mt-0.5 tabular-nums">
                {summary.sayilanUrun} / {summary.toplamUrun}{' '}
                <span className="text-xs text-sky-400">(%{progressPct})</span>
              </div>
            </div>
            <div className="bg-[#181818] border border-white/10 rounded-xl px-3 py-2">
              <div className="text-[10px] uppercase text-white/50 font-semibold">Fazla (+)</div>
              <div className="font-mono font-black text-base text-emerald-500 mt-0.5 tabular-nums">
                +{summary.fazlaAdet} ad.{' '}
                <span className="text-[11px] font-semibold">({formatTl(summary.fazlaDegerTl)})</span>
              </div>
            </div>
            <div className="bg-[#181818] border border-white/10 rounded-xl px-3 py-2">
              <div className="text-[10px] uppercase text-white/50 font-semibold">Eksik / Fire (-)</div>
              <div className="font-mono font-black text-base text-red-500 mt-0.5 tabular-nums">
                -{summary.eksikAdet} ad.{' '}
                <span className="text-[11px] font-semibold">({formatTl(summary.eksikDegerTl)})</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSubView('sayilmayan')}
              className="text-left bg-[#181818] hover:border-amber-500/50 border border-white/10 rounded-xl px-3 py-2 transition-colors"
            >
              <div className="text-[10px] uppercase text-white/50 font-semibold">Sayılmayan Stoklu</div>
              <div className="font-mono font-black text-base text-amber-500 mt-0.5 tabular-nums">
                {summary.sayilmayanStokluUrun} ürün
              </div>
            </button>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-brand-red transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Barkod & Karma Arama Barı */}
        <div className="px-5 py-3 border-b border-white/10 bg-[#141414] space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleScanSubmit(scanInput)
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <ScanLine className="w-4 h-4 text-brand-red absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={scanRef}
                type="text"
                data-hid-ignore="1"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Barkod okutun VEYA ürün adı / marka / model kodu yazıp Enter'a basın..."
                className="input-dark rounded-lg pl-9 pr-3 py-2.5 text-sm font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={!scanInput.trim()}
              className="px-4 py-2.5 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider shrink-0"
            >
              +1 Say
            </button>
            <button
              type="button"
              onClick={() => setShowCamera(true)}
              className="px-3.5 py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white text-xs font-display font-bold uppercase flex items-center gap-1.5 shrink-0"
            >
              <Camera className="w-4 h-4 text-brand-red" />
              <span className="hidden sm:inline">Kamera</span>
            </button>
          </form>

          {statusMsg && (
            <div
              className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center justify-between gap-2 ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-500'
                  : statusMsg.type === 'err'
                    ? 'bg-red-500/15 border-red-500/35 text-red-500'
                    : 'bg-sky-500/15 border-sky-500/35 text-sky-400'
              }`}
            >
              <span>{statusMsg.text}</span>
              <button type="button" onClick={() => setStatusMsg(null)} className="opacity-70 hover:opacity-100">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Çoklu İsim Eşleşme Listesi (barkodsuz ürünler için) */}
          {scanMatches.length > 0 && (
            <div className="bg-[#181818] border border-sky-500/35 rounded-xl p-2 space-y-1 max-h-48 overflow-y-auto">
              <div className="flex items-center justify-between px-2 py-1 text-[10px] uppercase font-bold text-sky-400">
                <span>Eşleşen Ürünler — Eklemek için tıklayın</span>
                <button type="button" onClick={() => setScanMatches([])} className="text-white/50 hover:text-white">
                  Kapat
                </button>
              </div>
              {scanMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    incrementCount(m, 1)
                    if (soundEnabled) playPosBeep('scan')
                    setScanMatches([])
                    setScanInput('')
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{m.ad}</div>
                    <div className="text-[10px] font-mono text-white/45">
                      {[m.marka, m.model_kodu, m.barkod || 'Barkodsuz'].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-500 shrink-0">
                    Sistem: {m.stok_adedi} • +1
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Tanımsız Barkod → Ürüne Hızlı Bağlama */}
          {unknownBarcode && (
            <div className="bg-[#181818] border border-amber-500/40 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-amber-400 flex items-center gap-1.5">
                  <Barcode className="w-4 h-4" />
                  &quot;{unknownBarcode}&quot; barkodunu bir ürüne bağla ve +1 say
                </span>
                <button type="button" onClick={() => setUnknownBarcode(null)} className="text-white/50 hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="text"
                data-hid-ignore="1"
                value={bindSearch}
                onChange={(e) => setBindSearch(e.target.value)}
                placeholder="Bağlanacak ürünün adını veya markasını yazın..."
                className="input-dark rounded-lg px-3 py-2 text-xs"
              />
              {bindCandidates.length > 0 && (
                <div className="max-h-36 overflow-y-auto divide-y divide-white/5 rounded-lg border border-white/10">
                  {bindCandidates.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={bindingBarcode}
                      onClick={() => handleBindUnknownBarcode(c)}
                      className="w-full text-left px-3 py-2 hover:bg-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-white truncate">{c.ad}</span>
                      <span className="text-[10px] font-bold text-amber-400 shrink-0">Bağla &amp; +1 Say</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Alt Sekmeler */}
        <div className="px-5 border-b border-white/10 bg-[#141414] flex flex-wrap items-center justify-between gap-2">
          <div className="flex overflow-x-auto gap-1">
            {(
              [
                { id: 'liste' as SubView, label: `Sayım Listesi (${filteredList.length})` },
                { id: 'farklar' as SubView, label: `Farklar (${diffRows.length})` },
                { id: 'sayilmayan' as SubView, label: `Sayılmayan Stoklular (${uncountedStockRows.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubView(t.id)}
                className={`px-4 py-2.5 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap ${
                  subView === t.id
                    ? 'border-brand-red text-white'
                    : 'border-transparent text-white/50 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {subView === 'sayilmayan' && uncountedStockRows.length > 0 && (
            <button
              type="button"
              onClick={handleMarkAllUncountedZero}
              className="my-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Tüm Sayılmayanları 0 İşaretle
            </button>
          )}
        </div>

        {/* Liste Filtreleri (yalnızca Sayım Listesi) */}
        {subView === 'liste' && (
          <div className="px-5 py-2.5 border-b border-white/10 bg-[#121212] flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-white/40 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-hid-ignore="1"
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="Listede filtrele..."
                className="input-dark rounded-lg pl-8 pr-2.5 py-1.5 text-xs"
              />
            </div>
            <select
              value={kategoriFilter}
              onChange={(e) => setKategoriFilter(e.target.value)}
              className="input-dark rounded-lg px-2 py-1.5 text-xs w-auto max-w-[180px]"
            >
              <option value="">Tüm Kategoriler</option>
              {kategoriler.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <select
              value={markaFilter}
              onChange={(e) => setMarkaFilter(e.target.value)}
              className="input-dark rounded-lg px-2 py-1.5 text-xs w-auto max-w-[150px]"
            >
              <option value="">Tüm Markalar</option>
              {markalar.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            {raflar.length > 0 && (
              <select
                value={rafFilter}
                onChange={(e) => setRafFilter(e.target.value)}
                className="input-dark rounded-lg px-2 py-1.5 text-xs w-auto max-w-[120px]"
              >
                <option value="">Tüm Raflar</option>
                {raflar.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
            <select
              value={quickFilter}
              onChange={(e) => setQuickFilter(e.target.value as QuickFilter)}
              className="input-dark rounded-lg px-2 py-1.5 text-xs w-auto"
            >
              <option value="hepsi">Tüm Ürünler</option>
              <option value="stokta">Stokta Olanlar</option>
              <option value="barkodsuz">Barkodsuzlar</option>
              <option value="sayilmayan">Henüz Sayılmayan</option>
              <option value="sayilan">Sayılanlar</option>
            </select>
          </div>
        )}

        {/* Ana İçerik Gövdesi */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
          {loading ? (
            <div className="py-16 text-center text-white/50 text-sm">Tüm ürün kataloğu yükleniyor...</div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-red-500/15 border border-red-500/35 text-red-400 text-sm flex items-center justify-between">
              <span>{error}</span>
              <button type="button" onClick={loadCatalog} className="px-3 py-1 rounded bg-red-600 text-white text-xs font-bold">
                Tekrar Dene
              </button>
            </div>
          ) : subView === 'liste' ? (
            filteredList.length === 0 ? (
              <div className="py-14 text-center text-white/45 text-sm">Bu filtreye uyan ürün bulunamadı.</div>
            ) : (
              filteredList.map((item) => {
                const isCounted = Object.prototype.hasOwnProperty.call(countedMap, item.id)
                const cnt = isCounted ? countedMap[item.id] : 0
                const diff = isCounted ? cnt - item.stok_adedi : 0
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl p-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                      isCounted
                        ? diff === 0
                          ? 'bg-[#181818] border-emerald-500/35'
                          : diff > 0
                            ? 'bg-emerald-500/10 border-emerald-500/40'
                            : 'bg-red-500/10 border-red-500/40'
                        : 'bg-[#141414] border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden border border-black/10">
                        {item.fotograflar?.[0] ? (
                          <img src={item.fotograflar[0]} alt="" className="w-full h-full object-contain" />
                        ) : (
                          <Package className="w-5 h-5 text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{item.ad}</div>
                        <div className="text-[10px] font-mono text-white/50 flex flex-wrap gap-x-2 mt-0.5">
                          <span>Sistem: <strong className="text-white/80">{item.stok_adedi}</strong></span>
                          {item.marka && <span>• {item.marka}</span>}
                          <span>• {item.barkod || 'Barkodsuz'}</span>
                          {item.raf_kodu && <span>• Raf: {item.raf_kodu}</span>}
                          {isCounted && (
                            <span
                              className={`font-bold ${
                                diff === 0 ? 'text-emerald-500' : diff > 0 ? 'text-emerald-500' : 'text-red-500'
                              }`}
                            >
                              • Fark: {diff === 0 ? 'Eşit ✓' : diff > 0 ? `+${diff}` : diff}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExactCount(item.id, item.stok_adedi)}
                        className="px-2 py-1.5 rounded-lg bg-[#141414] hover:bg-emerald-500/20 border border-white/10 text-[10px] font-bold text-emerald-500"
                        title="Sistem stoğuyla birebir aynı olarak onayla"
                      >
                        Aynı ✓
                      </button>
                      <button
                        type="button"
                        onClick={() => setExactCount(item.id, Math.max(0, (isCounted ? cnt : item.stok_adedi) - 1))}
                        className="w-7 h-7 rounded bg-[#141414] border border-white/10 flex items-center justify-center text-white"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        data-hid-ignore="1"
                        placeholder="—"
                        value={isCounted ? cnt : ''}
                        onChange={(e) => {
                          if (e.target.value === '') removeCount(item.id)
                          else setExactCount(item.id, Number(e.target.value))
                        }}
                        className="w-14 input-dark rounded py-1 text-center font-mono text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => setExactCount(item.id, (isCounted ? cnt : 0) + 1)}
                        className="w-7 h-7 rounded bg-[#141414] border border-white/10 flex items-center justify-center text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      {isCounted && (
                        <button
                          type="button"
                          onClick={() => removeCount(item.id)}
                          className="p-1.5 text-white/40 hover:text-red-500"
                          title="Bu ürünün sayımını geri al"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )
          ) : subView === 'farklar' ? (
            diffRows.length === 0 ? (
              <div className="py-14 text-center text-white/45 text-sm">
                Henüz sistem stoğundan farklı sayılan bir ürün yok.
              </div>
            ) : (
              diffRows.map((d) => (
                <div
                  key={d.item.id}
                  className="bg-[#141414] border border-white/10 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{d.item.ad}</div>
                    <div className="text-[10px] font-mono text-white/50">
                      Sistem: {d.sistem} → Sayılan: <strong className="text-white">{d.sayilan}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono">
                    <span className={`font-black ${d.fark > 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                      {d.fark > 0 ? `+${d.fark}` : d.fark} ad.
                    </span>
                    <span className="text-white/70">{formatTl(d.degerFarkTl)}</span>
                    <button
                      type="button"
                      onClick={() => removeCount(d.item.id)}
                      className="p-1 text-white/40 hover:text-red-500"
                      title="Geri al"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )
          ) : uncountedStockRows.length === 0 ? (
            <div className="py-14 text-center text-emerald-500 text-sm font-semibold">
              Harika! Sistemde stoğu görünen tüm ürünler sayılmış durumda.
            </div>
          ) : (
            uncountedStockRows.map((u) => (
              <div
                key={u.id}
                className="bg-[#141414] border border-amber-500/25 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">{u.ad}</div>
                  <div className="text-[10px] font-mono text-white/50">
                    Sistemde: <strong className="text-amber-500">{u.stok_adedi} adet</strong> • {u.barkod || 'Barkodsuz'}
                    {u.marka ? ` • ${u.marka}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExactCount(u.id, u.stok_adedi)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/35 text-emerald-500 text-[11px] font-bold"
                  >
                    Aynı ({u.stok_adedi}) ✓
                  </button>
                  <button
                    type="button"
                    onClick={() => setExactCount(u.id, 0)}
                    className="px-2.5 py-1.5 rounded-lg bg-red-600/20 border border-red-500/35 text-red-500 text-[11px] font-bold"
                  >
                    Rafta Yok (0)
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Alt Onay Çubuğu */}
        <div className="px-5 py-3 border-t border-white/10 bg-[#141414] flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            data-hid-ignore="1"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Sayım notu (örn: 2026 Yıl Sonu Genel Mağaza Sayımı)"
            className="input-dark rounded-lg px-3 py-2 text-xs flex-1 min-w-[200px]"
          />
          {saveProgress && (
            <span className="text-xs font-mono text-sky-400 font-bold">
              İşleniyor: {saveProgress.done} / {saveProgress.total}
            </span>
          )}
          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            className="px-4 py-2.5 rounded-lg bg-[#181818] border border-white/15 text-xs font-semibold text-white/80"
          >
            Kapat
          </button>
          <button
            type="button"
            onClick={handleCommitAll}
            disabled={saving || summary.sayilanUrun === 0}
            className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-display font-black uppercase tracking-wider flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving
              ? 'Stoklar Güncelleniyor...'
              : `Sayımı Onayla & Eşitle (${diffRows.length} Fark)`}
          </button>
        </div>
      </div>

      {/* Kapatma Onayı (Taslak Koruma) */}
      {showCloseConfirm && (
        <div className="fixed inset-0 z-[130] bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-white/15 rounded-2xl p-5 max-w-md w-full space-y-4 shadow-2xl">
            <h4 className="font-display font-bold text-base text-white">
              Kaydedilmemiş {summary.sayilanUrun} ürünlük sayım var
            </h4>
            <p className="text-xs text-white/65 leading-relaxed">
              Taslağı saklarsanız daha sonra &quot;Yıl Sonu Sayım Merkezi&quot;ni açtığınızda kaldığınız yerden devam edebilirsiniz.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem(YEAR_END_SAYIM_DRAFT_KEY)
                  } catch {}
                  setCountedMap({})
                  setShowCloseConfirm(false)
                  onClose()
                }}
                className="px-3.5 py-2 rounded-lg bg-red-500/15 border border-red-500/35 text-red-500 text-xs font-bold"
              >
                Taslağı Sıfırla &amp; Çık
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCloseConfirm(false)
                  onClose()
                }}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" /> Taslağı Sakla &amp; Kapat
              </button>
            </div>
          </div>
        </div>
      )}

      {showCamera && (
        <BarcodeScannerModal
          title="Yıl Sonu Sayım Barkodu Okut"
          onScan={(code) => {
            setShowCamera(false)
            handleScanSubmit(code)
          }}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  )
}
