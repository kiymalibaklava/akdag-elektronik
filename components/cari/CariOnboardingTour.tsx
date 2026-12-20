'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, HelpCircle, X } from 'lucide-react'

import { CARI_TOUR_STORAGE_KEY } from '@/lib/cari-utils'

export { CARI_TOUR_STORAGE_KEY }

interface TourStep {
  title: string
  target?: string
  summary: string
  bullets: string[]
}

const TOUR_STEPS: TourStep[] = [
  {
    title: "Akdağ Cari'ye Hoş Geldiniz",
    summary:
      'Bu ekran iş yerindeki tüm müşteri ve tedarikçi hesaplarını internete bağlı her yerden güvenle görmenizi ve takip etmenizi sağlar.',
    bullets: [
      'Ana bilgisayardaki Wolvox kayıtlarınız güvendedir; buradan hiçbir eski Wolvox kaydı silinmez veya bozulmaz.',
      'Her önemli bölümün ve butonun yanındaki "?" işaretine tıklayarak o kısmın ne işe yaradığını istediğiniz zaman görebilirsiniz.',
    ],
  },
  {
    title: 'Şirketler Arası Geçiş',
    target: 'companies',
    summary: 'Yukarıda işaretli düğmelerle üç ayrı kayıt defteri arasında tek tıkla geçiş yapabilirsiniz.',
    bullets: [
      'Akdağ Elektronik: Günlük aktif hesaplar (2022–2026).',
      'Akdağ Resmi: Resmi faturalı hesaplar (2015–2026).',
      'Arşiv (2017–2021): Geçmiş yılların eski kayıtları (yalnızca bakmak için).',
    ],
  },
  {
    title: 'Yeni Firma Ekleme ve Excel İndirme',
    target: 'actions',
    summary: 'İşaretli bölümden yeni müşteri ekleyebilir, tüm listeyi Excel olarak indirebilir veya ekranı yenileyebilirsiniz.',
    bullets: [
      '"+ Yeni Firma": Yeni müşteri veya tedarikçi kartı açar (Wolvox senkronunda silinmez).',
      '"Virman": İki cari hesap arasında nakit girip çıkmadan karşılıklı bakiye aktarır.',
      '"Excel (.xlsx)": Listedeki tüm firmaları eksiksiz Excel dosyası olarak indirir.',
      '"Rehber": Bu kısa anlatımı istediğiniz zaman yeniden açar.',
    ],
  },
  {
    title: 'Özet Kartlar (Hızlı Bakış)',
    target: 'kpis',
    summary: 'Bu 5 kart iş yerinizin güncel durumunu bir bakışta gösterir. Üzerine tıklayınca ilgili liste açılır.',
    bullets: [
      'Kırmızı "Toplam Alacağımız": Müşterilerin size olan toplam borcu.',
      'Yeşil "Toplam Borcumuz": Tedarikçilere olan toplam borcunuz.',
      'Mor "Açık Çek & Senet": Ödenmemiş veya tahsil edilmemiş evrak toplamı.',
    ],
  },
  {
    title: '6 Ana Bölüm',
    target: 'tabs',
    summary: 'İhtiyacınız olan her bilgi işaretli sekmelerde düzenli olarak ayrılmıştır.',
    bullets: [
      'Firma & Kişiler: Tüm müşteri/tedarikçi listesi ve TL + Döviz bakiyeler.',
      'Kasa & Banka: Tüm nakit, havale ve POS giriş/çıkış hareketleri tek raporda.',
      'Çek & Senet / Ürün Satış Geçmişi: Evrak vade takibi ve ürün satış araması.',
      'Finansal Analiz & Hatırlatmalar: Aylık grafikler ve ödeme sözü notları.',
    ],
  },
  {
    title: 'Hızlı Arama ve Filtreleme',
    target: 'filters',
    summary: 'Yüzlerce firma içinden aradığınızı saniyeler içinde bulabilirsiniz.',
    bullets: [
      'Arama kutusuna firma adı, kişi adı, telefon, şehir veya vergi numarası yazabilirsiniz.',
      '"Vadesi Geçmiş", "Alacağımız" veya "Borcumuz" düğmeleriyle listeyi tek tıkla süzebilirsiniz.',
    ],
  },
  {
    title: 'Firma Kartının İçindeki İşlemler',
    summary: 'Listeden herhangi bir firmanın üzerine tıkladığınızda sağdan detaylı hesap kartı açılır. Buradan şunları yapabilirsiniz:',
    bullets: [
      '"+ Fatura Kes": Satış, Alış (Mal Kabul) veya İade faturası keser ve katalog ürünlerinin stoğunu otomatik günceller.',
      '"Tekliften Aktar": Hazırladığınız teklifi faturaya/cari borca çevirir ve ürünleri stoktan düşer.',
      '"Tahsilat / Ödeme": TL, Euro veya Dolar ödemesini seçtiğiniz kasa/bankaya işler.',
      '"Virman": Bu firmadan başka bir firmaya tek tıkla bakiye aktarır.',
    ],
  },
]

interface SpotlightRect {
  top: number
  left: number
  width: number
  height: number
}

interface Props {
  open: boolean
  onClose: () => void
}

export default function CariOnboardingTour({ open, onClose }: Props) {
  const [stepIdx, setStepIdx] = useState(0)
  const [dontShowAgain, setDontShowAgain] = useState(false)
  const [spot, setSpot] = useState<SpotlightRect | null>(null)
  const [mounted, setMounted] = useState(false)
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!open) return
    setStepIdx(0)
    try {
      setDontShowAgain(localStorage.getItem(CARI_TOUR_STORAGE_KEY) === '1')
    } catch {}
  }, [open])

  const measureTarget = useCallback((idx: number) => {
    const step = TOUR_STEPS[idx]
    if (!step?.target) {
      setSpot(null)
      return null
    }
    const el = document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null
    if (!el) {
      setSpot(null)
      return null
    }
    const r = el.getBoundingClientRect()
    const pad = 6
    const next: SpotlightRect = {
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: r.height + pad * 2,
    }
    setSpot(next)
    return el
  }, [])

  // Hedefi ekrana kaydır ve canlı pozisyonu takip et
  useEffect(() => {
    if (!open) return
    const step = TOUR_STEPS[stepIdx]
    const el = step?.target
      ? (document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null)
      : null

    if (el) {
      const r = el.getBoundingClientRect()
      const needsScroll = r.top < 96 || r.bottom > window.innerHeight - 80
      if (needsScroll) {
        const targetY = Math.max(0, window.scrollY + r.top - 120)
        window.scrollTo({ top: targetY, behavior: 'smooth' })
      }
    }

    measureTarget(stepIdx)
    const t1 = window.setTimeout(() => measureTarget(stepIdx), 180)
    const t2 = window.setTimeout(() => measureTarget(stepIdx), 420)

    const onChange = () => measureTarget(stepIdx)
    window.addEventListener('scroll', onChange, true)
    window.addEventListener('resize', onChange)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.removeEventListener('scroll', onChange, true)
      window.removeEventListener('resize', onChange)
    }
  }, [open, stepIdx, measureTarget])

  const handleClose = useCallback(() => {
    try {
      if (dontShowAgain) localStorage.setItem(CARI_TOUR_STORAGE_KEY, '1')
      else localStorage.removeItem(CARI_TOUR_STORAGE_KEY)
    } catch {}
    onClose()
  }, [dontShowAgain, onClose])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose()
      if (e.key === 'ArrowRight' && stepIdx < TOUR_STEPS.length - 1) setStepIdx((s) => s + 1)
      if (e.key === 'ArrowLeft' && stepIdx > 0) setStepIdx((s) => s - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, stepIdx, handleClose])

  if (!open || !mounted) return null

  const step = TOUR_STEPS[stepIdx]
  const isFirst = stepIdx === 0
  const isLast = stepIdx === TOUR_STEPS.length - 1

  // Kartı hedef alanın altına (yer yoksa üstüne) konumlandır ki hedef %100 görünür kalsın
  const cardWidth = Math.min(440, window.innerWidth - 24)
  let cardStyle: React.CSSProperties

  if (!spot) {
    cardStyle = {
      position: 'fixed',
      top: '50%',
      left: '50%',
      width: cardWidth,
      transform: 'translate(-50%, -50%)',
      zIndex: 210,
    }
  } else {
    const estCardHeight = 290
    const spaceBelow = window.innerHeight - (spot.top + spot.height)
    const spaceAbove = spot.top
    const placeBelow = spaceBelow >= estCardHeight || spaceBelow >= spaceAbove

    const preferredLeft = spot.left + spot.width / 2 - cardWidth / 2
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - cardWidth - 12, preferredLeft))

    if (placeBelow) {
      const top = Math.min(window.innerHeight - 220, spot.top + spot.height + 16)
      cardStyle = {
        position: 'fixed',
        top: Math.max(16, top),
        left: clampedLeft,
        width: cardWidth,
        zIndex: 210,
      }
    } else {
      const bottom = Math.max(16, window.innerHeight - spot.top + 16)
      cardStyle = {
        position: 'fixed',
        bottom: Math.min(window.innerHeight - 220, bottom),
        left: clampedLeft,
        width: cardWidth,
        zIndex: 210,
      }
    }
  }

  const content = (
    <div className="cari-root select-none" aria-modal="true" role="dialog">
      {/* Tıklamaları yutan şeffaf katman */}
      <div
        onClick={handleClose}
        style={{ position: 'fixed', inset: 0, zIndex: 195, background: spot ? 'transparent' : 'rgba(9, 13, 22, 0.58)' }}
      />

      {/* Gerçek şeffaf spotlight penceresi (hedef öğe bulanıksız & parlak görünür) */}
      {spot && (
        <div
          style={{
            position: 'fixed',
            top: spot.top,
            left: spot.left,
            width: spot.width,
            height: spot.height,
            borderRadius: 12,
            border: '2.5px solid #DA291C',
            boxShadow: '0 0 0 9999px rgba(9, 13, 22, 0.58), 0 0 24px rgba(218, 41, 28, 0.45)',
            pointerEvents: 'none',
            transition: 'all 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            zIndex: 200,
          }}
        />
      )}

      {/* Rehber kartı */}
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        style={cardStyle}
        className="bg-[#141414] border border-brand-red/45 rounded-2xl shadow-2xl overflow-hidden transition-all duration-200"
      >
        {/* İlerleme çubuğu */}
        <div className="h-1 bg-white/10">
          <div
            className="h-full bg-brand-red transition-all duration-300"
            style={{ width: `${((stepIdx + 1) / TOUR_STEPS.length) * 100}%` }}
          />
        </div>

        {/* Başlık */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-red/15 border border-brand-red/30 flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5 text-brand-red" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-brand-red">
                Kullanım Rehberi • Adım {stepIdx + 1} / {TOUR_STEPS.length}
              </div>
              <h3 className="font-display font-bold text-lg text-white leading-tight">
                {step.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg bg-[#181818] hover:bg-white/10 text-white/55 hover:text-white transition-colors shrink-0"
            aria-label="Rehberi kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* İçerik */}
        <div className="px-5 py-3.5 space-y-3">
          <p className="text-[13px] leading-relaxed text-white/85">{step.summary}</p>
          <ul className="space-y-1.5 bg-[#181818] border border-white/10 rounded-xl p-3">
            {step.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-white/80">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Alt kontroller */}
        <div className="px-5 py-3 border-t border-white/10 bg-[#161616] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <label className="flex items-center gap-2 text-xs text-white/70 cursor-pointer">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="accent-brand-red w-4 h-4"
            />
            Bir daha otomatik gösterme
          </label>

          <div className="flex items-center justify-end gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
                className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/80 flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Önceki
              </button>
            )}
            {!isLast ? (
              <button
                type="button"
                onClick={() => setStepIdx((s) => Math.min(TOUR_STEPS.length - 1, s + 1))}
                className="px-4 py-1.5 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1"
              >
                Sonraki <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem(CARI_TOUR_STORAGE_KEY, '1')
                  } catch {}
                  onClose()
                }}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Anladım, Başla
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  return createPortal(content, document.body)
}
