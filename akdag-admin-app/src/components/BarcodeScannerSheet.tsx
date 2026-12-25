import { useEffect, useRef, useState } from 'react'
import { Camera, Keyboard, X } from 'lucide-react'
import type { NativeScanPayload } from '../types'
import { playBeep, registerBackHandler } from '../utils'

interface Props {
  title?: string
  onScan: (code: string) => void
  onClose: () => void
}

function hasNativeScanner(): boolean {
  return typeof window !== 'undefined' && typeof window.AkdagNative?.openBarcodeScanner === 'function'
}

export default function BarcodeScannerSheet({ title = 'Barkod Okut', onScan, onClose }: Props) {
  const containerId = useRef(`akdag-qr-${Math.random().toString(36).slice(2, 8)}`).current
  const onScanRef = useRef(onScan)
  const onCloseRef = useRef(onClose)
  onScanRef.current = onScan
  onCloseRef.current = onClose

  const nativeAvailable = hasNativeScanner()
  const [manualMode, setManualMode] = useState(false)
  const [error, setError] = useState('')
  const [manual, setManual] = useState('')
  const nativeLaunchedRef = useRef(false)
  const scannedRef = useRef(false)

  // Android geri tuşu: elle yazma veya fallback tarayıcıyı kapat
  useEffect(() => {
    return registerBackHandler(() => {
      onCloseRef.current()
      return true
    })
  }, [])

  // Android native CameraX + ML Kit scanner bridge
  useEffect(() => {
    if (!nativeAvailable || manualMode) return

    window.__akdagNativeScanResult = (payload: NativeScanPayload) => {
      nativeLaunchedRef.current = false
      if (payload?.mode === 'scanned' && payload.code && payload.code.trim()) {
        playBeep(true)
        onScanRef.current(payload.code.trim())
      } else if (payload?.mode === 'manual') {
        setManualMode(true)
      } else {
        onCloseRef.current()
      }
    }

    if (!nativeLaunchedRef.current) {
      nativeLaunchedRef.current = true
      try {
        window.AkdagNative?.openBarcodeScanner?.(title)
      } catch (e) {
        nativeLaunchedRef.current = false
        setError('Kamera açılamadı. Barkodu aşağıya elle yazabilirsiniz.')
        setManualMode(true)
        console.error(e)
      }
    }

    return () => {
      window.__akdagNativeScanResult = undefined
    }
  }, [nativeAvailable, manualMode, title])

  // Web/desktop fallback (Html5Qrcode)
  useEffect(() => {
    if (nativeAvailable) return
    let instance: { stop: () => Promise<void>; clear: () => void } | null = null
    let cancelled = false

    async function start() {
      try {
        const mod = await import('html5-qrcode')
        if (cancelled) return
        const { Html5Qrcode } = mod
        const cameras = await Html5Qrcode.getCameras().catch(() => [])
        if (cancelled) return
        const backCam =
          cameras.find((c) => /back|rear|environment|arka/i.test(c.label)) ||
          cameras[cameras.length - 1]
        const cameraTarget: string | { facingMode: string } = backCam
          ? backCam.id
          : { facingMode: 'environment' }

        const scanner = new Html5Qrcode(containerId, {
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
          verbose: false,
        })
        instance = scanner
        await scanner.start(
          cameraTarget,
          { fps: 12, qrbox: { width: 260, height: 150 } },
          (decoded) => {
            if (scannedRef.current) return
            const clean = decoded.trim()
            if (!clean) return
            scannedRef.current = true
            playBeep(true)
            scanner
              .stop()
              .catch(() => {})
              .finally(() => {
                onScanRef.current(clean)
              })
          },
          () => {}
        )
      } catch (e) {
        if (!cancelled) {
          setError(
            'Kamera başlatılamadı. Lütfen Kamera iznini açın veya aşağıya barkodu elle yazın.'
          )
          console.error(e)
        }
      }
    }

    start()

    return () => {
      cancelled = true
      if (instance) {
        instance
          .stop()
          .catch(() => {})
          .finally(() => {
            try {
              instance?.clear()
            } catch {}
          })
      }
    }
  }, [nativeAvailable, containerId])

  // While native Android CameraX activity is open, render a subtle dark backdrop
  if (nativeAvailable && !manualMode) {
    return (
      <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-2 border-white/20 border-t-brand-red rounded-full animate-spin" />
        <span className="text-xs text-white/60 font-bold uppercase tracking-wider">Kamera açılıyor...</span>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col safe-top safe-bottom">
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div className="flex items-center gap-2">
          {nativeAvailable ? (
            <Keyboard size={18} className="text-brand-red" />
          ) : (
            <Camera size={18} className="text-brand-red" />
          )}
          <span className="font-bold text-sm uppercase tracking-wider">{title}</span>
        </div>
        <button
          onClick={() => onCloseRef.current()}
          className="p-2 rounded-lg bg-white/10 text-white hover:bg-white/20"
          aria-label="Kapat"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center p-4 gap-4">
        {!nativeAvailable && (
          <div
            id={containerId}
            className="w-full max-w-sm rounded-2xl overflow-hidden border border-white/20 bg-black min-h-[260px]"
          />
        )}

        {error && (
          <div className="w-full max-w-sm bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs p-3 rounded-xl">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!manual.trim()) return
            playBeep(true)
            onScanRef.current(manual.trim())
          }}
          className="w-full max-w-sm flex gap-2"
        >
          <input
            type="text"
            autoFocus={nativeAvailable && manualMode}
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="Barkod / Model kodu elle yaz..."
            className="flex-1 bg-[#141418] border border-white/15 rounded-xl px-3.5 py-3 text-sm text-white outline-none focus:border-brand-red"
          />
          <button
            type="submit"
            className="px-4 py-3 bg-brand-red rounded-xl text-xs font-bold uppercase tracking-wider"
          >
            OK
          </button>
        </form>

        {nativeAvailable && manualMode && (
          <button
            onClick={() => {
              nativeLaunchedRef.current = false
              setError('')
              setManualMode(false)
            }}
            className="w-full max-w-sm py-3 rounded-xl bg-white/10 border border-white/15 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2"
          >
            <Camera size={16} />
            Kamerayı Tekrar Aç
          </button>
        )}
      </div>
    </div>
  )
}
