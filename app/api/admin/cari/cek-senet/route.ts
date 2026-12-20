import { NextRequest, NextResponse } from 'next/server'
import { createAkdagAdminClient, verifyAdminFromRequest } from '@/lib/stock-sync'
import {
  fetchAllPaginated,
  isMissingCariTableError,
  nextNegativeBlkodu,
  recalculateCariSummary,
} from '@/lib/cari-db'
import {
  mapWolvoxCekTuru,
  normalizeCariCurrency,
  type CariCekSenetRow,
} from '@/lib/cari-utils'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const sirket = (searchParams.get('sirket') || '22').trim()
    const yilParam = (searchParams.get('yil') || '2026').trim()
    const durum = (searchParams.get('durum') || 'acik').trim() // 'acik' | 'vadesi_gecmis' | 'yaklasan' | 'odendi' | 'tumu'
    const yon = (searchParams.get('yon') || 'tumu').trim() // 'tumu' | 'alinan' | 'verilen'
    const q = (searchParams.get('q') || '').trim().toLowerCase()

    const db = createAkdagAdminClient()
    const isAllYears = yilParam === 'tumu'
    const selectedYil = isAllYears ? null : Number(yilParam) || 2026

    const listRes = await fetchAllPaginated<CariCekSenetRow>((from, to) => {
      let query = db
        .from('cari_cek_senet')
        .select('*')
        .eq('sirket_kodu', sirket)
        .order('vade_tarihi', { ascending: true, nullsFirst: false })
        .order('id', { ascending: true })
      if (selectedYil !== null) query = query.eq('yil', selectedYil)
      return query.range(from, to)
    })

    if (listRes.error) {
      if (isMissingCariTableError(listRes.error)) {
        return NextResponse.json({
          items: [],
          summary: {
            acikAlinanToplam: 0,
            acikVerilenToplam: 0,
            vadesiGecmisToplam: 0,
            yaklasan7GunToplam: 0,
            toplamSayi: 0,
            acikSayi: 0,
          },
          migrationRequired: true,
        })
      }
      return NextResponse.json({ error: listRes.error.message }, { status: 500 })
    }

    const rawRows = listRes.data
    const cariCodes = Array.from(new Set(rawRows.map((r) => r.cari_kodu).filter(Boolean)))
    const cariInfoMap = new Map<string, { unvan: string; telefon: string | null; il: string | null }>()

    for (let i = 0; i < cariCodes.length; i += 100) {
      const chunk = cariCodes.slice(i, i + 100)
      const { data: cariRows } = await db
        .from('cari_hesaplar')
        .select('cari_kodu, unvan, cep_telefonu, telefon1, il')
        .eq('sirket_kodu', sirket)
        .in('cari_kodu', chunk)
      for (const c of cariRows || []) {
        cariInfoMap.set(c.cari_kodu, {
          unvan: c.unvan,
          telefon: c.cep_telefonu || c.telefon1 || null,
          il: c.il || null,
        })
      }
    }

    const todayIso = new Date().toISOString().slice(0, 10)
    const plus7Iso = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)

    let acikAlinanToplam = 0
    let acikVerilenToplam = 0
    let vadesiGecmisToplam = 0
    let yaklasan7GunToplam = 0
    let acikSayi = 0

    const enriched: CariCekSenetRow[] = rawRows.map((r) => {
      const info = cariInfoMap.get(r.cari_kodu)
      const amount = Number(r.acik_mi ? r.kalan_tutar || r.tutar : r.tutar || 0)
      if (r.acik_mi) {
        acikSayi += 1
        if (r.yon === 'alinan') acikAlinanToplam += amount
        else acikVerilenToplam += amount

        if (r.vade_tarihi) {
          const vIso = String(r.vade_tarihi).slice(0, 10)
          if (vIso < todayIso) vadesiGecmisToplam += amount
          else if (vIso <= plus7Iso) yaklasan7GunToplam += amount
        }
      }
      return {
        ...r,
        cari_unvan: info?.unvan || r.cari_kodu,
        cari_telefon: info?.telefon || null,
        cari_il: info?.il || null,
      }
    })

    const filtered = enriched.filter((r) => {
      if (yon !== 'tumu' && r.yon !== yon) return false

      const vIso = r.vade_tarihi ? String(r.vade_tarihi).slice(0, 10) : null
      if (durum === 'acik' && !r.acik_mi) return false
      if (durum === 'odendi' && r.acik_mi) return false
      if (durum === 'vadesi_gecmis' && (!r.acik_mi || !vIso || vIso >= todayIso)) return false
      if (durum === 'yaklasan' && (!r.acik_mi || !vIso || vIso < todayIso || vIso > plus7Iso)) return false

      if (q) {
        const hay = [
          r.evrak_no,
          r.cari_unvan,
          r.cari_kodu,
          r.banka_adi,
          r.borclu_unvan,
          r.notlar,
          r.evrak_turu,
          r.evrak_durumu,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    return NextResponse.json({
      items: filtered,
      summary: {
        acikAlinanToplam: Math.round(acikAlinanToplam * 100) / 100,
        acikVerilenToplam: Math.round(acikVerilenToplam * 100) / 100,
        vadesiGecmisToplam: Math.round(vadesiGecmisToplam * 100) / 100,
        yaklasan7GunToplam: Math.round(yaklasan7GunToplam * 100) / 100,
        toplamSayi: enriched.length,
        acikSayi,
      },
      migrationRequired: false,
    })
  } catch (e) {
    console.error('[api/admin/cari/cek-senet GET] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const db = createAkdagAdminClient()
  let insertedCekId: string | null = null

  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const body = await req.json()
    const sirketKodu = String(body?.sirket_kodu || '22').trim() || '22'
    const cariKodu = String(body?.cari_kodu || '').trim()
    const evrakTuruKodu = Number(body?.evrak_turu_kodu || 1)
    const rawTutar = Math.round((Number(body?.tutar) || 0) * 100) / 100
    const paraBirimi = normalizeCariCurrency(body?.para_birimi)
    const rawKur = Number(body?.doviz_kuru)
    const cariyeIsle = body?.cariye_isle !== false

    if (!cariKodu || ![1, 2, 3, 4].includes(evrakTuruKodu) || !(rawTutar > 0)) {
      return NextResponse.json(
        { error: 'Cari kodu, geçerli evrak türü (1-4) ve 0\'dan büyük tutar zorunludur.' },
        { status: 400 }
      )
    }

    let tlTutar = rawTutar
    let dvzTutar = 0
    let dovizKuru: number | null = null
    if (paraBirimi !== 'TRY') {
      if (!Number.isFinite(rawKur) || rawKur <= 0) {
        return NextResponse.json(
          { error: `${paraBirimi} evrakı için geçerli döviz kuru zorunludur.` },
          { status: 400 }
        )
      }
      dovizKuru = Math.round(rawKur * 10000) / 10000
      dvzTutar = rawTutar
      tlTutar = Math.round(dvzTutar * dovizKuru * 100) / 100
    }

    if (!body?.vade_tarihi) {
      return NextResponse.json({ error: 'Vade tarihi zorunludur.' }, { status: 400 })
    }

    const { data: cari } = await db
      .from('cari_hesaplar')
      .select('cari_kodu, unvan, aktif_yil')
      .eq('sirket_kodu', sirketKodu)
      .eq('cari_kodu', cariKodu)
      .maybeSingle()

    if (!cari) {
      return NextResponse.json({ error: 'Cari kart bulunamadı.' }, { status: 404 })
    }

    const tarihIso = body?.tarih
      ? new Date(`${String(body.tarih).slice(0, 10)}T12:00:00.000Z`).toISOString()
      : new Date().toISOString()
    const vadeIso = new Date(`${String(body.vade_tarihi).slice(0, 10)}T12:00:00.000Z`).toISOString()
    const yil = Number(cari.aktif_yil || new Date(tarihIso).getUTCFullYear() || 2026)

    const turMeta = mapWolvoxCekTuru(evrakTuruKodu)
    const durumKodu =
      evrakTuruKodu === 1 ? 11 : evrakTuruKodu === 2 ? 21 : evrakTuruKodu === 3 ? 31 : 41
    const durumLabel = turMeta.yon === 'alinan' ? 'Portföyde (Açık)' : 'Açık (Ödenecek)'

    const negBlkodu = await nextNegativeBlkodu(db, 'cari_cek_senet', sirketKodu, yil)
    const absCs = Math.abs(negBlkodu)
    const evrakNo = body?.evrak_no
      ? String(body.evrak_no).trim()
      : `${evrakTuruKodu <= 2 ? 'CEK' : 'SNT'}-${yil}-${String(absCs).padStart(3, '0')}`

    const optStr = (v: unknown) => {
      const s = String(v ?? '').trim()
      return s.length > 0 ? s : null
    }

    const { data: inserted, error: insErr } = await db
      .from('cari_cek_senet')
      .insert({
        sirket_kodu: sirketKodu,
        yil,
        kaynak_blkodu: negBlkodu,
        cari_kodu: cariKodu,
        evrak_no: evrakNo,
        evrak_turu_kodu: evrakTuruKodu,
        evrak_turu: turMeta.label,
        yon: turMeta.yon,
        evrak_durumu_kodu: durumKodu,
        evrak_durumu: durumLabel,
        acik_mi: true,
        tarih: tarihIso,
        vade_tarihi: vadeIso,
        odeme_tarihi: null,
        tutar: tlTutar,
        odenen_tutar: 0,
        kalan_tutar: tlTutar,
        doviz_tutari: dvzTutar,
        doviz_birimi: paraBirimi,
        banka_adi: optStr(body?.banka_adi),
        banka_subesi: optStr(body?.banka_subesi),
        kasa_adi: optStr(body?.kasa_adi),
        borclu_unvan: optStr(body?.borclu_unvan) || cari.unvan,
        notlar: optStr(body?.notlar),
        protesto_oldu: false,
      })
      .select('*')
      .single()

    if (insErr || !inserted) {
      if (isMissingCariTableError(insErr)) {
        return NextResponse.json({ error: 'Çek/Senet tablosu henüz kurulmamış.' }, { status: 503 })
      }
      return NextResponse.json({ error: insErr?.message || 'Evrak kaydedilemedi.' }, { status: 500 })
    }
    insertedCekId = inserted.id

    if (cariyeIsle) {
      const negHrBlkodu = await nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', sirketKodu, yil)
      const isAlinan = turMeta.yon === 'alinan'
      const { error: hrErr } = await db.from('cari_ekstre_hareketleri').insert({
        sirket_kodu: sirketKodu,
        yil,
        kaynak_blkodu: negHrBlkodu,
        cari_kodu: cariKodu,
        tarih: tarihIso,
        vade_tarihi: vadeIso,
        evrak_no: evrakNo,
        islem_turu_kodu: evrakTuruKodu <= 2 ? 7 : 8,
        islem_turu: turMeta.label,
        aciklama: [
          `${turMeta.label} — ${evrakNo}`,
          optStr(body?.banka_adi),
          optStr(body?.notlar),
        ]
          .filter(Boolean)
          .join(' · '),
        odeme_kanali: optStr(body?.kasa_adi) || optStr(body?.banka_adi),
        borc: isAlinan ? 0 : tlTutar,
        alacak: isAlinan ? tlTutar : 0,
        doviz_borc: isAlinan ? 0 : dvzTutar,
        doviz_alacak: isAlinan ? dvzTutar : 0,
        doviz_birimi: paraBirimi,
        doviz_kuru: dovizKuru,
        entegrasyon: `WEB_CS_${absCs}`,
        devir_mi: false,
        kaynak: 'web_ceksenet',
      })
      if (hrErr) {
        await db.from('cari_cek_senet').delete().eq('id', insertedCekId)
        return NextResponse.json(
          { error: hrErr.message || 'Cari hareket oluşturulamadı, evrak geri alındı.' },
          { status: 500 }
        )
      }
    }

    const updatedCari = await recalculateCariSummary(db, sirketKodu, cariKodu, yil)
    return NextResponse.json({ item: inserted, cari: updatedCari }, { status: 201 })
  } catch (e) {
    if (insertedCekId) {
      await db.from('cari_cek_senet').delete().eq('id', insertedCekId)
    }
    console.error('[api/admin/cari/cek-senet POST] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const body = await req.json()
    const id = String(body?.id || '').trim()
    const aksiyon = String(body?.aksiyon || '').trim()
    if (!id || !aksiyon) {
      return NextResponse.json({ error: 'Evrak ID ve aksiyon zorunludur.' }, { status: 400 })
    }

    const db = createAkdagAdminClient()
    const { data: evrak } = await db
      .from('cari_cek_senet')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (!evrak) {
      return NextResponse.json({ error: 'Çek / senet bulunamadı.' }, { status: 404 })
    }

    const absCs = Math.abs(Number(evrak.kaynak_blkodu))
    const totalAmt = Math.round(Number(evrak.tutar || 0) * 100) / 100
    const prevOdenen = Math.round(Number(evrak.odenen_tutar || 0) * 100) / 100
    const prevKalan = Math.round((Number(evrak.kalan_tutar || 0) > 0 ? Number(evrak.kalan_tutar) : totalAmt - prevOdenen) * 100) / 100
    const odemeTarihiIso = body?.odeme_tarihi
      ? new Date(`${String(body.odeme_tarihi).slice(0, 10)}T12:00:00.000Z`).toISOString()
      : new Date().toISOString()
    const kanal = body?.kanal ? String(body.kanal).trim() : null
    const extraNote = body?.notlar ? String(body.notlar).trim() : null

    const mergeNote = (addition: string | null) =>
      [evrak.notlar, addition].filter(Boolean).join(' | ') || null

    const updates: Record<string, unknown> = {}
    const extraAffectedCaris = new Set<string>()

    if (aksiyon === 'tahsil_et' || aksiyon === 'ode') {
      if (!evrak.acik_mi) {
        return NextResponse.json(
          { error: 'Bu evrak zaten kapalı. Değişiklik için önce "Tekrar Aç" yapın.' },
          { status: 409 }
        )
      }
      const reqAmt = body?.tutar !== undefined && body?.tutar !== '' ? Number(body.tutar) : prevKalan
      const stepAmt = Math.round((Number.isFinite(reqAmt) && reqAmt > 0 ? reqAmt : prevKalan) * 100) / 100
      const yeniOdenen = Math.min(totalAmt, Math.round((prevOdenen + stepAmt) * 100) / 100)
      const yeniKalan = Math.max(0, Math.round((totalAmt - yeniOdenen) * 100) / 100)
      const tamKapandi = yeniKalan <= 0.01

      updates.odenen_tutar = yeniOdenen
      updates.kalan_tutar = tamKapandi ? 0 : yeniKalan
      updates.acik_mi = !tamKapandi
      updates.protesto_oldu = false
      updates.odeme_tarihi = odemeTarihiIso
      if (kanal) {
        if (kanal.toLocaleUpperCase('tr-TR').includes('KASA')) updates.kasa_adi = kanal
        else updates.banka_adi = kanal
      }
      if (evrak.yon === 'alinan') {
        updates.evrak_durumu_kodu = tamKapandi
          ? Number(evrak.evrak_turu_kodu) === 3
            ? 32
            : 13
          : evrak.evrak_durumu_kodu
        updates.evrak_durumu = tamKapandi ? 'Tahsil Edildi' : 'Kısmi Tahsilat'
      } else {
        updates.evrak_durumu_kodu = tamKapandi
          ? Number(evrak.evrak_turu_kodu) === 4
            ? 42
            : 22
          : evrak.evrak_durumu_kodu
        updates.evrak_durumu = tamKapandi ? 'Ödendi' : 'Kısmi Ödeme'
      }
      if (extraNote) updates.notlar = mergeNote(extraNote)
    } else if (aksiyon === 'ciro_et') {
      if (!evrak.acik_mi) {
        return NextResponse.json(
          { error: 'Bu evrak zaten kapalı. Ciro etmek için önce "Tekrar Aç" yapın.' },
          { status: 409 }
        )
      }
      const ciroCariKodu = String(body?.ciro_cari_kodu || '').trim()
      if (!ciroCariKodu) {
        return NextResponse.json({ error: 'Ciro edilecek tedarikçi firma seçilmelidir.' }, { status: 400 })
      }
      const { data: targetCari } = await db
        .from('cari_hesaplar')
        .select('cari_kodu, unvan')
        .eq('sirket_kodu', evrak.sirket_kodu)
        .eq('cari_kodu', ciroCariKodu)
        .maybeSingle()
      if (!targetCari) {
        return NextResponse.json({ error: 'Ciro edilecek cari kart bulunamadı.' }, { status: 404 })
      }
      const ciroTutar = prevKalan > 0.01 ? prevKalan : totalAmt
      updates.evrak_durumu_kodu = Number(evrak.evrak_turu_kodu) === 3 ? 33 : 12
      updates.evrak_durumu = 'Ciro Edildi'
      updates.acik_mi = false
      updates.odenen_tutar = totalAmt
      updates.kalan_tutar = 0
      updates.odeme_tarihi = odemeTarihiIso
      updates.notlar = mergeNote(`Ciro → ${targetCari.unvan}${extraNote ? ` (${extraNote})` : ''}`)

      if (body?.ciro_cariye_isle !== false) {
        const ciroEntKey = `WEB_CS_CIRO_${absCs}`
        const { data: existingCiro } = await db
          .from('cari_ekstre_hareketleri')
          .select('id')
          .eq('sirket_kodu', evrak.sirket_kodu)
          .eq('yil', evrak.yil)
          .eq('kaynak', 'web_ceksenet')
          .eq('entegrasyon', ciroEntKey)
          .limit(1)
          .maybeSingle()

        if (!existingCiro) {
          const negHrBlkodu = await nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', evrak.sirket_kodu, evrak.yil)
          const { error: cHrErr } = await db.from('cari_ekstre_hareketleri').insert({
            sirket_kodu: evrak.sirket_kodu,
            yil: evrak.yil,
            kaynak_blkodu: negHrBlkodu,
            cari_kodu: ciroCariKodu,
            tarih: odemeTarihiIso,
            vade_tarihi: evrak.vade_tarihi || odemeTarihiIso,
            evrak_no: evrak.evrak_no || `CS-${absCs}`,
            islem_turu_kodu: Number(evrak.evrak_turu_kodu) <= 2 ? 7 : 8,
            islem_turu: 'Çek / Senet Ciro Ödemesi',
            aciklama: `${evrak.evrak_turu} Ciro (${evrak.evrak_no || ''})`,
            borc: ciroTutar,
            alacak: 0,
            doviz_borc: 0,
            doviz_alacak: 0,
            doviz_birimi: 'TRY',
            entegrasyon: ciroEntKey,
            devir_mi: false,
            kaynak: 'web_ceksenet',
          })
          if (cHrErr) {
            return NextResponse.json({ error: cHrErr.message }, { status: 500 })
          }
          extraAffectedCaris.add(ciroCariKodu)
        }
      }
    } else if (aksiyon === 'karsiliksiz') {
      updates.protesto_oldu = true
      updates.acik_mi = true
      updates.evrak_durumu = 'Karşılıksız / Protesto'
      updates.notlar = mergeNote(`Karşılıksız / Protesto${extraNote ? `: ${extraNote}` : ''}`)
      if (body?.protesto_cariye_isle === true && evrak.yon === 'alinan') {
        const protEntKey = `WEB_CS_PROT_${absCs}`
        const { data: existingProt } = await db
          .from('cari_ekstre_hareketleri')
          .select('id')
          .eq('sirket_kodu', evrak.sirket_kodu)
          .eq('yil', evrak.yil)
          .eq('kaynak', 'web_ceksenet')
          .eq('entegrasyon', protEntKey)
          .limit(1)
          .maybeSingle()

        if (!existingProt) {
          const protTutar = prevKalan > 0.01 ? prevKalan : totalAmt
          const negHrBlkodu = await nextNegativeBlkodu(db, 'cari_ekstre_hareketleri', evrak.sirket_kodu, evrak.yil)
          await db.from('cari_ekstre_hareketleri').insert({
            sirket_kodu: evrak.sirket_kodu,
            yil: evrak.yil,
            kaynak_blkodu: negHrBlkodu,
            cari_kodu: evrak.cari_kodu,
            tarih: odemeTarihiIso,
            vade_tarihi: odemeTarihiIso,
            evrak_no: evrak.evrak_no || `CS-${absCs}`,
            islem_turu_kodu: 13,
            islem_turu: 'Karşılıksız Çek / Senet İadesi',
            aciklama: `${evrak.evrak_turu} Karşılıksız İade (${evrak.evrak_no || ''})`,
            borc: protTutar,
            alacak: 0,
            doviz_borc: 0,
            doviz_alacak: 0,
            doviz_birimi: 'TRY',
            entegrasyon: protEntKey,
            devir_mi: false,
            kaynak: 'web_ceksenet',
          })
        }
      }
    } else if (aksiyon === 'tekrar_ac') {
      // Önceki ciro veya karşılıksız web hareketlerini temizle ki tekrar açıldığında mükerrer bakiye kalmasın
      const { data: revRows } = await db
        .from('cari_ekstre_hareketleri')
        .select('id, cari_kodu')
        .eq('sirket_kodu', evrak.sirket_kodu)
        .eq('yil', evrak.yil)
        .eq('kaynak', 'web_ceksenet')
        .in('entegrasyon', [`WEB_CS_CIRO_${absCs}`, `WEB_CS_PROT_${absCs}`])
      if (revRows && revRows.length > 0) {
        for (const r of revRows) extraAffectedCaris.add(r.cari_kodu)
        await db.from('cari_ekstre_hareketleri').delete().in('id', revRows.map((r) => r.id))
      }

      updates.acik_mi = true
      updates.protesto_oldu = false
      updates.odenen_tutar = 0
      updates.kalan_tutar = totalAmt
      updates.odeme_tarihi = null
      updates.evrak_durumu_kodu =
        Number(evrak.evrak_turu_kodu) === 1
          ? 11
          : Number(evrak.evrak_turu_kodu) === 2
            ? 21
            : Number(evrak.evrak_turu_kodu) === 3
              ? 31
              : 41
      updates.evrak_durumu = evrak.yon === 'alinan' ? 'Portföyde (Açık)' : 'Açık (Ödenecek)'
    } else {
      return NextResponse.json({ error: 'Geçersiz evrak aksiyonu.' }, { status: 400 })
    }

    const { data: updated, error: updErr } = await db
      .from('cari_cek_senet')
      .update(updates)
      .eq('id', evrak.id)
      .select('*')
      .single()

    if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 })

    const updatedCari = await recalculateCariSummary(db, evrak.sirket_kodu, evrak.cari_kodu, evrak.yil)
    extraAffectedCaris.delete(evrak.cari_kodu)
    if (extraAffectedCaris.size > 0) {
      await Promise.all(
        Array.from(extraAffectedCaris).map((ck) =>
          recalculateCariSummary(db, evrak.sirket_kodu, ck, evrak.yil)
        )
      )
    }

    return NextResponse.json({ item: updated, cari: updatedCari })
  } catch (e) {
    console.error('[api/admin/cari/cek-senet PATCH] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminFromRequest(req)
    if (!admin) return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })

    const { searchParams } = new URL(req.url)
    const id = (searchParams.get('id') || '').trim()
    if (!id) return NextResponse.json({ error: 'Evrak ID zorunludur.' }, { status: 400 })

    const db = createAkdagAdminClient()
    const { data: evrak } = await db
      .from('cari_cek_senet')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (!evrak) return NextResponse.json({ error: 'Evrak bulunamadı.' }, { status: 404 })
    if (Number(evrak.kaynak_blkodu) >= 0) {
      return NextResponse.json(
        { error: 'Yalnızca web panelinden eklenen çek / senetler silinebilir.' },
        { status: 403 }
      )
    }

    const absCs = Math.abs(Number(evrak.kaynak_blkodu))
    const entKeys = [`WEB_CS_${absCs}`, `WEB_CS_CIRO_${absCs}`, `WEB_CS_PROT_${absCs}`]
    const { data: linkedHrs } = await db
      .from('cari_ekstre_hareketleri')
      .select('id, cari_kodu')
      .eq('sirket_kodu', evrak.sirket_kodu)
      .eq('yil', evrak.yil)
      .eq('kaynak', 'web_ceksenet')
      .in('entegrasyon', entKeys)

    const affectedCaris = new Set<string>([evrak.cari_kodu])
    if (linkedHrs && linkedHrs.length > 0) {
      for (const h of linkedHrs) affectedCaris.add(h.cari_kodu)
      await db
        .from('cari_ekstre_hareketleri')
        .delete()
        .in('id', linkedHrs.map((h) => h.id))
    }

    await db.from('cari_cek_senet').delete().eq('id', evrak.id)

    await Promise.all(
      Array.from(affectedCaris).map((ck) =>
        recalculateCariSummary(db, evrak.sirket_kodu, ck, evrak.yil)
      )
    )

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('[api/admin/cari/cek-senet DELETE] Hata:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
