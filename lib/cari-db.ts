/**
 * Akdağ Cari — Paylaşımlı sunucu tarafı veritabanı yardımcıları.
 * Supabase PostgREST'in 1.000 satırlık varsayılan tavanını güvenli sayfalama ile aşar.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { computeAgingBuckets, type CariHesapRow } from './cari-utils'

export interface CariDbError {
  code?: string
  message?: string
}

export function isMissingCariTableError(err: CariDbError | null | undefined): boolean {
  if (!err) return false
  const msg = String(err.message || '')
  return (
    err.code === 'PGRST205' ||
    err.code === '42P01' ||
    (msg.includes('schema cache') && msg.includes('cari_')) ||
    msg.includes('does not exist')
  )
}

export function isMissingCariColumnError(err: CariDbError | null | undefined): boolean {
  if (!err) return false
  const msg = String(err.message || '')
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    (msg.includes('column') && msg.includes('does not exist'))
  )
}

export async function fetchAllPaginated<T>(
  buildQuery: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: CariDbError | null }>,
  pageSize = 1000,
  maxPages = 100
): Promise<{ data: T[]; error: CariDbError | null }> {
  const all: T[] = []
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize
    const to = from + pageSize - 1
    const res = await buildQuery(from, to)
    if (res.error) {
      return { data: [], error: res.error }
    }
    const rows = res.data || []
    all.push(...rows)
    if (rows.length < pageSize) {
      break
    }
  }
  return { data: all, error: null }
}

/**
 * Web kaynaklı kayıtlar negatif kaynak_blkodu (-1, -2, ...) alır;
 * böylece Wolvox Firebird pozitif BLKODU değerleriyle asla çakışmaz ve senkronda korunur.
 */
export async function nextNegativeBlkodu(
  db: SupabaseClient,
  table: 'cari_ekstre_hareketleri' | 'cari_faturalar' | 'cari_fatura_kalemleri' | 'cari_cek_senet',
  sirketKodu: string,
  yil: number
): Promise<number> {
  const { data } = await db
    .from(table)
    .select('kaynak_blkodu')
    .eq('sirket_kodu', sirketKodu)
    .eq('yil', yil)
    .lt('kaynak_blkodu', 0)
    .order('kaynak_blkodu', { ascending: true })
    .limit(1)
  const minVal = data && data[0] ? Number(data[0].kaynak_blkodu) : 0
  return Math.min(0, Number.isFinite(minVal) ? minVal : 0) - 1
}

/**
 * Yeni bir Web cari kartı için sıradaki benzersiz WEB-0001 kodunu üretir.
 */
export async function generateNextWebCariKodu(
  db: SupabaseClient,
  sirketKodu: string
): Promise<string> {
  const res = await fetchAllPaginated<{ cari_kodu: string }>((from, to) =>
    db
      .from('cari_hesaplar')
      .select('id, cari_kodu')
      .eq('sirket_kodu', sirketKodu)
      .ilike('cari_kodu', 'WEB-%')
      .order('id', { ascending: true })
      .range(from, to)
  )
  let maxNum = 0
  for (const r of res.data) {
    const m = String(r.cari_kodu || '').match(/^WEB-(\d+)$/i)
    if (m) {
      const n = Number(m[1])
      if (Number.isInteger(n) && n > maxNum) maxNum = n
    }
  }
  return `WEB-${String(maxNum + 1).padStart(4, '0')}`
}

/**
 * Web teklif aktarımı / manuel hareket / geri alma sonrası tek bir carinin
 * özet bakiyelerini, FIFO yaşlandırmasını ve ömür boyu fatura özetlerini yeniden hesaplar.
 */
export async function recalculateCariSummary(
  db: SupabaseClient,
  sirketKodu: string,
  cariKodu: string,
  aktifYilOverride?: number
): Promise<CariHesapRow | null> {
  const { data: cari } = await db
    .from('cari_hesaplar')
    .select('*')
    .eq('sirket_kodu', sirketKodu)
    .eq('cari_kodu', cariKodu)
    .maybeSingle()

  if (!cari) return null
  const activeYear = aktifYilOverride || Number(cari.aktif_yil || 2026)

  const [activeHrRes, allFatRes, activeCekRes] = await Promise.all([
    fetchAllPaginated<{
      tarih: string
      vade_tarihi: string | null
      borc: number
      alacak: number
      devir_mi: boolean
      kaynak_blkodu: number
    }>((from, to) =>
      db
        .from('cari_ekstre_hareketleri')
        .select('id, tarih, vade_tarihi, borc, alacak, devir_mi, kaynak_blkodu')
        .eq('sirket_kodu', sirketKodu)
        .eq('cari_kodu', cariKodu)
        .eq('yil', activeYear)
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAllPaginated<{
      tarih: string
      fatura_durumu_kodu: number | null
      genel_toplam: number
    }>((from, to) =>
      db
        .from('cari_faturalar')
        .select('id, tarih, fatura_durumu_kodu, genel_toplam')
        .eq('sirket_kodu', sirketKodu)
        .eq('cari_kodu', cariKodu)
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAllPaginated<{
      tutar: number
      kalan_tutar: number
    }>((from, to) =>
      db
        .from('cari_cek_senet')
        .select('id, tutar, kalan_tutar')
        .eq('sirket_kodu', sirketKodu)
        .eq('cari_kodu', cariKodu)
        .eq('yil', activeYear)
        .eq('acik_mi', true)
        .order('id', { ascending: true })
        .range(from, to)
    ),
  ])

  let aktifBorc = 0
  let aktifAlacak = 0
  let sonIslem: string | null = null

  for (const h of activeHrRes.data) {
    aktifBorc += Number(h.borc || 0)
    aktifAlacak += Number(h.alacak || 0)
    if (!sonIslem || h.tarih > sonIslem) sonIslem = h.tarih
  }
  aktifBorc = Math.round(aktifBorc * 100) / 100
  aktifAlacak = Math.round(aktifAlacak * 100) / 100
  const aktifBakiye = Math.round((aktifBorc - aktifAlacak) * 100) / 100

  const aging = computeAgingBuckets(activeHrRes.data)

  let toplamSatis = 0
  let toplamAlis = 0
  let sonFatura: string | null = null
  for (const f of allFatRes.data) {
    const amt = Number(f.genel_toplam || 0)
    if (Number(f.fatura_durumu_kodu) === 1) toplamSatis += amt
    if (Number(f.fatura_durumu_kodu) === 5) toplamAlis += amt
    if (!sonFatura || f.tarih > sonFatura) sonFatura = f.tarih
    if (!sonIslem || f.tarih > sonIslem) sonIslem = f.tarih
  }

  let acikCekTutar = 0
  let acikCekSayisi = 0
  if (!activeCekRes.error) {
    for (const cs of activeCekRes.data) {
      const amt = Number(cs.kalan_tutar || cs.tutar || 0)
      acikCekTutar = Math.round((acikCekTutar + amt) * 100) / 100
      acikCekSayisi += 1
    }
  }

  const updates: Record<string, unknown> = {
    aktif_borc: aktifBorc,
    aktif_alacak: aktifAlacak,
    aktif_bakiye: aktifBakiye,
    vadesi_gecmis_tutar: aging.vadesiGecmisToplam,
    en_eski_acik_vade: aging.enEskiVade,
    hareket_sayisi: activeHrRes.data.length,
    toplam_satis_tl: Math.round(toplamSatis * 100) / 100,
    toplam_alis_tl: Math.round(toplamAlis * 100) / 100,
    fatura_sayisi: allFatRes.data.length,
    son_fatura_tarihi: sonFatura,
    son_islem_tarihi: sonIslem,
  }
  if (!activeCekRes.error) {
    updates.acik_cek_senet_tutar = acikCekTutar
    updates.acik_cek_senet_sayisi = acikCekSayisi
  }

  const { data: updated } = await db
    .from('cari_hesaplar')
    .update(updates)
    .eq('sirket_kodu', sirketKodu)
    .eq('cari_kodu', cariKodu)
    .select('*')
    .single()

  return (updated as CariHesapRow) || ({ ...cari, ...updates } as CariHesapRow)
}
