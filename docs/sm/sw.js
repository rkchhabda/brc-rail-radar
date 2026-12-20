// BRC Station Master PWA Service Worker
// Caches the sm/ app shell for instant startup on weak station networks.
// API calls to brc-rail-radar.duckdns.org are strictly network-only/network-first (never cached by SW).

const SHELL_CACHE = 'brc-sm-shell-v1'
const API_HOST = 'brc-rail-radar.duckdns.org'
const SHELL_ASSETS = [
  './',
  './index.html',
  './sm.css',
  './sm.js',
  './sm-core.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
]

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== SHELL_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  // Never serve stale API responses from the Service Worker cache.
  if (url.hostname === API_HOST || url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(req))
    return
  }

  // App shell: cache-first with background network fallback.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(SHELL_CACHE).then(cache => cache.put(req, copy))
        }
        return res
      }))
    )
  }
})
