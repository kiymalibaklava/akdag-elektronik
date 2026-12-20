import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import {
  fetchAllPaginated,
  isMissingCariColumnError,
  isMissingCariTableError,
} from '@/lib/cari-db'
import {
  computeAgingBuckets,
  computeCurrencySummaries,
  computeRunningBalances,
  computeRunningBalancesByYear,
  summarizePurchasedProducts,
  type CariCekSenetRow,
  type CariFaturaKalemRow,
  type CariFaturaRow,
  type CariHareketRow,
} from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

export async function GET(
  req: NextRequest,
  context: { params: { cariKodu: string } }
) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const cariKodu = decodeURIComponent(context.params.cariKodu || '').trim()
    if (!cariKodu) {
      return NextResponse.json({ error: 'Geçersiz cari kodu' }, { status: 400 })
    }

    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()
    const yilParam = (searchParams.get('yil') || '2026').trim() // '2026' | '2025' | ... | 'tumu'
    const fromDate = (searchParams.get('from') || '').trim()
    const toDate = (searchParams.get('to') || '').trim()

    const db = createAkdagAdminClient()

    const { data: cari, error: cariErr } = await db
      .from('cari_hesaplar')
      .select('*')
      .eq('sirket_kodu', sirket)
      .eq('cari_kodu', cariKodu)
      .maybeSingle()

    if (cariErr) {
      if (isMissingCariTableError(cariErr)) {
        return NextResponse.json({ error: 'Tablo bulunamadı', migrationRequired: true }, { status: 503 })
      }
      return NextResponse.json({ error: cariErr.message }, { status: 500 })
    }

    if (!cari) {
      return NextResponse.json({ error: 'Cari kart bulunamadı' }, { status: 404 })
    }

    const activeYear = Number(cari.aktif_yil || 2026)
    const isAllYears = yilParam === 'tumu'
    const selectedYil = isAllYears ? null : Number(yilParam) || activeYear

    // Mevcut yılları ve notları 1.000 satır sınırı olmadan çek
    const [hrYearsRes, fatYearsRes, notlarRes] = await Promise.all([
      fetchAllPaginated<{ yil: number }>((from, to) =>
        db
          .from('cari_ekstre_hareketleri')
          .select('id, yil')
          .eq('sirket_kodu', sirket)
          .eq('cari_kodu', cariKodu)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllPaginated<{ yil: number }>((from, to) =>
        db
          .from('cari_faturalar')
          .select('id, yil')
          .eq('sirket_kodu', sirket)
          .eq('cari_kodu', cariKodu)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      db
        .from('cari_takip_notlari')
        .select('*')
        .eq('sirket_kodu', sirket)
        .eq('cari_kodu', cariKodu)
        .order('tamamlandi', { ascending: true })
        .order('created_at', { ascending: false }),
    ])

    const yearSet = new Set<number>([activeYear])
    for (const r of hrYearsRes.data) yearSet.add(Number(r.yil))
    for (const r of fatYearsRes.data) yearSet.add(Number(r.yil))
    const availableYears = Array.from(yearSet).sort((a, b) => b - a)

    const fromIso = fromDate ? `${fromDate}T00:00:00+03:00` : ''
    const toIso = toDate ? `${toDate}T23:59:59.999+03:00` : ''

    const [hrRes, fatRes, kalRes, cekRes, activeHrForAgingRes] = await Promise.all([
      fetchAllPaginated<CariHareketRow>((from, to) => {
        let q = db
          .from('cari_ekstre_hareketleri')
          .select('*')
          .eq('sirket_kodu', sirket)
          .eq('cari_kodu', cariKodu)
          .order('tarih', { ascending: true })
          .order('id', { ascending: true })
        if (selectedYil !== null) q = q.eq('yil', selectedYil)
        if (fromIso) q = q.gte('tarih', fromIso)
        if (toIso) q = q.lte('tarih', toIso)
        return q.range(from, to)
      }),
      fetchAllPaginated<CariFaturaRow>((from, to) => {
        let q = db
          .from('cari_faturalar')
          .select('*')
          .eq('sirket_kodu', sirket)
          .eq('cari_kodu', cariKodu)
          .order('tarih', { ascending: false })
          .order('id', { ascending: true })
        if (selectedYil !== null) q = q.eq('yil', selectedYil)
        if (fromIso) q = q.gte('tarih', fromIso)
        if (toIso) q = q.lte('tarih', toIso)
        return q.range(from, to)
      }),
      fetchAllPaginated<CariFaturaKalemRow>((from, to) => {
        let q = db
          .from('cari_fatura_kalemleri')
          .select('*')
          .eq('sirket_kodu', sirket)
          .eq('cari_kodu', cariKodu)
          .order('tarih', { ascending: false })
          .order('id', { ascending: true })
        if (selectedYil !== null) q = q.eq('yil', selectedYil)
        if (fromIso) q = q.gte('tarih', fromIso)
        if (toIso) q = q.lte('tarih', toIso)
        return q.range(from, to)
      }),
      fetchAllPaginated<CariCekSenetRow>((from, to) => {
        let q = db
          .from('cari_cek_senet')
          .select('*')
          .eq('sirket_kodu', sirket)
          .eq('cari_kodu', cariKodu)
          .order('vade_tarihi', { ascending: true, nullsFirst: false })
          .order('id', { ascending: true })
        if (selectedYil !== null) q = q.eq('yil', selectedYil)
        return q.range(from, to)
      }),
      // Aktif yıl yaşlandırması için — eğer zaten tüm yıllar veya aktif yıl filtresiz geldiyse ikinci sorguya gerek yok
      selectedYil === activeYear && !fromIso && !toIso
        ? Promise.resolve({
            data: null as Array<{
              tarih: string
              vade_tarihi: string | null
              borc: number
              alacak: number
              devir_mi: boolean
              kaynak_blkodu: number
              yil: number
            }> | null,
            error: null,
          })
        : fetchAllPaginated<{
            tarih: string
            vade_tarihi: string | null
            borc: number
            alacak: number
            doviz_birimi: string | null
            doviz_borc: number | null
            doviz_alacak: number | null
            devir_mi: boolean
            kaynak_blkodu: number
            yil: number
          }>((from, to) =>
            db
              .from('cari_ekstre_hareketleri')
              .select('id, tarih, vade_tarihi, borc, alacak, doviz_birimi, doviz_borc, doviz_alacak, devir_mi, kaynak_blkodu, yil')
              .eq('sirket_kodu', sirket)
              .eq('cari_kodu', cariKodu)
              .eq('yil', activeYear)
              .order('id', { ascending: true })
              .range(from, to)
          ),
    ])

    const rawHareketler = hrRes.data
    const hareketler = isAllYears
      ? computeRunningBalancesByYear(rawHareketler)
      : computeRunningBalances(rawHareketler, 'desc')

    const kalemler = kalRes.data
    const kalemByFatura = new Map<string, CariFaturaKalemRow[]>()
    for (const k of kalemler) {
      const key = `${k.yil}-${k.fatura_blkodu}`
      const list = kalemByFatura.get(key) || []
      list.push(k)
      kalemByFatura.set(key, list)
    }

    const faturalar: CariFaturaRow[] = fatRes.data.map((f) => ({
      ...f,
      kalemler: kalemByFatura.get(`${f.yil}-${f.kaynak_blkodu}`) || [],
    }))

    const urunOzeti = summarizePurchasedProducts(kalemler)
    const cekSenetler = cekRes.error ? [] : cekRes.data

    const activeMovementsForAging =
      activeHrForAgingRes.data !== null
        ? activeHrForAgingRes.data
        : rawHareketler.filter((h) => Number(h.yil) === activeYear)
    const aging = computeAgingBuckets(activeMovementsForAging)
    const dovizBakiyeler = computeCurrencySummaries(
      activeHrForAgingRes.data !== null
        ? (activeHrForAgingRes.data as Array<{
            doviz_birimi?: string | null
            doviz_borc?: number | null
            doviz_alacak?: number | null
          }>)
        : rawHareketler.filter((h) => Number(h.yil) === activeYear)
    )
    const donemDoviz = computeCurrencySummaries(rawHareketler)

    // Şirketin aktif yılındaki gerçek kasa/banka/POS kanalları (dekontlar hariç)
    const channelsRes = await fetchAllPaginated<{ odeme_kanali: string | null }>((from, to) =>
      db
        .from('cari_ekstre_hareketleri')
        .select('id, odeme_kanali')
        .eq('sirket_kodu', sirket)
        .eq('yil', activeYear)
        .in('islem_turu_kodu', [3, 4, 6])
        .not('odeme_kanali', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    )
    const chCounts = new Map<string, number>()
    if (!channelsRes.error) {
      for (const ch of channelsRes.data) {
        const name = String(ch.odeme_kanali || '').trim()
        if (name) chCounts.set(name, (chCounts.get(name) || 0) + 1)
      }
    }
    const odemeKanallari = Array.from(chCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
      .map(([name]) => name)

    const donemBorc = Math.round(rawHareketler.reduce((s, h) => s + (Number(h.borc) || 0), 0) * 100) / 100
    const donemAlacak = Math.round(rawHareketler.reduce((s, h) => s + (Number(h.alacak) || 0), 0) * 100) / 100
    const donemSatis =
      Math.round(
        faturalar
          .filter((f) => Number(f.fatura_durumu_kodu) === 1)
          .reduce((s, f) => s + (Number(f.genel_toplam) || 0), 0) * 100
      ) / 100
    const donemAlis =
      Math.round(
        faturalar
          .filter((f) => Number(f.fatura_durumu_kodu) === 5)
          .reduce((s, f) => s + (Number(f.genel_toplam) || 0), 0) * 100
      ) / 100

    return NextResponse.json({
      cari: { ...cari, doviz_bakiyeler: dovizBakiyeler },
      availableYears,
      selectedYil: isAllYears ? 'tumu' : selectedYil,
      hareketler,
      faturalar,
      kalemler,
      urunOzeti,
      cekSenetler,
      aging,
      odemeKanallari,
      notlar: notlarRes.data || [],
      donemOzeti: {
        borc: donemBorc,
        alacak: donemAlacak,
        net: Math.round((donemBorc - donemAlacak) * 100) / 100,
        satisToplam: donemSatis,
        alisToplam: donemAlis,
        faturaSayisi: faturalar.length,
        kalemSayisi: kalemler.length,
        hareketSayisi: rawHareketler.length,
        cekSenetSayisi: cekSenetler.length,
        doviz: donemDoviz,
      },
    })
  } catch (e) {
    console.error('[api/admin/cari/[cariKodu] GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: { cariKodu: string } }
) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const cariKodu = decodeURIComponent(context.params.cariKodu || '').trim()
    const body = await req.json()
    const sirket = String(body?.sirket_kodu || '22').trim()

    const db = createAkdagAdminClient()
    const { data: existing } = await db
      .from('cari_hesaplar')
      .select('id, kaynak')
      .eq('sirket_kodu', sirket)
      .eq('cari_kodu', cariKodu)
      .maybeSingle()

    if (!existing) {
      return NextResponse.json({ error: 'Cari kart bulunamadı.' }, { status: 404 })
    }

    const optStr = (v: unknown) => {
      const s = String(v ?? '').trim()
      return s.length > 0 ? s : null
    }

    const updates: Record<string, unknown> = {}
    if (typeof body?.riskli === 'boolean') updates.riskli = body.riskli
    if (body?.risk_notu !== undefined) updates.risk_notu = optStr(body.risk_notu)
    if (body?.uyari_metni !== undefined) updates.uyari_metni = optStr(body.uyari_metni)

    // Wolvox ana kart alanlarını bozmamak için iletişim/ünvan güncellemesi yalnızca web kaynaklı carilere izin verir.
    if (existing.kaynak === 'web') {
      const allowed = [
        'unvan', 'yetkili', 'grubu', 'telefon1', 'telefon2', 'cep_telefonu',
        'email', 'vergi_dairesi', 'vergi_no', 'tc_kimlik_no', 'il', 'ilce', 'adres',
      ]
      for (const k of allowed) {
        if (body?.[k] !== undefined) {
          if (k === 'unvan' && !String(body[k]).trim()) continue
          updates[k] = optStr(body[k])
        }
      }
    }

    if (Object.keys(updates).length === 0 &&
        body?.kredi_limiti === undefined &&
        body?.vade_gun === undefined &&
        body?.sabit_iskonto === undefined &&
        body?.banka_adi === undefined &&
        body?.iban === undefined) {
      return NextResponse.json({ error: 'Güncellenecek alan belirtilmedi.' }, { status: 400 })
    }

    const v4Updates: Record<string, unknown> = {}
    if (body?.kredi_limiti !== undefined) {
      v4Updates.kredi_limiti = Math.max(0, Math.round((Number(body.kredi_limiti) || 0) * 100) / 100)
    }
    if (body?.vade_gun !== undefined) {
      v4Updates.vade_gun = Math.max(0, Math.round(Number(body.vade_gun) || 0))
    }
    if (body?.sabit_iskonto !== undefined) {
      v4Updates.sabit_iskonto = Math.min(100, Math.max(0, Number(body.sabit_iskonto) || 0))
    }
    if (body?.banka_adi !== undefined) v4Updates.banka_adi = optStr(body.banka_adi)
    if (body?.iban !== undefined) {
      v4Updates.iban = optStr(body.iban)?.toUpperCase().replace(/\s+/g, '') || null
    }

    let v4MigrationPending = false
    let res = await db
      .from('cari_hesaplar')
      .update({ ...updates, ...v4Updates })
      .eq('id', existing.id)
      .select('*')
      .single()

    if (res.error && isMissingCariColumnError(res.error)) {
      v4MigrationPending = true
      if (Object.keys(updates).length === 0) {
        const { data: current } = await db
          .from('cari_hesaplar')
          .select('*')
          .eq('id', existing.id)
          .single()
        return NextResponse.json({ item: current, v4MigrationPending: true })
      }
      res = await db
        .from('cari_hesaplar')
        .update(updates)
        .eq('id', existing.id)
        .select('*')
        .single()
    }

    if (res.error) return NextResponse.json({ error: res.error.message }, { status: 500 })
    return NextResponse.json({ item: res.data, v4MigrationPending })
  } catch (e) {
    console.error('[api/admin/cari/[cariKodu] PATCH] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { cariKodu: string } }
) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const cariKodu = decodeURIComponent(context.params.cariKodu || '').trim()
    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()

    const db = createAkdagAdminClient()
    const { data: existing } = await db
      .from('cari_hesaplar')
      .select('id, kaynak')
      .eq('sirket_kodu', sirket)
      .eq('cari_kodu', cariKodu)
      .maybeSingle()

    if (!existing) {
      return NextResponse.json({ error: 'Cari kart bulunamadı.' }, { status: 404 })
    }
    if (existing.kaynak !== 'web') {
      return NextResponse.json(
        { error: 'Wolvox kaynaklı cari kartlar web panelinden silinemez.' },
        { status: 403 }
      )
    }

    const [hrCount, fatCount] = await Promise.all([
      db
        .from('cari_ekstre_hareketleri')
        .select('id', { count: 'exact', head: true })
        .eq('sirket_kodu', sirket)
        .eq('cari_kodu', cariKodu),
      db
        .from('cari_faturalar')
        .select('id', { count: 'exact', head: true })
        .eq('sirket_kodu', sirket)
        .eq('cari_kodu', cariKodu),
    ])

    if ((hrCount.count || 0) > 0 || (fatCount.count || 0) > 0) {
      return NextResponse.json(
        { error: 'Hareket veya faturası bulunan cari kart silinemez. Önce bağlı kayıtları geri alınız.' },
        { status: 409 }
      )
    }

    const { error } = await db.from('cari_hesaplar').delete().eq('id', existing.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('[api/admin/cari/[cariKodu] DELETE] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
