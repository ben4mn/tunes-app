// Tunes service worker.
//  - pages: network first, offline falls back to the cached shell
//  - built assets: cache first (file names are content-hashed)
//  - album art from Spotify's CDN: cache first, so covers appear instantly and offline
const SHELL = 'tunes-shell-v2'
const ART = 'tunes-art-v1'
const ART_MAX = 2500
// Where Tunes is hosted: / on its own domain, a folder on GitHub Pages.
const HOME = new URL(self.registration.scope).pathname

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tunes-') && k !== SHELL && k !== ART).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
)

let trimming = false
async function trimArt() {
  if (trimming) return
  trimming = true
  try {
    const c = await caches.open(ART)
    const keys = await c.keys()
    // Oldest first: cache.keys() keeps insertion order.
    for (const k of keys.slice(0, Math.max(0, keys.length - ART_MAX))) await c.delete(k)
  } finally {
    trimming = false
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (url.hostname.endsWith('scdn.co') && url.pathname.startsWith('/image/')) {
    e.respondWith(
      caches.open(ART).then(async (c) => {
        const hit = await c.match(req.url)
        if (hit) return hit
        // Fetch with CORS (the CDN allows it) so the cached copy isn't an opaque, quota-padded blob.
        const res = await fetch(req.url, { mode: 'cors', credentials: 'omit' }).catch(() => fetch(req))
        if (res.ok) {
          c.put(req.url, res.clone())
          if (Math.random() < 0.02) trimArt()
        }
        return res
      }),
    )
    return
  }

  if (url.origin !== location.origin) return
  if (url.pathname.startsWith(HOME + 'assets/')) {
    e.respondWith(
      caches.open(SHELL).then(async (c) => {
        const hit = await c.match(req)
        if (hit) return hit
        const res = await fetch(req)
        if (res.ok) c.put(req, res.clone())
        return res
      }),
    )
  } else if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(SHELL).then((c) => c.put(HOME, copy))
          return res
        })
        .catch(() => caches.open(SHELL).then((c) => c.match(HOME))),
    )
  }
})
