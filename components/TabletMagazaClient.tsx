'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { createClient } from '@/lib/supabase'
import AdminLoginForm from './AdminLoginForm'
import BarcodeSvg, { BarcodeLabelModal } from './BarcodeSvg'
import { PwaInstallButton } from './PwaInstallProvider'
import {
  YEAR_END_SAYIM_DRAFT_KEY,
  FIYAT_PROFILI_LABELS,
  KAYNAK_LABELS,
  ODEME_LABELS,
  buildPosWhatsAppMessage,
  buildWhatsAppUrl,
  calculateCartLine,
  calculateCartTotals,
  calculateCashChange,
  calculateInstallmentTable,
  computeZReportSummary,
  formatTl,
  playPosBeep,
  resolveProductPriceForProfile,
  validateSplitPayments,
  type FiyatProfili,
  type LabelQueueItem,
  type MagazaBayi,
  type MagazaProduct,
  type MagazaSatisRow,
  type OdemeParca,
  type OdemeTipi,
  type ParkedCart,
  type PosCartItem,
  type StokHareketRow,
  type TarihAraligiPreset,
  type TekilOdemeTipi,
  type ZReportSummary,
} from '@/lib/magaza-pos-utils'
import type { User, Session, AuthChangeEvent } from '@supabase/supabase-js'
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  History,
  Layers,
  Lock,
  MessageCircle,
  Minus,
  Package,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  ShoppingCart,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react'

const BarcodeScannerModal = dynamic(() => import('./BarcodeScannerModal'), { ssr: false })
const MagazaReceiptModal = dynamic(() => import('./magaza/MagazaReceiptModal'), { ssr: false })
const MagazaProductDetailDrawer = dynamic(() => import('./magaza/MagazaProductDetailDrawer'), { ssr: false })
const MagazaBatchCountModal = dynamic(() => import('./magaza/MagazaBatchCountModal'), { ssr: false })
const MagazaYearEndCountModal = dynamic(() => import('./magaza/MagazaYearEndCountModal'), { ssr: false })
const MagazaBulkLabelModal = dynamic(() => import('./magaza/MagazaBulkLabelModal'), { ssr: false })
const MagazaZReportModal = dynamic(() => import('./magaza/MagazaZReportModal'), { ssr: false })
const MagazaPartialRefundModal = dynamic(() => import('./magaza/MagazaPartialRefundModal'), { ssr: false })
const MagazaPinModal = dynamic(() => import('./magaza/MagazaPinModal'), { ssr: false })

type Tab = 'sorgu' | 'pos' | 'barkod' | 'gecmis'
type StokFilter = '' | 'stokta' | 'kritik' | 'tukendi'

const PARKED_CARTS_KEY = 'akdag_magaza_parked_carts_v2'
const PIN_STORAGE_KEY = 'akdag_magaza_pin_v2'
const SOUND_STORAGE_KEY = 'akdag_magaza_sound_v2'

const RANGE_LABELS: Record<TarihAraligiPreset, string> = {
  today: 'Bugün',
  yesterday: 'Dün',
  week: 'Bu Hafta',
  month: 'Bu Ay',
  custom: 'Özel Tarih',
}

export default function TabletMagazaClient() {
  const supabase = useRef(createClient()).current
  const [user, setUser] = useState<User | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<Tab>('sorgu')
  const [musteriModu, setMusteriModu] = useState(false)
  const [staffPin, setStaffPin] = useState('1234')
  const [pinModal, setPinModal] = useState<'unlock' | 'change' | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [isOnline, setIsOnline] = useState(true)

  // Arama & Filtreler
  const [query, setQuery] = useState('')
  const [onlyMissingBarcode, setOnlyMissingBarcode] = useState(false)
  const [kategoriFilter, setKategoriFilter] = useState('')
  const [markaFilter, setMarkaFilter] = useState('')
  const [stokFilter, setStokFilter] = useState<StokFilter>('')
  const [products, setProducts] = useState<MagazaProduct[]>([])
  const [meta, setMeta] = useState<{
    kategoriler: string[]
    markalar: string[]
    totalProducts: number
    missingBarcodeCount: number
    criticalCount: number
    outOfStockCount: number
  } | null>(null)
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [kurlar, setKurlar] = useState({ usd: 48.4, eur: 56.2 })
  const [sescimEnabled, setSescimEnabled] = useState(false)
  const [migrationRequired, setMigrationRequired] = useState(false)
  const [v2MigrationMissing, setV2MigrationMissing] = useState(false)

  // Showroom Detay & Modallar
  const [detailProduct, setDetailProduct] = useState<MagazaProduct | null>(null)
  const [scannerTarget, setScannerTarget] = useState<'global' | 'assign' | null>(null)
  const [labelProduct, setLabelProduct] = useState<MagazaProduct | null>(null)
  const [batchModalMode, setBatchModalMode] = useState<'mal_kabul' | 'sayim' | null>(null)
  const [showYearEndCount, setShowYearEndCount] = useState(false)
  const [yearEndDraftCount, setYearEndDraftCount] = useState(0)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(YEAR_END_SAYIM_DRAFT_KEY)
      if (!raw) {
        setYearEndDraftCount(0)
        return
      }
      const parsed = JSON.parse(raw)
      const cnt = parsed?.countedMap && typeof parsed.countedMap === 'object'
        ? Object.keys(parsed.countedMap).length
        : 0
      setYearEndDraftCount(cnt)
    } catch {
      setYearEndDraftCount(0)
    }
  }, [showYearEndCount])

  // Etiket Kuyruğu & Toplu Barkod Seçimi
  const [labelQueue, setLabelQueue] = useState<LabelQueueItem[]>([])
  const [showBulkLabelModal, setShowBulkLabelModal] = useState(false)
  const [selectedForBarcode, setSelectedForBarcode] = useState<string[]>([])
  const [batchGeneratingBarcodes, setBatchGeneratingBarcodes] = useState(false)
  const [inlineShelfEdit, setInlineShelfEdit] = useState<{ id: string; value: string } | null>(null)

  // Barkod Ekleme / Düzenleme Modalı
  const [assignProduct, setAssignProduct] = useState<MagazaProduct | null>(null)
  const [assignBarcodeValue, setAssignBarcodeValue] = useState('')
  const [assignShelfValue, setAssignShelfValue] = useState('')
  const [assignSaving, setAssignSaving] = useState(false)

  // Sayım Modalı
  const [sayimProduct, setSayimProduct] = useState<MagazaProduct | null>(null)
  const [sayimValue, setSayimValue] = useState('')
  const [sayimNote, setSayimNote] = useState('')
  const [stockBusyId, setStockBusyId] = useState<string | null>(null)

  // POS 2.0 Sepeti
  const [cart, setCart] = useState<PosCartItem[]>([])
  const [parkedCarts, setParkedCarts] = useState<ParkedCart[]>([])
  const [fiyatProfili, setFiyatProfili] = useState<FiyatProfili>('liste')
  const [selectedBayi, setSelectedBayi] = useState<MagazaBayi | null>(null)
  const [bayiQuery, setBayiQuery] = useState('')
  const [bayiResults, setBayiResults] = useState<MagazaBayi[]>([])
  const [showBayiDropdown, setShowBayiDropdown] = useState(false)

  const [odemeTipi, setOdemeTipi] = useState<OdemeTipi>('nakit')
  const [splitPayments, setSplitPayments] = useState<Record<TekilOdemeTipi, string>>({
    nakit: '',
    kart_pos: '',
    havale: '',
    cari: '',
  })
  const [posCariSirket, setPosCariSirket] = useState<'22' | 'AKDAGR'>('22')
  const [selectedPosCari, setSelectedPosCari] = useState<{
    cari_kodu: string
    unvan: string
    aktif_bakiye: number
    cep_telefonu?: string | null
    telefon1?: string | null
  } | null>(null)
  const [posCariQuery, setPosCariQuery] = useState('')
  const [posCariResults, setPosCariResults] = useState<
    Array<{
      cari_kodu: string
      unvan: string
      aktif_bakiye: number
      cep_telefonu?: string | null
      telefon1?: string | null
    }>
  >([])
  const [nakitAlinan, setNakitAlinan] = useState('')
  const [musteriAdi, setMusteriAdi] = useState('')
  const [musteriTelefon, setMusteriTelefon] = useState('')
  const [satisNotu, setSatisNotu] = useState('')
  const [indirimTl, setIndirimTl] = useState('')
  const [showCustomItemForm, setShowCustomItemForm] = useState(false)
  const [customAd, setCustomAd] = useState('')
  const [customAdet, setCustomAdet] = useState('1')
  const [customFiyat, setCustomFiyat] = useState('')
  const [showInstallmentsInPos, setShowInstallmentsInPos] = useState(false)
  const [completingSale, setCompletingSale] = useState(false)
  const [creatingProposal, setCreatingProposal] = useState(false)
  const [createdProposalModal, setCreatedProposalModal] = useState<{
    id: string
    teklifNo: string
    url: string
    musteriAdi: string
    toplamTl: number
    kalemler: Array<{ ad: string; adet: number; birim_fiyat: number; satir_toplam: number }>
  } | null>(null)

  // Fiş / Kısmi İade / Z-Raporu Modalları
  const [receiptModal, setReceiptModal] = useState<{
    sale: MagazaSatisRow
    sescimOrtakSayisi?: number
  } | null>(null)
  const [partialRefundSale, setPartialRefundSale] = useState<MagazaSatisRow | null>(null)
  const [showZReportModal, setShowZReportModal] = useState(false)

  // Geçmiş & Z-Raporu
  const [historySubTab, setHistorySubTab] = useState<'satislar' | 'hareketler' | 'kritik'>('satislar')
  const [dateRange, setDateRange] = useState<TarihAraligiPreset>('today')
  const [customFrom, setCustomFrom] = useState(() => new Date().toISOString().slice(0, 10))
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [historySearch, setHistorySearch] = useState('')
  const [historyOdemeFilter, setHistoryOdemeFilter] = useState('hepsi')
  const [sales, setSales] = useState<MagazaSatisRow[]>([])
  const [periodSummary, setPeriodSummary] = useState<ZReportSummary>(() => computeZReportSummary([]))
  const [todaySummary, setTodaySummary] = useState({
    total: 0,
    count: 0,
    nakit: 0,
    kart_pos: 0,
    havale: 0,
    cari: 0,
  })
  const [movements, setMovements] = useState<StokHareketRow[]>([])
  const [movementFilter, setMovementFilter] = useState('')
  const [criticalProducts, setCriticalProducts] = useState<MagazaProduct[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [cancellingSaleId, setCancellingSaleId] = useState<string | null>(null)

  // Toast Bildirim
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null)
  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message })
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev))
    }, 3600)
  }, [])

  // LocalStorage & Online/Offline Başlatma
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const savedPin = localStorage.getItem(PIN_STORAGE_KEY)
      if (savedPin && /^\d{4}$/.test(savedPin)) setStaffPin(savedPin)
      const savedSound = localStorage.getItem(SOUND_STORAGE_KEY)
      if (savedSound === '0') setSoundEnabled(false)
      const savedParked = localStorage.getItem(PARKED_CARTS_KEY)
      if (savedParked) {
        const parsed = JSON.parse(savedParked)
        if (Array.isArray(parsed)) setParkedCarts(parsed)
      }
    } catch {}

    setIsOnline(navigator.onLine)
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      localStorage.setItem(PARKED_CARTS_KEY, JSON.stringify(parkedCarts))
    } catch {}
  }, [parkedCarts])

  // Admin yetki kontrolü
  const verifySession = useCallback(
    async (session: Session | null) => {
      if (!session?.user) {
        setUser(null)
        setAccessToken(null)
        setAuthLoading(false)
        return
      }
      const { data, error } = await supabase
        .from('site_admins')
        .select('user_id')
        .eq('user_id', session.user.id)
        .maybeSingle()

      if (!error && data?.user_id) {
        setUser(session.user)
        setAccessToken(session.access_token)
        setAuthError(null)
      } else {
        await supabase.auth.signOut()
        setUser(null)
        setAccessToken(null)
        setAuthError('Bu hesap yönetici yetkisine sahip değildir.')
      }
      setAuthLoading(false)
    },
    [supabase]
  )

  useEffect(() => {
    supabase.auth
      .getSession()
      .then((res: { data?: { session?: Session | null } }) =>
        verifySession(res.data?.session ?? null)
      )
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event: AuthChangeEvent, session: Session | null) => {
      verifySession(session)
    })
    return () => subscription.unsubscribe()
  }, [supabase, verifySession])

  const authFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      let token = accessToken
      if (!token) {
        const { data } = await supabase.auth.getSession()
        token = data.session?.access_token ?? null
        if (token) setAccessToken(token)
      }
      return fetch(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init?.headers || {}),
        },
      })
    },
    [accessToken, supabase]
  )

  // Ürün arama
  const metaLoadedRef = useRef(false)
  const fetchProducts = useCallback(
    async (
      searchText: string,
      missingOnly: boolean,
      opts?: { includeMeta?: boolean; bayiId?: string | null }
    ) => {
      if (!user) return
      setLoadingProducts(true)
      try {
        const params = new URLSearchParams()
        if (searchText.trim()) params.set('q', searchText.trim())
        if (missingOnly) params.set('onlyMissingBarcode', '1')
        if (kategoriFilter) params.set('kategori', kategoriFilter)
        if (markaFilter) params.set('marka', markaFilter)
        if (stokFilter) params.set('stokDurumu', stokFilter)
        const targetBayiId = opts?.bayiId !== undefined ? opts.bayiId : selectedBayi?.id
        if (targetBayiId) params.set('bayi_id', targetBayiId)
        if (opts?.includeMeta || !metaLoadedRef.current) {
          params.set('includeMeta', '1')
        }
        params.set('limit', '50')

        const res = await authFetch(`/api/admin/magaza/ara?${params.toString()}`)
        const data = await res.json()
        if (!res.ok) {
          showToast('error', data.error || 'Ürünler yüklenemedi')
          return
        }
        setProducts(data.items || [])
        if (data.meta) {
          setMeta(data.meta)
          metaLoadedRef.current = true
        }
        if (data.kur) {
          setKurlar({
            usd: Number(data.kur.USD) || 48.4,
            eur: Number(data.kur.EUR) || 56.2,
          })
        }
        if (typeof data.sescimEnabled === 'boolean') {
          setSescimEnabled(data.sescimEnabled)
        }
        if (data.migrationRequired) setMigrationRequired(true)
      } catch {
        showToast('error', 'Sunucuya bağlanılamadı')
      } finally {
        setLoadingProducts(false)
      }
    },
    [user, authFetch, kategoriFilter, markaFilter, stokFilter, selectedBayi?.id, showToast]
  )

  // Satış, Z-Raporu ve stok hareketleri
  const fetchHistory = useCallback(async () => {
    if (!user) return
    setHistoryLoading(true)
    try {
      const sParams = new URLSearchParams()
      sParams.set('range', dateRange)
      sParams.set('limit', '300')
      if (dateRange === 'custom') {
        if (customFrom) sParams.set('from', customFrom)
        if (customTo) sParams.set('to', customTo)
      }
      if (historySearch.trim()) sParams.set('q', historySearch.trim())
      if (historyOdemeFilter && historyOdemeFilter !== 'hepsi') {
        sParams.set('odemeTipi', historyOdemeFilter)
      }

      const [salesRes, movRes] = await Promise.all([
        authFetch(`/api/admin/magaza/satis?${sParams.toString()}`),
        authFetch(`/api/admin/magaza/stok?limit=80${movementFilter ? `&kaynak=${movementFilter}` : ''}`),
      ])
      const salesData = await salesRes.json()
      const movData = await movRes.json()

      if (salesRes.ok) {
        setSales(salesData.items || [])
        if (salesData.summary) setPeriodSummary(salesData.summary)
        if (salesData.todaySummary) setTodaySummary(salesData.todaySummary)
        if (salesData.migrationRequired) setMigrationRequired(true)
        if (salesData.v2MigrationMissing) setV2MigrationMissing(true)
      }
      if (movRes.ok) {
        setMovements(movData.items || [])
        if (movData.migrationRequired) setMigrationRequired(true)
      }
    } catch {
      showToast('error', 'Geçmiş kayıtlar alınamadı')
    } finally {
      setHistoryLoading(false)
    }
  }, [
    user,
    authFetch,
    dateRange,
    customFrom,
    customTo,
    historySearch,
    historyOdemeFilter,
    movementFilter,
    showToast,
  ])

  const fetchCriticalStock = useCallback(async () => {
    if (!user) return
    try {
      const [critRes, outRes] = await Promise.all([
        authFetch('/api/admin/magaza/ara?stokDurumu=kritik&limit=60'),
        authFetch('/api/admin/magaza/ara?stokDurumu=tukendi&limit=40'),
      ])
      const critData = await critRes.json()
      const outData = await outRes.json()
      const combined: MagazaProduct[] = [...(critData.items || []), ...(outData.items || [])]
      const unique = Array.from(new Map(combined.map((p) => [p.id, p])).values())
      setCriticalProducts(unique)
    } catch {}
  }, [user, authFetch])

  // Debounce ürün araması
  const skipNextQueryFetchRef = useRef<string | null>(null)
  useEffect(() => {
    if (!user) return
    if (skipNextQueryFetchRef.current !== null && skipNextQueryFetchRef.current === query) {
      skipNextQueryFetchRef.current = null
      return
    }
    const timer = setTimeout(() => {
      fetchProducts(query, activeTab === 'barkod' ? onlyMissingBarcode : false)
    }, 220)
    return () => clearTimeout(timer)
  }, [user, query, onlyMissingBarcode, activeTab, kategoriFilter, markaFilter, stokFilter, selectedBayi?.id, fetchProducts])

  useEffect(() => {
    if (!user) return
    const timer = setTimeout(() => {
      fetchHistory()
    }, 200)
    return () => clearTimeout(timer)
  }, [user, fetchHistory])

  useEffect(() => {
    if (user && activeTab === 'gecmis' && historySubTab === 'kritik') {
      fetchCriticalStock()
    }
  }, [user, activeTab, historySubTab, fetchCriticalStock])

  // Bayi canlı arama
  useEffect(() => {
    if (!user || !showBayiDropdown) return
    const timer = setTimeout(async () => {
      try {
        const res = await authFetch(`/api/admin/magaza/bayiler?q=${encodeURIComponent(bayiQuery.trim())}&limit=12`)
        const data = await res.json()
        if (res.ok) setBayiResults(data.items || [])
      } catch {}
    }, 220)
    return () => clearTimeout(timer)
  }, [user, bayiQuery, showBayiDropdown, authFetch])

  // Fiyat profili değişince sepetteki katalog ürünlerinin birim fiyatını güncelle
  const applyPriceProfileToCart = useCallback((nextProfil: FiyatProfili) => {
    setFiyatProfili(nextProfil)
    setCart((prev) =>
      prev.map((item) => {
        if (item.isCustom || !item.product) return item
        const nextPrice = resolveProductPriceForProfile(item.product, nextProfil)
        return { ...item, birimFiyatTl: nextPrice }
      })
    )
  }, [])

  // POS sepetine ekle
  const addToCart = useCallback(
    (product: MagazaProduct) => {
      const unitPrice = resolveProductPriceForProfile(product, fiyatProfili)
      setCart((prev) => {
        const existing = prev.find((c) => c.key === product.id)
        if (existing) {
          return prev.map((c) => (c.key === product.id ? { ...c, adet: c.adet + 1 } : c))
        }
        return [
          ...prev,
          {
            key: product.id,
            isCustom: false,
            product,
            ad: product.ad,
            marka: product.marka,
            barkod: product.barkod,
            adet: 1,
            listeFiyatTl: Math.round(product.liste_fiyat_tl || unitPrice),
            birimFiyatTl: unitPrice,
            satirIndirimTip: 'tl',
            satirIndirimDeger: 0,
          },
        ]
      })
      if (soundEnabled) playPosBeep('scan')
      showToast('success', `${product.ad} sepete eklendi (${formatTl(unitPrice)})`)
    },
    [fiyatProfili, soundEnabled, showToast]
  )

  // Özel / Serbest kalem ekle
  const handleAddCustomItem = () => {
    const cleanAd = customAd.trim()
    const qty = Math.max(1, Math.trunc(Number(customAdet) || 1))
    const price = Math.max(0, Math.round(Number(customFiyat) || 0))
    if (!cleanAd) {
      showToast('error', 'Lütfen özel kalem / hizmet adını yazın.')
      return
    }
    const key = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    setCart((prev) => [
      ...prev,
      {
        key,
        isCustom: true,
        ad: cleanAd,
        marka: 'Özel / Hizmet',
        barkod: null,
        adet: qty,
        listeFiyatTl: price,
        birimFiyatTl: price,
        satirIndirimTip: 'tl',
        satirIndirimDeger: 0,
      },
    ])
    setCustomAd('')
    setCustomAdet('1')
    setCustomFiyat('')
    setShowCustomItemForm(false)
    if (soundEnabled) playPosBeep('scan')
    showToast('success', `Özel kalem eklendi: ${cleanAd}`)
  }

  // Sepet Beklet (Park) / Geri Yükle
  const handleParkCart = () => {
    if (cart.length === 0) return
    const label =
      musteriAdi.trim() ||
      selectedBayi?.firma_adi ||
      `Müşteri ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`
    const parked: ParkedCart = {
      id: `park-${Date.now()}`,
      etiket: label,
      createdAt: new Date().toISOString(),
      fiyatProfili,
      selectedBayi,
      musteriAdi,
      musteriTelefon,
      satisNotu,
      indirimTl,
      items: cart,
    }
    setParkedCarts((prev) => [parked, ...prev].slice(0, 8))
    setCart([])
    setMusteriAdi('')
    setMusteriTelefon('')
    setSatisNotu('')
    setIndirimTl('')
    setNakitAlinan('')
    setSelectedBayi(null)
    showToast('info', `"${label}" sepeti bekletmeye alındı.`)
  }

  const handleRestoreParkedCart = (parked: ParkedCart) => {
    if (cart.length > 0 && !window.confirm('Mevcut aktif sepetin üzerine bekletilen sepet yüklensin mi?')) {
      return
    }
    setCart(parked.items)
    setFiyatProfili(parked.fiyatProfili)
    setSelectedBayi(parked.selectedBayi)
    setMusteriAdi(parked.musteriAdi)
    setMusteriTelefon(parked.musteriTelefon)
    setSatisNotu(parked.satisNotu)
    setIndirimTl(parked.indirimTl)
    setParkedCarts((prev) => prev.filter((p) => p.id !== parked.id))
    showToast('success', `"${parked.etiket}" sepeti geri çağrıldı.`)
  }

  // Etiket kuyruğuna ekle
  const addToLabelQueue = useCallback(
    (product: MagazaProduct) => {
      if (!product.barkod) {
        showToast('info', 'Önce bu ürüne barkod tanımlayın.')
        return
      }
      setLabelQueue((prev) => {
        const exists = prev.find((q) => q.product.id === product.id)
        if (exists) {
          return prev.map((q) =>
            q.product.id === product.id ? { ...q, copies: Math.min(50, q.copies + 1) } : q
          )
        }
        return [...prev, { product, copies: 1 }]
      })
      showToast('success', `Etiket kuyruğuna eklendi: ${product.ad}`)
    },
    [showToast]
  )

  // Barkod okutulduğunda (Kamera veya El Okuyucu)
  const handleBarcodeScanned = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim()
      if (!code) return

      if (scannerTarget === 'assign' && assignProduct) {
        setAssignBarcodeValue(code)
        setScannerTarget(null)
        if (soundEnabled) playPosBeep('scan')
        showToast('info', `Barkod yakalandı: ${code}`)
        return
      }

      setScannerTarget(null)
      skipNextQueryFetchRef.current = code
      setQuery(code)

      try {
        const res = await authFetch(`/api/admin/magaza/ara?q=${encodeURIComponent(code)}&limit=10`)
        const data = await res.json()
        if (!res.ok) {
          if (soundEnabled) playPosBeep('error')
          showToast('error', data?.error || `Barkod sorgulanamadı (${res.status})`)
          return
        }

        const list: MagazaProduct[] = data.items || []
        setProducts(list)

        if (data.exactBarcodeMatch && list.length === 1) {
          const matched = list[0]
          if (activeTab === 'pos' && !musteriModu) {
            addToCart(matched)
            setQuery('')
          } else {
            if (soundEnabled) playPosBeep('scan')
            setDetailProduct(matched)
            showToast('success', `Bulundu: ${matched.ad} (Stok: ${matched.stok_adedi ?? 0})`)
          }
        } else if (list.length === 0) {
          if (soundEnabled) playPosBeep('error')
          showToast('info', `"${code}" barkodu henüz bir ürüne atanmamış. Barkod sekmesinden atayabilirsiniz.`)
        } else {
          if (soundEnabled) playPosBeep('scan')
          showToast('success', `"${code}" için ${list.length} ürün bulundu`)
        }
      } catch {
        if (soundEnabled) playPosBeep('error')
        showToast('error', 'Barkod sorgulanırken bağlantı hatası oluştu')
      }
    },
    [scannerTarget, assignProduct, authFetch, activeTab, musteriModu, addToCart, soundEnabled, showToast]
  )

  // Global USB/Bluetooth HID El Barkod Okuyucu Dinleyicisi
  useEffect(() => {
    if (!user || batchModalMode || showYearEndCount) return
    let buffer = ''
    let lastTime = 0

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      const isIgnored =
        tag === 'textarea' ||
        tag === 'select' ||
        (tag === 'input' && (target as HTMLInputElement).dataset.hidIgnore === '1')

      if (isIgnored) return

      const now = Date.now()
      if (now - lastTime > 80) {
        buffer = ''
      }
      lastTime = now

      if (e.key === 'Enter') {
        if (buffer.length >= 4) {
          e.preventDefault()
          const scanned = buffer
          buffer = ''
          handleBarcodeScanned(scanned)
        } else {
          buffer = ''
        }
        return
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [user, batchModalMode, showYearEndCount, handleBarcodeScanned])

  // Hızlı stok artır/azalt/sayım
  const handleQuickStock = async (
    product: MagazaProduct,
    islem: 'ekle' | 'cikar' | 'sayim',
    adet: number,
    aciklama?: string
  ) => {
    setStockBusyId(product.id)
    try {
      const res = await authFetch('/api/admin/magaza/stok', {
        method: 'POST',
        body: JSON.stringify({
          urun_id: product.id,
          islem,
          adet,
          aciklama,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (soundEnabled) playPosBeep('error')
        showToast('error', data.error || 'Stok güncellenemedi')
        return
      }

      const newQty = Number(data.yeniStok ?? data.yeni_stok ?? product.stok_adedi)
      const oldQty = Number(data.eskiStok ?? data.eski_stok ?? product.stok_adedi)

      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id
            ? { ...p, stok_adedi: newQty, stok_durumu: newQty > 0 ? 'stokta' : 'tukendi' }
            : p
        )
      )
      setDetailProduct((prev) =>
        prev && prev.id === product.id
          ? { ...prev, stok_adedi: newQty, stok_durumu: newQty > 0 ? 'stokta' : 'tukendi' }
          : prev
      )

      const sescimText =
        data.sescimMode === 'ortak'
          ? ' • Sescim ortak stoğu senkronlandı'
          : data.sescimMode === 'ozel'
            ? ' • Sescim özel stoğu korundu'
            : ''

      if (soundEnabled) playPosBeep('ok')
      showToast('success', `${product.ad}: ${oldQty} → ${newQty} adet${sescimText}`)
      fetchHistory()
    } catch {
      if (soundEnabled) playPosBeep('error')
      showToast('error', 'Stok güncelleme sırasında bağlantı hatası')
    } finally {
      setStockBusyId(null)
    }
  }

  // Barkod kaydet / otomatik üret / satır içi raf kaydet
  const handleSaveBarcode = async (autoGenerate: boolean) => {
    if (!assignProduct) return
    setAssignSaving(true)
    try {
      const res = await authFetch('/api/admin/magaza/barkod', {
        method: 'POST',
        body: JSON.stringify({
          urun_id: assignProduct.id,
          barkod: autoGenerate ? undefined : assignBarcodeValue.trim(),
          autoGenerate,
          raf_kodu: assignShelfValue.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (soundEnabled) playPosBeep('error')
        showToast('error', data.error || 'Barkod kaydedilemedi')
        return
      }

      const updated: MagazaProduct = {
        ...assignProduct,
        barkod: data.barkod,
        raf_kodu: data.urun?.raf_kodu ?? assignProduct.raf_kodu,
      }

      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setDetailProduct((prev) => (prev && prev.id === updated.id ? updated : prev))
      setAssignProduct(null)
      setAssignBarcodeValue('')
      setAssignShelfValue('')
      if (soundEnabled) playPosBeep('ok')
      showToast('success', `Barkod atandı: ${data.barkod}`)

      if (autoGenerate) {
        setLabelProduct(updated)
      }
    } catch {
      showToast('error', 'Barkod kaydedilirken hata oluştu')
    } finally {
      setAssignSaving(false)
    }
  }

  const handleInlineShelfSave = async (product: MagazaProduct, newShelf: string) => {
    try {
      const res = await authFetch('/api/admin/magaza/barkod', {
        method: 'POST',
        body: JSON.stringify({
          urun_id: product.id,
          raf_kodu: newShelf.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast('error', data.error || 'Raf kodu kaydedilemedi')
        return
      }
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, raf_kodu: data.urun?.raf_kodu ?? null } : p))
      )
      setInlineShelfEdit(null)
      showToast('success', `Raf güncellendi: ${newShelf.trim() || 'Temizlendi'}`)
    } catch {
      showToast('error', 'Bağlantı hatası')
    }
  }

  const handleBatchGenerateBarcodes = async () => {
    if (selectedForBarcode.length === 0) return
    setBatchGeneratingBarcodes(true)
    try {
      const res = await authFetch('/api/admin/magaza/barkod', {
        method: 'POST',
        body: JSON.stringify({
          action: 'batch_generate',
          urun_ids: selectedForBarcode,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast('error', data.error || 'Toplu barkod üretilemedi')
        return
      }
      const generatedMap = new Map<string, string>()
      for (const item of data.items || []) {
        generatedMap.set(item.id, item.barkod)
      }
      setProducts((prev) =>
        prev.map((p) => (generatedMap.has(p.id) ? { ...p, barkod: generatedMap.get(p.id)! } : p))
      )
      setSelectedForBarcode([])
      if (soundEnabled) playPosBeep('ok')
      showToast('success', `${data.count || generatedMap.size} ürüne otomatik AKD barkodu atandı!`)
      fetchProducts(query, onlyMissingBarcode, { includeMeta: true })
    } catch {
      showToast('error', 'Sunucu hatası')
    } finally {
      setBatchGeneratingBarcodes(false)
    }
  }

  // POS toplamları
  const posTotals = useMemo(
    () => calculateCartTotals(cart, Number(indirimTl) || 0),
    [cart, indirimTl]
  )

  const splitPartsList: OdemeParca[] = useMemo(
    () =>
      (['nakit', 'kart_pos', 'havale', 'cari'] as TekilOdemeTipi[]).map((tip) => ({
        tip,
        tutar: Math.max(0, Math.round(Number(splitPayments[tip]) || 0)),
      })),
    [splitPayments]
  )

  const splitValidation = useMemo(
    () => validateSplitPayments(posTotals.genelToplam, splitPartsList),
    [posTotals.genelToplam, splitPartsList]
  )

  const cashDueAmount = useMemo(() => {
    if (odemeTipi === 'nakit') return posTotals.genelToplam
    if (odemeTipi === 'karma') return Math.max(0, Math.round(Number(splitPayments.nakit) || 0))
    return 0
  }, [odemeTipi, posTotals.genelToplam, splitPayments.nakit])

  const cashChangeInfo = useMemo(
    () => calculateCashChange(cashDueAmount, Number(nakitAlinan) || 0),
    [cashDueAmount, nakitAlinan]
  )

  const posInstallments = useMemo(
    () => calculateInstallmentTable(posTotals.genelToplam),
    [posTotals.genelToplam]
  )

  // POS Akdağ Cari Arama (Veresiye / Parçalı Cari ödemesi için)
  useEffect(() => {
    const needsCari = odemeTipi === 'cari' || (odemeTipi === 'karma' && Number(splitPayments.cari) > 0)
    if (!needsCari || posCariQuery.trim().length < 2) {
      setPosCariResults([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const res = await authFetch(
          `/api/admin/cari?sirket=${encodeURIComponent(posCariSirket)}&durum=hepsi&q=${encodeURIComponent(posCariQuery.trim())}&pageSize=8`
        )
        const json = await res.json()
        if (res.ok) setPosCariResults(json.items || [])
      } catch {}
    }, 240)
    return () => clearTimeout(t)
  }, [odemeTipi, splitPayments.cari, posCariQuery, posCariSirket, authFetch])

  // Satışı Tamamla
  const handleCompleteSale = async () => {
    if (cart.length === 0) return
    if (odemeTipi === 'karma' && !splitValidation.valid) {
      if (soundEnabled) playPosBeep('error')
      showToast('error', splitValidation.error || 'Parçalı ödeme tutarları genel toplamla eşleşmiyor.')
      return
    }
    if (cashDueAmount > 0 && nakitAlinan && !cashChangeInfo.valid) {
      if (soundEnabled) playPosBeep('error')
      showToast('error', `Alınan nakit tutar ${formatTl(cashChangeInfo.missing)} eksik.`)
      return
    }

    setCompletingSale(true)
    try {
      const payloadKalemler = cart.map((c) => {
        const line = calculateCartLine(c)
        return {
          urun_id: c.isCustom ? null : c.product?.id || null,
          is_custom: c.isCustom,
          ad: c.ad,
          barkod: c.barkod || null,
          adet: c.adet,
          liste_fiyat: c.listeFiyatTl,
          birim_fiyat: c.birimFiyatTl,
          satir_iskonto: line.satirIskonto,
        }
      })

      const hasCariPayment =
        odemeTipi === 'cari' || (odemeTipi === 'karma' && Number(splitPayments.cari) > 0)
      const res = await authFetch('/api/admin/magaza/satis', {
        method: 'POST',
        body: JSON.stringify({
          kalemler: payloadKalemler,
          odeme_tipi: odemeTipi,
          odeme_detay: odemeTipi === 'karma' ? splitValidation.cleanParts : undefined,
          nakit_alinan: cashDueAmount > 0 && nakitAlinan ? Number(nakitAlinan) : null,
          iskonto: posTotals.genelIskonto,
          musteri_adi: musteriAdi.trim() || (hasCariPayment ? selectedPosCari?.unvan : undefined) || selectedBayi?.firma_adi || undefined,
          musteri_telefon:
            musteriTelefon.trim() ||
            (hasCariPayment ? selectedPosCari?.cep_telefonu || selectedPosCari?.telefon1 : undefined) ||
            selectedBayi?.telefon ||
            undefined,
          bayi_id: selectedBayi?.id || null,
          cari_kodu: hasCariPayment && selectedPosCari ? selectedPosCari.cari_kodu : undefined,
          cari_sirket_kodu: hasCariPayment && selectedPosCari ? posCariSirket : undefined,
          fiyat_profili: fiyatProfili,
          notlar: satisNotu.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (soundEnabled) playPosBeep('error')
        showToast('error', data.error || 'Satış tamamlanamadı')
        return
      }

      const sescimOrtakSayisi = (data.syncResults || []).filter(
        (u: { sescimMode?: string }) => u.sescimMode === 'ortak'
      ).length

      if (soundEnabled) playPosBeep('ok')
      setReceiptModal({
        sale: data.satis as MagazaSatisRow,
        sescimOrtakSayisi,
      })

      setCart([])
      setIndirimTl('')
      setMusteriAdi('')
      setMusteriTelefon('')
      setSatisNotu('')
      setNakitAlinan('')
      setSelectedBayi(null)
      setSelectedPosCari(null)
      setPosCariQuery('')
      setPosCariResults([])
      setSplitPayments({ nakit: '', kart_pos: '', havale: '', cari: '' })
      showToast(
        'success',
        data.cariSync?.synced
          ? `Satış tamamlandı: ${data.satis?.satis_no || ''} · "${data.cariSync.cari_unvan}" carisine işlendi`
          : `Satış tamamlandı: ${data.satis?.satis_no || ''}`
      )
      fetchProducts(query, false, { includeMeta: true, bayiId: null })
      fetchHistory()
    } catch {
      if (soundEnabled) playPosBeep('error')
      showToast('error', 'Satış işlemi sırasında hata oluştu')
    } finally {
      setCompletingSale(false)
    }
  }

  // Sepeti Resmi Akdağ Teklifine Çevir
  const handleConvertCartToProposal = async () => {
    if (cart.length === 0) return
    const targetCustomer =
      musteriAdi.trim() ||
      selectedBayi?.firma_adi ||
      window.prompt('Teklif hazırlanacak Müşteri / Kurum adını giriniz:')?.trim() ||
      ''
    if (!targetCustomer) return

    setCreatingProposal(true)
    try {
      const teklifNo = `AK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
      const proposalItems = cart.map((c) => {
        const line = calculateCartLine(c)
        return {
          id: c.product?.id || c.key,
          ad: c.ad,
          marka: c.marka || 'Akdağ',
          kod: c.product?.model_kodu || c.barkod || '-',
          slug: c.product?.slug || '',
          gorsel: c.product?.fotograflar?.[0] || '',
          miktar: c.adet,
          fiyat_doviz: line.efektifBirimFiyat,
          para_birimi: 'TRY',
          tutar_tl: line.netSatirToplam,
        }
      })

      const res = await authFetch('/api/admin/teklifler', {
        method: 'POST',
        body: JSON.stringify({
          isNewVersion: true,
          currentProposalId: null,
          payload: {
            teklif_no: teklifNo,
            musteri_adi: targetCustomer,
            tarih: new Date().toISOString().split('T')[0],
            ozel_not: satisNotu.trim() || 'Mağaza tablet asistanından oluşturuldu.',
            urunler: proposalItems,
            ara_toplam: posTotals.kdvHaric,
            kdv: posTotals.kdvTutari,
            genel_toplam: posTotals.genelToplam,
            kur_usd: kurlar.usd,
            kur_eur: kurlar.eur,
          },
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.data?.id) {
        showToast('error', data?.error || 'Teklif oluşturulamadı.')
        return
      }

      const url = `${window.location.origin}/teklif/${data.data.id}`
      if (soundEnabled) playPosBeep('ok')
      setCreatedProposalModal({
        id: data.data.id,
        teklifNo: data.data.teklif_no || teklifNo,
        url,
        musteriAdi: targetCustomer,
        toplamTl: posTotals.genelToplam,
        kalemler: cart.map((c) => {
          const l = calculateCartLine(c)
          return { ad: c.ad, adet: c.adet, birim_fiyat: l.efektifBirimFiyat, satir_toplam: l.netSatirToplam }
        }),
      })
      showToast('success', `Resmi teklif oluşturuldu: ${data.data.teklif_no || teklifNo}`)
    } catch {
      showToast('error', 'Teklif kaydedilirken hata oluştu.')
    } finally {
      setCreatingProposal(false)
    }
  }

  // Tam Satış İptali
  const handleCancelSale = async (sale: MagazaSatisRow) => {
    if (!window.confirm(`${sale.satis_no} numaralı satışı tamamen iptal edip kalan ürünleri stoğa iade etmek istiyor musunuz?`)) {
      return
    }
    setCancellingSaleId(sale.id)
    try {
      const res = await authFetch('/api/admin/magaza/satis', {
        method: 'PATCH',
        body: JSON.stringify({ id: sale.id, durum: 'iptal' }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast('error', data.error || 'Satış iptal edilemedi')
        return
      }
      if (soundEnabled) playPosBeep('ok')
      showToast('success', `${sale.satis_no} iptal edildi ve stoklar geri yüklendi`)
      fetchHistory()
      fetchProducts(query, false)
    } catch {
      showToast('error', 'İptal işlemi başarısız')
    } finally {
      setCancellingSaleId(null)
    }
  }

  // Müşteri Modu Geçişi (Çıkışta PIN Kilidi!)
  const handleToggleMusteriModu = () => {
    if (!musteriModu) {
      setMusteriModu(true)
      setActiveTab('sorgu')
      setDetailProduct(null)
      showToast('info', 'Müşteri Modu aktif — bayi fiyatları, ciro ve kasa sekmeleri kilitlendi.')
    } else {
      setPinModal('unlock')
    }
  }

  const toggleSound = () => {
    const next = !soundEnabled
    setSoundEnabled(next)
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0')
    } catch {}
    if (next) playPosBeep('scan')
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/15 border-t-brand-red rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0A0A0A] p-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <h1 className="font-display font-black text-2xl uppercase text-white tracking-widest">
              Mağaza Asistanı Girişi
            </h1>
            <p className="text-white/50 text-sm mt-1">Devam etmek için yönetici hesabınızla giriş yapın.</p>
          </div>
          <div className="bg-[#141414] border border-white/10 rounded-xl p-6 shadow-sm">
            {authError && (
              <div className="mb-4 p-3 rounded-lg bg-red-500/15 border border-red-500/30 text-red-500 text-xs font-medium">
                {authError}
              </div>
            )}
            <AdminLoginForm onSuccess={() => {}} />
          </div>
        </div>
      </div>
    )
  }

  const totalLabelQueueCount = labelQueue.reduce((s, q) => s + q.copies, 0)
  const hasActiveFilters = Boolean(kategoriFilter || markaFilter || stokFilter)

  return (
    <div className="magaza-root min-h-screen bg-[#0A0A0A] text-white pb-24">
      {/* Çevrimdışı Uyarısı */}
      {!isOnline && (
        <div className="bg-amber-600 text-white text-xs font-display font-bold uppercase tracking-wider px-4 py-2 flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4" />
          İnternet bağlantısı koptu! Satış ve stok işlemleri için bağlantıyı kontrol edin.
        </div>
      )}

      {/* Üst Sabit Bar */}
      <header className="sticky top-0 z-30 bg-[#0F0F0F]/95 backdrop-blur-md border-b border-white/10 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {!musteriModu && (
              <Link
                href="/admin"
                className="p-2.5 rounded-lg bg-[#181818] hover:bg-white/5 border border-white/10 text-white/70 hover:text-white transition-colors"
                title="Admin Paneline Dön"
              >
                <ArrowLeft className="w-5 h-5" />
              </Link>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-brand-red shrink-0" />
                <h1 className="font-display font-black text-base sm:text-xl uppercase tracking-wider text-white">
                  {musteriModu ? 'Akdağ Elektronik Showroom' : 'Akdağ Mağaza POS v2'}
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-white/55 font-mono mt-0.5">
                <span>USD: {kurlar.usd.toFixed(2)}₺</span>
                <span>EUR: {kurlar.eur.toFixed(2)}₺</span>
                {/* KRİTİK GÜVENLİK: Günlük ciro Müşteri Modunda KESİNLİKLE gizlenir */}
                {!musteriModu && (
                  <span className="text-emerald-600 font-semibold">
                    • Bugün Net: {formatTl(todaySummary.total)} ({todaySummary.count} satış)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!musteriModu && <PwaInstallButton label="Uygulamayı İndir" appName="Akdağ Mağaza" />}

            {/* Sesli Bip Aç/Kapat */}
            {!musteriModu && (
              <button
                type="button"
                onClick={toggleSound}
                className={`p-2.5 rounded-lg border transition-colors ${
                  soundEnabled
                    ? 'bg-[#181818] border-white/15 text-emerald-500'
                    : 'bg-[#181818] border-white/10 text-white/40'
                }`}
                title={soundEnabled ? 'Barkod bip sesi açık' : 'Barkod bip sesi kapalı'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            )}

            {/* PIN Değiştir (Personel modunda) */}
            {!musteriModu && (
              <button
                type="button"
                onClick={() => setPinModal('change')}
                className="p-2.5 rounded-lg bg-[#181818] border border-white/15 text-white/65 hover:text-white transition-colors"
                title="Müşteri Modu çıkış PIN kodunu değiştir"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}

            {/* Kilitli Müşteri Modu / Personel Modu */}
            <button
              type="button"
              onClick={handleToggleMusteriModu}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-display font-bold uppercase tracking-wider border transition-all ${
                musteriModu
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                  : 'bg-[#181818] border-white/15 text-white/80 hover:border-brand-red/50'
              }`}
              title={
                musteriModu
                  ? 'Personel moduna dönmek için PIN gerekir'
                  : 'Müşteri Moduna geç (bayi fiyatları, kasa ve personel sekmeleri kilitlenir)'
              }
            >
              {musteriModu ? <Lock className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{musteriModu ? 'Müşteri Modu (Kilitli)' : 'Müşteri Modu'}</span>
            </button>

            {/* Hızlı Kamera Okut */}
            <button
              type="button"
              onClick={() => setScannerTarget('global')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider transition-colors shadow-sm"
            >
              <Camera className="w-4 h-4" />
              <span>Barkod Okut</span>
            </button>
          </div>
        </div>

        {/* Sekmeler — Müşteri Modunda yalnızca Showroom (Fiyat & Stok) görünür */}
        {!musteriModu && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-3 flex items-center gap-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('sorgu')}
              className={`flex-1 min-w-[135px] flex items-center justify-center gap-2 py-3 px-4 rounded-lg text-xs sm:text-sm font-display font-bold uppercase tracking-wider border transition-colors ${
                activeTab === 'sorgu'
                  ? 'bg-brand-red border-brand-red text-white shadow-sm'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white hover:border-white/20'
              }`}
            >
              <Search className="w-4 h-4" />
              Fiyat &amp; Stok
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className={`flex-1 min-w-[135px] flex items-center justify-center gap-2 py-3 px-4 rounded-lg text-xs sm:text-sm font-display font-bold uppercase tracking-wider border transition-colors ${
                activeTab === 'pos'
                  ? 'bg-brand-red border-brand-red text-white shadow-sm'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white hover:border-white/20'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
              Hızlı Satış
              {cart.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded-full bg-white text-brand-red font-black">
                  {cart.reduce((s, i) => s + i.adet, 0)}
                </span>
              )}
              {parkedCarts.length > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-500 text-black font-black" title="Bekletilen sepet">
                  {parkedCarts.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('barkod')
                setOnlyMissingBarcode(true)
              }}
              className={`flex-1 min-w-[135px] flex items-center justify-center gap-2 py-3 px-4 rounded-lg text-xs sm:text-sm font-display font-bold uppercase tracking-wider border transition-colors ${
                activeTab === 'barkod'
                  ? 'bg-brand-red border-brand-red text-white shadow-sm'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white hover:border-white/20'
              }`}
            >
              <Barcode className="w-4 h-4" />
              Depo &amp; Barkod
              {totalLabelQueueCount > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded-full bg-emerald-500 text-white font-black">
                  {totalLabelQueueCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('gecmis')
                fetchHistory()
              }}
              className={`flex-1 min-w-[135px] flex items-center justify-center gap-2 py-3 px-4 rounded-lg text-xs sm:text-sm font-display font-bold uppercase tracking-wider border transition-colors ${
                activeTab === 'gecmis'
                  ? 'bg-brand-red border-brand-red text-white shadow-sm'
                  : 'bg-[#181818] border-white/10 text-white/70 hover:text-white hover:border-white/20'
              }`}
            >
              <History className="w-4 h-4" />
              Kasa &amp; Geçmiş
            </button>
          </div>
        )}
      </header>

      {/* Toast Bildirim */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[130] max-w-md px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-emerald-600 border-emerald-500 text-white'
              : toast.type === 'error'
                ? 'bg-brand-red border-red-500 text-white'
                : 'bg-[#141414] border-white/20 text-white'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-4">
        {/* SQL Migration Bilgilendirmeleri */}
        {migrationRequired && (
          <div className="bg-[#141414] border border-white/10 border-l-4 border-l-amber-500 rounded-xl p-4 flex items-start gap-3 shadow-sm">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-white/80 leading-relaxed">
              <strong className="text-white block mb-0.5 font-display uppercase tracking-wide">
                Temel Kurulum Bekleniyor
              </strong>
              <code className="bg-[#181818] border border-white/10 px-1.5 py-0.5 rounded font-mono text-brand-red font-semibold">
                barcode-pos-sync-migration.sql
              </code>{' '}
              dosyasını Akdağ Supabase SQL Editor&apos;de çalıştırmanız gerekir.
            </div>
          </div>
        )}

        {!migrationRequired && v2MigrationMissing && !musteriModu && (
          <div className="bg-[#141414] border border-white/10 border-l-4 border-l-sky-500 rounded-xl p-3.5 flex items-start justify-between gap-3 shadow-sm">
            <div className="text-xs text-white/80 leading-relaxed">
              <strong className="text-white font-display uppercase tracking-wide mr-1.5">
                POS v2 Ek Kolonları (Opsiyonel):
              </strong>
              Parçalı ödeme detayları, müşteri telefonu ve kısmi ürün iadesi için{' '}
              <code className="bg-[#181818] border border-white/10 px-1.5 py-0.5 rounded font-mono text-sky-400 font-semibold">
                magaza-pos-v2-migration.sql
              </code>{' '}
              dosyasını Supabase SQL Editor&apos;de çalıştırın (eski verileriniz silinmez).
            </div>
            <button
              type="button"
              onClick={() => setV2MigrationMissing(false)}
              className="text-white/40 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Ortak Arama & Akıllı Filtre Çubuğu */}
        {activeTab !== 'gecmis' && (
          <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 space-y-3 shadow-sm">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-5 h-5 text-brand-red absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ürün adı, marka, model, raf kodu veya barkod yazın / okutun..."
                  className="input-dark rounded-lg pl-11 pr-10 py-3 text-sm sm:text-base"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-white/40 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {activeTab === 'barkod' && (
                <button
                  type="button"
                  onClick={() => setOnlyMissingBarcode((prev) => !prev)}
                  className={`px-4 py-3 rounded-lg text-xs font-display font-bold uppercase tracking-wider border transition-colors whitespace-nowrap ${
                    onlyMissingBarcode
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-500'
                      : 'bg-[#181818] border-white/15 text-white/75 hover:text-white'
                  }`}
                >
                  {onlyMissingBarcode
                    ? `✓ Sadece Barkodsuzlar${meta ? ` (${meta.missingBarcodeCount})` : ''}`
                    : 'Tüm Ürünler'}
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  fetchProducts(query, activeTab === 'barkod' ? onlyMissingBarcode : false, {
                    includeMeta: true,
                  })
                }
                className="px-4 py-3 rounded-lg bg-[#181818] hover:bg-white/5 border border-white/15 text-white/80 flex items-center justify-center gap-2 text-xs font-display font-bold uppercase tracking-wider"
              >
                <RefreshCw className={`w-4 h-4 ${loadingProducts ? 'animate-spin' : ''}`} />
                Yenile
              </button>
            </div>

            {/* Hızlı Filtre Çipleri (Kategori, Marka, Stok Durumu) */}
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/5">
              {(
                [
                  { id: '' as StokFilter, label: 'Tümü' },
                  { id: 'stokta' as StokFilter, label: 'Stokta' },
                  ...(!musteriModu
                    ? [
                        {
                          id: 'kritik' as StokFilter,
                          label: `Kritik (≤5)${meta ? ` (${meta.criticalCount})` : ''}`,
                        },
                        {
                          id: 'tukendi' as StokFilter,
                          label: `Tükenen${meta ? ` (${meta.outOfStockCount})` : ''}`,
                        },
                      ]
                    : []),
                ] as Array<{ id: StokFilter; label: string }>
              ).map((chip) => (
                <button
                  key={chip.id || 'all'}
                  type="button"
                  onClick={() => setStokFilter(chip.id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-display font-bold uppercase tracking-wider border transition-colors ${
                    stokFilter === chip.id
                      ? 'bg-brand-red border-brand-red text-white'
                      : 'bg-[#181818] border-white/10 text-white/65 hover:text-white'
                  }`}
                >
                  {chip.label}
                </button>
              ))}

              {meta && meta.kategoriler.length > 0 && (
                <select
                  value={kategoriFilter}
                  onChange={(e) => setKategoriFilter(e.target.value)}
                  className="input-dark rounded-lg w-auto px-2.5 py-1.5 text-xs"
                >
                  <option value="">Tüm Kategoriler</option>
                  {meta.kategoriler.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              )}

              {meta && meta.markalar.length > 0 && (
                <select
                  value={markaFilter}
                  onChange={(e) => setMarkaFilter(e.target.value)}
                  className="input-dark rounded-lg w-auto px-2.5 py-1.5 text-xs"
                >
                  <option value="">Tüm Markalar</option>
                  {meta.markalar.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setKategoriFilter('')
                    setMarkaFilter('')
                    setStokFilter('')
                  }}
                  className="text-xs text-brand-red hover:underline font-semibold px-2"
                >
                  Filtreleri Temizle
                </button>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 1: FİYAT & STOK (SHOWROOM)
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'sorgu' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {loadingProducts && products.length === 0 ? (
              <div className="col-span-full py-16 text-center text-white/50 text-sm bg-[#141414] border border-white/10 rounded-xl">
                Ürünler yükleniyor...
              </div>
            ) : products.length === 0 ? (
              <div className="col-span-full py-16 text-center text-white/50 text-sm bg-[#141414] border border-white/10 rounded-xl">
                Eşleşen ürün bulunamadı.
              </div>
            ) : (
              products.map((p) => {
                const thumb = p.fotograflar?.[0] || null
                const sescimMode = p.sescim?.mode || 'ortak'
                return (
                  <div
                    key={p.id}
                    className="bg-[#141414] border border-white/10 hover:border-brand-red/40 rounded-xl transition-all p-4 flex flex-col justify-between gap-3.5 shadow-sm"
                  >
                    {/* Tıklanabilir Showroom Başlık Alanı */}
                    <div
                      onClick={() => setDetailProduct(p)}
                      className="flex gap-3.5 cursor-pointer group"
                    >
                      <div className="w-20 h-20 bg-white border border-black/10 rounded-lg shrink-0 flex items-center justify-center overflow-hidden p-1">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={p.ad}
                            className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <Package className="w-8 h-8 text-slate-300" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-display font-bold uppercase tracking-wider text-brand-red truncate">
                            {p.marka || 'Akdağ'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
                              (p.stok_adedi ?? 0) > 0
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600'
                                : 'bg-red-500/15 border-red-500/35 text-red-500'
                            }`}
                          >
                            {musteriModu
                              ? (p.stok_adedi ?? 0) > 0
                                ? 'Stokta'
                                : 'Sorunuz'
                              : `Stok: ${p.stok_adedi ?? 0}`}
                          </span>
                        </div>

                        <h3 className="text-sm font-semibold text-white group-hover:text-brand-red transition-colors leading-snug mt-1 line-clamp-2">
                          {p.ad}
                        </h3>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                          {p.barkod ? (
                            <span className="font-mono px-1.5 py-0.5 rounded bg-[#181818] text-white/80 border border-white/10">
                              {p.barkod}
                            </span>
                          ) : !musteriModu ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 border border-amber-500/35 font-semibold">
                              Barkodsuz
                            </span>
                          ) : null}
                          {!musteriModu && p.raf_kodu && (
                            <span className="font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 border border-sky-500/30 font-semibold">
                              RAF: {p.raf_kodu}
                            </span>
                          )}
                          {!musteriModu && sescimEnabled && (
                            <span
                              className={`px-1.5 py-0.5 rounded border font-semibold ${
                                sescimMode === 'ozel'
                                  ? 'bg-amber-500/15 text-amber-600 border-amber-500/35'
                                  : 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                              }`}
                            >
                              {sescimMode === 'ozel'
                                ? `Sescim Özel (${p.sescim?.sescim_stok ?? 0})`
                                : 'Sescim Ortak'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Fiyat Kutusu: Liste + Bayi (+ opsiyonel Sescim) */}
                    <div
                      onClick={() => setDetailProduct(p)}
                      className="bg-[#181818] border border-white/10 rounded-lg px-3.5 py-2.5 space-y-2 cursor-pointer"
                    >
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">
                            Liste Fiyatı
                          </div>
                          <div className="font-display font-black text-xl text-white">
                            {p.liste_fiyat_tl ? formatTl(p.liste_fiyat_tl) : 'Fiyat Sorunuz'}
                          </div>
                          {p.para_birimi !== 'TRY' && p.fiyat ? (
                            <div className="text-[11px] font-mono text-white/50">
                              {p.fiyat} {p.para_birimi}
                            </div>
                          ) : null}
                        </div>

                        {!musteriModu ? (
                          <div className="flex flex-col items-end gap-1 text-right">
                            {p.bayi_fiyat_tl && p.bayi_fiyat_tl > 0 ? (
                              <div>
                                <div>
                                  <span className="text-[9px] uppercase tracking-wider text-amber-500 font-bold mr-1.5">
                                    Bayi:
                                  </span>
                                  <span className="font-mono font-bold text-sm text-amber-500">
                                    {formatTl(p.bayi_fiyat_tl)}
                                  </span>
                                </div>
                                {p.bayi_fiyati && p.bayi_para_birimi && p.bayi_para_birimi !== 'TRY' ? (
                                  <div className="text-[10px] font-mono text-amber-400/75">
                                    {p.bayi_fiyati} {p.bayi_para_birimi}
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                            {sescimEnabled && p.sescim?.sescim_fiyat_tl && p.sescim.sescim_fiyat_tl > 0 ? (
                              <div>
                                <span className="text-[9px] uppercase tracking-wider text-emerald-500 font-bold mr-1.5">
                                  Sescim:
                                </span>
                                <span className="font-mono font-bold text-xs text-emerald-500">
                                  {formatTl(p.sescim.sescim_fiyat_tl)}
                                </span>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-[11px] text-brand-red font-display font-bold uppercase flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5" /> İncele
                          </span>
                        )}
                      </div>

                      {!musteriModu && p.price_warning && (
                        <div className="flex items-center gap-1.5 rounded bg-amber-500/15 border border-amber-500/35 px-2 py-1 text-[10px] text-amber-400 font-semibold">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span className="truncate">{p.price_warning}</span>
                        </div>
                      )}
                    </div>

                    {/* Hızlı Aksiyonlar (Sadece Personel Modu) */}
                    {!musteriModu && (
                      <div className="grid grid-cols-4 gap-1.5">
                        <button
                          type="button"
                          onClick={() => addToCart(p)}
                          className="col-span-2 py-2.5 px-2 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          Satışa Ekle
                        </button>

                        <button
                          type="button"
                          disabled={stockBusyId === p.id}
                          onClick={() => handleQuickStock(p, 'ekle', 1, 'Tablet hızlı +1 stok')}
                          className="py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-600 text-xs font-mono font-bold transition-colors"
                          title="Stoğa +1 Ekle"
                        >
                          +1
                        </button>

                        {p.barkod ? (
                          <button
                            type="button"
                            onClick={() => setLabelProduct(p)}
                            className="py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white/80 flex items-center justify-center transition-colors"
                            title="Barkod Etiketi Yazdır"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setAssignProduct(p)
                              setAssignBarcodeValue('')
                              setAssignShelfValue(p.raf_kodu || '')
                            }}
                            className="py-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-600 text-[10px] font-display font-bold uppercase transition-colors"
                            title="Barkod Ekle veya Otomatik Oluştur"
                          >
                            Barkod
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 2: HIZLI ELDEN SATIŞ (POS 2.0)
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'pos' && !musteriModu && (
          <div className="space-y-3">
            {/* Bekletilen Sepetler Çubuğu */}
            {parkedCarts.length > 0 && (
              <div className="bg-[#141414] border border-amber-500/30 rounded-xl p-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-display font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5 mr-1">
                  <PauseCircle className="w-4 h-4" />
                  Bekleyen Sepetler:
                </span>
                {parkedCarts.map((pc) => (
                  <div
                    key={pc.id}
                    className="flex items-center gap-1 bg-[#181818] border border-amber-500/35 rounded-lg overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => handleRestoreParkedCart(pc)}
                      className="px-2.5 py-1.5 text-xs text-white hover:text-amber-400 flex items-center gap-1.5 font-semibold"
                    >
                      <PlayCircle className="w-3.5 h-3.5 text-amber-500" />
                      {pc.etiket} ({pc.items.reduce((s, i) => s + i.adet, 0)} ürün)
                    </button>
                    <button
                      type="button"
                      onClick={() => setParkedCarts((prev) => prev.filter((x) => x.id !== pc.id))}
                      className="px-1.5 py-1.5 text-white/40 hover:text-red-500 border-l border-white/10"
                      title="Bekleyen sepeti sil"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Sol: Hızlı Ürün Seçimi + Özel Kalem */}
              <div className="lg:col-span-7 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="text-xs text-white/55">
                    Dokunarak veya barkod okutarak ekleyin ({FIYAT_PROFILI_LABELS[fiyatProfili]})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCustomItemForm((prev) => !prev)}
                      className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-xs font-display font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Özel Kalem / Hizmet
                    </button>
                    <span className="font-mono text-xs text-white/50">{products.length} sonuç</span>
                  </div>
                </div>

                {/* Özel Kalem Ekleme Kutusu */}
                {showCustomItemForm && (
                  <div className="bg-[#141414] border border-amber-500/40 rounded-xl p-3.5 space-y-2.5 shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-display font-bold uppercase tracking-wider text-amber-500">
                        Katalog Dışı Özel Kalem (Stoktan Düşülmez)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowCustomItemForm(false)}
                        className="text-white/40 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        data-hid-ignore="1"
                        value={customAd}
                        onChange={(e) => setCustomAd(e.target.value)}
                        placeholder="Örn: 15m XLR Kablo Lehimleme / Yerinde Kurulum"
                        className="sm:col-span-6 input-dark rounded-lg px-3 py-2 text-xs"
                      />
                      <input
                        type="number"
                        min={1}
                        data-hid-ignore="1"
                        value={customAdet}
                        onChange={(e) => setCustomAdet(e.target.value)}
                        placeholder="Adet"
                        className="sm:col-span-2 input-dark rounded-lg px-3 py-2 text-xs font-mono"
                      />
                      <input
                        type="number"
                        min={0}
                        data-hid-ignore="1"
                        value={customFiyat}
                        onChange={(e) => setCustomFiyat(e.target.value)}
                        placeholder="Birim ₺"
                        className="sm:col-span-2 input-dark rounded-lg px-3 py-2 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomItem}
                        className="sm:col-span-2 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-display font-bold uppercase"
                      >
                        Ekle
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[68vh] overflow-y-auto pr-1">
                  {products.map((p) => {
                    const thumb = p.fotograflar?.[0] || null
                    const activePrice = resolveProductPriceForProfile(p, fiyatProfili)
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addToCart(p)}
                        className="text-left bg-[#141414] hover:border-brand-red/60 border border-white/10 rounded-xl p-3 flex items-center gap-3 transition-colors shadow-sm"
                      >
                        <div className="w-14 h-14 bg-white border border-black/10 rounded-lg shrink-0 flex items-center justify-center p-1 overflow-hidden">
                          {thumb ? (
                            <img src={thumb} alt={p.ad} className="w-full h-full object-contain" />
                          ) : (
                            <Package className="w-6 h-6 text-slate-300" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] text-brand-red font-bold uppercase truncate">
                              {p.marka || 'Akdağ'}
                            </span>
                            {p.raf_kodu && (
                              <span className="text-[9px] font-mono text-sky-500 font-bold">
                                {p.raf_kodu}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-white line-clamp-2">{p.ad}</div>
                          <div className="flex items-center justify-between mt-1">
                            <span className="font-mono font-bold text-sm text-white">
                              {formatTl(activePrice)}
                            </span>
                            <span
                              className={`text-[10px] font-mono font-semibold ${
                                (p.stok_adedi ?? 0) > 0 ? 'text-emerald-600' : 'text-red-500'
                              }`}
                            >
                              Stok: {p.stok_adedi ?? 0}
                            </span>
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Sağ: POS 2.0 Sepeti & Kasa */}
              <div className="lg:col-span-5 bg-[#141414] border border-white/10 rounded-xl p-4 flex flex-col justify-between gap-3.5 shadow-sm">
                <div className="space-y-3">
                  {/* Sepet Başlık + Park + Temizle */}
                  <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                    <h2 className="font-display font-bold text-base uppercase tracking-wider flex items-center gap-2 text-white">
                      <ShoppingCart className="w-4 h-4 text-brand-red" />
                      Sepet ({cart.reduce((s, i) => s + i.adet, 0)})
                    </h2>
                    <div className="flex items-center gap-2">
                      {cart.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={handleParkCart}
                            className="text-xs text-amber-500 hover:text-amber-400 font-semibold flex items-center gap-1"
                            title="Mevcut sepeti beklemeye al"
                          >
                            <PauseCircle className="w-3.5 h-3.5" /> Beklet
                          </button>
                          <button
                            type="button"
                            onClick={() => setCart([])}
                            className="text-xs text-white/50 hover:text-red-500"
                          >
                            Temizle
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Fiyat Profili Seçici (Liste / Bayi [+ opsiyonel Sescim]) */}
                  <div className={`grid gap-1.5 ${sescimEnabled ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {(sescimEnabled ? (['liste', 'bayi', 'sescim'] as FiyatProfili[]) : (['liste', 'bayi'] as FiyatProfili[])).map((prof) => (
                      <button
                        key={prof}
                        type="button"
                        onClick={() => applyPriceProfileToCart(prof)}
                        className={`py-2 rounded-lg text-[11px] font-display font-bold uppercase tracking-wider border transition-colors ${
                          fiyatProfili === prof
                            ? prof === 'bayi'
                              ? 'bg-amber-600 border-amber-600 text-white'
                              : prof === 'sescim'
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-brand-red border-brand-red text-white'
                            : 'bg-[#181818] border-white/10 text-white/65 hover:text-white'
                        }`}
                      >
                        {prof === 'liste' ? 'Liste' : prof === 'bayi' ? 'Bayi' : 'Sescim'}
                      </button>
                    ))}
                  </div>

                  {/* Kayıtlı Bayi Seçici */}
                  <div className="relative">
                    {selectedBayi ? (
                      <div className="bg-amber-500/10 border border-amber-500/35 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold uppercase text-amber-500 block">
                            Seçili Bayi (Özel Fiyat Aktif)
                          </span>
                          <span className="font-semibold text-white truncate block">
                            {selectedBayi.firma_adi}
                            {selectedBayi.sehir ? ` • ${selectedBayi.sehir}` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBayi(null)
                            fetchProducts(query, false, { bayiId: null })
                          }}
                          className="p-1 text-white/50 hover:text-red-500"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <Users className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          data-hid-ignore="1"
                          value={bayiQuery}
                          onFocus={() => setShowBayiDropdown(true)}
                          onBlur={() => setTimeout(() => setShowBayiDropdown(false), 180)}
                          onChange={(e) => setBayiQuery(e.target.value)}
                          placeholder="Kayıtlı bayi ara (opsiyonel)..."
                          className="input-dark rounded-lg pl-9 pr-3 py-2 text-xs"
                        />
                        {showBayiDropdown && bayiResults.length > 0 && (
                          <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-[#141414] border border-white/15 rounded-xl shadow-2xl max-h-44 overflow-y-auto">
                            {bayiResults.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                  setSelectedBayi(b)
                                  setMusteriAdi(b.firma_adi)
                                  if (b.telefon) setMusteriTelefon(b.telefon)
                                  setBayiQuery('')
                                  setShowBayiDropdown(false)
                                  applyPriceProfileToCart('bayi')
                                  fetchProducts(query, false, { bayiId: b.id })
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-white/10 border-b border-white/5 last:border-0"
                              >
                                <div className="text-xs font-semibold text-white">{b.firma_adi}</div>
                                <div className="text-[10px] text-white/50">
                                  {[b.yetkili_adi, b.telefon, b.sehir].filter(Boolean).join(' • ')}
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Sepet Kalemleri */}
                  {cart.length === 0 ? (
                    <div className="py-8 text-center text-white/45 text-xs border border-dashed border-white/15 rounded-lg">
                      Sepet boş. Soldan ürün seçin, barkod okutun veya &quot;Özel Kalem&quot; ekleyin.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[30vh] overflow-y-auto pr-1">
                      {cart.map((item) => {
                        const line = calculateCartLine(item)
                        return (
                          <div
                            key={item.key}
                            className="bg-[#181818] border border-white/10 rounded-lg p-2.5 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white leading-snug">
                                  {item.isCustom && (
                                    <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-500 mr-1.5">
                                      Özel
                                    </span>
                                  )}
                                  {item.ad}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setCart((prev) => prev.filter((c) => c.key !== item.key))}
                                className="text-white/40 hover:text-red-500 p-0.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCart((prev) =>
                                      prev
                                        .map((c) => (c.key === item.key ? { ...c, adet: c.adet - 1 } : c))
                                        .filter((c) => c.adet > 0)
                                    )
                                  }
                                  className="w-7 h-7 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-8 text-center font-mono font-bold text-xs text-white">
                                  {item.adet}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCart((prev) =>
                                      prev.map((c) => (c.key === item.key ? { ...c, adet: c.adet + 1 } : c))
                                    )
                                  }
                                  className="w-7 h-7 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  data-hid-ignore="1"
                                  value={item.birimFiyatTl}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value) || 0)
                                    setCart((prev) =>
                                      prev.map((c) => (c.key === item.key ? { ...c, birimFiyatTl: val } : c))
                                    )
                                  }}
                                  className="w-20 input-dark rounded px-2 py-1 text-right font-mono text-xs"
                                  title="Birim Fiyat (₺)"
                                />
                                {/* Satır İndirimi */}
                                <div className="flex items-center border border-white/10 rounded overflow-hidden">
                                  <input
                                    type="number"
                                    min={0}
                                    data-hid-ignore="1"
                                    value={item.satirIndirimDeger || ''}
                                    onChange={(e) => {
                                      const val = Math.max(0, Number(e.target.value) || 0)
                                      setCart((prev) =>
                                        prev.map((c) =>
                                          c.key === item.key ? { ...c, satirIndirimDeger: val } : c
                                        )
                                      )
                                    }}
                                    placeholder="İnd"
                                    className="w-12 bg-[#141414] px-1.5 py-1 text-right font-mono text-[11px] text-white outline-none"
                                    title="Satır indirimi"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCart((prev) =>
                                        prev.map((c) =>
                                          c.key === item.key
                                            ? {
                                                ...c,
                                                satirIndirimTip: c.satirIndirimTip === 'yuzde' ? 'tl' : 'yuzde',
                                              }
                                            : c
                                        )
                                      )
                                    }
                                    className="px-1.5 py-1 bg-[#181818] text-[10px] font-mono font-bold text-amber-500 border-l border-white/10"
                                    title="₺ veya % geçişi"
                                  >
                                    {item.satirIndirimTip === 'yuzde' ? '%' : '₺'}
                                  </button>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/5">
                              <span className="text-white/45">
                                {line.satirIskonto > 0 ? `Satır İnd: -${formatTl(line.satirIskonto)}` : 'Satır Net'}
                              </span>
                              <span className="font-mono font-bold text-white">{formatTl(line.netSatirToplam)}</span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* Ödeme Tipi (Tekli veya Parçalı/Karma) */}
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      {(['nakit', 'kart_pos', 'havale', 'cari', 'karma'] as OdemeTipi[]).map((tip) => (
                        <button
                          key={tip}
                          type="button"
                          onClick={() => setOdemeTipi(tip)}
                          className={`py-2 px-1 rounded-lg text-[10px] font-display font-bold uppercase tracking-wider border transition-colors ${
                            odemeTipi === tip
                              ? tip === 'karma'
                                ? 'bg-purple-600 border-purple-600 text-white'
                                : 'bg-brand-red border-brand-red text-white'
                              : 'bg-[#181818] border-white/10 text-white/70 hover:text-white'
                          }`}
                        >
                          {tip === 'kart_pos' ? 'Kart' : tip === 'karma' ? 'Parçalı' : ODEME_LABELS[tip]}
                        </button>
                      ))}
                    </div>

                    {/* Parçalı Ödeme Dağıtım Kutusu */}
                    {odemeTipi === 'karma' && (
                      <div className="bg-[#181818] border border-purple-500/35 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-display font-bold uppercase text-purple-400">
                            Parçalı Ödeme Dağılımı
                          </span>
                          <span
                            className={`font-mono font-bold ${
                              splitValidation.valid ? 'text-emerald-500' : 'text-amber-500'
                            }`}
                          >
                            {splitValidation.valid
                              ? '✓ Eşleşti'
                              : splitValidation.remaining > 0
                                ? `Kalan: ${formatTl(splitValidation.remaining)}`
                                : `Fazla: ${formatTl(Math.abs(splitValidation.remaining))}`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {(['nakit', 'kart_pos', 'havale', 'cari'] as TekilOdemeTipi[]).map((tip) => (
                            <div key={tip} className="space-y-1">
                              <div className="flex items-center justify-between text-[10px] text-white/55">
                                <span>{ODEME_LABELS[tip]}</span>
                                {splitValidation.remaining > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSplitPayments((prev) => ({
                                        ...prev,
                                        [tip]: String((Number(prev[tip]) || 0) + splitValidation.remaining),
                                      }))
                                    }
                                    className="text-purple-400 hover:underline font-mono"
                                  >
                                    +Kalan
                                  </button>
                                )}
                              </div>
                              <input
                                type="number"
                                min={0}
                                data-hid-ignore="1"
                                value={splitPayments[tip]}
                                onChange={(e) =>
                                  setSplitPayments((prev) => ({ ...prev, [tip]: e.target.value }))
                                }
                                placeholder="0 ₺"
                                className="input-dark rounded-lg px-2.5 py-1.5 text-xs font-mono text-right"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Akdağ Cari (/admin/cari) Veresiye Bağlantısı */}
                    {(odemeTipi === 'cari' || (odemeTipi === 'karma' && Number(splitPayments.cari) > 0)) && (
                      <div className="bg-[#181818] border border-sky-500/35 rounded-xl p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-display font-bold uppercase text-sky-400">
                            Akdağ Cari Hesabı Bağla
                          </span>
                          <select
                            value={posCariSirket}
                            onChange={(e) => {
                              setPosCariSirket(e.target.value as '22' | 'AKDAGR')
                              setSelectedPosCari(null)
                              setPosCariResults([])
                            }}
                            className="bg-[#141414] border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-white/80"
                          >
                            <option value="22">Akdağ Elektronik</option>
                            <option value="AKDAGR">Akdağ Resmi</option>
                          </select>
                        </div>
                        {selectedPosCari ? (
                          <div className="flex items-center justify-between gap-2 bg-[#141414] border border-emerald-500/30 rounded-lg px-2.5 py-1.5 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">{selectedPosCari.unvan}</div>
                              <div className="text-[10px] font-mono text-white/50">
                                {selectedPosCari.cari_kodu} · Bakiye: {formatTl(selectedPosCari.aktif_bakiye)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedPosCari(null)}
                              className="text-white/40 hover:text-white text-[10px] px-1.5 py-0.5 rounded bg-white/5"
                            >
                              Değiştir
                            </button>
                          </div>
                        ) : (
                          <div>
                            <input
                              type="text"
                              value={posCariQuery}
                              onChange={(e) => setPosCariQuery(e.target.value)}
                              placeholder="Cari firma adı veya kodu ara (opsiyonel)..."
                              className="input-dark rounded-lg px-2.5 py-1.5 text-xs"
                            />
                            {posCariResults.length > 0 && (
                              <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-white/10 bg-[#141414] divide-y divide-white/5">
                                {posCariResults.map((c) => (
                                  <button
                                    key={c.cari_kodu}
                                    type="button"
                                    onClick={() => {
                                      setSelectedPosCari(c)
                                      if (!musteriAdi.trim()) setMusteriAdi(c.unvan)
                                      const tel = c.cep_telefonu || c.telefon1 || ''
                                      if (!musteriTelefon.trim() && tel) setMusteriTelefon(tel)
                                      setPosCariQuery('')
                                      setPosCariResults([])
                                    }}
                                    className="w-full text-left px-2.5 py-1.5 hover:bg-white/10 text-xs"
                                  >
                                    <div className="font-semibold text-white truncate">{c.unvan}</div>
                                    <div className="text-[10px] font-mono text-white/45">
                                      {c.cari_kodu} · {formatTl(c.aktif_bakiye)}
                                    </div>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Nakit Para Üstü Hesaplayıcı */}
                    {cashDueAmount > 0 && (
                      <div className="bg-[#181818] border border-white/10 rounded-xl p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-display font-bold uppercase text-white/55">
                            Nakit Alınan (Para Üstü)
                          </span>
                          <div className="flex items-center gap-1">
                            {[200, 500, 1000, 2000].map((v) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() =>
                                  setNakitAlinan((prev) => String((Number(prev) || 0) + v))
                                }
                                className="px-1.5 py-0.5 rounded bg-[#141414] border border-white/10 text-[10px] font-mono text-white/75 hover:border-emerald-500"
                              >
                                +{v}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setNakitAlinan(String(cashDueAmount))}
                              className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-bold text-emerald-500"
                            >
                              Tam
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="number"
                            min={0}
                            data-hid-ignore="1"
                            value={nakitAlinan}
                            onChange={(e) => setNakitAlinan(e.target.value)}
                            placeholder={`Ödenecek: ${formatTl(cashDueAmount)}`}
                            className="input-dark rounded-lg px-2.5 py-1.5 text-xs font-mono flex-1"
                          />
                          {nakitAlinan && (
                            <div
                              className={`text-xs font-mono font-black px-2.5 py-1.5 rounded-lg border shrink-0 ${
                                cashChangeInfo.valid
                                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-500'
                                  : 'bg-red-500/15 border-red-500/35 text-red-500'
                              }`}
                            >
                              {cashChangeInfo.valid
                                ? `Üstü: ${formatTl(cashChangeInfo.change)}`
                                : `Eksik: ${formatTl(cashChangeInfo.missing)}`}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Müşteri Adı, Telefon & Ek İndirim */}
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      data-hid-ignore="1"
                      value={musteriAdi}
                      onChange={(e) => setMusteriAdi(e.target.value)}
                      placeholder="Müşteri adı (opsiyonel)"
                      className="input-dark rounded-lg px-3 py-2 text-xs"
                    />
                    <input
                      type="tel"
                      data-hid-ignore="1"
                      value={musteriTelefon}
                      onChange={(e) => setMusteriTelefon(e.target.value)}
                      placeholder="Telefon / WP (opsiyonel)"
                      className="input-dark rounded-lg px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      data-hid-ignore="1"
                      value={indirimTl}
                      onChange={(e) => setIndirimTl(e.target.value)}
                      placeholder="Ek Sepet İndirimi (₺)"
                      className="input-dark rounded-lg px-3 py-2 text-xs font-mono"
                    />
                    <input
                      type="text"
                      data-hid-ignore="1"
                      value={satisNotu}
                      onChange={(e) => setSatisNotu(e.target.value)}
                      placeholder="Satış notu (opsiyonel)"
                      className="input-dark rounded-lg px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                {/* Toplam, Taksit & Aksiyon Butonları */}
                <div className="border-t border-white/10 pt-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-white/55">
                    <span>Ara Toplam</span>
                    <span className="font-mono">{formatTl(posTotals.brutAraToplam)}</span>
                  </div>
                  {posTotals.toplamIskonto > 0 && (
                    <div className="flex items-center justify-between text-xs text-emerald-500 font-semibold">
                      <span>Toplam İskonto</span>
                      <span className="font-mono">-{formatTl(posTotals.toplamIskonto)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-lg font-display font-black text-white">
                    <span>GENEL TOPLAM</span>
                    <span className="text-brand-red">{formatTl(posTotals.genelToplam)}</span>
                  </div>

                  {/* Taksit Önizleme Toggle */}
                  {posInstallments.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowInstallmentsInPos((p) => !p)}
                        className="text-[11px] text-white/55 hover:text-white flex items-center gap-1 font-semibold"
                      >
                        <CreditCard className="w-3.5 h-3.5 text-brand-red" />
                        {showInstallmentsInPos ? 'Taksit Tablosunu Gizle' : 'Taksit Seçeneklerini Göster (2-3-6 Ay)'}
                      </button>
                      {showInstallmentsInPos && (
                        <div className="grid grid-cols-3 gap-1.5 mt-2">
                          {posInstallments
                            .filter((t) => t.taksit > 1)
                            .map((t) => (
                              <div
                                key={t.taksit}
                                className="bg-[#181818] border border-white/10 rounded-lg p-2 text-center"
                              >
                                <div className="text-[10px] text-white/50 font-bold">{t.taksit} Taksit</div>
                                <div className="font-mono font-bold text-xs text-white">{formatTl(t.aylik)}/ay</div>
                                <div className="text-[9px] font-mono text-white/45">{formatTl(t.toplam)}</div>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={cart.length === 0 || completingSale}
                    onClick={handleCompleteSale}
                    className="w-full py-3.5 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white font-display font-black text-sm uppercase tracking-wider transition-colors"
                  >
                    {completingSale ? 'İşleniyor...' : 'Satışı Tamamla & Stoktan Düş'}
                  </button>

                  <button
                    type="button"
                    disabled={cart.length === 0 || creatingProposal}
                    onClick={handleConvertCartToProposal}
                    className="w-full py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/15 text-white/85 text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                  >
                    <FileText className="w-4 h-4 text-amber-500" />
                    {creatingProposal ? 'Teklif Oluşturuluyor...' : 'Sepeti Resmi Teklife Çevir (Link / WP)'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 3: DEPO, BARKOD & SERİ SAYIM
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'barkod' && !musteriModu && (
          <div className="space-y-3">
            {/* Depo Hızlı Aksiyon Barı */}
            <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowYearEndCount(true)}
                  className="px-4 py-2.5 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-black uppercase tracking-wider flex items-center gap-2 shadow-sm"
                >
                  <ClipboardList className="w-4 h-4" />
                  Yıl Sonu Sayım Merkezi
                  {yearEndDraftCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-black/30 text-white text-[10px] font-mono">
                      Taslak: {yearEndDraftCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setBatchModalMode('mal_kabul')}
                  className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2"
                >
                  <ScanLine className="w-4 h-4" />
                  Seri Mal Kabul (+1)
                </button>
                <button
                  type="button"
                  onClick={() => setBatchModalMode('sayim')}
                  className="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2"
                >
                  <Layers className="w-4 h-4" />
                  Seri Raf Sayımı
                </button>
                <button
                  type="button"
                  onClick={() => setShowBulkLabelModal(true)}
                  className="px-4 py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2"
                >
                  <Printer className="w-4 h-4 text-brand-red" />
                  Etiket Kuyruğu ({totalLabelQueueCount})
                </button>
              </div>

              {selectedForBarcode.length > 0 && (
                <button
                  type="button"
                  disabled={batchGeneratingBarcodes}
                  onClick={handleBatchGenerateBarcodes}
                  className="px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-display font-black uppercase tracking-wider flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  {batchGeneratingBarcodes
                    ? 'Üretiliyor...'
                    : `Seçili ${selectedForBarcode.length} Ürüne Barkod Üret`}
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {products.map((p) => {
                const thumb = p.fotograflar?.[0] || null
                const isSelected = selectedForBarcode.includes(p.id)
                const isEditingShelf = inlineShelfEdit?.id === p.id
                return (
                  <div
                    key={p.id}
                    className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {!p.barkod && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() =>
                            setSelectedForBarcode((prev) =>
                              prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                            )
                          }
                          className="w-4 h-4 accent-[#DA291C] shrink-0 cursor-pointer"
                          title="Toplu barkod üretimi için seç"
                        />
                      )}
                      <div className="w-14 h-14 bg-white border border-black/10 rounded-lg shrink-0 flex items-center justify-center p-1 overflow-hidden">
                        {thumb ? (
                          <img src={thumb} alt={p.ad} className="w-full h-full object-contain" />
                        ) : (
                          <Package className="w-6 h-6 text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-brand-red font-bold uppercase">{p.marka}</div>
                        <div className="text-sm font-semibold text-white truncate">{p.ad}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
                          {p.barkod ? (
                            <span className="font-mono text-emerald-600 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded font-semibold">
                              {p.barkod}
                            </span>
                          ) : (
                            <span className="text-amber-600 bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 rounded font-semibold">
                              Barkod Eklenmemiş
                            </span>
                          )}
                          <span className="font-mono text-white/60">Stok: {p.stok_adedi ?? 0}</span>

                          {isEditingShelf ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault()
                                handleInlineShelfSave(p, inlineShelfEdit.value)
                              }}
                              className="inline-flex items-center gap-1"
                            >
                              <input
                                type="text"
                                data-hid-ignore="1"
                                autoFocus
                                value={inlineShelfEdit.value}
                                onChange={(e) =>
                                  setInlineShelfEdit({ id: p.id, value: e.target.value })
                                }
                                placeholder="A-12"
                                className="w-20 input-dark rounded px-1.5 py-0.5 text-xs font-mono"
                              />
                              <button
                                type="submit"
                                className="px-2 py-0.5 rounded bg-sky-600 text-white text-[10px] font-bold"
                              >
                                Kaydet
                              </button>
                              <button
                                type="button"
                                onClick={() => setInlineShelfEdit(null)}
                                className="text-white/40 hover:text-white"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setInlineShelfEdit({ id: p.id, value: p.raf_kodu || '' })}
                              className="font-mono text-sky-500 hover:underline font-semibold text-xs"
                              title="Raf kodunu hızlı düzenle"
                            >
                              {p.raf_kodu ? `Raf: ${p.raf_kodu}` : '+ Raf Ata'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAssignProduct(p)
                          setAssignBarcodeValue(p.barkod || '')
                          setAssignShelfValue(p.raf_kodu || '')
                        }}
                        className={`px-3 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 border ${
                          p.barkod
                            ? 'bg-[#181818] hover:bg-white/10 border-white/15 text-white/80'
                            : 'bg-brand-red hover:bg-brand-red-dark border-brand-red text-white'
                        }`}
                      >
                        <Barcode className="w-4 h-4" />
                        {p.barkod ? 'Değiştir' : 'Barkod Ekle'}
                      </button>

                      {p.barkod && (
                        <>
                          <button
                            type="button"
                            onClick={() => setLabelProduct(p)}
                            className="px-2.5 py-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white/80 text-xs font-display font-bold uppercase flex items-center gap-1"
                            title="Tekli Etiket Yazdır"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Etiket
                          </button>
                          <button
                            type="button"
                            onClick={() => addToLabelQueue(p)}
                            className="px-2.5 py-2 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/35 text-purple-400 text-xs font-display font-bold uppercase"
                            title="Toplu etiket kuyruğuna ekle"
                          >
                            + Kuyruk
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={stockBusyId === p.id}
                        onClick={() => handleQuickStock(p, 'ekle', 1, 'Mal kabul (+1)')}
                        className="px-2.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-600 text-xs font-mono font-bold"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        disabled={stockBusyId === p.id}
                        onClick={() => handleQuickStock(p, 'ekle', 5, 'Mal kabul (+5)')}
                        className="px-2.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-600 text-xs font-mono font-bold"
                      >
                        +5
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSayimProduct(p)
                          setSayimValue(String(p.stok_adedi ?? 0))
                          setSayimNote('')
                        }}
                        className="px-2.5 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-600 text-xs font-display font-bold uppercase"
                      >
                        Sayım (=)
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 4: KASA, Z-RAPORU & GEÇMİŞ
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'gecmis' && !musteriModu && (
          <div className="space-y-4">
            {/* Tarih Aralığı & Z-Raporu Çubuğu */}
            <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['today', 'yesterday', 'week', 'month', 'custom'] as TarihAraligiPreset[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setDateRange(r)}
                    className={`px-3 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider border transition-colors ${
                      dateRange === r
                        ? 'bg-brand-red border-brand-red text-white'
                        : 'bg-[#181818] border-white/10 text-white/70 hover:text-white'
                    }`}
                  >
                    {RANGE_LABELS[r]}
                  </button>
                ))}

                {dateRange === 'custom' && (
                  <div className="flex items-center gap-1.5 ml-1">
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="input-dark rounded-lg px-2 py-1.5 text-xs font-mono"
                    />
                    <span className="text-white/40">—</span>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="input-dark rounded-lg px-2 py-1.5 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowZReportModal(true)}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-black uppercase tracking-wider flex items-center gap-2"
              >
                <TrendingUp className="w-4 h-4" />
                Z-Raporu &amp; Excel
              </button>
            </div>

            {/* Dönem Kasa Kartları */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 col-span-2 sm:col-span-1 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">
                  {RANGE_LABELS[dateRange]} Net Ciro
                </div>
                <div className="font-display font-black text-xl text-brand-red mt-1">
                  {formatTl(periodSummary.netTotal)}
                </div>
                <div className="text-[11px] text-white/50">
                  {periodSummary.count} satış
                  {periodSummary.refundTotal > 0 ? ` • -${formatTl(periodSummary.refundTotal)} iade` : ''}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Nakit</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(periodSummary.nakit)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Kart (POS)</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(periodSummary.kart_pos)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Havale</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(periodSummary.havale)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Cari</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(periodSummary.cari)}
                </div>
              </div>
            </div>

            {/* Alt Sekmeler + Filtreler */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistorySubTab('satislar')}
                  className={`px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider border ${
                    historySubTab === 'satislar'
                      ? 'bg-brand-red border-brand-red text-white'
                      : 'bg-[#141414] border-white/10 text-white/70'
                  }`}
                >
                  Mağaza Satışları ({sales.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('hareketler')}
                  className={`px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider border ${
                    historySubTab === 'hareketler'
                      ? 'bg-brand-red border-brand-red text-white'
                      : 'bg-[#141414] border-white/10 text-white/70'
                  }`}
                >
                  Stok Hareketleri ({movements.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('kritik')}
                  className={`px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider border ${
                    historySubTab === 'kritik'
                      ? 'bg-amber-600 border-amber-600 text-white'
                      : 'bg-[#141414] border-white/10 text-amber-500'
                  }`}
                >
                  Kritik Stoklar {meta ? `(${meta.criticalCount + meta.outOfStockCount})` : ''}
                </button>
              </div>

              {historySubTab === 'satislar' && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    data-hid-ignore="1"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Fiş no veya müşteri ara..."
                    className="input-dark rounded-lg w-44 sm:w-56 px-3 py-2 text-xs"
                  />
                  <select
                    value={historyOdemeFilter}
                    onChange={(e) => setHistoryOdemeFilter(e.target.value)}
                    className="input-dark rounded-lg w-auto px-3 py-2 text-xs"
                  >
                    <option value="hepsi">Tüm Ödemeler</option>
                    {Object.entries(ODEME_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {historySubTab === 'hareketler' && (
                <select
                  value={movementFilter}
                  onChange={(e) => setMovementFilter(e.target.value)}
                  className="input-dark rounded-lg w-auto px-3 py-2 text-xs"
                >
                  <option value="">Tüm Kaynaklar</option>
                  {Object.entries(KAYNAK_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {historyLoading ? (
              <div className="py-12 text-center text-white/50 text-sm bg-[#141414] border border-white/10 rounded-xl">
                Yükleniyor...
              </div>
            ) : historySubTab === 'satislar' ? (
              <div className="space-y-2.5">
                {sales.length === 0 ? (
                  <div className="bg-[#141414] border border-white/10 rounded-xl py-12 text-center text-white/50 text-sm">
                    Bu dönemde kayıtlı mağaza satışı bulunamadı.
                  </div>
                ) : (
                  sales.map((s) => {
                    const iadeToplam = Number(s.iade_toplam || 0)
                    const netTotal = s.durum === 'iptal' ? 0 : Math.max(0, Number(s.toplam_tutar || 0) - iadeToplam)
                    return (
                      <div
                        key={s.id}
                        className={`bg-[#141414] border rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm ${
                          s.durum === 'iptal'
                            ? 'border-red-500/30 opacity-65'
                            : s.durum === 'kismi_iade'
                              ? 'border-amber-500/35'
                              : 'border-white/10'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-sm text-white">{s.satis_no}</span>
                            <span className="px-2 py-0.5 rounded text-[10px] uppercase bg-[#181818] border border-white/10 text-white/80 font-semibold">
                              {ODEME_LABELS[s.odeme_tipi] || s.odeme_tipi}
                            </span>
                            {s.durum === 'iptal' && (
                              <span className="px-2 py-0.5 rounded text-[10px] uppercase bg-red-500/15 text-red-500 border border-red-500/30 font-semibold">
                                İPTAL EDİLDİ
                              </span>
                            )}
                            {s.durum === 'kismi_iade' && (
                              <span className="px-2 py-0.5 rounded text-[10px] uppercase bg-amber-500/15 text-amber-500 border border-amber-500/35 font-semibold">
                                KISMİ İADE (-{formatTl(iadeToplam)})
                              </span>
                            )}
                            <span className="text-xs text-white/50">
                              {new Date(s.created_at).toLocaleString('tr-TR')}
                            </span>
                          </div>
                          {(s.musteri_adi || s.musteri_telefon) && (
                            <div className="text-xs text-white/75">
                              Müşteri: <strong>{s.musteri_adi || 'Perakende'}</strong>
                              {s.musteri_telefon ? ` • ${s.musteri_telefon}` : ''}
                            </div>
                          )}
                          {Array.isArray(s.odeme_detay) && s.odeme_detay.length > 1 && (
                            <div className="text-[11px] font-mono text-purple-400">
                              {s.odeme_detay.map((p) => `${ODEME_LABELS[p.tip]}: ${formatTl(p.tutar)}`).join(' + ')}
                            </div>
                          )}
                          <div className="text-xs text-white/55">
                            {(s.kalemler || []).map((k) => `${k.adet}x ${k.ad}`).join(' • ')}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <div className="text-right mr-1">
                            <div className="font-display font-black text-lg text-white">
                              {formatTl(netTotal)}
                            </div>
                            {iadeToplam > 0 && s.durum !== 'iptal' && (
                              <div className="text-[10px] font-mono text-white/45 line-through">
                                {formatTl(s.toplam_tutar)}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setReceiptModal({ sale: s })}
                            className="px-3 py-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white/85 text-xs font-display font-bold uppercase flex items-center gap-1.5"
                          >
                            <Receipt className="w-3.5 h-3.5 text-emerald-500" />
                            Fiş / WP
                          </button>

                          {s.durum !== 'iptal' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPartialRefundSale(s)}
                                className="px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-500 text-xs font-display font-bold uppercase flex items-center gap-1"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Kısmi İade
                              </button>
                              <button
                                type="button"
                                disabled={cancellingSaleId === s.id}
                                onClick={() => handleCancelSale(s)}
                                className="px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-500 text-xs font-display font-bold uppercase"
                              >
                                İptal
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            ) : historySubTab === 'hareketler' ? (
              <div className="space-y-2">
                {movements.length === 0 ? (
                  <div className="bg-[#141414] border border-white/10 rounded-xl py-12 text-center text-white/50 text-sm">
                    Stok hareketi kaydı bulunamadı.
                  </div>
                ) : (
                  movements.map((m) => {
                    const metaInfo = KAYNAK_LABELS[m.kaynak] || {
                      label: m.kaynak,
                      color: 'bg-[#181818] text-white/70 border-white/15',
                    }
                    return (
                      <div
                        key={m.id}
                        className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-sm"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] uppercase border font-semibold ${metaInfo.color}`}
                            >
                              {metaInfo.label}
                            </span>
                            <span className="text-sm font-semibold text-white truncate">{m.urun_ad}</span>
                          </div>
                          <div className="text-xs text-white/50 mt-1 flex flex-wrap gap-2">
                            <span>{new Date(m.created_at).toLocaleString('tr-TR')}</span>
                            {m.referans_no && <span className="font-mono">Ref: {m.referans_no}</span>}
                            {m.aciklama && <span>• {m.aciklama}</span>}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 font-mono shrink-0">
                          <span
                            className={`text-sm font-black ${
                              m.degisim >= 0 ? 'text-emerald-600' : 'text-red-500'
                            }`}
                          >
                            {m.degisim >= 0 ? `+${m.degisim}` : m.degisim}
                          </span>
                          <span className="text-xs text-white/55">
                            {m.eski_stok} → <strong className="text-white">{m.yeni_stok}</strong>
                          </span>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            ) : (
              /* KRİTİK & TÜKENEN STOKLAR LİSTESİ */
              <div className="space-y-2.5">
                {criticalProducts.length > 0 && (
                  <div className="flex justify-end">
                    <a
                      href={buildWhatsAppUrl(
                        null,
                        `📦 *Akdağ Elektronik — Kritik / Tükenen Stok Listesi*\n\n` +
                          criticalProducts
                            .slice(0, 35)
                            .map((p, i) => `${i + 1}. ${p.marka ? `${p.marka} ` : ''}${p.ad} — Stok: ${p.stok_adedi ?? 0}`)
                            .join('\n')
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Tedarik Listesini WhatsApp&apos;tan Paylaş
                    </a>
                  </div>
                )}

                {criticalProducts.length === 0 ? (
                  <div className="bg-[#141414] border border-white/10 rounded-xl py-12 text-center text-white/50 text-sm">
                    Kritik seviyede veya tükenen ürün bulunmuyor.
                  </div>
                ) : (
                  criticalProducts.map((p) => (
                    <div
                      key={p.id}
                      className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase text-brand-red">{p.marka || 'Akdağ'}</div>
                        <div className="text-sm font-semibold text-white truncate">{p.ad}</div>
                        <div className="text-xs font-mono text-white/50 flex gap-2 mt-0.5">
                          {p.barkod && <span>{p.barkod}</span>}
                          {p.raf_kodu && <span>• RAF: {p.raf_kodu}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-lg font-mono text-xs font-black border ${
                            (p.stok_adedi ?? 0) <= 0
                              ? 'bg-red-500/15 border-red-500/35 text-red-500'
                              : 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                          }`}
                        >
                          Stok: {p.stok_adedi ?? 0}
                        </span>
                        <button
                          type="button"
                          disabled={stockBusyId === p.id}
                          onClick={async () => {
                            await handleQuickStock(p, 'ekle', 5, 'Kritik stok mal kabul (+5)')
                            fetchCriticalStock()
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-500 font-mono text-xs font-bold"
                        >
                          +5 Ekle
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* ═══════════════════════════════════════════════════════════
          MODALLAR & ÇEKMECELER
         ═══════════════════════════════════════════════════════════ */}

      {/* 1. Showroom Ürün Detay Çekmecesi */}
      {detailProduct && (
        <MagazaProductDetailDrawer
          product={detailProduct}
          musteriModu={musteriModu}
          sescimEnabled={sescimEnabled}
          stockBusy={stockBusyId === detailProduct.id}
          authFetch={authFetch}
          onClose={() => setDetailProduct(null)}
          onAddToCart={addToCart}
          onQuickStock={(p, islem, adet, aciklama) => handleQuickStock(p, islem, adet, aciklama)}
          onOpenLabel={(p) => setLabelProduct(p)}
          onOpenBarcodeAssign={(p) => {
            setAssignProduct(p)
            setAssignBarcodeValue(p.barkod || '')
            setAssignShelfValue(p.raf_kodu || '')
          }}
        />
      )}

      {/* 2. Barkod Tanımla Modalı */}
      {assignProduct && (
        <div className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div>
                <h3 className="font-display font-bold text-white uppercase tracking-wider text-base">
                  Barkod &amp; Raf Tanımla
                </h3>
                <p className="text-xs text-white/55 line-clamp-1 mt-0.5">{assignProduct.ad}</p>
              </div>
              <button
                type="button"
                onClick={() => setAssignProduct(null)}
                className="p-2 text-white/50 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-display font-bold uppercase tracking-wider text-white/75">
                  Üretici Barkodu (EAN / Code-128)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    data-hid-ignore="1"
                    value={assignBarcodeValue}
                    onChange={(e) => setAssignBarcodeValue(e.target.value)}
                    placeholder="Barkodu yazın veya okutun..."
                    className="input-dark rounded-lg flex-1 font-mono text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('assign')}
                    className="px-3.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white flex items-center justify-center"
                    title="Kamera ile okut"
                  >
                    <ScanLine className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-display font-bold uppercase tracking-wider text-white/75">
                  Raf Kodu (Opsiyonel)
                </label>
                <input
                  type="text"
                  data-hid-ignore="1"
                  value={assignShelfValue}
                  onChange={(e) => setAssignShelfValue(e.target.value)}
                  placeholder="Örn: A-12, Depo-2"
                  className="input-dark rounded-lg font-mono text-sm"
                />
              </div>

              {assignBarcodeValue.trim() && (
                <div className="pt-1">
                  <BarcodeSvg value={assignBarcodeValue.trim()} height={46} />
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={assignSaving || !assignBarcodeValue.trim()}
                  onClick={() => handleSaveBarcode(false)}
                  className="w-full py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  Girilen Barkodu Kaydet
                </button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-white/10" />
                  <span className="px-3 text-[10px] uppercase tracking-widest text-white/45">
                    Barkodu Yoksa
                  </span>
                  <div className="flex-grow border-t border-white/10" />
                </div>

                <button
                  type="button"
                  disabled={assignSaving}
                  onClick={() => handleSaveBarcode(true)}
                  className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  Otomatik Barkod Oluştur (AKD-XXXXXX) &amp; Etiketle
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Tekli Raf Sayımı Modalı */}
      {sayimProduct && (
        <div className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <h3 className="font-display font-bold text-white uppercase tracking-wider text-base">
                Raf Sayımı Güncelle
              </h3>
              <button
                type="button"
                onClick={() => setSayimProduct(null)}
                className="p-1 text-white/50 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-white/75">{sayimProduct.ad}</p>
              <div className="text-xs text-white/55">
                Mevcut Stok: <strong className="text-white font-mono">{sayimProduct.stok_adedi ?? 0}</strong>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs uppercase font-bold text-white/75">
                  Sayılan Gerçek Stok Adedi
                </label>
                <input
                  type="number"
                  min={0}
                  data-hid-ignore="1"
                  value={sayimValue}
                  onChange={(e) => setSayimValue(e.target.value)}
                  className="input-dark rounded-lg text-lg font-mono font-bold"
                />
              </div>
              <input
                type="text"
                data-hid-ignore="1"
                value={sayimNote}
                onChange={(e) => setSayimNote(e.target.value)}
                placeholder="Açıklama (opsiyonel)"
                className="input-dark rounded-lg text-xs"
              />
              <button
                type="button"
                onClick={async () => {
                  const targetQty = Math.max(0, Math.floor(Number(sayimValue) || 0))
                  const prod = sayimProduct
                  setSayimProduct(null)
                  await handleQuickStock(prod, 'sayim', targetQty, sayimNote.trim() || 'Tablet raf sayımı')
                }}
                className="w-full py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider"
              >
                Stoğu Eşitle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Satış Fişi & WhatsApp Modalı */}
      {receiptModal && (
        <MagazaReceiptModal
          sale={receiptModal.sale}
          sescimOrtakSayisi={receiptModal.sescimOrtakSayisi}
          onClose={() => setReceiptModal(null)}
        />
      )}

      {/* 5. Teklife Çevrildi Sonuç Modalı */}
      {createdProposalModal && (
        <div className="fixed inset-0 z-[105] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-emerald-500/40 rounded-2xl w-full max-w-md shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-7 h-7 text-emerald-500 shrink-0" />
                <div>
                  <h3 className="font-display font-black text-base text-white uppercase">
                    Resmi Teklif Hazır
                  </h3>
                  <p className="font-mono text-xs text-emerald-500 font-semibold">
                    {createdProposalModal.teklifNo} • {createdProposalModal.musteriAdi}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreatedProposalModal(null)}
                className="p-1 text-white/50 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-[#181818] border border-white/10 rounded-xl p-3 text-xs space-y-1.5">
              <div className="text-white/55">Online Teklif &amp; PDF Linki:</div>
              <div className="font-mono text-[11px] text-white break-all">{createdProposalModal.url}</div>
              <div className="flex justify-between pt-2 border-t border-white/10 font-bold text-sm">
                <span>Genel Toplam</span>
                <span className="text-brand-red">{formatTl(createdProposalModal.toplamTl)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(createdProposalModal.url)
                    showToast('success', 'Teklif linki kopyalandı!')
                  } catch {}
                }}
                className="py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white text-xs font-display font-bold uppercase flex items-center justify-center gap-1.5"
              >
                <Copy className="w-4 h-4" /> Linki Kopyala
              </button>
              <a
                href={createdProposalModal.url}
                target="_blank"
                rel="noreferrer"
                className="py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white text-xs font-display font-bold uppercase flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" /> Teklifi Aç
              </a>
            </div>

            <a
              href={buildWhatsAppUrl(
                musteriTelefon || selectedBayi?.telefon,
                buildPosWhatsAppMessage({
                  tip: 'teklif',
                  belgeNo: createdProposalModal.teklifNo,
                  musteriAdi: createdProposalModal.musteriAdi,
                  kalemler: createdProposalModal.kalemler,
                  toplamTutar: createdProposalModal.toplamTl,
                  teklifUrl: createdProposalModal.url,
                })
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-black uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp&apos;tan Teklifi Gönder
            </a>
          </div>
        </div>
      )}

      {/* 6. Seri Mal Kabul / Seri Sayım Modalı */}
      {batchModalMode && (
        <MagazaBatchCountModal
          mode={batchModalMode}
          soundEnabled={soundEnabled}
          authFetch={authFetch}
          onClose={() => setBatchModalMode(null)}
          onCompleted={(msg) => {
            setBatchModalMode(null)
            showToast('success', msg)
            fetchProducts(query, activeTab === 'barkod' ? onlyMissingBarcode : false, { includeMeta: true })
            fetchHistory()
          }}
        />
      )}

      {/* 6B. Yıl Sonu Sayım Merkezi Modalı */}
      {showYearEndCount && (
        <MagazaYearEndCountModal
          soundEnabled={soundEnabled}
          authFetch={authFetch}
          onClose={() => setShowYearEndCount(false)}
          onCompleted={(msg) => {
            setShowYearEndCount(false)
            showToast('success', msg)
            fetchProducts(query, activeTab === 'barkod' ? onlyMissingBarcode : false, { includeMeta: true })
            fetchHistory()
            fetchCriticalStock()
          }}
        />
      )}

      {/* 7. Toplu Barkod Etiket Kuyruğu Modalı */}
      {showBulkLabelModal && (
        <MagazaBulkLabelModal
          queue={labelQueue}
          onUpdateCopies={(productId, copies) =>
            setLabelQueue((prev) =>
              prev.map((q) => (q.product.id === productId ? { ...q, copies } : q))
            )
          }
          onRemove={(productId) =>
            setLabelQueue((prev) => prev.filter((q) => q.product.id !== productId))
          }
          onClear={() => setLabelQueue([])}
          onClose={() => setShowBulkLabelModal(false)}
        />
      )}

      {/* 8. Z-Raporu & Excel Modalı */}
      {showZReportModal && (
        <MagazaZReportModal
          rangeLabel={
            dateRange === 'custom' ? `${customFrom} — ${customTo}` : RANGE_LABELS[dateRange]
          }
          summary={periodSummary}
          sales={sales}
          onClose={() => setShowZReportModal(false)}
        />
      )}

      {/* 9. Kısmi İade Modalı */}
      {partialRefundSale && (
        <MagazaPartialRefundModal
          sale={partialRefundSale}
          authFetch={authFetch}
          onClose={() => setPartialRefundSale(null)}
          onSuccess={(msg) => {
            setPartialRefundSale(null)
            if (soundEnabled) playPosBeep('ok')
            showToast('success', msg)
            fetchHistory()
            fetchProducts(query, false)
          }}
        />
      )}

      {/* 10. Müşteri Modu PIN Kilidi Modalı */}
      {pinModal && (
        <MagazaPinModal
          mode={pinModal}
          currentPin={staffPin}
          onUnlocked={() => {
            setMusteriModu(false)
            setPinModal(null)
            if (soundEnabled) playPosBeep('ok')
            showToast('info', 'Personel Modu açıldı.')
          }}
          onPinChanged={(newPin) => {
            setStaffPin(newPin)
            try {
              localStorage.setItem(PIN_STORAGE_KEY, newPin)
            } catch {}
            setPinModal(null)
            if (soundEnabled) playPosBeep('ok')
            showToast('success', 'Yeni 4 haneli personel PIN kodu kaydedildi.')
          }}
          onClose={() => setPinModal(null)}
        />
      )}

      {/* 11. Kamera Barkod Okuyucu */}
      {scannerTarget && (
        <BarcodeScannerModal
          title={scannerTarget === 'assign' ? 'Ürüne Atanacak Barkodu Okut' : 'Ürün Barkodu Okut'}
          onScan={handleBarcodeScanned}
          onClose={() => setScannerTarget(null)}
        />
      )}

      {/* 12. Tekli Barkod Etiket Yazdırma */}
      {labelProduct && labelProduct.barkod && (
        <BarcodeLabelModal
          barcode={labelProduct.barkod}
          productName={labelProduct.ad}
          brand={labelProduct.marka}
          priceTl={labelProduct.liste_fiyat_tl}
          shelfCode={labelProduct.raf_kodu}
          onClose={() => setLabelProduct(null)}
        />
      )}
    </div>
  )
}
