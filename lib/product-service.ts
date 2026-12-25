import { unstable_cache } from 'next/cache'
import { createServerSupabaseClient } from './supabase-server'

/**
 * Ürün verisini ID'ye göre getirir ve cache-ler.
 * Bu sayede veritabanına giden gereksiz istekleri (Egress) engeller.
 * revalidate: 3600 -> Veri 1 saat boyunca cache-den gelir.
 */
export const getProduct = unstable_cache(
  async (id: string) => {
    const supabase = await createServerSupabaseClient()
    return supabase.from('urunler')
      .select('id, ad, aciklama, kategori, alt_kategori, urun_tipi, fotograflar, fiyat, para_birimi, stok_durumu, stok_adedi, kritik_stok, marka, kullanim_alani, fiyat_guncelleme, created_at, updated_at')
      .eq('id', id)
      .single()
  },
  ['product-detail'],
  { revalidate: 86400, tags: ['products'] }
)

export const getProductBySlug = unstable_cache(
  async (slug: string) => {
    const supabase = await createServerSupabaseClient()
    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)
    const queryColumn = isUUID ? 'id' : 'slug'

    return supabase.from('urunler')
      .select('id, ad, aciklama, kategori, alt_kategori, urun_tipi, fotograflar, fiyat, para_birimi, stok_durumu, stok_adedi, kritik_stok, marka, kullanim_alani, fiyat_guncelleme, slug, created_at, updated_at')
      .eq(queryColumn, slug)
      .single()
  },
  ['product-detail-slug'],
  { revalidate: 86400, tags: ['products'] }
)

export const getAllProductSlugs = unstable_cache(
  async () => {
    const supabase = await createServerSupabaseClient()
    // Build süresini ve Vercel/Supabase build egress kotasını korumak için en güncel 120 ürün pre-render edilir;
    // kalan tüm ürünler ISR (revalidate: 86400, dynamicParams: true) ile talep anında üretilip Edge CDN'de cache'lenir.
    const { data } = await supabase
      .from('urunler')
      .select('id, slug')
      .order('created_at', { ascending: false })
      .limit(120)
    return data || []
  },
  ['all-product-slugs-v2'],
  { revalidate: 86400, tags: ['products'] }
)
