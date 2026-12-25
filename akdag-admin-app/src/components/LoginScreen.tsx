import { useState, type FormEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react'
import type { SessionInfo } from '../types'

interface Props {
  onSuccess: (session: SessionInfo) => void
}

export default function LoginScreen({ onSuccess }: Props) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!identifier.trim() || !password) return
    setLoading(true)
    setError('')
    try {
      const session = await invoke<SessionInfo>('admin_login', {
        identifier: identifier.trim(),
        password,
      })
      onSuccess(session)
    } catch (err) {
      setError(typeof err === 'string' ? err : 'Giriş başarısız. Bilgileri kontrol edin.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0B0D] flex flex-col items-center justify-center px-6 py-10 safe-top safe-bottom">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-20 h-20 rounded-2xl bg-white p-2.5 shadow-xl shadow-brand-red/15 mb-4 flex items-center justify-center">
            <img src="/logo.png" alt="Akdağ Elektronik" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-2xl font-black tracking-wide uppercase text-white">
            Akdağ <span className="text-brand-red">Admin</span>
          </h1>
          <p className="text-xs text-white/45 mt-1 flex items-center gap-1.5">
            <ShieldCheck size={13} className="text-emerald-400" />
            Özel Mobil Yönetim &amp; POS (Rust Native)
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-[#141418] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl"
        >
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block mb-1.5">
              Kullanıcı Adı veya E-posta
            </label>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="MustafaAkdag"
              autoComplete="username"
              autoCapitalize="none"
              className="w-full bg-[#0B0B0D] border border-white/15 focus:border-brand-red rounded-xl px-4 py-3.5 text-sm text-white outline-none transition-colors"
              required
            />
          </div>

          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block mb-1.5">
              Şifre
            </label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                className="w-full bg-[#0B0B0D] border border-white/15 focus:border-brand-red rounded-xl px-4 py-3.5 pr-12 text-sm text-white outline-none transition-colors"
                required
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white p-1"
                aria-label="Şifreyi göster"
              >
                {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs rounded-xl px-3.5 py-2.5">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !identifier.trim() || !password}
            className="w-full bg-brand-red hover:bg-brand-dark disabled:opacity-40 text-white font-bold uppercase tracking-wider text-sm py-3.5 rounded-xl flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
          >
            <Lock size={16} />
            {loading ? 'Doğrulanıyor...' : 'Güvenli Giriş'}
          </button>
        </form>

        <p className="text-[11px] text-white/30 text-center mt-6">
          Yalnızca yetkili Akdağ Elektronik yöneticileri erişebilir.
        </p>
      </div>
    </div>
  )
}
