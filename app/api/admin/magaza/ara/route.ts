import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
import {
  createAkdagAdminClient,
  getSescimStockInfoMap,
  verifyAdminFromRequest,
} from '@/lib/stock-sync'
import { dovizToTL, type KurData } from '@/lib/kur'

async function getLiveKur(): Promise<KurData> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { next: { revalidate: 3600 } })
    if (res.ok) {
      const json = await res.json()
      const usdTry = Number(json?.rates?.TRY)
      const usdEur = Number(json?.rates?.EUR)
      if (usdTry > 0 && usdEur > 0) {
        return { USD: usdTry, EUR: usdTry / usdEur, guncelleme: json?.time_last_update_utc || null }
      }
    }
  } catch {}
  return { USD: 48.4, EUR: 56.2, guncelleme: null, fallback: true }
}

const SELECT_WITH_BARCODE =
  'id, slug, ad, marka, kategori, alt_kategori, model_kodu, barkod, raf_kodu, fotograflar, fiyat, bayi_fiyati, para_birimi, bayi_para_birimi, stok_durumu, stok_adedi, kritik_stok'

const SELECT_FALLBACK =
  'id, slug, ad, marka, kategori, alt_kategori, model_kodu, fotograflar, fiyat, bayi_fiyati, para_birimi, bayi_para_birimi, stok_durumu, stok_adedi, kritik_stok'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const rawQ = (searchParams.get('q') || '').trim()
    const onlyMissingBarcode = searchParams.get('onlyMissingBarcode') === '1'
    const limit = Math.min(60, Math.max(1, Number(searchParams.get('limit') || '25')))

    const db = createAkdagAdminClient()
    let rows: any[] = []
    let exactBarcodeMatch = false
    let migrationRequired = false

    // 1. Eğer arama metni varsa önce tam barkod eşleşmesi dene
    if (rawQ && !onlyMissingBarcode) {
      const exactRes = await db
        .from('urunler')
        .select(SELECT_WITH_BARCODE)
        .eq('barkod', rawQ)
        .limit(5)

      if (exactRes.error && exactRes.error.message.includes('barkod')) {
        migrationRequired = true
      } else if (exactRes.data && exactRes.data.length > 0) {
        rows = exactRes.data
        exactBarcodeMatch = true
      }
    }

    // 2. Tam barkod eşleşmesi yoksa genel arama veya barkodsuz ürün listesi
    if (!exactBarcodeMatch) {
      const selectCols = migrationRequired ? SELECT_FALLBACK : SELECT_WITH_BARCODE
      let query = db.from('urunler').select(selectCols)

      if (onlyMissingBarcode && !migrationRequired) {
        query = query.or('barkod.is.null,barkod.eq.')
      }

      if (rawQ) {
        const safeQ = rawQ.replace(/,/g, ' ')
        if (migrationRequired) {
          query = query.or(`ad.ilike.%${safeQ}%,marka.ilike.%${safeQ}%,model_kodu.ilike.%${safeQ}%`)
        } else {
          query = query.or(
            `barkod.ilike.%${safeQ}%,model_kodu.ilike.%${safeQ}%,ad.ilike.%${safeQ}%,marka.ilike.%${safeQ}%`
          )
        }
      }

      const res = await query
        .order('stok_adedi', { ascending: false, nullsFirst: false })
        .order('ad', { ascending: true })
        .limit(limit)

      if (res.error && res.error.message.includes('barkod')) {
        migrationRequired = true
        let fbQuery = db.from('urunler').select(SELECT_FALLBACK)
        if (rawQ) {
          const safeQ = rawQ.replace(/,/g, ' ')
          fbQuery = fbQuery.or(`ad.ilike.%${safeQ}%,marka.ilike.%${safeQ}%,model_kodu.ilike.%${safeQ}%`)
        }
        const fbRes = await fbQuery
          .order('stok_adedi', { ascending: false, nullsFirst: false })
          .order('ad', { ascending: true })
          .limit(limit)
        rows = fbRes.data || []
      } else {
        rows = res.data || []
      }
    }

    const [kur, sescimMap] = await Promise.all([
      getLiveKur(),
      getSescimStockInfoMap(rows.map((r) => r.id)),
    ])

    const items = rows.map((p) => {
      const pb = p.para_birimi || 'TRY'
      const bayiPb = p.bayi_para_birimi || pb
      const listeTL = p.fiyat ? dovizToTL(Number(p.fiyat), pb, kur) : null
      const bayiTL = p.bayi_fiyati ? dovizToTL(Number(p.bayi_fiyati), bayiPb, kur) : listeTL
      const sescimInfo = sescimMap.get(p.id) || null

      return {
        ...p,
        barkod: p.barkod ?? null,
        raf_kodu: p.raf_kodu ?? null,
        liste_fiyat_tl: listeTL,
        bayi_fiyat_tl: bayiTL,
        sescim: sescimInfo
          ? {
              mode: sescimInfo.mode,
              sescim_stok: sescimInfo.sescim_stok,
              sescim_fiyat_tl: sescimInfo.sescim_fiyat
                ? dovizToTL(sescimInfo.sescim_fiyat, pb, kur)
                : null,
            }
          : { mode: 'ortak', sescim_stok: null, sescim_fiyat_tl: null },
      }
    })

    return NextResponse.json({
      items,
      exactBarcodeMatch,
      kur,
      migrationRequired,
    })
  } catch (e) {
    console.error('[magaza/ara] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
