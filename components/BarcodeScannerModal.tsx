'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera,
  X,
  Keyboard,
  AlertTriangle,
  Flashlight,
  RefreshCw,
  ImagePlus,
  ZoomIn,
  CheckCircle2,
} from 'lucide-react'

interface BarcodeScannerModalProps {
  title?: string
  subtitle?: string
  onScan: (code: string) => void
  onClose: () => void
}

interface CameraDevice {
  id: string
  label: string
}

// Standart EAN-13 / EAN-8 check digit doğrulaması (hatalı bulanık okumaları engeller)
function isValidEanChecksum(code: string): boolean {
  if (!/^\d{8}$|^\d{13}$/.test(code)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop()!
  const is13 = digits.length === 12
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const weight = is13 ? (i % 2 === 0 ? 1 : 3) : i % 2 === 0 ? 3 : 1
    sum += digits[i] * weight
  }
  const expected = (10 - (sum % 10)) % 10
  return expected === check
}

function playBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 1480
    gain.gain.value = 0.1
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    setTimeout(() => {
      try {
        osc.stop()
      } catch {}
      ctx.close().catch(() => {})
    }, 95)
  } catch {
    // Ses çalınamazsa sessiz devam et
  }
}

export default function BarcodeScannerModal({
  title = 'Kamera ile Barkod Okut',
  subtitle = 'Barkodu yatay kırmızı çizginin hizasına getirin',
  onScan,
  onClose,
}: BarcodeScannerModalProps) {
  const onScanRef = useRef(onScan)
  onScanRef.current = onScan

  const scannerRef = useRef<{
    stop: () => Promise<void>
    clear: () => void
    getState?: () => number
    getRunningTrackSettings?: () => MediaTrackSettings
    getRunningTrackCameraCapabilities?: () => {
      torchFeature?: () => { isSupported: () => boolean; apply: (on: boolean) => Promise<void> }
      zoomFeature?: () => {
        isSupported: () => boolean
        min: () => number
        max: () => number
        apply: (val: number) => Promise<void>
      }
    }
    applyVideoConstraints?: (constraints: MediaTrackConstraints) => Promise<void>
    scanFile?: (imageFile: File, showImage?: boolean) => Promise<string>
  } | null>(null)

  const isStoppingRef = useRef(false)
  const handledRef = useRef(false)
  const lastCandidateRef = useRef<{ code: string; time: number; count: number }>({
    code: '',
    time: 0,
    count: 0,
  })

  const [cameras, setCameras] = useState<CameraDevice[]>([])
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null)
  const [starting, setStarting] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [detectedCode, setDetectedCode] = useState<string | null>(null)
  const [manualCode, setManualCode] = useState('')

  // Donanım kontrolleri (Flaş & Zoom)
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null)
  const [zoomValue, setZoomValue] = useState(1)
  const [scanningFile, setScanningFile] = useState(false)

  const regionId = useRef(`akdag-barcode-reader-${Math.random().toString(36).slice(2, 8)}`).current
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Güvenli, tekil ve çökmesiz kamera durdurucu
  const safeStopScanner = useCallback(async () => {
    const instance = scannerRef.current
    if (!instance || isStoppingRef.current) return
    isStoppingRef.current = true
    try {
      const state = typeof instance.getState === 'function' ? instance.getState() : 2
      // 2 = SCANNING, 3 = PAUSED
      if (state === 2 || state === 3) {
        await instance.stop()
      }
    } catch {
      // html5-qrcode zaten durmuşsa veya DOM ayrıldıysa sessizce yoksay
    } finally {
      isStoppingRef.current = false
    }
  }, [])

  // Başarılı okuma işleyici (çift tetiklemeyi ve React unmount çakışmasını önler)
  const finalizeScan = useCallback(
    async (cleanCode: string) => {
      if (handledRef.current) return
      handledRef.current = true
      setDetectedCode(cleanCode)
      playBeep()

      await safeStopScanner()
      // Kamera stream'i tamamen kapandıktan sonra bir tick bekleyip üst bileşeni bilgilendir
      setTimeout(() => {
        try {
          onScanRef.current(cleanCode)
        } catch (err) {
          console.error('[BarcodeScanner] onScan callback error:', err)
        }
      }, 120)
    },
    [safeStopScanner]
  )

  // Kamera listesini bir kez al (arka kamerayı otomatik seç)
  useEffect(() => {
    let mounted = true
    async function loadCameras() {
      try {
        const mod = await import('html5-qrcode')
        if (!mounted) return
        const list = await mod.Html5Qrcode.getCameras()
        if (!mounted) return
        if (list && list.length > 0) {
          setCameras(list)
          const backCam =
            list.find((c) => /back|rear|environment|arka/i.test(c.label)) ||
            list[list.length - 1]
          setSelectedCameraId(backCam.id)
        } else {
          setSelectedCameraId('__facing_env__')
        }
      } catch {
        if (mounted) setSelectedCameraId('__facing_env__')
      }
    }
    loadCameras()
    return () => {
      mounted = false
    }
  }, [])

  // Seçili kamera ile tarayıcıyı başlat
  useEffect(() => {
    if (!selectedCameraId) return
    let active = true
    handledRef.current = false
    lastCandidateRef.current = { code: '', time: 0, count: 0 }
    setStarting(true)
    setError(null)
    setTorchSupported(false)
    setTorchOn(false)
    setZoomRange(null)
    setZoomValue(1)

    async function startScanner() {
      await safeStopScanner()
      if (!active) return

      try {
        const mod = await import('html5-qrcode')
        if (!active) return

        const containerEl = document.getElementById(regionId)
        if (!containerEl) return

        const { Html5Qrcode, Html5QrcodeSupportedFormats } = mod
        const formatsToSupport = [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODABAR,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.QR_CODE,
        ]

        const html5QrCode = new Html5Qrcode(regionId, {
          formatsToSupport,
          experimentalFeatures: {
            useBarCodeDetectorIfSupported: true,
          },
          verbose: false,
        })
        scannerRef.current = html5QrCode as unknown as typeof scannerRef.current

        const cameraConfig: string | MediaTrackConstraints =
          selectedCameraId === '__facing_env__'
            ? { facingMode: 'environment' }
            : selectedCameraId!

        const scanConfig = {
          fps: 15,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            // 1D çizgili barkodlar için geniş yatay pencere
            const w = Math.max(220, Math.min(Math.floor(viewfinderWidth * 0.86), 440))
            const h = Math.max(110, Math.min(Math.floor(viewfinderHeight * 0.44), 210))
            return { width: w, height: h }
          },
          videoConstraints:
            selectedCameraId === '__facing_env__'
              ? {
                  facingMode: { ideal: 'environment' },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                }
              : {
                  deviceId: { exact: selectedCameraId! },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                },
          disableFlip: false,
        }

        const onDecodeSuccess = (decodedText: string) => {
          if (!active || handledRef.current) return
          const clean = (decodedText || '').trim()
          if (!clean || clean.length < 3) return

          // Geçerli EAN-13 veya AKD- kodunu hemen kabul et; diğer formatlarda 2 tutarlı kare bekle
          const isHighConfidence =
            isValidEanChecksum(clean) || /^AKD-\d{5,}$/i.test(clean)

          if (isHighConfidence) {
            finalizeScan(clean)
            return
          }

          const now = Date.now()
          const prev = lastCandidateRef.current
          if (prev.code === clean && now - prev.time < 900) {
            prev.count += 1
            prev.time = now
            if (prev.count >= 2) {
              finalizeScan(clean)
            }
          } else {
            lastCandidateRef.current = { code: clean, time: now, count: 1 }
          }
        }

        try {
          await html5QrCode.start(cameraConfig, scanConfig, onDecodeSuccess, () => {})
        } catch {
          // HD videoConstraints desteklenmeyen eski cihazlarda temel ayarla tekrar dene
          if (!active) return
          await html5QrCode.start(
            selectedCameraId === '__facing_env__' ? { facingMode: 'environment' } : selectedCameraId!,
            {
              fps: 12,
              qrbox: (vw: number, vh: number) => ({
                width: Math.max(200, Math.floor(vw * 0.85)),
                height: Math.max(100, Math.floor(vh * 0.42)),
              }),
            },
            onDecodeSuccess,
            () => {}
          )
        }

        if (!active) {
          await safeStopScanner()
          return
        }

        // Sürekli otomatik odaklama (autofocus), flaş ve zoom yeteneklerini algıla
        try {
          const caps = (html5QrCode as unknown as {
            getRunningTrackCameraCapabilities?: () => {
              torchFeature?: () => { isSupported: () => boolean }
              zoomFeature?: () => { isSupported: () => boolean; min: () => number; max: () => number }
            }
          }).getRunningTrackCameraCapabilities?.()

          if (caps?.torchFeature?.().isSupported()) {
            setTorchSupported(true)
          }
          if (caps?.zoomFeature?.().isSupported()) {
            const zf = caps.zoomFeature()
            const min = zf.min()
            const max = zf.max()
            if (max > min) {
              setZoomRange({ min, max })
              setZoomValue(min)
            }
          }
        } catch {
          // Donanım özelliği sorgulanamadıysa sorun değil
        }

        try {
          await (html5QrCode as unknown as {
            applyVideoConstraints?: (c: MediaTrackConstraints) => Promise<void>
          }).applyVideoConstraints?.({
            advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
          })
        } catch {
          // Tarayıcı continuous focus desteklemiyorsa yoksay
        }

        if (active) setStarting(false)
      } catch (err) {
        if (!active) return
        setStarting(false)
        const msg = err instanceof Error ? err.message : String(err || '')
        const lower = msg.toLowerCase()
        if (lower.includes('permission') || lower.includes('notallowed')) {
          setError(
            'Kamera izni verilmedi. Tarayıcı adres çubuğundan kamera iznini açın veya aşağıdan fotoğraf/kod girin.'
          )
        } else if (lower.includes('notfound') || lower.includes('device') || lower.includes('overconstrained')) {
          setError(
            'Uygun kamera bulunamadı. Başka bir kamera seçebilir, fotoğraftan okutabilir veya manuel kod girebilirsiniz.'
          )
        } else {
          setError(
            'Kamera başlatılamadı (mobil/tablette HTTPS bağlantısı gereklidir). Fotoğraftan okutma veya manuel giriş kullanabilirsiniz.'
          )
        }
      }
    }

    startScanner()

    return () => {
      active = false
      safeStopScanner()
    }
  }, [selectedCameraId, regionId, safeStopScanner, finalizeScan])

  const handleToggleTorch = async () => {
    try {
      const torch = scannerRef.current?.getRunningTrackCameraCapabilities?.()?.torchFeature?.()
      if (!torch || !torch.isSupported()) return
      const next = !torchOn
      await torch.apply(next)
      setTorchOn(next)
    } catch {
      // ignore
    }
  }

  const handleZoomChange = async (nextZoom: number) => {
    try {
      const zoom = scannerRef.current?.getRunningTrackCameraCapabilities?.()?.zoomFeature?.()
      if (!zoom || !zoom.isSupported()) return
      const clamped = Math.max(zoom.min(), Math.min(zoom.max(), nextZoom))
      await zoom.apply(clamped)
      setZoomValue(clamped)
    } catch {
      // ignore
    }
  }

  const handleSwitchCamera = () => {
    if (cameras.length < 2) return
    const idx = cameras.findIndex((c) => c.id === selectedCameraId)
    const nextIdx = (idx + 1) % cameras.length
    setSelectedCameraId(cameras[nextIdx].id)
  }

  const handleFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setScanningFile(true)
    setError(null)
    try {
      await safeStopScanner()
      const mod = await import('html5-qrcode')
      const tempId = `${regionId}-file`
      let tempDiv = document.getElementById(tempId)
      if (!tempDiv) {
        tempDiv = document.createElement('div')
        tempDiv.id = tempId
        tempDiv.style.display = 'none'
        document.body.appendChild(tempDiv)
      }
      const fileScanner = new mod.Html5Qrcode(tempId, {
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        verbose: false,
      })
      const decoded = await fileScanner.scanFile(file, false)
      try {
        fileScanner.clear()
      } catch {}
      tempDiv.remove()
      if (decoded && decoded.trim()) {
        await finalizeScan(decoded.trim())
      }
    } catch {
      setError('Fotoğrafta okunabilir bir barkod bulunamadı. Daha net ve aydınlık bir fotoğraf deneyin.')
    } finally {
      setScanningFile(false)
    }
  }

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = manualCode.trim()
    if (!clean) return
    await finalizeScan(clean)
  }

  const handleCloseClick = async () => {
    await safeStopScanner()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        {/* Başlık */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-brand-red" />
            <div>
              <h3 className="font-display font-bold text-white uppercase tracking-wider text-base">
                {title}
              </h3>
              <p className="text-xs text-white/55">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseClick}
            className="p-2 text-white/50 hover:text-white transition-colors"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Kamera Alanı */}
          <div className="relative bg-black rounded-xl border border-white/10 min-h-[280px] flex items-center justify-center overflow-hidden">
            <div id={regionId} className="w-full" />

            {/* Kırmızı Lazer Rehber Çizgisi */}
            {!starting && !error && !detectedCode && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[78%] h-[2px] bg-red-500/80 shadow-[0_0_12px_rgba(239,68,68,0.9)]" />
              </div>
            )}

            {/* Okundu Onay Ekranı */}
            {detectedCode && (
              <div className="absolute inset-0 bg-emerald-950/90 flex flex-col items-center justify-center gap-2 p-6 text-center">
                <CheckCircle2 className="w-12 h-12 text-emerald-400" />
                <div className="text-xs uppercase tracking-widest text-emerald-300 font-bold">
                  Barkod Okundu
                </div>
                <div className="font-mono text-lg font-black text-white tracking-wider">
                  {detectedCode}
                </div>
              </div>
            )}

            {/* Açılıyor Göstergesi */}
            {starting && !error && !detectedCode && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 text-white/75 text-xs">
                <div className="w-8 h-8 border-2 border-white/20 border-t-brand-red rounded-full animate-spin" />
                <span>HD Kamera ve Barkod Motoru hazırlanıyor...</span>
              </div>
            )}

            {/* Hata Mesajı */}
            {error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#111]">
                <AlertTriangle className="w-8 h-8 text-amber-400" />
                <p className="text-sm text-white/85 leading-relaxed">{error}</p>
              </div>
            )}
          </div>

          {/* Kamera Kontrol Çubuğu (Flaş, Kamera Değiştir, Zoom, Fotoğraftan Okut) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {torchSupported && (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`px-3 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider border flex items-center gap-1.5 transition-colors ${
                    torchOn
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-500'
                      : 'bg-[#181818] border-white/15 text-white/75 hover:text-white'
                  }`}
                >
                  <Flashlight className="w-3.5 h-3.5" />
                  {torchOn ? 'Flaş Açık' : 'Flaş'}
                </button>
              )}

              {cameras.length > 1 && (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="px-3 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider bg-[#181818] border border-white/15 text-white/75 hover:text-white flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Kamera Değiştir
                </button>
              )}

              <button
                type="button"
                disabled={scanningFile}
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider bg-[#181818] border border-white/15 text-white/75 hover:text-white flex items-center gap-1.5"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                {scanningFile ? 'Okunuyor...' : 'Fotoğraftan Okut'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handleFileScan}
              />
            </div>

            {zoomRange && (
              <div className="flex items-center gap-1.5 text-xs text-white/65">
                <ZoomIn className="w-3.5 h-3.5" />
                {[1, 1.5, 2].map((z) => {
                  const target = Math.min(zoomRange.max, Math.max(zoomRange.min, z))
                  const activeZoom = Math.abs(zoomValue - target) < 0.2
                  return (
                    <button
                      key={z}
                      type="button"
                      onClick={() => handleZoomChange(target)}
                      className={`px-2 py-1 rounded text-[11px] font-mono border ${
                        activeZoom
                          ? 'bg-brand-red border-brand-red text-white'
                          : 'bg-[#181818] border-white/15 text-white/70'
                      }`}
                    >
                      {z}x
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Manuel Giriş */}
          <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Keyboard className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Veya barkod numarasını yazıp Enter'a basın..."
                className="input-dark rounded-lg pl-9 pr-3 py-3 text-sm font-mono"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-3 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider transition-colors"
            >
              Okut
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
