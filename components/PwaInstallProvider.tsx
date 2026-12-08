'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Download, Share, PlusSquare, X, Smartphone, MoreVertical } from 'lucide-react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

declare global {
  interface Window {
    __akdagPwaPrompt?: BeforeInstallPromptEvent | null
  }
}

const DISMISS_KEY = 'akdag-pwa-banner-dismissed-at'
const DISMISS_DAYS = 7

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true
  const mediaStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches === true
  return iosStandalone || mediaStandalone
}

function detectPlatform(): 'ios' | 'android' | 'other' {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent || ''
  if (/iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return 'ios'
  }
  if (/Android/i.test(ua)) return 'android'
  return 'other'
}

export function PwaGuideModal({
  platform,
  appName,
  onClose,
}: {
  platform: 'ios' | 'android' | 'other'
  appName: string
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-brand-red" />
            <h3 className="font-display font-bold text-white uppercase tracking-wider text-base">
              {appName} — Telefona Ekle
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-white/50 hover:text-white"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-white/75 leading-relaxed">
            Google&apos;a yazmadan tek dokunuşla açmak için uygulamayı ana ekranınıza ekleyin:
          </p>

          {platform === 'ios' ? (
            <ol className="space-y-3 text-sm text-white">
              <li className="flex items-start gap-3 bg-[#181818] border border-white/10 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-brand-red text-white text-xs font-black flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="leading-snug">
                  Safari tarayıcısının altındaki{' '}
                  <span className="inline-flex items-center gap-1 font-bold text-brand-red">
                    <Share className="w-4 h-4" /> Paylaş
                  </span>{' '}
                  simgesine dokunun.
                </div>
              </li>
              <li className="flex items-start gap-3 bg-[#181818] border border-white/10 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-brand-red text-white text-xs font-black flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="leading-snug">
                  Açılan menüde aşağı kaydırıp{' '}
                  <span className="inline-flex items-center gap-1 font-bold text-brand-red">
                    <PlusSquare className="w-4 h-4" /> Ana Ekrana Ekle
                  </span>{' '}
                  seçeneğine dokunun.
                </div>
              </li>
              <li className="flex items-start gap-3 bg-[#181818] border border-white/10 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-brand-red text-white text-xs font-black flex items-center justify-center shrink-0">
                  3
                </span>
                <div className="leading-snug">
                  Sağ üstten <strong>Ekle</strong> butonuna basın — ikon telefonunuzun ana ekranına gelir.
                </div>
              </li>
            </ol>
          ) : (
            <ol className="space-y-3 text-sm text-white">
              <li className="flex items-start gap-3 bg-[#181818] border border-white/10 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-brand-red text-white text-xs font-black flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="leading-snug">
                  Tarayıcının sağ üst köşesindeki{' '}
                  <span className="inline-flex items-center gap-0.5 font-bold text-brand-red">
                    <MoreVertical className="w-4 h-4" /> Menü (⋮)
                  </span>{' '}
                  simgesine dokunun.
                </div>
              </li>
              <li className="flex items-start gap-3 bg-[#181818] border border-white/10 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-brand-red text-white text-xs font-black flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="leading-snug">
                  <strong>&quot;Uygulamayı yükle&quot;</strong> veya <strong>&quot;Ana ekrana ekle&quot;</strong> seçeneğine dokunun.
                </div>
              </li>
              <li className="flex items-start gap-3 bg-[#181818] border border-white/10 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-brand-red text-white text-xs font-black flex items-center justify-center shrink-0">
                  3
                </span>
                <div className="leading-snug">
                  <strong>Yükle</strong> diyerek onaylayın; ikon telefonunuzda uygulama gibi görünecektir.
                </div>
              </li>
            </ol>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider"
          >
            Anladım
          </button>
        </div>
      </div>
    </div>
  )
}

export function PwaInstallButton({
  label = 'Telefona İndir',
  appName = 'Akdağ Mağaza',
  className = '',
}: {
  label?: string
  appName?: string
  className?: string
}) {
  const [installed, setInstalled] = useState(true)
  const [platform, setPlatform] = useState<'ios' | 'android' | 'other'>('other')
  const [showGuide, setShowGuide] = useState(false)

  useEffect(() => {
    setInstalled(isStandaloneMode())
    setPlatform(detectPlatform())

    const onInstalled = () => setInstalled(true)
    window.addEventListener('appinstalled', onInstalled)
    return () => window.removeEventListener('appinstalled', onInstalled)
  }, [])

  if (installed) return null

  const handleClick = async () => {
    const promptEvent = window.__akdagPwaPrompt
    if (promptEvent) {
      try {
        await promptEvent.prompt()
        const choice = await promptEvent.userChoice
        if (choice.outcome === 'accepted') {
          window.__akdagPwaPrompt = null
          setInstalled(true)
          return
        }
      } catch {
        // Fallback guide modal
      }
    }
    setShowGuide(true)
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-[#181818] hover:border-brand-red/60 border border-white/15 text-white/85 text-xs font-display font-bold uppercase tracking-wider transition-colors ${className}`}
        title="Telefon veya tablet ana ekranına uygulama olarak indir"
      >
        <Download className="w-4 h-4 text-brand-red" />
        <span className="hidden sm:inline">{label}</span>
      </button>

      {showGuide && (
        <PwaGuideModal platform={platform} appName={appName} onClose={() => setShowGuide(false)} />
      )}
    </>
  )
}

export default function PwaInstallProvider() {
  const pathname = usePathname()
  const [showBanner, setShowBanner] = useState(false)
  const [platform, setPlatform] = useState<'ios' | 'android' | 'other'>('other')
  const [showGuide, setShowGuide] = useState(false)

  const isAdminRoute = pathname?.startsWith('/admin')
  const appName = 'Akdağ Elektronik'

  useEffect(() => {
    // 1. Service Worker kaydı
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
    }

    if (isStandaloneMode()) return

    const detected = detectPlatform()
    setPlatform(detected)

    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || '0')
    const isDismissedRecently =
      dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000

    // 2. Android/Chrome native kurulum olayını yakala
    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault()
      window.__akdagPwaPrompt = e as BeforeInstallPromptEvent
      if (!isDismissedRecently) {
        setShowBanner(true)
      }
    }

    const onInstalled = () => {
      window.__akdagPwaPrompt = null
      setShowBanner(false)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onInstalled)

    // 3. iPhone / iPad Safari'de beforeinstallprompt olmadığı için kısa gecikmeyle rehber şeridini göster
    let iosTimer: ReturnType<typeof setTimeout> | null = null
    if (detected === 'ios' && !isDismissedRecently) {
      iosTimer = setTimeout(() => setShowBanner(true), 2500)
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onInstalled)
      if (iosTimer) clearTimeout(iosTimer)
    }
  }, [])

  const handleDismiss = () => {
    setShowBanner(false)
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch {}
  }

  const handleInstallClick = async () => {
    const promptEvent = window.__akdagPwaPrompt
    if (promptEvent) {
      try {
        await promptEvent.prompt()
        const choice = await promptEvent.userChoice
        if (choice.outcome === 'accepted') {
          window.__akdagPwaPrompt = null
          setShowBanner(false)
          return
        }
      } catch {}
    }
    setShowGuide(true)
  }

  return (
    <>
      {showBanner && !isAdminRoute && (
        <div className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-sm z-[90] bg-[#141414] border border-white/15 rounded-2xl p-3.5 shadow-2xl flex items-center gap-3 no-print">
          <img
            src="/icons/icon-192.png"
            alt={appName}
            className="w-11 h-11 rounded-xl border border-black/10 shrink-0 bg-white"
          />
          <div className="min-w-0 flex-1">
            <div className="font-display font-bold text-sm text-white uppercase tracking-wide truncate">
              {appName}
            </div>
            <div className="text-[11px] text-white/60 leading-snug">
              Tek tıkla açmak için telefonunuza indirin
            </div>
          </div>
          <button
            type="button"
            onClick={handleInstallClick}
            className="px-3.5 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider shrink-0"
          >
            İndir
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1 text-white/40 hover:text-white shrink-0"
            aria-label="Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showGuide && (
        <PwaGuideModal platform={platform} appName={appName} onClose={() => setShowGuide(false)} />
      )}
    </>
  )
}
