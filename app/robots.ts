import { MetadataRoute } from 'next'
import { getSiteUrl } from '@/lib/site-url'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getSiteUrl().replace(/\/$/, '')

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/admin/',
          '/api/',
          '/bayi/panel',
          '/bayi/hizli-siparis',
          '/bayi/sifrele',
          '/bayi/sifre-sifirla',
          '/hesabim/',
          '/sepet/',
          '/teklif/',
          // Dinamik filtre / sıralama / arama / sayfalama crawl tuzaklarını engelle
          // (ana kategori, /urunler?marka=..., ve /urun/<slug> sayfaları tamamen açık kalır)
          '/*?q=*',
          '/*?sirala=*',
          '/*?min=*',
          '/*?max=*',
          '/*?stok=*',
          '/*?kullanim=*',
          '/*?sayfa=*',
        ],
      },
      {
        // Agresif SEO, scraper ve AI-eğitim botları (Googlebot, Bingbot, Yandex etkilenmez)
        userAgent: [
          'AhrefsBot',
          'SemrushBot',
          'DotBot',
          'PetalBot',
          'MJ12bot',
          'BLEXBot',
          'DataForSeoBot',
          'Bytespider',
          'CCBot',
          'Scrapy',
          'Diffbot',
          'GPTBot',
          'ClaudeBot',
          'Amazonbot',
          'Meta-ExternalAgent',
          'FacebookBot',
          'Barkrowler',
          'ZoominfoBot',
          'MauiBot',
          'Baiduspider',
          'Sogou',
        ],
        disallow: ['/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
