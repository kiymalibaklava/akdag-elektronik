import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

import {
  createAkdagAdminClient,
  getSescimStockInfoMap,
  verifyAdminFromRequest,
} from '@/lib/stock-sync'
import { dovizToTL, normalizeParaBirimi } from '@/lib/kur'
import { getLiveKurServer } from '@/lib/kur-server'

const SELECT_WITH_BARCODE =
  'id, slug, ad, marka, kategori, alt_kategori, aciklama, model_kodu, barkod, raf_kodu, fotograflar, fiyat, bayi_fiyati, para_birimi, bayi_para_birimi, stok_durumu, stok_adedi, kritik_stok'

const SELECT_FALLBACK =
  'id, slug, ad, marka, kategori, alt_kategori, aciklama, model_kodu, fotograflar, fiyat, bayi_fiyati, para_birimi, bayi_para_birimi, stok_durumu, stok_adedi, kritik_stok'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const rawQ = (searchParams.get('q') || '').trim()
    const onlyMissingBarcode = searchParams.get('onlyMissingBarcode') === '1'
    const kategori = (searchParams.get('kategori') || '').trim()
    const marka = (searchParams.get('marka') || '').trim()
    const stokDurumu = (searchParams.get('stokDurumu') || '').trim() // '' | 'stokta' | 'kritik' | 'tukendi'
    const raf = (searchParams.get('raf') || '').trim()
    const bayiId = (searchParams.get('bayi_id') || '').trim()
    const includeMeta = searchParams.get('includeMeta') === '1'
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || '40')))

    const db = createAkdagAdminClient()
    let rows: any[] = []
    let exactBarcodeMatch = false
    let migrationRequired = false

    // 1. Eğer salt arama metni varsa ve filtre yoksa önce tam barkod eşleşmesi dene
    const hasExtraFilters = Boolean(kategori || marka || stokDurumu || raf)
    if (rawQ && !onlyMissingBarcode && !hasExtraFilters) {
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

    // 2. Genel arama & filtreli sorgu
    if (!exactBarcodeMatch) {
      const applyFilters = (qBuilder: any, withBarcodeCols: boolean) => {
        let q = qBuilder
        if (onlyMissingBarcode && withBarcodeCols) {
          q = q.or('barkod.is.null,barkod.eq.')
        }
        if (kategori) {
          q = q.eq('kategori', kategori)
        }
        if (marka) {
          q = q.eq('marka', marka)
        }
        if (raf && withBarcodeCols) {
          q = q.ilike('raf_kodu', `%${raf.replace(/,/g, ' ')}%`)
        }
        if (stokDurumu === 'stokta') {
          q = q.gt('stok_adedi', 0)
        } else if (stokDurumu === 'kritik') {
          q = q.gt('stok_adedi', 0).lte('stok_adedi', 5)
        } else if (stokDurumu === 'tukendi') {
          q = q.lte('stok_adedi', 0)
        }

        if (rawQ) {
          const safeQ = rawQ.replace(/,/g, ' ')
          if (withBarcodeCols) {
            q = q.or(
              `barkod.ilike.%${safeQ}%,raf_kodu.ilike.%${safeQ}%,model_kodu.ilike.%${safeQ}%,ad.ilike.%${safeQ}%,marka.ilike.%${safeQ}%`
            )
          } else {
            q = q.or(`ad.ilike.%${safeQ}%,marka.ilike.%${safeQ}%,model_kodu.ilike.%${safeQ}%`)
          }
        }
        return q
      }

      const selectCols = migrationRequired ? SELECT_FALLBACK : SELECT_WITH_BARCODE
      const primaryQuery = applyFilters(db.from('urunler').select(selectCols), !migrationRequired)
        .order('stok_adedi', { ascending: stokDurumu === 'kritik' || stokDurumu === 'tukendi', nullsFirst: false })
        .order('ad', { ascending: true })
        .limit(limit)

      const res = await primaryQuery

      if (res.error && (res.error.message.includes('barkod') || res.error.message.includes('raf_kodu'))) {
        migrationRequired = true
        const fbRes = await applyFilters(db.from('urunler').select(SELECT_FALLBACK), false)
          .order('stok_adedi', { ascending: false, nullsFirst: false })
          .order('ad', { ascending: true })
          .limit(limit)
        rows = fbRes.data || []
      } else {
        rows = res.data || []
      }
    }

    // 3. Kur, (opsiyonel) Sescim stok/fiyat, bayi özel fiyatı ve opsiyonel meta verisini paralel çek
    const sescimEnabled = Boolean(process.env.SESCIM_SUPABASE_URL && process.env.SESCIM_SERVICE_ROLE_KEY)
    const rowIds = rows.map((r) => r.id)
    const [kur, sescimMap, bayiCustomPricesRes, metaData] = await Promise.all([
      getLiveKurServer(),
      sescimEnabled ? getSescimStockInfoMap(rowIds) : Promise.resolve(new Map()),
      bayiId && rowIds.length > 0
        ? db
            .from('urun_fiyatlari')
            .select('urun_id, bayi_fiyati, para_birimi')
            .eq('bayi_id', bayiId)
            .in('urun_id', rowIds)
        : Promise.resolve({ data: [] as any[] }),
      includeMeta
        ? (async () => {
            const { data: allMeta } = await db
              .from('urunler')
              .select('kategori, marka, stok_adedi, kritik_stok, barkod')
              .limit(3000)

            const katSet = new Set<string>()
            const markaSet = new Set<string>()
            let missingBarcodeCount = 0
            let criticalCount = 0
            let outOfStockCount = 0

            for (const item of allMeta || []) {
              if (item.kategori) katSet.add(item.kategori)
              if (item.marka) markaSet.add(item.marka)
              if (!item.barkod) missingBarcodeCount += 1
              const qty = Number(item.stok_adedi ?? 0)
              const threshold = Number(item.kritik_stok ?? 5)
              if (qty <= 0) outOfStockCount += 1
              else if (qty <= threshold) criticalCount += 1
            }

            return {
              kategoriler: Array.from(katSet).sort((a, b) => a.localeCompare(b, 'tr')),
              markalar: Array.from(markaSet).sort((a, b) => a.localeCompare(b, 'tr')),
              totalProducts: (allMeta || []).length,
              missingBarcodeCount,
              criticalCount,
              outOfStockCount,
            }
          })().catch(() => null)
        : Promise.resolve(null),
    ])

    const bayiCustomMap = new Map<string, { bayi_fiyati: number; para_birimi: string | null }>()
    for (const row of bayiCustomPricesRes.data || []) {
      if (row.urun_id && row.bayi_fiyati !== null && row.bayi_fiyati !== undefined) {
        bayiCustomMap.set(row.urun_id, {
          bayi_fiyati: Number(row.bayi_fiyati),
          para_birimi: row.para_birimi || null,
        })
      }
    }

    const items = rows.map((p) => {
      const pb = normalizeParaBirimi(p.para_birimi, 'TRY')
      const bayiPb = normalizeParaBirimi(p.bayi_para_birimi, pb)
      const rawFiyat = p.fiyat !== null && p.fiyat !== undefined ? Number(p.fiyat) : null
      const rawBayi = p.bayi_fiyati !== null && p.bayi_fiyati !== undefined ? Number(p.bayi_fiyati) : null
      const listeTL = rawFiyat && rawFiyat > 0 ? dovizToTL(rawFiyat, pb, kur) : null
      const bayiTL = rawBayi && rawBayi > 0 ? dovizToTL(rawBayi, bayiPb, kur) : null
      const customBayi = bayiCustomMap.get(p.id)
      const bayiOzelTL =
        customBayi && customBayi.bayi_fiyati > 0
          ? dovizToTL(customBayi.bayi_fiyati, normalizeParaBirimi(customBayi.para_birimi, bayiPb), kur)
          : null

      let price_warning: string | null = null
      if (bayiTL && listeTL && bayiTL > listeTL) {
        price_warning = 'Bayi fiyatı liste fiyatından yüksek'
      } else if (rawBayi && rawBayi > 0 && pb !== bayiPb) {
        price_warning = 'Liste ve bayi para birimi farklı'
      }

      const sescimInfo = sescimEnabled ? sescimMap.get(p.id) || null : null

      return {
        ...p,
        para_birimi: pb,
        bayi_para_birimi: bayiPb,
        barkod: p.barkod ?? null,
        raf_kodu: p.raf_kodu ?? null,
        liste_fiyat_tl: listeTL,
        bayi_fiyat_tl: bayiTL,
        bayi_ozel_fiyat_tl: bayiOzelTL,
        price_warning,
        ...(sescimEnabled
          ? {
              sescim: sescimInfo
                ? {
                    mode: sescimInfo.mode,
                    sescim_stok: sescimInfo.sescim_stok,
                    sescim_fiyat_tl:
                      sescimInfo.sescim_indirimli_fiyat && sescimInfo.sescim_indirimli_fiyat > 0
                        ? dovizToTL(sescimInfo.sescim_indirimli_fiyat, pb, kur)
                        : sescimInfo.sescim_fiyat
                          ? dovizToTL(sescimInfo.sescim_fiyat, pb, kur)
                          : null,
                  }
                : { mode: 'ortak', sescim_stok: null, sescim_fiyat_tl: null },
            }
          : {}),
      }
    })

    return NextResponse.json({
      items,
      exactBarcodeMatch,
      kur,
      sescimEnabled,
      migrationRequired,
      ...(metaData ? { meta: metaData } : {}),
    })
  } catch (e) {
    console.error('[magaza/ara] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
