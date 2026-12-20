import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

import crypto from 'crypto'
import {
  applyMasterStockChange,
  createAkdagAdminClient,
  verifyAdminFromRequest,
} from '@/lib/stock-sync'
import { nextNegativeBlkodu, recalculateCariSummary } from '@/lib/cari-db'
import {
  computeZReportSummary,
  getRemainingRefundableQty,
  validateSplitPayments,
  type IadeKalemKaydi,
  type MagazaSatisRow,
  type OdemeParca,
  type TekilOdemeTipi,
} from '@/lib/magaza-pos-utils'

function generateSatisNo(): string {
  const now = new Date()
  const yy = String(now.getFullYear()).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const rnd = crypto.randomInt(1000, 9999)
  return `MGZ-${yy}${mm}${dd}-${rnd}`
}

const SELECT_V2 =
  'id, satis_no, kalemler, ara_toplam, iskonto, toplam_tutar, odeme_tipi, odeme_detay, nakit_alinan, para_ustu, musteri_adi, musteri_telefon, bayi_id, fiyat_profili, iade_kalemler, iade_toplam, notlar, durum, created_at'

const SELECT_V1 =
  'id, satis_no, kalemler, ara_toplam, iskonto, toplam_tutar, odeme_tipi, musteri_adi, notlar, durum, created_at'

function resolveDateRange(preset: string, fromParam: string, toParam: string): { fromIso: string | null; toIso: string | null } {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)

  if (preset === 'today') {
    return { fromIso: startOfToday.toISOString(), toIso: null }
  }
  if (preset === 'yesterday') {
    const startYesterday = new Date(startOfToday)
    startYesterday.setDate(startYesterday.getDate() - 1)
    return { fromIso: startYesterday.toISOString(), toIso: startOfToday.toISOString() }
  }
  if (preset === 'week') {
    const startWeek = new Date(startOfToday)
    const day = startWeek.getDay()
    const diff = day === 0 ? 6 : day - 1
    startWeek.setDate(startWeek.getDate() - diff)
    return { fromIso: startWeek.toISOString(), toIso: null }
  }
  if (preset === 'month') {
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0)
    return { fromIso: startMonth.toISOString(), toIso: null }
  }
  if (preset === 'custom') {
    const fromIso = fromParam ? new Date(`${fromParam}T00:00:00`).toISOString() : null
    const toIso = toParam ? new Date(`${toParam}T23:59:59.999`).toISOString() : null
    return { fromIso, toIso }
  }
  return { fromIso: null, toIso: null }
}

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const limit = Math.min(500, Math.max(1, Number(searchParams.get('limit') || '100')))
    const range = (searchParams.get('range') || 'today').trim() // 'today' | 'yesterday' | 'week' | 'month' | 'custom' | 'all'
    const fromParam = (searchParams.get('from') || '').trim()
    const toParam = (searchParams.get('to') || '').trim()
    const qText = (searchParams.get('q') || '').trim()
    const odemeTipiFilter = (searchParams.get('odemeTipi') || '').trim()
    const durumFilter = (searchParams.get('durum') || '').trim()

    const db = createAkdagAdminClient()
    const { fromIso, toIso } = resolveDateRange(range, fromParam, toParam)

    const buildQuery = (cols: string) => {
      let query = db
        .from('magaza_satislari')
        .select(cols)
        .order('created_at', { ascending: false })
        .limit(limit)

      if (fromIso) query = query.gte('created_at', fromIso)
      if (toIso) query = query.lte('created_at', toIso)
      if (odemeTipiFilter && odemeTipiFilter !== 'hepsi') {
        query = query.eq('odeme_tipi', odemeTipiFilter)
      }
      if (durumFilter && durumFilter !== 'hepsi') {
        query = query.eq('durum', durumFilter)
      }
      if (qText) {
        const clean = qText.replace(/,/g, ' ')
        query = query.or(`satis_no.ilike.%${clean}%,musteri_adi.ilike.%${clean}%,notlar.ilike.%${clean}%`)
      }
      return query
    }

    let v2MigrationMissing = false
    let res = await buildQuery(SELECT_V2)

    if (res.error) {
      if (res.error.message.includes('magaza_satislari')) {
        const emptySummary = computeZReportSummary([])
        return NextResponse.json({
          items: [],
          summary: emptySummary,
          todaySummary: { count: 0, total: 0, nakit: 0, kart_pos: 0, havale: 0, cari: 0 },
          migrationRequired: true,
          v2MigrationMissing: false,
        })
      }
      // POS v2 kolonları henüz eklenmemişse V1 kolonlarıyla sorunsuz devam et
      v2MigrationMissing = true
      res = await buildQuery(SELECT_V1)
      if (res.error) {
        return NextResponse.json({ error: res.error.message }, { status: 400 })
      }
    }

    const items = (res.data || []) as unknown as MagazaSatisRow[]
    const summary = computeZReportSummary(items)

    // Üst bar için bugünün net özetini her zaman doğru hesapla
    let todaySummary = {
      count: summary.count,
      total: summary.netTotal,
      nakit: summary.nakit,
      kart_pos: summary.kart_pos,
      havale: summary.havale,
      cari: summary.cari,
    }

    if (range !== 'today' || qText || odemeTipiFilter || durumFilter) {
      const startToday = new Date()
      startToday.setHours(0, 0, 0, 0)
      const todayRes = await db
        .from('magaza_satislari')
        .select(v2MigrationMissing ? SELECT_V1 : SELECT_V2)
        .gte('created_at', startToday.toISOString())
        .limit(500)

      if (!todayRes.error && todayRes.data) {
        const tSum = computeZReportSummary(todayRes.data as unknown as MagazaSatisRow[])
        todaySummary = {
          count: tSum.count,
          total: tSum.netTotal,
          nakit: tSum.nakit,
          kart_pos: tSum.kart_pos,
          havale: tSum.havale,
          cari: tSum.cari,
        }
      }
    }

    return NextResponse.json({
      items,
      summary,
      todaySummary,
      migrationRequired: false,
      v2MigrationMissing,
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
    const iskonto = Math.max(0, Math.round(Number(body?.iskonto) || 0))
    const rawOdemeTipi = String(body?.odeme_tipi || 'nakit')
    const odemeTipi = ['nakit', 'kart_pos', 'havale', 'cari', 'karma'].includes(rawOdemeTipi)
      ? rawOdemeTipi
      : 'nakit'
    const musteriAdi = typeof body?.musteri_adi === 'string' ? body.musteri_adi.trim().slice(0, 200) : ''
    const musteriTelefon =
      typeof body?.musteri_telefon === 'string' ? body.musteri_telefon.trim().slice(0, 40) : ''
    const bayiId = typeof body?.bayi_id === 'string' && body.bayi_id.trim() ? body.bayi_id.trim() : null
    const cariKodu = typeof body?.cari_kodu === 'string' ? body.cari_kodu.trim() : ''
    const cariSirketKodu =
      typeof body?.cari_sirket_kodu === 'string' && body.cari_sirket_kodu.trim()
        ? body.cari_sirket_kodu.trim()
        : '22'
    const fiyatProfili = ['liste', 'bayi', 'sescim'].includes(body?.fiyat_profili)
      ? body.fiyat_profili
      : 'liste'
    const notlar = typeof body?.notlar === 'string' ? body.notlar.trim().slice(0, 1000) : ''
    const nakitAlinan =
      body?.nakit_alinan !== undefined && body?.nakit_alinan !== null && body?.nakit_alinan !== ''
        ? Math.max(0, Number(body.nakit_alinan) || 0)
        : null

    if (kalemler.length === 0) {
      return NextResponse.json({ error: 'Satış sepeti boş.' }, { status: 400 })
    }

    const db = createAkdagAdminClient()

    // 1. Katalog ürünlerini doğrula (özel/serbest kalemler stok doğrulamasından muaftır)
    const catalogIds = Array.from(
      new Set(kalemler.filter((k: any) => !k.is_custom && k.urun_id).map((k: any) => String(k.urun_id)))
    )

    let dbUrunler: any[] = []
    if (catalogIds.length > 0) {
      const { data, error: uErr } = await db
        .from('urunler')
        .select('id, ad, marka, stok_adedi, stok_durumu')
        .in('id', catalogIds)
      if (uErr) {
        return NextResponse.json({ error: uErr.message }, { status: 400 })
      }
      dbUrunler = data || []
    }

    const temizKalemler: any[] = []
    let araToplam = 0
    const qtyByProductId = new Map<string, number>()

    for (const k of kalemler) {
      const adet = Math.trunc(Number(k.adet))
      const birimFiyat = Math.max(0, Number(k.birim_fiyat) || 0)
      const satirIskonto = Math.max(0, Math.round(Number(k.satir_iskonto) || 0))

      if (!Number.isFinite(adet) || adet <= 0) {
        return NextResponse.json({ error: `Geçersiz adet: ${k.ad || 'Kalem'}` }, { status: 400 })
      }

      if (k.is_custom || !k.urun_id) {
        const customAd = String(k.ad || '').trim().slice(0, 240)
        if (!customAd) {
          return NextResponse.json({ error: 'Özel kalem adı boş olamaz.' }, { status: 400 })
        }
        const satirToplam = Math.max(0, Math.round(birimFiyat * adet) - satirIskonto)
        araToplam += satirToplam
        temizKalemler.push({
          urun_id: null,
          is_custom: true,
          ad: customAd,
          marka: 'Özel / Hizmet',
          barkod: null,
          adet,
          liste_fiyat: birimFiyat,
          birim_fiyat: birimFiyat,
          satir_iskonto: satirIskonto,
          satir_toplam: satirToplam,
        })
        continue
      }

      const dbUrun = dbUrunler.find((u) => u.id === k.urun_id)
      if (!dbUrun) {
        return NextResponse.json({ error: `Ürün bulunamadı: ${k.ad || k.urun_id}` }, { status: 400 })
      }

      const nextQty = (qtyByProductId.get(dbUrun.id) || 0) + adet
      qtyByProductId.set(dbUrun.id, nextQty)

      if (typeof dbUrun.stok_adedi === 'number' && dbUrun.stok_adedi < nextQty) {
        return NextResponse.json(
          { error: `"${dbUrun.ad}" için yeterli stok yok (Mevcut: ${dbUrun.stok_adedi} adet).` },
          { status: 400 }
        )
      }

      const satirToplam = Math.max(0, Math.round(birimFiyat * adet) - satirIskonto)
      araToplam += satirToplam
      temizKalemler.push({
        urun_id: dbUrun.id,
        is_custom: false,
        ad: dbUrun.ad,
        marka: dbUrun.marka || null,
        barkod: k.barkod || null,
        adet,
        liste_fiyat: Number(k.liste_fiyat) || birimFiyat,
        birim_fiyat: birimFiyat,
        satir_iskonto: satirIskonto,
        satir_toplam: satirToplam,
      })
    }

    const toplamTutar = Math.max(0, araToplam - iskonto)

    // 2. Ödeme detaylarını doğrula (Parçalı ödeme desteği)
    let odemeDetay: OdemeParca[] = []
    if (odemeTipi === 'karma') {
      const splitCheck = validateSplitPayments(toplamTutar, body?.odeme_detay || [])
      if (!splitCheck.valid) {
        return NextResponse.json({ error: splitCheck.error || 'Parçalı ödeme tutarları uyuşmuyor.' }, { status: 400 })
      }
      odemeDetay = splitCheck.cleanParts
    } else {
      odemeDetay = [{ tip: odemeTipi as TekilOdemeTipi, tutar: toplamTutar }]
    }

    const nakitPay = odemeDetay.filter((p) => p.tip === 'nakit').reduce((s, p) => s + p.tutar, 0)
    const paraUstu =
      nakitAlinan !== null && nakitPay > 0 && nakitAlinan >= nakitPay
        ? Math.round(nakitAlinan - nakitPay)
        : null

    const satisNo = generateSatisNo()

    const fullPayload: Record<string, any> = {
      satis_no: satisNo,
      kalemler: temizKalemler,
      ara_toplam: araToplam,
      iskonto,
      toplam_tutar: toplamTutar,
      odeme_tipi: odemeTipi,
      odeme_detay: odemeDetay,
      nakit_alinan: nakitAlinan,
      para_ustu: paraUstu,
      musteri_adi: musteriAdi || null,
      musteri_telefon: musteriTelefon || null,
      bayi_id: bayiId,
      fiyat_profili: fiyatProfili,
      notlar: notlar || null,
      durum: 'tamamlandi',
      personel_id: admin.userId,
    }

    let insertRes = await db
      .from('magaza_satislari')
      .insert(fullPayload)
      .select('id, satis_no, toplam_tutar, created_at')
      .single()

    // POS v2 migration henüz çalıştırılmadıysa çekirdek kolonlarla güvenli fallback kaydet
    if (insertRes.error && !insertRes.error.message.includes('magaza_satislari')) {
      const splitNote =
        odemeTipi === 'karma'
          ? `[Parçalı: ${odemeDetay.map((p) => `${p.tip}:${p.tutar}₺`).join(' + ')}]`
          : ''
      const telNote = musteriTelefon ? `[Tel: ${musteriTelefon}]` : ''
      const fallbackNot = [notlar, splitNote, telNote].filter(Boolean).join(' | ') || null

      insertRes = await db
        .from('magaza_satislari')
        .insert({
          satis_no: satisNo,
          kalemler: temizKalemler,
          ara_toplam: araToplam,
          iskonto,
          toplam_tutar: toplamTutar,
          odeme_tipi: odemeTipi === 'karma' ? (odemeDetay[0]?.tip || 'nakit') : odemeTipi,
          musteri_adi: musteriAdi || null,
          notlar: fallbackNot,
          durum: 'tamamlandi',
          personel_id: admin.userId,
        })
        .select('id, satis_no, toplam_tutar, created_at')
        .single()
    }

    if (insertRes.error || !insertRes.data) {
      if (insertRes.error?.message.includes('magaza_satislari')) {
        return NextResponse.json(
          { error: 'Veritabanında magaza_satislari tablosu bulunamadı. Lütfen barcode-pos-sync-migration.sql dosyasını çalıştırın.' },
          { status: 500 }
        )
      }
      return NextResponse.json({ error: insertRes.error?.message || 'Satış kaydedilemedi' }, { status: 400 })
    }

    // 3. Yalnızca katalog ürünleri için merkezi atomik stok düşümü + Sescim ortak stok revalidate
    const syncResults: any[] = []
    for (const k of temizKalemler) {
      if (k.is_custom || !k.urun_id) continue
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

    // 4. Opsiyonel Akdağ Cari (/admin/cari) Veresiye Entegrasyonu
    const cariPart = odemeDetay
      .filter((p) => p.tip === 'cari')
      .reduce((s, p) => s + (Number(p.tutar) || 0), 0)
    let cariSync: {
      synced: boolean
      cari_kodu?: string
      cari_unvan?: string
      yeni_bakiye?: number
      error?: string
    } | null = null

    if (cariKodu && cariPart > 0.01) {
      try {
        const { data: cariRow } = await db
          .from('cari_hesaplar')
          .select('cari_kodu, unvan, aktif_yil')
          .eq('sirket_kodu', cariSirketKodu)
          .eq('cari_kodu', cariKodu)
          .maybeSingle()

        if (cariRow) {
          const nowIso = new Date().toISOString()
          const yil = Number(cariRow.aktif_yil || new Date().getUTCFullYear() || 2026)
          const [negFatBlkodu, negHrBlkodu, baseKalBlkodu] = await Promise.all([
            nextNegativeBlkodu(db, 'cari_faturalar', cariSirketKodu, yil),
            nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', cariSirketKodu, yil),
            nextNegativeBlkodu(db, 'cari_fatura_kalemleri', cariSirketKodu, yil),
          ])

          await db.from('cari_faturalar').insert({
            sirket_kodu: cariSirketKodu,
            yil,
            kaynak_blkodu: negFatBlkodu,
            cari_kodu: cariRow.cari_kodu,
            fatura_no: satisNo,
            tarih: nowIso,
            vade_tarihi: nowIso,
            fatura_durumu_kodu: 1,
            fatura_turu: 'Mağaza Satışı',
            ara_toplam: araToplam,
            iskonto_toplam: iskonto,
            kdv_toplam: 0,
            genel_toplam: toplamTutar,
            doviz_toplam: 0,
            doviz_birimi: 'TRY',
            aciklama: notlar || `Mağaza POS Satışı (${odemeTipi})`,
            kaynak: 'web_magaza',
          })

          if (temizKalemler.length > 0) {
            await db.from('cari_fatura_kalemleri').insert(
              temizKalemler.map((k, idx) => ({
                sirket_kodu: cariSirketKodu,
                yil,
                kaynak_blkodu: baseKalBlkodu - idx,
                fatura_blkodu: negFatBlkodu,
                cari_kodu: cariRow.cari_kodu,
                fatura_no: satisNo,
                fatura_turu: 'Mağaza Satışı',
                tarih: nowIso,
                stok_kodu: k.barkod || null,
                urun_adi: k.ad,
                miktar: k.adet,
                birim: 'ADET',
                birim_fiyat_tl: k.birim_fiyat,
                toplam_tl: k.satir_toplam,
                kdvli_toplam_tl: k.satir_toplam,
                birim_fiyat_doviz: 0,
                toplam_doviz: 0,
                doviz_birimi: 'TRY',
                kdv_orani: 0,
                iskonto_orani: 0,
                kaynak: 'web_magaza',
                urun_id: k.is_custom ? null : k.urun_id,
              }))
            )
          }

          await db.from('cari_ekstre_hareketleri').insert({
            sirket_kodu: cariSirketKodu,
            yil,
            kaynak_blkodu: negHrBlkodu,
            cari_kodu: cariRow.cari_kodu,
            tarih: nowIso,
            vade_tarihi: nowIso,
            evrak_no: satisNo,
            islem_turu_kodu: 9,
            islem_turu: 'Mağaza Satışı',
            aciklama: `${temizKalemler.length} kalem (${odemeTipi})`,
            odeme_kanali: null,
            borc: toplamTutar,
            alacak: 0,
            doviz_borc: 0,
            doviz_alacak: 0,
            doviz_birimi: 'TRY',
            entegrasyon: `WEB_MGZ_${satisNo}`,
            fatura_blkodu: negFatBlkodu,
            devir_mi: false,
            kaynak: 'web_magaza',
          })

          // Karma ödemede her peşin ödeme kanalını (Nakit / POS / Havale) ayrı alacak satırı olarak kaydet
          // Böylece Kasa & Banka nakit akışı raporu ve net borç artışı (= cariPart) %100 doğru görünür.
          const paidParts = odemeDetay.filter((p) => p.tip !== 'cari' && Number(p.tutar) > 0.01)
          if (paidParts.length > 0) {
            const paidPayloads = paidParts.map((p, idx) => ({
              sirket_kodu: cariSirketKodu,
              yil,
              kaynak_blkodu: negHrBlkodu - 1 - idx,
              cari_kodu: cariRow.cari_kodu,
              tarih: nowIso,
              vade_tarihi: nowIso,
              evrak_no: satisNo,
              islem_turu_kodu: p.tip === 'kart_pos' ? 6 : p.tip === 'havale' ? 4 : 3,
              islem_turu:
                p.tip === 'kart_pos'
                  ? 'Mağaza POS Tahsilat'
                  : p.tip === 'havale'
                    ? 'Mağaza Havale Tahsilat'
                    : 'Mağaza Nakit Tahsilat',
              aciklama: `Parçalı ödeme peşinatı (${satisNo})`,
              odeme_kanali:
                p.tip === 'kart_pos' ? 'POS' : p.tip === 'havale' ? 'Banka Havale' : 'GENEL KASA',
              borc: 0,
              alacak: Number(p.tutar),
              doviz_borc: 0,
              doviz_alacak: 0,
              doviz_birimi: 'TRY',
              entegrasyon: `WEB_MGZ_PESIN_${p.tip.toUpperCase()}_${satisNo}`,
              fatura_blkodu: negFatBlkodu,
              devir_mi: false,
              kaynak: 'web_magaza',
            }))
            await db.from('cari_ekstre_hareketleri').insert(paidPayloads)
          }

          const updatedCari = await recalculateCariSummary(db, cariSirketKodu, cariRow.cari_kodu, yil)
          cariSync = {
            synced: true,
            cari_kodu: cariRow.cari_kodu,
            cari_unvan: cariRow.unvan,
            yeni_bakiye: updatedCari?.aktif_bakiye,
          }
        } else {
          cariSync = { synced: false, error: 'Seçilen cari kart bulunamadı.' }
        }
      } catch (cErr) {
        console.error('[magaza/satis POST] Cari senkron hatası:', cErr)
        cariSync = { synced: false, error: (cErr as Error).message }
      }
    }

    return NextResponse.json({
      success: true,
      satis: {
        ...insertRes.data,
        odeme_tipi: odemeTipi,
        odeme_detay: odemeDetay,
        nakit_alinan: nakitAlinan,
        para_ustu: paraUstu,
        kalemler: temizKalemler,
        ara_toplam: araToplam,
        iskonto,
        musteri_adi: musteriAdi || null,
        musteri_telefon: musteriTelefon || null,
        fiyat_profili: fiyatProfili,
        notlar: notlar || null,
        durum: 'tamamlandi',
      },
      syncResults,
      cariSync,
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

    const body = await req.json()
    const { id, durum, action, kalemler: refundItems, neden } = body || {}
    if (!id) {
      return NextResponse.json({ error: 'Satış ID zorunludur.' }, { status: 400 })
    }

    const db = createAkdagAdminClient()

    // ── A. KISMİ ÜRÜN İADESİ ──
    if (action === 'kismi_iade') {
      const requested = Array.isArray(refundItems) ? refundItems : []
      if (requested.length === 0) {
        return NextResponse.json({ error: 'İade edilecek en az 1 ürün seçiniz.' }, { status: 400 })
      }

      const saleRes = await db
        .from('magaza_satislari')
        .select(SELECT_V2)
        .eq('id', id)
        .maybeSingle()

      if (saleRes.error) {
        return NextResponse.json(
          { error: 'Kısmi iade için lütfen magaza-pos-v2-migration.sql dosyasını Supabase SQL Editor\'de çalıştırın.' },
          { status: 400 }
        )
      }

      const sale = saleRes.data as unknown as MagazaSatisRow | null
      if (!sale || sale.durum === 'iptal') {
        return NextResponse.json({ error: 'Satış bulunamadı veya zaten tamamen iptal edilmiş.' }, { status: 404 })
      }

      const nowIso = new Date().toISOString()
      const existingRefunds: IadeKalemKaydi[] = Array.isArray(sale.iade_kalemler) ? [...sale.iade_kalemler] : []
      const newRefunds: IadeKalemKaydi[] = []
      let addedRefundTotal = 0

      for (const reqItem of requested) {
        const reqQty = Math.trunc(Number(reqItem.adet))
        if (!Number.isFinite(reqQty) || reqQty <= 0) continue

        const orig = (sale.kalemler || []).find(
          (k) => (reqItem.urun_id && k.urun_id === reqItem.urun_id) || (!reqItem.urun_id && k.ad === reqItem.ad)
        )
        if (!orig) {
          return NextResponse.json({ error: `Satışta eşleşmeyen kalem: ${reqItem.ad}` }, { status: 400 })
        }

        const remaining = getRemainingRefundableQty(sale, orig)
        if (reqQty > remaining) {
          return NextResponse.json(
            { error: `"${orig.ad}" için en fazla ${remaining} adet iade alınabilir.` },
            { status: 400 }
          )
        }

        const netUnit =
          orig.adet > 0 ? Math.round((Number(orig.satir_toplam) / Number(orig.adet)) * 100) / 100 : Number(orig.birim_fiyat || 0)
        const refundAmount = Math.round(netUnit * reqQty)
        addedRefundTotal += refundAmount

        newRefunds.push({
          urun_id: orig.urun_id,
          is_custom: orig.is_custom,
          ad: orig.ad,
          adet: reqQty,
          birim_fiyat: netUnit,
          tutar: refundAmount,
          tarih: nowIso,
          neden: typeof neden === 'string' && neden.trim() ? neden.trim().slice(0, 200) : null,
        })
      }

      if (newRefunds.length === 0) {
        return NextResponse.json({ error: 'Geçerli iade adedi girilmedi.' }, { status: 400 })
      }

      const mergedRefunds = [...existingRefunds, ...newRefunds]
      const updatedRefundTotal = Math.min(
        Number(sale.toplam_tutar || 0),
        Math.round(Number(sale.iade_toplam || 0) + addedRefundTotal)
      )

      // Tüm kalemler iade edildiyse durumu 'iptal' yap
      const simulatedSale: MagazaSatisRow = { ...sale, iade_kalemler: mergedRefunds }
      const allRefunded = (sale.kalemler || []).every((k) => getRemainingRefundableQty(simulatedSale, k) === 0)
      const nextStatus = allRefunded ? 'iptal' : 'kismi_iade'

      const { error: updErr } = await db
        .from('magaza_satislari')
        .update({
          durum: nextStatus,
          iade_kalemler: mergedRefunds,
          iade_toplam: updatedRefundTotal,
          updated_at: nowIso,
        })
        .eq('id', id)
        .neq('durum', 'iptal')

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 400 })
      }

      // Katalog ürünlerini stoğa geri ekle
      for (const r of newRefunds) {
        if (!r.urun_id || r.is_custom) continue
        await applyMasterStockChange({
          urunId: r.urun_id,
          delta: Math.abs(r.adet),
          kaynak: 'iade_iptal',
          referansNo: sale.satis_no,
          aciklama: `Mağaza Kısmi İade (${sale.satis_no}${r.neden ? ` — ${r.neden}` : ''})`,
          userId: admin.userId,
        })
      }

      // Bağlı Akdağ Cari kaydı varsa kısmi iade alacağını yansıt
      if (addedRefundTotal > 0.01) {
        try {
          const { data: linkedDebit } = await db
            .from('cari_ekstre_hareketleri')
            .select('sirket_kodu, yil, cari_kodu, fatura_blkodu')
            .eq('evrak_no', sale.satis_no)
            .eq('kaynak', 'web_magaza')
            .gt('borc', 0)
            .limit(1)
            .maybeSingle()
          if (linkedDebit) {
            const negHr = await nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', linkedDebit.sirket_kodu, linkedDebit.yil)
            await db.from('cari_ekstre_hareketleri').insert({
              sirket_kodu: linkedDebit.sirket_kodu,
              yil: linkedDebit.yil,
              kaynak_blkodu: negHr,
              cari_kodu: linkedDebit.cari_kodu,
              tarih: nowIso,
              vade_tarihi: nowIso,
              evrak_no: sale.satis_no,
              islem_turu_kodu: 13,
              islem_turu: 'Mağaza Kısmi İade',
              aciklama: `POS kısmi iade (${newRefunds.length} kalem)`,
              borc: 0,
              alacak: addedRefundTotal,
              doviz_borc: 0,
              doviz_alacak: 0,
              doviz_birimi: 'TRY',
              entegrasyon: `WEB_MGZ_IADE_${sale.satis_no}`,
              fatura_blkodu: linkedDebit.fatura_blkodu,
              devir_mi: false,
              kaynak: 'web_magaza',
            })
            await recalculateCariSummary(db, linkedDebit.sirket_kodu, linkedDebit.cari_kodu, linkedDebit.yil)
          }
        } catch (cErr) {
          console.error('[magaza/satis PATCH kismi_iade] Cari güncelleme hatası:', cErr)
        }
      }

      return NextResponse.json({
        success: true,
        durum: nextStatus,
        iade_toplam: updatedRefundTotal,
        iade_kalemler: mergedRefunds,
      })
    }

    // ── B. TAM SATIŞ İPTALİ ──
    if (durum !== 'iptal') {
      return NextResponse.json({ error: 'Geçersiz iptal isteği' }, { status: 400 })
    }

    // Önce varsa önceki kısmi iadeleri oku (aynı stoğu iki kez geri eklememek için!)
    let prevRefunds: IadeKalemKaydi[] = []
    try {
      const { data: prevRow } = await db
        .from('magaza_satislari')
        .select('iade_kalemler')
        .eq('id', id)
        .maybeSingle()
      if (Array.isArray(prevRow?.iade_kalemler)) {
        prevRefunds = prevRow.iade_kalemler
      }
    } catch {}

    // Atomik iptal kilidi
    const { data: locked, error: lockErr } = await db
      .from('magaza_satislari')
      .update({ durum: 'iptal', updated_at: new Date().toISOString() })
      .eq('id', id)
      .in('durum', ['tamamlandi', 'kismi_iade'])
      .select('id, satis_no, kalemler')
      .maybeSingle()

    if (lockErr || !locked) {
      return NextResponse.json({ error: 'Satış bulunamadı veya zaten iptal edilmiş.' }, { status: 404 })
    }

    const refundedQtyMap = new Map<string, number>()
    for (const r of prevRefunds) {
      if (r.urun_id) {
        refundedQtyMap.set(r.urun_id, (refundedQtyMap.get(r.urun_id) || 0) + Number(r.adet || 0))
      }
    }

    for (const k of (locked.kalemler as any[]) || []) {
      if (!k.urun_id || k.is_custom || !k.adet) continue
      const alreadyRestored = refundedQtyMap.get(k.urun_id) || 0
      const toRestore = Math.max(0, Number(k.adet) - alreadyRestored)
      if (toRestore <= 0) continue
      refundedQtyMap.set(k.urun_id, alreadyRestored + toRestore)

      await applyMasterStockChange({
        urunId: k.urun_id,
        delta: toRestore,
        kaynak: 'iade_iptal',
        referansNo: locked.satis_no,
        aciklama: `Mağaza Elden Satış İptali / İade (${locked.satis_no})`,
        userId: admin.userId,
      })
    }

    // Bağlı Akdağ Cari kaydı varsa kalan net borcu iptal alacak satırıyla kapat
    try {
      const { data: linkedHrs } = await db
        .from('cari_ekstre_hareketleri')
        .select('sirket_kodu, yil, cari_kodu, fatura_blkodu, borc, alacak')
        .eq('evrak_no', locked.satis_no)
        .eq('kaynak', 'web_magaza')
      if (linkedHrs && linkedHrs.length > 0) {
        const netRemaining = Math.round(
          linkedHrs.reduce((s, h) => s + Number(h.borc || 0) - Number(h.alacak || 0), 0) * 100
        ) / 100
        if (netRemaining > 0.01) {
          const ref = linkedHrs[0]
          const nowIso = new Date().toISOString()
          const negHr = await nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', ref.sirket_kodu, ref.yil)
          await db.from('cari_ekstre_hareketleri').insert({
            sirket_kodu: ref.sirket_kodu,
            yil: ref.yil,
            kaynak_blkodu: negHr,
            cari_kodu: ref.cari_kodu,
            tarih: nowIso,
            vade_tarihi: nowIso,
            evrak_no: locked.satis_no,
            islem_turu_kodu: 13,
            islem_turu: 'Mağaza Satış İptali',
            aciklama: `POS satış iptali (${locked.satis_no})`,
            borc: 0,
            alacak: netRemaining,
            doviz_borc: 0,
            doviz_alacak: 0,
            doviz_birimi: 'TRY',
            entegrasyon: `WEB_MGZ_IPTAL_${locked.satis_no}`,
            fatura_blkodu: ref.fatura_blkodu,
            devir_mi: false,
            kaynak: 'web_magaza',
          })
          await recalculateCariSummary(db, ref.sirket_kodu, ref.cari_kodu, ref.yil)
        }
      }
    } catch (cErr) {
      console.error('[magaza/satis PATCH iptal] Cari güncelleme hatası:', cErr)
    }

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('[magaza/satis PATCH] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
