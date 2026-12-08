import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
import crypto from 'crypto'
import {
  applyMasterStockChange,
  createAkdagAdminClient,
  verifyAdminFromRequest,
} from '@/lib/stock-sync'

function generateSatisNo(): string {
  const now = new Date()
  const yy = String(now.getFullYear()).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const rnd = crypto.randomInt(1000, 9999)
  return `MGZ-${yy}${mm}${dd}-${rnd}`
}

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || '30')))

    const db = createAkdagAdminClient()
    const { data, error } = await db
      .from('magaza_satislari')
      .select('id, satis_no, kalemler, ara_toplam, iskonto, toplam_tutar, odeme_tipi, musteri_adi, notlar, durum, created_at')
      .order('created_at', { ascending: false })
      .limit(limit)

    if (error) {
      if (error.message.includes('magaza_satislari')) {
        return NextResponse.json({
          items: [],
          todaySummary: { count: 0, total: 0, nakit: 0, kart_pos: 0, havale: 0, cari: 0 },
          migrationRequired: true,
        })
      }
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    const startOfDay = new Date()
    startOfDay.setHours(0, 0, 0, 0)

    const todaySummary = { count: 0, total: 0, nakit: 0, kart_pos: 0, havale: 0, cari: 0 }
    for (const s of data || []) {
      if (s.durum !== 'tamamlandi') continue
      if (new Date(s.created_at) >= startOfDay) {
        const amt = Number(s.toplam_tutar) || 0
        todaySummary.count += 1
        todaySummary.total += amt
        if (s.odeme_tipi === 'nakit') todaySummary.nakit += amt
        else if (s.odeme_tipi === 'kart_pos') todaySummary.kart_pos += amt
        else if (s.odeme_tipi === 'havale') todaySummary.havale += amt
        else if (s.odeme_tipi === 'cari') todaySummary.cari += amt
      }
    }

    return NextResponse.json({
      items: data || [],
      todaySummary,
      migrationRequired: false,
    })
  } catch (e) {
    console.error('[magaza/satis GET] Hata:', e)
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
    const kalemler = Array.isArray(body?.kalemler) ? body.kalemler : []
    const iskonto = Math.max(0, Number(body?.iskonto) || 0)
    const odemeTipi = ['nakit', 'kart_pos', 'havale', 'cari'].includes(body?.odeme_tipi)
      ? body.odeme_tipi
      : 'nakit'
    const musteriAdi = typeof body?.musteri_adi === 'string' ? body.musteri_adi.trim().slice(0, 200) : ''
    const notlar = typeof body?.notlar === 'string' ? body.notlar.trim().slice(0, 1000) : ''

    if (kalemler.length === 0) {
      return NextResponse.json({ error: 'Satış sepeti boş.' }, { status: 400 })
    }

    const db = createAkdagAdminClient()

    // 1. Ürünleri ve mevcut stokları doğrula
    const urunIds = kalemler.map((k: any) => k.urun_id).filter(Boolean)
    const { data: dbUrunler, error: uErr } = await db
      .from('urunler')
      .select('id, ad, marka, stok_adedi, stok_durumu')
      .in('id', urunIds)

    if (uErr) {
      return NextResponse.json({ error: uErr.message }, { status: 400 })
    }

    const temizKalemler: any[] = []
    let araToplam = 0

    for (const k of kalemler) {
      const dbUrun = dbUrunler?.find((u) => u.id === k.urun_id)
      if (!dbUrun) {
        return NextResponse.json({ error: `Ürün bulunamadı: ${k.ad || k.urun_id}` }, { status: 400 })
      }
      const adet = Math.trunc(Number(k.adet))
      const birimFiyat = Math.max(0, Number(k.birim_fiyat) || 0)
      if (!Number.isFinite(adet) || adet <= 0) {
        return NextResponse.json({ error: `Geçersiz adet: ${dbUrun.ad}` }, { status: 400 })
      }
      if (typeof dbUrun.stok_adedi === 'number' && dbUrun.stok_adedi < adet) {
        return NextResponse.json(
          { error: `"${dbUrun.ad}" için yeterli stok yok (Mevcut: ${dbUrun.stok_adedi} adet).` },
          { status: 400 }
        )
      }
      const satirToplam = Math.round(birimFiyat * adet)
      araToplam += satirToplam
      temizKalemler.push({
        urun_id: dbUrun.id,
        ad: dbUrun.ad,
        marka: dbUrun.marka || null,
        barkod: k.barkod || null,
        adet,
        birim_fiyat: birimFiyat,
        satir_toplam: satirToplam,
      })
    }

    const toplamTutar = Math.max(0, araToplam - iskonto)
    const satisNo = generateSatisNo()

    // 2. Satışı kaydet (tablo varsa)
    const { data: savedSatis, error: insErr } = await db
      .from('magaza_satislari')
      .insert({
        satis_no: satisNo,
        kalemler: temizKalemler,
        ara_toplam: araToplam,
        iskonto,
        toplam_tutar: toplamTutar,
        odeme_tipi: odemeTipi,
        musteri_adi: musteriAdi || null,
        notlar: notlar || null,
        durum: 'tamamlandi',
        personel_id: admin.userId,
      })
      .select('id, satis_no, toplam_tutar, created_at')
      .single()

    if (insErr) {
      if (insErr.message.includes('magaza_satislari')) {
        return NextResponse.json(
          { error: 'Veritabanında magaza_satislari tablosu bulunamadı. Lütfen barcode-pos-sync-migration.sql dosyasını çalıştırın.' },
          { status: 500 }
        )
      }
      return NextResponse.json({ error: insErr.message }, { status: 400 })
    }

    // 3. Her kalem için merkezi atomik stok düşümü + Sescim ortak stok revalidate
    const syncResults: any[] = []
    for (const k of temizKalemler) {
      const res = await applyMasterStockChange({
        urunId: k.urun_id,
        delta: -k.adet,
        kaynak: 'magaza_elden',
        referansNo: satisNo,
        aciklama: `Mağaza Elden Satış (${odemeTipi}${musteriAdi ? ` — ${musteriAdi}` : ''})`,
        userId: admin.userId,
      })
      syncResults.push({ urun_id: k.urun_id, ...res })
    }

    return NextResponse.json({
      success: true,
      satis: savedSatis,
      syncResults,
    })
  } catch (e) {
    console.error('[magaza/satis POST] Hata:', e)
    return NextResponse.json({ error: (e as Error).message || 'Sunucu hatası' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { id, durum } = await req.json()
    if (!id || durum !== 'iptal') {
      return NextResponse.json({ error: 'Geçersiz iptal isteği' }, { status: 400 })
    }

    const db = createAkdagAdminClient()

    // Atomik iptal kilidi (iki kez iade edilmesini önler)
    const { data: locked, error: lockErr } = await db
      .from('magaza_satislari')
      .update({ durum: 'iptal', updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('durum', 'tamamlandi')
      .select('id, satis_no, kalemler')
      .maybeSingle()

    if (lockErr || !locked) {
      return NextResponse.json({ error: 'Satış bulunamadı veya zaten iptal edilmiş.' }, { status: 404 })
    }

    for (const k of (locked.kalemler as any[]) || []) {
      if (!k.urun_id || !k.adet) continue
      await applyMasterStockChange({
        urunId: k.urun_id,
        delta: Math.abs(Number(k.adet)),
        kaynak: 'iade_iptal',
        referansNo: locked.satis_no,
        aciklama: `Mağaza Elden Satış İptali / İade (${locked.satis_no})`,
        userId: admin.userId,
      })
    }

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('[magaza/satis PATCH] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
