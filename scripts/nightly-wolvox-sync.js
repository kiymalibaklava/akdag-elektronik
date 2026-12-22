/**
 * Akdağ Elektronik — Birleşik Gece 23:00 Wolvox → Web Senkron Çalıştırıcısı
 *
 * 1. scripts/sync-cari.js --active-only  (Faturalar, ürünler, cari hareketler, çek/senetler)
 * 2. scripts/sync-wolvox.js              (Stok farkları & yeni ürünler -> onay kuyruğu)
 *
 * Özellikler:
 * - Salt-okunur: Wolvox sunucusunda hiçbir kayıt değiştirilmez.
 * - Lock dosyası ile aynı anda çift çalışmayı önler.
 * - logs/nightly-wolvox-sync.log dosyasına tarih/saat (Europe/Istanbul) damgalı log yazar.
 * - Bir adım hata verse bile diğer adımı çalıştırır; herhangi biri başarısızsa exit(1) döner.
 */

const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const args = process.argv.slice(2)
const DRY_RUN = args.includes('--dry-run')

const PORTABLE_MODE = fs.existsSync(path.join(__dirname, 'sync-cari.cjs'))
const ROOT_DIR = PORTABLE_MODE ? __dirname : path.resolve(__dirname, '..')
const CARI_SCRIPT = PORTABLE_MODE ? 'sync-cari.cjs' : 'scripts/sync-cari.js'
const STOK_SCRIPT = PORTABLE_MODE ? 'sync-wolvox.cjs' : 'scripts/sync-wolvox.js'
const LOG_DIR = path.join(ROOT_DIR, 'logs')
const LOG_FILE = path.join(LOG_DIR, 'nightly-wolvox-sync.log')
const LOCK_FILE = path.join(LOG_DIR, '.nightly-sync.lock')
const MAX_LOG_BYTES = 2 * 1024 * 1024 // 2 MB
const STALE_LOCK_MS = 60 * 60 * 1000 // 60 dk

function istanbulTimestamp() {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date())
  } catch {
    return new Date().toISOString()
  }
}

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true })
  }
}

function trimLogIfNeeded() {
  try {
    if (!fs.existsSync(LOG_FILE)) return
    const stat = fs.statSync(LOG_FILE)
    if (stat.size <= MAX_LOG_BYTES) return
    const content = fs.readFileSync(LOG_FILE, 'utf8')
    const keep = content.slice(-Math.floor(MAX_LOG_BYTES / 2))
    fs.writeFileSync(LOG_FILE, `[${istanbulTimestamp()}] (Eski log kırpıldı)\n${keep}`, 'utf8')
  } catch {}
}

function appendLog(text) {
  const line = `${text}\n`
  process.stdout.write(line)
  try {
    fs.appendFileSync(LOG_FILE, line, 'utf8')
  } catch {}
}

function acquireLock() {
  if (fs.existsSync(LOCK_FILE)) {
    try {
      const stat = fs.statSync(LOCK_FILE)
      const age = Date.now() - stat.mtimeMs
      if (age < STALE_LOCK_MS) {
        appendLog(`[${istanbulTimestamp()}] ⚠ Başka bir gece senkronizasyonu zaten çalışıyor (lock aktif). Çıkılıyor.`)
        return false
      }
      appendLog(`[${istanbulTimestamp()}] ⚠ Eski lock dosyası (${Math.round(age / 60000)} dk) temizlendi.`)
    } catch {}
  }
  fs.writeFileSync(LOCK_FILE, `${process.pid} ${new Date().toISOString()}\n`, 'utf8')
  return true
}

function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE)
  } catch {}
}

function runStep(label, scriptRelPath, scriptArgs) {
  const fullScript = path.join(ROOT_DIR, scriptRelPath)
  appendLog(`\n[${istanbulTimestamp()}] ─── ADIM: ${label} ───`)
  const stepStart = Date.now()

  const res = spawnSync(process.execPath, [fullScript, ...scriptArgs], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    timeout: 15 * 60 * 1000, // 15 dk
    windowsHide: true,
  })

  if (res.stdout && res.stdout.trim()) appendLog(res.stdout.trimEnd())
  if (res.stderr && res.stderr.trim()) appendLog(`[STDERR]\n${res.stderr.trimEnd()}`)

  const elapsed = ((Date.now() - stepStart) / 1000).toFixed(1)
  if (res.error) {
    appendLog(`[${istanbulTimestamp()}] ✗ ${label} başlatılamadı (${elapsed}sn): ${res.error.message}`)
    return false
  }
  if (res.status !== 0) {
    appendLog(`[${istanbulTimestamp()}] ✗ ${label} hata kodu ile bitti (${res.status}, ${elapsed}sn).`)
    return false
  }

  appendLog(`[${istanbulTimestamp()}] ✓ ${label} başarılı (${elapsed}sn).`)
  return true
}

function main() {
  ensureLogDir()
  trimLogIfNeeded()

  if (!acquireLock()) {
    process.exit(0)
  }

  const startedAt = Date.now()
  let okCari = false
  let okStok = false

  try {
    appendLog('============================================================')
    appendLog(`[${istanbulTimestamp()}] AKDAĞ GECE WOLVOX SENKRONU BAŞLADI ${DRY_RUN ? '(DRY-RUN)' : ''}`)
    appendLog('============================================================')

    const cariArgs = ['--active-only', ...(DRY_RUN ? ['--dry-run'] : [])]
    okCari = runStep('Cari & Fatura Senkronu (22 + AKDAGR)', CARI_SCRIPT, cariArgs)

    const stokArgs = [...(DRY_RUN ? ['--dry-run'] : [])]
    okStok = runStep('Stok Farkı Kuyruk Senkronu (wolvox_taslak)', STOK_SCRIPT, stokArgs)

    const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1)
    appendLog(
      `\n[${istanbulTimestamp()}] ÖZET: Cari=${okCari ? 'OK' : 'HATA'} | Stok=${okStok ? 'OK' : 'HATA'} | Toplam Süre=${totalSec}sn`
    )
    appendLog('============================================================\n')
  } finally {
    releaseLock()
  }

  process.exit(okCari && okStok ? 0 : 1)
}

main()
