import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import { isMissingCariTableError, nextNegativeBlkodu, recalculateCariSummary } from '@/lib/cari-db'
import { normalizeCariCurrency } from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const db = createAkdagAdminClient()
  let insertedDebitId: string | null = null

  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const body = await req.json()
    const sirketKodu = String(body?.sirket_kodu || '22').trim() || '22'
    const borclananKodu = String(body?.borclanan_cari_kodu || '').trim()
    const alacaklananKodu = String(body?.alacaklanan_cari_kodu || '').trim()
    const tutar = Math.round((Number(body?.tutar) || 0) * 100) / 100
    const paraBirimi = normalizeCariCurrency(body?.para_birimi)
    const rawKur = Number(body?.doviz_kuru)
    const aciklamaRaw = body?.aciklama ? String(body.aciklama).trim() : ''

    if (!borclananKodu || !alacaklananKodu) {
      return NextResponse.json(
        { error: 'Borçlanacak ve alacaklanacak iki cari hesap seçilmelidir.' },
        { status: 400 }
      )
    }
    if (borclananKodu === alacaklananKodu) {
      return NextResponse.json(
        { error: 'Virman işlemi aynı cari hesap arasında yapılamaz.' },
        { status: 400 }
      )
    }
    if (!(tutar > 0)) {
      return NextResponse.json(
        { error: 'Virman tutarı 0\'dan büyük olmalıdır.' },
        { status: 400 }
      )
    }

    let tlTutar = tutar
    let dvzTutar = 0
    let dovizKuru: number | null = null

    if (paraBirimi !== 'TRY') {
      if (!Number.isFinite(rawKur) || rawKur <= 0) {
        return NextResponse.json(
          { error: `${paraBirimi} virmanı için geçerli döviz kuru girilmelidir.` },
          { status: 400 }
        )
      }
      dovizKuru = Math.round(rawKur * 10000) / 10000
      dvzTutar = tutar
      tlTutar = Math.round(dvzTutar * dovizKuru * 100) / 100
    }

    const { data: cariler, error: cErr } = await db
      .from('cari_hesaplar')
      .select('cari_kodu, unvan, aktif_yil')
      .eq('sirket_kodu', sirketKodu)
      .in('cari_kodu', [borclananKodu, alacaklananKodu])

    if (cErr) {
      if (isMissingCariTableError(cErr)) {
        return NextResponse.json({ error: 'Cari tabloları henüz kurulmamış.' }, { status: 503 })
      }
      return NextResponse.json({ error: cErr.message }, { status: 500 })
    }

    const borclanan = (cariler || []).find((c) => c.cari_kodu === borclananKodu)
    const alacaklanan = (cariler || []).find((c) => c.cari_kodu === alacaklananKodu)
    if (!borclanan || !alacaklanan) {
      return NextResponse.json(
        { error: 'Seçilen cari hesaplardan biri bulunamadı.' },
        { status: 404 }
      )
    }

    const tarihObj = body?.tarih
      ? new Date(`${String(body.tarih).slice(0, 10)}T12:00:00.000Z`)
      : new Date()
    const tarihIso = Number.isNaN(tarihObj.getTime()) ? new Date().toISOString() : tarihObj.toISOString()
    const yil = Number(borclanan.aktif_yil || alacaklanan.aktif_yil || new Date(tarihIso).getUTCFullYear() || 2026)

    const groupKey = `WEB_VIRMAN_${crypto.randomUUID().slice(0, 8).toUpperCase()}`
    const evrakNo = body?.evrak_no
      ? String(body.evrak_no).trim()
      : `VRM-${Date.now().toString().slice(-6)}`

    const blk1 = await nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', sirketKodu, yil)
    const blk2 = blk1 - 1

    const debitNote = [aciklamaRaw, `Virman → ${alacaklanan.unvan}`].filter(Boolean).join(' · ')
    const creditNote = [aciklamaRaw, `Virman ← ${borclanan.unvan}`].filter(Boolean).join(' · ')

    // 1. Borçlanacak cariye BORÇ satırı
    const { data: debitRow, error: dErr } = await db
      .from('cari_ekstre_hareketleri')
      .insert({
        sirket_kodu: sirketKodu,
        yil,
        kaynak_blkodu: blk1,
        cari_kodu: borclananKodu,
        tarih: tarihIso,
        vade_tarihi: tarihIso,
        evrak_no: evrakNo,
        islem_turu_kodu: 12,
        islem_turu: 'Virman / Mahsup',
        aciklama: debitNote,
        odeme_kanali: null,
        borc: tlTutar,
        alacak: 0,
        doviz_borc: dvzTutar,
        doviz_alacak: 0,
        doviz_birimi: paraBirimi,
        doviz_kuru: dovizKuru,
        entegrasyon: groupKey,
        devir_mi: false,
        kaynak: 'web_virman',
      })
      .select('*')
      .single()

    if (dErr || !debitRow) {
      return NextResponse.json({ error: dErr?.message || 'Virman borç kaydı eklenemedi.' }, { status: 500 })
    }
    insertedDebitId = debitRow.id

    // 2. Alacaklanacak cariye ALACAK satırı
    const { data: creditRow, error: crErr } = await db
      .from('cari_ekstre_hareketleri')
      .insert({
        sirket_kodu: sirketKodu,
        yil,
        kaynak_blkodu: blk2,
        cari_kodu: alacaklananKodu,
        tarih: tarihIso,
        vade_tarihi: tarihIso,
        evrak_no: evrakNo,
        islem_turu_kodu: 12,
        islem_turu: 'Virman / Mahsup',
        aciklama: creditNote,
        odeme_kanali: null,
        borc: 0,
        alacak: tlTutar,
        doviz_borc: 0,
        doviz_alacak: dvzTutar,
        doviz_birimi: paraBirimi,
        doviz_kuru: dovizKuru,
        entegrasyon: groupKey,
        devir_mi: false,
        kaynak: 'web_virman',
      })
      .select('*')
      .single()

    if (crErr || !creditRow) {
      await db.from('cari_ekstre_hareketleri').delete().eq('id', insertedDebitId)
      return NextResponse.json(
        { error: crErr?.message || 'Virman alacak kaydı eklenemedi, işlem geri alındı.' },
        { status: 500 }
      )
    }

    const [updatedBorclanan, updatedAlacaklanan] = await Promise.all([
      recalculateCariSummary(db, sirketKodu, borclananKodu, yil),
      recalculateCariSummary(db, sirketKodu, alacaklananKodu, yil),
    ])

    return NextResponse.json(
      {
        success: true,
        grup: groupKey,
        evrak_no: evrakNo,
        debitRow,
        creditRow,
        borclananCari: updatedBorclanan,
        alacaklananCari: updatedAlacaklanan,
      },
      { status: 201 }
    )
  } catch (e) {
    if (insertedDebitId) {
      await db.from('cari_ekstre_hareketleri').delete().eq('id', insertedDebitId)
    }
    console.error('[api/admin/cari/virman POST] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    const grup = (searchParams.get('grup') || '').trim()
    if (!grup || !grup.startsWith('WEB_VIRMAN_')) {
      return NextResponse.json(
        { error: 'Geçerli bir web virman grup kodu gereklidir.' },
        { status: 400 }
      )
    }

    const db = createAkdagAdminClient()
    const { data: rows, error: fErr } = await db
      .from('cari_ekstre_hareketleri')
      .select('id, sirket_kodu, cari_kodu, yil, kaynak')
      .eq('entegrasyon', grup)
      .eq('kaynak', 'web_virman')

    if (fErr) return NextResponse.json({ error: fErr.message }, { status: 500 })
    if (!rows || rows.length === 0) {
      return NextResponse.json({ error: 'Virman kaydı bulunamadı.' }, { status: 404 })
    }

    const ids = rows.map((r) => r.id)
    const { error: delErr } = await db.from('cari_ekstre_hareketleri').delete().in('id', ids)
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })

    const affectedMap = new Map<string, { sirket_kodu: string; cari_kodu: string; yil: number }>()
    for (const r of rows) {
      const k = `${r.sirket_kodu}|${r.cari_kodu}|${r.yil}`
      affectedMap.set(k, { sirket_kodu: r.sirket_kodu, cari_kodu: r.cari_kodu, yil: r.yil })
    }

    await Promise.all(
      Array.from(affectedMap.values()).map((a) =>
        recalculateCariSummary(db, a.sirket_kodu, a.cari_kodu, a.yil)
      )
    )

    return NextResponse.json({ success: true, deletedCount: ids.length })
  } catch (e) {
    console.error('[api/admin/cari/virman DELETE] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
