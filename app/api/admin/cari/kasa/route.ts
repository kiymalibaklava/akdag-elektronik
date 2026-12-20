import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import { fetchAllPaginated, isMissingCariTableError } from '@/lib/cari-db'
import { normalizeCariCurrency } from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

function classifyChannel(kanal: string): 'kasa' | 'pos' | 'banka' | 'diger' {
  const upper = kanal.toLocaleUpperCase('tr-TR')
  if (upper.includes('POS') || upper.includes('KART')) return 'pos'
  if (upper.includes('KASA') || upper.includes('NAKİT') || upper.includes('NAKIT')) return 'kasa'
  if (
    upper.includes('BANK') ||
    upper.includes('HAVALE') ||
    upper.includes('ZİRAAT') ||
    upper.includes('ZIRAAT') ||
    upper.includes('AKBANK') ||
    upper.includes('GARANT') ||
    upper.includes('KUVEYT') ||
    upper.includes('DENİZ') ||
    upper.includes('DENIZ') ||
    upper.includes('HALK') ||
    upper.includes('İŞ ') ||
    upper.includes('YAPI')
  ) {
    return 'banka'
  }
  return 'diger'
}

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()
    const yilParam = (searchParams.get('yil') || '2026').trim()
    const kanalFilter = (searchParams.get('kanal') || 'tumu').trim()
    const yonFilter = (searchParams.get('yon') || 'hepsi').trim() // 'hepsi' | 'giris' | 'cikis'
    const fromDate = (searchParams.get('from') || '').trim()
    const toDate = (searchParams.get('to') || '').trim()
    const q = (searchParams.get('q') || '').trim().toLocaleLowerCase('tr-TR')

    const isAllYears = yilParam === 'tumu'
    const selectedYil = isAllYears ? null : Number(yilParam) || 2026

    const fromIso = fromDate ? `${fromDate}T00:00:00+03:00` : ''
    const toIso = toDate ? `${toDate}T23:59:59.999+03:00` : ''

    const db = createAkdagAdminClient()

    // Yalnızca gerçek nakit / banka / POS akışları (islem_turu_kodu: 3=Nakit, 4=Banka, 6=POS)
    // Portföy çek/senet (7,8) ve nakitsiz muhasebe dekontları (13) nakit akışına karıştırılmaz.
    const hrRes = await fetchAllPaginated<{
      id: string
      sirket_kodu: string
      yil: number
      kaynak_blkodu: number
      cari_kodu: string
      tarih: string
      evrak_no: string | null
      islem_turu_kodu: number | null
      islem_turu: string
      aciklama: string | null
      odeme_kanali: string | null
      borc: number
      alacak: number
      doviz_borc: number
      doviz_alacak: number
      doviz_birimi: string | null
      doviz_kuru: number | null
      kaynak: string | null
    }>((from, to) => {
      let query = db
        .from('cari_ekstre_hareketleri')
        .select(
          'id, sirket_kodu, yil, kaynak_blkodu, cari_kodu, tarih, evrak_no, islem_turu_kodu, islem_turu, aciklama, odeme_kanali, borc, alacak, doviz_borc, doviz_alacak, doviz_birimi, doviz_kuru, kaynak'
        )
        .eq('sirket_kodu', sirket)
        .in('islem_turu_kodu', [3, 4, 6])
        .order('tarih', { ascending: false })
        .order('id', { ascending: false })
      if (selectedYil !== null) query = query.eq('yil', selectedYil)
      if (fromIso) query = query.gte('tarih', fromIso)
      if (toIso) query = query.lte('tarih', toIso)
      return query.range(from, to)
    })

    if (hrRes.error) {
      if (isMissingCariTableError(hrRes.error)) {
        return NextResponse.json({
          ozet: { toplamGiris: 0, toplamCikis: 0, netAkis: 0, islemSayisi: 0, kanalSayisi: 0, doviz: {} },
          kanallar: [],
          hareketler: [],
          migrationRequired: true,
        })
      }
      return NextResponse.json({ error: hrRes.error.message }, { status: 500 })
    }

    const cashRows = hrRes.data

    const cariCodes = Array.from(new Set(cashRows.map((r) => r.cari_kodu).filter(Boolean)))
    const cariMap = new Map<string, string>()
    for (let i = 0; i < cariCodes.length; i += 100) {
      const chunk = cariCodes.slice(i, i + 100)
      const { data: cariRows } = await db
        .from('cari_hesaplar')
        .select('cari_kodu, unvan')
        .eq('sirket_kodu', sirket)
        .in('cari_kodu', chunk)
      for (const c of cariRows || []) {
        cariMap.set(c.cari_kodu, c.unvan)
      }
    }

    const channelMap = new Map<
      string,
      {
        kanal: string
        tip: 'kasa' | 'pos' | 'banka' | 'diger'
        giris: number
        cikis: number
        net: number
        islemSayisi: number
        doviz: Record<string, { giris: number; cikis: number; net: number }>
      }
    >()

    const enriched = cashRows.map((h) => {
      const kanal =
        h.odeme_kanali && String(h.odeme_kanali).trim()
          ? String(h.odeme_kanali).trim()
          : Number(h.islem_turu_kodu) === 3
            ? 'Nakit Kasa'
            : Number(h.islem_turu_kodu) === 6
              ? 'POS'
              : 'Banka / Havale'
      const giris = Math.round((Number(h.alacak) || 0) * 100) / 100 // Müşteriden tahsilat = kasaya giriş
      const cikis = Math.round((Number(h.borc) || 0) * 100) / 100   // Tedarikçiye ödeme = kasadan çıkış
      const cur = normalizeCariCurrency(h.doviz_birimi)
      const dvzGiris = cur !== 'TRY' ? Number(h.doviz_alacak || 0) : 0
      const dvzCikis = cur !== 'TRY' ? Number(h.doviz_borc || 0) : 0

      let ch = channelMap.get(kanal)
      if (!ch) {
        ch = {
          kanal,
          tip: classifyChannel(kanal),
          giris: 0,
          cikis: 0,
          net: 0,
          islemSayisi: 0,
          doviz: {},
        }
        channelMap.set(kanal, ch)
      }
      ch.giris = Math.round((ch.giris + giris) * 100) / 100
      ch.cikis = Math.round((ch.cikis + cikis) * 100) / 100
      ch.net = Math.round((ch.giris - ch.cikis) * 100) / 100
      ch.islemSayisi += 1
      if (cur !== 'TRY' && (dvzGiris > 0 || dvzCikis > 0)) {
        if (!ch.doviz[cur]) ch.doviz[cur] = { giris: 0, cikis: 0, net: 0 }
        ch.doviz[cur].giris = Math.round((ch.doviz[cur].giris + dvzGiris) * 100) / 100
        ch.doviz[cur].cikis = Math.round((ch.doviz[cur].cikis + dvzCikis) * 100) / 100
        ch.doviz[cur].net = Math.round((ch.doviz[cur].giris - ch.doviz[cur].cikis) * 100) / 100
      }

      return {
        ...h,
        kanal,
        kanal_tipi: ch.tip,
        cari_unvan: cariMap.get(h.cari_kodu) || h.cari_kodu,
        giris,
        cikis,
        doviz_birimi: cur,
        doviz_tutar: dvzGiris > 0 ? dvzGiris : dvzCikis,
      }
    })

    const kanallar = Array.from(channelMap.values()).sort(
      (a, b) => b.giris + b.cikis - (a.giris + a.cikis) || a.kanal.localeCompare(b.kanal, 'tr')
    )

    const filtered = enriched.filter((row) => {
      if (kanalFilter !== 'tumu' && row.kanal !== kanalFilter) return false
      if (yonFilter === 'giris' && row.giris <= 0) return false
      if (yonFilter === 'cikis' && row.cikis <= 0) return false
      if (q) {
        const hay = [
          row.cari_unvan,
          row.cari_kodu,
          row.evrak_no,
          row.aciklama,
          row.kanal,
          row.islem_turu,
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('tr-TR')
        if (!hay.includes(q)) return false
      }
      return true
    })

    let toplamGiris = 0
    let toplamCikis = 0
    const dovizOzet: Record<string, { giris: number; cikis: number; net: number }> = {}
    for (const r of filtered) {
      toplamGiris = Math.round((toplamGiris + r.giris) * 100) / 100
      toplamCikis = Math.round((toplamCikis + r.cikis) * 100) / 100
      if (r.doviz_birimi !== 'TRY' && r.doviz_tutar > 0) {
        if (!dovizOzet[r.doviz_birimi]) {
          dovizOzet[r.doviz_birimi] = { giris: 0, cikis: 0, net: 0 }
        }
        if (r.giris > 0) dovizOzet[r.doviz_birimi].giris = Math.round((dovizOzet[r.doviz_birimi].giris + r.doviz_tutar) * 100) / 100
        if (r.cikis > 0) dovizOzet[r.doviz_birimi].cikis = Math.round((dovizOzet[r.doviz_birimi].cikis + r.doviz_tutar) * 100) / 100
        dovizOzet[r.doviz_birimi].net = Math.round((dovizOzet[r.doviz_birimi].giris - dovizOzet[r.doviz_birimi].cikis) * 100) / 100
      }
    }

    return NextResponse.json({
      sirket,
      yil: isAllYears ? 'tumu' : selectedYil,
      ozet: {
        toplamGiris,
        toplamCikis,
        netAkis: Math.round((toplamGiris - toplamCikis) * 100) / 100,
        islemSayisi: filtered.length,
        kanalSayisi: kanallar.length,
        doviz: dovizOzet,
      },
      kanallar,
      hareketler: filtered.slice(0, 600),
      totalCount: filtered.length,
      migrationRequired: false,
    })
  } catch (e) {
    console.error('[api/admin/cari/kasa GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
