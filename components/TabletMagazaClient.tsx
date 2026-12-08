'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import AdminLoginForm from './AdminLoginForm'
import BarcodeSvg, { BarcodeLabelModal } from './BarcodeSvg'
import BarcodeScannerModal from './BarcodeScannerModal'
import { PwaInstallButton } from './PwaInstallProvider'
import type { User, Session, AuthChangeEvent } from '@supabase/supabase-js'
import {
  ArrowLeft,
  Barcode,
  Camera,
  Check,
  Eye,
  EyeOff,
  History,
  Minus,
  Package,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  AlertTriangle,
  X,
  CheckCircle2,
} from 'lucide-react'

type Tab = 'sorgu' | 'pos' | 'barkod' | 'gecmis'
type OdemeTipi = 'nakit' | 'kart_pos' | 'havale' | 'cari'

interface MagazaProduct {
  id: string
  ad: string
  marka: string | null
  kategori: string | null
  slug: string | null
  model_kodu: string | null
  barkod: string | null
  raf_kodu: string | null
  fotograflar?: string[] | null
  stok_adedi: number
  stok_durumu: string | null
  fiyat: number | null
  bayi_fiyati: number | null
  para_birimi: string
  liste_fiyat_tl: number | null
  bayi_fiyat_tl: number | null
  sescim?: {
    mode: 'ortak' | 'ozel'
    sescim_stok: number | null
    sescim_fiyat_tl?: number | null
  }
}

interface CartItem {
  product: MagazaProduct
  adet: number
  birimFiyatTl: number
}

interface MagazaSatisRow {
  id: string
  satis_no: string
  musteri_adi: string | null
  odeme_tipi: OdemeTipi
  kalemler: Array<{
    urun_id: string
    ad: string
    barkod?: string | null
    adet: number
    birim_fiyat: number
    satir_toplam: number
  }>
  ara_toplam: number
  iskonto: number
  toplam_tutar: number
  durum: 'tamamlandi' | 'iptal'
  notlar: string | null
  created_at: string
}

interface StokHareketRow {
  id: string
  urun_id: string
  urun_ad: string
  urun_marka: string | null
  urun_barkod: string | null
  degisim: number
  eski_stok: number
  yeni_stok: number
  kaynak: string
  referans_no: string | null
  aciklama: string | null
  created_at: string
}

const KAYNAK_LABELS: Record<string, { label: string; color: string }> = {
  magaza_elden: { label: 'Mağaza Elden', color: 'bg-red-500/15 text-red-500 border-red-500/30' },
  mal_kabul: { label: 'Mal Kabul', color: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  sayim: { label: 'Raf Sayımı', color: 'bg-sky-500/15 text-sky-500 border-sky-500/30' },
  akdag_b2b: { label: 'Akdağ B2B', color: 'bg-purple-500/15 text-purple-500 border-purple-500/30' },
  sescim_online: { label: 'Sescim Online', color: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  iade_iptal: { label: 'İade / İptal', color: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30' },
  manuel_duzeltme: { label: 'Manuel', color: 'bg-white/5 text-white/70 border-white/15' },
}

const ODEME_LABELS: Record<OdemeTipi, string> = {
  nakit: 'Nakit',
  kart_pos: 'Kart (POS)',
  havale: 'Havale / EFT',
  cari: 'Cari Hesap',
}

function formatTl(n: number | null | undefined): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(Math.round(n || 0)) + ' ₺'
}

export default function TabletMagazaClient() {
  const supabase = useRef(createClient()).current
  const [user, setUser] = useState<User | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<Tab>('sorgu')
  const [musteriModu, setMusteriModu] = useState(false)

  // Arama & Ürünler
  const [query, setQuery] = useState('')
  const [onlyMissingBarcode, setOnlyMissingBarcode] = useState(false)
  const [products, setProducts] = useState<MagazaProduct[]>([])
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [kurlar, setKurlar] = useState({ usd: 38.5, eur: 41.5 })
  const [migrationRequired, setMigrationRequired] = useState(false)

  // Kamera & Etiket Modalları
  const [scannerTarget, setScannerTarget] = useState<'global' | 'assign' | null>(null)
  const [labelProduct, setLabelProduct] = useState<MagazaProduct | null>(null)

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

  // POS Sepeti
  const [cart, setCart] = useState<CartItem[]>([])
  const [odemeTipi, setOdemeTipi] = useState<OdemeTipi>('nakit')
  const [musteriAdi, setMusteriAdi] = useState('')
  const [satisNotu, setSatisNotu] = useState('')
  const [indirimTl, setIndirimTl] = useState('')
  const [completingSale, setCompletingSale] = useState(false)
  const [lastCompletedSale, setLastCompletedSale] = useState<{
    satisNo: string
    toplamTl: number
    odemeTipi: OdemeTipi
    kalemler: CartItem[]
    sescimOrtakSayisi: number
  } | null>(null)

  // Geçmiş
  const [historySubTab, setHistorySubTab] = useState<'satislar' | 'hareketler'>('satislar')
  const [sales, setSales] = useState<MagazaSatisRow[]>([])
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
  const [historyLoading, setHistoryLoading] = useState(false)
  const [cancellingSaleId, setCancellingSaleId] = useState<string | null>(null)

  // Bildirim (Toast)
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null)
  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message })
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev))
    }, 3600)
  }, [])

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

  // Yardımcı yetkili fetch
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
  const fetchProducts = useCallback(
    async (searchText: string, missingOnly: boolean) => {
      if (!user) return
      setLoadingProducts(true)
      try {
        const params = new URLSearchParams()
        if (searchText.trim()) params.set('q', searchText.trim())
        if (missingOnly) params.set('onlyMissingBarcode', '1')
        params.set('limit', '40')

        const res = await authFetch(`/api/admin/magaza/ara?${params.toString()}`)
        const data = await res.json()
        if (!res.ok) {
          showToast('error', data.error || 'Ürünler yüklenemedi')
          return
        }
        setProducts(data.items || [])
        if (data.kur) {
          setKurlar({
            usd: Number(data.kur.USD) || 38.5,
            eur: Number(data.kur.EUR) || 41.5,
          })
        }
        if (data.migrationRequired) setMigrationRequired(true)
      } catch {
        showToast('error', 'Sunucuya bağlanılamadı')
      } finally {
        setLoadingProducts(false)
      }
    },
    [user, authFetch, showToast]
  )

  // Satış ve stok hareketlerini çek
  const fetchHistory = useCallback(async () => {
    if (!user) return
    setHistoryLoading(true)
    try {
      const [salesRes, movRes] = await Promise.all([
        authFetch('/api/admin/magaza/satis?limit=40'),
        authFetch(`/api/admin/magaza/stok?limit=60${movementFilter ? `&kaynak=${movementFilter}` : ''}`),
      ])
      const salesData = await salesRes.json()
      const movData = await movRes.json()

      if (salesRes.ok) {
        setSales(salesData.items || [])
        if (salesData.todaySummary) setTodaySummary(salesData.todaySummary)
        if (salesData.migrationRequired) setMigrationRequired(true)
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
  }, [user, authFetch, movementFilter, showToast])

  // İlk yükleme & debounce arama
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
  }, [user, query, onlyMissingBarcode, activeTab, fetchProducts])

  useEffect(() => {
    if (!user) return
    fetchHistory()
  }, [user, fetchHistory])

  // POS sepetine ekle
  const addToCart = useCallback(
    (product: MagazaProduct) => {
      setCart((prev) => {
        const existing = prev.find((c) => c.product.id === product.id)
        if (existing) {
          return prev.map((c) =>
            c.product.id === product.id ? { ...c, adet: c.adet + 1 } : c
          )
        }
        return [
          ...prev,
          {
            product,
            adet: 1,
            birimFiyatTl: Math.round(product.liste_fiyat_tl || 0),
          },
        ]
      })
      showToast('success', `${product.ad} sepete eklendi`)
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
          showToast('error', data?.error || `Barkod sorgulanamadı (${res.status})`)
          return
        }

        const list: MagazaProduct[] = data.items || []
        setProducts(list)

        if (data.exactBarcodeMatch && list.length === 1) {
          const matched = list[0]
          if (activeTab === 'pos') {
            addToCart(matched)
            setQuery('')
          } else {
            showToast('success', `Bulundu: ${matched.ad} (Stok: ${matched.stok_adedi ?? 0})`)
          }
        } else if (list.length === 0) {
          showToast('info', `"${code}" barkodu henüz bir ürüne atanmamış. Barkod sekmesinden atayabilirsiniz.`)
        } else {
          showToast('success', `"${code}" için ${list.length} ürün bulundu`)
        }
      } catch {
        showToast('error', 'Barkod sorgulanırken bağlantı hatası oluştu')
      }
    },
    [scannerTarget, assignProduct, authFetch, activeTab, addToCart, showToast]
  )

  // Global Bluetooth / USB HID El Barkod Okuyucu Dinleyicisi
  useEffect(() => {
    if (!user) return
    let buffer = ''
    let lastTime = 0

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      const isTextAreaOrEdit =
        tag === 'textarea' ||
        (tag === 'input' && (target as HTMLInputElement).dataset.hidIgnore === '1')

      if (isTextAreaOrEdit) return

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
  }, [user, handleBarcodeScanned])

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
        showToast('error', data.error || 'Stok güncellenemedi')
        return
      }

      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id
            ? {
                ...p,
                stok_adedi: data.yeniStok,
                stok_durumu: data.yeniStok > 0 ? 'stokta' : 'tukendi',
              }
            : p
        )
      )

      const sescimText =
        data.sescimMode === 'ortak'
          ? ' • Sescim ortak stoğu senkronlandı'
          : data.sescimMode === 'ozel'
            ? ' • Sescim özel stoğu korundu'
            : ''

      showToast(
        'success',
        `${product.ad}: ${data.eskiStok} → ${data.yeniStok} adet${sescimText}`
      )
      fetchHistory()
    } catch {
      showToast('error', 'Stok güncelleme sırasında bağlantı hatası')
    } finally {
      setStockBusyId(null)
    }
  }

  // Barkod kaydet / otomatik üret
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
          raf_kodu: assignShelfValue.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast('error', data.error || 'Barkod kaydedilemedi')
        return
      }

      const updated: MagazaProduct = {
        ...assignProduct,
        barkod: data.barkod,
        raf_kodu: data.urun?.raf_kodu ?? assignProduct.raf_kodu,
      }

      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setAssignProduct(null)
      setAssignBarcodeValue('')
      setAssignShelfValue('')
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

  // POS toplamları
  const posAraToplam = useMemo(
    () => cart.reduce((acc, item) => acc + item.adet * item.birimFiyatTl, 0),
    [cart]
  )
  const posIndirim = Math.max(0, Number(indirimTl) || 0)
  const posGenelToplam = Math.max(0, posAraToplam - posIndirim)

  // Satışı Tamamla
  const handleCompleteSale = async () => {
    if (cart.length === 0) return
    setCompletingSale(true)
    try {
      const res = await authFetch('/api/admin/magaza/satis', {
        method: 'POST',
        body: JSON.stringify({
          kalemler: cart.map((c) => ({
            urun_id: c.product.id,
            ad: c.product.ad,
            barkod: c.product.barkod,
            adet: c.adet,
            birim_fiyat: c.birimFiyatTl,
          })),
          odeme_tipi: odemeTipi,
          iskonto: posIndirim,
          musteri_adi: musteriAdi.trim() || undefined,
          notlar: satisNotu.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast('error', data.error || 'Satış tamamlanamadı')
        return
      }

      const sescimOrtakSayisi = (data.syncResults || []).filter(
        (u: { sescimMode?: string }) => u.sescimMode === 'ortak'
      ).length

      setLastCompletedSale({
        satisNo: data.satis?.satis_no || 'MGZ',
        toplamTl: data.satis?.toplam_tutar ?? posGenelToplam,
        odemeTipi,
        kalemler: [...cart],
        sescimOrtakSayisi,
      })

      setCart([])
      setIndirimTl('')
      setMusteriAdi('')
      setSatisNotu('')
      showToast('success', `Satış tamamlandı: ${data.satis?.satis_no || ''}`)
      fetchProducts(query, false)
      fetchHistory()
    } catch {
      showToast('error', 'Satış işlemi sırasında hata oluştu')
    } finally {
      setCompletingSale(false)
    }
  }

  // Satış İptal / İade
  const handleCancelSale = async (sale: MagazaSatisRow) => {
    if (!window.confirm(`${sale.satis_no} numaralı satışı iptal edip ürünleri stoğa iade etmek istiyor musunuz?`)) {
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
      showToast('success', `${sale.satis_no} iptal edildi ve stoklar geri yüklendi`)
      fetchHistory()
      fetchProducts(query, false)
    } catch {
      showToast('error', 'İptal işlemi başarısız')
    } finally {
      setCancellingSaleId(null)
    }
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

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white pb-24">
      {/* Üst Sabit Bar (Dark & Light Tema Uyumlu) */}
      <header className="sticky top-0 z-30 bg-[#0F0F0F]/95 backdrop-blur-md border-b border-white/10 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="p-2.5 rounded-lg bg-[#181818] hover:bg-white/5 border border-white/10 text-white/70 hover:text-white transition-colors"
              title="Admin Paneline Dön"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-brand-red shrink-0" />
                <h1 className="font-display font-black text-base sm:text-xl uppercase tracking-wider text-white">
                  Akdağ Mağaza Asistanı
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-white/55 font-mono mt-0.5">
                <span>USD: {kurlar.usd.toFixed(2)}₺</span>
                <span>EUR: {kurlar.eur.toFixed(2)}₺</span>
                <span className="text-emerald-600 font-semibold">
                  • Bugün: {formatTl(todaySummary.total)} ({todaySummary.count} satış)
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Telefona / Tablete İndir (PWA) */}
            <PwaInstallButton label="Uygulamayı İndir" appName="Akdağ Mağaza" />

            {/* Müşteri Modu / Personel Modu */}
            <button
              type="button"
              onClick={() => setMusteriModu((prev) => !prev)}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-display font-bold uppercase tracking-wider border transition-all ${
                musteriModu
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-[#181818] border-white/15 text-white/80 hover:border-brand-red/50'
              }`}
              title="Müşteri Modu açıkken bayi/toptan fiyatları ve iç stok detayları gizlenir"
            >
              {musteriModu ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{musteriModu ? 'Müşteri Modu' : 'Personel Modu'}</span>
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

        {/* 4 Büyük Dokunmatik Sekme */}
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
            Fiyat & Stok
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
            Barkod & Sayım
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
            Geçmiş
          </button>
        </div>
      </header>

      {/* Toast Bildirim */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[120] max-w-md px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 text-sm font-medium ${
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
        {/* SQL Migration Uyarısı (Hem Dark hem Light modda net okunur) */}
        {migrationRequired && (
          <div className="bg-[#141414] border border-white/10 border-l-4 border-l-amber-500 rounded-xl p-4 flex items-start gap-3 shadow-sm">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-white/80 leading-relaxed">
              <strong className="text-white block mb-0.5 font-display uppercase tracking-wide">
                Veritabanı Kurulumu Bekleniyor (Tek Seferlik)
              </strong>
              Barkod atama, mağaza satış kaydı ve atomik stok hareket defteri için{' '}
              <code className="bg-[#181818] border border-white/10 px-1.5 py-0.5 rounded font-mono text-brand-red font-semibold">
                barcode-pos-sync-migration.sql
              </code>{' '}
              dosyasını Akdağ Supabase SQL Editor&apos;de çalıştırmanız gerekir. Şu an yalnızca temel ürün arama ve fiyat sorgulama çalışır.
            </div>
          </div>
        )}

        {/* Ortak Arama Çubuğu (sorgu, pos, barkod sekmelerinde) */}
        {activeTab !== 'gecmis' && (
          <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shadow-sm">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-brand-red absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ürün adı, marka, model kodu veya barkod yazın / el okuyucuyla okutun..."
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
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-600'
                    : 'bg-[#181818] border-white/15 text-white/75 hover:text-white'
                }`}
              >
                {onlyMissingBarcode ? '✓ Sadece Barkodsuzlar' : 'Tüm Ürünler'}
              </button>
            )}

            <button
              type="button"
              onClick={() => fetchProducts(query, activeTab === 'barkod' ? onlyMissingBarcode : false)}
              className="px-4 py-3 rounded-lg bg-[#181818] hover:bg-white/5 border border-white/15 text-white/80 flex items-center justify-center gap-2 text-xs font-display font-bold uppercase tracking-wider"
            >
              <RefreshCw className={`w-4 h-4 ${loadingProducts ? 'animate-spin' : ''}`} />
              Yenile
            </button>
          </div>
        )}

        {/* SEKME 1: FİYAT & STOK SORGU */}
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
                    <div className="flex gap-3.5">
                      <div className="w-20 h-20 bg-white border border-black/10 rounded-lg shrink-0 flex items-center justify-center overflow-hidden p-1">
                        {thumb ? (
                          <img src={thumb} alt={p.ad} className="w-full h-full object-contain" />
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
                            Stok: {p.stok_adedi ?? 0}
                          </span>
                        </div>

                        <h3 className="text-sm font-semibold text-white leading-snug mt-1 line-clamp-2">
                          {p.ad}
                        </h3>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                          {p.barkod ? (
                            <span className="font-mono px-1.5 py-0.5 rounded bg-[#181818] text-white/80 border border-white/10">
                              {p.barkod}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 border border-amber-500/35 font-semibold">
                              Barkodsuz
                            </span>
                          )}
                          {p.raf_kodu && (
                            <span className="font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 border border-sky-500/30 font-semibold">
                              RAF: {p.raf_kodu}
                            </span>
                          )}
                          {!musteriModu && (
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

                    {/* Fiyat Kutusu */}
                    <div className="bg-[#181818] border border-white/10 rounded-lg px-3.5 py-2.5 flex items-baseline justify-between">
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

                      {!musteriModu && p.bayi_fiyat_tl && p.bayi_fiyat_tl > 0 ? (
                        <div className="text-right">
                          <div className="text-[10px] uppercase tracking-wider text-amber-600 font-semibold">
                            Bayi Fiyatı
                          </div>
                          <div className="font-mono font-bold text-base text-amber-600">
                            {formatTl(p.bayi_fiyat_tl)}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {/* Hızlı Aksiyonlar */}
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

        {/* SEKME 2: HIZLI ELDEN SATIŞ (POS) */}
        {activeTab === 'pos' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Sol: Hızlı Ürün Seçimi */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="text-xs text-white/55 flex items-center justify-between px-1">
                <span>Ürünlere dokunarak veya barkod okutarak sepete ekleyin</span>
                <span className="font-mono">{products.length} sonuç</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[68vh] overflow-y-auto pr-1">
                {products.map((p) => {
                  const thumb = p.fotograflar?.[0] || null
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
                        <div className="text-[10px] text-brand-red font-bold uppercase">{p.marka}</div>
                        <div className="text-xs font-semibold text-white line-clamp-2">{p.ad}</div>
                        <div className="flex items-center justify-between mt-1">
                          <span className="font-mono font-bold text-sm text-white">
                            {formatTl(p.liste_fiyat_tl)}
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

            {/* Sağ: POS Sepeti & Ödeme */}
            <div className="lg:col-span-5 bg-[#141414] border border-white/10 rounded-xl p-4 flex flex-col justify-between gap-4 shadow-sm">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="font-display font-bold text-base uppercase tracking-wider flex items-center gap-2 text-white">
                    <ShoppingCart className="w-4 h-4 text-brand-red" />
                    Satış Sepeti ({cart.reduce((s, i) => s + i.adet, 0)})
                  </h2>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCart([])}
                      className="text-xs text-white/50 hover:text-red-500"
                    >
                      Temizle
                    </button>
                  )}
                </div>

                {cart.length === 0 ? (
                  <div className="py-10 text-center text-white/45 text-sm border border-dashed border-white/15 rounded-lg">
                    Sepet boş. Sol taraftan ürün seçin veya barkod okutun.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[34vh] overflow-y-auto pr-1">
                    {cart.map((item) => (
                      <div
                        key={item.product.id}
                        className="bg-[#181818] border border-white/10 rounded-lg p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-semibold text-white leading-snug">
                            {item.product.ad}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) => prev.filter((c) => c.product.id !== item.product.id))
                            }
                            className="text-white/40 hover:text-red-500 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev
                                    .map((c) =>
                                      c.product.id === item.product.id
                                        ? { ...c, adet: c.adet - 1 }
                                        : c
                                    )
                                    .filter((c) => c.adet > 0)
                                )
                              }
                              className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-9 text-center font-mono font-bold text-sm text-white">
                              {item.adet}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((c) =>
                                    c.product.id === item.product.id
                                      ? { ...c, adet: c.adet + 1 }
                                      : c
                                  )
                                )
                              }
                              className="w-8 h-8 rounded bg-[#141414] border border-white/10 hover:border-brand-red flex items-center justify-center text-white"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-white/50">Birim ₺:</span>
                            <input
                              type="number"
                              data-hid-ignore="1"
                              value={item.birimFiyatTl}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0)
                                setCart((prev) =>
                                  prev.map((c) =>
                                    c.product.id === item.product.id
                                      ? { ...c, birimFiyatTl: val }
                                      : c
                                  )
                                )
                              }}
                              className="w-24 input-dark rounded px-2 py-1 text-right font-mono text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Ödeme Tipi */}
                <div className="grid grid-cols-2 gap-2 pt-2">
                  {(['nakit', 'kart_pos', 'havale', 'cari'] as OdemeTipi[]).map((tip) => (
                    <button
                      key={tip}
                      type="button"
                      onClick={() => setOdemeTipi(tip)}
                      className={`py-2.5 rounded-lg text-xs font-display font-bold uppercase tracking-wider border transition-colors ${
                        odemeTipi === tip
                          ? 'bg-brand-red border-brand-red text-white'
                          : 'bg-[#181818] border-white/10 text-white/70 hover:text-white'
                      }`}
                    >
                      {ODEME_LABELS[tip]}
                    </button>
                  ))}
                </div>

                {/* İndirim & Müşteri */}
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    data-hid-ignore="1"
                    value={musteriAdi}
                    onChange={(e) => setMusteriAdi(e.target.value)}
                    placeholder="Müşteri adı (opsiyonel)"
                    className="input-dark rounded-lg px-3 py-2.5 text-xs"
                  />
                  <input
                    type="number"
                    data-hid-ignore="1"
                    value={indirimTl}
                    onChange={(e) => setIndirimTl(e.target.value)}
                    placeholder="İndirim (₺)"
                    className="input-dark rounded-lg px-3 py-2.5 text-xs font-mono"
                  />
                </div>

                <input
                  type="text"
                  data-hid-ignore="1"
                  value={satisNotu}
                  onChange={(e) => setSatisNotu(e.target.value)}
                  placeholder="Satış notu (opsiyonel)"
                  className="input-dark rounded-lg px-3 py-2.5 text-xs"
                />
              </div>

              {/* Toplam & Onay */}
              <div className="border-t border-white/10 pt-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-white/55">
                  <span>Ara Toplam</span>
                  <span className="font-mono">{formatTl(posAraToplam)}</span>
                </div>
                {posIndirim > 0 && (
                  <div className="flex items-center justify-between text-xs text-emerald-600 font-semibold">
                    <span>İndirim</span>
                    <span className="font-mono">-{formatTl(posIndirim)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-lg font-display font-black text-white">
                  <span>GENEL TOPLAM</span>
                  <span className="text-brand-red">{formatTl(posGenelToplam)}</span>
                </div>

                <button
                  type="button"
                  disabled={cart.length === 0 || completingSale}
                  onClick={handleCompleteSale}
                  className="w-full py-3.5 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white font-display font-black text-sm uppercase tracking-wider transition-colors"
                >
                  {completingSale ? 'İşleniyor...' : 'Satışı Tamamla & Stoktan Düş'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SEKME 3: BARKOD & RAF SAYIMI */}
        {activeTab === 'barkod' && (
          <div className="space-y-2.5">
            {products.map((p) => {
              const thumb = p.fotograflar?.[0] || null
              return (
                <div
                  key={p.id}
                  className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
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
                        {p.raf_kodu && <span className="font-mono text-sky-600 font-semibold">Raf: {p.raf_kodu}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAssignProduct(p)
                        setAssignBarcodeValue(p.barkod || '')
                        setAssignShelfValue(p.raf_kodu || '')
                      }}
                      className={`px-3.5 py-2.5 rounded-lg text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 border ${
                        p.barkod
                          ? 'bg-[#181818] hover:bg-white/10 border-white/15 text-white/80'
                          : 'bg-brand-red hover:bg-brand-red-dark border-brand-red text-white'
                      }`}
                    >
                      <Barcode className="w-4 h-4" />
                      {p.barkod ? 'Barkod Değiştir' : 'Barkod Ekle'}
                    </button>

                    {p.barkod && (
                      <button
                        type="button"
                        onClick={() => setLabelProduct(p)}
                        className="px-3 py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white/80 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
                      >
                        <Printer className="w-4 h-4" />
                        Etiket
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={stockBusyId === p.id}
                      onClick={() => handleQuickStock(p, 'ekle', 1, 'Mal kabul (+1)')}
                      className="px-3 py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-600 text-xs font-mono font-bold"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      disabled={stockBusyId === p.id}
                      onClick={() => handleQuickStock(p, 'ekle', 5, 'Mal kabul (+5)')}
                      className="px-3 py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-600 text-xs font-mono font-bold"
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
                      className="px-3 py-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-600 text-xs font-display font-bold uppercase"
                    >
                      Sayım (=)
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* SEKME 4: SATIŞ & STOK GEÇMİŞİ */}
        {activeTab === 'gecmis' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 col-span-2 sm:col-span-1 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Bugün Toplam</div>
                <div className="font-display font-black text-xl text-brand-red mt-1">
                  {formatTl(todaySummary.total)}
                </div>
                <div className="text-[11px] text-white/50">{todaySummary.count} satış</div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Nakit</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(todaySummary.nakit)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Kart (POS)</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(todaySummary.kart_pos)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Havale</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(todaySummary.havale)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 shadow-sm">
                <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Cari</div>
                <div className="font-mono font-bold text-base text-white mt-1">
                  {formatTl(todaySummary.cari)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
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
              </div>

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
                    Henüz mağaza satışı kaydedilmedi.
                  </div>
                ) : (
                  sales.map((s) => (
                    <div
                      key={s.id}
                      className={`bg-[#141414] border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm ${
                        s.durum === 'iptal' ? 'border-red-500/30 opacity-65' : 'border-white/10'
                      }`}
                    >
                      <div className="space-y-1">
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
                          <span className="text-xs text-white/50">
                            {new Date(s.created_at).toLocaleString('tr-TR')}
                          </span>
                        </div>
                        {s.musteri_adi && (
                          <div className="text-xs text-white/75">Müşteri: {s.musteri_adi}</div>
                        )}
                        <div className="text-xs text-white/55">
                          {(s.kalemler || [])
                            .map((k) => `${k.adet}x ${k.ad}`)
                            .join(' • ')}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="font-display font-black text-lg text-white">
                            {formatTl(s.toplam_tutar)}
                          </div>
                        </div>
                        {s.durum === 'tamamlandi' && (
                          <button
                            type="button"
                            disabled={cancellingSaleId === s.id}
                            onClick={() => handleCancelSale(s)}
                            className="px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-500 text-xs font-display font-bold uppercase flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            İptal / İade
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {movements.length === 0 ? (
                  <div className="bg-[#141414] border border-white/10 rounded-xl py-12 text-center text-white/50 text-sm">
                    Stok hareketi kaydı bulunamadı.
                  </div>
                ) : (
                  movements.map((m) => {
                    const meta = KAYNAK_LABELS[m.kaynak] || {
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
                            <span className={`px-2 py-0.5 rounded text-[10px] uppercase border font-semibold ${meta.color}`}>
                              {meta.label}
                            </span>
                            <span className="text-sm font-semibold text-white truncate">
                              {m.urun_ad}
                            </span>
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
            )}
          </div>
        )}
      </main>

      {/* BARKOD EKLE / OTOMATİK OLUŞTUR MODALI */}
      {assignProduct && (
        <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div>
                <h3 className="font-display font-bold text-white uppercase tracking-wider text-base">
                  Barkod Tanımla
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
                  Otomatik Barkod Oluştur (AKD-XXXXXX) & Etiketle
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RAF SAYIMI MODALI */}
      {sayimProduct && (
        <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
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

      {/* SATIŞ TAMAMLANDI ÖZET MODALI */}
      {lastCompletedSale && (
        <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-emerald-500/40 rounded-2xl w-full max-w-md shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 shrink-0" />
              <div>
                <h3 className="font-display font-black text-lg text-white uppercase">
                  Satış Tamamlandı
                </h3>
                <p className="font-mono text-xs text-emerald-600 font-semibold">{lastCompletedSale.satisNo}</p>
              </div>
            </div>

            <div className="bg-[#181818] border border-white/10 rounded-xl p-3.5 space-y-2 text-xs">
              {lastCompletedSale.kalemler.map((k) => (
                <div key={k.product.id} className="flex justify-between gap-2 text-white/80">
                  <span className="truncate">
                    {k.adet}x {k.product.ad}
                  </span>
                  <span className="font-mono shrink-0">{formatTl(k.adet * k.birimFiyatTl)}</span>
                </div>
              ))}
              <div className="border-t border-white/10 pt-2 flex justify-between font-bold text-sm text-white">
                <span>Toplam ({ODEME_LABELS[lastCompletedSale.odemeTipi]})</span>
                <span className="text-brand-red">{formatTl(lastCompletedSale.toplamTl)}</span>
              </div>
            </div>

            {lastCompletedSale.sescimOrtakSayisi > 0 && (
              <div className="text-xs bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 font-medium rounded-lg px-3 py-2">
                ✓ Ortak stoklu {lastCompletedSale.sescimOrtakSayisi} ürün Sescim.com ile anlık senkronlandı.
              </div>
            )}

            <button
              type="button"
              onClick={() => setLastCompletedSale(null)}
              className="w-full py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider"
            >
              Yeni Satışa Hazır
            </button>
          </div>
        </div>
      )}

      {/* KAMERA BARKOD OKUYUCU */}
      {scannerTarget && (
        <BarcodeScannerModal
          title={scannerTarget === 'assign' ? 'Ürüne Atanacak Barkodu Okut' : 'Ürün Barkodu Okut'}
          onScan={handleBarcodeScanned}
          onClose={() => setScannerTarget(null)}
        />
      )}

      {/* BARKOD ETİKET YAZDIRMA */}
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
