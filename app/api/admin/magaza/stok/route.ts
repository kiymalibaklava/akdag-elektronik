import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
import {
  applyMasterStockChange,
  createAkdagAdminClient,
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

    const db = createAkdagAdminClient()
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
      ...result,
    })
  } catch (e) {
    console.error('[magaza/stok POST] Hata:', e)
    return NextResponse.json({ error: (e as Error).message || 'Sunucu hatası' }, { status: 500 })
  }
}
