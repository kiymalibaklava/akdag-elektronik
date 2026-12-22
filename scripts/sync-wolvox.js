/**
 * Akdağ Elektronik — Salt-Okunur Wolvox Stok Farkı Senkronizasyon Ajanı
 *
 * GÜVENLİK:
 * - Kaynak Firebird veritabanında YALNIZCA salt-okunur SELECT sorguları çalışır.
 * - Ana sunucuda (192.168.1.99) HİÇBİR kayıt değiştirilmez, eklenmez veya silinmez.
 * - Canlı web ürünlerinin (urunler) stoğu veya fiyatı OTOMATİK değiştirilmez.
 *   Yalnızca stok farkı olan veya sitede henüz olmayan ürünler wolvox_taslak onay
 *   kuyruğuna düşer; admin panelden onaylandığında güncellenir.
 *
 * Kullanım:
 *   node scripts/sync-wolvox.js --dry-run
 *   node scripts/sync-wolvox.js
 *   node scripts/sync-wolvox.js --company=22 --year=2026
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
const companyArg = args.find((a) => a.startsWith('--company='))?.split('=')[1]?.trim()
const yearArg = args.find((a) => a.startsWith('--year='))?.split('=')[1]?.trim()

const FB_HOST = process.env.CARI_SYNC_HOST || '192.168.1.99'
const FB_PORT = Number(process.env.CARI_SYNC_PORT || 3050)
const FB_USER = process.env.CARI_SYNC_USER || 'SYSDBA'
const FB_PASSWORD = process.env.CARI_SYNC_PASSWORD || ''
const FB_BASE_PATH = (process.env.CARI_SYNC_BASE_PATH || 'C:\\Akinsoft\\Wolvox8\\Database_FB').replace(/\\+$/, '')
const COMPANY = companyArg || process.env.WOLVOX_STOK_COMPANY || '22'
const YEAR = Number(yearArg || process.env.CARI_SYNC_ACTIVE_YEAR || 2026)

if (!Number.isInteger(YEAR) || YEAR < 2000 || YEAR > 2100) {
  console.error('Geçersiz yıl parametresi:', yearArg)
  process.exit(1)
}

const DATABASE_PATH = `${FB_BASE_PATH}\\${COMPANY}\\${YEAR}\\WOLVOX.FDB`
const BATCH_SIZE = 100
const PAGE_SIZE = 1000

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const supabase =
  !DRY_RUN && supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : supabaseUrl && supabaseKey
      ? createClient(supabaseUrl, supabaseKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        })
      : null

function normalizeCode(val) {
  if (val === null || val === undefined) return ''
  return String(val).trim().toUpperCase()
}

function cleanStr(val) {
  if (val === null || val === undefined) return null
  const s = String(val).replace(/\s+/g, ' ').trim()
  return s.length > 0 ? s : null
}

async function fetchAllUrunler(client) {
  const byCode = new Map()
  if (!client) return byCode

  let from = 0
  while (true) {
    const { data, error } = await client
      .from('urunler')
      .select('id, model_kodu, barkod, stok_adedi')
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)

    if (error) {
      throw new Error(`Supabase urunler okunamadı: ${error.message}`)
    }
    if (!data || data.length === 0) break

    for (const u of data) {
      const entry = {
        id: u.id,
        stok_adedi: Number(u.stok_adedi ?? 0),
      }
      const mk = normalizeCode(u.model_kodu)
      const bk = normalizeCode(u.barkod)
      if (mk && !byCode.has(mk)) byCode.set(mk, entry)
      if (bk && !byCode.has(bk)) byCode.set(bk, entry)
    }

    if (data.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }
  return byCode
}

async function fetchAllTaslak(client) {
  const byCode = new Map()
  if (!client) return byCode

  let from = 0
  while (true) {
    const { data, error } = await client
      .from('wolvox_taslak')
      .select('stok_kodu, stok_miktari, is_processed')
      .order('stok_kodu', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)

    if (error) {
      throw new Error(`Supabase wolvox_taslak okunamadı: ${error.message}`)
    }
    if (!data || data.length === 0) break

    for (const t of data) {
      const key = normalizeCode(t.stok_kodu)
      if (key) {
        byCode.set(key, {
          stok_kodu: t.stok_kodu,
          stok_miktari: Number(t.stok_miktari ?? 0),
          is_processed: Boolean(t.is_processed),
        })
      }
    }

    if (data.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }
  return byCode
}

function queryFirebird(db, sql) {
  return new Promise((resolve, reject) => {
    db.query(sql, (err, result) => {
      if (err) reject(err)
      else resolve(result || [])
    })
  })
}

function attachFirebird(options) {
  return new Promise((resolve, reject) => {
    Firebird.attach(options, (err, db) => {
      if (err) reject(err)
      else resolve(db)
    })
  })
}

function detachFirebird(db) {
  return new Promise((resolve) => {
    if (!db) return resolve()
    db.detach(() => resolve())
  })
}

async function run() {
  const startedAt = Date.now()
  if (!DRY_RUN && (!supabaseUrl || !supabaseKey)) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL veya SUPABASE_SERVICE_ROLE_KEY eksik (.env.local kontrol edin).')
  }
  if (!FB_PASSWORD) {
    throw new Error('CARI_SYNC_PASSWORD eksik (.env.local kontrol edin).')
  }

  console.log('════════════════════════════════════════════════════════════')
  console.log(`▸ Wolvox Stok Farkı Senkronu | Şirket: ${COMPANY} | Yıl: ${YEAR} | Mod: ${DRY_RUN ? 'DRY-RUN' : 'CANLI'}`)
  console.log(`▸ Kaynak: ${FB_HOST}:${FB_PORT} -> ${DATABASE_PATH}`)
  console.log('════════════════════════════════════════════════════════════')

  const options = {
    host: FB_HOST,
    port: FB_PORT,
    database: DATABASE_PATH,
    user: FB_USER,
    password: FB_PASSWORD,
    lowercase_keys: false,
    role: null,
    pageSize: 4096,
  }

  let db = null
  try {
    const [urunMap, taslakMap] = await Promise.all([
      fetchAllUrunler(supabase),
      fetchAllTaslak(supabase),
    ])

    db = await attachFirebird(options)
    console.log('✓ Wolvox Firebird salt-okunur bağlantısı açıldı.')

    // YALNIZCA SELECT — kanıtlanmış mevcut kolonlar + Akıllı 14-gün filtresi
    const sql = `
      SELECT
        S.STOKKODU,
        S.BARKODU,
        S.STOK_ADI,
        S.ACIKLAMA1,
        S.MARKASI,
        S.MODELI,
        S.DOVIZ_BIRIMI,
        (SELECT FIRST 1 FIYATI FROM STOK_FIYAT WHERE BLSTKODU = S.BLKODU AND FIYAT_NO = 1) as FIYAT,
        (SELECT SUM(H.KPB_GMIK - H.KPB_CMIK) FROM STOKHR H WHERE H.BLSTKODU = S.BLKODU AND (H.SILINDI IS NULL OR H.SILINDI = 0)) as MIKTAR,
        CASE WHEN
          S.KAYIT_TARIHI >= CURRENT_DATE - 14
          OR S.DEGISTIRME_TARIHI >= CURRENT_DATE - 14
          OR EXISTS (
            SELECT 1 FROM STOKHR H
            WHERE H.BLSTKODU = S.BLKODU
              AND (H.SILINDI IS NULL OR H.SILINDI = 0)
              AND H.TARIHI >= CURRENT_DATE - 14
          )
        THEN 1 ELSE 0 END AS SON_14_GUN_AKTIF
      FROM STOK S
      WHERE S.AKTIF = 1
    `

    const result = await queryFirebird(db, sql)
    const nowIso = new Date().toISOString()

    const toUpsert = []
    const toAutoResolveCodes = []

    const stats = {
      toplamWolvox: 0,
      esitlenen: 0,
      stokFarki: 0,
      yeniUrun: 0,
      eskiFiltrelenen: 0,
      yoksayilanDegismemis: 0,
      otoKapatilacak: 0,
    }

    const seenCodes = new Set()

    for (const row of result) {
      const stok_kodu = cleanStr(row.STOKKODU)
      if (!stok_kodu) continue

      const codeKey = normalizeCode(stok_kodu)
      if (seenCodes.has(codeKey)) continue
      seenCodes.add(codeKey)
      stats.toplamWolvox++

      const barkodKey = normalizeCode(row.BARKODU)
      const son14GunAktif = Number(row.SON_14_GUN_AKTIF) === 1
      const stok_adi = cleanStr(row.STOK_ADI) || stok_kodu
      const aciklama = cleanStr(row.ACIKLAMA1)
      const marka = cleanStr(row.MARKASI) || ''
      const model = cleanStr(row.MODELI) || ''
      const fiyatRaw = Number(row.FIYAT)
      const fiyat = Number.isFinite(fiyatRaw) ? fiyatRaw : 0
      const dovizRaw = cleanStr(row.DOVIZ_BIRIMI)
      const doviz = !dovizRaw || dovizRaw.toUpperCase() === 'TL' ? 'TRY' : dovizRaw.toUpperCase()
      const rawQty = Number(row.MIKTAR)
      const wolvoxQty = Number.isFinite(rawQty) ? Math.round(rawQty) : 0

      // Marka/Model zaten ürün adında yoksa başına/sonuna ekle
      let tam_ad = stok_adi
      if (marka && !tam_ad.toLowerCase().includes(marka.toLowerCase())) {
        tam_ad = `${marka} ${tam_ad}`
      }
      if (model && !tam_ad.toLowerCase().includes(model.toLowerCase())) {
        tam_ad = `${tam_ad} ${model}`
      }

      const webUrun = urunMap.get(codeKey) || (barkodKey ? urunMap.get(barkodKey) : null)
      const existingTaslak = taslakMap.get(codeKey)

      if (webUrun) {
        const webQty = Math.round(Number(webUrun.stok_adedi ?? 0))
        // Durum A: Web ile Wolvox stoğu zaten eşit
        if (wolvoxQty === webQty) {
          stats.esitlenen++
          if (existingTaslak && !existingTaslak.is_processed) {
            toAutoResolveCodes.push(existingTaslak.stok_kodu)
            stats.otoKapatilacak++
          }
          continue
        }

        // Durum B: Stok farkı var — daha önce aynı miktarla yoksayıldıysa tekrar açma
        if (existingTaslak && existingTaslak.is_processed && Math.round(existingTaslak.stok_miktari) === wolvoxQty) {
          stats.yoksayilanDegismemis++
          continue
        }

        stats.stokFarki++
        toUpsert.push({
          stok_kodu,
          stok_adi: tam_ad.trim(),
          aciklama: aciklama || null,
          fiyat_doviz: fiyat,
          doviz_tipi: doviz,
          stok_miktari: wolvoxQty,
          yil: YEAR,
          is_processed: false,
          updated_at: nowIso,
        })
      } else {
        // Durum C: Web'de olmayan yeni Wolvox ürünü — Akıllı 14-gün filtresi
        if (!son14GunAktif) {
          stats.eskiFiltrelenen++
          continue
        }

        if (existingTaslak && existingTaslak.is_processed && Math.round(existingTaslak.stok_miktari) === wolvoxQty) {
          stats.yoksayilanDegismemis++
          continue
        }

        stats.yeniUrun++
        toUpsert.push({
          stok_kodu,
          stok_adi: tam_ad.trim(),
          aciklama: aciklama || null,
          fiyat_doviz: fiyat,
          doviz_tipi: doviz,
          stok_miktari: wolvoxQty,
          yil: YEAR,
          is_processed: false,
          updated_at: nowIso,
        })
      }
    }

    console.log(
      `→ Analiz: Toplam=${stats.toplamWolvox} | Eşit=${stats.esitlenen} | StokFarkı=${stats.stokFarki} | YeniÜrün(14gün)=${stats.yeniUrun} | EskiFiltrelenen=${stats.eskiFiltrelenen} | Yoksayılmış(Değişmemiş)=${stats.yoksayilanDegismemis} | OtoKapatılacak=${stats.otoKapatilacak}`
    )

    if (DRY_RUN) {
      console.log('✓ DRY-RUN tamamlandı (Supabase üzerinde hiçbir değişiklik yapılmadı).')
      return
    }

    let upserted = 0
    let failed = 0
    for (let i = 0; i < toUpsert.length; i += BATCH_SIZE) {
      const batch = toUpsert.slice(i, i + BATCH_SIZE)
      const { error } = await supabase
        .from('wolvox_taslak')
        .upsert(batch, { onConflict: 'stok_kodu' })

      if (error) {
        console.error(`✗ Batch ${Math.floor(i / BATCH_SIZE) + 1} hatası:`, error.message)
        failed += batch.length
      } else {
        upserted += batch.length
      }
    }

    let resolved = 0
    for (let i = 0; i < toAutoResolveCodes.length; i += BATCH_SIZE) {
      const codes = toAutoResolveCodes.slice(i, i + BATCH_SIZE)
      const { error } = await supabase
        .from('wolvox_taslak')
        .update({ is_processed: true, updated_at: nowIso })
        .in('stok_kodu', codes)

      if (error) {
        console.error('✗ Otomatik kapatma hatası:', error.message)
      } else {
        resolved += codes.length
      }
    }

    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
    console.log(
      `✓ Tamamlandı (${elapsed}sn): KuyruğaYazılan=${upserted} | Hatalı=${failed} | OtoKapatılan=${resolved}`
    )

    if (failed > 0) {
      process.exitCode = 1
    }
  } finally {
    await detachFirebird(db)
  }
}

run().catch((err) => {
  console.error('✗ Wolvox Stok Senkron Hatası:', err?.message || err)
  process.exit(1)
})
