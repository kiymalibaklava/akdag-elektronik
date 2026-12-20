import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import { dovizToTL, normalizeParaBirimi } from '@/lib/kur'
import { getLiveKurServer } from '@/lib/kur-server'

export const dynamic = 'force-dynamic'

const COLS_PRIMARY =
  'id, ad, marka, kategori, alt_kategori, model_kodu, barkod, raf_kodu, fotograflar, stok_adedi, stok_durumu, kritik_stok, fiyat, para_birimi'

const COLS_FALLBACK =
  'id, ad, marka, kategori, model_kodu, fotograflar, stok_adedi, stok_durumu, kritik_stok, fiyat, para_birimi'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const db = createAkdagAdminClient()
    const kur = await getLiveKurServer()

    const fetchAll = async (cols: string) => {
      const out: Record<string, unknown>[] = []
      const pageSize = 1000
      for (let page = 0; page < 20; page++) {
        const from = page * pageSize
        const to = from + pageSize - 1
        const { data, error } = await db
          .from('urunler')
          .select(cols)
          .order('kategori', { ascending: true, nullsFirst: false })
          .order('ad', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
        if (error) return { data: [] as Record<string, unknown>[], error }
        const rows = (data || []) as unknown as Record<string, unknown>[]
        out.push(...rows)
        if (rows.length < pageSize) break
      }
      return { data: out, error: null }
    }

    let res = await fetchAll(COLS_PRIMARY)
    if (res.error && (res.error.message.includes('barkod') || res.error.message.includes('raf_kodu') || res.error.message.includes('alt_kategori'))) {
      res = await fetchAll(COLS_FALLBACK)
    }
    if (res.error) {
      return NextResponse.json({ error: res.error.message }, { status: 500 })
    }

    const katSet = new Set<string>()
    const markaSet = new Set<string>()
    const rafSet = new Set<string>()
    let withBarcode = 0
    let withoutBarcode = 0
    let inStockCount = 0
    let totalUnits = 0

    const items = res.data.map((p) => {
      const kategori = p.kategori ? String(p.kategori).trim() : null
      const marka = p.marka ? String(p.marka).trim() : null
      const barkod = p.barkod ? String(p.barkod).trim() : null
      const rafKodu = p.raf_kodu ? String(p.raf_kodu).trim() : null
      const stokAdedi = Math.max(0, Math.trunc(Number(p.stok_adedi ?? 0)))
      const pb = normalizeParaBirimi(p.para_birimi as string | null, 'TRY')
      const rawFiyat = Number(p.fiyat ?? 0)
      const listeTl = rawFiyat > 0 ? dovizToTL(rawFiyat, pb, kur) : 0

      if (kategori) katSet.add(kategori)
      if (marka) markaSet.add(marka)
      if (rafKodu) rafSet.add(rafKodu)
      if (barkod) withBarcode += 1
      else withoutBarcode += 1
      if (stokAdedi > 0) {
        inStockCount += 1
        totalUnits += stokAdedi
      }

      return {
        id: String(p.id),
        ad: String(p.ad || ''),
        marka,
        kategori,
        alt_kategori: p.alt_kategori ? String(p.alt_kategori) : null,
        model_kodu: p.model_kodu ? String(p.model_kodu) : null,
        barkod,
        raf_kodu: rafKodu,
        fotograflar: Array.isArray(p.fotograflar) ? (p.fotograflar as string[]) : null,
        stok_adedi: stokAdedi,
        stok_durumu: p.stok_durumu ? String(p.stok_durumu) : null,
        kritik_stok: p.kritik_stok !== null && p.kritik_stok !== undefined ? Number(p.kritik_stok) : null,
        liste_fiyat_tl: listeTl,
      }
    })

    return NextResponse.json({
      items,
      kategoriler: Array.from(katSet).sort((a, b) => a.localeCompare(b, 'tr')),
      markalar: Array.from(markaSet).sort((a, b) => a.localeCompare(b, 'tr')),
      raflar: Array.from(rafSet).sort((a, b) => a.localeCompare(b, 'tr')),
      ozet: {
        totalProducts: items.length,
        withBarcode,
        withoutBarcode,
        inStockCount,
        totalUnits,
      },
      kur,
    })
  } catch (e) {
    console.error('[api/admin/magaza/sayim GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
