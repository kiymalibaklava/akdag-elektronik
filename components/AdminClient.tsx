'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import { createClient } from '@/lib/supabase'
import { LogOut, Package, Users, FileText, ShoppingBag, LayoutDashboard, Layers, Database, Mail, Hammer, Tablet, Wallet, FileSpreadsheet } from 'lucide-react'
import Link from 'next/link'
import dynamic from 'next/dynamic'

const AdminDashboard = dynamic(() => import('./AdminDashboard'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminSiparisler = dynamic(() => import('./AdminSiparisler'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminAddProduct = dynamic(() => import('./AdminAddProduct'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminProductList = dynamic(() => import('./AdminProductList'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminProposalManager = dynamic(() => import('./AdminProposalManager'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminWolvoxQueue = dynamic(() => import('./AdminWolvoxQueue'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminExcelImporter = dynamic(() => import('./AdminExcelImporter'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminBayiYonetim = dynamic(() => import('./AdminBayiYonetim'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminCampaignManager = dynamic(() => import('./AdminCampaignManager'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminBanners = dynamic(() => import('./AdminBanners'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})
const AdminProjeTalepleri = dynamic(() => import('./AdminProjeTalepleri'), {
  loading: () => <div className="py-10 flex justify-center"><div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" /></div>
})

import AdminLoginForm from './AdminLoginForm'
import type { User, Session, AuthChangeEvent } from '@supabase/supabase-js'
import { LIGHT_PRODUCT_FIELDS } from '@/lib/product-queries'

interface AdminClientProps {
  onSuccess?: () => void
}

interface Product {
  id: string
  ad: string
  kategori: string
  fotograflar: string[]
  fiyat?: number
  bayi_fiyati?: number
  stok_durumu?: string
  fiyat_guncelleme?: string
}

type Tab = 'dashboard' | 'siparisler' | 'urunler' | 'excel' | 'teklif' | 'bayiler' | 'basvurular' | 'wolvox' | 'kampanya' | 'banner' | 'projeler'

export default function AdminClient({ onSuccess }: AdminClientProps) {
  const [user, setUser] = useState<User | null>(null)
  const [refreshTrigger, setRefreshTrigger] = useState(0)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<Tab>('dashboard')
  const [bekleyenSiparis, setBekleyenSiparis] = useState(0)
  const [bekleyenProje, setBekleyenProje] = useState(0)
  const [bekleyenExcel, setBekleyenExcel] = useState(0)
  const supabase = useRef(createClient()).current
  const onSuccessRef = useRef(onSuccess)
  useEffect(() => {
    onSuccessRef.current = onSuccess
  }, [onSuccess])

  const loadCounts = useCallback(async () => {
    const { count: siparisCount } = await supabase.from('siparisler').select('id', { count: 'exact', head: true }).eq('durum', 'beklemede')
    setBekleyenSiparis(siparisCount || 0)

    const { count: projeCount } = await supabase.from('proje_talepleri').select('id', { count: 'exact', head: true }).eq('durum', 'yeni')
    setBekleyenProje(projeCount || 0)

    try {
      const { count: excelCount, error: excelErr } = await supabase
        .from('excel_urun_taslaklari')
        .select('id', { count: 'exact', head: true })
        .eq('durum', 'beklemede')
      if (!excelErr) setBekleyenExcel(excelCount || 0)
    } catch {}
  }, [supabase])

  const checkAdmin = useCallback(async (userId: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase
        .from('site_admins')
        .select('user_id')
        .eq('user_id', userId)
        .maybeSingle()
      if (error) {
        console.error('Admin kontrol hatası:', error)
        return false
      }
      return !!data?.user_id
    } catch {
      return false
    }
  }, [supabase])

  const verifySession = useCallback(async (session: Session | null) => {
    if (!session?.user) {
      setUser(null)
      setLoading(false)
      return
    }

    const isAdmin = await checkAdmin(session.user.id)
    if (isAdmin) {
      setUser((prev) => (prev?.id === session.user.id ? prev : session.user))
      setAuthError(null)
      loadCounts()
    } else {
      await supabase.auth.signOut()
      setUser(null)
      setAuthError('Bu hesap yönetici yetkisine sahip değildir.')
    }
    setLoading(false)
  }, [checkAdmin, loadCounts, supabase])

  useEffect(() => {
    supabase.auth.getSession().then((response: any) => {
      verifySession(response.data?.session)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') {
        return
      }
      verifySession(session).then(() => {
        if (event === 'SIGNED_IN' && session) {
          onSuccessRef.current?.()
        }
      })
    })

    return () => subscription.unsubscribe()
  }, [supabase, verifySession])

  const handleExcelPublished = useCallback(() => {
    setRefreshTrigger(prev => prev + 1)
    loadCounts()
  }, [loadCounts])

  const handleExcelPendingChange = useCallback((n: number) => {
    setBekleyenExcel(n)
  }, [])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    setUser(null)
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/10 border-t-brand-red rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0A0A0A]">
        <div className="w-full max-w-md px-6">
          <div className="text-center mb-10">
            <div className="inline-flex items-center gap-3 mb-6">
              <div className="w-12 h-12 bg-brand-red flex items-center justify-center font-display font-black text-white text-2xl"
                style={{ clipPath: 'polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 10px 100%, 0 calc(100% - 10px))' }}>
              AD
            </div>
            <div className="font-display leading-none text-left">
              <div className="text-white font-black text-2xl tracking-wide uppercase">AKDAĞ</div>
              <div className="text-white/30 text-xs tracking-[0.3em] uppercase">ELEKTRONİK</div>
            </div>
          </div>
          <h1 className="font-display font-black text-2xl uppercase text-white tracking-widest">Admin Girişi</h1>
          <p className="font-body text-white/30 text-sm mt-2">Yönetim paneline erişmek için giriş yapın.</p>
        </div>
        <div className="bg-[#141414] border border-white/8 p-8">
          {authError && (
            <div className="mb-6 p-3 bg-red-500/10 border border-red-500/20 text-red-400 text-xs text-center font-medium">
              {authError}
            </div>
          )}
          <AdminLoginForm onSuccess={() => {
            supabase.auth.getSession().then((response: any) => {
              verifySession(response.data?.session)
            })
          }} />
        </div>
      </div>
    </div>
  )
  }

  const tabs = [
    { id: 'dashboard' as Tab, label: 'Dashboard', icon: LayoutDashboard },
    { id: 'siparisler' as Tab, label: 'Siparişler', icon: ShoppingBag, badge: bekleyenSiparis },
    { id: 'urunler'   as Tab, label: 'Ürünler',    icon: Package },
    { id: 'excel'     as Tab, label: 'Excel Aktarım', icon: FileSpreadsheet, badge: bekleyenExcel },
    { id: 'wolvox'    as Tab, label: 'Wolvox Kuyruğu', icon: Database },
    { id: 'teklif'    as Tab, label: 'Teklif Hazırla', icon: FileText },
    { id: 'projeler'  as Tab, label: 'Proje Talepleri', icon: Hammer, badge: bekleyenProje },
    { id: 'bayiler'   as Tab, label: 'Bayiler',     icon: Users },
    { id: 'basvurular'as Tab, label: 'Başvurular',  icon: FileText },
    { id: 'kampanya'  as Tab, label: 'Toplu Mail',  icon: Mail },
    { id: 'banner'    as Tab, label: 'Vitrin & Banner', icon: Layers },
  ]


  return (
    <div className="min-h-screen pb-24">
      {/* Header */}
      <div className="bg-[#0A0A0A] border-b border-white/5 py-10">
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-px bg-brand-red" />
              <span className="font-display font-semibold text-xs tracking-[0.3em] uppercase text-brand-red">Yönetim Paneli</span>
            </div>
            <h1 className="font-display font-black text-4xl uppercase text-white">ADMİN PANELİ</h1>
            <p className="font-body text-white/30 text-sm mt-1">{user.email}</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap justify-end">
            <Link
              href="/admin/cari"
              className="flex items-center gap-2 px-4 py-2.5 bg-[#181818] hover:bg-white/10 border border-white/15 text-white font-display font-bold text-xs tracking-widest uppercase transition-colors"
            >
              <Wallet size={15} className="text-brand-red" />
              Akdağ Cari
            </Link>
            <Link
              href="/admin/magaza"
              className="flex items-center gap-2 px-4 py-2.5 bg-brand-red hover:bg-brand-red-dark text-white font-display font-bold text-xs tracking-widest uppercase transition-colors shadow-lg shadow-brand-red/20"
            >
              <Tablet size={15} />
              Tablet Mağaza POS
            </Link>
            <button onClick={handleLogout}
              className="flex items-center gap-2 text-white/30 hover:text-brand-red font-display font-semibold text-xs tracking-widest uppercase transition-colors">
              <LogOut size={14} />Çıkış
            </button>
          </div>
        </div>
      </div>

      {/* Sekmeler */}
      <div className="bg-[#0A0A0A] border-b border-white/5">
        <div className="max-w-7xl mx-auto px-6 flex overflow-x-auto">
          {tabs.map(tab => {
            const Icon = tab.icon
            return (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-4 font-display font-semibold text-xs tracking-widest uppercase border-b-2 transition-all duration-200 whitespace-nowrap relative flex-shrink-0 ${
                  activeTab === tab.id ? 'border-brand-red text-white' : 'border-transparent text-white/30 hover:text-white/60'
                }`}>
                <Icon size={14} />
                {tab.label}
                {tab.badge ? (
                  <span className="w-4 h-4 bg-brand-red text-white text-[9px] font-black rounded-full flex items-center justify-center">
                    {tab.badge > 9 ? '9+' : tab.badge}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* İçerik */}
      <div className="max-w-7xl mx-auto px-6 pt-10">
        {activeTab === 'dashboard' && <AdminDashboard />}
        {activeTab === 'siparisler' && <AdminSiparisler />}

        {activeTab === 'urunler' && (
          <div className="grid lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 xl:col-span-5">
              <div className="flex items-center gap-2.5 mb-4">
                <h2 className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider text-white">Yeni Ürün Ekle</h2>
                <span className="text-[10px] font-semibold uppercase tracking-widest bg-brand-red/15 text-brand-red border border-brand-red/30 px-2 py-0.5 rounded-full">Katalog</span>
              </div>
              <AdminAddProduct onAdded={() => setRefreshTrigger(prev => prev + 1)} />
            </div>
            <div className="lg:col-span-7 xl:col-span-7">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider text-white">
                  Mevcut Ürünler
                </h2>
                <span className="text-xs text-white/40">Katalog Yönetimi</span>
              </div>
              <AdminProductList refreshTrigger={refreshTrigger} />
            </div>
          </div>
        )}


        {activeTab === 'excel' && (
          <AdminExcelImporter
            onPublished={handleExcelPublished}
            onPendingCountChange={handleExcelPendingChange}
          />
        )}

        {activeTab === 'teklif' && <AdminProposalManager />}
        
        {activeTab === 'wolvox' && <AdminWolvoxQueue />}

        {activeTab === 'kampanya' && <AdminCampaignManager />}
        
        {activeTab === 'banner' && <AdminBanners supabase={supabase} />}

        {activeTab === 'projeler' && <AdminProjeTalepleri />}

        {(activeTab === 'bayiler' || activeTab === 'basvurular') && (
          <AdminBayiYonetim activeTab={activeTab} />
        )}
      </div>
    </div>
  )
}