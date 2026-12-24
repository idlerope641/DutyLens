/* DutyLens service worker: app shell only — media live in OPFS, never here. */
const VERSION = 'v1.0.0'
const SHELL = `${VERSION}-shell`
// Scope-relative so the app works under a sub-path without a rebuild.
const KEEP = ['./', './index.html', './manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL).then(async (cache) => {
      await cache.addAll(KEEP).catch(() => undefined)
    }),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k !== SHELL && k !== 'media-thumbs').map((k) => caches.delete(k)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
  if (event.data?.type === 'VERSION') event.source?.postMessage({ type: 'VERSION', version: VERSION })
})

const scopePath = new URL(self.registration.scope).pathname

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return
  if (!url.pathname.startsWith(scopePath)) return

  // Navigations: network first so a new deploy is picked up, cached shell offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req)
          const cache = await caches.open(SHELL)
          cache.put(req, fresh.clone())
          return fresh
        } catch {
          const cache = await caches.open(SHELL)
          return (
            (await cache.match(req)) ??
            (await cache.match(scopePath)) ??
            (await cache.match(`${scopePath}index.html`)) ??
            Response.error()
          )
        }
      })(),
    )
    return
  }

  // Built assets are content-hashed: cache first.
  const rel = url.pathname.slice(scopePath.length)
  if (rel.startsWith('assets/') || rel.startsWith('icons/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL)
        const hit = await cache.match(req)
        if (hit) return hit
        const fresh = await fetch(req)
        if (fresh.ok) cache.put(req, fresh.clone())
        return fresh
      })(),
    )
  }
})
