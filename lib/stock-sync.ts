import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { revalidateTag } from 'next/cache'
import type { NextRequest } from 'next/server'

export type StockChangeSource =
  | 'magaza_elden'
  | 'mal_kabul'
  | 'sayim'
  | 'akdag_b2b'
  | 'sescim_online'
  | 'iade_iptal'
  | 'cari_teklif'
  | 'cari_fatura'

export interface StockChangeParams {
  urunId: string
  delta: number
  kaynak: StockChangeSource
  referansNo?: string | null
  aciklama?: string | null
  userId?: string | null
  skipRevalidate?: boolean
}

export interface StockChangeResult {
  eski_stok: number
  yeni_stok: number
  yeni_durum: string
  sescimMode: 'ortak' | 'ozel' | 'bilinmiyor'
}

export interface SescimStockInfo {
  mode: 'ortak' | 'ozel'
  sescim_stok: number | null
  sescim_stok_durumu: string | null
  sescim_fiyat: number | null
  sescim_indirimli_fiyat: number | null
}

export function createAkdagAdminClient(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

export function createSescimAdminClient(): SupabaseClient | null {
  const url = process.env.SESCIM_SUPABASE_URL
  const key = process.env.SESCIM_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/**
 * Gelen Authorization: Bearer <token> isteğinden admin kullanıcı bilgisini doğrular.
 */
export async function verifyAdminFromRequest(
  req: NextRequest
): Promise<{ userId: string; email: string | null } | null> {
  const authHeader = req.headers.get('Authorization')
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null
  if (!token) return null

  const db = createAkdagAdminClient()
  const { data: { user }, error } = await db.auth.getUser(token)
  if (error || !user) return null

  const { data: adminRow } = await db
    .from('site_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle()

  if (!adminRow?.user_id) return null
  return { userId: user.id, email: user.email ?? null }
}

/**
 * Sescim.com'da ilgili ürünler için özel stok (sescim_stok) tanımlı mı, yoksa Akdağ ortak stoğunu mu kullanıyor bilgisini döner.
 */
export async function getSescimStockInfoMap(urunIds: string[]): Promise<Map<string, SescimStockInfo>> {
  const map = new Map<string, SescimStockInfo>()
  if (!urunIds.length) return map

  const sescimDb = createSescimAdminClient()
  if (!sescimDb) return map

  try {
    const { data } = await sescimDb
      .from('sescim_fiyatlar')
      .select('urun_id, sescim_stok, sescim_stok_durumu, sescim_fiyat, sescim_indirimli_fiyat')
      .in('urun_id', urunIds)

    for (const row of data || []) {
      const hasCustomStock =
        row.sescim_stok !== null &&
        row.sescim_stok !== undefined &&
        !Number.isNaN(Number(row.sescim_stok))
      map.set(row.urun_id, {
        mode: hasCustomStock ? 'ozel' : 'ortak',
        sescim_stok: hasCustomStock ? Number(row.sescim_stok) : null,
        sescim_stok_durumu: row.sescim_stok_durumu || null,
        sescim_fiyat: row.sescim_fiyat !== null && row.sescim_fiyat !== undefined ? Number(row.sescim_fiyat) : null,
        sescim_indirimli_fiyat:
          row.sescim_indirimli_fiyat !== null && row.sescim_indirimli_fiyat !== undefined
            ? Number(row.sescim_indirimli_fiyat)
            : null,
      })
    }
  } catch (err) {
    console.warn('[stock-sync] Sescim stok bilgisi alınamadı:', (err as Error).message)
  }

  return map
}

async function pingSescimRevalidate() {
  const sescimUrl = (process.env.SESCIM_SITE_URL || '').replace(/\/+$/, '')
  if (!sescimUrl) return
  try {
    const secret = process.env.INTERNAL_SYNC_SECRET || process.env.REVALIDATE_SECRET || ''
    await fetch(`${sescimUrl}/api/revalidate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret ? { 'x-revalidate-secret': secret } : {}),
      },
      body: JSON.stringify({ tag: 'products' }),
    })
  } catch {
    // Sescim revalidate erişilemese bile Akdağ stok güncellemesi başarılı kalır
  }
}

/**
 * Merkezi Atomik Stok Değişim Motoru:
 * 1. Akdağ ana stoğunu atomik (apply_stock_change RPC) günceller ve stok_hareketleri kaydı atar.
 * 2. Akdağ önbelleğini (revalidateTag('products')) yeniler.
 * 3. Ürün Sescim'de özel stok kullanmıyorsa (sescim_stok === null -> Ortak Stok), Sescim önbelleğini tetikler.
 *    Özel stok varsa Sescim'in manuel stoğuna ASLA dokunmaz.
 */
export async function flushMasterStockRevalidate(hasOrtakChange = true): Promise<void> {
  try {
    revalidateTag('products')
  } catch {}
  if (hasOrtakChange) {
    await pingSescimRevalidate()
  }
}

export async function applyMasterStockChange(params: StockChangeParams): Promise<StockChangeResult> {
  const { urunId, delta, kaynak, referansNo = null, aciklama = null, userId = null, skipRevalidate = false } = params
  const db = createAkdagAdminClient()

  let eskiStok = 0
  let yeniStok = 0
  let yeniDurum = 'stokta'

  // 1. Atomik PostgreSQL RPC ile güncelle
  const { data: rpcData, error: rpcErr } = await db.rpc('apply_stock_change', {
    p_urun_id: urunId,
    p_delta: delta,
    p_kaynak: kaynak,
    p_referans_no: referansNo,
    p_aciklama: aciklama,
    p_user_id: userId,
  })

  if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
    eskiStok = Number(rpcData[0].eski_stok ?? 0)
    yeniStok = Number(rpcData[0].yeni_stok ?? 0)
    yeniDurum = String(rpcData[0].yeni_durum || 'stokta')
  } else {
    // Migration henüz çalıştırılmamışsa güvenli fallback
    const { data: urun, error: getErr } = await db
      .from('urunler')
      .select('stok_adedi, stok_durumu')
      .eq('id', urunId)
      .single()

    if (getErr || !urun) {
      throw new Error(`Ürün bulunamadı (${urunId})`)
    }

    eskiStok = typeof urun.stok_adedi === 'number' ? urun.stok_adedi : 0
    yeniStok = Math.max(0, eskiStok + delta)
    yeniDurum =
      urun.stok_durumu === 'siparise_gore'
        ? 'siparise_gore'
        : yeniStok <= 0
          ? 'tukendi'
          : 'stokta'

    const { error: updErr } = await db
      .from('urunler')
      .update({
        stok_adedi: yeniStok,
        stok_durumu: yeniDurum,
        updated_at: new Date().toISOString(),
      })
      .eq('id', urunId)

    if (updErr) {
      throw new Error(`Stok güncellenemedi: ${updErr.message}`)
    }

    // stok_hareketleri tablosu varsa kaydet (yoksa sessizce geç)
    try {
      await db.from('stok_hareketleri').insert({
        urun_id: urunId,
        eski_stok: eskiStok,
        degisim: delta,
        yeni_stok: yeniStok,
        kaynak,
        referans_no: referansNo,
        aciklama,
        yapan_user_id: userId,
      })
    } catch {}
  }

  // 2. Akdağ Next.js önbelleğini temizle (toplu işlemlerde sonunda tek seferde çağrılabilir)
  if (!skipRevalidate) {
    try {
      revalidateTag('products')
    } catch {}
  }

  // 3. Sescim ortak / özel stok durumunu kontrol et
  let sescimMode: 'ortak' | 'ozel' | 'bilinmiyor' = 'bilinmiyor'
  const sescimInfoMap = await getSescimStockInfoMap([urunId])
  const info = sescimInfoMap.get(urunId)

  if (!info || info.mode === 'ortak') {
    sescimMode = 'ortak'
    // Ortak stoklu ürün: Sescim doğrudan Akdağ urunler.stok_adedi'ni okuduğu için önbelleğini yenile
    if (!skipRevalidate) {
      await pingSescimRevalidate()
    }
  } else {
    sescimMode = 'ozel'
    // Özel Sescim stoğu tanımlı — Sescim'in manuel kotasına dokunulmaz
  }

  return {
    eski_stok: eskiStok,
    yeni_stok: yeniStok,
    yeni_durum: yeniDurum,
    sescimMode,
  }
}
