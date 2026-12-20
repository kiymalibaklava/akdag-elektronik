import { NextRequest, NextResponse } from 'next/server'
import {
  applyMasterStockChange,
  createAkdagAdminClient,
  verifyAdminFromRequest,
} from '@/lib/stock-sync'
import {
  generateNextWebCariKodu,
  isMissingCariTableError,
  nextNegativeBlkodu,
  recalculateCariSummary,
} from '@/lib/cari-db'
import { normalizeProposalItemsForTransfer } from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    const teklifId = (searchParams.get('teklif_id') || '').trim()
    const q = (searchParams.get('q') || '').trim().toLowerCase()
    const onlyPending = searchParams.get('onlyPending') === '1'

    const db = createAkdagAdminClient()

    if (teklifId) {
      const { data: teklif, error: tErr } = await db
        .from('teklifler')
        .select('id, teklif_no, musteri_adi, tarih, ara_toplam, kdv, genel_toplam, kur_usd, kur_eur, ozel_not, urunler, durum, created_at')
        .eq('id', teklifId)
        .maybeSingle()

      if (tErr || !teklif) {
        return NextResponse.json({ error: 'Teklif bulunamadı.' }, { status: 404 })
      }

      const norm = normalizeProposalItemsForTransfer(teklif)
      const catalogIds = Array.from(new Set(norm.items.filter((i) => i.urun_id).map((i) => i.urun_id!)))

      const stockMap = new Map<string, { stok_adedi: number | null; stok_durumu: string | null }>()
      if (catalogIds.length > 0) {
        const { data: urunler } = await db
          .from('urunler')
          .select('id, stok_adedi, stok_durumu')
          .in('id', catalogIds)
        for (const u of urunler || []) {
          stockMap.set(u.id, {
            stok_adedi: typeof u.stok_adedi === 'number' ? u.stok_adedi : null,
            stok_durumu: u.stok_durumu || null,
          })
        }
      }

      const { data: aktarim, error: aktErr } = await db
        .from('cari_teklif_aktarimlari')
        .select('*')
        .eq('teklif_id', teklifId)
        .maybeSingle()

      if (aktErr && isMissingCariTableError(aktErr)) {
        return NextResponse.json({
          teklif,
          normalized: { ...norm, items: [] },
          aktarim: null,
          migrationRequired: true,
        })
      }

      const enrichedItems = norm.items.map((item) => {
        const st = item.urun_id ? stockMap.get(item.urun_id) : null
        const mevcut = st?.stok_adedi ?? null
        const yeterli = !item.is_catalog || mevcut === null || mevcut >= item.miktar
        return {
          ...item,
          mevcut_stok: mevcut,
          stok_durumu: st?.stok_durumu ?? null,
          yeterli_stok: yeterli,
        }
      })

      return NextResponse.json({
        teklif,
        normalized: { ...norm, items: enrichedItems },
        aktarim: aktarim || null,
        migrationRequired: false,
      })
    }

    // Teklif listesi + aktarım durumları
    const [tekRes, aktRes] = await Promise.all([
      db
        .from('teklifler')
        .select('id, teklif_no, musteri_adi, tarih, ara_toplam, kdv, genel_toplam, kur_usd, kur_eur, ozel_not, urunler, durum, created_at')
        .is('bayi_id', null)
        .order('created_at', { ascending: false })
        .limit(120),
      db.from('cari_teklif_aktarimlari').select('*'),
    ])

    if (tekRes.error) {
      return NextResponse.json({ error: tekRes.error.message }, { status: 500 })
    }

    if (aktRes.error && isMissingCariTableError(aktRes.error)) {
      return NextResponse.json({ items: [], migrationRequired: true })
    }

    const aktMap = new Map<string, Record<string, unknown>>()
    for (const a of aktRes.data || []) {
      aktMap.set(a.teklif_id, a)
    }

    const items = (tekRes.data || [])
      .map((t) => ({
        ...t,
        cari_aktarim: aktMap.get(t.id) || null,
      }))
      .filter((t) => {
        if (onlyPending && t.cari_aktarim) return false
        if (q) {
          const hay = `${t.teklif_no || ''} ${t.musteri_adi || ''}`.toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })

    return NextResponse.json({ items, migrationRequired: false })
  } catch (e) {
    console.error('[api/admin/cari/teklif-aktar GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const db = createAkdagAdminClient()
  let lockId: string | null = null
  let insertedFaturaId: string | null = null
  let insertedHareketIds: string[] = []
  let insertedKalemIds: string[] = []

  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const body = await req.json()
    const teklifId = String(body?.teklif_id || '').trim()
    const sirketKodu = String(body?.sirket_kodu || '22').trim() || '22'
    const stokDus = body?.stok_dus !== false
    const stokYetersizIzin = Boolean(body?.stok_yetersiz_izin)
    const pesinOdemeTutar = Math.max(0, Math.round((Number(body?.pesin_odeme_tutar) || 0) * 100) / 100)
    const pesinOdemeTuru = ['nakit', 'havale', 'pos'].includes(body?.pesin_odeme_turu)
      ? String(body.pesin_odeme_turu)
      : 'nakit'
    const aciklama = body?.aciklama ? String(body.aciklama).trim() : null

    if (!teklifId) {
      return NextResponse.json({ error: 'Teklif ID zorunludur.' }, { status: 400 })
    }

    // 1. Teklifi oku ve çift aktarım kontrolü yap
    const [{ data: teklif, error: tErr }, { data: existingAkt, error: aErr }] = await Promise.all([
      db
        .from('teklifler')
        .select('id, teklif_no, musteri_adi, tarih, ara_toplam, kdv, genel_toplam, kur_usd, kur_eur, ozel_not, urunler, durum')
        .eq('id', teklifId)
        .maybeSingle(),
      db
        .from('cari_teklif_aktarimlari')
        .select('id, cari_unvan, cari_kodu')
        .eq('teklif_id', teklifId)
        .maybeSingle(),
    ])

    if (aErr && isMissingCariTableError(aErr)) {
      return NextResponse.json(
        { error: 'Cari tabloları henüz kurulmamış. Lütfen cari-programi-migration.sql dosyasını Supabase\'de çalıştırın.' },
        { status: 503 }
      )
    }
    if (existingAkt) {
      return NextResponse.json(
        { error: `Bu teklif daha önce "${existingAkt.cari_unvan || existingAkt.cari_kodu}" carisine aktarılmış.` },
        { status: 409 }
      )
    }
    if (tErr || !teklif) {
      return NextResponse.json({ error: 'Teklif bulunamadı.' }, { status: 404 })
    }

    // 2. Cari hesabı doğrula veya yeni Web firma oluştur
    let cariKodu = String(body?.cari_kodu || '').trim()
    let cariUnvan = ''
    let activeYear = 2026

    if (!cariKodu && body?.yeni_cari?.unvan) {
      const yeni = body.yeni_cari
      cariKodu = await generateNextWebCariKodu(db, sirketKodu)
      cariUnvan = String(yeni.unvan).trim()
      const optStr = (v: unknown) => {
        const s = String(v ?? '').trim()
        return s.length > 0 ? s : null
      }
      const { error: createErr } = await db.from('cari_hesaplar').insert({
        sirket_kodu: sirketKodu,
        sirket_adi: sirketKodu === 'AKDAGR' ? 'Akdağ Resmi' : 'Akdağ Elektronik',
        cari_kodu: cariKodu,
        unvan: cariUnvan,
        yetkili: optStr(yeni.yetkili),
        grubu: 'Web Cari',
        cep_telefonu: optStr(yeni.telefon),
        telefon1: optStr(yeni.telefon),
        vergi_dairesi: optStr(yeni.vergi_dairesi),
        vergi_no: optStr(yeni.vergi_no),
        il: optStr(yeni.il),
        ilce: optStr(yeni.ilce),
        adres: optStr(yeni.adres),
        para_birimi: 'TRY',
        aktif: true,
        aktif_yil: activeYear,
        kaynak: 'web',
        kayit_tarihi: new Date().toISOString(),
        senkron_tarihi: new Date().toISOString(),
      })
      if (createErr) {
        return NextResponse.json({ error: `Yeni firma oluşturulamadı: ${createErr.message}` }, { status: 500 })
      }
    } else {
      if (!cariKodu) {
        return NextResponse.json({ error: 'Lütfen bir cari hesap seçin veya yeni firma bilgilerini girin.' }, { status: 400 })
      }
      const { data: cariRow } = await db
        .from('cari_hesaplar')
        .select('cari_kodu, unvan, aktif_yil')
        .eq('sirket_kodu', sirketKodu)
        .eq('cari_kodu', cariKodu)
        .maybeSingle()

      if (!cariRow) {
        return NextResponse.json({ error: 'Seçilen cari hesap bulunamadı.' }, { status: 404 })
      }
      cariUnvan = cariRow.unvan
      activeYear = Number(cariRow.aktif_yil || 2026)
    }

    // 3. Teklif kalemlerini normalize et ve canlı stok kontrolü yap
    const norm = normalizeProposalItemsForTransfer(teklif)
    if (norm.items.length === 0) {
      return NextResponse.json({ error: 'Teklifte aktarılacak ürün kalemi bulunmuyor.' }, { status: 400 })
    }

    const catalogQtyMap = new Map<string, { ad: string; miktar: number }>()
    for (const item of norm.items) {
      if (!item.urun_id) continue
      const qtyInt = Math.max(1, Math.round(item.miktar))
      const prev = catalogQtyMap.get(item.urun_id)
      if (prev) prev.miktar += qtyInt
      else catalogQtyMap.set(item.urun_id, { ad: item.ad, miktar: qtyInt })
    }

    const validStockItems: Array<{ urun_id: string; ad: string; miktar: number }> = []
    if (stokDus && catalogQtyMap.size > 0) {
      const ids = Array.from(catalogQtyMap.keys())
      const { data: dbProducts } = await db
        .from('urunler')
        .select('id, ad, stok_adedi')
        .in('id', ids)

      const prodMap = new Map((dbProducts || []).map((p) => [p.id, p]))
      const insufficient: string[] = []

      for (const [urunId, info] of Array.from(catalogQtyMap.entries())) {
        const prod = prodMap.get(urunId)
        if (!prod) continue
        validStockItems.push({ urun_id: urunId, ad: prod.ad || info.ad, miktar: info.miktar })
        if (typeof prod.stok_adedi === 'number' && prod.stok_adedi < info.miktar) {
          insufficient.push(`${prod.ad} (Mevcut: ${prod.stok_adedi}, İstenen: ${info.miktar})`)
        }
      }

      if (insufficient.length > 0 && !stokYetersizIzin) {
        return NextResponse.json(
          {
            error: `Yetersiz stok tespit edildi: ${insufficient.join(', ')}`,
            code: 'INSUFFICIENT_STOCK',
            insufficient,
          },
          { status: 400 }
        )
      }
    }

    // 4. Negatif BLKODU üret (Wolvox pozitif BLKODU ile çakışmaz!)
    const [faturaBlkodu, hareketBlkodu, startKalemBlkodu] = await Promise.all([
      nextNegativeBlkodu(db, 'cari_faturalar', sirketKodu, activeYear),
      nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', sirketKodu, activeYear),
      nextNegativeBlkodu(db, 'cari_fatura_kalemleri', sirketKodu, activeYear),
    ])

    const nowIso = new Date().toISOString()
    const vadeIso = body?.vade_tarihi
      ? new Date(`${String(body.vade_tarihi).slice(0, 10)}T12:00:00.000Z`).toISOString()
      : new Date(Date.now() + 15 * 86400000).toISOString()
    const clampedPesin = Math.min(norm.genelToplam, pesinOdemeTutar)
    const pesinBlkodu = clampedPesin > 0 ? hareketBlkodu - 1 : null

    // 5. Çift aktarım kilidini yaz (UNIQUE teklif_id)
    const { data: lockRow, error: lockErr } = await db
      .from('cari_teklif_aktarimlari')
      .insert({
        teklif_id: teklifId,
        teklif_no: teklif.teklif_no || null,
        sirket_kodu: sirketKodu,
        yil: activeYear,
        cari_kodu: cariKodu,
        cari_unvan: cariUnvan,
        fatura_blkodu: faturaBlkodu,
        hareket_blkodu: hareketBlkodu,
        pesin_hareket_blkodu: pesinBlkodu,
        toplam_tutar: norm.genelToplam,
        pesin_odeme_tutar: clampedPesin,
        stok_dusuldu: false,
        dusulen_stoklar: [],
        olusturan_email: admin.email,
      })
      .select('id')
      .single()

    if (lockErr) {
      if (lockErr.code === '23505') {
        return NextResponse.json({ error: 'Bu teklif zaten aktarıldı.' }, { status: 409 })
      }
      throw lockErr
    }
    lockId = lockRow.id

    // 6. cari_faturalar + cari_fatura_kalemleri + cari_ekstre_hareketleri yaz
    const { data: fatRow, error: fatErr } = await db
      .from('cari_faturalar')
      .insert({
        sirket_kodu: sirketKodu,
        yil: activeYear,
        kaynak_blkodu: faturaBlkodu,
        cari_kodu: cariKodu,
        fatura_no: teklif.teklif_no || `TEK-${Math.abs(faturaBlkodu)}`,
        tarih: nowIso,
        vade_tarihi: vadeIso,
        fatura_durumu_kodu: 1,
        fatura_turu: 'Satış Faturası',
        ara_toplam: norm.araToplam,
        iskonto_toplam: 0,
        kdv_toplam: norm.kdvToplam,
        genel_toplam: norm.genelToplam,
        doviz_toplam: 0,
        doviz_birimi: 'TRY',
        aciklama: aciklama || `Tekliften Aktarım (${teklif.teklif_no || ''})`,
        kaynak: 'web_teklif',
        teklif_id: teklifId,
      })
      .select('id')
      .single()
    if (fatErr) throw fatErr
    insertedFaturaId = fatRow.id

    const kalemPayloads = norm.items.map((item, idx) => ({
      sirket_kodu: sirketKodu,
      yil: activeYear,
      kaynak_blkodu: startKalemBlkodu - idx,
      fatura_blkodu: faturaBlkodu,
      cari_kodu: cariKodu,
      fatura_no: teklif.teklif_no || `TEK-${Math.abs(faturaBlkodu)}`,
      fatura_turu: 'Satış Faturası',
      tarih: nowIso,
      stok_kodu: item.stok_kodu,
      urun_adi: item.ad,
      miktar: item.miktar,
      birim: 'ADET',
      birim_fiyat_tl: item.birim_fiyat_tl,
      toplam_tl: item.toplam_tl,
      kdvli_toplam_tl: item.kdvli_toplam_tl,
      birim_fiyat_doviz: item.birim_fiyat_doviz,
      toplam_doviz: Math.round(item.birim_fiyat_doviz * item.miktar * 100) / 100,
      doviz_birimi: item.para_birimi,
      kdv_orani: item.kdv_orani,
      iskonto_orani: 0,
      kaynak: 'web_teklif',
      urun_id: item.urun_id,
    }))

    const { data: kalRows, error: kalErr } = await db
      .from('cari_fatura_kalemleri')
      .insert(kalemPayloads)
      .select('id')
    if (kalErr) throw kalErr
    insertedKalemIds = (kalRows || []).map((r) => r.id)

    const movementsToInsert: Array<Record<string, unknown>> = [
      {
        sirket_kodu: sirketKodu,
        yil: activeYear,
        kaynak_blkodu: hareketBlkodu,
        cari_kodu: cariKodu,
        tarih: nowIso,
        vade_tarihi: vadeIso,
        evrak_no: teklif.teklif_no || `TEK-${Math.abs(faturaBlkodu)}`,
        islem_turu_kodu: 9,
        islem_turu: 'Satış Faturası',
        aciklama: aciklama || `Tekliften Aktarım (${teklif.teklif_no || ''})`,
        odeme_kanali: 'Web Teklif',
        borc: norm.genelToplam,
        alacak: 0,
        doviz_borc: 0,
        doviz_alacak: 0,
        doviz_birimi: 'TRY',
        entegrasyon: `FTO_${faturaBlkodu}`,
        fatura_blkodu: faturaBlkodu,
        devir_mi: false,
        kaynak: 'web_teklif',
        teklif_id: teklifId,
      },
    ]

    if (clampedPesin > 0 && pesinBlkodu !== null) {
      const pKod = pesinOdemeTuru === 'havale' ? 4 : pesinOdemeTuru === 'pos' ? 6 : 3
      const pLabel =
        pesinOdemeTuru === 'havale'
          ? 'Banka / Havale Tahsilatı'
          : pesinOdemeTuru === 'pos'
            ? 'Kredi Kartı / POS'
            : 'Nakit Tahsilat'
      movementsToInsert.push({
        sirket_kodu: sirketKodu,
        yil: activeYear,
        kaynak_blkodu: pesinBlkodu,
        cari_kodu: cariKodu,
        tarih: nowIso,
        vade_tarihi: nowIso,
        evrak_no: teklif.teklif_no || `TEK-${Math.abs(faturaBlkodu)}`,
        islem_turu_kodu: pKod,
        islem_turu: pLabel,
        aciklama: `Teklif Peşin / Kapora Tahsilatı (${teklif.teklif_no || ''})`,
        odeme_kanali: pesinOdemeTuru === 'havale' ? 'Banka Havale' : pesinOdemeTuru === 'pos' ? 'POS' : 'Nakit Kasa',
        borc: 0,
        alacak: clampedPesin,
        doviz_borc: 0,
        doviz_alacak: 0,
        doviz_birimi: 'TRY',
        entegrasyon: 'WEB_TEKLIF_PESIN',
        devir_mi: false,
        kaynak: 'web_teklif',
        teklif_id: teklifId,
      })
    }

    const { data: hrRows, error: hrErr } = await db
      .from('cari_ekstre_hareketleri')
      .insert(movementsToInsert)
      .select('id')
    if (hrErr) throw hrErr
    insertedHareketIds = (hrRows || []).map((r) => r.id)

    // 7. Atomik stok düşümü (applyMasterStockChange -> Akdağ urunler + stok_hareketleri + Sescim ortak stok revalidate)
    const deductedStocks: Array<{ urun_id: string; ad: string; miktar: number; yeni_stok?: number }> = []
    const stockWarnings: string[] = []
    if (stokDus && validStockItems.length > 0) {
      for (const sItem of validStockItems) {
        try {
          const stRes = await applyMasterStockChange({
            urunId: sItem.urun_id,
            delta: -sItem.miktar,
            kaynak: 'cari_teklif',
            referansNo: teklif.teklif_no || `TEK-${Math.abs(faturaBlkodu)}`,
            aciklama: `Tekliften Cariye Aktarım (${cariUnvan})`,
            userId: admin.userId,
          })
          deductedStocks.push({
            urun_id: sItem.urun_id,
            ad: sItem.ad,
            miktar: sItem.miktar,
            yeni_stok: stRes.yeni_stok,
          })
        } catch (stErr) {
          console.error('[teklif-aktar] Stok düşüm hatası:', stErr)
          stockWarnings.push(`${sItem.ad}: ${(stErr as Error).message || 'Stok güncellenemedi'}`)
        }
      }

      await db
        .from('cari_teklif_aktarimlari')
        .update({
          stok_dusuldu: deductedStocks.length > 0,
          dusulen_stoklar: deductedStocks,
        })
        .eq('id', lockId)
    }

    // 8. Teklif durumunu güncelle & cari özeti yeniden hesapla
    await db.from('teklifler').update({ durum: 'onaylandi' }).eq('id', teklifId)
    const updatedCari = await recalculateCariSummary(db, sirketKodu, cariKodu, activeYear)

    return NextResponse.json({
      success: true,
      cari_kodu: cariKodu,
      cari_unvan: cariUnvan,
      toplam_tutar: norm.genelToplam,
      pesin_odeme_tutar: clampedPesin,
      dusulen_stok_sayisi: deductedStocks.length,
      dusulen_stoklar: deductedStocks,
      stock_warnings: stockWarnings,
      cari: updatedCari,
    })
  } catch (e) {
    // Telafi rollback (kısmi yazım oluştuysa temizle)
    try {
      if (insertedHareketIds.length > 0) {
        await db.from('cari_ekstre_hareketleri').delete().in('id', insertedHareketIds)
      }
      if (insertedKalemIds.length > 0) {
        await db.from('cari_fatura_kalemleri').delete().in('id', insertedKalemIds)
      }
      if (insertedFaturaId) {
        await db.from('cari_faturalar').delete().eq('id', insertedFaturaId)
      }
      if (lockId) {
        await db.from('cari_teklif_aktarimlari').delete().eq('id', lockId)
      }
    } catch {}
    console.error('[api/admin/cari/teklif-aktar POST] Hata:', e)
    return NextResponse.json({ error: (e as Error).message || 'Aktarım hatası' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    const teklifId = (searchParams.get('teklif_id') || '').trim()
    const id = (searchParams.get('id') || '').trim()
    const stokIade = searchParams.get('stok_iade') !== '0'

    if (!teklifId && !id) {
      return NextResponse.json({ error: 'Aktarım ID veya teklif_id zorunludur.' }, { status: 400 })
    }

    const db = createAkdagAdminClient()
    let q = db.from('cari_teklif_aktarimlari').select('*')
    q = teklifId ? q.eq('teklif_id', teklifId) : q.eq('id', id)
    const { data: akt } = await q.maybeSingle()

    if (!akt) {
      return NextResponse.json({ error: 'Aktarım kaydı bulunamadı.' }, { status: 404 })
    }

    // Bağlı cari kayıtlarını temizle
    const hrBlkoduList = [Number(akt.hareket_blkodu)]
    if (akt.pesin_hareket_blkodu !== null && akt.pesin_hareket_blkodu !== undefined) {
      hrBlkoduList.push(Number(akt.pesin_hareket_blkodu))
    }

    await Promise.all([
      db
        .from('cari_ekstre_hareketleri')
        .delete()
        .eq('sirket_kodu', akt.sirket_kodu)
        .eq('yil', akt.yil)
        .in('kaynak_blkodu', hrBlkoduList),
      db
        .from('cari_fatura_kalemleri')
        .delete()
        .eq('sirket_kodu', akt.sirket_kodu)
        .eq('yil', akt.yil)
        .eq('fatura_blkodu', akt.fatura_blkodu),
      db
        .from('cari_faturalar')
        .delete()
        .eq('sirket_kodu', akt.sirket_kodu)
        .eq('yil', akt.yil)
        .eq('kaynak_blkodu', akt.fatura_blkodu),
    ])

    // Stokları geri ekle
    const restored: string[] = []
    if (stokIade && akt.stok_dusuldu && Array.isArray(akt.dusulen_stoklar)) {
      for (const s of akt.dusulen_stoklar as Array<{ urun_id?: string; ad?: string; miktar?: number }>) {
        if (!s?.urun_id || !(Number(s.miktar) > 0)) continue
        try {
          await applyMasterStockChange({
            urunId: s.urun_id,
            delta: Math.abs(Math.round(Number(s.miktar))),
            kaynak: 'iade_iptal',
            referansNo: akt.teklif_no || 'TEKLIF-IPTAL',
            aciklama: `Teklif Cari Aktarımı İptali / Stok İadesi (${akt.cari_unvan || akt.cari_kodu})`,
            userId: admin.userId,
          })
          restored.push(s.ad || s.urun_id)
        } catch (err) {
          console.error('[teklif-aktar DELETE] Stok iade hatası:', err)
        }
      }
    }

    await db.from('cari_teklif_aktarimlari').delete().eq('id', akt.id)
    await db.from('teklifler').update({ durum: 'beklemede' }).eq('id', akt.teklif_id)
    const updatedCari = await recalculateCariSummary(db, akt.sirket_kodu, akt.cari_kodu, akt.yil)

    return NextResponse.json({
      success: true,
      restored_stock_count: restored.length,
      cari: updatedCari,
    })
  } catch (e) {
    console.error('[api/admin/cari/teklif-aktar DELETE] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
