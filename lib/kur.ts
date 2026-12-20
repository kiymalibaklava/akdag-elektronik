// Kur yardımcıları — tüm uygulamada kullanılır

export type ParaBirimiCode = 'TRY' | 'USD' | 'EUR'

export interface KurData {
  USD: number
  EUR: number
  guncelleme: string | null
  fallback?: boolean
}

export const DEFAULT_KUR: KurData = {
  USD: 48.4,
  EUR: 56.2,
  guncelleme: null,
  fallback: true,
}

export function normalizeParaBirimi(
  paraBirimi?: string | null,
  fallback: ParaBirimiCode = 'TRY'
): ParaBirimiCode {
  if (!paraBirimi) return fallback
  const cleaned = paraBirimi.trim().toUpperCase()
  if (!cleaned) return fallback
  if (cleaned === 'USD' || cleaned === '$' || cleaned === 'US$' || cleaned === 'DOLAR') {
    return 'USD'
  }
  if (cleaned === 'EUR' || cleaned === '€' || cleaned === 'EURO') {
    return 'EUR'
  }
  if (cleaned === 'TRY' || cleaned === 'TL' || cleaned === '₺' || cleaned === 'YTL') {
    return 'TRY'
  }
  return fallback
}

export async function getKur(): Promise<KurData> {
  try {
    const res = await fetch('/api/kur', { next: { revalidate: 300 } })
    return await res.json()
  } catch {
    return { ...DEFAULT_KUR }
  }
}

// Döviz fiyatını TL'ye çevir — küsüratsız yuvarlama (her zaman yukarı)
export function dovizToTL(
  fiyat: number,
  paraBirimi: string | null | undefined,
  kur: KurData
): number {
  if (!Number.isFinite(fiyat) || fiyat <= 0) return 0
  const pb = normalizeParaBirimi(paraBirimi, 'TRY')
  const raw = pb === 'USD' ? fiyat * kur.USD : pb === 'EUR' ? fiyat * kur.EUR : fiyat
  return Math.ceil(Number(raw.toFixed(6)))
}

// Fiyat formatla (döviz + TL karşılığı)
export function formatFiyat(fiyat: number, paraBirimi: string | null | undefined): string {
  const pb = normalizeParaBirimi(paraBirimi, 'TRY')
  if (pb === 'USD') return `$${fiyat.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (pb === 'EUR') return `€${fiyat.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  return `${fiyat.toLocaleString('tr-TR', { maximumFractionDigits: 0 })} ₺`
}

export const PARA_BIRIMLERI = [
  { value: 'USD', label: '$ Dolar (USD)', symbol: '$' },
  { value: 'EUR', label: '€ Euro (EUR)',  symbol: '€' },
  { value: 'TRY', label: '₺ Türk Lirası (TRY)', symbol: '₺' },
]
