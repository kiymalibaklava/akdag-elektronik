import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()
    const q = (searchParams.get('q') || '').trim()
    const yilParam = (searchParams.get('yil') || 'tumu').trim()
    const faturaTuru = (searchParams.get('faturaTuru') || '').trim()
    const limit = Math.min(300, Math.max(20, Number(searchParams.get('limit') || 120)))

    const db = createAkdagAdminClient()

    let query = db
      .from('cari_fatura_kalemleri')
      .select('*', { count: 'exact' })
      .eq('sirket_kodu', sirket)
      .order('tarih', { ascending: false })
      .limit(limit)

    if (yilParam && yilParam !== 'tumu') {
      const y = Number(yilParam)
      if (Number.isInteger(y)) query = query.eq('yil', y)
    }

    if (faturaTuru) {
      query = query.eq('fatura_turu', faturaTuru)
    }

    if (q) {
      const safe = q.replace(/,/g, ' ').replace(/[%()]/g, '')
      query = query.or(
        `urun_adi.ilike.%${safe}%,stok_kodu.ilike.%${safe}%,fatura_no.ilike.%${safe}%`
      )
    }

    const { data: kalemler, count: totalCount, error } = await query
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') {
        return NextResponse.json({ items: [], summary: { toplamAdet: 0, toplamTl: 0, benzersizCari: 0 }, migrationRequired: true })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const rows = kalemler || []
    const cariCodes = Array.from(new Set(rows.map((r) => r.cari_kodu).filter(Boolean)))
    const cariNameMap = new Map<string, { unvan: string; il: string | null; telefon: string | null }>()

    if (cariCodes.length > 0) {
      for (let i = 0; i < cariCodes.length; i += 100) {
        const chunk = cariCodes.slice(i, i + 100)
        const { data: cariRows } = await db
          .from('cari_hesaplar')
          .select('cari_kodu, unvan, il, cep_telefonu, telefon1')
          .eq('sirket_kodu', sirket)
          .in('cari_kodu', chunk)

        for (const c of cariRows || []) {
          cariNameMap.set(c.cari_kodu, {
            unvan: c.unvan,
            il: c.il || null,
            telefon: c.cep_telefonu || c.telefon1 || null,
          })
        }
      }
    }

    let toplamAdet = 0
    let toplamTl = 0
    const enriched = rows.map((r) => {
      const info = cariNameMap.get(r.cari_kodu)
      toplamAdet += Number(r.miktar || 0)
      toplamTl += Number(r.kdvli_toplam_tl || r.toplam_tl || 0)
      return {
        ...r,
        cari_unvan: info?.unvan || r.cari_kodu,
        cari_il: info?.il || null,
        cari_telefon: info?.telefon || null,
      }
    })

    return NextResponse.json({
      items: enriched,
      summary: {
        toplamAdet: Math.round(toplamAdet * 1000) / 1000,
        toplamTl: Math.round(toplamTl * 100) / 100,
        benzersizCari: cariCodes.length,
        satirSayisi: enriched.length,
        totalCount: totalCount ?? enriched.length,
      },
      migrationRequired: false,
    })
  } catch (e) {
    console.error('[api/admin/cari/urun-arama GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
