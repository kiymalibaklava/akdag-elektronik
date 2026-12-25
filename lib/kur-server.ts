import { DEFAULT_KUR, type KurData } from './kur'

// Son başarılı kur verisini hafızada tutarak harici API kesintilerinde
// ve sık gelen isteklerde 30 dk boyunca sıfır dış çağrı yaparız.
let lastSuccessfulRates: { USD: number; EUR: number; guncelleme: string } | null = null
let lastFetchedAt = 0
const SERVER_KUR_TTL_MS = 30 * 60 * 1000 // 30 dakika

async function fetchFromOpenErApi(): Promise<{ USD: number; EUR: number } | null> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    const data = await res.json()
    const usdTry = data.rates?.TRY || 0
    const eurTry = usdTry / (data.rates?.EUR || 1)
    if (usdTry > 0 && eurTry > 0) {
      return {
        USD: parseFloat(usdTry.toFixed(2)),
        EUR: parseFloat(eurTry.toFixed(2)),
      }
    }
  } catch {}
  return null
}

async function fetchFromTruncgil(): Promise<{ USD: number; EUR: number } | null> {
  try {
    const res = await fetch('https://finans.truncgil.com/v3/today.json', {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    const data = await res.json()
    const usdStr = data.USD?.Selling?.replace(',', '.')
    const eurStr = data.EUR?.Selling?.replace(',', '.')
    const usd = parseFloat(usdStr)
    const eur = parseFloat(eurStr)
    if (usd > 0 && eur > 0) {
      return {
        USD: parseFloat(usd.toFixed(2)),
        EUR: parseFloat(eur.toFixed(2)),
      }
    }
  } catch {}
  return null
}

export async function getLiveKurServer(): Promise<KurData> {
  if (lastSuccessfulRates && Date.now() - lastFetchedAt < SERVER_KUR_TTL_MS) {
    return lastSuccessfulRates
  }

  // 1. Birincil kaynak (Open Exchange Rate API - hızlı ve küresel)
  let liveRates = await fetchFromOpenErApi()

  // 2. İkincil yedek kaynak (Truncgil - Türkiye finans piyasaları)
  if (!liveRates) {
    liveRates = await fetchFromTruncgil()
  }

  if (liveRates) {
    const rates = {
      USD: liveRates.USD,
      EUR: liveRates.EUR,
      guncelleme: new Date().toISOString(),
    }
    lastSuccessfulRates = rates
    lastFetchedAt = Date.now()
    return rates
  }

  // 3. Her iki servis de anlık ulaşılamazsa hafızadaki son başarılı kurları veya yedek kurları döndür
  const fallbackRates = lastSuccessfulRates || {
    USD: DEFAULT_KUR.USD,
    EUR: DEFAULT_KUR.EUR,
    guncelleme: new Date().toISOString(),
  }

  return { ...fallbackRates, fallback: true }
}
