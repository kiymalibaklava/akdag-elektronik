'use client'

import { useState } from 'react'
import { Lock, Unlock, X, Delete } from 'lucide-react'

interface Props {
  mode: 'unlock' | 'change'
  currentPin: string
  onUnlocked?: () => void
  onPinChanged?: (newPin: string) => void
  onClose: () => void
}

export default function MagazaPinModal({
  mode,
  currentPin,
  onUnlocked,
  onPinChanged,
  onClose,
}: Props) {
  const [digits, setDigits] = useState('')
  const [error, setError] = useState('')

  const handleDigit = (d: string) => {
    setError('')
    if (digits.length >= 4) return
    const next = digits + d
    setDigits(next)

    if (next.length === 4) {
      if (mode === 'unlock') {
        if (next === currentPin) {
          onUnlocked?.()
        } else {
          setError('Hatalı PIN! Tekrar deneyin.')
          setTimeout(() => setDigits(''), 350)
        }
      } else {
        onPinChanged?.(next)
      }
    }
  }

  const handleBackspace = () => {
    setError('')
    setDigits((prev) => prev.slice(0, -1))
  }

  return (
    <div className="fixed inset-0 z-[115] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-xs shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            {mode === 'unlock' ? (
              <Unlock className="w-4 h-4 text-brand-red" />
            ) : (
              <Lock className="w-4 h-4 text-amber-500" />
            )}
            <h3 className="font-display font-black text-sm uppercase tracking-wider text-white">
              {mode === 'unlock' ? 'Personel Moduna Dön' : 'Yeni 4 Haneli PIN'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-white/50 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-white/55 text-center">
            {mode === 'unlock'
              ? 'Bayi fiyatlarını ve kasa ekranını açmak için 4 haneli personel PIN kodunu girin.'
              : 'Müşteri Modundan çıkmak için kullanılacak yeni 4 haneli PIN kodunu girin.'}
          </p>

          {/* 4 Nokta Göstergesi */}
          <div className="flex items-center justify-center gap-3 py-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className={`w-11 h-11 rounded-xl border-2 flex items-center justify-center font-mono text-xl font-black transition-all ${
                  digits.length > i
                    ? 'border-brand-red bg-brand-red/15 text-white'
                    : 'border-white/15 bg-[#181818] text-white/25'
                }`}
              >
                {digits.length > i ? '•' : ''}
              </div>
            ))}
          </div>

          {error && (
            <div className="text-center text-xs font-semibold text-red-500 bg-red-500/10 border border-red-500/30 rounded-lg py-1.5 px-2">
              {error}
            </div>
          )}

          {/* Dokunmatik Tuş Takımı */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => handleDigit(n)}
                className="py-3.5 rounded-xl bg-[#181818] hover:bg-white/10 active:scale-95 border border-white/10 font-mono font-black text-lg text-white transition-all"
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setDigits('')
                setError('')
              }}
              className="py-3.5 rounded-xl bg-[#181818] hover:bg-white/10 border border-white/10 text-xs font-display font-bold uppercase text-white/60"
            >
              Temizle
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              className="py-3.5 rounded-xl bg-[#181818] hover:bg-white/10 active:scale-95 border border-white/10 font-mono font-black text-lg text-white transition-all"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              className="py-3.5 rounded-xl bg-[#181818] hover:bg-white/10 border border-white/10 flex items-center justify-center text-white/70 hover:text-white"
              aria-label="Sil"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          {mode === 'unlock' && (
            <div className="text-[10px] text-center text-white/35 font-mono">
              Varsayılan PIN: 1234
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
