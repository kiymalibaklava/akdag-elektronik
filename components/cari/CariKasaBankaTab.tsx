'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Calendar,
  CreditCard,
  Download,
  Landmark,
  Printer,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react'
import CariHelpTip from './CariHelpTip'
import {
  buildCariKasaReportHtml,
  buildKasaCsv,
  formatCariCurrency,
  formatCariTl,
} from '@/lib/cari-utils'

interface KanalSummary {
  kanal: string
  tip: 'kasa' | 'pos' | 'banka' | 'diger'
  giris: number
  cikis: number
  net: number
  islemSayisi: number
  doviz: Record<string, { giris: number; cikis: number; net: number }>
}

interface KasaHareketRow {
  id: string
  yil: number
  cari_kodu: string
  cari_unvan: string
  tarih: string
  evrak_no: string | null
  islem_turu: string
  aciklama: string | null
  kanal: string
  kanal_tipi: 'kasa' | 'pos' | 'banka' | 'diger'
  giris: number
  cikis: number
  doviz_birimi: string
  doviz_tutar: number
  doviz_kuru: number | null
  kaynak: string | null
}

interface KasaResponse {
  sirket: string
  yil: number | 'tumu'
  ozet: {
    toplamGiris: number
    toplamCikis: number
    netAkis: number
    islemSayisi: number
    kanalSayisi: number
    doviz: Record<string, { giris: number; cikis: number; net: number }>
  }
  kanallar: KanalSummary[]
  hareketler: KasaHareketRow[]
  totalCount: number
}

interface Props {
  sirket: string
  sirketAdi: string
  availableYears: number[]
  defaultYear: number
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onOpenCari: (cariKodu: string) => void
  onToast?: (type: 'success' | 'error' | 'info', msg: string) => void
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export default function CariKasaBankaTab({
  sirket,
  sirketAdi,
  availableYears,
  defaultYear,
  authFetch,
  onOpenCari,
  onToast,
}: Props) {
  const [yil, setYil] = useState<string>(String(defaultYear))
  const [kanal, setKanal] = useState<string>('tumu')
  const [yon, setYon] = useState<'hepsi' | 'giris' | 'cikis'>('hepsi')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<KasaResponse | null>(null)

  useEffect(() => {
    setYil(String(defaultYear))
    setKanal('tumu')
    setFromDate('')
    setToDate('')
  }, [sirket, defaultYear])

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 280)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ sirket, yil, kanal, yon })
      if (fromDate) params.set('from', fromDate)
      if (toDate) params.set('to', toDate)
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim())

      const res = await authFetch(`/api/admin/cari/kasa?${params.toString()}`)
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Kasa & banka hareketleri yüklenemedi.')
        return
      }
      setData(json as KasaResponse)
    } catch {
      setError('Sunucu bağlantı hatası.')
    } finally {
      setLoading(false)
    }
  }, [authFetch, sirket, yil, kanal, yon, fromDate, toDate, debouncedSearch])

  useEffect(() => {
    load()
  }, [load])

  const applyPreset = (preset: 'today' | 'week' | 'month' | 'all') => {
    const now = new Date()
    if (preset === 'all') {
      setFromDate('')
      setToDate('')
      return
    }
    if (preset === 'today') {
      const today = toIsoDate(now)
      setFromDate(today)
      setToDate(today)
      return
    }
    if (preset === 'week') {
      const start = new Date(now)
      const diff = start.getDay() === 0 ? 6 : start.getDay() - 1
      start.setDate(start.getDate() - diff)
      setFromDate(toIsoDate(start))
      setToDate(toIsoDate(now))
      return
    }
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1)
    setFromDate(toIsoDate(startMonth))
    setToDate(toIsoDate(now))
  }

  const handleDownloadCsv = () => {
    if (!data || data.hareketler.length === 0) return
    const csv = buildKasaCsv(data.hareketler)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Akdag_Kasa_Banka_${sirket}_${yil}.csv`
    a.click()
    URL.revokeObjectURL(url)
    onToast?.('success', 'Kasa & Banka listesi CSV olarak indirildi.')
  }

  const handlePrint = () => {
    if (!data) return
    const donemLabel =
      fromDate || toDate
        ? `${fromDate || 'Başlangıç'} — ${toDate || 'Bugün'}`
        : yil === 'tumu'
          ? 'Tüm Yıllar'
          : `${yil} Yılı`
    const html = buildCariKasaReportHtml({
      sirketAdi,
      donemLabel,
      kanalLabel: kanal === 'tumu' ? 'Tüm Kasa, Banka ve POS Kanalları' : kanal,
      toplamGiris: data.ozet.toplamGiris,
      toplamCikis: data.ozet.toplamCikis,
      netAkis: data.ozet.netAkis,
      kanallar: data.kanallar,
      rows: data.hareketler,
      logoUrl: `${window.location.origin}/logo.png`,
    })
    const win = window.open('', '_blank', 'width=1100,height=820')
    if (!win) {
      onToast?.('error', 'Yazdırma penceresi açılamadı. Pop-up engelini kontrol edin.')
      return
    }
    win.document.write(html)
    win.document.close()
  }

  const getKanalIcon = (tip: KanalSummary['tip']) => {
    if (tip === 'kasa') return Wallet
    if (tip === 'pos') return CreditCard
    if (tip === 'banka') return Building2
    return Landmark
  }

  return (
    <div className="space-y-4">
      {/* Üst Filtre & Rapor Barı */}
      <div className="bg-[#141414] border border-white/10 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Landmark className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="font-display font-bold text-sm uppercase tracking-wider text-white flex items-center gap-1.5">
                Kasa, Banka &amp; POS Nakit Akışı
                <CariHelpTip
                  title="Kasa & Banka Nasıl Çalışır?"
                  description={'Tüm nakit tahsilat, banka havalesi, POS ve ödeme kayıtlarını tek yerde toplar.\nAlttaki kanal kartlarından birine (ör. GENEL KASA veya AKBANK) tıkladığınızda yalnızca o hesabın hareketleri süzülür.\nRapor Yazdır butonu Akdağ logolu özet döküm çıkarır.'}
                />
              </h2>
              <p className="text-[11px] text-white/45">
                Wolvox ve Web üzerinden girilen tüm tahsilat/ödeme hareketleri
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={!data || data.hareketler.length === 0}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/10 text-xs font-semibold text-white/85 flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 text-brand-red" /> Rapor Yazdır
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={!data || data.hareketler.length === 0}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/10 text-xs font-semibold text-white/85 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" /> CSV
            </button>
            <button
              type="button"
              onClick={load}
              className="p-2 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/75"
              title="Yenile"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/5">
          <div className="flex flex-wrap gap-1">
            {availableYears.slice(0, 5).map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setYil(String(y))}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors ${
                  yil === String(y)
                    ? 'bg-brand-red border-brand-red text-white'
                    : 'bg-[#181818] border-white/10 text-white/60 hover:text-white'
                }`}
              >
                {y}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setYil('tumu')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-display font-bold uppercase border transition-colors ${
                yil === 'tumu'
                  ? 'bg-brand-red border-brand-red text-white'
                  : 'bg-[#181818] border-white/10 text-white/60 hover:text-white'
              }`}
            >
              Tümü
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 ml-auto">
            {(
              [
                { id: 'today', label: 'Bugün' },
                { id: 'week', label: 'Bu Hafta' },
                { id: 'month', label: 'Bu Ay' },
                { id: 'all', label: 'Tüm Dönem' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="px-2.5 py-1 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-white/70 hover:text-white"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="relative sm:col-span-5">
            <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Firma, evrak no, açıklama veya banka ara..."
              className="input-dark rounded-lg pl-9 pr-8 py-2 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <select
            value={yon}
            onChange={(e) => setYon(e.target.value as 'hepsi' | 'giris' | 'cikis')}
            className="input-dark rounded-lg px-2.5 py-2 text-xs sm:col-span-2"
          >
            <option value="hepsi">Giriş + Çıkış</option>
            <option value="giris">Sadece Giriş (Tahsilat)</option>
            <option value="cikis">Sadece Çıkış (Ödeme)</option>
          </select>
          <div className="sm:col-span-5 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-white/40 shrink-0" />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="input-dark rounded-lg px-2 py-2 text-xs font-mono flex-1 min-w-0"
            />
            <span className="text-white/30">—</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="input-dark rounded-lg px-2 py-2 text-xs font-mono flex-1 min-w-0"
            />
          </div>
        </div>
      </div>

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
            <span>Toplam Giriş (Tahsilat)</span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-display font-black text-xl text-emerald-400 mt-1.5 tabular-nums">
            +{formatCariTl(data?.ozet.toplamGiris || 0, false)}
          </div>
          {data?.ozet.doviz &&
            Object.entries(data.ozet.doviz)
              .filter(([, v]) => v.giris > 0.01)
              .map(([cur, v]) => (
                <div key={cur} className="text-[10px] font-mono text-sky-400 mt-0.5 tabular-nums">
                  +{formatCariCurrency(v.giris, cur)}
                </div>
              ))}
        </div>

        <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
            <span>Toplam Çıkış (Ödeme)</span>
            <ArrowUpRight className="w-4 h-4 text-brand-red" />
          </div>
          <div className="font-display font-black text-xl text-brand-red mt-1.5 tabular-nums">
            -{formatCariTl(data?.ozet.toplamCikis || 0, false)}
          </div>
          {data?.ozet.doviz &&
            Object.entries(data.ozet.doviz)
              .filter(([, v]) => v.cikis > 0.01)
              .map(([cur, v]) => (
                <div key={cur} className="text-[10px] font-mono text-sky-400 mt-0.5 tabular-nums">
                  -{formatCariCurrency(v.cikis, cur)}
                </div>
              ))}
        </div>

        <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
            <span>Net Nakit Akışı</span>
            <Wallet className="w-4 h-4 text-sky-400" />
          </div>
          <div
            className={`font-display font-black text-xl mt-1.5 tabular-nums ${
              (data?.ozet.netAkis || 0) >= 0 ? 'text-white' : 'text-brand-red'
            }`}
          >
            {(data?.ozet.netAkis || 0) >= 0 ? '+' : '-'}
            {formatCariTl(Math.abs(data?.ozet.netAkis || 0), false)}
          </div>
          <div className="text-[11px] text-white/45 mt-0.5">
            {kanal === 'tumu' ? 'Tüm kanallar toplamı' : kanal}
          </div>
        </div>

        <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50 font-semibold">
            <span>Aktif Kanal / İşlem</span>
            <Landmark className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-display font-black text-xl text-white mt-1.5 tabular-nums">
            {data?.ozet.kanalSayisi || 0}{' '}
            <span className="text-xs font-semibold text-white/50">kanal</span>
          </div>
          <div className="text-[11px] text-white/45 mt-0.5">
            {data?.ozet.islemSayisi || 0} tahsilat / ödeme kaydı
          </div>
        </div>
      </div>

      {/* Tıklanabilir Kanal Kartları */}
      {data && data.kanallar.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => setKanal('tumu')}
            className={`text-left rounded-xl p-3 border transition-all ${
              kanal === 'tumu'
                ? 'bg-brand-red/15 border-brand-red text-white'
                : 'bg-[#141414] border-white/10 hover:border-white/25 text-white/80'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-display font-bold uppercase tracking-wider">Tüm Kanallar</span>
              <Landmark className="w-3.5 h-3.5 text-brand-red" />
            </div>
            <div className="text-[11px] text-white/50 mt-1">
              {data.kanallar.reduce((s, k) => s + k.islemSayisi, 0)} işlem • Filtreyi sıfırla
            </div>
          </button>
          {data.kanallar.map((k) => {
            const Icon = getKanalIcon(k.tip)
            const active = kanal === k.kanal
            return (
              <button
                key={k.kanal}
                type="button"
                onClick={() => setKanal(active ? 'tumu' : k.kanal)}
                className={`text-left rounded-xl p-3 border transition-all ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500 text-white'
                    : 'bg-[#141414] border-white/10 hover:border-white/25 text-white/85'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold truncate">{k.kanal}</span>
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      k.tip === 'kasa'
                        ? 'text-emerald-400'
                        : k.tip === 'pos'
                          ? 'text-purple-400'
                          : 'text-sky-400'
                    }`}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono mt-1.5 tabular-nums">
                  <span className="text-emerald-400">+{formatCariTl(k.giris, false)}</span>
                  {k.cikis > 0 && <span className="text-brand-red">-{formatCariTl(k.cikis, false)}</span>}
                </div>
                <div className="flex items-center justify-between text-[10px] text-white/45 mt-1">
                  <span>{k.islemSayisi} işlem</span>
                  <span className="font-mono font-semibold text-white/75">
                    Net: {formatCariTl(k.net, false)}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {/* Hareket Tablosu */}
      <div className="bg-[#141414] border border-white/10 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-2.5 animate-pulse">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-11 rounded-lg bg-white/[0.04]" />
            ))}
          </div>
        ) : error ? (
          <div className="p-6 text-center text-red-400 text-sm">{error}</div>
        ) : !data || data.hareketler.length === 0 ? (
          <div className="py-14 text-center text-white/45 text-sm">
            Seçili filtrede kasa / banka / POS hareketi bulunamadı.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#181818] text-white/55 uppercase tracking-wider font-display text-[10px]">
                <tr>
                  <th className="px-3.5 py-3">Tarih</th>
                  <th className="px-3 py-3">Kanal</th>
                  <th className="px-3 py-3">Firma / Kişi</th>
                  <th className="px-3 py-3 hidden md:table-cell">İşlem</th>
                  <th className="px-3 py-3 hidden lg:table-cell">Evrak / Açıklama</th>
                  <th className="px-3 py-3 text-right">Giriş (+)</th>
                  <th className="px-3 py-3 text-right">Çıkış (-)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.hareketler.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => onOpenCari(r.cari_kodu)}
                    className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                  >
                    <td className="px-3.5 py-2.5 font-mono text-white/70 whitespace-nowrap">
                      {new Date(r.tarih).toLocaleDateString('tr-TR')}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded font-semibold border ${
                          r.kanal_tipi === 'kasa'
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : r.kanal_tipi === 'pos'
                              ? 'bg-purple-500/15 border-purple-500/30 text-purple-300'
                              : 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                        }`}
                      >
                        {r.kanal}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-white max-w-[230px] truncate">
                      {r.cari_unvan}
                    </td>
                    <td className="px-3 py-2.5 hidden md:table-cell text-white/70 whitespace-nowrap">
                      {r.islem_turu}
                    </td>
                    <td className="px-3 py-2.5 hidden lg:table-cell text-white/50 max-w-[240px] truncate">
                      {[r.evrak_no, r.aciklama].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-emerald-400 font-semibold">
                      {r.giris > 0 ? (
                        <>
                          <div>+{formatCariTl(r.giris)}</div>
                          {r.doviz_birimi !== 'TRY' && r.doviz_tutar > 0 && (
                            <div className="text-[10px] text-sky-400 font-normal">
                              {formatCariCurrency(r.doviz_tutar, r.doviz_birimi)}
                            </div>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-brand-red font-semibold">
                      {r.cikis > 0 ? (
                        <>
                          <div>-{formatCariTl(r.cikis)}</div>
                          {r.doviz_birimi !== 'TRY' && r.doviz_tutar > 0 && (
                            <div className="text-[10px] text-sky-400 font-normal">
                              {formatCariCurrency(r.doviz_tutar, r.doviz_birimi)}
                            </div>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.totalCount > data.hareketler.length && (
              <div className="px-4 py-2.5 text-center text-[11px] text-white/45 border-t border-white/5">
                İlk {data.hareketler.length} / {data.totalCount} hareket gösteriliyor. Daha dar tarih aralığı veya kanal seçebilirsiniz.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
