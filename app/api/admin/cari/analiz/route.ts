import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import { fetchAllPaginated, isMissingCariTableError } from '@/lib/cari-db'
import { computeAgingBuckets } from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

const MONTH_LABELS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()
    const defaultYear = sirket === 'AKDAG2013' ? 2021 : 2026
    const yil = Number(searchParams.get('yil') || defaultYear) || defaultYear

    const db = createAkdagAdminClient()

    const [fatRes, hrRes, kalRes, cariRes] = await Promise.all([
      fetchAllPaginated<{
        tarih: string
        fatura_durumu_kodu: number | null
        genel_toplam: number
      }>((from, to) =>
        db
          .from('cari_faturalar')
          .select('id, tarih, fatura_durumu_kodu, genel_toplam')
          .eq('sirket_kodu', sirket)
          .eq('yil', yil)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllPaginated<{
        cari_kodu: string
        tarih: string
        vade_tarihi: string | null
        islem_turu_kodu: number | null
        borc: number
        alacak: number
        devir_mi: boolean
        kaynak_blkodu: number
      }>((from, to) =>
        db
          .from('cari_ekstre_hareketleri')
          .select('id, cari_kodu, tarih, vade_tarihi, islem_turu_kodu, borc, alacak, devir_mi, kaynak_blkodu')
          .eq('sirket_kodu', sirket)
          .eq('yil', yil)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllPaginated<{
        fatura_blkodu: number
        fatura_turu: string
        stok_kodu: string | null
        urun_adi: string
        birim: string | null
        miktar: number
        kdvli_toplam_tl: number
        toplam_tl: number
      }>((from, to) =>
        db
          .from('cari_fatura_kalemleri')
          .select('id, fatura_blkodu, fatura_turu, stok_kodu, urun_adi, birim, miktar, kdvli_toplam_tl, toplam_tl')
          .eq('sirket_kodu', sirket)
          .eq('yil', yil)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllPaginated<{
        cari_kodu: string
        unvan: string
        il: string | null
        aktif_bakiye: number
        vadesi_gecmis_tutar?: number
      }>((from, to) =>
        db
          .from('cari_hesaplar')
          .select('id, cari_kodu, unvan, il, aktif_bakiye, vadesi_gecmis_tutar')
          .eq('sirket_kodu', sirket)
          .order('id', { ascending: true })
          .range(from, to)
      ),
    ])

    if (fatRes.error && isMissingCariTableError(fatRes.error)) {
      return NextResponse.json({ migrationRequired: true })
    }
    if (fatRes.error) return NextResponse.json({ error: fatRes.error.message }, { status: 500 })
    if (hrRes.error) return NextResponse.json({ error: hrRes.error.message }, { status: 500 })
    if (kalRes.error) return NextResponse.json({ error: kalRes.error.message }, { status: 500 })
    if (cariRes.error) return NextResponse.json({ error: cariRes.error.message }, { status: 500 })

    // 1) Aylık Satış / Alış / Tahsilat / Ödeme serisi
    const aylikSeri = MONTH_LABELS.map((ay, idx) => ({
      ay,
      ayKodu: idx + 1,
      satis: 0,
      alis: 0,
      tahsilat: 0,
      odeme: 0,
    }))

    let yillikSatis = 0
    let yillikAlis = 0
    for (const f of fatRes.data) {
      const mIdx = new Date(f.tarih).getMonth()
      if (mIdx < 0 || mIdx > 11) continue
      const amt = Number(f.genel_toplam || 0)
      const kod = Number(f.fatura_durumu_kodu)
      if (kod === 1) {
        aylikSeri[mIdx].satis += amt
        yillikSatis += amt
      } else if (kod === 5) {
        aylikSeri[mIdx].alis += amt
        yillikAlis += amt
      }
    }

    // 2) Tahsilat kanalları ve hareket bazlı aylık tahsilat/ödeme
    const kanalTotals = new Map<string, number>([
      ['Nakit Kasa', 0],
      ['Banka / Havale', 0],
      ['Kredi Kartı / POS', 0],
      ['Çek / Senet', 0],
      ['Diğer', 0],
    ])
    let yillikTahsilat = 0
    let yillikOdeme = 0
    const hrByCari = new Map<string, typeof hrRes.data>()

    for (const h of hrRes.data) {
      const list = hrByCari.get(h.cari_kodu) || []
      list.push(h)
      hrByCari.set(h.cari_kodu, list)

      const kod = Number(h.islem_turu_kodu)
      if (kod === 1 || kod === 9 || kod === 12) continue // Devir, fatura ve virman nakit akışı değildir
      const mIdx = new Date(h.tarih).getMonth()
      const alacak = Number(h.alacak || 0)
      const borc = Number(h.borc || 0)

      if (mIdx >= 0 && mIdx <= 11) {
        if (alacak > 0 && [3, 4, 6, 7, 8, 13].includes(kod)) {
          aylikSeri[mIdx].tahsilat += alacak
          yillikTahsilat += alacak
          const kanal =
            kod === 3
              ? 'Nakit Kasa'
              : kod === 4
                ? 'Banka / Havale'
                : kod === 6
                  ? 'Kredi Kartı / POS'
                  : kod === 7 || kod === 8
                    ? 'Çek / Senet'
                    : 'Diğer'
          kanalTotals.set(kanal, (kanalTotals.get(kanal) || 0) + alacak)
        }
        if (borc > 0 && [3, 4, 7, 8, 13].includes(kod)) {
          aylikSeri[mIdx].odeme += borc
          yillikOdeme += borc
        }
      }
    }

    const roundSeri = aylikSeri.map((row) => ({
      ...row,
      satis: Math.round(row.satis * 100) / 100,
      alis: Math.round(row.alis * 100) / 100,
      tahsilat: Math.round(row.tahsilat * 100) / 100,
      odeme: Math.round(row.odeme * 100) / 100,
    }))

    const odemeKanallari = Array.from(kanalTotals.entries())
      .map(([kanal, tutar]) => ({ kanal, tutar: Math.round(tutar * 100) / 100 }))
      .filter((k) => k.tutar > 0)
      .sort((a, b) => b.tutar - a.tutar)

    // 3) Seçili yıl FIFO Yaşlandırma Özeti
    const nowRef = new Date()
    const yaslandirma = {
      toplamAcik: 0,
      vadesiGelmemis: 0,
      gun_0_30: 0,
      gun_31_60: 0,
      gun_61_90: 0,
      gun_90_plus: 0,
      vadesiGecmisToplam: 0,
    }
    for (const movs of Array.from(hrByCari.values())) {
      const a = computeAgingBuckets(movs, nowRef)
      if (a.toplamAcik > 0.01) {
        yaslandirma.toplamAcik += a.toplamAcik
        yaslandirma.vadesiGelmemis += a.vadesiGelmemis
        yaslandirma.gun_0_30 += a.gun_0_30
        yaslandirma.gun_31_60 += a.gun_31_60
        yaslandirma.gun_61_90 += a.gun_61_90
        yaslandirma.gun_90_plus += a.gun_90_plus
        yaslandirma.vadesiGecmisToplam += a.vadesiGecmisToplam
      }
    }
    for (const k of Object.keys(yaslandirma) as Array<keyof typeof yaslandirma>) {
      yaslandirma[k] = Math.round(yaslandirma[k] * 100) / 100
    }

    // 4) Top 10 Alacak & Top 10 Borç (güncel aktif bakiye)
    const topAlacaklar = [...cariRes.data]
      .filter((c) => Number(c.aktif_bakiye || 0) > 0.01)
      .sort((a, b) => Number(b.aktif_bakiye) - Number(a.aktif_bakiye))
      .slice(0, 10)
      .map((c) => ({
        cari_kodu: c.cari_kodu,
        unvan: c.unvan,
        il: c.il,
        bakiye: Number(c.aktif_bakiye),
        vadesi_gecmis_tutar: Number(c.vadesi_gecmis_tutar || 0),
      }))

    const topBorclar = [...cariRes.data]
      .filter((c) => Number(c.aktif_bakiye || 0) < -0.01)
      .sort((a, b) => Number(a.aktif_bakiye) - Number(b.aktif_bakiye))
      .slice(0, 10)
      .map((c) => ({
        cari_kodu: c.cari_kodu,
        unvan: c.unvan,
        il: c.il,
        bakiye: Math.abs(Number(c.aktif_bakiye)),
      }))

    // 5) En Çok Satan 15 Ürün (seçili yılda Satış Faturaları)
    const prodMap = new Map<
      string,
      {
        stok_kodu: string | null
        urun_adi: string
        birim: string | null
        toplam_miktar: number
        toplam_tl: number
        faturalar: Set<number>
      }
    >()
    for (const k of kalRes.data) {
      if (!String(k.fatura_turu || '').includes('Satış Faturası')) continue
      const key = `${(k.stok_kodu || '').trim().toUpperCase()}||${k.urun_adi.trim().toUpperCase()}`
      const cur = prodMap.get(key)
      const amt = Number(k.kdvli_toplam_tl || k.toplam_tl || 0)
      const qty = Number(k.miktar || 0)
      if (cur) {
        cur.toplam_miktar += qty
        cur.toplam_tl += amt
        cur.faturalar.add(Number(k.fatura_blkodu))
      } else {
        prodMap.set(key, {
          stok_kodu: k.stok_kodu,
          urun_adi: k.urun_adi,
          birim: k.birim,
          toplam_miktar: qty,
          toplam_tl: amt,
          faturalar: new Set([Number(k.fatura_blkodu)]),
        })
      }
    }

    const topUrunler = Array.from(prodMap.values())
      .map((p) => ({
        stok_kodu: p.stok_kodu,
        urun_adi: p.urun_adi,
        birim: p.birim,
        toplam_miktar: Math.round(p.toplam_miktar * 1000) / 1000,
        toplam_tl: Math.round(p.toplam_tl * 100) / 100,
        fatura_sayisi: p.faturalar.size,
      }))
      .sort((a, b) => b.toplam_tl - a.toplam_tl)
      .slice(0, 15)

    const tahsilatOrani =
      yillikSatis > 0 ? Math.round((yillikTahsilat / yillikSatis) * 1000) / 10 : 0

    return NextResponse.json({
      yil,
      sirket,
      ozet: {
        yillikSatis: Math.round(yillikSatis * 100) / 100,
        yillikAlis: Math.round(yillikAlis * 100) / 100,
        yillikTahsilat: Math.round(yillikTahsilat * 100) / 100,
        yillikOdeme: Math.round(yillikOdeme * 100) / 100,
        tahsilatOrani,
      },
      aylikSeri: roundSeri,
      odemeKanallari,
      yaslandirma,
      topAlacaklar,
      topBorclar,
      topUrunler,
      migrationRequired: false,
    })
  } catch (e) {
    console.error('[api/admin/cari/analiz GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
