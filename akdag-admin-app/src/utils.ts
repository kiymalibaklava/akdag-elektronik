import type { KurData, Product } from './types'

export function formatTl(value: number | null | undefined): string {
  const num = Number(value) || 0
  return `${Math.round(num).toLocaleString('tr-TR')} ₺`
}

export function formatTlExact(value: number | null | undefined): string {
  const num = Number(value) || 0
  return `${num.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺`
}

export function toTl(amount: number | null | undefined, currency: string | null | undefined, kur: KurData): number {
  const raw = Number(amount) || 0
  if (raw <= 0) return 0
  const cur = String(currency || 'TRY').toUpperCase()
  if (cur === 'USD') return Math.round(raw * kur.USD)
  if (cur === 'EUR') return Math.round(raw * kur.EUR)
  return Math.round(raw)
}

export function resolvePriceTl(product: Product, profile: 'liste' | 'bayi', kur: KurData): number {
  if (profile === 'bayi' && product.bayi_fiyati && product.bayi_fiyati > 0) {
    return toTl(product.bayi_fiyati, product.bayi_para_birimi || product.para_birimi, kur)
  }
  return toTl(product.fiyat, product.para_birimi, kur)
}

export function formatDateTr(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function formatDateTimeTr(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function playBeep(ok = true) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = ok ? 'sine' : 'sawtooth'
    osc.frequency.value = ok ? 920 : 260
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    setTimeout(() => {
      osc.stop()
      ctx.close().catch(() => {})
    }, ok ? 90 : 180)
  } catch {}
}

export function normalizeWaPhone(phone?: string | null): string {
  if (!phone) return ''
  const d = phone.replace(/\D/g, '')
  if (!d) return ''
  if (d.startsWith('90') && d.length >= 12) return d.slice(0, 12)
  if (d.startsWith('0') && d.length >= 11) return `9${d.slice(0, 11)}`
  if (d.length === 10 && d.startsWith('5')) return `90${d}`
  return d
}

export function openExternal(url: string) {
  const clean = url.trim()
  if (!clean) return
  if (typeof window !== 'undefined' && typeof window.AkdagNative?.openExternalUrl === 'function') {
    window.AkdagNative.openExternalUrl(clean)
    return
  }
  if (clean.startsWith('tel:')) {
    window.location.href = clean
  } else {
    window.open(clean, '_blank', 'noopener,noreferrer')
  }
}

export function initNativeSafeArea() {
  if (typeof window === 'undefined') return
  const raw = window.AkdagNative?.getSafeAreaInsets?.()
  if (!raw) return
  const [topStr, botStr] = raw.split(',')
  const top = Number(topStr)
  const bot = Number(botStr)
  if (Number.isFinite(top) && top > 0) {
    document.documentElement.style.setProperty('--sat', `${top}px`)
  }
  if (Number.isFinite(bot) && bot > 0) {
    document.documentElement.style.setProperty('--sab', `${bot}px`)
  }
}

const backHandlers: Array<() => boolean> = []

function ensureBackDispatcher() {
  if (typeof window === 'undefined') return
  window.__akdagHandleBack = () => {
    for (let i = backHandlers.length - 1; i >= 0; i--) {
      try {
        if (backHandlers[i]()) return true
      } catch {}
    }
    return false
  }
}

export function registerBackHandler(fn: () => boolean): () => void {
  ensureBackDispatcher()
  backHandlers.push(fn)
  return () => {
    const idx = backHandlers.lastIndexOf(fn)
    if (idx >= 0) backHandlers.splice(idx, 1)
  }
}

export function generateAkdBarcode(): string {
  const num = Math.floor(100000 + Math.random() * 900000)
  return `AKD-${num}`
}

export function formatCurrencySymbol(cur?: string | null): string {
  const c = String(cur || 'TRY').toUpperCase()
  if (c === 'USD') return '$'
  if (c === 'EUR') return '€'
  return '₺'
}

export const ODEME_LABELS: Record<string, string> = {
  nakit: 'Nakit',
  kart_pos: 'Kart / POS',
  havale: 'Havale / EFT',
  cari: 'Cari / Veresiye',
  karma: 'Parçalı Ödeme',
}
