// The build fills in the exact shell. Never cache GPS, route requests, exports or tiles.
const prefix = "bandnav-" + encodeURIComponent(self.registration.scope) + "-"
const CACHE = prefix + "f6c059b745fbed"
const SHELL = ["./","app.css","app.js","band.js","bridge.js","ui.js","map.js","practice.js","vector.js","watch-preview.js","maneuver-icons.js","transports.js","band-protocol.js","band-session.js","worker.js","manifest.webmanifest","icons/icon.svg","icons/city.svg","icons/city-wide.svg","icons/band.svg","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","engine/bandnav.js","engine/bandnav_bg.wasm","engine/watch-route.js","engine/watch-arrow.js","index.html"]
const urls = new Set(SHELL.map((path) => new URL(path, self.registration.scope).href))
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))))
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith(prefix) && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener("fetch", (e) => {
  if (e.request.method === "GET" && urls.has(e.request.url)) {
    e.respondWith(
      caches.open(CACHE).then(async (cache) => (await cache.match(e.request)) || fetch(e.request)),
    )
  }
})
