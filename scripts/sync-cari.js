/**
 * Akdağ Elektronik — Salt-Okunur Cari & Ürün Geçmişi Senkronizasyon Ajanı
 *
 * GÜVENLİK:
 * - Kaynak Firebird veritabanında YALNIZCA SELECT sorguları çalışır.
 * - Ana sunucuda (192.168.1.99) HİÇBİR kayıt değiştirilmez, eklenmez veya silinmez.
 *
 * Kullanım:
 *   node scripts/sync-cari.js --dry-run                 # Bağlantı & hesap doğrulama (Supabase'e yazmaz)
 *   node scripts/sync-cari.js --active-only             # Sadece aktif yıl (2026) — hızlı otomatik görev
 *   node scripts/sync-cari.js --full                    # Tüm yıllar (2022–2026)
 *   node scripts/sync-cari.js --company=22 --active-only
 */

const fs = require('fs')
const path = require('path')
const Firebird = require('node-firebird')
const { createClient } = require('@supabase/supabase-js')
const localEnvPath = path.resolve(__dirname, '.env.local')
const parentEnvPath = path.resolve(__dirname, '../.env.local')
require('dotenv').config({ path: fs.existsSync(localEnvPath) ? localEnvPath : parentEnvPath })

const args = process.argv.slice(2)
const DRY_RUN = args.includes('--dry-run')
const ACTIVE_ONLY = args.includes('--active-only')
const FULL = args.includes('--full')
const companyArg = args.find((a) => a.startsWith('--company='))?.split('=')[1]?.trim() || ''

const FB_HOST = process.env.CARI_SYNC_HOST || '192.168.1.99'
const FB_PORT = Number(process.env.CARI_SYNC_PORT || 3050)
const FB_USER = process.env.CARI_SYNC_USER || 'SYSDBA'
const FB_PASSWORD = process.env.CARI_SYNC_PASSWORD || ''
const FB_BASE_PATH = (process.env.CARI_SYNC_BASE_PATH || 'C:\\Akinsoft\\Wolvox8\\Database_FB').replace(/\\+$/, '')
const ACTIVE_YEAR = Number(process.env.CARI_SYNC_ACTIVE_YEAR || 2026)

const ALL_YEARS = (process.env.CARI_SYNC_YEARS || '2022,2023,2024,2025,2026')
  .split(',')
  .map((y) => Number(y.trim()))
  .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
  .sort((a, b) => a - b)

const COMPANY_CONFIG = {
  '22': {
    label: 'Akdağ Elektronik',
    activeYear: Number(process.env.CARI_SYNC_ACTIVE_YEAR || 2026),
    allYears: [2022, 2023, 2024, 2025, 2026],
    activeSync: true,
  },
  AKDAGR: {
    label: 'Akdağ Resmi',
    activeYear: Number(process.env.CARI_SYNC_ACTIVE_YEAR || 2026),
    allYears: [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
    activeSync: true,
  },
  AKDAG2013: {
    label: 'Akdağ Arşiv (2017–2021)',
    activeYear: 2021,
    allYears: [2017, 2018, 2019, 2020, 2021],
    activeSync: false,
  },
}

const DEFAULT_FULL_COMPANIES = ['22', 'AKDAGR', 'AKDAG2013']
const DEFAULT_ACTIVE_COMPANIES = Object.keys(COMPANY_CONFIG).filter((k) => COMPANY_CONFIG[k].activeSync)

const TARGET_COMPANIES =
  companyArg && companyArg.toLowerCase() !== 'all'
    ? companyArg.split(',').map((s) => s.trim()).filter(Boolean)
    : ACTIVE_ONLY
      ? DEFAULT_ACTIVE_COMPANIES
      : DEFAULT_FULL_COMPANIES

const COMPANY_LABELS = Object.fromEntries(
  Object.entries(COMPANY_CONFIG).map(([k, v]) => [k, v.label])
)

const BATCH_SIZE = 200

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const supabase =
  !DRY_RUN && supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : null

function cleanStr(val) {
  if (val === null || val === undefined) return null
  const s = String(val).replace(/\s+/g, ' ').trim()
  return s.length > 0 ? s : null
}

function toNum(val) {
  const n = Number(val)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

function toQty(val) {
  const n = Number(val)
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0
}

function toIsoDate(val) {
  if (!val) return null
  const d = val instanceof Date ? val : new Date(val)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

function normalizeCurrency(val, fallback = 'TRY') {
  const s = cleanStr(val)?.toUpperCase()
  if (!s) return fallback
  if (s === '€' || s === 'EUR' || s === 'EURO') return 'EUR'
  if (s === '$' || s === 'USD' || s === 'US$' || s === 'DOLAR') return 'USD'
  if (s === '₺' || s === 'TL' || s === 'TRY' || s === 'YTL') return 'TRY'
  return fallback
}

function extractFaturaBlkodu(entegrasyon) {
  if (!entegrasyon) return null
  const m = String(entegrasyon).trim().match(/^(?:FTO|FTK|FTI|FT)_(\d+)$/i)
  if (!m) return null
  const n = Number(m[1])
  return Number.isInteger(n) && n > 0 ? n : null
}

function mapFaturaTuru(faturaDurumu) {
  switch (Number(faturaDurumu)) {
    case 1:
      return 'Satış Faturası'
    case 2:
      return 'Satış İade Faturası'
    case 3:
      return 'Alış İade Faturası'
    case 5:
      return 'Alış Faturası'
    case 6:
      return 'Satış İade / İptal'
    case 7:
      return 'Fiyat Farkı'
    case 8:
      return 'Müstahsil Makbuzu'
    default:
      return 'Fatura'
  }
}

function mapIslemTuru(kod, entegrasyon, borc, alacak) {
  const ent = String(entegrasyon || '').trim().toUpperCase()
  switch (Number(kod)) {
    case 1:
      return 'Devir'
    case 3:
      if (ent.startsWith('FTK')) return 'Nakit Fatura Tahsilatı'
      return alacak >= borc ? 'Nakit Tahsilat' : 'Nakit Ödeme'
    case 4:
      if (ent.startsWith('FTK')) return 'Banka Fatura Tahsilatı'
      return alacak >= borc ? 'Banka / Havale Tahsilatı' : 'Banka / Havale Ödeme'
    case 6:
      return 'Kredi Kartı / POS'
    case 7:
      return alacak >= borc ? 'Müşteri Çeki (Alınan)' : 'Çek İade / Ödeme'
    case 8:
      return alacak >= borc ? 'Müşteri Senedi (Alınan)' : 'Verilen Senet'
    case 9:
      return borc >= alacak ? 'Satış Faturası' : 'Alış Faturası'
    case 12:
      return 'Virman / Mahsup'
    case 13:
      return borc >= alacak ? 'Borç Dekontu' : 'Alacak Dekontu'
    default:
      return borc > alacak ? 'Borç Hareketi' : alacak > borc ? 'Alacak Hareketi' : 'Cari Hareket'
  }
}

function mapCekTuru(kod) {
  switch (Number(kod)) {
    case 1:
      return { label: 'Müşteri Çeki', yon: 'alinan' }
    case 2:
      return { label: 'Kendi Çekimiz', yon: 'verilen' }
    case 3:
      return { label: 'Müşteri Senedi', yon: 'alinan' }
    case 4:
      return { label: 'Verilen Senet', yon: 'verilen' }
    default:
      return { label: 'Çek / Senet', yon: 'alinan' }
  }
}

function mapCekDurumu(durumKodu, kalanTutar, odenenTutar) {
  const code = Number(durumKodu)
  let label = 'Bilinmiyor'
  switch (code) {
    case 11: label = 'Portföyde (Açık)'; break
    case 12: label = 'Ciro Edildi'; break
    case 13: label = 'Tahsil Edildi'; break
    case 14: label = 'Bankaya / Ciroya Verildi'; break
    case 15: label = 'İade / İptal'; break
    case 21: label = 'Açık (Ödenecek)'; break
    case 22: label = 'Ödendi'; break
    case 23: label = 'İade / Kapandı'; break
    case 31: label = 'Portföyde (Açık)'; break
    case 32: label = 'Tahsil Edildi'; break
    case 33: label = 'Ciro Edildi'; break
    case 41: label = 'Açık (Ödenecek)'; break
    case 42: label = 'Ödendi'; break
    case 43: label = 'Kapandı / İade'; break
    case 44: label = 'İptal / Değiştirildi'; break
    default: label = Number(kalanTutar) > 0.01 ? 'Açık' : 'Kapandı'; break
  }
  const acik_mi =
    Number(kalanTutar || 0) > 0.01 ||
    ([11, 21, 31, 41].includes(code) && Number(odenenTutar || 0) < 0.01)
  return { label, acik_mi }
}

function toIstanbulDayInfo(date) {
  const IST_OFFSET_MS = 3 * 60 * 60 * 1000
  const shifted = new Date(date.getTime() + IST_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = shifted.getUTCMonth()
  const d = shifted.getUTCDate()
  return {
    dayMs: Date.UTC(y, m, d),
    isoDate: `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  }
}

function computeOverdueFifo(movements, referenceDate = new Date()) {
  let totalBorc = 0
  let totalAlacak = 0
  for (const m of movements) {
    totalBorc += Number(m.borc) || 0
    totalAlacak += Number(m.alacak) || 0
  }
  const netOpen = Math.round((totalBorc - totalAlacak) * 100) / 100
  if (netOpen <= 0.01) return { vadesi_gecmis_tutar: 0, en_eski_acik_vade: null }

  const debitsAsc = movements
    .filter((m) => (Number(m.borc) || 0) > 0.005)
    .sort((a, b) => {
      const da = new Date(a.vade_tarihi || a.tarih).getTime()
      const db = new Date(b.vade_tarihi || b.tarih).getTime()
      if (da !== db) return da - db
      if (Boolean(a.devir_mi) !== Boolean(b.devir_mi)) return a.devir_mi ? -1 : 1
      return (a.kaynak_blkodu || 0) - (b.kaynak_blkodu || 0)
    })

  const refDayMs = toIstanbulDayInfo(referenceDate).dayMs
  let creditPool = Math.round(totalAlacak * 100) / 100
  let overdue = 0
  let oldestDue = null

  for (const d of debitsAsc) {
    let amt = Math.round((Number(d.borc) || 0) * 100) / 100
    if (creditPool > 0) {
      const offset = Math.min(amt, creditPool)
      amt = Math.round((amt - offset) * 100) / 100
      creditPool = Math.round((creditPool - offset) * 100) / 100
    }
    if (amt <= 0.005) continue

    const dueObj = new Date(d.vade_tarihi || d.tarih)
    if (Number.isNaN(dueObj.getTime())) continue
    const { dayMs: dueDayMs, isoDate: dueIso } = toIstanbulDayInfo(dueObj)
    if (!oldestDue || dueIso < oldestDue) oldestDue = dueIso

    if (refDayMs > dueDayMs) {
      overdue += amt
    }
  }

  return {
    vadesi_gecmis_tutar: Math.round(overdue * 100) / 100,
    en_eski_acik_vade: oldestDue,
  }
}

function attachFirebird(dbPath) {
  return new Promise((resolve, reject) => {
    Firebird.attach(
      {
        host: FB_HOST,
        port: FB_PORT,
        database: dbPath,
        user: FB_USER,
        password: FB_PASSWORD,
        lowercase_keys: false,
        role: null,
        pageSize: 4096,
      },
      (err, db) => (err ? reject(err) : resolve(db))
    )
  })
}

function queryFirebird(db, sql) {
  return new Promise((resolve, reject) => {
    db.query(sql, (err, rows) => (err ? reject(err) : resolve(rows || [])))
  })
}

function detachFirebird(db) {
  return new Promise((resolve) => {
    try {
      db.detach(() => resolve())
    } catch {
      resolve()
    }
  })
}

function isMissingTableError(err) {
  const msg = String(err?.message || err || '')
  return (
    err?.code === 'PGRST205' ||
    err?.code === '42P01' ||
    msg.includes('cari_hesaplar') && msg.includes('schema cache') ||
    msg.includes('does not exist')
  )
}

async function upsertInBatches(table, rows, onConflict) {
  if (!rows.length) return
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE)
    const { error } = await supabase.from(table).upsert(batch, { onConflict })
    if (error) throw error
  }
}

async function fetchAllSupabase(buildQuery, pageSize = 1000, maxPages = 200) {
  const all = []
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize
    const to = from + pageSize - 1
    const { data, error } = await buildQuery(from, to)
    if (error) throw error
    const rows = data || []
    all.push(...rows)
    if (rows.length < pageSize) break
  }
  return all
}

async function cleanupDeletedRows(table, companyCode, year, validBlkoduSet) {
  // Yalnızca Wolvox kaynaklı (kaynak_blkodu > 0) silinmiş/iptal edilmiş kayıtları temizle.
  // Web'den oluşturulan teklif/manuel kayıtlar (kaynak_blkodu < 0) ASLA silinmez!
  const existing = await fetchAllSupabase((from, to) =>
    supabase
      .from(table)
      .select('id, kaynak_blkodu')
      .eq('sirket_kodu', companyCode)
      .eq('yil', year)
      .gt('kaynak_blkodu', 0)
      .order('id', { ascending: true })
      .range(from, to)
  )

  const staleIds = existing
    .filter((r) => !validBlkoduSet.has(Number(r.kaynak_blkodu)))
    .map((r) => r.id)

  for (let i = 0; i < staleIds.length; i += BATCH_SIZE) {
    const batch = staleIds.slice(i, i + BATCH_SIZE)
    const { error: delErr } = await supabase.from(table).delete().in('id', batch)
    if (delErr) throw delErr
  }
  return staleIds.length
}

async function syncCompany(companyCode) {
  const startedAt = Date.now()
  const cfg = COMPANY_CONFIG[companyCode] || {
    label: companyCode,
    activeYear: ACTIVE_YEAR,
    allYears: ALL_YEARS,
    activeSync: true,
  }
  const companyName = cfg.label
  const companyActiveYear = cfg.activeYear
  const companyYears = ACTIVE_ONLY ? [companyActiveYear] : FULL || DRY_RUN ? cfg.allYears : [companyActiveYear]

  console.log(`\n══════════════════════════════════════════════════`)
  console.log(`▶ Şirket: ${companyName} (${companyCode}) | Yıllar: ${companyYears.join(', ')} | AktifYıl: ${companyActiveYear} | Mod: ${DRY_RUN ? 'DRY-RUN (Sadece Okuma)' : 'CANLI SENKRON'}`)
  console.log(`══════════════════════════════════════════════════`)

  if (!DRY_RUN && supabase) {
    const { error: initErr } = await supabase.from('cari_senkron_durumu').upsert(
      {
        sirket_kodu: companyCode,
        sirket_adi: companyName,
        aktif_yil: companyActiveYear,
        son_durum: 'calisiyor',
        son_mesaj: 'Senkronizasyon devam ediyor...',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'sirket_kodu' }
    )
    if (initErr) {
      if (isMissingTableError(initErr)) {
        console.error('\n[HATA] Supabase tabloları henüz oluşturulmamış!')
        console.error('Lütfen Supabase SQL Editor içinde "cari-programi-migration.sql" dosyasını çalıştırın ve tekrar deneyin.')
        process.exit(3)
      }
      throw initErr
    }
  }

  // Tüm yıllardan cari kartları ve toplam özetleri birleştir
  const cariMap = new Map() // cari_kodu -> merged record
  const activeStats = new Map() // cari_kodu -> { borc, alacak, hareket_sayisi }
  const activeMovementsByCari = new Map() // cari_kodu -> hareketler (FIFO vadesi geçmiş hesabı için)
  const activeCekByCari = new Map() // cari_kodu -> { tutar, sayisi }
  const lifetimeStats = new Map() // cari_kodu -> { satis, alis, fatura_sayisi, son_fatura, son_islem }

  let totalHareket = 0
  let totalFatura = 0
  let totalKalem = 0
  let totalCekSenet = 0
  let syncedActiveYearOk = false

  for (const year of companyYears) {
    const dbPath = `${FB_BASE_PATH}\\${companyCode}\\${year}\\WOLVOX.FDB`
    let db = null
    try {
      db = await attachFirebird(dbPath)
    } catch (err) {
      console.log(`  - ${year}: Veritabanı açılamadı (atlandı): ${err.message || err}`)
      continue
    }

    try {
      // 1) CARI (Firma & Kişi Kartları) — Salt SELECT
      const cariRows = await queryFirebird(
        db,
        `SELECT BLKODU, CARIKODU, TICARI_UNVANI, ADI, SOYADI, ADI_SOYADI,
                GRUBU, ARA_GRUBU, ALT_GRUBU, OZEL_KODU1,
                TEL1, TEL2, CEP_TEL, E_MAIL,
                VERGI_DAIRESI, VERGI_NO, TC_KIMLIK_NO,
                ILI_1, ILCESI_1, ADRESI_1,
                DOVIZ_BIRIMI, AKTIF, SILINDI,
                RISKLI_MUSTERI, RISK_NOTU, UYARI_METNI, KAYIT_TARIHI,
                KREDI_LIMIT_UYARI, VADE_GUN, ISKONTO_ORAN, BANKA_ADI_1, BANKA_1_IBAN
         FROM CARI
         WHERE SILINDI = 0 OR SILINDI IS NULL`
      )

      const blkoduToCariKodu = new Map()
      for (const r of cariRows) {
        const blkodu = Number(r.BLKODU)
        const cariKodu = cleanStr(r.CARIKODU) || `BL_${blkodu}`
        blkoduToCariKodu.set(blkodu, cariKodu)

        const ticari = cleanStr(r.TICARI_UNVANI)
        const adSoyad = cleanStr(r.ADI_SOYADI) || [cleanStr(r.ADI), cleanStr(r.SOYADI)].filter(Boolean).join(' ')
        const unvan = ticari || adSoyad || cariKodu
        const yetkili = ticari && adSoyad && adSoyad !== ticari ? adSoyad : null

        const prev = cariMap.get(cariKodu)
        // Daha yeni yıldaki kart bilgisi önceliklidir
        if (!prev || year >= prev._year) {
          cariMap.set(cariKodu, {
            _year: year,
            sirket_kodu: companyCode,
            sirket_adi: companyName,
            cari_kodu: cariKodu,
            unvan,
            yetkili: yetkili || prev?.yetkili || null,
            grubu: cleanStr(r.GRUBU) || prev?.grubu || null,
            ara_grubu: cleanStr(r.ARA_GRUBU) || prev?.ara_grubu || null,
            alt_grubu: cleanStr(r.ALT_GRUBU) || prev?.alt_grubu || null,
            ozel_kod: cleanStr(r.OZEL_KODU1) || prev?.ozel_kod || null,
            telefon1: cleanStr(r.TEL1) || prev?.telefon1 || null,
            telefon2: cleanStr(r.TEL2) || prev?.telefon2 || null,
            cep_telefonu: cleanStr(r.CEP_TEL) || prev?.cep_telefonu || null,
            email: cleanStr(r.E_MAIL) || prev?.email || null,
            vergi_dairesi: cleanStr(r.VERGI_DAIRESI) || prev?.vergi_dairesi || null,
            vergi_no: cleanStr(r.VERGI_NO) || prev?.vergi_no || null,
            tc_kimlik_no: cleanStr(r.TC_KIMLIK_NO) || prev?.tc_kimlik_no || null,
            il: cleanStr(r.ILI_1) || prev?.il || null,
            ilce: cleanStr(r.ILCESI_1) || prev?.ilce || null,
            adres: cleanStr(r.ADRESI_1) || prev?.adres || null,
            para_birimi: normalizeCurrency(r.DOVIZ_BIRIMI, 'TRY'),
            aktif: r.AKTIF === null || r.AKTIF === undefined ? true : Number(r.AKTIF) !== 0,
            riskli: Number(r.RISKLI_MUSTERI || 0) === 1,
            risk_notu: cleanStr(r.RISK_NOTU) || prev?.risk_notu || null,
            uyari_metni: cleanStr(r.UYARI_METNI) || prev?.uyari_metni || null,
            kayit_tarihi: toIsoDate(r.KAYIT_TARIHI) || prev?.kayit_tarihi || null,
            kredi_limiti: toNum(r.KREDI_LIMIT_UYARI) || prev?.kredi_limiti || 0,
            vade_gun: Math.max(0, Math.round(Number(r.VADE_GUN || 0))) || prev?.vade_gun || 0,
            sabit_iskonto: toNum(r.ISKONTO_ORAN) || prev?.sabit_iskonto || 0,
            banka_adi: cleanStr(r.BANKA_ADI_1) || prev?.banka_adi || null,
            iban: cleanStr(r.BANKA_1_IBAN) || prev?.iban || null,
          })
        }
      }

      // 2) CARIHR (Hesap Ekstresi Hareketleri) — Salt SELECT
      const hrRows = await queryFirebird(
        db,
        `SELECT BLKODU, BLCRKODU, TARIHI, VADESI, EVRAK_NO, ISLEM_TURU,
                ACIKLAMA, KASA_ADI, BANKA_ADI,
                KPB_BTUT, KPB_ATUT, DVZ_BTUT, DVZ_ATUT,
                DOVIZ_BIRIMI, DOVIZ_SATIS, ENTEGRASYON
         FROM CARIHR
         WHERE SILINDI = 0 OR SILINDI IS NULL`
      )

      const hareketPayloads = []
      const validHrIds = new Set()
      for (const h of hrRows) {
        const blkodu = Number(h.BLKODU)
        const cariKodu = blkoduToCariKodu.get(Number(h.BLCRKODU))
        if (!cariKodu) continue

        const tarih = toIsoDate(h.TARIHI)
        if (!tarih) continue

        const borc = toNum(h.KPB_BTUT)
        const alacak = toNum(h.KPB_ATUT)
        const ent = cleanStr(h.ENTEGRASYON)
        const turKodu = h.ISLEM_TURU !== null && h.ISLEM_TURU !== undefined ? Number(h.ISLEM_TURU) : null
        const kanal = cleanStr(h.BANKA_ADI) || cleanStr(h.KASA_ADI) || null

        validHrIds.add(blkodu)
        hareketPayloads.push({
          sirket_kodu: companyCode,
          yil: year,
          kaynak_blkodu: blkodu,
          cari_kodu: cariKodu,
          tarih,
          vade_tarihi: toIsoDate(h.VADESI),
          evrak_no: cleanStr(h.EVRAK_NO),
          islem_turu_kodu: turKodu,
          islem_turu: mapIslemTuru(turKodu, ent, borc, alacak),
          aciklama: cleanStr(h.ACIKLAMA),
          odeme_kanali: kanal,
          borc,
          alacak,
          doviz_borc: toNum(h.DVZ_BTUT),
          doviz_alacak: toNum(h.DVZ_ATUT),
          doviz_birimi: normalizeCurrency(h.DOVIZ_BIRIMI, 'TRY'),
          doviz_kuru: h.DOVIZ_SATIS ? Number(h.DOVIZ_SATIS) : null,
          entegrasyon: ent,
          fatura_blkodu: extractFaturaBlkodu(ent),
          devir_mi: turKodu === 1,
          kaynak: 'wolvox',
        })

        // Lifetime son işlem tarihi
        const lStat = lifetimeStats.get(cariKodu) || { satis: 0, alis: 0, fatura_sayisi: 0, son_fatura: null, son_islem: null }
        if (!lStat.son_islem || tarih > lStat.son_islem) lStat.son_islem = tarih
        lifetimeStats.set(cariKodu, lStat)

        // Aktif yıl kesin bakiye hesabı (Devir çift sayımını önler!)
        if (year === companyActiveYear) {
          const aStat = activeStats.get(cariKodu) || { borc: 0, alacak: 0, hareket_sayisi: 0 }
          aStat.borc = Math.round((aStat.borc + borc) * 100) / 100
          aStat.alacak = Math.round((aStat.alacak + alacak) * 100) / 100
          aStat.hareket_sayisi += 1
          activeStats.set(cariKodu, aStat)

          const list = activeMovementsByCari.get(cariKodu) || []
          list.push({
            tarih,
            vade_tarihi: toIsoDate(h.VADESI),
            borc,
            alacak,
            devir_mi: turKodu === 1,
            kaynak_blkodu: blkodu,
          })
          activeMovementsByCari.set(cariKodu, list)
        }
      }

      if (year === companyActiveYear) syncedActiveYearOk = true

      // 3) FATURA (Aktif Alış / Satış Belgeleri) — Salt SELECT
      const fatRows = await queryFirebird(
        db,
        `SELECT BLKODU, BLCRKODU, CARIKODU, FATURA_NO, TARIHI, VADESI, FATURA_DURUMU,
                TOPLAM_ALT_KPB, TOPLAM_ISK_KPB, TOPLAM_KDV_KPB, TOPLAM_GENEL_KPB,
                TOPLAM_GENEL_DVZ, DOVIZ_BIRIMI, ACIKLAMA
         FROM FATURA
         WHERE (SILINDI = 0 OR SILINDI IS NULL)
           AND (IPTAL = 0 OR IPTAL IS NULL)`
      )

      const faturaMetaMap = new Map()
      const faturaPayloads = []
      const validFatIds = new Set()
      for (const f of fatRows) {
        const blkodu = Number(f.BLKODU)
        const cariKodu = blkoduToCariKodu.get(Number(f.BLCRKODU)) || cleanStr(f.CARIKODU)
        if (!cariKodu) continue
        const tarih = toIsoDate(f.TARIHI)
        if (!tarih) continue

        const durumKodu = f.FATURA_DURUMU !== null && f.FATURA_DURUMU !== undefined ? Number(f.FATURA_DURUMU) : null
        const faturaTuru = mapFaturaTuru(durumKodu)
        const faturaNo = cleanStr(f.FATURA_NO)
        const genelToplam = toNum(f.TOPLAM_GENEL_KPB)

        validFatIds.add(blkodu)
        faturaMetaMap.set(blkodu, { cariKodu, faturaNo, faturaTuru, tarih })
        faturaPayloads.push({
          sirket_kodu: companyCode,
          yil: year,
          kaynak_blkodu: blkodu,
          cari_kodu: cariKodu,
          fatura_no: faturaNo,
          tarih,
          vade_tarihi: toIsoDate(f.VADESI),
          fatura_durumu_kodu: durumKodu,
          fatura_turu: faturaTuru,
          ara_toplam: toNum(f.TOPLAM_ALT_KPB),
          iskonto_toplam: toNum(f.TOPLAM_ISK_KPB),
          kdv_toplam: toNum(f.TOPLAM_KDV_KPB),
          genel_toplam: genelToplam,
          doviz_toplam: toNum(f.TOPLAM_GENEL_DVZ),
          doviz_birimi: normalizeCurrency(f.DOVIZ_BIRIMI, 'TRY'),
          aciklama: cleanStr(f.ACIKLAMA),
          kaynak: 'wolvox',
        })

        const lStat = lifetimeStats.get(cariKodu) || { satis: 0, alis: 0, fatura_sayisi: 0, son_fatura: null, son_islem: null }
        lStat.fatura_sayisi += 1
        if (durumKodu === 1) lStat.satis = Math.round((lStat.satis + genelToplam) * 100) / 100
        if (durumKodu === 5) lStat.alis = Math.round((lStat.alis + genelToplam) * 100) / 100
        if (!lStat.son_fatura || tarih > lStat.son_fatura) lStat.son_fatura = tarih
        if (!lStat.son_islem || tarih > lStat.son_islem) lStat.son_islem = tarih
        lifetimeStats.set(cariKodu, lStat)
      }

      // 4) FATURAHR (Alınan / Satılan Tüm Ürün Satırları) — Salt SELECT
      const kalemRows = await queryFirebird(
        db,
        `SELECT H.BLKODU, H.BLFTKODU, H.STOKKODU, H.STOK_ADI, H.MIKTARI, H.BIRIMI,
                H.KPB_FIYATI, H.KPB_TOPLAM_TUTAR, H.KPB_KDVLI_TUTAR,
                H.DVZ_FIYATI, H.DVZ_TOPLAM_TUTAR, H.DOVIZ_BIRIMI,
                H.KDV_ORANI, H.ISK_ORAN_1
         FROM FATURAHR H
         INNER JOIN FATURA F ON F.BLKODU = H.BLFTKODU
         WHERE (F.SILINDI = 0 OR F.SILINDI IS NULL)
           AND (F.IPTAL = 0 OR F.IPTAL IS NULL)`
      )

      const kalemPayloads = []
      const validKalemIds = new Set()
      for (const k of kalemRows) {
        const blkodu = Number(k.BLKODU)
        const fatBlkodu = Number(k.BLFTKODU)
        const meta = faturaMetaMap.get(fatBlkodu)
        if (!meta) continue

        const urunAdi = cleanStr(k.STOK_ADI) || cleanStr(k.STOKKODU) || 'Ürün / Hizmet'
        validKalemIds.add(blkodu)
        kalemPayloads.push({
          sirket_kodu: companyCode,
          yil: year,
          kaynak_blkodu: blkodu,
          fatura_blkodu: fatBlkodu,
          cari_kodu: meta.cariKodu,
          fatura_no: meta.faturaNo,
          fatura_turu: meta.faturaTuru,
          tarih: meta.tarih,
          stok_kodu: cleanStr(k.STOKKODU),
          urun_adi: urunAdi,
          miktar: toQty(k.MIKTARI),
          birim: cleanStr(k.BIRIMI),
          birim_fiyat_tl: toNum(k.KPB_FIYATI),
          toplam_tl: toNum(k.KPB_TOPLAM_TUTAR),
          kdvli_toplam_tl: toNum(k.KPB_KDVLI_TUTAR || k.KPB_TOPLAM_TUTAR),
          birim_fiyat_doviz: toNum(k.DVZ_FIYATI),
          toplam_doviz: toNum(k.DVZ_TOPLAM_TUTAR),
          doviz_birimi: normalizeCurrency(k.DOVIZ_BIRIMI, 'TRY'),
          kdv_orani: toNum(k.KDV_ORANI),
          iskonto_orani: toNum(k.ISK_ORAN_1),
          kaynak: 'wolvox',
        })
      }

      // 5) CEK_SENET (Çek & Senet Kayıtları) — Salt SELECT
      const cekRows = await queryFirebird(
        db,
        `SELECT BLKODU, EVRAK_TURU, EVRAK_DURUMU, TARIHI, VADESI, ODEME_TARIHI,
                BANKA_ADI, BANKA_SUBESI, KASA_ADI, EVRAK_NO,
                KPB_TUTARI, DOVIZ_TUTARI, DOVIZ_BIRIMI,
                ODKS_UNVANI, ODKS_ADI, ODKS_SOYADI, NOT1, NOT2,
                BLCRKODU, PROTESTO_OLDU, ODENEN_TUTAR, KALAN_TUTAR
         FROM CEK_SENET
         WHERE SILINDI = 0 OR SILINDI IS NULL`
      )

      const cekPayloads = []
      const validCekIds = new Set()
      for (const cs of cekRows) {
        const blkodu = Number(cs.BLKODU)
        const cariKodu = blkoduToCariKodu.get(Number(cs.BLCRKODU))
        if (!cariKodu) continue

        const tur = mapCekTuru(cs.EVRAK_TURU)
        const tutar = toNum(cs.KPB_TUTARI)
        const odenen = toNum(cs.ODENEN_TUTAR)
        const kalanRaw = toNum(cs.KALAN_TUTAR)
        const durum = mapCekDurumu(cs.EVRAK_DURUMU, kalanRaw, odenen)
        const effectiveKalan = durum.acik_mi ? (kalanRaw > 0.01 ? kalanRaw : Math.max(0, toNum(tutar - odenen))) : 0

        const borcluUnvan =
          cleanStr(cs.ODKS_UNVANI) ||
          [cleanStr(cs.ODKS_ADI), cleanStr(cs.ODKS_SOYADI)].filter(Boolean).join(' ') ||
          null
        const notlar = [cleanStr(cs.NOT1), cleanStr(cs.NOT2)].filter(Boolean).join(' | ') || null

        validCekIds.add(blkodu)
        cekPayloads.push({
          sirket_kodu: companyCode,
          yil: year,
          kaynak_blkodu: blkodu,
          cari_kodu: cariKodu,
          evrak_no: cleanStr(cs.EVRAK_NO),
          evrak_turu_kodu: cs.EVRAK_TURU !== null && cs.EVRAK_TURU !== undefined ? Number(cs.EVRAK_TURU) : null,
          evrak_turu: tur.label,
          yon: tur.yon,
          evrak_durumu_kodu: cs.EVRAK_DURUMU !== null && cs.EVRAK_DURUMU !== undefined ? Number(cs.EVRAK_DURUMU) : null,
          evrak_durumu: durum.label,
          acik_mi: durum.acik_mi,
          tarih: toIsoDate(cs.TARIHI),
          vade_tarihi: toIsoDate(cs.VADESI),
          odeme_tarihi: toIsoDate(cs.ODEME_TARIHI),
          tutar,
          odenen_tutar: odenen,
          kalan_tutar: effectiveKalan,
          doviz_tutari: toNum(cs.DOVIZ_TUTARI),
          doviz_birimi: normalizeCurrency(cs.DOVIZ_BIRIMI, 'TRY'),
          banka_adi: cleanStr(cs.BANKA_ADI),
          banka_subesi: cleanStr(cs.BANKA_SUBESI),
          kasa_adi: cleanStr(cs.KASA_ADI),
          borclu_unvan: borcluUnvan,
          notlar,
          protesto_oldu: Number(cs.PROTESTO_OLDU || 0) === 1,
        })

        if (year === companyActiveYear && durum.acik_mi) {
          const prevCek = activeCekByCari.get(cariKodu) || { tutar: 0, sayisi: 0 }
          prevCek.tutar = Math.round((prevCek.tutar + (effectiveKalan > 0 ? effectiveKalan : tutar)) * 100) / 100
          prevCek.sayisi += 1
          activeCekByCari.set(cariKodu, prevCek)
        }
      }

      totalHareket += hareketPayloads.length
      totalFatura += faturaPayloads.length
      totalKalem += kalemPayloads.length
      totalCekSenet += cekPayloads.length

      if (DRY_RUN) {
        console.log(
          `  ✓ ${year} [DRY-RUN]: Cari=${cariRows.length} | Hareket=${hareketPayloads.length} | Fatura=${faturaPayloads.length} | ÜrünSatırı=${kalemPayloads.length} | ÇekSenet=${cekPayloads.length}`
        )
      } else {
        await upsertInBatches('cari_ekstre_hareketleri', hareketPayloads, 'sirket_kodu,yil,kaynak_blkodu')
        await upsertInBatches('cari_faturalar', faturaPayloads, 'sirket_kodu,yil,kaynak_blkodu')
        await upsertInBatches('cari_fatura_kalemleri', kalemPayloads, 'sirket_kodu,yil,kaynak_blkodu')
        await upsertInBatches('cari_cek_senet', cekPayloads, 'sirket_kodu,yil,kaynak_blkodu')

        const delHr = await cleanupDeletedRows('cari_ekstre_hareketleri', companyCode, year, validHrIds)
        const delFat = await cleanupDeletedRows('cari_faturalar', companyCode, year, validFatIds)
        const delKal = await cleanupDeletedRows('cari_fatura_kalemleri', companyCode, year, validKalemIds)
        const delCek = await cleanupDeletedRows('cari_cek_senet', companyCode, year, validCekIds)

        console.log(
          `  ✓ ${year}: Hareket=${hareketPayloads.length} (tem:${delHr}) | Fatura=${faturaPayloads.length} (tem:${delFat}) | Ürün=${kalemPayloads.length} (tem:${delKal}) | ÇekSenet=${cekPayloads.length} (tem:${delCek})`
        )
      }
    } finally {
      await detachFirebird(db)
    }
  }

  // Cari kart özetlerini hazırla (ACTIVE_ONLY modunda önceki yılların satış/alış toplamını Supabase'den koru)
  let totalAlacak = 0
  let totalBorc = 0
  let openCount = 0

  // Canlı modda web'den aktarılan teklif/manuel kayıtları (kaynak_blkodu < 0) bakiye hesabına dahil et!
  // Böylece 10 dakikalık Wolvox senkronu web'de girilen tahsilat/teklifleri ASLA sıfırlamaz.
  if (!DRY_RUN && supabase) {
    const webActiveHr = await fetchAllSupabase((from, to) =>
      supabase
        .from('cari_ekstre_hareketleri')
        .select('id, cari_kodu, tarih, vade_tarihi, borc, alacak, devir_mi, kaynak_blkodu')
        .eq('sirket_kodu', companyCode)
        .eq('yil', companyActiveYear)
        .lt('kaynak_blkodu', 0)
        .order('id', { ascending: true })
        .range(from, to)
    )
    for (const h of webActiveHr) {
      const borc = toNum(h.borc)
      const alacak = toNum(h.alacak)
      const aStat = activeStats.get(h.cari_kodu) || { borc: 0, alacak: 0, hareket_sayisi: 0 }
      aStat.borc = Math.round((aStat.borc + borc) * 100) / 100
      aStat.alacak = Math.round((aStat.alacak + alacak) * 100) / 100
      aStat.hareket_sayisi += 1
      activeStats.set(h.cari_kodu, aStat)

      const list = activeMovementsByCari.get(h.cari_kodu) || []
      list.push({
        tarih: h.tarih,
        vade_tarihi: h.vade_tarihi,
        borc,
        alacak,
        devir_mi: Boolean(h.devir_mi),
        kaynak_blkodu: Number(h.kaynak_blkodu),
      })
      activeMovementsByCari.set(h.cari_kodu, list)
    }

    // Web'den girilen açık çek/senetleri (kaynak_blkodu < 0) özetlere dahil et
    const webActiveCek = await fetchAllSupabase((from, to) =>
      supabase
        .from('cari_cek_senet')
        .select('id, cari_kodu, tutar, kalan_tutar')
        .eq('sirket_kodu', companyCode)
        .eq('yil', companyActiveYear)
        .eq('acik_mi', true)
        .lt('kaynak_blkodu', 0)
        .order('id', { ascending: true })
        .range(from, to)
    )
    for (const cs of webActiveCek) {
      const amt = toNum(cs.kalan_tutar || cs.tutar)
      const prevCek = activeCekByCari.get(cs.cari_kodu) || { tutar: 0, sayisi: 0 }
      prevCek.tutar = Math.round((prevCek.tutar + amt) * 100) / 100
      prevCek.sayisi += 1
      activeCekByCari.set(cs.cari_kodu, prevCek)
    }
  }

  if (ACTIVE_ONLY && !DRY_RUN && supabase) {
    // Mevcut cari_hesaplar'daki çok yıllı toplamları (Wolvox + Web dahil) ezmemek için kesin yeniden hesapla
    const allFats = await fetchAllSupabase((from, to) =>
      supabase
        .from('cari_faturalar')
        .select('id, cari_kodu, fatura_durumu_kodu, genel_toplam, tarih')
        .eq('sirket_kodu', companyCode)
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (allFats.length > 0) {
      lifetimeStats.clear()
      for (const f of allFats) {
        const lStat = lifetimeStats.get(f.cari_kodu) || { satis: 0, alis: 0, fatura_sayisi: 0, son_fatura: null, son_islem: null }
        lStat.fatura_sayisi += 1
        if (Number(f.fatura_durumu_kodu) === 1) lStat.satis = Math.round((lStat.satis + Number(f.genel_toplam || 0)) * 100) / 100
        if (Number(f.fatura_durumu_kodu) === 5) lStat.alis = Math.round((lStat.alis + Number(f.genel_toplam || 0)) * 100) / 100
        if (!lStat.son_fatura || f.tarih > lStat.son_fatura) lStat.son_fatura = f.tarih
        if (!lStat.son_islem || f.tarih > lStat.son_islem) lStat.son_islem = f.tarih
        lifetimeStats.set(f.cari_kodu, lStat)
      }
      // Aktif yıldaki hareket tarihlerini (Wolvox + Web) son işlem tarihine yansıt
      const activeDates = await fetchAllSupabase((from, to) =>
        supabase
          .from('cari_ekstre_hareketleri')
          .select('id, cari_kodu, tarih')
          .eq('sirket_kodu', companyCode)
          .eq('yil', companyActiveYear)
          .order('id', { ascending: true })
          .range(from, to)
      )
      for (const d of activeDates) {
        const lStat = lifetimeStats.get(d.cari_kodu) || { satis: 0, alis: 0, fatura_sayisi: 0, son_fatura: null, son_islem: null }
        if (!lStat.son_islem || d.tarih > lStat.son_islem) lStat.son_islem = d.tarih
        lifetimeStats.set(d.cari_kodu, lStat)
      }
    }
  } else if (!DRY_RUN && supabase) {
    // FULL modda web faturalarını da ömür boyu özetlere dahil et
    const webFats = await fetchAllSupabase((from, to) =>
      supabase
        .from('cari_faturalar')
        .select('id, cari_kodu, fatura_durumu_kodu, genel_toplam, tarih')
        .eq('sirket_kodu', companyCode)
        .lt('kaynak_blkodu', 0)
        .order('id', { ascending: true })
        .range(from, to)
    )
    for (const f of webFats) {
      const lStat = lifetimeStats.get(f.cari_kodu) || { satis: 0, alis: 0, fatura_sayisi: 0, son_fatura: null, son_islem: null }
      lStat.fatura_sayisi += 1
      if (Number(f.fatura_durumu_kodu) === 1) lStat.satis = Math.round((lStat.satis + Number(f.genel_toplam || 0)) * 100) / 100
      if (Number(f.fatura_durumu_kodu) === 5) lStat.alis = Math.round((lStat.alis + Number(f.genel_toplam || 0)) * 100) / 100
      if (!lStat.son_fatura || f.tarih > lStat.son_fatura) lStat.son_fatura = f.tarih
      if (!lStat.son_islem || f.tarih > lStat.son_islem) lStat.son_islem = f.tarih
      lifetimeStats.set(f.cari_kodu, lStat)
    }
  }

  let totalVadesiGecmis = 0
  let totalAcikCek = 0
  let totalAcikCekSayisi = 0
  const nowDate = new Date()
  const nowIso = nowDate.toISOString()
  const cariPayloads = []
  for (const [cariKodu, c] of cariMap.entries()) {
    const { _year, ...clean } = c
    const aStat = activeStats.get(cariKodu) || { borc: 0, alacak: 0, hareket_sayisi: 0 }
    const lStat = lifetimeStats.get(cariKodu) || { satis: 0, alis: 0, fatura_sayisi: 0, son_fatura: null, son_islem: null }
    const aktifBakiye = Math.round((aStat.borc - aStat.alacak) * 100) / 100
    const overdueInfo = computeOverdueFifo(activeMovementsByCari.get(cariKodu) || [], nowDate)
    const cekInfo = activeCekByCari.get(cariKodu) || { tutar: 0, sayisi: 0 }

    if (aktifBakiye > 0.01) {
      totalAlacak += aktifBakiye
      openCount += 1
    } else if (aktifBakiye < -0.01) {
      totalBorc += Math.abs(aktifBakiye)
      openCount += 1
    }
    totalVadesiGecmis += overdueInfo.vadesi_gecmis_tutar
    totalAcikCek += cekInfo.tutar
    totalAcikCekSayisi += cekInfo.sayisi

    cariPayloads.push({
      ...clean,
      aktif_yil: companyActiveYear,
      aktif_borc: aStat.borc,
      aktif_alacak: aStat.alacak,
      aktif_bakiye: aktifBakiye,
      vadesi_gecmis_tutar: overdueInfo.vadesi_gecmis_tutar,
      en_eski_acik_vade: overdueInfo.en_eski_acik_vade,
      acik_cek_senet_tutar: cekInfo.tutar,
      acik_cek_senet_sayisi: cekInfo.sayisi,
      toplam_satis_tl: lStat.satis,
      toplam_alis_tl: lStat.alis,
      fatura_sayisi: lStat.fatura_sayisi,
      hareket_sayisi: aStat.hareket_sayisi,
      son_islem_tarihi: lStat.son_islem,
      son_fatura_tarihi: lStat.son_fatura,
      kaynak: 'wolvox',
      senkron_tarihi: nowIso,
    })
  }

  const elapsedMs = Date.now() - startedAt
  console.log(
    `  → Özet (${companyName}): Cari=${cariPayloads.length} | Açık=${openCount} | Alacağımız=${totalAlacak.toFixed(2)} TL | Borcumuz=${totalBorc.toFixed(2)} TL | VadesiGeçmiş=${totalVadesiGecmis.toFixed(2)} TL | AçıkÇekSenet=${totalAcikCek.toFixed(2)} TL (${totalAcikCekSayisi} adet) | Süre=${(elapsedMs / 1000).toFixed(1)}sn`
  )

  if (!DRY_RUN && supabase) {
    // Sadece aktif yıl başarıyla okunduysa bakiyeleri güncelle
    if (syncedActiveYearOk) {
      // V4 kolonlarının Supabase'de mevcut olup olmadığını güvenli kontrol et
      const v4Check = await supabase.from('cari_hesaplar').select('kredi_limiti').limit(1)
      const hasV4Cols = !v4Check.error
      const finalPayloads = hasV4Cols
        ? cariPayloads
        : cariPayloads.map(({ kredi_limiti, vade_gun, sabit_iskonto, banka_adi, iban, ...rest }) => rest)
      if (!hasV4Cols) {
        console.log('  ℹ V4 kolonları henüz eklenmedi (cari-programi-v4-migration.sql); temel cari alanlarıyla devam ediliyor.')
      }
      await upsertInBatches('cari_hesaplar', finalPayloads, 'sirket_kodu,cari_kodu')
    }
    await supabase.from('cari_senkron_durumu').upsert(
      {
        sirket_kodu: companyCode,
        sirket_adi: companyName,
        aktif_yil: companyActiveYear,
        son_senkron_tarihi: nowIso,
        son_durum: 'basarili',
        son_mesaj: `${companyYears.length} yıl güncellendi (${companyYears[0]}–${companyYears[companyYears.length - 1]})`,
        cari_sayisi: cariPayloads.length,
        hareket_sayisi: totalHareket,
        fatura_sayisi: totalFatura,
        kalem_sayisi: totalKalem,
        cek_senet_sayisi: totalCekSenet,
        sure_ms: elapsedMs,
        updated_at: nowIso,
      },
      { onConflict: 'sirket_kodu' }
    )
    console.log(`  ✓ Supabase senkronizasyonu tamamlandı.`)
  }
}

async function main() {
  if (!FB_PASSWORD) {
    console.error('[HATA] CARI_SYNC_PASSWORD .env.local içinde tanımlı değil.')
    process.exit(1)
  }

  for (const companyCode of TARGET_COMPANIES) {
    try {
      await syncCompany(companyCode)
    } catch (err) {
      console.error(`[HATA] ${companyCode} senkronizasyonu başarısız:`, err.message || err)
      if (!DRY_RUN && supabase) {
        try {
          await supabase.from('cari_senkron_durumu').upsert(
            {
              sirket_kodu: companyCode,
              sirket_adi: COMPANY_LABELS[companyCode] || companyCode,
              aktif_yil: ACTIVE_YEAR,
              son_durum: 'hata',
              son_mesaj: String(err.message || err).slice(0, 300),
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'sirket_kodu' }
          )
        } catch {}
      }
      process.exitCode = 1
    }
  }
  console.log('\nİşlem tamamlandı.')
}

main()
