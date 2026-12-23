// Network first, so a new push shows up at once; the saved copy covers dead zones.
const CACHE = "bay-seeker";
const FILES = ["./", "style.css", "icon.svg", "manifest.webmanifest", "js/app.js", "js/art.js", "js/cards.js", "js/geo.js", "js/map.js", "js/places.js", "js/questions.js",
  "data/agencies.json", "data/places.json", "data/borders.json",
  "vendor/maplibre-gl.js", "vendor/maplibre-gl.css", "vendor/deck.min.js", "vendor/polygon-clipping.umd.min.js",
  "vendor/overpass-latin-400-normal.woff2", "vendor/overpass-latin-600-normal.woff2", "vendor/overpass-latin-800-normal.woff2"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(async c => {
  await c.addAll(FILES.map(f => new Request(f, { cache: "no-cache" })));
  const list = await (await c.match("data/agencies.json")).json();
  await c.addAll(list.map(a => `data/${a.key}.json`));
}).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
