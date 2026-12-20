'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { createClient } from '@/lib/supabase'
import AdminLoginForm from '@/components/AdminLoginForm'
import CariHelpTip from './CariHelpTip'
import {
  CARI_TOUR_STORAGE_KEY,
  buildCariListCsv,
  buildCariWhatsAppMessage,
  buildCariWhatsAppUrl,
  formatBakiyeStatus,
  formatCariCurrency,
  formatCariTl,
  isCreditLimitExceeded,
  type CariCekSenetRow,
  type CariFaturaKalemRow,
  type CariHesapRow,
  type CariKpiSummary,
  type CariNotRow,
  type CariSenkronDurumu,
} from '@/lib/cari-utils'
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  HelpCircle,
  Landmark,
  MessageCircle,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react'

const CariDetailDrawer = dynamic(() => import('./CariDetailDrawer'), { ssr: false })
const CariAnalyticsTab = dynamic(() => import('./CariAnalyticsTab'), {
  ssr: false,
  loading: () => (
    <div className="py-12 flex items-center justify-center text-white/50 text-sm">
      Grafikler yükleniyor...
    </div>
  ),
})
const CariCreateModal = dynamic(() => import('./CariCreateModal'), { ssr: false })
const CariKasaBankaTab = dynamic(() => import('./CariKasaBankaTab'), {
  ssr: false,
  loading: () => (
    <div className="py-12 flex items-center justify-center text-white/50 text-sm">
      Kasa & banka hareketleri yükleniyor...
    </div>
  ),
})
const CariVirmanModal = dynamic(() => import('./CariVirmanModal'), { ssr: false })
const CariCekSenetModal = dynamic(() => import('./CariCekSenetModal'), { ssr: false })
const CariOnboardingTour = dynamic(() => import('./CariOnboardingTour'), { ssr: false })

type MainTab = 'cariler' | 'kasa' | 'ceksenet' | 'urunler' | 'analiz' | 'notlar'
type DurumFilter = 'hepsi' | 'alacak' | 'borc' | 'acik' | 'vadesi_gecmis' | 'kapali' | 'riskli'
type CekDurumFilter = 'acik' | 'vadesi_gecmis' | 'yaklasan' | 'odendi' | 'tumu'

interface ToastMessage {
  id: number
  type: 'success' | 'error' | 'info'
  message: string
}

interface ProductSearchRow extends CariFaturaKalemRow {
  cari_unvan: string
  cari_il: string | null
  cari_telefon: string | null
}

const COMPANIES: Array<{ code: string; label: string; defaultYear: number; years: number[] }> = [
  { code: '22', label: 'Akdağ Elektronik', defaultYear: 2026, years: [2026, 2025, 2024, 2023, 2022] },
  {
    code: 'AKDAGR',
    label: 'Akdağ Resmi',
    defaultYear: 2026,
    years: [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015],
  },
  { code: 'AKDAG2013', label: 'Arşiv (2017–2021)', defaultYear: 2021, years: [2021, 2020, 2019, 2018, 2017] },
]

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'CR'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

const EMPTY_KPI: CariKpiSummary = {
  toplamAlacak: 0,
  toplamBorc: 0,
  netDurum: 0,
  acikCariSayisi: 0,
  alacakliSayisi: 0,
  borcluSayisi: 0,
  toplamCariSayisi: 0,
  riskliSayisi: 0,
  toplamSatisTl: 0,
  toplamAlisTl: 0,
  vadesiGecmisToplam: 0,
  vadesiGecmisCariSayisi: 0,
  acikCekSenetToplam: 0,
  acikCekSenetSayisi: 0,
  yaklasanCekSayisi: 0,
  vadesiGecmisCekSayisi: 0,
}

export default function AdminCariClient() {
  const supabase = useRef(createClient()).current
  const [user, setUser] = useState<User | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  const [sirket, setSirket] = useState('22')
  const [activeTab, setActiveTab] = useState<MainTab>('cariler')
  const [migrationRequired, setMigrationRequired] = useState(false)

  // Cari Listesi
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [durum, setDurum] = useState<DurumFilter>('acik')
  const [ilFilter, setIlFilter] = useState('')
  const [grupFilter, setGrupFilter] = useState('')
  const [sort, setSort] = useState('bakiye_desc')
  const [page, setPage] = useState(1)
  const pageSize = 40

  const [items, setItems] = useState<CariHesapRow[]>([])
  const [total, setTotal] = useState(0)
  const [kpi, setKpi] = useState<CariKpiSummary>(EMPTY_KPI)
  const [iller, setIller] = useState<string[]>([])
  const [gruplar, setGruplar] = useState<string[]>([])
  const [odemeKanallari, setOdemeKanallari] = useState<string[]>([])
  const [syncStatuses, setSyncStatuses] = useState<CariSenkronDurumu[]>([])
  const [pendingReminders, setPendingReminders] = useState<CariNotRow[]>([])
  const [loading, setLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [selectedCari, setSelectedCari] = useState<CariHesapRow | null>(null)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showVirmanModal, setShowVirmanModal] = useState(false)
  const [cekModalState, setCekModalState] = useState<{
    mode: 'create' | 'action'
    evrak: CariCekSenetRow | null
  } | null>(null)
  const [showTour, setShowTour] = useState(false)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [copiedCmd, setCopiedCmd] = useState(false)

  // İlk girişte rehberi otomatik aç ("Bir daha gösterme" seçilmediyse)
  useEffect(() => {
    if (!user) return
    try {
      if (localStorage.getItem(CARI_TOUR_STORAGE_KEY) !== '1') {
        const t = setTimeout(() => setShowTour(true), 450)
        return () => clearTimeout(t)
      }
    } catch {}
  }, [user])

  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now()
    setToast({ id, type, message })
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev))
    }, 3400)
  }, [])

  const activeCompanyMeta = useMemo(
    () => COMPANIES.find((c) => c.code === sirket) || COMPANIES[0],
    [sirket]
  )

  // Ürün Satış Geçmişi (Kim Ne Aldı?)
  const [productQuery, setProductQuery] = useState('')
  const [debouncedProductQuery, setDebouncedProductQuery] = useState('')
  const [productYear, setProductYear] = useState('tumu')
  const [productType, setProductType] = useState('')
  const [productRows, setProductRows] = useState<ProductSearchRow[]>([])
  const [productSummary, setProductSummary] = useState({
    toplamAdet: 0,
    toplamTl: 0,
    benzersizCari: 0,
    satirSayisi: 0,
    totalCount: 0,
  })
  const [productLoading, setProductLoading] = useState(false)

  // Çek & Senet Takibi
  const [cekYil, setCekYil] = useState('2026')
  const [cekDurum, setCekDurum] = useState<CekDurumFilter>('acik')
  const [cekYon, setCekYon] = useState<'tumu' | 'alinan' | 'verilen'>('tumu')
  const [cekQuery, setCekQuery] = useState('')
  const [debouncedCekQuery, setDebouncedCekQuery] = useState('')
  const [cekRows, setCekRows] = useState<CariCekSenetRow[]>([])
  const [cekSummary, setCekSummary] = useState({
    acikAlinanToplam: 0,
    acikVerilenToplam: 0,
    vadesiGecmisToplam: 0,
    yaklasan7GunToplam: 0,
    toplamSayi: 0,
    acikSayi: 0,
  })
  const [cekLoading, setCekLoading] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Tüm Notlar
  const [allNotes, setAllNotes] = useState<CariNotRow[]>([])
  const [notesLoading, setNotesLoading] = useState(false)
  const [showOnlyOpenNotes, setShowOnlyOpenNotes] = useState(true)

  // Auth kontrolü (site_admins)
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

  // Debounce aramalar
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 280)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedProductQuery(productQuery)
    }, 300)
    return () => clearTimeout(t)
  }, [productQuery])

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedCekQuery(cekQuery)
    }, 280)
    return () => clearTimeout(t)
  }, [cekQuery])

  // Cari listesi yükle
  const fetchCariler = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setListError(null)
    try {
      const params = new URLSearchParams({
        sirket,
        durum,
        sort,
        page: String(page),
        pageSize: String(pageSize),
      })
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim())
      if (ilFilter) params.set('il', ilFilter)
      if (grupFilter) params.set('grup', grupFilter)

      const res = await authFetch(`/api/admin/cari?${params.toString()}`)
      const json = await res.json()
      if (!res.ok) {
        setListError(json.error || 'Cari hesaplar yüklenemedi.')
        return
      }

      setItems(json.items || [])
      setTotal(json.total || 0)
      if (json.kpi) setKpi(json.kpi)
      setIller(json.iller || [])
      setGruplar(json.gruplar || [])
      setOdemeKanallari(json.odemeKanallari || [])
      setSyncStatuses(json.syncStatuses || [])
      setPendingReminders(json.pendingReminders || [])
      setMigrationRequired(Boolean(json.migrationRequired))
    } catch {
      setListError('Sunucuya bağlanılamadı.')
    } finally {
      setLoading(false)
    }
  }, [user, authFetch, sirket, durum, sort, page, debouncedSearch, ilFilter, grupFilter])

  useEffect(() => {
    fetchCariler()
  }, [fetchCariler])

  // Ürün arama yükle
  const fetchProductHistory = useCallback(async () => {
    if (!user || activeTab !== 'urunler') return
    setProductLoading(true)
    try {
      const params = new URLSearchParams({ sirket, yil: productYear, limit: '150' })
      if (debouncedProductQuery.trim()) params.set('q', debouncedProductQuery.trim())
      if (productType) params.set('faturaTuru', productType)
      const res = await authFetch(`/api/admin/cari/urun-arama?${params.toString()}`)
      const json = await res.json()
      if (res.ok) {
        setProductRows(json.items || [])
        if (json.summary) setProductSummary(json.summary)
      }
    } finally {
      setProductLoading(false)
    }
  }, [user, activeTab, authFetch, sirket, productYear, debouncedProductQuery, productType])

  useEffect(() => {
    fetchProductHistory()
  }, [fetchProductHistory])

  // Çek & Senet yükle
  const fetchCekSenet = useCallback(async () => {
    if (!user || activeTab !== 'ceksenet') return
    setCekLoading(true)
    try {
      const params = new URLSearchParams({
        sirket,
        yil: cekYil,
        durum: cekDurum,
        yon: cekYon,
      })
      if (debouncedCekQuery.trim()) params.set('q', debouncedCekQuery.trim())
      const res = await authFetch(`/api/admin/cari/cek-senet?${params.toString()}`)
      const json = await res.json()
      if (res.ok) {
        setCekRows(json.items || [])
        if (json.summary) setCekSummary(json.summary)
      }
    } finally {
      setCekLoading(false)
    }
  }, [user, activeTab, authFetch, sirket, cekYil, cekDurum, cekYon, debouncedCekQuery])

  useEffect(() => {
    fetchCekSenet()
  }, [fetchCekSenet])

  // Tüm notlar
  const fetchAllNotes = useCallback(async () => {
    if (!user || activeTab !== 'notlar') return
    setNotesLoading(true)
    try {
      const params = new URLSearchParams({
        sirket,
        onlyOpen: showOnlyOpenNotes ? '1' : '0',
      })
      const res = await authFetch(`/api/admin/cari/notlar?${params.toString()}`)
      const json = await res.json()
      if (res.ok) setAllNotes(json.items || [])
    } finally {
      setNotesLoading(false)
    }
  }, [user, activeTab, authFetch, sirket, showOnlyOpenNotes])

  useEffect(() => {
    fetchAllNotes()
  }, [fetchAllNotes])

  const openCariByCode = async (cariKodu: string) => {
    const existing = items.find((c) => c.cari_kodu === cariKodu)
    if (existing) {
      setSelectedCari(existing)
      return
    }
    try {
      const res = await authFetch(
        `/api/admin/cari/${encodeURIComponent(cariKodu)}?sirket=${encodeURIComponent(sirket)}&yil=${activeCompanyMeta.defaultYear}`
      )
      const json = await res.json()
      if (!res.ok) {
        showToast('error', json.error || 'Cari kartı açılamadı.')
        return
      }
      if (json?.cari) setSelectedCari(json.cari as CariHesapRow)
    } catch {
      showToast('error', 'Sunucu bağlantı hatası.')
    }
  }

  const handleExportExcel = async () => {
    setExporting(true)
    try {
      const params = new URLSearchParams({
        sirket,
        durum,
        sort,
        export: '1',
      })
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim())
      if (ilFilter) params.set('il', ilFilter)
      if (grupFilter) params.set('grup', grupFilter)
      const res = await authFetch(`/api/admin/cari?${params.toString()}`)
      const json = await res.json()
      if (!res.ok) {
        showToast('error', json.error || 'Dışa aktarım verileri alınamadı.')
        return
      }
      const rows = (json.items || []) as CariHesapRow[]
      if (rows.length === 0) {
        showToast('info', 'Dışa aktarılacak kayıt bulunamadı.')
        return
      }

      try {
        const XLSX = await import('xlsx')
        const wb = XLSX.utils.book_new()
        const sheetRows = rows.map((c) => {
          const status = formatBakiyeStatus(c.aktif_bakiye)
          return {
            'Cari Kodu': c.cari_kodu,
            'Ünvan / Ad Soyad': c.unvan,
            Yetkili: c.yetkili || '',
            Grup: c.grubu || '',
            Telefon: c.cep_telefonu || c.telefon1 || '',
            İl: c.il || '',
            İlçe: c.ilce || '',
            'Vergi Dairesi': c.vergi_dairesi || '',
            'Vergi No': c.vergi_no || c.tc_kimlik_no || '',
            'Aktif Yıl Borç (TL)': Number(c.aktif_borc || 0),
            'Aktif Yıl Alacak (TL)': Number(c.aktif_alacak || 0),
            'Güncel Bakiye (TL)': Number(c.aktif_bakiye || 0),
            Durum: status.shortLabel,
            'Vadesi Geçmiş (TL)': Number(c.vadesi_gecmis_tutar || 0),
            'Açık Çek/Senet (TL)': Number(c.acik_cek_senet_tutar || 0),
            'Toplam Satış (TL)': Number(c.toplam_satis_tl || 0),
            'Toplam Alış (TL)': Number(c.toplam_alis_tl || 0),
            'Son İşlem Tarihi': c.son_islem_tarihi
              ? new Date(c.son_islem_tarihi).toLocaleDateString('tr-TR')
              : '',
          }
        })
        const ws = XLSX.utils.json_to_sheet(sheetRows)
        XLSX.utils.book_append_sheet(wb, ws, 'Cari Hesaplar')
        XLSX.writeFile(wb, `Akdag_Cari_Listesi_${sirket}_${new Date().toISOString().slice(0, 10)}.xlsx`)
        showToast('success', `${rows.length} cari kayıt Excel (.xlsx) olarak indirildi.`)
      } catch {
        const csv = buildCariListCsv(rows)
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `Akdag_Cari_Listesi_${sirket}_${new Date().toISOString().slice(0, 10)}.csv`
        a.click()
        URL.revokeObjectURL(url)
        showToast('info', `${rows.length} kayıt CSV olarak indirildi.`)
      }
    } catch {
      showToast('error', 'Dışa aktarım sırasında hata oluştu.')
    } finally {
      setExporting(false)
    }
  }

  const activeSync = useMemo(
    () => syncStatuses.find((s) => s.sirket_kodu === sirket) || null,
    [syncStatuses, sirket]
  )

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const todayStr = new Date().toISOString().slice(0, 10)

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
              Akdağ Cari Girişi
            </h1>
            <p className="text-white/45 text-sm mt-1">
              Bu modüle yalnızca yetkili yöneticiler erişebilir.
            </p>
          </div>
          <div className="bg-[#141414] border border-white/10 rounded-xl p-6">
            {authError && (
              <div className="mb-4 p-3 rounded-lg bg-red-500/15 border border-red-500/30 text-red-400 text-xs font-medium">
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
    <div className="cari-root min-h-screen bg-[#0A0A0A] text-white pb-24">
      {/* Üst Başlık (Global h-20 navbar'ın altında tam görünür) */}
      <header className="relative z-20 bg-[#0F0F0F] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="p-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/70 hover:text-white transition-colors"
              title="Admin Paneline Dön"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-brand-red" />
                <h1 className="font-display font-black text-lg sm:text-xl uppercase tracking-wider text-white">
                  Akdağ Cari
                </h1>
                {activeSync && (
                  <span
                    className={`hidden sm:inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      activeSync.son_durum === 'basarili'
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                        : activeSync.son_durum === 'hata'
                          ? 'bg-red-500/15 border-red-500/35 text-red-400'
                          : 'bg-amber-500/15 border-amber-500/35 text-amber-400'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        activeSync.son_durum === 'basarili'
                          ? 'bg-emerald-400'
                          : activeSync.son_durum === 'hata'
                            ? 'bg-red-400'
                            : 'bg-amber-400 animate-pulse'
                      }`}
                    />
                    {activeSync.son_senkron_tarihi
                      ? `Canlı • ${new Date(activeSync.son_senkron_tarihi).toLocaleString('tr-TR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'Senkron Bekleniyor'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/45">
                Firma &amp; kişi hesapları, ekstreler ve ürün satış geçmişi
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Şirket Seçici */}
            <div data-tour="companies" className="flex items-center bg-[#181818] border border-white/10 rounded-lg p-0.5">
              {COMPANIES.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => {
                    setSirket(c.code)
                    setCekYil(String(c.defaultYear))
                    setProductYear('tumu')
                    setPage(1)
                    setIlFilter('')
                    setGrupFilter('')
                  }}
                  className={`px-3 py-1.5 rounded-md text-[11px] font-display font-bold uppercase tracking-wider transition-colors ${
                    sirket === c.code
                      ? 'bg-brand-red text-white'
                      : 'text-white/55 hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              ))}
              <CariHelpTip
                title="Şirket Defterleri"
                description={'Akdağ Elektronik: Günlük aktif hesaplar (2022–2026).\nAkdağ Resmi: Resmi faturalı hesaplar (2015–2026).\nArşiv (2017–2021): Eski dönem kayıtları (salt okunur bakmak için).'}
                className="mx-1"
              />
            </div>

            <div data-tour="actions" className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTour(true)}
                className="px-3 py-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/85 flex items-center gap-1.5"
                title="Adım adım kullanım rehberini aç"
              >
                <HelpCircle className="w-3.5 h-3.5 text-brand-red" /> Rehber
              </button>

              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="px-3 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Yeni Firma
              </button>

              <button
                type="button"
                onClick={() => setShowVirmanModal(true)}
                className="px-3 py-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/85 flex items-center gap-1.5"
                title="İki cari hesap arasında virman / mahsup transferi yap"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400" /> Virman
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={handleExportExcel}
                className="px-3 py-2 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-50 border border-white/10 text-xs font-semibold text-white/85 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" /> {exporting ? 'Hazırlanıyor...' : 'Excel (.xlsx)'}
              </button>

              <button
                type="button"
                onClick={() => {
                  fetchCariler()
                  fetchCekSenet()
                  fetchProductHistory()
                  fetchAllNotes()
                }}
                className="p-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/75 hover:text-white"
                title="Yenile"
              >
                <RefreshCw className={`w-4 h-4 ${loading || cekLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Ana Sekmeler (Global h-20 navbar'ın hemen altında sabitlenir) */}
      <div data-tour="tabs" className="sticky top-20 z-30 bg-[#0F0F0F]/95 backdrop-blur-md border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex overflow-x-auto gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('cariler')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'cariler'
                ? 'border-brand-red text-white'
                : 'border-transparent text-white/45 hover:text-white/80'
            }`}
          >
            <Users className="w-4 h-4" /> Firma &amp; Kişiler ({kpi.toplamCariSayisi})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('kasa')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'kasa'
                ? 'border-brand-red text-white'
                : 'border-transparent text-white/45 hover:text-white/80'
            }`}
          >
            <Landmark className="w-4 h-4" /> Kasa &amp; Banka
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ceksenet')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'ceksenet'
                ? 'border-brand-red text-white'
                : 'border-transparent text-white/45 hover:text-white/80'
            }`}
          >
            <CreditCard className="w-4 h-4" /> Çek &amp; Senet
            {kpi.acikCekSenetSayisi > 0 && (
              <span
                className={`px-1.5 py-0.5 text-[10px] rounded-full font-black ${
                  kpi.vadesiGecmisCekSayisi > 0
                    ? 'bg-red-600 text-white'
                    : 'bg-amber-500/25 text-amber-300'
                }`}
              >
                {kpi.acikCekSenetSayisi}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('urunler')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'urunler'
                ? 'border-brand-red text-white'
                : 'border-transparent text-white/45 hover:text-white/80'
            }`}
          >
            <Package className="w-4 h-4" /> Ürün Satış Geçmişi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analiz')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'analiz'
                ? 'border-brand-red text-white'
                : 'border-transparent text-white/45 hover:text-white/80'
            }`}
          >
            <BarChart3 className="w-4 h-4" /> Finansal Analiz
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notlar')}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'notlar'
                ? 'border-brand-red text-white'
                : 'border-transparent text-white/45 hover:text-white/80'
            }`}
          >
            <Bell className="w-4 h-4" /> Takip &amp; Hatırlatmalar
            {pendingReminders.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-brand-red text-white font-black">
                {pendingReminders.length}
              </span>
            )}
          </button>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Kurulum Bilgilendirmesi */}
        {migrationRequired && (
          <div className="bg-[#111114] border border-amber-500/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-xs sm:text-sm text-white/75 leading-relaxed space-y-1">
                <strong className="text-white block font-display uppercase tracking-wide text-xs">
                  İlk Kurulum: Veritabanı Tabloları Hazırlanıyor
                </strong>
                <p>
                  1) <code className="bg-white/[0.06] px-1.5 py-0.5 rounded font-mono text-amber-300 text-xs">cari-programi-migration.sql</code> dosyasını Supabase SQL Editor&apos;de çalıştırın.
                </p>
                <p>
                  2) Ardından terminalde <code className="bg-white/[0.06] px-1.5 py-0.5 rounded font-mono text-emerald-300 text-xs">npm run cari:sync:full</code> çalıştırın (2015–2026 tüm 4.717 cari kart).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText('npm run cari:sync:full')
                  setCopiedCmd(true)
                  showToast('success', 'Senkron komutu panoya kopyalandı.')
                  setTimeout(() => setCopiedCmd(false), 1800)
                } catch {}
              }}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCmd ? 'Kopyalandı' : 'Komutu Kopyala'}
            </button>
          </div>
        )}

        {listError && !migrationRequired && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-red-300">
            <span>{listError}</span>
            <button
              type="button"
              onClick={() => fetchCariler()}
              className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 font-semibold flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3 h-3" /> Yeniden Dene
            </button>
          </div>
        )}

        {/* KPI Özet Kartları */}
        <div data-tour="kpis" className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('cariler')
              setDurum('alacak')
              setSort('bakiye_desc')
              setPage(1)
            }}
            className="text-left bg-[#111114] hover:border-red-500/40 border border-white/[0.08] rounded-2xl p-4 transition-all relative overflow-hidden group"
          >
            <span className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-brand-red/80 to-transparent" />
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              <span className="flex items-center gap-1">
                Toplam Alacağımız
                <CariHelpTip
                  asSpan
                  title="Toplam Alacağımız"
                  description="Müşterilerin size olan toplam borcudur. Bu karta tıkladığınızda yalnızca size borcu olan firmalar listelenir."
                />
              </span>
              <TrendingUp className="w-4 h-4 text-brand-red" />
            </div>
            <div className="font-display font-black text-xl text-brand-red mt-2 tabular-nums">
              {formatCariTl(kpi.toplamAlacak, false)}
            </div>
            {kpi.dovizToplamlar &&
              Object.entries(kpi.dovizToplamlar)
                .filter(([, v]) => v.alacak > 0.01)
                .map(([cur, v]) => (
                  <div key={cur} className="text-[10px] font-mono text-sky-400 font-semibold mt-0.5 tabular-nums">
                    {formatCariCurrency(v.alacak, cur)}
                  </div>
                ))}
            <div className="text-[11px] text-white/45 mt-1">
              {kpi.alacakliSayisi} borçlu cari
              {kpi.vadesiGecmisToplam > 0.01 && (
                <span className="block text-[10px] text-amber-400 font-semibold mt-0.5">
                  Vadesi geçmiş: {formatCariTl(kpi.vadesiGecmisToplam, false)}
                </span>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('cariler')
              setDurum('borc')
              setSort('bakiye_asc')
              setPage(1)
            }}
            className="text-left bg-[#111114] hover:border-emerald-500/40 border border-white/[0.08] rounded-2xl p-4 transition-all relative overflow-hidden"
          >
            <span className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-emerald-500/80 to-transparent" />
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              <span className="flex items-center gap-1">
                Toplam Borcumuz
                <CariHelpTip
                  asSpan
                  title="Toplam Borcumuz"
                  description="Mal aldığınız tedarikçilere olan toplam borcunuzdur. Tıkladığınızda borçlu olduğunuz firmalar açılır."
                />
              </span>
              <TrendingDown className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="font-display font-black text-xl text-emerald-400 mt-2 tabular-nums">
              {formatCariTl(kpi.toplamBorc, false)}
            </div>
            {kpi.dovizToplamlar &&
              Object.entries(kpi.dovizToplamlar)
                .filter(([, v]) => v.borc > 0.01)
                .map(([cur, v]) => (
                  <div key={cur} className="text-[10px] font-mono text-sky-400 font-semibold mt-0.5 tabular-nums">
                    {formatCariCurrency(v.borc, cur)}
                  </div>
                ))}
            <div className="text-[11px] text-white/45 mt-1">{kpi.borcluSayisi} alacaklı cari</div>
          </button>

          <div className="bg-[#111114] border border-white/[0.08] rounded-2xl p-4 relative overflow-hidden">
            <span className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-sky-500/70 to-transparent" />
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              <span className="flex items-center gap-1">
                Net Cari Durum
                <CariHelpTip
                  title="Net Cari Durum"
                  description="Toplam Alacağımız eksi Toplam Borcumuz sonucudur. Artı (+) ise toplamda alacaklısınız, eksi (-) ise borçlusunuz demektir."
                />
              </span>
              <Wallet className="w-4 h-4 text-sky-400" />
            </div>
            <div
              className={`font-display font-black text-xl mt-2 tabular-nums ${
                kpi.netDurum >= 0 ? 'text-white' : 'text-emerald-400'
              }`}
            >
              {kpi.netDurum >= 0 ? '+' : '-'}
              {formatCariTl(Math.abs(kpi.netDurum), false)}
            </div>
            {kpi.dovizToplamlar &&
              Object.entries(kpi.dovizToplamlar)
                .filter(([, v]) => Math.abs(v.net) > 0.01)
                .map(([cur, v]) => (
                  <div key={cur} className="text-[10px] font-mono text-sky-400 font-semibold mt-0.5 tabular-nums">
                    {v.net >= 0 ? '+' : '-'}
                    {formatCariCurrency(Math.abs(v.net), cur)}
                  </div>
                ))}
            <div className="text-[11px] text-white/45 mt-1">
              {kpi.netDurum >= 0 ? 'Net alacak pozisyonu' : 'Net borç pozisyonu'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTab('ceksenet')
              setCekDurum('acik')
            }}
            className="text-left bg-[#111114] hover:border-purple-500/40 border border-white/[0.08] rounded-2xl p-4 transition-all relative overflow-hidden"
          >
            <span className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-purple-500/80 to-transparent" />
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              <span className="flex items-center gap-1">
                Açık Çek &amp; Senet
                <CariHelpTip
                  asSpan
                  title="Açık Çek & Senet"
                  description="Henüz ödenmemiş veya tahsil edilmemiş çek ve senetlerin toplamıdır. Tıklayınca vadesi geçen ve yaklaşan evrakları görürsünüz."
                />
              </span>
              <CreditCard className="w-4 h-4 text-purple-400" />
            </div>
            <div className="font-display font-black text-xl text-purple-300 mt-2 tabular-nums">
              {formatCariTl(kpi.acikCekSenetToplam, false)}
            </div>
            <div className="text-[11px] text-white/45 mt-1">
              {kpi.acikCekSenetSayisi} açık evrak
              {kpi.vadesiGecmisCekSayisi > 0 ? (
                <span className="text-red-400 font-semibold"> • {kpi.vadesiGecmisCekSayisi} gecikmiş</span>
              ) : kpi.yaklasanCekSayisi > 0 ? (
                <span className="text-amber-400 font-semibold"> • {kpi.yaklasanCekSayisi} yaklaşan</span>
              ) : null}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('notlar')}
            className="text-left bg-[#111114] hover:border-amber-500/40 border border-white/[0.08] rounded-2xl p-4 transition-all col-span-2 lg:col-span-1 relative overflow-hidden"
          >
            <span className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-amber-500/80 to-transparent" />
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              <span className="flex items-center gap-1">
                Takip Hatırlatma
                <CariHelpTip
                  asSpan
                  title="Takip Hatırlatma"
                  description="Firmaların kartına eklediğiniz ödeme sözü ve hatırlatma notlarının sayısıdır. Tıklayınca bekleyen notlar açılır."
                />
              </span>
              <Bell className="w-4 h-4 text-amber-400" />
            </div>
            <div className="font-display font-black text-xl text-amber-400 mt-2 tabular-nums">
              {pendingReminders.length}
            </div>
            <div className="text-[11px] text-white/45 mt-1">Açık not / ödeme sözü</div>
          </button>
        </div>

        {/* ═══════════════════════════════════════════════════════════
            SEKME 1: FİRMA & KİŞİLER (CARİ LİSTESİ)
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'cariler' && (
          <div className="space-y-4">
            {/* Arama & Filtreler */}
            <div data-tour="filters" className="bg-[#141414] border border-white/10 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-1">
                <span className="text-[11px] font-semibold text-white/55 flex items-center gap-1.5">
                  Arama ve Hızlı Filtreler
                  <CariHelpTip
                    title="Arama & Filtreleme"
                    description={'Firma adı, kişi adı, telefon, vergi no veya şehir yazıp anında arayabilirsiniz.\nAlttaki düğmelerle yalnızca Alacağımız, Borcumuz veya Vadesi Geçmiş firmaları süzebilirsiniz.'}
                  />
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-brand-red absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Firma adı, kişi, cari kodu, telefon, vergi no veya şehir ara..."
                    className="input-dark rounded-lg pl-10 pr-9 py-2.5 text-sm"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <select
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value)
                    setPage(1)
                  }}
                  className="input-dark rounded-lg sm:w-56 px-3 py-2.5 text-xs"
                >
                  <option value="bakiye_desc">En Yüksek Alacağımız</option>
                  <option value="vade_desc">Vadesi Geçmiş (Yüksek → Düşük)</option>
                  <option value="bakiye_asc">En Yüksek Borcumuz</option>
                  <option value="satis_desc">En Çok Alışveriş Yapan</option>
                  <option value="son_islem_desc">En Son İşlem Gören</option>
                  <option value="unvan_asc">Alfabetik (A → Z)</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/5">
                {(
                  [
                    { id: 'acik' as DurumFilter, label: `Açık Bakiyeler (${kpi.acikCariSayisi})` },
                    { id: 'alacak' as DurumFilter, label: `Alacağımız (${kpi.alacakliSayisi})` },
                    { id: 'vadesi_gecmis' as DurumFilter, label: `Vadesi Geçmiş (${kpi.vadesiGecmisCariSayisi})` },
                    { id: 'borc' as DurumFilter, label: `Borcumuz (${kpi.borcluSayisi})` },
                    { id: 'hepsi' as DurumFilter, label: `Tümü (${kpi.toplamCariSayisi})` },
                    { id: 'kapali' as DurumFilter, label: 'Kapalı' },
                    ...(kpi.riskliSayisi > 0
                      ? [{ id: 'riskli' as DurumFilter, label: `Riskli (${kpi.riskliSayisi})` }]
                      : []),
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setDurum(chip.id)
                      setPage(1)
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-display font-bold uppercase tracking-wider border transition-colors ${
                      durum === chip.id
                        ? 'bg-brand-red border-brand-red text-white'
                        : 'bg-[#181818] border-white/10 text-white/60 hover:text-white'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}

                {iller.length > 0 && (
                  <select
                    value={ilFilter}
                    onChange={(e) => {
                      setIlFilter(e.target.value)
                      setPage(1)
                    }}
                    className="input-dark rounded-lg w-auto px-2.5 py-1.5 text-xs ml-auto"
                  >
                    <option value="">Tüm İller</option>
                    {iller.map((il) => (
                      <option key={il} value={il}>
                        {il}
                      </option>
                    ))}
                  </select>
                )}

                {gruplar.length > 0 && (
                  <select
                    value={grupFilter}
                    onChange={(e) => {
                      setGrupFilter(e.target.value)
                      setPage(1)
                    }}
                    className="input-dark rounded-lg w-auto px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Tüm Gruplar</option>
                    {gruplar.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                )}
                {(search || ilFilter || grupFilter || durum !== 'acik') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('')
                      setDebouncedSearch('')
                      setIlFilter('')
                      setGrupFilter('')
                      setDurum('acik')
                      setSort('bakiye_desc')
                      setPage(1)
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white/55 hover:text-white bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] flex items-center gap-1"
                  >
                    <X className="w-3 h-3" /> Temizle
                  </button>
                )}
              </div>
            </div>

            {/* Cari Tablosu */}
            <div className="bg-[#111114] border border-white/[0.08] rounded-2xl overflow-hidden">
              {loading && items.length === 0 ? (
                <div className="p-4 space-y-2 animate-pulse">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="h-14 rounded-xl bg-white/[0.04]" />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="py-16 text-center text-white/40 text-sm">
                  Arama ve filtrelere uygun cari hesap bulunamadı.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-[#181818] text-white/50 uppercase tracking-wider font-display text-[10px]">
                      <tr>
                        <th className="px-4 py-3">Firma / Kişi</th>
                        <th className="px-3 py-3 hidden md:table-cell">İletişim &amp; Konum</th>
                        <th className="px-3 py-3 text-right hidden lg:table-cell">Toplam Satış</th>
                        <th className="px-3 py-3 text-right hidden sm:table-cell">Son İşlem</th>
                        <th className="px-4 py-3 text-right">Güncel Bakiye</th>
                        <th className="px-3 py-3 text-right">Hızlı</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {items.map((c) => {
                        const status = formatBakiyeStatus(c.aktif_bakiye)
                        const phone = c.cep_telefonu || c.telefon1 || c.telefon2 || ''
                        const waUrl = buildCariWhatsAppUrl(
                          phone,
                          buildCariWhatsAppMessage({
                            unvan: c.unvan,
                            bakiye: c.aktif_bakiye,
                            yil: c.aktif_yil,
                            toplamBorc: c.aktif_borc,
                            toplamAlacak: c.aktif_alacak,
                          })
                        )
                        return (
                          <tr
                            key={c.id}
                            onClick={() => setSelectedCari(c)}
                            className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <div
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-[11px] font-display font-black shrink-0 border ${
                                    status.type === 'alacak'
                                      ? 'bg-red-500/10 border-red-500/25 text-red-400'
                                      : status.type === 'borc'
                                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                                        : 'bg-white/[0.04] border-white/[0.08] text-white/45'
                                  }`}
                                >
                                  {getInitials(c.unvan)}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-white line-clamp-1">
                                      {c.unvan}
                                    </span>
                                    {c.kaynak === 'web' && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/35 font-bold uppercase shrink-0">
                                        Web
                                      </span>
                                    )}
                                    {c.riskli && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/35 font-bold uppercase shrink-0">
                                        Riskli
                                      </span>
                                    )}
                                    {isCreditLimitExceeded(c) && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-600/25 text-rose-300 border border-rose-500/45 font-bold uppercase shrink-0">
                                        Limit Aşıldı
                                      </span>
                                    )}
                                    {Number(c.acik_cek_senet_sayisi || 0) > 0 && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/35 font-bold uppercase shrink-0">
                                        {c.acik_cek_senet_sayisi} Çek/Senet
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] font-mono text-white/40 mt-0.5 flex flex-wrap gap-x-2">
                                    <span>{c.cari_kodu}</span>
                                    {c.grubu && <span className="font-sans text-sky-400/80">• {c.grubu}</span>}
                                    {c.yetkili && <span className="font-sans">• {c.yetkili}</span>}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-3 py-3 hidden md:table-cell text-xs text-white/60">
                              {phone ? <div className="font-mono">{phone}</div> : <div className="text-white/25">—</div>}
                              {(c.il || c.ilce) && (
                                <div className="text-[11px] text-white/40">
                                  {[c.ilce, c.il].filter(Boolean).join(' / ')}
                                </div>
                              )}
                            </td>

                            <td className="px-3 py-3 text-right hidden lg:table-cell font-mono text-xs text-white/70 tabular-nums whitespace-nowrap">
                              {c.toplam_satis_tl > 0 ? formatCariTl(c.toplam_satis_tl, false) : '—'}
                              {c.fatura_sayisi > 0 && (
                                <div className="text-[10px] text-white/35">{c.fatura_sayisi} fatura</div>
                              )}
                            </td>

                            <td className="px-3 py-3 text-right hidden sm:table-cell font-mono text-xs text-white/55 whitespace-nowrap">
                              {c.son_islem_tarihi
                                ? new Date(c.son_islem_tarihi).toLocaleDateString('tr-TR')
                                : '—'}
                            </td>

                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div
                                className={`font-mono font-black text-sm tabular-nums ${
                                  status.type === 'alacak'
                                    ? 'text-brand-red'
                                    : status.type === 'borc'
                                      ? 'text-emerald-400'
                                      : 'text-white/45'
                                }`}
                              >
                                {formatCariTl(status.absValue)}
                              </div>
                              {c.doviz_bakiyeler &&
                                Object.entries(c.doviz_bakiyeler)
                                  .filter(([, v]) => Math.abs(v.bakiye) > 0.01)
                                  .map(([cur, v]) => (
                                    <div key={cur} className="text-[10px] font-mono text-sky-400 font-semibold tabular-nums">
                                      {formatCariCurrency(Math.abs(v.bakiye), cur)}{' '}
                                      <span className="opacity-70">{v.bakiye > 0.01 ? 'B' : 'A'}</span>
                                    </div>
                                  ))}
                              <div className="text-[10px] text-white/40">{status.shortLabel}</div>
                              {Number(c.vadesi_gecmis_tutar || 0) > 0.01 && (
                                <div className="text-[9px] text-amber-400 font-mono">
                                  Vade geçmiş: {formatCariTl(c.vadesi_gecmis_tutar, false)}
                                </div>
                              )}
                            </td>

                            <td
                              className="px-3 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1">
                                {phone && (
                                  <a
                                    href={`tel:${phone.replace(/\s+/g, '')}`}
                                    className="p-1.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/70 hover:text-emerald-400"
                                    title="Ara"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg bg-[#181818] hover:bg-emerald-600/25 border border-white/10 text-emerald-400"
                                  title="WhatsApp Mutabakat"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Sayfalama */}
              {totalPages > 1 && (
                <div className="px-4 py-3 border-t border-white/10 bg-[#121212] flex items-center justify-between text-xs text-white/55">
                  <span>
                    Toplam {total.toLocaleString('tr-TR')} kayıt • Sayfa {page} / {totalPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg bg-[#181818] border border-white/10 disabled:opacity-35 hover:bg-white/10 text-white"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="p-1.5 rounded-lg bg-[#181818] border border-white/10 disabled:opacity-35 hover:bg-white/10 text-white"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 2: ÇEK & SENET TAKİBİ
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'ceksenet' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">Alınan Açık Evrak</div>
                <div className="font-mono font-black text-lg text-emerald-400 mt-0.5">
                  {formatCariTl(cekSummary.acikAlinanToplam, false)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">Verilen Açık Evrak</div>
                <div className="font-mono font-black text-lg text-amber-400 mt-0.5">
                  {formatCariTl(cekSummary.acikVerilenToplam, false)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">Vadesi Geçmiş</div>
                <div className="font-mono font-black text-lg text-red-400 mt-0.5">
                  {formatCariTl(cekSummary.vadesiGecmisToplam, false)}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">7 Gün İçinde Vadesi Gelen</div>
                <div className="font-mono font-black text-lg text-sky-400 mt-0.5">
                  {formatCariTl(cekSummary.yaklasan7GunToplam, false)}
                </div>
              </div>
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-white/55 flex items-center gap-1.5">
                  Çek &amp; Senet Filtreleri
                  <CariHelpTip
                    title="Çek & Senet Takibi"
                    description={'Vadesi geçen çek/senetler kırmızı, 7 gün içinde dolacak olanlar sarı renkle işaretlenir.\n"+ Yeni Çek / Senet" ile yeni evrak girebilir, her satırdaki "İşlem" düğmesiyle tahsil, ödeme, ciro veya karşılıksız işlemi yapabilirsiniz.'}
                  />
                </span>
                <button
                  type="button"
                  onClick={() => setCekModalState({ mode: 'create', evrak: null })}
                  className="px-3 py-1.5 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Yeni Çek / Senet
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-brand-red absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={cekQuery}
                    onChange={(e) => setCekQuery(e.target.value)}
                    placeholder="Evrak no, firma, banka veya açıklama ara..."
                    className="input-dark rounded-lg pl-10 pr-4 py-2 text-xs"
                  />
                </div>
                <select
                  value={cekYil}
                  onChange={(e) => setCekYil(e.target.value)}
                  className="input-dark rounded-lg w-auto px-3 py-2 text-xs font-mono"
                >
                  {activeCompanyMeta.years.map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                  <option value="tumu">Tüm Yıllar</option>
                </select>
                <select
                  value={cekYon}
                  onChange={(e) => setCekYon(e.target.value as 'tumu' | 'alinan' | 'verilen')}
                  className="input-dark rounded-lg w-auto px-3 py-2 text-xs"
                >
                  <option value="tumu">Alınan &amp; Verilen</option>
                  <option value="alinan">Sadece Alınan</option>
                  <option value="verilen">Sadece Verilen</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/5">
                {(
                  [
                    { id: 'acik' as CekDurumFilter, label: `Açık (${cekSummary.acikSayi})` },
                    { id: 'vadesi_gecmis' as CekDurumFilter, label: 'Vadesi Geçmiş' },
                    { id: 'yaklasan' as CekDurumFilter, label: '7 Gün İçi' },
                    { id: 'odendi' as CekDurumFilter, label: 'Ödenen / Kapalı' },
                    { id: 'tumu' as CekDurumFilter, label: `Tümü (${cekSummary.toplamSayi})` },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setCekDurum(chip.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-display font-bold uppercase tracking-wider border transition-colors ${
                      cekDurum === chip.id
                        ? 'bg-brand-red border-brand-red text-white'
                        : 'bg-[#181818] border-white/10 text-white/60 hover:text-white'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
              {cekLoading ? (
                <div className="py-14 text-center text-white/45 text-sm">Çek ve senetler yükleniyor...</div>
              ) : cekRows.length === 0 ? (
                <div className="py-14 text-center text-white/40 text-sm">
                  Seçili filtrelere uygun çek veya senet bulunamadı.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#181818] text-white/50 uppercase tracking-wider font-display text-[10px]">
                      <tr>
                        <th className="px-4 py-3">Evrak No</th>
                        <th className="px-3 py-3">Firma / Kişi</th>
                        <th className="px-3 py-3">Tür &amp; Banka</th>
                        <th className="px-3 py-3">Vade</th>
                        <th className="px-3 py-3">Durum</th>
                        <th className="px-3 py-3 text-right">Tutar</th>
                        <th className="px-3 py-3 text-right">Kalan</th>
                        <th className="px-3 py-3 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {cekRows.map((cs) => {
                        const vIso = cs.vade_tarihi ? cs.vade_tarihi.slice(0, 10) : null
                        const isOverdue = Boolean(cs.acik_mi && vIso && vIso < todayStr)
                        const plus7Str = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
                        const isSoon = Boolean(cs.acik_mi && vIso && vIso >= todayStr && vIso <= plus7Str)
                        return (
                          <tr
                            key={cs.id}
                            onClick={() => openCariByCode(cs.cari_kodu)}
                            className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-2.5 font-mono font-bold text-white whitespace-nowrap">
                              <div>{cs.evrak_no || '—'}</div>
                              <div className="text-[10px] text-white/35">{cs.yil}</div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-white">{cs.cari_unvan || cs.cari_kodu}</div>
                              <div className="text-[10px] text-white/40 font-mono">
                                {cs.cari_kodu} {cs.cari_il ? `• ${cs.cari_il}` : ''}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-1.5 text-white/90">
                                <span>{cs.evrak_turu}</span>
                                <span
                                  className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${
                                    cs.yon === 'alinan'
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : 'bg-amber-500/15 text-amber-300'
                                  }`}
                                >
                                  {cs.yon === 'alinan' ? 'Alınan' : 'Verilen'}
                                </span>
                                {cs.protesto_oldu && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-600/30 text-red-300 border border-red-500/40 font-bold">
                                    PROTESTO
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-white/40">
                                {[cs.banka_adi, cs.banka_subesi, cs.kasa_adi].filter(Boolean).join(' • ') || '—'}
                              </div>
                            </td>
                            <td
                              className={`px-3 py-2.5 font-mono whitespace-nowrap ${
                                isOverdue ? 'text-red-400 font-bold' : isSoon ? 'text-amber-300 font-bold' : 'text-white/70'
                              }`}
                            >
                              {cs.vade_tarihi ? new Date(cs.vade_tarihi).toLocaleDateString('tr-TR') : '—'}
                              {isOverdue && <span className="block text-[9px] text-red-400">GECİKMİŞ</span>}
                              {isSoon && <span className="block text-[9px] text-amber-300">YAKLAŞIYOR</span>}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded font-semibold border ${
                                  cs.acik_mi
                                    ? isOverdue
                                      ? 'bg-red-500/15 text-red-400 border-red-500/35'
                                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                }`}
                              >
                                {cs.evrak_durumu}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-white whitespace-nowrap">
                              {formatCariTl(cs.tutar)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-amber-300 whitespace-nowrap">
                              {cs.acik_mi ? formatCariTl(cs.kalan_tutar || cs.tutar) : '0,00 ₺'}
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setCekModalState({ mode: 'action', evrak: cs })
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[#181818] hover:bg-purple-500/20 border border-white/10 hover:border-purple-500/40 text-[10px] font-bold text-purple-300"
                              >
                                İşlem
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 3: ÜRÜN SATIŞ GEÇMİŞİ (KİM NE ALDI?)
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'urunler' && (
          <div className="space-y-4">
            <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-brand-red absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="Ürün adı, marka, stok kodu veya fatura no yazın (örn: Shure, Midas, Westa)..."
                  className="input-dark rounded-lg pl-10 pr-4 py-2.5 text-sm"
                />
              </div>
              <CariHelpTip
                title="Ürün Satış Geçmişi"
                description={'Bir ürün veya marka adı yazın (örn: Shure, Midas). O ürünün hangi firmaya, hangi tarihte ve kaça satıldığını hemen listeler.\nSatıra tıklarsanız o firmanın hesap kartı açılır.'}
                size="md"
              />
              <select
                value={productYear}
                onChange={(e) => setProductYear(e.target.value)}
                className="input-dark rounded-lg w-auto px-3 py-2.5 text-xs font-mono"
              >
                <option value="tumu">Tüm Yıllar</option>
                {activeCompanyMeta.years.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>
              <select
                value={productType}
                onChange={(e) => setProductType(e.target.value)}
                className="input-dark rounded-lg w-auto px-3 py-2.5 text-xs"
              >
                <option value="">Tüm Fatura Türleri</option>
                <option value="Satış Faturası">Satış Faturaları</option>
                <option value="Alış Faturası">Alış Faturaları</option>
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">Eşleşen Satır</div>
                <div className="font-mono font-black text-lg text-white mt-0.5">
                  {productSummary.satirSayisi}
                  {productSummary.totalCount > productSummary.satirSayisi && (
                    <span className="text-xs font-normal text-white/40"> / {productSummary.totalCount}</span>
                  )}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">Toplam Miktar</div>
                <div className="font-mono font-black text-lg text-sky-400 mt-0.5">{productSummary.toplamAdet}</div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">Farklı Firma / Kişi</div>
                <div className="font-mono font-black text-lg text-amber-400 mt-0.5">{productSummary.benzersizCari}</div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
                <div className="text-[10px] uppercase text-white/45 font-semibold">Toplam Tutar</div>
                <div className="font-mono font-black text-lg text-emerald-400 mt-0.5">
                  {formatCariTl(productSummary.toplamTl, false)}
                </div>
              </div>
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
              {productLoading ? (
                <div className="py-16 text-center text-white/45 text-sm">Aranıyor...</div>
              ) : productRows.length === 0 ? (
                <div className="py-16 text-center text-white/40 text-sm">Eşleşen ürün hareketi bulunamadı.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#181818] text-white/50 uppercase tracking-wider font-display text-[10px]">
                      <tr>
                        <th className="px-4 py-3">Tarih</th>
                        <th className="px-3 py-3">Firma / Kişi</th>
                        <th className="px-3 py-3">Ürün / Hizmet</th>
                        <th className="px-3 py-3">Tür / Belge</th>
                        <th className="px-3 py-3 text-right">Miktar</th>
                        <th className="px-4 py-3 text-right">Toplam (KDV D.)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {productRows.map((r) => (
                        <tr
                          key={r.id}
                          onClick={() => openCariByCode(r.cari_kodu)}
                          className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-2.5 font-mono text-white/65 whitespace-nowrap">
                            {new Date(r.tarih).toLocaleDateString('tr-TR')}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-white">{r.cari_unvan}</div>
                            <div className="text-[10px] text-white/40">
                              {[r.cari_il, r.cari_telefon].filter(Boolean).join(' • ') || r.cari_kodu}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="text-white/90 font-medium">{r.urun_adi}</div>
                            {r.stok_kodu && (
                              <div className="text-[10px] font-mono text-white/40">{r.stok_kodu}</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                r.fatura_turu.includes('Satış')
                                  ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                                  : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                              }`}
                            >
                              {r.fatura_turu}
                            </span>
                            <div className="text-[10px] font-mono text-white/40 mt-0.5">
                              {r.fatura_no || '—'}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-white whitespace-nowrap">
                            {r.miktar} {r.birim || 'AD'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                            {formatCariTl(r.kdvli_toplam_tl || r.toplam_tl)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME: KASA, BANKA & POS NAKİT AKIŞI
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'kasa' && (
          <CariKasaBankaTab
            sirket={sirket}
            sirketAdi={activeCompanyMeta.label}
            availableYears={activeCompanyMeta.years}
            defaultYear={activeCompanyMeta.defaultYear}
            authFetch={authFetch}
            onOpenCari={(code) => openCariByCode(code)}
            onToast={showToast}
          />
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 4: FİNANSAL ANALİZ (RECHARTS)
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'analiz' && (
          <CariAnalyticsTab
            sirket={sirket}
            availableYears={activeCompanyMeta.years}
            defaultYear={activeCompanyMeta.defaultYear}
            authFetch={authFetch}
            onOpenCari={(code) => openCariByCode(code)}
          />
        )}

        {/* ═══════════════════════════════════════════════════════════
            SEKME 5: TAKİP & HATIRLATMALAR
           ═══════════════════════════════════════════════════════════ */}
        {activeTab === 'notlar' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base uppercase tracking-wider text-white flex items-center gap-2">
                Ödeme Sözleri &amp; Cari Takip Notları
                <CariHelpTip
                  title="Takip & Hatırlatma Notları"
                  description="Herhangi bir firmanın kartına girip 'Cuma günü 20.000 TL ödeyecek' gibi hatırlatma notları ekleyebilirsiniz. Tarih geçtiğinde kırmızı uyarı verir."
                />
              </h2>
              <button
                type="button"
                onClick={() => setShowOnlyOpenNotes((p) => !p)}
                className="px-3 py-1.5 rounded-lg bg-[#181818] border border-white/10 text-xs font-semibold text-white/80 hover:text-white"
              >
                {showOnlyOpenNotes ? 'Tamamlananları da Göster' : 'Sadece Açık Notlar'}
              </button>
            </div>

            {notesLoading ? (
              <div className="py-14 text-center text-white/45 text-sm">Yükleniyor...</div>
            ) : allNotes.length === 0 ? (
              <div className="py-14 text-center text-white/40 text-sm bg-[#141414] border border-dashed border-white/10 rounded-xl">
                Takip notu bulunmuyor. Herhangi bir firma kartını açarak ödeme sözü veya hatırlatma notu ekleyebilirsiniz.
              </div>
            ) : (
              <div className="grid gap-2.5">
                {allNotes.map((n) => {
                  const isOverdue = !n.tamamlandi && n.hatirlatma_tarihi && n.hatirlatma_tarihi < todayStr
                  return (
                    <div
                      key={n.id}
                      className={`bg-[#141414] border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        n.tamamlandi
                          ? 'border-white/5 opacity-60'
                          : isOverdue
                            ? 'border-red-500/45'
                            : 'border-white/10'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openCariByCode(n.cari_kodu)}
                            className="font-display font-bold text-sm text-white hover:text-brand-red transition-colors text-left"
                          >
                            {n.cari_unvan || n.cari_kodu}
                          </button>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold uppercase border ${
                              n.oncelik === 'yuksek'
                                ? 'bg-red-500/15 text-red-400 border-red-500/35'
                                : n.oncelik === 'dusuk'
                                  ? 'bg-white/5 text-white/50 border-white/10'
                                  : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            }`}
                          >
                            {n.oncelik === 'yuksek'
                              ? 'Yüksek'
                              : n.oncelik === 'dusuk'
                                ? 'Düşük'
                                : 'Normal'}
                          </span>
                          {n.hatirlatma_tarihi && (
                            <span
                              className={`text-[11px] font-mono font-semibold ${
                                isOverdue ? 'text-red-400' : 'text-sky-400'
                              }`}
                            >
                              {isOverdue ? 'GECİKMİŞ: ' : 'Hatırlatma: '}
                              {new Date(n.hatirlatma_tarihi).toLocaleDateString('tr-TR')}
                            </span>
                          )}
                        </div>
                        <p className={`text-sm ${n.tamamlandi ? 'line-through text-white/45' : 'text-white/85'}`}>
                          {n.not_metni}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await authFetch('/api/admin/cari/notlar', {
                                method: 'PATCH',
                                body: JSON.stringify({ id: n.id, tamamlandi: !n.tamamlandi }),
                              })
                              if (!res.ok) {
                                const j = await res.json().catch(() => ({}))
                                showToast('error', j.error || 'Not güncellenemedi.')
                                return
                              }
                              showToast(
                                'info',
                                n.tamamlandi ? 'Not tekrar açıldı.' : 'Not tamamlandı olarak işaretlendi.'
                              )
                              fetchAllNotes()
                              fetchCariler()
                            } catch {
                              showToast('error', 'Sunucu bağlantı hatası.')
                            }
                          }}
                          className="p-2 rounded-lg bg-[#181818] hover:bg-emerald-500/20 border border-white/10 text-emerald-400"
                          title={n.tamamlandi ? 'Tekrar aç' : 'Tamamlandı'}
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm('Bu notu silmek istiyor musunuz?')) return
                            try {
                              const res = await authFetch(`/api/admin/cari/notlar?id=${encodeURIComponent(n.id)}`, {
                                method: 'DELETE',
                              })
                              if (!res.ok) {
                                const j = await res.json().catch(() => ({}))
                                showToast('error', j.error || 'Not silinemedi.')
                                return
                              }
                              showToast('info', 'Takip notu silindi.')
                              fetchAllNotes()
                              fetchCariler()
                            } catch {
                              showToast('error', 'Sunucu bağlantı hatası.')
                            }
                          }}
                          className="p-2 rounded-lg bg-[#181818] hover:bg-red-500/20 border border-white/10 text-white/45 hover:text-red-400"
                          title="Sil"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Cari Detay Çekmecesi */}
      {selectedCari && (
        <CariDetailDrawer
          sirket={sirket}
          initialCari={selectedCari}
          authFetch={authFetch}
          onClose={() => setSelectedCari(null)}
          onToast={showToast}
          onDeleted={() => fetchCariler()}
          onNotesChanged={() => {
            fetchCariler()
            if (activeTab === 'notlar') fetchAllNotes()
          }}
        />
      )}

      {/* Yeni Firma / Cari Ekleme Modalı */}
      {showCreateModal && (
        <CariCreateModal
          sirket={sirket}
          authFetch={authFetch}
          onClose={() => setShowCreateModal(false)}
          onCreated={(newCari, meta) => {
            setShowCreateModal(false)
            if (meta?.v4MigrationPending) {
              showToast(
                'info',
                `"${newCari.unvan}" eklendi. Limit / Vade / IBAN alanları için cari-programi-v4-migration.sql dosyasını çalıştırın.`
              )
            } else {
              showToast('success', `"${newCari.unvan}" (${newCari.cari_kodu}) eklendi.`)
            }
            fetchCariler()
            setSelectedCari(newCari)
          }}
        />
      )}

      {/* Çek / Senet Ekleme & İşlem Modalı */}
      {cekModalState && (
        <CariCekSenetModal
          mode={cekModalState.mode}
          sirket={sirket}
          evrak={cekModalState.evrak}
          odemeKanallari={odemeKanallari}
          authFetch={authFetch}
          onClose={() => setCekModalState(null)}
          onSuccess={(msg) => {
            showToast('success', msg)
            fetchCekSenet()
            fetchCariler()
          }}
        />
      )}

      {/* Cari Virman / Mahsup Modalı */}
      {showVirmanModal && (
        <CariVirmanModal
          sirket={sirket}
          authFetch={authFetch}
          onClose={() => setShowVirmanModal(false)}
          onSuccess={(msg) => {
            showToast('success', msg)
            fetchCariler()
          }}
        />
      )}

      {/* Adım Adım Kullanım Rehberi */}
      <CariOnboardingTour open={showTour} onClose={() => setShowTour(false)} />

      {/* Sağ alt Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[150] px-4 py-3 rounded-xl border shadow-2xl backdrop-blur-md text-xs font-semibold flex items-center gap-2.5 max-w-sm ${
            toast.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
              : toast.type === 'error'
                ? 'bg-red-950/90 border-red-500/40 text-red-200'
                : 'bg-[#18181D]/95 border-white/15 text-white'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              toast.type === 'success'
                ? 'bg-emerald-400'
                : toast.type === 'error'
                  ? 'bg-red-400'
                  : 'bg-sky-400'
            }`}
          />
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 text-white/45 hover:text-white"
            aria-label="Bildirimi kapat"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
