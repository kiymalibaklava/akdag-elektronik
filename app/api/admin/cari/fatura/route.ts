import { NextRequest, NextResponse } from 'next/server'
import {
  applyMasterStockChange,
  createAkdagAdminClient,
  verifyAdminFromRequest,
} from '@/lib/stock-sync'
import {
  isMissingCariTableError,
  nextNegativeBlkodu,
  recalculateCariSummary,
} from '@/lib/cari-db'
import { isUuid, normalizeCariCurrency } from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

type BelgeTipi = 'satis' | 'alis' | 'satis_iade' | 'alis_iade'

const BELGE_CONFIG: Record<
  BelgeTipi,
  {
    faturaDurumuKodu: number
    faturaTuru: string
    isCariBorc: boolean
    stockSign: -1 | 1
    defaultPrefix: string
    pesinIsBorc: boolean
    pesinLabel: string
  }
> = {
  satis: {
    faturaDurumuKodu: 1,
    faturaTuru: 'Satış Faturası',
    isCariBorc: true,
    stockSign: -1,
    defaultPrefix: 'WSF',
    pesinIsBorc: false,
    pesinLabel: 'Peşin Fatura Tahsilatı',
  },
  alis: {
    faturaDurumuKodu: 5,
    faturaTuru: 'Alış Faturası',
    isCariBorc: false,
    stockSign: 1,
    defaultPrefix: 'WAF',
    pesinIsBorc: true,
    pesinLabel: 'Peşin Fatura Ödemesi',
  },
  satis_iade: {
    faturaDurumuKodu: 2,
    faturaTuru: 'Satış İade Faturası',
    isCariBorc: false,
    stockSign: 1,
    defaultPrefix: 'WSI',
    pesinIsBorc: true,
    pesinLabel: 'İade Nakit Ödemesi',
  },
  alis_iade: {
    faturaDurumuKodu: 3,
    faturaTuru: 'Alış İade Faturası',
    isCariBorc: true,
    stockSign: -1,
    defaultPrefix: 'WAI',
    pesinIsBorc: false,
    pesinLabel: 'İade Tahsilatı',
  },
}

interface RawKalemInput {
  urun_id?: string | null
  stok_kodu?: string | null
  urun_adi?: string
  miktar?: number
  birim?: string
  birim_fiyat?: number
  iskonto_orani?: number
  kdv_orani?: number
}

export async function POST(req: NextRequest) {
  const db = createAkdagAdminClient()
  const appliedStockDeltas: Array<{ urunId: string; delta: number }> = []
  let insertedFaturaId: string | null = null
  const insertedKalemIds: string[] = []
  const insertedHareketIds: string[] = []
  let rollbackFaturaNo = ''
  let verifiedUserId = 'system'

  const performRollback = async (userId: string) => {
    if (insertedHareketIds.length > 0) {
      await db.from('cari_ekstre_hareketleri').delete().in('id', insertedHareketIds)
    }
    if (insertedKalemIds.length > 0) {
      await db.from('cari_fatura_kalemleri').delete().in('id', insertedKalemIds)
    }
    if (insertedFaturaId) {
      await db.from('cari_faturalar').delete().eq('id', insertedFaturaId)
    }
    for (const s of [...appliedStockDeltas].reverse()) {
      try {
        await applyMasterStockChange({
          urunId: s.urunId,
          delta: -s.delta,
          kaynak: 'iade_iptal',
          referansNo: rollbackFaturaNo || 'ROLLBACK',
          aciklama: 'Web fatura kayıt hatası otomatik stok iadesi',
          userId,
        })
      } catch (rbErr) {
        console.error('[api/admin/cari/fatura POST] Stok rollback hatası:', rbErr)
      }
    }
  }

  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    verifiedUserId = admin.userId

    const body = await req.json()
    const sirketKodu = String(body?.sirket_kodu || '22').trim() || '22'
    const cariKodu = String(body?.cari_kodu || '').trim()
    const belgeTipiRaw = String(body?.belge_tipi || 'satis').trim() as BelgeTipi
    const cfg = BELGE_CONFIG[belgeTipiRaw]

    if (!cariKodu || !cfg) {
      return NextResponse.json(
        { error: 'Geçerli cari kodu ve belge türü zorunludur.' },
        { status: 400 }
      )
    }

    const rawKalemler = Array.isArray(body?.kalemler) ? (body.kalemler as RawKalemInput[]) : []
    if (rawKalemler.length === 0) {
      return NextResponse.json({ error: 'En az 1 ürün veya hizmet satırı ekleyin.' }, { status: 400 })
    }

    const paraBirimi = normalizeCariCurrency(body?.para_birimi)
    const rawKur = Number(body?.doviz_kuru)
    let dovizKuru = 1
    if (paraBirimi !== 'TRY') {
      if (!Number.isFinite(rawKur) || rawKur <= 0) {
        return NextResponse.json(
          { error: `${paraBirimi} faturası için geçerli döviz kuru girilmelidir.` },
          { status: 400 }
        )
      }
      dovizKuru = Math.round(rawKur * 10000) / 10000
    }

    const stokIslesin = body?.stok_islesin !== false
    const stokYetersizIzin = Boolean(body?.stok_yetersiz_izin)
    const pesinTutarInput = Math.max(0, Math.round((Number(body?.pesin_odeme_tutar) || 0) * 100) / 100)
    const pesinKanal = body?.pesin_odeme_kanali ? String(body.pesin_odeme_kanali).trim() : 'GENEL KASA'
    const aciklama = body?.aciklama ? String(body.aciklama).trim() : null

    const { data: cari, error: cErr } = await db
      .from('cari_hesaplar')
      .select('cari_kodu, unvan, aktif_yil')
      .eq('sirket_kodu', sirketKodu)
      .eq('cari_kodu', cariKodu)
      .maybeSingle()

    if (cErr) {
      if (isMissingCariTableError(cErr)) {
        return NextResponse.json({ error: 'Cari tabloları henüz kurulmamış.' }, { status: 503 })
      }
      return NextResponse.json({ error: cErr.message }, { status: 500 })
    }
    if (!cari) {
      return NextResponse.json({ error: 'Cari kart bulunamadı.' }, { status: 404 })
    }

    // Kalem hesaplamaları
    interface ComputedLine {
      urun_id: string | null
      stok_kodu: string | null
      urun_adi: string
      miktar: number
      birim: string
      birim_fiyat_doviz: number
      birim_fiyat_tl: number
      iskonto_orani: number
      iskonto_tl: number
      toplam_tl: number
      kdv_orani: number
      kdv_tl: number
      kdvli_toplam_tl: number
      toplam_doviz: number
    }

    const computedLines: ComputedLine[] = []
    let araToplamTl = 0
    let iskontoToplamTl = 0
    let kdvToplamTl = 0
    let genelToplamTl = 0
    let genelToplamDoviz = 0

    for (const k of rawKalemler) {
      const ad = String(k.urun_adi || '').trim()
      const miktar = Math.round((Number(k.miktar) || 0) * 1000) / 1000
      const birimFiyat = Math.max(0, Math.round((Number(k.birim_fiyat) || 0) * 100) / 100)
      const iskOran = Math.min(100, Math.max(0, Number(k.iskonto_orani) || 0))
      const kdvOran = Math.min(100, Math.max(0, Number(k.kdv_orani) || 0))
      if (!ad || !(miktar > 0)) {
        return NextResponse.json(
          { error: 'Her satırda ürün/hizmet adı ve 0\'dan büyük miktar olmalıdır.' },
          { status: 400 }
        )
      }

      const brutDoviz = Math.round(miktar * birimFiyat * 100) / 100
      const netDoviz = Math.round(brutDoviz * (1 - iskOran / 100) * 100) / 100
      const kdvliDoviz = Math.round(netDoviz * (1 + kdvOran / 100) * 100) / 100

      const birimFiyatTl = Math.round(birimFiyat * dovizKuru * 100) / 100
      const brutTl = Math.round(brutDoviz * dovizKuru * 100) / 100
      const netTl = Math.round(netDoviz * dovizKuru * 100) / 100
      const iskTl = Math.round((brutTl - netTl) * 100) / 100
      const kdvTl = Math.round(netTl * (kdvOran / 100) * 100) / 100
      const kdvliTl = Math.round((netTl + kdvTl) * 100) / 100

      araToplamTl = Math.round((araToplamTl + brutTl) * 100) / 100
      iskontoToplamTl = Math.round((iskontoToplamTl + iskTl) * 100) / 100
      kdvToplamTl = Math.round((kdvToplamTl + kdvTl) * 100) / 100
      genelToplamTl = Math.round((genelToplamTl + kdvliTl) * 100) / 100
      genelToplamDoviz = Math.round((genelToplamDoviz + kdvliDoviz) * 100) / 100

      computedLines.push({
        urun_id: isUuid(k.urun_id) ? String(k.urun_id).trim() : null,
        stok_kodu: k.stok_kodu ? String(k.stok_kodu).trim() : null,
        urun_adi: ad,
        miktar,
        birim: k.birim ? String(k.birim).trim() : 'ADET',
        birim_fiyat_doviz: paraBirimi !== 'TRY' ? birimFiyat : 0,
        birim_fiyat_tl: birimFiyatTl,
        iskonto_orani: iskOran,
        iskonto_tl: iskTl,
        toplam_tl: netTl,
        kdv_orani: kdvOran,
        kdv_tl: kdvTl,
        kdvli_toplam_tl: kdvliTl,
        toplam_doviz: paraBirimi !== 'TRY' ? kdvliDoviz : 0,
      })
    }

    const tarihObj = body?.tarih
      ? new Date(`${String(body.tarih).slice(0, 10)}T12:00:00.000Z`)
      : new Date()
    const tarihIso = Number.isNaN(tarihObj.getTime()) ? new Date().toISOString() : tarihObj.toISOString()
    const vadeIso = body?.vade_tarihi
      ? new Date(`${String(body.vade_tarihi).slice(0, 10)}T12:00:00.000Z`).toISOString()
      : tarihIso
    const yil = Number(cari.aktif_yil || new Date(tarihIso).getUTCFullYear() || 2026)

    // Önce çıkış yönlü (satis / alis_iade) stok yeterliliğini kontrol et
    const qtyByUrunId = new Map<string, { ad: string; qty: number }>()
    if (stokIslesin) {
      for (const line of computedLines) {
        if (!line.urun_id) continue
        const intQty = Math.round(line.miktar)
        if (intQty <= 0) continue
        const prev = qtyByUrunId.get(line.urun_id)
        if (prev) prev.qty += intQty
        else qtyByUrunId.set(line.urun_id, { ad: line.urun_adi, qty: intQty })
      }
    }

    if (stokIslesin && cfg.stockSign < 0 && qtyByUrunId.size > 0 && !stokYetersizIzin) {
      const ids = Array.from(qtyByUrunId.keys())
      const { data: urunler } = await db
        .from('urunler')
        .select('id, ad, stok_adedi')
        .in('id', ids)
      const insufficient: string[] = []
      for (const u of urunler || []) {
        const reqInfo = qtyByUrunId.get(u.id)
        if (!reqInfo) continue
        if (typeof u.stok_adedi === 'number' && u.stok_adedi < reqInfo.qty) {
          insufficient.push(`${u.ad} (Stok: ${u.stok_adedi}, İstenen: ${reqInfo.qty})`)
        }
      }
      if (insufficient.length > 0) {
        return NextResponse.json(
          {
            error: `Yetersiz stok: ${insufficient.join(', ')}. Devam etmek için "Yetersiz stokta da izin ver" seçeneğini işaretleyin veya stokları kapatın.`,
            code: 'INSUFFICIENT_STOCK',
            insufficient,
          },
          { status: 409 }
        )
      }
    }

    // Negatif PK'leri üret
    const [negFatBlkodu, negHrBlkodu, baseKalBlkodu] = await Promise.all([
      nextNegativeBlkodu(db, 'cari_faturalar', sirketKodu, yil),
      nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', sirketKodu, yil),
      nextNegativeBlkodu(db, 'cari_fatura_kalemleri', sirketKodu, yil),
    ])
    const absFat = Math.abs(negFatBlkodu)
    const faturaNo = body?.fatura_no
      ? String(body.fatura_no).trim()
      : `${cfg.defaultPrefix}-${yil}-${String(absFat).padStart(4, '0')}`
    rollbackFaturaNo = faturaNo

    // 1. Stok güncellemeleri (atomik RPC)
    const stockChanges: Array<{ urun_id: string; delta: number; eski_stok: number; yeni_stok: number }> = []
    if (stokIslesin && qtyByUrunId.size > 0) {
      for (const [urunId, info] of Array.from(qtyByUrunId.entries())) {
        const delta = cfg.stockSign * info.qty
        const stRes = await applyMasterStockChange({
          urunId,
          delta,
          kaynak: 'cari_fatura',
          referansNo: faturaNo,
          aciklama: `${cfg.faturaTuru} (${cari.unvan})`,
          userId: admin.userId,
        })
        appliedStockDeltas.push({ urunId, delta })
        stockChanges.push({
          urun_id: urunId,
          delta,
          eski_stok: stRes.eski_stok,
          yeni_stok: stRes.yeni_stok,
        })
      }
    }

    const stokProcessed = appliedStockDeltas.length > 0
    const entKey = stokProcessed ? `WEB_FAT_STOK_${absFat}` : `WEB_FAT_${absFat}`

    // 2. cari_faturalar ekle
    const { data: faturaRow, error: fErr } = await db
      .from('cari_faturalar')
      .insert({
        sirket_kodu: sirketKodu,
        yil,
        kaynak_blkodu: negFatBlkodu,
        cari_kodu: cariKodu,
        fatura_no: faturaNo,
        tarih: tarihIso,
        vade_tarihi: vadeIso,
        fatura_durumu_kodu: cfg.faturaDurumuKodu,
        fatura_turu: cfg.faturaTuru,
        ara_toplam: araToplamTl,
        iskonto_toplam: iskontoToplamTl,
        kdv_toplam: kdvToplamTl,
        genel_toplam: genelToplamTl,
        doviz_toplam: paraBirimi !== 'TRY' ? genelToplamDoviz : 0,
        doviz_birimi: paraBirimi,
        aciklama: aciklama || `${cfg.faturaTuru} (Web Panel)`,
        kaynak: 'web_fatura',
      })
      .select('*')
      .single()

    if (fErr || !faturaRow) {
      await performRollback(admin.userId)
      return NextResponse.json({ error: fErr?.message || 'Fatura başlığı kaydedilemedi.' }, { status: 500 })
    }
    insertedFaturaId = faturaRow.id

    // 3. cari_fatura_kalemleri ekle
    const kalemPayloads = computedLines.map((l, idx) => ({
      sirket_kodu: sirketKodu,
      yil,
      kaynak_blkodu: baseKalBlkodu - idx,
      fatura_blkodu: negFatBlkodu,
      cari_kodu: cariKodu,
      fatura_no: faturaNo,
      fatura_turu: cfg.faturaTuru,
      tarih: tarihIso,
      stok_kodu: l.stok_kodu,
      urun_adi: l.urun_adi,
      miktar: l.miktar,
      birim: l.birim,
      birim_fiyat_tl: l.birim_fiyat_tl,
      toplam_tl: l.toplam_tl,
      kdvli_toplam_tl: l.kdvli_toplam_tl,
      birim_fiyat_doviz: l.birim_fiyat_doviz,
      toplam_doviz: l.toplam_doviz,
      doviz_birimi: paraBirimi,
      kdv_orani: l.kdv_orani,
      iskonto_orani: l.iskonto_orani,
      kaynak: 'web_fatura',
      urun_id: l.urun_id,
    }))

    const { data: kalemRows, error: kErr } = await db
      .from('cari_fatura_kalemleri')
      .insert(kalemPayloads)
      .select('*')

    if (kErr || !kalemRows) {
      await performRollback(admin.userId)
      return NextResponse.json({ error: kErr?.message || 'Fatura kalemleri kaydedilemedi.' }, { status: 500 })
    }
    for (const kr of kalemRows) insertedKalemIds.push(kr.id)

    // 4. cari_ekstre_hareketleri (ana fatura hareketi)
    const { data: hrRow, error: hErr } = await db
      .from('cari_ekstre_hareketleri')
      .insert({
        sirket_kodu: sirketKodu,
        yil,
        kaynak_blkodu: negHrBlkodu,
        cari_kodu: cariKodu,
        tarih: tarihIso,
        vade_tarihi: vadeIso,
        evrak_no: faturaNo,
        islem_turu_kodu: 9,
        islem_turu: cfg.faturaTuru,
        aciklama: aciklama || `${computedLines.length} kalem (${cfg.faturaTuru})`,
        odeme_kanali: null,
        borc: cfg.isCariBorc ? genelToplamTl : 0,
        alacak: cfg.isCariBorc ? 0 : genelToplamTl,
        doviz_borc: cfg.isCariBorc && paraBirimi !== 'TRY' ? genelToplamDoviz : 0,
        doviz_alacak: !cfg.isCariBorc && paraBirimi !== 'TRY' ? genelToplamDoviz : 0,
        doviz_birimi: paraBirimi,
        doviz_kuru: paraBirimi !== 'TRY' ? dovizKuru : null,
        entegrasyon: entKey,
        fatura_blkodu: negFatBlkodu,
        devir_mi: false,
        kaynak: 'web_fatura',
      })
      .select('*')
      .single()

    if (hErr || !hrRow) {
      await performRollback(admin.userId)
      return NextResponse.json({ error: hErr?.message || 'Cari fatura hareketi kaydedilemedi.' }, { status: 500 })
    }
    insertedHareketIds.push(hrRow.id)

    // 5. Opsiyonel peşin tahsilat / ödeme hareketi
    let pesinTl = 0
    if (pesinTutarInput > 0) {
      pesinTl = paraBirimi !== 'TRY' ? Math.round(pesinTutarInput * dovizKuru * 100) / 100 : pesinTutarInput
      const pesinDvz = paraBirimi !== 'TRY' ? pesinTutarInput : 0
      const pesinKod = pesinKanal.toLocaleUpperCase('tr-TR').includes('POS')
        ? 6
        : pesinKanal.toLocaleUpperCase('tr-TR').includes('KASA')
          ? 3
          : 4

      const { data: pesinHr, error: pErr } = await db
        .from('cari_ekstre_hareketleri')
        .insert({
          sirket_kodu: sirketKodu,
          yil,
          kaynak_blkodu: negHrBlkodu - 1,
          cari_kodu: cariKodu,
          tarih: tarihIso,
          vade_tarihi: tarihIso,
          evrak_no: faturaNo,
          islem_turu_kodu: pesinKod,
          islem_turu: cfg.pesinLabel,
          aciklama: `${faturaNo} ${cfg.pesinLabel}`,
          odeme_kanali: pesinKanal,
          borc: cfg.pesinIsBorc ? pesinTl : 0,
          alacak: cfg.pesinIsBorc ? 0 : pesinTl,
          doviz_borc: cfg.pesinIsBorc ? pesinDvz : 0,
          doviz_alacak: cfg.pesinIsBorc ? 0 : pesinDvz,
          doviz_birimi: paraBirimi,
          doviz_kuru: paraBirimi !== 'TRY' ? dovizKuru : null,
          entegrasyon: `WEB_FAT_PESIN_${absFat}`,
          fatura_blkodu: negFatBlkodu,
          devir_mi: false,
          kaynak: 'web_fatura',
        })
        .select('*')
        .single()

      if (pErr) {
        await performRollback(admin.userId)
        return NextResponse.json({ error: pErr.message || 'Peşin ödeme kaydı eklenemedi.' }, { status: 500 })
      }
      if (pesinHr) insertedHareketIds.push(pesinHr.id)
    }

    const updatedCari = await recalculateCariSummary(db, sirketKodu, cariKodu, yil)

    return NextResponse.json(
      {
        success: true,
        fatura: { ...faturaRow, kalemler: kalemRows },
        kalemler: kalemRows,
        cari: updatedCari,
        stockChanges,
        pesinTl,
      },
      { status: 201 }
    )
  } catch (e) {
    await performRollback(verifiedUserId)
    console.error('[api/admin/cari/fatura POST] Hata:', e)
    return NextResponse.json(
      { error: (e as Error).message || 'Fatura oluşturulamadı.' },
      { status: 500 }
    )
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    const faturaId = (searchParams.get('fatura_id') || '').trim()
    if (!faturaId) {
      return NextResponse.json({ error: 'Fatura ID zorunludur.' }, { status: 400 })
    }

    const db = createAkdagAdminClient()
    const { data: fatura } = await db
      .from('cari_faturalar')
      .select('*')
      .eq('id', faturaId)
      .maybeSingle()

    if (!fatura) {
      return NextResponse.json({ error: 'Fatura bulunamadı.' }, { status: 404 })
    }
    if (fatura.kaynak !== 'web_fatura') {
      return NextResponse.json(
        { error: 'Yalnızca web panelinden kesilen doğrudan faturalar buradan geri alınabilir.' },
        { status: 403 }
      )
    }

    const absFat = Math.abs(Number(fatura.kaynak_blkodu))
    const [{ data: kalemler }, { data: hareketler }] = await Promise.all([
      db
        .from('cari_fatura_kalemleri')
        .select('*')
        .eq('sirket_kodu', fatura.sirket_kodu)
        .eq('yil', fatura.yil)
        .eq('fatura_blkodu', fatura.kaynak_blkodu),
      db
        .from('cari_ekstre_hareketleri')
        .select('*')
        .eq('sirket_kodu', fatura.sirket_kodu)
        .eq('yil', fatura.yil)
        .eq('fatura_blkodu', fatura.kaynak_blkodu),
    ])

    const hadStockUpdate = (hareketler || []).some((h) =>
      String(h.entegrasyon || '').startsWith(`WEB_FAT_STOK_${absFat}`)
    )

    // Özgün stok yönünü belirle ve tam tersine çevir
    const origDurum = Number(fatura.fatura_durumu_kodu)
    const origStockSign = origDurum === 1 || origDurum === 3 ? -1 : 1
    let restoredStockCount = 0

    if (hadStockUpdate && kalemler && kalemler.length > 0) {
      for (const k of kalemler) {
        if (!isUuid(k.urun_id)) continue
        const intQty = Math.round(Number(k.miktar || 0))
        if (intQty <= 0) continue
        await applyMasterStockChange({
          urunId: k.urun_id,
          delta: -origStockSign * intQty,
          kaynak: 'iade_iptal',
          referansNo: fatura.fatura_no || `WEB-FAT-${absFat}`,
          aciklama: `${fatura.fatura_turu} geri alma stok düzeltmesi`,
          userId: admin.userId,
        })
        restoredStockCount += 1
      }
    }

    if (hareketler && hareketler.length > 0) {
      await db
        .from('cari_ekstre_hareketleri')
        .delete()
        .in('id', hareketler.map((h) => h.id))
    }
    if (kalemler && kalemler.length > 0) {
      await db
        .from('cari_fatura_kalemleri')
        .delete()
        .in('id', kalemler.map((k) => k.id))
    }
    await db.from('cari_faturalar').delete().eq('id', fatura.id)

    const updatedCari = await recalculateCariSummary(
      db,
      fatura.sirket_kodu,
      fatura.cari_kodu,
      fatura.yil
    )

    return NextResponse.json({
      success: true,
      restoredStockCount,
      cari: updatedCari,
    })
  } catch (e) {
    console.error('[api/admin/cari/fatura DELETE] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
