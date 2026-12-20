'use client'

import { useEffect, useState } from 'react'
import { Check, FileText, Package, Plus, Printer, Search, Trash2, X } from 'lucide-react'
import CariHelpTip from './CariHelpTip'
import {
  buildCariFaturaHtml,
  formatCariCurrency,
  formatCariTl,
  type CariFaturaRow,
  type CariHesapRow,
} from '@/lib/cari-utils'

type BelgeTipi = 'satis' | 'alis' | 'satis_iade' | 'alis_iade'

interface LineItem {
  localId: string
  urun_id: string | null
  stok_kodu: string | null
  urun_adi: string
  miktar: number
  birim: string
  birim_fiyat: number
  iskonto_orani: number
  kdv_orani: number
  mevcut_stok: number | null
}

interface CatalogProduct {
  id: string
  ad: string
  model_kodu?: string | null
  barkod?: string | null
  marka?: string | null
  stok_adedi?: number | null
  fiyat?: number | null
  para_birimi?: string | null
  tl_fiyat?: number | null
}

interface Props {
  sirket: string
  cari: CariHesapRow
  odemeKanallari?: string[]
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onCreated: (fatura: CariFaturaRow) => void
}

const BELGE_META: Record<BelgeTipi, { label: string; desc: string; color: string; stokNote: string }> = {
  satis: {
    label: 'Satış Faturası',
    desc: 'Cariye BORÇ (+) yazılır',
    color: 'bg-brand-red border-brand-red text-white',
    stokNote: 'Katalog ürünlerinin stoğu AZALIR (-)',
  },
  alis: {
    label: 'Alış / Mal Kabul',
    desc: 'Tedarikçiye BORCUMUZ (Alacak -) yazılır',
    color: 'bg-emerald-600 border-emerald-600 text-white',
    stokNote: 'Katalog ürünlerinin stoğu ARTAR (+)',
  },
  satis_iade: {
    label: 'Satış İade',
    desc: 'Müşteriden iade alınır (Alacak -)',
    color: 'bg-sky-600 border-sky-600 text-white',
    stokNote: 'Katalog ürünlerinin stoğu ARTAR (+)',
  },
  alis_iade: {
    label: 'Alış İade',
    desc: 'Tedarikçiye iade edilir (Borç +)',
    color: 'bg-amber-600 border-amber-600 text-white',
    stokNote: 'Katalog ürünlerinin stoğu AZALIR (-)',
  },
}

export default function CariDirectInvoiceModal({
  sirket,
  cari,
  odemeKanallari = [],
  authFetch,
  onClose,
  onCreated,
}: Props) {
  const [belgeTipi, setBelgeTipi] = useState<BelgeTipi>('satis')
  const [paraBirimi, setParaBirimi] = useState<'TRY' | 'EUR' | 'USD'>('TRY')
  const [kur, setKur] = useState('')
  const [liveRates, setLiveRates] = useState<{ USD: number; EUR: number }>({ USD: 48.4, EUR: 56.2 })

  const [faturaNo, setFaturaNo] = useState('')
  const [tarih, setTarih] = useState(() => new Date().toISOString().slice(0, 10))
  const [vadeTarihi, setVadeTarihi] = useState(() => {
    const d = new Date()
    if (Number(cari.vade_gun || 0) > 0) d.setDate(d.getDate() + Number(cari.vade_gun))
    return d.toISOString().slice(0, 10)
  })
  const [aciklama, setAciklama] = useState('')
  const [stokIslesin, setStokIslesin] = useState(true)
  const [stokYetersizIzin, setStokYetersizIzin] = useState(false)

  const [pesinTutar, setPesinTutar] = useState('')
  const [pesinKanal, setPesinKanal] = useState(odemeKanallari[0] || 'GENEL KASA')

  const [lines, setLines] = useState<LineItem[]>([])
  const [prodQuery, setProdQuery] = useState('')
  const [prodResults, setProdResults] = useState<CatalogProduct[]>([])
  const [searchingProd, setSearchingProd] = useState(false)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdFatura, setCreatedFatura] = useState<CariFaturaRow | null>(null)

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
    if (prodQuery.trim().length < 2) {
      setProdResults([])
      return
    }
    const t = setTimeout(async () => {
      setSearchingProd(true)
      try {
        const res = await authFetch(
          `/api/admin/magaza/ara?q=${encodeURIComponent(prodQuery.trim())}&limit=10`
        )
        const json = await res.json()
        if (res.ok) setProdResults(json.items || [])
      } finally {
        setSearchingProd(false)
      }
    }, 250)
    return () => clearTimeout(t)
  }, [prodQuery, authFetch])

  const fxRate = paraBirimi === 'TRY' ? 1 : Number(kur) || 0

  const addCatalogProduct = (p: CatalogProduct) => {
    const rawTl = Number(p.tl_fiyat || 0)
    const rawFiyat = Number(p.fiyat || 0)
    let defaultPrice = rawTl > 0 ? rawTl : rawFiyat
    if (paraBirimi !== 'TRY' && fxRate > 0 && rawTl > 0) {
      defaultPrice = Math.round((rawTl / fxRate) * 100) / 100
    }
    setLines((prev) => [
      ...prev,
      {
        localId: `${Date.now()}-${Math.random()}`,
        urun_id: p.id,
        stok_kodu: p.model_kodu || p.barkod || null,
        urun_adi: p.ad,
        miktar: 1,
        birim: 'ADET',
        birim_fiyat: defaultPrice,
        iskonto_orani: Number(cari.sabit_iskonto || 0),
        kdv_orani: 20,
        mevcut_stok: typeof p.stok_adedi === 'number' ? p.stok_adedi : null,
      },
    ])
    setProdQuery('')
    setProdResults([])
  }

  const addManualLine = () => {
    setLines((prev) => [
      ...prev,
      {
        localId: `${Date.now()}-${Math.random()}`,
        urun_id: null,
        stok_kodu: null,
        urun_adi: '',
        miktar: 1,
        birim: 'ADET',
        birim_fiyat: 0,
        iskonto_orani: Number(cari.sabit_iskonto || 0),
        kdv_orani: 20,
        mevcut_stok: null,
      },
    ])
  }

  const updateLine = (localId: string, patch: Partial<LineItem>) => {
    setLines((prev) => prev.map((l) => (l.localId === localId ? { ...l, ...patch } : l)))
  }

  const removeLine = (localId: string) => {
    setLines((prev) => prev.filter((l) => l.localId !== localId))
  }

  const totals = lines.reduce(
    (acc, l) => {
      const brut = l.miktar * l.birim_fiyat
      const net = brut * (1 - l.iskonto_orani / 100)
      const kdv = net * (l.kdv_orani / 100)
      return {
        brut: acc.brut + brut,
        isk: acc.isk + (brut - net),
        kdv: acc.kdv + kdv,
        genel: acc.genel + net + kdv,
      }
    },
    { brut: 0, isk: 0, kdv: 0, genel: 0 }
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (lines.length === 0) {
      setError('Lütfen en az 1 ürün veya hizmet satırı ekleyin.')
      return
    }
    if (lines.some((l) => !l.urun_adi.trim() || !(l.miktar > 0))) {
      setError('Tüm satırlarda ürün adı ve 0\'dan büyük miktar olmalıdır.')
      return
    }
    if (paraBirimi !== 'TRY' && !(fxRate > 0)) {
      setError(`${paraBirimi} faturası için geçerli döviz kuru girin.`)
      return
    }

    setSaving(true)
    try {
      const res = await authFetch('/api/admin/cari/fatura', {
        method: 'POST',
        body: JSON.stringify({
          sirket_kodu: sirket,
          cari_kodu: cari.cari_kodu,
          belge_tipi: belgeTipi,
          para_birimi: paraBirimi,
          doviz_kuru: paraBirimi !== 'TRY' ? fxRate : undefined,
          fatura_no: faturaNo.trim() || undefined,
          tarih,
          vade_tarihi: vadeTarihi,
          aciklama: aciklama.trim() || undefined,
          stok_islesin: stokIslesin,
          stok_yetersiz_izin: stokYetersizIzin,
          pesin_odeme_tutar: Number(pesinTutar) > 0 ? Number(pesinTutar) : 0,
          pesin_odeme_kanali: pesinKanal,
          kalemler: lines.map((l) => ({
            urun_id: l.urun_id,
            stok_kodu: l.stok_kodu,
            urun_adi: l.urun_adi.trim(),
            miktar: l.miktar,
            birim: l.birim,
            birim_fiyat: l.birim_fiyat,
            iskonto_orani: l.iskonto_orani,
            kdv_orani: l.kdv_orani,
          })),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(json.error || 'Fatura kaydedilemedi.')
        return
      }
      setCreatedFatura(json.fatura as CariFaturaRow)
      onCreated(json.fatura as CariFaturaRow)
    } catch {
      setError('Sunucu bağlantı hatası.')
    } finally {
      setSaving(false)
    }
  }

  const handlePrintCreated = () => {
    if (!createdFatura) return
    const html = buildCariFaturaHtml({
      cari,
      fatura: createdFatura,
      logoUrl: `${window.location.origin}/logo.png`,
    })
    const win = window.open('', '_blank', 'width=920,height=820')
    if (win) {
      win.document.write(html)
      win.document.close()
    }
  }

  const meta = BELGE_META[belgeTipi]

  return (
    <div
      className="cari-root fixed inset-0 z-[140] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-[#0F0F0F] border border-white/15 rounded-2xl shadow-2xl overflow-hidden max-h-[93vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#141414] border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-red/15 border border-brand-red/30 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-brand-red" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-black text-base uppercase tracking-wider text-white flex items-center gap-1.5">
                Doğrudan Fatura Girişi
                <CariHelpTip
                  title="Doğrudan Fatura & Stok"
                  description={'• Satış Faturası: Müşteriye borç yazar ve katalog ürünlerini stoktan düşer.\n• Alış / Mal Kabul: Tedarikçiden alınan ürünleri stoğa ekler.\n• Satış İade / Alış İade: Hem bakiye hem stok yönünü tersine işler.\n• Kesilen fatura istenirse Faturalar sekmesinden stok iadeli geri alınabilir.'}
                />
              </h3>
              <p className="text-[11px] text-white/50 truncate">{cari.unvan} ({cari.cari_kodu})</p>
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

        {createdFatura ? (
          <div className="p-8 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center">
              <Check className="w-7 h-7 text-emerald-400" />
            </div>
            <h4 className="font-display font-black text-lg text-white">
              {createdFatura.fatura_turu} Kaydedildi
            </h4>
            <p className="text-sm text-white/65 font-mono">
              #{createdFatura.fatura_no} · {formatCariTl(createdFatura.genel_toplam)}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handlePrintCreated}
                className="px-4 py-2.5 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" /> Fatura Yazdır
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/85 text-xs font-semibold"
              >
                Kapat
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
            {error && (
              <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-300">
                {error}
              </div>
            )}

            {/* Belge Türü Seçici */}
            <div className="space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['satis', 'alis', 'satis_iade', 'alis_iade'] as BelgeTipi[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setBelgeTipi(t)}
                    className={`px-3 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider border transition-colors ${
                      belgeTipi === t
                        ? BELGE_META[t].color
                        : 'bg-[#181818] border-white/10 text-white/65 hover:text-white'
                    }`}
                  >
                    {BELGE_META[t].label}
                  </button>
                ))}
              </div>
              <div className="text-[11px] text-white/55 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>• {meta.desc}</span>
                {stokIslesin && <span className="text-sky-400">• {meta.stokNote}</span>}
              </div>
            </div>

            {/* Üst Bilgi Satırı */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Fatura No
                </label>
                <input
                  type="text"
                  value={faturaNo}
                  onChange={(e) => setFaturaNo(e.target.value)}
                  placeholder="Otomatik"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Belge Tarihi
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
                  Vade Tarihi
                </label>
                <input
                  type="date"
                  value={vadeTarihi}
                  onChange={(e) => setVadeTarihi(e.target.value)}
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Para Birimi
                </label>
                <select
                  value={paraBirimi}
                  onChange={(e) => {
                    const next = e.target.value as 'TRY' | 'EUR' | 'USD'
                    const oldRate = paraBirimi === 'TRY' ? 1 : Number(kur) || (paraBirimi === 'EUR' ? liveRates.EUR : liveRates.USD)
                    const nextRate = next === 'TRY' ? 1 : next === 'EUR' ? liveRates.EUR : liveRates.USD
                    if (lines.length > 0 && oldRate > 0 && nextRate > 0 && next !== paraBirimi) {
                      setLines((prev) =>
                        prev.map((l) => ({
                          ...l,
                          birim_fiyat: Math.round(((l.birim_fiyat * oldRate) / nextRate) * 100) / 100,
                        }))
                      )
                    }
                    setParaBirimi(next)
                    if (next === 'TRY') setKur('')
                    else setKur(String(nextRate))
                  }}
                  className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                >
                  <option value="TRY">₺ TRY</option>
                  <option value="EUR">€ EUR</option>
                  <option value="USD">$ USD</option>
                </select>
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
              <div className={paraBirimi !== 'TRY' ? 'col-span-2 sm:col-span-5' : ''}>
                <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                  Açıklama
                </label>
                <input
                  type="text"
                  value={aciklama}
                  onChange={(e) => setAciklama(e.target.value)}
                  placeholder="Opsiyonel fatura notu"
                  className="input-dark rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            {/* Katalog Ürün Arama */}
            <div className="bg-[#141414] border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-brand-red absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={prodQuery}
                    onChange={(e) => setProdQuery(e.target.value)}
                    placeholder="Katalogdan ürün ara (ad, model kodu veya barkod)..."
                    className="input-dark rounded-lg pl-8 pr-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={addManualLine}
                  className="px-3 py-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/85 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 text-sky-400" /> Serbest Satır / Hizmet
                </button>
              </div>
              {searchingProd && (
                <div className="text-[11px] text-white/45 px-1">Aranıyor...</div>
              )}
              {prodResults.length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-lg border border-white/10 bg-[#181818] divide-y divide-white/5">
                  {prodResults.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addCatalogProduct(p)}
                      className="w-full text-left px-3 py-2 hover:bg-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{p.ad}</div>
                        <div className="text-[10px] font-mono text-white/45">
                          {[p.marka, p.model_kodu, p.barkod].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-emerald-400">
                          {p.tl_fiyat ? formatCariTl(p.tl_fiyat, false) : 'Fiyat yok'}
                        </div>
                        <div className="text-[10px] text-white/45">
                          Stok: {typeof p.stok_adedi === 'number' ? p.stok_adedi : '—'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Kalemler Tablosu */}
            <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
              {lines.length === 0 ? (
                <div className="py-10 text-center text-white/40 text-xs flex flex-col items-center gap-2">
                  <Package className="w-6 h-6 opacity-40" />
                  <span>Yukarıdan katalog ürünü arayın veya serbest hizmet satırı ekleyin.</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#181818] text-white/50 uppercase text-[10px]">
                      <tr>
                        <th className="px-3 py-2 min-w-[180px]">Ürün / Hizmet</th>
                        <th className="px-2 py-2 w-20">Miktar</th>
                        <th className="px-2 py-2 w-28">Birim ({paraBirimi})</th>
                        <th className="px-2 py-2 w-20">İsk. %</th>
                        <th className="px-2 py-2 w-20">KDV %</th>
                        <th className="px-3 py-2 text-right w-28">Toplam</th>
                        <th className="px-2 py-2 w-9" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {lines.map((l) => {
                        const net = l.miktar * l.birim_fiyat * (1 - l.iskonto_orani / 100)
                        const kdvli = net * (1 + l.kdv_orani / 100)
                        return (
                          <tr key={l.localId}>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={l.urun_adi}
                                onChange={(e) => updateLine(l.localId, { urun_adi: e.target.value })}
                                placeholder="Ürün veya hizmet adı"
                                className="input-dark rounded px-2 py-1.5 text-xs"
                              />
                              {l.urun_id && (
                                <div className="text-[10px] text-sky-400/80 mt-0.5 font-mono">
                                  Katalog ürünü · Mevcut stok: {l.mevcut_stok ?? '—'}
                                </div>
                              )}
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={l.miktar}
                                onChange={(e) =>
                                  updateLine(l.localId, { miktar: Number(e.target.value) || 0 })
                                }
                                className="input-dark rounded px-2 py-1.5 text-xs font-mono"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={l.birim_fiyat}
                                onChange={(e) =>
                                  updateLine(l.localId, { birim_fiyat: Number(e.target.value) || 0 })
                                }
                                className="input-dark rounded px-2 py-1.5 text-xs font-mono"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.1"
                                value={l.iskonto_orani}
                                onChange={(e) =>
                                  updateLine(l.localId, { iskonto_orani: Number(e.target.value) || 0 })
                                }
                                className="input-dark rounded px-2 py-1.5 text-xs font-mono"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <select
                                value={l.kdv_orani}
                                onChange={(e) =>
                                  updateLine(l.localId, { kdv_orani: Number(e.target.value) })
                                }
                                className="input-dark rounded px-1.5 py-1.5 text-xs font-mono"
                              >
                                <option value={20}>%20</option>
                                <option value={10}>%10</option>
                                <option value={1}>%1</option>
                                <option value={0}>%0</option>
                              </select>
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-white whitespace-nowrap">
                              {formatCariCurrency(kdvli, paraBirimi)}
                            </td>
                            <td className="px-2 py-2">
                              <button
                                type="button"
                                onClick={() => removeLine(l.localId)}
                                className="p-1 text-white/40 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Stok Ayarı, Peşinat ve Toplam */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div className="space-y-2.5 bg-[#141414] border border-white/10 rounded-xl p-3.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-white/85 font-semibold">
                  <input
                    type="checkbox"
                    checked={stokIslesin}
                    onChange={(e) => setStokIslesin(e.target.checked)}
                    className="accent-brand-red"
                  />
                  Katalog ürünlerinin stoklarını otomatik güncelle
                </label>
                {stokIslesin && (belgeTipi === 'satis' || belgeTipi === 'alis_iade') && (
                  <label className="flex items-center gap-2 cursor-pointer text-white/60 text-[11px] pl-5">
                    <input
                      type="checkbox"
                      checked={stokYetersizIzin}
                      onChange={(e) => setStokYetersizIzin(e.target.checked)}
                      className="accent-brand-red"
                    />
                    Yetersiz stokta da işleme izin ver
                  </label>
                )}
                <div className="pt-2 border-t border-white/5 grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase text-white/50 mb-1">
                      Peşin Tahsilat / Ödeme ({paraBirimi})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={pesinTutar}
                      onChange={(e) => setPesinTutar(e.target.value)}
                      placeholder="0.00 (Opsiyonel)"
                      className="input-dark rounded-lg px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase text-white/50 mb-1">
                      Kasa / Banka Kanalı
                    </label>
                    <input
                      list="fatura-odeme-kanallari"
                      value={pesinKanal}
                      onChange={(e) => setPesinKanal(e.target.value)}
                      className="input-dark rounded-lg px-2.5 py-1.5 text-xs"
                    />
                    <datalist id="fatura-odeme-kanallari">
                      {(odemeKanallari.length > 0
                        ? odemeKanallari
                        : ['GENEL KASA', 'AKBANK - TL', 'KUVEYT TÜRK - TL', 'ZİRAAT TL', 'QNB POS']
                      ).map((k) => (
                        <option key={k} value={k} />
                      ))}
                    </datalist>
                  </div>
                </div>
              </div>

              <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-white/60">
                  <span>Ara Toplam</span>
                  <span className="font-mono">{formatCariCurrency(totals.brut, paraBirimi)}</span>
                </div>
                {totals.isk > 0.01 && (
                  <div className="flex justify-between text-amber-400">
                    <span>İskonto</span>
                    <span className="font-mono">-{formatCariCurrency(totals.isk, paraBirimi)}</span>
                  </div>
                )}
                <div className="flex justify-between text-white/60">
                  <span>KDV Toplamı</span>
                  <span className="font-mono">{formatCariCurrency(totals.kdv, paraBirimi)}</span>
                </div>
                <div className="flex justify-between text-base font-display font-black text-white pt-2 border-t border-white/10">
                  <span>GENEL TOPLAM</span>
                  <span className="font-mono text-brand-red">
                    {formatCariCurrency(totals.genel, paraBirimi)}
                  </span>
                </div>
                {paraBirimi !== 'TRY' && fxRate > 0 && (
                  <div className="text-right text-[11px] font-mono text-sky-400">
                    ≈ {formatCariTl(totals.genel * fxRate)}
                  </div>
                )}
                {belgeTipi === 'satis' &&
                  Number(cari.kredi_limiti || 0) > 0 &&
                  Number(cari.aktif_bakiye || 0) + totals.genel * (paraBirimi === 'TRY' ? 1 : fxRate) >
                    Number(cari.kredi_limiti || 0) + 0.01 && (
                    <div className="mt-2 rounded-lg bg-rose-500/15 border border-rose-500/40 px-2.5 py-1.5 text-[11px] text-rose-300 font-semibold">
                      Uyarı: Bu satış sonrası bakiye, tanımlı kredi limitini ({formatCariTl(cari.kredi_limiti, false)}) aşacak.
                    </div>
                  )}
              </div>
            </div>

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
                disabled={saving || lines.length === 0}
                className="px-5 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                {saving ? 'Kaydediliyor...' : `${meta.label} Kaydet`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
