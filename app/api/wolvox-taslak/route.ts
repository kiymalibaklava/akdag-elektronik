import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyAdmin } from '@/lib/admin-auth'
import { applyMasterStockChange, flushMasterStockRevalidate } from '@/lib/stock-sync'

// Service Role Key ile Supabase bağlantısı - RLS'i bypass eder
const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const SAYFA_BOYUTU = 50
const PAGE_FETCH_LIMIT = 1000

function normalizeCode(val?: string | null): string {
  return String(val || '').trim().toUpperCase()
}

interface MatchedProduct {
  id: string
  ad: string
  model_kodu: string | null
  barkod: string | null
  stok_adedi: number
  stok_durumu: string | null
}

// Admin session kontrolü (Bearer JWT veya cookie; user.id döner)
async function getAdminUser(request?: Request): Promise<{ id: string } | null> {
  try {
    if (request) {
      const authHeader = request.headers.get('Authorization') || request.headers.get('authorization')
      if (authHeader?.startsWith('Bearer ')) {
        const bearerUser = await verifyAdmin(request)
        if (bearerUser) return { id: bearerUser.id }
        return null
      }
    }

    const cookieStore = cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value
          },
          set() {},
          remove() {},
        },
      }
    )
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return null

    const { data } = await supabaseAdmin
      .from('site_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()

    return data ? { id: user.id } : null
  } catch {
    return null
  }
}

async function fetchAllProductCodeMap(): Promise<Map<string, MatchedProduct>> {
  const byCode = new Map<string, MatchedProduct>()
  let from = 0

  while (true) {
    const { data, error } = await supabaseAdmin
      .from('urunler')
      .select('id, ad, model_kodu, barkod, stok_adedi, stok_durumu')
      .order('id', { ascending: true })
      .range(from, from + PAGE_FETCH_LIMIT - 1)

    if (error || !data || data.length === 0) break

    for (const u of data) {
      const entry: MatchedProduct = {
        id: u.id,
        ad: u.ad || '',
        model_kodu: u.model_kodu || null,
        barkod: u.barkod || null,
        stok_adedi: Math.round(Number(u.stok_adedi ?? 0)),
        stok_durumu: u.stok_durumu || null,
      }
      const mk = normalizeCode(u.model_kodu)
      const bk = normalizeCode(u.barkod)
      if (mk && !byCode.has(mk)) byCode.set(mk, entry)
      if (bk && !byCode.has(bk)) byCode.set(bk, entry)
    }

    if (data.length < PAGE_FETCH_LIMIT) break
    from += PAGE_FETCH_LIMIT
  }

  return byCode
}

async function fetchPendingTaslak(yil: string | null, search: string) {
  const rows: any[] = []
  let from = 0

  while (true) {
    let query = supabaseAdmin
      .from('wolvox_taslak')
      .select('id, stok_kodu, stok_adi, aciklama, fiyat_doviz, doviz_tipi, stok_miktari, yil, is_processed, updated_at')
      .or('is_processed.eq.false,is_processed.is.null')
      .order('updated_at', { ascending: false })
      .range(from, from + PAGE_FETCH_LIMIT - 1)

    if (yil) {
      query = query.eq('yil', parseInt(yil, 10))
    }

    if (search) {
      const safe = search.replace(/[%_,()]/g, ' ').trim()
      if (safe) {
        query = query.or(`stok_adi.ilike.%${safe}%,stok_kodu.ilike.%${safe}%`)
      }
    }

    const { data, error } = await query
    if (error) throw error
    if (!data || data.length === 0) break

    rows.push(...data)
    if (data.length < PAGE_FETCH_LIMIT) break
    from += PAGE_FETCH_LIMIT
    if (rows.length >= 5000) break
  }

  return rows
}

export async function GET(request: Request) {
  if (!(await getAdminUser(request))) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)
    const yil = searchParams.get('yil')
    const search = searchParams.get('search') || ''
    const tip = searchParams.get('tip') || 'all' // all | stok_farki | yeni_urun

    const [allPending, productMap, yillarRes] = await Promise.all([
      fetchPendingTaslak(yil, search),
      fetchAllProductCodeMap(),
      supabaseAdmin
        .from('wolvox_taslak')
        .select('yil')
        .or('is_processed.eq.false,is_processed.is.null')
        .not('yil', 'is', null)
        .order('yil', { ascending: false })
        .limit(200),
    ])

    const enriched = allPending.map((item) => {
      const matched = productMap.get(normalizeCode(item.stok_kodu)) || null
      const wolvoxQty = Math.round(Number(item.stok_miktari ?? 0))
      const webQty = matched ? matched.stok_adedi : null
      const stokFarki = webQty !== null ? wolvoxQty - webQty : null
      return {
        ...item,
        matched_product: matched,
        stok_farki: stokFarki,
      }
    })

    let stokFarkiCount = 0
    let yeniUrunCount = 0
    for (const row of enriched) {
      if (row.matched_product) stokFarkiCount++
      else yeniUrunCount++
    }

    const filtered =
      tip === 'stok_farki'
        ? enriched.filter((r) => !!r.matched_product)
        : tip === 'yeni_urun'
          ? enriched.filter((r) => !r.matched_product)
          : enriched

    const total = filtered.length
    const totalPages = Math.max(1, Math.ceil(total / SAYFA_BOYUTU))
    const safePage = Math.min(page, totalPages)
    const from = (safePage - 1) * SAYFA_BOYUTU
    const pageData = filtered.slice(from, from + SAYFA_BOYUTU)

    const uniqueYillar = Array.from(
      new Set((yillarRes.data || []).map((r) => r.yil).filter(Boolean))
    )

    return NextResponse.json({
      data: pageData,
      total,
      page: safePage,
      totalPages,
      yillar: uniqueYillar,
      counts: {
        all: enriched.length,
        stok_farki: stokFarkiCount,
        yeni_urun: yeniUrunCount,
      },
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Kuyruk verisi alınamadı' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const admin = await getAdminUser(request)
  if (!admin) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const action = body?.action
    const ids: string[] = Array.isArray(body?.ids)
      ? body.ids.filter((id: unknown) => typeof id === 'string' && id.trim().length > 0)
      : []

    if (action !== 'approve_stock' || ids.length === 0) {
      return NextResponse.json({ error: 'Geçersiz istek (action veya ids eksik).' }, { status: 400 })
    }

    const { data: taslakRows, error: tErr } = await supabaseAdmin
      .from('wolvox_taslak')
      .select('id, stok_kodu, stok_adi, stok_miktari')
      .in('id', ids)

    if (tErr) {
      return NextResponse.json({ error: tErr.message }, { status: 500 })
    }

    if (!taslakRows || taslakRows.length === 0) {
      return NextResponse.json({ error: 'Seçilen taslak kayıtları bulunamadı.' }, { status: 404 })
    }

    const productMap = await fetchAllProductCodeMap()
    const nowIso = new Date().toISOString()

    let updatedCount = 0
    let unchangedCount = 0
    let skippedNoMatchCount = 0
    let hasOrtakChange = false
    const processedIds: string[] = []
    const errors: Array<{ stok_kodu: string; error: string }> = []

    for (const taslak of taslakRows) {
      const matched = productMap.get(normalizeCode(taslak.stok_kodu))
      if (!matched) {
        skippedNoMatchCount++
        continue
      }

      const hedefStok = Math.max(0, Math.round(Number(taslak.stok_miktari) || 0))
      const mevcutStok = Math.round(Number(matched.stok_adedi) || 0)
      const delta = hedefStok - mevcutStok

      try {
        if (delta !== 0) {
          const result = await applyMasterStockChange({
            urunId: matched.id,
            delta,
            kaynak: 'sayim',
            referansNo: `WOLVOX-${taslak.stok_kodu}`,
            aciklama: `Wolvox gece senkronu onaylı stok güncellemesi (${mevcutStok} → ${hedefStok})`,
            userId: admin.id,
            skipRevalidate: true,
          })
          if (result.sescimMode !== 'ozel') {
            hasOrtakChange = true
          }
          updatedCount++
        } else {
          unchangedCount++
        }
        processedIds.push(taslak.id)
      } catch (e: any) {
        errors.push({
          stok_kodu: String(taslak.stok_kodu),
          error: e?.message || 'Stok güncellenemedi',
        })
      }
    }

    if (processedIds.length > 0) {
      await supabaseAdmin
        .from('wolvox_taslak')
        .update({ is_processed: true, updated_at: nowIso })
        .in('id', processedIds)
    }

    if (updatedCount > 0) {
      await flushMasterStockRevalidate(hasOrtakChange)
    }

    return NextResponse.json({
      success: errors.length === 0,
      updatedCount,
      unchangedCount,
      skippedNoMatchCount,
      errors,
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Stok onay işlemi başarısız' }, { status: 500 })
  }
}

// Yoksay / işlendi işaretle — gece 23:00 senkronu değişmemiş aynı ürünü tekrar kuyruğa atmasın
export async function PATCH(request: Request) {
  if (!(await getAdminUser(request))) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const ids: string[] = Array.isArray(body?.ids)
      ? body.ids.filter((id: unknown) => typeof id === 'string' && id.trim().length > 0)
      : typeof body?.id === 'string' && body.id.trim().length > 0
        ? [body.id.trim()]
        : []

    if (ids.length === 0) {
      return NextResponse.json({ error: 'Geçerli kayıt id belirtilmedi.' }, { status: 400 })
    }

    const { error } = await supabaseAdmin
      .from('wolvox_taslak')
      .update({ is_processed: true, updated_at: new Date().toISOString() })
      .in('id', ids)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, ignoredCount: ids.length })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'İşlem başarısız' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  if (!(await getAdminUser(request))) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const isHard = searchParams.get('hard') === '1'
  const { id } = await request.json()

  if (!id) {
    return NextResponse.json({ error: 'Geçersiz kayıt id' }, { status: 400 })
  }

  if (isHard) {
    const { error } = await supabaseAdmin.from('wolvox_taslak').delete().eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ success: true })
  }

  // Varsayılan: yoksayıldı olarak işaretle (gece senkronunda spam önlenir)
  const { error } = await supabaseAdmin
    .from('wolvox_taslak')
    .update({ is_processed: true, updated_at: new Date().toISOString() })
    .eq('id', id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}
