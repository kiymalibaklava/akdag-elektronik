'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { HelpCircle, X } from 'lucide-react'

interface Props {
  title: string
  description: string
  /** Dışarıda bir <button> varsa HTML geçerliliği için true gönderin. */
  asSpan?: boolean
  size?: 'sm' | 'md'
  className?: string
}

export default function CariHelpTip({
  title,
  description,
  asSpan = false,
  size = 'sm',
  className = '',
}: Props) {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean }>({
    top: 0,
    left: 0,
    placeAbove: false,
  })
  const triggerRef = useRef<HTMLElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  const updatePosition = () => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const popW = Math.min(300, window.innerWidth - 24)
    const spaceBelow = window.innerHeight - rect.bottom
    const placeAbove = spaceBelow < 170 && rect.top > 170
    const rawLeft = rect.left + rect.width / 2 - popW / 2
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rawLeft))
    const top = placeAbove ? rect.top - 10 : rect.bottom + 10
    setCoords({ top, left, placeAbove })
  }

  const toggle = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (!open) {
      updatePosition()
      setOpen(true)
    } else {
      setOpen(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onScrollOrResize = () => updatePosition()

    document.addEventListener('mousedown', onDocClick)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }, [open])

  const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'
  const triggerClass = `inline-flex items-center justify-center rounded-full text-white/45 hover:text-brand-red hover:bg-brand-red/10 transition-colors cursor-pointer shrink-0 p-0.5 focus:outline-none focus:ring-2 focus:ring-brand-red/40 ${className}`

  const popover =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: Math.min(300, window.innerWidth - 24),
              transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
              zIndex: 220,
            }}
            className="cari-root bg-[#141414] border border-brand-red/40 rounded-xl shadow-2xl p-3.5 text-left"
          >
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wide text-brand-red">
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{title}</span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setOpen(false)
                }}
                className="text-white/45 hover:text-white p-0.5 rounded"
                aria-label="Yardımı kapat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-white/85 whitespace-pre-line font-normal normal-case tracking-normal">
              {description}
            </p>
          </div>,
          document.body
        )
      : null

  if (asSpan) {
    return (
      <>
        <span
          ref={triggerRef}
          role="button"
          tabIndex={0}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') toggle(e)
          }}
          className={triggerClass}
          title="Bu kısım ne işe yarar?"
          aria-label={`${title} hakkında bilgi`}
        >
          <HelpCircle className={iconSize} />
        </span>
        {popover}
      </>
    )
  }

  return (
    <>
      <button
        ref={(el) => {
          triggerRef.current = el
        }}
        type="button"
        onClick={toggle}
        className={triggerClass}
        title="Bu kısım ne işe yarar?"
        aria-label={`${title} hakkında bilgi`}
      >
        <HelpCircle className={iconSize} />
      </button>
      {popover}
    </>
  )
}
