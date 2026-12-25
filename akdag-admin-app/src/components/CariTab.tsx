import { useCallback, useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { MessageCircle, Package, Phone, Plus, RefreshCw, Search, X } from 'lucide-react'
import type { CariDetailResponse, CariListResponse, CariRow } from '../types'
import {
  formatCurrencySymbol,
  formatDateTimeTr,
  formatDateTr,
  formatTlExact,
  normalizeWaPhone,
  openExternal,
  playBeep,
  registerBackHandler,
} from '../utils'

interface Props {
  onToast: (type: 'ok' | 'err', msg: string) => void
}

const COMPANIES = [
  { code: '22', label: 'Akdağ Elk.' },
  { code: 'AKDAGR', label: 'Resmi' },
  { code: 'AKDAG2013', label: 'Arşiv' },
]

export default function CariTab({ onToast }: Props) {
  const [sirket, setSirket] = useState('22')
  const [filter, setFilter] = useState<'acik' | 'vadesi_gecmis' | 'alacak' | 'borc' | 'hepsi'>('acik')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<CariListResponse | null>(null)
  const [detail, setDetail] = useState<CariDetailResponse | null>(null)
  const [detailSubTab, setDetailSubTab] = useState<'ekstre' | 'urunler'>('ekstre')
  const [urunSearch, setUrunSearch] = useState('')
  const [txOpen, setTxOpen] = useState(false)
  const [txType, setTxType] = useState('nakit_tahsilat')
  const [txAmount, setTxAmount] = useState('')
  const [txNote, setTxNote] = useState('')
  const [txSaving, setTxSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await invoke<CariListResponse>('get_cari_list', {
        sirketKodu: sirket,
        filter,
        search,
      })
      setData(res)
    } catch (e) {
      onToast('err', String(e))
    } finally {
      setLoading(false)
    }
  }, [sirket, filter, search, onToast])

  useEffect(() => {
    const t = setTimeout(load, 150)
    return () => clearTimeout(t)
  }, [load])

  // Android geri tuşu yönetimi
  useEffect(() => {
    return registerBackHandler(() => {
      if (txOpen) {
        setTxOpen(false)
        return true
      }
      if (detail) {
        setDetail(null)
        return true
      }
      return false
    })
  }, [txOpen, detail])

  const openDetail = async (c: CariRow) => {
    try {
      const res = await invoke<CariDetailResponse>('get_cari_detail', {
        sirketKodu: c.sirket_kodu,
        cariKodu: c.cari_kodu,
      })
      setDetail(res)
      setDetailSubTab('ekstre')
      setUrunSearch('')
    } catch (e) {
      onToast('err', String(e))
    }
  }

  const submitTx = async () => {
    if (!detail) return
    const tutar = Number(txAmount)
    if (!(tutar > 0)) {
      onToast('err', 'Geçerli tutar giriniz.')
      return
    }
    setTxSaving(true)
    try {
      await invoke('add_cari_hareket', {
        sirketKodu: detail.cari.sirket_kodu,
        cariKodu: detail.cari.cari_kodu,
        hareketTipi: txType,
        tutar,
        aciklama: txNote || null,
      })
      playBeep(true)
      onToast('ok', 'Cari hareket kaydedildi.')
      setTxOpen(false)
      setTxAmount('')
      setTxNote('')
      openDetail(detail.cari)
      load()
    } catch (e) {
      playBeep(false)
      onToast('err', String(e))
    } finally {
      setTxSaving(false)
    }
  }

  const filteredUrunler = useMemo(() => {
    if (!detail) return []
    const q = urunSearch.trim().toLowerCase()
    if (!q) return detail.urunler || []
    return (detail.urunler || []).filter((u) => {
      const hay = `${u.urun_adi || ''} ${u.stok_kodu || ''} ${u.fatura_no || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [detail, urunSearch])

  const buildWaUrl = (d: CariDetailResponse) => {
    const phone = normalizeWaPhone(d.cari.telefon)
    const lastMoves = d.hareketler
      .slice(0, 3)
      .map((h) => {
        const amt = h.borc > 0 ? `+${formatTlExact(h.borc)}` : `-${formatTlExact(h.alacak)}`
        return `• ${formatDateTr(h.tarih)} ${h.islem_turu || 'Hareket'}: ${amt}`
      })
      .join('\n')

    const lines = [
      `Sayın ${d.cari.ticari_unvan},`,
      `Akdağ Elektronik güncel cari bakiyeniz: *${formatTlExact(d.cari.bakiye)}*`,
      ...(d.cari.vadesi_gecmis_tutar > 0.5
        ? [`Vadesi geçmiş tutar: *${formatTlExact(d.cari.vadesi_gecmis_tutar)}*`]
        : []),
      ...(lastMoves ? ['', 'Son hareketler:', lastMoves] : []),
    ].join('\n')
    return `https://wa.me/${phone}?text=${encodeURIComponent(lines)}`
  }

  return (
    <div className="flex flex-col gap-3 pb-4">
      {/* Şirket seçici + yenile */}
      <div className="flex items-center gap-1.5">
        {COMPANIES.map((c) => (
          <button
            key={c.code}
            onClick={() => setSirket(c.code)}
            className={`flex-1 py-2 rounded-xl text-[11px] font-bold uppercase border ${
              sirket === c.code
                ? 'bg-brand-red border-brand-red text-white'
                : 'bg-[#141418] border-white/10 text-white/55'
            }`}
          >
            {c.label}
          </button>
        ))}
        <button onClick={load} className="p-2 rounded-xl bg-[#141418] border border-white/10">
          <RefreshCw size={16} className={loading ? 'animate-spin text-brand-red' : 'text-white/60'} />
        </button>
      </div>

      {/* KPI Kartları */}
      {data && (
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-[#141418] border border-white/10 rounded-xl p-2.5">
            <div className="text-[10px] text-white/45 font-bold uppercase">Alacağımız</div>
            <div className="text-xs font-black text-emerald-400 mt-0.5 truncate">
              {Math.round(data.toplam_alacak).toLocaleString('tr-TR')} ₺
            </div>
          </div>
          <div className="bg-[#141418] border border-white/10 rounded-xl p-2.5">
            <div className="text-[10px] text-white/45 font-bold uppercase">Borcumuz</div>
            <div className="text-xs font-black text-red-400 mt-0.5 truncate">
              {Math.round(data.toplam_borc).toLocaleString('tr-TR')} ₺
            </div>
          </div>
          <div className="bg-[#141418] border border-white/10 rounded-xl p-2.5">
            <div className="text-[10px] text-white/45 font-bold uppercase">Net Durum</div>
            <div
              className={`text-xs font-black mt-0.5 truncate ${
                data.net_durum >= 0 ? 'text-sky-400' : 'text-amber-400'
              }`}
            >
              {Math.round(data.net_durum).toLocaleString('tr-TR')} ₺
            </div>
          </div>
        </div>
      )}

      {data?.last_sync_at && (
        <div className="text-[10px] text-white/40 px-1">
          Son Wolvox Senkronu: {formatDateTimeTr(data.last_sync_at)}
        </div>
      )}

      {/* Arama & Filtre */}
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Firma, kişi, cari kodu, şehir ara..."
          className="w-full bg-[#141418] border border-white/10 focus:border-brand-red rounded-xl pl-9 pr-3 py-3 text-sm outline-none"
        />
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
        {[
          { id: 'acik', label: `Açık (${data?.acik_sayisi ?? 0})` },
          { id: 'vadesi_gecmis', label: `Vadesi Geçmiş (${data?.vadesi_gecmis_sayisi ?? 0})` },
          { id: 'alacak', label: 'Alacağımız' },
          { id: 'borc', label: 'Borcumuz' },
          { id: 'hepsi', label: 'Tümü' },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id as typeof filter)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase whitespace-nowrap border ${
              filter === f.id
                ? f.id === 'vadesi_gecmis'
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : 'bg-white text-slate-900 border-white'
                : 'bg-[#141418] border-white/10 text-white/55'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Cari Listesi */}
      <div className="space-y-2">
        {(data?.items || []).map((c) => {
          const pos = c.bakiye > 0.5
          const neg = c.bakiye < -0.5
          return (
            <button
              key={`${c.sirket_kodu}-${c.cari_kodu}`}
              onClick={() => openDetail(c)}
              className="w-full text-left bg-[#141418] border border-white/10 active:border-brand-red rounded-xl p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold truncate">{c.ticari_unvan}</div>
                <div className="text-[10px] text-white/45 mt-0.5 truncate">
                  {c.cari_kodu} {c.il ? `• ${c.il}` : ''}{' '}
                  {c.son_islem_tarihi ? `• ${formatDateTr(c.son_islem_tarihi)}` : ''}
                </div>
                {c.vadesi_gecmis_tutar > 0.5 && (
                  <div className="text-[10px] text-amber-400 font-bold mt-0.5">
                    Vadesi geçmiş: {formatTlExact(c.vadesi_gecmis_tutar)}
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <div
                  className={`text-xs font-black ${
                    pos ? 'text-red-400' : neg ? 'text-emerald-400' : 'text-white/40'
                  }`}
                >
                  {formatTlExact(Math.abs(c.bakiye))}
                </div>
                <div className="text-[10px] text-white/40">
                  {pos ? 'Alacağımız' : neg ? 'Borcumuz' : 'Kapalı'}
                </div>
              </div>
            </button>
          )
        })}
      </div>

      {/* Cari Detay Çekmecesi */}
      {detail && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-2xl p-5 space-y-3 max-h-[92vh] overflow-y-auto safe-bottom">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-mono text-white/40">{detail.cari.cari_kodu}</div>
                <h3 className="text-sm font-black leading-snug">{detail.cari.ticari_unvan}</h3>
                <div
                  className={`text-lg font-black mt-1 ${
                    detail.cari.bakiye > 0 ? 'text-red-400' : 'text-emerald-400'
                  }`}
                >
                  {formatTlExact(detail.cari.bakiye)}
                </div>
                {detail.cari.vadesi_gecmis_tutar > 0.5 && (
                  <div className="text-[11px] font-bold text-amber-400">
                    Vadesi geçmiş: {formatTlExact(detail.cari.vadesi_gecmis_tutar)}
                  </div>
                )}
              </div>
              <button onClick={() => setDetail(null)} className="p-2 rounded-lg bg-white/10">
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {detail.cari.telefon && (
                <>
                  <button
                    onClick={() => openExternal(`tel:${detail.cari.telefon!.replace(/\D/g, '')}`)}
                    className="bg-white/10 rounded-xl py-2.5 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Phone size={14} /> Ara
                  </button>
                  <button
                    onClick={() => openExternal(buildWaUrl(detail))}
                    className="bg-emerald-600/25 border border-emerald-500/35 text-emerald-300 rounded-xl py-2.5 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </button>
                </>
              )}
              {detail.cari.sirket_kodu !== 'AKDAG2013' && (
                <button
                  onClick={() => setTxOpen(true)}
                  className={`bg-brand-red text-white rounded-xl py-2.5 text-xs font-bold flex items-center justify-center gap-1 ${
                    detail.cari.telefon ? '' : 'col-span-3'
                  }`}
                >
                  <Plus size={14} /> İşlem Gir
                </button>
              )}
            </div>

            {detail.cek_senet.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase text-amber-400">
                  Açık Çek &amp; Senetler
                </div>
                {detail.cek_senet.map((cs, i) => (
                  <div
                    key={i}
                    className="bg-[#0B0B0D] rounded-xl px-3 py-2 text-xs flex justify-between"
                  >
                    <span>
                      {cs.turu || 'Evrak'} • Vade: {formatDateTr(cs.vade_tarihi)}
                    </span>
                    <span className="font-bold text-amber-300">
                      {formatTlExact(cs.kalan_tutar)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Ekstre / Aldığı Ürünler Alt Sekmeleri */}
            <div className="flex gap-1.5 bg-[#0B0B0D] p-1 rounded-xl border border-white/10">
              <button
                onClick={() => setDetailSubTab('ekstre')}
                className={`flex-1 py-2 rounded-lg text-[11px] font-bold uppercase ${
                  detailSubTab === 'ekstre' ? 'bg-brand-red text-white' : 'text-white/50'
                }`}
              >
                Ekstre ({detail.hareketler.length})
              </button>
              <button
                onClick={() => setDetailSubTab('urunler')}
                className={`flex-1 py-2 rounded-lg text-[11px] font-bold uppercase flex items-center justify-center gap-1 ${
                  detailSubTab === 'urunler' ? 'bg-brand-red text-white' : 'text-white/50'
                }`}
              >
                <Package size={12} /> Aldığı Ürünler ({detail.urunler?.length || 0})
              </button>
            </div>

            {detailSubTab === 'ekstre' ? (
              <div className="space-y-1.5">
                {detail.hareketler.map((h, idx) => (
                  <div
                    key={idx}
                    className="bg-[#0B0B0D] rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        {h.islem_turu || h.aciklama || 'Hareket'}
                      </div>
                      <div className="text-[10px] text-white/40 truncate">
                        {formatDateTr(h.tarih)} {h.evrak_no ? `• ${h.evrak_no}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {h.borc > 0 && (
                        <div className="font-bold text-red-400">+{formatTlExact(h.borc)}</div>
                      )}
                      {h.alacak > 0 && (
                        <div className="font-bold text-emerald-400">
                          -{formatTlExact(h.alacak)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {detail.hareketler.length === 0 && (
                  <div className="text-center text-xs text-white/35 py-6">Hareket kaydı yok.</div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35"
                  />
                  <input
                    type="text"
                    value={urunSearch}
                    onChange={(e) => setUrunSearch(e.target.value)}
                    placeholder="Ürün adı, stok kodu veya fatura no ara..."
                    className="w-full bg-[#0B0B0D] border border-white/10 focus:border-brand-red rounded-xl pl-8 pr-3 py-2 text-xs outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  {filteredUrunler.map((u, idx) => {
                    const isForeign =
                      u.doviz_birimi &&
                      u.doviz_birimi.toUpperCase() !== 'TRY' &&
                      u.doviz_birimi.toUpperCase() !== 'TL' &&
                      u.birim_fiyat_doviz > 0
                    return (
                      <div
                        key={idx}
                        className="bg-[#0B0B0D] rounded-xl px-3 py-2.5 text-xs space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold leading-snug">{u.urun_adi}</div>
                          <div className="font-black text-emerald-400 shrink-0">
                            {formatTlExact(u.kdvli_toplam_tl)}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-white/45 gap-2">
                          <span className="truncate">
                            {formatDateTr(u.tarih)}
                            {u.fatura_no ? ` • ${u.fatura_no}` : ''}
                            {u.fatura_turu ? ` • ${u.fatura_turu}` : ''}
                          </span>
                          <span className="shrink-0 font-semibold text-white/70">
                            {u.miktar} {u.birim || 'Ad'} × {formatTlExact(u.birim_fiyat_tl)}
                            {isForeign
                              ? ` (${u.birim_fiyat_doviz.toFixed(2)} ${formatCurrencySymbol(u.doviz_birimi)})`
                              : ''}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                  {filteredUrunler.length === 0 && (
                    <div className="text-center text-xs text-white/35 py-6">
                      Ürün geçmişi bulunamadı.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tahsilat / Ödeme Modal */}
      {txOpen && detail && (
        <div className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#141418] border border-white/15 rounded-2xl p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h4 className="font-black text-sm uppercase">Tahsilat / Ödeme Gir</h4>
              <button onClick={() => setTxOpen(false)} className="p-1.5 bg-white/10 rounded-lg">
                <X size={15} />
              </button>
            </div>
            <select
              value={txType}
              onChange={(e) => setTxType(e.target.value)}
              className="w-full bg-[#0B0B0D] border border-white/15 rounded-xl px-3 py-3 text-sm outline-none"
            >
              <option value="nakit_tahsilat">Nakit Tahsilat (Alacak)</option>
              <option value="banka_tahsilat">Banka / Havale Tahsilatı (Alacak)</option>
              <option value="pos_tahsilat">Kredi Kartı / POS Tahsilatı (Alacak)</option>
              <option value="nakit_odeme">Nakit Ödeme (Borç)</option>
              <option value="banka_odeme">Banka / Havale Ödeme (Borç)</option>
            </select>
            <input
              type="number"
              inputMode="decimal"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              placeholder="Tutar (₺)"
              className="w-full bg-[#0B0B0D] border border-white/15 rounded-xl px-3.5 py-3 text-base font-bold outline-none focus:border-brand-red"
            />
            <input
              type="text"
              value={txNote}
              onChange={(e) => setTxNote(e.target.value)}
              placeholder="Açıklama (opsiyonel)"
              className="w-full bg-[#0B0B0D] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm outline-none"
            />
            <button
              onClick={submitTx}
              disabled={txSaving}
              className="w-full bg-emerald-600 py-3 rounded-xl font-black text-sm uppercase disabled:opacity-50"
            >
              {txSaving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
