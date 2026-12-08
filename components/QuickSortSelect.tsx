'use client'

import { useRouter } from 'next/navigation'
import { ArrowUpDown } from 'lucide-react'

interface QuickSortSelectProps {
  currentSort: string
  categoryPath: string
  searchParams: Record<string, string | undefined>
}

export default function QuickSortSelect({ currentSort, categoryPath, searchParams }: QuickSortSelectProps) {
  const router = useRouter()

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextSort = e.target.value
    const params = new URLSearchParams()
    Object.entries(searchParams).forEach(([k, v]) => {
      if (v && k !== 'sirala' && k !== 'sayfa') {
        params.set(k, v)
      }
    })
    if (nextSort && nextSort !== 'yeni') {
      params.set('sirala', nextSort)
    }
    const qs = params.toString()
    router.push(qs ? `${categoryPath}?${qs}` : categoryPath)
  }

  return (
    <div className="flex items-center gap-2">
      <ArrowUpDown size={13} className="text-brand-red shrink-0 hidden sm:block" />
      <select
        aria-label="Ürünleri Sırala"
        value={currentSort || 'yeni'}
        onChange={handleChange}
        className="input-dark text-xs py-1.5 px-3 rounded-lg cursor-pointer font-body w-auto min-w-[175px]"
      >
        <option value="yeni">Önerilen &amp; En Yeniler</option>
        <option value="fiyat_artan">Fiyat: Düşükten Yükseğe (₺)</option>
        <option value="fiyat_azalan">Fiyat: Yüksekten Düşüğe (₺)</option>
        <option value="ad_asc">İsim: A-Z</option>
        <option value="ad_desc">İsim: Z-A</option>
      </select>
    </div>
  )
}
