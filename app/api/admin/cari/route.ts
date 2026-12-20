import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import {
  fetchAllPaginated,
  generateNextWebCariKodu,
  isMissingCariColumnError,
  isMissingCariTableError,
} from '@/lib/cari-db'
import { normalizeCariCurrency, type CariHesapRow, type CariKpiSummary } from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

const EMPTY_KPI: CariKpiSummary = {
  toplamAlacak: 0,
  toplamBorc: 0,
  netDurum: 0,
  acikCariSayisi: 0,
  alacakliSayisi: 0,
  borcluSayisi: 0,
  toplamCariSayisi: 0,
  riskliSayisi: 0,
  toplamSatisTl: 0,
  toplamAlisTl: 0,
  vadesiGecmisToplam: 0,
  vadesiGecmisCariSayisi: 0,
  acikCekSenetToplam: 0,
  acikCekSenetSayisi: 0,
  yaklasanCekSayisi: 0,
  vadesiGecmisCekSayisi: 0,
}

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()
    const q = (searchParams.get('q') || '').trim()
    const durum = (searchParams.get('durum') || 'hepsi').trim() // 'hepsi' | 'alacak' | 'borc' | 'acik' | 'kapali' | 'riskli' | 'vadesi_gecmis'
    const il = (searchParams.get('il') || '').trim()
    const grup = (searchParams.get('grup') || '').trim()
    const sort = (searchParams.get('sort') || 'bakiye_desc').trim()
    const isExport = searchParams.get('export') === '1'
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const pageSize = Math.min(500, Math.max(10, Number(searchParams.get('pageSize') || 40)))

    const db = createAkdagAdminClient()

    const expectedActiveYear = sirket === 'AKDAG2013' ? 2021 : 2026
    // 1. Özet KPI, Filtre Seçenekleri, Döviz & Kanal verilerini paralel çek (1.000 satır sınırı olmadan)
    const [allSummaryRes, syncRes, remindersRes, openChecksRes, parallelHrMetaRes] = await Promise.all([
      fetchAllPaginated<{
        aktif_bakiye: number
        toplam_satis_tl: number
        toplam_alis_tl: number
        vadesi_gecmis_tutar?: number
        aktif_yil?: number
        riskli: boolean
        il: string | null
        grubu: string | null
      }>((from, to) =>
        db
          .from('cari_hesaplar')
          .select('id, aktif_bakiye, toplam_satis_tl, toplam_alis_tl, vadesi_gecmis_tutar, aktif_yil, riskli, il, grubu')
          .eq('sirket_kodu', sirket)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      db.from('cari_senkron_durumu').select('*').order('sirket_kodu', { ascending: true }),
      db
        .from('cari_takip_notlari')
        .select('*')
        .eq('sirket_kodu', sirket)
        .eq('tamamlandi', false)
        .order('hatirlatma_tarihi', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(100),
      fetchAllPaginated<{
        tutar: number
        kalan_tutar: number
        vade_tarihi: string | null
        yil: number
      }>((from, to) =>
        db
          .from('cari_cek_senet')
          .select('id, tutar, kalan_tutar, vade_tarihi, yil')
          .eq('sirket_kodu', sirket)
          .eq('acik_mi', true)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllPaginated<{
        cari_kodu: string
        islem_turu_kodu: number | null
        doviz_birimi: string | null
        doviz_borc: number | null
        doviz_alacak: number | null
        odeme_kanali: string | null
      }>((from, to) =>
        db
          .from('cari_ekstre_hareketleri')
          .select('id, cari_kodu, islem_turu_kodu, doviz_birimi, doviz_borc, doviz_alacak, odeme_kanali')
          .eq('sirket_kodu', sirket)
          .eq('yil', expectedActiveYear)
          .order('id', { ascending: true })
          .range(from, to)
      ),
    ])

    if (allSummaryRes.error) {
      if (isMissingCariTableError(allSummaryRes.error)) {
        return NextResponse.json({
          items: [],
          total: 0,
          page,
          pageSize,
          kpi: EMPTY_KPI,
          iller: [],
          gruplar: [],
          syncStatuses: [],
          pendingReminders: [],
          migrationRequired: true,
        })
      }
      return NextResponse.json({ error: allSummaryRes.error.message }, { status: 500 })
    }

    const kpi: CariKpiSummary = { ...EMPTY_KPI }
    const ilSet = new Set<string>()
    const grupSet = new Set<string>()
    let activeYear = 2026

    for (const r of allSummaryRes.data) {
      kpi.toplamCariSayisi += 1
      if (r.aktif_yil) activeYear = Number(r.aktif_yil)
      const b = Number(r.aktif_bakiye || 0)
      if (b > 0.01) {
        kpi.toplamAlacak += b
        kpi.alacakliSayisi += 1
        kpi.acikCariSayisi += 1
      } else if (b < -0.01) {
        kpi.toplamBorc += Math.abs(b)
        kpi.borcluSayisi += 1
        kpi.acikCariSayisi += 1
      }
      const vg = Number(r.vadesi_gecmis_tutar || 0)
      if (vg > 0.01) {
        kpi.vadesiGecmisToplam += vg
        kpi.vadesiGecmisCariSayisi += 1
      }
      if (r.riskli) kpi.riskliSayisi += 1
      kpi.toplamSatisTl += Number(r.toplam_satis_tl || 0)
      kpi.toplamAlisTl += Number(r.toplam_alis_tl || 0)
      if (r.il) ilSet.add(String(r.il))
      if (r.grubu) grupSet.add(String(r.grubu))
    }

    // Açık çek/senet özetleri (aktif yıldaki açık evraklar; tablo yoksa 0 kalır)
    if (!openChecksRes.error) {
      const todayIso = new Date().toISOString().slice(0, 10)
      const plus7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
      for (const cs of openChecksRes.data) {
        if (Number(cs.yil) !== activeYear) continue
        const amt = Number(cs.kalan_tutar || cs.tutar || 0)
        kpi.acikCekSenetToplam += amt
        kpi.acikCekSenetSayisi += 1
        if (cs.vade_tarihi) {
          const vIso = String(cs.vade_tarihi).slice(0, 10)
          if (vIso < todayIso) kpi.vadesiGecmisCekSayisi += 1
          else if (vIso <= plus7) kpi.yaklasanCekSayisi += 1
        }
      }
    }

    kpi.toplamAlacak = Math.round(kpi.toplamAlacak * 100) / 100
    kpi.toplamBorc = Math.round(kpi.toplamBorc * 100) / 100
    kpi.netDurum = Math.round((kpi.toplamAlacak - kpi.toplamBorc) * 100) / 100
    kpi.toplamSatisTl = Math.round(kpi.toplamSatisTl * 100) / 100
    kpi.toplamAlisTl = Math.round(kpi.toplamAlisTl * 100) / 100
    kpi.vadesiGecmisToplam = Math.round(kpi.vadesiGecmisToplam * 100) / 100
    kpi.acikCekSenetToplam = Math.round(kpi.acikCekSenetToplam * 100) / 100

    // Aktif yıl tahminimiz farklıysa fallback sorgu yap, aksi halde paralel sonucu doğrudan kullan
    const activeHrMetaRes =
      activeYear === expectedActiveYear
        ? parallelHrMetaRes
        : await fetchAllPaginated<{
            cari_kodu: string
            islem_turu_kodu: number | null
            doviz_birimi: string | null
            doviz_borc: number | null
            doviz_alacak: number | null
            odeme_kanali: string | null
          }>((from, to) =>
            db
              .from('cari_ekstre_hareketleri')
              .select('id, cari_kodu, islem_turu_kodu, doviz_birimi, doviz_borc, doviz_alacak, odeme_kanali')
              .eq('sirket_kodu', sirket)
              .eq('yil', activeYear)
              .order('id', { ascending: true })
              .range(from, to)
          )

    const fxByCari = new Map<string, Record<string, { borc: number; alacak: number; bakiye: number }>>()
    const channelCounts = new Map<string, number>()

    if (!activeHrMetaRes.error) {
      for (const h of activeHrMetaRes.data) {
        const isCashCode = [3, 4, 6].includes(Number(h.islem_turu_kodu))
        if (isCashCode && h.odeme_kanali && String(h.odeme_kanali).trim()) {
          const kName = String(h.odeme_kanali).trim()
          channelCounts.set(kName, (channelCounts.get(kName) || 0) + 1)
        }
        const cur = normalizeCariCurrency(h.doviz_birimi)
        if (cur === 'TRY') continue
        const dbAmt = Number(h.doviz_borc || 0)
        const daAmt = Number(h.doviz_alacak || 0)
        if (Math.abs(dbAmt) < 0.005 && Math.abs(daAmt) < 0.005) continue
        let curMap = fxByCari.get(h.cari_kodu)
        if (!curMap) {
          curMap = {}
          fxByCari.set(h.cari_kodu, curMap)
        }
        if (!curMap[cur]) curMap[cur] = { borc: 0, alacak: 0, bakiye: 0 }
        curMap[cur].borc = Math.round((curMap[cur].borc + dbAmt) * 100) / 100
        curMap[cur].alacak = Math.round((curMap[cur].alacak + daAmt) * 100) / 100
      }

      const dovizToplamlar: Record<string, { alacak: number; borc: number; net: number }> = {}
      Array.from(fxByCari.values()).forEach((curMap) => {
        for (const [cur, vals] of Object.entries(curMap)) {
          vals.bakiye = Math.round((vals.borc - vals.alacak) * 100) / 100
          if (!dovizToplamlar[cur]) dovizToplamlar[cur] = { alacak: 0, borc: 0, net: 0 }
          if (vals.bakiye > 0.01) {
            dovizToplamlar[cur].alacak = Math.round((dovizToplamlar[cur].alacak + vals.bakiye) * 100) / 100
          } else if (vals.bakiye < -0.01) {
            dovizToplamlar[cur].borc = Math.round((dovizToplamlar[cur].borc + Math.abs(vals.bakiye)) * 100) / 100
          }
        }
      })
      for (const cur of Object.keys(dovizToplamlar)) {
        dovizToplamlar[cur].net = Math.round((dovizToplamlar[cur].alacak - dovizToplamlar[cur].borc) * 100) / 100
      }
      kpi.dovizToplamlar = dovizToplamlar
    }

    const odemeKanallari = Array.from(channelCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
      .map(([name]) => name)

    const applyFilters = <T extends ReturnType<typeof db.from>>(baseQuery: T) => {
      let query = (baseQuery as unknown as ReturnType<ReturnType<typeof db.from>['select']>).eq(
        'sirket_kodu',
        sirket
      )

      if (durum === 'alacak') {
        query = query.gt('aktif_bakiye', 0.01)
      } else if (durum === 'borc') {
        query = query.lt('aktif_bakiye', -0.01)
      } else if (durum === 'acik') {
        query = query.or('aktif_bakiye.gt.0.01,aktif_bakiye.lt.-0.01')
      } else if (durum === 'kapali') {
        query = query.gte('aktif_bakiye', -0.01).lte('aktif_bakiye', 0.01)
      } else if (durum === 'riskli') {
        query = query.eq('riskli', true)
      } else if (durum === 'vadesi_gecmis') {
        query = query.gt('vadesi_gecmis_tutar', 0.01)
      }

      if (il) query = query.eq('il', il)
      if (grup) query = query.eq('grubu', grup)

      if (q) {
        const safe = q.replace(/[,%()*\\]/g, ' ').replace(/\s+/g, ' ').trim()
        if (safe) {
          query = query.or(
            `unvan.ilike.%${safe}%,cari_kodu.ilike.%${safe}%,yetkili.ilike.%${safe}%,telefon1.ilike.%${safe}%,cep_telefonu.ilike.%${safe}%,vergi_no.ilike.%${safe}%,il.ilike.%${safe}%`
          )
        }
      }

      switch (sort) {
        case 'bakiye_asc':
          query = query.order('aktif_bakiye', { ascending: true })
          break
        case 'vade_desc':
          query = query.order('vadesi_gecmis_tutar', { ascending: false })
          break
        case 'unvan_asc':
          query = query.order('unvan', { ascending: true })
          break
        case 'son_islem_desc':
          query = query.order('son_islem_tarihi', { ascending: false, nullsFirst: false })
          break
        case 'satis_desc':
          query = query.order('toplam_satis_tl', { ascending: false })
          break
        case 'bakiye_desc':
        default:
          query = query.order('aktif_bakiye', { ascending: false })
          break
      }

      // Deterministic tie-breaker for pagination
      return query.order('id', { ascending: true })
    }

    if (isExport) {
      const exportRes = await fetchAllPaginated<CariHesapRow>(
        (from, to) =>
          applyFilters(db.from('cari_hesaplar').select('*') as never).range(from, to) as PromiseLike<{
            data: CariHesapRow[] | null
            error: { code?: string; message?: string } | null
          }>
      )
      if (exportRes.error) {
        return NextResponse.json({ error: exportRes.error.message }, { status: 500 })
      }
      return NextResponse.json({
        items: exportRes.data.map((c) => ({
          ...c,
          doviz_bakiyeler: fxByCari.get(c.cari_kodu) || {},
        })),
        total: exportRes.data.length,
        export: true,
      })
    }

    const from = (page - 1) * pageSize
    const to = from + pageSize - 1
    const { data: items, count, error: listErr } = await applyFilters(
      db.from('cari_hesaplar').select('*', { count: 'exact' }) as never
    ).range(from, to)

    if (listErr) {
      return NextResponse.json({ error: listErr.message }, { status: 500 })
    }

    const enrichedItems = ((items || []) as CariHesapRow[]).map((c) => ({
      ...c,
      doviz_bakiyeler: fxByCari.get(c.cari_kodu) || {},
    }))

    return NextResponse.json({
      items: enrichedItems,
      total: count || 0,
      page,
      pageSize,
      kpi,
      odemeKanallari,
      iller: Array.from(ilSet).sort((a, b) => a.localeCompare(b, 'tr')),
      gruplar: Array.from(grupSet).sort((a, b) => a.localeCompare(b, 'tr')),
      syncStatuses: syncRes.data || [],
      pendingReminders: remindersRes.data || [],
      migrationRequired: false,
    })
  } catch (e) {
    console.error('[api/admin/cari GET] Hata:', e)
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
    const unvan = String(body?.unvan || '').trim()
    if (!unvan) {
      return NextResponse.json({ error: 'Firma / kişi ünvanı zorunludur.' }, { status: 400 })
    }

    const sirketKodu = String(body?.sirket_kodu || '22').trim() || '22'
    const db = createAkdagAdminClient()

    let cariKodu = String(body?.cari_kodu || '').trim().toUpperCase()
    if (!cariKodu) {
      cariKodu = await generateNextWebCariKodu(db, sirketKodu)
    }

    const { data: existing } = await db
      .from('cari_hesaplar')
      .select('id')
      .eq('sirket_kodu', sirketKodu)
      .eq('cari_kodu', cariKodu)
      .maybeSingle()

    if (existing) {
      return NextResponse.json(
        { error: `"${cariKodu}" cari kodu zaten kayıtlı.` },
        { status: 409 }
      )
    }

    const optStr = (v: unknown) => {
      const s = String(v ?? '').trim()
      return s.length > 0 ? s : null
    }

    const sirketAdi =
      sirketKodu === 'AKDAGR'
        ? 'Akdağ Resmi'
        : sirketKodu === 'AKDAG2013'
          ? 'Akdağ Arşiv (2017–2021)'
          : 'Akdağ Elektronik'

    const payload = {
      sirket_kodu: sirketKodu,
      sirket_adi: sirketAdi,
      cari_kodu: cariKodu,
      unvan,
      yetkili: optStr(body?.yetkili),
      grubu: optStr(body?.grubu) || 'Web Cari',
      ara_grubu: optStr(body?.ara_grubu),
      alt_grubu: optStr(body?.alt_grubu),
      ozel_kod: optStr(body?.ozel_kod),
      telefon1: optStr(body?.telefon1),
      telefon2: optStr(body?.telefon2),
      cep_telefonu: optStr(body?.cep_telefonu),
      email: optStr(body?.email),
      vergi_dairesi: optStr(body?.vergi_dairesi),
      vergi_no: optStr(body?.vergi_no),
      tc_kimlik_no: optStr(body?.tc_kimlik_no),
      il: optStr(body?.il),
      ilce: optStr(body?.ilce),
      adres: optStr(body?.adres),
      para_birimi: 'TRY',
      aktif: true,
      riskli: Boolean(body?.riskli),
      risk_notu: optStr(body?.risk_notu),
      uyari_metni: optStr(body?.uyari_metni),
      aktif_yil: 2026,
      kaynak: 'web',
      kayit_tarihi: new Date().toISOString(),
      senkron_tarihi: new Date().toISOString(),
    }

    const v4Fields = {
      kredi_limiti: Math.max(0, Math.round((Number(body?.kredi_limiti) || 0) * 100) / 100),
      vade_gun: Math.max(0, Math.round(Number(body?.vade_gun) || 0)),
      sabit_iskonto: Math.min(100, Math.max(0, Number(body?.sabit_iskonto) || 0)),
      banka_adi: optStr(body?.banka_adi),
      iban: optStr(body?.iban)?.toUpperCase().replace(/\s+/g, '') || null,
    }

    let v4MigrationPending = false
    let res = await db
      .from('cari_hesaplar')
      .insert({ ...payload, ...v4Fields })
      .select('*')
      .single()

    if (res.error && isMissingCariColumnError(res.error)) {
      v4MigrationPending = true
      res = await db
        .from('cari_hesaplar')
        .insert(payload)
        .select('*')
        .single()
    }

    const { data, error } = res
    if (error) {
      if (isMissingCariTableError(error)) {
        return NextResponse.json(
          { error: 'Cari tabloları henüz kurulmamış. Lütfen cari-programi-migration.sql dosyasını çalıştırın.' },
          { status: 503 }
        )
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ item: data, v4MigrationPending }, { status: 201 })
  } catch (e) {
    console.error('[api/admin/cari POST] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
