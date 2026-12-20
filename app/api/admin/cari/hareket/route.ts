import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import { isMissingCariTableError, nextNegativeBlkodu, recalculateCariSummary } from '@/lib/cari-db'
import { normalizeCariCurrency } from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

const HAREKET_TYPES: Record<
  string,
  { kod: number; label: string; isBorc: boolean; defaultKanal: string }
> = {
  nakit_tahsilat: { kod: 3, label: 'Nakit Tahsilat', isBorc: false, defaultKanal: 'Nakit Kasa' },
  banka_tahsilat: { kod: 4, label: 'Banka / Havale Tahsilatı', isBorc: false, defaultKanal: 'Banka Havale' },
  pos_tahsilat: { kod: 6, label: 'Kredi Kartı / POS', isBorc: false, defaultKanal: 'POS' },
  nakit_odeme: { kod: 3, label: 'Nakit Ödeme', isBorc: true, defaultKanal: 'Nakit Kasa' },
  banka_odeme: { kod: 4, label: 'Banka / Havale Ödeme', isBorc: true, defaultKanal: 'Banka Havale' },
  borc_dekontu: { kod: 13, label: 'Borç Dekontu', isBorc: true, defaultKanal: 'Manuel Dekont' },
  alacak_dekontu: { kod: 13, label: 'Alacak Dekontu', isBorc: false, defaultKanal: 'Manuel Dekont' },
}

export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const body = await req.json()
    const sirketKodu = String(body?.sirket_kodu || '22').trim()
    const cariKodu = String(body?.cari_kodu || '').trim()
    const hareketTipi = String(body?.hareket_tipi || '').trim()
    const tutar = Math.round((Number(body?.tutar) || 0) * 100) / 100
    const paraBirimi = normalizeCariCurrency(body?.para_birimi)
    const rawKur = Number(body?.doviz_kuru)
    const evrakNo = body?.evrak_no ? String(body.evrak_no).trim() : null
    const odemeKanal = body?.odeme_kanali ? String(body.odeme_kanali).trim() : null
    const aciklama = body?.aciklama ? String(body.aciklama).trim() : null

    const typeDef = HAREKET_TYPES[hareketTipi]
    if (!cariKodu || !typeDef || !(tutar > 0)) {
      return NextResponse.json(
        { error: 'Cari kodu, geçerli işlem türü ve 0\'dan büyük tutar zorunludur.' },
        { status: 400 }
      )
    }

    let tlTutar = tutar
    let dvzTutar = 0
    let dovizKuru: number | null = null

    if (paraBirimi !== 'TRY') {
      if (!Number.isFinite(rawKur) || rawKur <= 0) {
        return NextResponse.json(
          { error: `${paraBirimi} işlemi için geçerli bir döviz kuru zorunludur.` },
          { status: 400 }
        )
      }
      dovizKuru = Math.round(rawKur * 10000) / 10000
      dvzTutar = tutar
      tlTutar = Math.round(dvzTutar * dovizKuru * 100) / 100
    }

    const db = createAkdagAdminClient()
    const { data: cari } = await db
      .from('cari_hesaplar')
      .select('aktif_yil')
      .eq('sirket_kodu', sirketKodu)
      .eq('cari_kodu', cariKodu)
      .maybeSingle()

    if (!cari) {
      return NextResponse.json({ error: 'Cari kart bulunamadı.' }, { status: 404 })
    }

    const tarihObj = body?.tarih ? new Date(`${String(body.tarih).slice(0, 10)}T12:00:00.000Z`) : new Date()
    const tarihIso = Number.isNaN(tarihObj.getTime()) ? new Date().toISOString() : tarihObj.toISOString()
    const vadeIso = body?.vade_tarihi
      ? new Date(`${String(body.vade_tarihi).slice(0, 10)}T12:00:00.000Z`).toISOString()
      : tarihIso
    const yil = Number(cari.aktif_yil || new Date(tarihIso).getUTCFullYear() || 2026)

    const negBlkodu = await nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', sirketKodu, yil)

    const { data: inserted, error } = await db
      .from('cari_ekstre_hareketleri')
      .insert({
        sirket_kodu: sirketKodu,
        yil,
        kaynak_blkodu: negBlkodu,
        cari_kodu: cariKodu,
        tarih: tarihIso,
        vade_tarihi: vadeIso,
        evrak_no: evrakNo || `WEB-${Math.abs(negBlkodu)}`,
        islem_turu_kodu: typeDef.kod,
        islem_turu: typeDef.label,
        aciklama: aciklama || `${typeDef.label} (Web Panel)`,
        odeme_kanali: odemeKanal || typeDef.defaultKanal,
        borc: typeDef.isBorc ? tlTutar : 0,
        alacak: typeDef.isBorc ? 0 : tlTutar,
        doviz_borc: typeDef.isBorc ? dvzTutar : 0,
        doviz_alacak: typeDef.isBorc ? 0 : dvzTutar,
        doviz_birimi: paraBirimi,
        doviz_kuru: dovizKuru,
        entegrasyon: 'WEB_MANUEL',
        devir_mi: false,
        kaynak: 'web_manuel',
      })
      .select('*')
      .single()

    if (error) {
      if (isMissingCariTableError(error)) {
        return NextResponse.json({ error: 'Cari tabloları henüz kurulmamış.' }, { status: 503 })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const updatedCari = await recalculateCariSummary(db, sirketKodu, cariKodu, yil)

    return NextResponse.json({ item: inserted, cari: updatedCari }, { status: 201 })
  } catch (e) {
    console.error('[api/admin/cari/hareket POST] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    const id = (searchParams.get('id') || '').trim()
    if (!id) return NextResponse.json({ error: 'Hareket ID zorunludur.' }, { status: 400 })

    const db = createAkdagAdminClient()
    const { data: row } = await db
      .from('cari_ekstre_hareketleri')
      .select('id, sirket_kodu, cari_kodu, yil, kaynak')
      .eq('id', id)
      .maybeSingle()

    if (!row) {
      return NextResponse.json({ error: 'Hareket bulunamadı.' }, { status: 404 })
    }
    if (row.kaynak !== 'web_manuel') {
      return NextResponse.json(
        { error: 'Yalnızca web panelinden girilen manuel hareketler buradan silinebilir. Teklif aktarımlarını "Geri Al" ile iptal ediniz.' },
        { status: 403 }
      )
    }

    const { error } = await db.from('cari_ekstre_hareketleri').delete().eq('id', row.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const updatedCari = await recalculateCariSummary(db, row.sirket_kodu, row.cari_kodu, row.yil)
    return NextResponse.json({ success: true, cari: updatedCari })
  } catch (e) {
    console.error('[api/admin/cari/hareket DELETE] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
