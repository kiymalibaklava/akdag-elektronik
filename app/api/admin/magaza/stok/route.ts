import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

import {
  applyMasterStockChange,
  createAkdagAdminClient,
  flushMasterStockRevalidate,
  verifyAdminFromRequest,
  type StockChangeSource,
} from '@/lib/stock-sync'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const kaynak = searchParams.get('kaynak') || ''
    const urunIdFilter = (searchParams.get('urun_id') || '').trim()
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || '40')))

    const db = createAkdagAdminClient()
    let q = db
      .from('stok_hareketleri')
      .select('id, urun_id, eski_stok, degisim, yeni_stok, kaynak, referans_no, aciklama, created_at')
      .order('created_at', { ascending: false })
      .limit(limit)

    if (kaynak && kaynak !== 'hepsi') {
      q = q.eq('kaynak', kaynak)
    }
    if (urunIdFilter) {
      q = q.eq('urun_id', urunIdFilter)
    }

    const { data, error } = await q
    if (error) {
      if (error.message.includes('stok_hareketleri')) {
        return NextResponse.json({ items: [], migrationRequired: true })
      }
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    const urunIds = Array.from(new Set((data || []).map((r) => r.urun_id).filter(Boolean)))
    const urunMap = new Map<string, { ad: string; marka?: string | null; barkod?: string | null }>()
    if (urunIds.length > 0) {
      const { data: uList } = await db
        .from('urunler')
        .select('id, ad, marka, barkod')
        .in('id', urunIds)
      for (const u of uList || []) {
        urunMap.set(u.id, { ad: u.ad, marka: u.marka, barkod: u.barkod })
      }
    }

    const items = (data || []).map((row) => ({
      ...row,
      urun_ad: urunMap.get(row.urun_id)?.ad || 'Silinmiş Ürün',
      urun_marka: urunMap.get(row.urun_id)?.marka || null,
      urun_barkod: urunMap.get(row.urun_id)?.barkod || null,
    }))

    return NextResponse.json({ items, migrationRequired: false })
  } catch (e) {
    console.error('[magaza/stok GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const body = await req.json()
    const db = createAkdagAdminClient()

    // ── TOPLU SERİ MAL KABUL / SERİ RAF SAYIMI ──
    if (body?.action === 'batch') {
      const mode = body?.mode === 'sayim' ? 'sayim' : 'mal_kabul'
      const rawItems = Array.isArray(body?.items) ? body.items : []
      const aciklamaGenel =
        typeof body?.aciklama === 'string' && body.aciklama.trim()
          ? body.aciklama.trim().slice(0, 200)
          : mode === 'sayim'
            ? 'Tablet Seri Raf Sayımı'
            : 'Tablet Seri Mal Kabul'

      if (rawItems.length === 0) {
        return NextResponse.json({ error: 'İşlenecek ürün listesi boş.' }, { status: 400 })
      }
      if (rawItems.length > 1000) {
        return NextResponse.json({ error: 'Tek seferde en fazla 1000 kalem işlenebilir.' }, { status: 400 })
      }

      // Mükerrer urun_id'leri güvenli birleştir (sayim: son değer geçerli, mal_kabul: adetler toplanır)
      const mergedMap = new Map<string, number>()
      for (const item of rawItems) {
        const uid = String(item.urun_id || '').trim()
        const qty = Math.trunc(Number(item.adet))
        if (!uid || !Number.isFinite(qty)) continue
        if (mode === 'mal_kabul') {
          if (qty <= 0) continue
          mergedMap.set(uid, (mergedMap.get(uid) || 0) + qty)
        } else {
          if (qty < 0) continue
          mergedMap.set(uid, qty)
        }
      }

      const ids = Array.from(mergedMap.keys())
      const currentMap = new Map<string, { ad: string; stok_adedi: number }>()
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100)
        const { data: currentRows } = await db
          .from('urunler')
          .select('id, ad, stok_adedi')
          .in('id', chunk)
        for (const r of currentRows || []) {
          currentMap.set(r.id, { ad: r.ad, stok_adedi: Number(r.stok_adedi ?? 0) })
        }
      }

      const results: Array<{
        urun_id: string
        ad: string
        eski_stok: number
        yeni_stok: number
        delta: number
        sescimMode: string
      }> = []
      let hasOrtakChange = false
      let changedCount = 0
      let unchangedCount = 0

      for (const [uid, qty] of Array.from(mergedMap.entries())) {
        const cur = currentMap.get(uid)
        if (!cur) continue

        let delta = 0
        let kaynak: StockChangeSource = 'mal_kabul'
        let note = aciklamaGenel

        if (mode === 'mal_kabul') {
          if (qty <= 0) continue
          delta = qty
          kaynak = 'mal_kabul'
          note = `${aciklamaGenel} (+${qty})`
        } else {
          if (qty < 0) continue
          delta = qty - cur.stok_adedi
          if (delta === 0) {
            unchangedCount += 1
            results.push({
              urun_id: uid,
              ad: cur.ad,
              eski_stok: cur.stok_adedi,
              yeni_stok: cur.stok_adedi,
              delta: 0,
              sescimMode: 'degismedi',
            })
            continue
          }
          kaynak = 'sayim'
          note = `${aciklamaGenel} (${cur.stok_adedi} → ${qty})`
        }

        const res = await applyMasterStockChange({
          urunId: uid,
          delta,
          kaynak,
          aciklama: note,
          userId: admin.userId,
          skipRevalidate: true,
        })
        changedCount += 1
        if (res.sescimMode === 'ortak') hasOrtakChange = true

        results.push({
          urun_id: uid,
          ad: cur.ad,
          eski_stok: res.eski_stok,
          yeni_stok: res.yeni_stok,
          delta,
          sescimMode: res.sescimMode,
        })
      }

      // Tüm toplu işlem sonunda önbellek ve Sescim revalidate yalnızca 1 kez tetiklenir
      if (changedCount > 0) {
        await flushMasterStockRevalidate(hasOrtakChange)
      }

      return NextResponse.json({
        success: true,
        processedCount: results.length,
        changedCount,
        unchangedCount,
        results,
      })
    }

    // ── TEKLİ HIZLI STOK İŞLEMİ ──
    const urunId = String(body?.urun_id || '').trim()
    const islem = String(body?.islem || 'ekle') // 'ekle' | 'cikar' | 'sayim'
    const adet = Math.trunc(Number(body?.adet))
    const aciklama = typeof body?.aciklama === 'string' ? body.aciklama.trim().slice(0, 300) : ''

    if (!urunId || !Number.isFinite(adet)) {
      return NextResponse.json({ error: 'Geçersiz ürün veya adet.' }, { status: 400 })
    }

    if ((islem === 'ekle' || islem === 'cikar') && adet <= 0) {
      return NextResponse.json({ error: 'Adet 1 veya daha büyük olmalıdır.' }, { status: 400 })
    }
    if (islem === 'sayim' && adet < 0) {
      return NextResponse.json({ error: 'Sayım adedi negatif olamaz.' }, { status: 400 })
    }

    let delta = 0
    let kaynak: StockChangeSource = 'mal_kabul'
    let defaultAciklama = ''

    if (islem === 'ekle') {
      delta = adet
      kaynak = 'mal_kabul'
      defaultAciklama = `Tablet Mal Kabul (+${adet})`
    } else if (islem === 'cikar') {
      delta = -adet
      kaynak = 'magaza_elden'
      defaultAciklama = `Tablet Hızlı Stok Çıkışı (-${adet})`
    } else if (islem === 'sayim') {
      const { data: u, error: uErr } = await db
        .from('urunler')
        .select('stok_adedi')
        .eq('id', urunId)
        .single()
      if (uErr || !u) {
        return NextResponse.json({ error: 'Ürün bulunamadı.' }, { status: 404 })
      }
      const mevcut = typeof u.stok_adedi === 'number' ? u.stok_adedi : 0
      delta = adet - mevcut
      kaynak = 'sayim'
      defaultAciklama = `Raf Sayımı (${mevcut} → ${adet})`
    } else {
      return NextResponse.json({ error: 'Geçersiz işlem tipi.' }, { status: 400 })
    }

    const result = await applyMasterStockChange({
      urunId,
      delta,
      kaynak,
      aciklama: aciklama || defaultAciklama,
      userId: admin.userId,
    })

    return NextResponse.json({
      success: true,
      eskiStok: result.eski_stok,
      yeniStok: result.yeni_stok,
      ...result,
    })
  } catch (e) {
    console.error('[magaza/stok POST] Hata:', e)
    return NextResponse.json({ error: (e as Error).message || 'Sunucu hatası' }, { status: 500 })
  }
}
