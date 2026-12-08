// Akdağ Elektronik Hafif PWA Service Worker
// API ve stok/fiyat verileri ASLA önbelleğe alınmaz — daima canlı sunucudan gelir.
const CACHE_NAME = 'akdag-pwa-v1'
const STATIC_ASSETS = ['/icons/icon-192.png', '/icons/icon-512.png', '/logo.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  // Sadece aynı origin ve statik olmayan API isteklerini pas geç
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return

  // Sayfa gezintileri: her zaman önce ağ (network-first), internet kesilirse anlaşılır mesaj
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(
            '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bağlantı Yok - Akdağ Elektronik</title><style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;text-align:center;padding:24px}button{background:#DA291C;color:#fff;border:none;padding:12px 24px;border-radius:8px;font-weight:700;cursor:pointer;margin-top:16px}</style></head><body><div><h2>İnternet Bağlantısı Yok</h2><p>Güncel fiyat ve stok bilgilerini görmek için bağlantınızı kontrol edin.</p><button onclick="location.reload()">Tekrar Dene</button></div></body></html>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )
      )
    )
    return
  }

  // İkonlar ve logo için cache-first
  if (url.pathname.startsWith('/icons/') || url.pathname === '/logo.png') {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req))
    )
  }
})
