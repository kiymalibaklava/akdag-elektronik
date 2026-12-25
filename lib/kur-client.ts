'use client'

import { DEFAULT_KUR, type KurData } from './kur'

let cachedKur: KurData | null = null
let lastFetch = 0
let inflightPromise: Promise<KurData> | null = null
const CACHE_DURATION = 30 * 60 * 1000 // 30 dakika
const SESSION_KEY = 'akdag-kur-cache-v1'

function readSessionCache(): KurData | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (
      parsed &&
      typeof parsed.ts === 'number' &&
      Date.now() - parsed.ts < CACHE_DURATION &&
      parsed.data &&
      Number(parsed.data.USD) > 0 &&
      Number(parsed.data.EUR) > 0
    ) {
      return parsed.data as KurData
    }
  } catch {}
  return null
}

function writeSessionCache(data: KurData) {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ts: Date.now(), data }))
  } catch {}
}

export async function getKurClient(): Promise<KurData> {
  const now = Date.now()
  if (cachedKur && now - lastFetch < CACHE_DURATION) {
    return cachedKur
  }

  const fromSession = readSessionCache()
  if (fromSession) {
    cachedKur = fromSession
    lastFetch = now
    return fromSession
  }

  // Aynı anda birden fazla bileşen (KurGostergesi + ProductGrid + FiyatGosterge)
  // çağırdığında tek 1 ağ isteği at
  if (inflightPromise) {
    return inflightPromise
  }

  inflightPromise = fetch('/api/kur')
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as KurData
      if (data && Number(data.USD) > 0 && Number(data.EUR) > 0) {
        cachedKur = data
        lastFetch = Date.now()
        writeSessionCache(data)
        return data
      }
      throw new Error('Invalid kur response')
    })
    .catch((err) => {
      console.error('Kur çekilemedi:', err)
      return cachedKur || { USD: DEFAULT_KUR.USD, EUR: DEFAULT_KUR.EUR, guncelleme: null }
    })
    .finally(() => {
      inflightPromise = null
    })

  return inflightPromise
}
