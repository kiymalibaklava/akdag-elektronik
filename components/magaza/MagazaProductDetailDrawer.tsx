'use client'

import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Barcode,
  CreditCard,
  ExternalLink,
  History,
  Minus,
  Package,
  Plus,
  Printer,
  ShoppingCart,
  Tag,
  X,
} from 'lucide-react'
import {
  KAYNAK_LABELS,
  calculateInstallmentTable,
  formatTl,
  type MagazaProduct,
  type StokHareketRow,
} from '@/lib/magaza-pos-utils'

interface Props {
  product: MagazaProduct
  musteriModu: boolean
  sescimEnabled?: boolean
  stockBusy: boolean
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onAddToCart: (p: MagazaProduct) => void
  onQuickStock: (p: MagazaProduct, islem: 'ekle' | 'cikar', adet: number, aciklama: string) => void
  onOpenLabel: (p: MagazaProduct) => void
  onOpenBarcodeAssign: (p: MagazaProduct) => void
}

export default function MagazaProductDetailDrawer({
  product,
  musteriModu,
  sescimEnabled = false,
  stockBusy,
  authFetch,
  onClose,
  onAddToCart,
  onQuickStock,
  onOpenLabel,
  onOpenBarcodeAssign,
}: Props) {
  const photos = Array.isArray(product.fotograflar) ? product.fotograflar.filter(Boolean) : []
  const [activePhotoIdx, setActivePhotoIdx] = useState(0)
  const [recentMovements, setRecentMovements] = useState<StokHareketRow[]>([])
  const [loadingMoves, setLoadingMoves] = useState(false)

  useEffect(() => {
    setActivePhotoIdx(0)
  }, [product.id])

  useEffect(() => {
    if (musteriModu) {
      setRecentMovements([])
      return
    }
    let cancelled = false
    setLoadingMoves(true)
    authFetch(`/api/admin/magaza/stok?urun_id=${encodeURIComponent(product.id)}&limit=8`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setRecentMovements(data.items || [])
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingMoves(false)
      })
    return () => {
      cancelled = true
    }
  }, [product.id, musteriModu, authFetch])

  const installments = calculateInstallmentTable(product.liste_fiyat_tl || 0)
  const sescimMode = product.sescim?.mode || 'ortak'

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-xl bg-[#141414] border-l border-white/15 h-full flex flex-col shadow-2xl">
        {/* Üst Başlık */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="min-w-0">
            <div className="text-[11px] font-display font-bold uppercase tracking-widest text-brand-red">
              {product.marka || 'Akdağ Elektronik'}
              {product.kategori ? ` • ${product.kategori}` : ''}
            </div>
            <h2 className="font-display font-black text-base sm:text-lg text-white leading-tight truncate mt-0.5">
              {product.ad}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-[#181818] border border-white/10 text-white/70 hover:text-white shrink-0 ml-3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Gövde */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Fotoğraf Galerisi */}
          <div className="space-y-2.5">
            <div className="aspect-[16/10] bg-white rounded-xl border border-black/10 flex items-center justify-center overflow-hidden p-4">
              {photos[activePhotoIdx] ? (
                <img
                  src={photos[activePhotoIdx]}
                  alt={product.ad}
                  className="max-w-full max-h-full object-contain"
                />
              ) : (
                <Package className="w-16 h-16 text-slate-300" />
              )}
            </div>
            {photos.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {photos.map((src, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActivePhotoIdx(idx)}
                    className={`w-16 h-16 rounded-lg bg-white p-1 shrink-0 border-2 overflow-hidden ${
                      idx === activePhotoIdx ? 'border-brand-red' : 'border-black/10 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={src} alt="" className="w-full h-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Stok, Raf & Kod Rozetleri */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`px-2.5 py-1 rounded-lg font-mono font-bold border ${
                (product.stok_adedi ?? 0) > 0
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-500'
                  : 'bg-red-500/15 border-red-500/35 text-red-500'
              }`}
            >
              {musteriModu
                ? (product.stok_adedi ?? 0) > 0
                  ? 'Stokta Mevcut'
                  : 'Siparişe Göre / Tükendi'
                : `Stok: ${product.stok_adedi ?? 0} adet`}
            </span>

            {product.model_kodu && (
              <span className="px-2.5 py-1 rounded-lg bg-[#181818] border border-white/10 font-mono text-white/75">
                Kod: {product.model_kodu}
              </span>
            )}
            {product.barkod && (
              <span className="px-2.5 py-1 rounded-lg bg-[#181818] border border-white/10 font-mono text-white/75">
                Barkod: {product.barkod}
              </span>
            )}
            {!musteriModu && product.raf_kodu && (
              <span className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/35 font-mono text-sky-500 font-bold">
                RAF: {product.raf_kodu}
              </span>
            )}
            {!musteriModu && sescimEnabled && (
              <span
                className={`px-2.5 py-1 rounded-lg border font-semibold ${
                  sescimMode === 'ozel'
                    ? 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                }`}
              >
                {sescimMode === 'ozel'
                  ? `Sescim Özel Stok (${product.sescim?.sescim_stok ?? 0})`
                  : 'Sescim Ortak Stok'}
              </span>
            )}
          </div>

          {/* Fiyat Kartı */}
          <div className="bg-[#181818] border border-white/10 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-white/50 font-semibold">
                  Satış Fiyatı (KDV Dahil)
                </div>
                <div className="font-display font-black text-3xl text-white mt-0.5">
                  {product.liste_fiyat_tl ? formatTl(product.liste_fiyat_tl) : 'Fiyat Sorunuz'}
                </div>
                {product.para_birimi !== 'TRY' && product.fiyat ? (
                  <div className="text-xs font-mono text-white/50 mt-0.5">
                    Liste Döviz: {product.fiyat} {product.para_birimi}
                  </div>
                ) : null}
              </div>

              {!musteriModu && (
                <div className="flex flex-wrap gap-3 text-right">
                  {product.bayi_fiyat_tl && product.bayi_fiyat_tl > 0 ? (
                    <div className="bg-[#141414] border border-amber-500/30 rounded-lg px-3 py-2">
                      <div className="text-[10px] uppercase font-bold text-amber-500">Bayi Fiyatı</div>
                      <div className="font-mono font-black text-base text-amber-500">
                        {formatTl(product.bayi_fiyat_tl)}
                      </div>
                      {product.bayi_fiyati && product.bayi_para_birimi && product.bayi_para_birimi !== 'TRY' ? (
                        <div className="text-[10px] font-mono text-amber-400/75 mt-0.5">
                          {product.bayi_fiyati} {product.bayi_para_birimi}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {product.bayi_ozel_fiyat_tl && product.bayi_ozel_fiyat_tl > 0 ? (
                    <div className="bg-[#141414] border border-purple-500/35 rounded-lg px-3 py-2">
                      <div className="text-[10px] uppercase font-bold text-purple-400">Seçili Bayi Özel</div>
                      <div className="font-mono font-black text-base text-purple-400">
                        {formatTl(product.bayi_ozel_fiyat_tl)}
                      </div>
                    </div>
                  ) : null}
                  {sescimEnabled && product.sescim?.sescim_fiyat_tl && product.sescim.sescim_fiyat_tl > 0 ? (
                    <div className="bg-[#141414] border border-emerald-500/30 rounded-lg px-3 py-2">
                      <div className="text-[10px] uppercase font-bold text-emerald-500">Sescim.com</div>
                      <div className="font-mono font-black text-base text-emerald-500">
                        {formatTl(product.sescim.sescim_fiyat_tl)}
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {!musteriModu && product.price_warning && (
              <div className="flex items-center gap-2 rounded-lg bg-amber-500/15 border border-amber-500/35 px-3 py-2 text-xs text-amber-400 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{product.price_warning} — Admin panelinden ürün fiyat/para birimini kontrol edin.</span>
              </div>
            )}

            {/* Anlık Taksit Tablosu */}
            {installments.length > 0 && (
              <div className="pt-3 border-t border-white/10">
                <div className="flex items-center gap-1.5 text-[11px] font-display font-bold uppercase tracking-wider text-white/60 mb-2">
                  <CreditCard className="w-3.5 h-3.5 text-brand-red" />
                  Kredi Kartı Taksit Seçenekleri (Bilgi Amaçlı)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {installments.map((t) => (
                    <div
                      key={t.taksit}
                      className="bg-[#141414] border border-white/10 rounded-lg p-2.5 text-center"
                    >
                      <div className="text-[10px] font-bold uppercase text-white/50">
                        {t.taksit === 1 ? 'Tek Çekim' : `${t.taksit} Taksit`}
                      </div>
                      <div className="font-mono font-black text-sm text-white mt-0.5">
                        {formatTl(t.aylik)}
                        {t.taksit > 1 && <span className="text-[10px] text-white/45 font-normal">/ay</span>}
                      </div>
                      <div className="text-[10px] font-mono text-white/45">
                        Top: {formatTl(t.toplam)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Teknik Açıklama */}
          {product.aciklama && (
            <div className="bg-[#181818] border border-white/10 rounded-xl p-4 space-y-1.5">
              <div className="text-[11px] font-display font-bold uppercase tracking-wider text-white/55 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-brand-red" />
                Teknik Özellikler &amp; Açıklama
              </div>
              <p className="text-xs sm:text-sm text-white/80 whitespace-pre-line leading-relaxed">
                {product.aciklama}
              </p>
            </div>
          )}

          {/* Personel Modu: Hızlı Stok ve Son Stok Hareketleri */}
          {!musteriModu && (
            <div className="space-y-4">
              <div className="bg-[#181818] border border-white/10 rounded-xl p-4 space-y-2.5">
                <div className="text-[11px] font-display font-bold uppercase tracking-wider text-white/55">
                  Hızlı Stok &amp; Barkod İşlemleri
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    disabled={stockBusy || (product.stok_adedi ?? 0) <= 0}
                    onClick={() => onQuickStock(product, 'cikar', 1, 'Detay çekmecesi -1 çıkış')}
                    className="py-2.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-40 border border-red-500/35 text-red-500 font-mono font-bold text-xs flex items-center justify-center gap-1"
                  >
                    <Minus className="w-3.5 h-3.5" /> 1
                  </button>
                  <button
                    type="button"
                    disabled={stockBusy}
                    onClick={() => onQuickStock(product, 'ekle', 1, 'Detay çekmecesi +1 giriş')}
                    className="py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/35 text-emerald-500 font-mono font-bold text-xs flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> 1
                  </button>
                  <button
                    type="button"
                    disabled={stockBusy}
                    onClick={() => onQuickStock(product, 'ekle', 5, 'Detay çekmecesi +5 giriş')}
                    className="py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/35 text-emerald-500 font-mono font-bold text-xs flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> 5
                  </button>
                  {product.barkod ? (
                    <button
                      type="button"
                      onClick={() => onOpenLabel(product)}
                      className="py-2.5 rounded-lg bg-[#141414] hover:bg-white/10 border border-white/15 text-white text-xs font-display font-bold uppercase flex items-center justify-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5" /> Etiket
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenBarcodeAssign(product)}
                      className="py-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-500 text-xs font-display font-bold uppercase flex items-center justify-center gap-1"
                    >
                      <Barcode className="w-3.5 h-3.5" /> Barkod
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-[#181818] border border-white/10 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-display font-bold uppercase tracking-wider text-white/55 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-brand-red" />
                    Son Stok Hareketleri
                  </div>
                  {product.slug && (
                    <a
                      href={`/urun/${product.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-brand-red hover:underline flex items-center gap-1"
                    >
                      Sitede Aç <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {loadingMoves ? (
                  <div className="text-xs text-white/45 py-4 text-center">Yükleniyor...</div>
                ) : recentMovements.length === 0 ? (
                  <div className="text-xs text-white/45 py-3 text-center">
                    Bu ürün için kayıtlı stok hareketi bulunmuyor.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {recentMovements.map((m) => {
                      const meta = KAYNAK_LABELS[m.kaynak] || {
                        label: m.kaynak,
                        color: 'bg-[#141414] text-white/70 border-white/15',
                      }
                      return (
                        <div
                          key={m.id}
                          className="bg-[#141414] border border-white/10 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] border font-semibold ${meta.color}`}>
                                {meta.label}
                              </span>
                              <span className="text-[11px] text-white/50">
                                {new Date(m.created_at).toLocaleString('tr-TR')}
                              </span>
                            </div>
                            {m.aciklama && (
                              <div className="text-[11px] text-white/65 truncate mt-0.5">{m.aciklama}</div>
                            )}
                          </div>
                          <div className="font-mono shrink-0 text-right">
                            <span className={`font-black ${m.degisim >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                              {m.degisim >= 0 ? `+${m.degisim}` : m.degisim}
                            </span>
                            <div className="text-[10px] text-white/50">
                              {m.eski_stok} → {m.yeni_stok}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Alt Sabit Çubuk */}
        {!musteriModu && (
          <div className="p-4 border-t border-white/10 bg-[#0F0F0F] flex gap-2.5">
            <button
              type="button"
              onClick={() => {
                onAddToCart(product)
                onClose()
              }}
              className="flex-1 py-3.5 rounded-xl bg-brand-red hover:bg-brand-red-dark text-white font-display font-black text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <ShoppingCart className="w-4 h-4" />
              Hızlı Satış Sepetine Ekle
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
