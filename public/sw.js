/**
 * Opens /caja without internet (registered with scope /caja by the till screen).
 * It only keeps the page and its static files. Data lives in IndexedDB; /api is never touched here.
 */
const CACHE = 'biller-till-v1'
const PAGE = '/caja'
const SLOW_MS = 4000
const MAX_FILES = 400

const isStatic = (url) => url.origin === location.origin && url.pathname.startsWith('/_next/static/')

/** Static files named in a page or stylesheet. */
const filesIn = (text) =>
  [...new Set((text.match(/static\/(?:chunks|css|media)\/[^"'\\\s)?]+\.\w+/g) || []).map((path) => `/_next/${path}`))]

async function keepFile(cache, path) {
  let response = await cache.match(path)
  if (!response) {
    response = await fetch(path)
    if (!response.ok) throw new Error(`${path}: ${response.status}`)
    await cache.put(path, response.clone())
  }
  if (path.endsWith('.css')) await Promise.all(filesIn(await response.text()).map((file) => keepFile(cache, file)))
}

/** The page is replaced only after all its files are kept: a half-downloaded version never opens. */
async function keepPage(response) {
  const cache = await caches.open(CACHE)
  const files = filesIn(await response.clone().text())
  await Promise.all(files.map((file) => keepFile(cache, file)))
  await cache.put(PAGE, response)

  const kept = (await cache.keys()).filter((request) => isStatic(new URL(request.url)))
  const old = kept.slice(0, Math.max(0, kept.length - MAX_FILES)).filter((request) => !files.includes(new URL(request.url).pathname))
  await Promise.all(old.map((request) => cache.delete(request)))
}

const usable = (response) => response.ok && !response.redirected

async function openPage(event) {
  const cached = await caches.match(PAGE)
  const network = fetch(event.request).then((response) => {
    if (usable(response)) event.waitUntil(keepPage(response.clone()).catch(() => {}))
    return response
  })
  if (!cached) return network
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS))
  const response = await Promise.race([network.catch(() => undefined), slow])
  return response && usable(response) ? response : cached
}

async function openFile(request) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) await cache.put(request, response.clone())
  return response
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(
    fetch(PAGE, { cache: 'no-store' }).then((response) => {
      if (!usable(response)) throw new Error('The till page is not available')
      return keepPage(response)
    }),
  )
})

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate' && url.pathname === PAGE) {
    // The network answer may arrive after the kept page was shown: stay alive for it
    const page = openPage(event)
    event.respondWith(page)
  } else if (isStatic(url)) {
    event.respondWith(openFile(request))
  }
})
