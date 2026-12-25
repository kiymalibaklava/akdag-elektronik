'use client'

import { useEffect, useRef, useState } from 'react'
import { Upload, ImagePlus } from 'lucide-react'

interface PhotoDropzoneProps {
  onFilesSelected: (files: File[]) => void
  remainingSlots?: number
  compact?: boolean
  disabled?: boolean
  listenWindowPaste?: boolean
  className?: string
  label?: string
  sublabel?: string
}

export default function PhotoDropzone({
  onFilesSelected,
  remainingSlots = 10,
  compact = false,
  disabled = false,
  listenWindowPaste = false,
  className = '',
  label = 'Fotoğraf yüklemek için tıklayın, sürükleyin veya Ctrl+V yapıştırın',
  sublabel = 'JPG, PNG, WebP desteklenir (Maks. 20MB)',
}: PhotoDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false)
  const dragDepthRef = useRef(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const onFilesRef = useRef(onFilesSelected)
  const remainingRef = useRef(remainingSlots)
  const disabledRef = useRef(disabled)

  onFilesRef.current = onFilesSelected
  remainingRef.current = remainingSlots
  disabledRef.current = disabled

  const handleFilesList = (rawFiles: FileList | File[]) => {
    if (disabledRef.current || remainingRef.current <= 0) return
    const valid = Array.from(rawFiles).filter(
      (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif)$/i.test(f.name)
    )
    if (valid.length === 0) return
    onFilesRef.current(valid.slice(0, remainingRef.current))
  }

  // Pencere genelinde Ctrl+V görsel yapıştırma (metin inputlarına dokunmaz)
  useEffect(() => {
    if (!listenWindowPaste) return
    const onWindowPaste = (e: ClipboardEvent) => {
      if (disabledRef.current || remainingRef.current <= 0) return
      const items = Array.from(e.clipboardData?.items || [])
      const pastedImages: File[] = []
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile()
          if (f) pastedImages.push(f)
        }
      }
      if (pastedImages.length > 0) {
        e.preventDefault()
        handleFilesList(pastedImages)
      }
    }
    window.addEventListener('paste', onWindowPaste)
    return () => window.removeEventListener('paste', onWindowPaste)
  }, [listenWindowPaste])

  const handleDragEnter = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (disabled || remainingSlots <= 0) return
    dragDepthRef.current += 1
    setIsDragging(true)
  }

  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (disabled || remainingSlots <= 0) return
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy'
    }
    if (!isDragging) setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDragging(false)
    }
  }

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = 0
    setIsDragging(false)
    if (disabled || remainingSlots <= 0) return
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      handleFilesList(e.dataTransfer.files)
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLElement>) => {
    if (listenWindowPaste || disabled || remainingSlots <= 0) return
    const items = Array.from(e.clipboardData?.items || [])
    const pastedImages: File[] = []
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile()
        if (f) pastedImages.push(f)
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault()
      handleFilesList(pastedImages)
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFilesList(e.target.files)
    }
    e.target.value = ''
  }

  if (compact) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            if (!disabled) inputRef.current?.click()
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onPaste={handlePaste}
        className={`aspect-square flex flex-col items-center justify-center gap-1 border-2 border-dashed rounded-xl cursor-pointer transition-all outline-none focus:border-brand-red/60 ${
          isDragging
            ? 'border-brand-red bg-brand-red/15 scale-[1.03] text-brand-red'
            : 'border-white/15 hover:border-brand-red/50 bg-white/5 text-white/50'
        } ${disabled ? 'opacity-40 pointer-events-none' : ''} ${className}`}
        title="Fotoğraf seçmek için tıklayın, sürükleyip bırakın veya Ctrl+V yapıştırın"
      >
        <Upload size={16} className={isDragging ? 'text-brand-red animate-bounce' : 'text-white/40'} />
        <span className="font-display font-bold text-[9px] uppercase tracking-wider text-center px-1">
          {isDragging ? 'Bırak' : 'Ekle / Sürükle'}
        </span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*"
          className="hidden"
          onChange={handleInputChange}
        />
      </div>
    )
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (!disabled) inputRef.current?.click()
        }
      }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className={`flex flex-col items-center justify-center gap-2 border-2 border-dashed rounded-xl p-5 cursor-pointer transition-all outline-none focus:border-brand-red/60 ${
        isDragging
          ? 'border-brand-red bg-brand-red/10 scale-[1.01] shadow-lg shadow-brand-red/10'
          : 'border-white/15 hover:border-brand-red/50 bg-[#1A1A1A]/40 hover:bg-brand-red/5'
      } ${disabled ? 'opacity-40 pointer-events-none' : ''} ${className}`}
    >
      <div
        className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
          isDragging ? 'bg-brand-red text-white' : 'bg-white/5 text-white/40'
        }`}
      >
        {isDragging ? <ImagePlus size={18} /> : <Upload size={18} />}
      </div>
      <div className="text-center">
        <span
          className={`text-xs font-medium block ${isDragging ? 'text-brand-red font-bold' : 'text-white/80'}`}
        >
          {isDragging ? 'Fotoğrafları buraya bırakın' : label}
        </span>
        <span className="text-[11px] text-white/40 block mt-0.5">{sublabel}</span>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={handleInputChange}
      />
    </div>
  )
}
