'use client'

import { useState, type FormEvent } from 'react'
import { Eye, EyeOff, LogIn } from 'lucide-react'
import { createClient } from '@/lib/supabase'

interface Props {
  onSuccess: () => void
}

export default function AdminLoginForm({ onSuccess }: Props) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleLogin = async (e?: FormEvent) => {
    if (e) e.preventDefault()
    if (!identifier.trim() || !password) return

    setLoading(true)
    setError('')

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      })

      const json = await res.json().catch(() => ({}))

      if (!res.ok || !json?.access_token || !json?.refresh_token) {
        setError(json?.error || 'Kullanıcı adı/e-posta veya şifre hatalı.')
        setLoading(false)
        return
      }

      const supabase = createClient()
      const { error: setErr } = await supabase.auth.setSession({
        access_token: json.access_token,
        refresh_token: json.refresh_token,
      })

      if (setErr) {
        setError('Oturum başlatılamadı. Lütfen tekrar deneyin.')
        setLoading(false)
        return
      }

      onSuccess()
    } catch {
      setError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.')
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleLogin} className="space-y-5">
      <div>
        <label className="font-display font-semibold text-xs tracking-widest uppercase text-white/40 block mb-2">
          Kullanıcı Adı veya E-posta
        </label>
        <input
          type="text"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          className="input-dark"
          placeholder="MustafaAkdag veya e-posta"
          autoComplete="username"
          required
        />
      </div>

      <div>
        <label className="font-display font-semibold text-xs tracking-widest uppercase text-white/40 block mb-2">
          Şifre
        </label>
        <div className="relative">
          <input
            type={showPass ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input-dark pr-12"
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
          <button
            type="button"
            onClick={() => setShowPass(!showPass)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/20 hover:text-white/50 transition-colors"
            aria-label={showPass ? 'Şifreyi gizle' : 'Şifreyi göster'}
          >
            {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-brand-red/10 border border-brand-red/30 p-3 text-brand-red text-sm font-body">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading || !identifier.trim() || !password}
        className="btn-primary w-full justify-center text-sm disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {loading ? (
          <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        ) : (
          <LogIn size={15} />
        )}
        {loading ? 'Giriş yapılıyor...' : 'Giriş Yap'}
      </button>
    </form>
  )
}
