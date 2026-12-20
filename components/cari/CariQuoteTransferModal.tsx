'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileText,
  Loader2,
  Package,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { formatCariTl, type CariHesapRow } from '@/lib/cari-utils'

interface QuoteListItem {
  id: string
  teklif_no: string
  musteri_adi: string
  tarih: string
  genel_toplam: number
  urunler: unknown[]
  cari_aktarim: { cari_unvan?: string; cari_kodu?: string } | null
}

interface PreviewItem {
  urun_id: string | null
  is_catalog: boolean
  ad: string
  stok_kodu: string | null
  miktar: number
  birim_fiyat_tl: number
  kdvli_toplam_tl: number
  mevcut_stok: number | null
  yeterli_stok: boolean
}

interface PreviewData {
  teklif: {
    id: string
    teklif_no: string
    musteri_adi: string
    genel_toplam: number
    tarih: string
  }
  normalized: {
    araToplam: number
    kdvToplam: number
    genelToplam: number
    kdvOrani: number
    items: PreviewItem[]
  }
  aktarim: { cari_unvan?: string; cari_kodu?: string } | null
}

interface Props {
  sirket?: string
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  fixedCari?: CariHesapRow | null
  fixedTeklifId?: string | null
  onClose: () => void
  onTransferred: (result: {
    cari_kodu: string
    cari_unvan: string
    toplam_tutar: number
    dusulen_stok_sayisi: number
  }) => void
}

export default function CariQuoteTransferModal({
  sirket = '22',
  authFetch,
  fixedCari = null,
  fixedTeklifId = null,
  onClose,
  onTransferred,
}: Props) {
  const [selectedTeklifId, setSelectedTeklifId] = useState<string>(fixedTeklifId || '')
  const [quoteList, setQuoteList] = useState<QuoteListItem[]>([])
  const [quoteSearch, setQuoteSearch] = useState('')
  const [loadingQuotes, setLoadingQuotes] = useState(false)

  const [preview, setPreview] = useState<PreviewData | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [migrationRequired, setMigrationRequired] = useState(false)
  const prefilledForRef = useRef<string>('')

  // Cari seçimi (fixedTeklifId modunda)
  const [cariSearch, setCariSearch] = useState('')
  const [cariResults, setCariResults] = useState<CariHesapRow[]>([])
  const [selectedCari, setSelectedCari] = useState<CariHesapRow | null>(fixedCari)
  const [useNewCari, setUseNewCari] = useState(false)
  const [newUnvan, setNewUnvan] = useState('')
  const [newTelefon, setNewTelefon] = useState('')
  const [newIl, setNewIl] = useState('Kayseri')

  // Aktarım ayarları
  const [stokDus, setStokDus] = useState(true)
  const [stokYetersizIzin, setStokYetersizIzin] = useState(false)
  const [vadeTarihi, setVadeTarihi] = useState(() =>
    new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10)
  )
  const [pesinTutar, setPesinTutar] = useState('')
  const [pesinTur, setPesinTur] = useState<'nakit' | 'havale' | 'pos'>('nakit')
  const [aciklama, setAciklama] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successInfo, setSuccessInfo] = useState<{
    cari_kodu: string
    cari_unvan: string
    toplam_tutar: number
    dusulen_stok_sayisi: number
    stock_warnings?: string[]
  } | null>(null)

  // Bekleyen teklifleri yükle (cari sabit modda)
  useEffect(() => {
    if (fixedTeklifId) return
    let active = true
    setLoadingQuotes(true)
    const params = new URLSearchParams({ onlyPending: '1' })
    if (quoteSearch.trim()) params.set('q', quoteSearch.trim())
    authFetch(`/api/admin/cari/teklif-aktar?${params.toString()}`)
      .then((r) => r.json())
      .then((json) => {
        if (!active) return
        const items = (json.items || []) as QuoteListItem[]
        // Müşteri adı eşleşenleri en üste al
        if (fixedCari?.unvan) {
          const target = fixedCari.unvan.toLowerCase().split(' ')[0]
          items.sort((a, b) => {
            const am = (a.musteri_adi || '').toLowerCase().includes(target) ? 1 : 0
            const bm = (b.musteri_adi || '').toLowerCase().includes(target) ? 1 : 0
            return bm - am
          })
        }
        setQuoteList(items)
      })
      .finally(() => active && setLoadingQuotes(false))
    return () => {
      active = false
    }
  }, [fixedTeklifId, quoteSearch, fixedCari, authFetch])

  // Seçili teklifin canlı stok önizlemesini çek (bağımlılık flash'ı olmadan)
  const loadPreview = useCallback(
    async (teklifId: string) => {
      if (!teklifId) {
        setPreview(null)
        return
      }
      setLoadingPreview(true)
      setError(null)
      try {
        const res = await authFetch(
          `/api/admin/cari/teklif-aktar?teklif_id=${encodeURIComponent(teklifId)}`
        )
        const json = await res.json()
        if (!res.ok) {
          setError(json.error || 'Teklif detayı alınamadı.')
          return
        }
        setMigrationRequired(Boolean(json.migrationRequired))
        setPreview(json as PreviewData)
        if (prefilledForRef.current !== teklifId && json?.teklif?.musteri_adi) {
          prefilledForRef.current = teklifId
          if (!fixedCari) {
            setCariSearch(String(json.teklif.musteri_adi).trim())
            setNewUnvan(String(json.teklif.musteri_adi).trim())
          }
        }
      } catch {
        setError('Sunucu bağlantı hatası.')
      } finally {
        setLoadingPreview(false)
      }
    },
    [authFetch, fixedCari]
  )

  useEffect(() => {
    if (selectedTeklifId) loadPreview(selectedTeklifId)
  }, [selectedTeklifId, loadPreview])

  // Cari ara (teklif sabit modda)
  useEffect(() => {
    if (fixedCari || useNewCari) return
    const t = setTimeout(async () => {
      const params = new URLSearchParams({
        sirket,
        durum: 'hepsi',
        page: '1',
        pageSize: '8',
      })
      if (cariSearch.trim()) params.set('q', cariSearch.trim())
      const res = await authFetch(`/api/admin/cari?${params.toString()}`)
      const json = await res.json()
      if (res.ok) setCariResults((json.items || []) as CariHesapRow[])
    }, 250)
    return () => clearTimeout(t)
  }, [cariSearch, fixedCari, useNewCari, sirket, authFetch])

  const insufficientItems = (preview?.normalized.items || []).filter(
    (i) => i.is_catalog && !i.yeterli_stok
  )

  const handleSubmit = async () => {
    if (!selectedTeklifId) {
      setError('Lütfen aktarılacak bir teklif seçin.')
      return
    }
    if (!selectedCari && (!useNewCari || !newUnvan.trim())) {
      setError('Lütfen kayıtlı bir cari hesap seçin veya yeni firma ünvanı girin.')
      return
    }
    if (stokDus && insufficientItems.length > 0 && !stokYetersizIzin) {
      setError('Bazı ürünlerin stoku yetersiz. Devam etmek için stok onay kutusunu işaretleyin veya stok düşümünü kapatın.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const res = await authFetch('/api/admin/cari/teklif-aktar', {
        method: 'POST',
        body: JSON.stringify({
          teklif_id: selectedTeklifId,
          sirket_kodu: sirket,
          cari_kodu: selectedCari?.cari_kodu || undefined,
          yeni_cari:
            !selectedCari && useNewCari
              ? { unvan: newUnvan.trim(), telefon: newTelefon.trim(), il: newIl.trim() }
              : undefined,
          stok_dus: stokDus,
          stok_yetersiz_izin: stokYetersizIzin,
          vade_tarihi: vadeTarihi || undefined,
          pesin_odeme_tutar: Number(pesinTutar) > 0 ? Number(pesinTutar) : 0,
          pesin_odeme_turu: pesinTur,
          aciklama: aciklama.trim() || undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Aktarım başarısız.')
        return
      }
      const info = {
        cari_kodu: json.cari_kodu,
        cari_unvan: json.cari_unvan,
        toplam_tutar: json.toplam_tutar,
        dusulen_stok_sayisi: json.dusulen_stok_sayisi,
        stock_warnings: Array.isArray(json.stock_warnings) ? json.stock_warnings : [],
      }
      setSuccessInfo(info)
      onTransferred(info)
    } catch {
      setError('Sunucu bağlantı hatası.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="cari-root fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl">
        {/* Başlık */}
        <div className="px-5 py-4 border-b border-white/10 bg-[#161616] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/35 flex items-center justify-center">
              <FileText className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="font-display font-black text-base uppercase tracking-wider text-white">
                Teklifi Cariye Aktar &amp; Stoktan Düş
              </h2>
              <p className="text-[11px] text-white/45">
                Satış faturası + cari borç + atomik stok düşümü (Sescim ortak stok senkronlu)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          {successInfo ? (
            <div className="py-8 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
              <h3 className="font-display font-black text-lg text-white">
                Teklif Başarıyla Cariye Aktarıldı!
              </h3>
              <p className="text-sm text-white/70">
                <strong className="text-white">{successInfo.cari_unvan}</strong> ({successInfo.cari_kodu}) hesabına{' '}
                <strong className="text-emerald-400 font-mono">
                  {formatCariTl(successInfo.toplam_tutar)}
                </strong>{' '}
                borç işlendi.
              </p>
              <p className="text-xs text-sky-400">
                {successInfo.dusulen_stok_sayisi > 0
                  ? `${successInfo.dusulen_stok_sayisi} katalog ürününden otomatik stok düşümü yapıldı.`
                  : 'Stok düşümü yapılmadı.'}
              </p>
              {successInfo.stock_warnings && successInfo.stock_warnings.length > 0 && (
                <div className="text-left mx-auto max-w-md p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs space-y-1">
                  <strong className="block">Stok Uyarıları:</strong>
                  {successInfo.stock_warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={onClose}
                className="mt-2 px-6 py-2.5 rounded-lg bg-brand-red text-white text-xs font-display font-bold uppercase tracking-wider"
              >
                Tamam
              </button>
            </div>
          ) : (
            <>
              {migrationRequired && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-300 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Cari veritabanı tabloları henüz kurulmamış. Lütfen önce{' '}
                    <code className="font-mono bg-black/30 px-1.5 py-0.5 rounded">cari-programi-migration.sql</code>{' '}
                    dosyasını Supabase SQL Editor&apos;de çalıştırın.
                  </span>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* 1) Teklif Seçimi (cari sabit modda) */}
              {!fixedTeklifId && !preview && (
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={quoteSearch}
                      onChange={(e) => setQuoteSearch(e.target.value)}
                      placeholder="Bekleyen tekliflerde ara (teklif no veya müşteri adı)..."
                      className="input-dark rounded-lg pl-9 pr-3 py-2 text-xs"
                    />
                  </div>
                  {loadingQuotes ? (
                    <div className="py-10 text-center text-white/40 text-xs">Teklifler yükleniyor...</div>
                  ) : quoteList.length === 0 ? (
                    <div className="py-10 text-center text-white/40 text-xs border border-dashed border-white/10 rounded-xl">
                      Aktarılmayı bekleyen admin teklifi bulunamadı.
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto divide-y divide-white/5 border border-white/10 rounded-xl bg-[#161616]">
                      {quoteList.map((t) => {
                        const isMatch =
                          fixedCari?.unvan &&
                          (t.musteri_adi || '')
                            .toLowerCase()
                            .includes(fixedCari.unvan.toLowerCase().split(' ')[0])
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSelectedTeklifId(t.id)}
                            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.05] text-left transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold text-brand-red">
                                  {t.teklif_no}
                                </span>
                                {isMatch && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold uppercase">
                                    Önerilen
                                  </span>
                                )}
                              </div>
                              <div className="text-sm font-semibold text-white truncate">
                                {t.musteri_adi}
                              </div>
                              <div className="text-[10px] text-white/40">
                                {t.tarih} • {(t.urunler || []).length} kalem
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold text-sm text-white">
                                {formatCariTl(t.genel_toplam)}
                              </span>
                              <ArrowRight className="w-4 h-4 text-white/40" />
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 2) Önizleme & Ayarlar */}
              {loadingPreview && (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-white/50">
                  <Loader2 className="w-4 h-4 animate-spin text-brand-red" /> Teklif ve canlı stoklar kontrol ediliyor...
                </div>
              )}

              {preview && !loadingPreview && (
                <div className="space-y-4">
                  {/* Teklif başlık özeti */}
                  <div className="bg-[#161616] border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] font-mono text-brand-red font-bold">
                        {preview.teklif.teklif_no}
                      </div>
                      <div className="text-sm font-bold text-white">{preview.teklif.musteri_adi}</div>
                      <div className="text-[11px] text-white/45">
                        Ara: {formatCariTl(preview.normalized.araToplam)} • KDV (%{preview.normalized.kdvOrani}):{' '}
                        {formatCariTl(preview.normalized.kdvToplam)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-display font-black text-xl text-emerald-400 tabular-nums">
                        {formatCariTl(preview.normalized.genelToplam)}
                      </div>
                      {!fixedTeklifId && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreview(null)
                            setSelectedTeklifId('')
                          }}
                          className="text-[11px] text-sky-400 hover:underline"
                        >
                          Başka teklif seç
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Cari seçimi (teklif sabit modda) */}
                  {!fixedCari && (
                    <div className="bg-[#161616] border border-white/10 rounded-xl p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider text-white/55 font-bold flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-brand-red" /> Aktarılacak Cari Hesap
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setUseNewCari((p) => !p)
                            setSelectedCari(null)
                          }}
                          className="text-[11px] font-semibold text-sky-400 hover:underline flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          {useNewCari ? 'Mevcut carilerden seç' : 'Yeni firma oluştur & aktar'}
                        </button>
                      </div>

                      {useNewCari ? (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={newUnvan}
                            onChange={(e) => setNewUnvan(e.target.value)}
                            placeholder="Firma Ünvanı *"
                            className="input-dark rounded-lg px-3 py-2 text-xs sm:col-span-3"
                          />
                          <input
                            type="text"
                            value={newTelefon}
                            onChange={(e) => setNewTelefon(e.target.value)}
                            placeholder="Telefon"
                            className="input-dark rounded-lg px-3 py-2 text-xs font-mono sm:col-span-2"
                          />
                          <input
                            type="text"
                            value={newIl}
                            onChange={(e) => setNewIl(e.target.value)}
                            placeholder="İl"
                            className="input-dark rounded-lg px-3 py-2 text-xs"
                          />
                        </div>
                      ) : selectedCari ? (
                        <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
                          <div>
                            <div className="text-xs font-bold text-white">{selectedCari.unvan}</div>
                            <div className="text-[10px] font-mono text-white/55">
                              {selectedCari.cari_kodu} • Bakiye: {formatCariTl(selectedCari.aktif_bakiye)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedCari(null)}
                            className="text-xs text-white/60 hover:text-white"
                          >
                            Değiştir
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <input
                            type="text"
                            value={cariSearch}
                            onChange={(e) => setCariSearch(e.target.value)}
                            placeholder="Firma adı, yetkili, telefon veya cari kodu ara..."
                            className="input-dark rounded-lg px-3 py-2 text-xs"
                          />
                          <div className="max-h-36 overflow-y-auto divide-y divide-white/5 border border-white/10 rounded-lg bg-[#0E0E0E]">
                            {cariResults.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => setSelectedCari(c)}
                                className="w-full px-3 py-2 text-left hover:bg-white/[0.05] flex items-center justify-between text-xs"
                              >
                                <span className="text-white font-medium truncate">{c.unvan}</span>
                                <span className="font-mono text-[10px] text-white/45 shrink-0 ml-2">
                                  {c.cari_kodu}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Kalemler & Canlı Stok Durumu */}
                  <div className="border border-white/10 rounded-xl overflow-hidden bg-[#161616]">
                    <div className="px-3.5 py-2 border-b border-white/10 text-[10px] uppercase tracking-wider text-white/55 font-bold flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-sky-400" /> Ürün Kalemleri &amp; Canlı Stok Kontrolü
                    </div>
                    <div className="divide-y divide-white/5 max-h-48 overflow-y-auto">
                      {preview.normalized.items.map((item, idx) => (
                        <div key={idx} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="text-white font-medium truncate">{item.ad}</div>
                            <div className="text-[10px] text-white/45 font-mono">
                              {item.is_catalog ? (
                                <>
                                  Katalog • Mevcut Stok:{' '}
                                  <span
                                    className={
                                      !item.yeterli_stok ? 'text-red-400 font-bold' : 'text-emerald-400'
                                    }
                                  >
                                    {item.mevcut_stok ?? '—'}
                                  </span>
                                </>
                              ) : (
                                'Özel / Hizmet (Stoktan düşülmez)'
                              )}
                            </div>
                          </div>
                          <div className="text-right font-mono whitespace-nowrap">
                            <span className="text-white/60 mr-2">{item.miktar} ad</span>
                            <span className="text-white font-bold">
                              {formatCariTl(item.kdvli_toplam_tl, false)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Stok & Ödeme Ayarları */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#161616] border border-white/10 rounded-xl p-3.5">
                    <div className="sm:col-span-2 space-y-2">
                      <label className="flex items-center gap-2 text-xs text-white/90 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={stokDus}
                          onChange={(e) => setStokDus(e.target.checked)}
                          className="accent-brand-red w-4 h-4"
                        />
                        Katalog ürünlerini Akdağ ana stoğundan otomatik düş (Sescim ortak stok senkronlu)
                      </label>
                      {stokDus && insufficientItems.length > 0 && (
                        <label className="flex items-center gap-2 text-xs text-amber-300 cursor-pointer pl-6">
                          <input
                            type="checkbox"
                            checked={stokYetersizIzin}
                            onChange={(e) => setStokYetersizIzin(e.target.checked)}
                            className="accent-amber-500 w-3.5 h-3.5"
                          />
                          {insufficientItems.length} üründe stok yetersiz — yine de aktar (stok 0&apos;a iner)
                        </label>
                      )}
                    </div>

                    <div>
                      <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                        Vade Tarihi
                      </label>
                      <input
                        type="date"
                        value={vadeTarihi}
                        onChange={(e) => setVadeTarihi(e.target.value)}
                        className="input-dark rounded-lg px-3 py-2 text-xs font-mono"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                          Peşin / Kapora (TL)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={pesinTutar}
                          onChange={(e) => setPesinTutar(e.target.value)}
                          placeholder="0"
                          className="input-dark rounded-lg px-3 py-2 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                          Ödeme Kanalı
                        </label>
                        <select
                          value={pesinTur}
                          onChange={(e) => setPesinTur(e.target.value as 'nakit' | 'havale' | 'pos')}
                          className="input-dark rounded-lg px-2 py-2 text-xs"
                        >
                          <option value="nakit">Nakit</option>
                          <option value="havale">Havale</option>
                          <option value="pos">POS</option>
                        </select>
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                        Açıklama (Opsiyonel)
                      </label>
                      <input
                        type="text"
                        value={aciklama}
                        onChange={(e) => setAciklama(e.target.value)}
                        placeholder="Örn: Sipariş onaylandı, kargo sevk edildi"
                        className="input-dark rounded-lg px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {!successInfo && (
          <div className="px-5 py-3.5 border-t border-white/10 bg-[#161616] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-white/75"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={submitting || !preview || Boolean(preview.aktarim) || migrationRequired}
              onClick={handleSubmit}
              className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Onayla &amp; Cariye Aktar
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
