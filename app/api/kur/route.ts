import { NextResponse } from 'next/server'
import { getLiveKurServer } from '@/lib/kur-server'

// 30 dakika boyunca Vercel Edge CDN'de önbelleklenir (0 ms CPU, 0 Upstash çağrısı)
export const revalidate = 1800

export async function GET() {
  const rates = await getLiveKurServer()

  if (!rates.fallback) {
    return NextResponse.json(rates, {
      headers: {
        'Cache-Control': 'public, max-age=900, s-maxage=1800, stale-while-revalidate=3600',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600',
      },
    })
  }

  return NextResponse.json(rates, {
    headers: {
      'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=300',
    },
  })
}
