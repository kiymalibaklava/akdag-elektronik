'use client'

import { useEffect, useState } from 'react'
import { ArrowLeftRight, Check, Search, X } from 'lucide-react'
import CariHelpTip from './CariHelpTip'
import { formatCariTl, type CariHesapRow } from '@/lib/cari-utils'

interface Props {
  sirket: string
  initialBorclanan?: CariHesapRow | null
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onSuccess: (msg: string) => void
}

export default function CariVirmanModal({
  sirket,
  initialBorclanan = null,
  authFetch,
  onClose,
  onSuccess,
}: Props) {
  const [borclanan, setBorclanan] = useState<CariHesapRow | null>(initialBorclanan)
  const [alacaklanan, setAlacaklanan] = useState<CariHesapRow | null>(null)

  const [borcQuery, setBorcQuery] = useState('')
  const [borcResults, setBorcResults] = useState<CariHesapRow[]>([])
  const [alacakQuery, setAlacakQuery] = useState('')
  const [alacakResults, setAlacakResults] = useState<CariHesapRow[]>([])

  const [paraBirimi, setParaBirimi] = useState<'TRY' | 'EUR' | 'USD'>('TRY')
  const [tutar, setTutar] = useState('')
  const [kur, setKur] = useState('')
  const [liveRates, setLiveRates] = useState<{ USD: number; EUR: number }>({ USD: 48.4, EUR: 56.2 })
  const [tarih, setTarih] = useState(() => new Date().toISOString().slice(0, 10))
  const [evrakNo, setEvrakNo] = useState('')
  const [aciklama, setAciklama] = useState('')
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
      .then((k) => {
        setLiveRates({ USD: Number(k?.USD) || 48.4, EUR: Number(k?.EUR) || 56.2 })
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (borcQuery.trim().length < 2) {
      setBorcResults([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const res = await authFetch(
          `/api/admin/cari?sirket=${encodeURIComponent(sirket)}&durum=hepsi&q=${encodeURIComponent(borcQuery.trim())}&pageSize=12`
        )
        const json = await res.json()
        if (res.ok) setBorcResults(json.items || [])
      } catch {}
    }, 220)
    return () => clearTimeout(t)
  }, [borcQuery, sirket, authFetch])

  useEffect(() => {
    if (alacakQuery.trim().length < 2) {
      setAlacakResults([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const res = await authFetch(
          `/api/admin/cari?sirket=${encodeURIComponent(sirket)}&durum=hepsi&q=${encodeURIComponent(alacakQuery.trim())}&pageSize=12`
        )
        const json = await res.json()
        if (res.ok) setAlacakResults(json.items || [])
      } catch {}
    }, 220)
    return () => clearTimeout(t)
  }, [alacakQuery, sirket, authFetch])

  const parsedTutar = Number(tutar) || 0
  const parsedKur = Number(kur) || 0
  const tlEffect =
    paraBirimi === 'TRY' ? parsedTutar : parsedTutar > 0 && parsedKur > 0 ? parsedTutar * parsedKur : 0

  const handleSwap = () => {
    const tmp = borclanan
    setBorclanan(alacaklanan)
    setAlacaklanan(tmp)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!borclanan || !alacaklanan) {
      setError('Lütfen her iki firma / kişi hesabını seçin.')
      return
    }
    if (borclanan.cari_kodu === alacaklanan.cari_kodu) {
      setError('Aynı cari hesap arasında virman yapılamaz.')
      return
    }
    if (!(parsedTutar > 0)) {
      setError('Lütfen 0\'dan büyük bir tutar girin.')
      return
    }
    if (paraBirimi !== 'TRY' && !(parsedKur > 0)) {
      setError(`${paraBirimi} virmanı için geçerli bir döviz kuru girin.`)
      return
    }

    setSaving(true)
    try {
      const res = await authFetch('/api/admin/cari/virman', {
        method: 'POST',
        body: JSON.stringify({
          sirket_kodu: sirket,
          borclanan_cari_kodu: borclanan.cari_kodu,
          alacaklanan_cari_kodu: alacaklanan.cari_kodu,
          tutar: parsedTutar,
          para_birimi: paraBirimi,
          doviz_kuru: paraBirimi !== 'TRY' ? parsedKur : undefined,
          tarih,
          evrak_no: evrakNo.trim() || undefined,
          aciklama: aciklama.trim() || undefined,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || 'Virman işlemi kaydedilemedi.')
        return
      }
      onSuccess(
        `Virman kaydedildi (${json.evrak_no}): ${borclanan.unvan} ↔ ${alacaklanan.unvan}`
      )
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
        className="w-full max-w-2xl bg-[#0F0F0F] border border-white/15 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#141414] border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center">
              <ArrowLeftRight className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h3 className="font-display font-black text-base uppercase tracking-wider text-white flex items-center gap-1.5">
                Cari Virman / Mahsup
                <CariHelpTip
                  title="Virman / Mahsup Nedir?"
                  description={'İki cari hesap arasında nakit girip çıkmadan bakiye aktarımı yapar.\nÖrneğin bir müşterinin ödemesini başka bir firmanın hesabına aktarmak veya iki hesabı mahsuplaştırmak için kullanılır.\nHer iki tarafa tek seferde karşılıklı kayıt düşülür ve istenirse tek tıkla geri alınabilir.'}
                />
              </h3>
              <p className="text-[11px] text-white/50">
                İki firma / kişi arasında karşılıklı bakiye transferi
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* İki Cari Seçici */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-start">
            {/* Borçlanacak Cari */}
            <div className="bg-[#141414] border border-white/10 rounded-xl p-3 space-y-2">
              <div className="text-[10px] uppercase font-bold tracking-wider text-brand-red">
                1. Borçlanacak Cari (+)
              </div>
              {borclanan ? (
                <div className="bg-[#181818] border border-white/10 rounded-lg p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{borclanan.unvan}</div>
                      <div className="text-[10px] font-mono text-white/45">{borclanan.cari_kodu}</div>
                      <div className="text-[11px] font-mono mt-1 text-white/75">
                        Mevcut: {formatCariTl(borclanan.aktif_bakiye)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBorclanan(null)}
                      className="text-white/40 hover:text-white p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-white/40 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={borcQuery}
                    onChange={(e) => setBorcQuery(e.target.value)}
                    placeholder="Firma adı veya kod ara..."
                    className="input-dark rounded-lg pl-8 pr-2.5 py-2 text-xs"
                  />
                  {borcResults.length > 0 && (
                    <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-white/10 bg-[#181818] divide-y divide-white/5">
                      {borcResults.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setBorclanan(c)
                            setBorcQuery('')
                            setBorcResults([])
                          }}
                          className="w-full text-left px-2.5 py-2 hover:bg-white/10 text-xs"
                        >
                          <div className="font-semibold text-white truncate">{c.unvan}</div>
                          <div className="text-[10px] font-mono text-white/45">
                            {c.cari_kodu} · {formatCariTl(c.aktif_bakiye, false)}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Yer Değiştir */}
            <button
              type="button"
              onClick={handleSwap}
              title="İki cariyi yer değiştir"
              className="mx-auto md:mt-8 p-2 rounded-xl bg-[#181818] hover:bg-white/10 border border-white/10 text-sky-400"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>

            {/* Alacaklanacak Cari */}
            <div className="bg-[#141414] border border-white/10 rounded-xl p-3 space-y-2">
              <div className="text-[10px] uppercase font-bold tracking-wider text-emerald-400">
                2. Alacaklanacak Cari (-)
              </div>
              {alacaklanan ? (
                <div className="bg-[#181818] border border-white/10 rounded-lg p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{alacaklanan.unvan}</div>
                      <div className="text-[10px] font-mono text-white/45">{alacaklanan.cari_kodu}</div>
                      <div className="text-[11px] font-mono mt-1 text-white/75">
                        Mevcut: {formatCariTl(alacaklanan.aktif_bakiye)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAlacaklanan(null)}
                      className="text-white/40 hover:text-white p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-white/40 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={alacakQuery}
                    onChange={(e) => setAlacakQuery(e.target.value)}
                    placeholder="Firma adı veya kod ara..."
                    className="input-dark rounded-lg pl-8 pr-2.5 py-2 text-xs"
                  />
                  {alacakResults.length > 0 && (
                    <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-white/10 bg-[#181818] divide-y divide-white/5">
                      {alacakResults.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setAlacaklanan(c)
                            setAlacakQuery('')
                            setAlacakResults([])
                          }}
                          className="w-full text-left px-2.5 py-2 hover:bg-white/10 text-xs"
                        >
                          <div className="font-semibold text-white truncate">{c.unvan}</div>
                          <div className="text-[10px] font-mono text-white/45">
                            {c.cari_kodu} · {formatCariTl(c.aktif_bakiye, false)}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Tutar & Döviz */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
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
            {paraBirimi !== 'TRY' ? (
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
                  placeholder="56.20"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
            ) : (
              <div>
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
            )}
            <div>
              <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                İşlem Tarihi
              </label>
              <input
                type="date"
                value={tarih}
                onChange={(e) => setTarih(e.target.value)}
                className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {paraBirimi !== 'TRY' && (
              <div>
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
            )}
            <div className={paraBirimi !== 'TRY' ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                Açıklama
              </label>
              <input
                type="text"
                value={aciklama}
                onChange={(e) => setAciklama(e.target.value)}
                placeholder="Örn: Ortak hesap mahsuplaşması"
                className="input-dark rounded-lg px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          {/* Canlı Bakiye Önizlemesi */}
          {borclanan && alacaklanan && tlEffect > 0 && (
            <div className="bg-[#141414] border border-sky-500/35 rounded-xl p-3.5 space-y-2">
              <div className="text-[10px] uppercase font-bold tracking-wider text-sky-400">
                İşlem Sonrası Canlı Bakiye Önizlemesi ({formatCariTl(tlEffect)})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="bg-[#181818] rounded-lg p-2.5 border border-white/5">
                  <div className="font-semibold text-white truncate">{borclanan.unvan}</div>
                  <div className="font-mono text-[11px] mt-1 text-white/60">
                    {formatCariTl(borclanan.aktif_bakiye)}{' '}
                    <span className="text-brand-red font-bold">
                      → {formatCariTl(Number(borclanan.aktif_bakiye || 0) + tlEffect)}
                    </span>
                  </div>
                </div>
                <div className="bg-[#181818] rounded-lg p-2.5 border border-white/5">
                  <div className="font-semibold text-white truncate">{alacaklanan.unvan}</div>
                  <div className="font-mono text-[11px] mt-1 text-white/60">
                    {formatCariTl(alacaklanan.aktif_bakiye)}{' '}
                    <span className="text-emerald-400 font-bold">
                      → {formatCariTl(Number(alacaklanan.aktif_bakiye || 0) - tlEffect)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/80"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={saving || !borclanan || !alacaklanan || !(tlEffect > 0)}
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Kaydediliyor...' : 'Virmanı Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
