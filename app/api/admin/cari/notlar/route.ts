import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()
    const cariKodu = (searchParams.get('cari_kodu') || '').trim()
    const onlyOpen = searchParams.get('onlyOpen') === '1'

    const db = createAkdagAdminClient()
    let q = db
      .from('cari_takip_notlari')
      .select('*')
      .eq('sirket_kodu', sirket)
      .order('tamamlandi', { ascending: true })
      .order('hatirlatma_tarihi', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(200)

    if (cariKodu) q = q.eq('cari_kodu', cariKodu)
    if (onlyOpen) q = q.eq('tamamlandi', false)

    const { data, error } = await q
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') {
        return NextResponse.json({ items: [], migrationRequired: true })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ items: data || [] })
  } catch (e) {
    console.error('[api/admin/cari/notlar GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const body = await req.json()
    const sirket_kodu = String(body?.sirket_kodu || '22').trim()
    const cari_kodu = String(body?.cari_kodu || '').trim()
    const cari_unvan = body?.cari_unvan ? String(body.cari_unvan).trim() : null
    const not_metni = String(body?.not_metni || '').trim()
    const hatirlatma_tarihi = body?.hatirlatma_tarihi ? String(body.hatirlatma_tarihi).trim() : null
    const oncelik = ['dusuk', 'normal', 'yuksek'].includes(body?.oncelik) ? body.oncelik : 'normal'

    if (!cari_kodu || !not_metni) {
      return NextResponse.json({ error: 'Cari kodu ve not metni zorunludur.' }, { status: 400 })
    }

    const db = createAkdagAdminClient()
    const { data, error } = await db
      .from('cari_takip_notlari')
      .insert({
        sirket_kodu,
        cari_kodu,
        cari_unvan,
        not_metni,
        hatirlatma_tarihi: hatirlatma_tarihi || null,
        oncelik,
        tamamlandi: false,
        olusturan_email: admin.email,
      })
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ item: data })
  } catch (e) {
    console.error('[api/admin/cari/notlar POST] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const body = await req.json()
    const id = String(body?.id || '').trim()
    if (!id) return NextResponse.json({ error: 'Not ID zorunludur.' }, { status: 400 })

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof body?.tamamlandi === 'boolean') updates.tamamlandi = body.tamamlandi
    if (typeof body?.not_metni === 'string' && body.not_metni.trim()) updates.not_metni = body.not_metni.trim()
    if (body?.hatirlatma_tarihi !== undefined) updates.hatirlatma_tarihi = body.hatirlatma_tarihi || null
    if (['dusuk', 'normal', 'yuksek'].includes(body?.oncelik)) updates.oncelik = body.oncelik

    const db = createAkdagAdminClient()
    const { data, error } = await db
      .from('cari_takip_notlari')
      .update(updates)
      .eq('id', id)
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ item: data })
  } catch (e) {
    console.error('[api/admin/cari/notlar PATCH] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    let id = (searchParams.get('id') || '').trim()
    if (!id) {
      try {
        const body = await req.json()
        id = String(body?.id || '').trim()
      } catch {}
    }
    if (!id) return NextResponse.json({ error: 'Not ID zorunludur.' }, { status: 400 })

    const db = createAkdagAdminClient()
    const { error } = await db.from('cari_takip_notlari').delete().eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('[api/admin/cari/notlar DELETE] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
