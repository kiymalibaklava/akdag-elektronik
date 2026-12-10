import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const rawQ = (searchParams.get('q') || '').trim()
    const limit = Math.min(30, Math.max(1, Number(searchParams.get('limit') || '15')))

    const db = createAkdagAdminClient()
    let query = db
      .from('bayiler')
      .select('id, firma_adi, yetkili_adi, telefon, sehir, onaylandi')
      .eq('onaylandi', true)
      .order('firma_adi', { ascending: true })
      .limit(limit)

    if (rawQ) {
      const safeQ = rawQ.replace(/,/g, ' ')
      query = query.or(`firma_adi.ilike.%${safeQ}%,yetkili_adi.ilike.%${safeQ}%,telefon.ilike.%${safeQ}%`)
    }

    const { data, error } = await query
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    return NextResponse.json({ items: data || [] })
  } catch (e) {
    console.error('[magaza/bayiler GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
