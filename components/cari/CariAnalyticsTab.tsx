'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatCariTl } from '@/lib/cari-utils'
import { BarChart3, Clock, Package, TrendingDown, TrendingUp } from 'lucide-react'
import CariHelpTip from './CariHelpTip'

interface AnalizResponse {
  yil: number
  sirket: string
  ozet: {
    yillikSatis: number
    yillikAlis: number
    yillikTahsilat: number
    yillikOdeme: number
    tahsilatOrani: number
  }
  aylikSeri: Array<{
    ay: string
    ayKodu: number
    satis: number
    alis: number
    tahsilat: number
    odeme: number
  }>
  odemeKanallari: Array<{ kanal: string; tutar: number }>
  yaslandirma: {
    toplamAcik: number
    vadesiGelmemis: number
    gun_0_30: number
    gun_31_60: number
    gun_61_90: number
    gun_90_plus: number
    vadesiGecmisToplam: number
  }
  topAlacaklar: Array<{
    cari_kodu: string
    unvan: string
    il: string | null
    bakiye: number
    vadesi_gecmis_tutar: number
  }>
  topBorclar: Array<{
    cari_kodu: string
    unvan: string
    il: string | null
    bakiye: number
  }>
  topUrunler: Array<{
    stok_kodu: string | null
    urun_adi: string
    birim: string | null
    toplam_miktar: number
    toplam_tl: number
    fatura_sayisi: number
  }>
  migrationRequired?: boolean
}

interface Props {
  sirket: string
  availableYears?: number[]
  defaultYear?: number
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onOpenCari: (cariKodu: string) => void
}

const DEFAULT_YEARS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015]

const KANAL_COLORS = [
  'bg-emerald-500',
  'bg-sky-500',
  'bg-amber-500',
  'bg-purple-500',
  'bg-white/40',
]

export default function CariAnalyticsTab({
  sirket,
  availableYears = DEFAULT_YEARS,
  defaultYear = 2026,
  authFetch,
  onOpenCari,
}: Props) {
  const [yil, setYil] = useState(defaultYear)
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<AnalizResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setYil(defaultYear)
  }, [sirket, defaultYear])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await authFetch(
        `/api/admin/cari/analiz?sirket=${encodeURIComponent(sirket)}&yil=${yil}`
      )
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Analiz verileri yüklenemedi.')
        return
      }
      setData(json as AnalizResponse)
    } catch {
      setError('Bağlantı hatası oluştu.')
    } finally {
      setLoading(false)
    }
  }, [authFetch, sirket, yil])

  useEffect(() => {
    load()
  }, [load])

  const totalKanal = (data?.odemeKanallari || []).reduce((s, k) => s + k.tutar, 0)
  const maxAgingBase = Math.max(data?.yaslandirma.toplamAcik || 0, 1)

  return (
    <div className="space-y-5">
      {/* Yıl seçici */}
      <div className="bg-[#111114] border border-white/[0.08] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-brand-red/15 border border-brand-red/25 flex items-center justify-center">
            <BarChart3 className="w-4 h-4 text-brand-red" />
          </div>
          <span className="font-display font-bold text-sm uppercase tracking-wider text-white flex items-center gap-1.5">
            Finansal Analiz &amp; Yaşlandırma
            <CariHelpTip
              title="Finansal Analiz Nasıl Okunur?"
              description={'Aylık satış, alış ve tahsilatlarınızı yan yana grafikte gösterir.\n"Yaşlandırma" kısmı ödenmemiş alacakların kaç gündür geciktiğini listeler.\nEn yüksek borçlu/alacaklı firmaya tıklayarak doğrudan kartını açabilirsiniz.'}
            />
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {availableYears.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYil(y)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors ${
                yil === y
                  ? 'bg-brand-red border-brand-red text-white shadow-sm'
                  : 'bg-[#18181D] border-white/[0.07] text-white/60 hover:text-white hover:border-white/20'
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-4 animate-pulse">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl bg-white/[0.04] border border-white/[0.05]" />
            ))}
          </div>
          <div className="h-80 rounded-2xl bg-white/[0.04] border border-white/[0.05]" />
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
          {error}
        </div>
      ) : !data || data.migrationRequired ? (
        <div className="py-16 text-center text-white/40 text-sm bg-[#141414] border border-dashed border-white/10 rounded-xl">
          Analiz için veri bulunamadı. İlk senkronizasyondan sonra grafikler otomatik dolar.
        </div>
      ) : (
        <>
          {/* Özet şerit */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#141414] border border-white/10 rounded-xl p-4">
              <div className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
                {yil} Satış Cirosu
              </div>
              <div className="font-mono font-black text-xl text-sky-400 mt-1 tabular-nums">
                {formatCariTl(data.ozet.yillikSatis, false)}
              </div>
            </div>
            <div className="bg-[#141414] border border-white/10 rounded-xl p-4">
              <div className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
                {yil} Alış Toplamı
              </div>
              <div className="font-mono font-black text-xl text-amber-400 mt-1 tabular-nums">
                {formatCariTl(data.ozet.yillikAlis, false)}
              </div>
            </div>
            <div className="bg-[#141414] border border-white/10 rounded-xl p-4">
              <div className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
                {yil} Tahsilat
              </div>
              <div className="font-mono font-black text-xl text-emerald-400 mt-1 tabular-nums">
                {formatCariTl(data.ozet.yillikTahsilat, false)}
              </div>
            </div>
            <div className="bg-[#141414] border border-white/10 rounded-xl p-4">
              <div className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
                Tahsilat / Satış Oranı
              </div>
              <div className="font-mono font-black text-xl text-white mt-1 tabular-nums">
                %{data.ozet.tahsilatOrani.toLocaleString('tr-TR')}
              </div>
              <div className="text-[10px] text-white/40 mt-0.5">
                Ödeme: {formatCariTl(data.ozet.yillikOdeme, false)}
              </div>
            </div>
          </div>

          {/* Aylık Satış / Alış / Tahsilat Grafiği */}
          <div className="bg-[#141414] border border-white/10 rounded-xl p-4">
            <h3 className="font-display font-bold text-xs uppercase tracking-wider text-white/85 mb-4">
              Aylık Satış, Alış ve Tahsilat Dağılımı ({yil})
            </h3>
            <div className="w-full h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.aylikSeri} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="ay" stroke="#9ca3af" fontSize={11} tickLine={false} />
                  <YAxis
                    stroke="#9ca3af"
                    fontSize={10}
                    tickLine={false}
                    tickFormatter={(v) =>
                      v >= 1000000
                        ? `${(v / 1000000).toFixed(1)}M`
                        : v >= 1000
                          ? `${Math.round(v / 1000)}K`
                          : String(v)
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111111',
                      border: '1px solid rgba(255,255,255,0.15)',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: '#fff',
                    }}
                    formatter={(value: unknown, name: unknown) => [
                      formatCariTl(Number(value || 0), false),
                      String(name),
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="satis" name="Satış" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="tahsilat" name="Tahsilat" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="alis" name="Alış" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Yaşlandırma ve Tahsilat Kanalları */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#141414] border border-white/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-xs uppercase tracking-wider text-white/85 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-brand-red" /> Alacak Yaşlandırma (FIFO — {yil})
                </h3>
                <span className="font-mono text-xs text-white/55">
                  Toplam: {formatCariTl(data.yaslandirma.toplamAcik, false)}
                </span>
              </div>
              <div className="space-y-2.5">
                {[
                  { label: 'Vadesi Gelmemiş', val: data.yaslandirma.vadesiGelmemis, color: 'bg-emerald-500' },
                  { label: '0–30 Gün Gecikmiş', val: data.yaslandirma.gun_0_30, color: 'bg-amber-400' },
                  { label: '31–60 Gün Gecikmiş', val: data.yaslandirma.gun_31_60, color: 'bg-orange-500' },
                  { label: '61–90 Gün Gecikmiş', val: data.yaslandirma.gun_61_90, color: 'bg-red-500' },
                  { label: '90+ Gün Gecikmiş', val: data.yaslandirma.gun_90_plus, color: 'bg-rose-700' },
                ].map((b) => {
                  const pct = Math.min(100, Math.round((b.val / maxAgingBase) * 100))
                  return (
                    <div key={b.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-white/75">{b.label}</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {formatCariTl(b.val, false)}{' '}
                          <span className="text-white/40 text-[10px]">(%{pct})</span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                        <div className={`h-full rounded-full ${b.color}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-xs uppercase tracking-wider text-white/85">
                  Tahsilat Kanalları ({yil})
                </h3>
                <span className="font-mono text-xs text-white/55">
                  {formatCariTl(totalKanal, false)}
                </span>
              </div>
              {data.odemeKanallari.length === 0 ? (
                <div className="py-10 text-center text-white/35 text-xs">
                  Bu yıl için tahsilat kaydı yok.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.odemeKanallari.map((k, idx) => {
                    const pct = totalKanal > 0 ? Math.round((k.tutar / totalKanal) * 100) : 0
                    return (
                      <div key={k.kanal} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-white/80 font-medium">{k.kanal}</span>
                          <span className="font-mono font-bold text-white tabular-nums">
                            {formatCariTl(k.tutar, false)}{' '}
                            <span className="text-white/40 text-[10px]">(%{pct})</span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${KANAL_COLORS[idx % KANAL_COLORS.length]}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* En Yüksek 10 Alacak & Borç */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-brand-red" />
                <h3 className="font-display font-bold text-xs uppercase tracking-wider text-white">
                  En Yüksek 10 Alacağımız (Güncel)
                </h3>
              </div>
              <div className="divide-y divide-white/5">
                {data.topAlacaklar.map((c, idx) => (
                  <button
                    key={c.cari_kodu}
                    type="button"
                    onClick={() => onOpenCari(c.cari_kodu)}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left transition-colors"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="font-mono text-[10px] text-white/35 w-4">{idx + 1}.</span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{c.unvan}</div>
                        <div className="text-[10px] text-white/40 font-mono">
                          {c.cari_kodu} {c.il ? `• ${c.il}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-xs text-brand-red whitespace-nowrap tabular-nums">
                      {formatCariTl(c.bakiye, false)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-emerald-400" />
                <h3 className="font-display font-bold text-xs uppercase tracking-wider text-white">
                  En Yüksek 10 Borcumuz (Güncel)
                </h3>
              </div>
              <div className="divide-y divide-white/5">
                {data.topBorclar.map((c, idx) => (
                  <button
                    key={c.cari_kodu}
                    type="button"
                    onClick={() => onOpenCari(c.cari_kodu)}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left transition-colors"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="font-mono text-[10px] text-white/35 w-4">{idx + 1}.</span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{c.unvan}</div>
                        <div className="text-[10px] text-white/40 font-mono">
                          {c.cari_kodu} {c.il ? `• ${c.il}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-xs text-emerald-400 whitespace-nowrap tabular-nums">
                      {formatCariTl(c.bakiye, false)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* En Çok Satan 15 Ürün */}
          <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
              <Package className="w-4 h-4 text-sky-400" />
              <h3 className="font-display font-bold text-xs uppercase tracking-wider text-white">
                En Çok Satan 15 Ürün ({yil})
              </h3>
            </div>
            {data.topUrunler.length === 0 ? (
              <div className="py-10 text-center text-white/35 text-xs">
                Bu yılda satış faturası kalemi bulunamadı.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#181818] text-white/50 uppercase tracking-wider font-display text-[10px]">
                    <tr>
                      <th className="px-4 py-2.5">#</th>
                      <th className="px-3 py-2.5">Ürün / Hizmet</th>
                      <th className="px-3 py-2.5 text-right">Fatura</th>
                      <th className="px-3 py-2.5 text-right">Miktar</th>
                      <th className="px-4 py-2.5 text-right">Satış Ciro (KDV D.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {data.topUrunler.map((u, idx) => (
                      <tr key={`${u.stok_kodu || ''}-${u.urun_adi}-${idx}`} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-2.5 font-mono text-white/35">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-white">{u.urun_adi}</div>
                          {u.stok_kodu && (
                            <div className="text-[10px] font-mono text-white/40">{u.stok_kodu}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-white/60">
                          {u.fatura_sayisi}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-white whitespace-nowrap">
                          {u.toplam_miktar} {u.birim || 'AD'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-sky-400 whitespace-nowrap tabular-nums">
                          {formatCariTl(u.toplam_tl, false)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
