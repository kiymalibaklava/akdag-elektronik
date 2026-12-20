'use client'

import { useEffect, useState } from 'react'
import { Check, CreditCard, Search, Trash2, X } from 'lucide-react'
import CariHelpTip from './CariHelpTip'
import { formatCariTl, type CariCekSenetRow, type CariHesapRow } from '@/lib/cari-utils'

interface Props {
  mode: 'create' | 'action'
  sirket: string
  fixedCari?: { cari_kodu: string; unvan: string } | null
  evrak?: CariCekSenetRow | null
  odemeKanallari?: string[]
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onSuccess: (msg: string) => void
}

export default function CariCekSenetModal({
  mode,
  sirket,
  fixedCari = null,
  evrak = null,
  odemeKanallari = [],
  authFetch,
  onClose,
  onSuccess,
}: Props) {
  // Create fields
  const [evrakTuruKodu, setEvrakTuruKodu] = useState<number>(1)
  const [selectedCari, setSelectedCari] = useState<{ cari_kodu: string; unvan: string } | null>(
    fixedCari
  )
  const [cariQuery, setCariQuery] = useState('')
  const [cariResults, setCariResults] = useState<CariHesapRow[]>([])
  const [evrakNo, setEvrakNo] = useState('')
  const [paraBirimi, setParaBirimi] = useState<'TRY' | 'EUR' | 'USD'>('TRY')
  const [tutar, setTutar] = useState('')
  const [kur, setKur] = useState('')
  const [liveRates, setLiveRates] = useState<{ USD: number; EUR: number }>({ USD: 48.4, EUR: 56.2 })
  const [tarih, setTarih] = useState(() => new Date().toISOString().slice(0, 10))
  const [vadeTarihi, setVadeTarihi] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 30)
    return d.toISOString().slice(0, 10)
  })
  const [bankaAdi, setBankaAdi] = useState('')
  const [bankaSubesi, setBankaSubesi] = useState('')
  const [borcluUnvan, setBorcluUnvan] = useState('')
  const [notlar, setNotlar] = useState('')
  const [cariyeIsle, setCariyeIsle] = useState(true)

  // Action fields
  const isClosedEvrak = Boolean(evrak && !evrak.acik_mi)
  const [aksiyon, setAksiyon] = useState<'tahsil_et' | 'ode' | 'ciro_et' | 'karsiliksiz' | 'tekrar_ac'>(
    isClosedEvrak ? 'tekrar_ac' : evrak?.yon === 'verilen' ? 'ode' : 'tahsil_et'
  )
  const [actionTutar, setActionTutar] = useState(() =>
    evrak ? String(Number(evrak.kalan_tutar || evrak.tutar || 0)) : ''
  )
  const [odemeTarihi, setOdemeTarihi] = useState(() => new Date().toISOString().slice(0, 10))
  const [kanal, setKanal] = useState(odemeKanallari[0] || 'GENEL KASA')
  const [ciroCari, setCiroCari] = useState<CariHesapRow | null>(null)
  const [ciroQuery, setCiroQuery] = useState('')
  const [ciroResults, setCiroResults] = useState<CariHesapRow[]>([])
  const [ciroCariyeIsle, setCiroCariyeIsle] = useState(true)
  const [protestoCariyeIsle, setProtestoCariyeIsle] = useState(false)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    fetch('/api/kur')
      .then((r) => r.json())
      .then((k) => setLiveRates({ USD: Number(k?.USD) || 48.4, EUR: Number(k?.EUR) || 56.2 }))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (mode !== 'create' || fixedCari || cariQuery.trim().length < 2) {
      setCariResults([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const res = await authFetch(
          `/api/admin/cari?sirket=${encodeURIComponent(sirket)}&durum=hepsi&q=${encodeURIComponent(cariQuery.trim())}&pageSize=10`
        )
        const json = await res.json()
        if (res.ok) setCariResults(json.items || [])
      } catch {}
    }, 220)
    return () => clearTimeout(t)
  }, [cariQuery, mode, fixedCari, sirket, authFetch])

  useEffect(() => {
    if (mode !== 'action' || aksiyon !== 'ciro_et' || ciroQuery.trim().length < 2) {
      setCiroResults([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const res = await authFetch(
          `/api/admin/cari?sirket=${encodeURIComponent(sirket)}&durum=hepsi&q=${encodeURIComponent(ciroQuery.trim())}&pageSize=10`
        )
        const json = await res.json()
        if (res.ok) setCiroResults(json.items || [])
      } catch {}
    }, 220)
    return () => clearTimeout(t)
  }, [ciroQuery, aksiyon, mode, sirket, authFetch])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!selectedCari) {
      setError('Lütfen bir firma / kişi seçin.')
      return
    }
    if (!(Number(tutar) > 0)) {
      setError('Lütfen 0\'dan büyük bir tutar girin.')
      return
    }
    if (paraBirimi !== 'TRY' && !(Number(kur) > 0)) {
      setError(`${paraBirimi} için geçerli bir döviz kuru girin.`)
      return
    }
    setSaving(true)
    try {
      const res = await authFetch('/api/admin/cari/cek-senet', {
        method: 'POST',
        body: JSON.stringify({
          sirket_kodu: sirket,
          cari_kodu: selectedCari.cari_kodu,
          evrak_turu_kodu: evrakTuruKodu,
          evrak_no: evrakNo.trim() || undefined,
          tutar: Number(tutar),
          para_birimi: paraBirimi,
          doviz_kuru: paraBirimi !== 'TRY' ? Number(kur) : undefined,
          tarih,
          vade_tarihi: vadeTarihi,
          banka_adi: bankaAdi.trim() || undefined,
          banka_subesi: bankaSubesi.trim() || undefined,
          borclu_unvan: borcluUnvan.trim() || undefined,
          notlar: notlar.trim() || undefined,
          cariye_isle: cariyeIsle,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || 'Çek / senet kaydedilemedi.')
        return
      }
      onSuccess(`${json.item?.evrak_turu || 'Evrak'} kaydedildi (${json.item?.evrak_no || ''}).`)
      onClose()
    } catch {
      setError('Sunucu bağlantı hatası.')
    } finally {
      setSaving(false)
    }
  }

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!evrak) return
    setError(null)
    if (aksiyon === 'ciro_et' && !ciroCari) {
      setError('Ciro edilecek tedarikçi firmayı seçin.')
      return
    }
    setSaving(true)
    try {
      const res = await authFetch('/api/admin/cari/cek-senet', {
        method: 'PATCH',
        body: JSON.stringify({
          id: evrak.id,
          aksiyon,
          tutar: aksiyon === 'tahsil_et' || aksiyon === 'ode' ? Number(actionTutar) : undefined,
          odeme_tarihi: odemeTarihi,
          kanal: kanal.trim() || undefined,
          ciro_cari_kodu: ciroCari?.cari_kodu,
          ciro_cariye_isle: ciroCariyeIsle,
          protesto_cariye_isle: protestoCariyeIsle,
          notlar: notlar.trim() || undefined,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || 'İşlem güncellenemedi.')
        return
      }
      onSuccess(`Evrak durumu güncellendi: ${json.item?.evrak_durumu || ''}`)
      onClose()
    } catch {
      setError('Sunucu bağlantı hatası.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!evrak || !window.confirm('Bu web çek / senet kaydı ve bağlı cari hareketleri silinecek. Emin misiniz?')) return
    setSaving(true)
    try {
      const res = await authFetch(`/api/admin/cari/cek-senet?id=${encodeURIComponent(evrak.id)}`, {
        method: 'DELETE',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || 'Evrak silinemedi.')
        return
      }
      onSuccess('Çek / senet kaydı silindi.')
      onClose()
    } catch {
      setError('Sunucu bağlantı hatası.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="cari-root fixed inset-0 z-[140] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#0F0F0F] border border-white/15 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#141414] border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center">
              <CreditCard className="w-4 h-4 text-purple-400" />
            </div>
            <div>
              <h3 className="font-display font-black text-base uppercase tracking-wider text-white flex items-center gap-1.5">
                {mode === 'create' ? 'Yeni Çek / Senet Ekle' : 'Çek / Senet İşlemi'}
                <CariHelpTip
                  title="Çek & Senet Yönetimi"
                  description={'• Yeni evrak eklerken "Cari bakiyesine işle" açıksa tutar otomatik firma ekstresine yansır.\n• Açık evrakları kısmi/tam Tahsil Et, Öde, başka firmaya Ciro Et veya Karşılıksız olarak işaretleyebilirsiniz.'}
                />
              </h3>
              <p className="text-[11px] text-white/50">
                {mode === 'create'
                  ? 'Alınan veya verilen çek / senet kaydı'
                  : `${evrak?.evrak_no || ''} · ${evrak?.cari_unvan || evrak?.cari_kodu || ''}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-[#181818] hover:bg-white/10 text-white/70 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'create' ? (
          <form onSubmit={handleCreate} className="p-5 space-y-3.5 overflow-y-auto">
            {error && (
              <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              {[
                { code: 1, label: 'Müşteri Çeki (Alınan)' },
                { code: 3, label: 'Müşteri Senedi (Alınan)' },
                { code: 2, label: 'Kendi Çekimiz (Verilen)' },
                { code: 4, label: 'Verilen Senet' },
              ].map((t) => (
                <button
                  key={t.code}
                  type="button"
                  onClick={() => setEvrakTuruKodu(t.code)}
                  className={`px-3 py-2 rounded-lg text-[11px] font-bold border transition-colors ${
                    evrakTuruKodu === t.code
                      ? t.code === 1 || t.code === 3
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-amber-600 border-amber-600 text-white'
                      : 'bg-[#181818] border-white/10 text-white/65 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {!fixedCari && (
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Firma / Kişi *
                </label>
                {selectedCari ? (
                  <div className="flex items-center justify-between bg-[#181818] border border-white/10 rounded-lg px-3 py-2 text-xs">
                    <span className="font-semibold text-white truncate">
                      {selectedCari.unvan} ({selectedCari.cari_kodu})
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedCari(null)}
                      className="text-white/40 hover:text-white ml-2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={cariQuery}
                      onChange={(e) => setCariQuery(e.target.value)}
                      placeholder="Firma adı veya cari kodu ara..."
                      className="input-dark rounded-lg pl-8 pr-3 py-2 text-xs"
                    />
                    {cariResults.length > 0 && (
                      <div className="mt-1 max-h-36 overflow-y-auto rounded-lg border border-white/10 bg-[#181818] divide-y divide-white/5">
                        {cariResults.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedCari({ cari_kodu: c.cari_kodu, unvan: c.unvan })
                              setCariQuery('')
                              setCariResults([])
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-white/10 text-xs"
                          >
                            <div className="font-semibold text-white truncate">{c.unvan}</div>
                            <div className="text-[10px] font-mono text-white/45">{c.cari_kodu}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Para Birimi
                </label>
                <select
                  value={paraBirimi}
                  onChange={(e) => {
                    const next = e.target.value as 'TRY' | 'EUR' | 'USD'
                    setParaBirimi(next)
                    if (next === 'TRY') setKur('')
                    else setKur(String(next === 'EUR' ? liveRates.EUR : liveRates.USD))
                  }}
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                >
                  <option value="TRY">₺ TRY</option>
                  <option value="EUR">€ EUR</option>
                  <option value="USD">$ USD</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Tutar ({paraBirimi}) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={tutar}
                  onChange={(e) => setTutar(e.target.value)}
                  placeholder="0.00"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
              {paraBirimi !== 'TRY' && (
                <div>
                  <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                    Kur (₺) *
                  </label>
                  <input
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    required
                    value={kur}
                    onChange={(e) => setKur(e.target.value)}
                    className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                  />
                </div>
              )}
              <div className={paraBirimi !== 'TRY' ? 'col-span-2 sm:col-span-3' : ''}>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Evrak No
                </label>
                <input
                  type="text"
                  value={evrakNo}
                  onChange={(e) => setEvrakNo(e.target.value)}
                  placeholder="Otomatik"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Düzenleme Tarihi
                </label>
                <input
                  type="date"
                  value={tarih}
                  onChange={(e) => setTarih(e.target.value)}
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Vade Tarihi *
                </label>
                <input
                  type="date"
                  required
                  value={vadeTarihi}
                  onChange={(e) => setVadeTarihi(e.target.value)}
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Banka Adı
                </label>
                <input
                  type="text"
                  value={bankaAdi}
                  onChange={(e) => setBankaAdi(e.target.value)}
                  placeholder="Örn: Ziraat / Akbank"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Şube / Keşideci
                </label>
                <input
                  type="text"
                  value={bankaSubesi}
                  onChange={(e) => setBankaSubesi(e.target.value)}
                  placeholder="Opsiyonel"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Asıl Borçlu (Varsa)
                </label>
                <input
                  type="text"
                  value={borcluUnvan}
                  onChange={(e) => setBorcluUnvan(e.target.value)}
                  placeholder="Boşsa firma ünvanı kullanılır"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Not
                </label>
                <input
                  type="text"
                  value={notlar}
                  onChange={(e) => setNotlar(e.target.value)}
                  placeholder="Opsiyonel açıklama"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-white/85 font-semibold cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={cariyeIsle}
                onChange={(e) => setCariyeIsle(e.target.checked)}
                className="accent-brand-red"
              />
              Cari hesap ekstresine ve bakiyesine otomatik işle
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#181818] border border-white/10 text-xs font-semibold text-white/80"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                {saving ? 'Kaydediliyor...' : 'Evrakı Kaydet'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleAction} className="p-5 space-y-3.5 overflow-y-auto">
            {error && (
              <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}

            {evrak && (
              <div className="bg-[#141414] border border-white/10 rounded-xl p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-white">{evrak.evrak_turu} · {evrak.evrak_no || '—'}</div>
                  <div className="text-white/50 text-[11px] mt-0.5">
                    Durum: {evrak.evrak_durumu} · Vade:{' '}
                    {evrak.vade_tarihi ? new Date(evrak.vade_tarihi).toLocaleDateString('tr-TR') : '—'}
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="font-bold text-white">{formatCariTl(evrak.tutar)}</div>
                  <div className="text-[10px] text-amber-400">
                    Kalan: {formatCariTl(evrak.acik_mi ? evrak.kalan_tutar || evrak.tutar : 0)}
                  </div>
                </div>
              </div>
            )}

            {isClosedEvrak && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 text-xs text-amber-300">
                Bu evrak kapalı ({evrak?.evrak_durumu}). Yeniden tahsil, ödeme veya ciro yapmak için önce &quot;Tekrar Aç&quot; işlemini uygulayın.
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              {evrak?.yon === 'alinan' ? (
                <>
                  <button
                    type="button"
                    disabled={isClosedEvrak}
                    onClick={() => setAksiyon('tahsil_et')}
                    className={`px-3 py-2 rounded-lg text-xs font-bold border disabled:opacity-40 disabled:cursor-not-allowed ${
                      aksiyon === 'tahsil_et'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-[#181818] border-white/10 text-white/65'
                    }`}
                  >
                    Tahsil Edildi
                  </button>
                  <button
                    type="button"
                    disabled={isClosedEvrak}
                    onClick={() => setAksiyon('ciro_et')}
                    className={`px-3 py-2 rounded-lg text-xs font-bold border disabled:opacity-40 disabled:cursor-not-allowed ${
                      aksiyon === 'ciro_et'
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'bg-[#181818] border-white/10 text-white/65'
                    }`}
                  >
                    Ciro Et
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={isClosedEvrak}
                  onClick={() => setAksiyon('ode')}
                  className={`px-3 py-2 rounded-lg text-xs font-bold border disabled:opacity-40 disabled:cursor-not-allowed ${
                    aksiyon === 'ode'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-[#181818] border-white/10 text-white/65'
                  }`}
                >
                  Ödendi İşaretle
                </button>
              )}
              <button
                type="button"
                onClick={() => setAksiyon('karsiliksiz')}
                className={`px-3 py-2 rounded-lg text-xs font-bold border ${
                  aksiyon === 'karsiliksiz'
                    ? 'bg-red-600 border-red-600 text-white'
                    : 'bg-[#181818] border-white/10 text-white/65'
                }`}
              >
                Karşılıksız / Protesto
              </button>
              <button
                type="button"
                onClick={() => setAksiyon('tekrar_ac')}
                className={`px-3 py-2 rounded-lg text-xs font-bold border ${
                  aksiyon === 'tekrar_ac'
                    ? 'bg-amber-600 border-amber-600 text-white'
                    : 'bg-[#181818] border-white/10 text-white/65'
                }`}
              >
                Tekrar Aç
              </button>
            </div>

            {(aksiyon === 'tahsil_et' || aksiyon === 'ode') && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                    Tutar (Kısmi veya Tam)
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={actionTutar}
                    onChange={(e) => setActionTutar(e.target.value)}
                    className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                    Tarih
                  </label>
                  <input
                    type="date"
                    value={odemeTarihi}
                    onChange={(e) => setOdemeTarihi(e.target.value)}
                    className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                    Kasa / Banka
                  </label>
                  <input
                    list="cs-kanallar"
                    value={kanal}
                    onChange={(e) => setKanal(e.target.value)}
                    className="input-dark rounded-lg px-2.5 py-2 text-xs"
                  />
                  <datalist id="cs-kanallar">
                    {(odemeKanallari.length > 0
                      ? odemeKanallari
                      : ['GENEL KASA', 'AKBANK - TL', 'KUVEYT TÜRK - TL', 'ZİRAAT TL']
                    ).map((k) => (
                      <option key={k} value={k} />
                    ))}
                  </datalist>
                </div>
              </div>
            )}

            {aksiyon === 'ciro_et' && (
              <div className="space-y-2">
                <label className="block text-[10px] uppercase text-white/50 font-semibold">
                  Ciro Edilecek Tedarikçi *
                </label>
                {ciroCari ? (
                  <div className="flex items-center justify-between bg-[#181818] border border-white/10 rounded-lg px-3 py-2 text-xs">
                    <span className="font-semibold text-white">{ciroCari.unvan}</span>
                    <button type="button" onClick={() => setCiroCari(null)} className="text-white/40 hover:text-white">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={ciroQuery}
                      onChange={(e) => setCiroQuery(e.target.value)}
                      placeholder="Tedarikçi firma ara..."
                      className="input-dark rounded-lg pl-8 pr-3 py-2 text-xs"
                    />
                    {ciroResults.length > 0 && (
                      <div className="mt-1 max-h-36 overflow-y-auto rounded-lg border border-white/10 bg-[#181818] divide-y divide-white/5">
                        {ciroResults.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setCiroCari(c)
                              setCiroQuery('')
                              setCiroResults([])
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-white/10 text-xs"
                          >
                            <div className="font-semibold text-white truncate">{c.unvan}</div>
                            <div className="text-[10px] font-mono text-white/45">{c.cari_kodu}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ciroCariyeIsle}
                    onChange={(e) => setCiroCariyeIsle(e.target.checked)}
                    className="accent-brand-red"
                  />
                  Tedarikçinin cari hesabına ödeme (borç) olarak işle
                </label>
              </div>
            )}

            {aksiyon === 'karsiliksiz' && evrak?.yon === 'alinan' && (
              <label className="flex items-center gap-2 text-xs text-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={protestoCariyeIsle}
                  onChange={(e) => setProtestoCariyeIsle(e.target.checked)}
                  className="accent-brand-red"
                />
                Müşterinin cari hesabına karşılıksız iade borcu olarak geri yaz
              </label>
            )}

            <input
              type="text"
              value={notlar}
              onChange={(e) => setNotlar(e.target.value)}
              placeholder="İşlem notu (opsiyonel)"
              className="input-dark rounded-lg px-2.5 py-2 text-xs"
            />

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/10">
              {evrak && Number(evrak.kaynak_blkodu) < 0 ? (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving}
                  className="px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-400 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Evrakı Sil
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-[#181818] border border-white/10 text-xs font-semibold text-white/80"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  {saving ? 'İşleniyor...' : 'Güncelle'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
