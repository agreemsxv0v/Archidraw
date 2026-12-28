// Keeps a copy of the app in the browser, so it opens without internet.
// The build fills in __VERSION__ and __FILES__ (see scripts/offline.ts).
const CACHE = 'archidraw-__VERSION__'
const FILES = __FILES__
const PATIENCE = 3000

self.addEventListener('install', (event) => {
  // The page must be the one that goes with these files, not one the browser kept from before.
  const requests = FILES.map((path) => new Request(path, path === '/' ? { cache: 'reload' } : {}))
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)))
})

// A new version takes over once every tab with the old one is closed, so the old files aren't needed any more.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith('archidraw-') && name !== CACHE).map((name) => caches.delete(name)))),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== location.origin || pathname.startsWith('/api')) return
  if (request.mode === 'navigate') {
    if (pathname === '/') event.respondWith(openPage(request))
  } else event.respondWith(openFile(request, pathname))
})

/** The newest page if it comes quickly, or else the one kept here. */
async function openPage(request) {
  try {
    const response = await fetch(request, { signal: AbortSignal.timeout(PATIENCE) })
    if (response.ok) return response
  } catch {
    // Offline, or too slow.
  }
  return (await caches.match('/', { cacheName: CACHE })) ?? fetch(request)
}

/** Files with these addresses never change within one version, so a kept copy is always right. */
async function openFile(request, pathname) {
  const kept = await caches.match(request, { cacheName: CACHE, ignoreVary: true })
  if (kept) return kept
  const response = await fetch(request)
  if (response.status === 200 && /^\/(assets|vendor)\//.test(pathname)) {
    const copy = response.clone()
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {})
  }
  return response
}
