import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Boxes, LogOut, RefreshCw, ShoppingCart, Wallet, WifiOff } from 'lucide-react'
import type { CatalogStats, CatalogSyncResult, KurData, SessionInfo } from './types'
import { initNativeSafeArea, registerBackHandler } from './utils'
import LoginScreen from './components/LoginScreen'
import PosTab from './components/PosTab'
import StokTab from './components/StokTab'
import CariTab from './components/CariTab'

type Tab = 'pos' | 'stok' | 'cari'

const DEFAULT_KUR: KurData = { USD: 48.4, EUR: 56.2, guncelleme: '', fallback: true }

export default function App() {
  const [checking, setChecking] = useState(true)
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [tab, setTab] = useState<Tab>('pos')
  const [kur, setKur] = useState<KurData>(DEFAULT_KUR)
  const [syncing, setSyncing] = useState(false)
  const [offline, setOffline] = useState(false)
  const [catalogVersion, setCatalogVersion] = useState(0)
  const [catalogStats, setCatalogStats] = useState<CatalogStats | null>(null)
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null)

  const showToast = useCallback((type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg })
    setTimeout(() => setToast((prev) => (prev?.msg === msg ? null : prev)), 3200)
  }, [])

  const refreshStats = useCallback(async () => {
    try {
      const stats = await invoke<CatalogStats>('get_catalog_stats')
      setCatalogStats(stats)
      return stats
    } catch {
      return null
    }
  }, [])

  const syncAll = useCallback(async () => {
    setSyncing(true)
    try {
      const [catRes, kurRes] = await Promise.all([
        invoke<CatalogSyncResult>('sync_catalog'),
        invoke<KurData>('get_live_rates', { force: false }),
      ])
      setOffline(false)
      setKur(kurRes)
      setCatalogVersion((v) => v + 1)
      await refreshStats()
      showToast('ok', `${catRes.count} ürün eşitlendi`)
    } catch (e) {
      const stats = await refreshStats()
      if (stats && stats.count > 0) {
        setOffline(true)
      } else {
        showToast('err', String(e))
      }
    } finally {
      setSyncing(false)
    }
  }, [showToast, refreshStats])

  useEffect(() => {
    initNativeSafeArea()
    invoke<SessionInfo | null>('admin_restore_session')
      .then((s) => setSession(s))
      .catch(() => setSession(null))
      .finally(() => setChecking(false))
  }, [])

  useEffect(() => {
    if (session) {
      refreshStats()
      syncAll()
    }
  }, [session, syncAll, refreshStats])

  useEffect(() => {
    return registerBackHandler(() => {
      if (tab !== 'pos') {
        setTab('pos')
        return true
      }
      return false
    })
  }, [tab])

  const handleLogout = async () => {
    await invoke('admin_logout').catch(() => {})
    setSession(null)
  }

  if (checking) {
    return (
      <div className="min-h-screen bg-[#0B0B0D] flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-2 border-white/15 border-t-brand-red rounded-full animate-spin" />
        <span className="text-xs text-white/40 font-bold uppercase tracking-widest">Akdağ Admin</span>
      </div>
    )
  }

  if (!session) {
    return <LoginScreen onSuccess={(s) => setSession(s)} />
  }

  return (
    <div className="min-h-screen bg-[#0B0B0D] text-white flex flex-col">
      {/* Üst Durum Çubuğu */}
      <header className="sticky top-0 z-30 bg-[#0B0B0D]/95 backdrop-blur border-b border-white/10 px-4 py-2.5 safe-top">
        <div className="flex items-center justify-between gap-2 max-w-lg mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white p-1 shrink-0 flex items-center justify-center">
              <img src="/logo.png" alt="Akdağ" className="w-full h-full object-contain" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black uppercase tracking-wide leading-tight flex items-center gap-1.5">
                <span>
                  Akdağ <span className="text-brand-red">Admin</span>
                </span>
                {offline && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[9px] text-amber-300 font-bold">
                    <WifiOff size={9} /> Önbellek
                  </span>
                )}
              </div>
              <div className="text-[10px] text-white/45 truncate">
                {session.display_name} • $ {kur.USD.toFixed(2)} • € {kur.EUR.toFixed(2)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={syncAll}
              disabled={syncing}
              className="p-2 rounded-lg bg-[#141418] border border-white/10 text-white/75"
              title="Kataloğu Yenile"
            >
              <RefreshCw size={15} className={syncing ? 'animate-spin text-brand-red' : ''} />
            </button>
            <button
              onClick={handleLogout}
              className="p-2 rounded-lg bg-[#141418] border border-white/10 text-white/55"
              title="Çıkış Yap"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed top-20 left-4 right-4 z-[70] max-w-md mx-auto pointer-events-none">
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-xl border text-center ${
              toast.type === 'ok'
                ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
                : 'bg-red-950/95 border-red-500/40 text-red-200'
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      {/* Aktif Ekran */}
      <main className="flex-1 px-3.5 pt-3 pb-24 max-w-lg w-full mx-auto">
        {tab === 'pos' && (
          <PosTab
            kur={kur}
            catalogVersion={catalogVersion}
            onStockChanged={() => {
              setCatalogVersion((v) => v + 1)
              refreshStats()
            }}
            onToast={showToast}
          />
        )}
        {tab === 'stok' && (
          <StokTab
            kur={kur}
            catalogVersion={catalogVersion}
            catalogStats={catalogStats}
            onStockChanged={() => {
              setCatalogVersion((v) => v + 1)
              refreshStats()
            }}
            onToast={showToast}
          />
        )}
        {tab === 'cari' && <CariTab onToast={showToast} />}
      </main>

      {/* Sabit Alt Mobil Navigasyon */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-[#111116]/95 backdrop-blur border-t border-white/10 safe-bottom">
        <div className="max-w-lg mx-auto grid grid-cols-3 px-2 pt-1.5">
          {[
            { id: 'pos', label: 'POS', icon: ShoppingCart },
            { id: 'stok', label: 'Stok', icon: Boxes },
            { id: 'cari', label: 'Cari', icon: Wallet },
          ].map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as Tab)}
                className={`py-2 flex flex-col items-center gap-1 rounded-xl transition-colors ${
                  active ? 'text-brand-red' : 'text-white/45'
                }`}
              >
                <Icon size={20} strokeWidth={active ? 2.5 : 1.8} />
                <span className="text-[10px] font-bold uppercase tracking-wider">{item.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
