import { unstable_cache } from 'next/cache'
import { createServerSupabaseClient } from './supabase-server'

export interface StoreBanner {
  id: string
  title?: string
  subtitle?: string
  image_url: string
  link_url?: string
  is_active: boolean
  sort_order: number
  created_at: string
}

const getCachedActiveBanners = unstable_cache(
  async (): Promise<StoreBanner[]> => {
    const supabase = await createServerSupabaseClient()

    const { data, error } = await supabase
      .from('store_banners')
      .select('id, title, subtitle, image_url, link_url, is_active, sort_order, created_at')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Banners alınamadı:', error)
      return []
    }

    return data as StoreBanner[]
  },
  ['active-store-banners-v1'],
  { revalidate: 3600, tags: ['banners'] }
)

export async function getActiveBanners(): Promise<StoreBanner[]> {
  return getCachedActiveBanners()
}

export async function getAllBannersAdmin(supabase: any): Promise<StoreBanner[]> {
  const { data, error } = await supabase
    .from('store_banners')
    .select('id, title, subtitle, image_url, link_url, is_active, sort_order, created_at')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Admin bannerlar alınamadı:', error)
    return []
  }

  return data as StoreBanner[]
}
