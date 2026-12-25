import { notFound, redirect } from 'next/navigation'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { Phone, Mail, ChevronRight, Bell } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import ProductImageGallery from '@/components/ProductImageGallery'
import ShareButtons from '@/components/ShareButtons'
import AddToCartButton from '@/components/AddToCartButton'
import UrunFiyatGosterge from '@/components/UrunFiyatGosterge'
import PayTrTaksitTablosu from '@/components/PayTrTaksitTablosu'
import type { Metadata } from 'next'
import { getSiteUrl } from '@/lib/site-url'
import { getBreadcrumbs } from '@/lib/categories'

// ISR: 24 saat boyunca Vercel Edge CDN'den sunulur (admin güncellemesinde /api/revalidate anlık yeniler)
export const revalidate = 86400

import { getProductBySlug, getAllProductSlugs } from '@/lib/product-service'
import { buildCanonicalUrl, enforceSlugRedirect } from '@/lib/seo-utils'

interface Props { params: { slug: string } }

// Next.js Build aşamasında bu sayfaları statik HTML olarak üretir (Ultra Hızlı Yükleme)
export async function generateStaticParams() {
  const slugs = await getAllProductSlugs()
  return slugs.map((p) => ({
    slug: p.slug || p.id,
  }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data: product } = await getProductBySlug(params.slug)
  if (!product) return { title: 'Ürün Bulunamadı' }

  const canonicalUrl = buildCanonicalUrl(`/urun/${product.slug || product.id}`)
  
  // SEO: 55-60 Karakter Title Optimizasyonu (layout.tsx template "| Akdağ Elektronik" ekler, marka tekrarı önlenir)
  const adStartsWithBrand = product.marka && product.ad.toLowerCase().startsWith(product.marka.toLowerCase())
  let seoTitle = (adStartsWithBrand ? product.ad : `${product.marka ? product.marka + ' ' : ''}${product.ad}`).replace(/\s+/g, ' ').trim()
  if (seoTitle.length > 42) {
    seoTitle = `${seoTitle.substring(0, 42)}...`
  } else {
    seoTitle = `${seoTitle} Fiyatı ve Özellikleri`
  }
  const ogTitle = `${seoTitle} | Akdağ Elektronik`
  
  // SEO: 140-155 Karakter Description Optimizasyonu ve CTA
  const baseDesc = product.aciklama ? product.aciklama.replace(/<[^>]*>?/gm, '').trim() : ''
  const productLabel = (adStartsWithBrand ? product.ad : `${product.marka ? product.marka + ' ' : ''}${product.ad}`).replace(/\s+/g, ' ').trim()
  let description = `${productLabel} modeli profesyonel performanslar için stoklarımızda.`
  if (baseDesc) {
    description = `${description} ${baseDesc}`.substring(0, 110)
  }
  description = `${description}... Resmi distribütör garantisi ve teknik destek avantajıyla inceleyin!`

  const image = product.fotograflar?.[0] || `${getSiteUrl()}/og-image.jpg`

  const keywords = [product.ad, product.kategori, product.marka, product.kullanim_alani, "ses sistemi", "profesyonel ses"].filter(Boolean).join(', ')

  return {
    title: seoTitle,
    description,
    keywords,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: ogTitle,
      description,
      url: canonicalUrl,
      siteName: 'Akdağ Elektronik',
      images: [{ url: image, width: 1200, height: 630, alt: product.ad }],
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description,
      images: [image],
    },
  }
}

export default async function UrunDetayPage({ params }: Props) {
  const supabase = await createServerSupabaseClient()
  const { data: product } = await getProductBySlug(params.slug)
  if (!product) notFound()

  // SEO: Strict 301 Redirect for UUID -> Slug resolution
  enforceSlugRedirect(params.slug, product.slug, '/urun')

  // isBayi client-side detect ediliyor (UrunFiyatGosterge + AddToCartButton kendi içinde
  // supabase.auth.getSession() yapıyor). Server-side Supabase client'ta cookie olmadığından
  // session zaten null dönüyordu — bu check gereksizdi ve sayfayı dynamic yapıyordu.

  // BENZER ÜRÜNLER ALGORİTMASI: Önce aynı alt_kategori'den getir, yetmezse aynı kategori'den tamamla.
  let relatedCandidates: any[] = []
  
  // 1. Adım: Önce aynı alt kategoriye (Örn: Analog Mikser) ait ürünleri çek (Maksimum 20 tane al ki içinden rastgele seçebilelim)
  if (product.alt_kategori) {
    const { data: altKatData } = await supabase
      .from('urunler')
      .select('id, slug, ad, kategori, fotograflar, fiyat, para_birimi')
      .eq('kategori', product.kategori)
      .eq('alt_kategori', product.alt_kategori)
      .neq('id', product.id)
      .limit(20)
    if (altKatData) relatedCandidates = [...altKatData]
  }

  // 2. Adım: Eğer aynı alt kategoriden 4'ten az ürün geldiyse (veya alt kategori yoksa), aynı ana kategoriden ürünlerle tamamla
  if (relatedCandidates.length < 4) {
    const { data: anaKatData } = await supabase
      .from('urunler')
      .select('id, slug, ad, kategori, fotograflar, fiyat, para_birimi')
      .eq('kategori', product.kategori)
      .neq('id', product.id)
      .limit(20)
      
    if (anaKatData) {
      // Zaten listede olanları tekrar ekleme
      const existingIds = new Set(relatedCandidates.map(r => r.id))
      const newItems = anaKatData.filter(r => !existingIds.has(r.id))
      relatedCandidates = [...relatedCandidates, ...newItems]
    }
  }

  // 3. Adım: Adayları JavaScript ile karıştır (Fisher-Yates Shuffle) ve ilk 4 tanesini al
  for (let i = relatedCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [relatedCandidates[i], relatedCandidates[j]] = [relatedCandidates[j], relatedCandidates[i]]
  }
  const related = relatedCandidates.slice(0, 4)

  const stok = product.stok_durumu || 'stokta'
  const base = getSiteUrl()
  const currency = product.para_birimi || 'TRY'
  
  // Breadcrumb hiyerarşisi
  const breadcrumbs = getBreadcrumbs(product.kategori, product.alt_kategori, product.urun_tipi)

  const priceValidUntil = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]

  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.ad,
    description: product.aciklama ? product.aciklama.replace(/<[^>]*>?/gm, '').slice(0, 5000) : `${product.marka || ''} ${product.ad} profesyonel ekipman`.trim(),
    image: product.fotograflar?.length ? product.fotograflar : [`${base}/og-image.jpg`],
    sku: product.slug || product.id,
    category: product.kategori || undefined,
    brand: product.marka
      ? {
          '@type': 'Brand',
          name: product.marka,
        }
      : {
          '@type': 'Brand',
          name: 'Akdağ Elektronik',
        },
    offers: product.fiyat
      ? {
          '@type': 'Offer',
          price: product.fiyat,
          priceCurrency: currency,
          priceValidUntil,
          itemCondition: 'https://schema.org/NewCondition',
          availability:
            stok === 'tukendi'
              ? 'https://schema.org/OutOfStock'
              : stok === 'siparise_gore'
                ? 'https://schema.org/PreOrder'
                : 'https://schema.org/InStock',
          url: `${base}/urun/${product.slug || product.id}`,
          seller: {
            '@type': 'Organization',
            name: 'Akdağ Elektronik',
          },
        }
      : undefined,
  }

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: base },
      ...breadcrumbs.map((b, idx) => ({
        '@type': 'ListItem',
        position: idx + 2,
        name: b.name,
        item: `${base}${b.href}`,
      })),
      {
        '@type': 'ListItem',
        position: breadcrumbs.length + 2,
        name: product.ad,
        item: `${base}/urun/${product.slug || product.id}`,
      },
    ],
  }

  return (
    <div className="min-h-screen pt-8 pb-24">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      <div className="max-w-7xl mx-auto px-6 py-12">
        
        {/* Tam Hiyerarşik Breadcrumb (Madde 1) */}
        <div className="flex flex-wrap items-center gap-y-2 text-white/30 text-[11px] sm:text-xs font-display font-semibold uppercase tracking-widest mb-10 overflow-hidden">
          {breadcrumbs.map((crumb, idx) => (
            <div key={crumb.href} className="flex items-center">
              <Link href={crumb.href} prefetch={false} className="hover:text-brand-red transition-colors whitespace-nowrap">
                {crumb.name}
              </Link>
              {idx < breadcrumbs.length - 1 && (
                <ChevronRight size={12} className="mx-2 text-white/10 flex-shrink-0" />
              )}
            </div>
          ))}
          <ChevronRight size={12} className="mx-2 text-white/10 flex-shrink-0" />
          <span className="text-white/60 truncate max-w-[200px] sm:max-w-xs">{product.ad}</span>
        </div>

        <div className="grid md:grid-cols-2 gap-16">
          <ProductImageGallery images={product.fotograflar || []} alt={product.ad} />

          <div>
            <div className="font-display font-semibold text-xs tracking-widest uppercase text-brand-red mb-3">
              {product.urun_tipi || product.alt_kategori || product.kategori}
            </div>
            <h1 className="font-display font-black text-4xl md:text-5xl uppercase text-white leading-tight mb-4">{product.ad}</h1>
            <div className="w-12 h-0.5 bg-brand-red mb-6" />

            {/* Fiyat — client component ile kur dönüşümü */}
            <UrunFiyatGosterge
              urunId={product.id}
              fiyat={product.fiyat}
              paraBirimi={product.para_birimi || 'TRY'}
              fiyatGuncelleme={product.fiyat_guncelleme}
              urunAdi={product.ad}
              isBayi={false}
            />

            {/* Stok */}
            <div className="flex items-center gap-2 mb-6">
              <div className={`w-2 h-2 rounded-full ${stok === 'stokta' ? 'bg-green-400' : stok === 'tukendi' ? 'bg-red-500' : 'bg-yellow-400'}`} />
              <span className="font-body text-sm text-white/50">
                {stok === 'siparise_gore' ? (
                  'Siparişe Göre'
                ) : product.stok_adedi !== null && product.stok_adedi !== undefined ? (
                  product.stok_adedi > 20 ? 'Stokta: 20+ Adet' : `Stokta: ${product.stok_adedi} Adet`
                ) : (
                  stok === 'stokta' ? 'Stokta Mevcut' : stok === 'tukendi' ? 'Tükendi' : 'Siparişe Göre'
                )}
              </span>
            </div>

            <p className="font-body text-white/50 text-base leading-relaxed mb-8 whitespace-pre-line">{product.aciklama}</p>

            <ShareButtons productName={product.ad} />

            {/* CTA */}
            <div className="border border-white/5 bg-[#141414] p-6 space-y-3 mt-8">
              {product.fiyat && stok !== 'tukendi' ? (
                <>
                  <AddToCartButton urun={{
                    id: product.id,
                    ad: product.ad,
                    kategori: product.kategori,
                    fotograflar: product.fotograflar || [],
                    fiyat: product.fiyat,
                    para_birimi: product.para_birimi || 'TRY',
                  }} isBayi={false} />
                  <PayTrTaksitTablosu
                    urunId={product.id}
                    fiyat={product.fiyat}
                    paraBirimi={product.para_birimi || 'TRY'}
                    urunAdi={product.ad}
                  />
                </>
              ) : stok === 'tukendi' ? (
                <div className="space-y-3">
                  <div className="font-display font-bold text-sm uppercase text-center text-white/30 tracking-widest py-3 border border-white/10 bg-white/[0.02]">
                    TÜKENDİ
                  </div>
                  {/* Stok Bildirim (Madde 7) */}
                  <button className="w-full btn-outline justify-center gap-2 text-xs py-3 group">
                    <Bell size={14} className="group-hover:animate-bounce" />
                    Stok Gelince Haber Ver
                  </button>
                </div>
              ) : null}
              
              <div className="grid grid-cols-2 gap-3">
                <a href="tel:+903522316915"
                  className="btn-outline text-xs justify-center py-3">
                  <Phone size={13} />
                  Hızlı Arama
                </a>
                <a href={`mailto:info@akdagelektronik.com.tr?subject=${encodeURIComponent(`${product.ad} hakkında bilgi`)}`}
                  className="btn-outline text-xs justify-center py-3">
                  <Mail size={13} />E-posta
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Benzer ürünler */}
        {related && related.length > 0 && (
          <div className="mt-24 pt-12 border-t border-white/5">
            <div className="flex items-center gap-3 mb-8">
              <div className="w-8 h-px bg-brand-red" />
              <span className="font-display font-semibold text-xs tracking-[0.3em] uppercase text-brand-red">BENZER ÜRÜNLER</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-1">
              {related.map((r: any) => (
                <Link key={r.id} href={`/urun/${r.slug}`} prefetch={false}
                  className="product-card group bg-[#141414] border border-white/5 overflow-hidden hover:border-brand-red/30">
                  <div className="aspect-square bg-[#1A1A1A] relative overflow-hidden">
                    {r.fotograflar?.[0] ? (
                      <Image
                        src={r.fotograflar[0]}
                        alt={r.ad}
                        fill
                        className="object-cover group-hover:scale-105 transition-transform duration-500"
                        sizes="(max-width: 768px) 50vw, 25vw"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white/10 text-4xl">📦</div>
                    )}
                  </div>
                  <div className="p-4">
                    <div className="font-display font-bold text-sm uppercase text-white group-hover:text-brand-red transition-colors truncate">{r.ad}</div>
                    <div className="font-body text-white/25 text-[10px] mt-1 uppercase tracking-widest">{r.kategori}</div>
                  </div>
                  <div className="absolute bottom-0 left-0 w-0 h-0.5 bg-brand-red group-hover:w-full transition-all duration-500" />
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
