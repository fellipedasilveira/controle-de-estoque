// Guarda só a "casca" do app para abrir rápido. Dados sempre vêm da rede.
const CACHE = 'estoque-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  const guardar = (r) => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then((k) => k.put(e.request, c)) }
    return r
  }
  if (url.pathname.startsWith('/assets/'))
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then(guardar)))
  else e.respondWith(fetch(e.request).then(guardar).catch(() => caches.match(e.request).then((r) => r || Response.error())))
})
